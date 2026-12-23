/** AI helper tools for changing, posting and deleting tasks and live classes that already exist. */
import { isDeepStrictEqual } from 'node:util';
import type { AgentToolDeclaration } from '../aiService.ts';
import { parseLiveStart } from '../liveClassTime.ts';
import * as assignmentsRepo from '../repositories/assignmentsRepo.ts';
import * as auditRepo from '../repositories/auditRepo.ts';
import { changeCourseItem, deleteCourseItem, type LivePatch, type TaskPatch } from '../repositories/courseItemRepo.ts';
import * as liveSessionsRepo from '../repositories/liveSessionsRepo.ts';
import { isValidIsoDate, normalizeTimeToHHMM, parseTimeToMinutes } from '../../src/shared/calendarLayout.ts';
import type { CourseItemChangePayload, CourseItemField, CourseItemValue } from '../../src/shared/courseItemChange.ts';
import type { ExecutedLecturerActionResult, LecturerActionProposal } from '../../src/shared/lecturerAssistant.ts';
import { checkPublishIssues } from '../../src/shared/publishIssues.ts';
import { chooseClass, classFromCard } from './classChoice.ts';
import { text } from './gradeTools.ts';

type Args = Record<string, unknown>;
type Lecturer = { id: string; name: string };
type Kind = CourseItemChangePayload['kind'];
type Wanted = Partial<Record<CourseItemField, unknown>>;

const CLASS = { type: 'string', description: 'Give it to this class only, or "all" for every class.' };

export const COURSE_ITEM_TOOLS: AgentToolDeclaration[] = [
  {
    name: 'propose_change_task',
    description:
      'Prepare a change to an existing task: title, deadline, points, number of tries, class, posting it to students or taking it back to draft, or deleting it. Send only what changes. One call per task.',
    parameters: {
      type: 'object',
      properties: {
        task: { type: 'string', description: 'Task title or ID from list_assignments.' },
        title: { type: 'string' },
        dueDate: { type: 'string', description: 'YYYY-MM-DD' },
        dueTime: { type: 'string', description: 'HH:MM, 24 hours' },
        points: { type: 'integer' },
        tries: { type: 'integer', description: 'How many times a student may hand in.' },
        class: CLASS,
        posted: { type: 'boolean', description: 'true: students can see it. false: draft.' },
        delete: { type: 'boolean', description: 'true deletes the task. Only when the lecturer asks for it.' },
      },
      required: ['task'],
    },
  },
  {
    name: 'propose_change_live_class',
    description:
      'Prepare a change to an existing live class: title, date, time, length, week, class, status (scheduled makes it visible, live opens it, completed ends it), showing its results to students, or deleting it. Send only what changes. One call per live class.',
    parameters: {
      type: 'object',
      properties: {
        liveClass: { type: 'string', description: 'Title or ID from list_live_sessions.' },
        title: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        startTime: { type: 'string', description: 'HH:MM, 24 hours' },
        duration: { type: 'integer', description: 'Minutes, 15 to 240' },
        week: { type: 'integer' },
        class: CLASS,
        status: { type: 'string', enum: ['draft', 'scheduled', 'live', 'completed', 'cancelled'] },
        results: { type: 'boolean', description: 'true shows the results to students. Always alone, and only when the lecturer asks for it.' },
        delete: { type: 'boolean', description: 'true deletes the live class. Only when the lecturer asks for it.' },
      },
      required: ['liveClass'],
    },
  },
];

function pickOne<T extends { id: string; title: string }>(items: T[], wanted: string): T {
  const same = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const exact = items.filter((i) => i.id === wanted || same(i.title) === same(wanted));
  const hits = exact.length > 0 ? exact : wanted ? items.filter((i) => same(i.title).includes(same(wanted))) : [];
  if (hits.length !== 1) {
    throw new Error(`${hits.length > 1 ? 'More than one fits' : 'Nothing fits'} "${wanted}". Ask which one: ${(hits.length ? hits : items).map((i) => i.title).join('; ')}.`);
  }
  return hits[0];
}

const whole = (value: unknown, min: number, max: number, what: string) => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error(`${what} must be a whole number from ${min} to ${max}.`);
  return value;
};
const isoDate = (value: unknown) => {
  if (typeof value !== 'string' || !isValidIsoDate(value)) throw new Error('The date must look like 2026-12-31.');
  return value;
};
const clock = (value: unknown) => {
  if (typeof value !== 'string' || parseTimeToMinutes(value) === null) throw new Error('The time must look like 14:30.');
  return normalizeTimeToHHMM(value);
};
const name = (value: unknown) => {
  const title = text(value);
  if (!title) throw new Error('The title is empty.');
  return title;
};
const yesNo = (value: unknown) => {
  if (typeof value !== 'boolean') throw new Error('Expected true or false.');
  return value;
};
const same = (a: CourseItemValue, b: CourseItemValue, field: CourseItemField) =>
  a === b || ((field === 'dueTime' || field === 'startTime') && parseTimeToMinutes(String(a)) === parseTimeToMinutes(String(b)));

/** Works out the change against what is in the database now, with the same rules as the task and live class pages. */
async function plan(courseId: string, kind: Kind, target: string, wanted: Wanted, remove: boolean): Promise<CourseItemChangePayload> {
  const changes: CourseItemChangePayload['changes'] = [];
  const add = (field: CourseItemField, before: CourseItemValue, clean: (v: unknown) => CourseItemValue) => {
    if (wanted[field] === undefined) return;
    const after = clean(wanted[field]);
    if (!same(before, after, field)) changes.push({ field, before, after });
  };
  const addClass = async (sectionId: string | null) => {
    const before = await classFromCard(courseId, sectionId);
    if (wanted.class !== undefined) {
      const after = await classFromCard(courseId, wanted.class);
      if (after.sectionId !== before.sectionId) {
        changes.push({ field: 'class', before: before.sectionId, after: after.sectionId, beforeName: before.className, afterName: after.className });
      }
    }
    return before.className;
  };
  const after = <T extends CourseItemValue>(field: CourseItemField, now: T) => (changes.find((c) => c.field === field)?.after ?? now) as T;

  if (kind === 'task') {
    const task = pickOne(await assignmentsRepo.listAssignmentsForCourses([courseId], { includeLecturerInsights: true }), target);
    const handIns = await assignmentsRepo.countSubmissionsForAssignment(task.id);
    if (remove) {
      if (handIns > 0) throw new Error('Students already have work on this task, so it cannot be deleted.');
      return { kind, targetId: task.id, title: task.title, className: await addClass(task.sectionId ?? null), changes: [], remove, answerCount: 0 };
    }
    add('title', task.title, name);
    add('dueDate', task.dueDate, isoDate);
    add('dueTime', task.dueTime ?? null, clock);
    add('points', task.points, (v) => whole(v, 1, 1000, 'Points'));
    add('tries', task.allowedAttempts ?? 2, (v) => whole(v, 1, 100, 'Tries'));
    add('posted', task.published !== false, yesNo);
    const className = await addClass(task.sectionId ?? null);
    const rubric = (task.rubric ?? []).reduce((sum, c) => sum + c.maxPoints, 0);
    if (changes.some((c) => c.field === 'points')) {
      if (handIns > 0) throw new Error('Students already have work on this task. Changing the points would change what their scores mean, so do it in the task settings.');
      if (rubric > 0 && rubric !== after('points', task.points)) throw new Error(`The rubric adds up to ${rubric} points. Change the rubric in the task settings first.`);
    }
    if (after<boolean>('posted', false)) {
      if (rubric > 0 && rubric !== after('points', task.points)) throw new Error(`The rubric adds up to ${rubric} points, but the task has ${task.points}. Fix this before posting.`);
      if (after('points', task.points) <= 0) throw new Error('The task needs points before it can be posted.');
    }
    if (changes.some((c) => c.field === 'posted' && c.after === false) && handIns > 0) {
      throw new Error('Students already have work on this task, so it cannot go back to draft.');
    }
    return { kind, targetId: task.id, title: task.title, className, changes, remove, answerCount: 0 };
  }

  const live = pickOne(await liveSessionsRepo.listLiveSessionsForCourses([courseId]), target);
  const row = await liveSessionsRepo.findLiveSessionById(live.id);
  if (!row) throw new Error('This live class no longer exists.');
  const answerCount = Object.keys(live.attempts ?? {}).length;
  if (remove) return { kind, targetId: row.id, title: row.title, className: await addClass(row.sectionId), changes: [], remove, answerCount };
  add('title', row.title, name);
  add('date', row.scheduledDate, isoDate);
  add('startTime', row.startTime, clock);
  add('duration', row.durationMinutes, (v) => whole(v, 15, 240, 'Length'));
  add('week', row.rpsWeek, (v) => (v === null ? null : whole(v, 1, 100, 'Week')));
  add('status', row.status, (v) => {
    if (!['draft', 'scheduled', 'live', 'completed', 'cancelled'].includes(String(v))) throw new Error('Unknown status.');
    return String(v);
  });
  add('results', Boolean(row.resultsReleasedAt), yesNo);
  const className = await addClass(row.sectionId);
  const status = changes.find((c) => c.field === 'status')?.after;
  if (status === 'cancelled' && row.status === 'completed') throw new Error('A finished live class cannot be cancelled.');
  if (status && status !== 'draft' && status !== 'cancelled') {
    const issues = checkPublishIssues((row.elements ?? []) as any, (row.activities ?? undefined) as any);
    if (issues.mustFix.length > 0) throw new Error('The activities of this live class still have problems. Open it in the editor and fix them first.');
  }
  if (changes.some((c) => c.field === 'class') && answerCount > 0) throw new Error('Students already joined this live class, so its class cannot change.');
  const results = changes.find((c) => c.field === 'results');
  if (results) {
    if (results.after === false) throw new Error('Results that were shown cannot be hidden again here, except with Undo within one hour.');
    if (row.status !== 'completed') throw new Error('End the live class before showing its results.');
    if (changes.length > 1) throw new Error('Showing results is always its own step. Prepare it separately.');
  }
  return { kind, targetId: row.id, title: row.title, className, changes, remove, answerCount };
}

/** Runs one of these tools. Returns null when the tool is not one of these. */
export async function runCourseItemTool(
  toolName: string,
  args: Args,
  ctx: { courseId: string; propose: (proposal: Omit<LecturerActionProposal, 'id' | 'courseId'>) => string }
): Promise<Record<string, unknown> | null> {
  if (!COURSE_ITEM_TOOLS.some((t) => t.name === toolName)) return null;
  const kind: Kind = toolName === 'propose_change_task' ? 'task' : 'live_class';
  const wanted: Wanted = { ...args };
  if (args.class !== undefined) wanted.class = (await chooseClass(ctx.courseId, args.class)).sectionId;
  const remove = args.delete === true;
  const payload = await plan(ctx.courseId, kind, text(kind === 'task' ? args.task : args.liveClass), wanted, remove);
  if (!remove && payload.changes.length === 0) throw new Error('Nothing would change. Ask what should be different.');
  const proposalId = ctx.propose({
    actionType: 'change_course_item',
    summary: `${remove ? 'Delete' : 'Change'} ${kind === 'task' ? 'task' : 'live class'} "${payload.title}"`,
    payload,
  });
  return { status: 'proposed', proposalId, message: 'The card is shown. Nothing has changed yet.' };
}

export async function executeCourseItemChange(lecturer: Lecturer, courseId: string, raw: Args): Promise<ExecutedLecturerActionResult> {
  const shown = raw as unknown as CourseItemChangePayload;
  if ((shown.kind !== 'task' && shown.kind !== 'live_class') || !shown.targetId || !Array.isArray(shown.changes)) throw new Error('Invalid change.');
  const remove = shown.remove === true;
  if (!remove && shown.changes.length === 0) throw new Error('Nothing to change.');
  const wanted: Wanted = Object.fromEntries(shown.changes.map((c) => [c.field, c.after]));
  const now = await plan(courseId, shown.kind, shown.targetId, wanted, remove);
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(now)), JSON.parse(JSON.stringify(shown)))) {
    throw new Error('Nothing was changed. Something is different since this card was made. Ask the helper again.');
  }
  const info = { courseId, actorId: lecturer.id, title: now.title };
  let undo: { id: string; expiresAt: string };
  if (remove) {
    undo = await deleteCourseItem(now.kind, now.targetId, info);
  } else {
    const v = Object.fromEntries(now.changes.map((c) => [c.field, c.after])) as Record<CourseItemField, any>;
    const has = (f: CourseItemField) => f in v;
    if (now.kind === 'task') {
      const patch: TaskPatch = {
        ...(has('title') ? { title: v.title } : {}),
        ...(has('dueDate') ? { dueDate: v.dueDate } : {}),
        ...(has('dueTime') ? { dueTime: v.dueTime } : {}),
        ...(has('points') ? { points: v.points } : {}),
        ...(has('tries') ? { allowedAttempts: v.tries } : {}),
        ...(has('posted') ? { published: v.posted } : {}),
        ...(has('class') ? { sectionId: v.class } : {}),
      };
      undo = await changeCourseItem('task', now.targetId, patch, info);
    } else {
      const row = (await liveSessionsRepo.findLiveSessionById(now.targetId))!;
      const date = v.date ?? row.scheduledDate;
      const time = v.startTime ?? row.startTime;
      const minutes = v.duration ?? row.durationMinutes;
      const start = parseLiveStart(date, time) ?? row.createdAt;
      const patch: LivePatch = {
        ...(has('title') ? { title: v.title } : {}),
        ...(has('week') ? { rpsWeek: v.week } : {}),
        ...(has('class') ? { sectionId: v.class } : {}),
        ...(has('date') || has('startTime') || has('duration')
          ? {
              scheduledDate: date, startTime: time, durationMinutes: minutes,
              joinWindowLabel: `Check-in until 15 min after ${time}`,
              joinUntil: new Date(start.getTime() + 15 * 60_000),
              endsAt: new Date(start.getTime() + minutes * 60_000),
            }
          : {}),
        ...(has('status')
          ? { status: v.status, joinWindowOpen: v.status === 'live', ...(v.status === 'live' ? { joinUntil: new Date(start.getTime() + 15 * 60_000) } : {}) }
          : {}),
        ...(has('results') ? { resultsReleasedAt: new Date() } : {}),
      };
      undo = await changeCourseItem('live_class', now.targetId, patch, info);
    }
  }
  await auditRepo.appendAudit({
    category: 'ai',
    actorId: lecturer.id,
    actorName: lecturer.name,
    actorRole: 'dosen',
    courseId,
    action: `AI Action: ${remove ? 'Deleted' : 'Changed'} ${now.kind === 'task' ? 'Task' : 'Live Class'}`,
    target: now.title,
    targetId: now.targetId,
    details: remove
      ? `Confirmed AI proposal to delete it${now.answerCount ? ` with the answers of ${now.answerCount} student(s)` : ''}.`
      : now.changes.map((c) => `${c.field}: ${c.beforeName ?? c.before} -> ${c.afterName ?? c.after}`).join('; '),
  });
  return {
    ok: true, actionType: 'change_course_item', courseId, createdId: now.targetId, title: String(wanted.title ?? now.title),
    entityKind: now.kind === 'task' ? 'assignment' : 'live_session', undo,
  };
}
