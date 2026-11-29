import test from 'node:test';
import assert from 'node:assert/strict';

test('production never offers the public workspace bootstrap unless explicitly enabled', async () => {
  const saved = {
    NODE_ENV: process.env.NODE_ENV,
    ALLOW: process.env.ALLOW_PUBLIC_BOOTSTRAP,
    DEMO: process.env.DEMO_LECTURER_PASSWORD,
  };
  delete process.env.DEMO_LECTURER_PASSWORD;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.ALLOW_PUBLIC_BOOTSTRAP;
    const { isWorkspaceClaimed } = await import('../repositories/usersRepo.ts');
    // Returns before touching the database, so an empty production database is still "claimed".
    assert.equal(await isWorkspaceClaimed(), true);
    process.env.ALLOW_PUBLIC_BOOTSTRAP = 'false';
    assert.equal(await isWorkspaceClaimed(), true);
  } finally {
    for (const [key, value] of [
      ['NODE_ENV', saved.NODE_ENV],
      ['ALLOW_PUBLIC_BOOTSTRAP', saved.ALLOW],
      ['DEMO_LECTURER_PASSWORD', saved.DEMO],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
