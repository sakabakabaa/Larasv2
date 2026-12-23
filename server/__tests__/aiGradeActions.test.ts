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
let runGradeTool: typeof import('../ai/gradeTools.ts').runGradeTool;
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
async function propose(name: string, args: Json, table: any = null): Promise<{ result: Json; card: Json }> {
  let card: Json = {};
  const result = await runGradeTool(name, args, {
    courseId: 'ag-c1',
    table,
    propose: (p) => {
      card = JSON.parse(JSON.stringify(p));
      return 'p1';
    },
  });
  return { result: result as Json, card };
}
const confirm = (card: Json, who = 'lec') =>
  call(who, 'POST', '/api/ai/lecturer-assistant/execute-action', { courseId: 'ag-c1', actionType: card.actionType, payload: card.payload });
const undo = (id: string, who = 'lec') => call(who, 'POST', `/api/ai/lecturer-assistant/undo/${id}`, {});
const entries = async (columnId: string) =>
  Object.fromEntries(
    (await db.select().from(schema.gradebookEntries).where(eq(schema.gradebookEntries.columnId, columnId))).map((e) => [
      e.studentId.replace('ag-', ''),
      e.status === 'excused' ? 'excused' : e.score,
    ])
  );
const column = async (id: string) => (await db.select().from(schema.gradebookColumns).where(eq(schema.gradebookColumns.id, id)))[0];
const weightsOf = async (sectionId: string) =>
  (await db.select().from(schema.courseSections).where(eq(schema.courseSections.id, sectionId)))[0].assessmentComponents as Json[] | null;

before(async () => {
  const [{ app }, client, schemaMod, { createSession }, tools] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('../ai/gradeTools.ts'),
  ]);
  schema = schemaMod;
  runGradeTool = tools.runGradeTool;
  closeDatabase = client.closeDatabase;
  await client.runMigrations();
  db = client.getDb();
  const people: Array<[string, string, string | null]> = [
    ['budi', 'Budi Santoso', 'ag-B'],
    ['budi2', 'Budi Hartono', 'ag-B'],
    ['ani', 'Ani Lestari', 'ag-B'],
    ['citra', 'Citra Dewi', 'ag-A'],
  ];
  await db.insert(schema.users).values([
    ...['lec', 'lec2'].map((n) => ({ id: `ag-${n}`, role: 'dosen' as const, name: n, email: `ag-${n}@example.test`, initials: n })),
    ...people.map(([n, name], i) => ({
      id: `ag-${n}`, role: 'mahasiswa' as const, name, email: `ag-${n}@example.test`, nim: `24010${i}`, initials: n,
    })),
  ]);
  await db.insert(schema.courses).values({
    id: 'ag-c1', code: 'AG1', lecturerId: 'ag-lec', title: 'Course', instructor: 'Dosen', semester: 'Test', coverImage: '',
    scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: [], cplOutcomes: [], cpmkOutcomes: [], sections: [],
    assessmentComponents: [
      { code: 'TGS', title: 'Tugas', weight: 40, kind: 'component' },
      { code: 'UTS', title: 'UTS', weight: 25, kind: 'component' },
      { code: 'UAS', title: 'UAS', weight: 35, kind: 'component' },
    ],
    studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true },
  } as any);
  await db.insert(schema.courseSections).values([
    { id: 'ag-A', courseId: 'ag-c1', name: 'A', sortOrder: 1, gradebookReady: true },
    { id: 'ag-B', courseId: 'ag-c1', name: 'B', sortOrder: 2, gradebookReady: true },
  ]);
  await db.insert(schema.enrollments).values(
    people.map(([n, , sectionId]) => ({ id: `ag-enr-${n}`, courseId: 'ag-c1', studentId: `ag-${n}`, sectionId }))
  );
  await db.insert(schema.gradebookColumns).values(
    ['A', 'B'].flatMap((c) =>
      ([['UTS', 25], ['UAS', 35]] as const).map(([title, weight]) => ({
        id: `ag-${title}-${c}`, courseId: 'ag-c1', sectionId: `ag-${c}`, sourceType: 'manual', title, componentCode: title, weight, maxPoints: 100,
      }))
    )
  );
  for (const n of ['lec', 'lec2', 'budi']) tokens[n] = (await createSession(`ag-${n}`)).token;
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await closeDatabase();
});

test('the helper must know the class before it touches scores', async () => {
  await assert.rejects(propose('propose_scores', { columns: [{ column: 'UTS' }], list: '| Ani | 80' }), /Ask which class.*A, B/);
  await assert.rejects(propose('get_gradebook', { class: 'C' }), /Ask which class/);
  const { result } = await propose('get_gradebook', { class: 'kelas b' });
  assert.equal(result.students.length, 3);
});

test('a list is saved only after confirming, unclear names are not saved, and undo keeps newer scores', async () => {
  const { result, card } = await propose('propose_scores', {
    class: 'B',
    columns: [{ column: 'UTS' }],
    list: '240100 | Budi Santoso | 80\n | Budi | 70\n | Ani | 75,5\n | Citra Dewi | 90\n | Ani Lestari Putri | 60',
  });
  assert.equal(result.willSave, 2);
  assert.equal(result.needAttention.length, 3);
  assert.deepEqual(await entries('ag-UTS-B'), {});

  assert.equal((await confirm(card, 'lec2')).status, 403);
  assert.equal((await confirm(card, 'budi')).status, 403);
  const saved = await confirm(card);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.equal(saved.data.count, 2);
  assert.deepEqual(await entries('ag-UTS-B'), { budi: 80, ani: 75.5 });
  assert.deepEqual(await entries('ag-UTS-A'), {});

  // The same card again: the scores are no longer what it showed.
  assert.match((await confirm(card)).data.error, /Nothing was saved/);

  await call('lec', 'PUT', '/api/courses/ag-c1/gradebook/columns/ag-UTS-B/entries/ag-ani', { score: 77 });
  assert.equal((await undo(saved.data.undo.id, 'lec2')).status, 404);
  const undone = await undo(saved.data.undo.id);
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  assert.deepEqual(undone.data.skipped, ['Ani Lestari']);
  assert.deepEqual(await entries('ag-UTS-B'), { ani: 77 });
  assert.equal((await undo(saved.data.undo.id)).status, 409);
});

test('existing scores stay unless replacing is chosen, and notes survive', async () => {
  await call('lec', 'PUT', '/api/courses/ag-c1/gradebook/columns/ag-UTS-B/entries/ag-ani', { score: 77, note: 'remedial' });
  const { result, card } = await propose('propose_scores', { class: 'B', columns: [{ column: 'uts' }], list: ' | Ani | 90' });
  assert.equal(result.willSave, 0);
  assert.equal(result.alreadyHaveAScoreAndAreKept, 1);
  assert.match((await confirm(card)).data.error, /nothing to save/);
  card.payload.replaceExisting = true;
  const saved = await confirm(card);
  assert.equal(saved.status, 201);
  const [entry] = await db.select().from(schema.gradebookEntries).where(eq(schema.gradebookEntries.columnId, 'ag-UTS-B'));
  assert.deepEqual([entry.score, entry.note], [90, 'remedial']);
  await undo(saved.data.undo.id);
  assert.deepEqual(await entries('ag-UTS-B'), { ani: 77 });
});

test('a changed card cannot reach another class, a wrong score or a locked column', async () => {
  const { card } = await propose('propose_scores', { class: 'B', columns: [{ column: 'UAS' }], list: ' | Ani | 120\n | Budi Santoso | 50' });
  const tampered = structuredClone(card);
  tampered.payload.rows[0].studentId = 'ag-citra';
  tampered.payload.rows[0].values = { 'ag-UAS-B': '99' };
  const saved = await confirm(tampered);
  assert.equal(saved.data.count, 1);
  assert.deepEqual(await entries('ag-UAS-B'), { budi: 50 });
  await undo(saved.data.undo.id);

  await db.update(schema.gradebookColumns).set({ locked: true }).where(eq(schema.gradebookColumns.id, 'ag-UAS-B'));
  assert.match((await confirm(card)).data.error, /locked/);
  await assert.rejects(propose('propose_scores', { class: 'B', columns: [{ column: 'UAS' }], list: ' | Ani | 80' }), /locked/);
  await db.update(schema.gradebookColumns).set({ locked: false }).where(eq(schema.gradebookColumns.id, 'ag-UAS-B'));
});

test('an attached table fills several columns at once', async () => {
  const table = {
    fileName: 'nilai.xlsx',
    headers: ['No', 'NIM', 'Nama', 'Nilai UTS', 'Nilai UAS'],
    rows: [['1', '240100', 'Budi Santoso', '81', ''], ['2', '240101', 'Budi Hartono', '82', '92'], ['', '', '', '', '']],
  };
  const columns = [{ column: 'UTS', header: 'Nilai UTS' }, { column: 'UAS', header: 'Nilai UAS' }];
  await assert.rejects(propose('propose_scores', { class: 'B', columns, useAttachedTable: true }), /no attached table/);
  const { card } = await propose('propose_scores', { class: 'B', columns, useAttachedTable: true }, table);
  const saved = await confirm(card);
  assert.equal(saved.data.count, 3);
  assert.deepEqual(await entries('ag-UTS-B'), { ani: 77, budi: 81, budi2: 82 });
  assert.deepEqual(await entries('ag-UAS-B'), { budi2: 92 });
});

test('weights and new columns change one class only and go back together', async () => {
  await assert.rejects(
    propose('propose_grade_table_changes', { class: 'B', add: [{ title: 'Quiz', maxPoints: 10, weight: 10 }] }),
    /110%/
  );
  await assert.rejects(propose('propose_grade_table_changes', { class: 'B', add: [{ title: 'Quiz', maxPoints: 10 }] }), /how much/);
  const { card } = await propose('propose_grade_table_changes', {
    class: 'B',
    add: [{ title: 'Quiz', maxPoints: 10, weight: 10 }],
    weights: [{ component: 'UAS', weight: 25 }],
  });
  assert.equal(card.payload.totalAfter, 100);
  const saved = await confirm(card);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.deepEqual((await weightsOf('ag-B'))!.map((c) => [c.title, c.weight]), [['Tugas', 40], ['UTS', 25], ['UAS', 25], ['Quiz', 10]]);
  assert.equal(await weightsOf('ag-A'), null);
  assert.equal((await column('ag-UAS-B')).weight, 25);
  assert.equal((await column('ag-UAS-A')).weight, 35);

  const quiz = (await db.select().from(schema.gradebookColumns).where(eq(schema.gradebookColumns.title, 'Quiz')))[0];
  assert.equal(quiz.sectionId, 'ag-B');
  await call('lec', 'PUT', `/api/courses/ag-c1/gradebook/columns/${quiz.id}/entries/ag-ani`, { score: 8 });
  assert.match((await undo(saved.data.undo.id)).data.error, /already has scores/);
  await db.delete(schema.gradebookEntries).where(eq(schema.gradebookEntries.columnId, quiz.id));
  assert.equal((await undo(saved.data.undo.id)).status, 200);
  assert.equal(await weightsOf('ag-B'), null);
  assert.equal((await column('ag-UAS-B')).weight, 35);
  assert.equal(await column(quiz.id), undefined);
});

test('a deleted column comes back with its scores within the hour, and not after', async () => {
  const before = await entries('ag-UTS-B');
  const { card } = await propose('propose_grade_table_changes', { class: 'B', remove: ['UTS'] });
  assert.equal(card.payload.remove[0].scoreCount, 3);
  assert.equal(card.payload.totalAfter, 75);

  // A score added after the card was shown: the lecturer has not agreed to deleting that one.
  await call('lec', 'PUT', '/api/courses/ag-c1/gradebook/columns/ag-UTS-B/entries/ag-ani', { score: null });
  assert.match((await confirm(card)).data.error, /changed after this card/);
  await call('lec', 'PUT', '/api/courses/ag-c1/gradebook/columns/ag-UTS-B/entries/ag-ani', { score: 77 });

  const saved = await confirm(card);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.equal(await column('ag-UTS-B'), undefined);
  assert.deepEqual(await entries('ag-UTS-B'), {});
  assert.equal((await undo(saved.data.undo.id)).status, 200);
  assert.deepEqual(await entries('ag-UTS-B'), before);
  assert.equal(await weightsOf('ag-B'), null);

  const again = await confirm((await propose('propose_grade_table_changes', { class: 'B', remove: ['UTS'] })).card);
  await db.update(schema.aiUndos).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.aiUndos.id, again.data.undo.id));
  assert.match((await undo(again.data.undo.id)).data.error, /no longer be undone/);
  const { purgeExpiredUndos } = await import('../repositories/aiUndoRepo.ts');
  await purgeExpiredUndos();
  assert.equal((await undo(again.data.undo.id)).status, 404);
  assert.equal(await column('ag-UTS-B'), undefined);
});

test('columns that come from a task or attendance cannot be deleted', async () => {
  await db.insert(schema.gradebookColumns).values({
    id: 'ag-att-B', courseId: 'ag-c1', sectionId: 'ag-B', sourceType: 'attendance', sourceId: '__attendance__', title: 'Kehadiran', kind: 'attendance', maxPoints: 100,
  });
  await assert.rejects(propose('propose_grade_table_changes', { class: 'B', remove: ['Kehadiran'] }), /cannot be changed or deleted/);
  await assert.rejects(propose('propose_scores', { class: 'B', columns: [{ column: 'Kehadiran' }], list: ' | Ani | 80' }), /attendance list/);
});
