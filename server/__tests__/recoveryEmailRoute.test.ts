import test from 'node:test';
import assert from 'node:assert/strict';

test('POST /api/auth/recovery-email accepts both email and legacy recoveryEmail fields', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;
  const [{ app }, dbClient, schema, { createSession }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);
  let server: ReturnType<typeof app.listen> | undefined;
  try {
    await dbClient.runMigrations();
    const db = dbClient.getDb();
    await db.insert(schema.users).values({
      id: 'rec-user-1',
      role: 'mahasiswa',
      name: 'Recovery Student',
      email: 'rec.student@larasv2.test',
      nim: '2400001',
      initials: 'RS',
    });
    const session = await createSession('rec-user-1');
    server = app.listen(0);
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const url = `http://127.0.0.1:${addr.port}/api/auth/recovery-email`;
    const headers = {
      'X-Requested-With': 'LarasApp',
      Authorization: `Bearer ${session.token}`,
      'Content-Type': 'application/json',
    };

    const invalidRes = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: 'not-an-email' }),
    });
    assert.equal(invalidRes.status, 400);

    const emailRes = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email: 'Backup.One@Example.Test' }),
    });
    assert.equal(emailRes.status, 200);
    const emailJson = (await emailRes.json()) as {
      verificationSent: boolean;
      user: { recoveryEmail?: string | null; recoveryEmailVerified?: boolean };
    };
    assert.equal(emailJson.verificationSent, true);
    assert.equal(emailJson.user.recoveryEmail, 'backup.one@example.test');
    assert.equal(emailJson.user.recoveryEmailVerified, false);

    const compatRes = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ recoveryEmail: 'Legacy.Compat@Example.Test' }),
    });
    assert.equal(compatRes.status, 200);
    const compatJson = (await compatRes.json()) as {
      verificationSent: boolean;
      user: { recoveryEmail?: string | null; recoveryEmailVerified?: boolean };
    };
    assert.equal(compatJson.verificationSent, true);
    assert.equal(compatJson.user.recoveryEmail, 'legacy.compat@example.test');
  } finally {
    if (server) {
      await new Promise<void>((resolve, reject) =>
        server!.close((err) => (err ? reject(err) : resolve()))
      );
    }
    await dbClient.closeDatabase();
  }
});
