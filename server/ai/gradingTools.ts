/** AI helper tools for grading hand-ins and showing scores to students. */
import { isDeepStrictEqual } from 'node:util';
import type { AgentToolDeclaration } from '../aiService.ts';
import { previewBatchPreGrade, startBatchPreGrade } from '../batchPreGradingService.ts';
import { saveUndo } from '../repositories/aiUndoRepo.ts';
import * as assignmentsRepo from '../repositories/assignmentsRepo.ts';
import * as auditRepo from '../repositories/auditRepo.ts';
import { acceptSubmissionAiSuggestion, buildAcceptedGradeFromDraft } from '../repositories/batchPreGradingRepo.ts';
import * as courseSectionsRepo from '../repositories/courseSectionsRepo.ts';
import * as enrollmentsRepo from '../repositories/enrollmentsRepo.ts';
import * as gradebookRepo from '../repositories/gradebookRepo.ts';
import { gradeSubmissionRecord } from '../repositories/gradesRepo.ts';
import { findUnshareable, gradeFieldsOf, readSubmissions, type GradeUndoItem, type SharingUndo } from '../repositories/gradingUndoRepo.ts';
import * as submissionsRepo from '../repositories/submissionsRepo.ts';
import { hasPendingAiSuggestion, isHighConfidenceSuggestion } from '../../src/shared/batchPreGrading.ts';
import { findGradeColumn } from '../../src/shared/gradeSetup.ts';
import type { GradingActionPayload, GradingActionRow } from '../../src/shared/gradingAction.ts';
import type { ExecutedLecturerActionResult, LecturerActionProposal } from '../../src/shared/lecturerAssistant.ts';
import { matchStudent } from '../../src/shared/scoreBatch.ts';
import type { Assignment, Submission } from '../../src/types/lms.ts';
import { bookForClassName, bookForPayload, CLASS_PARAM, ensureSavedColumn, list, num, text, type Book } from './gradeTools.ts';

type Args = Record<string, unknown>;
type Lecturer = { id: string; name: string };

const TASK_PARAM = { type: 'string', description: 'Task title or ID from list_assignments.' };
const TASK_CLASS = { type: 'string', description: 'Class name when only one class is meant. Leave out for every class that has this task.' };

export const GRADING_TOOLS: AgentToolDeclaration[] = [
  {
    name: 'propose_ai_grading',
    description:
      'Prepare AI grading of all ungraded hand-ins of one task. It only creates suggestions; the lecturer accepts them later. Use propose_accept_suggestions once suggestions exist.',
    parameters: { type: 'object', properties: { task: TASK_PARAM, class: TASK_CLASS }, required: ['task'] },
  },
  {
    name: 'propose_accept_suggestions',
    description: 'Prepare accepting the waiting AI grading suggestions of one task as scores. Students do not see them until they are shared separately.',
    parameters: { type: 'object', properties: { task: TASK_PARAM, class: TASK_CLASS }, required: ['task'] },
  },
  {
    name: 'propose_save_grades',
    description:
      'Prepare a score and feedback for hand-ins of a task, as the lecturer dictated them. Never invent a score. For a plain list of scores without feedback for UTS, UAS or similar columns use propose_scores instead. Not visible to students until shared separately.',
    parameters: {
      type: 'object',
      properties: {
        task: TASK_PARAM,
        class: TASK_CLASS,
        grades: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              nim: { type: 'string' },
              name: { type: 'string', description: 'Exactly as the lecturer wrote it.' },
              score: { type: 'integer' },
              feedback: { type: 'string', description: 'Feedback for the student. Leave out to keep what is there.' },
              rubric: {
                type: 'array',
                description: 'Points per rubric criterion, only if the lecturer gave them.',
                items: { type: 'object', properties: { criterion: { type: 'string' }, points: { type: 'integer' } }, required: ['criterion', 'points'] },
              },
            },
            required: ['score'],
          },
        },
      },
      required: ['task', 'grades'],
    },
  },
  {
    name: 'propose_share_scores',
    description:
      'Prepare showing the scores of one grade column (task, UTS, UAS...) to the students of ONE class, or hiding them again. Only when the lecturer asks for sharing, publishing or hiding. Never combine it with grading.',
    parameters: {
      type: 'object',
      properties: {
        class: CLASS_PARAM,
        column: { type: 'string', description: 'Title of the grade column or task.' },
        visible: { type: 'boolean', description: 'true to show the scores to students, false to hide them.' },
      },
      required: ['column', 'visible'],
    },
  },
  {
    name: 'propose_revision_request',
    description: 'Prepare asking students to revise a hand-in whose score was already shared. Each student gets one more try.',
    parameters: {
      type: 'object',
      properties: {
        task: TASK_PARAM,
        class: TASK_CLASS,
        students: { type: 'array', items: { type: 'string' }, description: 'Names or NIMs exactly as written.' },
        note: { type: 'string', description: 'What the student should improve; the student reads this.' },
        dueDate: { type: 'string', description: 'Optional deadline YYYY-MM-DD.' },
      },
      required: ['task', 'students', 'note'],
    },
  },
];

interface TaskScope {
  task: Assignment;
  sectionId: string | null;
  className: string | null;
  students: Array<{ id: string; name: string; nim: string }>;
  hands: Submission[];
}

async function openTask(courseId: string, wanted: string, section: { byName?: unknown; byId?: string | null }): Promise<TaskScope> {
  const tasks = await assignmentsRepo.listAssignmentsForCourses([courseId], { includeLecturerInsights: true });
  const same = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const exact = tasks.filter((t) => t.id === wanted || same(t.title) === same(wanted));
  const hits = exact.length > 0 ? exact : wanted ? tasks.filter((t) => same(t.title).includes(same(wanted))) : [];
  if (hits.length !== 1) {
    throw new Error(`${hits.length > 1 ? 'More than one task fits' : 'No task fits'} "${wanted}". Ask which one: ${(hits.length ? hits : tasks).map((t) => t.title).join('; ')}.`);
  }
  let sectionId = section.byId ?? null;
  let className: string | null = null;
  if (section.byId === undefined && text(section.byName)) {
    const { sections } = await courseSectionsRepo.listSectionsWithCounts(courseId);
    const strip = (s: string) => s.toLowerCase().replace(/^(kelas|class|klasse)\s+/, '').trim();
    const hit = sections.find((s) => strip(s.name) === strip(text(section.byName)));
    if (!hit) throw new Error(`There is no such class. Classes: ${sections.map((s) => s.name).join(', ')}.`);
    sectionId = hit.id;
  }
  const scope = sectionId ? await courseSectionsRepo.resolveSectionStudentScope(courseId, sectionId) : null;
  if (scope) className = scope.sectionName;
  const students = (await enrollmentsRepo.listStudentsForCourses([courseId]))
    .filter((s) => s.role === 'mahasiswa' && (!scope || scope.studentIds.has(s.id)))
    .map((s) => ({ id: s.id, name: s.name, nim: s.nim ?? '' }));
  const inScope = new Set(students.map((s) => s.id));
  const hands = (await submissionsRepo.listSubmissionsForAssignment(hits[0].id)).filter((s) => inScope.has(s.studentId));
  return { task: hits[0], sectionId, className, students, hands };
}

const rowFor = (scope: TaskScope, hand: Submission): GradingActionRow => {
  const student = scope.students.find((s) => s.id === hand.studentId)!;
  return { id: hand.id, name: student.name, nim: student.nim, before: hand.overrideScore ?? hand.score ?? null, after: null, include: true };
};
const base = (scope: TaskScope, kind: GradingActionPayload['kind']): GradingActionPayload => ({
  kind, targetId: scope.task.id, title: scope.task.title, maxPoints: scope.task.points, sectionId: scope.sectionId, className: scope.className, rows: [],
});

/** The one hand-in a written name means, or an error the helper passes on to the lecturer. */
function handOf(scope: TaskScope, written: { nim?: string; name?: string }): Submission {
  const label = written.name || written.nim || '?';
  const found = matchStudent(written, scope.students);
  if (!found.studentId) {
    const names = found.candidates?.map((id) => scope.students.find((s) => s.id === id)!).map((s) => `${s.name} (${s.nim})`);
    throw new Error(`"${label}" is not clear. ${names?.length ? `Ask which one: ${names.join(', ')}.` : 'No such student here.'}`);
  }
  const hand = scope.hands.find((h) => h.studentId === found.studentId && (h.status === 'submitted' || h.status === 'graded'));
  if (!hand) throw new Error(`"${label}" has not handed in this task.`);
  return hand;
}

function suggestionRows(scope: TaskScope): GradingActionRow[] {
  return scope.hands
    .filter((h) => h.status === 'submitted' && !h.released && hasPendingAiSuggestion(h))
    .flatMap((h) => {
      try {
        const { score, feedback } = buildAcceptedGradeFromDraft(h.aiDraft!, scope.task.rubric ?? [], scope.task.points);
        const uncertain = !isHighConfidenceSuggestion(h.aiDraft);
        return [{ ...rowFor(scope, h), after: score, feedback, uncertain, include: !uncertain }];
      } catch {
        return [];
      }
    });
}

async function sharingPayload(book: Book, wanted: string, visible: boolean): Promise<GradingActionPayload> {
  const column = findGradeColumn(book.ledger.columns, wanted);
  if (column.sourceType === 'live_session') throw new Error('Results of a live class are shared on the live class page.');
  const rows: GradingActionRow[] = book.ledger.rows.flatMap(({ student, cellsByColumnId }) => {
    const cell = cellsByColumnId[column.id];
    if (!cell || cell.notApplicable || (cell.score === null && cell.status !== 'excused')) return [];
    if (column.published === visible && cell.published === visible) return [];
    return [{ id: cell.submissionId ?? student.id, name: student.name, nim: student.nim ?? '', before: null, after: cell.score, include: true }];
  });
  if (rows.length === 0) throw new Error(visible ? `"${column.title}" has no scores that are still hidden.` : `"${column.title}" is not shown to students.`);
  if (visible && column.sourceType === 'assignment' && column.sourceId) {
    const blocked = await findUnshareable(column.sourceId, rows.map((r) => r.id));
    for (const row of rows) if (blocked.has(row.id)) Object.assign(row, { blocked: true, include: false });
    if (!rows.some((r) => r.include)) throw new Error(`None of these scores can be shown yet. Reason: ${[...new Set(blocked.values())].join(' ')}`);
  }
  return {
    kind: visible ? 'share' : 'hide', targetId: column.id, title: column.title, maxPoints: column.maxPoints,
    sectionId: book.sectionId, className: book.className, rows,
  };
}

const TITLES: Record<GradingActionPayload['kind'], string> = {
  start_ai: 'AI grading', accept_ai: 'Accept AI suggestions', save_grades: 'Save scores', share: 'Share scores', hide: 'Hide scores', request_revision: 'Ask for a revision',
};

/** Runs one of the grading tools. Returns null when the tool is not one of these. */
export async function runGradingTool(
  name: string,
  args: Args,
  ctx: { courseId: string; lecturer: Lecturer; propose: (proposal: Omit<LecturerActionProposal, 'id' | 'courseId'>) => string }
): Promise<Record<string, unknown> | null> {
  if (!GRADING_TOOLS.some((t) => t.name === name)) return null;
  let payload: GradingActionPayload;

  if (name === 'propose_share_scores') {
    if (typeof args.visible !== 'boolean') throw new Error('Ask whether the scores should be shown or hidden.');
    payload = await sharingPayload(await bookForClassName(ctx.courseId, args.class), text(args.column), args.visible);
  } else {
    const scope = await openTask(ctx.courseId, text(args.task), { byName: args.class });
    if (name === 'propose_ai_grading') {
      const preview = await previewBatchPreGrade({
        courseId: ctx.courseId, assignmentId: scope.task.id, sectionId: scope.sectionId, actor: { ...ctx.lecturer, role: 'dosen' },
      });
      if (preview.activeBatch) throw new Error('AI grading of this task is already running.');
      if (!preview.matrixApproved) throw new Error('The grading guide of this task must be approved first: open the task, tab "Grading guide".');
      if (preview.eligibleCount === 0) throw new Error(`There is nothing the AI can grade here. Skipped: ${JSON.stringify(preview.skipBreakdown)}.`);
      if (preview.quota.blocked) throw new Error('The daily limit for AI grading would be exceeded.');
      payload = { ...base(scope, 'start_ai'), readCount: preview.eligibleCount, skippedCount: preview.skippedCount, costUsd: preview.estimatedCostUsd };
    } else if (name === 'propose_accept_suggestions') {
      payload = { ...base(scope, 'accept_ai'), rows: suggestionRows(scope) };
      if (payload.rows.length === 0) throw new Error('There are no waiting AI suggestions for this task. Use propose_ai_grading first.');
    } else if (name === 'propose_save_grades') {
      const rubric = scope.task.rubric ?? [];
      let rubricMissing = false;
      const rows = list(args.grades).map((g) => {
        const hand = handOf(scope, { nim: text(g.nim, 60), name: text(g.name) });
        if (hand.released) throw new Error(`The score of ${text(g.name) || text(g.nim)} is already visible to the student. Hide it first or change it on the grading page.`);
        if (hand.overrideScore != null) throw new Error(`The score of ${text(g.name) || text(g.nim)} was adjusted by hand. Change it on the grading page.`);
        const score = num(g.score);
        if (score === undefined || !Number.isInteger(score) || score < 0 || score > scope.task.points) {
          throw new Error(`The score must be a whole number from 0 to ${scope.task.points}.`);
        }
        const points = list(g.rubric).map((r) => {
          const hit = rubric.find((c) => c.title.trim().toLowerCase() === text(r.criterion).toLowerCase());
          if (!hit) throw new Error(`Unknown rubric criterion "${text(r.criterion)}". There are: ${rubric.map((c) => c.title).join(', ')}.`);
          return [hit.id, num(r.points) ?? NaN] as const;
        });
        // Old rubric points would no longer add up to the new score.
        if (points.length === 0 && Object.keys(hand.rubricScores ?? {}).length > 0 && hand.score !== score) {
          throw new Error(`This hand-in has rubric points. Ask for the points per criterion: ${rubric.map((c) => c.title).join(', ')}.`);
        }
        if (rubric.length > 0 && points.length < rubric.length && Object.keys(hand.rubricScores ?? {}).length === 0) rubricMissing = true;
        return {
          ...rowFor(scope, hand), after: score, feedback: text(g.feedback, 8000) || hand.feedback || '',
          ...(points.length > 0 ? { rubricScores: Object.fromEntries(points) } : {}),
        };
      });
      if (rows.length === 0) throw new Error('Ask for the student and the score.');
      if (new Set(rows.map((r) => r.id)).size !== rows.length) throw new Error('A student is listed twice.');
      payload = { ...base(scope, 'save_grades'), rows, rubricMissing };
    } else {
      const note = text(args.note, 2000);
      if (!note) throw new Error('Ask what the student should improve.');
      const due = text(args.dueDate, 20);
      if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error('The deadline must be a date like 2026-12-31.');
      const names = Array.isArray(args.students) ? args.students.map((s) => text(s)).filter(Boolean).slice(0, 60) : [];
      const rows = names.map((written) => {
        const hand = handOf(scope, /^\d[\d .-]+$/.test(written) ? { nim: written } : { name: written });
        if (!hand.released) throw new Error(`The score of "${written}" is not shared yet. Share it first, so the student can read the feedback.`);
        return rowFor(scope, hand);
      });
      if (rows.length === 0) throw new Error('Ask which students should revise.');
      // The day ends at midnight in Indonesia (WIB).
      payload = { ...base(scope, 'request_revision'), rows, note, dueAt: due ? new Date(`${due}T23:59:00+07:00`).toISOString() : null };
    }
  }

  const proposalId = ctx.propose({
    actionType: 'grading_step',
    summary: `${TITLES[payload.kind]}: ${payload.title}${payload.className ? ` (${payload.className})` : ''}`,
    payload,
  });
  return {
    status: 'proposed',
    proposalId,
    students: payload.readCount ?? payload.rows.length,
    ...(payload.rows.some((r) => r.blocked) ? { cannotBeShownYet: payload.rows.filter((r) => r.blocked).map((r) => r.name) } : {}),
    ...(payload.kind === 'accept_ai' ? { aiWasUnsureAbout: payload.rows.filter((r) => r.uncertain).length } : {}),
    message: 'The card is shown. Nothing has happened yet. Do not repeat the list.',
  };
}

const CHANGED = 'Nothing was saved. Something changed after this card was made. Ask the helper again.';
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

export async function executeGradingStep(lecturer: Lecturer, courseId: string, raw: Args): Promise<ExecutedLecturerActionResult> {
  const shown = raw as unknown as GradingActionPayload;
  if (!shown.targetId || !Array.isArray(shown.rows) || !(shown.kind in TITLES)) throw new Error('Invalid grading step.');
  const actor = { ...lecturer, role: 'dosen' };
  const chosen = shown.rows.filter((r) => r?.include === true);
  if (shown.kind !== 'start_ai' && chosen.length === 0) throw new Error('No student is selected.');
  let count = 0;
  let undo: { id: string; expiresAt: string } | undefined;
  let title: string;
  let entityKind: ExecutedLecturerActionResult['entityKind'] = 'assignment';
  let createdId = shown.targetId;
  const failed: string[] = [];

  if (shown.kind === 'share' || shown.kind === 'hide') {
    const visible = shown.kind === 'share';
    const book = await bookForPayload(courseId, shown.sectionId);
    const now = await sharingPayload(book, shown.targetId, visible);
    if (!isDeepStrictEqual(plain(now), plain(shown))) throw new Error(CHANGED);
    title = now.title;
    const column = findGradeColumn(book.ledger.columns, now.targetId);
    const columnId = await ensureSavedColumn(courseId, book.sectionId, column);
    const ids = column.sourceType === 'assignment' ? now.rows.map((r) => r.id) : [];
    const before = await readSubmissions(ids);
    const done = await gradebookRepo.updateGradebookColumnWithPublishSync({
      columnId, patch: { published: visible }, actorId: lecturer.id, actorName: lecturer.name,
    });
    if (!done) throw new Error(CHANGED);
    const after = await readSubmissions(ids);
    const nameOf = new Map(now.rows.map((r) => [r.id, r.name]));
    const moved = [...before.values()].filter((row) => after.get(row.id)?.released !== row.released);
    failed.push(...done.publishResult.skipped.map((s) => nameOf.get(s.submissionId) ?? '').filter(Boolean));
    count = Math.max(0, now.rows.length - failed.length);
    const data: SharingUndo = {
      courseId, title, columnId, before: column.published, after: visible,
      items: moved.map((row) => ({
        id: row.id, name: nameOf.get(row.id) ?? '', releasedAt: row.releasedAt?.toISOString() ?? null, releasedAtLabel: row.releasedAtLabel,
      })),
    };
    undo = await saveUndo({ courseId, actorId: lecturer.id, kind: 'sharing', title, data: { ...data } });
    await gradebookRepo.appendGradebookEvent({
      courseId,
      eventType: visible ? 'column.published' : 'column.hidden',
      actorId: lecturer.id,
      actorName: lecturer.name,
      actorRole: 'dosen',
      summary: `${visible ? 'Published' : 'Hidden'} column "${title}".`,
      metadata: { columnId, sectionId: book.sectionId, via: 'ai_helper' },
    });
    entityKind = 'gradebook';
    createdId = columnId;
  } else {
    const scope = await openTask(courseId, shown.targetId, { byId: shown.sectionId ?? null });
    if (scope.task.id !== shown.targetId) throw new Error(CHANGED);
    title = scope.task.title;
    const hands = new Map(scope.hands.map((h) => [h.id, h]));
    for (const row of chosen) {
      const hand = hands.get(row.id);
      if (!hand || (hand.overrideScore ?? hand.score ?? null) !== row.before) throw new Error(CHANGED);
    }

    if (shown.kind === 'start_ai') {
      const { batch } = await startBatchPreGrade({ courseId, assignmentId: scope.task.id, sectionId: scope.sectionId, actor });
      count = batch.eligibleCount;
    } else if (shown.kind === 'request_revision') {
      const items: Array<{ submissionId: string; requestId: string; name: string }> = [];
      const note = text(shown.note, 2000);
      if (!note) throw new Error('The note is empty.');
      for (const row of chosen) {
        try {
          const updated = await submissionsRepo.requestSubmissionRevision({ submissionId: row.id, note, dueAt: shown.dueAt || undefined, actor });
          const request = updated?.revisionRequests?.at(-1);
          if (request) items.push({ submissionId: row.id, requestId: request.id, name: row.name });
        } catch {
          failed.push(row.name);
        }
      }
      if (items.length === 0) throw new Error('No revision could be requested. Is there already an open request?');
      count = items.length;
      undo = await saveUndo({ courseId, actorId: lecturer.id, kind: 'revisions', title, data: { items } });
    } else {
      if (shown.kind === 'accept_ai') {
        const suggested = new Map(suggestionRows(scope).map((r) => [r.id, r.after]));
        if (chosen.some((r) => suggested.get(r.id) !== r.after)) throw new Error(CHANGED);
      } else if (chosen.some((r) => hands.get(r.id)?.released)) {
        throw new Error(CHANGED);
      }
      const before = await readSubmissions(chosen.map((r) => r.id));
      const items: GradeUndoItem[] = [];
      for (const row of chosen) {
        try {
          const saved =
            shown.kind === 'accept_ai'
              ? await acceptSubmissionAiSuggestion({ submissionId: row.id, actor })
              : (
                  await gradeSubmissionRecord({
                    submissionId: row.id,
                    score: Number(row.after),
                    rubricScores: row.rubricScores,
                    feedback: text(row.feedback, 8000),
                    releaseNow: false,
                    releasedById: lecturer.id,
                    releasedByName: lecturer.name,
                  })
                )?.submission;
          if (!saved) throw new Error('missing');
          items.push({ id: row.id, name: row.name, before: gradeFieldsOf(before.get(row.id)!), savedAt: saved.gradedAt ?? null });
        } catch (err) {
          if (chosen.length === 1) throw err;
          failed.push(row.name);
        }
      }
      if (items.length === 0) throw new Error('No score could be saved. Check that the rubric points add up to the score.');
      count = items.length;
      undo = await saveUndo({ courseId, actorId: lecturer.id, kind: 'grades', title, data: { items } });
    }
  }

  await auditRepo.appendAudit({
    category: 'ai',
    actorId: lecturer.id,
    actorName: lecturer.name,
    actorRole: 'dosen',
    courseId,
    action: `AI Action: ${TITLES[shown.kind]}`,
    target: title,
    targetId: createdId,
    details: `Confirmed AI proposal for ${count} student(s)${failed.length ? `; ${failed.length} not possible` : ''}.`,
  });
  return { ok: true, actionType: 'grading_step', courseId, createdId, title, entityKind, count, ...(failed.length ? { failed } : {}), ...(undo ? { undo } : {}) };
}
