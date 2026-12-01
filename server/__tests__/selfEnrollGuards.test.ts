import test from 'node:test';
import assert from 'node:assert/strict';

test('Self-enrollment guards: code check, guess rate limit, removed students and settings validation', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'self-enroll-guards-test-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations }, schema, { hashPassword }, { createCourseRecord }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../security.ts'),
    import('../repositories/coursesRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const password = 'ValidPass123!';
  await db.insert(schema.appMeta).values({ id: 'workspace_claimed', value: 'true' }).onConflictDoNothing();
  await db.insert(schema.users).values([
    { id: 'seg-lec', role: 'dosen', name: 'Dr. Guard', email: 'seg-lec@example.test', initials: 'DG', passwordHash: hashPassword(password) },
    { id: 'seg-s1', role: 'mahasiswa', name: 'Student One', email: 'seg-s1@example.test', nim: '30260001', initials: 'S1', passwordHash: hashPassword(password) },
    { id: 'seg-s2', role: 'mahasiswa', name: 'Student Two', email: 'seg-s2@example.test', nim: '30260002', initials: 'S2', passwordHash: hashPassword(password) },
    { id: 'seg-s3', role: 'mahasiswa', name: 'Student Three', email: 'seg-s3@example.test', nim: '30260003', initials: 'S3', passwordHash: hashPassword(password) },
  ]);
  const course = await createCourseRecord({ lecturerId: 'seg-lec', instructorName: 'Dr. Guard', code: 'SEG101', title: 'Guards', semester: 'Ganjil 2026/2027' });

  const server = app.listen(0);
  try {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = `http://127.0.0.1:${address.port}`;
    const headers = (token?: string) => ({
      'X-Requested-With': 'LarasApp',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    });
    const login = async (identifier: string) => {
      const res = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: headers(), body: JSON.stringify({ identifier, password }) });
      assert.equal(res.status, 200);
      return ((await res.json()) as { token: string }).token;
    };
    const lec = await login('seg-lec@example.test');
    const s1 = await login('seg-s1@example.test');
    const s2 = await login('seg-s2@example.test');
    const s3 = await login('seg-s3@example.test');

    const settings = (body: unknown) =>
      fetch(`${base}/api/courses/${course.id}/enrollment-settings`, { method: 'PATCH', headers: headers(lec), body: JSON.stringify(body) });
    const enroll = (token: string, enrollCode?: string) =>
      fetch(`${base}/api/courses/${course.id}/self-enroll`, { method: 'POST', headers: headers(token), body: JSON.stringify({ enrollCode }) });

    // Settings validation
    assert.equal((await settings({ selfEnrollMode: 'code_required', enrollCode: 'ABC123' })).status, 200);
    assert.equal((await settings({ enrollClosesAt: 'not-a-date' })).status, 400);
    assert.equal((await settings({ sectionCapacities: [{ sectionId: 'x', capacity: 0 }] })).status, 400);
    assert.equal((await settings({ sectionCapacities: [{ sectionId: 'x', capacity: 'many' as unknown as number }] })).status, 400);

    // Code check (case-insensitive) and success
    const wrong = await enroll(s1, 'WRONG1');
    assert.equal(wrong.status, 403);
    assert.equal(((await wrong.json()) as { code: string }).code, 'invalid_enroll_code');
    assert.equal((await enroll(s1, 'abc123')).status, 201);

    // A student the lecturer removed cannot re-enrol themselves
    await settings({ selfEnrollMode: 'open' });
    await db.insert(schema.enrollments).values({ id: 'seg-enr-dropped', courseId: course.id, studentId: 'seg-s2', status: 'dropped' });
    const removed = await enroll(s2);
    assert.equal(removed.status, 403);
    assert.equal(((await removed.json()) as { code: string }).code, 'enrollment_removed');

    // Guess limit: the 11th attempt in the window is rejected with 429
    await settings({ selfEnrollMode: 'code_required' });
    let last = 0;
    for (let i = 0; i < 11; i += 1) last = (await enroll(s3, `BAD${i}`)).status;
    assert.equal(last, 429);
  } finally {
    server.close();
  }
});
