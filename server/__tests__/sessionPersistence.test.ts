import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ONE_YEAR_SECONDS = 365 * 24 * 3600;

test('Sessions are always 1-year persistent across reloads, HTTPS/HTTP, legacy rows, and grace-window healing', async (t) => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'session-persistence-test-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { closeDatabase, getDb, runMigrations }, schema, { hashPassword }, sessionsRepo] =
    await Promise.all([
      import('../../server.ts'),
      import('../db/client.ts'),
      import('../db/schema.ts'),
      import('../security.ts'),
      import('../repositories/sessionsRepo.ts'),
    ]);

  await runMigrations();
  const db = getDb();
  const password = 'ValidPass123!';
  await db.insert(schema.appMeta).values({ id: 'workspace_claimed', value: 'true' }).onConflictDoNothing();
  await db.insert(schema.users).values([
    {
      id: 'sp-stu',
      role: 'mahasiswa',
      name: 'Student',
      email: 'sp-stu@example.test',
      nim: '30280001',
      initials: 'ST',
      passwordHash: hashPassword(password),
    },
    {
      id: 'sp-adm',
      role: 'admin',
      name: 'Admin',
      email: 'sp-adm@example.test',
      initials: 'AD',
      passwordHash: hashPassword(password),
    },
  ]);

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDatabase();
  });

  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const signIn = async (
    identifier: string,
    extra: Record<string, unknown> = {},
    headersExtra: Record<string, string> = {}
  ) => {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: {
        'X-Requested-With': 'LarasApp',
        'Content-Type': 'application/json',
        ...headersExtra,
      },
      body: JSON.stringify({ identifier, password, ...extra }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { token: string; sessionExpiresAt: string };
    const cookie = res.headers.get('set-cookie') ?? '';
    return {
      token: body.token,
      cookie,
      lifetimeMs: new Date(body.sessionExpiresAt).getTime() - Date.now(),
    };
  };
  const near = (actual: number, expected: number) => Math.abs(actual - expected) < 5 * 60 * 1000;
  const maxAgeSeconds = (cookie: string) => Number(/Max-Age=(\d+)/.exec(cookie)?.[1] ?? NaN);

  // 1. Every sign-in (student, admin, or legacy keepSignedIn payloads) gets a 1-year persistent session
  for (const [id, extra] of [
    ['sp-stu@example.test', {}],
    ['sp-stu@example.test', { keepSignedIn: false }],
    ['sp-stu@example.test', { keepSignedIn: true }],
    ['sp-stu@example.test', { keepSignedIn: 'yes' }],
    ['sp-adm@example.test', {}],
  ] as Array<[string, Record<string, unknown>]>) {
    const signed = await signIn(id, extra);
    assert.ok(near(signed.lifetimeMs, 365 * DAY));
    assert.equal(maxAgeSeconds(signed.cookie), ONE_YEAR_SECONDS);
    assert.match(signed.cookie, /\bHttpOnly\b/);
    assert.match(signed.cookie, /\bSameSite=Lax\b/);
    assert.doesNotMatch(signed.cookie, /\bSecure\b/);
  }

  // 2. HTTPS forwarded requests emit Secure; SameSite=None; Partitioned with Max-Age=31536000
  const httpsSigned = await signIn('sp-stu@example.test', {}, { 'X-Forwarded-Proto': 'https' });
  assert.equal(maxAgeSeconds(httpsSigned.cookie), ONE_YEAR_SECONDS);
  assert.match(httpsSigned.cookie, /\bHttpOnly\b/);
  assert.match(httpsSigned.cookie, /\bSecure\b/);
  assert.match(httpsSigned.cookie, /\bSameSite=None\b/);
  assert.match(httpsSigned.cookie, /\bPartitioned\b/);

  // 3. Reload survival: GET /api/auth/session with only Cookie restores the session and emits Max-Age=31536000
  const reloadRes = await fetch(`${base}/api/auth/session`, {
    headers: { Cookie: `larasv2_session=${encodeURIComponent(httpsSigned.token)}` },
  });
  assert.equal(reloadRes.status, 200);
  const reloadBody = (await reloadRes.json()) as {
    authenticated: boolean;
    token?: string;
    user?: { email: string };
  };
  assert.equal(reloadBody.authenticated, true);
  assert.equal(reloadBody.user?.email, 'sp-stu@example.test');
  assert.equal(reloadBody.token, httpsSigned.token);
  assert.equal(maxAgeSeconds(reloadRes.headers.get('set-cookie') ?? ''), ONE_YEAR_SECONDS);

  // 4. Legacy pre-deploy short-lived session row auto-upgrades to 1 year on next HTTP request
  const legacySession = await sessionsRepo.createSession('sp-stu');
  await db
    .update(schema.sessions)
    .set({ expiresAt: new Date(Date.now() + 6 * HOUR) })
    .where(eq(schema.sessions.id, legacySession.id));

  const upgradedRes = await fetch(`${base}/api/auth/session`, {
    headers: { Cookie: `larasv2_session=${encodeURIComponent(legacySession.token)}` },
  });
  assert.equal(upgradedRes.status, 200);
  const upgradedBody = (await upgradedRes.json()) as {
    authenticated: boolean;
    token?: string;
    sessionExpiresAt?: string;
  };
  assert.equal(upgradedBody.authenticated, true);
  assert.ok(upgradedBody.token && upgradedBody.token !== legacySession.token);
  assert.ok(upgradedBody.sessionExpiresAt);
  assert.ok(near(new Date(upgradedBody.sessionExpiresAt).getTime() - Date.now(), 365 * DAY));
  assert.equal(maxAgeSeconds(upgradedRes.headers.get('set-cookie') ?? ''), ONE_YEAR_SECONDS);

  // 5. Grace-window Bearer + fresher Cookie heals via X-Session-Token immediately
  const oldGraceToken = legacySession.token;
  const freshCookieToken = upgradedBody.token!;
  const healRes = await fetch(`${base}/api/auth/session`, {
    headers: {
      Authorization: `Bearer ${oldGraceToken}`,
      Cookie: `larasv2_session=${encodeURIComponent(freshCookieToken)}`,
      'X-Requested-With': 'LarasApp',
    },
  });
  assert.equal(healRes.status, 200);
  assert.equal(healRes.headers.get('X-Session-Token'), freshCookieToken);
  const healBody = (await healRes.json()) as { authenticated: boolean; token?: string };
  assert.equal(healBody.authenticated, true);
  assert.equal(healBody.token, freshCookieToken);
});
