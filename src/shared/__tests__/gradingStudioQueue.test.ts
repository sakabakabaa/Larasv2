import test from 'node:test';
import assert from 'node:assert/strict';
import type { Assignment, LiveClassSession, LiveStudentAttempt, StudentProfile, Submission } from '../../types/lms';
import { buildAssignmentParticipants } from '../gradingRules';
import { countLiveAttemptsNeedingGrading, liveAttemptNeedsGrading } from '../liveClassHelpers';
import { getLiveGradeDraft, parseLiveGradeScore } from '../liveGradeEditor';
import { buildLiveGradingItems, buildStudioQueue, liveGradingItemId, liveGradingStatus, type StudioQueueItem } from '../gradingStudioQueue';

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
const publishedLive = session({
  id: 'live-2', title: 'Listening', scheduledDate: '2026-12-04', sectionId: 'section-a', resultsReleasedAt: '2026-12-04T09:30:00Z',
  attempts: { ayu: attempt('ayu', { score: 85, submittedAt: '2026-12-04T09:00:00Z' }) },
});
const allLive = {
  sessions: [pendingLive, publishedLive, session({ id: 'live-3', courseId: 'course-2', attempts: { citra: attempt('citra') } })],
  students,
  courses: [{ id: 'course-1', code: 'GER1', title: 'German' }],
  studentSections: { 'course-1': {
    ayu: { sectionId: 'section-b', sectionName: 'Evening' },
    budi: { sectionId: 'section-b', sectionName: 'Evening' },
  } },
  courseSections: { 'course-1': [{ id: 'section-a', name: 'Morning', sortOrder: 1 }] },
};

const assignments = buildAssignmentParticipants({
  assignment: { id: 'asg-1', courseId: 'course-1', points: 100, rubric: [] } as unknown as Assignment,
  students,
  submissions: [
    { id: 'sub-1', studentId: 'ayu', status: 'submitted', submittedAt: '2026-12-02T09:00:00Z' },
    { id: 'sub-2', studentId: 'budi', status: 'graded', score: 90, released: true, submittedAt: '2026-12-01T09:00:00Z' },
  ].map((submission) => ({ assignmentId: 'asg-1', courseId: 'course-1', revisions: [], annotations: [], ...submission } as Submission)),
});

const identify = (item: StudioQueueItem) => item.kind === 'submission'
  ? `asg:${item.row.student.id}` : `${item.session.id}:${item.attempt.studentId}`;
const options = { kind: 'all', filter: 'all', sort: 'newest', search: '', section: 'all' } as const;
const live = buildLiveGradingItems({ ...allLive, courseId: 'course-1' });

test('every submitted live attempt joins the queue, including auto-scored zeroes and released grades', () => {
  assert.equal(buildLiveGradingItems(allLive).length, 4);
  assert.deepEqual(live.map(identify), ['live-1:ayu', 'live-1:budi', 'live-2:ayu']);
  assert.equal(new Set(live.map((item) => item.id)).size, 3);
  assert.equal(live[2].id, liveGradingItemId({ sessionId: 'live-2', studentId: 'ayu' }));
  assert.equal(live[1].sectionName, 'Evening');
  assert.equal(live[2].sectionId, 'section-a');
  assert.equal(live[2].sectionName, 'Morning');
  assert.equal(live[2].courseLabel, 'GER1 · German');
});

test('live status is driven by score and session release, not manual grading time', () => {
  assert.equal(liveGradingStatus(attempt('ayu'), pendingLive), 'needs_grading');
  assert.equal(liveGradingStatus(attempt('ayu', { score: 0 }), pendingLive), 'draft');
  assert.equal(liveGradingStatus(attempt('ayu', { score: 0 }), publishedLive), 'published');
  assert.equal(liveGradingStatus(attempt('budi'), publishedLive), 'needs_grading');
  const invalid = attempt('ayu', { score: Number.NaN });
  assert.equal(liveAttemptNeedsGrading(invalid), true);
  assert.equal(liveGradingStatus(invalid, pendingLive), 'needs_grading');
  assert.equal(liveAttemptNeedsGrading(attempt('ayu', { submittedAt: undefined })), false);
  assert.equal(countLiveAttemptsNeedingGrading(pendingLive.attempts), 1);
});

test('both types share one sorted queue with separate identities for the same student', () => {
  const mixed = buildStudioQueue(assignments, live, options);
  assert.deepEqual(mixed.map(identify), ['live-2:ayu', 'live-1:ayu', 'live-1:budi', 'asg:ayu', 'asg:budi', 'asg:citra']);
  assert.deepEqual(buildStudioQueue(assignments, live, { ...options, sort: 'score-desc' }).slice(0, 3).map(identify),
    ['asg:budi', 'live-2:ayu', 'live-1:ayu']);
  assert.equal(new Set(mixed.map((item) => item.id)).size, mixed.length);
});

test('status, type, class, search, and AI-only filters apply without dropping eligible live work', () => {
  const filter = (patch: Partial<Parameters<typeof buildStudioQueue>[2]>) => buildStudioQueue(assignments, live, { ...options, ...patch }).map(identify);
  assert.deepEqual(filter({ filter: 'needs_grading' }), ['live-1:budi', 'asg:ayu']);
  assert.deepEqual(filter({ filter: 'graded' }), ['live-2:ayu', 'live-1:ayu', 'asg:budi']);
  assert.deepEqual(filter({ filter: 'draft' }), ['live-1:ayu']);
  assert.deepEqual(filter({ filter: 'published' }), ['live-2:ayu', 'asg:budi']);
  assert.deepEqual(filter({ filter: 'pending_ai' }), ['asg:ayu']);
  assert.deepEqual(filter({ filter: 'not_submitted' }), ['asg:citra']);
  assert.deepEqual(filter({ search: ' ayu ' }), ['live-2:ayu', 'live-1:ayu', 'asg:ayu']);
  assert.deepEqual(filter({ kind: 'live_attempt', search: ' DIALOGUE ', section: 'section-b' }), ['live-1:ayu', 'live-1:budi']);
  assert.deepEqual(filter({ kind: 'submission', search: '102' }), ['asg:budi']);
  assert.deepEqual(filter({ importedIds: new Set(['sub-1']) }), ['asg:ayu']);
});

test('draft includes work before it is ready to approve, for both assignments and live attempts', () => {
  const graded = assignments[1];
  const draftAssignment = { ...graded, submission: { ...graded.submission!, released: false } };
  const completedDraft = live.find(({ status }) => status === 'draft')!;
  const runningDraft = { ...completedDraft, id: 'running', session: { ...completedDraft.session, id: 'running', status: 'live' as const } };
  const filter = (filter: 'draft' | 'ready_to_approve') => buildStudioQueue(
    [draftAssignment], [runningDraft, completedDraft], { ...options, filter },
  ).map(identify);
  assert.deepEqual(filter('draft'), ['running:ayu', 'live-1:ayu', 'asg:budi']);
  assert.deepEqual(filter('ready_to_approve'), ['live-1:ayu']);
});

test('live editor shares validation and preserves stored scores; only the monitor suggests 85%', () => {
  assert.deepEqual(getLiveGradeDraft(attempt('ayu')), { score: '', feedback: '' });
  assert.deepEqual(getLiveGradeDraft(attempt('ayu'), 50), { score: '43', feedback: '' });
  assert.deepEqual(getLiveGradeDraft(attempt('ayu', { score: 0, feedback: 'Note' }), 50), { score: '0', feedback: 'Note' });
  assert.deepEqual([' ', '0', '50', '51', '-1', '2.5', 'NaN'].map((input) => parseLiveGradeScore(input, 50)),
    [null, 0, 50, null, null, null, null]);
});
