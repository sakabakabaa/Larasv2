/** AI helper tools for students in the course and their questions. */
import { isDeepStrictEqual } from 'node:util';
import type { AgentToolDeclaration } from '../aiService.ts';
import { saveUndo } from '../repositories/aiUndoRepo.ts';
import * as auditRepo from '../repositories/auditRepo.ts';
import * as courseSectionsRepo from '../repositories/courseSectionsRepo.ts';
import * as coursesRepo from '../repositories/coursesRepo.ts';
import * as enrollmentsRepo from '../repositories/enrollmentsRepo.ts';
import { readEnrollments, type EnrollmentUndo } from '../repositories/peopleUndoRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';
import { NIM_REGEX } from '../rosterLogic.ts';
import type { ExecutedLecturerActionResult, LecturerActionProposal } from '../../src/shared/lecturerAssistant.ts';
import type { PeopleStepPayload } from '../../src/shared/peopleStep.ts';
import { matchStudent } from '../../src/shared/scoreBatch.ts';
import { chooseClass, classFromCard } from './classChoice.ts';
import { text } from './gradeTools.ts';

type Args = Record<string, unknown>;
type Lecturer = { id: string; name: string };

const NAMES = { type: 'array', items: { type: 'string' }, description: 'Names or NIMs exactly as the lecturer wrote them.' };

export const PEOPLE_TOOLS: AgentToolDeclaration[] = [
  {
    name: 'propose_move_students',
    description: 'Prepare moving students of this course to another class.',
    parameters: {
      type: 'object',
      properties: { students: NAMES, toClass: { type: 'string', description: 'Class name, or "none" to take them out of their class.' } },
      required: ['students', 'toClass'],
    },
  },
  {
    name: 'propose_add_students',
    description: 'Prepare adding students who already have an account to this course, by NIM.',
    parameters: {
      type: 'object',
      properties: { nims: { type: 'array', items: { type: 'string' } }, toClass: { type: 'string', description: 'Class name, or "none".' } },
      required: ['nims'],
    },
  },
  {
    name: 'propose_remove_students',
    description: 'Prepare taking students out of this course. Their work is kept. Only when the lecturer asks for it.',
    parameters: { type: 'object', properties: { students: NAMES }, required: ['students'] },
  },
  {
    name: 'list_questions',
    description: 'Read the questions students asked in this course, with their answers.',
    parameters: { type: 'object', properties: { onlyUnanswered: { type: 'boolean' } } },
  },
  {
    name: 'propose_answer_question',
    description: 'Prepare an answer to a student question. It is posted under the name of the lecturer and everyone in the course can read it.',
    parameters: {
      type: 'object',
      properties: { questionId: { type: 'string', description: 'ID from list_questions.' }, answer: { type: 'string' } },
      required: ['questionId', 'answer'],
    },
  },
];

const written = (value: unknown) => (Array.isArray(value) ? [...new Set(value.map((v) => text(v)).filter(Boolean))].slice(0, 200) : []);
const strings = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

async function roster(courseId: string) {
  const [people, classes] = await Promise.all([
    enrollmentsRepo.listStudentsForCourses([courseId]),
    courseSectionsRepo.listSectionAssignmentsForCourse(courseId),
  ]);
  return people
    .filter((p) => p.role === 'mahasiswa')
    .map((p) => ({ id: p.id, name: p.name, nim: p.nim ?? '', fromId: classes.get(p.id)?.sectionId ?? null, from: classes.get(p.id)?.sectionName ?? null }));
}

async function answerPayload(courseId: string, questionId: string, answer: string): Promise<PeopleStepPayload> {
  const post = await coursesRepo.findQaPostById(questionId);
  if (!post || post.courseId !== courseId) throw new Error('This question no longer exists.');
  if (!answer.trim()) throw new Error('The answer is empty.');
  return {
    kind: 'answer_question', toId: null, toName: null, students: [], unknownNims: [],
    question: { id: post.id, title: post.title, body: post.body, author: post.authorName }, answer: answer.trim(),
  };
}

async function studentPayload(courseId: string, kind: PeopleStepPayload['kind'], ids: string[], toId: string | null): Promise<PeopleStepPayload> {
  const target = await classFromCard(courseId, toId);
  const byId = new Map((await roster(courseId)).map((s) => [s.id, s]));
  const students = ids.map((id) => byId.get(id)).filter((s): s is NonNullable<typeof s> => Boolean(s));
  return {
    kind, toId: target.sectionId, toName: target.className, unknownNims: [],
    students: kind === 'move_students' ? students.filter((s) => s.fromId !== target.sectionId) : students,
  };
}

async function addPayload(courseId: string, nims: string[], toId: string | null): Promise<PeopleStepPayload> {
  const target = await classFromCard(courseId, toId);
  const here = new Set((await roster(courseId)).map((s) => s.id));
  const payload: PeopleStepPayload = { kind: 'add_students', toId: target.sectionId, toName: target.className, students: [], unknownNims: [] };
  for (const nim of nims) {
    const user = NIM_REGEX.test(nim) ? await usersRepo.findStudentByNim(nim) : null;
    if (!user) payload.unknownNims.push(nim);
    else if (!here.has(user.id)) payload.students.push({ id: user.id, name: user.name, nim: user.nim ?? nim, fromId: null, from: null });
  }
  return payload;
}

/** Runs one of these tools. Returns null when the tool is not one of these. */
export async function runPeopleTool(
  toolName: string,
  args: Args,
  ctx: { courseId: string; propose: (proposal: Omit<LecturerActionProposal, 'id' | 'courseId'>) => string }
): Promise<Record<string, unknown> | null> {
  const { courseId } = ctx;
  let payload: PeopleStepPayload;
  if (toolName === 'list_questions') {
    const posts = await coursesRepo.listQaPostsForCourses([courseId]);
    const shown = args.onlyUnanswered === true ? posts.filter((p) => !p.replies.some((r) => r.authorRole === 'dosen')) : posts;
    return {
      count: shown.length,
      questions: shown.slice(0, 25).map((p) => ({
        id: p.id, title: p.title, body: p.body.slice(0, 1500), author: p.authorName,
        answers: p.replies.map((r) => ({ author: r.authorName, fromLecturer: r.authorRole === 'dosen', body: r.body.slice(0, 600) })),
      })),
    };
  }
  if (toolName === 'propose_answer_question') {
    payload = await answerPayload(courseId, text(args.questionId), text(args.answer, 5000));
  } else if (toolName === 'propose_add_students') {
    const none = !text(args.toClass) || text(args.toClass).toLowerCase() === 'none';
    payload = await addPayload(courseId, written(args.nims), none ? null : (await chooseClass(courseId, args.toClass)).sectionId);
    if (payload.students.length === 0) {
      throw new Error(payload.unknownNims.length ? `No account for: ${payload.unknownNims.join(', ')}. An administrator has to create it first.` : 'They are all in this course already.');
    }
  } else if (toolName === 'propose_move_students' || toolName === 'propose_remove_students') {
    const people = await roster(courseId);
    const ids = written(args.students).map((w) => {
      const found = matchStudent(/^\d[\d .-]+$/.test(w) ? { nim: w } : { name: w }, people);
      if (!found.studentId) {
        const options = found.candidates?.map((id) => people.find((s) => s.id === id)!).map((s) => `${s.name} (${s.nim})`);
        throw new Error(`"${w}" is not clear. ${options?.length ? `Ask which one: ${options.join(', ')}.` : 'No such student in this course.'}`);
      }
      return found.studentId;
    });
    const move = toolName === 'propose_move_students';
    const none = text(args.toClass).toLowerCase() === 'none';
    const target = move && !none ? await chooseClass(courseId, args.toClass) : { sectionId: null };
    if (move && !none && !target.sectionId) throw new Error('Ask which class the students should go to.');
    payload = await studentPayload(courseId, move ? 'move_students' : 'remove_students', [...new Set(ids)], target.sectionId);
    if (payload.students.length === 0) throw new Error(move ? 'They are in this class already.' : 'Ask which students.');
  } else {
    return null;
  }
  const what = { move_students: 'Move students', add_students: 'Add students', remove_students: 'Take students out', answer_question: 'Answer question' }[payload.kind];
  const proposalId = ctx.propose({ actionType: 'people_step', summary: what, payload });
  return {
    status: 'proposed', proposalId, students: payload.students.length,
    ...(payload.unknownNims.length ? { noAccountFor: payload.unknownNims } : {}),
    message: 'The card is shown. Nothing has changed yet.',
  };
}

export async function executePeopleStep(lecturer: Lecturer, courseId: string, raw: Args): Promise<ExecutedLecturerActionResult> {
  const shown = raw as unknown as PeopleStepPayload;
  const ids = Array.isArray(shown.students) ? strings(shown.students.map((s) => s?.id)) : [];
  let now: PeopleStepPayload;
  if (shown.kind === 'answer_question') now = await answerPayload(courseId, text(shown.question?.id), text(shown.answer, 5000));
  else if (shown.kind === 'add_students') {
    now = await addPayload(courseId, [...shown.students.map((s) => text(s?.nim)), ...strings(shown.unknownNims)], shown.toId);
  } else if (shown.kind === 'move_students' || shown.kind === 'remove_students') now = await studentPayload(courseId, shown.kind, ids, shown.toId);
  else throw new Error('Invalid step.');
  const plain = (p: PeopleStepPayload) => JSON.parse(JSON.stringify({ ...p, answer: p.answer?.trim() }));
  if (!isDeepStrictEqual(plain(now), plain(shown))) throw new Error('Nothing was changed. Something is different since this card was made. Ask the helper again.');

  const base = { courseId, actorId: lecturer.id };
  let undo: { id: string; expiresAt: string };
  let title: string;
  let createdId = courseId;
  let action: string;
  if (now.kind === 'answer_question') {
    const reply = await coursesRepo.createQaReplyRecord({
      postId: now.question!.id, authorId: lecturer.id, authorName: lecturer.name, authorRole: 'dosen', body: now.answer!,
    });
    title = now.question!.title;
    createdId = now.question!.id;
    action = 'Answered Question';
    undo = await saveUndo({ ...base, kind: 'answer', title, data: { replyId: reply.id } });
  } else {
    if (now.students.length === 0) throw new Error('No students are listed.');
    const list = now.students.map((s) => s.id);
    const before = await readEnrollments(courseId, list);
    if (now.kind === 'move_students') {
      const moved = await courseSectionsRepo.assignStudentsToSection(courseId, list, now.toId);
      if (!moved.ok) throw new Error('A student or the class is no longer in this course.');
      action = 'Moved Students';
    } else if (now.kind === 'add_students') {
      for (const s of now.students) {
        const added = await courseSectionsRepo.enrollStudentByNim({ courseId, nim: s.nim, sectionId: now.toId });
        if (!added.ok) throw new Error(`${s.name} could not be added.`);
      }
      action = 'Added Students';
    } else {
      for (const id of list) await courseSectionsRepo.dropStudentFromCourse(courseId, id);
      action = 'Took Students Out';
    }
    const after = await readEnrollments(courseId, list);
    title = now.toName ?? 'Students';
    const data: EnrollmentUndo = {
      courseId,
      items: now.students.map((s) => ({ id: s.id, name: s.name, before: before.get(s.id) ?? { status: null, sectionId: null }, after: after.get(s.id)! })),
    };
    undo = await saveUndo({ ...base, kind: 'enrollments', title, data: { ...data } });
  }
  await auditRepo.appendAudit({
    category: now.kind === 'answer_question' ? 'ai' : 'roster',
    actorId: lecturer.id,
    actorName: lecturer.name,
    actorRole: 'dosen',
    courseId,
    action: `AI Action: ${action}`,
    target: title,
    targetId: createdId,
    details: now.kind === 'answer_question' ? 'Confirmed AI proposal for an answer.' : `Confirmed AI proposal for ${now.students.length} student(s)${now.toName ? `, class ${now.toName}` : ''}.`,
  });
  return {
    ok: true, actionType: 'people_step', courseId, createdId, title, count: now.students.length || 1, undo,
    entityKind: now.kind === 'answer_question' ? 'question' : 'roster',
  };
}
