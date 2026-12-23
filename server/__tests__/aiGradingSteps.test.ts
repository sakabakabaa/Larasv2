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
let runGradingTool: typeof import('../ai/gradingTools.ts').runGradingTool;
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
  const result = await runGradingTool(name, args, {
    courseId: 'gs-c1',
    lecturer: { id: 'gs-lec', name: 'lec' },
    propose: (p) => {
      card = JSON.parse(JSON.stringify(p));
      return 'p1';
    },
  });
  return { result: result as Json, card };
}
const confirm = (card: Json, who = 'lec') =>
  call(who, 'POST', '/api/ai/lecturer-assistant/execute-action', { courseId: 'gs-c1', actionType: card.actionType, payload: card.payload });
const undo = (id: string, who = 'lec') => call(who, 'POST', `/api/ai/lecturer-assistant/undo/${id}`, {});
const hand = async (n: string) => (await db.select().from(schema.submissions).where(eq(schema.submissions.id, `gs-s-${n}`)))[0];

before(async () => {
  const [{ app }, client, schemaMod, { createSession }, tools] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('../ai/gradingTools.ts'),
  ]);
  schema = schemaMod;
  runGradingTool = tools.runGradingTool;
  closeDatabase = client.closeDatabase;
  await client.runMigrations();
  db = client.getDb();
  const people: Array<[string, string, string | null]> = [
    ['budi', 'Budi Santoso', 'gs-B'],
    ['budi2', 'Budi Hartono', 'gs-B'],
    ['ani', 'Ani Lestari', 'gs-B'],
    ['citra', 'Citra Dewi', 'gs-A'],
  ];
  await db.insert(schema.users).values([
    ...['lec', 'lec2'].map((n) => ({ id: `gs-${n}`, role: 'dosen' as const, name: n, email: `gs-${n}@example.test`, initials: n })),
    ...people.map(([n, name], i) => ({
      id: `gs-${n}`, role: 'mahasiswa' as const, name, email: `gs-${n}@example.test`, nim: `24020${i}`, initials: n,
    })),
  ]);
  await db.insert(schema.courses).values({
    id: 'gs-c1', code: 'GS1', lecturerId: 'gs-lec', title: 'Course', instructor: 'Dosen', semester: 'Test', coverImage: '',
    scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: [], cplOutcomes: [], cpmkOutcomes: [], sections: [],
    assessmentComponents: [
      { code: 'TGS', title: 'Tugas', weight: 40, kind: 'component' },
      { code: 'UTS', title: 'UTS', weight: 25, kind: 'component' },
      { code: 'UAS', title: 'UAS', weight: 35, kind: 'component' },
    ],
    studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true },
  } as any);
  await db.insert(schema.courseSections).values([
    { id: 'gs-A', courseId: 'gs-c1', name: 'A', sortOrder: 1, gradebookReady: true },
    { id: 'gs-B', courseId: 'gs-c1', name: 'B', sortOrder: 2, gradebookReady: true },
  ]);
  await db.insert(schema.enrollments).values(
    people.map(([n, , sectionId]) => ({ id: `gs-enr-${n}`, courseId: 'gs-c1', studentId: `gs-${n}`, sectionId }))
  );
  await db.insert(schema.gradebookColumns).values(
    ['A', 'B'].flatMap((c) =>
      ([['UTS', 25], ['UAS', 35]] as const).map(([title, weight]) => ({
        id: `gs-${title}-${c}`, courseId: 'gs-c1', sectionId: `gs-${c}`, sourceType: 'manual', title, componentCode: title, weight, maxPoints: 100,
      }))
    )
  );
  await db.insert(schema.assignments).values({
    id: 'gs-t1', courseId: 'gs-c1', title: 'Textproduktion 1', category: 'Essays', dueDate: '2026-12-01', dueTime: '23:59', points: 100,
    publicToken: 'gs-t1', brief: '', instructions: [], rubric: [], attachments: [], commonErrors: [],
  } as any);
  const draft = (score: number, level: string) => ({
    generatedAt: '2026-12-01T00:00:00Z', generatedForRevision: 1, suggestedScore: score, summaryFeedback: `Feedback ${score}`, strengths: [],
    improvements: [], annotations: [], missedErrors: [], approved: false, source: 'batch_ai', confidenceLevel: level, reviewStatus: 'pending',
  });
  await db.insert(schema.submissions).values(
    ([['budi', draft(80, 'high')], ['budi2', draft(60, 'low')], ['citra', draft(90, 'high')]] as const).map(([n, aiDraft]) => ({
      id: `gs-s-${n}`, assignmentId: 'gs-t1', courseId: 'gs-c1', studentId: `gs-${n}`, status: 'submitted', textResponse: 'Text',
      submittedAt: '2026-12-01T00:00:00Z', revisions: [], annotations: [], aiDraft,
    })) as any
  );
  for (const n of ['lec', 'lec2', 'budi']) tokens[n] = (await createSession(`gs-${n}`)).token;
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await closeDatabase();
});

test('AI suggestions: unsure ones start unticked, nothing is shared, and undo brings them back', async () => {
  const { card } = await propose('propose_accept_suggestions', { task: 'textproduktion', class: 'B' });
  const rows = Object.fromEntries(card.payload.rows.map((r: Json) => [r.id, r]));
  assert.deepEqual(Object.keys(rows).sort(), ['gs-s-budi', 'gs-s-budi2']);
  assert.equal(rows['gs-s-budi'].include, true);
  assert.equal(rows['gs-s-budi2'].include, false);

  assert.equal((await confirm(card, 'lec2')).status, 403);
  assert.equal((await confirm(card, 'budi')).status, 403);
  const changed = structuredClone(card);
  changed.payload.rows.find((r: Json) => r.id === 'gs-s-budi').after = 100;
  assert.notEqual((await confirm(changed)).status, 201);
  assert.equal((await hand('budi')).status, 'submitted');

  const saved = await confirm(card);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.equal(saved.data.count, 1);
  const budi = await hand('budi');
  assert.deepEqual([budi.status, budi.score, budi.released, budi.gradedByAi], ['graded', 80, false, true]);
  assert.equal((await hand('budi2')).status, 'submitted');

  const undone = await undo(saved.data.undo.id);
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  const back = await hand('budi');
  assert.deepEqual([back.status, back.score, back.gradedByAi, (back.aiDraft as Json).reviewStatus], ['submitted', null, false, 'pending']);
});

test('dictated scores: names must be clear, and undo leaves a score that was changed later', async () => {
  await assert.rejects(propose('propose_save_grades', { task: 'gs-t1', grades: [{ name: 'Budi', score: 70 }] }), /Ask which one/);
  await assert.rejects(propose('propose_save_grades', { task: 'gs-t1', grades: [{ name: 'Ani Lestari', score: 70 }] }), /not handed in/);
  await assert.rejects(propose('propose_save_grades', { task: 'gs-t1', grades: [{ name: 'Citra Dewi', score: 101 }] }), /0 to 100/);
  const { card } = await propose('propose_save_grades', {
    task: 'gs-t1',
    grades: [{ name: 'Budi Santoso', score: 75, feedback: 'Gut' }, { name: 'Budi Hartono', score: 65 }, { name: 'Citra Dewi', score: 88 }],
  });
  const saved = await confirm(card);
  assert.equal(saved.data.count, 3, JSON.stringify(saved.data));
  assert.equal((await hand('budi')).feedback, 'Gut');
  assert.equal((await confirm(card)).status >= 400, true);

  assert.equal((await call('lec', 'POST', '/api/submissions/gs-s-budi2/grade', { score: 66, feedback: '' })).status, 200);
  const undone = await undo(saved.data.undo.id);
  assert.deepEqual(undone.data.skipped, ['Budi Hartono']);
  assert.equal((await hand('budi')).score, null);
  assert.equal((await hand('budi2')).score, 66);
});

test('sharing is for one class only, refuses a stale card, and can be taken back', async () => {
  await confirm((await propose('propose_save_grades', { task: 'gs-t1', grades: [{ name: 'Budi Santoso', score: 75 }, { name: 'Citra Dewi', score: 88 }] })).card);
  await assert.rejects(propose('propose_share_scores', { column: 'Textproduktion 1', visible: true }), /Ask which class/);
  await assert.rejects(propose('propose_share_scores', { class: 'B', column: 'Textproduktion 1', visible: true }), /None of these scores can be shown yet.*stale/);
  await db.update(schema.submissions).set({ aiDraft: null }).where(eq(schema.submissions.id, 'gs-s-budi'));
  const partly = await propose('propose_share_scores', { class: 'B', column: 'Textproduktion 1', visible: true });
  assert.deepEqual(partly.card.payload.rows.map((r: Json) => [r.name, r.include]).sort(), [['Budi Hartono', false], ['Budi Santoso', true]]);
  await db.update(schema.submissions).set({ aiDraft: null });
  const { card } = await propose('propose_share_scores', { class: 'B', column: 'Textproduktion 1', visible: true });
  assert.deepEqual(card.payload.rows.map((r: Json) => [r.name, r.after]).sort(), [['Budi Hartono', 66], ['Budi Santoso', 75]]);

  assert.equal((await call('lec', 'POST', '/api/submissions/gs-s-budi/grade', { score: 76, feedback: '' })).status, 200);
  assert.equal((await confirm(card)).status >= 400, true);
  assert.equal((await hand('budi')).released, false);

  const fresh = await propose('propose_share_scores', { class: 'B', column: 'Textproduktion 1', visible: true });
  const shared = await confirm(fresh.card);
  assert.equal(shared.status, 201, JSON.stringify(shared.data));
  assert.deepEqual([(await hand('budi')).released, (await hand('budi2')).released, (await hand('citra')).released], [true, true, false]);

  // A score students can see is never replaced by the helper.
  await assert.rejects(propose('propose_save_grades', { task: 'gs-t1', grades: [{ name: 'Budi Santoso', score: 10 }] }), /already visible/);

  const revision = await propose('propose_revision_request', { task: 'gs-t1', students: ['Budi Santoso'], note: 'Bitte Artikel prüfen', dueDate: '2026-12-31' });
  const asked = await confirm(revision.card);
  assert.equal(asked.data.count, 1, JSON.stringify(asked.data));
  assert.equal((await hand('budi')).extraAttempts, 1);
  assert.equal((await undo(asked.data.undo.id)).status, 200);
  assert.equal((await hand('budi')).extraAttempts, 0);

  const undone = await undo(shared.data.undo.id);
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  const [b1, b2] = [await hand('budi'), await hand('budi2')];
  assert.deepEqual([b1.released, b1.releasedAt, b1.score, b2.released], [false, null, 76, false]);
  assert.equal((await undo(shared.data.undo.id)).status >= 400, true);
});

test('hiding keeps the scores, and undo shows them again with the first sharing date', async () => {
  await confirm((await propose('propose_share_scores', { class: 'A', column: 'Textproduktion 1', visible: true })).card);
  const first = (await hand('citra')).releasedAt;
  const hidden = await confirm((await propose('propose_share_scores', { class: 'A', column: 'Textproduktion 1', visible: false })).card);
  assert.equal(hidden.status, 201, JSON.stringify(hidden.data));
  assert.deepEqual([(await hand('citra')).released, (await hand('citra')).score], [false, 88]);
  assert.equal((await undo(hidden.data.undo.id)).status, 200);
  const back = await hand('citra');
  assert.equal(back.released, true);
  assert.equal(back.releasedAt?.toISOString(), first?.toISOString());
});

test('AI grading says what is missing instead of starting', async () => {
  await assert.rejects(propose('propose_ai_grading', { task: 'gs-t1' }), /grading guide|nothing the AI can grade/i);
});
