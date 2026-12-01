import test from 'node:test';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';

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

    // Optional class selection & studentsChooseClass guards
    await db.insert(schema.users).values([
      { id: 'seg-s4', role: 'mahasiswa', name: 'Student Four', email: 'seg-s4@example.test', nim: '30260004', initials: 'S4', passwordHash: hashPassword(password) },
      { id: 'seg-s5', role: 'mahasiswa', name: 'Student Five', email: 'seg-s5@example.test', nim: '30260005', initials: 'S5', passwordHash: hashPassword(password) },
      { id: 'seg-s6', role: 'mahasiswa', name: 'Student Six', email: 'seg-s6@example.test', nim: '30260006', initials: 'S6', passwordHash: hashPassword(password) },
      { id: 'seg-s7', role: 'mahasiswa', name: 'Student Seven', email: 'seg-s7@example.test', nim: '30260007', initials: 'S7', passwordHash: hashPassword(password) },
    ]);
    const s4 = await login('seg-s4@example.test');
    const s5 = await login('seg-s5@example.test');
    const s6 = await login('seg-s6@example.test');
    const s7 = await login('seg-s7@example.test');

    const classCourse = await createCourseRecord({
      lecturerId: 'seg-lec',
      instructorName: 'Dr. Guard',
      code: 'SEG202',
      title: 'Optional Class Guards',
      semester: 'Ganjil 2026/2027',
    });
    const otherCourse = await createCourseRecord({
      lecturerId: 'seg-lec',
      instructorName: 'Dr. Guard',
      code: 'SEG203',
      title: 'Other Course',
      semester: 'Ganjil 2026/2027',
    });

    const createSec = async (cid: string, name: string) => {
      const r = await fetch(`${base}/api/courses/${cid}/sections`, {
        method: 'POST',
        headers: headers(lec),
        body: JSON.stringify({ name }),
      });
      assert.equal(r.status, 201);
      return ((await r.json()) as { section: { id: string } }).section.id;
    };
    const secA = await createSec(classCourse.id, 'Kelas A');
    const foreignSec = await createSec(otherCourse.id, 'Foreign A');

    const patchClassSettings = (body: unknown) =>
      fetch(`${base}/api/courses/${classCourse.id}/enrollment-settings`, {
        method: 'PATCH',
        headers: headers(lec),
        body: JSON.stringify(body),
      });
    const enrollClass = (token: string, body: unknown) =>
      fetch(`${base}/api/courses/${classCourse.id}/self-enroll`, {
        method: 'POST',
        headers: headers(token),
        body: JSON.stringify(body),
      });

    // Reject non-boolean studentsChooseClass
    assert.equal((await patchClassSettings({ studentsChooseClass: 'yes' })).status, 400);

    // 1. Default (studentsChooseClass = false): student enrolls without sectionId AND client-supplied sectionId is ignored
    assert.equal((await patchClassSettings({ selfEnrollMode: 'open', sectionCapacities: [{ sectionId: secA, capacity: 1 }] })).status, 200);
    const defaultNoSec = await enrollClass(s4, {});
    assert.equal(defaultNoSec.status, 201);
    const defaultNoSecBody = (await defaultNoSec.json()) as { sectionId: string | null; sectionName: string | null };
    assert.equal(defaultNoSecBody.sectionId, null);
    assert.equal(defaultNoSecBody.sectionName, null);

    const ignoredSec = await enrollClass(s5, { sectionId: secA });
    assert.equal(ignoredSec.status, 201);
    const ignoredSecBody = (await ignoredSec.json()) as { sectionId: string | null; sectionName: string | null };
    assert.equal(ignoredSecBody.sectionId, null);

    // 1b. A lecturer-placed student who re-joins without choosing a class keeps their class.
    await db
      .update(schema.enrollments)
      .set({ sectionId: secA })
      .where(and(eq(schema.enrollments.courseId, classCourse.id), eq(schema.enrollments.studentId, 'seg-s4')));
    const rejoin = await enrollClass(s4, {});
    assert.equal(rejoin.status, 200);
    const rejoinBody = (await rejoin.json()) as { status?: string; sectionId: string | null; sectionName: string | null };
    assert.equal(rejoinBody.sectionId, secA);
    assert.equal(rejoinBody.sectionName, 'Kelas A');
    const [afterRejoin] = await db
      .select({ sectionId: schema.enrollments.sectionId })
      .from(schema.enrollments)
      .where(and(eq(schema.enrollments.courseId, classCourse.id), eq(schema.enrollments.studentId, 'seg-s4')));
    assert.equal(afterRejoin?.sectionId, secA, 'a plain re-join must not clear the lecturer-assigned class');
    // The student's own workspace carries only their own class, never a peer's.
    const ws = await fetch(`${base}/api/workspace`, { headers: headers(s4) });
    assert.equal(ws.status, 200);
    const wsBody = (await ws.json()) as { studentSections?: Record<string, Record<string, { sectionId: string }>> };
    assert.deepEqual(Object.keys(wsBody.studentSections?.[classCourse.id] ?? {}), ['seg-s4']);
    assert.equal(wsBody.studentSections?.[classCourse.id]?.['seg-s4']?.sectionId, secA);

    // Restore the original state so the capacity checks below are unaffected.
    await db
      .update(schema.enrollments)
      .set({ sectionId: null })
      .where(and(eq(schema.enrollments.courseId, classCourse.id), eq(schema.enrollments.studentId, 'seg-s4')));

    // 2. When studentsChooseClass = true: invalid/foreign sectionId is rejected with 400 invalid_section
    assert.equal((await patchClassSettings({ studentsChooseClass: true })).status, 200);
    const badSecRes = await enrollClass(s6, { sectionId: foreignSec });
    assert.equal(badSecRes.status, 400);
    assert.equal(((await badSecRes.json()) as { code: string }).code, 'invalid_section');

    // 3. When studentsChooseClass = true: valid sectionId succeeds and counts toward section capacity
    const pickSecRes = await enrollClass(s6, { sectionId: secA });
    assert.equal(pickSecRes.status, 201);
    const pickSecBody = (await pickSecRes.json()) as { sectionId: string | null; sectionName: string | null };
    assert.equal(pickSecBody.sectionId, secA);
    assert.equal(pickSecBody.sectionName, 'Kelas A');

    // 4. Capacity full -> 409 section_full if choosing full section, but unassigned (sectionId: null) still succeeds
    const fullSecRes = await enrollClass(s7, { sectionId: secA });
    assert.equal(fullSecRes.status, 409);
    assert.equal(((await fullSecRes.json()) as { code: string }).code, 'section_full');

    const unassignedWhenFull = await enrollClass(s7, { sectionId: null });
    assert.equal(unassignedWhenFull.status, 201);
    assert.equal(((await unassignedWhenFull.json()) as { sectionId: string | null }).sectionId, null);
  } finally {
    server.close();
  }
});
