import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';

test('Milestone 1 Grading Parity API integration (G9, G1, G2, G3, G4, G5)', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const [{ app }, { getDb, runMigrations, closeDatabase }, schema, { createSession }] = await Promise.all([
    import('../../server.ts'),
    import('../db/client.ts'),
    import('../db/schema.ts'),
    import('../repositories/sessionsRepo.ts'),
  ]);

  await runMigrations();
  const db = getDb();
  const now = new Date();

  // Seed 2 lecturers, 2 enrolled students in Course A, 1 unenrolled outsider student
  await db.insert(schema.users).values([
    { id: 'gp-lec-a', role: 'dosen', name: 'Dr. Lec A', email: 'gp-la@example.test', initials: 'LA' },
    { id: 'gp-lec-b', role: 'dosen', name: 'Dr. Lec B', email: 'gp-lb@example.test', initials: 'LB' },
    { id: 'gp-stu-1', role: 'mahasiswa', name: 'Budi Santoso', email: 'gp-s1@example.test', nim: '260001', initials: 'BS' },
    { id: 'gp-stu-2', role: 'mahasiswa', name: 'Ayu Lestari', email: 'gp-s2@example.test', nim: '260002', initials: 'AL' },
    { id: 'gp-stu-out', role: 'mahasiswa', name: 'Outsider Student', email: 'gp-out@example.test', nim: '269999', initials: 'OS' },
  ]);

  await db.insert(schema.courses).values([
    {
      id: 'gp-course-a',
      lecturerId: 'gp-lec-a',
      code: 'GP-101',
      title: 'Grading Parity Course A',
      instructor: 'Dr. Lec A',
      semester: 'Test',
      coverImage: '',
      scheduleLabel: '',
      nextClassLabel: '',
      meeting: {},
      weights: [],
      cplOutcomes: [],
      cpmkOutcomes: [],
      sections: [],
      studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] },
    },
    {
      id: 'gp-course-b',
      lecturerId: 'gp-lec-b',
      code: 'GP-202',
      title: 'Grading Parity Course B',
      instructor: 'Dr. Lec B',
      semester: 'Test',
      coverImage: '',
      scheduleLabel: '',
      nextClassLabel: '',
      meeting: {},
      weights: [],
      cplOutcomes: [],
      cpmkOutcomes: [],
      sections: [],
      studentAILimits: { enabled: true, dailyMessageLimit: 20, usedToday: 0, hintsOnly: true, allowedFeatures: ['assistant'] },
    },
  ]);

  await db.insert(schema.enrollments).values([
    { id: 'gp-enr-1', courseId: 'gp-course-a', studentId: 'gp-stu-1' },
    { id: 'gp-enr-2', courseId: 'gp-course-a', studentId: 'gp-stu-2' },
    { id: 'gp-enr-out', courseId: 'gp-course-b', studentId: 'gp-stu-out' },
  ]);

  await db.insert(schema.assignments).values({
    id: 'gp-asg-a',
    courseId: 'gp-course-a',
    title: 'Tugas Rubrik 100',
    category: 'Assignments',
    dueDate: '2020-01-01', // past deadline -> isLate must be true server-side
    dueTime: '23:59',
    points: 100,
    allowedAttempts: 2,
    publicToken: 'gp-pub-tok-1',
    published: true,
    brief: 'Jelaskan konsep validasi silang.',
    instructions: [],
    rubric: [
      { id: 'rc1', title: 'Konsep', maxPoints: 60, levels: [] },
      { id: 'rc2', title: 'Analisis', maxPoints: 40, levels: [] },
    ],
    attachments: [],
    commonErrors: [],
    elements: [],
    versions: [],
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.liveSessions).values({
    id: 'gp-live-a',
    courseId: 'gp-course-a',
    title: 'Live Quiz 30',
    scheduledDate: '2026-05-01',
    startTime: '10:00',
    joinWindowLabel: 'Open',
    status: 'live',
    joinWindowOpen: true,
    elements: [{ id: 'el1', type: 'short_answer', title: 'Q1', prompt: 'Q1', points: 30, required: true }],
    versions: [],
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.liveAttempts).values({
    id: 'gp-live-att-1',
    sessionId: 'gp-live-a',
    studentId: 'gp-stu-1',
    checkedInAt: now.toISOString(),
    submittedAt: now.toISOString(),
    lastSavedAt: now.toISOString(),
    answers: { el1: 'Jawaban live' },
    revision: 1,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.aiRecommendations).values({
    id: 'gp-rec-a',
    courseId: 'gp-course-a',
    kind: 'student_support',
    title: 'Rec A',
    detail: 'Detail',
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(schema.agentTasks).values({
    id: 'gp-task-a',
    courseId: 'gp-course-a',
    title: 'Running Task',
    status: 'running',
    progressPct: 30,
    summary: 'In progress',
    createdAtLabel: 'Just now',
    createdAt: now,
    updatedAt: now,
  });

  const sessLecA = await createSession('gp-lec-a');
  const sessLecB = await createSession('gp-lec-b');
  const sessStu1 = await createSession('gp-stu-1');

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const req = (
    token: string,
    method: string,
    path: string,
    body?: unknown
  ) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  try {
    // ---------------------------------------------------------
    // G9: State transition restrictions on recommendations & tasks
    // ---------------------------------------------------------
    const badTaskJump = await req(sessLecA.token, 'PATCH', '/api/agent-tasks/gp-task-a', { status: 'approved' });
    assert.equal(badTaskJump.status, 409);

    const okRecApprove = await req(sessLecA.token, 'PATCH', '/api/recommendations/gp-rec-a', { status: 'approved' });
    assert.equal(okRecApprove.status, 200);

    const badRecReopen = await req(sessLecA.token, 'PATCH', '/api/recommendations/gp-rec-a', { status: 'pending' });
    assert.equal(badRecReopen.status, 409);

    // ---------------------------------------------------------
    // G1: Live session grade bounds check (0..100 normalized scale)
    // ---------------------------------------------------------
    const liveOverMax = await req(sessLecA.token, 'POST', '/api/live-sessions/gp-live-a/grade', {
      studentId: 'gp-stu-1',
      score: 105,
      feedback: 'Too high',
    });
    assert.equal(liveOverMax.status, 400);

    const liveNeg = await req(sessLecA.token, 'POST', '/api/live-sessions/gp-live-a/grade', {
      studentId: 'gp-stu-1',
      score: -5,
      feedback: 'Negative',
    });
    assert.equal(liveNeg.status, 400);

    const liveValid = await req(sessLecA.token, 'POST', '/api/live-sessions/gp-live-a/grade', {
      studentId: 'gp-stu-1',
      score: 28,
      feedback: 'Bagus',
    });
    assert.equal(liveValid.status, 200);

    // ---------------------------------------------------------
    // G1 + G3: Student submits past deadline (isLate = true), attachment + linkUrl stored
    // ---------------------------------------------------------
    const subRes1 = await req(sessStu1.token, 'POST', '/api/assignments/gp-asg-a/submit', {
      mode: 'typed',
      textResponse: 'Stratified K-Fold menjaga proporsi kelas.',
      attachmentName: 'jawaban.txt',
      attachmentText: 'Lampiran tambahan tentang validasi silang.',
      linkUrl: 'https://example.org/notebook',
    });
    assert.equal(subRes1.status, 200);
    const sub1Data = (await subRes1.json()) as {
      submission: { id: string; isLate: boolean; attachmentText: string; linkUrl: string };
    };
    const sub1Id = sub1Data.submission.id;
    assert.equal(sub1Data.submission.isLate, true);
    assert.match(sub1Data.submission.attachmentText, /Lampiran tambahan/);
    assert.equal(sub1Data.submission.linkUrl, 'https://example.org/notebook');

    // G3: Participants list includes BOTH gp-stu-1 (submitted) AND gp-stu-2 (non-submitter)
    const partRes = await req(sessLecA.token, 'GET', '/api/assignments/gp-asg-a/participants');
    assert.equal(partRes.status, 200);
    const partData = (await partRes.json()) as {
      participants: Array<{ student: { id: string }; submission: unknown }>;
    };
    assert.equal(partData.participants.length, 2);
    const nonSub = partData.participants.find((p) => p.student.id === 'gp-stu-2');
    assert.ok(nonSub && nonSub.submission === null);

    // G3: Attachment download returns inline content when attachmentText exists
    const dlRes = await req(sessLecA.token, 'GET', `/api/submissions/${sub1Id}/attachment-download`);
    assert.equal(dlRes.status, 200);
    const dlData = (await dlRes.json()) as { inlineContent?: string; fileName: string };
    assert.equal(dlData.fileName, 'jawaban.txt');
    assert.match(dlData.inlineContent ?? '', /Lampiran tambahan/);

    // ---------------------------------------------------------
    // G1: Score & rubric validation
    // ---------------------------------------------------------
    const badNeg = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/grade`, {
      score: -10,
      rubricScores: { rc1: 0, rc2: 0 },
      feedback: 'Invalid',
      releaseNow: false,
    });
    assert.equal(badNeg.status, 400);

    const badOverMax = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/grade`, {
      score: 120,
      rubricScores: { rc1: 60, rc2: 40 },
      feedback: 'Too high',
      releaseNow: false,
    });
    assert.equal(badOverMax.status, 400);

    const badCritMax = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/grade`, {
      score: 90,
      rubricScores: { rc1: 70, rc2: 20 }, // rc1 max is 60
      feedback: 'Crit over max',
      releaseNow: false,
    });
    assert.equal(badCritMax.status, 400);

    const badSum = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/grade`, {
      score: 95,
      rubricScores: { rc1: 50, rc2: 30 }, // sum 80 != 95
      feedback: 'Sum mismatch',
      releaseNow: false,
    });
    assert.equal(badSum.status, 400);

    // Publish refused when rubric criteria missing
    const badMissingCritPublish = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/grade`, {
      score: 50,
      rubricScores: { rc1: 50 },
      feedback: 'Incomplete rubric',
      releaseNow: true,
    });
    assert.equal(badMissingCritPublish.status, 400);

    // ---------------------------------------------------------
    // G2: draft-evaluation binding, per-finding review (no grade mutation), annotations CRUD
    // ---------------------------------------------------------
    const unboundAi = await req(sessLecA.token, 'POST', '/api/ai/draft-evaluation', {});
    assert.equal(unboundAi.status, 400);

    const crossLecturerAi = await req(sessLecB.token, 'POST', '/api/ai/draft-evaluation', {
      submissionId: sub1Id,
    });
    assert.equal(crossLecturerAi.status, 403);

    // Save AI draft with 2 pending findings
    const setDraftRes = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/ai-draft`, {
      draft: {
        generatedAt: new Date().toISOString(),
        generatedForRevision: 1,
        suggestedScore: 86,
        summaryFeedback: 'Ringkasan AI',
        strengths: ['Konsep jelas'],
        improvements: ['Tambahkan contoh numerik'],
        annotations: [],
        findings: [
          { id: 'f-1', quote: 'Stratified K-Fold', comment: 'Tepat sekali', severity: 'positive', status: 'pending' },
          { id: 'f-2', quote: 'proporsi kelas', comment: 'Bisa diperdalam', severity: 'minor', status: 'pending' },
        ],
        approved: false,
        missedErrors: [],
      },
    });
    assert.equal(setDraftRes.status, 200);

    // Review finding f-1 -> approve; confirm submission status stays 'submitted' and score stays null
    const review1 = await req(sessLecA.token, 'PATCH', `/api/submissions/${sub1Id}/ai-draft/review`, {
      action: 'approve',
      findingId: 'f-1',
    });
    assert.equal(review1.status, 200);
    const review1Body = (await review1.json()) as {
      submission: { status: string; score?: number; aiDraft: { findings: Array<{ id: string; status: string }> } };
    };
    assert.equal(review1Body.submission.status, 'submitted');
    assert.equal(review1Body.submission.score, undefined);
    assert.equal(review1Body.submission.aiDraft.findings[0]?.status, 'approved');

    // Save valid draft grade (88 = 52 + 36)
    const draftGradeRes = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/grade`, {
      score: 88,
      rubricScores: { rc1: 52, rc2: 36 },
      feedback: 'Bagus.',
      releaseNow: false,
    });
    assert.equal(draftGradeRes.status, 200);

    // Publish MUST be refused (409) because finding f-2 is still pending!
    const blockedRelease = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/release`, {});
    assert.equal(blockedRelease.status, 409);

    // Edit f-2 -> now 0 pending findings
    const review2 = await req(sessLecA.token, 'PATCH', `/api/submissions/${sub1Id}/ai-draft/review`, {
      action: 'edit',
      findingId: 'f-2',
      editedComment: 'Tambahkan ilustrasi pembagian lipatan.',
    });
    assert.equal(review2.status, 200);

    // Re-running setAiDraft preserves lecturer's saved decisions on f-1 & f-2
    const regenDraft = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/ai-draft`, {
      draft: {
        generatedAt: new Date().toISOString(),
        generatedForRevision: 1,
        suggestedScore: 89,
        summaryFeedback: 'Ringkasan baru',
        strengths: [],
        improvements: [],
        annotations: [],
        findings: [
          { id: 'nf-1', quote: 'Stratified K-Fold', comment: 'New wording', severity: 'positive', status: 'pending' },
          { id: 'nf-2', quote: 'proporsi kelas', comment: 'New wording 2', severity: 'minor', status: 'pending' },
        ],
        approved: false,
        missedErrors: [],
      },
    });
    assert.equal(regenDraft.status, 200);
    const regenBody = (await regenDraft.json()) as {
      submission: { aiDraft: { findings: Array<{ status: string; editedComment?: string }> } };
    };
    assert.equal(regenBody.submission.aiDraft.findings[0]?.status, 'approved');
    assert.equal(regenBody.submission.aiDraft.findings[1]?.status, 'edited');
    assert.equal(regenBody.submission.aiDraft.findings[1]?.editedComment, 'Tambahkan ilustrasi pembagian lipatan.');

    // G1: Flagged AI miss writes to BOTH submission.aiDraft.missedErrors AND assignments.commonErrors
    const flagRes = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/ai-missed-error`, {
      errorNote: 'Tidak menyebutkan kebocoran data pada normalisasi',
    });
    assert.equal(flagRes.status, 200);
    const [asgAfterFlag] = await db
      .select()
      .from(schema.assignments)
      .where(eq(schema.assignments.id, 'gp-asg-a'));
    const commonErrors = Array.isArray(asgAfterFlag?.commonErrors)
      ? (asgAfterFlag.commonErrors as string[])
      : [];
    assert.ok(
      commonErrors.includes('Tidak menyebutkan kebocoran data pada normalisasi')
    );

    // G2 P1: Inline annotation add (with severity), edit, delete
    const addAnn = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/annotations`, {
      quote: 'Stratified K-Fold',
      comment: 'Definisi tepat',
      severity: 'positive',
    });
    assert.equal(addAnn.status, 200);
    const annList = ((await addAnn.json()) as { submission: { annotations: Array<{ id: string; severity: string }> } }).submission.annotations;
    assert.equal(annList.length, 1);
    assert.equal(annList[0]?.severity, 'positive');
    const annId = annList[0]!.id;

    const patchAnn = await req(sessLecA.token, 'PATCH', `/api/submissions/${sub1Id}/annotations/${annId}`, {
      comment: 'Definisi sangat tepat',
      severity: 'major',
    });
    assert.equal(patchAnn.status, 200);

    const delAnn = await req(sessLecA.token, 'DELETE', `/api/submissions/${sub1Id}/annotations/${annId}`);
    assert.equal(delAnn.status, 200);
    const delAnnBody = (await delAnn.json()) as { submission: { annotations: unknown[] } };
    assert.equal(delAnnBody.submission.annotations.length, 0);

    // ---------------------------------------------------------
    // G5: Release, post-release edit, republish, unrelease, ISO timestamps
    // ---------------------------------------------------------
    const relRes = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/release`, {});
    assert.equal(relRes.status, 200);
    const relBody = (await relRes.json()) as { releaseRecord: { releasedAt: string; action: string } };
    assert.ok(Number.isFinite(Date.parse(relBody.releaseRecord.releasedAt)));
    assert.equal(relBody.releaseRecord.action, 'publish');

    // Override out of bounds -> 400
    const badOvr = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/override`, {
      overrideScore: 105,
      reason: 'Too high',
    });
    assert.equal(badOvr.status, 400);

    // Valid override on released submission logs post_release_edit in grade_releases
    const okOvr = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/override`, {
      overrideScore: 92,
      reason: 'Bonus ketepatan analisis',
    });
    assert.equal(okOvr.status, 200);
    const okOvrBody = (await okOvr.json()) as { releaseRecord?: { action: string; releasedAt: string } };
    assert.equal(okOvrBody.releaseRecord?.action, 'post_release_edit');
    assert.ok(Number.isFinite(Date.parse(okOvrBody.releaseRecord?.releasedAt ?? '')));

    // Republish & Unrelease
    const repubRes = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/republish`, {});
    assert.equal(repubRes.status, 200);
    const repubBody = (await repubRes.json()) as { releaseRecord: { action: string } };
    assert.equal(repubBody.releaseRecord.action, 'republish');

    const unrelRes = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/unrelease`, {
      reason: 'Perlu verifikasi ulang',
    });
    assert.equal(unrelRes.status, 200);
    const unrelBody = (await unrelRes.json()) as {
      submission: { released: boolean };
      releaseRecord: { action: string };
    };
    assert.equal(unrelBody.submission.released, false);
    assert.equal(unrelBody.releaseRecord.action, 'unrelease');

    // G3: Grade history endpoint returns entries for this submission
    const histRes = await req(sessLecA.token, 'GET', `/api/submissions/${sub1Id}/grade-history`);
    assert.equal(histRes.status, 200);
    const histBody = (await histRes.json()) as { history: Array<{ id: string }> };
    assert.ok(histBody.history.length >= 3);

    // ---------------------------------------------------------
    // G1 + H2: Resubmission clears & snapshots prior score/feedback (masked for student, visible to lecturer) + enforces allowedAttempts=2
    // ---------------------------------------------------------
    const resub2 = await req(sessStu1.token, 'POST', '/api/assignments/gp-asg-a/submit', {
      mode: 'typed',
      textResponse: 'Revisi kedua yang lebih lengkap.',
    });
    assert.equal(resub2.status, 200);
    const resub2Body = (await resub2.json()) as {
      submission: {
        status: string;
        score?: number;
        released: boolean;
        previousGradeSnapshot?: { score?: number; overrideScore?: number };
      };
    };
    assert.equal(resub2Body.submission.status, 'submitted');
    assert.equal(resub2Body.submission.score, undefined);
    assert.equal(resub2Body.submission.released, false);
    assert.equal(resub2Body.submission.previousGradeSnapshot, undefined);

    const lecPartAfterResub = await req(sessLecA.token, 'GET', '/api/assignments/gp-asg-a/participants');
    assert.equal(lecPartAfterResub.status, 200);
    const lecPartBody = (await lecPartAfterResub.json()) as {
      participants: Array<{
        student: { id: string };
        submission: {
          previousGradeSnapshot?: { score?: number; overrideScore?: number; wasReleased?: boolean };
        } | null;
      }>;
    };
    const stu1Part = lecPartBody.participants.find((p) => p.student.id === 'gp-stu-1');
    assert.equal(stu1Part?.submission?.previousGradeSnapshot?.score, 88);
    assert.equal(stu1Part?.submission?.previousGradeSnapshot?.overrideScore, 92);
    assert.equal(stu1Part?.submission?.previousGradeSnapshot?.wasReleased, false);

    // 3rd attempt exceeds allowedAttempts (2) -> 409
    const resub3 = await req(sessStu1.token, 'POST', '/api/assignments/gp-asg-a/submit', {
      mode: 'typed',
      textResponse: 'Percobaan ketiga harus ditolak.',
    });
    assert.equal(resub3.status, 409);

    // ---------------------------------------------------------
    // G4: Paper extract enrolled match & ambiguous skip + on-behalf enrolment enforcement
    // ---------------------------------------------------------
    const paperMatch = await req(sessLecA.token, 'POST', '/api/assignments/gp-asg-a/paper-extract', {
      fileName: 'lembar1.txt',
      rawText: 'NIM: 260002 - Ayu Lestari\nJawaban tertulis soal 1.',
    });
    assert.equal(paperMatch.status, 200);
    const paperMatchBody = (await paperMatch.json()) as {
      matchStatus: string;
      matchedStudent: { id: string } | null;
    };
    assert.equal(paperMatchBody.matchStatus, 'matched');
    assert.equal(paperMatchBody.matchedStudent?.id, 'gp-stu-2');

    const paperAmbiguous = await req(sessLecA.token, 'POST', '/api/assignments/gp-asg-a/paper-extract', {
      fileName: 'lembar_amb.txt',
      rawText: 'Kerja kelompok 260001 dan 260002',
    });
    assert.equal(paperAmbiguous.status, 200);
    const paperAmbBody = (await paperAmbiguous.json()) as {
      matchStatus: string;
      matchedStudent: unknown;
    };
    assert.equal(paperAmbBody.matchStatus, 'ambiguous');
    assert.equal(paperAmbBody.matchedStudent, null);

    // On-behalf submit for unenrolled outsider -> 403
    const outsiderOnBehalf = await req(sessLecA.token, 'POST', '/api/assignments/gp-asg-a/submit', {
      mode: 'paper_scan',
      textResponse: 'Lembar luar',
      onBehalfOfStudentId: 'gp-stu-out',
    });
    assert.equal(outsiderOnBehalf.status, 403);

    // On-behalf submit for enrolled gp-stu-2 -> 200
    const stu2Paper = await req(sessLecA.token, 'POST', '/api/assignments/gp-asg-a/submit', {
      mode: 'paper_scan',
      textResponse: 'Jawaban Ayu Lestari',
      attachmentName: 'ayu_scan.txt',
      onBehalfOfStudentId: 'gp-stu-2',
    });
    assert.equal(stu2Paper.status, 200);
    const sub2Id = ((await stu2Paper.json()) as { submission: { id: string } }).submission.id;

    // Grade stu2 validly (80 = 50 + 30) and leave sub1 ungraded; test batch continueOnError
    const g2Res = await req(sessLecA.token, 'POST', `/api/submissions/${sub2Id}/grade`, {
      score: 80,
      rubricScores: { rc1: 50, rc2: 30 },
      feedback: 'Cukup baik',
      releaseNow: false,
    });
    assert.equal(g2Res.status, 200);

    const batchRes = await req(sessLecA.token, 'POST', '/api/grades/release-batch', {
      courseId: 'gp-course-a',
      assignmentId: 'gp-asg-a',
      continueOnError: true,
    });
    assert.equal(batchRes.status, 200);
    const batchBody = (await batchRes.json()) as {
      count: number;
      releasedIds: string[];
      results: Array<{ submissionId: string; status: string }>;
    };
    assert.equal(batchBody.count, 1);
    assert.deepEqual(batchBody.releasedIds, [sub2Id]);
    assert.ok(batchBody.results.some((r) => r.submissionId === sub2Id && r.status === 'released'));

    // ---------------------------------------------------------
    // G9: Course-scoped lecturer audit (/api/courses/:id/audit); global /api/audit is admin-only
    // ---------------------------------------------------------
    assert.equal((await req(sessLecA.token, 'GET', '/api/audit')).status, 403);
    assert.equal((await req(sessLecB.token, 'GET', '/api/audit')).status, 403);
    assert.equal((await req(sessLecB.token, 'GET', '/api/courses/gp-course-a/audit')).status, 403);

    const auditLecA = await req(sessLecA.token, 'GET', '/api/courses/gp-course-a/audit');
    assert.equal(auditLecA.status, 200);
    const auditABody = (await auditLecA.json()) as { logs: Array<{ target: string }> };
    assert.ok(auditABody.logs.length > 0);

    const auditLecB = await req(sessLecB.token, 'GET', '/api/courses/gp-course-b/audit');
    assert.equal(auditLecB.status, 200);
    const auditBBody = (await auditLecB.json()) as { logs: Array<{ target: string; details: string }> };
    const leaked = auditBBody.logs.filter(
      (l) => l.target.includes(sub1Id) || l.target.includes(sub2Id) || l.target.includes('gp-live-a')
    );
    assert.equal(leaked.length, 0, 'Lecturer B must not see Lecturer A course audit entries');
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
