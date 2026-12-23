import { and, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  assignmentReminders,
  assignments,
  enrollments,
  gradebookColumns,
  gradebookEntries,
  submissions,
} from '../db/schema.ts';
import { moveStudentsToTheirBook } from './classGradebooksRepo.ts';
import type {
  ActivityElement,
  ActivityMeta,
  ActivityVersion,
  Assignment,
  AssignmentCategory,
  RubricCriterion,
} from '../../src/types/lms.ts';
import { computeRubricHash } from '../../src/shared/gradingRules.ts';
import { sanitizeActivityElementForStudent } from '../../src/shared/interactiveAssignment.ts';

function mapAssignmentRow(
  row: typeof assignments.$inferSelect,
  options?: {
    includeLecturerInsights?: boolean;
    sanitizeElementsForStudent?: boolean;
    releasedAssignmentIds?: ReadonlySet<string>;
  }
): Assignment {
  const includeInsights = options?.includeLecturerInsights !== false;
  const rawElements = (row.elements as ActivityElement[] | null) ?? undefined;
  const rawActivities = (row.activities as ActivityMeta[] | null) ?? undefined;
  const shouldMaskElements =
    Boolean(options?.sanitizeElementsForStudent) &&
    !options?.releasedAssignmentIds?.has(row.id);

  const elements =
    rawElements && shouldMaskElements
      ? rawElements.map(sanitizeActivityElementForStudent)
      : rawElements;

  return {
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    category: row.category as AssignmentCategory,
    dueDate: row.dueDate,
    dueTime: row.dueTime,
    sectionId: row.sectionId,
    points: row.points,
    allowedAttempts: row.allowedAttempts,
    publicToken: row.publicToken,
    published: row.published,
    brief: row.brief,
    instructions: row.instructions as string[],
    rubric: row.rubric as RubricCriterion[],
    attachments: row.attachments as Assignment['attachments'],
    ...(includeInsights ? { commonErrors: row.commonErrors as string[] } : {}),
    elements,
    ...(rawActivities ? { activities: rawActivities } : {}),
    versions: shouldMaskElements
      ? undefined
      : ((row.versions as ActivityVersion[] | null) ?? undefined),
    updatedAt: row.updatedAt.toISOString(),
    rubricHash: computeRubricHash(row.rubric as RubricCriterion[]),
  };
}

export async function listAssignmentsForCourses(
  courseIds: string[],
  options?: {
    includeLecturerInsights?: boolean;
    sanitizeElementsForStudent?: boolean;
    releasedAssignmentIds?: ReadonlySet<string>;
    publishedOnly?: boolean;
  }
): Promise<Assignment[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const conditions = [inArray(assignments.courseId, courseIds), isNull(assignments.archivedAt)];
  if (options?.publishedOnly) {
    conditions.push(eq(assignments.published, true));
  }
  const rows = await db
    .select()
    .from(assignments)
    .where(and(...conditions))
    .orderBy(desc(assignments.createdAt));
  return rows.map((row) => mapAssignmentRow(row, options));
}

export async function findAssignmentById(assignmentId: string): Promise<Assignment | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(assignments)
    .where(eq(assignments.id, assignmentId))
    .limit(1);
  return row ? mapAssignmentRow(row) : null;
}

export async function isAssignmentArchived(assignmentId: string): Promise<boolean> {
  const [row] = await getDb()
    .select({ archivedAt: assignments.archivedAt })
    .from(assignments)
    .where(eq(assignments.id, assignmentId))
    .limit(1);
  return Boolean(row?.archivedAt);
}

export async function findAssignmentByPublicToken(
  publicToken: string,
  options?: { includeLecturerInsights?: boolean; sanitizeElementsForStudent?: boolean }
): Promise<Assignment | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(assignments)
    .where(eq(assignments.publicToken, publicToken))
    .limit(1);
  return row ? mapAssignmentRow(row, options) : null;
}

export async function createAssignmentRecord(params: {
  courseId: string;
  /** The one class this task is for; null or absent = every class. */
  sectionId?: string | null;
  title: string;
  category: AssignmentCategory;
  dueDate: string;
  dueTime?: string;
  points: number;
  allowedAttempts?: number;
  published?: boolean;
  brief: string;
  instructions?: string[];
  criteria?: {
    title: string;
    maxPoints: number;
    exemplary?: string;
    proficient?: string;
    developing?: string;
  }[];
  elements?: ActivityElement[];
  activities?: ActivityMeta[] | null;
}): Promise<Assignment> {
  const db = getDb();
  const now = new Date();
  const id = `asg-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const publicToken = `tk-${params.courseId}-${Math.random().toString(36).slice(2, 8)}`;

  const criteria = params.criteria ?? [];
  const rubric: RubricCriterion[] =
    criteria.length > 0
      ? criteria.map((c, idx) => ({
          id: `rc-${Date.now()}-${idx}`,
          title: c.title,
          maxPoints: c.maxPoints,
          levels: [
            {
              label: 'Exemplary',
              points: c.maxPoints,
              description: c.exemplary || 'Exceeds expectations cleanly.',
            },
            {
              label: 'Proficient',
              points: Math.round(c.maxPoints * 0.8),
              description: c.proficient || 'Meets core goals.',
            },
            {
              label: 'Developing',
              points: Math.round(c.maxPoints * 0.55),
              description: c.developing || 'Needs further depth.',
            },
          ],
        }))
      : [
          {
            id: `rc-${Date.now()}-0`,
            title: 'Overall Quality & Accuracy',
            maxPoints: params.points,
            levels: [
              { label: 'Exemplary', points: params.points, description: 'Thorough and accurate.' },
              {
                label: 'Proficient',
                points: Math.round(params.points * 0.82),
                description: 'Solid work.',
              },
              {
                label: 'Developing',
                points: Math.round(params.points * 0.6),
                description: 'Needs revision.',
              },
            ],
          },
        ];

  const isPublished = params.published ?? true;

  const [row] = await db
    .insert(assignments)
    .values({
      id,
      courseId: params.courseId,
      sectionId: params.sectionId ?? null,
      title: params.title.trim(),
      category: params.category,
      dueDate: params.dueDate,
      dueTime: params.dueTime || '11:59 PM',
      points: params.points,
      allowedAttempts: params.allowedAttempts ?? 2,
      publicToken,
      published: isPublished,
      brief: params.brief.trim(),
      instructions:
        params.instructions && params.instructions.length > 0
          ? params.instructions
          : isPublished
            ? ['Hand in your response before the deadline.']
            : [],
      rubric,
      attachments: [],
      commonErrors: [],
      elements: params.elements ?? null,
      activities: params.activities ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return mapAssignmentRow(row);
}

/**
 * Gives a task to one class, or to every class with null. Refused while students who would lose it
 * already have work or a score on it, so nothing they did can disappear. Returns how many there are.
 */
export async function setTaskClass(
  assignmentId: string,
  sectionId: string | null
): Promise<{ ok: true } | { ok: false; studentCount: number }> {
  return await getDb().transaction(async (tx) => {
    const [task] = await tx
      .select({ courseId: assignments.courseId, sectionId: assignments.sectionId })
      .from(assignments)
      .where(eq(assignments.id, assignmentId))
      .for('update');
    if (!task || task.sectionId === sectionId) return { ok: true as const };

    const scored = await tx
      .select({ studentId: gradebookEntries.studentId })
      .from(gradebookEntries)
      .innerJoin(gradebookColumns, eq(gradebookColumns.id, gradebookEntries.columnId))
      .where(
        and(
          eq(gradebookColumns.sourceType, 'assignment'),
          eq(gradebookColumns.sourceId, assignmentId),
          or(isNotNull(gradebookEntries.score), ne(gradebookEntries.status, 'normal'))
        )
      );
    if (sectionId) {
      const worked = await tx
        .select({ studentId: submissions.studentId })
        .from(submissions)
        .where(
          and(
            eq(submissions.assignmentId, assignmentId),
            or(inArray(submissions.status, ['submitted', 'graded']), isNotNull(submissions.draftAnswers))
          )
        );
      const hasWork = new Set([...worked, ...scored].map((r) => r.studentId));
      const active = await tx
        .select({ studentId: enrollments.studentId, sectionId: enrollments.sectionId })
        .from(enrollments)
        .where(and(eq(enrollments.courseId, task.courseId), eq(enrollments.status, 'active')));
      const studentCount = active.filter((s) => s.sectionId !== sectionId && hasWork.has(s.studentId)).length;
      if (studentCount > 0) return { ok: false as const, studentCount };
    }

    await tx
      .update(assignments)
      .set({ sectionId, updatedAt: new Date() })
      .where(eq(assignments.id, assignmentId));
    // Someone who changed class earlier can have a score that stayed behind; it can follow them now.
    await moveStudentsToTheirBook(tx, task.courseId, [...new Set(scored.map((r) => r.studentId))]);
    return { ok: true as const };
  });
}

export async function updateAssignmentBuilderElements(
  assignmentId: string,
  elements: ActivityElement[],
  meta?: {
    title?: string;
    category?: AssignmentCategory;
    dueDate?: string;
    dueTime?: string;
    points?: number;
    allowedAttempts?: number;
    brief?: string;
    instructions?: string[];
    rubric?: RubricCriterion[];
    activities?: ActivityMeta[] | null;
    published?: boolean;
    saveVersionLabel?: string;
  }
): Promise<Assignment | null> {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(assignments)
    .where(eq(assignments.id, assignmentId))
    .limit(1);
  if (!existing) return null;

  const existingActivities =
    (existing.activities as ActivityMeta[] | null | undefined) ?? undefined;
  const nextActivities: ActivityMeta[] | null =
    meta?.activities === undefined ? (existingActivities ?? null) : meta.activities;

  const prevVersions = (existing.versions as ActivityVersion[] | null) ?? [];
  const nowLabel = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const nextVersions = meta?.saveVersionLabel
    ? [
        {
          id: `aver-${Date.now()}`,
          savedAt: `Today, ${nowLabel}`,
          label: meta.saveVersionLabel,
          elements: JSON.parse(JSON.stringify(elements)),
          ...(nextActivities ? { activities: JSON.parse(JSON.stringify(nextActivities)) } : {}),
        },
        ...prevVersions,
      ]
    : prevVersions;

  const [row] = await db
    .update(assignments)
    .set({
      title: meta?.title !== undefined ? meta.title : existing.title,
      category: meta?.category !== undefined ? meta.category : existing.category,
      dueDate: meta?.dueDate !== undefined ? meta.dueDate : existing.dueDate,
      dueTime: meta?.dueTime !== undefined ? meta.dueTime : existing.dueTime,
      points: meta?.points !== undefined ? meta.points : existing.points,
      allowedAttempts:
        meta?.allowedAttempts !== undefined ? meta.allowedAttempts : existing.allowedAttempts,
      brief: meta?.brief !== undefined ? meta.brief : existing.brief,
      instructions:
        meta?.instructions !== undefined ? meta.instructions : existing.instructions,
      rubric: meta?.rubric !== undefined ? meta.rubric : existing.rubric,
      published: meta?.published !== undefined ? meta.published : existing.published,
      elements,
      activities: nextActivities,
      versions: nextVersions,
      updatedAt: new Date(),
    })
    .where(eq(assignments.id, assignmentId))
    .returning();

  return row ? mapAssignmentRow(row) : null;
}

export async function restoreAssignmentBuilderVersion(
  assignmentId: string,
  versionId: string
): Promise<Assignment | null> {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(assignments)
    .where(eq(assignments.id, assignmentId))
    .limit(1);
  if (!existing) return null;
  const versions = (existing.versions as ActivityVersion[] | null) ?? [];
  const ver = versions.find((v) => v.id === versionId);
  if (!ver) return null;

  const restoredActivities: ActivityMeta[] | null = Array.isArray(ver.activities)
    ? JSON.parse(JSON.stringify(ver.activities))
    : null;

  const [row] = await db
    .update(assignments)
    .set({
      elements: JSON.parse(JSON.stringify(ver.elements)),
      activities: restoredActivities,
      updatedAt: new Date(),
    })
    .where(eq(assignments.id, assignmentId))
    .returning();

  return row ? mapAssignmentRow(row) : null;
}

export async function countSubmissionsForAssignment(assignmentId: string): Promise<number> {
  const db = getDb();
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(submissions)
    .where(eq(submissions.assignmentId, assignmentId));
  return row?.count ?? 0;
}

export async function deleteAssignmentRecord(assignmentId: string): Promise<boolean> {
  const db = getDb();
  const deleted = await db
    .delete(assignments)
    .where(eq(assignments.id, assignmentId))
    .returning({ id: assignments.id });
  return deleted.length > 0;
}

export async function recordAssignmentReminder(
  assignmentId: string,
  studentId: string,
  sentById: string
) {
  const db = getDb();
  const now = new Date();
  await db
    .insert(assignmentReminders)
    .values({
      id: `rem-${assignmentId}-${studentId}`,
      assignmentId,
      studentId,
      sentById,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
}

/** When the lecturer reminded this student, for the given tasks only. */
export async function listRemindersForStudent(
  studentId: string,
  assignmentIds: string[]
): Promise<{ assignmentId: string; remindedAt: string }[]> {
  if (assignmentIds.length === 0) return [];
  const rows = await getDb()
    .select({ assignmentId: assignmentReminders.assignmentId, remindedAt: assignmentReminders.createdAt })
    .from(assignmentReminders)
    .where(
      and(eq(assignmentReminders.studentId, studentId), inArray(assignmentReminders.assignmentId, assignmentIds))
    );
  return rows.map((r) => ({ assignmentId: r.assignmentId, remindedAt: r.remindedAt.toISOString() }));
}

export async function listRemindersForAssignments(assignmentIds: string[]): Promise<Record<string, boolean>> {
  if (assignmentIds.length === 0) return {};
  const db = getDb();
  const rows = await db
    .select()
    .from(assignmentReminders)
    .where(inArray(assignmentReminders.assignmentId, assignmentIds));
  const out: Record<string, boolean> = {};
  for (const r of rows) {
    out[`${r.assignmentId}:${r.studentId}`] = true;
  }
  return out;
}
