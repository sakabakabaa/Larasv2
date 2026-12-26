import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCourseActionStrip,
  computeClassAverage,
  getDefaultExpandedWeeks,
  groupLessonsByWeek,
  groupLiveSessionsByWeek,
  resolveCoursePrimaryAction,
  resolveLecturerLiveAction,
} from '../../src/shared/courseWorkspaceHelpers.ts';
import type {
  Announcement,
  Assignment,
  CourseSection,
  Lesson,
  LiveClassSession,
  Submission,
} from '../../src/types/lms.ts';

function makeLesson(overrides: Partial<Lesson> & { id: string; week: number }): Lesson {
  return {
    courseId: 'crs-1',
    topic: `Topic ${overrides.week}`,
    title: `Lesson ${overrides.id}`,
    type: 'reading',
    duration: '15 min',
    completed: false,
    summary: 'Summary text',
    contentBlocks: ['Body'],
    attachments: [],
    studentsCompletedCount: 12,
    ...overrides,
  };
}

function makeSection(overrides: Partial<CourseSection> & { id: string; week: number }): CourseSection {
  return {
    title: `Week ${overrides.week} Title`,
    topic: `Week ${overrides.week} Topic`,
    cpmkCodes: ['CPMK-1'],
    learningActivity: 'Discussion',
    assessmentNote: 'Quiz',
    ...overrides,
  };
}

function makeLiveSession(overrides: Partial<LiveClassSession> = {}): LiveClassSession {
  return {
    id: 'live-1',
    courseId: 'crs-1',
    title: 'Konversation A2',
    scheduledDate: '2026-11-27',
    startTime: '10:00',
    joinWindowLabel: '10.00',
    joinWindowOpen: true,
    joinUntil: '2026-11-27T03:15:00.000Z',
    endsAt: '2026-11-27T04:30:00.000Z',
    status: 'live',
    elements: [],
    versions: [],
    attempts: {},
    ...overrides,
  };
}

function makeAssignment(overrides: Partial<Assignment> & { id: string }): Assignment {
  return {
    courseId: 'crs-1',
    title: `Assignment ${overrides.id}`,
    category: 'Assignments',
    dueDate: '2026-11-29',
    dueTime: '23:59',
    points: 100,
    allowedAttempts: 2,
    publicToken: 'tok-1',
    published: true,
    brief: 'Brief',
    instructions: [],
    rubric: [],
    attachments: [],
    ...overrides,
  };
}

test('groupLessonsByWeek merges lessons and RPS sections in ascending week order', () => {
  const lessons: Lesson[] = [
    makeLesson({ id: 'l-3', week: 3, completed: false }),
    makeLesson({ id: 'l-1a', week: 1, completed: true }),
    makeLesson({ id: 'l-1b', week: 1, completed: true }),
    makeLesson({ id: 'l-2', week: 2, completed: false }),
  ];
  const sections: CourseSection[] = [
    makeSection({ id: 's-1', week: 1, title: 'Begrüßung & Vorstellung' }),
    makeSection({ id: 's-4', week: 4, title: 'Perfekt im Alltag' }),
  ];

  const groups = groupLessonsByWeek(lessons, sections);
  assert.deepEqual(
    groups.map((g) => g.week),
    [1, 2, 3, 4]
  );

  assert.equal(groups[0].title, 'Begrüßung & Vorstellung');
  assert.equal(groups[0].completedCount, 2);
  assert.equal(groups[0].totalCount, 2);
  assert.equal(groups[0].allCompleted, true);
  assert.equal(groups[0].hasCurrentLesson, false);

  assert.equal(groups[1].week, 2);
  assert.equal(groups[1].hasCurrentLesson, true);
  assert.equal(groups[1].allCompleted, false);

  assert.equal(groups[3].week, 4);
  assert.equal(groups[3].lessons.length, 0);
  assert.equal(groups[3].title, 'Perfekt im Alltag');

  assert.deepEqual(getDefaultExpandedWeeks(groups), [2]);
  assert.deepEqual(getDefaultExpandedWeeks(groups, 'l-3'), [3]);
});

test('getDefaultExpandedWeeks falls back cleanly when all lessons are completed or list is empty', () => {
  assert.deepEqual(getDefaultExpandedWeeks([]), []);
  const allDone = groupLessonsByWeek(
    [makeLesson({ id: 'l-1', week: 1, completed: true }), makeLesson({ id: 'l-2', week: 2, completed: true })],
    []
  );
  assert.deepEqual(getDefaultExpandedWeeks(allDone), [1]);
});

test('resolveCoursePrimaryAction prioritizes active live class, then next lesson / grading queue', () => {
  // 2026-11-27 10:05 WIB == 2026-11-27T03:05:00Z
  const duringLive = new Date('2026-11-27T03:05:00.000Z');
  const afterLive = new Date('2026-11-27T06:00:00.000Z');
  const liveSession = makeLiveSession();
  const lessons = [
    makeLesson({ id: 'l-1', week: 1, completed: true }),
    makeLesson({ id: 'l-2', week: 2, completed: false }),
  ];

  assert.deepEqual(
    resolveCoursePrimaryAction({
      role: 'mahasiswa',
      lessons,
      liveSessions: [liveSession],
      needsGradingCount: 0,
      now: duringLive,
    }),
    { kind: 'join_live', sessionId: 'live-1', sessionTitle: 'Konversation A2' }
  );

  assert.deepEqual(
    resolveCoursePrimaryAction({
      role: 'dosen',
      lessons,
      liveSessions: [liveSession],
      needsGradingCount: 4,
      now: duringLive,
    }),
    { kind: 'monitor_live', sessionId: 'live-1', sessionTitle: 'Konversation A2' }
  );

  assert.deepEqual(
    resolveCoursePrimaryAction({
      role: 'mahasiswa',
      lessons,
      liveSessions: [liveSession],
      needsGradingCount: 0,
      now: afterLive,
    }),
    { kind: 'continue_lesson', lessonId: 'l-2', week: 2, lessonTitle: 'Lesson l-2' }
  );

  assert.deepEqual(
    resolveCoursePrimaryAction({
      role: 'mahasiswa',
      lessons: [makeLesson({ id: 'l-1', week: 1, completed: true })],
      liveSessions: [],
      needsGradingCount: 0,
      now: afterLive,
    }),
    { kind: 'practice' }
  );

  assert.deepEqual(
    resolveCoursePrimaryAction({
      role: 'dosen',
      lessons,
      liveSessions: [],
      needsGradingCount: 3,
      now: afterLive,
    }),
    { kind: 'grade_queue', count: 3 }
  );

  assert.deepEqual(
    resolveCoursePrimaryAction({
      role: 'dosen',
      lessons,
      liveSessions: [],
      needsGradingCount: 0,
      now: afterLive,
    }),
    { kind: 'add_lesson' }
  );
});

test('buildCourseActionStrip surfaces live/due/announcement items and hides completely when empty', () => {
  const now = new Date('2026-11-27T03:05:00.000Z'); // 10:05 WIB

  const empty = buildCourseActionStrip({
    role: 'mahasiswa',
    liveSessions: [],
    assignments: [],
    submissions: [],
    currentStudentId: 'stu-1',
    announcements: [],
    now,
  });
  assert.equal(empty.hasItems, false);
  assert.equal(empty.liveHighlight, null);
  assert.equal(empty.dueHighlight, null);
  assert.equal(empty.latestAnnouncement, null);

  const asgDone = makeAssignment({ id: 'a-1', dueDate: '2026-11-26', dueTime: '23:59' });
  const asgSoon = makeAssignment({ id: 'a-2', dueDate: '2026-11-28', dueTime: '18:00' });
  const asgDraft = makeAssignment({ id: 'a-3', dueDate: '2026-11-27', published: false });
  const submissions: Submission[] = [
    {
      id: 'sub-1',
      assignmentId: 'a-1',
      courseId: 'crs-1',
      studentId: 'stu-1',
      status: 'submitted',
      submissionMode: 'typed',
      revisions: [],
      annotations: [],
      released: false,
    },
  ];
  const announcements: Announcement[] = [
    {
      id: 'ann-1',
      courseId: 'crs-1',
      author: 'Dr. Elena Rostova',
      title: 'Ruang kelas pindah',
      body: 'Pertemuan pindah ke Lab Bahasa 2.',
      postedAt: 'Hari ini',
      unread: true,
    },
  ];

  // Student sees live session, nearest unsubmitted assignment (a-2), and latest announcement
  const studentStrip = buildCourseActionStrip({
    role: 'mahasiswa',
    liveSessions: [makeLiveSession()],
    assignments: [asgDone, asgSoon, asgDraft],
    submissions,
    currentStudentId: 'stu-1',
    announcements,
    now,
  });
  assert.equal(studentStrip.hasItems, true);
  assert.equal(studentStrip.liveHighlight?.isLiveNow, true);
  assert.equal(studentStrip.dueHighlight?.assignment.id, 'a-2');
  assert.equal(studentStrip.dueHighlight?.isOverdue, false);
  assert.equal(studentStrip.latestAnnouncement?.id, 'ann-1');

  // Lecturer sees ungraded submission highlight (a-1 has 1 submitted)
  const dosenStrip = buildCourseActionStrip({
    role: 'dosen',
    liveSessions: [],
    assignments: [asgDone, asgSoon],
    submissions,
    announcements: [],
    now,
  });
  assert.equal(dosenStrip.hasItems, true);
  assert.equal(dosenStrip.dueHighlight?.assignment.id, 'a-1');
  assert.equal(dosenStrip.dueHighlight?.ungradedCount, 1);
});

test('groupLiveSessionsByWeek partitions sessions by matching weekly group and sorts chronologically', () => {
  const groups = groupLessonsByWeek(
    [makeLesson({ id: 'l-1', week: 1 }), makeLesson({ id: 'l-2', week: 2 })],
    [makeSection({ id: 's-4', week: 4 })]
  );

  const sWeek2Late = makeLiveSession({
    id: 'live-w2-b',
    rpsWeek: 2,
    scheduledDate: '2026-11-28',
    startTime: '14:00',
  });
  const sWeek2Early = makeLiveSession({
    id: 'live-w2-a',
    rpsWeek: 2,
    scheduledDate: '2026-11-27',
    startTime: '09:00',
  });
  const sWeek4 = makeLiveSession({
    id: 'live-w4',
    rpsWeek: 4,
    scheduledDate: '2026-12-05',
    startTime: '10:00',
  });
  const sUnlinkedNull = makeLiveSession({
    id: 'live-unlinked-null',
    rpsWeek: null,
    scheduledDate: '2026-11-30',
    startTime: '11:00',
  });
  const sUnlinkedMissingWeek = makeLiveSession({
    id: 'live-unlinked-w9',
    rpsWeek: 9,
    scheduledDate: '2026-11-25',
    startTime: '08:00',
  });
  const sUnlinkedUndef = makeLiveSession({
    id: 'live-unlinked-undef',
    scheduledDate: '2026-11-29',
    startTime: '13:00',
  });

  const grouped = groupLiveSessionsByWeek(
    [sWeek2Late, sUnlinkedNull, sWeek4, sWeek2Early, sUnlinkedMissingWeek, sUnlinkedUndef],
    groups
  );

  assert.deepEqual(
    (grouped.byWeek.get(2) ?? []).map((s) => s.id),
    ['live-w2-a', 'live-w2-b']
  );
  assert.deepEqual(
    (grouped.byWeek.get(4) ?? []).map((s) => s.id),
    ['live-w4']
  );
  assert.equal(grouped.byWeek.has(1), false);
  assert.deepEqual(
    grouped.unlinked.map((s) => s.id),
    ['live-unlinked-w9', 'live-unlinked-undef', 'live-unlinked-null']
  );
});


describe('computeClassAverage', () => {
  const sub = (over: Partial<Submission>) =>
    ({ id: 'x', courseId: 'c-1', status: 'graded', score: 80, ...over }) as Submission;

  it('is null when nothing in the course is graded', () => {
    assert.equal(computeClassAverage([], 'c-1'), null);
    assert.equal(
      computeClassAverage([sub({ status: 'submitted', score: undefined }), sub({ courseId: 'c-2' })], 'c-1'),
      null
    );
  });

  it('averages graded work and prefers the lecturer override', () => {
    assert.equal(computeClassAverage([sub({ score: 80 }), sub({ score: 10, overrideScore: 90 })], 'c-1'), 85);
  });
});

describe('resolveLecturerLiveAction', () => {
  const live = { scheduledDate: '2026-09-08', startTime: '10:00', durationMinutes: 60 };
  const action = (status: LiveClassSession['status'], nowIso: string) =>
    resolveLecturerLiveAction({ ...live, status } as LiveClassSession, new Date(nowIso));

  it('offers results once the class is over', () => {
    assert.equal(action('completed', '2026-09-08T03:30:00Z'), 'results');
    // Never closed by hand, but the time has passed (10:00 WIB + 60 min)
    assert.equal(action('live', '2026-09-08T05:00:00Z'), 'results');
  });

  it('keeps monitoring before and during the class', () => {
    assert.equal(action('live', '2026-09-08T03:30:00Z'), 'monitor');
    assert.equal(action('scheduled', '2026-09-07T03:00:00Z'), 'monitor');
  });
});
