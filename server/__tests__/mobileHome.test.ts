import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getQuickGradeEligibility,
  pickLecturerAction,
  pickStudentAction,
  sortQuickGradeQueue,
  type MobileHomeClassPhase,
} from '../../src/shared/mobileHome.ts';
import type { Assignment, Submission } from '../../src/types/lms.ts';

const PLAIN_ASSIGNMENT = {
  elements: [],
  rubric: [],
} as unknown as Pick<Assignment, 'elements' | 'rubric'>;

const RUBRIC_ASSIGNMENT = {
  elements: [],
  rubric: [
    { id: 'c1', title: 'Clarity', maxPoints: 5, levels: [] },
    { id: 'c2', title: 'Depth', maxPoints: 5, levels: [] },
  ],
} as unknown as Pick<Assignment, 'elements' | 'rubric'>;

const INTERACTIVE_ASSIGNMENT = {
  elements: [{ id: 'e1', type: 'mc' }],
  rubric: [],
} as unknown as Pick<Assignment, 'elements' | 'rubric'>;

function submission(
  overrides: Partial<Pick<Submission, 'submissionMode' | 'aiDraft'>> = {}
): Pick<Submission, 'submissionMode' | 'aiDraft'> {
  return { ...overrides };
}

function pendingDraft(pending: number) {
  const findings = Array.from({ length: pending }, (_, i) => ({
    id: `f${i}`,
    quote: 'q',
    comment: 'c',
    severity: 'minor' as const,
    status: 'pending' as const,
  }));
  return {
    generatedAt: '2026-11-29T00:00:00Z',
    generatedForRevision: 1,
    summaryFeedback: '',
    strengths: [],
    improvements: [],
    annotations: [],
    findings,
    approved: false,
    missedErrors: [],
  };
}

test('pickStudentAction: a class checking in or running is Join class', () => {
  for (const classPhase of ['checkin_open', 'running'] as MobileHomeClassPhase[]) {
    assert.deepEqual(
      pickStudentAction({ classPhase, hasDueAssignment: true, hasNextLesson: true }),
      { kind: 'join_class' }
    );
  }
});

test('pickStudentAction: a class before check-in is View class even with work due', () => {
  assert.deepEqual(
    pickStudentAction({ classPhase: 'before_checkin', hasDueAssignment: true, hasNextLesson: true }),
    { kind: 'view_class' }
  );
});

test('pickStudentAction: no live class falls through to hand in, then lesson, then all done', () => {
  for (const classPhase of ['ended', 'cancelled', 'none'] as MobileHomeClassPhase[]) {
    assert.deepEqual(
      pickStudentAction({ classPhase, hasDueAssignment: true, hasNextLesson: true }),
      { kind: 'hand_in' }
    );
    assert.deepEqual(
      pickStudentAction({ classPhase, hasDueAssignment: false, hasNextLesson: true }),
      { kind: 'continue_lesson' }
    );
    assert.deepEqual(
      pickStudentAction({ classPhase, hasDueAssignment: false, hasNextLesson: false }),
      { kind: 'all_done' }
    );
  }
});

test('pickLecturerAction: any class in check-in window or running is Open class', () => {
  for (const classPhase of ['before_checkin', 'checkin_open', 'running'] as MobileHomeClassPhase[]) {
    assert.deepEqual(pickLecturerAction({ classPhase, gradingCount: 5 }), { kind: 'open_class' });
    assert.deepEqual(pickLecturerAction({ classPhase, gradingCount: 0 }), { kind: 'open_class' });
  }
});

test('pickLecturerAction: no active class and work waiting is Grade next', () => {
  for (const classPhase of ['ended', 'cancelled', 'none'] as MobileHomeClassPhase[]) {
    assert.deepEqual(pickLecturerAction({ classPhase, gradingCount: 3 }), { kind: 'grade_next' });
  }
});

test('pickLecturerAction: nothing waiting and no active class is View courses', () => {
  assert.deepEqual(pickLecturerAction({ classPhase: 'none', gradingCount: 0 }), {
    kind: 'view_courses',
  });
  assert.deepEqual(pickLecturerAction({ classPhase: 'ended', gradingCount: 0 }), {
    kind: 'view_courses',
  });
});

test('getQuickGradeEligibility: plain typed submission with no rubric is eligible', () => {
  assert.deepEqual(
    getQuickGradeEligibility({
      submission: submission({ submissionMode: 'typed' }),
      assignment: PLAIN_ASSIGNMENT,
    }),
    { eligible: true }
  );
});

test('getQuickGradeEligibility: undefined submissionMode and file mode are eligible', () => {
  assert.equal(
    getQuickGradeEligibility({ submission: submission(), assignment: PLAIN_ASSIGNMENT }).eligible,
    true
  );
  assert.equal(
    getQuickGradeEligibility({
      submission: submission({ submissionMode: 'file' }),
      assignment: PLAIN_ASSIGNMENT,
    }).eligible,
    true
  );
});

test('getQuickGradeEligibility: audio is ineligible', () => {
  assert.deepEqual(
    getQuickGradeEligibility({
      submission: submission({ submissionMode: 'audio' }),
      assignment: PLAIN_ASSIGNMENT,
    }),
    { eligible: false, reason: 'audio' }
  );
});

test('getQuickGradeEligibility: paper scan is ineligible', () => {
  assert.deepEqual(
    getQuickGradeEligibility({
      submission: submission({ submissionMode: 'paper_scan' }),
      assignment: PLAIN_ASSIGNMENT,
    }),
    { eligible: false, reason: 'paper_scan' }
  );
});

test('getQuickGradeEligibility: interactive assignment is ineligible', () => {
  assert.deepEqual(
    getQuickGradeEligibility({
      submission: submission({ submissionMode: 'typed' }),
      assignment: INTERACTIVE_ASSIGNMENT,
    }),
    { eligible: false, reason: 'interactive' }
  );
});

test('getQuickGradeEligibility: rubric assignment with no scores yet is still eligible', () => {
  assert.deepEqual(
    getQuickGradeEligibility({ submission: submission({ submissionMode: 'typed' }), assignment: RUBRIC_ASSIGNMENT }),
    { eligible: true }
  );
});

test('getQuickGradeEligibility: pending AI findings are ineligible', () => {
  assert.deepEqual(
    getQuickGradeEligibility({
      submission: submission({ aiDraft: pendingDraft(2) as Submission['aiDraft'] }),
      assignment: PLAIN_ASSIGNMENT,
    }),
    { eligible: false, reason: 'pending_findings' }
  );
});

test('getQuickGradeEligibility: AI findings that are all reviewed do not block', () => {
  const draft = pendingDraft(0) as unknown as NonNullable<Submission['aiDraft']>;
  draft.findings = [
    { id: 'a', quote: 'q', comment: 'c', severity: 'minor', status: 'approved' },
    { id: 'b', quote: 'q', comment: 'c', severity: 'major', status: 'rejected' },
  ];
  assert.deepEqual(
    getQuickGradeEligibility({ submission: submission({ aiDraft: draft }), assignment: PLAIN_ASSIGNMENT }),
    { eligible: true }
  );
});

test('getQuickGradeEligibility: first failing rule wins (audio before interactive before pending findings)', () => {
  assert.equal(
    getQuickGradeEligibility({
      submission: submission({ submissionMode: 'audio', aiDraft: pendingDraft(1) as Submission['aiDraft'] }),
      assignment: INTERACTIVE_ASSIGNMENT,
    }).reason,
    'audio'
  );
  assert.equal(
    getQuickGradeEligibility({
      submission: submission({ submissionMode: 'typed', aiDraft: pendingDraft(1) as Submission['aiDraft'] }),
      assignment: INTERACTIVE_ASSIGNMENT,
    }).reason,
    'interactive'
  );
});

test('sortQuickGradeQueue: eligible items come before ineligible, each group oldest first', () => {
  const sorted = sortQuickGradeQueue([
    { id: 'inel-old', eligible: false, submittedAt: '2026-11-01T10:00:00Z' },
    { id: 'el-new', eligible: true, submittedAt: '2026-11-20T10:00:00Z' },
    { id: 'el-old', eligible: true, submittedAt: '2026-11-02T10:00:00Z' },
    { id: 'inel-new', eligible: false, submittedAt: '2026-11-25T10:00:00Z' },
  ]);
  assert.deepEqual(
    sorted.map((item) => item.id),
    ['el-old', 'el-new', 'inel-old', 'inel-new']
  );
});

test('sortQuickGradeQueue: missing or invalid dates sort last within their group', () => {
  const sorted = sortQuickGradeQueue([
    { id: 'none', eligible: true, submittedAt: null },
    { id: 'bad', eligible: true, submittedAt: 'not-a-date' },
    { id: 'dated', eligible: true, submittedAt: '2026-11-10T00:00:00Z' },
    { id: 'undef', eligible: true },
  ]);
  assert.deepEqual(
    sorted.map((item) => item.id),
    ['dated', 'none', 'bad', 'undef']
  );
});

test('sortQuickGradeQueue: stable for equal keys and does not mutate input', () => {
  const input = [
    { id: 'first', eligible: true, submittedAt: '2026-11-10T00:00:00Z' },
    { id: 'second', eligible: true, submittedAt: '2026-11-10T00:00:00Z' },
    { id: 'third', eligible: true, submittedAt: '2026-11-10T00:00:00Z' },
  ];
  const snapshot = input.map((item) => item.id);
  const sorted = sortQuickGradeQueue(input);
  assert.deepEqual(sorted.map((item) => item.id), ['first', 'second', 'third']);
  assert.deepEqual(input.map((item) => item.id), snapshot);
  assert.notEqual(sorted, input);
});
