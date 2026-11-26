import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';

test('Q&A reply verify scopes by (id, postId) and GET /api/roster/users scopes to caller courses', async () => {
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
    { id: 'qr-admin', role: 'admin', name: 'QR Admin', email: 'qr-admin@example.test', initials: 'AD' },
    { id: 'qr-lec-a', role: 'dosen', name: 'QR Lec A', email: 'qr-la@example.test', initials: 'LA' },
    { id: 'qr-lec-b', role: 'dosen', name: 'QR Lec B', email: 'qr-lb@example.test', initials: 'LB' },
    { id: 'qr-stu-a', role: 'mahasiswa', name: 'QR Stu A', email: 'qr-sa@example.test', nim: '44444441', initials: 'SA' },
    { id: 'qr-stu-b', role: 'mahasiswa', name: 'QR Stu B', email: 'qr-sb@example.test', nim: '44444442', initials: 'SB' },
  ]);

  const limits = { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] };
  await db.insert(schema.courses).values([
    {
      id: 'qr-course-a',
      lecturerId: 'qr-lec-a',
      code: 'QR-A',
      title: 'Course A',
      instructor: 'QR Lec A',
      semester: 'Test',
      coverImage: '',
      scheduleLabel: '',
      nextClassLabel: '',
      meeting: {},
      weights: [],
      cplOutcomes: [],
      cpmkOutcomes: [],
      sections: [],
      studentAILimits: limits,
    },
    {
      id: 'qr-course-b',
      lecturerId: 'qr-lec-b',
      code: 'QR-B',
      title: 'Course B',
      instructor: 'QR Lec B',
      semester: 'Test',
      coverImage: '',
      scheduleLabel: '',
      nextClassLabel: '',
      meeting: {},
      weights: [],
      cplOutcomes: [],
      cpmkOutcomes: [],
      sections: [],
      studentAILimits: limits,
    },
  ]);

  await db.insert(schema.enrollments).values([
    { id: 'qr-enr-a', courseId: 'qr-course-a', studentId: 'qr-stu-a', status: 'active' },
    { id: 'qr-enr-b', courseId: 'qr-course-b', studentId: 'qr-stu-b', status: 'active' },
  ]);

  await db.insert(schema.qaPosts).values([
    {
      id: 'qr-post-a',
      courseId: 'qr-course-a',
      authorId: 'qr-stu-a',
      authorName: 'QR Stu A',
      title: 'Post A',
      body: 'Question A',
      postedAt: 'Just now',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'qr-post-b',
      courseId: 'qr-course-b',
      authorId: 'qr-stu-b',
      authorName: 'QR Stu B',
      title: 'Post B',
      body: 'Question B',
      postedAt: 'Just now',
      createdAt: now,
      updatedAt: now,
    },
  ]);

  await db.insert(schema.qaReplies).values([
    {
      id: 'qr-reply-a',
      postId: 'qr-post-a',
      authorId: 'qr-stu-a',
      authorName: 'QR Stu A',
      authorRole: 'mahasiswa',
      body: 'Reply A',
      postedAt: 'Just now',
      verifiedByInstructor: false,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'qr-reply-b',
      postId: 'qr-post-b',
      authorId: 'qr-stu-b',
      authorName: 'QR Stu B',
      authorRole: 'mahasiswa',
      body: 'Reply B',
      postedAt: 'Just now',
      verifiedByInstructor: false,
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const adminSession = await createSession('qr-admin');
  const lecASession = await createSession('qr-lec-a');
  const lecBSession = await createSession('qr-lec-b');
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
    // Cross-post reply verify must return 404 and leave reply-b untouched
    const crossVerify = await call(lecASession.token, '/api/qa/qr-post-a/replies/qr-reply-b/verify', {
      method: 'POST',
      body: '{}',
    });
    assert.equal(crossVerify.status, 404);
    const [replyBAfter] = await db.select().from(schema.qaReplies).where(eq(schema.qaReplies.id, 'qr-reply-b'));
    assert.equal(replyBAfter?.verifiedByInstructor, false);

    // Same-post verify succeeds
    const validVerify = await call(lecASession.token, '/api/qa/qr-post-a/replies/qr-reply-a/verify', {
      method: 'POST',
      body: '{}',
    });
    assert.equal(validVerify.status, 200);
    const verifyBody = (await validVerify.json()) as { verifiedByInstructor: boolean };
    assert.equal(verifyBody.verifiedByInstructor, true);

    // GET /api/roster/users moved to Admin; lecturers receive 403
    assert.equal((await call(lecASession.token, '/api/roster/users')).status, 403);
    const adminRosterRes = await call(adminSession.token, '/api/roster/users');
    assert.equal(adminRosterRes.status, 200);
    const rosterBody = (await adminRosterRes.json()) as {
      students: { id: string }[];
      lecturers: { id: string }[];
    };
    assert.deepEqual(rosterBody.students.map((s) => s.id).sort(), ['qr-stu-a', 'qr-stu-b']);
    assert.deepEqual(rosterBody.lecturers.map((l) => l.id).sort(), ['qr-lec-a', 'qr-lec-b']);

    // Lecturers read course-scoped student roster via GET /api/courses/:courseId/students
    const courseStudentsRes = await call(lecASession.token, '/api/courses/qr-course-a/students');
    assert.equal(courseStudentsRes.status, 200);
    const courseStudentsBody = (await courseStudentsRes.json()) as { students: { id: string }[] };
    assert.deepEqual(courseStudentsBody.students.map((s) => s.id), ['qr-stu-a']);
    assert.equal((await call(lecBSession.token, '/api/courses/qr-course-a/students')).status, 403);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
