import test from 'node:test';
import assert from 'node:assert/strict';
import type { Assignment, LiveClassSession, LiveStudentAttempt, StudentProfile, Submission } from '../../types/lms';
import { buildAssignmentParticipants } from '../gradingRules';
import { countLiveAttemptsNeedingGrading, liveAttemptNeedsGrading } from '../liveClassHelpers';
import { getLiveGradeDraft, parseLiveGradeScore } from '../liveGradeEditor';
import { buildStudioQueue, type StudioQueueItem } from '../gradingStudioQueue';

const submittedAt = '2026-12-03T09:00:00.000Z';
const students: StudentProfile[] = [
  { id: 'ayu', name: 'Ayu', nim: '101', sectionId: 'section-a' },
  { id: 'budi', name: 'Budi', nim: '102', sectionId: 'section-b' },
  { id: 'citra', name: 'Citra', nim: '103', sectionId: 'section-a' },
].map((student) => ({
  ...student, email: '', major: '', year: '', initials: '', language: 'id', practiceSessionsCount: 0, feedbackUptakeRate: 0,
}));

function attempt(studentId: string, overrides: Partial<LiveStudentAttempt> = {}): LiveStudentAttempt {
  return { studentId, checkedInAt: submittedAt, lastSavedAt: submittedAt, submittedAt, answers: {}, ...overrides };
}

function session(overrides: Partial<LiveClassSession> = {}): LiveClassSession {
  return {
    id: 'live-1', courseId: 'course-1', title: 'Live dialogue', scheduledDate: '2026-12-03',
    startTime: '15:00', joinWindowLabel: '', joinWindowOpen: false, status: 'completed', elements: [], versions: [],
    attempts: {}, ...overrides,
  };
}

const pendingLive = session({
  attempts: {
    ayu: attempt('ayu', { score: 0 }),
    budi: attempt('budi'),
    citra: attempt('citra', { submittedAt: undefined, score: 45 }),
  },
});

const assignments = buildAssignmentParticipants({
  assignment: { id: 'asg-1', courseId: 'course-1', points: 100, rubric: [] } as unknown as Assignment,
  students,
  submissions: [
    { id: 'sub-1', studentId: 'ayu', status: 'submitted', submittedAt: '2026-12-02T09:00:00Z' },
    { id: 'sub-2', studentId: 'budi', status: 'graded', score: 90, released: true, submittedAt: '2026-12-01T09:00:00Z' },
  ].map((submission) => ({ assignmentId: 'asg-1', courseId: 'course-1', revisions: [], annotations: [], ...submission } as Submission)),
});

const identify = (item: StudioQueueItem) => `asg:${item.row.student.id}`;
const options = { filter: 'all', sort: 'newest', search: '', section: 'all' } as const;

test('live attempt needs grading check ignores stored scores and unsubmitted rows', () => {
  const invalid = attempt('ayu', { score: Number.NaN });
  assert.equal(liveAttemptNeedsGrading(invalid), true);
  assert.equal(liveAttemptNeedsGrading(attempt('ayu', { submittedAt: undefined })), false);
  assert.equal(countLiveAttemptsNeedingGrading(pendingLive.attempts), 1);
});

test('assignment studio queue sorts and filters assignment submissions', () => {
  const queue = buildStudioQueue(assignments, options);
  assert.deepEqual(queue.map(identify), ['asg:ayu', 'asg:budi', 'asg:citra']);
  assert.deepEqual(
    buildStudioQueue(assignments, { ...options, filter: 'needs_grading' }).map(identify),
    ['asg:ayu']
  );
  assert.deepEqual(
    buildStudioQueue(assignments, { ...options, filter: 'published' }).map(identify),
    ['asg:budi']
  );
  assert.deepEqual(
    buildStudioQueue(assignments, { ...options, filter: 'not_submitted' }).map(identify),
    ['asg:citra']
  );
  assert.deepEqual(
    buildStudioQueue(assignments, { ...options, importedIds: new Set(['sub-1']) }).map(identify),
    ['asg:ayu']
  );
});

test('live editor shares validation and preserves stored scores; only the monitor suggests 85%', () => {
  assert.deepEqual(getLiveGradeDraft(attempt('ayu')), { score: '', feedback: '' });
  assert.deepEqual(getLiveGradeDraft(attempt('ayu'), 50), { score: '43', feedback: '' });
  assert.deepEqual(getLiveGradeDraft(attempt('ayu', { score: 0, feedback: 'Note' }), 50), { score: '0', feedback: 'Note' });
  assert.deepEqual([' ', '0', '50', '51', '-1', '2.5', 'NaN'].map((input) => parseLiveGradeScore(input, 50)),
    [null, 0, 50, null, null, null, null]);
});
