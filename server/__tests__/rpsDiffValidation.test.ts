import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRpsDecisions } from '../rpsDiff.ts';

test('applyRpsDecisions validates required CourseSection fields, lengths, and unique ids', () => {
  const base = [
    { id: 's1', week: 1, title: 'Week 1', topic: 'Intro', cpmkCodes: ['CPMK-1'], learningActivity: 'Lecture', assessmentNote: '' },
  ];

  // Duplicate id
  assert.equal(
    applyRpsDecisions(base, [base[0], { ...base[0], title: 'Dup' }], { s1: 'accept' }).ok,
    false
  );
  // Missing required title
  assert.equal(
    applyRpsDecisions(base, [{ ...base[0], title: '   ' }], { s1: 'accept' }).ok,
    false
  );
  // Invalid week
  assert.equal(
    applyRpsDecisions(base, [{ ...base[0], week: 0 }], { s1: 'accept' }).ok,
    false
  );
  // Missing cpmkCodes array
  assert.equal(
    applyRpsDecisions(base, [{ ...base[0], cpmkCodes: 'CPMK-1' as unknown as string[] }], { s1: 'accept' }).ok,
    false
  );
  // Oversized topic
  assert.equal(
    applyRpsDecisions(base, [{ ...base[0], topic: 'x'.repeat(2001) }], { s1: 'accept' }).ok,
    false
  );
  // Oversized title
  assert.equal(
    applyRpsDecisions(base, [{ ...base[0], title: 'x'.repeat(501) }], { s1: 'accept' }).ok,
    false
  );
  // Array passed as decisions
  assert.equal(
    applyRpsDecisions(base, base, [] as unknown as Record<string, string>).ok,
    false
  );
});

test('POST /api/courses/:courseId/rps/diff/resolve validates proposed sections and locks course row transactionally', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { createSession }, coursesRepo] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('../repositories/coursesRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();

  await db.insert(schema.users).values({
    id: 'rpsv-lec',
    role: 'dosen',
    name: 'RPSV Lec',
    email: 'rpsv-lec@example.test',
    initials: 'RL',
  });

  const initialSections = [
    { id: 'sec-1', week: 1, title: 'Week 1', topic: 'Intro', cpmkCodes: ['CPMK-1'], learningActivity: 'Lecture', assessmentNote: '' },
    { id: 'sec-2', week: 2, title: 'Week 2', topic: 'Data', cpmkCodes: ['CPMK-2'], learningActivity: 'Lab', assessmentNote: '' },
  ];

  await db.insert(schema.courses).values({
    id: 'rpsv-course',
    lecturerId: 'rpsv-lec',
    code: 'RPSV-101',
    title: 'RPS Validation Course',
    instructor: 'RPSV Lec',
    semester: 'Test',
    coverImage: '',
    scheduleLabel: '',
    nextClassLabel: '',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: initialSections,
    studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] },
  });

  const lecSession = await createSession('rpsv-lec');
  const server = app.listen(0);
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const base = `http://127.0.0.1:${addr.port}`;

  const resolve = (body: unknown) =>
    fetch(`${base}/api/courses/rpsv-course/rps/diff/resolve`, {
      method: 'POST',
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${lecSession.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

  try {
    // Rejects duplicate section IDs with 400
    const dupRes = await resolve({
      proposed: [initialSections[0], { ...initialSections[0], title: 'Duplicate' }],
      decisions: { 'sec-1': 'accept', 'sec-2': 'reject' },
    });
    assert.equal(dupRes.status, 400);

    // Rejects missing required field (topic omitted) with 400
    const missingFieldRes = await resolve({
      proposed: [{ id: 'sec-1', week: 1, title: 'Updated', cpmkCodes: [], learningActivity: 'Lab', assessmentNote: '' }],
      decisions: { 'sec-1': 'accept', 'sec-2': 'reject' },
    });
    assert.equal(missingFieldRes.status, 400);

    // Rejects oversized title with 400
    const longTitleRes = await resolve({
      proposed: [{ ...initialSections[0], title: 'x'.repeat(501) }, initialSections[1]],
      decisions: { 'sec-1': 'accept' },
    });
    assert.equal(longTitleRes.status, 400);

    // Concurrent resolve requests serialize cleanly under SELECT ... FOR UPDATE
    const propA = [
      { ...initialSections[0], title: 'Week 1 Concurrent A' },
      initialSections[1],
    ];
    const propB = [
      initialSections[0],
      { ...initialSections[1], title: 'Week 2 Concurrent B' },
    ];
    const [resA, resB] = await Promise.all([
      resolve({ proposed: propA, decisions: { 'sec-1': 'accept', 'sec-2': 'reject' } }),
      resolve({ proposed: propB, decisions: { 'sec-1': 'reject', 'sec-2': 'accept' } }),
    ]);
    assert.equal(resA.status, 200);
    assert.equal(resB.status, 200);

    const persisted = await coursesRepo.findCourseRowById('rpsv-course');
    const persistedSections = persisted?.sections as Array<{ id: string; title: string }>;
    assert.equal(persistedSections.length, 2);
    assert.equal(persistedSections.find((s) => s.id === 'sec-1')?.title, 'Week 1 Concurrent A');
    assert.equal(persistedSections.find((s) => s.id === 'sec-2')?.title, 'Week 2 Concurrent B');
  } finally {
    await new Promise<void>((resolveClose, reject) =>
      server.close((err) => (err ? reject(err) : resolveClose()))
    );
    await closeDatabase();
  }
});
