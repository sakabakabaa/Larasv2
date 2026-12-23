import test from 'node:test';
import assert from 'node:assert/strict';
import { and, eq, sql } from 'drizzle-orm';

async function setupDb() {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [
    { app },
    { getDb, runMigrations, closeDatabase },
    schema,
    { createSession },
    gradesRepo,
    gradebookRepo,
    batchPreGradingRepo,
    gradingRules,
  ] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
    import('../repositories/gradesRepo.ts'),
    import('../repositories/gradebookRepo.ts'),
    import('../repositories/batchPreGradingRepo.ts'),
    import('../../src/shared/gradingRules.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  return { app, db, closeDatabase, schema, createSession, gradesRepo, gradebookRepo, batchPreGradingRepo, gradingRules };
}

test('Items 1, 3, 4, 5: gradebook column release parity, elementAnswers readiness, missing rubric criterion reject, and batch sync staleness/merge', async (t) => {
  const { app, db, closeDatabase, schema, createSession, gradesRepo, batchPreGradingRepo, gradingRules } =
    await setupDb();

  const now = new Date();
  const nowIso = now.toISOString();

  await db.insert(schema.users).values([
    { id: 'rf-lec', role: 'dosen', name: 'Dr. Release Fix', email: 'rf-lec@example.test', initials: 'RF' },
    { id: 'rf-stu-ready', role: 'mahasiswa', name: 'Ready Student', email: 'rf-s1@example.test', nim: 'RF001', initials: 'RS' },
    { id: 'rf-stu-stale', role: 'mahasiswa', name: 'Stale Student', email: 'rf-s2@example.test', nim: 'RF002', initials: 'SS' },
    { id: 'rf-stu-pending', role: 'mahasiswa', name: 'Pending Student', email: 'rf-s3@example.test', nim: 'RF003', initials: 'PS' },
    { id: 'rf-stu-missing-rub', role: 'mahasiswa', name: 'Missing Rubric Student', email: 'rf-s4@example.test', nim: 'RF004', initials: 'MR' },
    { id: 'rf-stu-already', role: 'mahasiswa', name: 'Already Released Student', email: 'rf-s5@example.test', nim: 'RF005', initials: 'AR' },
    { id: 'rf-stu-ungraded', role: 'mahasiswa', name: 'Ungraded Student', email: 'rf-s6@example.test', nim: 'RF006', initials: 'US' },
  ]);

  await db.insert(schema.courses).values({
    id: 'rf-course',
    lecturerId: 'rf-lec',
    code: 'RF-101',
    title: 'Release Fixes Course',
    instructor: 'Dr. Release Fix',
    semester: 'Test',
    coverImage: '',
    scheduleLabel: '',
    nextClassLabel: '',
    meeting: {},
    weights: [],
    cplOutcomes: [],
    cpmkOutcomes: [],
    sections: [],
    studentAILimits: {
      enabled: true,
      dailyMessageLimit: 20,
      usedToday: 0,
      hintsOnly: true,
      allowedFeatures: ['assistant'],
    },
  });

  await db.insert(schema.enrollments).values(
    ['rf-stu-ready', 'rf-stu-stale', 'rf-stu-pending', 'rf-stu-missing-rub', 'rf-stu-already', 'rf-stu-ungraded'].map(
      (studentId, idx) => ({ id: `rf-enr-${idx}`, courseId: 'rf-course', studentId })
    )
  );

  const rubric = [
    { id: 'rc-konsep', title: 'Konsep', maxPoints: 60, levels: [] },
    { id: 'rc-analisis', title: 'Analisis', maxPoints: 40, levels: [] },
  ];
  const rubricHash = gradingRules.computeRubricHash(rubric);

  await db.insert(schema.assignments).values([
    {
      id: 'rf-asg-pub',
      courseId: 'rf-course',
      title: 'Tugas Column Publish',
      category: 'Assignments',
      dueDate: '2030-01-01',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 2,
      publicToken: 'rf-tok-pub',
      published: true,
      brief: 'Test brief',
      instructions: [],
      rubric,
      attachments: [],
      commonErrors: [],
      elements: [],
      versions: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'rf-asg-elem',
      courseId: 'rf-course',
      title: 'Tugas Interaktif',
      category: 'Assignments',
      dueDate: '2030-01-01',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 2,
      publicToken: 'rf-tok-elem',
      published: true,
      brief: 'Interactive brief',
      instructions: [],
      rubric,
      attachments: [],
      commonErrors: [],
      elements: [{ id: 'el-q1', type: 'short_answer', title: 'Q1', prompt: 'Q1', points: 100, required: true }],
      versions: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'rf-asg-many',
      courseId: 'rf-course',
      title: 'Tugas Massal 305',
      category: 'Assignments',
      dueDate: '2030-01-01',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 1,
      publicToken: 'rf-tok-many',
      published: true,
      brief: 'Many submissions',
      instructions: [],
      rubric: [],
      attachments: [],
      commonErrors: [],
      elements: [],
      versions: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'rf-asg-batch',
      courseId: 'rf-course',
      title: 'Tugas Batch AI',
      category: 'Assignments',
      dueDate: '2030-01-01',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 2,
      publicToken: 'rf-tok-batch',
      published: true,
      brief: 'Batch brief',
      instructions: [],
      rubric,
      attachments: [],
      commonErrors: [],
      elements: [],
      versions: [],
      createdAt: now,
      updatedAt: now,
    },
  ]);

  await db.insert(schema.gradebookColumns).values([
    {
      id: 'rf-col-pub',
      courseId: 'rf-course',
      sourceType: 'assignment',
      sourceId: 'rf-asg-pub',
      title: 'Tugas Column Publish',
      componentCode: null,
      kind: 'assignment',
      maxPoints: 100,
      sortOrder: 10,
      published: false,
      locked: false,
      includeInTotal: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'rf-col-many',
      courseId: 'rf-course',
      sourceType: 'assignment',
      sourceId: 'rf-asg-many',
      title: 'Tugas Massal 305',
      componentCode: null,
      kind: 'assignment',
      maxPoints: 100,
      sortOrder: 20,
      published: false,
      locked: false,
      includeInTotal: true,
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const makeHash = (textResponse: string, elementAnswers?: Record<string, unknown>) =>
    gradingRules.computeSubmissionContentHash({
      textResponse,
      elementAnswers,
    });

  const earlierReleasedAt = new Date('2025-05-01T12:00:00.000Z');

  await db.insert(schema.submissions).values([
    // Ready graded submission with fresh approved-findings aiDraft (approved: false initially)
    {
      id: 'rf-sub-ready',
      assignmentId: 'rf-asg-pub',
      courseId: 'rf-course',
      studentId: 'rf-stu-ready',
      status: 'graded',
      submittedAt: nowIso,
      submissionMode: 'typed',
      textResponse: 'Jawaban lengkap siap rilis',
      revisions: [{ id: 'r1', textResponse: 'Jawaban lengkap siap rilis', submittedAt: nowIso }],
      score: 85,
      rubricScores: { 'rc-konsep': 50, 'rc-analisis': 35 },
      feedback: 'Bagus',
      gradedAt: nowIso,
      released: false,
      aiDraft: {
        generatedAt: nowIso,
        generatedForRevision: 1,
        contentHash: makeHash('Jawaban lengkap siap rilis'),
        rubricHash,
        suggestedScore: 85,
        summaryFeedback: 'Bagus',
        rubricSuggestions: [],
        missedErrors: [],
        approved: false,
        findings: [
          {
            id: 'f1',
            criterionId: 'rc-konsep',
            quote: 'Jawaban lengkap',
            comment: 'Tepat',
            severity: 'positive',
            status: 'approved',
          },
        ],
      },
      annotations: [],
      createdAt: now,
      updatedAt: now,
    },
    // Stale AI draft submission (content changed)
    {
      id: 'rf-sub-stale',
      assignmentId: 'rf-asg-pub',
      courseId: 'rf-course',
      studentId: 'rf-stu-stale',
      status: 'graded',
      submittedAt: nowIso,
      submissionMode: 'typed',
      textResponse: 'Versi terbaru setelah revisi',
      revisions: [{ id: 'r1', textResponse: 'Versi terbaru setelah revisi', submittedAt: nowIso }],
      score: 80,
      rubricScores: { 'rc-konsep': 45, 'rc-analisis': 35 },
      feedback: 'OK',
      gradedAt: nowIso,
      released: false,
      aiDraft: {
        generatedAt: nowIso,
        generatedForRevision: 1,
        contentHash: makeHash('Versi lama sebelum revisi'),
        rubricHash,
        suggestedScore: 80,
        summaryFeedback: 'OK',
        rubricSuggestions: [],
        missedErrors: [],
        approved: true,
      },
      annotations: [],
      createdAt: now,
      updatedAt: now,
    },
    // Pending AI findings submission
    {
      id: 'rf-sub-pending',
      assignmentId: 'rf-asg-pub',
      courseId: 'rf-course',
      studentId: 'rf-stu-pending',
      status: 'graded',
      submittedAt: nowIso,
      submissionMode: 'typed',
      textResponse: 'Jawaban dengan finding pending',
      revisions: [{ id: 'r1', textResponse: 'Jawaban dengan finding pending', submittedAt: nowIso }],
      score: 75,
      rubricScores: { 'rc-konsep': 45, 'rc-analisis': 30 },
      feedback: 'Cek',
      gradedAt: nowIso,
      released: false,
      aiDraft: {
        generatedAt: nowIso,
        generatedForRevision: 1,
        contentHash: makeHash('Jawaban dengan finding pending'),
        rubricHash,
        suggestedScore: 75,
        summaryFeedback: 'Cek',
        rubricSuggestions: [],
        missedErrors: [],
        approved: false,
        findings: [
          {
            id: 'f-pend',
            criterionId: 'rc-konsep',
            quote: 'finding pending',
            comment: 'Perlu ditinjau',
            severity: 'minor',
            status: 'pending',
          },
        ],
      },
      annotations: [],
      createdAt: now,
      updatedAt: now,
    },
    // Missing rubric criterion submission
    {
      id: 'rf-sub-missing-rub',
      assignmentId: 'rf-asg-pub',
      courseId: 'rf-course',
      studentId: 'rf-stu-missing-rub',
      status: 'graded',
      submittedAt: nowIso,
      submissionMode: 'typed',
      textResponse: 'Jawaban kurang rubrik',
      revisions: [{ id: 'r1', textResponse: 'Jawaban kurang rubrik', submittedAt: nowIso }],
      score: 50,
      rubricScores: { 'rc-konsep': 50 },
      feedback: 'Belum lengkap',
      gradedAt: nowIso,
      released: false,
      annotations: [],
      createdAt: now,
      updatedAt: now,
    },
    // Already released submission whose releasedAt must NOT be overwritten
    {
      id: 'rf-sub-already',
      assignmentId: 'rf-asg-pub',
      courseId: 'rf-course',
      studentId: 'rf-stu-already',
      status: 'graded',
      submittedAt: nowIso,
      submissionMode: 'typed',
      textResponse: 'Sudah dirilis sebelumnya',
      revisions: [{ id: 'r1', textResponse: 'Sudah dirilis sebelumnya', submittedAt: nowIso }],
      score: 90,
      rubricScores: { 'rc-konsep': 55, 'rc-analisis': 35 },
      feedback: 'Mantap',
      gradedAt: nowIso,
      released: true,
      releasedAt: earlierReleasedAt,
      releasedAtLabel: earlierReleasedAt.toISOString(),
      annotations: [],
      createdAt: now,
      updatedAt: now,
    },
    // Ungraded submission
    {
      id: 'rf-sub-ungraded',
      assignmentId: 'rf-asg-pub',
      courseId: 'rf-course',
      studentId: 'rf-stu-ungraded',
      status: 'submitted',
      submittedAt: nowIso,
      submissionMode: 'typed',
      textResponse: 'Belum dinilai',
      revisions: [{ id: 'r1', textResponse: 'Belum dinilai', submittedAt: nowIso }],
      released: false,
      annotations: [],
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const lecSession = await createSession('rf-lec');
  const authHeaders = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'LarasApp',
    Authorization: `Bearer ${lecSession.token}`,
  };

  const server = app.listen(0);
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // ---------------------------------------------------------
    // ITEM 1: Publishing & hiding a gradebook column
    // ---------------------------------------------------------
    await t.test('Item 1: column publish gates readiness, preserves releasedAt, audits, and handles >300', async () => {
    const pubRes = await fetch(
      `${baseUrl}/api/courses/rf-course/gradebook/columns/rf-col-pub`,
      {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ published: true }),
      }
    );
    assert.equal(pubRes.status, 200);
    const pubBody = (await pubRes.json()) as {
      column: { published: boolean };
      releaseCount: number;
      releasedCount?: number;
      skippedCount?: number;
      skipped?: Array<{ submissionId: string; studentId: string; reason: string }>;
    };

    assert.equal(pubBody.column.published, true);
    assert.equal(pubBody.releaseCount, 1);
    assert.equal(pubBody.releasedCount, 1);
    assert.equal(pubBody.skippedCount, 3);
    assert.ok(Array.isArray(pubBody.skipped) && pubBody.skipped.length === 3);
    const skippedIds = new Set(pubBody.skipped.map((s) => s.submissionId));
    assert.ok(skippedIds.has('rf-sub-stale'));
    assert.ok(skippedIds.has('rf-sub-pending'));
    assert.ok(skippedIds.has('rf-sub-missing-rub'));
    assert.ok(pubBody.skipped.every((s) => typeof s.reason === 'string' && s.reason.length > 0));

    // Verify DB states
    const [subReady] = await db.select().from(schema.submissions).where(eq(schema.submissions.id, 'rf-sub-ready'));
    assert.equal(subReady.released, true);
    assert.equal((subReady.aiDraft as { approved?: boolean } | null)?.approved, true);

    const [subStale] = await db.select().from(schema.submissions).where(eq(schema.submissions.id, 'rf-sub-stale'));
    assert.equal(subStale.released, false);

    const [subPending] = await db.select().from(schema.submissions).where(eq(schema.submissions.id, 'rf-sub-pending'));
    assert.equal(subPending.released, false);

    const [subMissingRub] = await db.select().from(schema.submissions).where(eq(schema.submissions.id, 'rf-sub-missing-rub'));
    assert.equal(subMissingRub.released, false);

    const [subAlready] = await db.select().from(schema.submissions).where(eq(schema.submissions.id, 'rf-sub-already'));
    assert.equal(subAlready.released, true);
    assert.equal(subAlready.releasedAt?.toISOString(), earlierReleasedAt.toISOString(), 'already-released releasedAt must not be overwritten');

    // Verify per-submission audit written for newly released submission
    const releaseAudits = await db
      .select()
      .from(schema.auditLogs)
      .where(
        and(
          eq(schema.auditLogs.courseId, 'rf-course'),
          eq(schema.auditLogs.action, 'Released Submission Grade'),
          eq(schema.auditLogs.targetId, 'rf-sub-ready')
        )
      );
    assert.equal(releaseAudits.length, 1);

    // Hide column -> must unrelease both rf-sub-ready and rf-sub-already and audit each
    const hideRes = await fetch(
      `${baseUrl}/api/courses/rf-course/gradebook/columns/rf-col-pub`,
      {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ published: false }),
      }
    );
    assert.equal(hideRes.status, 200);
    const hideBody = (await hideRes.json()) as {
      column: { published: boolean };
      releaseCount: number;
    };
    assert.equal(hideBody.column.published, false);
    assert.equal(hideBody.releaseCount, 2);

    const unreleaseAudits = await db
      .select()
      .from(schema.auditLogs)
      .where(
        and(
          eq(schema.auditLogs.courseId, 'rf-course'),
          eq(schema.auditLogs.action, 'Unreleased Submission Grade')
        )
      );
    const unreleasedTargetIds = new Set(unreleaseAudits.map((a) => a.targetId));
    assert.ok(unreleasedTargetIds.has('rf-sub-ready'));
    assert.ok(unreleasedTargetIds.has('rf-sub-already'));
    assert.equal(unreleasedTargetIds.has('rf-sub-stale'), false);

    // Item 1: > 300 submissions must NOT silently drop any
    const manyUsers = Array.from({ length: 305 }, (_, i) => ({
      id: `rf-many-stu-${i}`,
      role: 'mahasiswa' as const,
      name: `Many Student ${i}`,
      email: `rf-many-${i}@example.test`,
      nim: `RFM${String(i).padStart(4, '0')}`,
      initials: 'MS',
    }));
    await db.insert(schema.users).values(manyUsers);
    await db.insert(schema.submissions).values(
      manyUsers.map((u, i) => ({
        id: `rf-many-sub-${i}`,
        assignmentId: 'rf-asg-many',
        courseId: 'rf-course',
        studentId: u.id,
        status: 'graded' as const,
        submittedAt: nowIso,
        submissionMode: 'typed' as const,
        textResponse: `Ans ${i}`,
        revisions: [{ id: `r-${i}`, textResponse: `Ans ${i}`, submittedAt: nowIso }],
        score: 80,
        gradedAt: nowIso,
        released: false,
        annotations: [],
        createdAt: now,
        updatedAt: now,
      }))
    );

    const pubManyRes = await fetch(
      `${baseUrl}/api/courses/rf-course/gradebook/columns/rf-col-many`,
      {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ published: true }),
      }
    );
    assert.equal(pubManyRes.status, 200);
    const pubManyBody = (await pubManyRes.json()) as {
      releaseCount: number;
      releasedCount?: number;
      skippedCount?: number;
    };
    assert.equal(pubManyBody.releaseCount, 305);
    assert.equal(pubManyBody.releasedCount, 305);
    assert.equal(pubManyBody.skippedCount, 0);

    const releasedMany = await db
      .select({ id: schema.submissions.id })
      .from(schema.submissions)
      .where(and(eq(schema.submissions.assignmentId, 'rf-asg-many'), eq(schema.submissions.released, true)));
    assert.equal(releasedMany.length, 305);

    // Atomicity: if submission update fails while publishing/hiding, column change MUST roll back.
    await db.execute(sql`
      CREATE OR REPLACE FUNCTION fail_sub_unrelease_tx_test() RETURNS trigger AS $$
      BEGIN
        IF OLD.assignment_id = 'rf-asg-many' AND OLD.released = true AND NEW.released = false THEN
          RAISE EXCEPTION 'Simulated submission unrelease failure';
        END IF;
        RETURN NEW;
      END;
      $$ LANGUAGE plpgsql;
    `);
    await db.execute(sql`
      CREATE TRIGGER trg_fail_sub_unrelease_tx_test
      BEFORE UPDATE ON submissions
      FOR EACH ROW EXECUTE FUNCTION fail_sub_unrelease_tx_test();
    `);
    try {
      const failHideRes = await fetch(
        `${baseUrl}/api/courses/rf-course/gradebook/columns/rf-col-many`,
        {
          method: 'PATCH',
          headers: authHeaders,
          body: JSON.stringify({ published: false }),
        }
      );
      assert.equal(failHideRes.status, 500);
      const [colAfterFail] = await db
        .select({ published: schema.gradebookColumns.published })
        .from(schema.gradebookColumns)
        .where(eq(schema.gradebookColumns.id, 'rf-col-many'));
      assert.equal(colAfterFail.published, true, 'column.published must roll back when submission sync fails');
    } finally {
      await db.execute(sql`DROP TRIGGER IF EXISTS trg_fail_sub_unrelease_tx_test ON submissions;`);
      await db.execute(sql`DROP FUNCTION IF EXISTS fail_sub_unrelease_tx_test();`);
    }
    });

    // ---------------------------------------------------------
    // ITEM 3: elementAnswers passed to checkSubmissionPublishReadiness in gradesRepo
    // ---------------------------------------------------------
    await t.test('Item 3: gradesRepo passes elementAnswers to checkSubmissionPublishReadiness', async () => {
    const elemAnswers = { 'el-q1': 'Jawaban elemen interaktif lengkap' };
    const elemContentHash = makeHash('', elemAnswers);
    const makeElemDraft = () => ({
      generatedAt: nowIso,
      generatedForRevision: 1,
      contentHash: elemContentHash,
      rubricHash,
      suggestedScore: 88,
      summaryFeedback: 'Bagus',
      rubricSuggestions: [],
      missedErrors: [],
      approved: true,
    });

    await db.insert(schema.submissions).values([
      {
        id: 'rf-elem-sub-1',
        assignmentId: 'rf-asg-elem',
        courseId: 'rf-course',
        studentId: 'rf-stu-ready',
        status: 'submitted',
        submittedAt: nowIso,
        submissionMode: 'typed',
        textResponse: '',
        elementAnswers: elemAnswers,
        revisions: [{ id: 're1', textResponse: '', elementAnswers: elemAnswers, submittedAt: nowIso }],
        released: false,
        aiDraft: makeElemDraft(),
        annotations: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'rf-elem-sub-2',
        assignmentId: 'rf-asg-elem',
        courseId: 'rf-course',
        studentId: 'rf-stu-stale',
        status: 'graded',
        submittedAt: nowIso,
        submissionMode: 'typed',
        textResponse: '',
        elementAnswers: elemAnswers,
        revisions: [{ id: 're2', textResponse: '', elementAnswers: elemAnswers, submittedAt: nowIso }],
        score: 88,
        rubricScores: { 'rc-konsep': 52, 'rc-analisis': 36 },
        feedback: 'OK',
        gradedAt: nowIso,
        released: false,
        aiDraft: makeElemDraft(),
        annotations: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'rf-elem-sub-3',
        assignmentId: 'rf-asg-elem',
        courseId: 'rf-course',
        studentId: 'rf-stu-pending',
        status: 'graded',
        submittedAt: nowIso,
        submissionMode: 'typed',
        textResponse: '',
        elementAnswers: elemAnswers,
        revisions: [{ id: 're3', textResponse: '', elementAnswers: elemAnswers, submittedAt: nowIso }],
        score: 88,
        rubricScores: { 'rc-konsep': 52, 'rc-analisis': 36 },
        feedback: 'OK',
        gradedAt: nowIso,
        released: false,
        aiDraft: makeElemDraft(),
        annotations: [],
        createdAt: now,
        updatedAt: now,
      },
    ]);

    // 3a: gradeSubmissionRecord
    const gradedElem = await gradesRepo.gradeSubmissionRecord({
      submissionId: 'rf-elem-sub-1',
      score: 88,
      rubricScores: { 'rc-konsep': 52, 'rc-analisis': 36 },
      feedback: 'Bagus',
      releaseNow: true,
      releasedById: 'rf-lec',
      releasedByName: 'Dr. Release Fix',
    });
    assert.equal(gradedElem?.submission.released, true);

    // 3b: releaseSingleSubmissionAtomic
    const releasedElemSingle = await gradesRepo.releaseSingleSubmissionAtomic({
      submissionId: 'rf-elem-sub-2',
      releasedById: 'rf-lec',
      releasedByName: 'Dr. Release Fix',
    });
    assert.equal(releasedElemSingle?.submission.released, true);

    // 3c: releaseBatchGradesAtomic
    const releasedElemBatch = await gradesRepo.releaseBatchGradesAtomic({
      allowedCourseIds: ['rf-course'],
      submissionIds: ['rf-elem-sub-3'],
      releasedById: 'rf-lec',
      releasedByName: 'Dr. Release Fix',
    });
    assert.equal(releasedElemBatch.count, 1);
    });

    // ---------------------------------------------------------
    // ITEM 4: Missing rubric criterion in AI suggestions -> 409 / skipped in bulk
    // ---------------------------------------------------------
    await t.test('Item 4: missing rubric criterion fails with 409 on single accept and skips in bulk', async () => {
    await db.insert(schema.submissions).values([
      {
        id: 'rf-acc-missing',
        assignmentId: 'rf-asg-batch',
        courseId: 'rf-course',
        studentId: 'rf-stu-ready',
        status: 'submitted',
        submittedAt: nowIso,
        submissionMode: 'typed',
        textResponse: 'Sub missing rubric criterion',
        revisions: [{ id: 'rb1', textResponse: 'Sub missing rubric criterion', submittedAt: nowIso }],
        released: false,
        aiDraft: {
          generatedAt: nowIso,
          generatedForRevision: 1,
          contentHash: makeHash('Sub missing rubric criterion'),
          rubricHash,
          source: 'batch_ai',
          reviewStatus: 'pending',
          confidenceScore: 0.95,
          confidenceLevel: 'high',
          flags: [],
          suggestedScore: 55,
          summaryFeedback: 'Good concept',
          rubricSuggestions: [{ criterionId: 'rc-konsep', suggestedPoints: 55, rationale: 'OK' }],
          missedErrors: [],
          approved: false,
        },
        annotations: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'rf-acc-complete',
        assignmentId: 'rf-asg-batch',
        courseId: 'rf-course',
        studentId: 'rf-stu-stale',
        status: 'submitted',
        submittedAt: nowIso,
        submissionMode: 'typed',
        textResponse: 'Sub complete rubric criteria',
        revisions: [{ id: 'rb2', textResponse: 'Sub complete rubric criteria', submittedAt: nowIso }],
        released: false,
        aiDraft: {
          generatedAt: nowIso,
          generatedForRevision: 1,
          contentHash: makeHash('Sub complete rubric criteria'),
          rubricHash,
          source: 'batch_ai',
          reviewStatus: 'pending',
          confidenceScore: 0.95,
          confidenceLevel: 'high',
          flags: [],
          suggestedScore: 85,
          summaryFeedback: 'Complete',
          rubricSuggestions: [
            { criterionId: 'rc-konsep', suggestedPoints: 50, rationale: 'OK' },
            { criterionId: 'rc-analisis', suggestedPoints: 35, rationale: 'OK' },
          ],
          missedErrors: [],
          approved: false,
        },
        annotations: [],
        createdAt: now,
        updatedAt: now,
      },
    ]);

    await assert.rejects(
      () =>
        batchPreGradingRepo.acceptSubmissionAiSuggestion({
          submissionId: 'rf-acc-missing',
          actor: { id: 'rf-lec', name: 'Dr. Release Fix', role: 'dosen' },
        }),
      (err: unknown) => {
        const e = err as { status?: number; message?: string };
        return e.status === 409 && Boolean(e.message?.includes('Analisis'));
      }
    );

    const bulkAccept = await batchPreGradingRepo.acceptAllHighConfidenceForAssignment({
      courseId: 'rf-course',
      assignmentId: 'rf-asg-batch',
      actor: { id: 'rf-lec', name: 'Dr. Release Fix', role: 'dosen' },
    });
    assert.equal(bulkAccept.acceptedCount, 1);
    assert.equal(bulkAccept.skippedCount, 1);
    assert.equal(bulkAccept.updatedSubmissions[0]?.id, 'rf-acc-complete');
    });

    // ---------------------------------------------------------
    // ITEM 5: applyBatchSyncResults checks revision/hash and preserves lecturer decisions
    // ---------------------------------------------------------
    await t.test('Item 5: applyBatchSyncResults skips resubmitted work and preserves lecturer decisions', async () => {
    const origText = 'Original batch submission text';
    const origHash = makeHash(origText);
    const keepText = 'Unchanged batch text with quote here for decision';
    const keepHash = makeHash(keepText);

    await db.insert(schema.submissions).values([
      {
        id: 'rf-sync-resubmitted',
        assignmentId: 'rf-asg-batch',
        courseId: 'rf-course',
        studentId: 'rf-stu-pending',
        status: 'submitted',
        submittedAt: nowIso,
        submissionMode: 'typed',
        textResponse: 'Resubmitted text after batch started',
        revisions: [
          { id: 'rs1', textResponse: origText, submittedAt: nowIso },
          { id: 'rs2', textResponse: 'Resubmitted text after batch started', submittedAt: nowIso },
        ],
        released: false,
        aiDraft: {
          generatedAt: nowIso,
          generatedForRevision: 1,
          contentHash: origHash,
          rubricHash,
          suggestedScore: 60,
          summaryFeedback: 'Keep old draft or do not overwrite',
          rubricSuggestions: [],
          missedErrors: [],
          approved: false,
        },
        annotations: [],
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'rf-sync-keep-decisions',
        assignmentId: 'rf-asg-batch',
        courseId: 'rf-course',
        studentId: 'rf-stu-missing-rub',
        status: 'submitted',
        submittedAt: nowIso,
        submissionMode: 'typed',
        textResponse: keepText,
        revisions: [{ id: 'rk1', textResponse: keepText, submittedAt: nowIso }],
        released: false,
        aiDraft: {
          generatedAt: nowIso,
          generatedForRevision: 1,
          contentHash: keepHash,
          rubricHash,
          suggestedScore: 70,
          summaryFeedback: 'Old summary',
          rubricSuggestions: [],
          missedErrors: ['old missed error'],
          approved: true,
          findings: [
            {
              id: 'f-decided',
              criterionId: 'rc-konsep',
              quote: 'batch text with quote here',
              comment: 'Original comment',
              severity: 'minor',
              status: 'edited',
              editedComment: 'Lecturer edited note',
            },
          ],
        },
        annotations: [],
        createdAt: now,
        updatedAt: now,
      },
    ]);

    await batchPreGradingRepo.createBatchWithItems({
      id: 'rf-batch-1',
      courseId: 'rf-course',
      assignmentId: 'rf-asg-batch',
      actor: { id: 'rf-lec', name: 'Dr. Release Fix', role: 'dosen' },
      model: 'gemini-2.5-flash',
      courseLanguage: 'id',
      eligibleCount: 2,
      skippedCount: 0,
      skipBreakdown: {},
      estimatedInputTokens: 100,
      estimatedOutputTokens: 100,
      estimatedCostUsd: 0.01,
      items: [
        {
          id: 'rf-bi-resub',
          submissionId: 'rf-sync-resubmitted',
          anonymousRef: 'ref_1',
          requestIndex: 0,
          submissionRevision: 1,
          contentHash: origHash,
        },
        {
          id: 'rf-bi-keep',
          submissionId: 'rf-sync-keep-decisions',
          anonymousRef: 'ref_2',
          requestIndex: 1,
          submissionRevision: 1,
          contentHash: keepHash,
        },
      ],
    });

    const synced = await batchPreGradingRepo.applyBatchSyncResults({
      batchId: 'rf-batch-1',
      outcomes: [
        {
          itemId: 'rf-bi-resub',
          submissionId: 'rf-sync-resubmitted',
          status: 'succeeded',
          aiDraft: {
            generatedAt: nowIso,
            generatedForRevision: 1,
            contentHash: origHash,
            rubricHash,
            suggestedScore: 99,
            summaryFeedback: 'Should NOT overwrite',
            strengths: [],
            improvements: [],
            annotations: [],
            rubricSuggestions: [],
            missedErrors: [],
            approved: false,
          },
        },
        {
          itemId: 'rf-bi-keep',
          submissionId: 'rf-sync-keep-decisions',
          status: 'succeeded',
          aiDraft: {
            generatedAt: nowIso,
            generatedForRevision: 1,
            contentHash: keepHash,
            rubricHash,
            suggestedScore: 78,
            summaryFeedback: 'New summary',
            strengths: [],
            improvements: [],
            annotations: [],
            rubricSuggestions: [],
            missedErrors: ['new missed error'],
            approved: false,
            findings: [
              {
                id: 'f-new',
                criterionId: 'rc-konsep',
                quote: 'batch text with quote here',
                comment: 'New AI comment',
                severity: 'minor',
                status: 'pending',
              },
            ],
          },
        },
      ],
      totalInputTokens: 100,
      totalOutputTokens: 100,
      actualCostUsd: 0.01,
    });

    assert.equal(synced?.status, 'partly_failed');
    assert.equal(synced?.succeededCount, 1);
    assert.equal(synced?.failedCount, 1);

    const [biResub] = await db
      .select()
      .from(schema.aiGradingBatchItems)
      .where(eq(schema.aiGradingBatchItems.id, 'rf-bi-resub'));
    assert.equal(biResub.status, 'failed');
    assert.ok(biResub.errorMessage && biResub.errorMessage.toLowerCase().includes('changed'));

    const [subResub] = await db
      .select()
      .from(schema.submissions)
      .where(eq(schema.submissions.id, 'rf-sync-resubmitted'));
    assert.equal((subResub.aiDraft as { suggestedScore?: number })?.suggestedScore, 60);

    const [subKeep] = await db
      .select()
      .from(schema.submissions)
      .where(eq(schema.submissions.id, 'rf-sync-keep-decisions'));
    const keptDraft = subKeep.aiDraft as {
      suggestedScore?: number;
      missedErrors?: string[];
      findings?: Array<{ status: string; editedComment?: string }>;
    };
    assert.equal(keptDraft.suggestedScore, 78);
    assert.equal(keptDraft.findings?.[0]?.status, 'edited');
    assert.equal(keptDraft.findings?.[0]?.editedComment, 'Lecturer edited note');
    assert.deepEqual(keptDraft.missedErrors, ['old missed error', 'new missed error']);
    });
  } finally {
    server.close();
    await closeDatabase();
  }
});
