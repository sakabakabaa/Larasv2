/** Changes and deletes lessons, tasks, live classes, files, exams and calendar entries for the AI helper, keeping what is needed to put them back. */
import { and, eq, getTableColumns, inArray, isNull } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { getDb } from '../db/client.ts';
import {
  assignmentGradingRules, assignmentReminders, assignments, courseExams, courseFiles, gradingContextLinks, gradingContextMatrices, liveAiGradingBatches,
  liveAiGradingBatchItems, liveAttempts, liveSessions, lessonCompletions, lessons, personalCalendarEvents, qaPosts, submissions, users,
} from '../db/schema.ts';
import { claimUndo, saveUndo } from './aiUndoRepo.ts';
import { setTaskClass } from './assignmentsRepo.ts';

type Kind = 'lesson' | 'task' | 'live_class' | 'file' | 'exam' | 'event';
type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];
type Json = Record<string, unknown>;
export type TaskPatch = Partial<
  Pick<typeof assignments.$inferSelect, 'title' | 'dueDate' | 'dueTime' | 'points' | 'allowedAttempts' | 'published' | 'sectionId'>
>;
export type LivePatch = Partial<
  Pick<
    typeof liveSessions.$inferSelect,
    | 'title' | 'scheduledDate' | 'startTime' | 'durationMinutes' | 'rpsWeek' | 'joinWindowLabel' | 'joinWindowOpen' | 'joinUntil' | 'endsAt'
    | 'status' | 'sectionId' | 'resultsReleasedAt'
  >
>;
export type OtherPatch =
  | Partial<Pick<typeof lessons.$inferSelect, 'title' | 'topic' | 'week'>>
  | Partial<Pick<typeof courseFiles.$inferSelect, 'name' | 'folderId' | 'visibility' | 'visibleSectionIds' | 'trashed' | 'deletedAt'>>
  | Partial<Pick<typeof courseExams.$inferSelect, 'title' | 'date' | 'time' | 'room'>>
  | Partial<Pick<typeof personalCalendarEvents.$inferSelect, 'title' | 'eventDate' | 'startTime' | 'endTime' | 'location' | 'notes'>>;
interface UndoInfo {
  courseId: string;
  actorId: string;
  title: string;
}
const GONE = 'This was changed after that, so it is left as it is.';
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? null)) as T;

/** Rows that vanish with a lesson, task or live class, parents first. */
const DEPENDENTS: Record<Kind, Array<{ name: string; table: PgTable; by: any; parent?: string }>> = {
  lesson: [{ name: 'completions', table: lessonCompletions, by: lessonCompletions.lessonId }],
  task: [
    { name: 'reminders', table: assignmentReminders, by: assignmentReminders.assignmentId },
    { name: 'matrices', table: gradingContextMatrices, by: gradingContextMatrices.assignmentId },
    { name: 'links', table: gradingContextLinks, by: gradingContextLinks.assignmentId },
    { name: 'rules', table: assignmentGradingRules, by: assignmentGradingRules.assignmentId },
  ],
  live_class: [
    { name: 'attempts', table: liveAttempts, by: liveAttempts.sessionId },
    { name: 'batches', table: liveAiGradingBatches, by: liveAiGradingBatches.sessionId },
    { name: 'batchItems', table: liveAiGradingBatchItems, by: liveAiGradingBatchItems.sessionId },
  ],
  file: [],
  exam: [],
  event: [],
};
const TABLES = { lesson: lessons, task: assignments, live_class: liveSessions, file: courseFiles, exam: courseExams, event: personalCalendarEvents };
// Every table here has id and updatedAt; the class is only read for tasks and live classes.
const mainTable = (kind: Kind) => TABLES[kind] as typeof assignments;

/** JSON turns dates into text; the database needs dates again. */
function revive(table: PgTable, row: Json): Json {
  const out = { ...row };
  for (const [key, column] of Object.entries(getTableColumns(table))) {
    if (column.dataType === 'date' && typeof out[key] === 'string') out[key] = new Date(out[key] as string);
  }
  return out;
}

async function lockRow(tx: Tx, kind: Kind, id: string): Promise<Json | undefined> {
  const table = mainTable(kind);
  const [row] = await tx.select().from(table).where(eq(table.id, id)).for('update');
  return row as Json | undefined;
}

/** Someone else's work must not lose its place: a class change is checked by the same rule as on the task page. */
async function changeTaskClass(id: string, sectionId: string | null) {
  const changed = await setTaskClass(id, sectionId);
  if (!changed.ok) throw new Error('Students outside this class already have work or a score on this task.');
}

export async function changeCourseItem(kind: Kind, id: string, patch: TaskPatch | LivePatch | OtherPatch, info: UndoInfo) {
  const [current] = await getDb().select().from(mainTable(kind)).where(eq(mainTable(kind).id, id));
  if (!current) throw new Error(GONE);
  const { sectionId, ...rest } = patch as TaskPatch;
  const oldClass = current.sectionId;
  const moveClass = sectionId !== undefined && sectionId !== oldClass;
  if (kind === 'task' && moveClass) await changeTaskClass(id, sectionId);
  return await getDb().transaction(async (tx) => {
    const row = await lockRow(tx, kind, id);
    if (!row) throw new Error(GONE);
    const set: Json = { ...rest, ...(kind === 'live_class' && moveClass ? { sectionId } : {}) };
    const keys = Object.keys(set);
    const before: Json = Object.fromEntries(keys.map((k) => [k, row[k] ?? null]));
    if (keys.length > 0) await tx.update(mainTable(kind)).set({ ...set, updatedAt: new Date() } as any).where(eq(mainTable(kind).id, id));
    const after: Json = { ...set };
    if (kind === 'task' && moveClass) {
      before.sectionId = oldClass;
      after.sectionId = sectionId;
    }
    return await saveUndo({ ...info, kind: 'course_item', data: plain({ kind, id, before, after }) }, tx);
  });
}

export async function deleteCourseItem(kind: Kind, id: string, info: UndoInfo) {
  return await getDb().transaction(async (tx) => {
    const row = await lockRow(tx, kind, id);
    if (!row) throw new Error(GONE);
    if (kind === 'task') {
      const [work] = await tx.select({ id: submissions.id }).from(submissions).where(eq(submissions.assignmentId, id)).limit(1);
      if (work) throw new Error('Students already have work on this task, so it cannot be deleted.');
    }
    const rows: Record<string, unknown[]> = {};
    for (const d of DEPENDENTS[kind]) rows[d.name] = await tx.select().from(d.table).where(eq(d.by, id));
    // Questions asked in a lesson stay, but lose their link to it.
    const questions = kind === 'lesson' ? (await tx.select({ id: qaPosts.id }).from(qaPosts).where(eq(qaPosts.lessonId, id))).map((q) => q.id) : [];
    await tx.delete(mainTable(kind)).where(eq(mainTable(kind).id, id));
    return await saveUndo({ ...info, kind: 'course_item_removed', data: plain({ kind, row, rows, questions }) }, tx);
  });
}

export async function undoCourseItemChange(undoId: string, data: Json): Promise<void> {
  const { kind, id, before, after } = data as { kind: Kind; id: string; before: Json; after: Json };
  const moveClass = kind === 'task' && 'sectionId' in before;
  const check = (row: Json | undefined, skip?: string) => {
    if (!row || Object.keys(after).some((k) => k !== skip && JSON.stringify(row[k] ?? null) !== JSON.stringify(after[k] ?? null))) throw new Error(GONE);
  };
  const [row] = await getDb().select().from(mainTable(kind)).where(eq(mainTable(kind).id, id));
  check(row as Json | undefined);
  // First, because it is refused when students of the new class already have work.
  if (moveClass) await changeTaskClass(id, before.sectionId as string | null);
  await getDb().transaction(async (tx) => {
    const now = await lockRow(tx, kind, id);
    check(now, moveClass ? 'sectionId' : undefined);
    if (kind === 'task' && before.published === false) {
      const [work] = await tx.select({ id: submissions.id }).from(submissions).where(eq(submissions.assignmentId, id)).limit(1);
      if (work) throw new Error('Students already started this task, so it stays posted.');
    }
    if (kind === 'live_class' && 'sectionId' in before) {
      const [work] = await tx.select({ id: liveAttempts.id }).from(liveAttempts).where(eq(liveAttempts.sessionId, id)).limit(1);
      if (work) throw new Error('Students already joined this live class, so its class stays.');
    }
    if (!(await claimUndo(undoId, tx))) throw new Error('This can no longer be undone.');
    const { sectionId, ...rest } = before;
    const set = kind === 'live_class' ? before : rest;
    if (Object.keys(set).length > 0) {
      await tx.update(mainTable(kind)).set({ ...revive(mainTable(kind), set), updatedAt: new Date() } as any).where(eq(mainTable(kind).id, id));
    }
  });
}

export async function undoCourseItemRemoval(undoId: string, data: Json): Promise<void> {
  const { kind, row, rows, questions = [] } = data as { kind: Kind; row: Json; rows: Record<string, Json[]>; questions?: string[] };
  await getDb().transaction(async (tx) => {
    if (!(await claimUndo(undoId, tx))) throw new Error('This can no longer be undone.');
    await tx.insert(mainTable(kind)).values(revive(mainTable(kind), row) as any);
    for (const d of DEPENDENTS[kind]) {
      let list = rows[d.name] ?? [];
      const people = [...new Set(list.map((r) => r.studentId).filter((v): v is string => typeof v === 'string'))];
      if (people.length > 0) {
        // An account removed within the hour cannot get its answers back.
        const known = new Set((await tx.select({ id: users.id }).from(users).where(inArray(users.id, people))).map((u) => u.id));
        list = list.filter((r) => typeof r.studentId !== 'string' || known.has(r.studentId));
      }
      if (list.length > 0) await tx.insert(d.table).values(list.map((r) => revive(d.table, r)) as any);
    }
    if (questions.length > 0) await tx.update(qaPosts).set({ lessonId: String(row.id) }).where(and(inArray(qaPosts.id, questions), isNull(qaPosts.lessonId)));
  });
}
