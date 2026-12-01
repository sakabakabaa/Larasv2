import test from 'node:test';
import assert from 'node:assert/strict';

test('GET /api/admin/courses: admin only, counts without grades or enrollment codes', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'admin-courses-list-test-key';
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
    { id: 'acl-adm', role: 'admin', name: 'Admin', email: 'acl-adm@example.test', initials: 'AD', passwordHash: hashPassword(password) },
    { id: 'acl-lec', role: 'dosen', name: 'Dr. List', email: 'acl-lec@example.test', initials: 'DL', passwordHash: hashPassword(password) },
    { id: 'acl-s1', role: 'mahasiswa', name: 'Student One', email: 'acl-s1@example.test', nim: '30290001', initials: 'S1', passwordHash: hashPassword(password) },
    { id: 'acl-s2', role: 'mahasiswa', name: 'Student Two', email: 'acl-s2@example.test', nim: '30290002', initials: 'S2', passwordHash: hashPassword(password) },
  ]);
  const course = await createCourseRecord({ lecturerId: 'acl-lec', instructorName: 'Dr. List', code: 'ACL101', title: 'Admin List', semester: 'Ganjil 2026/2027' });
  await db.update(schema.courses).set({ selfEnrollMode: 'code_required', enrollCode: 'SECRET1' }).where((await import('drizzle-orm')).eq(schema.courses.id, course.id));
  await db.insert(schema.enrollments).values([
    { id: 'acl-e1', courseId: course.id, studentId: 'acl-s1', status: 'active' },
    { id: 'acl-e2', courseId: course.id, studentId: 'acl-s2', status: 'dropped' },
  ]);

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
    const admin = await login('acl-adm@example.test');
    const lecturer = await login('acl-lec@example.test');
    const student = await login('acl-s1@example.test');

    assert.equal((await fetch(`${base}/api/admin/courses`, { headers: headers(lecturer) })).status, 403);
    assert.equal((await fetch(`${base}/api/admin/courses`, { headers: headers(student) })).status, 403);
    assert.equal((await fetch(`${base}/api/admin/courses`)).status, 401);

    const res = await fetch(`${base}/api/admin/courses`, { headers: headers(admin) });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes('SECRET1'), 'the enrollment code value is never returned');
    const body = JSON.parse(text) as { courses: Array<Record<string, any>> };
    const row = body.courses.find((c) => c.id === course.id)!;
    assert.equal(row.code, 'ACL101');
    assert.equal(row.lecturer.name, 'Dr. List');
    assert.equal(row.studentCount, 1, 'dropped students are not counted');
    assert.deepEqual(row.enrollment, { mode: 'code_required', closesAt: null, codeSet: true });
    assert.equal(row.toGradeCount, 0);
    assert.equal(row.archivedAt, null);
    assert.ok(!('score' in row) && !('grades' in row));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
