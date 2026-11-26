import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createTestAdminSession, createTestUserWithSession } from './helpers/adminTestHelper.ts';
import {
  shouldAutoOpenWelcomeTour,
  shouldShowRecoveryEmailPrompt,
} from '../../src/shared/impersonation.ts';

function collectAllObjectKeys(obj: unknown, pathPrefix = ''): string[] {
  if (!obj || typeof obj !== 'object') return [];
  if (Array.isArray(obj)) {
    return obj.flatMap((item, idx) => collectAllObjectKeys(item, `${pathPrefix}[${idx}]`));
  }
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const full = pathPrefix ? `${pathPrefix}.${k}` : k;
    keys.push(k, full);
    keys.push(...collectAllObjectKeys(v, full));
  }
  return keys;
}

test('P3.2 CRM overview, users directory, User 360 privacy, settings audit, and impersonation UI guards', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'p3-crm-support-key';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'p3-crm-ai-key';
  delete process.env.IMPERSONATION_ENABLED;
  delete process.env.DATABASE_URL;

  const [
    { app },
    { getDb, runMigrations, closeDatabase },
    schema,
    impersonation,
  ] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../impersonation.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 60 * 60 * 1000);

  const admin = await createTestAdminSession('crm-adm-1', 'crm-adm-1@example.test', 'CRM Admin');
  const lec = await createTestUserWithSession({
    id: 'crm-lec-1',
    role: 'dosen',
    name: 'Dr. Clara Dosen',
    email: 'crm-lec-1@example.test',
    password: 'LecturerPassword123!',
  });
  const stuRecent = await createTestUserWithSession({
    id: 'crm-stu-recent',
    role: 'mahasiswa',
    name: 'Budi Aktivasi',
    email: 'budi@example.test',
    nim: '33000001',
    password: 'StudentPassword123!',
    mustChangePassword: false,
  });
  const stuOlder = await createTestUserWithSession({
    id: 'crm-stu-older',
    role: 'mahasiswa',
    name: 'Sari Lama',
    email: 'sari@example.test',
    nim: '33000002',
    password: 'StudentPassword123!',
    mustChangePassword: true,
  });
  const stuDeactivated = await createTestUserWithSession({
    id: 'crm-stu-deact',
    role: 'mahasiswa',
    name: 'Dedi Nonaktif',
    email: 'dedi@example.test',
    nim: '33000003',
    status: 'deactivated',
    mustChangePassword: true,
  });

  // Set distinct login windows, programs, and recovery email flags
  await db
    .update(schema.users)
    .set({
      major: 'Pendidikan Bahasa Jerman',
      lastLoginAt: daysAgo(2),
      recoveryEmail: 'budi.secret.recovery@example.net',
      recoveryEmailVerified: true,
      activatedBy: 'CRM Admin',
      activatedAt: daysAgo(10),
    })
    .where(eq(schema.users.id, stuRecent.id));

  await db
    .update(schema.users)
    .set({
      major: 'Sastra Jerman',
      lastLoginAt: daysAgo(45),
    })
    .where(eq(schema.users.id, stuOlder.id));

  await db
    .update(schema.users)
    .set({
      lastLoginAt: daysAgo(15),
    })
    .where(eq(schema.users.id, lec.id));

  const limits = {
    enabled: true,
    dailyMessageLimit: 20,
    usedToday: 0,
    hintsOnly: true,
    allowedFeatures: ['assistant'],
  };
  await db.insert(schema.courses).values([
    {
      id: 'crm-course-1',
      lecturerId: lec.id,
      code: 'DE-101',
      title: 'Bahasa Jerman Dasar',
      instructor: 'Dr. Clara Dosen',
      semester: 'Ganjil 2026',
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
      id: 'crm-course-2',
      lecturerId: lec.id,
      code: 'DE-202',
      title: 'Tata Bahasa Lanjut',
      instructor: 'Dr. Clara Dosen',
      semester: 'Ganjil 2026',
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
    { id: 'crm-enr-1', courseId: 'crm-course-1', studentId: stuRecent.id, status: 'active' },
    { id: 'crm-enr-2', courseId: 'crm-course-2', studentId: stuOlder.id, status: 'active' },
  ]);

  // Seed graded submission + grade release + grades audit for stuRecent (MUST NEVER appear in User 360!)
  await db.insert(schema.assignments).values({
    id: 'crm-asg-1',
    courseId: 'crm-course-1',
    title: 'Karangan Bebas',
    category: 'Essays',
    dueDate: '2026-12-20',
    dueTime: '23:59',
    points: 100,
    allowedAttempts: 2,
    publicToken: 'crm-pub-1',
    published: true,
    brief: 'Secret brief',
    instructions: [],
    rubric: [{ id: 'r1', title: 'Isi', maxPoints: 100, levels: [] }],
    attachments: [],
    commonErrors: [],
    elements: [],
    versions: [],
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.submissions).values({
    id: 'crm-sub-1',
    assignmentId: 'crm-asg-1',
    courseId: 'crm-course-1',
    studentId: stuRecent.id,
    status: 'graded',
    submittedAt: now.toISOString(),
    submissionMode: 'typed',
    textResponse: 'SENSITIVE_SUBMISSION_BODY_SHOULD_NEVER_APPEAR',
    revisions: [],
    score: 88,
    overrideScore: 92,
    overrideReason: 'Bonus',
    rubricScores: { r1: 88 },
    annotations: [{ id: 'a1', quote: 'SENSITIVE', comment: 'PRIVATE_FEEDBACK', severity: 'positive' }],
    feedback: 'PRIVATE_LECTURER_FEEDBACK',
    gradedAt: now.toISOString(),
    released: true,
    releasedAt: now,
    aiDraft: { summary: 'PRIVATE_AI_DRAFT', suggestedScore: 85 },
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.auditLogs).values([
    {
      id: 'crm-aud-grade',
      category: 'grades',
      actorId: lec.id,
      actorName: 'Dr. Clara Dosen',
      actorRole: 'dosen',
      action: 'Released Submission Grade',
      target: stuRecent.id,
      targetId: stuRecent.id,
      courseId: 'crm-course-1',
      details: 'Score 88 released for Budi Aktivasi',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'crm-aud-auth',
      category: 'auth',
      actorId: stuRecent.id,
      actorName: 'Budi Aktivasi',
      actorRole: 'mahasiswa',
      action: 'Signed In',
      target: 'budi@example.test',
      targetId: stuRecent.id,
      details: 'Signed in with email/password.',
      createdAt: daysAgo(1),
      updatedAt: daysAgo(1),
    },
  ]);

  // Seed an open support ticket linked to stuRecent
  await db.insert(schema.guestSupportThreads).values({
    id: 'crm-gst-1',
    ref: 'CRM-TKT-1',
    tokenHash: null,
    nimHash: null,
    ipHash: null,
    studentId: stuRecent.id,
    linkedUserId: stuRecent.id,
    source: 'in_app',
    status: 'open',
    pipelineStatus: 'baru',
    category: 'akun',
    subject: 'Kendala verifikasi email',
    priority: 'normal',
    slaDueAt: new Date(now.getTime() + 12 * 60 * 60 * 1000),
    createdAt: daysAgo(1),
    updatedAt: daysAgo(1),
  });
  await db.insert(schema.guestSupportMessages).values({
    id: 'crm-gsm-1',
    threadId: 'crm-gst-1',
    senderId: stuRecent.id,
    senderName: 'Budi Aktivasi',
    senderRole: 'mahasiswa',
    body: 'Mohon bantuannya untuk verifikasi akun.',
    createdAtLabel: 'Today, 09:00',
    createdAt: daysAgo(1),
    updatedAt: daysAgo(1),
  });

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const call = (token: string | null, method: string, urlPath: string, body?: unknown) =>
    fetch(`${base}${urlPath}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  try {
    // 1. Auth guards: 401 unauthenticated, 403 dosen, 403 mahasiswa
    for (const ep of [
      '/api/admin/overview',
      '/api/admin/users',
      `/api/admin/users/${stuRecent.id}`,
      '/api/admin/support/summary',
    ]) {
      assert.equal((await call(null, 'GET', ep)).status, 401, `${ep} requires auth`);
      assert.equal((await call(lec.token, 'GET', ep)).status, 403, `${ep} blocks dosen`);
      assert.equal((await call(stuRecent.token, 'GET', ep)).status, 403, `${ep} blocks mahasiswa`);
    }

    // Admin while impersonating non-admin must get 403 on CRM routes
    await impersonation.startImpersonation({
      sessionId: admin.sessionId,
      adminId: admin.id,
      targetUserId: stuRecent.id,
      mode: 'view',
      reason: 'Testing CRM access guard during impersonation',
    });
    for (const ep of [
      '/api/admin/overview',
      '/api/admin/users',
      `/api/admin/users/${stuRecent.id}`,
      '/api/admin/support/summary',
    ]) {
      assert.equal((await call(admin.token, 'GET', ep)).status, 403, `${ep} blocked while impersonating`);
    }
    await impersonation.stopImpersonation(admin.sessionId);

    // 2. GET /api/admin/overview
    const ovRes = await call(admin.token, 'GET', '/api/admin/overview');
    assert.equal(ovRes.status, 200);
    const ov = (await ovRes.json()) as {
      openTickets: number;
      oldestWaitingTicket: { ref: string; ageMinutes: number; subject: string } | null;
      unreadMessages: number;
      usersTotal: number;
      studentsTotal: number;
      lecturersTotal: number;
      adminsTotal: number;
      notActivated: number;
      deactivated: number;
      aiStatus: { configured: boolean; defaultProvider?: string };
      errors24h: number;
      failedAiCalls24h: number;
      recentAudit: Array<{ category: string; action: string }>;
    };
    assert.equal(ov.openTickets, 1);
    assert.ok(ov.oldestWaitingTicket);
    assert.equal(ov.oldestWaitingTicket?.ref, 'CRM-TKT-1');
    assert.equal(ov.oldestWaitingTicket?.subject, 'Kendala verifikasi email');
    assert.ok(ov.oldestWaitingTicket!.ageMinutes >= 60 * 23);
    assert.equal(ov.unreadMessages, 1);
    assert.equal(ov.usersTotal, 5);
    assert.equal(ov.studentsTotal, 3);
    assert.equal(ov.lecturersTotal, 1);
    assert.equal(ov.adminsTotal, 1);
    assert.equal(ov.notActivated, 1); // active stuOlder has mustChangePassword=true; stuDeactivated is deactivated
    assert.equal(ov.deactivated, 1);
    assert.equal(typeof ov.aiStatus.configured, 'boolean');
    assert.equal(ov.errors24h, 0);
    assert.equal(ov.failedAiCalls24h, 0);
    assert.ok(ov.recentAudit.every((a) => a.category !== 'grades'));

    // 3. GET /api/admin/users filters + pagination
    const allUsersRes = await call(admin.token, 'GET', '/api/admin/users?page=1&pageSize=200');
    assert.equal(allUsersRes.status, 200);
    const allUsers = (await allUsersRes.json()) as {
      users: Array<{
        id: string;
        name: string;
        email: string;
        role: string;
        nim: string | null;
        program: string | null;
        status: string;
        emailVerified: boolean;
        lastLoginAt: string | null;
        courseCodes: string[];
        openTicketCount: number;
        activated: boolean;
      }>;
      total: number;
      page: number;
      pageSize: number;
    };
    assert.equal(allUsers.pageSize, 100, 'pageSize capped at 100');
    assert.equal(allUsers.total, 5);
    const budiRow = allUsers.users.find((u) => u.id === stuRecent.id);
    assert.ok(budiRow);
    assert.equal(budiRow?.program, 'Pendidikan Bahasa Jerman');
    assert.deepEqual(budiRow?.courseCodes, ['DE-101']);
    assert.equal(budiRow?.openTicketCount, 1);
    assert.equal(budiRow?.activated, true);

    // Filter by role
    const lecOnly = await (await call(admin.token, 'GET', '/api/admin/users?role=dosen')).json() as { users: Array<{ id: string; courseCodes: string[] }> };
    assert.equal(lecOnly.users.length, 1);
    assert.equal(lecOnly.users[0].id, lec.id);
    assert.deepEqual(lecOnly.users[0].courseCodes.sort(), ['DE-101', 'DE-202']);

    // Filter by status
    const deactOnly = await (await call(admin.token, 'GET', '/api/admin/users?status=deactivated')).json() as { users: Array<{ id: string }> };
    assert.deepEqual(deactOnly.users.map((u) => u.id), [stuDeactivated.id]);

    // Filter by courseId
    const course2Users = await (await call(admin.token, 'GET', '/api/admin/users?courseId=crm-course-2')).json() as { users: Array<{ id: string }> };
    assert.deepEqual(course2Users.users.map((u) => u.id).sort(), [lec.id, stuOlder.id]);

    // Filter by lastLogin windows
    const neverUsers = await (await call(admin.token, 'GET', '/api/admin/users?lastLogin=never')).json() as { users: Array<{ id: string }> };
    assert.deepEqual(neverUsers.users.map((u) => u.id).sort(), [admin.id, stuDeactivated.id]);

    const d7Users = await (await call(admin.token, 'GET', '/api/admin/users?lastLogin=7d')).json() as { users: Array<{ id: string }> };
    assert.deepEqual(d7Users.users.map((u) => u.id), [stuRecent.id]);

    const d30Users = await (await call(admin.token, 'GET', '/api/admin/users?lastLogin=30d')).json() as { users: Array<{ id: string }> };
    assert.deepEqual(d30Users.users.map((u) => u.id).sort(), [lec.id, stuRecent.id]);

    const olderUsers = await (await call(admin.token, 'GET', '/api/admin/users?lastLogin=older')).json() as { users: Array<{ id: string }> };
    assert.deepEqual(olderUsers.users.map((u) => u.id), [stuOlder.id]);

    // Filter by query
    const qUsers = await (await call(admin.token, 'GET', '/api/admin/users?query=33000002')).json() as { users: Array<{ id: string }> };
    assert.deepEqual(qUsers.users.map((u) => u.id), [stuOlder.id]);

    // Pagination page=2&pageSize=2
    const page2 = await (await call(admin.token, 'GET', '/api/admin/users?page=2&pageSize=2')).json() as { users: unknown[]; total: number; page: number; pageSize: number };
    assert.equal(page2.total, 5);
    assert.equal(page2.page, 2);
    assert.equal(page2.users.length, 2);

    // Invalid filter returns 400
    assert.equal((await call(admin.token, 'GET', '/api/admin/users?role=superadmin')).status, 400);
    assert.equal((await call(admin.token, 'GET', '/api/admin/users?lastLogin=yesterday')).status, 400);

    // 4. GET /api/admin/users/:userId (User 360)
    assert.equal((await call(admin.token, 'GET', '/api/admin/users/non-existent-id')).status, 404);

    // Admins can be viewed via User 360
    const admin360Res = await call(admin.token, 'GET', `/api/admin/users/${admin.id}`);
    assert.equal(admin360Res.status, 200);

    const u360Res = await call(admin.token, 'GET', `/api/admin/users/${stuRecent.id}`);
    assert.equal(u360Res.status, 200);
    const u360 = (await u360Res.json()) as {
      profile: Record<string, unknown>;
      enrolments: Array<Record<string, unknown>>;
      accountHealth: Record<string, unknown>;
      openTickets: Array<{ ref: string }>;
      timeline: Array<{ category: string; action: string }>;
      recentErrors: unknown[];
    };

    // Assert NO forbidden grade/submission/feedback/secret keys anywhere in User 360 JSON
    const rawJson = JSON.stringify(u360);
    assert.doesNotMatch(rawJson, /SENSITIVE_SUBMISSION_BODY|PRIVATE_LECTURER_FEEDBACK|PRIVATE_AI_DRAFT|budi\.secret\.recovery/);
    const allKeys = collectAllObjectKeys(u360);
    for (const forbidden of [
      'grades',
      'score',
      'overrideScore',
      'overrideReason',
      'rubricScores',
      'submissions',
      'submission',
      'feedback',
      'annotations',
      'answers',
      'aiDraft',
      'passwordHash',
      'recoveryEmail',
      'lessons',
      'assignments',
    ]) {
      assert.equal(allKeys.includes(forbidden), false, `User 360 must NOT contain key "${forbidden}"`);
    }

    assert.equal(u360.profile.name, 'Budi Aktivasi');
    assert.equal(u360.profile.program, 'Pendidikan Bahasa Jerman');
    assert.equal(u360.profile.recoveryEmailVerified, true);
    assert.equal(u360.profile.mustChangePassword, false);
    assert.equal(u360.profile.activated, true);
    assert.equal(u360.profile.activatedBy, 'CRM Admin');
    assert.equal(u360.enrolments.length, 1);
    assert.deepEqual(Object.keys(u360.enrolments[0]).sort(), ['code', 'courseId', 'name', 'status']);
    assert.equal(u360.enrolments[0].code, 'DE-101');
    assert.equal(u360.enrolments[0].name, 'Bahasa Jerman Dasar');
    assert.equal(u360.openTickets.length, 1);
    assert.equal(u360.openTickets[0].ref, 'CRM-TKT-1');
    assert.ok(u360.timeline.some((t) => t.action === 'Signed In'));
    assert.equal(u360.timeline.some((t) => t.category === 'grades'), false, 'User 360 timeline excludes grades');
    assert.deepEqual(u360.recentErrors, []);

    // 5. Small fix 5(c): PATCH /api/auth/settings audit entry with acted_by_admin during impersonation
    await impersonation.recordStepUp(admin.sessionId);
    await impersonation.startImpersonation({
      sessionId: admin.sessionId,
      adminId: admin.id,
      targetUserId: stuRecent.id,
      mode: 'full',
      reason: 'Updating student language preference',
    });
    const settingsRes = await call(admin.token, 'PATCH', '/api/auth/settings', {
      language: 'de',
      welcomeTourSeen: true,
    });
    assert.equal(settingsRes.status, 200);
    await impersonation.stopImpersonation(admin.sessionId);

    const auditRows = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'Updated Profile Settings'));
    assert.equal(auditRows.length, 1);
    assert.equal(auditRows[0].category, 'auth');
    assert.equal(auditRows[0].targetId, stuRecent.id);
    assert.equal(auditRows[0].actedByAdminId, admin.id);
    assert.equal(auditRows[0].actedByAdminName, 'CRM Admin');
    assert.match(auditRows[0].details, /language/);
    assert.match(auditRows[0].details, /welcomeTourSeen/);

    // 6. Small fix 5(a): pure helper suppression when impersonating
    assert.equal(
      shouldShowRecoveryEmailPrompt({
        user: { id: 'u1', role: 'mahasiswa', recoveryEmail: null },
        impersonation: { active: true },
        isSnoozed: false,
      }),
      false
    );
    assert.equal(
      shouldShowRecoveryEmailPrompt({
        user: { id: 'u1', role: 'mahasiswa', recoveryEmail: null },
        impersonation: null,
        isSnoozed: false,
      }),
      true
    );
    assert.equal(
      shouldAutoOpenWelcomeTour({
        user: { role: 'mahasiswa', welcomeTourSeen: false },
        impersonation: { active: true },
      }),
      false
    );
    assert.equal(
      shouldAutoOpenWelcomeTour({
        user: { role: 'mahasiswa', welcomeTourSeen: false },
        impersonation: null,
      }),
      true
    );
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
