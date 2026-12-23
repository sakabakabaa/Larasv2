import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';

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

async function call(who: string | null, method: string, urlPath: string, body?: unknown) {
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers: {
      'X-Requested-With': 'LarasApp',
      ...(who ? { Authorization: `Bearer ${tokens[who]}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as Json };
}

const course = (id: string) => ({
  id,
  code: id.toUpperCase(),
  lecturerId: 'tc-lec',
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
  assessmentComponents: [{ code: 'TGS', title: 'Tugas', weight: 100, kind: 'component' }],
  studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] },
});
const STUDENTS = ['a1', 'b1', 'none'];
const QUESTION = { id: 'q1', type: 'writing', title: 'Text', points: 100 };

/** Creates a published task and returns it. */
async function newTask(title: string, sectionId: string | null): Promise<Json> {
  const res = await call('lec', 'POST', '/api/courses/tc-c1/assignments', {
    title,
    category: 'Assignments',
    dueDate: '2026-12-01',
    points: 100,
    published: true,
    brief: '',
    sectionId,
    elements: [QUESTION],
  });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  return res.data.assignment;
}
const setClass = (task: Json, sectionId: unknown) =>
  call('lec', 'PATCH', `/api/assignments/${task.id}/elements`, { elements: [QUESTION], meta: { sectionId } });
const submit = (who: string, task: Json, extra: Json = {}) =>
  call(who, 'POST', `/api/assignments/${task.id}/submit`, { mode: 'typed', elementAnswers: { q1: 'Hallo Welt' }, ...extra });
const taskIds = async (who: string) =>
  (await call(who, 'GET', '/api/workspace')).data.assignments.map((a: Json) => a.id) as string[];
const moveTo = (who: string, sectionId: string | null) =>
  call('lec', 'PUT', '/api/courses/tc-c1/students/section', { studentIds: [`tc-${who}`], sectionId });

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
    ...['lec', 'lec2'].map((n) => ({ id: `tc-${n}`, role: 'dosen' as const, name: n, email: `tc-${n}@example.test`, initials: n })),
    ...STUDENTS.map((n) => ({
      id: `tc-${n}`, role: 'mahasiswa' as const, name: `Siswa ${n}`, email: `tc-${n}@example.test`, nim: `TC${n}`, initials: n,
    })),
  ]);
  await db.insert(schema.courses).values([course('tc-c1'), course('tc-c2')] as any);
  await db.insert(schema.courseSections).values([
    { id: 'tc-A', courseId: 'tc-c1', name: 'A', sortOrder: 1, gradebookReady: true },
    { id: 'tc-B', courseId: 'tc-c1', name: 'B', sortOrder: 2, gradebookReady: true },
    { id: 'tc-E', courseId: 'tc-c1', name: 'E', sortOrder: 3 },
    { id: 'tc-X', courseId: 'tc-c2', name: 'X', sortOrder: 1 },
  ]);
  await db.insert(schema.enrollments).values(
    STUDENTS.map((n) => ({
      id: `tc-enr-${n}`,
      courseId: 'tc-c1',
      studentId: `tc-${n}`,
      sectionId: n === 'a1' ? 'tc-A' : n === 'b1' ? 'tc-B' : null,
    }))
  );
  for (const n of ['lec', 'lec2', ...STUDENTS]) tokens[n] = (await createSession(`tc-${n}`)).token;
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeDatabase();
});

test('a task for one class is only there for that class', async () => {
  const both = await newTask('Both', null);
  const onlyB = await newTask('Only B', 'tc-B');
  assert.equal(onlyB.sectionId, 'tc-B');

  assert.deepEqual((await taskIds('b1')).sort(), [both.id, onlyB.id].sort());
  assert.deepEqual(await taskIds('a1'), [both.id]);
  assert.deepEqual(await taskIds('none'), [both.id]);
  assert.ok((await taskIds('lec')).includes(onlyB.id));

  for (const who of ['a1', 'none']) {
    assert.equal((await submit(who, onlyB)).status, 404);
    const draft = await call(who, 'PUT', `/api/assignments/${onlyB.id}/draft`, { elementAnswers: { q1: 'x' } });
    assert.equal(draft.status, 404);
  }
  assert.equal((await submit('b1', onlyB)).status, 200);
  assert.equal((await submit('a1', both)).status, 200);
});

test('the link of a class task needs a sign-in from that class or its lecturer', async () => {
  const onlyB = await newTask('Link B', 'tc-B');
  const open = await newTask('Link both', null);
  const link = (t: Json) => `/api/public/assignments/${t.publicToken}`;

  const guest = await call(null, 'GET', link(onlyB));
  assert.equal(guest.status, 403);
  assert.equal(guest.data.code, 'task_sign_in_required');
  assert.equal(guest.data.assignment, undefined);
  for (const who of ['a1', 'none', 'lec2']) assert.equal((await call(who, 'GET', link(onlyB))).status, 404, who);
  for (const who of ['b1', 'lec']) assert.equal((await call(who, 'GET', link(onlyB))).status, 200, who);
  assert.equal((await call(null, 'GET', link(open))).status, 200);
});

test('the lecturer only sees, reminds and hands in for students of the class', async () => {
  const onlyB = await newTask('Roster B', 'tc-B');
  const roster = await call('lec', 'GET', `/api/assignments/${onlyB.id}/participants`);
  assert.deepEqual(roster.data.participants.map((p: Json) => p.student.id), ['tc-b1']);
  assert.equal((await call('lec', 'POST', `/api/assignments/${onlyB.id}/remind`, { studentId: 'tc-a1' })).status, 403);
  assert.equal((await call('lec', 'POST', `/api/assignments/${onlyB.id}/remind`, { studentId: 'tc-b1' })).status, 200);
  const paper = { mode: 'paper_scan', textResponse: 'Text' };
  assert.equal((await submit('lec', onlyB, { ...paper, onBehalfOfStudentId: 'tc-a1' })).status, 403);
  assert.equal((await submit('lec', onlyB, { ...paper, onBehalfOfStudentId: 'tc-b1' })).status, 200);
});

test('a reminder reaches only the reminded student, and only for a task they can see', async () => {
  const task = await newTask('Remind me', null);
  assert.equal((await call('lec', 'POST', `/api/assignments/${task.id}/remind`, { studentId: 'tc-b1' })).status, 200);
  const reminders = async (who: string) =>
    ((await call(who, 'GET', '/api/workspace')).data.taskReminders ?? []).filter((r: Json) => r.assignmentId === task.id);

  const own = await reminders('b1');
  assert.equal(own.length, 1);
  assert.deepEqual(Object.keys(own[0]).sort(), ['assignmentId', 'remindedAt']);
  assert.ok(Date.parse(own[0].remindedAt) > 0);
  assert.deepEqual(await reminders('a1'), []);
  assert.deepEqual(await reminders('lec'), []);

  assert.equal((await setClass(task, 'tc-A')).status, 200);
  assert.deepEqual(await reminders('b1'), [], 'the task moved to another class');
});

test('the class can change until someone who would lose the task has work on it', async () => {
  const task = await newTask('Change me', null);
  assert.equal((await setClass(task, 'tc-X')).status, 400, 'class of another course');
  assert.equal((await setClass(task, 'tc-A')).status, 200);
  assert.ok(!(await taskIds('b1')).includes(task.id));
  assert.equal((await setClass(task, null)).data.assignment.sectionId, null);

  // A saved draft counts as work.
  assert.equal(
    (await call('b1', 'PUT', `/api/assignments/${task.id}/draft`, { elementAnswers: { q1: 'x' } })).status,
    200
  );
  const refused = await setClass(task, 'tc-A');
  assert.equal(refused.status, 409);
  assert.equal(refused.data.code, 'task_class_in_use');
  assert.equal(refused.data.studentCount, 1);
  assert.ok((await taskIds('b1')).includes(task.id), 'nothing changed');
  assert.equal((await setClass(task, 'tc-B')).status, 200, 'their own class is fine');

  // Saving other settings leaves the class alone.
  const saved = await call('lec', 'PATCH', `/api/assignments/${task.id}/elements`, {
    elements: [QUESTION],
    meta: { title: 'Renamed' },
  });
  assert.equal(saved.data.assignment.sectionId, 'tc-B');
});

test('a score without a submission also keeps the task from being taken away', async () => {
  const task = await newTask('Scored', null);
  await db.insert(schema.gradebookColumns).values({
    id: 'tc-col', courseId: 'tc-c1', sectionId: 'tc-A', sourceType: 'assignment', sourceId: task.id, title: 'Scored', kind: 'assignment', maxPoints: 100, sortOrder: 1,
  } as any);
  await db.insert(schema.gradebookEntries).values({
    id: 'tc-ent', courseId: 'tc-c1', columnId: 'tc-col', studentId: 'tc-a1', score: 70, status: 'normal',
  } as any);
  assert.equal((await setClass(task, 'tc-B')).status, 409);
  assert.equal((await setClass(task, 'tc-A')).status, 200);
});

test('after a class change the score stays with the class task, and follows once it is for everyone', async () => {
  const [task] = await db.select().from(schema.assignments).where(eq(schema.assignments.title, 'Scored'));
  assert.equal((await moveTo('a1', 'tc-B')).status, 200);
  const columnOf = async () => {
    const [row] = await db
      .select({ sectionId: schema.gradebookColumns.sectionId, score: schema.gradebookEntries.score })
      .from(schema.gradebookEntries)
      .innerJoin(schema.gradebookColumns, eq(schema.gradebookColumns.id, schema.gradebookEntries.columnId))
      .where(and(eq(schema.gradebookEntries.studentId, 'tc-a1'), eq(schema.gradebookColumns.sourceId, task.id)));
    return row;
  };
  assert.deepEqual(await columnOf(), { sectionId: 'tc-A', score: 70 });
  assert.ok(!(await taskIds('a1')).includes(task.id));

  assert.equal((await setClass(task, null)).status, 200);
  assert.deepEqual(await columnOf(), { sectionId: 'tc-B', score: 70 });
  assert.equal((await moveTo('a1', 'tc-A')).status, 200);
});

test('a marked paper scan opens for the student only while the score is shared', async () => {
  const task = await newTask('Scan', null);
  const sent = await submit('lec', task, {
    mode: 'paper_scan',
    textResponse: 'Text',
    elementAnswers: undefined,
    attachmentName: 'scan.pdf',
    attachmentMimeType: 'application/pdf',
    attachmentContentBase64: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64'),
    onBehalfOfStudentId: 'tc-b1',
  });
  assert.equal(sent.status, 200, JSON.stringify(sent.data));
  const id = sent.data.submission.id as string;
  const links = ['attachment-content', 'attachment-content?version=1', 'attachment-download', 'attachment-download?version=1'];
  const statuses = async (who: string) => {
    const out: number[] = [];
    for (const link of links) out.push((await call(who, 'GET', `/api/submissions/${id}/${link}`)).status);
    return out;
  };
  const own = async () =>
    (await call('b1', 'GET', '/api/workspace')).data.submissions.find((s: Json) => s.id === id) as Json;

  assert.deepEqual(await statuses('lec'), [200, 200, 200, 200]);
  assert.deepEqual(await statuses('b1'), [403, 403, 403, 403]);
  assert.equal((await own()).attachmentName, undefined);
  assert.equal((await own()).revisions[0].attachmentName, undefined);
  assert.equal((await own()).textResponse, 'Text');

  const release = (released: boolean) =>
    db.update(schema.submissions).set({ released, status: 'graded', score: 90 }).where(eq(schema.submissions.id, id));
  await release(true);
  assert.deepEqual(await statuses('b1'), [200, 200, 200, 200]);
  assert.equal((await own()).attachmentName, 'scan.pdf');
  assert.deepEqual(await statuses('a1'), [403, 403, 403, 403], 'a classmate never can');
  await release(false);
  assert.deepEqual(await statuses('b1'), [403, 403, 403, 403]);
});

test('an empty class with its own task cannot be removed, but the course can', async () => {
  await newTask('Only E', 'tc-E');
  const res = await call('lec', 'DELETE', '/api/courses/tc-c1/sections/tc-E');
  assert.equal(res.status, 409);
  assert.equal(res.data.code, 'section_in_use');
  await db.delete(schema.courses).where(eq(schema.courses.id, 'tc-c1'));
  assert.equal((await db.select().from(schema.assignments)).length, 0);
});
