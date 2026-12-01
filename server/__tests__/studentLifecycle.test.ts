import test from 'node:test';
import assert from 'node:assert/strict';

test('Student Lifecycle (Tracks 1-3): privacy acceptance, CEFR profile, enrollment settings, catalog, and self-enroll with join codes', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  process.env.SUPPORT_HASH_KEY = 'student-lifecycle-test-key';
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
      id: 'sl-lecturer',
      role: 'dosen',
      name: 'Dr. Lifecycle',
      email: 'sl-lec@example.test',
      initials: 'DL',
      passwordHash: hashPassword(password),
    },
    {
      id: 'sl-student-1',
      role: 'mahasiswa',
      name: 'Siti Resmi',
      email: 'sl-stu1@example.test',
      nim: '20260001',
      initials: 'SR',
      passwordHash: hashPassword(password),
    },
    {
      id: 'sl-student-2',
      role: 'mahasiswa',
      name: 'Budi Kedua',
      email: 'sl-stu2@example.test',
      nim: '20260002',
      initials: 'BK',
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

    const lecToken = await login('sl-lec@example.test');
    const stu1Token = await login('sl-stu1@example.test');
    const stu2Token = await login('sl-stu2@example.test');

    // Track 1: Privacy notice acceptance + preferredName + student official name lock
    const settingsRes = await fetch(`${base}/api/auth/settings`, {
      method: 'PATCH',
      headers: headers(stu1Token),
      body: JSON.stringify({
        name: 'Attempted Official Rename',
        preferredName: 'Siti',
        privacyNoticeVersion: '2026-04',
      }),
    });
    assert.equal(settingsRes.status, 200);
    const settingsBody = (await settingsRes.json()) as {
      user: { name: string; preferredName: string | null; privacyNoticeVersion: string | null; privacyNoticeAcceptedAt: string | null };
    };
    assert.equal(settingsBody.user.name, 'Siti Resmi');
    assert.equal(settingsBody.user.preferredName, 'Siti');
    assert.equal(settingsBody.user.privacyNoticeVersion, '2026-04');
    assert.ok(settingsBody.user.privacyNoticeAcceptedAt);

    // Track 2: CEFR entry level & onboardingPromptedAt persistence
    const lpRes = await fetch(`${base}/api/me/learning-profile`, {
      method: 'PUT',
      headers: headers(stu1Token),
      body: JSON.stringify({
        goals: 'Pass A2 Goethe exam',
        entryCefrLevel: 'A1',
        markOnboardingPrompted: true,
        sharedWithLecturer: true,
      }),
    });
    assert.equal(lpRes.status, 200);
    const lpBody = (await lpRes.json()) as {
      profile: { entryCefrLevel: string; onboardingPromptedAt: string | null };
    };
    assert.equal(lpBody.profile.entryCefrLevel, 'A1');
    assert.ok(lpBody.profile.onboardingPromptedAt);

    // Track 3: Course creation, section with capacity 1, code_required self-enrollment
    const courseRes = await fetch(`${base}/api/courses`, {
      method: 'POST',
      headers: headers(lecToken),
      body: JSON.stringify({ code: 'JR-241', title: 'Deutsch A1.2', semester: '2026/2027' }),
    });
    assert.equal(courseRes.status, 201);
    const courseId = ((await courseRes.json()) as { course: { id: string } }).course.id;

    const secRes = await fetch(`${base}/api/courses/${courseId}/sections`, {
      method: 'POST',
      headers: headers(lecToken),
      body: JSON.stringify({ name: 'Kelas A' }),
    });
    assert.equal(secRes.status, 201);
    const sectionId = ((await secRes.json()) as { section: { id: string } }).section.id;

    // Closed by default -> student gets 403
    const closedRes = await fetch(`${base}/api/courses/${courseId}/self-enroll`, {
      method: 'POST',
      headers: headers(stu1Token),
      body: JSON.stringify({ sectionId }),
    });
    assert.equal(closedRes.status, 403);

    // Lecturer opens with join code, student class choice enabled, and capacity 1
    const cfgRes = await fetch(`${base}/api/courses/${courseId}/enrollment-settings`, {
      method: 'PATCH',
      headers: headers(lecToken),
      body: JSON.stringify({
        selfEnrollMode: 'code_required',
        enrollCode: 'DEUTSCH-A1',
        studentsChooseClass: true,
        sectionCapacities: [{ sectionId, capacity: 1, scheduleNote: 'Tue 09:00' }],
      }),
    });
    assert.equal(cfgRes.status, 200);

    // Catalog lists the course
    const catRes = await fetch(`${base}/api/courses/catalog`, { headers: headers(stu1Token) });
    assert.equal(catRes.status, 200);
    const catBody = (await catRes.json()) as { courses: Array<{ id: string; selfEnrollMode: string }> };
    const found = catBody.courses.find((c) => c.id === courseId);
    assert.ok(found);
    assert.equal(found.selfEnrollMode, 'code_required');

    // Wrong code -> 400
    const badCodeRes = await fetch(`${base}/api/courses/${courseId}/self-enroll`, {
      method: 'POST',
      headers: headers(stu1Token),
      body: JSON.stringify({ sectionId, enrollCode: 'WRONG' }),
    });
    assert.equal(badCodeRes.status, 403);

    // Valid code -> 201
    const goodCodeRes = await fetch(`${base}/api/courses/${courseId}/self-enroll`, {
      method: 'POST',
      headers: headers(stu1Token),
      body: JSON.stringify({ sectionId, enrollCode: 'deutsch-a1' }),
    });
    assert.equal(goodCodeRes.status, 201);

    // Second student hits capacity full -> 409
    const fullRes = await fetch(`${base}/api/courses/${courseId}/self-enroll`, {
      method: 'POST',
      headers: headers(stu2Token),
      body: JSON.stringify({ sectionId, enrollCode: 'DEUTSCH-A1' }),
    });
    assert.equal(fullRes.status, 409);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    await closeDatabase();
    delete process.env.SUPPORT_HASH_KEY;
  }
});
