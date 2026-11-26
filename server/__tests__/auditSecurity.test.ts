import test from 'node:test';
import assert from 'node:assert/strict';

test('POST /api/audit rejects students, server-managed categories, and spoofed targetId', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { createSession }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const now = new Date();

  await db.insert(schema.users).values([
    { id: 'aud-adm', role: 'admin', name: 'Audit Admin', email: 'aud-adm@example.test', initials: 'AA' },
    { id: 'aud-lec', role: 'dosen', name: 'Audit Lec', email: 'aud-lec@example.test', initials: 'AL' },
    { id: 'aud-stu', role: 'mahasiswa', name: 'Audit Stu', email: 'aud-stu@example.test', nim: '33333333', initials: 'AS' },
  ]);

  await db.insert(schema.courses).values({
    id: 'aud-course',
    lecturerId: 'aud-lec',
    code: 'AUD-101',
    title: 'Audit Course',
    instructor: 'Audit Lec',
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
  });

  await db.insert(schema.assignments).values({
    id: 'aud-asg',
    courseId: 'aud-course',
    title: 'Assignment 1',
    category: 'Assignments',
    dueDate: '2026-12-01',
    dueTime: '23:59',
    points: 100,
    publicToken: 'aud-pub-tok-1',
    published: true,
    brief: '',
    instructions: [],
    rubric: [],
    attachments: [],
    commonErrors: [],
    elements: [],
    versions: [],
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.submissions).values({
    id: 'aud-sub-1',
    assignmentId: 'aud-asg',
    courseId: 'aud-course',
    studentId: 'aud-stu',
    status: 'submitted',
    submittedAt: now.toISOString(),
    revisions: [],
    annotations: [],
    createdAt: now,
    updatedAt: now,
  });

  const admSession = await createSession('aud-adm');
  const lecSession = await createSession('aud-lec');
  const stuSession = await createSession('aud-stu');
  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const call = (token: string, path: string, init: RequestInit = {}) =>
    fetch(`${base}${path}`, {
      ...init,
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init.headers ?? {}),
      },
    });

  try {
    const stuForge = await call(stuSession.token, '/api/audit', {
      method: 'POST',
      body: JSON.stringify({
        category: 'grades',
        action: 'Fake Grade Override',
        target: 'Assignment 1',
        targetId: 'aud-sub-1',
        details: 'Forged 100',
      }),
    });
    assert.equal(stuForge.status, 403);

    const lecPostAudit = await call(lecSession.token, '/api/audit', {
      method: 'POST',
      body: JSON.stringify({
        category: 'support',
        action: 'Lecturer Forged Audit',
        target: 'Ticket',
        details: 'Lecturers cannot POST /api/audit anymore',
      }),
    });
    assert.equal(lecPostAudit.status, 403);

    const admGrades = await call(admSession.token, '/api/audit', {
      method: 'POST',
      body: JSON.stringify({
        category: 'grades',
        action: 'Manual Grade',
        target: 'Assignment 1',
        targetId: 'aud-sub-1',
        details: 'Attempted grade audit',
      }),
    });
    assert.equal(admGrades.status, 403);

    const admAi = await call(admSession.token, '/api/audit', {
      method: 'POST',
      body: JSON.stringify({
        category: 'ai',
        action: 'AI Action',
        target: 'Assignment 1',
        targetId: 'aud-sub-1',
        details: 'Attempted AI audit',
      }),
    });
    assert.equal(admAi.status, 403);

    const admSupportSpoof = await call(admSession.token, '/api/audit', {
      method: 'POST',
      body: JSON.stringify({
        category: 'support',
        action: 'Support Note',
        target: 'Ticket',
        targetId: 'aud-sub-1',
        details: 'Should strip targetId',
      }),
    });
    assert.equal(admSupportSpoof.status, 200);
    const supportBody = (await admSupportSpoof.json()) as { entry: { targetId: string | null } };
    assert.equal(supportBody.entry.targetId, null);

    const historyRes = await call(lecSession.token, '/api/submissions/aud-sub-1/grade-history');
    assert.equal(historyRes.status, 200);
    const historyBody = (await historyRes.json()) as { history: unknown[] };
    assert.equal(historyBody.history.length, 0);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
