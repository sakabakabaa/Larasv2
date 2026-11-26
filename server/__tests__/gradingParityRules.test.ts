import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssignmentParticipants,
  buildFeedbackFromApprovedFindings,
  checkSubmissionPublishReadiness,
  computeRubricHash,
  computeSubmissionContentHash,
  computeSubmissionIsLate,
  computeWorkspaceSummary,
  evaluateAiDraftStaleness,
  filterAndSortParticipants,
  isAgentTaskTransitionAllowed,
  isRecommendationTransitionAllowed,
  mergeDraftPreservingLecturerDecisions,
  runInWaves,
  validateNumericScore,
  validateRubricAndTotal,
} from '../../src/shared/gradingRules.ts';
import { matchExtractedTextToEnrolledStudents } from '../paperExtract.ts';
import type { AIDraftEvaluation, Assignment, StudentProfile, Submission } from '../../src/types/lms.ts';

const SAMPLE_RUBRIC = [
  { id: 'c1', title: 'Rigor', maxPoints: 60, levels: [] },
  { id: 'c2', title: 'Clarity', maxPoints: 40, levels: [] },
];

test('G1: score and rubric validation enforces bounds, completeness, and sum', () => {
  assert.equal(validateNumericScore(-1, 100).ok, false);
  assert.equal(validateNumericScore(101, 100).ok, false);
  assert.equal(validateNumericScore(85, 100).ok, true);

  assert.equal(
    validateRubricAndTotal({
      score: 100,
      rubric: SAMPLE_RUBRIC,
      rubricScores: { c1: 65, c2: 35 },
      maxPoints: 100,
      requireAllCriteria: true,
    }).ok,
    false
  );

  assert.equal(
    validateRubricAndTotal({
      score: 90,
      rubric: SAMPLE_RUBRIC,
      rubricScores: { c1: 50, c2: 30 },
      maxPoints: 100,
      requireAllCriteria: true,
    }).ok,
    false
  );

  assert.equal(
    validateRubricAndTotal({
      score: 50,
      rubric: SAMPLE_RUBRIC,
      rubricScores: { c1: 50 },
      maxPoints: 100,
      requireAllCriteria: true,
    }).ok,
    false
  );

  assert.equal(
    validateRubricAndTotal({
      score: 85,
      rubric: SAMPLE_RUBRIC,
      rubricScores: { c1: 50, c2: 35 },
      maxPoints: 100,
      requireAllCriteria: true,
    }).ok,
    true
  );
});

test('G2: staleness detects text hash change and rubric hash change identically', () => {
  const originalTextHash = computeSubmissionContentHash({ textResponse: 'Version 1 answer' });
  const changedTextHash = computeSubmissionContentHash({ textResponse: 'Version 2 edited answer' });
  const originalRubricHash = computeRubricHash(SAMPLE_RUBRIC);
  const changedRubricHash = computeRubricHash([
    { id: 'c1', title: 'Rigor Revised', maxPoints: 50, levels: [] },
    { id: 'c2', title: 'Clarity', maxPoints: 50, levels: [] },
  ]);

  const draft: AIDraftEvaluation = {
    generatedAt: '2026-05-01T10:00:00.000Z',
    generatedForRevision: 1,
    contentHash: originalTextHash,
    rubricHash: originalRubricHash,
    suggestedScore: 80,
    summaryFeedback: 'Good',
    strengths: [],
    improvements: [],
    annotations: [],
    findings: [],
    approved: false,
    missedErrors: [],
  };

  const fresh = evaluateAiDraftStaleness({
    draft,
    submissionRevisionCount: 1,
    currentContentHash: originalTextHash,
    currentRubricHash: originalRubricHash,
    now: new Date('2026-05-01T11:00:00.000Z'),
  });
  assert.equal(fresh.stale, false);

  const textStale = evaluateAiDraftStaleness({
    draft,
    submissionRevisionCount: 1,
    currentContentHash: changedTextHash,
    currentRubricHash: originalRubricHash,
    now: new Date('2026-05-01T11:00:00.000Z'),
  });
  assert.equal(textStale.stale, true);
  assert.ok(textStale.reasons.includes('text_changed'));

  const rubricStale = evaluateAiDraftStaleness({
    draft,
    submissionRevisionCount: 1,
    currentContentHash: originalTextHash,
    currentRubricHash: changedRubricHash,
    now: new Date('2026-05-01T11:00:00.000Z'),
  });
  assert.equal(rubricStale.stale, true);
  assert.ok(rubricStale.reasons.includes('rubric_changed'));
});

test('G2: regenerating draft preserves lecturer decisions and approved-only feedback excludes rejected/pending', () => {
  const prev: AIDraftEvaluation = {
    generatedAt: '2026-05-01T10:00:00.000Z',
    generatedForRevision: 1,
    suggestedScore: 80,
    summaryFeedback: 'Ringkasan awal',
    strengths: [],
    improvements: [],
    annotations: [],
    findings: [
      { id: 'f1', quote: 'median imputation avoids', comment: 'Good point', severity: 'positive', status: 'approved' },
      { id: 'f2', quote: 'k-fold leak', comment: 'Original AI note', severity: 'major', status: 'edited', editedComment: 'Lecturer corrected note' },
      { id: 'f3', quote: 'extra noise', comment: 'Wrong AI guess', severity: 'minor', status: 'rejected' },
    ],
    approved: true,
    missedErrors: ['Missing ROC-AUC interpretation'],
  };

  const incoming: AIDraftEvaluation = {
    generatedAt: '2026-05-01T12:00:00.000Z',
    generatedForRevision: 1,
    suggestedScore: 84,
    summaryFeedback: 'Ringkasan baru',
    strengths: [],
    improvements: [],
    annotations: [],
    findings: [
      { id: 'n1', quote: 'median imputation avoids', comment: 'AI rephrased', severity: 'positive', status: 'pending' },
      { id: 'n2', quote: 'k-fold leak', comment: 'AI rephrased leak', severity: 'major', status: 'pending' },
      { id: 'n3', quote: 'extra noise', comment: 'AI repeated wrong guess', severity: 'minor', status: 'pending' },
      { id: 'n4', quote: 'new brand phrase', comment: 'Brand new pending finding', severity: 'minor', status: 'pending' },
    ],
    approved: false,
    missedErrors: [],
  };

  const merged = mergeDraftPreservingLecturerDecisions(prev, incoming);
  assert.equal(merged.findings?.[0]?.status, 'approved');
  assert.equal(merged.findings?.[1]?.status, 'edited');
  assert.equal(merged.findings?.[1]?.editedComment, 'Lecturer corrected note');
  assert.equal(merged.findings?.[2]?.status, 'rejected');
  assert.equal(merged.findings?.[3]?.status, 'pending');
  assert.deepEqual(merged.missedErrors, ['Missing ROC-AUC interpretation']);

  const feedback = buildFeedbackFromApprovedFindings(merged);
  assert.match(feedback, /Lecturer corrected note/);
  assert.match(feedback, /median imputation avoids/);
  assert.doesNotMatch(feedback, /Wrong AI guess|AI repeated wrong guess/);
  assert.doesNotMatch(feedback, /Brand new pending finding/);

  // Publish readiness blocks while n4 is pending
  const readiness = checkSubmissionPublishReadiness({
    submission: {
      score: 85,
      rubricScores: { c1: 50, c2: 35 },
      revisions: [{}],
      aiDraft: merged,
    },
    assignment: { points: 100, rubric: SAMPLE_RUBRIC },
    now: new Date('2026-05-01T12:05:00.000Z'),
  });
  assert.equal(readiness.ready, false);
  assert.equal(readiness.pendingFindingsCount, 1);
});

test('G1: computeSubmissionIsLate parses 24h and 12h AM/PM deadlines accurately', () => {
  assert.equal(
    computeSubmissionIsLate('2026-05-10', '23:59', new Date('2026-05-10T23:00:00+07:00')),
    false
  );
  assert.equal(
    computeSubmissionIsLate('2026-05-10', '23:59', new Date('2026-05-11T00:01:00+07:00')),
    true
  );
  assert.equal(
    computeSubmissionIsLate('2026-05-10', '11:59 PM', new Date('2026-05-10T22:30:00+07:00')),
    false
  );
  assert.equal(
    computeSubmissionIsLate('2026-05-10', '11:59 PM', new Date('2026-05-11T01:00:00+07:00')),
    true
  );
});

test('G3: participant builder, filters, search, sort, and summary counts cover non-submitters', () => {
  const students: StudentProfile[] = [
    { id: 's1', name: 'Budi Santoso', nim: '2401001', email: 'b@t', major: 'CS', year: '2024', initials: 'BS', language: 'id', practiceSessionsCount: 0, feedbackUptakeRate: 0 },
    { id: 's2', name: 'Ayu Lestari', nim: '2401002', email: 'a@t', major: 'CS', year: '2024', initials: 'AL', language: 'id', practiceSessionsCount: 0, feedbackUptakeRate: 0 },
    { id: 's3', name: 'Citra Dewi', nim: '2401003', email: 'c@t', major: 'CS', year: '2024', initials: 'CD', language: 'id', practiceSessionsCount: 0, feedbackUptakeRate: 0 },
  ];
  const assignment: Assignment = {
    id: 'a1',
    courseId: 'c1',
    title: 'Tugas 1',
    category: 'Assignments',
    dueDate: '2026-05-10',
    dueTime: '23:59',
    points: 100,
    allowedAttempts: 2,
    publicToken: 'tok',
    published: true,
    brief: '',
    instructions: [],
    rubric: SAMPLE_RUBRIC,
    attachments: [],
    commonErrors: [],
  };
  const submissions: Submission[] = [
    {
      id: 'sub1',
      assignmentId: 'a1',
      courseId: 'c1',
      studentId: 's1',
      status: 'graded',
      submittedAt: '2026-05-09T10:00:00.000Z',
      isLate: false,
      score: 90,
      rubricScores: { c1: 55, c2: 35 },
      revisions: [{ version: 1, submittedAt: '2026-05-09T10:00:00.000Z', mode: 'typed' }],
      annotations: [],
      released: false,
    },
    {
      id: 'sub2',
      assignmentId: 'a1',
      courseId: 'c1',
      studentId: 's2',
      status: 'submitted',
      submittedAt: '2026-05-11T10:00:00.000Z',
      isLate: true,
      revisions: [{ version: 1, submittedAt: '2026-05-11T10:00:00.000Z', mode: 'typed' }],
      annotations: [],
      released: false,
    },
  ];

  const rows = buildAssignmentParticipants({ assignment, students, submissions });
  assert.equal(rows.length, 3);
  const summary = computeWorkspaceSummary(rows);
  assert.equal(summary.graded, 1);
  assert.equal(summary.pending, 1);
  assert.equal(summary.late, 1);
  assert.equal(summary.ready, 1);
  assert.equal(summary.notSubmitted, 1);

  assert.equal(filterAndSortParticipants(rows, { filter: 'not_submitted', search: '', sort: 'name' }).length, 1);
  assert.equal(filterAndSortParticipants(rows, { filter: 'late', search: '', sort: 'name' })[0]?.student.id, 's2');
  assert.equal(filterAndSortParticipants(rows, { filter: 'ready_to_approve', search: '', sort: 'name' })[0]?.student.id, 's1');
  assert.equal(filterAndSortParticipants(rows, { filter: 'all', search: '2401003', sort: 'name' })[0]?.student.id, 's3');
  assert.equal(filterAndSortParticipants(rows, { filter: 'all', search: '', sort: 'grade' })[0]?.student.id, 's1');
  assert.equal(filterAndSortParticipants(rows, { filter: 'all', search: '', sort: 'newest' })[0]?.student.id, 's2');
});

test('G4: runInWaves caps concurrency to 3, tracks failures, and supports abort/cancel', async () => {
  let active = 0;
  let maxObserved = 0;
  const controller = new AbortController();

  const res = await runInWaves(
    [1, 2, 3, 4, 5, 6, 7],
    3,
    async (n) => {
      active++;
      maxObserved = Math.max(maxObserved, active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      if (n === 2) throw new Error('Transient AI failure');
      if (n === 4) controller.abort();
    },
    { signal: controller.signal }
  );

  assert.ok(maxObserved <= 3, `Expected concurrency <= 3, got ${maxObserved}`);
  assert.equal(res.cancelled, true);
  assert.equal(res.failed, 1);
  assert.ok(res.succeeded >= 2);
});

test('G4: matchExtractedTextToEnrolledStudents matches exact NIM and skips ambiguous hits', () => {
  const enrolled = [
    { id: 's1', name: 'Budi Santoso', nim: '2401001' },
    { id: 's2', name: 'Ayu Lestari', nim: '2401002' },
  ];

  const exact = matchExtractedTextToEnrolledStudents('NIM: 2401002\nJawaban: Stratified K-Fold', enrolled);
  assert.equal(exact.matchStatus, 'matched');
  assert.equal(exact.matchedStudent?.id, 's2');

  const ambiguous = matchExtractedTextToEnrolledStudents('Diskusi antara 2401001 dan 2401002', enrolled);
  assert.equal(ambiguous.matchStatus, 'ambiguous');
  assert.equal(ambiguous.matchedStudent, null);
  assert.equal(ambiguous.candidates.length, 2);

  const unenrolled = matchExtractedTextToEnrolledStudents('NIM: 9999999 - Mahasiswa Luar', enrolled);
  assert.equal(unenrolled.matchStatus, 'unmatched');
  assert.equal(unenrolled.matchedStudent, null);
});

test('G9: state transition guards block illegal recommendation and agent-task jumps', () => {
  assert.equal(isRecommendationTransitionAllowed('pending', 'approved'), true);
  assert.equal(isRecommendationTransitionAllowed('approved', 'pending'), false);
  assert.equal(isRecommendationTransitionAllowed('dismissed', 'approved'), false);

  assert.equal(isAgentTaskTransitionAllowed('running', 'awaiting_approval'), true);
  assert.equal(isAgentTaskTransitionAllowed('running', 'approved'), false);
  assert.equal(isAgentTaskTransitionAllowed('awaiting_approval', 'approved'), true);
  assert.equal(isAgentTaskTransitionAllowed('approved', 'discarded'), false);
});
