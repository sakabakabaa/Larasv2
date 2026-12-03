import test from 'node:test';
import assert from 'node:assert/strict';
import { eq, sql } from 'drizzle-orm';

test('Issue 6: PUT /api/courses/:courseId/gradebook/components/sync commits atomically and rolls back all column + RPS changes on failure', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const originalFetch = globalThis.fetch;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { createSession }] =
    await Promise.all([
      import('../../server.ts'),
      import('../db/client.ts'),
      import('../db/schema.ts'),
      import('../repositories/sessionsRepo.ts'),
    ]);

  await runMigrations();
  const db = getDb();
  const now = new Date();

  await db.insert(schema.users).values({
    id: 'gbsync-lec',
    role: 'dosen',
    name: 'Dr. Sync Test',
    email: 'gbsync-lec@example.test',
    initials: 'ST',
  });

  const initialAssessmentComponents = [
    { code: 'KUIS', title: 'Kuis', weight: 40, kind: 'component' as const },
    { code: 'UTS', title: 'UTS', weight: 60, kind: 'component' as const },
  ];

  await db.insert(schema.courses).values({
    id: 'gbsync-course',
    lecturerId: 'gbsync-lec',
    code: 'GBS-101',
    title: 'Transactional Sync Course',
    instructor: 'Dr. Sync Test',
    semester: 'Test',
    coverImage: '',
    scheduleLabel: '',
    nextClassLabel: '',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    assessmentComponents: initialAssessmentComponents,
    studentAILimits: {
      enabled: true,
      dailyMessageLimit: 20,
      usedToday: 0,
      hintsOnly: true,
      allowedFeatures: ['assistant'],
    },
  });

  await db.insert(schema.gradebookColumns).values([
    {
      id: 'gbsync-col-kuis',
      courseId: 'gbsync-course',
      sourceType: 'manual',
      sourceId: null,
      title: 'Kuis',
      componentCode: 'KUIS',
      kind: 'manual',
      weight: 40,
      maxPoints: 100,
      bonusMax: 0,
      attendanceCredit: 0,
      sortOrder: 10,
      published: false,
      locked: false,
      includeInTotal: true,
      dueDate: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'gbsync-col-uts',
      courseId: 'gbsync-course',
      sourceType: 'manual',
      sourceId: null,
      title: 'UTS',
      componentCode: 'UTS',
      kind: 'exam',
      weight: 60,
      maxPoints: 100,
      bonusMax: 0,
      attendanceCredit: 0,
      sortOrder: 20,
      published: false,
      locked: false,
      includeInTotal: true,
      dueDate: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'gbsync-col-bonus',
      courseId: 'gbsync-course',
      sourceType: 'manual',
      sourceId: null,
      title: 'Keaktivan',
      componentCode: null,
      kind: 'bonus',
      weight: 0,
      maxPoints: 5,
      bonusMax: 5,
      attendanceCredit: 0,
      sortOrder: 30,
      published: false,
      locked: false,
      includeInTotal: true,
      dueDate: null,
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const sessLec = await createSession('gbsync-lec');
  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const req = (method: string, urlPath: string, body?: unknown) =>
    originalFetch(`${base}${urlPath}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${sessLec.token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  try {
    // 1. Trigger failure during courses UPDATE (after column updates & new column insert have executed)
    await db.execute(sql`
      CREATE OR REPLACE FUNCTION fail_courses_sync_tx_test() RETURNS trigger AS $$
      BEGIN
        IF NEW.assessment_components::text LIKE '%ROLLBACK_COURSE_FAIL%' THEN
          RAISE EXCEPTION 'Simulated RPS sync failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);
    await db.execute(sql`
      CREATE TRIGGER trg_fail_courses_sync_tx_test
      BEFORE UPDATE ON courses
      FOR EACH ROW EXECUTE FUNCTION fail_courses_sync_tx_test();
    `);

    try {
      const failedCourseSync = await req('PUT', '/api/courses/gbsync-course/gradebook/components/sync', {
        assessmentComponents: [
          { code: 'KUIS', title: 'ROLLBACK_COURSE_FAIL', weight: 30, kind: 'component' },
          { code: 'UTS', title: 'UTS', weight: 50, kind: 'component' },
          { code: 'PROYEK', title: 'Proyek Baru', weight: 20, kind: 'component' },
        ],
        columns: [
          {
            persistedId: 'gbsync-col-kuis',
            sourceType: 'manual',
            sourceId: null,
            title: 'Kuis Mutated',
            kind: 'manual',
            componentCode: 'KUIS',
            weight: 30,
            maxPoints: 50,
            bonusMax: 0,
            sortOrder: 10,
          },
          {
            persistedId: 'gbsync-col-uts',
            sourceType: 'manual',
            sourceId: null,
            title: 'UTS',
            kind: 'exam',
            componentCode: 'UTS',
            weight: 50,
            maxPoints: 100,
            bonusMax: 0,
            sortOrder: 20,
          },
          {
            persistedId: null,
            sourceType: 'manual',
            sourceId: null,
            title: 'Proyek Baru',
            kind: 'manual',
            componentCode: 'PROYEK',
            weight: 20,
            maxPoints: 100,
            bonusMax: 0,
            sortOrder: 30,
          },
        ],
      });
      assert.equal(failedCourseSync.status, 500);

      // Verify ALL column mutations (updates AND inserts) rolled back cleanly
      const colsAfterCourseFail = await db
        .select()
        .from(schema.gradebookColumns)
        .where(eq(schema.gradebookColumns.courseId, 'gbsync-course'));
      assert.equal(colsAfterCourseFail.length, 3);
      const kuisAfterFail = colsAfterCourseFail.find((c) => c.id === 'gbsync-col-kuis');
      assert.equal(kuisAfterFail?.title, 'Kuis');
      assert.equal(Number(kuisAfterFail?.weight), 40);
      assert.equal(Number(kuisAfterFail?.maxPoints), 100);
      assert.equal(colsAfterCourseFail.some((c) => c.title === 'Proyek Baru'), false);

      const [courseAfterFail] = await db
        .select()
        .from(schema.courses)
        .where(eq(schema.courses.id, 'gbsync-course'));
      assert.deepEqual(courseAfterFail?.assessmentComponents, initialAssessmentComponents);
    } finally {
      await db.execute(sql`DROP TRIGGER IF EXISTS trg_fail_courses_sync_tx_test ON courses;`);
      await db.execute(sql`DROP FUNCTION IF EXISTS fail_courses_sync_tx_test();`);
    }

    // 2. Trigger failure during audit INSERT (after BOTH gradebook_columns AND courses have been updated)
    await db.execute(sql`
      CREATE OR REPLACE FUNCTION fail_audit_sync_tx_test() RETURNS trigger AS $$
      BEGIN
        IF NEW.course_id = 'gbsync-course' AND NEW.action = 'Updated Gradebook Components & Synced RPS' THEN
          RAISE EXCEPTION 'Simulated audit insert failure during sync';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);
    await db.execute(sql`
      CREATE TRIGGER trg_fail_audit_sync_tx_test
      BEFORE INSERT ON audit_logs
      FOR EACH ROW EXECUTE FUNCTION fail_audit_sync_tx_test();
    `);

    try {
      const failedAuditSync = await req('PUT', '/api/courses/gbsync-course/gradebook/components/sync', {
        assessmentComponents: [
          { code: 'KUIS', title: 'Kuis Diubah', weight: 30, kind: 'component' },
          { code: 'UTS', title: 'UTS Diubah', weight: 70, kind: 'component' },
        ],
        columns: [
          {
            persistedId: 'gbsync-col-kuis',
            sourceType: 'manual',
            sourceId: null,
            title: 'Kuis Diubah',
            kind: 'manual',
            componentCode: 'KUIS',
            weight: 30,
            maxPoints: 100,
            bonusMax: 0,
            sortOrder: 10,
          },
          {
            persistedId: 'gbsync-col-uts',
            sourceType: 'manual',
            sourceId: null,
            title: 'UTS Diubah',
            kind: 'exam',
            componentCode: 'UTS',
            weight: 70,
            maxPoints: 100,
            bonusMax: 0,
            sortOrder: 20,
          },
        ],
      });
      assert.equal(failedAuditSync.status, 500);

      // BOTH gradebook_columns AND courses.assessmentComponents must roll back
      const colsAfterAuditFail = await db
        .select()
        .from(schema.gradebookColumns)
        .where(eq(schema.gradebookColumns.courseId, 'gbsync-course'));
      assert.equal(colsAfterAuditFail.find((c) => c.id === 'gbsync-col-kuis')?.title, 'Kuis');
      assert.equal(Number(colsAfterAuditFail.find((c) => c.id === 'gbsync-col-uts')?.weight), 60);

      const [courseAfterAuditFail] = await db
        .select()
        .from(schema.courses)
        .where(eq(schema.courses.id, 'gbsync-course'));
      assert.deepEqual(courseAfterAuditFail?.assessmentComponents, initialAssessmentComponents);
    } finally {
      await db.execute(sql`DROP TRIGGER IF EXISTS trg_fail_audit_sync_tx_test ON audit_logs;`);
      await db.execute(sql`DROP FUNCTION IF EXISTS fail_audit_sync_tx_test();`);
    }

    // 3. Valid sync commits atomically (including converting bonus -> manual with bonusMax: 0)
    const okSync = await req('PUT', '/api/courses/gbsync-course/gradebook/components/sync', {
      assessmentComponents: [
        { code: 'KUIS', title: 'Kuis', weight: 30, kind: 'component' },
        { code: 'KEAKTIVAN', title: 'Keaktivan Utama', weight: 10, kind: 'component' },
        { code: 'UTS', title: 'UTS', weight: 40, kind: 'component' },
        { code: 'PROYEK', title: 'Proyek Akhir', weight: 20, kind: 'component' },
      ],
      columns: [
        {
          persistedId: 'gbsync-col-kuis',
          sourceType: 'manual',
          sourceId: null,
          title: 'Kuis',
          kind: 'manual',
          componentCode: 'KUIS',
          weight: 30,
          maxPoints: 100,
          bonusMax: 0,
          sortOrder: 10,
        },
        {
          persistedId: 'gbsync-col-bonus',
          sourceType: 'manual',
          sourceId: null,
          title: 'Keaktivan Utama',
          kind: 'manual',
          componentCode: 'KEAKTIVAN',
          weight: 10,
          maxPoints: 100,
          bonusMax: 0,
          sortOrder: 20,
        },
        {
          persistedId: 'gbsync-col-uts',
          sourceType: 'manual',
          sourceId: null,
          title: 'UTS',
          kind: 'exam',
          componentCode: 'UTS',
          weight: 40,
          maxPoints: 100,
          bonusMax: 0,
          sortOrder: 30,
        },
        {
          persistedId: null,
          sourceType: 'manual',
          sourceId: null,
          title: 'Proyek Akhir',
          kind: 'manual',
          componentCode: 'PROYEK',
          weight: 20,
          maxPoints: 100,
          bonusMax: 0,
          sortOrder: 40,
        },
      ],
    });
    assert.equal(okSync.status, 200);
    const okBody = (await okSync.json()) as {
      columns: Array<{ id: string; title: string; kind: string; bonusMax: number; weight: number | null; componentCode: string | null }>;
      assessmentComponents: Array<{ code: string; title: string; weight: number }>;
    };
    assert.equal(okBody.columns.length, 4);
    assert.equal(okBody.assessmentComponents.length, 4);

    const flippedCol = okBody.columns.find((c) => c.id === 'gbsync-col-bonus');
    assert.ok(flippedCol);
    assert.equal(flippedCol.kind, 'manual');
    assert.equal(flippedCol.bonusMax, 0);
    assert.equal(flippedCol.weight, 10);
    assert.equal(flippedCol.componentCode, 'KEAKTIVAN');

    const insertedCol = okBody.columns.find((c) => c.title === 'Proyek Akhir');
    assert.ok(insertedCol);
    assert.equal(insertedCol.weight, 20);
    assert.equal(insertedCol.componentCode, 'PROYEK');

    const [courseAfterOk] = await db
      .select()
      .from(schema.courses)
      .where(eq(schema.courses.id, 'gbsync-course'));
    assert.equal((courseAfterOk?.assessmentComponents as Array<{ code: string }>).length, 4);

    const auditsAfterOk = await db
      .select()
      .from(schema.auditLogs)
      .where(eq(schema.auditLogs.courseId, 'gbsync-course'));
    assert.equal(
      auditsAfterOk.some((a) => a.action === 'Updated Gradebook Components & Synced RPS'),
      true
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    await closeDatabase();
  }
});
