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
let runCourseItemTool: typeof import('../ai/courseItemTools.ts').runCourseItemTool;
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
  const result = await runCourseItemTool(name, args, {
    courseId: 'ci-c1',
    lecturer: { id: 'ci-lec', name: 'lec' },
    propose: (p) => {
      card = JSON.parse(JSON.stringify(p));
      return 'p1';
    },
  });
  return { result: result as Json, card };
}
const confirm = (card: Json, who = 'lec') =>
  call(who, 'POST', '/api/ai/lecturer-assistant/execute-action', { courseId: 'ci-c1', actionType: card.actionType, payload: card.payload });
const undo = (id: string, who = 'lec') => call(who, 'POST', `/api/ai/lecturer-assistant/undo/${id}`, {});
const task = async (id: string) => (await db.select().from(schema.assignments).where(eq(schema.assignments.id, id)))[0];
const live = async (id: string) => (await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, id)))[0];

before(async () => {
  const [{ app }, client, schemaMod, { createSession }, tools] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('../ai/courseItemTools.ts'),
  ]);
  schema = schemaMod;
  runCourseItemTool = tools.runCourseItemTool;
  closeDatabase = client.closeDatabase;
  await client.runMigrations();
  db = client.getDb();
  const people: Array<[string, string, string | null]> = [
    ['budi', 'Budi Santoso', 'ci-B'],
    ['budi2', 'Budi Hartono', 'ci-B'],
    ['ani', 'Ani Lestari', 'ci-B'],
    ['citra', 'Citra Dewi', 'ci-A'],
  ];
  await db.insert(schema.users).values([
    ...['lec', 'lec2'].map((n) => ({ id: `ci-${n}`, role: 'dosen' as const, name: n, email: `ci-${n}@example.test`, initials: n })),
    ...people.map(([n, name], i) => ({
      id: `ci-${n}`, role: 'mahasiswa' as const, name, email: `ci-${n}@example.test`, nim: `24030${i}`, initials: n,
    })),
  ]);
  await db.insert(schema.courses).values({
    id: 'ci-c1', code: 'CI1', lecturerId: 'ci-lec', title: 'Course', instructor: 'Dosen', semester: 'Test', coverImage: '',
    scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: [], cplOutcomes: [], cpmkOutcomes: [], sections: [],
    assessmentComponents: [
      { code: 'TGS', title: 'Tugas', weight: 40, kind: 'component' },
      { code: 'UTS', title: 'UTS', weight: 25, kind: 'component' },
      { code: 'UAS', title: 'UAS', weight: 35, kind: 'component' },
    ],
    studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true },
  } as any);
  await db.insert(schema.courseSections).values([
    { id: 'ci-A', courseId: 'ci-c1', name: 'A', sortOrder: 1, gradebookReady: true },
    { id: 'ci-B', courseId: 'ci-c1', name: 'B', sortOrder: 2, gradebookReady: true },
  ]);
  await db.insert(schema.enrollments).values(
    people.map(([n, , sectionId]) => ({ id: `ci-enr-${n}`, courseId: 'ci-c1', studentId: `ci-${n}`, sectionId }))
  );
  await db.insert(schema.gradebookColumns).values(
    ['A', 'B'].flatMap((c) =>
      ([['UTS', 25], ['UAS', 35]] as const).map(([title, weight]) => ({
        id: `ci-${title}-${c}`, courseId: 'ci-c1', sectionId: `ci-${c}`, sourceType: 'manual', title, componentCode: title, weight, maxPoints: 100,
      }))
    )
  );
  await db.insert(schema.assignments).values({
    id: 'ci-t1', courseId: 'ci-c1', title: 'Textproduktion 1', category: 'Essays', dueDate: '2026-12-01', dueTime: '23:59', points: 100,
    publicToken: 'ci-t1', brief: '', instructions: [], rubric: [], attachments: [], commonErrors: [],
  } as any);
  const draft = (score: number, level: string) => ({
    generatedAt: '2026-12-01T00:00:00Z', generatedForRevision: 1, suggestedScore: score, summaryFeedback: `Feedback ${score}`, strengths: [],
    improvements: [], annotations: [], missedErrors: [], approved: false, source: 'batch_ai', confidenceLevel: level, reviewStatus: 'pending',
  });
  await db.insert(schema.submissions).values(
    ([['budi', draft(80, 'high')], ['budi2', draft(60, 'low')], ['citra', draft(90, 'high')]] as const).map(([n, aiDraft]) => ({
      id: `ci-s-${n}`, assignmentId: 'ci-t1', courseId: 'ci-c1', studentId: `ci-${n}`, status: 'submitted', textResponse: 'Text',
      submittedAt: '2026-12-01T00:00:00Z', revisions: [], annotations: [], aiDraft,
    })) as any
  );
  await db.insert(schema.assignments).values({
    id: 'ci-t2', courseId: 'ci-c1', title: 'Hausaufgabe', category: 'Assignments', dueDate: '2026-12-10', dueTime: '23:59', points: 100, published: false,
    publicToken: 'ci-t2', brief: 'Kurz', instructions: ['a'], rubric: [], attachments: [], commonErrors: [],
  } as any);
  await db.insert(schema.liveSessions).values({
    id: 'ci-l1', courseId: 'ci-c1', title: 'Live 1', scheduledDate: '2026-12-20', startTime: '10:00', joinWindowLabel: 'x', status: 'draft', elements: [], versions: [],
  } as any);
  await db.insert(schema.liveAttempts).values({ id: 'ci-at', sessionId: 'ci-l1', studentId: 'ci-budi', checkedInAt: '2026-12-20T03:00:00Z', lastSavedAt: '2026-12-20T03:00:00Z', answers: { q: 'Antwort' }, score: 7 } as any);
  for (const n of ['lec', 'lec2', 'budi']) tokens[n] = (await createSession(`ci-${n}`)).token;
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await closeDatabase();
});

test('a task changes only after confirming, and undo puts every field back', async () => {
  const { card } = await propose('propose_change_task', { task: 'hausaufgabe', dueDate: '2026-12-17', dueTime: '18:00', tries: 3, class: 'Kelas B', posted: true });
  assert.deepEqual(card.payload.changes.map((c: Json) => c.field).sort(), ['class', 'dueDate', 'dueTime', 'posted', 'tries']);
  assert.equal((await task('ci-t2')).dueDate, '2026-12-10');
  assert.equal((await confirm(card, 'lec2')).status, 403);
  assert.equal((await confirm(card, 'budi')).status, 403);
  const saved = await confirm(card);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  let now = await task('ci-t2');
  assert.deepEqual([now.dueDate, now.dueTime, now.allowedAttempts, now.sectionId, now.published], ['2026-12-17', '18:00', 3, 'ci-B', true]);
  assert.equal((await confirm(card)).status >= 400, true, 'the same card does not fit any more');

  assert.equal((await undo(saved.data.undo.id, 'lec2')).status >= 400, true);
  const undone = await undo(saved.data.undo.id);
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  now = await task('ci-t2');
  assert.deepEqual([now.dueDate, now.dueTime, now.allowedAttempts, now.sectionId, now.published], ['2026-12-10', '23:59', 2, null, false]);
});

test('undo leaves a task alone that was changed again', async () => {
  const saved = await confirm((await propose('propose_change_task', { task: 'ci-t2', dueDate: '2026-12-18' })).card);
  await db.update(schema.assignments).set({ dueDate: '2026-12-24' }).where(eq(schema.assignments.id, 'ci-t2'));
  assert.equal((await undo(saved.data.undo.id)).status >= 400, true);
  assert.equal((await task('ci-t2')).dueDate, '2026-12-24');
});

test('work of students protects a task', async () => {
  const one = 'Textproduktion 1';
  await assert.rejects(propose('propose_change_task', { task: one, points: 50 }), /already have work/);
  await assert.rejects(propose('propose_change_task', { task: one, posted: false }), /already have work/);
  await assert.rejects(propose('propose_change_task', { task: one, delete: true }), /cannot be deleted/);
  await assert.rejects(propose('propose_change_task', { task: one, class: 'C' }), /Ask which class/);
  const moved = await confirm((await propose('propose_change_task', { task: one, class: 'A' })).card);
  assert.equal(moved.status >= 400, true);
  assert.equal((await task('ci-t1')).sectionId, null);
});

test('a deleted task comes back whole', async () => {
  await db.insert(schema.assignmentReminders).values({ id: 'ci-r', assignmentId: 'ci-t2', studentId: 'ci-ani', sentById: 'ci-lec' });
  const before = await task('ci-t2');
  const saved = await confirm((await propose('propose_change_task', { task: 'ci-t2', delete: true })).card);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.equal(await task('ci-t2'), undefined);
  assert.equal((await undo(saved.data.undo.id)).status, 200);
  assert.deepEqual(await task('ci-t2'), before);
  assert.equal((await db.select().from(schema.assignmentReminders).where(eq(schema.assignmentReminders.id, 'ci-r'))).length, 1);
});

test('live class: schedule, results on their own card, and a delete that keeps answers for the hour', async () => {
  await assert.rejects(propose('propose_change_live_class', { liveClass: 'Live 1', class: 'B' }), /already joined/);
  await assert.rejects(propose('propose_change_live_class', { liveClass: 'Live 1', results: true }), /End the live class/);
  const moved = await confirm((await propose('propose_change_live_class', { liveClass: 'Live 1', date: '2026-12-22', startTime: '13:30', duration: 90 })).card);
  assert.equal(moved.status, 201, JSON.stringify(moved.data));
  let now = await live('ci-l1');
  assert.deepEqual([now.scheduledDate, now.startTime, now.durationMinutes, now.endsAt.getTime() - now.joinUntil.getTime()], ['2026-12-22', '13:30', 90, 75 * 60_000]);

  await db.update(schema.liveSessions).set({ status: 'completed' }).where(eq(schema.liveSessions.id, 'ci-l1'));
  await assert.rejects(propose('propose_change_live_class', { liveClass: 'Live 1', results: true, title: 'Neu' }), /own step/);
  const shown = await confirm((await propose('propose_change_live_class', { liveClass: 'Live 1', results: true })).card);
  assert.ok((await live('ci-l1')).resultsReleasedAt);
  assert.equal((await undo(shown.data.undo.id)).status, 200);
  assert.equal((await live('ci-l1')).resultsReleasedAt, null);

  now = await live('ci-l1');
  const { card } = await propose('propose_change_live_class', { liveClass: 'Live 1', delete: true });
  assert.equal(card.payload.answerCount, 1);
  const gone = await confirm(card);
  assert.equal(await live('ci-l1'), undefined);
  assert.equal((await undo(gone.data.undo.id)).status, 200);
  assert.deepEqual(await live('ci-l1'), now);
  const [attempt] = await db.select().from(schema.liveAttempts).where(eq(schema.liveAttempts.id, 'ci-at'));
  assert.deepEqual([attempt.score, attempt.answers], [7, { q: 'Antwort' }]);
});

test('new tasks, live classes and attendance keep the class from the card, and only a class of this course', async () => {
  const run = (actionType: string, payload: Json) => call('lec', 'POST', '/api/ai/lecturer-assistant/execute-action', { courseId: 'ci-c1', actionType, payload });
  const made = await run('create_assignment', { title: 'Nur B', brief: 'x', dueDate: '2026-12-30', sectionId: 'ci-B' });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  assert.equal((await task(made.data.createdId)).sectionId, 'ci-B');
  const session = await run('create_live_session', { title: 'Live B', scheduledDate: '2026-12-30', startTime: '10:00', sectionId: 'ci-B' });
  assert.equal((await live(session.data.createdId)).sectionId, 'ci-B');
  const attendance = await run('create_attendance_session', { title: 'Presensi B', date: '2026-12-30', sectionId: 'ci-B' });
  const records = await db.select().from(schema.attendanceRecords).where(eq(schema.attendanceRecords.sessionId, attendance.data.createdId));
  assert.deepEqual(records.map((r) => r.studentId).sort(), ['ci-ani', 'ci-budi', 'ci-budi2']);
  assert.equal((await run('create_assignment', { title: 'Falsch', brief: 'x', sectionId: 'other' })).status >= 400, true);
});
