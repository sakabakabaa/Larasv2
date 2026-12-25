import { and, desc, eq, inArray, or, isNotNull, ne, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  aiBatchLimits,
  aiGradingBatches,
  aiGradingBatchItems,
  assignments,
  courses,
  submissions,
  users,
} from '../db/schema.ts';
import type {
  AIDraftEvaluation,
  BatchAiAdminOverview,
  BatchAiConfidenceLevel,
  BatchAiItemStatus,
  BatchAiJob,
  BatchAiJobItem,
  BatchAiJobStatus,
  BatchAiLimitOverride,
  BatchAiLimitsConfig,
  BatchAiReviewFlag,
  BatchAiSkipReason,
  RubricCriterion,
  Submission,
} from '../../src/types/lms.ts';
import {
  DEFAULT_BATCH_MODEL,
  DEFAULT_COURSE_DAILY_LIMIT,
  DEFAULT_LECTURER_DAILY_LIMIT,
  isHighConfidenceSuggestion,
} from '../../src/shared/batchPreGrading.ts';
import {
  computeSubmissionContentHash,
  mergeDraftPreservingLecturerDecisions,
} from '../../src/shared/gradingRules.ts';
import { mapSubmissionRow } from './submissionsRepo.ts';
import { resolveSectionStudentScope } from './courseSectionsRepo.ts';
import { appendAudit } from './auditRepo.ts';
import { getSubmissionAdminStampFields } from '../requestContext.ts';

export const GLOBAL_LIMIT_ROW_ID = 'global';

export function getUtcUsageDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export interface BatchActor {
  id: string;
  name: string;
  role: string;
}

function mapBatchRow(
  row: typeof aiGradingBatches.$inferSelect,
  meta?: { courseCode?: string; courseTitle?: string; assignmentTitle?: string }
): BatchAiJob {
  return {
    id: row.id,
    courseId: row.courseId,
    courseCode: meta?.courseCode,
    courseTitle: meta?.courseTitle,
    assignmentId: row.assignmentId,
    assignmentTitle: meta?.assignmentTitle,
    initiatedById: row.initiatedById ?? null,
    initiatedByName: row.initiatedByName,
    initiatorRole: row.initiatorRole,
    model: row.model,
    providerBatchName: row.providerBatchName ?? null,
    status: row.status as BatchAiJobStatus,
    courseLanguage: (row.courseLanguage === 'en' ? 'en' : 'id') as 'en' | 'id',
    totalItems: row.totalItems,
    eligibleCount: row.eligibleCount,
    skippedCount: row.skippedCount,
    succeededCount: row.succeededCount,
    failedCount: row.failedCount,
    flaggedCount: row.flaggedCount,
    skipBreakdown: (row.skipBreakdown as Partial<Record<BatchAiSkipReason, number>>) ?? {},
    estimatedInputTokens: row.estimatedInputTokens,
    estimatedOutputTokens: row.estimatedOutputTokens,
    actualInputTokens: row.actualInputTokens,
    actualOutputTokens: row.actualOutputTokens,
    estimatedCostUsd: row.estimatedCostUsd,
    actualCostUsd: row.actualCostUsd,
    errorMessage: row.errorMessage ?? null,
    parentBatchId: row.parentBatchId ?? null,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
  };
}

function mapBatchItemRow(
  row: typeof aiGradingBatchItems.$inferSelect,
  studentName?: string
): BatchAiJobItem {
  return {
    id: row.id,
    batchId: row.batchId,
    submissionId: row.submissionId,
    studentName,
    anonymousRef: row.anonymousRef,
    requestIndex: row.requestIndex,
    status: row.status as BatchAiItemStatus,
    confidenceScore: row.confidenceScore ?? null,
    confidenceLevel: (row.confidenceLevel as BatchAiConfidenceLevel | null) ?? null,
    flags: Array.isArray(row.flags) ? (row.flags as BatchAiReviewFlag[]) : [],
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    errorMessage: row.errorMessage ?? null,
    retryCount: row.retryCount,
    processedAt: row.processedAt ? row.processedAt.toISOString() : null,
  };
}

export async function getEffectiveBatchLimits(
  courseId: string,
  lecturerId: string
): Promise<{
  courseDailyLimit: number;
  lecturerDailyLimit: number;
  defaultCourseDailyLimit: number;
  defaultLecturerDailyLimit: number;
}> {
  const db = getDb();
  const rows = await db
    .select()
    .from(aiBatchLimits)
    .where(
      or(
        eq(aiBatchLimits.scope, 'global'),
        and(eq(aiBatchLimits.scope, 'course'), eq(aiBatchLimits.targetId, courseId)),
        and(eq(aiBatchLimits.scope, 'lecturer'), eq(aiBatchLimits.targetId, lecturerId))
      )
    );

  const globalRow = rows.find((r) => r.scope === 'global');
  const courseRow = rows.find((r) => r.scope === 'course' && r.targetId === courseId);
  const lecturerRow = rows.find((r) => r.scope === 'lecturer' && r.targetId === lecturerId);

  const defaultCourseDailyLimit = globalRow?.courseDailyLimit ?? DEFAULT_COURSE_DAILY_LIMIT;
  const defaultLecturerDailyLimit = globalRow?.lecturerDailyLimit ?? DEFAULT_LECTURER_DAILY_LIMIT;

  return {
    courseDailyLimit: courseRow?.dailyItemLimit ?? defaultCourseDailyLimit,
    lecturerDailyLimit: lecturerRow?.dailyItemLimit ?? defaultLecturerDailyLimit,
    defaultCourseDailyLimit,
    defaultLecturerDailyLimit,
  };
}

export async function getDailyBatchUsageCounts(
  courseId: string,
  lecturerId: string,
  usageDay = getUtcUsageDay()
): Promise<{ courseUsedToday: number; lecturerUsedToday: number }> {
  const db = getDb();
  // Count batches that were accepted by the batch service (or are queued/running/completed/partly_failed/cancelled).
  // Batches that failed before reaching Gemini (providerBatchName IS NULL and status = 'failed') do not consume quota.
  const quotaConsumingCondition = or(
    ne(aiGradingBatches.status, 'failed'),
    isNotNull(aiGradingBatches.providerBatchName)
  );

  const [courseAgg] = await db
    .select({ total: sql<number>`COALESCE(SUM(${aiGradingBatches.totalItems}), 0)::int` })
    .from(aiGradingBatches)
    .where(
      and(
        eq(aiGradingBatches.courseId, courseId),
        eq(aiGradingBatches.usageDay, usageDay),
        quotaConsumingCondition
      )
    );

  const [lecturerAgg] = await db
    .select({ total: sql<number>`COALESCE(SUM(${aiGradingBatches.totalItems}), 0)::int` })
    .from(aiGradingBatches)
    .where(
      and(
        eq(aiGradingBatches.initiatedById, lecturerId),
        eq(aiGradingBatches.usageDay, usageDay),
        quotaConsumingCondition
      )
    );

  return {
    courseUsedToday: Number(courseAgg?.total ?? 0),
    lecturerUsedToday: Number(lecturerAgg?.total ?? 0),
  };
}

export async function findActiveBatchForAssignment(assignmentId: string): Promise<BatchAiJob | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(aiGradingBatches)
    .where(
      and(
        eq(aiGradingBatches.assignmentId, assignmentId),
        inArray(aiGradingBatches.status, ['queued', 'running'])
      )
    )
    .orderBy(desc(aiGradingBatches.startedAt))
    .limit(1);

  if (!row) return null;
  return await enrichSingleBatch(row);
}

export async function findBatchByIdempotencyKey(
  assignmentId: string,
  idempotencyKey: string
): Promise<BatchAiJob | null> {
  const trimmed = idempotencyKey.trim();
  if (!trimmed) return null;
  const db = getDb();
  const [row] = await db
    .select()
    .from(aiGradingBatches)
    .where(
      and(
        eq(aiGradingBatches.assignmentId, assignmentId),
        eq(aiGradingBatches.idempotencyKey, trimmed)
      )
    )
    .orderBy(desc(aiGradingBatches.startedAt))
    .limit(1);

  if (!row) return null;
  return await enrichSingleBatch(row);
}

async function enrichSingleBatch(
  row: typeof aiGradingBatches.$inferSelect
): Promise<BatchAiJob> {
  const db = getDb();
  const [[course], [asg]] = await Promise.all([
    db
      .select({ code: courses.code, title: courses.title })
      .from(courses)
      .where(eq(courses.id, row.courseId))
      .limit(1),
    db
      .select({ title: assignments.title })
      .from(assignments)
      .where(eq(assignments.id, row.assignmentId))
      .limit(1),
  ]);
  return mapBatchRow(row, {
    courseCode: course?.code,
    courseTitle: course?.title,
    assignmentTitle: asg?.title,
  });
}

export async function createBatchWithItems(params: {
  id: string;
  courseId: string;
  assignmentId: string;
  actor: BatchActor;
  model: string;
  courseLanguage: 'en' | 'id';
  eligibleCount: number;
  skippedCount: number;
  skipBreakdown: Partial<Record<BatchAiSkipReason, number>>;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostUsd: number;
  parentBatchId?: string | null;
  idempotencyKey?: string | null;
  usageDay?: string;
  items: {
    id: string;
    submissionId: string;
    anonymousRef: string;
    requestIndex: number;
    submissionRevision: number;
    contentHash: string;
    retryCount?: number;
  }[];
}): Promise<BatchAiJob> {
  const db = getDb();
  const now = new Date();
  const usageDay = params.usageDay ?? getUtcUsageDay(now);

  const created = await db.transaction(async (tx) => {
    const [batchRow] = await tx
      .insert(aiGradingBatches)
      .values({
        id: params.id,
        courseId: params.courseId,
        assignmentId: params.assignmentId,
        initiatedById: params.actor.id,
        initiatedByName: params.actor.name,
        initiatorRole: params.actor.role,
        model: params.model,
        providerBatchName: null,
        status: 'queued',
        courseLanguage: params.courseLanguage,
        totalItems: params.items.length,
        eligibleCount: params.eligibleCount,
        skippedCount: params.skippedCount,
        succeededCount: 0,
        failedCount: 0,
        flaggedCount: 0,
        skipBreakdown: params.skipBreakdown,
        estimatedInputTokens: params.estimatedInputTokens,
        estimatedOutputTokens: params.estimatedOutputTokens,
        actualInputTokens: 0,
        actualOutputTokens: 0,
        estimatedCostUsd: params.estimatedCostUsd,
        actualCostUsd: 0,
        errorMessage: null,
        parentBatchId: params.parentBatchId ?? null,
        idempotencyKey: params.idempotencyKey ?? null,
        usageDay,
        startedAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (params.items.length > 0) {
      await tx.insert(aiGradingBatchItems).values(
        params.items.map((item) => ({
          id: item.id,
          batchId: params.id,
          courseId: params.courseId,
          assignmentId: params.assignmentId,
          submissionId: item.submissionId,
          anonymousRef: item.anonymousRef,
          requestIndex: item.requestIndex,
          submissionRevision: item.submissionRevision,
          contentHash: item.contentHash,
          status: 'queued',
          flags: [],
          inputTokens: 0,
          outputTokens: 0,
          retryCount: item.retryCount ?? 0,
          createdAt: now,
          updatedAt: now,
        }))
      );
    }

    await appendAudit(
      {
        category: 'ai',
        actorId: params.actor.id,
        actorName: params.actor.name,
        actorRole: params.actor.role,
        action: params.parentBatchId
          ? 'Retried Batch AI Pre-Grading'
          : 'Started Batch AI Pre-Grading',
        target: params.assignmentId,
        targetId: params.id,
        courseId: params.courseId,
        details: `Batch ${params.id} created for ${params.items.length} submission(s) using model ${params.model} (${params.courseLanguage}).`,
      },
      tx
    );

    return batchRow;
  });

  return await enrichSingleBatch(created);
}

export async function setBatchProviderInfo(
  batchId: string,
  providerBatchName: string,
  status: 'queued' | 'running'
): Promise<void> {
  const db = getDb();
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(aiGradingBatches)
      .set({
        providerBatchName,
        status,
        errorMessage: null,
        updatedAt: now,
      })
      .where(eq(aiGradingBatches.id, batchId));

    await tx
      .update(aiGradingBatchItems)
      .set({ status, updatedAt: now })
      .where(
        and(
          eq(aiGradingBatchItems.batchId, batchId),
          inArray(aiGradingBatchItems.status, ['queued', 'running'])
        )
      );
  });
}

export async function markBatchFailed(
  batchId: string,
  errorMessage: string
): Promise<BatchAiJob | null> {
  const db = getDb();
  const now = new Date();
  const safeError = errorMessage.slice(0, 600);

  const row = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(aiGradingBatches)
      .where(eq(aiGradingBatches.id, batchId))
      .for('update');
    if (!existing) return null;

    await tx
      .update(aiGradingBatchItems)
      .set({
        status: 'failed',
        errorMessage: safeError,
        processedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(aiGradingBatchItems.batchId, batchId),
          inArray(aiGradingBatchItems.status, ['queued', 'running'])
        )
      );

    const allItems = await tx
      .select({ status: aiGradingBatchItems.status })
      .from(aiGradingBatchItems)
      .where(eq(aiGradingBatchItems.batchId, batchId));

    const succeededCount = allItems.filter((i) => i.status === 'succeeded').length;
    const failedCount = allItems.filter((i) => i.status === 'failed').length;
    const finalStatus: BatchAiJobStatus = succeededCount > 0 ? 'partly_failed' : 'failed';

    const [updated] = await tx
      .update(aiGradingBatches)
      .set({
        status: finalStatus,
        succeededCount,
        failedCount,
        errorMessage: safeError,
        completedAt: now,
        updatedAt: now,
      })
      .where(eq(aiGradingBatches.id, batchId))
      .returning();

    return updated;
  });

  return row ? await enrichSingleBatch(row) : null;
}

export async function markBatchCancelled(
  batchId: string,
  actor: BatchActor
): Promise<BatchAiJob | null> {
  const db = getDb();
  const now = new Date();

  const row = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(aiGradingBatches)
      .where(eq(aiGradingBatches.id, batchId))
      .for('update');
    if (!existing) return null;

    await tx
      .update(aiGradingBatchItems)
      .set({
        status: 'cancelled',
        processedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(aiGradingBatchItems.batchId, batchId),
          inArray(aiGradingBatchItems.status, ['queued', 'running'])
        )
      );

    const [updated] = await tx
      .update(aiGradingBatches)
      .set({
        status: 'cancelled',
        cancelledAt: now,
        updatedAt: now,
      })
      .where(eq(aiGradingBatches.id, batchId))
      .returning();

    await appendAudit(
      {
        category: 'ai',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'Cancelled Batch AI Pre-Grading',
        target: existing.assignmentId,
        targetId: existing.id,
        courseId: existing.courseId,
        details: `Batch ${existing.id} (model ${existing.model}) was cancelled before completion.`,
      },
      tx
    );

    return updated;
  });

  return row ? await enrichSingleBatch(row) : null;
}

export async function listActiveBatchIds(): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({ id: aiGradingBatches.id })
    .from(aiGradingBatches)
    .where(inArray(aiGradingBatches.status, ['queued', 'running']));
  return rows.map((r) => r.id);
}

export async function listBatches(params: {
  courseIds?: string[];
  assignmentId?: string;
  limit?: number;
}): Promise<BatchAiJob[]> {
  const db = getDb();
  const conditions = [];
  if (params.courseIds) {
    if (params.courseIds.length === 0) return [];
    conditions.push(inArray(aiGradingBatches.courseId, params.courseIds));
  }
  if (params.assignmentId) {
    conditions.push(eq(aiGradingBatches.assignmentId, params.assignmentId));
  }

  const rows = await db
    .select()
    .from(aiGradingBatches)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(aiGradingBatches.startedAt))
    .limit(params.limit ?? 50);

  if (rows.length === 0) return [];

  const uniqueCourseIds = Array.from(new Set(rows.map((r) => r.courseId)));
  const uniqueAssignmentIds = Array.from(new Set(rows.map((r) => r.assignmentId)));

  const [courseRows, assignmentRows] = await Promise.all([
    db
      .select({ id: courses.id, code: courses.code, title: courses.title })
      .from(courses)
      .where(inArray(courses.id, uniqueCourseIds)),
    db
      .select({ id: assignments.id, title: assignments.title })
      .from(assignments)
      .where(inArray(assignments.id, uniqueAssignmentIds)),
  ]);

  const courseMap = new Map(courseRows.map((c) => [c.id, c]));
  const assignmentMap = new Map(assignmentRows.map((a) => [a.id, a]));

  return rows.map((r) => {
    const c = courseMap.get(r.courseId);
    const a = assignmentMap.get(r.assignmentId);
    return mapBatchRow(r, {
      courseCode: c?.code,
      courseTitle: c?.title,
      assignmentTitle: a?.title,
    });
  });
}

export async function getBatchRawWithItems(batchId: string): Promise<{
  batch: typeof aiGradingBatches.$inferSelect;
  items: (typeof aiGradingBatchItems.$inferSelect)[];
} | null> {
  const db = getDb();
  const [batch] = await db
    .select()
    .from(aiGradingBatches)
    .where(eq(aiGradingBatches.id, batchId))
    .limit(1);
  if (!batch) return null;

  const items = await db
    .select()
    .from(aiGradingBatchItems)
    .where(eq(aiGradingBatchItems.batchId, batchId))
    .orderBy(aiGradingBatchItems.requestIndex);

  return { batch, items };
}

export async function getBatchWithItems(batchId: string): Promise<BatchAiJob | null> {
  const raw = await getBatchRawWithItems(batchId);
  if (!raw) return null;

  const db = getDb();
  const enriched = await enrichSingleBatch(raw.batch);
  const subIds = raw.items.map((i) => i.submissionId);
  const studentNameBySubId = new Map<string, string>();

  if (subIds.length > 0) {
    const subRows = await db
      .select({ id: submissions.id, studentId: submissions.studentId })
      .from(submissions)
      .where(inArray(submissions.id, subIds));
    const studentIds = Array.from(new Set(subRows.map((s) => s.studentId)));
    if (studentIds.length > 0) {
      const userRows = await db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, studentIds));
      const userMap = new Map(userRows.map((u) => [u.id, u.name]));
      for (const s of subRows) {
        const name = userMap.get(s.studentId);
        if (name) studentNameBySubId.set(s.id, name);
      }
    }
  }

  return {
    ...enriched,
    items: raw.items.map((item) => mapBatchItemRow(item, studentNameBySubId.get(item.submissionId))),
  };
}

export interface BatchItemSyncOutcome {
  itemId: string;
  submissionId: string;
  status: 'succeeded' | 'failed';
  aiDraft?: AIDraftEvaluation;
  confidenceScore?: number;
  confidenceLevel?: BatchAiConfidenceLevel;
  flags?: BatchAiReviewFlag[];
  inputTokens?: number;
  outputTokens?: number;
  errorMessage?: string;
}

export async function applyBatchSyncResults(params: {
  batchId: string;
  outcomes: BatchItemSyncOutcome[];
  totalInputTokens: number;
  totalOutputTokens: number;
  actualCostUsd: number;
  providerErrorMessage?: string | null;
}): Promise<BatchAiJob | null> {
  const db = getDb();
  const now = new Date();

  const updatedRow = await db.transaction(async (tx) => {
    const [batch] = await tx
      .select()
      .from(aiGradingBatches)
      .where(eq(aiGradingBatches.id, params.batchId))
      .for('update');
    if (!batch) return null;
    if (batch.status === 'cancelled') return batch;

    let succeededCount = 0;
    let failedCount = 0;
    let flaggedCount = 0;

    for (const outcome of params.outcomes) {
      if (outcome.status === 'succeeded' && outcome.aiDraft) {
        const flags = outcome.flags ?? [];

        const [itemRow] = await tx
          .select({
            submissionRevision: aiGradingBatchItems.submissionRevision,
            contentHash: aiGradingBatchItems.contentHash,
          })
          .from(aiGradingBatchItems)
          .where(eq(aiGradingBatchItems.id, outcome.itemId))
          .limit(1);

        // Lock submission before deciding whether to apply the draft.
        // Never touches score, feedback, status, or released!
        const [sub] = await tx
          .select()
          .from(submissions)
          .where(eq(submissions.id, outcome.submissionId))
          .for('update');

        if (sub && sub.status !== 'graded' && !sub.released && sub.score === null) {
          const currentRevision = Array.isArray(sub.revisions) ? sub.revisions.length : 0;
          const currentContentHash = computeSubmissionContentHash({
            textResponse: sub.textResponse,
            attachmentText: sub.attachmentText,
            attachmentName: sub.attachmentName,
            linkUrl: sub.linkUrl,
            elementAnswers: (sub.elementAnswers as Record<string, unknown> | null) ?? undefined,
          });
          const submissionChanged =
            Boolean(itemRow) &&
            (currentRevision !== itemRow.submissionRevision ||
              (Boolean(itemRow.contentHash) && currentContentHash !== itemRow.contentHash));

          if (submissionChanged) {
            failedCount += 1;
            await tx
              .update(aiGradingBatchItems)
              .set({
                status: 'failed',
                inputTokens: outcome.inputTokens ?? 0,
                outputTokens: outcome.outputTokens ?? 0,
                errorMessage: 'Submission changed while batch was running; AI draft was not applied.',
                processedAt: now,
                updatedAt: now,
              })
              .where(eq(aiGradingBatchItems.id, outcome.itemId));
            continue;
          }

          const existingDraft = (sub.aiDraft as AIDraftEvaluation | null) ?? null;
          const mergedDraft = mergeDraftPreservingLecturerDecisions(existingDraft, outcome.aiDraft, {
            textResponse: sub.textResponse,
            attachmentText: sub.attachmentText,
            elementAnswers: (sub.elementAnswers as Record<string, unknown> | null) ?? undefined,
          });

          await tx
            .update(submissions)
            .set({
              aiDraft: mergedDraft,
              updatedAt: now,
            })
            .where(eq(submissions.id, sub.id));
        }

        succeededCount += 1;
        if (flags.length > 0) flaggedCount += 1;

        await tx
          .update(aiGradingBatchItems)
          .set({
            status: 'succeeded',
            confidenceScore: outcome.confidenceScore ?? null,
            confidenceLevel: outcome.confidenceLevel ?? null,
            flags,
            inputTokens: outcome.inputTokens ?? 0,
            outputTokens: outcome.outputTokens ?? 0,
            errorMessage: null,
            processedAt: now,
            updatedAt: now,
          })
          .where(eq(aiGradingBatchItems.id, outcome.itemId));
      } else {
        failedCount += 1;
        await tx
          .update(aiGradingBatchItems)
          .set({
            status: 'failed',
            inputTokens: outcome.inputTokens ?? 0,
            outputTokens: outcome.outputTokens ?? 0,
            errorMessage: (outcome.errorMessage || 'Item failed during batch processing.').slice(0, 500),
            processedAt: now,
            updatedAt: now,
          })
          .where(eq(aiGradingBatchItems.id, outcome.itemId));
      }
    }

    const nextStatus: BatchAiJobStatus =
      failedCount === 0
        ? 'completed'
        : succeededCount > 0
        ? 'partly_failed'
        : 'failed';

    const [updatedBatch] = await tx
      .update(aiGradingBatches)
      .set({
        status: nextStatus,
        succeededCount,
        failedCount,
        flaggedCount,
        actualInputTokens: params.totalInputTokens,
        actualOutputTokens: params.totalOutputTokens,
        actualCostUsd: params.actualCostUsd,
        errorMessage: params.providerErrorMessage ?? (failedCount > 0 && succeededCount === 0 ? 'All items in this batch failed.' : null),
        completedAt: now,
        updatedAt: now,
      })
      .where(eq(aiGradingBatches.id, params.batchId))
      .returning();

    return updatedBatch;
  });

  return updatedRow ? await enrichSingleBatch(updatedRow) : null;
}

export function buildAcceptedGradeFromDraft(
  draft: AIDraftEvaluation,
  rubric: RubricCriterion[],
  maxPoints: number
): { score: number; rubricScores: Record<string, number> | null; feedback: string } {
  const safeMax = Math.max(1, maxPoints || 100);
  if (Array.isArray(draft.rubricSuggestions) && draft.rubricSuggestions.length > 0 && rubric.length > 0) {
    const map = new Map(draft.rubricSuggestions.map((s) => [s.criterionId, s.suggestedPoints]));
    const missing = rubric.filter((c) => {
      if (!map.has(c.id)) return true;
      const val = map.get(c.id);
      return val === null || val === undefined || !Number.isFinite(Number(val));
    });
    if (missing.length > 0) {
      throw Object.assign(
        new Error(
          `Cannot accept AI suggestion: missing score for rubric criteria: ${missing.map((c) => c.title).join(', ')}.`
        ),
        { status: 409 }
      );
    }
    const rubricScores: Record<string, number> = {};
    let total = 0;
    for (const c of rubric) {
      const raw = Number(map.get(c.id));
      const clamped = Math.max(0, Math.min(c.maxPoints, Math.round(raw)));
      rubricScores[c.id] = clamped;
      total += clamped;
    }
    return {
      score: Math.max(0, Math.min(safeMax, total)),
      rubricScores,
      feedback: (draft.summaryFeedback ?? '').trim(),
    };
  }

  const rawScore = Number(draft.suggestedScore ?? 0);
  const clampedTotal = Number.isFinite(rawScore) ? Math.max(0, Math.min(safeMax, Math.round(rawScore))) : 0;
  return {
    score: clampedTotal,
    rubricScores: null,
    feedback: (draft.summaryFeedback ?? '').trim(),
  };
}

/**
 * Accepts a single AI suggestion and saves it as a confirmed UNRELEASED graded draft (released = false).
 */
export async function acceptSubmissionAiSuggestion(params: {
  submissionId: string;
  actor: BatchActor;
}): Promise<Submission | null> {
  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, params.submissionId))
      .for('update');
    if (!existing) return null;

    const draft = (existing.aiDraft as AIDraftEvaluation | null) ?? null;
    if (!draft || draft.reviewStatus === 'discarded') {
      throw Object.assign(new Error('No active AI suggestion found for this submission.'), {
        status: 409,
      });
    }

    const [asg] = await tx
      .select()
      .from(assignments)
      .where(eq(assignments.id, existing.assignmentId))
      .limit(1);
    if (!asg) {
      throw Object.assign(new Error('Assignment not found.'), { status: 404 });
    }

    const rubric = (asg.rubric as RubricCriterion[]) ?? [];
    const { score, rubricScores, feedback } = buildAcceptedGradeFromDraft(
      draft,
      rubric,
      asg.points
    );

    const updatedDraft: AIDraftEvaluation = {
      ...draft,
      approved: true,
      reviewStatus: 'accepted',
      reviewedById: params.actor.id,
      reviewedAt: nowIso,
    };

    const [updated] = await tx
      .update(submissions)
      .set({
        status: 'graded',
        score,
        rubricScores,
        feedback,
        aiFeedback: feedback || null,
          aiFeedbackShown: false,
        gradedAt: nowIso,
        // CRITICAL: Never auto-release when accepting an AI suggestion!
        released: existing.released,
        gradedByAi: true,
        aiDraft: updatedDraft,
        ...getSubmissionAdminStampFields(),
        updatedAt: now,
      })
      .where(eq(submissions.id, existing.id))
      .returning();

    await appendAudit(
      {
        category: 'grades',
        actorId: params.actor.id,
        actorName: params.actor.name,
        actorRole: params.actor.role,
        action: 'Accepted AI Pre-Grading Suggestion (Draft)',
        target: `${existing.id} · ${existing.assignmentId}`,
        targetId: existing.id,
        courseId: existing.courseId,
        details: `Accepted AI draft score ${score}/${asg.points} as unreleased draft (model=${draft.modelUsed ?? DEFAULT_BATCH_MODEL}, batchId=${draft.batchId ?? 'single'}).`,
      },
      tx
    );

    return updated ? mapSubmissionRow(updated, false) : null;
  });
}

/**
 * Discards an AI suggestion on a submission without grading or releasing anything.
 */
export async function discardSubmissionAiSuggestion(params: {
  submissionId: string;
  actor: BatchActor;
}): Promise<Submission | null> {
  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, params.submissionId))
      .for('update');
    if (!existing) return null;

    const draft = (existing.aiDraft as AIDraftEvaluation | null) ?? null;
    if (!draft) {
      return mapSubmissionRow(existing, false);
    }

    const updatedDraft: AIDraftEvaluation = {
      ...draft,
      approved: false,
      reviewStatus: 'discarded',
      reviewedById: params.actor.id,
      reviewedAt: nowIso,
    };

    const [updated] = await tx
      .update(submissions)
      .set({
        aiDraft: updatedDraft,
        ...getSubmissionAdminStampFields(),
        updatedAt: now,
      })
      .where(eq(submissions.id, existing.id))
      .returning();

    await appendAudit(
      {
        category: 'ai',
        actorId: params.actor.id,
        actorName: params.actor.name,
        actorRole: params.actor.role,
        action: 'Discarded AI Pre-Grading Suggestion',
        target: `${existing.id} · ${existing.assignmentId}`,
        targetId: existing.id,
        courseId: existing.courseId,
        details: `Discarded AI suggestion (batchId=${draft.batchId ?? 'single'}, model=${draft.modelUsed ?? DEFAULT_BATCH_MODEL}).`,
      },
      tx
    );

    return updated ? mapSubmissionRow(updated, false) : null;
  });
}

/**
 * Accepts all high-confidence, unflagged pending AI suggestions for an assignment
 * as confirmed UNRELEASED graded drafts (released = false).
 */
export async function acceptAllHighConfidenceForAssignment(params: {
  courseId: string;
  assignmentId: string;
  actor: BatchActor;
  /** Optional class scope: 'unassigned' or a section id. Omit for the whole assignment. */
  sectionId?: string | null;
}): Promise<{
  acceptedCount: number;
  skippedCount: number;
  updatedSubmissions: Submission[];
}> {
  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();
  const scope = params.sectionId
    ? await resolveSectionStudentScope(params.courseId, params.sectionId)
    : null;

  return await db.transaction(async (tx) => {
    const [asg] = await tx
      .select()
      .from(assignments)
      .where(and(eq(assignments.id, params.assignmentId), eq(assignments.courseId, params.courseId)))
      .limit(1);
    if (!asg) {
      throw Object.assign(new Error('Assignment not found.'), { status: 404 });
    }

    const allRows = await tx
      .select()
      .from(submissions)
      .where(
        and(
          eq(submissions.assignmentId, params.assignmentId),
          eq(submissions.courseId, params.courseId)
        )
      )
      .for('update');
    const rows = scope ? allRows.filter((r) => scope.studentIds.has(r.studentId)) : allRows;

    const rubric = (asg.rubric as RubricCriterion[]) ?? [];
    const updatedSubmissions: Submission[] = [];
    let skippedCount = 0;
    const batchIds = new Set<string>();

    for (const row of rows) {
      const draft = (row.aiDraft as AIDraftEvaluation | null) ?? null;
      if (!draft || draft.reviewStatus === 'discarded' || draft.reviewStatus === 'accepted' || draft.reviewStatus === 'edited') {
        continue;
      }
      if (row.status === 'graded' || row.released) {
        skippedCount += 1;
        continue;
      }
      if (!isHighConfidenceSuggestion(draft)) {
        skippedCount += 1;
        continue;
      }

      let accepted: { score: number; rubricScores: Record<string, number> | null; feedback: string };
      try {
        accepted = buildAcceptedGradeFromDraft(draft, rubric, asg.points);
      } catch (err) {
        if ((err as { status?: number })?.status === 409) {
          skippedCount += 1;
          continue;
        }
        throw err;
      }
      const { score, rubricScores, feedback } = accepted;
      if (draft.batchId) batchIds.add(draft.batchId);

      const updatedDraft: AIDraftEvaluation = {
        ...draft,
        approved: true,
        reviewStatus: 'accepted',
        reviewedById: params.actor.id,
        reviewedAt: nowIso,
      };

      const [updated] = await tx
        .update(submissions)
        .set({
          status: 'graded',
          score,
          rubricScores,
          feedback,
          aiFeedback: feedback || null,
          aiFeedbackShown: false,
          gradedAt: nowIso,
          // CRITICAL: Always keep unreleased until lecturer explicitly releases!
          released: false,
          gradedByAi: true,
          aiDraft: updatedDraft,
          ...getSubmissionAdminStampFields(),
          updatedAt: now,
        })
        .where(eq(submissions.id, row.id))
        .returning();

      if (updated) {
        updatedSubmissions.push(mapSubmissionRow(updated, false));
      }
    }

    if (updatedSubmissions.length > 0) {
      await appendAudit(
        {
          category: 'grades',
          actorId: params.actor.id,
          actorName: params.actor.name,
          actorRole: params.actor.role,
          action: 'Bulk Accepted High-Confidence AI Suggestions (Drafts)',
          target: params.assignmentId,
          targetId: params.assignmentId,
          courseId: params.courseId,
          details: `Accepted ${updatedSubmissions.length} high-confidence AI suggestion(s) as unreleased drafts; ${skippedCount} skipped (flagged or lower confidence).${scope ? ` Class: ${scope.sectionName ?? 'unassigned'}.` : ''} Batches: ${Array.from(batchIds).join(', ') || 'n/a'}.`,
        },
        tx
      );
    }

    return {
      acceptedCount: updatedSubmissions.length,
      skippedCount,
      updatedSubmissions,
    };
  });
}

export async function getAdminBatchOverview(): Promise<BatchAiAdminOverview> {
  const db = getDb();
  const usageDay = getUtcUsageDay();

  const [limitRows, allBatches, courseRows, lecturerRows] = await Promise.all([
    db.select().from(aiBatchLimits),
    listBatches({ limit: 100 }),
    db.select({ id: courses.id, code: courses.code, title: courses.title }).from(courses),
    db
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users)
      .where(inArray(users.role, ['dosen', 'admin'])),
  ]);

  const courseNameMap = new Map(courseRows.map((c) => [c.id, `${c.code} · ${c.title}`]));
  const lecturerNameMap = new Map(lecturerRows.map((u) => [u.id, u.name]));

  const globalRow = limitRows.find((r) => r.scope === 'global');
  const overrides: BatchAiLimitOverride[] = limitRows
    .filter((r) => r.scope === 'course' || r.scope === 'lecturer')
    .filter((r) => Boolean(r.targetId))
    .map((r) => ({
      id: r.id,
      scope: r.scope as 'course' | 'lecturer',
      targetId: r.targetId!,
      targetLabel:
        r.scope === 'course'
          ? courseNameMap.get(r.targetId!) ?? r.targetId!
          : lecturerNameMap.get(r.targetId!) ?? r.targetId!,
      dailyItemLimit: r.dailyItemLimit,
      updatedAt: r.updatedAt.toISOString(),
    }));

  const limits: BatchAiLimitsConfig = {
    defaultCourseDailyLimit: globalRow?.courseDailyLimit ?? DEFAULT_COURSE_DAILY_LIMIT,
    defaultLecturerDailyLimit: globalRow?.lecturerDailyLimit ?? DEFAULT_LECTURER_DAILY_LIMIT,
    overrides,
  };

  let totalItemsProcessed = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalEstimatedCostUsd = 0;
  let totalActualCostUsd = 0;

  for (const b of allBatches) {
    totalItemsProcessed += b.totalItems;
    totalInputTokens += b.actualInputTokens || b.estimatedInputTokens;
    totalOutputTokens += b.actualOutputTokens || b.estimatedOutputTokens;
    totalEstimatedCostUsd += b.estimatedCostUsd;
    totalActualCostUsd += b.actualCostUsd || b.estimatedCostUsd;
  }

  return {
    limits,
    totals: {
      batchCount: allBatches.length,
      totalItemsProcessed,
      totalInputTokens,
      totalOutputTokens,
      totalEstimatedCostUsd: Math.round(totalEstimatedCostUsd * 1_000_000) / 1_000_000,
      totalActualCostUsd: Math.round(totalActualCostUsd * 1_000_000) / 1_000_000,
    },
    recentBatches: allBatches,
    courses: courseRows.map((c) => ({ id: c.id, code: c.code, title: c.title })),
    lecturers: lecturerRows.map((u) => ({ id: u.id, name: u.name })),
  };
}

export async function saveAdminBatchLimits(
  input: {
    defaultCourseDailyLimit: number;
    defaultLecturerDailyLimit: number;
    overrides: { scope: 'course' | 'lecturer'; targetId: string; dailyItemLimit: number }[];
  },
  actor: BatchActor
): Promise<BatchAiLimitsConfig> {
  const db = getDb();
  const now = new Date();

  const safeCourseLimit = Math.max(1, Math.min(100_000, Math.round(input.defaultCourseDailyLimit)));
  const safeLecturerLimit = Math.max(1, Math.min(100_000, Math.round(input.defaultLecturerDailyLimit)));

  const dedupedOverrides = new Map<string, { scope: 'course' | 'lecturer'; targetId: string; dailyItemLimit: number }>();
  for (const ov of input.overrides) {
    if ((ov.scope !== 'course' && ov.scope !== 'lecturer') || !ov.targetId.trim()) continue;
    const key = `${ov.scope}:${ov.targetId.trim()}`;
    dedupedOverrides.set(key, {
      scope: ov.scope,
      targetId: ov.targetId.trim(),
      dailyItemLimit: Math.max(1, Math.min(100_000, Math.round(ov.dailyItemLimit))),
    });
  }

  await db.transaction(async (tx) => {
    await tx
      .insert(aiBatchLimits)
      .values({
        id: GLOBAL_LIMIT_ROW_ID,
        scope: 'global',
        targetId: null,
        courseDailyLimit: safeCourseLimit,
        lecturerDailyLimit: safeLecturerLimit,
        dailyItemLimit: safeCourseLimit,
        updatedById: actor.id,
        updatedByName: actor.name,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: aiBatchLimits.id,
        set: {
          courseDailyLimit: safeCourseLimit,
          lecturerDailyLimit: safeLecturerLimit,
          dailyItemLimit: safeCourseLimit,
          updatedById: actor.id,
          updatedByName: actor.name,
          updatedAt: now,
        },
      });

    // Replace non-global overrides cleanly
    await tx.delete(aiBatchLimits).where(ne(aiBatchLimits.scope, 'global'));

    const overrideValues = Array.from(dedupedOverrides.values()).map((ov) => ({
      id: `limit-${ov.scope}-${ov.targetId}`,
      scope: ov.scope,
      targetId: ov.targetId,
      courseDailyLimit: safeCourseLimit,
      lecturerDailyLimit: safeLecturerLimit,
      dailyItemLimit: ov.dailyItemLimit,
      updatedById: actor.id,
      updatedByName: actor.name,
      createdAt: now,
      updatedAt: now,
    }));

    if (overrideValues.length > 0) {
      await tx.insert(aiBatchLimits).values(overrideValues);
    }

    await appendAudit(
      {
        category: 'admin',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'Updated Batch AI Pre-Grading Limits',
        target: 'ai_batch_limits',
        targetId: GLOBAL_LIMIT_ROW_ID,
        details: `Defaults set to ${safeCourseLimit} items/course/day and ${safeLecturerLimit} items/lecturer/day with ${overrideValues.length} override(s).`,
      },
      tx
    );
  });

  const overview = await getAdminBatchOverview();
  return overview.limits;
}
