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
const NOW = new Date();

function req(who: string | null, method: string, urlPath: string, body?: unknown) {
  return fetch(`${base}${urlPath}`, {
    method,
    headers: {
      'X-Requested-With': 'LarasApp',
      ...(who ? { Authorization: `Bearer ${tokens[who]}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

async function json(res: Response): Promise<Json> {
  return (await res.json()) as Json;
}

function courseValues(id: string, lecturerId: string) {
  return {
    id,
    lecturerId,
    code: id.toUpperCase(),
    title: `Course ${id}`,
    instructor: 'Lecturer',
    semester: 'Test',
    coverImage: '',
    scheduleLabel: '',
    nextClassLabel: '',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] },
  };
}

function assignmentValues(id: string, courseId: string) {
  return {
    id,
    courseId,
    title: `Assignment ${id}`,
    category: 'Assignments',
    dueDate: '2030-01-01',
    dueTime: '23:59',
    points: 100,
    allowedAttempts: 2,
    publicToken: `pub-${id}`,
    published: true,
    brief: 'Explain the topic.',
    instructions: [],
    rubric: [{ id: 'rc1', title: 'Concept', maxPoints: 100, levels: [] }],
    attachments: [],
    commonErrors: [],
    elements: [],
    versions: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function submissionValues(id: string, assignmentId: string, studentId: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    assignmentId,
    courseId: 'bps-c1',
    studentId,
    status: 'submitted',
    submittedAt: '2026-11-01T10:00:00.000Z',
    submissionMode: 'typed',
    textResponse: `Answer text from ${studentId}`,
    revisions: [{ id: 'rev1' }],
    annotations: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
  };
}

const HIGH_DRAFT = {
  generatedAt: '2026-11-02T10:00:00.000Z',
  generatedForRevision: 1,
  suggestedScore: 80,
  summaryFeedback: 'Solid answer.',
  strengths: [],
  improvements: [],
  annotations: [],
  approved: false,
  missedErrors: [],
  source: 'batch_ai',
  reviewStatus: 'pending',
  confidenceLevel: 'high',
  confidenceScore: 0.95,
  flags: [],
  rubricSuggestions: [],
};

let secA = '';
let secB = '';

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
    { id: 'bps-lec', role: 'dosen', name: 'Dr Owner', email: 'bps-lec@example.test', initials: 'DO' },
    { id: 'bps-lec2', role: 'dosen', name: 'Dr Other', email: 'bps-lec2@example.test', initials: 'DX' },
    { id: 'bps-admin', role: 'admin', name: 'Admin', email: 'bps-admin@example.test', initials: 'AD' },
    ...[1, 2, 3, 4].map((n) => ({
      id: `bps-stu-${n}`,
      role: 'mahasiswa' as const,
      name: `Siswa ${n}`,
      email: `bps-s${n}@example.test`,
      nim: `BP000${n}`,
      initials: `S${n}`,
    })),
  ]);
  await db.insert(schema.courses).values([courseValues('bps-c1', 'bps-lec'), courseValues('bps-c2', 'bps-lec2')]);
  await db.insert(schema.enrollments).values(
    [1, 2, 3, 4].map((n) => ({ id: `bps-enr-${n}`, courseId: 'bps-c1', studentId: `bps-stu-${n}` }))
  );
  await db.insert(schema.courseSections).values([
    { id: 'bps-sec-a', courseId: 'bps-c1', name: 'A', sortOrder: 0 },
    { id: 'bps-sec-b', courseId: 'bps-c1', name: 'B', sortOrder: 1 },
    { id: 'bps-sec-other', courseId: 'bps-c2', name: 'A', sortOrder: 0 },
  ]);
  secA = 'bps-sec-a';
  secB = 'bps-sec-b';
  // stu 1,2 -> A ; stu 3 -> B ; stu 4 unassigned
  for (const [stu, sec] of [['bps-stu-1', secA], ['bps-stu-2', secA], ['bps-stu-3', secB]] as const) {
    await db
      .update(schema.enrollments)
      .set({ sectionId: sec })
      .where(and(eq(schema.enrollments.courseId, 'bps-c1'), eq(schema.enrollments.studentId, stu)));
  }

  await db.insert(schema.assignments).values([
    assignmentValues('bps-asg-preview', 'bps-c1'),
    assignmentValues('bps-asg-accept', 'bps-c1'),
  ]);
  await db.insert(schema.submissions).values([
    ...[1, 2, 3, 4].map((n) => submissionValues(`bps-sub-p${n}`, 'bps-asg-preview', `bps-stu-${n}`)),
    ...[1, 2, 3, 4].map((n) =>
      submissionValues(`bps-sub-a${n}`, 'bps-asg-accept', `bps-stu-${n}`, { aiDraft: HIGH_DRAFT })
    ),
  ]);

  for (const id of ['bps-lec', 'bps-lec2', 'bps-admin', 'bps-stu-1']) {
    tokens[id] = (await createSession(id)).token;
  }

  server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  base = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  await closeDatabase();
});

const previewUrl = '/api/courses/bps-c1/assignments/bps-asg-preview/batch-pregrade/preview';

test('preview without a class covers the whole assignment', async () => {
  for (const body of [undefined, {}, { sectionId: null }, { sectionId: 'all' }]) {
    const res = await req('bps-lec', 'POST', previewUrl, body ?? {});
    assert.equal(res.status, 200);
    const data = await json(res);
    assert.equal(data.eligibleCount, 4);
    assert.equal(data.sectionId, undefined);
  }
});

test('preview with a class counts and prices only that class', async () => {
  const whole = await json(await req('bps-lec', 'POST', previewUrl, {}));
  const a = await json(await req('bps-lec', 'POST', previewUrl, { sectionId: secA }));
  const b = await json(await req('bps-lec', 'POST', previewUrl, { sectionId: secB }));
  const none = await json(await req('bps-lec', 'POST', previewUrl, { sectionId: 'unassigned' }));
  assert.equal(a.eligibleCount, 2);
  assert.equal(a.sectionId, secA);
  assert.equal(a.sectionName, 'A');
  assert.equal(b.eligibleCount, 1);
  assert.equal(b.sectionName, 'B');
  assert.equal(none.eligibleCount, 1);
  assert.equal(none.sectionId, 'unassigned');
  assert.equal(none.sectionName, null);
  assert.ok(a.estimatedInputTokens < whole.estimatedInputTokens, 'class A estimate is smaller than the whole assignment');
  assert.ok(a.estimatedInputTokens > b.estimatedInputTokens, 'two submissions cost more than one');
  assert.ok(a.estimatedCostUsd <= whole.estimatedCostUsd);
});

test('a class of another course or a bad value is rejected', async () => {
  const other = await req('bps-lec', 'POST', previewUrl, { sectionId: 'bps-sec-other' });
  assert.equal(other.status, 400);
  const missing = await req('bps-lec', 'POST', previewUrl, { sectionId: 'nope' });
  assert.equal(missing.status, 400);
  const bad = await req('bps-lec', 'POST', previewUrl, { sectionId: 42 });
  assert.equal(bad.status, 400);
  const start = await req('bps-lec', 'POST', '/api/courses/bps-c1/assignments/bps-asg-preview/batch-pregrade', {
    sectionId: 'bps-sec-other',
  });
  assert.equal(start.status, 400);
  const accept = await req(
    'bps-lec',
    'POST',
    '/api/courses/bps-c1/assignments/bps-asg-accept/ai-suggestions/accept-high-confidence',
    { sectionId: 'bps-sec-other' }
  );
  assert.equal(accept.status, 400);
});

test('authorization is unchanged for class-scoped calls', async () => {
  const body = { sectionId: secA };
  assert.equal((await req(null, 'POST', previewUrl, body)).status, 401);
  assert.equal((await req('bps-stu-1', 'POST', previewUrl, body)).status, 403);
  assert.equal((await req('bps-lec2', 'POST', previewUrl, body)).status, 403);
  assert.equal((await req('bps-admin', 'POST', previewUrl, body)).status, 200);
});

test('accept high-confidence with a class grades only that class', async () => {
  const url = '/api/courses/bps-c1/assignments/bps-asg-accept/ai-suggestions/accept-high-confidence';
  const res = await req('bps-lec', 'POST', url, { sectionId: secA });
  assert.equal(res.status, 200);
  const data = await json(res);
  assert.equal(data.acceptedCount, 2);
  const rows = await db
    .select()
    .from(schema.submissions)
    .where(eq(schema.submissions.assignmentId, 'bps-asg-accept'));
  const byStudent = new Map(rows.map((r) => [r.studentId, r]));
  assert.equal(byStudent.get('bps-stu-1')?.status, 'graded');
  assert.equal(byStudent.get('bps-stu-2')?.status, 'graded');
  assert.equal(byStudent.get('bps-stu-3')?.status, 'submitted', 'class B untouched');
  assert.equal(byStudent.get('bps-stu-4')?.status, 'submitted', 'unassigned untouched');
  assert.equal(byStudent.get('bps-stu-1')?.released, false);
});

test('accept high-confidence for unassigned then without a class covers the rest', async () => {
  const url = '/api/courses/bps-c1/assignments/bps-asg-accept/ai-suggestions/accept-high-confidence';
  const un = await json(await req('bps-lec', 'POST', url, { sectionId: 'unassigned' }));
  assert.equal(un.acceptedCount, 1);
  const rest = await json(await req('bps-lec', 'POST', url, {}));
  assert.equal(rest.acceptedCount, 1, 'whole-assignment call still reaches the remaining class B student');
});

test('gradebook CSV export follows the class view and adds a Class column for All', async () => {
  const url = '/api/courses/bps-c1/gradebook/export?scope=summary';
  const all = await req('bps-lec', 'GET', url);
  assert.equal(all.status, 200);
  const bytes = new Uint8Array(await all.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM is kept');
  const allText = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes).slice(1);
  assert.ok(allText.startsWith('NIM,Nama Mahasiswa,Class,'));
  const allLines = allText.split('\r\n');
  assert.equal(allLines.length, 5, 'header plus four students');
  assert.ok(allLines.some((l) => l.startsWith('BP0001,Siswa 1,A,')));
  assert.ok(allLines.some((l) => l.startsWith('BP0004,Siswa 4,,')), 'unassigned has an empty class');

  const a = await (await req('bps-lec', 'GET', `${url}&section=${secA}`)).text();
  const aLines = a.split('\r\n');
  assert.equal(aLines.length, 3, 'header plus the two class A students');
  assert.ok(!aLines[0].includes('Class'));
  assert.ok(aLines.every((l, i) => i === 0 || l.startsWith('BP0001,') || l.startsWith('BP0002,')));

  const un = (await (await req('bps-lec', 'GET', `${url}&section=unassigned`)).text()).split('\r\n');
  assert.equal(un.length, 2);
  assert.ok(un[1].startsWith('BP0004,'));

  assert.equal((await req('bps-lec', 'GET', `${url}&section=bps-sec-other`)).status, 400);
  assert.equal((await req('bps-lec2', 'GET', `${url}&section=${secA}`)).status, 403);
  assert.equal((await req('bps-stu-1', 'GET', url)).status, 403);
});
