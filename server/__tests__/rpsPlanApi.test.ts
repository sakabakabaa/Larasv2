import test from 'node:test';
import assert from 'node:assert/strict';

test('rps plan: PUT validates and persists the whole plan, scopes to the owner, and import diff keeps the new week fields', async () => {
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
    { id: 'rps-lec', role: 'dosen', name: 'RPS Lecturer', email: 'rps-lec@example.test', initials: 'RL', passwordHash: hashPassword(password) },
    { id: 'rps-lec2', role: 'dosen', name: 'Other Lecturer', email: 'rps-lec2@example.test', initials: 'OL', passwordHash: hashPassword(password) },
    { id: 'rps-stu', role: 'mahasiswa', name: 'RPS Student', email: 'rps-stu@example.test', nim: 'RPS001', initials: 'RS', passwordHash: hashPassword(password) },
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
    const call = (token: string, route: string, method = 'GET', body?: unknown) =>
      fetch(`${base}${route}`, { method, headers: headers(token), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

    const lec = await login('rps-lec@example.test');
    const lec2 = await login('rps-lec2@example.test');
    const stu = await login('rps-stu@example.test');

    const created = await call(lec, '/api/courses', 'POST', { code: 'DEU-RPS', title: 'RPS Course', semester: 'Test 2026' });
    assert.equal(created.status, 201);
    const course = ((await created.json()) as { course: { id: string; subCpmkOutcomes: unknown[]; assessmentComponents: unknown[]; courseDetails: object } }).course;
    const courseId = course.id;
    assert.deepEqual(course.subCpmkOutcomes, []);
    assert.deepEqual(course.assessmentComponents, []);
    assert.deepEqual(course.courseDetails, {});

    const plan = {
      cplOutcomes: [{ code: 'CPL-1', description: 'Core' }],
      cpmkOutcomes: [{ code: 'CPMK-1', cplCode: 'CPL-1', description: 'Apply', linkedSectionIds: ['s1'], taxonomy: 3, weight: 100, criteria: 'At least 75%' }],
      subCpmkOutcomes: [{ code: 'SUB-1.1', cpmkCode: 'CPMK-1', description: 'Greet' }],
      sections: [
        {
          id: 's1', week: 1, title: '', topic: 'Intro', cpmkCodes: ['CPMK-1'], subCpmkCodes: ['SUB-1.1'], assessmentCodes: ['ASM-1'],
          learningActivity: '', assessmentNote: '', details: { objectives: 'Say hello', assessmentWeight: 10 },
        },
        { id: 's8', week: 8, title: 'Midterm', topic: '', cpmkCodes: ['CPMK-1'], specialWeek: 'uts', learningActivity: '', assessmentNote: '' },
      ],
      assessmentComponents: [
        { code: 'ASM-1', title: '', weight: 60, kind: 'component', componentType: 'Quiz' },
        { code: 'ASM-2', title: 'Reiseplan', weight: 40, kind: 'task', subCpmkCodes: ['SUB-1.1'], details: { groupInfo: 'Pairs', outputs: 'One page' } },
      ],
      courseDetails: { credits: 4, prerequisites: 'None', workload: { lecture: 32, total: 128 }, reviewerName: 'TPK' },
    };

    // students and other lecturers cannot save
    assert.equal((await call(stu, `/api/courses/${courseId}/rps/plan`, 'PUT', plan)).status, 403);
    assert.notEqual((await call(lec2, `/api/courses/${courseId}/rps/plan`, 'PUT', plan)).status, 200);

    // a blank week or component title is allowed while the lecturer is still typing
    let res = await call(lec, `/api/courses/${courseId}/rps/plan`, 'PUT', plan);
    assert.equal(res.status, 200);
    const saved = (await res.json()) as { plan: typeof plan };
    assert.equal(saved.plan.sections[0].details?.objectives, 'Say hello');
    assert.equal(saved.plan.cpmkOutcomes[0].taxonomy, 3);

    const [row] = await coursesRepo.listCoursesForLecturer('rps-lec');
    assert.equal(row.subCpmkOutcomes[0].code, 'SUB-1.1');
    assert.equal(row.assessmentComponents[1].details?.groupInfo, 'Pairs');
    assert.equal(row.courseDetails.workload?.total, 128);
    assert.equal(row.sections[1].specialWeek, 'uts');

    // students read the plan through the workspace payload
    const ws = await call(stu, '/api/workspace');
    assert.equal(ws.status, 200);

    // validation: unknown codes, bad numbers, duplicates
    const bad = async (mutate: (p: typeof plan) => unknown, expected: RegExp) => {
      const body = mutate(structuredClone(plan));
      const r = await call(lec, `/api/courses/${courseId}/rps/plan`, 'PUT', body);
      assert.equal(r.status, 400);
      assert.match(((await r.json()) as { error: string }).error, expected);
    };
    await bad((p) => { p.sections[0].subCpmkCodes = ['SUB-9']; return p; }, /unknown code SUB-9/);
    await bad((p) => { p.sections[0].assessmentCodes = ['ASM-9']; return p; }, /unknown code ASM-9/);
    await bad((p) => { p.assessmentComponents[0].weight = 120; return p; }, /weight/);
    await bad((p) => { p.cpmkOutcomes[0].taxonomy = 9; return p; }, /taxonomy/);
    await bad((p) => { p.cpmkOutcomes[0].cplCode = 'CPL-9'; return p; }, /unknown CPL/);
    await bad((p) => { p.assessmentComponents[1].code = 'ASM-1'; return p; }, /duplicate/);
    await bad((p) => { p.sections[0].specialWeek = 'bogus' as never; return p; }, /specialWeek/);
    await bad((p) => { p.sections[0].week = 0; return p; }, /week/);
    await bad(() => ({ cplOutcomes: 'x' }), /cplOutcomes/);

    // a failed save leaves the stored plan untouched
    const [after] = await coursesRepo.listCoursesForLecturer('rps-lec');
    assert.equal(after.assessmentComponents.length, 2);

    // the older import/diff flow keeps the new week fields instead of stripping them
    const proposed = [
      { ...plan.sections[0], title: 'Renamed in import' },
      plan.sections[1],
    ];
    res = await call(lec, `/api/courses/${courseId}/rps/diff/resolve`, 'POST', {
      proposed,
      decisions: { s1: 'accept' },
    });
    assert.equal(res.status, 200);
    const resolved = (await res.json()) as { sections: typeof plan.sections };
    assert.equal(resolved.sections[0].title, 'Renamed in import');
    assert.deepEqual(resolved.sections[0].subCpmkCodes, ['SUB-1.1']);
    assert.equal(resolved.sections[0].details?.objectives, 'Say hello');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDatabase();
  }
});
