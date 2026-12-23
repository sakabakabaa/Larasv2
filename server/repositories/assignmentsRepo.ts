import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { assignmentReminders, assignments, submissions } from '../db/schema.ts';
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
