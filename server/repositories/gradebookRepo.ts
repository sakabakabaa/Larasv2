import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  gradebookColumns,
  gradebookEntries,
  gradeReleases,
  submissions,
} from '../db/schema.ts';
import type {
  GradebookBulkAction,
  GradebookColumn,
  GradebookColumnSourceType,
  GradebookEntry,
  GradebookEntryStatus,
} from '../../src/types/lms.ts';

function mapColumnRow(row: typeof gradebookColumns.$inferSelect): GradebookColumn {
  return {
    id: row.id,
    courseId: row.courseId,
    sourceType: row.sourceType as GradebookColumnSourceType,
    sourceId: row.sourceId ?? null,
    title: row.title,
    componentCode: row.componentCode ?? null,
    maxPoints: Number(row.maxPoints),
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

export async function findGradebookColumnBySource(
  courseId: string,
  sourceType: GradebookColumnSourceType,
  sourceId: string | null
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
          : eq(gradebookColumns.sourceId, sourceId)
      )
    )
    .limit(1);
  return row ? mapColumnRow(row) : null;
}

export async function createOrUpsertGradebookColumn(params: {
  courseId: string;
  sourceType: GradebookColumnSourceType;
  sourceId: string | null;
  title: string;
  componentCode: string | null;
  maxPoints: number;
  sortOrder?: number;
  published?: boolean;
  locked?: boolean;
  includeInTotal?: boolean;
  dueDate?: string | null;
}): Promise<GradebookColumn> {
  const db = getDb();
  const now = new Date();

  if (params.sourceType !== 'manual' && params.sourceId) {
    const existing = await findGradebookColumnBySource(
      params.courseId,
      params.sourceType,
      params.sourceId
    );
    if (existing) {
      const [updated] = await db
        .update(gradebookColumns)
        .set({
          title: params.title,
          componentCode: params.componentCode,
          maxPoints: params.maxPoints,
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

  const existingCourseCols = await listGradebookColumnsForCourses([params.courseId]);
  const nextOrder =
    params.sortOrder ??
    (existingCourseCols.reduce((max, c) => Math.max(max, c.sortOrder), 0) + 10);

  const id = `gbcol-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const [row] = await db
    .insert(gradebookColumns)
    .values({
      id,
      courseId: params.courseId,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      title: params.title,
      componentCode: params.componentCode,
      maxPoints: params.maxPoints,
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
  patch: {
    title?: string;
    componentCode?: string | null;
    maxPoints?: number;
    sortOrder?: number;
    published?: boolean;
    locked?: boolean;
    includeInTotal?: boolean;
    dueDate?: string | null;
  }
): Promise<GradebookColumn | null> {
  const db = getDb();
  const [row] = await db
    .update(gradebookColumns)
    .set({
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.componentCode !== undefined ? { componentCode: patch.componentCode } : {}),
      ...(patch.maxPoints !== undefined ? { maxPoints: patch.maxPoints } : {}),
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
 */
export async function syncColumnPublishState(params: {
  column: GradebookColumn;
  published: boolean;
  actorId: string;
  actorName: string;
}): Promise<number> {
  const db = getDb();
  const now = new Date();
  let affected = 0;

  if (params.column.sourceType === 'assignment' && params.column.sourceId) {
    const updatedSubs = await db
      .update(submissions)
      .set({
        released: params.published,
        releasedAt: params.published ? now : null,
        releasedAtLabel: params.published ? now.toISOString() : null,
        updatedAt: now,
      })
      .where(
        and(
          eq(submissions.courseId, params.column.courseId),
          eq(submissions.assignmentId, params.column.sourceId),
          eq(submissions.status, 'graded')
        )
      )
      .returning({ id: submissions.id });
    affected = updatedSubs.length;
  } else {
    const entries = await db
      .select({ id: gradebookEntries.id })
      .from(gradebookEntries)
      .where(eq(gradebookEntries.columnId, params.column.id));
    affected = entries.length;
  }

  const releaseId = `rel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  await db.insert(gradeReleases).values({
    id: releaseId,
    courseId: params.column.courseId,
    assignmentId: params.column.sourceType === 'assignment' ? params.column.sourceId : null,
    assignmentTitle: params.column.title,
    count: affected,
    releasedById: params.actorId,
    releasedBy: params.actorName,
    releasedAtLabel: now.toISOString(),
    releasedAt: now,
    action: params.published ? 'publish' : 'unrelease',
    details: params.published
      ? `Published gradebook column "${params.column.title}".`
      : `Hidden gradebook column "${params.column.title}" from students.`,
    createdAt: now,
    updatedAt: now,
  });

  return affected;
}
