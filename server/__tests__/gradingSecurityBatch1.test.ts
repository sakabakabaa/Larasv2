import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';

test('Grading security batch 1 (C1, H1, H2, M1, M3)', async () => {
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

  await db.insert(schema.users).values([
    { id: 'gsb1-lec-a', role: 'dosen', name: 'Dr. GSB Lec A', email: 'gsb1-la@example.test', initials: 'LA' },
    { id: 'gsb1-lec-b', role: 'dosen', name: 'Dr. GSB Lec B', email: 'gsb1-lb@example.test', initials: 'LB' },
    { id: 'gsb1-stu-1', role: 'mahasiswa', name: 'Budi Santoso', email: 'gsb1-s1@example.test', nim: '270001', initials: 'BS' },
    { id: 'gsb1-stu-2', role: 'mahasiswa', name: 'Ayu Lestari', email: 'gsb1-s2@example.test', nim: '270002', initials: 'AL' },
    { id: 'gsb1-stu-3', role: 'mahasiswa', name: 'Citra Dewi', email: 'gsb1-s3@example.test', nim: '270003', initials: 'CD' },
    { id: 'gsb1-stu-out', role: 'mahasiswa', name: 'Outsider', email: 'gsb1-out@example.test', nim: '279999', initials: 'OS' },
  ]);

  await db.insert(schema.courses).values([
    {
      id: 'gsb1-course-a',
      lecturerId: 'gsb1-lec-a',
      code: 'GSB-101',
      title: 'Security Course A',
      instructor: 'Dr. GSB Lec A',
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
      id: 'gsb1-course-b',
      lecturerId: 'gsb1-lec-b',
      code: 'GSB-202',
      title: 'Security Course B',
      instructor: 'Dr. GSB Lec B',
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
    { id: 'gsb1-enr-1', courseId: 'gsb1-course-a', studentId: 'gsb1-stu-1' },
    { id: 'gsb1-enr-2', courseId: 'gsb1-course-a', studentId: 'gsb1-stu-2' },
    { id: 'gsb1-enr-3', courseId: 'gsb1-course-a', studentId: 'gsb1-stu-3' },
    { id: 'gsb1-enr-out', courseId: 'gsb1-course-b', studentId: 'gsb1-stu-out' },
  ]);

  await db.insert(schema.assignments).values([
    {
      id: 'gsb1-asg-a',
      courseId: 'gsb1-course-a',
      title: 'Security Assignment A',
      category: 'Assignments',
      dueDate: '2026-12-31',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 5,
      publicToken: 'gsb1-pub-tok-a',
      published: true,
      brief: 'Explain cross-validation.',
      instructions: [],
      rubric: [
        { id: 'rc1', title: 'Concept', maxPoints: 60, levels: [] },
        { id: 'rc2', title: 'Analysis', maxPoints: 40, levels: [] },
      ],
      attachments: [],
      commonErrors: [],
      elements: [],
      versions: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'gsb1-asg-b',
      courseId: 'gsb1-course-b',
      title: 'Security Assignment B',
      category: 'Assignments',
      dueDate: '2026-12-31',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 5,
      publicToken: 'gsb1-pub-tok-b',
      published: true,
      brief: 'Course B assignment.',
      instructions: [],
      rubric: [{ id: 'rcb1', title: 'Overall', maxPoints: 100, levels: [] }],
      attachments: [],
      commonErrors: [],
      elements: [],
      versions: [],
      createdAt: now,
      updatedAt: now,
    },
  ]);

  const sessLecA = await createSession('gsb1-lec-a');
  const sessLecB = await createSession('gsb1-lec-b');
  const sessStu1 = await createSession('gsb1-stu-1');
  const sessStu2 = await createSession('gsb1-stu-2');
  const sessStu3 = await createSession('gsb1-stu-3');
  const sessStuOut = await createSession('gsb1-stu-out');

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const req = (token: string | null, method: string, path: string, body?: unknown) =>
    fetch(`${base}${path}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  try {
    // -----------------------------------------------------------------
    // Setup submissions for stu1, stu2, stu3, and Course B stuOut
    // -----------------------------------------------------------------
    const s1Res = await req(sessStu1.token, 'POST', '/api/assignments/gsb1-asg-a/submit', {
      mode: 'typed',
      textResponse: 'Stu1 answer rev 1',
    });
    assert.equal(s1Res.status, 200);
    const sub1Id = ((await s1Res.json()) as { submission: { id: string } }).submission.id;

    const s2Res = await req(sessStu2.token, 'POST', '/api/assignments/gsb1-asg-a/submit', {
      mode: 'typed',
      textResponse: 'Stu2 answer rev 1',
    });
    assert.equal(s2Res.status, 200);
    const sub2Id = ((await s2Res.json()) as { submission: { id: string } }).submission.id;

    const s3Res = await req(sessStu3.token, 'POST', '/api/assignments/gsb1-asg-a/submit', {
      mode: 'typed',
      textResponse: 'Stu3 answer rev 1',
    });
    assert.equal(s3Res.status, 200);
    const sub3Id = ((await s3Res.json()) as { submission: { id: string } }).submission.id;

    const sOutRes = await req(sessStuOut.token, 'POST', '/api/assignments/gsb1-asg-b/submit', {
      mode: 'typed',
      textResponse: 'Outsider Course B answer',
    });
    assert.equal(sOutRes.status, 200);
    const subOutId = ((await sOutRes.json()) as { submission: { id: string } }).submission.id;

    // Lecturer A saves AI draft (with approved & rejected findings + missed error),
    // annotations, and draft grade (unreleased) on sub1
    assert.equal(
      (
        await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/ai-draft`, {
          draft: {
            generatedAt: new Date().toISOString(),
            generatedForRevision: 1,
            suggestedScore: 72,
            summaryFeedback: 'AI SECRET SUMMARY',
            strengths: ['Clear intro'],
            improvements: ['Add proofs'],
            annotations: [{ quote: 'Stu1', comment: 'RAW AI ANNOTATION' }],
            findings: [
              { id: 'f-app', quote: 'Stu1', comment: 'Approved finding', severity: 'positive', status: 'approved' },
              { id: 'f-rej', quote: 'rev 1', comment: 'REJECTED AI FINDING', severity: 'major', status: 'rejected' },
            ],
            approved: true,
            missedErrors: ['SECRET MISSED ERROR ON DRAFT'],
          },
        })
      ).status,
      200
    );

    assert.equal(
      (
        await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/annotations`, {
          quote: 'Stu1 answer',
          comment: 'Lecturer authored annotation',
          severity: 'positive',
        })
      ).status,
      200
    );
    assert.equal(
      (
        await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/annotations`, {
          quote: 'rev 1',
          comment: 'Second lecturer annotation',
          severity: 'minor',
        })
      ).status,
      200
    );

    assert.equal(
      (
        await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/grade`, {
          score: 80,
          rubricScores: { rc1: 50, rc2: 30 },
          feedback: 'SECRET FEEDBACK',
          releaseNow: false,
        })
      ).status,
      200
    );

    // =================================================================
    // C1: POST /api/submissions/:id/feedback-read on unreleased grade
    // =================================================================
    // Student exploit attempt on own unreleased submission -> 409
    const stu1UnreleasedRead = await req(sessStu1.token, 'POST', `/api/submissions/${sub1Id}/feedback-read`, {
      actedOn: true,
    });
    assert.equal(stu1UnreleasedRead.status, 409);
    const stu1UnrelBody = await stu1UnreleasedRead.text();
    assert.equal(stu1UnrelBody.includes('SECRET FEEDBACK'), false);
    assert.equal(stu1UnrelBody.includes('AI SECRET SUMMARY'), false);

    // Verify DB was NOT mutated by student attempt
    const [sub1DbAfterBlocked] = await db
      .select()
      .from(schema.submissions)
      .where(eq(schema.submissions.id, sub1Id));
    assert.equal(sub1DbAfterBlocked?.feedbackActedOn, false);
    assert.equal(sub1DbAfterBlocked?.feedbackReadAt, null);

    // Cross-student & other-lecturer denial -> 403
    assert.equal(
      (await req(sessStu2.token, 'POST', `/api/submissions/${sub1Id}/feedback-read`, { actedOn: true })).status,
      403
    );
    assert.equal(
      (await req(sessLecB.token, 'POST', `/api/submissions/${sub1Id}/feedback-read`, { actedOn: true })).status,
      403
    );

    // Lecturer owner still works on unreleased submission and receives full view
    const lecUnreleasedRead = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/feedback-read`, {
      actedOn: false,
    });
    assert.equal(lecUnreleasedRead.status, 200);
    const lecUnrelBody = (await lecUnreleasedRead.json()) as {
      submission: { score?: number; feedback?: string; aiDraft?: { summaryFeedback?: string } };
    };
    assert.equal(lecUnrelBody.submission.score, 80);
    assert.equal(lecUnrelBody.submission.feedback, 'SECRET FEEDBACK');
    assert.equal(lecUnrelBody.submission.aiDraft?.summaryFeedback, 'AI SECRET SUMMARY');

    // =================================================================
    // M3: Override + Release sub1, verify student whitelist across ALL paths
    // =================================================================
    assert.equal(
      (
        await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/override`, {
          overrideScore: 85,
          reason: 'SECRET OVERRIDE REASON',
        })
      ).status,
      200
    );
    assert.equal(
      (await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/release`, {})).status,
      200
    );

    // Student feedback-read now succeeds (200) and returns ONLY masked/whitelisted view
    const stu1ReleasedRead = await req(sessStu1.token, 'POST', `/api/submissions/${sub1Id}/feedback-read`, {
      actedOn: true,
    });
    assert.equal(stu1ReleasedRead.status, 200);
    const stu1RelReadJson = (await stu1ReleasedRead.json()) as { submission: Record<string, unknown> };
    const stu1RelSub = stu1RelReadJson.submission;
    assert.equal(stu1RelSub.score, 85); // effective score
    assert.equal(stu1RelSub.overrideScore, undefined);
    assert.equal(stu1RelSub.overrideReason, undefined);
    assert.equal(stu1RelSub.aiDraft, undefined);
    assert.equal('aiDraft' in stu1RelSub, false);
    assert.equal('overrideReason' in stu1RelSub, false);
    assert.equal(stu1RelSub.feedback, 'SECRET FEEDBACK');
    assert.deepEqual(stu1RelSub.rubricScores, { rc1: 50, rc2: 30 });
    assert.equal(stu1RelSub.released, true);
    assert.equal(stu1RelSub.status, 'graded');
    assert.equal(stu1RelSub.feedbackActedOn, true);
    assert.ok(typeof stu1RelSub.feedbackReadAt === 'string');
    assert.equal((stu1RelSub.annotations as Array<{ comment: string }>).length, 2);
    const stu1RelReadStr = JSON.stringify(stu1RelReadJson);
    assert.equal(stu1RelReadStr.includes('AI SECRET SUMMARY'), false);
    assert.equal(stu1RelReadStr.includes('REJECTED AI FINDING'), false);
    assert.equal(stu1RelReadStr.includes('SECRET MISSED ERROR ON DRAFT'), false);
    assert.equal(stu1RelReadStr.includes('SECRET OVERRIDE REASON'), false);
    assert.equal(stu1RelReadStr.includes('contentHash'), false);
    assert.equal(stu1RelReadStr.includes('rubricHash'), false);

    // Student GET /api/workspace also enforces M3 whitelist
    const stu1WsRes = await req(sessStu1.token, 'GET', '/api/workspace');
    assert.equal(stu1WsRes.status, 200);
    const stu1WsBody = (await stu1WsRes.json()) as {
      submissions: Array<Record<string, unknown>>;
      assignments: Array<Record<string, unknown>>;
    };
    const stu1WsSub = stu1WsBody.submissions.find((s) => s.id === sub1Id)!;
    assert.ok(stu1WsSub);
    assert.equal(stu1WsSub.score, 85);
    assert.equal('aiDraft' in stu1WsSub, false);
    assert.equal('overrideReason' in stu1WsSub, false);
    assert.equal('overrideScore' in stu1WsSub, false);
    const stu1WsSubStr = JSON.stringify(stu1WsSub);
    assert.equal(stu1WsSubStr.includes('REJECTED AI FINDING'), false);
    assert.equal(stu1WsSubStr.includes('SECRET OVERRIDE REASON'), false);
    assert.equal(stu1WsSubStr.includes('contentHash'), false);

    // Lecturer workspace STILL gets complete view (overrideReason, aiDraft, hashes, rejected findings)
    const lecAWsBeforeResub = await req(sessLecA.token, 'GET', '/api/workspace');
    assert.equal(lecAWsBeforeResub.status, 200);
    const lecAWsSub = ((await lecAWsBeforeResub.json()) as { submissions: Array<Record<string, unknown>> }).submissions.find(
      (s) => s.id === sub1Id
    )!;
    assert.equal(lecAWsSub.score, 80);
    assert.equal(lecAWsSub.overrideScore, 85);
    assert.equal(lecAWsSub.overrideReason, 'SECRET OVERRIDE REASON');
    assert.ok(lecAWsSub.aiDraft && typeof (lecAWsSub.aiDraft as Record<string, unknown>).contentHash === 'string');

    // =================================================================
    // M1: ai-missed-error & commonErrors stripped from student workspace
    // =================================================================
    // Cross-student & other-lecturer denial
    assert.equal(
      (await req(sessStu2.token, 'POST', `/api/submissions/${sub1Id}/ai-missed-error`, { errorNote: 'hack' })).status,
      403
    );
    assert.equal(
      (await req(sessLecB.token, 'POST', `/api/submissions/${sub1Id}/ai-missed-error`, { errorNote: 'hack' })).status,
      403
    );

    const missedRes = await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/ai-missed-error`, {
      errorNote: 'Budi Santoso plagiarized paragraph 2',
    });
    assert.equal(missedRes.status, 200);

    // Other student (stu2) workspace must NOT contain commonErrors or raw lecturer note
    const stu2WsRes = await req(sessStu2.token, 'GET', '/api/workspace');
    assert.equal(stu2WsRes.status, 200);
    const stu2WsText = await stu2WsRes.text();
    assert.equal(stu2WsText.includes('Budi Santoso plagiarized paragraph 2'), false);
    const stu2WsData = JSON.parse(stu2WsText) as { assignments: Array<Record<string, unknown>> };
    const stu2AsgA = stu2WsData.assignments.find((a) => a.id === 'gsb1-asg-a')!;
    assert.equal('commonErrors' in stu2AsgA, false);

    // Public assignment preview must also omit commonErrors
    const pubAsgRes = await req(null, 'GET', '/api/public/assignments/gsb1-pub-tok-a');
    assert.equal(pubAsgRes.status, 200);
    const pubAsgBody = (await pubAsgRes.json()) as { assignment: Record<string, unknown> };
    assert.equal('commonErrors' in pubAsgBody.assignment, false);

    // Lecturer workspace STILL gets commonErrors
    const lecAWsAfterMissed = await req(sessLecA.token, 'GET', '/api/workspace');
    assert.equal(lecAWsAfterMissed.status, 200);
    const lecAsgA = (
      (await lecAWsAfterMissed.json()) as { assignments: Array<{ id: string; commonErrors?: string[] }> }
    ).assignments.find((a) => a.id === 'gsb1-asg-a')!;
    assert.ok(lecAsgA.commonErrors?.includes('Budi Santoso plagiarized paragraph 2'));

    // =================================================================
    // H2: Resubmit masking, wasReleased snapshot, clearing draft annotations & aiDraft
    // =================================================================
    // Case A: stu2 has an UNRELEASED draft grade, annotation, and AI draft
    assert.equal(
      (
        await req(sessLecA.token, 'POST', `/api/submissions/${sub2Id}/ai-draft`, {
          draft: {
            generatedAt: new Date().toISOString(),
            generatedForRevision: 1,
            suggestedScore: 77,
            summaryFeedback: 'UNRELEASED AI DRAFT',
            strengths: [],
            improvements: [],
            annotations: [],
            findings: [],
            approved: true,
            missedErrors: [],
          },
        })
      ).status,
      200
    );
    assert.equal(
      (
        await req(sessLecA.token, 'POST', `/api/submissions/${sub2Id}/annotations`, {
          quote: 'Stu2 answer',
          comment: 'UNRELEASED DRAFT ANNOTATION',
          severity: 'minor',
        })
      ).status,
      200
    );
    assert.equal(
      (
        await req(sessLecA.token, 'POST', `/api/submissions/${sub2Id}/grade`, {
          score: 77,
          rubricScores: { rc1: 47, rc2: 30 },
          feedback: 'UNRELEASED DRAFT FEEDBACK',
          releaseNow: false,
        })
      ).status,
      200
    );

    // Cross-user submit checks
    assert.equal(
      (await req(sessStuOut.token, 'POST', '/api/assignments/gsb1-asg-a/submit', { mode: 'typed', textResponse: 'x' })).status,
      403
    );
    assert.equal(
      (
        await req(sessLecB.token, 'POST', '/api/assignments/gsb1-asg-a/submit', {
          mode: 'typed',
          textResponse: 'x',
          onBehalfOfStudentId: 'gsb1-stu-2',
        })
      ).status,
      403
    );

    // stu2 resubmits: submit response MUST mask unreleased data & clear draft annotations/aiDraft
    const stu2ResubRes = await req(sessStu2.token, 'POST', '/api/assignments/gsb1-asg-a/submit', {
      mode: 'typed',
      textResponse: 'Stu2 answer rev 2',
    });
    assert.equal(stu2ResubRes.status, 200);
    const stu2ResubText = await stu2ResubRes.text();
    assert.equal(stu2ResubText.includes('UNRELEASED AI DRAFT'), false);
    assert.equal(stu2ResubText.includes('UNRELEASED DRAFT ANNOTATION'), false);
    assert.equal(stu2ResubText.includes('UNRELEASED DRAFT FEEDBACK'), false);
    const stu2ResubBody = JSON.parse(stu2ResubText) as { submission: Record<string, unknown> };
    assert.equal(stu2ResubBody.submission.score, undefined);
    assert.equal(stu2ResubBody.submission.feedback, undefined);
    assert.equal(stu2ResubBody.submission.rubricScores, undefined);
    assert.deepEqual(stu2ResubBody.submission.annotations, []);
    assert.equal('aiDraft' in stu2ResubBody.submission, false);
    assert.equal('previousGradeSnapshot' in stu2ResubBody.submission, false);

    // Lecturer STILL sees previousGradeSnapshot (with wasReleased: false) and sees draft annotations/aiDraft cleared
    const lecPartAfterResub = await req(sessLecA.token, 'GET', '/api/assignments/gsb1-asg-a/participants');
    assert.equal(lecPartAfterResub.status, 200);
    const lecStu2Part = (
      (await lecPartAfterResub.json()) as {
        participants: Array<{
          student: { id: string };
          submission: {
            annotations: unknown[];
            aiDraft?: unknown;
            previousGradeSnapshot?: { score?: number; feedback?: string; wasReleased?: boolean };
          } | null;
        }>;
      }
    ).participants.find((p) => p.student.id === 'gsb1-stu-2')!;
    assert.equal(lecStu2Part.submission?.previousGradeSnapshot?.score, 77);
    assert.equal(lecStu2Part.submission?.previousGradeSnapshot?.feedback, 'UNRELEASED DRAFT FEEDBACK');
    assert.equal(lecStu2Part.submission?.previousGradeSnapshot?.wasReleased, false);
    assert.deepEqual(lecStu2Part.submission?.annotations, []);
    assert.equal(lecStu2Part.submission?.aiDraft, undefined);

    // Lecturer grades & releases rev 2 for stu2 -> workspace must NOT reveal unreleased rev 1 snapshot or old draft annotation!
    assert.equal(
      (
        await req(sessLecA.token, 'POST', `/api/submissions/${sub2Id}/grade`, {
          score: 91,
          rubricScores: { rc1: 55, rc2: 36 },
          feedback: 'Rev 2 final feedback',
          releaseNow: true,
        })
      ).status,
      200
    );
    const stu2WsAfterRel = await req(sessStu2.token, 'GET', '/api/workspace');
    assert.equal(stu2WsAfterRel.status, 200);
    const stu2WsAfterText = await stu2WsAfterRel.text();
    assert.equal(stu2WsAfterText.includes('UNRELEASED DRAFT FEEDBACK'), false);
    assert.equal(stu2WsAfterText.includes('UNRELEASED DRAFT ANNOTATION'), false);
    const stu2WsAfterSub = (
      JSON.parse(stu2WsAfterText) as { submissions: Array<Record<string, unknown>> }
    ).submissions.find((s) => s.id === sub2Id)!;
    assert.equal(stu2WsAfterSub.score, 91);
    assert.equal('previousGradeSnapshot' in stu2WsAfterSub, false);

    // Case B: stu1 (previously RELEASED with overrideReason) resubmits, then rev 2 is released
    const stu1ResubRes = await req(sessStu1.token, 'POST', '/api/assignments/gsb1-asg-a/submit', {
      mode: 'typed',
      textResponse: 'Stu1 answer rev 2',
    });
    assert.equal(stu1ResubRes.status, 200);
    const stu1ResubData = (await stu1ResubRes.json()) as { submission: Record<string, unknown> };
    assert.equal('previousGradeSnapshot' in stu1ResubData.submission, false);
    assert.equal('aiDraft' in stu1ResubData.submission, false);
    assert.deepEqual(stu1ResubData.submission.annotations, []);

    assert.equal(
      (
        await req(sessLecA.token, 'POST', `/api/submissions/${sub1Id}/grade`, {
          score: 95,
          rubricScores: { rc1: 58, rc2: 37 },
          feedback: 'Stu1 rev 2 released',
          releaseNow: true,
        })
      ).status,
      200
    );
    const stu1WsRev2 = await req(sessStu1.token, 'GET', '/api/workspace');
    assert.equal(stu1WsRev2.status, 200);
    const stu1WsRev2Sub = (
      (await stu1WsRev2.json()) as { submissions: Array<Record<string, unknown>> }
    ).submissions.find((s) => s.id === sub1Id)!;
    assert.ok(stu1WsRev2Sub.previousGradeSnapshot);
    const stu1SnapStr = JSON.stringify(stu1WsRev2Sub.previousGradeSnapshot);
    assert.equal(stu1SnapStr.includes('SECRET OVERRIDE REASON'), false);

    // =================================================================
    // H1: POST /api/grades/release-batch empty array & missing scope
    // =================================================================
    // Grade sub3 (Course A, lecA) and subOut (Course B, lecB) as unreleased drafts
    assert.equal(
      (
        await req(sessLecA.token, 'POST', `/api/submissions/${sub3Id}/grade`, {
          score: 84,
          rubricScores: { rc1: 50, rc2: 34 },
          feedback: 'Good work',
          releaseNow: false,
        })
      ).status,
      200
    );
    assert.equal(
      (
        await req(sessLecB.token, 'POST', `/api/submissions/${subOutId}/grade`, {
          score: 79,
          rubricScores: { rcb1: 79 },
          feedback: 'Course B grade',
          releaseNow: false,
        })
      ).status,
      200
    );

    // Exploit: empty submissionIds array with continueOnError: true MUST release nothing
    const emptyBatchCont = await req(sessLecA.token, 'POST', '/api/grades/release-batch', {
      submissionIds: [],
      continueOnError: true,
    });
    assert.equal(emptyBatchCont.status, 200);
    const emptyBatchContBody = (await emptyBatchCont.json()) as { count: number; releasedIds: string[] };
    assert.equal(emptyBatchContBody.count, 0);
    assert.deepEqual(emptyBatchContBody.releasedIds, []);

    const emptyBatchStrict = await req(sessLecA.token, 'POST', '/api/grades/release-batch', {
      submissionIds: [],
    });
    assert.equal(emptyBatchStrict.status, 200);
    const emptyBatchStrictBody = (await emptyBatchStrict.json()) as { count: number; releasedIds: string[] };
    assert.equal(emptyBatchStrictBody.count, 0);
    assert.deepEqual(emptyBatchStrictBody.releasedIds, []);

    // Confirm sub3 is still unreleased
    const [sub3AfterEmpty] = await db
      .select()
      .from(schema.submissions)
      .where(eq(schema.submissions.id, sub3Id));
    assert.equal(sub3AfterEmpty?.released, false);

    // No scope at all -> 400
    assert.equal((await req(sessLecA.token, 'POST', '/api/grades/release-batch', {})).status, 400);
    assert.equal(
      (await req(sessLecA.token, 'POST', '/api/grades/release-batch', { continueOnError: true })).status,
      400
    );

    // Non-array or non-string-array submissionIds -> 400
    assert.equal(
      (await req(sessLecA.token, 'POST', '/api/grades/release-batch', { submissionIds: sub3Id })).status,
      400
    );
    assert.equal(
      (await req(sessLecA.token, 'POST', '/api/grades/release-batch', { submissionIds: null })).status,
      400
    );
    assert.equal(
      (await req(sessLecA.token, 'POST', '/api/grades/release-batch', { submissionIds: [123] })).status,
      400
    );
    assert.equal(
      (await req(sessLecA.token, 'POST', '/api/grades/release-batch', { submissionIds: [''] })).status,
      400
    );

    // Student & cross-lecturer denials
    assert.equal(
      (await req(sessStu3.token, 'POST', '/api/grades/release-batch', { submissionIds: [sub3Id] })).status,
      403
    );
    assert.equal(
      (await req(sessLecB.token, 'POST', '/api/grades/release-batch', { courseId: 'gsb1-course-a' })).status,
      403
    );
    const crossBatch = await req(sessLecB.token, 'POST', '/api/grades/release-batch', {
      submissionIds: [sub3Id],
    });
    assert.equal(crossBatch.status, 200);
    assert.equal(((await crossBatch.json()) as { count: number }).count, 0);

    // Confirm sub3 still unreleased and subOut still unreleased
    const [sub3StillUnrel] = await db
      .select()
      .from(schema.submissions)
      .where(eq(schema.submissions.id, sub3Id));
    assert.equal(sub3StillUnrel?.released, false);

    // Lecturer-still-works: explicit submissionIds releases sub3 (and leaves subOut alone)
    const validBatch = await req(sessLecA.token, 'POST', '/api/grades/release-batch', {
      submissionIds: [sub3Id],
      continueOnError: false,
    });
    assert.equal(validBatch.status, 200);
    const validBatchBody = (await validBatch.json()) as { count: number; releasedIds: string[] };
    assert.equal(validBatchBody.count, 1);
    assert.deepEqual(validBatchBody.releasedIds, [sub3Id]);

    const [subOutStillUnrel] = await db
      .select()
      .from(schema.submissions)
      .where(eq(schema.submissions.id, subOutId));
    assert.equal(subOutStillUnrel?.released, false);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
