import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysIso,
  addMonthsIso,
  buildCalendarEvents,
  formatCourseNextClassLabel,
  formatCourseScheduleLabel,
  formatMinutesToHHMM,
  getMonthGridIso,
  getWeekDatesIso,
  isValidIsoDate,
  layoutOverlappingEvents,
  parseTimeToMinutes,
  startOfWeekIso,
  validateCourseMeetingInput,
  validateExamInput,
  validatePersonalEventInput,
  type CalendarDisplayEvent,
} from '../../src/shared/calendarLayout.ts';
import type {
  Assignment,
  Course,
  CourseExam,
  LiveClassSession,
  PersonalCalendarEvent,
} from '../../src/types/lms.ts';

test('ISO date helpers are timezone-safe and handle month boundaries cleanly', () => {
  assert.equal(isValidIsoDate('2026-11-25'), true);
  assert.equal(isValidIsoDate('2026-02-29'), false); // 2026 is not a leap year
  assert.equal(isValidIsoDate('2024-02-29'), true);
  assert.equal(isValidIsoDate('2026-13-01'), false);
  assert.equal(isValidIsoDate('not-a-date'), false);

  // 2026-11-25 is a Wednesday -> Monday is 2026-11-23
  assert.equal(startOfWeekIso('2026-11-25'), '2026-11-23');
  // 2026-11-29 is a Sunday -> Monday of that ISO week is still 2026-11-23
  assert.equal(startOfWeekIso('2026-11-29'), '2026-11-23');

  const week = getWeekDatesIso('2026-11-25');
  assert.equal(week.length, 7);
  assert.equal(week[0], '2026-11-23');
  assert.equal(week[6], '2026-11-29');

  assert.equal(addDaysIso('2026-11-30', 1), '2026-12-01');
  assert.equal(addMonthsIso('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonthsIso('2026-11-25', 2), '2027-01-25');

  const grid = getMonthGridIso('2026-11-25');
  assert.equal(grid.length, 42);
  // Nov 1, 2026 is Sunday -> Monday-first grid starts Oct 26, 2026
  assert.equal(grid[0], '2026-10-26');
  assert.equal(grid[41], '2026-12-06');
});

test('time parsing handles 24h, 12h AM/PM, and rejects malformed inputs', () => {
  assert.equal(parseTimeToMinutes('09:30'), 570);
  assert.equal(parseTimeToMinutes('23:59'), 1439);
  assert.equal(parseTimeToMinutes('0:00'), 0);
  assert.equal(parseTimeToMinutes('10:00 AM'), 600);
  assert.equal(parseTimeToMinutes('12:00 AM'), 0);
  assert.equal(parseTimeToMinutes('12:30 PM'), 750);
  assert.equal(parseTimeToMinutes('1:45 pm'), 825);

  assert.equal(parseTimeToMinutes('24:00'), null);
  assert.equal(parseTimeToMinutes('13:00 PM'), null);
  assert.equal(parseTimeToMinutes('09:60'), null);
  assert.equal(parseTimeToMinutes('noon'), null);

  assert.equal(formatMinutesToHHMM(605), '10:05');
});

test('shared validators enforce rules for personal events and exams', () => {
  const validPersonal = validatePersonalEventInput({
    title: '  Review Kasus Akkusativ  ',
    category: 'study',
    eventDate: '2026-11-26',
    startTime: '14:00',
    endTime: '15:30',
    allDay: false,
    location: 'Library 2F',
    notes: 'Focus on exercises 4-8',
  });
  assert.equal(validPersonal.ok, true);
  if (validPersonal.ok) {
    assert.equal(validPersonal.data.title, 'Review Kasus Akkusativ');
    assert.equal(validPersonal.data.startTime, '14:00');
    assert.equal(validPersonal.data.endTime, '15:30');
  }

  const badOrder = validatePersonalEventInput({
    title: 'Overlap check',
    eventDate: '2026-11-26',
    startTime: '15:00',
    endTime: '14:00',
    allDay: false,
  });
  assert.equal(badOrder.ok, false);

  const allDayOk = validatePersonalEventInput({
    title: 'Thesis reading day',
    category: 'reminder',
    eventDate: '2026-11-27',
    allDay: true,
    startTime: '',
    endTime: '',
  });
  assert.equal(allDayOk.ok, true);
  if (allDayOk.ok) {
    assert.equal(allDayOk.data.startTime, '00:00');
    assert.equal(allDayOk.data.endTime, '23:59');
  }

  const badCategory = validatePersonalEventInput({
    title: 'Invalid cat',
    category: 'vacation',
    eventDate: '2026-11-26',
  });
  assert.equal(badCategory.ok, false);

  const validExam = validateExamInput({
    title: 'Midterm Written',
    date: '2026-12-03',
    time: '09:30 AM',
    room: 'Hall A',
  });
  assert.equal(validExam.ok, true);
  if (validExam.ok) {
    assert.equal(validExam.data.time, '09:30');
  }

  const missingRoom = validateExamInput({
    title: 'Midterm',
    date: '2026-12-03',
    time: '09:00',
    room: '   ',
  });
  assert.equal(missingRoom.ok, false);
});

test('buildCalendarEvents projects recurring meetings and unifies all 5 event kinds', () => {
  const courses = [
    {
      id: 'c-1',
      code: 'GER-101',
      title: 'Deutsch A1',
      accentColor: '#3730A3',
      meeting: {
        daysOfWeek: [1, 3], // Mon, Wed
        startTime: '09:00',
        endTime: '10:30',
        room: 'R.201',
      },
    },
    {
      id: 'c-2',
      code: 'GER-202',
      title: 'Kulturkunde',
      accentColor: '#059669',
      meeting: {
        daysOfWeek: [2], // Tue
        startTime: '13:00',
        endTime: '14:30',
        room: 'R.305',
      },
    },
  ] as unknown as Course[];

  const liveSessions = [
    {
      id: 'ls-1',
      courseId: 'c-1',
      title: 'Live Speaking Lab',
      scheduledDate: '2026-11-25',
      startTime: '11:00',
      status: 'scheduled',
    },
  ] as unknown as LiveClassSession[];

  const assignments = [
    {
      id: 'asg-1',
      courseId: 'c-1',
      title: 'Essay Draft 1',
      dueDate: '2026-11-26',
      dueTime: '23:59',
      category: 'Essay',
      points: 100,
      brief: 'Submit PDF',
    },
  ] as unknown as Assignment[];

  const exams = [
    {
      id: 'ex-1',
      courseId: 'c-2',
      title: 'UTS Kulturkunde',
      date: '2026-11-27',
      time: '10:00',
      room: 'Auditorium',
    },
  ] as unknown as CourseExam[];

  const personalEvents: PersonalCalendarEvent[] = [
    {
      id: 'pe-1',
      ownerUserId: 'u-1',
      courseId: 'c-1',
      title: 'Flashcard drill',
      category: 'study',
      eventDate: '2026-11-25',
      startTime: '16:00',
      endTime: '17:00',
      allDay: false,
      location: 'Dorm',
      notes: '',
      completed: false,
      createdAt: '2026-11-25T00:00:00Z',
      updatedAt: '2026-11-25T00:00:00Z',
    },
  ];

  // Week of 2026-11-23 (Mon) .. 2026-11-29 (Sun)
  const all = buildCalendarEvents({
    courses,
    liveSessions,
    assignments,
    exams,
    personalEvents,
    rangeStartIso: '2026-11-23',
    rangeEndIso: '2026-11-29',
  });

  // c-1 Mon+Wed (2), c-2 Tue (1), live (1), assignment (1), exam (1), personal (1) => 7
  assert.equal(all.length, 7);
  const assignmentEv = all.find((e) => e.kind === 'assignment');
  assert.equal(assignmentEv?.allDay, true);
  assert.equal(assignmentEv?.date, '2026-11-26');

  // Course filter scopes all sources cleanly
  const onlyC1 = buildCalendarEvents({
    courses,
    liveSessions,
    assignments,
    exams,
    personalEvents,
    rangeStartIso: '2026-11-23',
    rangeEndIso: '2026-11-29',
    filterCourseId: 'c-1',
  });
  assert.equal(onlyC1.length, 5);
  assert.equal(onlyC1.every((e) => e.courseId === 'c-1'), true);
});

test('dated weekly-plan weeks show as read-only all-day meetings, never doubling a live class or recurring meeting', () => {
  const week = (id: string, n: number, date: string | undefined, title = '') => ({
    id, week: n, title, topic: `Topic ${n}`, cpmkCodes: [], learningActivity: '', assessmentNote: '', date,
  });
  const courses = [
    {
      id: 'p-1', code: 'JR241', title: 'Course One', accentColor: '#3730A3',
      meeting: { daysOfWeek: [], startTime: '', endTime: '', room: '' },
      sections: [
        week('w1', 1, '2026-11-30', 'Pertemuan 1'),
        week('w2', 2, '2026-12-01'),
        week('w3', 3, '2026-12-02'), // a live class exists the same day
        week('w4', 4, undefined), // no date: never shown
        week('w5', 5, 'not-a-date'),
        week('w6', 6, '2027-03-01'), // outside the range
      ],
    },
    {
      id: 'p-2', code: 'JR242', title: 'Course Two', accentColor: '#059669',
      meeting: { daysOfWeek: [1], startTime: '09:00', endTime: '10:00', room: 'R1' }, // Mondays
      sections: [week('v1', 1, '2026-11-30')], // same Monday as the recurring meeting
    },
  ] as unknown as Parameters<typeof buildCalendarEvents>[0]['courses'];
  const liveSessions = [
    {
      id: 'l1', courseId: 'p-1', title: 'Live', scheduledDate: '2026-12-02', startTime: '10:00',
      durationMinutes: 60, status: 'scheduled', elements: [], versions: [], attempts: {},
      joinWindowLabel: '', joinWindowOpen: false,
    },
  ] as unknown as Parameters<typeof buildCalendarEvents>[0]['liveSessions'];

  const events = buildCalendarEvents({
    courses, liveSessions, assignments: [], exams: [], personalEvents: [],
    rangeStartIso: '2026-11-30', rangeEndIso: '2026-12-06',
  });
  const plan = events.filter((e) => e.id.startsWith('plan:'));
  assert.deepEqual(plan.map((e) => e.id).sort(), ['plan:p-1:w1', 'plan:p-1:w2']);
  assert.equal(plan.every((e) => e.allDay && e.kind === 'class_meeting'), true);
  assert.equal(plan.find((e) => e.id === 'plan:p-1:w1')?.title, 'JR241 · Pertemuan 1');
  assert.equal(plan.find((e) => e.id === 'plan:p-1:w2')?.title, 'JR241 · Topic 2');
  // The Monday with a recurring meeting keeps only the timed meeting.
  assert.equal(events.filter((e) => e.courseId === 'p-2' && e.date === '2026-11-30').length, 1);
  // Course filter applies to plan weeks too.
  const only2 = buildCalendarEvents({
    courses, liveSessions, assignments: [], exams: [], personalEvents: [],
    rangeStartIso: '2026-11-30', rangeEndIso: '2026-12-06', filterCourseId: 'p-2',
  });
  assert.equal(only2.some((e) => e.id.startsWith('plan:p-1')), false);
});

test('layoutOverlappingEvents packs disjoint and overlapping clusters into side-by-side columns', () => {
  const mkEvent = (id: string, startMinutes: number, endMinutes: number): CalendarDisplayEvent => ({
    id,
    sourceId: id,
    kind: 'personal',
    courseId: null,
    title: id,
    date: '2026-11-25',
    startMinutes,
    endMinutes,
    startTimeLabel: formatMinutesToHHMM(startMinutes),
    endTimeLabel: formatMinutesToHHMM(endMinutes),
    allDay: false,
    accentColor: '#0D9488',
  });

  // Cluster A: 3 overlapping events (09:00-11:00, 09:30-10:30, 10:00-11:30)
  // Cluster B: 1 disjoint event (14:00-15:00)
  const positioned = layoutOverlappingEvents([
    mkEvent('a', 540, 660),
    mkEvent('b', 570, 630),
    mkEvent('c', 600, 690),
    mkEvent('d', 840, 900),
  ]);

  const byId = new Map(positioned.map((p) => [p.event.id, p]));
  assert.equal(byId.get('a')?.colCount, 3);
  assert.equal(byId.get('b')?.colCount, 3);
  assert.equal(byId.get('c')?.colCount, 3);
  assert.equal(new Set([byId.get('a')?.colIndex, byId.get('b')?.colIndex, byId.get('c')?.colIndex]).size, 3);

  // Disjoint afternoon event gets full column width
  assert.equal(byId.get('d')?.colCount, 1);
  assert.equal(byId.get('d')?.colIndex, 0);
});

test('buildCalendarEvents projects recurring meetings for canonical 24h, legacy AM/PM, Sunday=7, and skips empty meetings', () => {
  // Range: Mon 2026-11-23 .. Sun 2026-11-29
  const courses = [
    {
      id: 'c-canonical',
      code: 'CLS-101',
      title: 'Canonical 24h',
      accentColor: '#3730A3',
      meeting: {
        daysOfWeek: [1, 3, 7], // Mon, Wed, Sun (ISO 1..7)
        startTime: '09:00',
        endTime: '10:20',
        room: 'Ruang 204',
      },
    },
    {
      id: 'c-legacy',
      code: 'CLS-102',
      title: 'Legacy AM/PM',
      accentColor: '#059669',
      meeting: {
        daysOfWeek: [1, 3], // Mon, Wed
        startTime: '09:00 AM',
        endTime: '10:20 AM',
        room: 'Hall 101',
      },
    },
    {
      id: 'c-legacy-sun',
      code: 'CLS-103',
      title: 'Legacy JS Sunday',
      accentColor: '#D97706',
      meeting: {
        daysOfWeek: [0], // Legacy JS Sunday
        startTime: '1:30 PM',
        endTime: '3:00 PM',
        room: 'Online',
      },
    },
    {
      id: 'c-empty-arr',
      code: 'CLS-104',
      title: 'Empty Meeting Arrays',
      accentColor: '#6366F1',
      meeting: {
        daysOfWeek: [],
        startTime: '',
        endTime: '',
        room: '',
      },
    },
    {
      id: 'c-empty-obj',
      code: 'CLS-105',
      title: 'Empty Meeting Object',
      accentColor: '#6366F1',
      meeting: {},
    },
  ] as unknown as Course[];

  const events = buildCalendarEvents({
    courses,
    liveSessions: [],
    assignments: [],
    exams: [],
    personalEvents: [],
    rangeStartIso: '2026-11-23',
    rangeEndIso: '2026-11-29',
  });

  // Canonical 24h: Mon 2026-11-23, Wed 2026-11-25, Sun 2026-11-29
  const canonical = events.filter((e) => e.courseId === 'c-canonical');
  assert.deepEqual(
    canonical.map((e) => e.date),
    ['2026-11-23', '2026-11-25', '2026-11-29']
  );
  assert.equal(canonical[0].startMinutes, 540);
  assert.equal(canonical[0].endMinutes, 620);
  assert.equal(canonical[0].startTimeLabel, '09:00');
  assert.equal(canonical[0].endTimeLabel, '10:20');
  assert.equal(canonical[0].location, 'Ruang 204');

  // Legacy '09:00 AM' - '10:20 AM': Mon 2026-11-23, Wed 2026-11-25 with identical canonical minutes/labels
  const legacy = events.filter((e) => e.courseId === 'c-legacy');
  assert.deepEqual(
    legacy.map((e) => e.date),
    ['2026-11-23', '2026-11-25']
  );
  assert.equal(legacy[0].startMinutes, 540);
  assert.equal(legacy[0].endMinutes, 620);
  assert.equal(legacy[0].startTimeLabel, '09:00');
  assert.equal(legacy[0].endTimeLabel, '10:20');

  // Legacy JS Sunday (0) also lands on Sun 2026-11-29
  const legacySun = events.filter((e) => e.courseId === 'c-legacy-sun');
  assert.deepEqual(
    legacySun.map((e) => e.date),
    ['2026-11-29']
  );
  assert.equal(legacySun[0].startTimeLabel, '13:30');
  assert.equal(legacySun[0].endTimeLabel, '15:00');

  // Empty meetings produce zero events and do not crash
  assert.equal(events.filter((e) => e.courseId === 'c-empty-arr').length, 0);
  assert.equal(events.filter((e) => e.courseId === 'c-empty-obj').length, 0);
});

test('validateCourseMeetingInput and course schedule label formatters handle valid, legacy, and empty values', () => {
  const ok = validateCourseMeetingInput({
    daysOfWeek: [3, 1],
    startTime: '09:00 AM',
    endTime: '10:20 AM',
    room: '  Hall 101 ',
    credits: '4',
  });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.data.meeting, {
      daysOfWeek: [1, 3],
      startTime: '09:00',
      endTime: '10:20',
      room: 'Hall 101',
    });
    assert.equal(ok.data.creditsProvided, true);
    assert.equal(ok.data.credits, 4);
    assert.equal(formatCourseScheduleLabel(ok.data.meeting), 'Mon, Wed · 09:00-10:20');
    assert.equal(formatCourseNextClassLabel(ok.data.meeting.room), 'Next class · Hall 101');
  }

  assert.equal(formatCourseNextClassLabel('  '), 'Next class');
  assert.equal(formatCourseScheduleLabel({ daysOfWeek: [], startTime: '', endTime: '', room: '' }), '');
  assert.equal(formatCourseScheduleLabel(null), '');
  assert.equal(
    formatCourseScheduleLabel({ daysOfWeek: [1, 3], startTime: '09:00 AM', endTime: '10:20 AM', room: '' }),
    'Mon, Wed · 09:00-10:20'
  );
});

test('buildCalendarEvents projects per-class schedules for students and lecturers with course-level fallback', () => {
  // Week of Mon 2026-11-23 .. Sun 2026-11-29
  // Tue = 2026-11-24, Thu = 2026-11-26, Mon = 2026-11-23
  const courses = [
    {
      id: 'c-jr',
      code: 'JR242',
      title: 'Sprechen B1',
      accentColor: '#3730A3',
      meeting: {
        daysOfWeek: [1], // Course default: Mon
        startTime: '08:00',
        endTime: '09:40',
        room: 'Ruang Umum',
      },
    },
    {
      id: 'c-empty',
      code: 'JR249',
      title: 'Unscheduled Course',
      accentColor: '#059669',
      meeting: { daysOfWeek: [], startTime: '', endTime: '', room: '' },
    },
  ] as unknown as Course[];

  const meetingA = {
    daysOfWeek: [2], // Tue
    startTime: '13:00',
    endTime: '16:30',
    room: 'Ruang A',
  };
  const meetingB = {
    daysOfWeek: [4], // Thu
    startTime: '13:00',
    endTime: '16:30',
    room: 'Ruang B',
  };

  // 1. Student in Kelas A sees ONLY Kelas A's Tuesday meeting (not Kelas B Thursday, not Monday default)
  const stuAEvents = buildCalendarEvents({
    courses,
    liveSessions: [],
    assignments: [],
    exams: [],
    personalEvents: [],
    rangeStartIso: '2026-11-23',
    rangeEndIso: '2026-11-29',
    studentSectionByCourse: {
      'c-jr': { sectionId: 'sec-a', sectionName: 'Kelas A', meeting: meetingA },
    },
  });
  assert.equal(stuAEvents.length, 1);
  assert.equal(stuAEvents[0].date, '2026-11-24'); // Tue
  assert.equal(stuAEvents[0].startTimeLabel, '13:00');
  assert.equal(stuAEvents[0].endTimeLabel, '16:30');
  assert.equal(stuAEvents[0].location, 'Ruang A');
  assert.equal(stuAEvents[0].sectionId, 'sec-a');
  assert.equal(stuAEvents[0].sectionName, 'Kelas A');

  // 2. Student in Kelas B when Kelas B has no override (meeting: null) falls back to course default (Mon)
  const stuBFallback = buildCalendarEvents({
    courses,
    liveSessions: [],
    assignments: [],
    exams: [],
    personalEvents: [],
    rangeStartIso: '2026-11-23',
    rangeEndIso: '2026-11-29',
    studentSectionByCourse: {
      'c-jr': { sectionId: 'sec-b', sectionName: 'Kelas B', meeting: null },
    },
  });
  assert.equal(stuBFallback.length, 1);
  assert.equal(stuBFallback[0].date, '2026-11-23'); // Mon course default
  assert.equal(stuBFallback[0].startTimeLabel, '08:00');
  assert.equal(stuBFallback[0].location, 'Ruang Umum');

  // 3. Lecturer with both Kelas A and Kelas B overrides sees both with class names in titles,
  //    and does NOT also project the course-level default meeting.
  const lecturerEvents = buildCalendarEvents({
    courses,
    liveSessions: [],
    assignments: [],
    exams: [],
    personalEvents: [],
    rangeStartIso: '2026-11-23',
    rangeEndIso: '2026-11-29',
    courseSectionsByCourse: {
      'c-jr': [
        { id: 'sec-a', name: 'Kelas A', sortOrder: 0, meeting: meetingA },
        { id: 'sec-b', name: 'Kelas B', sortOrder: 1, meeting: meetingB },
      ],
      'c-empty': [{ id: 'sec-e', name: 'Kelas A', sortOrder: 0, meeting: null }],
    },
  });
  assert.equal(lecturerEvents.length, 2);
  const lecA = lecturerEvents.find((e) => e.sectionId === 'sec-a');
  const lecB = lecturerEvents.find((e) => e.sectionId === 'sec-b');
  assert.ok(lecA);
  assert.ok(lecB);
  assert.equal(lecA.date, '2026-11-24'); // Tue
  assert.equal(lecA.title, 'JR242 Kelas A · Sprechen B1');
  assert.equal(lecA.location, 'Ruang A');
  assert.equal(lecB.date, '2026-11-26'); // Thu
  assert.equal(lecB.title, 'JR242 Kelas B · Sprechen B1');
  assert.equal(lecB.location, 'Ruang B');

  // 4. Lecturer when NO class has an override falls back to the course-level meeting (without class suffix)
  const lecturerFallback = buildCalendarEvents({
    courses,
    liveSessions: [],
    assignments: [],
    exams: [],
    personalEvents: [],
    rangeStartIso: '2026-11-23',
    rangeEndIso: '2026-11-29',
    courseSectionsByCourse: {
      'c-jr': [
        { id: 'sec-a', name: 'Kelas A', sortOrder: 0, meeting: null },
        { id: 'sec-b', name: 'Kelas B', sortOrder: 1, meeting: null },
      ],
    },
  });
  assert.equal(lecturerFallback.length, 1);
  assert.equal(lecturerFallback[0].date, '2026-11-23'); // Mon course default
  assert.equal(lecturerFallback[0].title, 'JR242 · Sprechen B1');
  assert.equal(lecturerFallback[0].sectionId, undefined);
});


