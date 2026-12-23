import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
delete process.env.DATABASE_URL;

type Json = Record<string, any>;

let server: import('node:http').Server;
let base = '';
let db: ReturnType<typeof import('../db/client.ts').getDb>;
let schema: typeof import('../db/schema.ts');
let closeDatabase: () => Promise<void>;
const tokens: Record<string, string> = {};

async function call(who: string, method: string, urlPath: string, body?: unknown) {
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers: {
      'X-Requested-With': 'LarasApp',
      Authorization: `Bearer ${tokens[who]}`,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data: Json = {};
  try {
    data = JSON.parse(text);
  } catch {
    data = { text };
  }
  return { status: res.status, data };
}

const COMPONENTS = [
  { code: 'TGS', title: 'Tugas', weight: 50, kind: 'component' },
  { code: 'UTS', title: 'UTS', weight: 50, kind: 'component' },
];
const COURSE = {
  lecturerId: 'cg-lec',
  title: 'Course',
  instructor: 'Dosen',
  semester: 'Test',
  coverImage: '',
  scheduleLabel: '',
  nextClassLabel: '',
  meeting: {},
  weights: [],
  cplOutcomes: [],
  cpmkOutcomes: [],
  sections: [],
  assessmentComponents: COMPONENTS,
  studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] },
};
const G = '/api/courses/cg-c1/gradebook';

before(async () => {
  const [{ app }, client, schemaMod, { createSession }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);
  schema = schemaMod;
  closeDatabase = client.closeDatabase;
  await client.runMigrations();
  db = client.getDb();

  await db.insert(schema.users).values([
    { id: 'cg-lec', role: 'dosen', name: 'Dosen', email: 'cg-lec@example.test', initials: 'DO' },
    ...['a1', 'a2', 'b1', 'b2'].map((n) => ({
      id: `cg-${n}`,
      role: 'mahasiswa' as const,
      name: `Siswa ${n}`,
      email: `cg-${n}@example.test`,
      nim: `CG${n}`,
      initials: n,
    })),
  ]);
  await db.insert(schema.courses).values({ ...COURSE, id: 'cg-c1', code: 'CG1' } as any);
  await db.insert(schema.courseSections).values([
    { id: 'cg-A', courseId: 'cg-c1', name: 'A', sortOrder: 1 },
    { id: 'cg-B', courseId: 'cg-c1', name: 'B', sortOrder: 2 },
    { id: 'cg-C', courseId: 'cg-c1', name: 'C', sortOrder: 3 },
  ]);
  await db.insert(schema.enrollments).values(
    ['a1', 'a2', 'b1', 'b2'].map((n) => ({ id: `cg-enr-${n}`, courseId: 'cg-c1', studentId: `cg-${n}` }))
  );
  await db.insert(schema.assignments).values({
    id: 'cg-asg',
    courseId: 'cg-c1',
    title: 'Textproduktion 1',
    category: 'Assignments',
    publicToken: 'cg-token',
    brief: '',
    instructions: '',
    rubric: [],
    attachments: [],
    commonErrors: [],
    elements: [],
    activities: [],
    versions: [],
    dueDate: '2026-12-01',
    dueTime: '23:59',
    points: 100,
    published: true,
  } as any);
  await db.insert(schema.submissions).values(
    ['a1', 'b1'].map((n) => ({
      id: `cg-sub-${n}`,
      courseId: 'cg-c1',
      assignmentId: 'cg-asg',
      studentId: `cg-${n}`,
      status: 'graded',
      score: 80,
      released: false,
      revisions: [],
      annotations: [],
    })) as any
  );
  // Before anyone has a class: one shared UTS column with a score for a1 and b1.
  await db.insert(schema.gradebookColumns).values({
    id: 'cg-uts', courseId: 'cg-c1', sourceType: 'manual', title: 'UTS', componentCode: 'UTS', maxPoints: 100, sortOrder: 10,
  });
  await db.insert(schema.gradebookEntries).values(
    ['a1', 'b1'].map((n) => ({ id: `cg-ent-${n}`, courseId: 'cg-c1', columnId: 'cg-uts', studentId: `cg-${n}`, score: 70 }))
  );

  for (const id of ['cg-lec', 'cg-a1', 'cg-b1']) {
    tokens[id] = (await createSession(id)).token;
  }
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeDatabase();
});

const columnsOf = async (sectionId: string | null) =>
  (await db.select().from(schema.gradebookColumns)).filter((c) => c.courseId === 'cg-c1' && c.sectionId === sectionId);
const entriesOf = async (studentId: string) =>
  await db.select().from(schema.gradebookEntries).where(eq(schema.gradebookEntries.studentId, studentId));

test('putting students in classes gives each class its own columns and moves their scores along', async () => {
  for (const [sectionId, ids] of [['cg-A', ['cg-a1', 'cg-a2']], ['cg-B', ['cg-b1', 'cg-b2']]] as const) {
    const res = await call('cg-lec', 'PUT', '/api/courses/cg-c1/students/section', { studentIds: ids, sectionId });
    assert.equal(res.status, 200, JSON.stringify(res.data));
    assert.deepEqual(res.data.heldScores, [], 'scores from the shared book always follow');
  }
  const [utsA] = await columnsOf('cg-A');
  const [utsB] = await columnsOf('cg-B');
  assert.equal(utsA.title, 'UTS');
  assert.notEqual(utsA.id, utsB.id);
  assert.deepEqual((await entriesOf('cg-a1')).map((e) => [e.columnId, e.score]), [[utsA.id, 70]]);
  assert.deepEqual((await entriesOf('cg-b1')).map((e) => [e.columnId, e.score]), [[utsB.id, 70]]);
});

test('a class must be named, and a score cannot go into another class', async () => {
  const missing = await call('cg-lec', 'POST', `${G}/columns`, { title: 'Quiz' });
  assert.equal(missing.status, 400);
  const [utsA] = await columnsOf('cg-A');
  const wrong = await call('cg-lec', 'PUT', `${G}/columns/${utsA.id}/entries/cg-b1`, { score: 10 });
  assert.equal(wrong.status, 409);
  const staged = await call('cg-lec', 'POST', `${G}/change-sets`, {
    title: 'x', items: [{ columnId: utsA.id, studentId: 'cg-b1', score: 10 }],
  });
  assert.equal(staged.status, 409);
});

test('weights, extra columns and the empty-score rule of one class leave the other class and the RPS alone', async () => {
  const added = await call('cg-lec', 'POST', `${G}/columns`, { title: 'Quiz A', sectionId: 'cg-A' });
  assert.equal(added.status, 201);
  assert.equal((await columnsOf('cg-B')).some((c) => c.title === 'Quiz A'), false);

  const [uts] = (await columnsOf('cg-A')).filter((c) => c.title === 'UTS');
  const sync = await call('cg-lec', 'PUT', `${G}/components/sync`, {
    sectionId: 'cg-A',
    assessmentComponents: [{ ...COMPONENTS[0], weight: 20 }, { ...COMPONENTS[1], weight: 80 }],
    columns: [{ persistedId: uts.id, sourceType: 'manual', title: 'UTS', kind: 'exam', maxPoints: 100, weight: 80, sortOrder: 10, componentCode: 'UTS' }],
  });
  assert.equal(sync.status, 200, JSON.stringify(sync.data));
  const mode = await call('cg-lec', 'PATCH', '/api/courses/cg-c1/empty-cell-mode', { mode: 'zero', sectionId: 'cg-A' });
  assert.equal(mode.status, 200);

  const [course] = await db.select().from(schema.courses).where(eq(schema.courses.id, 'cg-c1'));
  assert.deepEqual((course.assessmentComponents as any[]).map((c) => c.weight), [50, 50]);
  assert.equal(course.emptyCellMode, 'skip');
  const ws = await call('cg-lec', 'GET', '/api/workspace');
  const books = Object.fromEntries(ws.data.classGradebooks.map((b: Json) => [b.sectionId, b]));
  assert.deepEqual(books['cg-A'].assessmentComponents.map((c: Json) => c.weight), [20, 80]);
  assert.equal(books['cg-A'].emptyCellMode, 'zero');
  assert.deepEqual([books['cg-B'].assessmentComponents, books['cg-B'].emptyCellMode], [null, null]);

  // Another class's column cannot be edited through this class.
  const [utsB] = await columnsOf('cg-B');
  const cross = await call('cg-lec', 'PUT', `${G}/components/sync`, {
    sectionId: 'cg-A', assessmentComponents: COMPONENTS,
    columns: [{ persistedId: utsB.id, sourceType: 'manual', title: 'Hijack', kind: 'exam', maxPoints: 100, weight: 50, sortOrder: 1 }],
  });
  assert.equal(cross.status, 404);
});

test('publishing a shared task in one class releases only that class and students see only their own book', async () => {
  const col = await call('cg-lec', 'POST', `${G}/columns`, {
    sectionId: 'cg-A', sourceType: 'assignment', sourceId: 'cg-asg', title: 'Textproduktion 1', componentCode: 'TGS',
  });
  assert.equal(col.status, 201);
  const pub = await call('cg-lec', 'PATCH', `${G}/columns/${col.data.column.id}`, { published: true });
  assert.equal(pub.status, 200, JSON.stringify(pub.data));
  const subs = await db.select().from(schema.submissions);
  assert.deepEqual(Object.fromEntries(subs.map((s) => [s.studentId, s.released])), { 'cg-a1': true, 'cg-b1': false });

  const a = await call('cg-a1', 'GET', '/api/workspace');
  const b = await call('cg-b1', 'GET', '/api/workspace');
  assert.deepEqual(a.data.classGradebooks.map((x: Json) => x.sectionId), ['cg-A']);
  assert.deepEqual(a.data.gradebookColumns.map((c: Json) => c.title), ['Textproduktion 1']);
  assert.deepEqual(b.data.classGradebooks.map((x: Json) => x.sectionId), ['cg-B']);
  assert.deepEqual(b.data.gradebookColumns, []);
  assert.equal(b.data.courseSections, undefined);
});

test('export holds one class', async () => {
  assert.equal((await call('cg-lec', 'GET', `${G}/export?scope=summary`)).status, 400);
  const csv = await call('cg-lec', 'GET', `${G}/export?scope=summary&section=cg-B`);
  assert.equal(csv.status, 200);
  assert.match(csv.data.text, /Siswa b1/);
  assert.doesNotMatch(csv.data.text, /Siswa a1/);
});

test('a class change moves shared work, keeps UTS until the lecturer agrees, and never loses it', async () => {
  const taskA = (await columnsOf('cg-A')).find((c) => c.sourceId === 'cg-asg')!;
  await call('cg-lec', 'PUT', `${G}/columns/${taskA.id}/entries/cg-a1`, { score: 91 });

  const moved = await call('cg-lec', 'PUT', '/api/courses/cg-c1/students/section', { studentIds: ['cg-a1'], sectionId: 'cg-B' });
  assert.deepEqual(moved.data.heldScores.map((h: Json) => [h.title, h.score, h.canMove]), [['UTS', 70, true]]);
  const taskB = (await columnsOf('cg-B')).find((c) => c.sourceId === 'cg-asg')!;
  const utsA = (await columnsOf('cg-A')).find((c) => c.title === 'UTS')!;
  const utsB = (await columnsOf('cg-B')).find((c) => c.title === 'UTS')!;
  const at = async () => Object.fromEntries((await entriesOf('cg-a1')).map((e) => [e.columnId, e.score]));
  assert.deepEqual(await at(), { [taskB.id]: 91, [utsA.id]: 70 });

  const bring = await call('cg-lec', 'POST', `${G}/move-class-scores`, { studentIds: ['cg-a1'] });
  assert.equal(bring.data.moved, 1);
  assert.deepEqual(await at(), { [taskB.id]: 91, [utsB.id]: 70 });
  assert.equal((await call('cg-b1', 'POST', `${G}/move-class-scores`, { studentIds: ['cg-a1'] })).status, 403);
});

test('a new class starts with the first class setup, and a class with scores cannot be deleted', async () => {
  await call('cg-lec', 'PUT', '/api/courses/cg-c1/students/section', { studentIds: ['cg-b2'], sectionId: 'cg-C' });
  const cols = await columnsOf('cg-C');
  assert.deepEqual(cols.map((c) => c.title).sort(), ['Quiz A', 'Textproduktion 1', 'UTS']);
  assert.ok(cols.every((c) => !c.published));

  // Leave a score behind in C, then empty the class.
  const uts = cols.find((c) => c.title === 'UTS')!;
  await call('cg-lec', 'PUT', `${G}/columns/${uts.id}/entries/cg-b2`, { score: 55 });
  await call('cg-lec', 'PUT', '/api/courses/cg-c1/students/section', { studentIds: ['cg-b2'], sectionId: 'cg-B' });
  const blocked = await call('cg-lec', 'DELETE', '/api/courses/cg-c1/sections/cg-C');
  assert.equal(blocked.status, 409);
  await call('cg-lec', 'POST', `${G}/move-class-scores`, { studentIds: ['cg-b2'] });
  const gone = await call('cg-lec', 'DELETE', '/api/courses/cg-c1/sections/cg-C');
  assert.equal(gone.status, 200, JSON.stringify(gone.data));
  // Deleting the whole course still works with class columns in place.
  await db.delete(schema.courses).where(eq(schema.courses.id, 'cg-c1'));
  assert.equal((await columnsOf('cg-B')).length, 0);
});

test('migration 0048 splits existing books without losing or moving a score to the wrong class', async () => {
  const src = path.resolve('drizzle');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'laras-mig-'));
  fs.cpSync(src, dir, { recursive: true });
  const journalPath = path.join(dir, 'meta/_journal.json');
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  const full = JSON.stringify(journal);
  journal.entries = journal.entries.filter((e: Json) => e.idx < 48);
  fs.writeFileSync(journalPath, JSON.stringify(journal));

  const pg = new PGlite();
  const mig = drizzlePglite(pg);
  await migratePglite(mig, { migrationsFolder: dir });
  const course = (id: string) =>
    `INSERT INTO courses (id, lecturer_id, code, title, instructor, semester, cover_image, schedule_label, next_class_label, meeting, weights, cpl_outcomes, cpmk_outcomes, sections, student_ai_limits)
     VALUES ('${id}','lec','${id}','t','i','s','','','','{}','[]','[]','[]','[]','{}');`;
  await pg.exec(`
    INSERT INTO users (id, role, name, email, initials) SELECT 'u'||n, 'mahasiswa', 'n'||n, 'u'||n||'@example.test', 'x' FROM generate_series(1,7) n;
    INSERT INTO users (id, role, name, email, initials) VALUES ('lec', 'dosen', 'L', 'lec@example.test', 'L');
    ${course('m1')} ${course('m2')}
    INSERT INTO course_sections (id, course_id, name) VALUES ('A','m1','A'),('B','m1','B'),('E','m1','Empty'),('S','m2','S');
    INSERT INTO enrollments (id, course_id, student_id, section_id) VALUES
      ('e1','m1','u1','A'),('e2','m1','u2','A'),('e3','m1','u3','B'),('e4','m1','u4','B'),('e5','m2','u5','S'),('e6','m2','u6',NULL);
    INSERT INTO enrollments (id, course_id, student_id, section_id, status) VALUES ('e7','m1','u7',NULL,'dropped');
    INSERT INTO gradebook_columns (id, course_id, source_type, source_id, title, locked) VALUES
      ('uts','m1','manual',NULL,'UTS',true),('task','m1','assignment','t1','T1',false),
      ('liveB','m1','live_session','ls1','Live',false),('uts2','m2','manual',NULL,'UTS',false);
    INSERT INTO gradebook_entries (id, course_id, column_id, student_id, score) VALUES
      ('x1','m1','uts','u1',11),('x3','m1','uts','u3',33),('x4','m1','liveB','u4',44),('x7','m1','uts','u7',77),
      ('x5','m2','uts2','u5',55),('x6','m2','uts2','u6',66);
  `);
  await pg.exec(`INSERT INTO live_sessions (id, course_id, title, scheduled_date, status, section_id, start_time, join_window_label, elements, versions) VALUES ('ls1','m1','Live','2026-12-01','completed','B','08:00','','[]','[]');`);
  fs.writeFileSync(journalPath, full);
  await migratePglite(mig, { migrationsFolder: dir });

  const rows = (await pg.query<Json>(`
    SELECT e.id, e.score, c.section_id, c.origin_id, c.title, c.locked FROM gradebook_entries e
    JOIN gradebook_columns c ON c.id = e.column_id ORDER BY e.id`)).rows;
  assert.deepEqual(
    rows.map((r) => [r.id, r.score, r.section_id, r.title]),
    [
      ['x1', 11, 'A', 'UTS'], ['x3', 33, 'B', 'UTS'], ['x4', 44, 'B', 'Live'],
      ['x5', 55, 'S', 'UTS'], ['x6', 66, null, 'UTS'], ['x7', 77, null, 'UTS'],
    ]
  );
  assert.equal(rows[0].locked, true, 'settings are copied');
  const cols = (await pg.query<Json>(`SELECT section_id, title FROM gradebook_columns WHERE course_id='m1' ORDER BY section_id, title`)).rows;
  assert.deepEqual(cols.map((c) => `${c.section_id}:${c.title}`), ['A:T1', 'A:UTS', 'B:Live', 'B:T1', 'B:UTS', 'null:UTS']);
  const ready = (await pg.query<Json>(`SELECT id FROM course_sections WHERE gradebook_ready ORDER BY id`)).rows;
  assert.deepEqual(ready.map((r) => r.id), ['A', 'B', 'S']);
  await pg.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('classes filled by a bulk import get their books with every score on first use', async () => {
  await db.insert(schema.courses).values({ ...COURSE, id: 'cg-c2', code: 'CG2' } as any);
  await db.insert(schema.courseSections).values([
    { id: 'cg2-A', courseId: 'cg-c2', name: 'A', sortOrder: 1 },
    { id: 'cg2-B', courseId: 'cg-c2', name: 'B', sortOrder: 2 },
  ]);
  await db.insert(schema.enrollments).values([
    { id: 'cg2-e1', courseId: 'cg-c2', studentId: 'cg-a1', sectionId: 'cg2-A' },
    { id: 'cg2-e2', courseId: 'cg-c2', studentId: 'cg-b1', sectionId: 'cg2-B' },
  ]);
  await db.insert(schema.gradebookColumns).values({
    id: 'cg2-uts', courseId: 'cg-c2', sourceType: 'manual', title: 'UTS', componentCode: 'UTS', maxPoints: 100, sortOrder: 10,
  });
  await db.insert(schema.gradebookEntries).values([
    { id: 'cg2-n1', courseId: 'cg-c2', columnId: 'cg2-uts', studentId: 'cg-a1', score: 71 },
    { id: 'cg2-n2', courseId: 'cg-c2', columnId: 'cg2-uts', studentId: 'cg-b1', score: 62 },
  ]);

  const url = '/api/courses/cg-c2/gradebook/export?scope=detailed';
  const inA = await call('cg-lec', 'GET', `${url}&section=cg2-A`);
  assert.equal(inA.status, 200);
  assert.match(inA.data.text, /CGa1,Siswa a1,.*71/);
  assert.doesNotMatch(inA.data.text, /Siswa b1/);
  const inB = await call('cg-lec', 'GET', `${url}&section=cg2-B`);
  assert.match(inB.data.text, /CGb1,Siswa b1,.*62/);
  assert.equal((await call('cg-lec', 'GET', url)).status, 400, 'no class named');
});
