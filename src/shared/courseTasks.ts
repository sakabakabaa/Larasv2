import type { Assignment, Submission } from '../types/lms';
import { diffDaysIso } from './academicSchedule';
import { isValidIsoDate } from './calendarLayout';
import { parseAssignmentDueMs } from './courseWorkspaceHelpers';
import { getJakartaTodayIso } from './liveClassHelpers';
import { getOpenRevisionRequest } from './submissionRevisions';

/** Row data for the Tugas tab of a course. Dates and times are Jakarta time. */

export interface LecturerTaskRow {
  task: Assignment;
  handedIn: number;
  toGrade: number;
  /** Graded, but the student cannot see the grade yet. */
  unshared: number;
}

export interface LecturerTaskGroups {
  /** Past the due time, with answers still to grade or share. Never folded away. */
  pastUnfinished: LecturerTaskRow[];
  open: LecturerTaskRow[];
  drafts: LecturerTaskRow[];
  finished: LecturerTaskRow[];
}

export interface StudentTaskRow {
  task: Assignment;
  dueDate: string;
  dueTime: string;
  isLate: boolean;
  /** Calendar days until the due date, negative when it has passed. Null without a valid date. */
  daysLeft: number | null;
  /** The lecturer asked for a new version. */
  isRevision: boolean;
  /** Only set once the lecturer shared the grade. */
  score: number | null;
  hasComment: boolean;
}

const NO_DATE = Number.MAX_SAFE_INTEGER;
const JAKARTA_MS = 7 * 60 * 60 * 1000;

type Due = Pick<Assignment, 'dueDate' | 'dueTime'>;
const dueMs = (due: Due) => parseAssignmentDueMs(due) ?? NO_DATE;

export function groupLecturerTasks(params: {
  tasks: readonly Assignment[];
  submissions: readonly Submission[];
  now: Date;
}): LecturerTaskGroups {
  const rows = new Map<string, LecturerTaskRow>(
    params.tasks.map((task) => [task.id, { task, handedIn: 0, toGrade: 0, unshared: 0 }])
  );
  for (const sub of params.submissions) {
    const row = rows.get(sub.assignmentId);
    if (!row || (sub.status !== 'submitted' && sub.status !== 'graded')) continue;
    row.handedIn += 1;
    if (sub.status === 'submitted') row.toGrade += 1;
    else if (!sub.released) row.unshared += 1;
  }

  const groups: LecturerTaskGroups = { pastUnfinished: [], open: [], drafts: [], finished: [] };
  for (const row of [...rows.values()].sort((a, b) => dueMs(a.task) - dueMs(b.task))) {
    if (!row.task.published) groups.drafts.push(row);
    else if (dueMs(row.task) >= params.now.getTime()) groups.open.push(row);
    else if (row.toGrade > 0 || row.unshared > 0) groups.pastUnfinished.push(row);
    else groups.finished.push(row);
  }
  groups.finished.reverse();
  return groups;
}

/** Due date of a revision request, or the task's own when the lecturer set none. */
function resolveDue(task: Assignment, revisionDueAt: string | undefined): Due {
  const ms = revisionDueAt ? Date.parse(revisionDueAt) : NaN;
  if (Number.isNaN(ms)) return { dueDate: task.dueDate, dueTime: task.dueTime };
  const jakarta = new Date(ms + JAKARTA_MS).toISOString();
  return { dueDate: jakarta.slice(0, 10), dueTime: jakarta.slice(11, 16) };
}

export function groupStudentTasks(params: {
  tasks: readonly Assignment[];
  submissions: readonly Submission[];
  studentId: string;
  now: Date;
}): { todo: StudentTaskRow[]; done: StudentTaskRow[] } {
  const own = new Map(
    params.submissions.filter((s) => s.studentId === params.studentId).map((s) => [s.assignmentId, s])
  );
  const todayIso = getJakartaTodayIso(params.now);
  const todo: StudentTaskRow[] = [];
  const done: StudentTaskRow[] = [];

  for (const task of params.tasks) {
    if (!task.published) continue;
    const sub = own.get(task.id);
    const revision = sub ? getOpenRevisionRequest(sub) : undefined;
    const handedIn = sub?.status === 'submitted' || sub?.status === 'graded';
    const isTodo = !handedIn || Boolean(revision);
    const due = resolveDue(task, revision?.dueAt);
    const shared = sub?.status === 'graded' && sub.released;
    (isTodo ? todo : done).push({
      task,
      ...due,
      // A revision without its own due date is not late: the old date was met already
      isLate: isTodo && dueMs(due) < params.now.getTime() && !(revision && !revision.dueAt),
      daysLeft: isValidIsoDate(due.dueDate) ? diffDaysIso(todayIso, due.dueDate) : null,
      isRevision: Boolean(revision),
      score: shared ? sub.overrideScore ?? sub.score ?? null : null,
      hasComment: Boolean(shared && sub.feedback?.trim()),
    });
  }

  todo.sort((a, b) => Number(b.isLate) - Number(a.isLate) || dueMs(a) - dueMs(b));
  done.sort((a, b) => dueMs(b) - dueMs(a));
  return { todo, done };
}
