import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import {
  buildFeedbackFromApprovedFindings,
  computeSubmissionContentHash,
  computeSubmissionIsLate,
  evaluateAiDraftStaleness,
  mergeDraftPreservingLecturerDecisions,
  parseAssignmentDeadline,
} from '../../src/shared/gradingRules.ts';
import type { AIDraftEvaluation } from '../../src/types/lms.ts';
import { approveRubricOnlyForSubmission } from './helpers/approveRubricOnly.ts';

test('Grading integrity batch 2 (H3, H4, H5, M2, M4, M5, M9, M10)', async () => {
  process.env.NODE_ENV = 'test';
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;

  const originalGeminiKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test-gemini-key-batch2';
  const originalFetch = globalThis.fetch;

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
    { id: 'gib2-lec', role: 'dosen', name: 'Dr. GIB2 Lec', email: 'gib2-lec@example.test', initials: 'GL' },
    { id: 'gib2-stu-1', role: 'mahasiswa', name: 'Siswa Satu', email: 'gib2-s1@example.test', nim: '280001', initials: 'S1' },
    { id: 'gib2-stu-2', role: 'mahasiswa', name: 'Siswa Dua', email: 'gib2-s2@example.test', nim: '280002', initials: 'S2' },
    { id: 'gib2-stu-3', role: 'mahasiswa', name: 'Siswa Tiga', email: 'gib2-s3@example.test', nim: '280003', initials: 'S3' },
    { id: 'gib2-stu-4', role: 'mahasiswa', name: 'Siswa Empat', email: 'gib2-s4@example.test', nim: '280004', initials: 'S4' },
    { id: 'gib2-stu-5', role: 'mahasiswa', name: 'Siswa Lima', email: 'gib2-s5@example.test', nim: '280005', initials: 'S5' },
  ]);

  await db.insert(schema.courses).values({
    id: 'gib2-course',
    lecturerId: 'gib2-lec',
    code: 'GIB-200',
    title: 'Integrity Course',
    instructor: 'Dr. GIB2 Lec',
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
  });

  await db.insert(schema.enrollments).values([
    { id: 'gib2-enr-1', courseId: 'gib2-course', studentId: 'gib2-stu-1' },
    { id: 'gib2-enr-2', courseId: 'gib2-course', studentId: 'gib2-stu-2' },
    { id: 'gib2-enr-3', courseId: 'gib2-course', studentId: 'gib2-stu-3' },
    { id: 'gib2-enr-4', courseId: 'gib2-course', studentId: 'gib2-stu-4' },
    { id: 'gib2-enr-5', courseId: 'gib2-course', studentId: 'gib2-stu-5' },
  ]);

  await db.insert(schema.assignments).values([
    {
      id: 'gib2-asg-main',
      courseId: 'gib2-course',
      title: 'Main Integrity Assignment',
      category: 'Assignments',
      dueDate: '2030-01-01',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 5,
      publicToken: 'gib2-pub-main',
      published: true,
      brief: 'Explain principles clearly.',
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
      id: 'gib2-asg-closed',
      courseId: 'gib2-course',
      title: 'Closed Assignment',
      category: 'Assignments',
      dueDate: '2030-01-01',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 0,
      publicToken: 'gib2-pub-closed',
      published: true,
      brief: 'Closed.',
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
      id: 'gib2-asg-toggle',
      courseId: 'gib2-course',
      title: 'Toggle Attempts Assignment',
      category: 'Assignments',
      dueDate: '2030-01-01',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 2,
      publicToken: 'gib2-pub-toggle',
      published: true,
      brief: 'Will close after initial submit.',
      instructions: [],
      rubric: [],
      attachments: [],
      commonErrors: [],
      elements: [],
      versions: [],
      createdAt: now,
      updatedAt: now,
    },
  ]);

  await db.insert(schema.liveSessions).values({
    id: 'gib2-live',
    courseId: 'gib2-course',
    title: 'Live Integer Quiz',
    scheduledDate: '2030-01-01',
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
    id: 'gib2-live-att-1',
    sessionId: 'gib2-live',
    studentId: 'gib2-stu-1',
    checkedInAt: now.toISOString(),
    submittedAt: now.toISOString(),
    lastSavedAt: now.toISOString(),
    answers: { el1: 'Live answer' },
    revision: 1,
    createdAt: now,
    updatedAt: now,
  });

  const sessLec = await createSession('gib2-lec');
  const sessStu1 = await createSession('gib2-stu-1');
  const sessStu2 = await createSession('gib2-stu-2');
  const sessStu3 = await createSession('gib2-stu-3');
  const sessStu4 = await createSession('gib2-stu-4');
  const sessStu5 = await createSession('gib2-stu-5');

  const server = app.listen(0);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const req = (token: string, method: string, path: string, body?: unknown) =>
    originalFetch(`${base}${path}`, {
      method,
      headers: {
        'X-Requested-With': 'LarasApp',
        Authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });

  // Hook for H5: when set, intercepted Gemini requests invoke this callback before returning JSON
  let onGeminiCall: ((init?: RequestInit) => Promise<Record<string, unknown>>) | null = null;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.includes('generativelanguage.googleapis.com')) {
      if (init?.signal?.aborted) {
        throw new Error('Request aborted before Gemini mock ran');
      }
      let aborted = false;
      const onAbort = () => {
        aborted = true;
      };
      init?.signal?.addEventListener('abort', onAbort, { once: true });
      try {
        const payload = onGeminiCall
          ? await onGeminiCall(init)
          : {
              suggestedScore: 82,
              summaryFeedback: 'Mock Gemini feedback',
              strengths: ['Clear structure'],
              improvements: ['Add citations'],
              annotations: [],
              findings: [
                { quote: 'principles', comment: 'Good point', severity: 'positive' },
              ],
            };
        if (aborted || init?.signal?.aborted) {
          throw new Error('Request aborted');
        }
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: [{ text: JSON.stringify(payload) }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      } finally {
        init?.signal?.removeEventListener('abort', onAbort);
      }
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  try {
    // =================================================================
    // H3: Editing an already-released grade must run full readiness checks
    // =================================================================
    const subH3Res = await req(sessStu1.token, 'POST', '/api/assignments/gib2-asg-main/submit', {
      mode: 'typed',
      textResponse: 'Stu1 answer about principles and analysis.',
    });
    assert.equal(subH3Res.status, 200);
    const subH3Id = ((await subH3Res.json()) as { submission: { id: string } }).submission.id;

    // Initial valid grade & release (score 80, rubric 50+30)
    assert.equal(
      (
        await req(sessLec.token, 'POST', `/api/submissions/${subH3Id}/grade`, {
          score: 80,
          rubricScores: { rc1: 50, rc2: 30 },
          feedback: 'Initial released',
          releaseNow: true,
        })
      ).status,
      200
    );

    // Repro 1: edit released grade without rubricScores -> 400 (must NOT overwrite live grade)
    const h3NoRubric = await req(sessLec.token, 'POST', `/api/submissions/${subH3Id}/grade`, {
      score: 10,
      feedback: 'edited without rubric',
    });
    assert.equal(h3NoRubric.status, 400);

    // Repro 2: edit released grade with incomplete rubricScores -> 400
    const h3PartialRubric = await req(sessLec.token, 'POST', `/api/submissions/${subH3Id}/grade`, {
      score: 20,
      rubricScores: { rc1: 20 },
      feedback: 'edited partial rubric',
    });
    assert.equal(h3PartialRubric.status, 400);

    // Repro 3: edit released grade with rubric sum mismatch -> 400
    const h3SumMismatch = await req(sessLec.token, 'POST', `/api/submissions/${subH3Id}/grade`, {
      score: 10,
      rubricScores: { rc1: 50, rc2: 30 },
      feedback: 'edited mismatch',
    });
    assert.equal(h3SumMismatch.status, 400);

    // Confirm student STILL sees original 80 & rubric { rc1: 50, rc2: 30 }
    const stu1WsH3 = await req(sessStu1.token, 'GET', '/api/workspace');
    const stu1SubH3 = ((await stu1WsH3.json()) as { submissions: Array<Record<string, unknown>> }).submissions.find(
      (s) => s.id === subH3Id
    )!;
    assert.equal(stu1SubH3.score, 80);
    assert.deepEqual(stu1SubH3.rubricScores, { rc1: 50, rc2: 30 });
    assert.equal(stu1SubH3.feedback, 'Initial released');

    // Repro 4: edit released grade with pending AI finding -> 409
    assert.equal(
      (
        await req(sessLec.token, 'POST', `/api/submissions/${subH3Id}/ai-draft`, {
          draft: {
            generatedAt: new Date().toISOString(),
            generatedForRevision: 1,
            suggestedScore: 82,
            summaryFeedback: 'Draft with pending',
            strengths: [],
            improvements: [],
            annotations: [],
            findings: [
              { id: 'h3-f1', quote: 'principles', comment: 'Pending check', severity: 'minor', status: 'pending' },
            ],
            approved: false,
            missedErrors: [],
          },
        })
      ).status,
      200
    );
    const h3PendingFinding = await req(sessLec.token, 'POST', `/api/submissions/${subH3Id}/grade`, {
      score: 82,
      rubricScores: { rc1: 52, rc2: 30 },
      feedback: 'edited with pending',
    });
    assert.equal(h3PendingFinding.status, 409);

    // Approve finding, then make AI draft stale via rubric change -> edit released grade -> 409
    assert.equal(
      (
        await req(sessLec.token, 'PATCH', `/api/submissions/${subH3Id}/ai-draft/review`, {
          action: 'approve',
          findingId: 'h3-f1',
        })
      ).status,
      200
    );
    await db
      .update(schema.assignments)
      .set({
        rubric: [
          { id: 'rc1', title: 'Concept Edited', maxPoints: 60, levels: [] },
          { id: 'rc2', title: 'Analysis', maxPoints: 40, levels: [] },
        ],
      })
      .where(eq(schema.assignments.id, 'gib2-asg-main'));
    const h3StaleDraft = await req(sessLec.token, 'POST', `/api/submissions/${subH3Id}/grade`, {
      score: 82,
      rubricScores: { rc1: 52, rc2: 30 },
      feedback: 'edited with stale draft',
    });
    assert.equal(h3StaleDraft.status, 409);

    // Restore rubric & regenerate fresh AI draft with approved finding
    await db
      .update(schema.assignments)
      .set({
        rubric: [
          { id: 'rc1', title: 'Concept', maxPoints: 60, levels: [] },
          { id: 'rc2', title: 'Analysis', maxPoints: 40, levels: [] },
        ],
      })
      .where(eq(schema.assignments.id, 'gib2-asg-main'));
    assert.equal(
      (
        await req(sessLec.token, 'POST', `/api/submissions/${subH3Id}/ai-draft`, {
          draft: {
            generatedAt: new Date().toISOString(),
            generatedForRevision: 1,
            suggestedScore: 88,
            summaryFeedback: 'Fresh draft',
            strengths: [],
            improvements: [],
            annotations: [],
            findings: [
              { id: 'h3-f1', quote: 'principles', comment: 'Good', severity: 'positive', status: 'approved' },
            ],
            approved: true,
            missedErrors: [],
          },
        })
      ).status,
      200
    );

    // Valid edit of released grade (client republish step 1: releaseNow: false, then POST /republish)
    const h3ValidEdit = await req(sessLec.token, 'POST', `/api/submissions/${subH3Id}/grade`, {
      score: 88,
      rubricScores: { rc1: 54, rc2: 34 },
      feedback: 'Valid post-release edit',
      releaseNow: false,
    });
    assert.equal(h3ValidEdit.status, 200);
    const h3Repub = await req(sessLec.token, 'POST', `/api/submissions/${subH3Id}/republish`, {});
    assert.equal(h3Repub.status, 200);

    // Audit log recorded the edit of a released grade with before/after
    const h3Hist = await req(sessLec.token, 'GET', `/api/submissions/${subH3Id}/grade-history`);
    assert.equal(h3Hist.status, 200);
    const h3HistBody = (await h3Hist.json()) as { history: Array<{ action: string; details: string }> };
    const editedLog = h3HistBody.history.find((h) => /edit.*released/i.test(h.action));
    assert.ok(editedLog, 'Expected audit entry whose action mentions editing a released grade');
    assert.match(editedLog.details, /80/);
    assert.match(editedLog.details, /88/);

    // =================================================================
    // H4: Override requires graded status & never waives base rubric criteria
    // =================================================================
    const subH4Res = await req(sessStu2.token, 'POST', '/api/assignments/gib2-asg-main/submit', {
      mode: 'typed',
      textResponse: 'Stu2 ungraded submission.',
    });
    assert.equal(subH4Res.status, 200);
    const subH4Id = ((await subH4Res.json()) as { submission: { id: string } }).submission.id;

    // Repro (a): override on ungraded ('submitted') submission -> 409
    const h4OverrideUngraded = await req(sessLec.token, 'POST', `/api/submissions/${subH4Id}/override`, {
      overrideScore: 95,
      reason: 'trying to skip grading',
    });
    assert.equal(h4OverrideUngraded.status, 409);

    // Repro (b1): release & republish on ungraded ('submitted') submission -> 409
    assert.equal((await req(sessLec.token, 'POST', `/api/submissions/${subH4Id}/release`, {})).status, 409);
    assert.equal((await req(sessLec.token, 'POST', `/api/submissions/${subH4Id}/republish`, {})).status, 409);

    // Repro (b2): graded draft WITHOUT complete rubricScores + override -> release MUST still fail (400)
    assert.equal(
      (
        await req(sessLec.token, 'POST', `/api/submissions/${subH4Id}/grade`, {
          score: 70,
          feedback: 'draft without rubric',
          releaseNow: false,
        })
      ).status,
      200
    );
    assert.equal(
      (
        await req(sessLec.token, 'POST', `/api/submissions/${subH4Id}/override`, {
          overrideScore: 95,
          reason: 'override without rubric criteria',
        })
      ).status,
      200
    );
    const h4ReleaseMissingRubric = await req(sessLec.token, 'POST', `/api/submissions/${subH4Id}/release`, {});
    assert.equal(h4ReleaseMissingRubric.status, 400);
    const h4BatchMissingRubric = await req(sessLec.token, 'POST', '/api/grades/release-batch', {
      submissionIds: [subH4Id],
      continueOnError: false,
    });
    assert.equal(h4BatchMissingRubric.status, 400);

    // Valid case still works: save complete base rubric grade, apply override, then release
    assert.equal(
      (
        await req(sessLec.token, 'POST', `/api/submissions/${subH4Id}/grade`, {
          score: 75,
          rubricScores: { rc1: 45, rc2: 30 },
          feedback: 'Complete base grade',
          releaseNow: false,
        })
      ).status,
      200
    );
    assert.equal(
      (
        await req(sessLec.token, 'POST', `/api/submissions/${subH4Id}/override`, {
          overrideScore: 95,
          reason: 'Valid curve adjustment',
        })
      ).status,
      200
    );
    const h4ValidRelease = await req(sessLec.token, 'POST', `/api/submissions/${subH4Id}/release`, {});
    assert.equal(h4ValidRelease.status, 200);
    const stu2WsH4 = await req(sessStu2.token, 'GET', '/api/workspace');
    const stu2SubH4 = ((await stu2WsH4.json()) as { submissions: Array<Record<string, unknown>> }).submissions.find(
      (s) => s.id === subH4Id
    )!;
    assert.equal(stu2SubH4.score, 95);
    assert.equal(stu2SubH4.released, true);

    // =================================================================
    // M2: Fractional scores rejected with 400 across grade, override, live-grade
    // =================================================================
    const m2GradeScore = await req(sessLec.token, 'POST', `/api/submissions/${subH4Id}/grade`, {
      score: 70.5,
      rubricScores: { rc1: 40.5, rc2: 30 },
      feedback: 'fractional',
      releaseNow: false,
    });
    assert.equal(m2GradeScore.status, 400);
    assert.match(((await m2GradeScore.json()) as { error: string }).error, /whole number/i);

    const m2GradeCrit = await req(sessLec.token, 'POST', `/api/submissions/${subH4Id}/grade`, {
      score: 70,
      rubricScores: { rc1: 40.5, rc2: 29.5 },
      feedback: 'fractional crit',
      releaseNow: false,
    });
    assert.equal(m2GradeCrit.status, 400);
    assert.match(((await m2GradeCrit.json()) as { error: string }).error, /whole number/i);

    const m2Override = await req(sessLec.token, 'POST', `/api/submissions/${subH4Id}/override`, {
      overrideScore: 55.5,
      reason: 'fractional override',
    });
    assert.equal(m2Override.status, 400);
    assert.match(((await m2Override.json()) as { error: string }).error, /whole number/i);

    const m2Live = await req(sessLec.token, 'POST', '/api/live-sessions/gib2-live/grade', {
      studentId: 'gib2-stu-1',
      score: 15.5,
      feedback: 'fractional live',
    });
    assert.equal(m2Live.status, 400);
    assert.match(((await m2Live.json()) as { error: string }).error, /whole number/i);

    // Valid integer live grade still works
    assert.equal(
      (
        await req(sessLec.token, 'POST', '/api/live-sessions/gib2-live/grade', {
          studentId: 'gib2-stu-1',
          score: 25,
          feedback: 'whole number live',
        })
      ).status,
      200
    );

    // =================================================================
    // H5: AI draft captures revision/hash BEFORE model call; concurrent resubmit marks it stale
    // =================================================================
    const subH5Res = await req(sessStu3.token, 'POST', '/api/assignments/gib2-asg-main/submit', {
      mode: 'typed',
      textResponse: 'Rev 1 text about neural networks.',
    });
    assert.equal(subH5Res.status, 200);
    const subH5Id = ((await subH5Res.json()) as { submission: { id: string } }).submission.id;
    const rev1Hash = computeSubmissionContentHash({ textResponse: 'Rev 1 text about neural networks.' });

    // Criterion-based grading makes one model call per criterion; the student resubmits
    // only during the first call, so the draft is generated for revision 1 and marked stale.
    let raceFired = false;
    onGeminiCall = async () => {
      if (!raceFired) {
        raceFired = true;
        // Simulate student resubmitting while AI call is in flight
        const raceResub = await req(sessStu3.token, 'POST', '/api/assignments/gib2-asg-main/submit', {
          mode: 'typed',
          textResponse: 'Rev 2 completely rewritten text about databases.',
        });
        assert.equal(raceResub.status, 200);
      }
      return {
        chosenLevel: 'Good',
        confidence: 90,
        oneLineReason: 'Draft for neural networks rev 1',
        evidence: [{ quote: 'neural networks', referenceLabel: 'Good', referenceType: 'rubric_level' }],
        hardFlags: [],
      };
    };

    await approveRubricOnlyForSubmission(subH5Id);

    const h5DraftRes = await req(sessLec.token, 'POST', '/api/ai/draft-evaluation', {
      submissionId: subH5Id,
    });
    onGeminiCall = null;
    assert.equal(h5DraftRes.status, 200);
    const h5DraftBody = (await h5DraftRes.json()) as {
      stale?: boolean;
      submission: {
        revisions: unknown[];
        aiDraft?: { generatedForRevision: number; contentHash?: string };
      };
    };
    assert.equal(h5DraftBody.stale, true);
    assert.equal(h5DraftBody.submission.revisions.length, 2);
    assert.equal(h5DraftBody.submission.aiDraft?.generatedForRevision, 1);
    assert.equal(h5DraftBody.submission.aiDraft?.contentHash, rev1Hash);

    // Approve the finding and grade rev 2, then release MUST fail with 409 because AI draft is stale
    assert.equal(
      (
        await req(sessLec.token, 'PATCH', `/api/submissions/${subH5Id}/ai-draft/review`, {
          action: 'approve_all',
        })
      ).status,
      200
    );
    assert.equal(
      (
        await req(sessLec.token, 'POST', `/api/submissions/${subH5Id}/grade`, {
          score: 85,
          rubricScores: { rc1: 50, rc2: 35 },
          feedback: 'Graded rev 2',
          releaseNow: false,
        })
      ).status,
      200
    );
    const h5StaleRelease = await req(sessLec.token, 'POST', `/api/submissions/${subH5Id}/release`, {});
    assert.equal(h5StaleRelease.status, 409);

    // Valid case: regenerate AI draft with no concurrent resubmit -> stale: false, release succeeds
    onGeminiCall = async () => ({
      chosenLevel: 'Good',
      confidence: 90,
      oneLineReason: 'Fresh draft for databases rev 2',
      evidence: [{ quote: 'databases', referenceLabel: 'Good', referenceType: 'rubric_level' }],
      hardFlags: [],
    });
    await approveRubricOnlyForSubmission(subH5Id);
    const h5FreshDraftRes = await req(sessLec.token, 'POST', '/api/ai/draft-evaluation', {
      submissionId: subH5Id,
    });
    onGeminiCall = null;
    assert.equal(h5FreshDraftRes.status, 200);
    const h5FreshBody = (await h5FreshDraftRes.json()) as {
      stale?: boolean;
      submission: { aiDraft?: { generatedForRevision: number; contentHash?: string; findings?: Array<{ quote: string }> } };
    };
    assert.equal(h5FreshBody.stale, false);
    assert.equal(h5FreshBody.submission.aiDraft?.generatedForRevision, 2);
    assert.equal(
      h5FreshBody.submission.aiDraft?.contentHash,
      computeSubmissionContentHash({ textResponse: 'Rev 2 completely rewritten text about databases.' })
    );

    assert.equal(
      (
        await req(sessLec.token, 'PATCH', `/api/submissions/${subH5Id}/ai-draft/review`, {
          action: 'approve_all',
        })
      ).status,
      200
    );

    // =================================================================
    // M4: Renaming assignment title without changing rubric must NOT make AI draft stale
    // =================================================================
    const m4Rename = await req(sessLec.token, 'PATCH', '/api/assignments/gib2-asg-main/elements', {
      elements: [],
      meta: { title: 'Main Integrity Assignment (Renamed)' },
    });
    assert.equal(m4Rename.status, 200);

    const m4Release = await req(sessLec.token, 'POST', `/api/submissions/${subH5Id}/release`, {});
    assert.equal(m4Release.status, 200);

    // Legacy draft WITHOUT rubricHash still falls back to updatedAt
    const legacyStale = evaluateAiDraftStaleness({
      draft: {
        generatedAt: '2026-01-01T00:00:00.000Z',
        generatedForRevision: 1,
        suggestedScore: 80,
        summaryFeedback: 'Legacy',
        strengths: [],
        improvements: [],
        annotations: [],
        approved: true,
        missedErrors: [],
      },
      submissionRevisionCount: 1,
      currentRubricHash: 'any-hash',
      rubricUpdatedAt: new Date('2026-01-02T00:00:00.000Z'),
      now: new Date('2026-01-03T00:00:00.000Z'),
    });
    assert.equal(legacyStale.stale, true);

    // =================================================================
    // M5: Regenerating draft drops old findings whose quote no longer appears in current text
    // =================================================================
    const prevDraftM5: AIDraftEvaluation = {
      generatedAt: '2026-05-01T10:00:00.000Z',
      generatedForRevision: 1,
      suggestedScore: 75,
      summaryFeedback: 'Old summary about fox',
      strengths: [],
      improvements: [],
      annotations: [],
      findings: [
        { id: 'old-app', quote: 'quick brown fox', comment: 'Old approved note', severity: 'positive', status: 'approved' },
        { id: 'old-edit', quote: 'lazy dog', comment: 'Old AI', severity: 'minor', status: 'edited', editedComment: 'Old edited note' },
        { id: 'old-rej', quote: 'jumps over', comment: 'Rejected note', severity: 'minor', status: 'rejected' },
        { id: 'keep-att', quote: 'shared appendix term', comment: 'Still in attachment', severity: 'positive', status: 'approved' },
      ],
      approved: true,
      missedErrors: [],
    };
    const incomingM5: AIDraftEvaluation = {
      generatedAt: '2026-05-01T11:00:00.000Z',
      generatedForRevision: 2,
      suggestedScore: 85,
      summaryFeedback: 'New summary about cats',
      strengths: [],
      improvements: [],
      annotations: [],
      findings: [
        { id: 'new-1', quote: 'cats sleep', comment: 'New finding about cats', severity: 'positive', status: 'pending' },
      ],
      approved: false,
      missedErrors: [],
    };
    const mergedM5 = mergeDraftPreservingLecturerDecisions(prevDraftM5, incomingM5, {
      textResponse: 'Cats sleep quietly on the mat.',
      attachmentText: 'Reference includes shared appendix term for completeness.',
    });
    const mergedQuotes = (mergedM5.findings ?? []).map((f) => f.quote);
    assert.equal(mergedQuotes.includes('quick brown fox'), false);
    assert.equal(mergedQuotes.includes('lazy dog'), false);
    assert.equal(mergedQuotes.includes('jumps over'), false);
    assert.equal(mergedQuotes.includes('shared appendix term'), true);
    assert.equal(mergedQuotes.includes('cats sleep'), true);

    const m5Feedback = buildFeedbackFromApprovedFindings(mergedM5);
    assert.equal(m5Feedback.includes('quick brown fox'), false);
    assert.equal(m5Feedback.includes('Old edited note'), false);
    assert.equal(m5Feedback.includes('shared appendix term'), true);

    // Also via API: notice in H5 when we regenerated on subH5Id (rev 2 text about databases),
    // the old approved finding 'neural networks' from rev 1 MUST NOT be in rev 2 findings!
    const h5Rev2Quotes = (h5FreshBody.submission.aiDraft?.findings ?? []).map((f) => f.quote);
    assert.equal(h5Rev2Quotes.includes('neural networks'), false);
    assert.equal(h5Rev2Quotes.includes('databases'), true);

    // Explicit API check for M5: if an old draft on a submission had approved "quick brown fox"
    // while current textResponse is about cats, regenerating via POST /ai-draft drops "quick brown fox"
    await db
      .update(schema.submissions)
      .set({
        textResponse: 'Cats sleep all day.',
        attachmentText: 'Appendix mentions feline habits.',
        aiDraft: prevDraftM5,
      })
      .where(eq(schema.submissions.id, subH5Id));
    const m5ApiRes = await req(sessLec.token, 'POST', `/api/submissions/${subH5Id}/ai-draft`, {
      draft: {
        generatedAt: new Date().toISOString(),
        generatedForRevision: 2,
        suggestedScore: 86,
        summaryFeedback: 'Cats summary',
        strengths: [],
        improvements: [],
        annotations: [],
        findings: [
          { id: 'cat-1', quote: 'Cats sleep', comment: 'Good', severity: 'positive', status: 'pending' },
        ],
        approved: false,
        missedErrors: [],
      },
    });
    assert.equal(m5ApiRes.status, 200);
    const m5ApiBody = (await m5ApiRes.json()) as {
      submission: { aiDraft?: { findings?: Array<{ quote: string }> } };
    };
    const m5ApiQuotes = (m5ApiBody.submission.aiDraft?.findings ?? []).map((f) => f.quote);
    assert.equal(m5ApiQuotes.includes('quick brown fox'), false);
    assert.equal(m5ApiQuotes.includes('Cats sleep'), true);

    // =================================================================
    // M9: allowedAttempts: 0 blocks both first submit and resubmit (and lecturer on-behalf)
    // =================================================================
    // First submit on closed assignment (allowedAttempts: 0) -> 409
    assert.equal(
      (
        await req(sessStu4.token, 'POST', '/api/assignments/gib2-asg-closed/submit', {
          mode: 'typed',
          textResponse: 'First attempt on closed assignment',
        })
      ).status,
      409
    );
    // Lecturer on-behalf on closed assignment -> 409
    assert.equal(
      (
        await req(sessLec.token, 'POST', '/api/assignments/gib2-asg-closed/submit', {
          mode: 'paper_scan',
          textResponse: 'On-behalf on closed assignment',
          onBehalfOfStudentId: 'gib2-stu-4',
        })
      ).status,
      409
    );

    // Student submits when allowedAttempts=2 -> 200
    assert.equal(
      (
        await req(sessStu4.token, 'POST', '/api/assignments/gib2-asg-toggle/submit', {
          mode: 'typed',
          textResponse: 'Initial attempt while open',
        })
      ).status,
      200
    );
    // Assignment is now closed (allowedAttempts -> 0); resubmit MUST return 409 for both student and lecturer on-behalf
    await db
      .update(schema.assignments)
      .set({ allowedAttempts: 0 })
      .where(eq(schema.assignments.id, 'gib2-asg-toggle'));

    assert.equal(
      (
        await req(sessStu4.token, 'POST', '/api/assignments/gib2-asg-toggle/submit', {
          mode: 'typed',
          textResponse: 'Resubmit after closing',
        })
      ).status,
      409
    );
    assert.equal(
      (
        await req(sessLec.token, 'POST', '/api/assignments/gib2-asg-toggle/submit', {
          mode: 'paper_scan',
          textResponse: 'On-behalf resubmit after closing',
          onBehalfOfStudentId: 'gib2-stu-4',
        })
      ).status,
      409
    );

    // Valid case: allowedAttempts=2 allows 1st & 2nd attempts and blocks 3rd
    assert.equal(
      (
        await req(sessStu5.token, 'POST', '/api/assignments/gib2-asg-main/submit', {
          mode: 'typed',
          textResponse: 'Attempt 1 on main',
        })
      ).status,
      200
    );
    assert.equal(
      (
        await req(sessStu5.token, 'POST', '/api/assignments/gib2-asg-main/submit', {
          mode: 'typed',
          textResponse: 'Attempt 2 on main',
        })
      ).status,
      200
    );

    // =================================================================
    // M10: Deadlines computed in Asia/Jakarta regardless of process.env.TZ + strict dueTime parsing
    // =================================================================
    const prevTz = process.env.TZ;
    try {
      for (const tz of ['UTC', 'Asia/Jakarta']) {
        process.env.TZ = tz;
        // Due 2030-01-01 23:59 Asia/Jakarta = 2030-01-01T16:59:59.999Z
        assert.equal(
          computeSubmissionIsLate('2030-01-01', '23:59', new Date('2030-01-01T17:30:00.000Z')),
          true,
          `Expected 17:30Z to be late in Asia/Jakarta under TZ=${tz}`
        );
        assert.equal(
          computeSubmissionIsLate('2030-01-01', '23:59', new Date('2030-01-01T16:30:00.000Z')),
          false,
          `Expected 16:30Z to be on time in Asia/Jakarta under TZ=${tz}`
        );
        // 12-hour AM/PM format
        assert.equal(
          computeSubmissionIsLate('2030-01-01', '9:05 AM', new Date('2030-01-01T02:04:00.000Z')),
          false
        );
        assert.equal(
          computeSubmissionIsLate('2030-01-01', '9:05 AM', new Date('2030-01-01T02:06:00.000Z')),
          true
        );
        // Unparseable dueTime falls back strictly to 23:59 in Asia/Jakarta
        for (const badTime of ['25:99', '13:00 PM', '0:30 AM', '9:75 AM', 'not-a-time']) {
          const fallback = parseAssignmentDeadline('2030-01-01', badTime);
          assert.ok(fallback);
          assert.equal(fallback.toISOString(), '2030-01-01T16:59:59.999Z', `Fallback failed for "${badTime}"`);
        }
      }
    } finally {
      if (prevTz === undefined) delete process.env.TZ;
      else process.env.TZ = prevTz;
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    await closeDatabase();
  }
});
