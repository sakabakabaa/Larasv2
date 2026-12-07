import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import {
  SlidingWindowRateLimiter,
  LOGIN_RATE_LIMIT_MAX,
  LOGIN_RATE_LIMIT_WINDOW_MS,
  extractTrustedClientIp,
  isCloudflareIp,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../security.ts';
import {
  RECOVERY_SNOOZE_MS,
  clearRecoverySnooze,
  isRecoveryPromptSnoozed,
  snoozeRecoveryPrompt,
  type MinimalStorage,
} from '../../src/utils/recoverySnooze.ts';
import { closeDatabase, getDb, runMigrations } from '../db/client.ts';
import { resetTokens, sessions, users } from '../db/schema.ts';
import * as sessionsRepo from '../repositories/sessionsRepo.ts';
import * as usersRepo from '../repositories/usersRepo.ts';

// Ensure DB tests always use isolated in-memory Postgres so they never collide with .data/pgdata
process.env.PGLITE_DATA_DIR = 'memory://';
delete process.env.DATABASE_URL;

// ==========================================
// 1. RATE LIMITER (300 attempts / 5 min per IP and per identifier)
// ==========================================
test('SlidingWindowRateLimiter enforces 300 attempts per 5 minutes independently per key and resets after window', () => {
  let now = 1_700_000_000_000;
  const limiter = new SlidingWindowRateLimiter(() => now);

  for (let i = 0; i < 300; i++) {
    const res = limiter.consumeAll(
      ['ip:203.0.113.5', 'id:student@larasv2.test'],
      LOGIN_RATE_LIMIT_MAX,
      LOGIN_RATE_LIMIT_WINDOW_MS
    );
    assert.equal(res.allowed, true, `attempt ${i + 1} should be allowed`);
  }

  // 301st attempt on same IP + identifier must be rejected
  const blockedSame = limiter.consumeAll(
    ['ip:203.0.113.5', 'id:student@larasv2.test'],
    LOGIN_RATE_LIMIT_MAX,
    LOGIN_RATE_LIMIT_WINDOW_MS
  );
  assert.equal(blockedSame.allowed, false);
  assert.ok(blockedSame.retryAfterSeconds > 0);

  // Same IP with a DIFFERENT identifier is still blocked because IP hit 300
  const blockedIp = limiter.consumeAll(
    ['ip:203.0.113.5', 'id:other@larasv2.test'],
    LOGIN_RATE_LIMIT_MAX,
    LOGIN_RATE_LIMIT_WINDOW_MS
  );
  assert.equal(blockedIp.allowed, false);

  // DIFFERENT IP with the SAME identifier is still blocked because identifier hit 300
  const blockedId = limiter.consumeAll(
    ['ip:198.51.100.8', 'id:student@larasv2.test'],
    LOGIN_RATE_LIMIT_MAX,
    LOGIN_RATE_LIMIT_WINDOW_MS
  );
  assert.equal(blockedId.allowed, false);

  // Unrelated IP + identifier is unaffected
  const unrelated = limiter.consumeAll(
    ['ip:198.51.100.8', 'id:other@larasv2.test'],
    LOGIN_RATE_LIMIT_MAX,
    LOGIN_RATE_LIMIT_WINDOW_MS
  );
  assert.equal(unrelated.allowed, true);

  // Advance clock past 5 minutes -> window resets
  now += LOGIN_RATE_LIMIT_WINDOW_MS + 1;
  const afterWindow = limiter.consumeAll(
    ['ip:203.0.113.5', 'id:student@larasv2.test'],
    LOGIN_RATE_LIMIT_MAX,
    LOGIN_RATE_LIMIT_WINDOW_MS
  );
  assert.equal(afterWindow.allowed, true);
});

// ==========================================
// 2. TRUSTED CLIENT IP EXTRACTION
// ==========================================
test('extractTrustedClientIp ignores leftmost spoofed X-Forwarded-For and picks the configured proxy hop', () => {
  // Single trusted proxy (default): client spoofed 1.2.3.4, our proxy appended real client 198.51.100.42
  assert.equal(
    extractTrustedClientIp({
      forwardedFor: '1.2.3.4, 198.51.100.42',
      remoteAddress: '10.0.0.1',
      trustedProxyCount: 1,
    }),
    '198.51.100.42'
  );

  // Two trusted proxies (e.g. CDN -> ingress): spoofed 1.2.3.4, real client 198.51.100.42, CDN 172.16.0.9
  assert.equal(
    extractTrustedClientIp({
      forwardedFor: '1.2.3.4, 198.51.100.42, 172.16.0.9',
      remoteAddress: '10.0.0.1',
      trustedProxyCount: 2,
    }),
    '198.51.100.42'
  );

  // Zero trusted proxies: ignore X-Forwarded-For completely and use socket remoteAddress (strip ::ffff:)
  assert.equal(
    extractTrustedClientIp({
      forwardedFor: '1.2.3.4, 198.51.100.42',
      remoteAddress: '::ffff:203.0.113.9',
      trustedProxyCount: 0,
    }),
    '203.0.113.9'
  );

  // Insufficient hops in header -> fall back safely to remoteAddress
  assert.equal(
    extractTrustedClientIp({
      forwardedFor: '198.51.100.42',
      remoteAddress: '::ffff:10.0.0.5',
      trustedProxyCount: 3,
    }),
    '10.0.0.5'
  );
});

test('extractTrustedClientIp resolves the real visitor behind Cloudflare, but not for direct clients', () => {
  // Visitor 198.51.100.42 -> Cloudflare edge 172.68.1.1 -> Traefik appends the edge address
  assert.equal(
    extractTrustedClientIp({
      forwardedFor: '198.51.100.42, 172.68.1.1',
      remoteAddress: '10.0.0.1',
      trustedProxyCount: 1,
    }),
    '198.51.100.42'
  );
  // A spoofed leftmost value is still ignored behind Cloudflare
  assert.equal(
    extractTrustedClientIp({
      forwardedFor: '1.2.3.4, 198.51.100.42, 172.68.1.1',
      remoteAddress: '10.0.0.1',
      trustedProxyCount: 1,
    }),
    '198.51.100.42'
  );
  // Direct (non-Cloudflare) client: unchanged
  assert.equal(
    extractTrustedClientIp({
      forwardedFor: '1.2.3.4, 198.51.100.42',
      remoteAddress: '10.0.0.1',
      trustedProxyCount: 1,
    }),
    '198.51.100.42'
  );
  assert.equal(isCloudflareIp('172.68.1.1'), true);
  assert.equal(isCloudflareIp('2606:4700::1111'), true);
  assert.equal(isCloudflareIp('198.51.100.42'), false);
});

// ==========================================
// 3. STUDENT RECOVERY EMAIL 3-DAY LOCAL SNOOZE
// ==========================================
test('recoverySnooze snoozes per user for 3 days and expires automatically', () => {
  const store = new Map<string, string>();
  const mockStorage: MinimalStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => {
      store.set(k, v);
    },
    removeItem: (k) => {
      store.delete(k);
    },
  };

  const t0 = 1_700_000_000_000;
  assert.equal(isRecoveryPromptSnoozed('stu-1', mockStorage, t0), false);

  snoozeRecoveryPrompt('stu-1', mockStorage, t0);
  assert.equal(isRecoveryPromptSnoozed('stu-1', mockStorage, t0 + 1000), true);
  assert.equal(isRecoveryPromptSnoozed('stu-2', mockStorage, t0 + 1000), false);

  // Still snoozed right before 3 days
  assert.equal(isRecoveryPromptSnoozed('stu-1', mockStorage, t0 + RECOVERY_SNOOZE_MS - 1), true);

  // Expired after 3 days
  assert.equal(isRecoveryPromptSnoozed('stu-1', mockStorage, t0 + RECOVERY_SNOOZE_MS + 1), false);

  // Explicit clear works
  snoozeRecoveryPrompt('stu-1', mockStorage, t0);
  clearRecoverySnooze('stu-1', mockStorage);
  assert.equal(isRecoveryPromptSnoozed('stu-1', mockStorage, t0 + 1000), false);
});

// ==========================================
// 4. DB-BACKED RESET TOKEN RACES, EXPIRY, FAILURE RELEASE, HASHING, SESSIONS & EMAIL VERIFICATION
// ==========================================
test('reset token claim race, expiry, release-on-failure, session rotation, and verified recovery email', async (t) => {
  await runMigrations();
  t.after(async () => {
    await closeDatabase();
  });

  const db = getDb();
  const initialHash = hashPassword('InitialPass123!');
  await db.insert(users).values({
    id: 'test-stu-001',
    role: 'mahasiswa',
    name: 'Test Student',
    email: 'test.student@larasv2.test',
    nim: '230999001',
    initials: 'TS',
    language: 'en',
    passwordHash: initialHash,
    passwordHashAlgo: 'scrypt',
    mustChangePassword: false,
    emailVerified: false,
    recoveryEmail: null,
    recoveryEmailVerified: false,
  });

  await t.test('reset token is stored hashed and never in plaintext', async () => {
    const created = await sessionsRepo.createResetToken('test-stu-001', {
      oneTimeByLecturer: true,
      issuedBy: 'Dr. Elena Rostova',
    });
    const rows = await db
      .select()
      .from(resetTokens)
      .where(eq(resetTokens.id, created.id))
      .limit(1);
    assert.equal(rows.length, 1);
    assert.notEqual(rows[0].id, created.token);
    assert.equal(rows[0].tokenHash, sha256Hex(created.token));
  });

  await t.test('two simultaneous reset token claims: exactly 1 succeeds, the other gets 410', async () => {
    const created = await sessionsRepo.createResetToken('test-stu-001', {
      oneTimeByLecturer: true,
      issuedBy: 'Dr. Elena Rostova',
    });

    // Also create an active session that must be revoked on successful reset
    const activeSess = await sessionsRepo.createSession('test-stu-001');

    const [r1, r2] = await Promise.all([
      sessionsRepo.consumeResetTokenAndSetPassword(created.token, 'RacePassOne123!'),
      sessionsRepo.consumeResetTokenAndSetPassword(created.token, 'RacePassTwo123!'),
    ]);

    const successes = [r1, r2].filter((r) => r.ok);
    const gone = [r1, r2].filter((r) => !r.ok && r.status === 410);
    assert.equal(successes.length, 1, 'exactly one concurrent claim must succeed');
    assert.equal(gone.length, 1, 'the losing concurrent claim must receive 410');

    // All existing sessions for the user must be revoked after password reset
    const sessAfter = await sessionsRepo.getAndRenewSession(activeSess.token);
    assert.equal(sessAfter, null, 'sessions must be revoked after password reset');
  });

  await t.test('expired reset token (past 30 minutes) returns 410', async () => {
    const created = await sessionsRepo.createResetToken('test-stu-001', {
      oneTimeByLecturer: false,
    });
    const past30m = new Date(created.expiresAt.getTime() + 1_000);
    const res = await sessionsRepo.consumeResetTokenAndSetPassword(
      created.token,
      'ExpiredAttempt123!',
      { now: past30m }
    );
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.status, 410);
    }
  });

  await t.test('failed password update releases the claimed reset token so retry succeeds', async () => {
    const created = await sessionsRepo.createResetToken('test-stu-001', {
      oneTimeByLecturer: true,
      issuedBy: 'Dr. Elena Rostova',
    });

    await assert.rejects(
      () =>
        sessionsRepo.consumeResetTokenAndSetPassword(created.token, 'RetryPass123!', {
          applyPasswordUpdate: async () => {
            throw new Error('simulated transient DB failure');
          },
        }),
      /simulated transient DB failure/
    );

    // Token must have been released (used = false)
    const [rowAfterFail] = await db
      .select()
      .from(resetTokens)
      .where(eq(resetTokens.id, created.id))
      .limit(1);
    assert.equal(rowAfterFail.used, false);

    // Subsequent valid retry succeeds and sets password
    const retryRes = await sessionsRepo.consumeResetTokenAndSetPassword(
      created.token,
      'RecoveredPass123!'
    );
    assert.equal(retryRes.ok, true);

    const updatedUser = await usersRepo.findUserById('test-stu-001');
    assert.ok(updatedUser);
    assert.ok(updatedUser.passwordHash);
    assert.equal(verifyPassword('RecoveredPass123!', updatedUser.passwordHash, 'scrypt'), true);
  });

  await t.test('session renews silently with token rotation, 30s grace window, and server-side logout revocation', async () => {
    const t0 = new Date('2026-01-01T00:00:00.000Z');
    const created = await sessionsRepo.createSession('test-stu-001', { now: t0 });
    const oldToken = created.token;

    // Immediately after creation: valid, no rotation yet
    const immediate = await sessionsRepo.getAndRenewSession(oldToken, {
      now: new Date(t0.getTime() + 60_000),
    });
    assert.ok(immediate);
    assert.equal(immediate.rotated, false);

    // Past 15 minutes with rotate: false (used by WebSocket auth): valid, does NOT rotate token
    const tRotate = new Date(t0.getTime() + sessionsRepo.SESSION_RENEW_INTERVAL_MS + 5_000);
    const wsCheck = await sessionsRepo.getAndRenewSession(oldToken, {
      now: tRotate,
      rotate: false,
    });
    assert.ok(wsCheck);
    assert.equal(wsCheck.rotated, false);
    assert.equal(wsCheck.session.token, oldToken);

    // Past 15 minutes with default rotate: true: rotates token and extends sliding expiry
    const renewed = await sessionsRepo.getAndRenewSession(oldToken, { now: tRotate });
    assert.ok(renewed);
    assert.equal(renewed.rotated, true);
    assert.notEqual(renewed.session.token, oldToken);
    assert.ok(renewed.session.expiresAt.getTime() > created.expiresAt.getTime());

    // Old token still works during the 30-second grace window
    const duringGrace = await sessionsRepo.getAndRenewSession(oldToken, {
      now: new Date(tRotate.getTime() + 10_000),
    });
    assert.ok(duringGrace);

    // Old token is rejected once the 30-second grace window passes
    const afterGrace = await sessionsRepo.getAndRenewSession(oldToken, {
      now: new Date(tRotate.getTime() + 35_000),
    });
    assert.equal(afterGrace, null);

    // New token remains valid until logout revokes it server-side
    const newValid = await sessionsRepo.getAndRenewSession(renewed.session.token, {
      now: new Date(tRotate.getTime() + 35_000),
    });
    assert.ok(newValid);

    await sessionsRepo.deleteSession(renewed.session.token);
    const afterLogout = await sessionsRepo.getAndRenewSession(renewed.session.token, {
      now: new Date(tRotate.getTime() + 36_000),
    });
    assert.equal(afterLogout, null);

    // Verify no sessions remain in DB
    const remaining = await db.select().from(sessions).where(eq(sessions.userId, 'test-stu-001'));
    assert.equal(remaining.length, 0);
  });

  await t.test('recovery email cannot be used for resets until verified by link, and verification link is single-use', async () => {
    await usersRepo.setPendingRecoveryEmail('test-stu-001', 'student.personal@example.com');

    // Unverified recovery email must NOT resolve for forgot-password
    const beforeVerify = await usersRepo.findUserForVerifiedEmailReset('student.personal@example.com');
    assert.equal(beforeVerify, null);

    const verif = await sessionsRepo.createEmailVerificationToken(
      'test-stu-001',
      'student.personal@example.com',
      'recovery_email'
    );

    const consumed = await sessionsRepo.consumeEmailVerificationToken(verif.token);
    assert.equal(consumed.ok, true);

    // Now verified recovery email resolves for forgot-password
    const afterVerify = await usersRepo.findUserForVerifiedEmailReset('student.personal@example.com');
    assert.ok(afterVerify);
    assert.equal(afterVerify.user.id, 'test-stu-001');
    assert.equal(afterVerify.user.recoveryEmailVerified, true);
    assert.equal(afterVerify.deliveryEmail, 'student.personal@example.com');

    // Reusing the same verification link returns 410
    const reused = await sessionsRepo.consumeEmailVerificationToken(verif.token);
    assert.equal(reused.ok, false);
    if (!reused.ok) {
      assert.equal(reused.status, 410);
    }
  });
});
