import test from 'node:test';
import assert from 'node:assert/strict';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

test('Keep me signed in: session lifetime and cookie depend on the flag and the role', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'session-persistence-test-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations }, schema, { hashPassword }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../security.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const password = 'ValidPass123!';
  await db.insert(schema.appMeta).values({ id: 'workspace_claimed', value: 'true' }).onConflictDoNothing();
  await db.insert(schema.users).values([
    { id: 'sp-stu', role: 'mahasiswa', name: 'Student', email: 'sp-stu@example.test', nim: '30280001', initials: 'ST', passwordHash: hashPassword(password) },
    { id: 'sp-adm', role: 'admin', name: 'Admin', email: 'sp-adm@example.test', initials: 'AD', passwordHash: hashPassword(password) },
  ]);

  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    const signIn = async (identifier: string, extra: Record<string, unknown>) => {
      const res = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'X-Requested-With': 'LarasApp', 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password, ...extra }),
      });
      assert.equal(res.status, 200);
      const body = (await res.json()) as { sessionExpiresAt: string };
      const cookie = res.headers.get('set-cookie') ?? '';
      return { cookie, lifetimeMs: new Date(body.sessionExpiresAt).getTime() - Date.now() };
    };
    const near = (actual: number, expected: number) => Math.abs(actual - expected) < 5 * 60 * 1000;
    const maxAgeSeconds = (cookie: string) => Number(/Max-Age=(\d+)/.exec(cookie)?.[1] ?? NaN);

    // Not kept: a browser-session cookie (no Max-Age) and a 12 hour server expiry.
    const ephemeral = await signIn('sp-stu@example.test', { keepSignedIn: false });
    assert.ok(!/Max-Age/i.test(ephemeral.cookie), 'no Max-Age when not kept signed in');
    assert.ok(near(ephemeral.lifetimeMs, 12 * HOUR));

    // Kept: 30 days, persistent cookie.
    const kept = await signIn('sp-stu@example.test', { keepSignedIn: true });
    assert.ok(near(kept.lifetimeMs, 30 * DAY));
    assert.ok(Math.abs(maxAgeSeconds(kept.cookie) - 30 * 24 * 3600) < 300);

    // Older clients that send no flag keep the persistent behaviour.
    const legacy = await signIn('sp-stu@example.test', {});
    assert.ok(near(legacy.lifetimeMs, 30 * DAY));

    // A non-boolean flag does not count as "keep".
    const junk = await signIn('sp-stu@example.test', { keepSignedIn: 'yes' });
    assert.ok(near(junk.lifetimeMs, 12 * HOUR));

    // Admin is capped at 7 days even when kept signed in.
    const admin = await signIn('sp-adm@example.test', { keepSignedIn: true });
    assert.ok(near(admin.lifetimeMs, 7 * DAY));
    assert.ok(Math.abs(maxAgeSeconds(admin.cookie) - 7 * 24 * 3600) < 300);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
