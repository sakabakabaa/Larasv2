/** AI helper tools for changing, posting and deleting things that already exist: lessons, tasks, live classes, files, exams, calendar entries. */
import { isDeepStrictEqual } from 'node:util';
import type { AgentToolDeclaration } from '../aiService.ts';
import { parseLiveStart } from '../liveClassTime.ts';
import * as assignmentsRepo from '../repositories/assignmentsRepo.ts';
import * as auditRepo from '../repositories/auditRepo.ts';
import * as calendarEventsRepo from '../repositories/calendarEventsRepo.ts';
import * as courseSectionsRepo from '../repositories/courseSectionsRepo.ts';
import * as coursesRepo from '../repositories/coursesRepo.ts';
import * as filesRepo from '../repositories/filesRepo.ts';
import { changeCourseItem, deleteCourseItem, type LivePatch, type OtherPatch, type TaskPatch } from '../repositories/courseItemRepo.ts';
import * as liveSessionsRepo from '../repositories/liveSessionsRepo.ts';
import { isValidIsoDate, normalizeTimeToHHMM, parseTimeToMinutes, validateExamInput, validatePersonalEventInput } from '../../src/shared/calendarLayout.ts';
import type { CourseItemChangePayload, CourseItemField, CourseItemValue } from '../../src/shared/courseItemChange.ts';
import type { ExecutedLecturerActionResult, LecturerActionProposal } from '../../src/shared/lecturerAssistant.ts';
import { checkPublishIssues } from '../../src/shared/publishIssues.ts';
import { chooseClass, classFromCard } from './classChoice.ts';
import { text } from './gradeTools.ts';

type Args = Record<string, unknown>;
type Lecturer = { id: string; name: string };
type Kind = CourseItemChangePayload['kind'];
type Wanted = Partial<Record<CourseItemField, unknown>>;

const KIND_NAME: Record<Kind, string> = { lesson: 'lesson', task: 'task', live_class: 'live class', file: 'file', exam: 'exam', event: 'calendar entry' };
const CLASS = { type: 'string', description: 'Give it to this class only, or "all" for every class.' };

const HAS_WORK = 'Students already have work on this task. It cannot be deleted, taken back to draft or given other points here, so do not offer any of these.';

export const COURSE_ITEM_TOOLS: AgentToolDeclaration[] = [
  {
    name: 'propose_change_lesson',
    description: 'Prepare a change to an existing lesson: title, topic or week, or deleting it. Send only what changes. One call per lesson. For what is inside the lesson use propose_update_visual_blocks.',
    parameters: {
      type: 'object',
      properties: {
        lesson: { type: 'string', description: 'Lesson title or ID from list_lessons.' },
        title: { type: 'string' },
        topic: { type: 'string' },
        week: { type: 'integer' },
        delete: { type: 'boolean', description: 'true deletes the lesson. Only when the lecturer asks for it.' },
      },
      required: ['lesson'],
    },
  },
  {
    name: 'propose_change_task',
    description:
      'Prepare a change to an existing task: title, deadline, points, number of tries, class, posting it to students or taking it back to draft, or deleting it. Once students have work on it, deleting, taking it back to draft and changing points are not possible. Send only what changes. One call per task.',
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
  {
    name: 'propose_change_file',
    description: 'Prepare a change to a course file: name, folder, who can see it, moving it to the trash or taking it back out. Send only what changes. One call per file.',
    parameters: {
      type: 'object',
      properties: {
        file: { type: 'string', description: 'File name or ID from search_course_files.' },
        name: { type: 'string', description: 'New name, keeping the ending such as .pdf.' },
        folder: { type: 'string', description: 'Name of an existing folder, or "none" for the top level.' },
        visibleTo: { type: 'array', items: { type: 'string' }, description: '["all"], ["lecturer"], or class names.' },
        delete: { type: 'boolean', description: 'true moves it to the trash. Only when the lecturer asks for it.' },
        restore: { type: 'boolean', description: 'true takes it back out of the trash.' },
      },
      required: ['file'],
    },
  },
  {
    name: 'list_calendar',
    description: "Read the exams of this course and the lecturer's own calendar entries.",
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'propose_change_calendar_item',
    description: "Prepare a change to an exam of this course or one of the lecturer's own calendar entries, or deleting it. Send only what changes.",
    parameters: {
      type: 'object',
      properties: {
        item: { type: 'string', description: 'Title or ID from list_calendar.' },
        title: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD' },
        startTime: { type: 'string', description: 'HH:MM, 24 hours' },
        endTime: { type: 'string', description: 'HH:MM. Not for exams.' },
        room: { type: 'string' },
        notes: { type: 'string', description: 'Not for exams.' },
        delete: { type: 'boolean', description: 'Only when the lecturer asks for it.' },
      },
      required: ['item'],
    },
  },
];

export function pickOne<T extends { id: string; title: string }>(items: T[], wanted: string): T {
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
async function plan(lecturerId: string, courseId: string, kind: Kind, target: string, wanted: Wanted, remove: boolean): Promise<CourseItemChangePayload> {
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
      if (handIns > 0) throw new Error(HAS_WORK);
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
      if (handIns > 0) throw new Error(HAS_WORK);
      if (rubric > 0 && rubric !== after('points', task.points)) throw new Error(`The rubric adds up to ${rubric} points. Change the rubric in the task settings first.`);
    }
    if (after<boolean>('posted', false)) {
      if (rubric > 0 && rubric !== after('points', task.points)) throw new Error(`The rubric adds up to ${rubric} points, but the task has ${task.points}. Fix this before posting.`);
      if (after('points', task.points) <= 0) throw new Error('The task needs points before it can be posted.');
    }
    if (changes.some((c) => c.field === 'posted' && c.after === false) && handIns > 0) {
      throw new Error(HAS_WORK);
    }
    return { kind, targetId: task.id, title: task.title, className, changes, remove, answerCount: 0 };
  }

  const done = (item: { id: string; title: string }) => ({
    kind, targetId: item.id, title: item.title, className: null, changes: remove ? [] : changes, remove, answerCount: 0,
  });
  if (kind === 'lesson') {
    const lesson = pickOne(await coursesRepo.listLessonsForCourses([courseId], lecturerId, true), target);
    add('title', lesson.title, name);
    add('topic', lesson.topic, (v) => text(v));
    add('week', lesson.week, (v) => whole(v, 1, 100, 'Week'));
    return done(lesson);
  }
  if (kind === 'file') {
    const all = await filesRepo.listFilesForCourses([courseId], { includeTrashed: true });
    const wantsTrash = wanted.inTrash === false;
    const file = pickOne(all.filter((f) => f.id === target || Boolean(f.trashed) === wantsTrash).map((f) => ({ ...f, title: f.name })), target);
    if (file.trashed && (remove || wanted.inTrash === undefined)) throw new Error('This file is in the trash.');
    add('title', file.name, name);
    add('inTrash', Boolean(file.trashed), yesNo);
    if (wanted.folder !== undefined) {
      const folders = await filesRepo.listFoldersForCourses([courseId]);
      const to = wanted.folder === null ? null : folders.find((f) => f.id === wanted.folder);
      if (to === undefined) throw new Error('This folder no longer exists.');
      if ((to?.id ?? null) !== (file.folderId ?? null)) {
        changes.push({
          field: 'folder', before: file.folderId ?? null, after: to?.id ?? null,
          beforeName: folders.find((f) => f.id === file.folderId)?.name ?? null, afterName: to?.name ?? null,
        });
      }
    }
    if (wanted.visibleTo !== undefined) {
      const names = new Map((await courseSectionsRepo.listSectionsWithCounts(courseId)).sections.map((s) => [s.id, s.name]));
      const before = file.visibility === 'sections' ? [...file.visibleSectionIds].sort().join(',') : file.visibility;
      const to = String(wanted.visibleTo);
      const label = (v: string) => (v === 'all' || v === 'lecturer_only' ? null : v.split(',').map((id) => names.get(id) ?? '?').join(', '));
      if (to !== 'all' && to !== 'lecturer_only' && to.split(',').some((id) => !names.has(id))) throw new Error('This class is not part of the course.');
      if (to !== before) changes.push({ field: 'visibleTo', before, after: to, beforeName: label(before), afterName: label(to) });
    }
    return done(file);
  }
  if (kind === 'exam') {
    const exam = pickOne(await coursesRepo.listExamsForCourses([courseId]), target);
    add('title', exam.title, name);
    add('date', exam.date, isoDate);
    add('startTime', exam.time, clock);
    add('room', exam.room, (v) => text(v));
    const valid = validateExamInput({ title: after('title', exam.title), date: after('date', exam.date), time: after('startTime', exam.time), room: after('room', exam.room) });
    if (!remove && !valid.ok) throw new Error(valid.error);
    return done(exam);
  }
  if (kind === 'event') {
    const event = pickOne(await calendarEventsRepo.listPersonalEventsForUser(lecturerId), target);
    add('title', event.title, name);
    add('date', event.eventDate, isoDate);
    if (event.allDay && (wanted.startTime !== undefined || wanted.endTime !== undefined)) throw new Error('This entry is for the whole day. Change that in the calendar first.');
    add('startTime', event.startTime, clock);
    add('endTime', event.endTime, clock);
    add('room', event.location, (v) => text(v));
    add('notes', event.notes, (v) => text(v, 2000));
    const valid = validatePersonalEventInput({
      ...event, title: after('title', event.title), eventDate: after('date', event.eventDate), startTime: after('startTime', event.startTime),
      endTime: after('endTime', event.endTime), location: after('room', event.location), notes: after('notes', event.notes),
    });
    if (!remove && !valid.ok) throw new Error(valid.error);
    return done(event);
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
  ctx: { courseId: string; lecturer: Lecturer; propose: (proposal: Omit<LecturerActionProposal, 'id' | 'courseId'>) => string }
): Promise<Record<string, unknown> | null> {
  if (!COURSE_ITEM_TOOLS.some((t) => t.name === toolName)) return null;
  const { courseId } = ctx;
  if (toolName === 'list_calendar') {
    const [exams, events] = await Promise.all([coursesRepo.listExamsForCourses([courseId]), calendarEventsRepo.listPersonalEventsForUser(ctx.lecturer.id)]);
    return {
      exams: exams.map(({ id, title, date, time, room }) => ({ id, title, date, time, room })),
      ownEntries: events.slice(-60).map((e) => ({ id: e.id, title: e.title, date: e.eventDate, startTime: e.startTime, endTime: e.endTime, allDay: e.allDay, room: e.location })),
    };
  }
  let kind: Kind = toolName === 'propose_change_task' ? 'task' : 'live_class';
  let target = text(kind === 'task' ? args.task : args.liveClass);
  const wanted: Wanted = { ...args };
  if (toolName === 'propose_change_lesson') {
    kind = 'lesson';
    target = text(args.lesson);
  } else if (toolName === 'propose_change_file') {
    kind = 'file';
    target = text(args.file);
    if (args.name !== undefined) wanted.title = args.name;
    if (args.restore === true) wanted.inTrash = false;
    if (args.folder !== undefined) {
      const asked = text(args.folder).toLowerCase();
      const folders = await filesRepo.listFoldersForCourses([courseId]);
      wanted.folder = asked === 'none' ? null : pickOne(folders.map((f) => ({ id: f.id, title: f.name })), text(args.folder)).id;
    }
    if (args.visibleTo !== undefined) {
      const asked = (Array.isArray(args.visibleTo) ? args.visibleTo : [args.visibleTo]).map((v) => text(v)).filter(Boolean);
      if (asked.length === 0) throw new Error('Ask who should see the file.');
      if (asked.some((v) => v.toLowerCase() === 'lecturer')) wanted.visibleTo = 'lecturer_only';
      else {
        const ids = await Promise.all(asked.map(async (v) => (await chooseClass(courseId, v)).sectionId));
        wanted.visibleTo = ids.includes(null) ? 'all' : [...new Set(ids as string[])].sort().join(',');
      }
    }
  } else if (toolName === 'propose_change_calendar_item') {
    const [exams, events] = await Promise.all([coursesRepo.listExamsForCourses([courseId]), calendarEventsRepo.listPersonalEventsForUser(ctx.lecturer.id)]);
    target = pickOne([...exams, ...events].map(({ id, title }) => ({ id, title })), text(args.item)).id;
    kind = exams.some((e) => e.id === target) ? 'exam' : 'event';
    if (kind === 'exam' && (args.endTime !== undefined || args.notes !== undefined)) throw new Error('An exam has no end time or notes here.');
  }
  if (args.class !== undefined) wanted.class = (await chooseClass(ctx.courseId, args.class)).sectionId;
  const remove = args.delete === true;
  const payload = await plan(ctx.lecturer.id, courseId, kind, target, wanted, remove);
  if (!remove && payload.changes.length === 0) throw new Error('Nothing would change. Ask what should be different.');
  const proposalId = ctx.propose({
    actionType: 'change_course_item',
    summary: `${remove ? 'Delete' : 'Change'} ${KIND_NAME[kind]} "${payload.title}"`,
    payload,
  });
  return { status: 'proposed', proposalId, message: 'The card is shown. Nothing has changed yet.' };
}

export async function executeCourseItemChange(lecturer: Lecturer, courseId: string, raw: Args): Promise<ExecutedLecturerActionResult> {
  const shown = raw as unknown as CourseItemChangePayload;
  if (!(shown.kind in KIND_NAME) || !shown.targetId || !Array.isArray(shown.changes)) throw new Error('Invalid change.');
  const remove = shown.remove === true;
  if (!remove && shown.changes.length === 0) throw new Error('Nothing to change.');
  const wanted: Wanted = Object.fromEntries(shown.changes.map((c) => [c.field, c.after]));
  const now = await plan(lecturer.id, courseId, shown.kind, shown.targetId, wanted, remove);
  if (!isDeepStrictEqual(JSON.parse(JSON.stringify(now)), JSON.parse(JSON.stringify(shown)))) {
    throw new Error('Nothing was changed. Something is different since this card was made. Ask the helper again.');
  }
  const info = { courseId, actorId: lecturer.id, title: now.title };
  let undo: { id: string; expiresAt: string };
  if (remove && now.kind === 'file') {
    undo = await changeCourseItem('file', now.targetId, { trashed: true, deletedAt: new Date() }, info);
  } else if (remove) {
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
    } else if (now.kind === 'lesson') {
      const patch: OtherPatch = { ...(has('title') ? { title: v.title } : {}), ...(has('topic') ? { topic: v.topic } : {}), ...(has('week') ? { week: v.week } : {}) };
      undo = await changeCourseItem('lesson', now.targetId, patch, info);
    } else if (now.kind === 'file') {
      const patch: OtherPatch = {
        ...(has('title') ? { name: v.title } : {}),
        ...(has('folder') ? { folderId: v.folder } : {}),
        ...(has('inTrash') ? { trashed: false, deletedAt: null } : {}),
        ...(has('visibleTo')
          ? v.visibleTo === 'all' || v.visibleTo === 'lecturer_only'
            ? { visibility: v.visibleTo, visibleSectionIds: [] }
            : { visibility: 'sections', visibleSectionIds: v.visibleTo.split(',') }
          : {}),
      };
      undo = await changeCourseItem('file', now.targetId, patch, info);
    } else if (now.kind === 'exam') {
      const patch: OtherPatch = {
        ...(has('title') ? { title: v.title } : {}), ...(has('date') ? { date: v.date } : {}),
        ...(has('startTime') ? { time: v.startTime } : {}), ...(has('room') ? { room: v.room } : {}),
      };
      undo = await changeCourseItem('exam', now.targetId, patch, info);
    } else if (now.kind === 'event') {
      const patch: OtherPatch = {
        ...(has('title') ? { title: v.title } : {}), ...(has('date') ? { eventDate: v.date } : {}),
        ...(has('startTime') ? { startTime: v.startTime } : {}), ...(has('endTime') ? { endTime: v.endTime } : {}),
        ...(has('room') ? { location: v.room } : {}), ...(has('notes') ? { notes: v.notes } : {}),
      };
      undo = await changeCourseItem('event', now.targetId, patch, info);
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
    action: `AI Action: ${remove ? 'Deleted' : 'Changed'} ${KIND_NAME[now.kind]}`,
    target: now.title,
    targetId: now.targetId,
    details: remove
      ? `Confirmed AI proposal to delete it${now.answerCount ? ` with the answers of ${now.answerCount} student(s)` : ''}.`
      : now.changes.map((c) => `${c.field}: ${c.beforeName ?? c.before} -> ${c.afterName ?? c.after}`).join('; '),
  });
  return {
    ok: true, actionType: 'change_course_item', courseId, createdId: now.targetId, title: String(wanted.title ?? now.title),
    entityKind: ({ lesson: 'lesson', task: 'assignment', live_class: 'live_session', file: 'file', exam: 'exam', event: 'exam' } as const)[now.kind], undo,
  };
}
