import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createTestAdminSession, createTestUserWithSession } from './helpers/adminTestHelper.ts';

test('P1.3 route re-scoping, explicit 3-role isolation, and course-scoped lecturer endpoints', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'p13-auth-scoping-hash-key';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'p13-auth-scoping-ai-secret';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const now = new Date();

  const admin = await createTestAdminSession('p13-admin', 'p13-admin@example.test');
  const lecA = await createTestUserWithSession({
    id: 'p13-lec-a',
    role: 'dosen',
    name: 'Lecturer Alpha',
    email: 'p13-lec-a@example.test',
  });
  const lecB = await createTestUserWithSession({
    id: 'p13-lec-b',
    role: 'dosen',
    name: 'Lecturer Beta',
    email: 'p13-lec-b@example.test',
  });
  const stuA = await createTestUserWithSession({
    id: 'p13-stu-a',
    role: 'mahasiswa',
    name: 'Student Alpha',
    email: 'p13-stu-a@example.test',
    nim: '88000001',
    mustChangePassword: false,
  });
  const stuB = await createTestUserWithSession({
    id: 'p13-stu-b',
    role: 'mahasiswa',
    name: 'Student Beta',
    email: 'p13-stu-b@example.test',
    nim: '88000002',
    mustChangePassword: false,
  });
  const stuTarget = await createTestUserWithSession({
    id: 'p13-stu-target',
    role: 'mahasiswa',
    name: 'Student Target',
    email: 'p13-stu-target@example.test',
    nim: '88000003',
    mustChangePassword: true,
  });

  const limits = { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] };
  await db.insert(schema.courses).values([
    {
      id: 'p13-course-a',
      lecturerId: lecA.id,
      code: 'P13-A',
      title: 'Course A',
      instructor: 'Lecturer Alpha',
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
      id: 'p13-course-b',
      lecturerId: lecB.id,
      code: 'P13-B',
      title: 'Course B',
      instructor: 'Lecturer Beta',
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
    { id: 'p13-enr-a', courseId: 'p13-course-a', studentId: stuA.id, status: 'active' },
    { id: 'p13-enr-b', courseId: 'p13-course-b', studentId: stuB.id, status: 'active' },
  ]);

  await db.insert(schema.assignments).values({
    id: 'p13-asg-a',
    courseId: 'p13-course-a',
    title: 'Assignment A',
    category: 'Assignments',
    dueDate: '2026-12-01',
    dueTime: '23:59',
    points: 100,
    publicToken: 'p13-pub-a',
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
    id: 'p13-sub-a',
    assignmentId: 'p13-asg-a',
    courseId: 'p13-course-a',
    studentId: stuA.id,
    status: 'submitted',
    textResponse: 'Student A response',
    submittedAt: now.toISOString(),
    released: true,
    score: 91,
    revisions: [],
    annotations: [],
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.liveSessions).values({
    id: 'p13-live-a',
    courseId: 'p13-course-a',
    title: 'Live A',
    scheduledDate: '2026-12-01',
    startTime: '10:00',
    joinWindowLabel: 'Open',
    status: 'live',
    elements: [],
    versions: [],
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.chatThreads).values({
    id: 'p13-dm-a',
    kind: 'dm',
    title: 'DM Student A',
    subtitle: 'NIM 88000001',
    courseId: 'p13-course-a',
    courseCode: 'P13-A',
    studentId: stuTarget.id,
    studentNim: '88000003',
    participantIds: [lecA.id, stuTarget.id],
    updatedAtLabel: 'Today',
    updatedAtMs: Date.now(),
    unreadByGuest: 0,
  });

  await db.insert(schema.auditLogs).values([
    {
      id: 'p13-aud-course-a',
      category: 'grades',
      actorId: lecA.id,
      actorName: 'Lecturer Alpha',
      actorRole: 'dosen',
      action: 'Graded Submission',
      target: 'Student Alpha',
      targetId: 'p13-sub-a',
      courseId: 'p13-course-a',
      details: 'Course A grade action',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p13-aud-course-b',
      category: 'grades',
      actorId: lecB.id,
      actorName: 'Lecturer Beta',
      actorRole: 'dosen',
      action: 'Graded Submission',
      target: 'Student Beta',
      targetId: null,
      courseId: 'p13-course-b',
      details: 'Course B grade action',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'p13-aud-admin-internal',
      category: 'auth',
      actorId: admin.id,
      actorName: 'Test Platform Admin',
      actorRole: 'admin',
      action: 'Admin Platform Action',
      target: 'System',
      targetId: null,
      courseId: 'p13-course-a',
      details: 'Must stay hidden from course-scoped lecturer audit',
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const req = (
    token: string | null,
    method: string,
    path: string,
    body?: unknown
  ) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  try {
    // 1. Public bootstrap must never accept role: 'admin'
    const adminBootRes = await req(null, 'POST', '/api/auth/bootstrap', {
      password: 'AttemptAdminBootstrap123!',
      role: 'admin',
    });
    assert.equal(adminBootRes.status, 400);

    // 2. Guest support ticket created by Student A (must be visible globally to admin, NOT to lecturer)
    const guestStartRes = await req(null, 'POST', '/api/support/guest/start', {
      nim: '88000001',
      verificationToken: (await import('../support/crypto.ts')).createGuestVerificationToken({
        studentId: 'p13-stu-a',
        nimHash: (await import('../support/crypto.ts')).hashNim('88000001'),
      }),
      message: 'Locked out of account',
    });
    assert.equal(guestStartRes.status, 200);
    const guestSession = (await guestStartRes.json()) as { ref: string; token: string };

    // 3. Matrix for EVERY admin-only route: unauth=401, stu=403, lec=403, admin=non-401/403
    const adminRoutes: Array<{ method: string; path: string; body?: unknown; expectedAdminStatus: number }> = [
      { method: 'GET', path: '/api/roster/users', expectedAdminStatus: 200 },
      { method: 'GET', path: '/api/roster/status', expectedAdminStatus: 200 },
      {
        method: 'POST',
        path: '/api/roster/bulk-activate',
        body: { rows: [{ nim: '88000099', name: 'Global Activated Student', language: 'en' }] },
        expectedAdminStatus: 200,
      },
      {
        method: 'POST',
        path: '/api/roster/verify-status',
        body: { nims: ['88000099'] },
        expectedAdminStatus: 200,
      },
      {
        method: 'POST',
        path: `/api/roster/student/${stuTarget.id}/reissue-password`,
        body: {},
        expectedAdminStatus: 200,
      },
      {
        method: 'POST',
        path: '/api/roster/reissue-passwords',
        body: { studentIds: [stuTarget.id] },
        expectedAdminStatus: 200,
      },
      {
        method: 'POST',
        path: `/api/roster/student/${stuTarget.id}/reset-link`,
        body: {},
        expectedAdminStatus: 200,
      },
      {
        method: 'PATCH',
        path: `/api/roster/student/${stuTarget.id}/language`,
        body: { language: 'en' },
        expectedAdminStatus: 200,
      },
      {
        method: 'POST',
        path: '/api/chat/threads/p13-dm-a/reset-link',
        body: {},
        expectedAdminStatus: 200,
      },
      { method: 'GET', path: '/api/support/inbox', expectedAdminStatus: 200 },
      {
        method: 'POST',
        path: `/api/support/inbox/${encodeURIComponent(guestSession.ref)}/reply`,
        body: { body: 'Admin support response' },
        expectedAdminStatus: 200,
      },
      {
        method: 'POST',
        path: `/api/support/inbox/${encodeURIComponent(guestSession.ref)}/action`,
        body: { action: 'verify' },
        expectedAdminStatus: 200,
      },
      {
        method: 'POST',
        path: `/api/support/inbox/${encodeURIComponent(guestSession.ref)}/reset-link`,
        body: {},
        expectedAdminStatus: 200,
      },
      { method: 'GET', path: '/api/ai/settings', expectedAdminStatus: 200 },
      {
        method: 'POST',
        path: '/api/ai/providers',
        body: { name: 'Bad Kind Check', kind: 'unknown', model: 'm', apiKey: 'k' },
        expectedAdminStatus: 400,
      },
      { method: 'GET', path: '/api/ai/providers/nonexistent/models', expectedAdminStatus: 404 },
      { method: 'POST', path: '/api/ai/providers/nonexistent/test', body: {}, expectedAdminStatus: 404 },
      {
        method: 'PATCH',
        path: '/api/ai/providers/nonexistent',
        body: { name: 'Rename' },
        expectedAdminStatus: 404,
      },
      { method: 'DELETE', path: '/api/ai/providers/nonexistent', expectedAdminStatus: 404 },
      {
        method: 'PATCH',
        path: '/api/ai/routing',
        body: { defaultProviderId: 'builtin-gemini' },
        expectedAdminStatus: 200,
      },
      { method: 'GET', path: '/api/audit', expectedAdminStatus: 200 },
      {
        method: 'POST',
        path: '/api/audit',
        body: { category: 'support', action: 'Admin Note', target: 'Ticket', details: 'Note' },
        expectedAdminStatus: 200,
      },
    ];

    for (const route of adminRoutes) {
      const unauth = await req(null, route.method, route.path, route.body);
      assert.equal(unauth.status, 401, `Unauth ${route.method} ${route.path} should be 401`);

      const stu = await req(stuA.token, route.method, route.path, route.body);
      assert.equal(stu.status, 403, `Student ${route.method} ${route.path} should be 403`);

      const lec = await req(lecA.token, route.method, route.path, route.body);
      assert.equal(lec.status, 403, `Lecturer ${route.method} ${route.path} should be 403`);

      const adm = await req(admin.token, route.method, route.path, route.body);
      assert.equal(adm.status, route.expectedAdminStatus, `Admin ${route.method} ${route.path}`);
    }

    // Verify guest poll sees admin's reply cleanly (guest-facing endpoints unchanged)
    const pollRes = await fetch(`${base}/api/support/guest/poll?ref=${encodeURIComponent(guestSession.ref)}`, {
      headers: { 'X-Support-Token': guestSession.token },
    });
    assert.equal(pollRes.status, 200);
    const pollBody = (await pollRes.json()) as { messages: Array<{ sender: string; body: string }> };
    assert.ok(pollBody.messages.some((m) => m.body === 'Admin support response'));

    // Verify global roster bulk-activate without courseId audited as actorRole 'admin' & no course enrollment
    const globalStuRows = await db
      .select()
      .from(schema.users)
      .where(eq(schema.users.nim, '88000099'));
    assert.equal(globalStuRows.length, 1);
    const globalEnr = await db
      .select()
      .from(schema.enrollments)
      .where(eq(schema.enrollments.studentId, globalStuRows[0]!.id));
    assert.equal(globalEnr.length, 0);
    const rosterAudits = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.targetId, globalStuRows[0]!.id));
    assert.equal(rosterAudits[0]?.actorRole, 'admin');

    // 4. Un-impersonated admin zero-grade & zero-course isolation
    const adminWorkspace = await req(admin.token, 'GET', '/api/workspace');
    assert.equal(adminWorkspace.status, 200);
    const wsBody = (await adminWorkspace.json()) as Record<string, unknown>;
    assert.deepEqual(wsBody.courses, []);
    assert.deepEqual(wsBody.submissions, []);
    assert.deepEqual(wsBody.releaseHistory, []);
    assert.deepEqual(wsBody.assignments, []);
    assert.deepEqual(wsBody.students, []);

    const adminForbiddenRoutes: Array<{ method: string; path: string; body?: unknown }> = [
      { method: 'POST', path: '/api/courses', body: { code: 'ADM-1', title: 'No' } },
      { method: 'GET', path: '/api/courses/p13-course-a/analytics' },
      { method: 'GET', path: '/api/courses/p13-course-a/research-export.csv' },
      { method: 'GET', path: '/api/courses/p13-course-a/files' },
      { method: 'GET', path: '/api/courses/p13-course-a/audit' },
      { method: 'GET', path: '/api/courses/p13-course-a/students' },
      { method: 'POST', path: '/api/courses/p13-course-a/qa', body: { title: 'Hi', body: 'Body' } },
      { method: 'POST', path: '/api/assignments/p13-asg-a/submit', body: { mode: 'typed', textResponse: 'x' } },
      { method: 'GET', path: '/api/submissions/p13-sub-a/attachment-download' },
      { method: 'POST', path: '/api/submissions/p13-sub-a/feedback-read', body: { actedOn: true } },
      { method: 'POST', path: '/api/submissions/p13-sub-a/grade', body: { score: 50, rubricScores: {}, feedback: 'x' } },
      { method: 'POST', path: '/api/submissions/p13-sub-a/release', body: {} },
      { method: 'GET', path: '/api/submissions/p13-sub-a/grade-history' },
      { method: 'POST', path: '/api/live-sessions/p13-live-a/check-in', body: {} },
      { method: 'POST', path: '/api/live-sessions/p13-live-a/answer', body: { elementId: 'e1', value: 'a', baseRevision: 0 } },
      { method: 'POST', path: '/api/live-sessions/p13-live-a/submit', body: {} },
      { method: 'POST', path: '/api/ai/lecturer-assistant', body: { message: 'Hello' } },
      { method: 'POST', path: '/api/ai/draft-evaluation', body: { submissionId: 'p13-sub-a' } },
      { method: 'POST', path: '/api/ai/file-suggestions', body: { courseId: 'p13-course-a', mode: 'rps' } },
      { method: 'POST', path: '/api/ai/student-help', body: { courseId: 'p13-course-a', mode: 'assistant', prompt: 'Help' } },
      { method: 'POST', path: '/api/chat/dm', body: { targetUserId: stuA.id } },
      { method: 'POST', path: '/api/chat/threads/p13-dm-a/messages', body: { body: 'Admin hijack' } },
    ];
    for (const r of adminForbiddenRoutes) {
      const resp = await req(admin.token, r.method, r.path, r.body);
      assert.equal(resp.status, 403, `Admin must get 403 on ${r.method} ${r.path}`);
    }

    // Chat threads for admin returns empty threads and contacts
    const adminChat = await req(admin.token, 'GET', '/api/chat/threads');
    assert.equal(adminChat.status, 200);
    const adminChatBody = (await adminChat.json()) as { threads: unknown[]; contacts: unknown[] };
    assert.deepEqual(adminChatBody.threads, []);
    assert.deepEqual(adminChatBody.contacts, []);

    // Lecturer DM contacts never include admin
    const lecChat = await req(lecA.token, 'GET', '/api/chat/threads');
    assert.equal(lecChat.status, 200);
    const lecChatBody = (await lecChat.json()) as { contacts: Array<{ id: string; role: string }> };
    assert.equal(lecChatBody.contacts.some((c) => c.role === 'admin' || c.id === admin.id), false);

    // 5. Course-scoped read-only audit & student roster endpoints for lecturers
    const auditCourseA = await req(lecA.token, 'GET', '/api/courses/p13-course-a/audit');
    assert.equal(auditCourseA.status, 200);
    const auditCourseABody = (await auditCourseA.json()) as { logs: Array<{ id: string; courseId: string | null; actorRole: string }> };
    assert.ok(auditCourseABody.logs.some((l) => l.id === 'p13-aud-course-a'));
    assert.equal(auditCourseABody.logs.some((l) => l.courseId !== 'p13-course-a'), false);
    assert.equal(auditCourseABody.logs.some((l) => l.actorRole === 'admin'), false);

    assert.equal((await req(lecB.token, 'GET', '/api/courses/p13-course-a/audit')).status, 403);
    assert.equal((await req(stuA.token, 'GET', '/api/courses/p13-course-a/audit')).status, 403);
    assert.equal((await req(null, 'GET', '/api/courses/p13-course-a/audit')).status, 401);

    const studentsCourseA = await req(lecA.token, 'GET', '/api/courses/p13-course-a/students');
    assert.equal(studentsCourseA.status, 200);
    const studentsCourseABody = (await studentsCourseA.json()) as { students: Array<{ id: string; passwordHash?: string }> };
    assert.deepEqual(studentsCourseABody.students.map((s) => s.id), [stuA.id]);
    assert.equal('passwordHash' in (studentsCourseABody.students[0] ?? {}), false);

    assert.equal((await req(lecB.token, 'GET', '/api/courses/p13-course-a/students')).status, 403);
    assert.equal((await req(stuA.token, 'GET', '/api/courses/p13-course-a/students')).status, 403);
    assert.equal((await req(null, 'GET', '/api/courses/p13-course-a/students')).status, 401);

    // 6. Redacted AI status endpoint allows lecturer & admin, rejects student & unauth
    assert.equal((await req(lecA.token, 'GET', '/api/ai/status')).status, 200);
    assert.equal((await req(admin.token, 'GET', '/api/ai/status')).status, 200);
    assert.equal((await req(stuA.token, 'GET', '/api/ai/status')).status, 403);
    assert.equal((await req(null, 'GET', '/api/ai/status')).status, 401);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
    delete process.env.SUPPORT_HASH_KEY;
    delete process.env.AI_KEY_ENCRYPTION_SECRET;
  }
});
