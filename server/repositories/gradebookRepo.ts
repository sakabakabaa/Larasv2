import crypto from 'crypto';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  gradebookChangeSets,
  gradebookColumns,
  gradebookEntries,
  gradebookEvents,
  courseSections,
} from '../db/schema.ts';
import type {
  AssessmentComponent,
  GradebookBulkAction,
  GradebookChangeSet,
  GradebookChangeSetItem,
  GradebookChangeSetStatus,
  GradebookColumn,
  GradebookColumnKind,
  GradebookColumnSourceType,
  GradebookEntry,
  GradebookEntryStatus,
  GradebookEvent,
} from '../../src/types/lms.ts';
import { appendAudit } from './auditRepo.ts';
import { listBookStudentIds } from './classGradebooksRepo.ts';
import { updateCourseAssessmentComponents } from './coursesRepo.ts';
import {
  insertGradeReleaseRecord,
  releaseAssignmentSubmissionsInTransaction,
  unreleaseAssignmentSubmissionsInTransaction,
  type BatchReleaseItemResult,
} from './gradesRepo.ts';

type GradebookDbTx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

export interface GradebookColumnPatchFields {
  title?: string;
  componentCode?: string | null;
  kind?: GradebookColumnKind;
  weight?: number | null;
  maxPoints?: number;
  bonusMax?: number;
  attendanceCredit?: number;
  sortOrder?: number;
  published?: boolean;
  locked?: boolean;
  includeInTotal?: boolean;
  dueDate?: string | null;
}

export interface ColumnPublishSyncResult {
  affectedCount: number;
  releasedCount: number;
  skippedCount: number;
  failedCount: number;
  skipped: Array<{ submissionId: string; studentId: string; reason: string }>;
  results: BatchReleaseItemResult[];
}

function newGbId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

function mapColumnRow(row: typeof gradebookColumns.$inferSelect): GradebookColumn {
  return {
    id: row.id,
    courseId: row.courseId,
    sectionId: row.sectionId ?? null,
    sourceType: row.sourceType as GradebookColumnSourceType,
    sourceId: row.sourceId ?? null,
    title: row.title,
    componentCode: row.componentCode ?? null,
    kind: (row.kind as GradebookColumnKind) ?? 'manual',
    weight: row.weight !== null && row.weight !== undefined ? Number(row.weight) : null,
    maxPoints: Number(row.maxPoints),
    bonusMax: Number(row.bonusMax ?? 0),
    attendanceCredit: Number(row.attendanceCredit ?? 0),
    sortOrder: row.sortOrder,
    published: row.published,
    locked: row.locked,
    includeInTotal: row.includeInTotal,
    dueDate: row.dueDate ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapEntryRow(row: typeof gradebookEntries.$inferSelect): GradebookEntry {
  return {
    id: row.id,
    courseId: row.courseId,
    columnId: row.columnId,
    studentId: row.studentId,
    score: row.score !== null && row.score !== undefined ? Number(row.score) : null,
    status: row.status as GradebookEntryStatus,
    note: row.note ?? null,
    updatedById: row.updatedById ?? null,
    updatedByName: row.updatedByName ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listGradebookColumnsForCourses(
  courseIds: string[],
  options?: { publishedOnly?: boolean }
): Promise<GradebookColumn[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const conditions = [inArray(gradebookColumns.courseId, courseIds)];
  if (options?.publishedOnly) {
    conditions.push(eq(gradebookColumns.published, true));
  }
  const rows = await db
    .select()
    .from(gradebookColumns)
    .where(and(...conditions))
    .orderBy(asc(gradebookColumns.sortOrder), asc(gradebookColumns.createdAt));
  return rows.map(mapColumnRow);
}

export async function listGradebookEntriesForCourses(
  courseIds: string[],
  options?: { studentId?: string; columnIds?: string[] }
): Promise<GradebookEntry[]> {
  if (courseIds.length === 0) return [];
  if (options?.columnIds && options.columnIds.length === 0) return [];
  const db = getDb();
  const conditions = [inArray(gradebookEntries.courseId, courseIds)];
  if (options?.studentId) {
    conditions.push(eq(gradebookEntries.studentId, options.studentId));
  }
  if (options?.columnIds) {
    conditions.push(inArray(gradebookEntries.columnId, options.columnIds));
  }
  const rows = await db
    .select()
    .from(gradebookEntries)
    .where(and(...conditions));
  return rows.map(mapEntryRow);
}

export async function findGradebookColumnById(
  columnId: string
): Promise<GradebookColumn | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(gradebookColumns)
    .where(eq(gradebookColumns.id, columnId))
    .limit(1);
  return row ? mapColumnRow(row) : null;
}

/** Columns of one class's book; null = students without a class. */
const inBook = (sectionId: string | null) =>
  sectionId ? eq(gradebookColumns.sectionId, sectionId) : isNull(gradebookColumns.sectionId);

export async function findGradebookColumnBySource(
  courseId: string,
  sourceType: GradebookColumnSourceType,
  sourceId: string | null,
  sectionId: string | null = null
): Promise<GradebookColumn | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(gradebookColumns)
    .where(
      and(
        eq(gradebookColumns.courseId, courseId),
        eq(gradebookColumns.sourceType, sourceType),
        sourceId === null
          ? isNull(gradebookColumns.sourceId)
          : eq(gradebookColumns.sourceId, sourceId),
        inBook(sectionId)
      )
    )
    .limit(1);
  return row ? mapColumnRow(row) : null;
}

export async function createOrUpsertGradebookColumn(params: {
  id?: string;
  courseId: string;
  /** Class whose book the column goes in; null or absent = students without a class. */
  sectionId?: string | null;
  sourceType: GradebookColumnSourceType;
  sourceId: string | null;
  title: string;
  componentCode: string | null;
  kind?: GradebookColumnKind;
  weight?: number | null;
  maxPoints: number;
  bonusMax?: number;
  attendanceCredit?: number;
  sortOrder?: number;
  published?: boolean;
  locked?: boolean;
  includeInTotal?: boolean;
  dueDate?: string | null;
}): Promise<GradebookColumn> {
  const db = getDb();
  const now = new Date();
  const sectionId = params.sectionId ?? null;
  const defaultKind: GradebookColumnKind =
    params.kind ??
    (params.sourceType === 'assignment'
      ? 'assignment'
      : params.sourceType === 'attendance'
      ? 'attendance'
      : params.sourceType === 'live_session'
      ? 'participation'
      : 'manual');

  if (params.sourceType !== 'manual' && params.sourceId) {
    const existing = await findGradebookColumnBySource(
      params.courseId,
      params.sourceType,
      params.sourceId,
      sectionId
    );
    if (existing) {
      const [updated] = await db
        .update(gradebookColumns)
        .set({
          title: params.title,
          componentCode: params.componentCode,
          ...(params.kind !== undefined ? { kind: params.kind } : {}),
          ...(params.weight !== undefined ? { weight: params.weight } : {}),
          maxPoints: params.maxPoints,
          ...(params.bonusMax !== undefined ? { bonusMax: Math.max(0, params.bonusMax) } : {}),
          ...(params.attendanceCredit !== undefined
            ? { attendanceCredit: Math.max(0, params.attendanceCredit) }
            : {}),
          ...(params.sortOrder !== undefined ? { sortOrder: params.sortOrder } : {}),
          ...(params.published !== undefined ? { published: params.published } : {}),
          ...(params.locked !== undefined ? { locked: params.locked } : {}),
          ...(params.includeInTotal !== undefined ? { includeInTotal: params.includeInTotal } : {}),
          ...(params.dueDate !== undefined ? { dueDate: params.dueDate } : {}),
          updatedAt: now,
        })
        .where(eq(gradebookColumns.id, existing.id))
        .returning();
      return mapColumnRow(updated);
    }
  }

  const existingCourseCols = (await listGradebookColumnsForCourses([params.courseId])).filter(
    (c) => (c.sectionId ?? null) === sectionId
  );
  const nextOrder =
    params.sortOrder ??
    (existingCourseCols.reduce((max, c) => Math.max(max, c.sortOrder), 0) + 10);

  const id = params.id && params.id.trim() ? params.id.trim().slice(0, 100) : newGbId('gbcol');
  const [row] = await db
    .insert(gradebookColumns)
    .values({
      id,
      courseId: params.courseId,
      sectionId,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      title: params.title,
      componentCode: params.componentCode,
      kind: defaultKind,
      weight: params.weight ?? null,
      maxPoints: params.maxPoints,
      bonusMax: Math.max(0, params.bonusMax ?? 0),
      attendanceCredit: Math.max(0, params.attendanceCredit ?? 0),
      sortOrder: nextOrder,
      published: params.published ?? false,
      locked: params.locked ?? false,
      includeInTotal: params.includeInTotal ?? true,
      dueDate: params.dueDate ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return mapColumnRow(row);
}

export async function updateGradebookColumn(
  columnId: string,
  patch: GradebookColumnPatchFields,
  executor?: GradebookDbTx
): Promise<GradebookColumn | null> {
  const db = executor ?? getDb();
  const [row] = await db
    .update(gradebookColumns)
    .set({
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.componentCode !== undefined ? { componentCode: patch.componentCode } : {}),
      ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
      ...(patch.weight !== undefined ? { weight: patch.weight } : {}),
      ...(patch.maxPoints !== undefined ? { maxPoints: patch.maxPoints } : {}),
      ...(patch.bonusMax !== undefined ? { bonusMax: Math.max(0, patch.bonusMax) } : {}),
      ...(patch.attendanceCredit !== undefined
        ? { attendanceCredit: Math.max(0, patch.attendanceCredit) }
        : {}),
      ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
      ...(patch.published !== undefined ? { published: patch.published } : {}),
      ...(patch.locked !== undefined ? { locked: patch.locked } : {}),
      ...(patch.includeInTotal !== undefined ? { includeInTotal: patch.includeInTotal } : {}),
      ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
      updatedAt: new Date(),
    })
    .where(eq(gradebookColumns.id, columnId))
    .returning();
  return row ? mapColumnRow(row) : null;
}

export async function deleteGradebookColumn(columnId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .delete(gradebookColumns)
    .where(eq(gradebookColumns.id, columnId))
    .returning({ id: gradebookColumns.id });
  return rows.length > 0;
}

export interface SyncGradebookColumnInput {
  persistedId: string | null;
  sourceType: GradebookColumnSourceType;
  sourceId: string | null;
  title: string;
  kind: GradebookColumnKind;
  componentCode: string | null;
  weight: number | null;
  maxPoints: number;
  bonusMax?: number;
  sortOrder: number;
  published?: boolean;
  locked?: boolean;
  includeInTotal?: boolean;
  dueDate?: string | null;
}

/**
 * Atomically syncs all gradebook column updates/upserts/inserts, the weights and the audit log
 * entry inside a single DB transaction. For a class (`sectionId`) the weights are saved on that
 * class only; the RPS and other classes stay as they are. Without a class they go to the RPS.
 * All DB calls execute strictly on `tx` so PGlite's single connection never deadlocks.
 */
export async function syncGradebookComponentsAndRps(params: {
  courseId: string;
  sectionId?: string | null;
  columns: readonly SyncGradebookColumnInput[];
  assessmentComponents: AssessmentComponent[];
  totalWeightPct: number;
  actor: { id: string; name: string; role: string };
}): Promise<
  | { ok: true; columns: GradebookColumn[]; assessmentComponents: AssessmentComponent[] }
  | { ok: false; status: number; error: string }
> {
  const db = getDb();
  const now = new Date();
  const sectionId = params.sectionId ?? null;

  return await db.transaction(async (tx) => {
    const existingCourseCols = await tx
      .select()
      .from(gradebookColumns)
      .where(and(eq(gradebookColumns.courseId, params.courseId), inBook(sectionId)))
      .orderBy(asc(gradebookColumns.sortOrder), asc(gradebookColumns.createdAt));

    const existingById = new Map(existingCourseCols.map((c) => [c.id, c]));

    for (const item of params.columns) {
      if (item.persistedId && !existingById.has(item.persistedId)) {
        const [foreign] = await tx
          .select({ id: gradebookColumns.id, courseId: gradebookColumns.courseId })
          .from(gradebookColumns)
          .where(eq(gradebookColumns.id, item.persistedId))
          .limit(1);
        if (foreign && foreign.courseId !== params.courseId) {
          return { ok: false, status: 403, error: 'Column does not belong to this course.' };
        }
        return { ok: false, status: 404, error: 'Gradebook column not found.' };
      }
    }

    for (const item of params.columns) {
      if (item.persistedId) {
        await tx
          .update(gradebookColumns)
          .set({
            title: item.title,
            kind: item.kind,
            componentCode: item.componentCode,
            weight: item.weight,
            maxPoints: item.maxPoints,
            ...(item.bonusMax !== undefined ? { bonusMax: Math.max(0, item.bonusMax) } : {}),
            sortOrder: item.sortOrder,
            ...(item.includeInTotal !== undefined ? { includeInTotal: item.includeInTotal } : {}),
            updatedAt: now,
          })
          .where(
            and(
              eq(gradebookColumns.id, item.persistedId),
              eq(gradebookColumns.courseId, params.courseId)
            )
          );
        continue;
      }

      if (item.sourceType !== 'manual' && item.sourceId) {
        const [existingBySource] = await tx
          .select()
          .from(gradebookColumns)
          .where(
            and(
              eq(gradebookColumns.courseId, params.courseId),
              eq(gradebookColumns.sourceType, item.sourceType),
              eq(gradebookColumns.sourceId, item.sourceId),
              inBook(sectionId)
            )
          )
          .limit(1);

        if (existingBySource) {
          await tx
            .update(gradebookColumns)
            .set({
              title: item.title,
              componentCode: item.componentCode,
              kind: item.kind,
              weight: item.weight,
              maxPoints: item.maxPoints,
              ...(item.bonusMax !== undefined ? { bonusMax: Math.max(0, item.bonusMax) } : {}),
              sortOrder: item.sortOrder,
              ...(item.published !== undefined ? { published: item.published } : {}),
              ...(item.locked !== undefined ? { locked: item.locked } : {}),
              ...(item.includeInTotal !== undefined ? { includeInTotal: item.includeInTotal } : {}),
              ...(item.dueDate !== undefined ? { dueDate: item.dueDate } : {}),
              updatedAt: now,
            })
            .where(eq(gradebookColumns.id, existingBySource.id));
          continue;
        }
      }

      await tx.insert(gradebookColumns).values({
        id: newGbId('gbcol'),
        courseId: params.courseId,
        sectionId,
        sourceType: item.sourceType,
        sourceId: item.sourceId,
        title: item.title,
        componentCode: item.componentCode,
        kind: item.kind,
        weight: item.weight ?? null,
        maxPoints: item.maxPoints,
        bonusMax: Math.max(0, item.bonusMax ?? 0),
        attendanceCredit: 0,
        sortOrder: item.sortOrder,
        published: item.published ?? false,
        locked: item.locked ?? false,
        includeInTotal: item.includeInTotal ?? true,
        dueDate: item.dueDate ?? null,
        createdAt: now,
        updatedAt: now,
      });
    }

    const updatedCourse = sectionId
      ? (
          await tx
            .update(courseSections)
            .set({ assessmentComponents: params.assessmentComponents, updatedAt: now })
            .where(and(eq(courseSections.id, sectionId), eq(courseSections.courseId, params.courseId)))
            .returning({ id: courseSections.id })
        )[0]
      : await updateCourseAssessmentComponents(params.courseId, params.assessmentComponents, tx);
    if (!updatedCourse) {
      throw new Error(`Course ${params.courseId} not found during gradebook sync.`);
    }

    const freshRows = await tx
      .select()
      .from(gradebookColumns)
      .where(eq(gradebookColumns.courseId, params.courseId))
      .orderBy(asc(gradebookColumns.sortOrder), asc(gradebookColumns.createdAt));

    await appendAudit(
      {
        category: 'grades',
        actorId: params.actor.id,
        actorName: params.actor.name,
        actorRole: params.actor.role,
        courseId: params.courseId,
        action: sectionId ? 'Updated Class Grade Weights' : 'Updated Gradebook Components & Synced RPS',
        target: sectionId ?? params.courseId,
        targetId: sectionId ?? params.courseId,
        details: `Synced ${params.assessmentComponents.length} ${sectionId ? 'class' : 'RPS'} component(s) (total ${params.totalWeightPct}%) and ${params.columns.length} column(s).`,
      },
      tx
    );

    return {
      ok: true,
      columns: freshRows.map(mapColumnRow),
      assessmentComponents: params.assessmentComponents,
    };
  });
}

export async function upsertGradebookEntry(params: {
  courseId: string;
  columnId: string;
  studentId: string;
  score: number | null;
  status: GradebookEntryStatus;
  note?: string | null;
  updatedById: string;
  updatedByName: string;
}): Promise<GradebookEntry> {
  const db = getDb();
  const now = new Date();
  const [existing] = await db
    .select()
    .from(gradebookEntries)
    .where(
      and(
        eq(gradebookEntries.columnId, params.columnId),
        eq(gradebookEntries.studentId, params.studentId)
      )
    )
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(gradebookEntries)
      .set({
        score: params.status === 'excused' ? null : params.score,
        status: params.status,
        note: params.note !== undefined ? params.note : existing.note,
        updatedById: params.updatedById,
        updatedByName: params.updatedByName,
        updatedAt: now,
      })
      .where(eq(gradebookEntries.id, existing.id))
      .returning();
    return mapEntryRow(updated);
  }

  const id = `gbent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const [created] = await db
    .insert(gradebookEntries)
    .values({
      id,
      courseId: params.courseId,
      columnId: params.columnId,
      studentId: params.studentId,
      score: params.status === 'excused' ? null : params.score,
      status: params.status,
      note: params.note ?? null,
      updatedById: params.updatedById,
      updatedByName: params.updatedByName,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return mapEntryRow(created);
}

export async function applyBulkColumnAction(params: {
  courseId: string;
  columnId: string;
  action: GradebookBulkAction;
  studentIds: string[];
  existingScoredStudentIds: Set<string>;
  actorId: string;
  actorName: string;
}): Promise<{ affectedCount: number; entries: GradebookEntry[] }> {
  const db = getDb();
  const now = new Date();

  const existingEntries = await db
    .select()
    .from(gradebookEntries)
    .where(eq(gradebookEntries.columnId, params.columnId));
  const entryByStudent = new Map(existingEntries.map((e) => [e.studentId, e]));

  let affectedCount = 0;

  await db.transaction(async (tx) => {
    for (const studentId of params.studentIds) {
      const existing = entryByStudent.get(studentId);
      const hasUnderlyingScore = params.existingScoredStudentIds.has(studentId);

      if (params.action === 'set_missing_zero') {
        if (existing?.status === 'excused') continue;
        const hasExplicitScore = existing && existing.score !== null;
        if (hasExplicitScore || hasUnderlyingScore) continue;

        if (existing) {
          await tx
            .update(gradebookEntries)
            .set({
              score: 0,
              status: 'missing',
              updatedById: params.actorId,
              updatedByName: params.actorName,
              updatedAt: now,
            })
            .where(eq(gradebookEntries.id, existing.id));
        } else {
          const id = `gbent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
          await tx.insert(gradebookEntries).values({
            id,
            courseId: params.courseId,
            columnId: params.columnId,
            studentId,
            score: 0,
            status: 'missing',
            note: null,
            updatedById: params.actorId,
            updatedByName: params.actorName,
            createdAt: now,
            updatedAt: now,
          });
        }
        affectedCount += 1;
      } else if (params.action === 'clear_zeros') {
        if (!existing) continue;
        if (existing.score === 0 || existing.status === 'missing') {
          await tx
            .update(gradebookEntries)
            .set({
              score: null,
              status: 'normal',
              updatedById: params.actorId,
              updatedByName: params.actorName,
              updatedAt: now,
            })
            .where(eq(gradebookEntries.id, existing.id));
          affectedCount += 1;
        }
      } else if (params.action === 'excuse_missing') {
        const hasExplicitScore = existing && existing.score !== null && existing.status === 'normal';
        if (hasExplicitScore || hasUnderlyingScore) continue;
        if (existing?.status === 'excused') continue;

        if (existing) {
          await tx
            .update(gradebookEntries)
            .set({
              score: null,
              status: 'excused',
              updatedById: params.actorId,
              updatedByName: params.actorName,
              updatedAt: now,
            })
            .where(eq(gradebookEntries.id, existing.id));
        } else {
          const id = `gbent-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
          await tx.insert(gradebookEntries).values({
            id,
            courseId: params.courseId,
            columnId: params.columnId,
            studentId,
            score: null,
            status: 'excused',
            note: null,
            updatedById: params.actorId,
            updatedByName: params.actorName,
            createdAt: now,
            updatedAt: now,
          });
        }
        affectedCount += 1;
      }
    }
  });

  const updatedEntries = await listGradebookEntriesForCourses([params.courseId], {
    columnIds: [params.columnId],
  });
  return { affectedCount, entries: updatedEntries };
}

/**
 * Syncs assignment submissions' released state + inserts a grade_releases log
 * when a lecturer publishes or hides a Gradebook column.
 * - For assignment columns, publishing reuses releaseAssignmentSubmissionsInTransaction
 *   (row locks, readiness gate, aiDraft handling, per-submission audit, chunked at 300).
 * - Hiding unreleases every currently released submission and audits each one.
 * - Runs on the supplied transaction when provided so column and submission changes are atomic.
 */
export async function syncColumnPublishState(
  params: {
    column: GradebookColumn;
    published: boolean;
    actorId: string;
    actorName: string;
  },
  executor?: GradebookDbTx
): Promise<ColumnPublishSyncResult> {
  const run = async (tx: GradebookDbTx): Promise<ColumnPublishSyncResult> => {
    const now = new Date();

    if (params.column.sourceType === 'assignment' && params.column.sourceId) {
      // The task is shared between classes; publishing it here only touches this class's work.
      const [classBook] = await tx
        .select({ id: courseSections.id })
        .from(courseSections)
        .where(and(eq(courseSections.courseId, params.column.courseId), eq(courseSections.gradebookReady, true)))
        .limit(1);
      const studentIds = classBook
        ? await listBookStudentIds(tx, params.column.courseId, params.column.sectionId ?? null)
        : undefined;
      if (params.published) {
        const outcome = await releaseAssignmentSubmissionsInTransaction(tx, {
          courseId: params.column.courseId,
          assignmentId: params.column.sourceId,
          titleOverride: params.column.title,
          studentIds,
          releasedById: params.actorId,
          releasedByName: params.actorName,
          now,
        });
        const skipped = outcome.results
          .filter((r) => r.status === 'skipped' || r.status === 'failed')
          .map((r) => ({
            submissionId: r.submissionId,
            studentId: r.studentId,
            reason: r.reason || 'Not ready to publish.',
          }));
        return {
          affectedCount: outcome.count,
          releasedCount: outcome.count,
          skippedCount: outcome.skippedCount,
          failedCount: outcome.failedCount,
          skipped,
          results: outcome.results,
        };
      }

      const outcome = await unreleaseAssignmentSubmissionsInTransaction(tx, {
        courseId: params.column.courseId,
        assignmentId: params.column.sourceId,
        titleOverride: params.column.title,
        studentIds,
        actorId: params.actorId,
        actorName: params.actorName,
        reason: `Hidden gradebook column "${params.column.title}" from students.`,
        now,
      });
      return {
        affectedCount: outcome.count,
        releasedCount: 0,
        skippedCount: 0,
        failedCount: 0,
        skipped: [],
        results: [],
      };
    }

    const entries = await tx
      .select({ id: gradebookEntries.id })
      .from(gradebookEntries)
      .where(eq(gradebookEntries.columnId, params.column.id));
    const affected = entries.length;

    await insertGradeReleaseRecord(tx, {
      id: `rel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      courseId: params.column.courseId,
      assignmentId: null,
      assignmentTitle: params.column.title,
      count: affected,
      releasedById: params.actorId,
      releasedBy: params.actorName,
      action: params.published ? 'publish' : 'unrelease',
      details: params.published
        ? `Published gradebook column "${params.column.title}".`
        : `Hidden gradebook column "${params.column.title}" from students.`,
      now,
    });

    return {
      affectedCount: affected,
      releasedCount: params.published ? affected : 0,
      skippedCount: 0,
      failedCount: 0,
      skipped: [],
      results: [],
    };
  };

  if (executor) return await run(executor);
  const db = getDb();
  return await db.transaction(run);
}

/**
 * Atomically updates a gradebook column and syncs its assignment submission publish state
 * inside a single database transaction.
 */
export async function updateGradebookColumnWithPublishSync(params: {
  columnId: string;
  patch: GradebookColumnPatchFields;
  actorId: string;
  actorName: string;
}): Promise<{ column: GradebookColumn; publishResult: ColumnPublishSyncResult } | null> {
  const db = getDb();
  return await db.transaction(async (tx) => {
    const updated = await updateGradebookColumn(params.columnId, params.patch, tx);
    if (!updated) return null;
    const publishResult = await syncColumnPublishState(
      {
        column: updated,
        published: Boolean(params.patch.published),
        actorId: params.actorId,
        actorName: params.actorName,
      },
      tx
    );
    return { column: updated, publishResult };
  });
}

// ==========================================
// CHANGE SETS (STAGED APPROVAL + REVERT) & EVENT LOG
// ==========================================
function mapChangeSetRow(row: typeof gradebookChangeSets.$inferSelect): GradebookChangeSet {
  return {
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    reason: row.reason,
    status: row.status as GradebookChangeSetStatus,
    items: Array.isArray(row.items) ? (row.items as GradebookChangeSetItem[]) : [],
    createdById: row.createdById ?? null,
    createdByName: row.createdByName ?? '',
    reviewedById: row.reviewedById ?? null,
    reviewedByName: row.reviewedByName ?? null,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    appliedAt: row.appliedAt ? row.appliedAt.toISOString() : null,
    revertedAt: row.revertedAt ? row.revertedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapEventRow(row: typeof gradebookEvents.$inferSelect): GradebookEvent {
  return {
    id: row.id,
    courseId: row.courseId,
    changeSetId: row.changeSetId ?? null,
    eventType: row.eventType,
    actorId: row.actorId ?? null,
    actorName: row.actorName ?? '',
    actorRole: row.actorRole ?? 'dosen',
    summary: row.summary,
    metadata: (row.metadata as Record<string, unknown>) ?? {},
    createdAt: row.createdAt.toISOString(),
  };
}

export async function appendGradebookEvent(params: {
  courseId: string;
  changeSetId?: string | null;
  eventType: string;
  actorId: string | null;
  actorName: string;
  actorRole: string;
  summary: string;
  metadata?: Record<string, unknown>;
}): Promise<GradebookEvent> {
  const db = getDb();
  const [row] = await db
    .insert(gradebookEvents)
    .values({
      id: newGbId('gbevt'),
      courseId: params.courseId,
      changeSetId: params.changeSetId ?? null,
      eventType: params.eventType,
      actorId: params.actorId,
      actorName: params.actorName,
      actorRole: params.actorRole,
      summary: params.summary.slice(0, 500),
      metadata: params.metadata ?? {},
      createdAt: new Date(),
    })
    .returning();
  return mapEventRow(row);
}

export async function listGradebookEvents(
  courseId: string,
  limit = 100
): Promise<GradebookEvent[]> {
  const db = getDb();
  const safeLimit = Math.max(1, Math.min(250, limit));
  const rows = await db
    .select()
    .from(gradebookEvents)
    .where(eq(gradebookEvents.courseId, courseId))
    .orderBy(desc(gradebookEvents.createdAt))
    .limit(safeLimit);
  return rows.map(mapEventRow);
}

export async function listGradebookChangeSets(
  courseId: string
): Promise<GradebookChangeSet[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(gradebookChangeSets)
    .where(eq(gradebookChangeSets.courseId, courseId))
    .orderBy(desc(gradebookChangeSets.createdAt));
  return rows.map(mapChangeSetRow);
}

export async function createGradebookChangeSet(params: {
  id?: string;
  courseId: string;
  title: string;
  reason?: string;
  submitForApproval?: boolean;
  items: Array<{
    columnId: string;
    columnTitle?: string;
    studentId: string;
    studentName?: string;
    score: number | null;
    status: GradebookEntryStatus;
    note?: string | null;
  }>;
  actorId: string;
  actorName: string;
  actorRole: string;
}): Promise<GradebookChangeSet> {
  const db = getDb();
  const now = new Date();
  const colIds = Array.from(new Set(params.items.map((i) => i.columnId)));
  const existingEntries =
    colIds.length > 0
      ? await db
          .select()
          .from(gradebookEntries)
          .where(
            and(
              eq(gradebookEntries.courseId, params.courseId),
              inArray(gradebookEntries.columnId, colIds)
            )
          )
      : [];
  const existingMap = new Map(
    existingEntries.map((e) => [`${e.columnId}:${e.studentId}`, e])
  );

  const normalizedItems: GradebookChangeSetItem[] = params.items.map((item) => {
    const prev = existingMap.get(`${item.columnId}:${item.studentId}`);
    return {
      columnId: item.columnId,
      ...(item.columnTitle ? { columnTitle: item.columnTitle } : {}),
      studentId: item.studentId,
      ...(item.studentName ? { studentName: item.studentName } : {}),
      before: prev
        ? {
            existed: true,
            score: prev.score !== null && prev.score !== undefined ? Number(prev.score) : null,
            status: prev.status as GradebookEntryStatus,
            note: prev.note ?? null,
          }
        : {
            existed: false,
            score: null,
            status: 'normal',
            note: null,
          },
      after: {
        score: item.status === 'excused' ? null : item.score,
        status: item.status,
        note: item.note ?? null,
      },
    };
  });

  const status: GradebookChangeSetStatus =
    params.submitForApproval === false ? 'draft' : 'pending_approval';
  const id =
    params.id && params.id.trim() ? params.id.trim().slice(0, 100) : newGbId('gbcs');

  const [row] = await db
    .insert(gradebookChangeSets)
    .values({
      id,
      courseId: params.courseId,
      title: params.title.trim().slice(0, 160),
      reason: (params.reason ?? '').trim().slice(0, 500),
      status,
      items: normalizedItems,
      createdById: params.actorId,
      createdByName: params.actorName,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  await appendGradebookEvent({
    courseId: params.courseId,
    changeSetId: row.id,
    eventType: status === 'pending_approval' ? 'change_set.submitted' : 'change_set.created',
    actorId: params.actorId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    summary: `Staged change set "${row.title}" (${normalizedItems.length} change(s), status: ${status}).`,
    metadata: { itemCount: normalizedItems.length, status },
  });

  return mapChangeSetRow(row);
}

export async function submitGradebookChangeSet(params: {
  courseId: string;
  changeSetId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
}): Promise<{ ok: true; changeSet: GradebookChangeSet } | { ok: false; status: number; error: string }> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(gradebookChangeSets)
    .where(
      and(
        eq(gradebookChangeSets.id, params.changeSetId),
        eq(gradebookChangeSets.courseId, params.courseId)
      )
    )
    .limit(1);
  if (!row) return { ok: false, status: 404, error: 'Change set not found.' };
  if (row.status !== 'draft') {
    return { ok: false, status: 409, error: `Change set is already ${row.status}.` };
  }

  const [updated] = await db
    .update(gradebookChangeSets)
    .set({ status: 'pending_approval', updatedAt: new Date() })
    .where(eq(gradebookChangeSets.id, row.id))
    .returning();

  await appendGradebookEvent({
    courseId: params.courseId,
    changeSetId: row.id,
    eventType: 'change_set.submitted',
    actorId: params.actorId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    summary: `Submitted change set "${row.title}" for approval.`,
  });

  return { ok: true, changeSet: mapChangeSetRow(updated) };
}

export async function approveAndApplyGradebookChangeSet(params: {
  courseId: string;
  changeSetId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
}): Promise<
  | { ok: true; changeSet: GradebookChangeSet; entries: GradebookEntry[] }
  | { ok: false; status: number; error: string }
> {
  const db = getDb();
  const now = new Date();

  const [row] = await db
    .select()
    .from(gradebookChangeSets)
    .where(
      and(
        eq(gradebookChangeSets.id, params.changeSetId),
        eq(gradebookChangeSets.courseId, params.courseId)
      )
    )
    .limit(1);
  if (!row) return { ok: false, status: 404, error: 'Change set not found.' };
  if (row.status !== 'pending_approval' && row.status !== 'draft') {
    return { ok: false, status: 409, error: `Change set cannot be approved from status "${row.status}".` };
  }

  const items = Array.isArray(row.items) ? (row.items as GradebookChangeSetItem[]) : [];
  if (items.length === 0) {
    return { ok: false, status: 400, error: 'Change set has no items to apply.' };
  }

  // Verify columns belong to course and are not locked
  const colIds = Array.from(new Set(items.map((i) => i.columnId)));
  const cols = await db
    .select()
    .from(gradebookColumns)
    .where(and(eq(gradebookColumns.courseId, params.courseId), inArray(gradebookColumns.id, colIds)));
  const colById = new Map(cols.map((c) => [c.id, c]));
  for (const cid of colIds) {
    const col = colById.get(cid);
    if (!col) return { ok: false, status: 404, error: `Column ${cid} not found in course.` };
    if (col.locked) {
      return { ok: false, status: 409, error: `Column "${col.title}" is locked. Unlock before applying.` };
    }
    // A student may have changed class since the changes were prepared.
    const inClass = new Set(await listBookStudentIds(db, params.courseId, col.sectionId ?? null));
    if (items.some((i) => i.columnId === cid && !inClass.has(i.studentId))) {
      return { ok: false, status: 409, error: `A student in "${col.title}" is no longer in this class.` };
    }
  }

  const updatedChangeSet = await db.transaction(async (tx) => {
    const refreshedItems: GradebookChangeSetItem[] = [];
    for (const item of items) {
      const [existing] = await tx
        .select()
        .from(gradebookEntries)
        .where(
          and(
            eq(gradebookEntries.columnId, item.columnId),
            eq(gradebookEntries.studentId, item.studentId)
          )
        )
        .limit(1);

      // Capture exact pre-apply state so revert always restores cleanly
      const exactBefore = existing
        ? {
            existed: true,
            score:
              existing.score !== null && existing.score !== undefined
                ? Number(existing.score)
                : null,
            status: existing.status as GradebookEntryStatus,
            note: existing.note ?? null,
          }
        : {
            existed: false,
            score: null,
            status: 'normal' as GradebookEntryStatus,
            note: null,
          };

      const nextScore = item.after.status === 'excused' ? null : item.after.score;

      if (existing) {
        await tx
          .update(gradebookEntries)
          .set({
            score: nextScore,
            status: item.after.status,
            note: item.after.note !== undefined ? item.after.note : existing.note,
            updatedById: params.actorId,
            updatedByName: params.actorName,
            updatedAt: now,
          })
          .where(eq(gradebookEntries.id, existing.id));
      } else {
        await tx.insert(gradebookEntries).values({
          id: newGbId('gbent'),
          courseId: params.courseId,
          columnId: item.columnId,
          studentId: item.studentId,
          score: nextScore,
          status: item.after.status,
          note: item.after.note ?? null,
          updatedById: params.actorId,
          updatedByName: params.actorName,
          createdAt: now,
          updatedAt: now,
        });
      }

      refreshedItems.push({ ...item, before: exactBefore });
    }

    const [appliedRow] = await tx
      .update(gradebookChangeSets)
      .set({
        status: 'applied',
        items: refreshedItems,
        reviewedById: params.actorId,
        reviewedByName: params.actorName,
        reviewedAt: now,
        appliedAt: now,
        updatedAt: now,
      })
      .where(eq(gradebookChangeSets.id, row.id))
      .returning();

    return mapChangeSetRow(appliedRow);
  });

  await appendGradebookEvent({
    courseId: params.courseId,
    changeSetId: row.id,
    eventType: 'change_set.approved_and_applied',
    actorId: params.actorId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    summary: `Approved and applied change set "${row.title}" (${items.length} change(s)).`,
    metadata: { itemCount: items.length },
  });

  const entries = await listGradebookEntriesForCourses([params.courseId]);
  return { ok: true, changeSet: updatedChangeSet, entries };
}

export async function rejectGradebookChangeSet(params: {
  courseId: string;
  changeSetId: string;
  reason?: string;
  actorId: string;
  actorName: string;
  actorRole: string;
}): Promise<{ ok: true; changeSet: GradebookChangeSet } | { ok: false; status: number; error: string }> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(gradebookChangeSets)
    .where(
      and(
        eq(gradebookChangeSets.id, params.changeSetId),
        eq(gradebookChangeSets.courseId, params.courseId)
      )
    )
    .limit(1);
  if (!row) return { ok: false, status: 404, error: 'Change set not found.' };
  if (row.status !== 'pending_approval' && row.status !== 'draft') {
    return { ok: false, status: 409, error: `Change set cannot be rejected from status "${row.status}".` };
  }

  const now = new Date();
  const [updated] = await db
    .update(gradebookChangeSets)
    .set({
      status: 'rejected',
      reviewedById: params.actorId,
      reviewedByName: params.actorName,
      reviewedAt: now,
      updatedAt: now,
    })
    .where(eq(gradebookChangeSets.id, row.id))
    .returning();

  await appendGradebookEvent({
    courseId: params.courseId,
    changeSetId: row.id,
    eventType: 'change_set.rejected',
    actorId: params.actorId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    summary: `Rejected change set "${row.title}".`,
    metadata: params.reason ? { reason: params.reason.slice(0, 300) } : {},
  });

  return { ok: true, changeSet: mapChangeSetRow(updated) };
}

class LockedColumnError extends Error {
  readonly title: string;
  constructor(title: string) {
    super(`Column "${title}" is locked.`);
    this.title = title;
  }
}

/**
 * Puts the scores of an applied change set back as they were. A score somebody changed afterwards
 * is newer than what this knows about, so it is left alone and reported in `skipped`.
 */
export async function revertGradebookChangeSet(params: {
  courseId: string;
  changeSetId: string;
  actorId: string;
  actorName: string;
  actorRole: string;
}): Promise<
  | { ok: true; changeSet: GradebookChangeSet; entries: GradebookEntry[]; skipped: string[] }
  | { ok: false; status: number; error: string }
> {
  const db = getDb();
  const now = new Date();

  const [row] = await db
    .select()
    .from(gradebookChangeSets)
    .where(
      and(
        eq(gradebookChangeSets.id, params.changeSetId),
        eq(gradebookChangeSets.courseId, params.courseId)
      )
    )
    .limit(1);
  if (!row) return { ok: false, status: 404, error: 'Change set not found.' };
  if (row.status !== 'applied') {
    return { ok: false, status: 409, error: 'Only applied change sets can be reverted.' };
  }

  const items = Array.isArray(row.items) ? (row.items as GradebookChangeSetItem[]) : [];

  // Students whose score was changed again after this change set; that newer score stays.
  const skipped: string[] = [];
  const revertedChangeSet = await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(gradebookChangeSets)
      .set({ status: 'reverted', revertedAt: now, updatedAt: now })
      .where(and(eq(gradebookChangeSets.id, row.id), eq(gradebookChangeSets.status, 'applied')))
      .returning();
    if (!claimed) return null;

    const columnIds = Array.from(new Set(items.map((i) => i.columnId)));
    const columns = columnIds.length
      ? await tx.select().from(gradebookColumns).where(inArray(gradebookColumns.id, columnIds))
      : [];
    const locked = columns.find((c) => c.locked);
    if (locked) throw new LockedColumnError(locked.title);

    for (const item of items) {
      const [existing] = await tx
        .select()
        .from(gradebookEntries)
        .where(
          and(
            eq(gradebookEntries.columnId, item.columnId),
            eq(gradebookEntries.studentId, item.studentId)
          )
        )
        .limit(1)
        .for('update');

      const untouched =
        existing !== undefined &&
        existing.status === item.after.status &&
        (existing.score === null ? null : Number(existing.score)) === item.after.score &&
        (item.after.note === undefined || (existing.note ?? null) === (item.after.note ?? null));
      if (!untouched) {
        skipped.push(item.studentName ?? item.studentId);
        continue;
      }

      if (!item.before.existed) {
        if (existing) {
          await tx.delete(gradebookEntries).where(eq(gradebookEntries.id, existing.id));
        }
      } else if (existing) {
        await tx
          .update(gradebookEntries)
          .set({
            score: item.before.status === 'excused' ? null : item.before.score,
            status: item.before.status,
            note: item.before.note,
            updatedById: params.actorId,
            updatedByName: params.actorName,
            updatedAt: now,
          })
          .where(eq(gradebookEntries.id, existing.id));
      }
    }

    return mapChangeSetRow(claimed);
  }).catch((err) => {
    if (err instanceof LockedColumnError) return err;
    throw err;
  });
  if (revertedChangeSet instanceof LockedColumnError) {
    return { ok: false, status: 409, error: `Column "${revertedChangeSet.title}" is locked. Unlock it before undoing.` };
  }
  if (!revertedChangeSet) {
    return { ok: false, status: 409, error: 'Only applied change sets can be reverted.' };
  }

  await appendGradebookEvent({
    courseId: params.courseId,
    changeSetId: row.id,
    eventType: 'change_set.reverted',
    actorId: params.actorId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    summary: `Reverted change set "${row.title}" (${items.length - skipped.length} change(s) restored).`,
    metadata: { itemCount: items.length, skippedCount: skipped.length },
  });

  const entries = await listGradebookEntriesForCourses([params.courseId]);
  return { ok: true, changeSet: revertedChangeSet, entries, skipped: Array.from(new Set(skipped)) };
}
