import test from 'node:test';
import assert from 'node:assert/strict';
import { applyRpsDecisions, computeOutcomeCoverage, diffRpsSections } from '../rpsDiff.ts';
import { closeDatabase, getDb, runMigrations } from '../db/client.ts';
import { courses, enrollments, users } from '../db/schema.ts';
import * as coursesRepo from '../repositories/coursesRepo.ts';

test('RPS diff reports changed, added, and removed sections', () => {
  const one = { id: 'one', week: 1, title: 'A', topic: '', cpmkCodes: [], learningActivity: '', assessmentNote: '' };
  const changed = { ...one, title: 'B' };
  const added = { ...one, id: 'two' };
  assert.deepEqual(diffRpsSections([one], [changed, added]), [
    { id: 'one', before: one, after: changed },
    { id: 'two', after: added },
  ]);
  assert.deepEqual(diffRpsSections([one], []), [{ id: 'one', before: one }]);
});

test('applyRpsDecisions applies accepted items, preserves rejected items, and rejects missing decisions', () => {
  const s1 = { id: 's1', week: 1, title: 'Intro', topic: 'Basics', cpmkCodes: ['CPMK-1'], learningActivity: 'Lecture', assessmentNote: '' };
  const s2 = { id: 's2', week: 2, title: 'Trees', topic: 'BST', cpmkCodes: ['CPMK-2'], learningActivity: 'Lab', assessmentNote: 'Quiz 1' };
  const s1Next = { ...s1, title: 'Intro Updated', assessmentNote: 'Diagnostic' };
  const s3Added = { id: 's3', week: 3, title: 'Graphs', topic: 'BFS', cpmkCodes: ['CPMK-2'], learningActivity: 'Lab', assessmentNote: '' };

  const missing = applyRpsDecisions([s1, s2], [s1Next, s3Added], { s1: 'accept' });
  assert.equal(missing.ok, false);

  const resolved = applyRpsDecisions([s1, s2], [s1Next, s3Added], {
    s1: 'accept',
    s2: 'reject',
    s3: 'accept',
  });
  assert.equal(resolved.ok, true);
  if (resolved.ok) {
    assert.deepEqual(resolved.sections.map((s) => s.id), ['s1', 's2', 's3']);
    assert.equal(resolved.sections[0].title, 'Intro Updated');
    assert.equal(resolved.sections[1].title, 'Trees');
    assert.equal(resolved.sections[2].title, 'Graphs');
  }
});

test('computeOutcomeCoverage identifies assessed and uncovered CPMK and CPL outcomes', () => {
  const cpl = [
    { code: 'CPL-1', description: 'Apply theory' },
    { code: 'CPL-2', description: 'Evaluate models' },
  ];
  const cpmk = [
    { code: 'CPMK-1', cplCode: 'CPL-1', description: 'Derive bounds', linkedSectionIds: ['s1'] },
    { code: 'CPMK-2', cplCode: 'CPL-2', description: 'Audit fairness', linkedSectionIds: [] },
  ];
  const sections = [
    { id: 's1', week: 1, title: 'Bounds', topic: 'Bounds', cpmkCodes: [], learningActivity: 'Lecture', assessmentNote: 'Problem set' },
    { id: 's2', week: 2, title: 'Ethics', topic: 'Fairness', cpmkCodes: ['CPMK-2'], learningActivity: 'Seminar', assessmentNote: '   ' },
  ];
  const result = computeOutcomeCoverage(cpl, cpmk, sections);
  assert.equal(result.coverage[0].assessed, true);
  assert.equal(result.coverage[1].assessed, false);
  assert.deepEqual(result.uncovered.map((u) => u.code), ['CPMK-2']);
  assert.deepEqual(result.uncoveredCpl.map((u) => u.code), ['CPL-2']);
});

test('RPS diff accept/reject and coverage routes enforce ownership and persist resolved state', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, { createSession }] = await Promise.all([
    import('../../server.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);

  let server: ReturnType<typeof app.listen> | undefined;
  try {
    await runMigrations();
    const db = getDb();
    await db.insert(users).values([
      { id: 'rps-owner', role: 'dosen', name: 'Owner', email: 'rps-owner@example.test', initials: 'O', passwordHash: 'hash', emailVerified: true },
      { id: 'rps-other', role: 'dosen', name: 'Other', email: 'rps-other@example.test', initials: 'X', passwordHash: 'hash', emailVerified: true },
      { id: 'rps-student', role: 'mahasiswa', name: 'Student', email: 'rps-student@example.test', nim: '910001', initials: 'S', passwordHash: 'hash', emailVerified: true },
    ]);

    const initialSections = [
      { id: 'sec-1', week: 1, title: 'Week 1', topic: 'Overview', cpmkCodes: ['CPMK-1'], learningActivity: 'Lecture', assessmentNote: 'Quiz 1' },
      { id: 'sec-2', week: 2, title: 'Week 2', topic: 'Models', cpmkCodes: ['CPMK-2'], learningActivity: 'Lab', assessmentNote: '' },
    ];
    await db.insert(courses).values({
      id: 'rps-c1',
      lecturerId: 'rps-owner',
      code: 'RPS101',
      title: 'RPS Course',
      instructor: 'Owner',
      semester: 'Now',
      coverImage: '',
      scheduleLabel: '',
      nextClassLabel: '',
      meeting: {},
      weights: {},
      cplOutcomes: [
        { code: 'CPL-1', description: 'Foundations' },
        { code: 'CPL-2', description: 'Applied Lab' },
      ],
      cpmkOutcomes: [
        { code: 'CPMK-1', cplCode: 'CPL-1', description: 'Explain basics', linkedSectionIds: ['sec-1'] },
        { code: 'CPMK-2', cplCode: 'CPL-2', description: 'Run lab', linkedSectionIds: ['sec-2'] },
      ],
      sections: initialSections,
      studentAILimits: {},
    });
    await db.insert(enrollments).values({ id: 'rps-enr', courseId: 'rps-c1', studentId: 'rps-student', status: 'active' });

    const ownerSess = await createSession('rps-owner');
    const otherSess = await createSession('rps-other');
    const studentSess = await createSession('rps-student');

    server = app.listen(0);
    const { port } = server.address() as { port: number };
    const base = `http://127.0.0.1:${port}`;
    const call = (path: string, token: string, opts: RequestInit = {}) =>
      fetch(`${base}${path}`, {
        ...opts,
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'LarasApp',
          Authorization: `Bearer ${token}`,
          ...(opts.headers ?? {}),
        },
      });

    const proposed = [
      { ...initialSections[0], title: 'Week 1 Rejected Edit' },
      { ...initialSections[1], title: 'Week 2 Accepted Edit', assessmentNote: 'Lab Report' },
      { id: 'sec-3', week: 3, title: 'Week 3 Added', topic: 'Evaluation', cpmkCodes: ['CPMK-2'], learningActivity: 'Seminar', assessmentNote: 'Final' },
    ];

    // Ownership checks
    assert.equal((await call('/api/courses/rps-c1/rps/diff', otherSess.token, { method: 'POST', body: JSON.stringify({ sections: proposed }) })).status, 403);
    assert.equal((await call('/api/courses/rps-c1/rps/diff', studentSess.token, { method: 'POST', body: JSON.stringify({ sections: proposed }) })).status, 403);
    assert.equal((await call('/api/courses/rps-c1/rps/coverage', otherSess.token)).status, 403);
    assert.equal((await call('/api/courses/rps-c1/rps/coverage', studentSess.token)).status, 403);

    // Coverage before resolving shows CPMK-2 and CPL-2 uncovered
    const covBefore = await call('/api/courses/rps-c1/rps/coverage', ownerSess.token);
    assert.equal(covBefore.status, 200);
    const covBeforeBody = await covBefore.json() as {
      coverage: { code: string; assessed: boolean }[];
      uncovered: { code: string }[];
      uncoveredCpl: { code: string }[];
    };
    assert.deepEqual(covBeforeBody.uncovered.map((u) => u.code), ['CPMK-2']);
    assert.deepEqual(covBeforeBody.uncoveredCpl.map((u) => u.code), ['CPL-2']);

    // Preview diff returns 3 changes
    const diffRes = await call('/api/courses/rps-c1/rps/diff', ownerSess.token, {
      method: 'POST',
      body: JSON.stringify({ sections: proposed }),
    });
    assert.equal(diffRes.status, 200);
    const diffBody = await diffRes.json() as { changes: { id: string }[] };
    assert.deepEqual(diffBody.changes.map((c) => c.id), ['sec-1', 'sec-2', 'sec-3']);

    // Missing decision is rejected with 400
    const badResolve = await call('/api/courses/rps-c1/rps/diff/resolve', ownerSess.token, {
      method: 'POST',
      body: JSON.stringify({ proposed, decisions: { 'sec-1': 'reject' } }),
    });
    assert.equal(badResolve.status, 400);

    // Partial reject (sec-1) + accept (sec-2, sec-3) persists cleanly
    const resolveRes = await call('/api/courses/rps-c1/rps/diff/resolve', ownerSess.token, {
      method: 'POST',
      body: JSON.stringify({
        proposed,
        decisions: { 'sec-1': 'reject', 'sec-2': 'accept', 'sec-3': 'accept' },
      }),
    });
    assert.equal(resolveRes.status, 200);
    const resolveBody = await resolveRes.json() as { sections: { id: string; title: string }[] };
    assert.equal(resolveBody.sections.find((s) => s.id === 'sec-1')?.title, 'Week 1');
    assert.equal(resolveBody.sections.find((s) => s.id === 'sec-2')?.title, 'Week 2 Accepted Edit');
    assert.equal(resolveBody.sections.find((s) => s.id === 'sec-3')?.title, 'Week 3 Added');

    // Verify persistence in DB (simulates reload)
    const persistedCourse = await coursesRepo.findCourseRowById('rps-c1');
    const persistedSections = persistedCourse?.sections as { id: string; title: string }[];
    assert.equal(persistedSections.find((s) => s.id === 'sec-1')?.title, 'Week 1');
    assert.equal(persistedSections.find((s) => s.id === 'sec-2')?.title, 'Week 2 Accepted Edit');

    // Coverage after accepting sec-2 assessmentNote shows zero uncovered outcomes
    const covAfter = await call('/api/courses/rps-c1/rps/coverage', ownerSess.token);
    assert.equal(covAfter.status, 200);
    const covAfterBody = await covAfter.json() as {
      uncovered: { code: string }[];
      uncoveredCpl: { code: string }[];
    };
    assert.equal(covAfterBody.uncovered.length, 0);
    assert.equal(covAfterBody.uncoveredCpl.length, 0);
  } finally {
    if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
    await closeDatabase();
  }
});
