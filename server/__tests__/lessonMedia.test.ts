import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('lesson media: /media/lessons is served to signed-in users only, from LESSON_MEDIA_DIR, with ranges and no way out of the directory', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;
  delete process.env.LESSON_MEDIA_DIR;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { hashPassword }, { isSafeBuilderUrl, validateBuilderText }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../security.ts'),
    import('../../src/shared/publishIssues.ts'),
  ]);

  // the importer's path is an accepted media URL for the builder, nothing that climbs out of it is
  assert.equal(isSafeBuilderUrl('/media/lessons/abc/abc.mp4'), true);
  assert.equal(isSafeBuilderUrl('/media/lessons/../secret.mp4'), false);
  assert.equal(isSafeBuilderUrl('/media/other/abc.mp4'), false);
  assert.equal(validateBuilderText([{ id: 'v', type: 'video', mediaUrl: '/media/lessons/abc/abc.mp4' }]), null);
  assert.match(validateBuilderText([{ id: 'v', type: 'video', mediaUrl: '/media/lessons/../x.mp4' }]) ?? '', /mediaUrl/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lesson-media-test-'));
  const media = path.join(dir, 'media');
  fs.mkdirSync(path.join(media, 'abc'), { recursive: true });
  fs.mkdirSync(path.join(media, '.hidden'), { recursive: true });
  const bytes = Buffer.from('0123456789abcdefghij');
  fs.writeFileSync(path.join(media, 'abc', 'abc.mp4'), bytes);
  fs.writeFileSync(path.join(media, 'abc', 'notes.txt'), 'not media');
  fs.writeFileSync(path.join(media, '.hidden', 'x.mp4'), 'hidden');
  fs.writeFileSync(path.join(dir, 'secret.mp4'), 'outside the media directory');

  await runMigrations();
  const db = getDb();
  const password = 'ValidPass123!';
  await db.insert(schema.appMeta).values({ id: 'workspace_claimed', value: 'true' });
  await db.insert(schema.users).values({ id: 'media-stu', role: 'mahasiswa', name: 'Media Student', email: 'media-stu@example.test', nim: 'MED001', initials: 'MS', passwordHash: hashPassword(password) });

  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'LarasApp', 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'media-stu@example.test', password }),
    });
    assert.equal(login.status, 200);
    const token = ((await login.json()) as { token: string }).token;
    const authed = (route: string, init: RequestInit = {}) =>
      fetch(`${base}${route}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });

    // unset: disabled (404) for a signed-in user, 401 without a session
    assert.equal((await authed('/media/lessons/abc/abc.mp4')).status, 404);
    assert.equal((await fetch(`${base}/media/lessons/abc/abc.mp4`)).status, 401);

    process.env.LESSON_MEDIA_DIR = media;
    // anonymous: still 401, the file is not revealed
    const anon = await fetch(`${base}/media/lessons/abc/abc.mp4`);
    assert.equal(anon.status, 401);
    assert.ok(!(await anon.text()).includes('0123456789'));

    // signed in: the file, with private cache headers
    const ok = await authed('/media/lessons/abc/abc.mp4');
    assert.equal(ok.status, 200);
    assert.deepEqual(Buffer.from(await ok.arrayBuffer()), bytes);
    assert.match(ok.headers.get('cache-control') ?? '', /private/);
    assert.equal(ok.headers.get('accept-ranges'), 'bytes');
    assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
    assert.match(ok.headers.get('content-type') ?? '', /video\/mp4/);

    // a Range request is answered with 206 and just those bytes (seeking in a <video>)
    const part = await authed('/media/lessons/abc/abc.mp4', { headers: { Range: 'bytes=5-9' } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get('content-range'), 'bytes 5-9/20');
    assert.equal(Buffer.from(await part.arrayBuffer()).toString(), '56789');

    // nothing else is reachable: traversal (several encodings), dotfiles, non-media types, directories, listings, other methods
    for (const route of [
      '/media/lessons/%2e%2e%2fsecret.mp4',
      '/media/lessons/abc%2f..%2f..%2fsecret.mp4',
      '/media/lessons/abc/%2e%2e/%2e%2e/secret.mp4',
      '/media/lessons/..%5csecret.mp4',
      '/media/lessons/%00abc.mp4',
      '/media/lessons/.hidden/x.mp4',
      '/media/lessons/abc/notes.txt',
      '/media/lessons/abc/',
      '/media/lessons/abc',
      '/media/lessons/',
      '/media/lessons/abc/missing.mp4',
    ]) {
      const res = await authed(route);
      assert.equal(res.status, 404, `${route} -> ${res.status}`);
      assert.ok(!(await res.text()).includes('outside the media directory'));
    }
    assert.equal((await authed('/media/lessons/abc/abc.mp4', { method: 'POST' })).status, 404);

    // a missing directory behaves like unset
    process.env.LESSON_MEDIA_DIR = path.join(dir, 'does-not-exist');
    assert.equal((await authed('/media/lessons/abc/abc.mp4')).status, 404);
  } finally {
    delete process.env.LESSON_MEDIA_DIR;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
