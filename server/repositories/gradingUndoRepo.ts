/** Puts grading steps of the AI helper back: scores on hand-ins, sharing, and revision requests. */
import { eq, inArray } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { assignments, gradebookColumns, submissions } from '../db/schema.ts';
import { getSubmissionAdminStampFields } from '../requestContext.ts';
import { claimUndo } from './aiUndoRepo.ts';
import { insertGradeReleaseRecord, readinessToPublish } from './gradesRepo.ts';

type Row = typeof submissions.$inferSelect;
const GRADE_FIELDS = ['status', 'score', 'rubricScores', 'feedback', 'aiFeedback', 'aiFeedbackShown', 'gradedAt', 'gradedByAi', 'aiDraft'] as const;

export interface GradeUndoItem {
  id: string;
  name: string;
  before: Pick<Row, (typeof GRADE_FIELDS)[number]>;
  /** Every later save of the score gets a new moment, so this shows whether it was touched again. */
  savedAt: string | null;
}
export interface SharingUndo {
  courseId: string;
  title: string;
  columnId: string;
  before: boolean;
  after: boolean;
  /** Hand-ins whose visibility changed, with the moment they were first shared. */
  items: Array<{ id: string; name: string; releasedAt: string | null; releasedAtLabel: string | null }>;
}

/** Full rows of these hand-ins, as they are before a change. */
export async function readSubmissions(ids: string[]): Promise<Map<string, Row>> {
  if (ids.length === 0) return new Map();
  const rows = await getDb().select().from(submissions).where(inArray(submissions.id, ids));
  return new Map(rows.map((r) => [r.id, r]));
}

/** Which of these graded hand-ins would be skipped when the column is shared, and why. */
export async function findUnshareable(taskId: string, ids: string[]): Promise<Map<string, string>> {
  const [task] = await getDb().select().from(assignments).where(eq(assignments.id, taskId)).limit(1);
  const blocked = new Map<string, string>();
  if (!task) return blocked;
  for (const row of (await readSubmissions(ids)).values()) {
    if (row.status !== 'graded' || row.released) continue;
    const readiness = readinessToPublish(row, task);
    if (!readiness.ready) blocked.set(row.id, readiness.reasons[0]);
  }
  return blocked;
}

export const gradeFieldsOf = (row: Row) =>
  Object.fromEntries(GRADE_FIELDS.map((f) => [f, row[f] ?? null])) as GradeUndoItem['before'];

const claimOrThrow = async (undoId: string, tx: Parameters<typeof claimUndo>[1]) => {
  if (!(await claimUndo(undoId, tx))) throw new Error('This can no longer be undone.');
};

export async function undoGrades(undoId: string, items: GradeUndoItem[]): Promise<string[]> {
  const kept: string[] = [];
  await getDb().transaction(async (tx) => {
    await claimOrThrow(undoId, tx);
    for (const item of items) {
      const [now] = await tx.select().from(submissions).where(eq(submissions.id, item.id)).for('update');
      if (!now || now.released || now.status !== 'graded' || now.gradedAt !== item.savedAt) {
        kept.push(item.name);
        continue;
      }
      await tx
        .update(submissions)
        .set({ ...item.before, ...getSubmissionAdminStampFields(), updatedAt: new Date() })
        .where(eq(submissions.id, item.id));
    }
  });
  return kept;
}

export async function undoSharing(undoId: string, undo: SharingUndo, actor: { id: string; name: string }): Promise<string[]> {
  const kept: string[] = [];
  await getDb().transaction(async (tx) => {
    await claimOrThrow(undoId, tx);
    const [column] = await tx.select().from(gradebookColumns).where(eq(gradebookColumns.id, undo.columnId)).for('update');
    if (!column || column.published !== undo.after) throw new Error('This was shared or hidden again after that, so it is left as it is.');
    await tx.update(gradebookColumns).set({ published: undo.before, updatedAt: new Date() }).where(eq(gradebookColumns.id, column.id));
    let count = 0;
    for (const item of undo.items) {
      const [now] = await tx.select().from(submissions).where(eq(submissions.id, item.id)).for('update');
      if (!now || now.released !== undo.after || (undo.before && now.status !== 'graded')) {
        kept.push(item.name);
        continue;
      }
      await tx
        .update(submissions)
        .set({
          released: undo.before,
          releasedAt: undo.before && item.releasedAt ? new Date(item.releasedAt) : null,
          releasedAtLabel: undo.before ? item.releasedAtLabel : null,
          ...getSubmissionAdminStampFields(),
          updatedAt: new Date(),
        })
        .where(eq(submissions.id, item.id));
      count += 1;
    }
    await insertGradeReleaseRecord(tx, {
      courseId: undo.courseId,
      assignmentId: column.sourceType === 'assignment' ? column.sourceId : null,
      assignmentTitle: undo.title,
      count,
      releasedById: actor.id,
      releasedBy: actor.name,
      action: undo.before ? 'publish' : 'unrelease',
      details: `Undid an AI helper action for "${undo.title}".`,
    });
  });
  return kept;
}
