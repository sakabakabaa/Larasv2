import test, { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCourseActionStrip,
  getDefaultExpandedWeeks,
  groupLessonsByWeek,
  groupLiveSessionsByWeek,
  isDueWithinTwoDays,
  pickNextLesson,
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

test('continue learning opens this week first, then older unfinished lessons, then what comes next', () => {
  const w1 = makeLesson({ id: 'l-1', week: 1 });
  const w4done = makeLesson({ id: 'l-4a', week: 4, completed: true });
  const w4 = makeLesson({ id: 'l-4b', week: 4 });
  const w5 = makeLesson({ id: 'l-5', week: 5 });

  assert.equal(pickNextLesson([w1, w4done, w4, w5], 4)?.id, 'l-4b');
  assert.equal(pickNextLesson([w5, w1, w4done], 4)?.id, 'l-1');
  assert.equal(pickNextLesson([w4done, w5], 4)?.id, 'l-5');
  assert.equal(pickNextLesson([w4done], 4), null);
  // Without a current week (no semester dates, a holiday) the oldest unfinished lesson is next
  assert.equal(pickNextLesson([w5, w4, w1], null)?.id, 'l-1');
});

test('a task gets the top card only when it is late or due within two days', () => {
  const today = '2026-12-30';
  assert.equal(isDueWithinTwoDays('2026-12-20', today), true);
  assert.equal(isDueWithinTwoDays('2026-12-30', today), true);
  assert.equal(isDueWithinTwoDays('2027-01-01', today), true);
  assert.equal(isDueWithinTwoDays('2027-01-02', today), false);
  assert.equal(isDueWithinTwoDays('', today), false);
});
