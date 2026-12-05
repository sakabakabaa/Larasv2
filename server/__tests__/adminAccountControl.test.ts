import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createTestAdminSession, createTestUserWithSession } from './helpers/adminTestHelper.ts';

test('P2.3 admin account control endpoints, HTTP impersonation endpoints, role isolation, and admin-access log', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.APP_BASE_URL = 'https://laras.example.edu';
  process.env.SUPPORT_HASH_KEY = 'p23-acct-ctrl-support-key';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'p23-acct-ctrl-ai-key';
  delete process.env.IMPERSONATION_ENABLED;
  delete process.env.DATABASE_URL;

  const [
    { app },
    { getDb, runMigrations, closeDatabase },
    schema,
    mailer,
    sessionsRepo,
  ] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../mailer.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const now = new Date();

  const sentEmails: Array<{ to: string; subject: string; text: string }> = [];
  mailer.setMailer({
    async sendMail(msg) {
      sentEmails.push({ to: msg.to, subject: msg.subject, text: msg.text });
    },
  });

  const admin = await createTestAdminSession('ac-adm-1', 'ac-adm1@example.test', 'Admin Utama');
  const admin2 = await createTestAdminSession('ac-adm-2', 'ac-adm2@example.test', 'Admin Kedua');
  const lec = await createTestUserWithSession({
    id: 'ac-lec-1',
    role: 'dosen',
    name: 'Dr. Dosen',
    email: 'ac-lec@example.test',
    password: 'LecturerPassword123!',
  });
  const stu = await createTestUserWithSession({
    id: 'ac-stu-1',
    role: 'mahasiswa',
    name: 'Mahasiswa Satu',
    email: 'ac-stu1@example.test',
    nim: '24020001',
    password: 'StudentPassword123!',
    mustChangePassword: false,
  });
  const stuDeact = await createTestUserWithSession({
    id: 'ac-stu-deact',
    role: 'mahasiswa',
    name: 'Mahasiswa Nonaktif',
    email: 'ac-stu-deact@example.test',
    nim: '24020002',
    status: 'deactivated',
  });

  // Set verified recovery email on stu for testing password notice routing & recovery-reset
  await db
    .update(schema.users)
    .set({ recoveryEmail: 'stu1.recovery@example.test', recoveryEmailVerified: true })
    .where(eq(schema.users.id, stu.id));

  // Course, enrollment, assignment & graded released submission for student full-mode impersonation test
  await db.insert(schema.courses).values({
    id: 'ac-course-1',
    lecturerId: lec.id,
    code: 'AC-101',
    title: 'Admin Control Course',
    instructor: 'Dr. Dosen',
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
  await db.insert(schema.enrollments).values({
    id: 'ac-enr-1',
    courseId: 'ac-course-1',
    studentId: stu.id,
    status: 'active',
  });
  await db.insert(schema.assignments).values({
    id: 'ac-asg-1',
    courseId: 'ac-course-1',
    title: 'AC Essay',
    category: 'Essays',
    dueDate: '2026-12-25',
    dueTime: '23:59',
    points: 100,
    allowedAttempts: 3,
    publicToken: 'ac-pub-1',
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

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const req = (
    token: string | null,
    method: string,
    urlPath: string,
    body?: unknown,
    extraHeaders?: Record<string, string>
  ) =>
    fetch(`${base}${urlPath}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(extraHeaders ?? {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  try {
    // 1. Every admin endpoint rejects unauthenticated (401) and lecturer/student (403)
    const adminEndpoints: Array<[string, string, unknown?]> = [
      ['POST', '/api/admin/step-up', { password: 'x' }],
      ['POST', '/api/admin/impersonation/start', { userId: stu.id, mode: 'view', reason: 'Testing access' }],
      ['POST', '/api/admin/impersonation/upgrade', { reason: 'Testing upgrade' }],
      ['POST', '/api/admin/impersonation/stop', {}],
      ['PATCH', `/api/admin/users/${stu.id}/email`, { email: 'x@example.test', reason: 'Testing access' }],
      ['POST', `/api/admin/users/${stu.id}/password`, { mode: 'temporary', reason: 'Testing access' }],
      ['POST', `/api/admin/users/${stu.id}/deactivate`, { reason: 'Testing access' }],
      ['POST', `/api/admin/users/${stu.id}/reactivate`, { reason: 'Testing access' }],
      ['POST', `/api/admin/users/${stu.id}/recovery-reset`, { reason: 'Testing access' }],
    ];

    for (const [method, urlPath, body] of adminEndpoints) {
      const unauth = await req(null, method, urlPath, body);
      assert.equal(unauth.status, 401, `Expected 401 for unauthenticated ${method} ${urlPath}`);
      const asLec = await req(lec.token, method, urlPath, body);
      assert.equal(asLec.status, 403, `Expected 403 for lecturer ${method} ${urlPath}`);
      const asStu = await req(stu.token, method, urlPath, body);
      assert.equal(asStu.status, 403, `Expected 403 for student ${method} ${urlPath}`);
    }
    assert.equal((await req(null, 'GET', '/api/auth/admin-access')).status, 401);

    // 2. Step-up admin and test hard limits: cannot target self or another admin
    const stepUpOk = await req(admin.token, 'POST', '/api/admin/step-up', {
      password: 'AdminTestPassword123!',
    });
    assert.equal(stepUpOk.status, 200);

    for (const [method, suffix, body] of [
      ['PATCH', 'email', { email: 'nope@example.test', reason: 'Attempting forbidden target' }],
      ['POST', 'password', { mode: 'temporary', reason: 'Attempting forbidden target' }],
      ['POST', 'deactivate', { reason: 'Attempting forbidden target' }],
      ['POST', 'reactivate', { reason: 'Attempting forbidden target' }],
      ['POST', 'recovery-reset', { reason: 'Attempting forbidden target' }],
    ] as const) {
      const selfRes = await req(admin.token, method, `/api/admin/users/${admin.id}/${suffix}`, body);
      assert.equal(selfRes.status, 403);
      assert.equal(((await selfRes.json()) as { code?: string }).code, 'CANNOT_TARGET_SELF');

      const otherAdminRes = await req(admin.token, method, `/api/admin/users/${admin2.id}/${suffix}`, body);
      assert.equal(otherAdminRes.status, 403);
      assert.equal(((await otherAdminRes.json()) as { code?: string }).code, 'CANNOT_TARGET_ADMIN');
    }

    // 3. Email change validation (format + 409 uniqueness) & audit masking
    const badEmailRes = await req(admin.token, 'PATCH', `/api/admin/users/${stu.id}/email`, {
      email: 'not-valid-email',
      reason: 'Invalid format test',
    });
    assert.equal(badEmailRes.status, 400);

    const dupEmailRes = await req(admin.token, 'PATCH', `/api/admin/users/${stu.id}/email`, {
      email: 'ac-lec@example.test',
      reason: 'Duplicate email test',
    });
    assert.equal(dupEmailRes.status, 409);

    sentEmails.length = 0;
    const goodEmailRes = await req(admin.token, 'PATCH', `/api/admin/users/${stu.id}/email`, {
      email: 'ac-stu1-updated@example.test',
      reason: 'Verified institutional email update',
    });
    assert.equal(goodEmailRes.status, 200);
    const goodEmailBody = (await goodEmailRes.json()) as {
      ok: boolean;
      user: { email: string; emailVerified: boolean; passwordHash?: string };
    };
    assert.equal(goodEmailBody.user.email, 'ac-stu1-updated@example.test');
    assert.equal(goodEmailBody.user.emailVerified, false);
    assert.equal(goodEmailBody.user.passwordHash, undefined);

    const emailAudits = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.action, 'Admin Changed Email'));
    assert.equal(emailAudits.length, 1);
    assert.equal(emailAudits[0]?.actorId, admin.id);
    assert.equal(emailAudits[0]?.targetId, stu.id);
    assert.equal(emailAudits[0]?.actedByAdminId, admin.id);
    assert.equal(emailAudits[0]?.details.includes('ac-stu1-updated@example.test'), false);
    assert.equal(emailAudits[0]?.details.includes('revertCredential'), false);

    // 4. Password temporary & set modes
    // Notice should go to verified recovery email (stu1.recovery@example.test)
    sentEmails.length = 0;
    const tempPwRes = await req(
      admin.token,
      'POST',
      `/api/admin/users/${stu.id}/password`,
      {
        mode: 'temporary',
        reason: 'Issued one-time temporary password',
      },
      { 'X-Request-Id': 'temp-pw-idemp-check-1' }
    );
    assert.equal(tempPwRes.status, 200);
    assert.equal(tempPwRes.headers.get('cache-control'), 'private, no-store');
    const tempPwBody = (await tempPwRes.json()) as {
      ok: boolean;
      mode: string;
      temporaryPassword: string;
      mustChangePassword: boolean;
      user: { mustChangePassword: boolean; passwordHash?: string };
    };
    assert.equal(tempPwBody.mode, 'temporary');
    assert.ok(tempPwBody.temporaryPassword.length >= 12);
    assert.equal(tempPwBody.mustChangePassword, true);
    assert.equal(tempPwBody.user.mustChangePassword, true);
    assert.equal(tempPwBody.user.passwordHash, undefined);
    assert.ok(sentEmails.some((e) => e.to === 'stu1.recovery@example.test'));
    const allIdempRows = await db.select().from(schema.idempotencyKeys);
    assert.equal(
      JSON.stringify(allIdempRows).includes(tempPwBody.temporaryPassword),
      false,
      'One-time temporary password must never be cached in idempotency_keys'
    );

    // Set mode rejects weak password (< 12 chars)
    const weakPwRes = await req(admin.token, 'POST', `/api/admin/users/${stu.id}/password`, {
      mode: 'set',
      password: 'short123',
      reason: 'Too short password test',
    });
    assert.equal(weakPwRes.status, 400);

    // Set mode with valid >=12 char password & mustChangePassword: false
    const setPwRes = await req(admin.token, 'POST', `/api/admin/users/${stu.id}/password`, {
      mode: 'set',
      password: 'StrongChosenPassword123!',
      mustChangePassword: false,
      reason: 'Admin set strong password for user',
    });
    assert.equal(setPwRes.status, 200);
    const setPwBody = (await setPwRes.json()) as {
      mustChangePassword: boolean;
      temporaryPassword?: string;
      user: { mustChangePassword: boolean };
    };
    assert.equal(setPwBody.mustChangePassword, false);
    assert.equal(setPwBody.temporaryPassword, undefined);

    // 5. Recovery reset clears recoveryEmail & recoveryEmailVerified
    sentEmails.length = 0;
    const recResetRes = await req(admin.token, 'POST', `/api/admin/users/${stu.id}/recovery-reset`, {
      reason: 'User lost access to recovery inbox',
    });
    assert.equal(recResetRes.status, 200);
    const [stuAfterRecReset] = await db.select().from(schema.users).where(eq(schema.users.id, stu.id));
    assert.equal(stuAfterRecReset?.recoveryEmail, null);
    assert.equal(stuAfterRecReset?.recoveryEmailVerified, false);
    assert.ok(sentEmails.some((e) => e.to === 'ac-stu1-updated@example.test'));

    // 6. Deactivate & Reactivate
    const stuFreshSess = await sessionsRepo.createSession(stu.id);
    const deactRes = await req(admin.token, 'POST', `/api/admin/users/${stu.id}/deactivate`, {
      reason: 'Administrative suspension test',
    });
    assert.equal(deactRes.status, 200);
    assert.equal(await sessionsRepo.getAndRenewSession(stuFreshSess.token), null);

    const [deactStuRow] = await db.select().from(schema.users).where(eq(schema.users.id, stu.id));
    assert.equal(deactStuRow?.status, 'deactivated');
    assert.equal(deactStuRow?.deactivatedBy, admin.id);
    assert.ok(deactStuRow?.deactivatedAt);

    // Login fails while deactivated
    const deactLogin = await req(null, 'POST', '/api/auth/login', {
      identifier: 'ac-stu1-updated@example.test',
      password: 'StrongChosenPassword123!',
    });
    assert.equal(deactLogin.status, 403);

    // Reactivate restores active status
    sentEmails.length = 0;
    const reactRes = await req(admin.token, 'POST', `/api/admin/users/${stu.id}/reactivate`, {
      reason: 'Cleared suspension after verification',
    });
    assert.equal(reactRes.status, 200);
    const [reactStuRow] = await db.select().from(schema.users).where(eq(schema.users.id, stu.id));
    assert.equal(reactStuRow?.status, 'active');
    assert.equal(reactStuRow?.deactivatedAt, null);
    assert.ok(sentEmails.some((e) => e.to === 'ac-stu1-updated@example.test'));

    // 7. HTTP Impersonation endpoints: start (view), read-only enforcement, upgrade (full), stop, expiry
    // Deactivated target without confirmDeactivated is allowed
    const deactImpBlocked = await req(admin.token, 'POST', '/api/admin/impersonation/start', {
      userId: stuDeact.id,
      mode: 'view',
      reason: 'Checking deactivated without confirm',
    });
    // 1-click impersonation (4b6cd6d) no longer requires confirmDeactivated
    assert.equal(deactImpBlocked.status, 200);
    assert.equal((await req(admin.token, 'POST', '/api/admin/impersonation/stop', {})).status, 200);

    // Start 'view' impersonation targeting stu
    const startViewRes = await req(admin.token, 'POST', '/api/admin/impersonation/start', {
      userId: stu.id,
      mode: 'view',
      reason: 'Investigating student submission UI',
      ticketRef: 'TKT-305',
      ttlMinutes: 15,
    });
    assert.equal(startViewRes.status, 200);
    const startViewBody = (await startViewRes.json()) as {
      user: { id: string; passwordHash?: string };
      actor: { id: string };
      impersonation: { active: boolean; mode: string; reason: string; ticketRef: string | null };
    };
    assert.equal(startViewBody.user.id, stu.id);
    assert.equal(startViewBody.user.passwordHash, undefined);
    assert.equal(startViewBody.actor.id, admin.id);
    assert.equal(startViewBody.impersonation.active, true);
    assert.equal(startViewBody.impersonation.mode, 'view');
    assert.equal(startViewBody.impersonation.ticketRef, 'TKT-305');

    // In 'view' mode: normal student mutation is blocked with 403 IMPERSONATION_READ_ONLY
    const blockedSubmit = await req(admin.token, 'POST', '/api/assignments/ac-asg-1/submit', {
      mode: 'typed',
      textResponse: 'Should fail in view mode',
    });
    assert.equal(blockedSubmit.status, 403);
    assert.equal(((await blockedSubmit.json()) as { code?: string }).code, 'IMPERSONATION_READ_ONLY');

    // While impersonating, admin user-control endpoints are blocked (403)
    const impEmailBlocked = await req(admin.token, 'PATCH', `/api/admin/users/${stu.id}/email`, {
      email: 'blocked@example.test',
      reason: 'Cannot call admin user endpoint while impersonating',
    });
    assert.equal(impEmailBlocked.status, 403);

    // Upgrade view -> full via HTTP (with fresh step-up)
    const stepUpWhileImp = await req(admin.token, 'POST', '/api/admin/step-up', {
      password: 'AdminTestPassword123!',
    });
    assert.equal(stepUpWhileImp.status, 200);

    const upgradeRes = await req(admin.token, 'POST', '/api/admin/impersonation/upgrade', {
      reason: 'Submitting on student behalf per support request',
    });
    assert.equal(upgradeRes.status, 200);
    const upgradeBody = (await upgradeRes.json()) as {
      impersonation: { active: boolean; mode: string };
    };
    assert.equal(upgradeBody.impersonation.mode, 'full');

    // 8. In full mode, admin performs normal student action (submit) -> acted_by_admin stamped in grade-history & audit
    const impSubmitRes = await req(admin.token, 'POST', '/api/assignments/ac-asg-1/submit', {
      mode: 'typed',
      textResponse: 'Student essay submitted during full impersonation.',
    });
    assert.equal(impSubmitRes.status, 200);
    const impSubBody = (await impSubmitRes.json()) as { submission: { id: string } };
    const subId = impSubBody.submission.id;

    // Lecturer reads grade-history and sees actedByAdminId / actedByAdminName
    const gradeHistRes = await req(lec.token, 'GET', `/api/submissions/${subId}/grade-history`);
    assert.equal(gradeHistRes.status, 200);
    const gradeHistBody = (await gradeHistRes.json()) as {
      history: Array<{ actedByAdminId?: string | null; actedByAdminName?: string | null }>;
    };
    assert.ok(
      gradeHistBody.history.some(
        (h) => h.actedByAdminId === admin.id && h.actedByAdminName === 'Admin Utama'
      ),
      'Expected actedByAdmin stamp in submission grade-history'
    );

    // Stop works even in read-only mode (test stop -> start view -> stop in view mode)
    const stopFullRes = await req(admin.token, 'POST', '/api/admin/impersonation/stop', {});
    assert.equal(stopFullRes.status, 200);
    const stopFullBody = (await stopFullRes.json()) as {
      ok: boolean;
      stopped: boolean;
      impersonation: unknown;
      user: { id: string };
    };
    assert.equal(stopFullBody.stopped, true);
    assert.equal(stopFullBody.impersonation, null);
    assert.equal(stopFullBody.user.id, admin.id);

    await req(admin.token, 'POST', '/api/admin/impersonation/start', {
      userId: stu.id,
      mode: 'view',
      reason: 'Testing stop in read-only view mode',
    });
    const stopInViewRes = await req(admin.token, 'POST', '/api/admin/impersonation/stop', {});
    assert.equal(stopInViewRes.status, 200);
    assert.equal(((await stopInViewRes.json()) as { stopped: boolean }).stopped, true);

    // Expiry through HTTP
    await req(admin.token, 'POST', '/api/admin/impersonation/start', {
      userId: stu.id,
      mode: 'view',
      reason: 'Testing HTTP expiry enforcement',
    });
    await db
      .update(schema.sessions)
      .set({ impersonationExpiresAt: new Date(Date.now() - 2_000) })
      .where(eq(schema.sessions.id, admin.sessionId));

    const expiredHttpRes = await req(admin.token, 'GET', '/api/workspace', undefined, {
      'X-Impersonating': '1',
    });
    assert.equal(expiredHttpRes.status, 409);
    assert.equal(((await expiredHttpRes.json()) as { code?: string }).code, 'IMPERSONATION_EXPIRED');

    // 9. User-facing GET /api/auth/admin-access shows impersonation sessions & credential changes without secrets
    const stuLoginAfter = await req(null, 'POST', '/api/auth/login', {
      identifier: 'ac-stu1-updated@example.test',
      password: 'StrongChosenPassword123!',
    });
    assert.equal(stuLoginAfter.status, 200);
    const stuLoginBody = (await stuLoginAfter.json()) as { token: string };

    const accessRes = await req(stuLoginBody.token, 'GET', '/api/auth/admin-access');
    assert.equal(accessRes.status, 200);
    const accessBody = (await accessRes.json()) as {
      entries: Array<{
        kind: string;
        action: string;
        adminName: string;
        mode: string | null;
        reason: string | null;
        timestamp: string;
      }>;
    };
    assert.ok(accessBody.entries.length >= 4);
    assert.ok(accessBody.entries.some((e) => e.kind === 'impersonation' && e.adminName === 'Admin Utama'));
    assert.ok(accessBody.entries.some((e) => e.kind === 'credential_change' && e.adminName === 'Admin Utama'));

    const serializedAccess = JSON.stringify(accessBody);
    assert.equal(serializedAccess.includes('ac-adm1@example.test'), false, 'Admin email must not appear');
    assert.equal(serializedAccess.includes('StrongChosenPassword123!'), false);
    assert.equal(serializedAccess.includes('revertCredential'), false);
    assert.equal(serializedAccess.includes('passwordHash'), false);
  } finally {
    delete process.env.APP_BASE_URL;
    delete process.env.IMPERSONATION_ENABLED;
    delete process.env.SUPPORT_HASH_KEY;
    delete process.env.AI_KEY_ENCRYPTION_SECRET;
    mailer.resetMailer();
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
