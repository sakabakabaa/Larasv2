import test from 'node:test';
import assert from 'node:assert/strict';

test('activities: endpoints validate and persist groups, students receive them without answer keys, restore clears legacy snapshots, lessons share the model', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { hashPassword }, coursesRepo] =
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
  await db.insert(schema.appMeta).values({ id: 'workspace_claimed', value: 'true' });
  await db.insert(schema.users).values([
    {
      id: 'act-lec',
      role: 'dosen',
      name: 'Activity Lecturer',
      email: 'act-lec@example.test',
      initials: 'AL',
      passwordHash: hashPassword(password),
    },
    {
      id: 'act-stu',
      role: 'mahasiswa',
      name: 'Activity Student',
      email: 'act-stu@example.test',
      nim: 'ACT001',
      initials: 'AS',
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
    const call = (token: string, route: string, method = 'GET', body?: unknown) =>
      fetch(`${base}${route}`, {
        method,
        headers: headers(token),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });

    const lec = await login('act-lec@example.test');
    const stu = await login('act-stu@example.test');

    const courseRes = await call(lec, '/api/courses', 'POST', {
      code: 'DEU-ACT',
      title: 'Activities Course',
      semester: 'Test 2026',
    });
    assert.equal(courseRes.status, 201);
    const courseId = ((await courseRes.json()) as { course: { id: string } }).course.id;
    await db
      .insert(schema.enrollments)
      .values({ id: 'enr-act-stu', courseId, studentId: 'act-stu', status: 'active' })
      .onConflictDoNothing();

    const base_ = {
      instruction: 'Do it',
      instructionDe: 'Machen Sie es.',
      showGerman: true,
    };
    const readingEl = {
      ...base_,
      id: 'e-read',
      type: 'text',
      title: 'Lies das',
      points: 0,
      bodyText: 'Ein kurzer Text.',
      activityId: 'act-1',
    };
    const mcqEl = {
      ...base_,
      id: 'e-mcq',
      type: 'mcq',
      title: 'Frage',
      points: 10,
      options: ['der Zug', 'das Buch'],
      correctOptionIndex: 0,
      explanation: 'Zug = train',
      activityId: 'act-1',
    };
    const gapEl = {
      ...base_,
      id: 'e-gap',
      type: 'gap_fill',
      title: 'Lücke',
      points: 5,
      gapTemplate: 'Ich ___ müde.',
      gapAnswers: ['bin'],
      activityId: 'act-2',
    };
    const legacyEl = { ...base_, id: 'e-legacy', type: 'mcq', title: 'Alt', points: 5, options: ['a', 'b'], correctOptionIndex: 1 };

    // ---------- live session ----------
    const createRes = await call(lec, `/api/courses/${courseId}/live-sessions`, 'POST', {
      title: 'Grouped class',
      scheduledDate: '2026-11-28',
      startTime: '08:00',
    });
    assert.equal(createRes.status, 201);
    const sessionId = ((await createRes.json()) as { session: { id: string } }).session.id;
    const elementsUrl = `/api/live-sessions/${sessionId}/elements`;

    // unknown activity reference -> 400
    let res = await call(lec, elementsUrl, 'PATCH', {
      elements: [mcqEl],
      activities: [{ id: 'other', title: 'Other' }],
    });
    assert.equal(res.status, 400);
    // duplicate activity ids -> 400
    res = await call(lec, elementsUrl, 'PATCH', {
      elements: [mcqEl],
      activities: [{ id: 'act-1', title: 'A' }, { id: 'act-1', title: 'B' }],
    });
    assert.equal(res.status, 400);
    // not an array -> 400
    res = await call(lec, elementsUrl, 'PATCH', { elements: [mcqEl], activities: 'nope' });
    assert.equal(res.status, 400);
    // students cannot edit
    res = await call(stu, elementsUrl, 'PATCH', { elements: [mcqEl], activities: [{ id: 'act-1', title: 'A' }] });
    assert.ok(res.status === 403 || res.status === 401);

    // valid grouped save
    const activities = [
      { id: 'act-1', title: 'Lesen & Fragen', plannedMinutes: 5 },
      { id: 'act-2', title: 'Lücke' },
    ];
    res = await call(lec, elementsUrl, 'PATCH', {
      elements: [readingEl, mcqEl, gapEl, legacyEl],
      activities,
      saveVersionLabel: 'Grouped v1',
    });
    assert.equal(res.status, 200);
    let body = (await res.json()) as { elements: { id: string; activityId?: string }[]; activities?: unknown[]; versions: { label: string; activities?: unknown[] }[] };
    assert.deepEqual(body.activities, activities);
    assert.deepEqual(body.elements.map((e) => e.activityId), ['act-1', 'act-1', 'act-2', undefined]);
    assert.equal(body.versions[0].label, 'Grouped v1');
    assert.deepEqual(body.versions[0].activities, activities, 'version snapshots keep the activities');

    // a save that omits `activities` keeps the stored meta
    res = await call(lec, elementsUrl, 'PATCH', { elements: [readingEl, mcqEl, gapEl, legacyEl] });
    assert.equal(res.status, 200);
    body = (await res.json()) as typeof body;
    assert.deepEqual(body.activities, activities);

    // an empty activity blocks publishing (must-fix), then fixing it unblocks
    res = await call(lec, elementsUrl, 'PATCH', {
      elements: [readingEl, mcqEl, gapEl, legacyEl],
      activities: [...activities, { id: 'act-empty', title: 'Leer' }],
    });
    assert.equal(res.status, 200);
    res = await call(lec, `/api/live-sessions/${sessionId}/publish`, 'POST', { status: 'live' });
    assert.equal(res.status, 422, 'empty activity must be fixed before publishing');
    res = await call(lec, elementsUrl, 'PATCH', {
      elements: [readingEl, mcqEl, gapEl, legacyEl],
      activities,
    });
    assert.equal(res.status, 200);
    res = await call(lec, `/api/live-sessions/${sessionId}/publish`, 'POST', { status: 'live' });
    assert.equal(res.status, 200);

    // student payload: activities + activityId pass through, answer keys never do
    res = await call(stu, `/api/live-sessions/${sessionId}`);
    assert.equal(res.status, 200);
    const studentText = await res.text();
    const studentJson = JSON.parse(studentText) as {
      session: { activities?: { id: string }[]; elements: { id: string; activityId?: string; correctOptionIndex?: unknown; gapAnswers?: unknown }[] };
    };
    assert.deepEqual(studentJson.session.activities?.map((a) => a.id), ['act-1', 'act-2']);
    assert.deepEqual(
      studentJson.session.elements.map((e) => e.activityId),
      ['act-1', 'act-1', 'act-2', undefined]
    );
    assert.ok(!studentText.includes('correctOptionIndex'));
    assert.ok(!studentText.includes('"gapAnswers"'));
    assert.ok(!studentText.includes('Zug = train'));

    // restoring a legacy snapshot (no activities) clears the activities
    const stored = await call(lec, `/api/live-sessions/${sessionId}/versions`);
    assert.equal(stored.status, 200);
    const legacyVersionId = 'ver-legacy-test';
    const { eq } = await import('drizzle-orm');
    const [row] = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, sessionId));
    await db
      .update(schema.liveSessions)
      .set({
        versions: [
          ...((row.versions as unknown[]) ?? []),
          { id: legacyVersionId, savedAt: 'old', label: 'Legacy', elements: [legacyEl] },
        ],
      })
      .where(eq(schema.liveSessions.id, sessionId));
    res = await call(lec, `/api/live-sessions/${sessionId}/restore-version`, 'POST', { versionId: legacyVersionId });
    assert.equal(res.status, 200);
    const restored = (await res.json()) as { elements: unknown[]; activities?: unknown[] };
    assert.equal(restored.elements.length, 1);
    assert.equal(restored.activities, undefined, 'legacy snapshot restores without activities');
    const [afterRestore] = await db.select().from(schema.liveSessions).where(eq(schema.liveSessions.id, sessionId));
    assert.equal(afterRestore.activities, null);

    // ---------- lessons share the model ----------
    const lessonRes = await call(lec, `/api/courses/${courseId}/lessons`, 'POST', {
      title: 'Grouped lesson',
      topic: 'Test',
      week: 1,
    });
    assert.equal(lessonRes.status, 201);
    const lessonId = ((await lessonRes.json()) as { lesson?: { id: string }; id?: string }).lesson?.id
      ?? ((await (await call(lec, `/api/courses/${courseId}/lessons`, 'GET')).json()) as { id: string }).id;
    assert.ok(lessonId);

    const lessonUrl = `/api/lessons/${lessonId}/elements`;
    res = await call(lec, lessonUrl, 'PATCH', {
      elements: [mcqEl],
      activities: [{ id: 'nope', title: 'x' }],
    });
    assert.equal(res.status, 400);
    res = await call(lec, lessonUrl, 'PATCH', {
      elements: [readingEl, mcqEl, gapEl],
      activities,
      meta: { saveVersionLabel: 'Lesson v1' },
    });
    assert.equal(res.status, 200);
    const lessonBody = (await res.json()) as { elements: { activityId?: string }[]; activities?: unknown[] };
    assert.deepEqual(lessonBody.activities, activities);
    assert.equal(lessonBody.elements.length, 3);

    const listed = await coursesRepo.listLessonsForCourses([courseId], 'act-stu');
    const lesson = listed.find((l) => l.id === lessonId);
    assert.ok(lesson);
    assert.deepEqual(lesson.activities, activities);
    assert.equal(lesson.elements?.[0].activityId, 'act-1');

    // a lesson without activities is still valid and reads back without the field
    res = await call(lec, lessonUrl, 'PATCH', { elements: [legacyEl], activities: null });
    assert.equal(res.status, 200);
    const relisted = await coursesRepo.listLessonsForCourses([courseId], 'act-stu');
    assert.equal(relisted.find((l) => l.id === lessonId)?.activities, undefined);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDatabase();
  }
});
