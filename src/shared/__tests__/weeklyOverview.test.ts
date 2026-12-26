import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePathDeepLink } from '../navigation';
import { isSameRoute, routeToPath } from '../navigationHistory';
import type {
  Assignment,
  AttendanceSession,
  CourseSection,
  Lesson,
  LiveClassSession,
  Submission,
} from '../../types/lms';
import {
  buildWeeklyOverviewModel,
  classifyWeekStatus,
  deriveWeekDateRange,
  detectExamWeekKind,
  filterItemsByClassScope,
  formatWeekDateRange,
  readSavedWeeklyClass,
  resolveInitialWeeklyClassSelection,
  resolveOverviewClassSections,
  resolveWeekMarker,
  writeSavedWeeklyClass,
  type WeeklyClassSection,
} from '../weeklyOverview';

function makeLesson(overrides: Partial<Lesson> & { id: string; week: number }): Lesson {
  return {
    courseId: 'c-1',
    topic: `Topic ${overrides.week}`,
    title: `Lesson ${overrides.id}`,
    type: 'reading',
    duration: '15 min',
    completed: false,
    summary: '',
    contentBlocks: [],
    attachments: [],
    studentsCompletedCount: 0,
    ...overrides,
  };
}

function makeAssignment(overrides: Partial<Assignment> & { id: string; dueDate: string }): Assignment {
  return {
    courseId: 'c-1',
    title: `Assignment ${overrides.id}`,
    category: 'Assignments',
    dueTime: '23:59',
    points: 100,
    allowedAttempts: 1,
    publicToken: `tok-${overrides.id}`,
    published: true,
    brief: '',
    instructions: [],
    rubric: [],
    attachments: [],
    ...overrides,
  };
}

function makeLiveSession(
  overrides: Partial<LiveClassSession> & { id: string; scheduledDate: string }
): LiveClassSession {
  return {
    courseId: 'c-1',
    title: `Live ${overrides.id}`,
    startTime: '09:00',
    joinWindowLabel: '',
    joinWindowOpen: false,
    status: 'scheduled',
    elements: [],
    versions: [],
    attempts: {},
    ...overrides,
  };
}

function makeAttendance(
  overrides: Partial<AttendanceSession> & { id: string; date: string }
): AttendanceSession {
  return {
    courseId: 'c-1',
    title: `Attendance ${overrides.id}`,
    records: {},
    ...overrides,
  };
}

function makeSubmission(
  overrides: Partial<Submission> & { id: string; assignmentId: string; studentId: string }
): Submission {
  return {
    courseId: 'c-1',
    status: 'submitted',
    revisions: [],
    annotations: [],
    released: false,
    ...overrides,
  };
}

describe('deriveWeekDateRange', () => {
  it('derives Monday-Sunday week range from course start date + week number', () => {
    // 2026-09-02 is Wednesday -> Week 1 Mon is 2026-08-31
    const w1 = deriveWeekDateRange({
      week: 1,
      courseStartDate: '2026-09-02',
      selection: 'all',
    });
    assert.deepEqual(w1, {
      startIso: '2026-08-31',
      endIso: '2026-09-06',
      source: 'course_start',
    });

    const w3 = deriveWeekDateRange({
      week: 3,
      courseStartDate: '2026-09-02',
      selection: 'all',
    });
    assert.deepEqual(w3, {
      startIso: '2026-09-14',
      endIso: '2026-09-20',
      source: 'course_start',
    });
  });

  it('falls back to earliest dated session/assignment in the week when no start date exists', () => {
    const range = deriveWeekDateRange({
      week: 2,
      courseStartDate: null,
      selection: 'all',
      scopedItemDates: ['2026-11-14', '2026-11-12'],
    });
    assert.deepEqual(range, {
      startIso: '2026-11-09',
      endIso: '2026-11-15',
      source: 'week_item',
    });
  });

  it('omits date range (returns null) when neither start date nor dated items exist', () => {
    const range = deriveWeekDateRange({
      week: 4,
      courseStartDate: undefined,
      selection: 'all',
      scopedItemDates: [],
    });
    assert.equal(range, null);
  });

  it('recomputes date range from a class own sessions in single-class view', () => {
    const range = deriveWeekDateRange({
      week: 3,
      courseStartDate: '2026-09-01', // Week 3 baseline is 2026-09-14..2026-09-20
      selection: 'sec-b',
      classOwnSessionDates: ['2026-09-22'], // Class B rescheduled to next week
      scopedItemDates: ['2026-09-18', '2026-09-22'],
    });
    assert.deepEqual(range, {
      startIso: '2026-09-21',
      endIso: '2026-09-27',
      source: 'class_session',
    });
  });
});

describe('formatWeekDateRange', () => {
  it('formats same-month, cross-month, cross-year, and null ranges', () => {
    assert.equal(
      formatWeekDateRange({ startIso: '2026-11-10', endIso: '2026-11-16' }, 'id'),
      '10–16 Nov'
    );
    assert.equal(
      formatWeekDateRange({ startIso: '2026-11-30', endIso: '2026-12-06' }, 'id'),
      '30 Nov–6 Des'
    );
    assert.equal(
      formatWeekDateRange({ startIso: '2026-11-30', endIso: '2026-12-06' }, 'en'),
      '30 Nov–6 Dec'
    );
    assert.equal(
      formatWeekDateRange({ startIso: '2026-12-28', endIso: '2027-01-03' }, 'id'),
      '28 Des 2026–3 Jan 2027'
    );
    assert.equal(formatWeekDateRange(null, 'id'), null);
  });
});

describe('detectExamWeekKind', () => {
  it('detects UTS and UAS from specialWeek and title keywords', () => {
    assert.equal(detectExamWeekKind('Pertemuan 8', 'uts'), 'uts');
    assert.equal(detectExamWeekKind('Pertemuan 16', 'uas'), 'uas');
    assert.equal(detectExamWeekKind('UTS - Ujian Tengah Semester'), 'uts');
    assert.equal(detectExamWeekKind('Midterm Evaluation'), 'uts');
    assert.equal(detectExamWeekKind('Ujian Akhir Semester (UAS)'), 'uas');
    assert.equal(detectExamWeekKind('Final Exam Week'), 'uas');
    assert.equal(detectExamWeekKind('Pertemuan Tatap Muka', 'normal', 'Pengantar Gramatika'), null);
  });
});

describe('resolveInitialWeeklyClassSelection & storage helpers', () => {
  const twoSections: WeeklyClassSection[] = [
    { id: 'sec-a', name: 'A' },
    { id: 'sec-b', name: 'B' },
  ];

  it('hides switch and locks students to their own class', () => {
    const res = resolveInitialWeeklyClassSelection({
      role: 'mahasiswa',
      sections: twoSections,
      studentSectionId: 'sec-b',
      urlSectionId: 'sec-a',
      storedSectionId: 'sec-a',
    });
    assert.deepEqual(res, { selection: 'sec-b', showSwitch: false, useDropdown: false });
  });

  it('hides switch and defaults lecturer with one class to that class', () => {
    const oneSection: WeeklyClassSection[] = [{ id: 'sec-a', name: 'A' }];
    const res = resolveInitialWeeklyClassSelection({
      role: 'dosen',
      sections: oneSection,
      urlSectionId: null,
      storedSectionId: null,
    });
    assert.deepEqual(res, { selection: 'sec-a', showSwitch: false, useDropdown: false });
  });

  it('uses pills for <= 5 classes and respects URL > localStorage > all precedence', () => {
    assert.deepEqual(
      resolveInitialWeeklyClassSelection({
        role: 'dosen',
        sections: twoSections,
        urlSectionId: 'sec-b',
        storedSectionId: 'sec-a',
      }),
      { selection: 'sec-b', showSwitch: true, useDropdown: false }
    );

    assert.deepEqual(
      resolveInitialWeeklyClassSelection({
        role: 'dosen',
        sections: twoSections,
        urlSectionId: 'invalid-id',
        storedSectionId: 'sec-a',
      }),
      { selection: 'sec-a', showSwitch: true, useDropdown: false }
    );

    assert.deepEqual(
      resolveInitialWeeklyClassSelection({
        role: 'dosen',
        sections: twoSections,
      }),
      { selection: 'all', showSwitch: true, useDropdown: false }
    );
  });

  it('collapses to dropdown when there are more than 5 classes', () => {
    const sixSections: WeeklyClassSection[] = ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => ({
      id: `sec-${n.toLowerCase()}`,
      name: n,
    }));
    const res = resolveInitialWeeklyClassSelection({
      role: 'dosen',
      sections: sixSections,
    });
    assert.equal(res.showSwitch, true);
    assert.equal(res.useDropdown, true);
    assert.equal(res.selection, 'all');
  });

  it('reads and writes localStorage safely even if storage throws', () => {
    const backing = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
      removeItem: (k: string) => {
        backing.delete(k);
      },
    };
    writeSavedWeeklyClass('c-1', 'sec-b', fakeStorage);
    assert.equal(readSavedWeeklyClass('c-1', fakeStorage), 'sec-b');

    const throwingStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    assert.doesNotThrow(() => writeSavedWeeklyClass('c-1', 'sec-b', throwingStorage));
    assert.equal(readSavedWeeklyClass('c-1', throwingStorage), null);
  });
});

describe('filterItemsByClassScope', () => {
  const items = [
    { id: '1', sectionId: 'sec-a' },
    { id: '2', sectionId: 'sec-b' },
    { id: '3', sectionId: null },
    { id: '4' },
  ];

  it('returns all items for "all" and includes course-wide items in single-class view', () => {
    assert.deepEqual(
      filterItemsByClassScope(items, 'all').map((i) => i.id),
      ['1', '2', '3', '4']
    );
    assert.deepEqual(
      filterItemsByClassScope(items, 'sec-a').map((i) => i.id),
      ['1', '3', '4']
    );
    assert.deepEqual(
      filterItemsByClassScope(items, 'sec-b').map((i) => i.id),
      ['2', '3', '4']
    );
  });
});

describe('classifyWeekStatus', () => {
  it('classifies dated weeks into past, current, and upcoming', () => {
    assert.equal(
      classifyWeekStatus({
        dateRange: { startIso: '2026-09-07', endIso: '2026-09-13', source: 'course_start' },
        todayIso: '2026-09-16',
        role: 'dosen',
      }),
      'past'
    );
    assert.equal(
      classifyWeekStatus({
        dateRange: { startIso: '2026-09-14', endIso: '2026-09-20', source: 'course_start' },
        todayIso: '2026-09-16',
        role: 'dosen',
      }),
      'current'
    );
    assert.equal(
      classifyWeekStatus({
        dateRange: { startIso: '2026-09-21', endIso: '2026-09-27', source: 'course_start' },
        todayIso: '2026-09-16',
        role: 'dosen',
      }),
      'upcoming'
    );
  });
});

describe('buildWeeklyOverviewModel', () => {
  const rpsSections: CourseSection[] = [
    {
      id: 'rps-1',
      week: 1,
      title: 'Pertemuan Tatap Muka',
      topic: 'Pengantar Bahasa Jerman',
      cpmkCodes: ['CPMK-1'],
      subCpmkCodes: ['Sub-CPMK 1.1'],
      learningActivity: 'Diskusi kelas',
      assessmentNote: '',
    },
    {
      id: 'rps-2',
      week: 2,
      title: 'Struktur Kalimat',
      topic: 'Kalimat sederhana',
      cpmkCodes: ['CPMK-1', 'CPMK-2'],
      learningActivity: 'Latihan terbimbing',
      assessmentNote: '',
    },
    {
      id: 'rps-3',
      week: 3,
      title: 'UTS - Evaluasi Tengah Semester',
      topic: 'Ujian tertulis',
      cpmkCodes: ['CPMK-2'],
      specialWeek: 'uts',
      learningActivity: '',
      assessmentNote: '',
    },
  ];

  const classSections: WeeklyClassSection[] = [
    {
      id: 'sec-a',
      name: 'A',
      studentCount: 2,
      meeting: { daysOfWeek: [4], startTime: '09:00', endTime: '10:40', room: 'R101' },
    },
    {
      id: 'sec-b',
      name: 'B',
      studentCount: 2,
      meeting: { daysOfWeek: [5], startTime: '13:00', endTime: '14:40', room: 'R102' },
    },
  ];

  const studentSectionById = new Map([
    ['stu-1', { sectionId: 'sec-a', sectionName: 'A' }],
    ['stu-2', { sectionId: 'sec-a', sectionName: 'A' }],
    ['stu-3', { sectionId: 'sec-b', sectionName: 'B' }],
    ['stu-4', { sectionId: 'sec-b', sectionName: 'B' }],
  ]);

  const lessons: Lesson[] = [
    makeLesson({ id: 'l-1', week: 1, completed: true, outcomeCodes: ['CPMK-1', 'LO-1'] }),
    makeLesson({ id: 'l-2', week: 2, completed: false, outcomeCodes: ['CPMK-2'] }),
  ];

  const liveSessions: LiveClassSession[] = [
    makeLiveSession({
      id: 'ls-1a',
      rpsWeek: 2,
      scheduledDate: '2026-09-17', // Thu
      startTime: '09:00',
      sectionId: 'sec-a',
    }),
    makeLiveSession({
      id: 'ls-1b',
      rpsWeek: 2,
      scheduledDate: '2026-09-18', // Fri
      startTime: '13:00',
      sectionId: 'sec-b',
    }),
  ];

  const attendanceSessions: AttendanceSession[] = [
    makeAttendance({
      id: 'att-1',
      date: '2026-09-10', // Week 1 Thu
      sectionId: 'sec-a',
    }),
  ];

  const assignments: Assignment[] = [
    makeAssignment({
      id: 'asg-quiz',
      title: 'Kuis Pra-Kelas',
      category: 'Quizzes',
      dueDate: '2026-09-15', // Week 2 Tue (before Thu meeting)
      dueTime: '23:59',
      sectionId: null, // course-wide
    }),
    makeAssignment({
      id: 'asg-a',
      title: 'Tugas Kelas A',
      category: 'Assignments',
      dueDate: '2026-09-19', // Week 2 Sat (after Thu meeting)
      dueTime: '23:59',
      sectionId: 'sec-a',
    }),
    makeAssignment({
      id: 'asg-b',
      title: 'Tugas Kelas B',
      category: 'Assignments',
      dueDate: '2026-09-20',
      dueTime: '23:59',
      sectionId: 'sec-b',
    }),
  ];

  const submissions: Submission[] = [
    makeSubmission({ id: 'sub-1', assignmentId: 'asg-a', studentId: 'stu-1', status: 'submitted' }),
    makeSubmission({ id: 'sub-2', assignmentId: 'asg-a', studentId: 'stu-2', status: 'graded' }),
    makeSubmission({ id: 'sub-3', assignmentId: 'asg-quiz', studentId: 'stu-1', status: 'graded' }),
    makeSubmission({ id: 'sub-4', assignmentId: 'asg-quiz', studentId: 'stu-3', status: 'submitted' }),
  ];

  it('builds Semua view with per-class summary lines, shared materi, counts, exam badges, and current week', () => {
    const model = buildWeeklyOverviewModel({
      role: 'dosen',
      sections: rpsSections,
      lessons,
      liveSessions,
      attendanceSessions,
      assignments,
      submissions,
      classSections,
      studentSectionById,
      courseStartDate: '2026-09-07', // Mon Week 1
      selection: 'all',
      todayIso: '2026-09-16', // Wed Week 2
      locale: 'id',
    });

    assert.equal(model.totalWeeks, 3);
    assert.equal(model.currentWeekNumber, 2);
    assert.equal(model.completedWeeks, 1); // Week 1 is past

    const [w1, w2, w3] = model.weeks;
    // Week 1: "Pertemuan Tatap Muka" title promoted topic to headline & kept meeting type
    assert.equal(w1.title, 'Pengantar Bahasa Jerman');
    assert.equal(w1.meetingTypeLabel, 'Pertemuan Tatap Muka');
    assert.equal(w1.status, 'past');
    assert.deepEqual(w1.outcomeCodes, ['CPMK-1', 'Sub-CPMK 1.1', 'LO-1']);

    // Week 2: current, 1 materi, 2 tugas (A & B), 1 kuis
    assert.equal(w2.status, 'current');
    assert.equal(w2.isCurrent, true);
    assert.equal(w2.materiCount, 1);
    assert.equal(w2.tugasCount, 2);
    assert.equal(w2.kuisCount, 1);

    // Per-class summary lines in Semua view
    assert.equal(w2.classLines.length, 2);
    assert.equal(w2.classLines[0].sectionName, 'A');
    assert.equal(w2.classLines[0].meetingScheduleLabel, 'Kam 09:00');
    assert.equal(w2.classLines[0].taskCount, 1);
    assert.equal(w2.classLines[0].quizCount, 1);
    // Class A has 2 tasks (asg-quiz + asg-a) * 2 students = 4 expected; submitted = 1 (quiz) + 2 (asg-a) = 3
    assert.equal(w2.classLines[0].submittedCount, 3);
    assert.equal(w2.classLines[0].totalStudents, 4);
    assert.equal(w2.classLines[0].needsGradingCount, 1);

    assert.equal(w2.classLines[1].sectionName, 'B');
    assert.equal(w2.classLines[1].meetingScheduleLabel, 'Jum 13:00');

    // Week 3: upcoming UTS badge
    assert.equal(w3.status, 'upcoming');
    assert.equal(w3.examKind, 'uts');
  });

  it('builds single-class view with class-scoped items + course-wide items + shared lessons in date order', () => {
    const model = buildWeeklyOverviewModel({
      role: 'dosen',
      sections: rpsSections,
      lessons,
      liveSessions,
      attendanceSessions,
      assignments,
      submissions,
      classSections,
      studentSectionById,
      courseStartDate: '2026-09-07',
      selection: 'sec-a',
      todayIso: '2026-09-16',
      locale: 'id',
    });

    const w2 = model.weeks[1];
    assert.equal(w2.classLines.length, 0);
    assert.equal(w2.materiCount, 1); // course-wide lesson always shown
    assert.equal(w2.tugasCount, 1); // only asg-a (asg-b excluded)
    assert.equal(w2.kuisCount, 1); // course-wide asg-quiz included
    assert.deepEqual(
      w2.liveSessions.map((s) => s.id),
      ['ls-1a']
    );

    // Mini agenda is date-ordered: Tue quiz -> Thu live session -> lesson -> Sat assignment
    assert.deepEqual(
      w2.agenda.map((item) => item.id),
      ['asg:asg-quiz', 'live:ls-1a', 'lesson:l-2', 'asg:asg-a']
    );

    const asgAItem = w2.agenda.find((i) => i.id === 'asg:asg-a');
    assert.ok(asgAItem && asgAItem.kind === 'assignment');
    assert.deepEqual(asgAItem.lecturerStats, {
      submittedCount: 2,
      totalStudents: 2,
      needsGradingCount: 1,
    });
  });

  it('does not leak another class dates in single-class view when no course start date exists', () => {
    const model = buildWeeklyOverviewModel({
      role: 'dosen',
      sections: [{ id: 's-1', week: 1, title: 'Week 1', topic: '', cpmkCodes: [], learningActivity: '', assessmentNote: '' }],
      lessons: [makeLesson({ id: 'l-1', week: 1 })],
      liveSessions: [
        makeLiveSession({ id: 'ls-a', rpsWeek: 1, scheduledDate: '2026-10-08', sectionId: 'sec-a' }),
      ],
      attendanceSessions: [],
      assignments: [],
      submissions: [],
      classSections,
      courseStartDate: null,
      selection: 'sec-b',
      todayIso: '2026-10-08',
    });

    assert.equal(model.weeks[0].dateRange, null);
  });

  it('tracks student completion counts and hides unpublished assignments for students', () => {
    const model = buildWeeklyOverviewModel({
      role: 'mahasiswa',
      sections: rpsSections,
      lessons,
      liveSessions,
      attendanceSessions,
      assignments: [
        ...assignments,
        makeAssignment({ id: 'asg-draft', dueDate: '2026-09-18', published: false, sectionId: null }),
      ],
      submissions,
      classSections,
      courseStartDate: '2026-09-07',
      selection: 'sec-a',
      todayIso: '2026-09-16',
    });

    assert.equal(model.completedWeeks, 1); // Week 1 lesson is completed
    const w2 = model.weeks[1];
    assert.equal(w2.assignments.some((a) => a.id === 'asg-draft'), false);
  });
});

describe('course ?class= URL param round-trip', () => {
  it('parses and serializes ?class= on course routes and detects sectionId changes', () => {
    const parsed = resolvePathDeepLink('/kelas/c-1/materi', '?class=sec-a', 'dosen');
    assert.ok(parsed);
    assert.equal(parsed.route.view, 'course');
    if (parsed.route.view === 'course') {
      assert.equal(parsed.route.courseId, 'c-1');
      assert.equal(parsed.route.tab, 'materi');
      assert.equal(parsed.route.sectionId, 'sec-a');
    }

    assert.equal(routeToPath(parsed.route), '/kelas/c-1/materi?class=sec-a');
    assert.equal(
      routeToPath({ view: 'course', courseId: 'c-1', tab: 'materi' }),
      '/kelas/c-1/materi'
    );
    assert.equal(
      isSameRoute(
        { view: 'course', courseId: 'c-1', tab: 'materi', sectionId: 'sec-a' },
        { view: 'course', courseId: 'c-1', tab: 'materi', sectionId: 'sec-b' }
      ),
      false
    );
    assert.equal(
      isSameRoute(
        { view: 'course', courseId: 'c-1', tab: 'materi', sectionId: 'sec-a' },
        { view: 'course', courseId: 'c-1', tab: 'materi', sectionId: 'sec-a' }
      ),
      true
    );
  });
});

describe("a student's own class time", () => {
  const courseMeeting = { daysOfWeek: [1, 3], startTime: '10:00', endTime: '11:20', room: 'R1' };
  const ownClass = {
    sectionId: 'sec-a',
    sectionName: 'A',
    meeting: { daysOfWeek: [2], startTime: '13:00', endTime: '15:30', room: 'R2' },
  };
  const weekLabel = (own: typeof ownClass | { sectionId: string; sectionName: string; meeting: null } | null) =>
    buildWeeklyOverviewModel({
      role: 'mahasiswa',
      sections: [{ id: 's1', week: 1, title: 'Start', topic: '' } as CourseSection],
      lessons: [],
      liveSessions: [],
      attendanceSessions: [],
      assignments: [],
      submissions: [],
      classSections: resolveOverviewClassSections({ role: 'mahasiswa', sections: [], ownClass: own }),
      courseMeeting,
      courseStartDate: '2026-09-07',
      selection: own?.sectionId ?? 'all',
      todayIso: '2026-09-08',
      locale: 'id',
    }).weeks[0].meetingDayTimeLabel;

  it('wins over the course default time', () => {
    assert.equal(weekLabel(ownClass), 'Sel 13:00');
  });

  it('falls back to the course time when the class has none, or the student has no class', () => {
    assert.equal(weekLabel({ ...ownClass, meeting: null }), 'Sen, Rab 10:00');
    assert.equal(weekLabel(null), 'Sen, Rab 10:00');
  });

  it('keeps the class list and its order for lecturers', () => {
    const sections: WeeklyClassSection[] = [
      { id: 'sec-b', name: 'B', sortOrder: 1 },
      { id: 'sec-a', name: 'A', sortOrder: 0 },
    ];
    assert.deepEqual(
      resolveOverviewClassSections({ role: 'dosen', sections, ownClass }).map((s) => s.id),
      ['sec-a', 'sec-b']
    );
  });
});

describe('resolveWeekMarker', () => {
  const week = (status: 'past' | 'current' | 'upcoming', materiCount: number, isStudentCompleted: boolean) => ({
    status,
    materiCount,
    isStudentCompleted,
  });

  it('shows a student done only when every material is done', () => {
    assert.equal(resolveWeekMarker(week('past', 2, true), 'mahasiswa'), 'done');
    assert.equal(resolveWeekMarker(week('past', 2, false), 'mahasiswa'), 'unfinished');
  });

  it('does not call an empty past week done or unfinished', () => {
    assert.equal(resolveWeekMarker(week('past', 0, true), 'mahasiswa'), 'past');
  });

  it('never marks a week done for lecturers, only passed', () => {
    assert.equal(resolveWeekMarker(week('past', 2, true), 'dosen'), 'past');
    assert.equal(resolveWeekMarker(week('current', 2, false), 'dosen'), 'current');
    assert.equal(resolveWeekMarker(week('upcoming', 2, false), 'mahasiswa'), 'upcoming');
  });
});

describe('week meetings in the overview', () => {
  const classes: WeeklyClassSection[] = [
    { id: 'sec-a', name: 'A', sortOrder: 0, meeting: { daysOfWeek: [2], startTime: '13:00', endTime: '15:30', room: 'R2' } },
    { id: 'sec-b', name: 'B', sortOrder: 1 },
  ];
  const meetingsFor = (selection: string) =>
    buildWeeklyOverviewModel({
      role: 'dosen',
      sections: [
        { id: 's1', week: 1, title: 'Start', topic: '' } as CourseSection,
        { id: 's2', week: 2, title: 'Ujian Tengah Semester', topic: '' } as CourseSection,
      ],
      lessons: [],
      liveSessions: [],
      attendanceSessions: [],
      assignments: [],
      submissions: [],
      classSections: classes,
      courseMeeting: { daysOfWeek: [1], startTime: '10:00', endTime: '11:20', room: 'R1' },
      courseStartDate: '2026-09-07',
      selection,
      todayIso: '2026-09-08',
    }).weeks.map((w) => w.meetings.map((m) => `${m.sectionName ?? '-'} ${m.dateIso} ${m.startTime} ${m.room}`));

  it('names each class when all are shown, with the course time for a class without its own', () => {
    assert.deepEqual(meetingsFor('all')[0], ['B 2026-09-07 10:00 R1', 'A 2026-09-08 13:00 R2']);
  });

  it('leaves the class name out when one class is selected', () => {
    assert.deepEqual(meetingsFor('sec-a')[0], ['- 2026-09-08 13:00 R2']);
  });

  it('does not assume the usual time in an exam week', () => {
    assert.deepEqual(meetingsFor('all')[1], []);
  });
});
