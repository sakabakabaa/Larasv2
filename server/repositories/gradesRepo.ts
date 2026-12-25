import { aiPartOfFeedback } from '../../src/shared/aiComments.ts';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { assignments, gradeReleases, submissions } from '../db/schema.ts';
import type {
  AIDraftEvaluation,
  GradeReleaseAction,
  GradeReleaseRecord,
  RubricCriterion,
  Submission,
} from '../../src/types/lms.ts';
import { mapSubmissionRow } from './submissionsRepo.ts';
import {
  checkSubmissionPublishReadiness,
  computeRubricHash,
  evaluateAiDraftStaleness,
  rubricScoresEqual,
  validateNumericScore,
  validateRubricAndTotal,
} from '../../src/shared/gradingRules.ts';
import { appendAudit } from './auditRepo.ts';
import { getActedByAdminStamp, getSubmissionAdminStampFields } from '../requestContext.ts';

export const BATCH_RELEASE_CAP = 300;

export async function insertGradeReleaseRecord(
  executor: Pick<ReturnType<typeof getDb>, 'insert'>,
  params: {
    id?: string;
    courseId: string;
    assignmentId: string | null;
    assignmentTitle: string;
    count: number;
    releasedById: string | null;
    releasedBy: string;
    action: GradeReleaseAction;
    details: string;
    actedByAdminId?: string | null;
    actedByAdminName?: string | null;
    now?: Date;
  }
): Promise<GradeReleaseRecord> {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const relId = params.id ?? `rel-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const adminStamp = getActedByAdminStamp({
    actedByAdminId: params.actedByAdminId,
    actedByAdminName: params.actedByAdminName,
  });

  await executor.insert(gradeReleases).values({
    id: relId,
    courseId: params.courseId,
    assignmentId: params.assignmentId,
    assignmentTitle: params.assignmentTitle,
    count: params.count,
    releasedById: params.releasedById,
    releasedBy: params.releasedBy,
    releasedAtLabel: nowIso,
    releasedAt: now,
    action: params.action,
    details: params.details,
    actedByAdminId: adminStamp.actedByAdminId,
    actedByAdminName: adminStamp.actedByAdminName,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id: relId,
    courseId: params.courseId,
    assignmentTitle: params.assignmentTitle,
    count: params.count,
    releasedBy: params.releasedBy,
    releasedAt: nowIso,
    action: params.action,
    details: params.details,
  };
}

export function isAiDraftStale(
  draft: AIDraftEvaluation,
  submissionRevisionCount: number,
  rubricUpdatedAt: Date,
  now = new Date(),
  hashes?: { currentContentHash?: string; currentRubricHash?: string }
): boolean {
  return evaluateAiDraftStaleness({
    draft,
    submissionRevisionCount,
    currentContentHash: hashes?.currentContentHash,
    currentRubricHash: hashes?.currentRubricHash,
    rubricUpdatedAt,
    now,
  }).stale;
}

export async function listGradeReleasesForCourses(
  courseIds: string[]
): Promise<GradeReleaseRecord[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const rows = await db
    .select()
    .from(gradeReleases)
    .where(inArray(gradeReleases.courseId, courseIds))
    .orderBy(desc(gradeReleases.releasedAt));

  return rows.map((r) => ({
    id: r.id,
    courseId: r.courseId,
    assignmentTitle: r.assignmentTitle,
    count: r.count,
    releasedBy: r.releasedBy,
    // G5: Store and expose real ISO timestamp (not locale string)
    releasedAt: r.releasedAt.toISOString(),
    action: (r.action as GradeReleaseAction) || 'publish',
    details: r.details ?? undefined,
  }));
}

export async function gradeSubmissionRecord(params: {
  submissionId: string;
  score: number;
  rubricScores?: Record<string, number>;
  feedback: string;
  releaseNow: boolean;
  releasedById: string;
  releasedByName: string;
  gradedByAi?: boolean;
}): Promise<{ submission: Submission; releaseRecord?: GradeReleaseRecord } | null> {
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

    const [asg] = await tx
      .select()
      .from(assignments)
      .where(eq(assignments.id, existing.assignmentId))
      .limit(1);
    if (!asg) {
      throw Object.assign(new Error('Assignment not found.'), { status: 404 });
    }

    const effectiveRubricScores =
      params.rubricScores !== undefined
        ? params.rubricScores
        : ((existing.rubricScores as Record<string, number> | null) ?? null);

    const scoreChanged = existing.score !== params.score;
    const feedbackChanged = (existing.feedback ?? '') !== params.feedback;
    const rubricChanged = !rubricScoresEqual(
      (existing.rubricScores as Record<string, number> | null) ?? null,
      effectiveRubricScores
    );

    const isReleasedFeedbackOnlyEdit =
      Boolean(existing.released) && !scoreChanged && !rubricChanged;
    const requiresPublishReadiness = params.releaseNow || existing.released;
    const shouldCheckDraftAndPendingReadiness =
      requiresPublishReadiness && !isReleasedFeedbackOnlyEdit;

    const rubric = (asg.rubric as RubricCriterion[]) ?? [];
    const rubricValidation = validateRubricAndTotal({
      score: params.score,
      rubric,
      rubricScores: effectiveRubricScores,
      maxPoints: asg.points,
      requireAllCriteria: requiresPublishReadiness,
    });
    if (!rubricValidation.ok) {
      throw Object.assign(new Error(rubricValidation.error || 'Invalid grade score.'), {
        status: 400,
      });
    }

    const existingDraft = existing.aiDraft as AIDraftEvaluation | null;
    if (shouldCheckDraftAndPendingReadiness) {
      const readiness = checkSubmissionPublishReadiness({
        submission: {
          score: params.score,
          overrideScore: existing.overrideScore,
          rubricScores: effectiveRubricScores,
          revisions: existing.revisions as unknown[],
          textResponse: existing.textResponse,
          elementAnswers: (existing.elementAnswers as Record<string, unknown> | null) ?? undefined,
          attachmentText: existing.attachmentText,
          attachmentName: existing.attachmentName,
          linkUrl: existing.linkUrl,
          aiDraft: existingDraft,
        },
        assignment: {
          points: asg.points,
          rubric,
          updatedAt: asg.updatedAt,
          rubricHash: computeRubricHash(rubric),
        },
        now,
      });
      if (!readiness.ready) {
        const statusCode =
          readiness.isStale || readiness.pendingFindingsCount > 0 ? 409 : 400;
        throw Object.assign(new Error(readiness.reasons[0] || 'Submission is not ready to publish.'), {
          status: statusCode,
        });
      }
    }

    // G2: Saving a draft grade does NOT blindly mark a single-submission findings AI draft as approved.
    // Only mark approved on actual publish/readiness check (when zero pending findings remain),
    // OR when the lecturer explicitly saves edits over a pending Batch AI pre-grading suggestion.
    let nextDraft = existingDraft;
    if (existingDraft) {
      if (existingDraft.source === 'batch_ai' && existingDraft.reviewStatus === 'pending') {
        nextDraft = {
          ...existingDraft,
          approved: true,
          reviewStatus: 'edited',
          reviewedById: params.releasedById,
          reviewedAt: nowIso,
        };
      } else if (shouldCheckDraftAndPendingReadiness) {
        nextDraft = { ...existingDraft, approved: true };
      }
    }

    const shouldRelease = params.releaseNow || existing.released;
    const newlyReleased = params.releaseNow && !existing.released;
    const editedWhileReleased = existing.released && (
      scoreChanged ||
      feedbackChanged ||
      rubricChanged
    );
    const nextAiFeedback = params.gradedByAi
      ? params.feedback || null
      : aiPartOfFeedback(params.feedback, existing, [existingDraft]);
    const isAiImport = Boolean(params.gradedByAi && !params.releaseNow && !existing.released);

    const [updated] = await tx
      .update(submissions)
      .set({
        status: 'graded',
        score: params.score,
        rubricScores: effectiveRubricScores,
        feedback: params.feedback,
        aiFeedback: nextAiFeedback,
        // Showing the AI part was a choice about exactly that text.
        aiFeedbackShown: existing.aiFeedbackShown && nextAiFeedback === existing.aiFeedback,
        gradedAt: nowIso,
        released: shouldRelease,
        releasedAt: newlyReleased || (params.releaseNow && existing.released) ? now : existing.releasedAt,
        releasedAtLabel: newlyReleased || (params.releaseNow && existing.released) ? nowIso : existing.releasedAtLabel,
        aiDraft: nextDraft,
        // Preserve AI attribution on AI imports; clear it once a lecturer changes score, rubric, or feedback.
        ...(isAiImport
          ? { gradedByAi: true }
          : scoreChanged || feedbackChanged || rubricChanged
          ? { gradedByAi: false }
          : {}),
        ...getSubmissionAdminStampFields(),
        updatedAt: now,
      })
      .where(eq(submissions.id, existing.id))
      .returning();

    let releaseRecord: GradeReleaseRecord | undefined;
    if (newlyReleased || editedWhileReleased) {
      const action: GradeReleaseAction = newlyReleased
        ? 'publish'
        : params.releaseNow
        ? 'republish'
        : 'post_release_edit';
      const title = asg.title;
      const details =
        action === 'publish'
          ? `Published score ${params.score}/${asg.points}.`
          : `Updated released grade from ${existing.score ?? '—'} to ${params.score}/${asg.points}.`;

      releaseRecord = await insertGradeReleaseRecord(tx, {
        courseId: existing.courseId,
        assignmentId: existing.assignmentId,
        assignmentTitle: title,
        count: 1,
        releasedById: params.releasedById,
        releasedBy: params.releasedByName,
        action,
        details,
        now,
      });
    }

    const auditAction = isAiImport
      ? 'Imported AI Draft Grade'
      : params.releaseNow
      ? existing.released
        ? 'Republished Edited Submission Grade'
        : 'Graded & Released Submission'
      : existing.released
      ? 'Edited Released Grade'
      : 'Saved Draft Grade';

    const truncateFeedback = (value: string | null | undefined) => (value ?? '').slice(0, 200);

    await appendAudit(
      {
        category: 'grades',
        actorId: params.releasedById,
        actorName: isAiImport ? 'LARAS AI' : params.releasedByName,
        actorRole: isAiImport ? 'ai' : 'dosen',
        action: auditAction,
        target: `${existing.studentId} · ${existing.assignmentId}`,
        targetId: existing.id,
        courseId: existing.courseId,
        details: `Before: ${JSON.stringify({
          score: existing.score,
          overrideScore: existing.overrideScore,
          rubricScores: existing.rubricScores ?? null,
          ...(auditAction === 'Edited Released Grade'
            ? { feedback: truncateFeedback(existing.feedback) }
            : {}),
        })}. After: ${JSON.stringify({
          score: params.score,
          overrideScore: existing.overrideScore,
          rubricScores: effectiveRubricScores,
          ...(auditAction === 'Edited Released Grade'
            ? { feedback: truncateFeedback(params.feedback) }
            : {}),
        })}. feedbackChanged: ${feedbackChanged}, rubricChanged: ${rubricChanged}. Reason: ${
          isAiImport
            ? `AI grading import (imported by ${params.releasedByName}).`
            : 'lecturer grading.'
        }`,
      },
      tx
    );

    return {
      submission: mapSubmissionRow(updated, false),
      releaseRecord,
    };
  });
}

export async function overrideSubmissionGradeRecord(params: {
  submissionId: string;
  overrideScore: number;
  reason: string;
  actorId?: string;
  actorName?: string;
}): Promise<{ submission: Submission; releaseRecord?: GradeReleaseRecord } | null> {
  const db = getDb();
  const now = new Date();

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, params.submissionId))
      .for('update');
    if (!existing) return null;

    if (existing.status !== 'graded' || existing.score === null || existing.score === undefined) {
      throw Object.assign(
        new Error('Submission must be graded before applying a score override.'),
        { status: 409 }
      );
    }

    const [asg] = await tx
      .select()
      .from(assignments)
      .where(eq(assignments.id, existing.assignmentId))
      .limit(1);
    if (!asg) {
      throw Object.assign(new Error('Assignment not found.'), { status: 404 });
    }

    const check = validateNumericScore(params.overrideScore, asg.points, 'Override score');
    if (!check.ok) {
      throw Object.assign(new Error(check.error || 'Override score out of bounds.'), { status: 400 });
    }

    const [updated] = await tx
      .update(submissions)
      .set({
        overrideScore: params.overrideScore,
        overrideReason: params.reason,
        // A lecturer override means the lecturer, not the AI, decided this grade.
        gradedByAi: false,
        // The score is the lecturer's now; the feedback is still who wrote it.
        aiFeedback: aiPartOfFeedback(existing.feedback, existing, []),
        ...getSubmissionAdminStampFields(),
        updatedAt: now,
      })
      .where(eq(submissions.id, params.submissionId))
      .returning();

    let releaseRecord: GradeReleaseRecord | undefined;
    if (existing.released) {
      const details = `Override on released grade: ${existing.overrideScore ?? existing.score ?? '—'} -> ${params.overrideScore}/${asg.points} (${params.reason}).`;
      releaseRecord = await insertGradeReleaseRecord(tx, {
        courseId: existing.courseId,
        assignmentId: existing.assignmentId,
        assignmentTitle: asg.title,
        count: 1,
        releasedById: params.actorId ?? null,
        releasedBy: params.actorName ?? 'Lecturer',
        action: 'post_release_edit',
        details,
        now,
      });
    }

    if (updated) {
      await appendAudit(
        {
          category: 'grades',
          actorId: params.actorId ?? null,
          actorName: params.actorName ?? 'Lecturer',
          actorRole: 'dosen',
          action: 'Manual Grade Override',
          target: `${existing.studentId} · ${existing.assignmentId}`,
          targetId: existing.id,
          courseId: existing.courseId,
          details: `Before: ${JSON.stringify({ overrideScore: existing.overrideScore ?? null })}. After: ${JSON.stringify({ overrideScore: params.overrideScore })}. Reason: ${params.reason}`,
        },
        tx
      );
    }

    return updated ? { submission: mapSubmissionRow(updated, false), releaseRecord } : null;
  });
}

/**
 * Transactionally releases a single graded submission using SELECT ... FOR UPDATE
 * enforcing score, rubric criteria completeness, staleness, and pending AI finding checks.
 */
export async function releaseSingleSubmissionAtomic(params: {
  submissionId: string;
  releasedById: string;
  releasedByName: string;
  republish?: boolean;
}): Promise<{
  submission: Submission;
  releaseRecord?: GradeReleaseRecord;
  alreadyReleased: boolean;
} | null> {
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

    if (existing.released && !params.republish) {
      return {
        submission: mapSubmissionRow(existing, false),
        alreadyReleased: true,
      };
    }

    if (existing.status !== 'graded') {
      throw Object.assign(new Error('Submission must be graded before releasing.'), {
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
    const existingDraft = existing.aiDraft as AIDraftEvaluation | null;
    const readiness = checkSubmissionPublishReadiness({
      submission: {
        score: existing.score,
        overrideScore: existing.overrideScore,
        rubricScores: (existing.rubricScores as Record<string, number> | null) ?? null,
        revisions: existing.revisions as unknown[],
        textResponse: existing.textResponse,
        elementAnswers: (existing.elementAnswers as Record<string, unknown> | null) ?? undefined,
        attachmentText: existing.attachmentText,
        attachmentName: existing.attachmentName,
        linkUrl: existing.linkUrl,
        aiDraft: existingDraft,
      },
      assignment: {
        points: asg.points,
        rubric,
        updatedAt: asg.updatedAt,
        rubricHash: computeRubricHash(rubric),
      },
      now,
    });

    if (!readiness.ready) {
      const statusCode = readiness.isStale || readiness.pendingFindingsCount > 0 ? 409 : 400;
      throw Object.assign(new Error(readiness.reasons[0] || 'Submission is not ready to publish.'), {
        status: statusCode,
      });
    }

    const nextDraft = existingDraft ? { ...existingDraft, approved: true } : null;
    const action: GradeReleaseAction = existing.released ? 'republish' : 'publish';

    const [updated] = await tx
      .update(submissions)
      .set({
        released: true,
        releasedAt: now,
        releasedAtLabel: nowIso,
        aiDraft: nextDraft,
        ...getSubmissionAdminStampFields(),
        updatedAt: now,
      })
      .where(eq(submissions.id, existing.id))
      .returning();

    const details =
      action === 'republish'
        ? `Republished grade ${existing.overrideScore ?? existing.score}/${asg.points}.`
        : `Published grade ${existing.overrideScore ?? existing.score}/${asg.points}.`;

    const releaseRecord = await insertGradeReleaseRecord(tx, {
      courseId: existing.courseId,
      assignmentId: existing.assignmentId,
      assignmentTitle: asg.title,
      count: 1,
      releasedById: params.releasedById,
      releasedBy: params.releasedByName,
      action,
      details,
      now,
    });

    await appendAudit(
      {
        category: 'grades',
        actorId: params.releasedById,
        actorName: params.releasedByName,
        actorRole: 'dosen',
        action: params.republish ? 'Republished Submission Grade' : 'Released Submission Grade',
        target: `${existing.studentId} · ${existing.assignmentId}`,
        targetId: existing.id,
        courseId: existing.courseId,
        details: params.republish
          ? `Republished grade ${existing.overrideScore ?? existing.score ?? 'null'}.`
          : `Before: {"released":false,"score":${existing.overrideScore ?? existing.score ?? 'null'}}. After: {"released":true,"score":${existing.overrideScore ?? existing.score ?? 'null'}}.`,
      },
      tx
    );

    return {
      submission: mapSubmissionRow(updated, false),
      releaseRecord,
      alreadyReleased: false,
    };
  });
}

/**
 * G5: Unreleases a previously published submission and records the action in grade_releases.
 */
export async function unreleaseSingleSubmissionAtomic(params: {
  submissionId: string;
  actorId: string;
  actorName: string;
  reason?: string;
}): Promise<{
  submission: Submission;
  releaseRecord?: GradeReleaseRecord;
  alreadyUnreleased: boolean;
} | null> {
  const db = getDb();
  const now = new Date();

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, params.submissionId))
      .for('update');
    if (!existing) return null;

    if (!existing.released) {
      return {
        submission: mapSubmissionRow(existing, false),
        alreadyUnreleased: true,
      };
    }

    const [asg] = await tx
      .select({ title: assignments.title })
      .from(assignments)
      .where(eq(assignments.id, existing.assignmentId))
      .limit(1);

    const [updated] = await tx
      .update(submissions)
      .set({
        released: false,
        releasedAt: null,
        releasedAtLabel: null,
        ...getSubmissionAdminStampFields(),
        updatedAt: now,
      })
      .where(eq(submissions.id, existing.id))
      .returning();

    const title = asg?.title ?? 'Assignment';
    const cleanReason = params.reason?.trim();
    const details = cleanReason
      ? `Unreleased grade: ${cleanReason}`
      : 'Unreleased grade from student view.';

    const releaseRecord = await insertGradeReleaseRecord(tx, {
      courseId: existing.courseId,
      assignmentId: existing.assignmentId,
      assignmentTitle: title,
      count: 1,
      releasedById: params.actorId,
      releasedBy: params.actorName,
      action: 'unrelease',
      details,
      now,
    });

    await appendAudit(
      {
        category: 'grades',
        actorId: params.actorId,
        actorName: params.actorName,
        actorRole: 'dosen',
        action: 'Unreleased Submission Grade',
        target: `${existing.studentId} · ${existing.assignmentId}`,
        targetId: existing.id,
        courseId: existing.courseId,
        details: cleanReason
          ? `Unreleased grade from student view. Reason: ${cleanReason}`
          : 'Unreleased grade from student view.',
      },
      tx
    );

    return {
      submission: mapSubmissionRow(updated, false),
      releaseRecord,
      alreadyUnreleased: false,
    };
  });
}

export interface BatchReleaseItemResult {
  submissionId: string;
  studentId: string;
  status: 'released' | 'skipped' | 'failed';
  reason?: string;
}

type GradesDbTx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

function chunkArray<T>(items: T[], size: number): T[][] {
  if (items.length <= size) return items.length > 0 ? [items] : [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/** Whether this graded hand-in may be shown to the student now, and if not, why. */
export function readinessToPublish(
  row: typeof submissions.$inferSelect,
  asg: Pick<typeof assignments.$inferSelect, 'points' | 'rubric' | 'updatedAt'>,
  options: { approvePendingFindings?: boolean; now?: Date } = {}
) {
  const rubric = (asg.rubric as RubricCriterion[]) ?? [];
  return checkSubmissionPublishReadiness({
    submission: {
      score: row.score,
      overrideScore: row.overrideScore,
      rubricScores: (row.rubricScores as Record<string, number> | null) ?? null,
      revisions: row.revisions as unknown[],
      textResponse: row.textResponse,
      elementAnswers: (row.elementAnswers as Record<string, unknown> | null) ?? undefined,
      attachmentText: row.attachmentText,
      attachmentName: row.attachmentName,
      linkUrl: row.linkUrl,
      aiDraft: (row.aiDraft as AIDraftEvaluation | null) ?? null,
    },
    assignment: { points: asg.points, rubric, updatedAt: asg.updatedAt, rubricHash: computeRubricHash(rubric) },
    approvePendingFindings: Boolean(options.approvePendingFindings),
    now: options.now,
  });
}

async function releaseCandidateTargetsInTx(
  tx: GradesDbTx,
  params: {
    targets: (typeof submissions.$inferSelect)[];
    assignmentById: Map<string, typeof assignments.$inferSelect>;
    approvePendingFindings?: boolean;
    continueOnError?: boolean;
    releasedById: string;
    releasedByName: string;
    now: Date;
    nowIso: string;
  }
): Promise<{
  updatedRows: (typeof submissions.$inferSelect)[];
  results: BatchReleaseItemResult[];
  skippedCount: number;
  failedCount: number;
}> {
  const readyTargets: Array<{
    row: typeof submissions.$inferSelect;
    nextDraft: AIDraftEvaluation | null;
  }> = [];
  const results: BatchReleaseItemResult[] = [];
  let skippedCount = 0;
  let failedCount = 0;

  for (const target of params.targets) {
    const asg = params.assignmentById.get(target.assignmentId);
    if (!asg) {
      failedCount++;
      results.push({
        submissionId: target.id,
        studentId: target.studentId,
        status: 'failed',
        reason: 'Assignment not found.',
      });
      if (!params.continueOnError) {
        throw Object.assign(new Error('Assignment not found for submission.'), { status: 404 });
      }
      continue;
    }

    const draft = (target.aiDraft as AIDraftEvaluation | null) ?? null;
    const readiness = readinessToPublish(target, asg, params);

    if (!readiness.ready) {
      if (!params.continueOnError) {
        const statusCode = readiness.isStale || readiness.pendingFindingsCount > 0 ? 409 : 400;
        throw Object.assign(
          new Error(
            readiness.isStale
              ? 'One or more submissions have a stale AI draft because the submission or rubric changed. Regenerate stale drafts before batch releasing.'
              : readiness.reasons[0] || 'One or more submissions are not ready to publish.'
          ),
          { status: statusCode }
        );
      }
      skippedCount++;
      results.push({
        submissionId: target.id,
        studentId: target.studentId,
        status: 'skipped',
        reason: readiness.reasons[0] || 'Not ready to publish.',
      });
      continue;
    }

    let nextDraft: AIDraftEvaluation | null = draft;
    if (draft) {
      const nextFindings = Array.isArray(draft.findings)
        ? draft.findings.map((f) =>
            params.approvePendingFindings && f.status === 'pending'
              ? { ...f, status: 'approved' as const }
              : f
          )
        : draft.findings;
      nextDraft = {
        ...draft,
        ...(nextFindings ? { findings: nextFindings } : {}),
        approved: true,
      };
    }

    readyTargets.push({ row: target, nextDraft });
  }

  const updatedRows: (typeof submissions.$inferSelect)[] = [];
  for (const item of readyTargets) {
    try {
      const [updated] = await tx
        .update(submissions)
        .set({
          released: true,
          releasedAt: params.now,
          releasedAtLabel: params.nowIso,
          aiDraft: item.nextDraft,
          ...getSubmissionAdminStampFields(),
          updatedAt: params.now,
        })
        .where(eq(submissions.id, item.row.id))
        .returning();
      if (updated) {
        updatedRows.push(updated);
        results.push({
          submissionId: item.row.id,
          studentId: item.row.studentId,
          status: 'released',
        });
      }
    } catch (err) {
      failedCount++;
      results.push({
        submissionId: item.row.id,
        studentId: item.row.studentId,
        status: 'failed',
        reason: err instanceof Error ? err.message : 'Failed to publish.',
      });
      if (!params.continueOnError) throw err;
    }
  }

  return { updatedRows, results, skippedCount, failedCount };
}

async function recordReleaseAuditsInTx(
  tx: GradesDbTx,
  params: {
    updatedRows: (typeof submissions.$inferSelect)[];
    assignmentById: Map<string, typeof assignments.$inferSelect>;
    assignmentId?: string;
    courseId?: string;
    titleOverride?: string;
    skippedCount: number;
    failedCount: number;
    releasedById: string;
    releasedByName: string;
    now: Date;
  }
): Promise<GradeReleaseRecord | undefined> {
  if (params.updatedRows.length === 0) return undefined;

  let title = params.titleOverride ?? 'Batch Grade Release';
  if (!params.titleOverride && params.assignmentId) {
    const asg = params.assignmentById.get(params.assignmentId);
    if (asg) title = asg.title;
  }

  const rowsByCourse = new Map<string, (typeof submissions.$inferSelect)[]>();
  for (const row of params.updatedRows) {
    const effective = row.overrideScore ?? row.score ?? null;
    await appendAudit(
      {
        category: 'grades',
        actorId: params.releasedById,
        actorName: params.releasedByName,
        actorRole: 'dosen',
        action: 'Released Submission Grade',
        target: `${row.studentId} · ${row.assignmentId}`,
        targetId: row.id,
        courseId: row.courseId,
        details: `Before: {"released":false,"score":${effective ?? 'null'}}. After: {"released":true,"score":${effective ?? 'null'}}.`,
      },
      tx
    );
    const bucket = rowsByCourse.get(row.courseId) ?? [];
    bucket.push(row);
    rowsByCourse.set(row.courseId, bucket);
  }

  const releaseRecords: GradeReleaseRecord[] = [];
  let courseIndex = 0;
  for (const [cid, courseRows] of rowsByCourse.entries()) {
    const courseRelId = `rel-${Date.now()}-${courseIndex++}-${Math.random().toString(36).slice(2, 5)}`;
    const courseDetails = `Published ${courseRows.length} submission(s)${
      params.skippedCount > 0 ? `, skipped ${params.skippedCount}` : ''
    }${params.failedCount > 0 ? `, failed ${params.failedCount}` : ''}.`;

    const courseReleaseRecord = await insertGradeReleaseRecord(tx, {
      id: courseRelId,
      courseId: cid,
      assignmentId: params.assignmentId ?? null,
      assignmentTitle: title,
      count: courseRows.length,
      releasedById: params.releasedById,
      releasedBy: params.releasedByName,
      action: 'publish',
      details: courseDetails,
      now: params.now,
    });
    releaseRecords.push(courseReleaseRecord);

    await appendAudit(
      {
        category: 'grades',
        actorId: params.releasedById,
        actorName: params.releasedByName,
        actorRole: 'dosen',
        action: 'Released Grade Batch',
        target: params.assignmentId ? title : cid,
        targetId: courseRelId,
        courseId: cid,
        details: `Published ${courseRows.length} graded submission(s) to students.${
          params.skippedCount > 0 ? ` Skipped ${params.skippedCount}.` : ''
        }`,
      },
      tx
    );
  }

  const primaryCourseId = params.courseId ?? params.updatedRows[0].courseId;
  return releaseRecords.find((r) => r.courseId === primaryCourseId) ?? releaseRecords[0];
}

/**
 * Releases all ready graded, unreleased submissions for an assignment inside an existing
 * transaction (e.g. publishing a gradebook column). Processes in chunks of BATCH_RELEASE_CAP
 * so courses with >300 submissions never silently drop any row.
 */
export async function releaseAssignmentSubmissionsInTransaction(
  tx: GradesDbTx,
  params: {
    courseId: string;
    assignmentId: string;
    titleOverride?: string;
    approvePendingFindings?: boolean;
    /** Only these students' work (one class's grade book). Absent = everyone. */
    studentIds?: string[];
    releasedById: string;
    releasedByName: string;
    now?: Date;
  }
): Promise<{
  count: number;
  releasedIds: string[];
  releasedAt?: string;
  skippedCount: number;
  failedCount: number;
  results: BatchReleaseItemResult[];
  releaseRecord?: GradeReleaseRecord;
}> {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();

  const candidateIds = await tx
    .select({ id: submissions.id })
    .from(submissions)
    .where(
      and(
        eq(submissions.courseId, params.courseId),
        eq(submissions.assignmentId, params.assignmentId),
        eq(submissions.status, 'graded'),
        eq(submissions.released, false),
        params.studentIds ? inArray(submissions.studentId, params.studentIds) : undefined
      )
    )
    .orderBy(submissions.id);

  if (candidateIds.length === 0) {
    return {
      count: 0,
      releasedIds: [],
      skippedCount: 0,
      failedCount: 0,
      results: [],
    };
  }

  const [asg] = await tx
    .select()
    .from(assignments)
    .where(eq(assignments.id, params.assignmentId))
    .limit(1);
  const assignmentById = new Map<string, typeof assignments.$inferSelect>();
  if (asg) assignmentById.set(asg.id, asg);

  const allUpdatedRows: (typeof submissions.$inferSelect)[] = [];
  const allResults: BatchReleaseItemResult[] = [];
  let skippedCount = 0;
  let failedCount = 0;

  for (const idChunk of chunkArray(
    candidateIds.map((r) => r.id),
    BATCH_RELEASE_CAP
  )) {
    const lockedTargets = await tx
      .select()
      .from(submissions)
      .where(
        and(
          inArray(submissions.id, idChunk),
          eq(submissions.courseId, params.courseId),
          eq(submissions.assignmentId, params.assignmentId),
          eq(submissions.status, 'graded'),
          eq(submissions.released, false)
        )
      )
      .for('update');

    if (lockedTargets.length === 0) continue;

    const outcome = await releaseCandidateTargetsInTx(tx, {
      targets: lockedTargets,
      assignmentById,
      approvePendingFindings: params.approvePendingFindings,
      continueOnError: true,
      releasedById: params.releasedById,
      releasedByName: params.releasedByName,
      now,
      nowIso,
    });
    allUpdatedRows.push(...outcome.updatedRows);
    allResults.push(...outcome.results);
    skippedCount += outcome.skippedCount;
    failedCount += outcome.failedCount;
  }

  const releaseRecord = await recordReleaseAuditsInTx(tx, {
    updatedRows: allUpdatedRows,
    assignmentById,
    assignmentId: params.assignmentId,
    courseId: params.courseId,
    titleOverride: params.titleOverride,
    skippedCount,
    failedCount,
    releasedById: params.releasedById,
    releasedByName: params.releasedByName,
    now,
  });

  return {
    count: allUpdatedRows.length,
    releasedIds: allUpdatedRows.map((r) => r.id),
    releasedAt: allUpdatedRows.length > 0 ? nowIso : undefined,
    skippedCount,
    failedCount,
    results: allResults,
    releaseRecord,
  };
}

/**
 * Unreleases every currently released submission for an assignment inside an existing
 * transaction (e.g. hiding a gradebook column), processing in chunks of BATCH_RELEASE_CAP
 * and auditing each un-released submission.
 */
export async function unreleaseAssignmentSubmissionsInTransaction(
  tx: GradesDbTx,
  params: {
    courseId: string;
    assignmentId: string;
    titleOverride?: string;
    /** Only these students' work (one class's grade book). Absent = everyone. */
    studentIds?: string[];
    actorId: string;
    actorName: string;
    reason?: string;
    now?: Date;
  }
): Promise<{
  count: number;
  unreleasedIds: string[];
  releaseRecord?: GradeReleaseRecord;
}> {
  const now = params.now ?? new Date();
  const candidateIds = await tx
    .select({ id: submissions.id })
    .from(submissions)
    .where(
      and(
        eq(submissions.courseId, params.courseId),
        eq(submissions.assignmentId, params.assignmentId),
        eq(submissions.released, true),
        params.studentIds ? inArray(submissions.studentId, params.studentIds) : undefined
      )
    )
    .orderBy(submissions.id);

  if (candidateIds.length === 0) {
    return { count: 0, unreleasedIds: [] };
  }

  const allUpdatedRows: (typeof submissions.$inferSelect)[] = [];
  for (const idChunk of chunkArray(
    candidateIds.map((r) => r.id),
    BATCH_RELEASE_CAP
  )) {
    const lockedRows = await tx
      .select()
      .from(submissions)
      .where(
        and(
          inArray(submissions.id, idChunk),
          eq(submissions.courseId, params.courseId),
          eq(submissions.assignmentId, params.assignmentId),
          eq(submissions.released, true)
        )
      )
      .for('update');

    if (lockedRows.length === 0) continue;

    const lockedIds = lockedRows.map((r) => r.id);
    const updatedRows = await tx
      .update(submissions)
      .set({
        released: false,
        releasedAt: null,
        releasedAtLabel: null,
        ...getSubmissionAdminStampFields(),
        updatedAt: now,
      })
      .where(inArray(submissions.id, lockedIds))
      .returning();

    allUpdatedRows.push(...updatedRows);
  }

  if (allUpdatedRows.length === 0) {
    return { count: 0, unreleasedIds: [] };
  }

  const cleanReason = params.reason?.trim();
  for (const row of allUpdatedRows) {
    await appendAudit(
      {
        category: 'grades',
        actorId: params.actorId,
        actorName: params.actorName,
        actorRole: 'dosen',
        action: 'Unreleased Submission Grade',
        target: `${row.studentId} · ${row.assignmentId}`,
        targetId: row.id,
        courseId: row.courseId,
        details: cleanReason
          ? `Unreleased grade from student view. Reason: ${cleanReason}`
          : 'Unreleased grade from student view.',
      },
      tx
    );
  }

  const releaseRecord = await insertGradeReleaseRecord(tx, {
    courseId: params.courseId,
    assignmentId: params.assignmentId,
    assignmentTitle: params.titleOverride ?? 'Assignment',
    count: allUpdatedRows.length,
    releasedById: params.actorId,
    releasedBy: params.actorName,
    action: 'unrelease',
    details: cleanReason || `Unreleased ${allUpdatedRows.length} grade(s) from student view.`,
    now,
  });

  return {
    count: allUpdatedRows.length,
    unreleasedIds: allUpdatedRows.map((r) => r.id),
    releaseRecord,
  };
}

/**
 * G1 & G4: Batch-releases graded, unreleased submissions within lecturer's owned courses.
 * - Hard cap: 300 submissions per batch.
 * - Server recomputes full publish readiness (score set, every rubric criterion scored & valid,
 *   not stale, zero pending AI findings unless approvePendingFindings=true).
 * - In continueOnError=true mode ("Publish all ready"): returns per-item results so a single
 *   invalid/stale item does not stop the rest.
 * - In strict mode (default): rejects with 409 if any candidate fails readiness/staleness.
 */
export async function releaseBatchGradesAtomic(params: {
  allowedCourseIds: string[];
  courseId?: string;
  assignmentId?: string;
  submissionIds?: string[];
  approvePendingFindings?: boolean;
  continueOnError?: boolean;
  releasedById: string;
  releasedByName: string;
}): Promise<{
  count: number;
  releasedIds: string[];
  releasedAt?: string;
  submissions: Submission[];
  skippedCount: number;
  failedCount: number;
  capped: boolean;
  results: BatchReleaseItemResult[];
  releaseRecord?: GradeReleaseRecord;
}> {
  if (params.allowedCourseIds.length === 0) {
    return {
      count: 0,
      releasedIds: [],
      submissions: [],
      skippedCount: 0,
      failedCount: 0,
      capped: false,
      results: [],
    };
  }

  if (params.submissionIds !== undefined) {
    if (
      !Array.isArray(params.submissionIds) ||
      params.submissionIds.some((id) => typeof id !== 'string' || !id.trim())
    ) {
      throw Object.assign(
        new Error('submissionIds must be an array of non-empty submission IDs.'),
        { status: 400 }
      );
    }
    if (params.submissionIds.length === 0) {
      return {
        count: 0,
        releasedIds: [],
        submissions: [],
        skippedCount: 0,
        failedCount: 0,
        capped: false,
        results: [],
      };
    }
    if (params.submissionIds.length > BATCH_RELEASE_CAP) {
      throw Object.assign(
        new Error(`Batch release is capped at ${BATCH_RELEASE_CAP} submissions per request.`),
        { status: 400 }
      );
    }
  } else if (!params.courseId && !params.assignmentId) {
    throw Object.assign(
      new Error('Provide submissionIds, assignmentId, or courseId to release grades.'),
      { status: 400 }
    );
  }

  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();

  return await db.transaction(async (tx) => {
    const conditions = [
      inArray(submissions.courseId, params.allowedCourseIds),
      eq(submissions.status, 'graded'),
      eq(submissions.released, false),
    ];
    if (params.courseId) conditions.push(eq(submissions.courseId, params.courseId));
    if (params.assignmentId) conditions.push(eq(submissions.assignmentId, params.assignmentId));
    if (params.submissionIds !== undefined) {
      conditions.push(inArray(submissions.id, params.submissionIds));
    }

    const allTargets = await tx
      .select()
      .from(submissions)
      .where(and(...conditions))
      .for('update');

    if (allTargets.length === 0) {
      return {
        count: 0,
        releasedIds: [],
        submissions: [],
        skippedCount: 0,
        failedCount: 0,
        capped: false,
        results: [],
      };
    }

    const capped = allTargets.length > BATCH_RELEASE_CAP;
    const targets = capped ? allTargets.slice(0, BATCH_RELEASE_CAP) : allTargets;

    const assignmentIds = Array.from(new Set(targets.map((t) => t.assignmentId)));
    const asgRows = await tx
      .select()
      .from(assignments)
      .where(inArray(assignments.id, assignmentIds));
    const assignmentById = new Map(asgRows.map((a) => [a.id, a]));

    const { updatedRows, results, skippedCount, failedCount } =
      await releaseCandidateTargetsInTx(tx, {
        targets,
        assignmentById,
        approvePendingFindings: params.approvePendingFindings,
        continueOnError: params.continueOnError,
        releasedById: params.releasedById,
        releasedByName: params.releasedByName,
        now,
        nowIso,
      });

    if (updatedRows.length === 0) {
      return {
        count: 0,
        releasedIds: [],
        submissions: [],
        skippedCount,
        failedCount,
        capped,
        results,
      };
    }

    const releaseRecord = await recordReleaseAuditsInTx(tx, {
      updatedRows,
      assignmentById,
      assignmentId: params.assignmentId,
      courseId: params.courseId,
      skippedCount,
      failedCount,
      releasedById: params.releasedById,
      releasedByName: params.releasedByName,
      now,
    });

    const releasedIds = updatedRows.map((r) => r.id);
    return {
      count: updatedRows.length,
      releasedIds,
      releasedAt: nowIso,
      submissions: updatedRows.map((r) => mapSubmissionRow(r, false)),
      skippedCount,
      failedCount,
      capped,
      results,
      releaseRecord,
    };
  });
}
