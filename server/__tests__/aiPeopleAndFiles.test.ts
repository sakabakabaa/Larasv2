import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
delete process.env.DATABASE_URL;

type Json = Record<string, any>;

let server: import('node:http').Server;
let base = '';
let db: ReturnType<typeof import('../db/client.ts').getDb>;
let schema: typeof import('../db/schema.ts');
let runItem: typeof import('../ai/courseItemTools.ts').runCourseItemTool;
let runPeople: typeof import('../ai/peopleTools.ts').runPeopleTool;
let runTidy: typeof import('../ai/tidyTool.ts').runTidyTool;
let closeDatabase: () => Promise<void>;
const tokens: Record<string, string> = {};

async function call(who: string, method: string, urlPath: string, body?: unknown) {
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers: { 'X-Requested-With': 'LarasApp', Authorization: `Bearer ${tokens[who]}`, 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as Json };
}

/** What the AI would call; returns the card it leaves for the lecturer. */
async function propose(name: string, args: Json): Promise<{ result: Json; card: Json }> {
  let card: Json = {};
  const ctx = {
    courseId: 'pp-c1',
    lecturer: { id: 'pp-lec', name: 'lec' },
    propose: (p: any) => {
      card = JSON.parse(JSON.stringify(p));
      return 'p1';
    },
  } as Parameters<typeof runItem>[2];
  const result = (await runItem(name, args, ctx)) ?? (await runPeople(name, args, ctx)) ?? (await runTidy(name, ctx));
  return { result: result as Json, card };
}
const confirm = (card: Json, who = 'lec') =>
  call(who, 'POST', '/api/ai/lecturer-assistant/execute-action', { courseId: 'pp-c1', actionType: card.actionType, payload: card.payload });
const undo = (id: string, who = 'lec') => call(who, 'POST', `/api/ai/lecturer-assistant/undo/${id}`, {});
const member = async (n: string) =>
  (await db.select().from(schema.enrollments)).filter((e) => e.studentId === `pp-${n}`).map((e) => [e.status, e.sectionId])[0];
const file = async () => (await db.select().from(schema.courseFiles).where(eq(schema.courseFiles.id, 'pp-f')))[0];

before(async () => {
  const [{ app }, client, schemaMod, { createSession }, tools] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('../ai/courseItemTools.ts'),
  ]);
  schema = schemaMod;
  runItem = tools.runCourseItemTool;
  runPeople = (await import('../ai/peopleTools.ts')).runPeopleTool;
  runTidy = (await import('../ai/tidyTool.ts')).runTidyTool;
  closeDatabase = client.closeDatabase;
  await client.runMigrations();
  db = client.getDb();
  const people: Array<[string, string, string | null]> = [
    ['budi', 'Budi Santoso', 'pp-B'],
    ['budi2', 'Budi Hartono', 'pp-B'],
    ['ani', 'Ani Lestari', 'pp-B'],
    ['citra', 'Citra Dewi', 'pp-A'],
  ];
  await db.insert(schema.users).values([
    ...['lec', 'lec2'].map((n) => ({ id: `pp-${n}`, role: 'dosen' as const, name: n, email: `pp-${n}@example.test`, initials: n })),
    ...people.map(([n, name], i) => ({
      id: `pp-${n}`, role: 'mahasiswa' as const, name, email: `pp-${n}@example.test`, nim: `24040${i}`, initials: n,
    })),
  ]);
  await db.insert(schema.courses).values({
    id: 'pp-c1', code: 'PP1', lecturerId: 'pp-lec', title: 'Course', instructor: 'Dosen', semester: 'Test', coverImage: '',
    scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: [], cplOutcomes: [], cpmkOutcomes: [], sections: [],
    assessmentComponents: [
      { code: 'TGS', title: 'Tugas', weight: 40, kind: 'component' },
      { code: 'UTS', title: 'UTS', weight: 25, kind: 'component' },
      { code: 'UAS', title: 'UAS', weight: 35, kind: 'component' },
    ],
    studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true },
  } as any);
  await db.insert(schema.courseSections).values([
    { id: 'pp-A', courseId: 'pp-c1', name: 'A', sortOrder: 1, gradebookReady: true },
    { id: 'pp-B', courseId: 'pp-c1', name: 'B', sortOrder: 2, gradebookReady: true },
  ]);
  await db.insert(schema.enrollments).values(
    people.map(([n, , sectionId]) => ({ id: `pp-enr-${n}`, courseId: 'pp-c1', studentId: `pp-${n}`, sectionId }))
  );
  await db.insert(schema.gradebookColumns).values(
    ['A', 'B'].flatMap((c) =>
      ([['UTS', 25], ['UAS', 35]] as const).map(([title, weight]) => ({
        id: `pp-${title}-${c}`, courseId: 'pp-c1', sectionId: `pp-${c}`, sourceType: 'manual', title, componentCode: title, weight, maxPoints: 100,
      }))
    )
  );
  await db.insert(schema.assignments).values({
    id: 'pp-t1', courseId: 'pp-c1', title: 'Textproduktion 1', category: 'Essays', dueDate: '2026-12-01', dueTime: '23:59', points: 100,
    publicToken: 'pp-t1', brief: '', instructions: [], rubric: [], attachments: [], commonErrors: [],
  } as any);
  const draft = (score: number, level: string) => ({
    generatedAt: '2026-12-01T00:00:00Z', generatedForRevision: 1, suggestedScore: score, summaryFeedback: `Feedback ${score}`, strengths: [],
    improvements: [], annotations: [], missedErrors: [], approved: false, source: 'batch_ai', confidenceLevel: level, reviewStatus: 'pending',
  });
  await db.insert(schema.submissions).values(
    ([['budi', draft(80, 'high')], ['budi2', draft(60, 'low')], ['citra', draft(90, 'high')]] as const).map(([n, aiDraft]) => ({
      id: `pp-s-${n}`, assignmentId: 'pp-t1', courseId: 'pp-c1', studentId: `pp-${n}`, status: 'submitted', textResponse: 'Text',
      submittedAt: '2026-12-01T00:00:00Z', revisions: [], annotations: [], aiDraft,
    })) as any
  );
  await db.insert(schema.assignments).values({
    id: 'pp-t2', courseId: 'pp-c1', title: 'Hausaufgabe', category: 'Assignments', dueDate: '2026-12-10', dueTime: '23:59', points: 100, published: false,
    publicToken: 'pp-t2', brief: 'Kurz', instructions: ['a'], rubric: [], attachments: [], commonErrors: [],
  } as any);
  await db.insert(schema.liveSessions).values({
    id: 'pp-l1', courseId: 'pp-c1', title: 'Live 1', scheduledDate: '2026-12-20', startTime: '10:00', joinWindowLabel: 'x', status: 'draft', elements: [], versions: [],
  } as any);
  await db.insert(schema.liveAttempts).values({ id: 'pp-at', sessionId: 'pp-l1', studentId: 'pp-budi', checkedInAt: '2026-12-20T03:00:00Z', lastSavedAt: '2026-12-20T03:00:00Z', answers: { q: 'Antwort' }, score: 7 } as any);
  await db.insert(schema.users).values({ id: 'pp-neu', role: 'mahasiswa', name: 'Neu Orang', email: 'pp-neu@example.test', nim: '240409', initials: 'N' });
  await db.insert(schema.courseFolders).values({ id: 'pp-fo', courseId: 'pp-c1', name: 'Bahan', createdAtLabel: 'x' });
  await db.insert(schema.courseFiles).values({ id: 'pp-f', courseId: 'pp-c1', name: 'Skript.pdf', size: '1 KB', uploadedAt: 'x', tags: [], versions: [] } as any);
  await db.insert(schema.courseExams).values({ id: 'pp-ex', courseId: 'pp-c1', title: 'UAS', date: '2027-01-10', time: '09:00', room: 'R1' });
  await db.insert(schema.personalCalendarEvents).values([
    { id: 'pp-ev', ownerUserId: 'pp-lec', title: 'Rapat', eventDate: '2027-01-11', startTime: '10:00', endTime: '11:00' },
    { id: 'pp-ev2', ownerUserId: 'pp-lec2', title: 'Privat', eventDate: '2027-01-11', startTime: '10:00', endTime: '11:00' },
  ]);
  await db.insert(schema.qaPosts).values({ id: 'pp-q', courseId: 'pp-c1', authorId: 'pp-budi', authorName: 'Budi', title: 'Kasus?', body: 'Kapan Dativ?', postedAt: 'x' });
  for (const n of ['lec', 'lec2', 'budi']) tokens[n] = (await createSession(`pp-${n}`)).token;
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await closeDatabase();
});

test('moving students: clear names only, another lecturer is refused, undo skips who moved again', async () => {
  await assert.rejects(propose('propose_move_students', { students: ['Budi'], toClass: 'A' }), /Ask which one/);
  await assert.rejects(propose('propose_move_students', { students: ['Ani Lestari'], toClass: 'X' }), /Ask which class/);
  const { card } = await propose('propose_move_students', { students: ['Budi Santoso', 'Ani Lestari', 'Citra Dewi'], toClass: 'A' });
  assert.equal(card.payload.students.length, 2, 'Citra is in A already');
  assert.equal((await confirm(card, 'lec2')).status, 403);
  const saved = await confirm(card);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.deepEqual([await member('budi'), await member('ani')], [['active', 'pp-A'], ['active', 'pp-A']]);
  assert.equal((await confirm(card)).status >= 400, true);
  await db.update(schema.enrollments).set({ sectionId: null }).where(eq(schema.enrollments.studentId, 'pp-ani'));
  const undone = await undo(saved.data.undo.id);
  assert.deepEqual(undone.data.skipped, ['Ani Lestari']);
  assert.deepEqual([await member('budi'), await member('ani')], [['active', 'pp-B'], ['active', null]]);
});

test('taking out and adding students can be undone', async () => {
  const out = await confirm((await propose('propose_remove_students', { students: ['Budi Hartono'] })).card);
  assert.deepEqual(await member('budi2'), ['dropped', null]);
  assert.equal((await undo(out.data.undo.id)).status, 200);
  assert.deepEqual(await member('budi2'), ['active', 'pp-B']);

  const { card } = await propose('propose_add_students', { nims: ['240409', '999999'], toClass: 'B' });
  assert.deepEqual([card.payload.students.map((s: Json) => s.name), card.payload.unknownNims], [['Neu Orang'], ['999999']]);
  const added = await confirm(card);
  assert.equal(added.status, 201, JSON.stringify(added.data));
  assert.deepEqual(await member('neu'), ['active', 'pp-B']);
  assert.equal((await undo(added.data.undo.id)).status, 200);
  assert.deepEqual(await member('neu'), ['dropped', null]);
});

test('an answer can be edited before it is posted, and taken back', async () => {
  const { result } = await propose('list_questions', { onlyUnanswered: true });
  assert.equal(result.count, 1);
  const { card } = await propose('propose_answer_question', { questionId: 'pp-q', answer: 'Nach mit, von, zu.' });
  card.payload.answer = 'Nach mit, nach, von, zu.';
  const saved = await confirm(card);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  const replies = await db.select().from(schema.qaReplies).where(eq(schema.qaReplies.postId, 'pp-q'));
  assert.deepEqual(replies.map((r) => [r.body, r.authorId]), [['Nach mit, nach, von, zu.', 'pp-lec']]);
  assert.equal((await undo(saved.data.undo.id)).status, 200);
  assert.equal((await db.select().from(schema.qaReplies).where(eq(schema.qaReplies.postId, 'pp-q'))).length, 0);
});

test('files: rename, folder, who sees it, trash and back', async () => {
  const { card } = await propose('propose_change_file', { file: 'skript', name: 'Skript 1.pdf', folder: 'Bahan', visibleTo: ['Kelas B'] });
  const saved = await confirm(card);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  let now = await file();
  assert.deepEqual([now.name, now.folderId, now.visibility, now.visibleSectionIds], ['Skript 1.pdf', 'pp-fo', 'sections', ['pp-B']]);
  assert.equal((await undo(saved.data.undo.id)).status, 200);
  now = await file();
  assert.deepEqual([now.name, now.folderId, now.visibility, now.visibleSectionIds], ['Skript.pdf', null, 'all', []]);

  const gone = await confirm((await propose('propose_change_file', { file: 'Skript.pdf', delete: true })).card);
  assert.equal(gone.status, 201, JSON.stringify(gone.data));
  assert.equal((await file()).trashed, true);
  assert.equal((await undo(gone.data.undo.id)).status, 200);
  assert.deepEqual([(await file()).trashed, (await file()).deletedAt], [false, null]);
  await confirm((await propose('propose_change_file', { file: 'Skript.pdf', delete: true })).card);
  assert.equal((await confirm((await propose('propose_change_file', { file: 'Skript.pdf', restore: true })).card)).status, 201);
  assert.equal((await file()).trashed, false);
});

test('exams and own calendar entries only, never those of someone else', async () => {
  await assert.rejects(propose('propose_change_calendar_item', { item: 'Privat', delete: true }), /Nothing fits/);
  await assert.rejects(propose('propose_change_calendar_item', { item: 'Rapat', endTime: '09:00' }), /after start/);
  const foreign = await confirm({ actionType: 'change_course_item', payload: { kind: 'event', targetId: 'pp-ev2', title: 'Privat', className: null, changes: [], remove: true, answerCount: 0 } });
  assert.equal(foreign.status >= 400, true);
  const exam = await confirm((await propose('propose_change_calendar_item', { item: 'UAS', date: '2027-01-12', room: 'R2' })).card);
  assert.equal(exam.status, 201, JSON.stringify(exam.data));
  assert.equal((await undo(exam.data.undo.id)).status, 200);
  const [row] = await db.select().from(schema.courseExams).where(eq(schema.courseExams.id, 'pp-ex'));
  assert.deepEqual([row.date, row.room], ['2027-01-10', 'R1']);
  const gone = await confirm((await propose('propose_change_calendar_item', { item: 'Rapat', delete: true })).card);
  assert.equal((await db.select().from(schema.personalCalendarEvents)).length, 1);
  assert.equal((await undo(gone.data.undo.id)).status, 200);
  assert.equal((await db.select().from(schema.personalCalendarEvents)).length, 2);
});

const reminded = async () => (await db.select().from(schema.assignmentReminders)).map((r) => r.studentId).sort();

test('reminders reach only who has not handed in, once, and can be taken back', async () => {
  await db.insert(schema.assignments).values({
    id: 'pp-rt', courseId: 'pp-c1', title: 'Erinnern', category: 'Assignments', dueDate: '2027-01-10', dueTime: '23:59', points: 100,
    publicToken: 'pp-rt', brief: '', instructions: [], rubric: [], attachments: [], commonErrors: [],
  } as any);
  await db.insert(schema.submissions).values({
    id: 'pp-rs', assignmentId: 'pp-rt', courseId: 'pp-c1', studentId: 'pp-budi', status: 'submitted', textResponse: 'Text',
    submittedAt: '2026-12-01T00:00:00Z', revisions: [], annotations: [],
  } as any);
  await assert.rejects(propose('propose_remind_students', { task: 'Hausaufgabe' }), /still a draft/);
  await assert.rejects(propose('propose_remind_students', { task: 'Erinnern', students: ['Budi Santoso'] }), /all handed in/);
  const { card } = await propose('propose_remind_students', { task: 'Erinnern' });
  const ids = card.payload.students.map((s: Json) => s.id).sort();
  assert.ok(ids.length > 0 && !ids.includes('pp-budi'));
  assert.deepEqual(await reminded(), [], 'nothing is sent before confirming');
  assert.equal((await confirm(card, 'lec2')).status, 403);
  const forged = JSON.parse(JSON.stringify(card));
  forged.payload.students.push({ id: 'pp-budi', name: 'Budi Santoso', nim: '240400', fromId: 'pp-B', from: 'B' });
  assert.equal((await confirm(forged)).status, 400);
  const saved = await confirm(card);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.deepEqual(await reminded(), ids);
  await assert.rejects(propose('propose_remind_students', { task: 'Erinnern' }), /reminded of this task already/);
  assert.equal((await undo(saved.data.undo.id)).status, 200);
  assert.deepEqual(await reminded(), []);
});

test('a lesson is renamed or deleted, and undo brings back who finished it and its questions', async () => {
  await db.insert(schema.lessons).values({ id: 'pp-le', courseId: 'pp-c1', title: 'Kapitel 1', week: 1, topic: 'Hallo', duration: '10', summary: 's', contentBlocks: [], attachments: [] } as any);
  await db.insert(schema.lessonCompletions).values({ id: 'pp-lc', lessonId: 'pp-le', studentId: 'pp-ani' });
  await db.insert(schema.qaPosts).values({ id: 'pp-lq', courseId: 'pp-c1', lessonId: 'pp-le', authorId: 'pp-budi', authorName: 'Budi', title: 'Q', body: 'B', postedAt: 'x' });
  const lesson = async () => (await db.select().from(schema.lessons).where(eq(schema.lessons.id, 'pp-le')))[0];
  const question = async () => (await db.select().from(schema.qaPosts).where(eq(schema.qaPosts.id, 'pp-lq')))[0].lessonId;

  const renamed = await confirm((await propose('propose_change_lesson', { lesson: 'kapitel 1', title: 'Guten Tag', week: 2 })).card);
  assert.equal(renamed.status, 201, JSON.stringify(renamed.data));
  assert.deepEqual([(await lesson()).title, (await lesson()).week], ['Guten Tag', 2]);
  assert.equal((await undo(renamed.data.undo.id)).status, 200);
  const before = await lesson();
  assert.deepEqual([before.title, before.week], ['Kapitel 1', 1]);

  const { card } = await propose('propose_change_lesson', { lesson: 'Kapitel 1', delete: true });
  assert.equal((await confirm(card, 'lec2')).status, 403);
  const removed = await confirm(card);
  assert.equal(removed.status, 201, JSON.stringify(removed.data));
  assert.equal(await lesson(), undefined);
  assert.equal(await question(), null);
  assert.equal((await undo(removed.data.undo.id)).status, 200);
  assert.deepEqual({ ...(await lesson()), updatedAt: 0 }, { ...before, updatedAt: 0 });
  assert.equal((await db.select().from(schema.lessonCompletions)).length, 1);
  assert.equal(await question(), 'pp-le');
});

test('tidying from the chat uses the plan on the card, and undo puts the files back', async () => {
  await db.insert(schema.courseFiles).values({ id: 'pp-tf', courseId: 'pp-c1', name: 'irgendwas.pdf', size: '1 KB', uploadedAt: 'x', tags: [], versions: [] } as any);
  const where = async () => (await db.select().from(schema.courseFiles).where(eq(schema.courseFiles.id, 'pp-tf')))[0].folderId;
  const old = (await propose('propose_tidy_files', {})).card;
  await db.insert(schema.courseFiles).values({ id: 'pp-tf2', courseId: 'pp-c1', name: 'neu.pdf', size: '1 KB', uploadedAt: 'x', tags: [], versions: [] } as any);
  assert.equal((await confirm(old)).status, 400, 'a new file makes the card out of date');
  const { card } = await propose('propose_tidy_files', {});
  assert.equal(await where(), null);
  assert.equal((await confirm(card, 'lec2')).status, 403);
  const saved = await confirm(card);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.ok(await where());
  assert.equal((await undo(saved.data.undo.id, 'lec2')).status, 404);
  const back = await undo(saved.data.undo.id);
  assert.deepEqual([back.status, back.data.skipped], [200, []]);
  assert.equal(await where(), null);
});
