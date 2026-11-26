import test from 'node:test';
import assert from 'node:assert/strict';

test('PATCH /api/agent-tasks/:taskId and /api/recommendations/:recId enforce ownership before updating', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { createSession }, coursesRepo] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('../repositories/coursesRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const now = new Date();

  await db.insert(schema.users).values([
    { id: 'auth1-lec-a', role: 'dosen', name: 'Lecturer A', email: 'auth1-a@example.test', initials: 'LA' },
    { id: 'auth1-lec-b', role: 'dosen', name: 'Lecturer B', email: 'auth1-b@example.test', initials: 'LB' },
  ]);

  await db.insert(schema.courses).values({
    id: 'auth1-course-a',
    lecturerId: 'auth1-lec-a',
    code: 'SEC-101',
    title: 'Security Course',
    instructor: 'Lecturer A',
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

  await db.insert(schema.aiRecommendations).values({
    id: 'auth1-rec-a',
    courseId: 'auth1-course-a',
    kind: 'student_support',
    title: 'Rec A',
    detail: 'Detail A',
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.agentTasks).values({
    id: 'auth1-task-a',
    courseId: 'auth1-course-a',
    title: 'Task A',
    status: 'awaiting_approval',
    progressPct: 100,
    summary: 'Summary A',
    createdAtLabel: 'Just now',
    createdAt: now,
    updatedAt: now,
  });

  const sessionA = await createSession('auth1-lec-a');
  const sessionB = await createSession('auth1-lec-b');
  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const call = (token: string, path: string, body: unknown) =>
    fetch(`${base}${path}`, {
      method: 'PATCH',
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  try {
    const recDenied = await call(sessionB.token, '/api/recommendations/auth1-rec-a', { status: 'approved' });
    assert.equal(recDenied.status, 403);
    const recAfterDeny = await coursesRepo.findRecommendationById('auth1-rec-a');
    assert.equal(recAfterDeny?.status, 'pending');

    const taskDenied = await call(sessionB.token, '/api/agent-tasks/auth1-task-a', { status: 'approved' });
    assert.equal(taskDenied.status, 403);
    const taskAfterDeny = await coursesRepo.findAgentTaskById('auth1-task-a');
    assert.equal(taskAfterDeny?.status, 'awaiting_approval');

    const taskBadStatus = await call(sessionA.token, '/api/agent-tasks/auth1-task-a', { status: 'bogus' });
    assert.equal(taskBadStatus.status, 400);

    const recAllowed = await call(sessionA.token, '/api/recommendations/auth1-rec-a', { status: 'approved' });
    assert.equal(recAllowed.status, 200);
    const recAfterAllow = await coursesRepo.findRecommendationById('auth1-rec-a');
    assert.equal(recAfterAllow?.status, 'approved');

    const taskAllowed = await call(sessionA.token, '/api/agent-tasks/auth1-task-a', { status: 'approved' });
    assert.equal(taskAllowed.status, 200);
    const taskAfterAllow = await coursesRepo.findAgentTaskById('auth1-task-a');
    assert.equal(taskAfterAllow?.status, 'approved');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
