import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attendanceSummary,
  courseNeedsAttention,
  getCourseClassBreakdown,
  getCourseTermOption,
  gradingSummary,
  isCoursePastBySchedule,
  isCustomCoverImage,
  nextClass,
  normalizeSemesterLabel,
  planProgress,
  studentCardSummary,
} from '../courseOverview.ts';
import type {
  AcademicTerm,
  Assignment,
  AttendanceSession,
  CourseSection,
  GradebookColumn,
  GradebookEntry,
  Submission,
} from '../../types/lms.ts';
import type { GradeNotification } from '../notifications.ts';

function makePlanRow(week: number, date?: string, title = `Topic ${week}`): CourseSection {
  return {
    id: `sec-${week}`,
    week,
    title,
    topic: title,
    cpmkCodes: [],
    learningActivity: '',
    assessmentNote: '',
    ...(date ? { date } : {}),
  };
}

test('isCustomCoverImage rejects empty and stock placeholder paths, accepts custom uploads', () => {
  assert.equal(isCustomCoverImage(''), false);
  assert.equal(isCustomCoverImage(null), false);
  assert.equal(
    isCustomCoverImage('/src/assets/images/course_data_science_1795599364191.jpg'),
    false
  );
  assert.equal(
    isCustomCoverImage('/src/assets/images/course_world_history_1795599367208.jpg'),
    false
  );
  assert.equal(
    isCustomCoverImage('/src/assets/images/course_cognitive_psych_1795599365887.jpg'),
    false
  );
  assert.equal(
    isCustomCoverImage('/src/assets/images/course_microeconomics_1795599370256.jpg'),
    false
  );
  assert.equal(isCustomCoverImage('/api/courses/c-1/thumbnail?v=123'), true);
  assert.equal(isCustomCoverImage('https://cdn.example.edu/covers/german-a1.jpg'), true);
});

test('normalizeSemesterLabel prefers linked term and normalizes free-text variants', () => {
  const term: AcademicTerm = {
    id: 'term-1',
    name: 'Ganjil 2026/2027',
    academicYear: '2026/2027',
    semester: 'ganjil',
    startDate: '2026-09-01',
    endDate: '2026-12-20',
    teachingWeeks: 16,
  };
  assert.equal(normalizeSemesterLabel(term, 'Fall 2025'), 'Ganjil 2026/2027');
  assert.equal(normalizeSemesterLabel(null, 'Fall 2026'), 'Ganjil 2026/2027');
  assert.equal(normalizeSemesterLabel(null, 'Semester Ganjil 2026-2027'), 'Ganjil 2026/2027');
  assert.equal(normalizeSemesterLabel(null, 'Spring 2027'), 'Genap 2026/2027');
  assert.equal(normalizeSemesterLabel(null, 'genap 2026/2027'), 'Genap 2026/2027');
  assert.equal(normalizeSemesterLabel(null, ''), '');

  const termsMap = new Map([[term.id, term]]);
  assert.deepEqual(
    getCourseTermOption({ termId: 'term-1', semester: 'Fall 2026' }, termsMap),
    { key: 'term:term-1', label: 'Ganjil 2026/2027' }
  );
  assert.deepEqual(
    getCourseTermOption({ termId: null, semester: 'Fall 2026' }, termsMap),
    { key: 'sem:ganjil 2026/2027', label: 'Ganjil 2026/2027' }
  );
});

test('planProgress handles no dates, upcoming start countdown, and active week calculation', () => {
  const undated = [makePlanRow(1), makePlanRow(2), makePlanRow(3)];
  assert.deepEqual(planProgress(undated, '2026-09-10'), {
    kind: 'no_dates',
    currentWeek: 0,
    totalWeeks: 3,
    percent: 0,
    daysUntilStart: null,
  });

  const dated = [
    makePlanRow(1, '2026-09-07'),
    makePlanRow(2, '2026-09-14'),
    makePlanRow(3, '2026-09-21'),
    makePlanRow(4, '2026-09-28'),
  ];

  // Before first dated class
  assert.deepEqual(planProgress(dated, '2026-09-02'), {
    kind: 'upcoming',
    currentWeek: 0,
    totalWeeks: 4,
    percent: 0,
    daysUntilStart: 5,
  });

  // On week 2 exact date
  assert.deepEqual(planProgress(dated, '2026-09-14'), {
    kind: 'in_progress',
    currentWeek: 2,
    totalWeeks: 4,
    percent: 50,
    daysUntilStart: null,
  });

  // Between week 2 and week 3
  assert.deepEqual(planProgress(dated, '2026-09-18'), {
    kind: 'in_progress',
    currentWeek: 2,
    totalWeeks: 4,
    percent: 50,
    daysUntilStart: null,
  });

  // After final week
  assert.deepEqual(planProgress(dated, '2026-10-15'), {
    kind: 'in_progress',
    currentWeek: 4,
    totalWeeks: 4,
    percent: 100,
    daysUntilStart: null,
  });
});

test('nextClass finds earliest meeting on or after today and attaches meeting time/room', () => {
  const rows = [
    makePlanRow(1, '2026-09-07', 'Intro'),
    makePlanRow(2, '2026-09-14', 'Grammar'),
    makePlanRow(3, '2026-09-21', 'Listening'),
  ];
  const meeting = {
    daysOfWeek: [1],
    startTime: '09:00',
    endTime: '10:30',
    room: 'Hall 204',
  };

  // Same day counts as today's upcoming class
  const onClassDay = nextClass(rows, meeting, '2026-09-14');
  assert.ok(onClassDay);
  assert.equal(onClassDay.date, '2026-09-14');
  assert.equal(onClassDay.weekdayIso, 1); // Monday
  assert.equal(onClassDay.isToday, true);
  assert.equal(onClassDay.daysAway, 0);
  assert.equal(onClassDay.startTime, '09:00');
  assert.equal(onClassDay.endTime, '10:30');
  assert.equal(onClassDay.room, 'Hall 204');

  // Day after advances to week 3
  const nextWeek = nextClass(rows, { startTime: '', endTime: '', room: '' }, '2026-09-15');
  assert.ok(nextWeek);
  assert.equal(nextWeek.date, '2026-09-21');
  assert.equal(nextWeek.daysAway, 6);
  assert.equal(nextWeek.startTime, null);
  assert.equal(nextWeek.room, null);

  // After all plan dates -> null
  assert.equal(nextClass(rows, meeting, '2026-09-22'), null);
});

test('gradingSummary counts waiting submissions, draft grades, and unpublished scored columns', () => {
  const subs: Submission[] = [
    {
      id: 'sub-1',
      assignmentId: 'asg-1',
      courseId: 'c-1',
      studentId: 'stu-1',
      status: 'submitted',
      revisions: [],
      annotations: [],
      released: false,
    },
    {
      id: 'sub-2',
      assignmentId: 'asg-1',
      courseId: 'c-1',
      studentId: 'stu-2',
      status: 'graded',
      score: 88,
      revisions: [],
      annotations: [],
      released: false,
    },
  ];
  const cols: GradebookColumn[] = [
    {
      id: 'col-manual',
      courseId: 'c-1',
      sourceType: 'manual',
      sourceId: null,
      title: 'UTS',
      componentCode: null,
      maxPoints: 100,
      sortOrder: 10,
      published: false,
      locked: false,
      includeInTotal: true,
    },
  ];
  const entries: GradebookEntry[] = [
    {
      id: 'ent-1',
      courseId: 'c-1',
      columnId: 'col-manual',
      studentId: 'stu-1',
      score: 80,
      status: 'normal',
    },
  ];

  const summary = gradingSummary({
    courseId: 'c-1',
    submissions: subs,
    gradebookColumns: cols,
    gradebookEntries: entries,
  });
  assert.equal(summary.kind, 'waiting_to_grade');
  assert.equal(summary.waitingToGradeCount, 1);
  assert.equal(summary.draftUnreleasedCount, 1);
  assert.equal(summary.releasedSubmissionCount, 0);
  // Both col-manual (persisted unpublished with entry) + virtual asg-1 (draft sub)
  assert.equal(summary.unpublishedColumnsWithScoresCount, 2);
  assert.equal(summary.hasUnreleasedScores, true);

  // Nothing waiting when everything is graded & released and columns are published
  const clear = gradingSummary({
    courseId: 'c-1',
    submissions: [{ ...subs[1], released: true }],
    gradebookColumns: [{ ...cols[0], published: true }],
    gradebookEntries: entries,
  });
  assert.equal(clear.kind, 'all_clear');
  assert.equal(clear.waitingToGradeCount, 0);
  assert.equal(clear.hasUnreleasedScores, false);
});

test('attendanceSummary tracks past missing meetings both whole-course and per-class', () => {
  const plan = [
    makePlanRow(1, '2026-09-07'),
    makePlanRow(2, '2026-09-14'),
    makePlanRow(3, '2026-09-21'),
  ];

  // Whole-course mode (no classes)
  const sessionsNoClass: AttendanceSession[] = [
    { id: 'att-1', courseId: 'c-1', title: 'W1', date: '2026-09-07', records: {} },
  ];
  const noClassRes = attendanceSummary({
    courseId: 'c-1',
    planRows: plan,
    attendanceSessions: sessionsNoClass,
    today: '2026-09-20',
  });
  assert.equal(noClassRes.pastMeetingsCount, 2);
  assert.equal(noClassRes.recordedPastCount, 1);
  assert.deepEqual(noClassRes.missingPastDates, ['2026-09-14']);
  assert.equal(noClassRes.hasMissingPastAttendance, true);

  // Per-class mode: Class A has both past dates; Class B only has W1 (W2 missing for B)
  const sections = [
    { id: 'sec-a', name: 'A', sortOrder: 0 },
    { id: 'sec-b', name: 'B', sortOrder: 1 },
  ];
  const sessionsByClass: AttendanceSession[] = [
    { id: 'att-w1-all', courseId: 'c-1', title: 'W1', date: '2026-09-07', sectionId: null, records: {} },
    { id: 'att-w2-a', courseId: 'c-1', title: 'W2 A', date: '2026-09-14', sectionId: 'sec-a', records: {} },
  ];
  const perClassRes = attendanceSummary({
    courseId: 'c-1',
    planRows: plan,
    attendanceSessions: sessionsByClass,
    courseSections: sections,
    today: '2026-09-20',
  });
  assert.equal(perClassRes.hasClasses, true);
  assert.equal(perClassRes.hasMissingPastAttendance, true);
  assert.equal(perClassRes.perClass[0].recordedPastCount, 2);
  assert.equal(perClassRes.perClass[0].missingPastCount, 0);
  assert.equal(perClassRes.perClass[1].recordedPastCount, 1);
  assert.equal(perClassRes.perClass[1].missingPastCount, 1);
});

test('courseNeedsAttention flags any of the three attention rules', () => {
  const clear = courseNeedsAttention({
    grading: { waitingToGradeCount: 0, hasUnreleasedScores: false },
    attendance: { hasMissingPastAttendance: false },
  });
  assert.equal(clear.needsAttention, false);
  assert.deepEqual(clear.reasons, []);

  const flagged = courseNeedsAttention({
    grading: { waitingToGradeCount: 2, hasUnreleasedScores: true },
    attendance: { hasMissingPastAttendance: true },
  });
  assert.equal(flagged.needsAttention, true);
  assert.deepEqual(flagged.reasons, [
    'waiting_to_grade',
    'unreleased_grades',
    'missing_attendance',
  ]);
});

test('getCourseClassBreakdown summarizes per-class counts and falls back to total when no classes exist', () => {
  const withClasses = getCourseClassBreakdown({
    enrolledCount: 5,
    courseSections: [
      { id: 's-b', name: 'B', sortOrder: 2 },
      { id: 's-a', name: 'A', sortOrder: 1 },
    ],
    studentSections: {
      'u-1': { sectionId: 's-a', sectionName: 'A' },
      'u-2': { sectionId: 's-a', sectionName: 'A' },
      'u-3': { sectionId: 's-b', sectionName: 'B' },
    },
  });
  assert.equal(withClasses.hasClasses, true);
  assert.deepEqual(withClasses.classes, [
    { id: 's-a', name: 'A', count: 2 },
    { id: 's-b', name: 'B', count: 1 },
  ]);
  assert.equal(withClasses.unassignedCount, 2);

  const withoutClasses = getCourseClassBreakdown({ enrolledCount: 42 });
  assert.equal(withoutClasses.hasClasses, false);
  assert.equal(withoutClasses.totalStudents, 42);
});

test('isCoursePastBySchedule applies 14-day grace after term endDate or last plan date', () => {
  const term = { endDate: '2026-06-01' };
  assert.equal(isCoursePastBySchedule({ term, planRows: [], today: '2026-06-15' }), false);
  assert.equal(isCoursePastBySchedule({ term, planRows: [], today: '2026-06-16' }), true);

  const plan = [makePlanRow(1, '2026-05-01'), makePlanRow(2, '2026-05-10')];
  assert.equal(isCoursePastBySchedule({ term: null, planRows: plan, today: '2026-05-24' }), false);
  assert.equal(isCoursePastBySchedule({ term: null, planRows: plan, today: '2026-05-25' }), true);
  assert.equal(isCoursePastBySchedule({ term: null, planRows: [], today: '2026-09-01' }), false);
});

test('studentCardSummary strictly hides unreleased grades and unpublished attendance columns', () => {
  const course = {
    id: 'c-1',
    sections: [makePlanRow(1, '2026-09-07'), makePlanRow(2, '2026-09-14')],
    meeting: { daysOfWeek: [1], startTime: '08:00', endTime: '09:30', room: 'R.201' },
  };
  const assignments: Assignment[] = [
    {
      id: 'a-1',
      courseId: 'c-1',
      title: 'Essay 1',
      category: 'Essays',
      dueDate: '2026-09-10',
      dueTime: '23:59',
      points: 100,
      allowedAttempts: 1,
      publicToken: 'tok-1',
      published: true,
      brief: '',
      instructions: [],
      rubric: [],
      attachments: [],
    },
    {
      id: 'a-2',
      courseId: 'c-1',
      title: 'Quiz 2',
      category: 'Quizzes',
      dueDate: '2026-09-13',
      dueTime: '18:00',
      points: 50,
      allowedAttempts: 1,
      publicToken: 'tok-2',
      published: true,
      brief: '',
      instructions: [],
      rubric: [],
      attachments: [],
    },
  ];
  const unreleasedSub: Submission = {
    id: 'sub-1',
    assignmentId: 'a-1',
    courseId: 'c-1',
    studentId: 'stu-1',
    status: 'graded',
    score: 95, // MUST NOT leak when released === false
    released: false,
    revisions: [],
    annotations: [],
    revisionRequests: [
      {
        id: 'rev-1',
        requestedAt: '2026-09-09T10:00:00Z',
        note: 'Add citations',
        basedOnRevision: 1,
        status: 'open',
      },
    ],
  };
  const otherStudentSub: Submission = {
    id: 'sub-other',
    assignmentId: 'a-1',
    courseId: 'c-1',
    studentId: 'stu-2',
    status: 'graded',
    score: 100,
    released: true,
    releasedAt: '2026-09-09T12:00:00Z',
    revisions: [],
    annotations: [],
  };
  const attendance: AttendanceSession[] = [
    {
      id: 'att-1',
      courseId: 'c-1',
      title: 'W1',
      date: '2026-09-07',
      records: { 'stu-1': 'present', 'stu-2': 'absent' },
    },
  ];

  // Case 1: grade unreleased, attendance column unpublished
  const hidden = studentCardSummary({
    course,
    studentId: 'stu-1',
    assignments,
    submissions: [unreleasedSub, otherStudentSub],
    attendance,
    gradebookColumns: [
      { id: 'col-att', courseId: 'c-1', sourceType: 'attendance', published: false },
    ],
    announcements: [{ id: 'ann-1', courseId: 'c-1', unread: true }],
    notifications: [],
    enrolledClassName: null,
    today: '2026-09-09',
  });

  assert.equal(hidden.latestReleasedGrade, null);
  assert.equal(hidden.hasSubmittedAwaitingRelease, true);
  assert.equal(hidden.attendancePublished, false);
  assert.equal(hidden.attendancePct, null);
  assert.equal(hidden.openRevisionRequestsCount, 1);
  assert.equal(hidden.dueWithin7DaysCount, 1);
  assert.equal(hidden.nextOpenDeadline?.assignmentId, 'a-2');
  assert.equal(hidden.enrolledClassName, null);
  // 1 unread announcement + 1 open revision request
  assert.equal(hidden.newItemsCount, 2);

  // Case 2: grade released, attendance column published, unseen notification present
  const releasedSub: Submission = {
    ...unreleasedSub,
    released: true,
    releasedAt: '2026-09-09T15:00:00Z',
    revisionRequests: [],
  };
  const notif: GradeNotification = {
    id: 'grade_released:a-1',
    kind: 'grade_released',
    courseId: 'c-1',
    courseCode: 'JR241',
    courseTitle: 'Deutsch A1',
    targetId: 'a-1',
    title: 'Essay 1',
    releasedAt: '2026-09-09T15:00:00Z',
    seenAt: null,
    route: { view: 'assignment', courseId: 'c-1', assignmentId: 'a-1' },
  };
  const visible = studentCardSummary({
    course,
    studentId: 'stu-1',
    assignments,
    submissions: [releasedSub, otherStudentSub],
    attendance,
    gradebookColumns: [
      { id: 'col-att', courseId: 'c-1', sourceType: 'attendance', published: true },
    ],
    announcements: [],
    notifications: [notif],
    enrolledClassName: 'Class A',
    today: '2026-09-09',
  });

  assert.ok(visible.latestReleasedGrade);
  assert.equal(visible.latestReleasedGrade.score, 95);
  assert.equal(visible.latestReleasedGrade.maxPoints, 100);
  assert.equal(visible.attendancePublished, true);
  assert.equal(visible.attendancePct, 100);
  assert.equal(visible.enrolledClassName, 'Class A');
  assert.equal(visible.newItemsCount, 1);
});

test('studentCardSummary uses enrolledClassMeeting for nextClass and falls back to course meeting when empty', () => {
  const course = {
    id: 'c-cls',
    sections: [makePlanRow(1, '2026-09-14', 'Week 1')],
    meeting: {
      daysOfWeek: [1],
      startTime: '08:00',
      endTime: '09:40',
      room: 'Ruang Umum',
    },
  };

  const withOverride = studentCardSummary({
    course,
    studentId: 'stu-1',
    assignments: [],
    submissions: [],
    attendance: [],
    gradebookColumns: [],
    announcements: [],
    notifications: [],
    enrolledClassName: 'Kelas B',
    enrolledClassMeeting: {
      daysOfWeek: [4],
      startTime: '13:00',
      endTime: '16:30',
      room: 'Lab B',
    },
    today: '2026-09-10',
  });
  assert.equal(withOverride.nextClass?.startTime, '13:00');
  assert.equal(withOverride.nextClass?.endTime, '16:30');
  assert.equal(withOverride.nextClass?.room, 'Lab B');

  const withFallback = studentCardSummary({
    course,
    studentId: 'stu-1',
    assignments: [],
    submissions: [],
    attendance: [],
    gradebookColumns: [],
    announcements: [],
    notifications: [],
    enrolledClassName: 'Kelas B',
    enrolledClassMeeting: null,
    today: '2026-09-10',
  });
  assert.equal(withFallback.nextClass?.startTime, '08:00');
  assert.equal(withFallback.nextClass?.endTime, '09:40');
  assert.equal(withFallback.nextClass?.room, 'Ruang Umum');
});

