/** Takes back changes to who is in a course or class, answers to questions, and reminders. */
import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { assignmentReminders, courseSections, enrollments, qaReplies } from '../db/schema.ts';
import { claimUndo, saveUndo } from './aiUndoRepo.ts';
import { moveStudentsToTheirBook } from './classGradebooksRepo.ts';

export interface EnrollmentUndo {
  courseId: string;
  /** before.status null = was never in the course. */
  items: Array<{
    id: string;
    name: string;
    before: { status: string | null; sectionId: string | null };
    after: { status: string; sectionId: string | null };
  }>;
}

export async function readEnrollments(courseId: string, studentIds: string[]) {
  if (studentIds.length === 0) return new Map<string, { status: string; sectionId: string | null }>();
  const rows = await getDb()
    .select({ studentId: enrollments.studentId, status: enrollments.status, sectionId: enrollments.sectionId })
    .from(enrollments)
    .where(and(eq(enrollments.courseId, courseId), inArray(enrollments.studentId, studentIds)));
  return new Map(rows.map((r) => [r.studentId, { status: r.status, sectionId: r.sectionId }]));
}

/** Returns the names of students who were moved again in the meantime and are left alone. */
export async function undoEnrollments(undoId: string, { courseId, items }: EnrollmentUndo): Promise<string[]> {
  const kept: string[] = [];
  await getDb().transaction(async (tx) => {
    if (!(await claimUndo(undoId, tx))) throw new Error('This can no longer be undone.');
    const classes = new Set((await tx.select({ id: courseSections.id }).from(courseSections).where(eq(courseSections.courseId, courseId))).map((c) => c.id));
    const back: string[] = [];
    for (const item of items) {
      const mine = and(eq(enrollments.courseId, courseId), eq(enrollments.studentId, item.id));
      const [now] = await tx.select().from(enrollments).where(mine).for('update');
      const untouched = now && now.status === item.after.status && now.sectionId === item.after.sectionId;
      if (!untouched || (item.before.sectionId && !classes.has(item.before.sectionId))) {
        kept.push(item.name);
        continue;
      }
      // Never deleted: a new student may have handed something in already. Dropped can be added again.
      await tx
        .update(enrollments)
        .set({ status: item.before.status ?? 'dropped', sectionId: item.before.sectionId, updatedAt: new Date() })
        .where(mine);
      if (item.before.status === 'active') back.push(item.id);
    }
    await moveStudentsToTheirBook(tx, courseId, back);
  });
  return kept;
}

export async function undoAnswer(undoId: string, replyId: string): Promise<void> {
  await getDb().transaction(async (tx) => {
    if (!(await claimUndo(undoId, tx))) throw new Error('This can no longer be undone.');
    await tx.delete(qaReplies).where(eq(qaReplies.id, replyId));
  });
}

export async function sendReminders(info: { courseId: string; actorId: string; title: string; assignmentId: string; studentIds: string[] }) {
  const { assignmentId, studentIds, ...base } = info;
  return await getDb().transaction(async (tx) => {
    const sent = await tx
      .insert(assignmentReminders)
      .values(studentIds.map((studentId) => ({ id: `rem-${assignmentId}-${studentId}`, assignmentId, studentId, sentById: info.actorId })))
      .onConflictDoNothing()
      .returning({ id: assignmentReminders.id });
    return await saveUndo({ ...base, kind: 'reminders', data: { ids: sent.map((r) => r.id) } }, tx);
  });
}

export async function undoReminders(undoId: string, ids: string[]): Promise<void> {
  await getDb().transaction(async (tx) => {
    if (!(await claimUndo(undoId, tx))) throw new Error('This can no longer be undone.');
    if (ids.length > 0) await tx.delete(assignmentReminders).where(inArray(assignmentReminders.id, ids));
  });
}
