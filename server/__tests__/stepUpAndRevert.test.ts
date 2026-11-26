import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { createTestAdminSession, createTestUserWithSession } from './helpers/adminTestHelper.ts';

test('P2.3 step-up authentication, 5-minute TTL, rate limiting, and 24h credential revert flow', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.APP_BASE_URL = 'https://laras.example.edu';
  process.env.SUPPORT_HASH_KEY = 'p23-stepup-support-key';
  process.env.AI_KEY_ENCRYPTION_SECRET = 'p23-stepup-ai-key';
  delete process.env.IMPERSONATION_ENABLED;
  delete process.env.DATABASE_URL;

  const [
    { app },
    { getDb, runMigrations, closeDatabase },
    schema,
    mailer,
    security,
    impersonation,
    sessionsRepo,
  ] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../mailer.ts'),
    import('../security.ts'),
    import('../impersonation.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();

  const sentEmails: Array<{ to: string; subject: string; text: string }> = [];
  mailer.setMailer({
    async sendMail(msg) {
      sentEmails.push({ to: msg.to, subject: msg.subject, text: msg.text });
    },
  });

  const admin = await createTestAdminSession('p23-adm-1', 'p23-adm1@example.test', 'Admin Satu');
  const admin2 = await createTestAdminSession('p23-adm-2', 'p23-adm2@example.test', 'Admin Dua');
  const stu = await createTestUserWithSession({
    id: 'p23-stu-1',
    role: 'mahasiswa',
    name: 'Budi Santoso',
    email: 'budi.old@example.test',
    nim: '24010001',
    password: 'BudiOriginalPassword123!',
    mustChangePassword: false,
  });
  const otherUser = await createTestUserWithSession({
    id: 'p23-stu-2',
    role: 'mahasiswa',
    name: 'Siti Aminah',
    email: 'siti@example.test',
    nim: '24010002',
    password: 'SitiPassword123!',
    mustChangePassword: false,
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

  const extractRevertToken = (emailText: string): string => {
    const match = emailText.match(/\/\?revertCredential=([A-Za-z0-9_-]+)/);
    assert.ok(match && match[1], `Expected revertCredential link in email text:\n${emailText}`);
    return decodeURIComponent(match[1]);
  };

  try {
    // 1. Credential changes without step-up fail with 403 STEP_UP_REQUIRED
    const noStepUpEmail = await req(admin.token, 'PATCH', `/api/admin/users/${stu.id}/email`, {
      email: 'budi.new@example.test',
      reason: 'Update student institutional email',
    });
    assert.equal(noStepUpEmail.status, 403);
    assert.equal(((await noStepUpEmail.json()) as { code?: string }).code, 'STEP_UP_REQUIRED');

    // 2. Wrong password on step-up returns 401 and triggers rate limit after 10 failures
    for (let i = 0; i < 10; i++) {
      const wrongRes = await req(
        admin2.token,
        'POST',
        '/api/admin/step-up',
        { password: 'WrongPassword!' },
        { 'X-Forwarded-For': '198.51.100.77' }
      );
      assert.equal(wrongRes.status, 401);
    }
    const lockedRes = await req(
      admin2.token,
      'POST',
      '/api/admin/step-up',
      { password: 'AdminTestPassword123!' },
      { 'X-Forwarded-For': '198.51.100.77' }
    );
    assert.equal(lockedRes.status, 429);
    assert.ok(lockedRes.headers.get('retry-after'));

    // 3. Valid step-up succeeds and populates stepUpActiveUntil in /api/auth/session
    const stepUpRes = await req(
      admin.token,
      'POST',
      '/api/admin/step-up',
      { password: 'AdminTestPassword123!' },
      { 'X-Forwarded-For': '198.51.100.88' }
    );
    assert.equal(stepUpRes.status, 200);
    const stepUpBody = (await stepUpRes.json()) as { ok: boolean; stepUpExpiresAt: string };
    assert.equal(stepUpBody.ok, true);
    assert.ok(stepUpBody.stepUpExpiresAt);

    const sessRes = await req(admin.token, 'GET', '/api/auth/session');
    assert.equal(sessRes.status, 200);
    const sessBody = (await sessRes.json()) as { stepUpActiveUntil?: string | null };
    assert.ok(sessBody.stepUpActiveUntil);

    // 4. Stale step-up (> 5 minutes old) is rejected with 403 STEP_UP_REQUIRED
    await db
      .update(schema.sessions)
      .set({ stepUpVerifiedAt: new Date(Date.now() - 5 * 60 * 1000 - 2_000) })
      .where(eq(schema.sessions.id, admin.sessionId));

    const staleStepUpRes = await req(admin.token, 'POST', `/api/admin/users/${stu.id}/password`, {
      mode: 'temporary',
      reason: 'Resetting password after stale step-up',
    });
    assert.equal(staleStepUpRes.status, 403);
    assert.equal(((await staleStepUpRes.json()) as { code?: string }).code, 'STEP_UP_REQUIRED');

    // Refresh step-up
    const refreshStepUp = await req(
      admin.token,
      'POST',
      '/api/admin/step-up',
      { password: 'AdminTestPassword123!' },
      { 'X-Forwarded-For': '198.51.100.88' }
    );
    assert.equal(refreshStepUp.status, 200);

    // 5. Email change -> notice to OLD email -> revert restores old email + revokes sessions + single use
    sentEmails.length = 0;
    const changeEmailRes = await req(admin.token, 'PATCH', `/api/admin/users/${stu.id}/email`, {
      email: 'budi.new@example.test',
      reason: 'Student requested primary email correction',
    });
    assert.equal(changeEmailRes.status, 200);
    const changeEmailBody = (await changeEmailRes.json()) as Record<string, unknown>;
    assert.equal(JSON.stringify(changeEmailBody).includes('revertCredential'), false);

    // Target's existing session was revoked
    assert.equal(await sessionsRepo.getAndRenewSession(stu.token), null);

    // Notice email sent to OLD email with revert link, and info email sent to NEW email without token
    const oldEmailNotice = sentEmails.find((e) => e.to === 'budi.old@example.test');
    const newEmailInfo = sentEmails.find((e) => e.to === 'budi.new@example.test');
    assert.ok(oldEmailNotice, 'Expected notice sent to old email');
    assert.ok(newEmailInfo, 'Expected informational email sent to new email');
    assert.equal(newEmailInfo.text.includes('revertCredential='), false);
    assert.equal(oldEmailNotice.text.includes('p23-adm1@example.test'), false, 'Admin email must not be exposed');
    assert.ok(oldEmailNotice.text.startsWith('Halo ') || oldEmailNotice.text.includes('24 jam'));

    const emailRevertToken = extractRevertToken(oldEmailNotice.text);

    // Preview endpoint shows masked email without consuming token
    const previewRes = await req(null, 'POST', '/api/auth/revert-credential-change/preview', {
      token: emailRevertToken,
    });
    assert.equal(previewRes.status, 200);
    const previewBody = (await previewRes.json()) as {
      valid: boolean;
      changeKind: string;
      maskedEmail: string;
    };
    assert.equal(previewBody.valid, true);
    assert.equal(previewBody.changeKind, 'email');
    assert.ok(previewBody.maskedEmail.includes('***@'));
    assert.equal(previewBody.maskedEmail.includes('budi.old'), false);

    // User creates a new session and also starts an admin impersonation targeting stu,
    // to verify revert revokes ALL sessions AND clears active impersonations
    const stuSessBeforeRevert = await sessionsRepo.createSession(stu.id);
    await impersonation.startImpersonation({
      sessionId: admin.sessionId,
      adminId: admin.id,
      targetUserId: stu.id,
      mode: 'view',
      reason: 'Inspecting student account before revert',
    });

    // Revert without authentication
    const revertEmailRes = await req(null, 'POST', '/api/auth/revert-credential-change', {
      token: emailRevertToken,
    });
    assert.equal(revertEmailRes.status, 200);
    const revertEmailBody = (await revertEmailRes.json()) as {
      ok: boolean;
      maskedEmail: string;
      changeKind: string;
    };
    assert.equal(revertEmailBody.ok, true);
    assert.equal(revertEmailBody.changeKind, 'email');
    assert.ok(revertEmailBody.maskedEmail.includes('***@'));

    // Email and emailVerified restored
    const [restoredStu] = await db.select().from(schema.users).where(eq(schema.users.id, stu.id));
    assert.equal(restoredStu?.email, 'budi.old@example.test');
    assert.equal(restoredStu?.emailVerified, true);

    // All sessions and impersonations targeting stu were revoked/cleared
    assert.equal(await sessionsRepo.getAndRenewSession(stuSessBeforeRevert.token), null);
    const [adminSessAfterRevert] = await db
      .select()
      .from(schema.sessions)
      .where(eq(schema.sessions.id, admin.sessionId));
    assert.equal(adminSessAfterRevert?.impersonatingUserId, null);

    // Single-use: second revert fails with 410
    const secondRevertRes = await req(null, 'POST', '/api/auth/revert-credential-change', {
      token: emailRevertToken,
    });
    assert.equal(secondRevertRes.status, 410);

    // 6. Password change revert restores original password hash and revokes sessions
    await req(
      admin.token,
      'POST',
      '/api/admin/step-up',
      { password: 'AdminTestPassword123!' },
      { 'X-Forwarded-For': '198.51.100.88' }
    );
    sentEmails.length = 0;
    const pwRes = await req(admin.token, 'POST', `/api/admin/users/${stu.id}/password`, {
      mode: 'set',
      password: 'AdminChosenPassword123!',
      reason: 'Resetting student password per ticket',
    });
    assert.equal(pwRes.status, 200);
    const pwNotice = sentEmails.find((e) => e.to === 'budi.old@example.test');
    assert.ok(pwNotice);
    const pwRevertToken = extractRevertToken(pwNotice.text);

    // Verify new password works before revert, old password does not
    const newLoginBeforeRevert = await req(null, 'POST', '/api/auth/login', {
      identifier: 'budi.old@example.test',
      password: 'AdminChosenPassword123!',
    });
    assert.equal(newLoginBeforeRevert.status, 200);

    const revertPwRes = await req(null, 'POST', '/api/auth/revert-credential-change', {
      token: pwRevertToken,
    });
    assert.equal(revertPwRes.status, 200);

    // Old password works again, new password fails
    const oldLoginAfterRevert = await req(null, 'POST', '/api/auth/login', {
      identifier: 'budi.old@example.test',
      password: 'BudiOriginalPassword123!',
    });
    assert.equal(oldLoginAfterRevert.status, 200);
    const newLoginAfterRevert = await req(null, 'POST', '/api/auth/login', {
      identifier: 'budi.old@example.test',
      password: 'AdminChosenPassword123!',
    });
    assert.equal(newLoginAfterRevert.status, 401);

    // 7. Deactivate -> revert restores status='active'
    sentEmails.length = 0;
    const deactRes = await req(admin.token, 'POST', `/api/admin/users/${stu.id}/deactivate`, {
      reason: 'Suspected compromise temporary lock',
    });
    assert.equal(deactRes.status, 200);
    const deactNotice = sentEmails.find((e) => e.to === 'budi.old@example.test');
    assert.ok(deactNotice);
    const deactRevertToken = extractRevertToken(deactNotice.text);

    const revertDeactRes = await req(null, 'POST', '/api/auth/revert-credential-change', {
      token: deactRevertToken,
    });
    assert.equal(revertDeactRes.status, 200);
    const [activeStu] = await db.select().from(schema.users).where(eq(schema.users.id, stu.id));
    assert.equal(activeStu?.status, 'active');

    // 8. Expired revert token (> 24h) returns 410
    sentEmails.length = 0;
    await req(admin.token, 'PATCH', `/api/admin/users/${stu.id}/email`, {
      email: 'budi.mid@example.test',
      reason: 'Testing expired revert token handling',
    });
    const expNotice = sentEmails.find((e) => e.to === 'budi.old@example.test');
    assert.ok(expNotice);
    const expToken = extractRevertToken(expNotice.text);
    const expTokenHash = security.sha256Hex(expToken);
    await db
      .update(schema.credentialChangeNotices)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(schema.credentialChangeNotices.revertTokenHash, expTokenHash));

    const expiredRevertRes = await req(null, 'POST', '/api/auth/revert-credential-change', {
      token: expToken,
    });
    assert.equal(expiredRevertRes.status, 410);
    assert.equal(((await expiredRevertRes.json()) as { code?: string }).code, 'REVERT_TOKEN_EXPIRED');

    // 9. Revert after user/admin changed email again:
    //    - If old email is free, revert restores old email even after an intermediate change
    //    - If another user claimed the old email in the interim, revert returns 409 REVERT_EMAIL_CONFLICT
    sentEmails.length = 0;
    await req(admin.token, 'PATCH', `/api/admin/users/${stu.id}/email`, {
      email: 'budi.step2@example.test',
      reason: 'First email move before second change',
    });
    const firstMoveNotice = sentEmails.find((e) => e.to === 'budi.mid@example.test');
    assert.ok(firstMoveNotice);
    const firstMoveRevertToken = extractRevertToken(firstMoveNotice.text);

    await req(admin.token, 'PATCH', `/api/admin/users/${stu.id}/email`, {
      email: 'budi.step3@example.test',
      reason: 'Second email move to simulate attacker changing twice',
    });

    // Claim budi.mid@example.test by another user -> conflict 409
    await db
      .update(schema.users)
      .set({ email: 'budi.mid@example.test' })
      .where(eq(schema.users.id, otherUser.id));

    const conflictRevertRes = await req(null, 'POST', '/api/auth/revert-credential-change', {
      token: firstMoveRevertToken,
    });
    assert.equal(conflictRevertRes.status, 409);
    assert.equal(((await conflictRevertRes.json()) as { code?: string }).code, 'REVERT_EMAIL_CONFLICT');

    // Release budi.mid@example.test -> revert succeeds and restores budi.mid@example.test!
    await db
      .update(schema.users)
      .set({ email: 'siti@example.test' })
      .where(eq(schema.users.id, otherUser.id));

    const okAfterSecondMoveRes = await req(null, 'POST', '/api/auth/revert-credential-change', {
      token: firstMoveRevertToken,
    });
    assert.equal(okAfterSecondMoveRes.status, 200);
    const [stuRestoredMid] = await db.select().from(schema.users).where(eq(schema.users.id, stu.id));
    assert.equal(stuRestoredMid?.email, 'budi.mid@example.test');

    // 9b. Full-mode impersonation calling /api/auth/change-password triggers revert notice & revokes target sessions
    const stuSessPreImpPw = await sessionsRepo.createSession(stu.id);
    const startFullRes = await req(admin.token, 'POST', '/api/admin/impersonation/start', {
      userId: stu.id,
      mode: 'full',
      adminPassword: 'AdminTestPassword123!',
      reason: 'Testing full impersonation credential change notice',
    });
    assert.equal(startFullRes.status, 200);

    sentEmails.length = 0;
    const impChangePwRes = await req(admin.token, 'POST', '/api/auth/change-password', {
      newPassword: 'ImpersonatedNewPassword123!',
    });
    assert.equal(impChangePwRes.status, 200);
    assert.equal(await sessionsRepo.getAndRenewSession(stuSessPreImpPw.token), null);
    const impPwNotice = sentEmails.find((e) => e.to === 'budi.mid@example.test');
    assert.ok(impPwNotice, 'Expected revert notice sent on impersonated password change');
    const impPwRevertToken = extractRevertToken(impPwNotice.text);
    const revertImpPwRes = await req(null, 'POST', '/api/auth/revert-credential-change', {
      token: impPwRevertToken,
    });
    assert.equal(revertImpPwRes.status, 200);
    await req(admin.token, 'POST', '/api/admin/impersonation/stop', {});

    // 10. Invalid & unknown tokens
    const badFormatRes = await req(null, 'POST', '/api/auth/revert-credential-change', {
      token: 'short',
    });
    assert.equal(badFormatRes.status, 400);

    const unknownRes = await req(null, 'POST', '/api/auth/revert-credential-change', {
      token: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    assert.equal(unknownRes.status, 404);

    // 11. Rate limiting per token and per IP on revert endpoint
    const rateTestToken = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';
    for (let i = 0; i < 10; i++) {
      const r = await req(
        null,
        'POST',
        '/api/auth/revert-credential-change',
        { token: rateTestToken },
        { 'X-Forwarded-For': `198.51.100.${10 + i}` }
      );
      assert.equal(r.status, 404);
    }
    const perTokenBlocked = await req(
      null,
      'POST',
      '/api/auth/revert-credential-change',
      { token: rateTestToken },
      { 'X-Forwarded-For': '198.51.100.99' }
    );
    assert.equal(perTokenBlocked.status, 429);

    for (let i = 0; i < 20; i++) {
      const tok = `${i.toString(16).padStart(4, '0')}${'a'.repeat(60)}`;
      const r = await req(
        null,
        'POST',
        '/api/auth/revert-credential-change',
        { token: tok },
        { 'X-Forwarded-For': '203.0.113.200' }
      );
      assert.equal(r.status, 404);
    }
    const perIpBlocked = await req(
      null,
      'POST',
      '/api/auth/revert-credential-change',
      { token: 'f'.repeat(64) },
      { 'X-Forwarded-For': '203.0.113.200' }
    );
    assert.equal(perIpBlocked.status, 429);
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
