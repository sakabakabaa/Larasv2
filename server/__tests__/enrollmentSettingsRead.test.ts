import test from 'node:test';
import assert from 'node:assert/strict';

test('GET /api/courses/:courseId/enrollment-settings: owner read, access guards, capacities and no student workspace leak', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'enrollment-settings-read-test-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { hashPassword }, { createCourseRecord }] =
    await Promise.all([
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
    {
      id: 'esr-lec-owner',
      role: 'dosen',
      name: 'Dr. Owner',
      email: 'esr-owner@example.test',
      initials: 'DO',
      passwordHash: hashPassword(password),
    },
    {
      id: 'esr-lec-other',
      role: 'dosen',
      name: 'Dr. Other',
      email: 'esr-other@example.test',
      initials: 'DX',
      passwordHash: hashPassword(password),
    },
    {
      id: 'esr-stu-1',
      role: 'mahasiswa',
      name: 'Student Reader',
      email: 'esr-stu1@example.test',
      nim: '30260101',
      initials: 'SR',
      passwordHash: hashPassword(password),
    },
  ]);

  const course = await createCourseRecord({
    lecturerId: 'esr-lec-owner',
    instructorName: 'Dr. Owner',
    code: 'ESR201',
    title: 'Enrollment Settings Read Test',
    semester: 'Ganjil 2026/2027',
  });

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
      const res = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ identifier, password }),
      });
      assert.equal(res.status, 200);
      return ((await res.json()) as { token: string }).token;
    };

    const ownerToken = await login('esr-owner@example.test');
    const otherLecToken = await login('esr-other@example.test');
    const studentToken = await login('esr-stu1@example.test');

    // Create two class sections for the course
    const secARes = await fetch(`${base}/api/courses/${course.id}/sections`, {
      method: 'POST',
      headers: headers(ownerToken),
      body: JSON.stringify({ name: 'Kelas A' }),
    });
    assert.equal(secARes.status, 201);
    const secAId = ((await secARes.json()) as { section: { id: string } }).section.id;

    const secBRes = await fetch(`${base}/api/courses/${course.id}/sections`, {
      method: 'POST',
      headers: headers(ownerToken),
      body: JSON.stringify({ name: 'Kelas B' }),
    });
    assert.equal(secBRes.status, 201);
    const secBId = ((await secBRes.json()) as { section: { id: string } }).section.id;

    // Configure enrollment settings with a distinctive join code, close date, and section capacities
    const joinCode = 'SECRET-JOIN-9942';
    const closesAt = '2026-12-20T15:30:00.000Z';
    const patchRes = await fetch(`${base}/api/courses/${course.id}/enrollment-settings`, {
      method: 'PATCH',
      headers: headers(ownerToken),
      body: JSON.stringify({
        selfEnrollMode: 'code_required',
        enrollCode: joinCode,
        enrollClosesAt: closesAt,
        sectionCapacities: [
          { sectionId: secAId, capacity: 25, scheduleNote: 'Mon 09:00' },
          { sectionId: secBId, capacity: null, scheduleNote: null },
        ],
      }),
    });
    assert.equal(patchRes.status, 200);

    // Lecturer owner reads settings including join code, ISO close date, and section capacities
    const ownerGetRes = await fetch(`${base}/api/courses/${course.id}/enrollment-settings`, {
      headers: headers(ownerToken),
    });
    assert.equal(ownerGetRes.status, 200);
    const ownerBody = (await ownerGetRes.json()) as {
      selfEnrollMode: string;
      enrollCode: string | null;
      enrollClosesAt: string | null;
      studentsChooseClass: boolean;
      sections: Array<{
        id: string;
        name: string;
        capacity: number | null;
        scheduleNote: string | null;
      }>;
    };
    assert.equal(ownerBody.selfEnrollMode, 'code_required');
    assert.equal(ownerBody.enrollCode, joinCode);
    assert.equal(ownerBody.enrollClosesAt, closesAt);
    assert.equal(ownerBody.studentsChooseClass, false);
    assert.equal(ownerBody.sections.length, 2);
    const gotA = ownerBody.sections.find((s) => s.id === secAId);
    const gotB = ownerBody.sections.find((s) => s.id === secBId);
    assert.deepEqual(gotA, {
      id: secAId,
      name: 'Kelas A',
      capacity: 25,
      scheduleNote: 'Mon 09:00',
    });
    assert.deepEqual(gotB, {
      id: secBId,
      name: 'Kelas B',
      capacity: null,
      scheduleNote: null,
    });

    // Another lecturer gets 403
    const otherGetRes = await fetch(`${base}/api/courses/${course.id}/enrollment-settings`, {
      headers: headers(otherLecToken),
    });
    assert.equal(otherGetRes.status, 403);

    // A student gets 403
    const studentGetRes = await fetch(`${base}/api/courses/${course.id}/enrollment-settings`, {
      headers: headers(studentToken),
    });
    assert.equal(studentGetRes.status, 403);

    // Enroll the student so the course appears in their workspace, then verify join code never leaks
    const enrollRes = await fetch(`${base}/api/courses/${course.id}/self-enroll`, {
      method: 'POST',
      headers: headers(studentToken),
      body: JSON.stringify({ sectionId: secAId, enrollCode: joinCode }),
    });
    assert.equal(enrollRes.status, 201);

    const wsRes = await fetch(`${base}/api/workspace`, {
      headers: headers(studentToken),
    });
    assert.equal(wsRes.status, 200);
    const wsBody = (await wsRes.json()) as { courses: Array<{ id: string }> };
    assert.ok(wsBody.courses.some((c) => c.id === course.id));
    const wsJson = JSON.stringify(wsBody);
    assert.equal(wsJson.toUpperCase().includes(joinCode), false);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    await closeDatabase();
    delete process.env.SUPPORT_HASH_KEY;
  }
});
