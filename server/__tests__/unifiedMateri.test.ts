import test from 'node:test';
import assert from 'node:assert/strict';

test('Unified Materi: PATCH /api/lessons/:lessonId/plan-meta persists notes/objectives and strips lecturerNotes for students', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'unified-materi-test-key';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { hashPassword }] = await Promise.all([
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
    {
      id: 'um-lecturer',
      role: 'dosen',
      name: 'Dr. Materi',
      email: 'materi-lec@example.test',
      initials: 'DM',
      passwordHash: hashPassword(password),
    },
    {
      id: 'um-student',
      role: 'mahasiswa',
      name: 'Student Materi',
      email: 'materi-stu@example.test',
      nim: 'UM202601',
      initials: 'SM',
      passwordHash: hashPassword(password),
    },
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
      const res = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ identifier, password }),
      });
      assert.equal(res.status, 200);
      return ((await res.json()) as { token: string }).token;
    };

    const lecToken = await login('materi-lec@example.test');
    const stuToken = await login('materi-stu@example.test');

    // Create course, enroll student, add lesson
    const courseRes = await fetch(`${base}/api/courses`, {
      method: 'POST',
      headers: headers(lecToken),
      body: JSON.stringify({ code: 'DE-101', title: 'Deutsch A1', semester: '2026/2027' }),
    });
    assert.equal(courseRes.status, 201);
    const courseId = ((await courseRes.json()) as { course: { id: string } }).course.id;

    const enrollRes = await fetch(`${base}/api/courses/${courseId}/students`, {
      method: 'POST',
      headers: headers(lecToken),
      body: JSON.stringify({ nim: 'UM202601' }),
    });
    assert.equal(enrollRes.status, 201);

    const lessonRes = await fetch(`${base}/api/courses/${courseId}/lessons`, {
      method: 'POST',
      headers: headers(lecToken),
      body: JSON.stringify({
        week: 1,
        topic: 'Begrüßung',
        title: 'Woche 1: Hallo!',
        type: 'reading',
        duration: '20 min',
        summary: 'Basic greetings',
        contentBlocks: ['Guten Tag!'],
      }),
    });
    assert.equal(lessonRes.status, 201);
    const lessonId = ((await lessonRes.json()) as { lesson: { id: string } }).lesson.id;

    // 1. Student cannot update plan-meta -> 403
    const stuPatch = await fetch(`${base}/api/lessons/${lessonId}/plan-meta`, {
      method: 'PATCH',
      headers: headers(stuToken),
      body: JSON.stringify({ objectives: ['Hacked'], lecturerNotes: 'Nope', outcomeCodes: [] }),
    });
    assert.equal(stuPatch.status, 403);

    // 2. Missing lesson -> 404
    const missingPatch = await fetch(`${base}/api/lessons/does-not-exist/plan-meta`, {
      method: 'PATCH',
      headers: headers(lecToken),
      body: JSON.stringify({ objectives: ['A'], lecturerNotes: 'B', outcomeCodes: ['CPMK-1'] }),
    });
    assert.equal(missingPatch.status, 404);

    // 3. Lecturer saves objectives, private notes, and outcome codes -> 200
    const lecPatch = await fetch(`${base}/api/lessons/${lessonId}/plan-meta`, {
      method: 'PATCH',
      headers: headers(lecToken),
      body: JSON.stringify({
        objectives: ['Greet politely in formal German', 'Introduce yourself'],
        lecturerNotes: 'Class A needed 10 extra minutes on Sie vs du.',
        outcomeCodes: ['CPMK-1', 'Sub-CPMK-1.1'],
      }),
    });
    assert.equal(lecPatch.status, 200);
    const patched = (await lecPatch.json()) as {
      lesson: { id: string; objectives: string[]; lecturerNotes: string; outcomeCodes: string[] };
    };
    assert.deepEqual(patched.lesson.objectives, [
      'Greet politely in formal German',
      'Introduce yourself',
    ]);
    assert.equal(patched.lesson.lecturerNotes, 'Class A needed 10 extra minutes on Sie vs du.');
    assert.deepEqual(patched.lesson.outcomeCodes, ['CPMK-1', 'Sub-CPMK-1.1']);

    // 4. Lecturer workspace includes lecturerNotes
    const lecWs = await fetch(`${base}/api/workspace`, { headers: headers(lecToken) });
    assert.equal(lecWs.status, 200);
    const lecLessons = ((await lecWs.json()) as { lessons: Array<Record<string, unknown>> }).lessons;
    const lecLesson = lecLessons.find((l) => l.id === lessonId);
    assert.ok(lecLesson);
    assert.equal(lecLesson.lecturerNotes, 'Class A needed 10 extra minutes on Sie vs du.');
    assert.deepEqual(lecLesson.objectives, [
      'Greet politely in formal German',
      'Introduce yourself',
    ]);

    // 5. Student workspace includes objectives & outcomeCodes but strips lecturerNotes
    const stuWs = await fetch(`${base}/api/workspace`, { headers: headers(stuToken) });
    assert.equal(stuWs.status, 200);
    const stuLessons = ((await stuWs.json()) as { lessons: Array<Record<string, unknown>> }).lessons;
    const stuLesson = stuLessons.find((l) => l.id === lessonId);
    assert.ok(stuLesson);
    assert.equal(stuLesson.lecturerNotes, undefined);
    assert.deepEqual(stuLesson.objectives, [
      'Greet politely in formal German',
      'Introduce yourself',
    ]);
    assert.deepEqual(stuLesson.outcomeCodes, ['CPMK-1', 'Sub-CPMK-1.1']);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    await closeDatabase();
    delete process.env.SUPPORT_HASH_KEY;
  }
});
