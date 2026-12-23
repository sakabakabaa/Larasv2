import test from 'node:test';
import assert from 'node:assert/strict';

test('GET /api/files/:id/download redirects to the signed URL under exactly the access rules of download-url', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, { closeDatabase, getDb, runMigrations }, schema, { createSession }, { eq }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('drizzle-orm'),
  ]);
  await runMigrations();
  const db = getDb();
  const course = (id: string, lecturerId: string) => ({ id, lecturerId, code: id, title: id, instructor: 'L', semester: 'Now', coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: {} });
  await db.insert(schema.users).values([
    { id: 'dl-lec', role: 'dosen', name: 'Lecturer', email: 'dl-lec@example.test', initials: 'L', passwordHash: 'hash', emailVerified: true },
    { id: 'dl-in', role: 'mahasiswa', name: 'In', email: 'dl-in@example.test', nim: 'DL001', initials: 'I', passwordHash: 'hash', emailVerified: true },
    { id: 'dl-out', role: 'mahasiswa', name: 'Out', email: 'dl-out@example.test', nim: 'DL002', initials: 'O', passwordHash: 'hash', emailVerified: true },
  ]);
  await db.insert(schema.courses).values([course('dl-c1', 'dl-lec'), course('dl-c2', 'dl-lec')]);
  await db.insert(schema.enrollments).values([
    { id: 'dl-e1', courseId: 'dl-c1', studentId: 'dl-in', status: 'active' },
    { id: 'dl-e2', courseId: 'dl-c2', studentId: 'dl-out', status: 'active' },
  ]);
  await db.insert(schema.courseFiles).values({ id: 'dl-file', courseId: 'dl-c1', name: 'Notes.txt', kind: 'doc', size: '1 KB', sizeBytes: 10, mimeType: 'text/plain', uploadedAt: 'Now', extractedText: 'notes', tags: [], versions: [], trashed: false });
  await db.insert(schema.courseFiles).values({ id: 'dl-trashed', courseId: 'dl-c1', name: 'Gone.txt', kind: 'doc', size: '1 KB', sizeBytes: 10, mimeType: 'text/plain', uploadedAt: 'Now', extractedText: 'gone', tags: [], versions: [], trashed: true, deletedAt: new Date() });
  const inTok = (await createSession('dl-in')).token;
  const outTok = (await createSession('dl-out')).token;

  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    const get = (route: string, token?: string) => fetch(`${base}${route}`, { redirect: 'manual', headers: token ? { Authorization: `Bearer ${token}` } : {} });

    // allowed: 302 to the same short-lived URL kind the JSON route hands out, never cached
    const ok = await get('/api/files/dl-file/download', inTok);
    assert.equal(ok.status, 302);
    const location = ok.headers.get('location') ?? '';
    assert.ok(location.length > 0);
    assert.equal(ok.headers.get('cache-control'), 'private, no-store');
    const json = (await (await get('/api/files/dl-file/download-url', inTok)).json()) as { signedUrl: string };
    assert.equal(new URL(location, base).pathname.split('/').slice(0, 4).join('/'), new URL(json.signedUrl, base).pathname.split('/').slice(0, 4).join('/'));

    // same denials as the sibling route
    for (const [route, token] of [
      ['/api/files/dl-file', outTok],
      ['/api/files/dl-trashed', inTok],
      ['/api/files/nope', inTok],
    ] as const) {
      const sibling = await get(`${route}/download-url`, token);
      const redirect = await get(`${route}/download`, token);
      assert.equal(redirect.status, sibling.status, route);
      assert.deepEqual(await redirect.json(), await sibling.json(), route);
      assert.equal(redirect.headers.get('location'), null);
    }
    assert.equal((await get('/api/files/dl-file/download', outTok)).status, 403);
    assert.equal((await get('/api/files/dl-trashed/download', inTok)).status, 404);
    assert.equal((await get('/api/files/unknown-id/download', inTok)).status, 404);
    // an activities-only file opens through a finished live class; a lecturer-only one never does
    const file = (id: string, visibility: string) => ({ id, courseId: 'dl-c1', folderId: `dl-folder-${id}`, name: `${id}.txt`, kind: 'doc' as const, size: '1 KB', sizeBytes: 10, mimeType: 'text/plain', uploadedAt: 'Now', extractedText: 'x', tags: [], versions: [], trashed: false, visibility });
    await db.insert(schema.courseFolders).values(['dl-used', 'dl-hidden'].map((id) => ({ id: `dl-folder-${id}`, courseId: 'dl-c1', parentId: null, name: `Folder ${id}`, createdAtLabel: 'Now' })));
    await db.insert(schema.courseFiles).values([file('dl-used', 'activities_only'), file('dl-unused', 'activities_only'), file('dl-hidden', 'lecturer_only')].map((f) => (f.id === 'dl-unused' ? { ...f, folderId: null } : f)));
    await db.insert(schema.liveSessions).values({
      id: 'dl-live', courseId: 'dl-c1', title: 'Done', status: 'completed', scheduledDate: '2026-12-01', startTime: '09:00', joinWindowLabel: '', versions: [],
      elements: ['dl-used', 'dl-hidden'].map((id) => ({ id: `el-${id}`, type: 'image', title: id, mediaUrl: `/api/files/${id}/download` })),
    });
    assert.equal((await get('/api/files/dl-used/download', inTok)).status, 302);
    assert.equal((await get('/api/files/dl-unused/download', inTok)).status, 404);
    assert.equal((await get('/api/files/dl-hidden/download', inTok)).status, 404);
    const workspace = (await (await get('/api/workspace', inTok)).json()) as { files: { id: string }[]; folders: unknown[] };
    assert.deepEqual(workspace.files.map((f) => f.id), ['dl-file']);
    assert.deepEqual(workspace.folders, []);
    // anonymous
    const anon = await get('/api/files/dl-file/download');
    assert.equal(anon.status, 401);
    assert.equal(anon.headers.get('location'), null);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.delete(schema.courseFiles).where(eq(schema.courseFiles.courseId, 'dl-c1'));
    await closeDatabase();
  }
});

test('rewriteSignedUrlOrigin swaps only the origin of a signed URL', async () => {
  const { rewriteSignedUrlOrigin } = await import('../storageService.ts');
  const internal = 'http://gateway/storage/v1/object/sign/larasv2-files/a/b.jpg?token=abc.def&download=b.jpg';
  assert.equal(
    rewriteSignedUrlOrigin(internal, 'https://v2.example.test/'),
    'https://v2.example.test/storage/v1/object/sign/larasv2-files/a/b.jpg?token=abc.def&download=b.jpg',
  );
  assert.equal(rewriteSignedUrlOrigin(internal, undefined), internal);
  assert.equal(rewriteSignedUrlOrigin(internal, '  '), internal);
  assert.equal(rewriteSignedUrlOrigin('/api/files/signed/x', 'https://v2.example.test'), '/api/files/signed/x'); // dev same-origin URLs untouched
});
