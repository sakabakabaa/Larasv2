/**
 * Pure weekly schedule overview logic for CourseOverviewTab.
 * No React or server imports so the same derivation runs in the UI and unit tests.
 *
 * Week date derivation strategy:
 *   `CourseDetails` in `src/types/lms.ts` does not currently store a `startDate` field;
 *   courses instead link to an `AcademicTerm` (`course.termId` -> `term.startDate`).
 *   We therefore accept an optional `courseStartDate` (passing an explicit course start
 *   date if ever added to `courseDetails`, or the linked `AcademicTerm.startDate`):
 *   1. In single-class view (`selection !== 'all'`), if the selected class has its own
 *      dated live/attendance sessions in that week, the week's Mon-Sun date range is
 *      recomputed from the earliest of that class's own sessions (so rescheduled or
 *      class-specific weeks reflect that class's actual dates).
 *   2. Otherwise, if a valid `courseStartDate` is available, week `w` (1-based) spans
 *      the Monday-Sunday ISO week `[mondayOf(courseStartDate) + (w - 1) * 7, +6 days]`,
 *      matching `getTeachingWeekForDate` in `src/shared/academicSchedule.ts`.
 *   3. Otherwise, if any dated session or assignment (within the active class scope)
 *      belongs to that week, the range spans the Monday-Sunday ISO week of the earliest
 *      dated session/assignment in that week.
 *   4. If neither a start date nor any dated session/assignment exists for that week,
 *      `dateRange` is `null` (omitted in the UI — dates are never invented).
 */

import type {
  Assignment,
  AttendanceSession,
  ClassMeeting,
  CourseSection,
  Lesson,
  LiveClassSession,
  SpecialWeek,
  StudentSectionAssignment,
  Submission,
  UserRole,
} from '../types/lms';
import { buildWeekMeetings, type WeekMeeting, type WeekMeetingClass } from './weekMeetings';
import type { SectionSelection } from './penilaianSort';
import {
  addDaysIso,
  formatMinutesToHHMM,
  hasConfiguredMeeting,
  isValidIsoDate,
  normalizeMeetingDaysOfWeek,
  parseIsoDate,
  parseTimeToMinutes,
  startOfWeekIso,
} from './calendarLayout';
import { diffDaysIso, isoWeekday1To7 } from './academicSchedule';
import { getJakartaTodayIso } from './liveClassHelpers';

export type WeekStatus = 'past' | 'current' | 'upcoming';
export type ExamWeekKind = 'uts' | 'uas' | null;
export type WeekDateRangeSource = 'course_start' | 'class_session' | 'week_item';

export interface WeekDateRange {
  startIso: string;
  endIso: string;
  source: WeekDateRangeSource;
}

export interface WeeklyClassSection {
  id: string;
  name: string;
  sortOrder?: number;
  studentCount?: number;
  scheduleNote?: string | null;
  meeting?: ClassMeeting | null;
}

export interface WeeklyAssignmentStats {
  submittedCount: number;
  totalStudents: number;
  needsGradingCount: number;
}

export type WeeklyAgendaItem =
  | {
      kind: 'live_session';
      id: string;
      sortDate: string | null;
      sortMinutes: number;
      session: LiveClassSession;
      sectionName: string | null;
      meetingType: string;
    }
  | {
      kind: 'attendance';
      id: string;
      sortDate: string | null;
      sortMinutes: number;
      attendance: AttendanceSession;
      sectionName: string | null;
      meetingType: string;
    }
  | {
      kind: 'lesson';
      id: string;
      sortDate: string | null;
      sortMinutes: number;
      lesson: Lesson;
    }
  | {
      kind: 'assignment';
      id: string;
      sortDate: string | null;
      sortMinutes: number;
      assignment: Assignment;
      isQuiz: boolean;
      sectionName: string | null;
      lecturerStats?: WeeklyAssignmentStats;
    };

export interface ClassWeekSummaryLine {
  sectionId: string;
  sectionName: string;
  meetingScheduleLabel: string | null;
  taskCount: number;
  quizCount: number;
  submittedCount: number;
  totalStudents: number;
  needsGradingCount: number;
}

export interface WeeklyOverviewWeek {
  week: number;
  title: string;
  topic: string;
  meetingTypeLabel: string | null;
  meetingDayTimeLabel: string | null;
  section?: CourseSection;
  dateRange: WeekDateRange | null;
  status: WeekStatus;
  examKind: ExamWeekKind;
  isCurrent: boolean;
  isStudentCompleted: boolean;
  completedMateriCount: number;
  materiCount: number;
  tugasCount: number;
  kuisCount: number;
  hasTasks: boolean;
  lessons: Lesson[];
  liveSessions: LiveClassSession[];
  attendanceSessions: AttendanceSession[];
  assignments: Assignment[];
  agenda: WeeklyAgendaItem[];
  classLines: ClassWeekSummaryLine[];
  /** Dated class meetings of this week, in order. */
  meetings: WeekMeeting[];
  outcomeCodes: string[];
}

export interface WeeklyOverviewModel {
  weeks: WeeklyOverviewWeek[];
  totalWeeks: number;
  completedWeeks: number;
  currentWeekNumber: number | null;
  unlinkedLiveSessions: LiveClassSession[];
  unlinkedAssignments: Assignment[];
}

export const WEEKLY_CLASS_STORAGE_PREFIX = 'larasv2:course-weekly-class:';
export const MAX_PILL_CLASSES = 5;

const DAY_NAMES_ID: Readonly<Record<number, string>> = {
  1: 'Sen',
  2: 'Sel',
  3: 'Rab',
  4: 'Kam',
  5: 'Jum',
  6: 'Sab',
  7: 'Min',
};

const DAY_NAMES_EN: Readonly<Record<number, string>> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};

const MONTH_NAMES_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

const MONTH_NAMES_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MEETING_FORMAT_TITLE_RE =
  /^(pertemuan\s+tatap\s+muka|tatap\s+muka|kuliah\s+tatap\s+muka|kelas\s+daring|pertemuan\s+daring|sinkron|asinkron|praktikum|responsi|seminar|workshop|face[-\s]?to[-\s]?face|in[-\s]?person|online\s+session|live\s+session)$/i;

const UTS_RE = /\buts\b|ujian\s+tengah\s+semester|\bmidterm\b/i;
const UAS_RE = /\buas\b|ujian\s+akhir\s+semester|\bfinal\s+exam\b|\bfinals\b/i;

function hasText(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Safe localStorage read for a course's remembered class filter. */
export function readSavedWeeklyClass(
  courseId: string,
  storage?: Pick<Storage, 'getItem'> | null
): SectionSelection | null {
  if (!courseId) return null;
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return null;
  try {
    const raw = target.getItem(`${WEEKLY_CLASS_STORAGE_PREFIX}${courseId}`);
    return hasText(raw) ? (raw.trim() as SectionSelection) : null;
  } catch {
    return null;
  }
}

/** Safe localStorage write for a course's remembered class filter. */
export function writeSavedWeeklyClass(
  courseId: string,
  selection: SectionSelection,
  storage?: Pick<Storage, 'setItem' | 'removeItem'> | null
): void {
  if (!courseId) return;
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return;
  try {
    target.setItem(`${WEEKLY_CLASS_STORAGE_PREFIX}${courseId}`, selection);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * Determine initial class selection and switch visibility:
 * - Students: switch hidden, locked to their own class (`studentSectionId ?? 'all'`).
 * - Lecturer with 0 classes: switch hidden, selection `'all'`.
 * - Lecturer with 1 class: switch hidden, defaults to that single class.
 * - Lecturer with >1 classes: switch shown (pills if <= 5, dropdown if > 5);
 *   precedence is URL param > saved localStorage choice > `'all'`.
 */
export function resolveInitialWeeklyClassSelection(params: {
  role: UserRole;
  sections: ReadonlyArray<Pick<WeeklyClassSection, 'id'>>;
  studentSectionId?: string | null;
  urlSectionId?: string | null;
  storedSectionId?: string | null;
}): {
  selection: SectionSelection;
  showSwitch: boolean;
  useDropdown: boolean;
} {
  const { role, sections, studentSectionId, urlSectionId, storedSectionId } = params;

  if (role === 'mahasiswa') {
    return {
      selection: hasText(studentSectionId) ? studentSectionId.trim() : 'all',
      showSwitch: false,
      useDropdown: false,
    };
  }

  if (sections.length === 0) {
    return { selection: 'all', showSwitch: false, useDropdown: false };
  }

  if (sections.length === 1) {
    return { selection: sections[0].id, showSwitch: false, useDropdown: false };
  }

  const validIds = new Set(sections.map((s) => s.id));
  const isValidChoice = (candidate: string | null | undefined): candidate is SectionSelection =>
    candidate === 'all' || (hasText(candidate) && validIds.has(candidate.trim()));

  let selection: SectionSelection = 'all';
  if (isValidChoice(urlSectionId)) {
    selection = urlSectionId === 'all' ? 'all' : urlSectionId.trim();
  } else if (isValidChoice(storedSectionId)) {
    selection = storedSectionId === 'all' ? 'all' : storedSectionId.trim();
  }

  return {
    selection,
    showSwitch: true,
    useDropdown: sections.length > MAX_PILL_CLASSES,
  };
}

/** Detect UTS or UAS exam week from explicit specialWeek metadata or title/topic keywords. */
export function detectExamWeekKind(
  title: string | null | undefined,
  specialWeek?: SpecialWeek | null,
  topic?: string | null
): ExamWeekKind {
  if (specialWeek === 'uts') return 'uts';
  if (specialWeek === 'uas') return 'uas';
  const combined = `${title ?? ''} ${topic ?? ''}`.trim();
  if (!combined) return null;
  if (UTS_RE.test(combined)) return 'uts';
  if (UAS_RE.test(combined)) return 'uas';
  return null;
}

/**
 * Filter class-scoped items (live sessions, attendance sessions, assignments):
 * - `'all'` keeps every item.
 * - `'unassigned'` keeps only course-wide items (`sectionId` null/undefined/empty).
 * - A specific section id keeps that class's items PLUS course-wide items (`sectionId` null).
 */
export function filterItemsByClassScope<T extends { sectionId?: string | null }>(
  items: readonly T[],
  selection: SectionSelection
): T[] {
  if (selection === 'all') return [...items];
  if (selection === 'unassigned') {
    return items.filter((item) => !hasText(item.sectionId));
  }
  return items.filter((item) => !hasText(item.sectionId) || item.sectionId === selection);
}

function mondaySundayRangeOf(isoDate: string, source: WeekDateRangeSource): WeekDateRange {
  const startIso = startOfWeekIso(isoDate);
  const endIso = addDaysIso(startIso, 6);
  return { startIso, endIso, source };
}

function earliestValidIso(dates: readonly (string | null | undefined)[]): string | null {
  let earliest: string | null = null;
  for (const raw of dates) {
    if (!hasText(raw)) continue;
    const trimmed = raw.trim();
    if (!isValidIsoDate(trimmed)) continue;
    if (earliest === null || trimmed < earliest) {
      earliest = trimmed;
    }
  }
  return earliest;
}

/**
 * Derive the week's Mon-Sun date range without inventing dates.
 * See module header comment for the exact precedence rules.
 */
export function deriveWeekDateRange(params: {
  week: number;
  courseStartDate?: string | null;
  selection: SectionSelection;
  classOwnSessionDates?: readonly (string | null | undefined)[];
  scopedItemDates?: readonly (string | null | undefined)[];
}): WeekDateRange | null {
  const {
    week,
    courseStartDate,
    selection,
    classOwnSessionDates = [],
    scopedItemDates = [],
  } = params;

  // 1. In single-class view, if the class has its own dated sessions in this week,
  // recompute the range from that class's earliest own session.
  if (selection !== 'all' && selection !== 'unassigned') {
    const earliestOwn = earliestValidIso(classOwnSessionDates);
    if (earliestOwn) {
      return mondaySundayRangeOf(earliestOwn, 'class_session');
    }
  }

  // 2. Course/term start date + 1-based week number.
  if (hasText(courseStartDate) && isValidIsoDate(courseStartDate.trim())) {
    const week1Monday = startOfWeekIso(courseStartDate.trim());
    const startIso = addDaysIso(week1Monday, Math.max(0, week - 1) * 7);
    const endIso = addDaysIso(startIso, 6);
    return { startIso, endIso, source: 'course_start' };
  }

  // 3. Earliest dated session or assignment in this week (within active class scope).
  const earliestScoped = earliestValidIso(scopedItemDates);
  if (earliestScoped) {
    return mondaySundayRangeOf(earliestScoped, 'week_item');
  }

  // 4. Neither start date nor dated items exist -> omit range.
  return null;
}

/** Format a week date range compactly, e.g. "10-16 Nov" or "30 Nov-6 Des". */
export function formatWeekDateRange(
  range: Pick<WeekDateRange, 'startIso' | 'endIso'> | null,
  locale: 'id' | 'en' = 'id'
): string | null {
  if (!range || !isValidIsoDate(range.startIso) || !isValidIsoDate(range.endIso)) {
    return null;
  }
  const months = locale === 'en' ? MONTH_NAMES_EN : MONTH_NAMES_ID;
  const startDt = parseIsoDate(range.startIso);
  const endDt = parseIsoDate(range.endIso);

  const sy = startDt.getUTCFullYear();
  const sm = startDt.getUTCMonth();
  const sd = startDt.getUTCDate();

  const ey = endDt.getUTCFullYear();
  const em = endDt.getUTCMonth();
  const ed = endDt.getUTCDate();

  if (range.startIso === range.endIso) {
    return `${sd} ${months[sm]}`;
  }
  if (sy === ey && sm === em) {
    return `${sd}–${ed} ${months[sm]}`;
  }
  if (sy === ey) {
    return `${sd} ${months[sm]}–${ed} ${months[em]}`;
  }
  return `${sd} ${months[sm]} ${sy}–${ed} ${months[em]} ${ey}`;
}

export type WeekMarker = 'done' | 'unfinished' | 'current' | 'past' | 'upcoming';

/** Marker beside a week. A passed date alone never counts as done. */
export function resolveWeekMarker(
  week: Pick<WeeklyOverviewWeek, 'status' | 'materiCount' | 'isStudentCompleted'>,
  role: UserRole
): WeekMarker {
  if (role === 'mahasiswa' && week.materiCount > 0) {
    if (week.isStudentCompleted) return 'done';
    if (week.status === 'past') return 'unfinished';
  }
  return week.status;
}

/** Classes used by the overview. Students never receive the class list, only their own class. */
export function resolveOverviewClassSections(params: {
  role: UserRole;
  sections: readonly WeeklyClassSection[];
  ownClass?: StudentSectionAssignment | null;
}): WeeklyClassSection[] {
  const { role, sections, ownClass } = params;
  if (role === 'mahasiswa') {
    return ownClass
      ? [{ id: ownClass.sectionId, name: ownClass.sectionName, meeting: ownClass.meeting ?? null }]
      : [];
  }
  return [...sections].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
}

/** Classify a week as past, current, or upcoming relative to `todayIso`. */
export function classifyWeekStatus(params: {
  dateRange: WeekDateRange | null;
  todayIso: string;
  role: UserRole;
  hasCurrentLesson?: boolean;
  allLessonsCompleted?: boolean;
  anyDatedWeekIsCurrent?: boolean;
}): WeekStatus {
  const {
    dateRange,
    todayIso,
    role,
    hasCurrentLesson = false,
    allLessonsCompleted = false,
    anyDatedWeekIsCurrent = false,
  } = params;

  if (dateRange && isValidIsoDate(todayIso)) {
    if (todayIso >= dateRange.startIso && todayIso <= dateRange.endIso) {
      return 'current';
    }
    if (todayIso > dateRange.endIso) {
      return 'past';
    }
    return 'upcoming';
  }

  if (role === 'mahasiswa') {
    if (!anyDatedWeekIsCurrent && hasCurrentLesson) return 'current';
    if (allLessonsCompleted) return 'past';
  }
  return 'upcoming';
}

function formatDayAndTimeFromIso(
  dateIso: string,
  timeText: string | null | undefined,
  dayNames: Readonly<Record<number, string>>
): string | null {
  if (!isValidIsoDate(dateIso)) return null;
  const dow = isoWeekday1To7(dateIso);
  const dayLabel = dayNames[dow] ?? '';
  if (!dayLabel) return null;
  const parsedMin = hasText(timeText) ? parseTimeToMinutes(timeText) : null;
  if (parsedMin !== null) {
    return `${dayLabel} ${formatMinutesToHHMM(parsedMin)}`;
  }
  return dayLabel;
}

function formatDayAndTimeFromMeeting(
  meeting: Partial<ClassMeeting> | null | undefined,
  dayNames: Readonly<Record<number, string>>
): string | null {
  if (!hasConfiguredMeeting(meeting)) return null;
  const days = normalizeMeetingDaysOfWeek(meeting.daysOfWeek);
  if (days.length === 0) return null;
  const dayText = days.map((d) => dayNames[d] ?? '').filter(Boolean).join(', ');
  const startMin = hasText(meeting.startTime) ? parseTimeToMinutes(meeting.startTime) : null;
  if (startMin !== null) {
    return `${dayText} ${formatMinutesToHHMM(startMin)}`;
  }
  return dayText || null;
}

function parseWeekNumberFromTitle(title: string | null | undefined): number | null {
  if (!hasText(title)) return null;
  const match = /(?:pertemuan|minggu|week|pekan|sesi|\bm|\bp)\s*#?\s*(\d{1,2})\b/i.exec(title);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isInteger(num) && num >= 1 && num <= 24 ? num : null;
}

function resolveWeekHeadlineAndMeetingType(params: {
  section?: CourseSection;
  lessons: Lesson[];
  examKind: ExamWeekKind;
  locale: 'id' | 'en';
}): { title: string; topic: string; meetingTypeLabel: string | null } {
  const { section, lessons, examKind, locale } = params;
  const rawTitle = section?.title?.trim() ?? '';
  const rawTopic = section?.topic?.trim() ?? '';
  const fallbackLessonTitle = lessons[0]?.topic?.trim() || lessons[0]?.title?.trim() || '';

  let title = rawTitle || rawTopic || fallbackLessonTitle;
  let topic = rawTopic && rawTopic !== title ? rawTopic : '';
  let meetingTypeLabel: string | null = null;

  // Many Indonesian RPS plans store "Pertemuan Tatap Muka" as section.title and the actual topic in section.topic.
  if (rawTitle && MEETING_FORMAT_TITLE_RE.test(rawTitle)) {
    meetingTypeLabel = rawTitle;
    if (rawTopic) {
      title = rawTopic;
      topic = '';
    }
  } else if (hasText(section?.details?.synchronousMethod)) {
    meetingTypeLabel = section!.details!.synchronousMethod!.trim();
  } else if (examKind === 'uts') {
    meetingTypeLabel = locale === 'en' ? 'Midterm Exam' : 'Ujian Tengah Semester';
  } else if (examKind === 'uas') {
    meetingTypeLabel = locale === 'en' ? 'Final Exam' : 'Ujian Akhir Semester';
  }

  return { title, topic, meetingTypeLabel };
}

function findWeekForDate(params: {
  dateIso: string;
  baselineWindows: ReadonlyMap<number, { startIso: string; endIso: string }>;
  courseStartDate?: string | null;
  knownWeeks: ReadonlySet<number>;
}): number | null {
  const { dateIso, baselineWindows, courseStartDate, knownWeeks } = params;
  if (!isValidIsoDate(dateIso)) return null;

  for (const [week, win] of baselineWindows.entries()) {
    if (dateIso >= win.startIso && dateIso <= win.endIso) {
      return week;
    }
  }

  if (hasText(courseStartDate) && isValidIsoDate(courseStartDate.trim())) {
    const week1Monday = startOfWeekIso(courseStartDate.trim());
    const targetMonday = startOfWeekIso(dateIso);
    const weekNum = Math.floor(diffDaysIso(week1Monday, targetMonday) / 7) + 1;
    if (knownWeeks.has(weekNum)) {
      return weekNum;
    }
  }

  return null;
}

function isQuizAssignment(asg: Pick<Assignment, 'category'>): boolean {
  return asg.category === 'Quizzes';
}

function dedupeStrings(values: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    if (!hasText(v)) continue;
    const trimmed = v.trim();
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

export interface BuildWeeklyOverviewParams {
  role: UserRole;
  sections: CourseSection[];
  lessons: Lesson[];
  liveSessions: LiveClassSession[];
  attendanceSessions: AttendanceSession[];
  assignments: Assignment[];
  submissions: Submission[];
  classSections: readonly WeeklyClassSection[];
  /** Student -> sectionId map for lecturer submission counts per class. */
  studentSectionById?: ReadonlyMap<string, { sectionId: string | null; sectionName: string | null }>;
  /** Fallback total enrolled student count when section student counts are unavailable. */
  enrolledCount?: number;
  courseMeeting?: ClassMeeting | null;
  /** Optional course/term start date (YYYY-MM-DD). */
  courseStartDate?: string | null;
  selection: SectionSelection;
  todayIso?: string;
  locale?: 'id' | 'en';
}

/**
 * Build the complete, pure weekly schedule overview model for a course.
 */
export function buildWeeklyOverviewModel(params: BuildWeeklyOverviewParams): WeeklyOverviewModel {
  const {
    role,
    sections,
    lessons,
    liveSessions,
    attendanceSessions,
    assignments,
    submissions,
    classSections,
    studentSectionById,
    enrolledCount = 0,
    courseMeeting,
    courseStartDate,
    selection,
    todayIso = getJakartaTodayIso(),
    locale = 'id',
  } = params;

  const dayNames = locale === 'en' ? DAY_NAMES_EN : DAY_NAMES_ID;
  const defaultMeetingLabel = locale === 'en' ? 'Class meeting' : 'Pertemuan Tatap Muka';

  const sectionNameById = new Map<string, string>();
  const classSectionById = new Map<string, WeeklyClassSection>();
  for (const sec of classSections) {
    sectionNameById.set(sec.id, sec.name);
    classSectionById.set(sec.id, sec);
  }

  // Visible assignments: students see published only; lecturers see all.
  const visibleAssignments =
    role === 'mahasiswa' ? assignments.filter((a) => a.published) : [...assignments];

  // 1. Collect all week numbers from RPS sections, lessons, and rpsWeek-linked live sessions.
  const rpsByWeek = new Map<number, CourseSection>();
  for (const sec of sections) {
    if (!rpsByWeek.has(sec.week)) {
      rpsByWeek.set(sec.week, sec);
    }
  }

  const sortedLessons = [...lessons].sort((a, b) => a.week - b.week);
  const firstIncompleteLessonId = sortedLessons.find((l) => !l.completed)?.id ?? null;
  const lessonsByWeek = new Map<number, Lesson[]>();
  for (const lesson of sortedLessons) {
    const bucket = lessonsByWeek.get(lesson.week);
    if (bucket) bucket.push(lesson);
    else lessonsByWeek.set(lesson.week, [lesson]);
  }

  const weekNumberSet = new Set<number>([...rpsByWeek.keys(), ...lessonsByWeek.keys()]);
  for (const sess of liveSessions) {
    if (typeof sess.rpsWeek === 'number' && Number.isInteger(sess.rpsWeek) && sess.rpsWeek >= 1) {
      weekNumberSet.add(sess.rpsWeek);
    }
  }
  const weekNumbers = Array.from(weekNumberSet).sort((a, b) => a - b);
  const knownWeeks = new Set(weekNumbers);

  // 2. Build baseline week date windows (courseStartDate > rpsWeek live sessions > section.date)
  //    solely to assign undated-week items (assignments, attendance, unlinked live sessions) to weeks.
  const baselineWindows = new Map<number, { startIso: string; endIso: string }>();
  const liveDatesByRpsWeek = new Map<number, string[]>();
  for (const sess of liveSessions) {
    if (
      typeof sess.rpsWeek === 'number' &&
      knownWeeks.has(sess.rpsWeek) &&
      isValidIsoDate(sess.scheduledDate)
    ) {
      const arr = liveDatesByRpsWeek.get(sess.rpsWeek);
      if (arr) arr.push(sess.scheduledDate);
      else liveDatesByRpsWeek.set(sess.rpsWeek, [sess.scheduledDate]);
    }
  }

  for (const week of weekNumbers) {
    if (hasText(courseStartDate) && isValidIsoDate(courseStartDate.trim())) {
      const week1Monday = startOfWeekIso(courseStartDate.trim());
      const startIso = addDaysIso(week1Monday, Math.max(0, week - 1) * 7);
      baselineWindows.set(week, { startIso, endIso: addDaysIso(startIso, 6) });
      continue;
    }
    const rpsDate = rpsByWeek.get(week)?.date;
    const earliest = earliestValidIso([...(liveDatesByRpsWeek.get(week) ?? []), rpsDate]);
    if (earliest) {
      const startIso = startOfWeekIso(earliest);
      baselineWindows.set(week, { startIso, endIso: addDaysIso(startIso, 6) });
    }
  }

  // 3. Bucket live sessions, attendance sessions, and assignments by week (before class filtering,
  //    so `Semua` view can compute per-class summaries cleanly).
  const allLiveByWeek = new Map<number, LiveClassSession[]>();
  const allUnlinkedLive: LiveClassSession[] = [];
  for (const sess of liveSessions) {
    let targetWeek: number | null = null;
    if (typeof sess.rpsWeek === 'number' && knownWeeks.has(sess.rpsWeek)) {
      targetWeek = sess.rpsWeek;
    } else if (isValidIsoDate(sess.scheduledDate)) {
      targetWeek = findWeekForDate({
        dateIso: sess.scheduledDate,
        baselineWindows,
        courseStartDate,
        knownWeeks,
      });
    }
    if (targetWeek !== null) {
      const bucket = allLiveByWeek.get(targetWeek);
      if (bucket) bucket.push(sess);
      else allLiveByWeek.set(targetWeek, [sess]);
    } else {
      allUnlinkedLive.push(sess);
    }
  }

  const allAttendanceByWeek = new Map<number, AttendanceSession[]>();
  for (const att of attendanceSessions) {
    let targetWeek: number | null = findWeekForDate({
      dateIso: att.date,
      baselineWindows,
      courseStartDate,
      knownWeeks,
    });
    if (targetWeek === null) {
      const parsed = parseWeekNumberFromTitle(att.title);
      if (parsed !== null && knownWeeks.has(parsed)) {
        targetWeek = parsed;
      }
    }
    if (targetWeek !== null) {
      const bucket = allAttendanceByWeek.get(targetWeek);
      if (bucket) bucket.push(att);
      else allAttendanceByWeek.set(targetWeek, [att]);
    }
  }

  const allAssignmentsByWeek = new Map<number, Assignment[]>();
  const allUnlinkedAssignments: Assignment[] = [];
  for (const asg of visibleAssignments) {
    const targetWeek = findWeekForDate({
      dateIso: asg.dueDate,
      baselineWindows,
      courseStartDate,
      knownWeeks,
    });
    if (targetWeek !== null) {
      const bucket = allAssignmentsByWeek.get(targetWeek);
      if (bucket) bucket.push(asg);
      else allAssignmentsByWeek.set(targetWeek, [asg]);
    } else {
      allUnlinkedAssignments.push(asg);
    }
  }

  // Helper: count students & submissions per assignment + optional section scope
  const studentIdsBySection = new Map<string, Set<string>>();
  if (studentSectionById && studentSectionById.size > 0) {
    for (const [stuId, info] of studentSectionById.entries()) {
      if (!info.sectionId) continue;
      let set = studentIdsBySection.get(info.sectionId);
      if (!set) {
        set = new Set<string>();
        studentIdsBySection.set(info.sectionId, set);
      }
      set.add(stuId);
    }
  }

  const submissionsByAssignment = new Map<string, Submission[]>();
  for (const sub of submissions) {
    const arr = submissionsByAssignment.get(sub.assignmentId);
    if (arr) arr.push(sub);
    else submissionsByAssignment.set(sub.assignmentId, [sub]);
  }

  const totalStudentsForScope = (scopeSectionId: string | null | undefined): number => {
    if (hasText(scopeSectionId)) {
      const mapped = studentIdsBySection.get(scopeSectionId);
      if (mapped) return mapped.size;
      const sec = classSectionById.get(scopeSectionId);
      if (typeof sec?.studentCount === 'number') return sec.studentCount;
      return enrolledCount;
    }
    if (studentSectionById && studentSectionById.size > 0) {
      return studentSectionById.size;
    }
    if (classSections.length > 0) {
      const sum = classSections.reduce(
        (acc, sec) => acc + (typeof sec.studentCount === 'number' ? sec.studentCount : 0),
        0
      );
      if (sum > 0) return sum;
    }
    return enrolledCount;
  };

  const computeLecturerAssignmentStats = (
    asg: Assignment,
    activeScopeSectionId: string | null
  ): WeeklyAssignmentStats => {
    const effectiveSectionId = activeScopeSectionId ?? (hasText(asg.sectionId) ? asg.sectionId : null);
    const allowedStudents = effectiveSectionId ? studentIdsBySection.get(effectiveSectionId) : undefined;
    const asgSubs = submissionsByAssignment.get(asg.id) ?? [];
    const scopedSubs = allowedStudents
      ? asgSubs.filter((s) => allowedStudents.has(s.studentId))
      : asgSubs;

    let submittedCount = 0;
    let needsGradingCount = 0;
    for (const sub of scopedSubs) {
      if (sub.status === 'submitted' || sub.status === 'graded') {
        submittedCount += 1;
      }
      if (sub.status === 'submitted') {
        needsGradingCount += 1;
      }
    }

    return {
      submittedCount,
      totalStudents: totalStudentsForScope(effectiveSectionId),
      needsGradingCount,
    };
  };

  // 4. First pass: derive each week's date range under the active class selection.
  const derivedRanges = new Map<number, WeekDateRange | null>();
  let anyDatedWeekIsCurrent = false;

  for (const week of weekNumbers) {
    const weekLiveAll = allLiveByWeek.get(week) ?? [];
    const weekAttAll = allAttendanceByWeek.get(week) ?? [];
    const weekAsgAll = allAssignmentsByWeek.get(week) ?? [];

    const scopedLive = filterItemsByClassScope(weekLiveAll, selection);
    const scopedAtt = filterItemsByClassScope(weekAttAll, selection);
    const scopedAsg = filterItemsByClassScope(weekAsgAll, selection);

    const classOwnSessionDates =
      selection !== 'all' && selection !== 'unassigned'
        ? [
            ...weekLiveAll.filter((s) => s.sectionId === selection).map((s) => s.scheduledDate),
            ...weekAttAll.filter((a) => a.sectionId === selection).map((a) => a.date),
          ]
        : [];

    const scopedItemDates = [
      ...scopedLive.map((s) => s.scheduledDate),
      ...scopedAtt.map((a) => a.date),
      ...scopedAsg.map((a) => a.dueDate),
    ];

    const range = deriveWeekDateRange({
      week,
      courseStartDate,
      selection,
      classOwnSessionDates,
      scopedItemDates,
    });
    derivedRanges.set(week, range);
    if (range && isValidIsoDate(todayIso) && todayIso >= range.startIso && todayIso <= range.endIso) {
      anyDatedWeekIsCurrent = true;
    }
  }

  // 5. Second pass: assemble full week objects.
  const activeSingleSectionId =
    selection !== 'all' && selection !== 'unassigned' ? selection : null;
  const activeSectionMeta = activeSingleSectionId
    ? classSectionById.get(activeSingleSectionId) ?? null
    : classSections.length === 1
      ? classSections[0]
      : null;

  // Class names are only worth showing when several classes share the view.
  const meetingClasses: WeekMeetingClass[] =
    selection === 'all' && classSections.length > 1
      ? classSections.map((sec) => ({
          id: sec.id,
          name: sec.name,
          meeting: hasConfiguredMeeting(sec.meeting) ? sec.meeting : courseMeeting,
        }))
      : [
          {
            id: activeSectionMeta?.id ?? null,
            name: null,
            meeting: hasConfiguredMeeting(activeSectionMeta?.meeting) ? activeSectionMeta?.meeting : courseMeeting,
          },
        ];

  const builtWeeks: WeeklyOverviewWeek[] = weekNumbers.map((week) => {
    const rpsSection = rpsByWeek.get(week);
    const weekLessons = lessonsByWeek.get(week) ?? [];
    const weekLiveAll = allLiveByWeek.get(week) ?? [];
    const weekAttAll = allAttendanceByWeek.get(week) ?? [];
    const weekAsgAll = allAssignmentsByWeek.get(week) ?? [];

    const scopedLive = filterItemsByClassScope(weekLiveAll, selection);
    const scopedAtt = filterItemsByClassScope(weekAttAll, selection);
    const scopedAsg = filterItemsByClassScope(weekAsgAll, selection);

    const examKind = detectExamWeekKind(rpsSection?.title, rpsSection?.specialWeek, rpsSection?.topic);
    const { title, topic, meetingTypeLabel } = resolveWeekHeadlineAndMeetingType({
      section: rpsSection,
      lessons: weekLessons,
      examKind,
      locale,
    });

    const dateRange = derivedRanges.get(week) ?? null;
    const completedMateriCount = weekLessons.filter((l) => l.completed).length;
    const materiCount = weekLessons.length;
    const allLessonsCompleted = materiCount > 0 && completedMateriCount === materiCount;
    const hasCurrentLesson = Boolean(
      firstIncompleteLessonId && weekLessons.some((l) => l.id === firstIncompleteLessonId)
    );

    const status = classifyWeekStatus({
      dateRange,
      todayIso,
      role,
      hasCurrentLesson,
      allLessonsCompleted,
      anyDatedWeekIsCurrent,
    });
    const isCurrent = status === 'current';
    const isStudentCompleted = materiCount > 0 ? allLessonsCompleted : status === 'past';

    const kuisCount = scopedAsg.filter((a) => isQuizAssignment(a)).length;
    const tugasCount = scopedAsg.length - kuisCount;

    // Derive single-class (or default) meeting day/time label
    const sortedLive = [...scopedLive].sort(
      (a, b) =>
        a.scheduledDate.localeCompare(b.scheduledDate) ||
        (parseTimeToMinutes(a.startTime) ?? 0) - (parseTimeToMinutes(b.startTime) ?? 0)
    );
    const sortedAtt = [...scopedAtt].sort((a, b) => a.date.localeCompare(b.date));

    let meetingDayTimeLabel: string | null = null;
    if (sortedLive.length > 0) {
      meetingDayTimeLabel = formatDayAndTimeFromIso(
        sortedLive[0].scheduledDate,
        sortedLive[0].startTime,
        dayNames
      );
    } else if (sortedAtt.length > 0) {
      meetingDayTimeLabel = formatDayAndTimeFromIso(sortedAtt[0].date, null, dayNames);
    } else {
      const effectiveMeeting = hasConfiguredMeeting(activeSectionMeta?.meeting)
        ? activeSectionMeta?.meeting
        : hasConfiguredMeeting(courseMeeting)
          ? courseMeeting
          : null;
      meetingDayTimeLabel = formatDayAndTimeFromMeeting(effectiveMeeting, dayNames);
    }

    const effectiveMeetingType =
      meetingTypeLabel ??
      (sortedLive.length > 0 || sortedAtt.length > 0 || meetingDayTimeLabel
        ? defaultMeetingLabel
        : null);

    // Build date-ordered mini agenda
    const firstMeeting = sortedLive[0] ?? null;
    const firstMeetingDate =
      firstMeeting && isValidIsoDate(firstMeeting.scheduledDate)
        ? firstMeeting.scheduledDate
        : sortedAtt[0] && isValidIsoDate(sortedAtt[0].date)
          ? sortedAtt[0].date
          : rpsSection?.date && isValidIsoDate(rpsSection.date)
            ? rpsSection.date
            : dateRange?.startIso ?? null;
    const firstMeetingMinutes =
      firstMeeting ? (parseTimeToMinutes(firstMeeting.startTime) ?? 9 * 60) + 1 : 12 * 60;

    const agenda: WeeklyAgendaItem[] = [];

    for (const sess of sortedLive) {
      agenda.push({
        kind: 'live_session',
        id: `live:${sess.id}`,
        sortDate: isValidIsoDate(sess.scheduledDate) ? sess.scheduledDate : null,
        sortMinutes: parseTimeToMinutes(sess.startTime) ?? 9 * 60,
        session: sess,
        sectionName: hasText(sess.sectionId) ? sectionNameById.get(sess.sectionId) ?? null : null,
        meetingType: effectiveMeetingType ?? defaultMeetingLabel,
      });
    }

    // Avoid duplicating an attendance session on the exact same date & section as a live session
    const liveDateSectionKeys = new Set(
      sortedLive.map((s) => `${s.scheduledDate}::${s.sectionId ?? ''}`)
    );
    for (const att of sortedAtt) {
      if (liveDateSectionKeys.has(`${att.date}::${att.sectionId ?? ''}`)) continue;
      agenda.push({
        kind: 'attendance',
        id: `att:${att.id}`,
        sortDate: isValidIsoDate(att.date) ? att.date : null,
        sortMinutes: 9 * 60,
        attendance: att,
        sectionName: hasText(att.sectionId) ? sectionNameById.get(att.sectionId) ?? null : null,
        meetingType: effectiveMeetingType ?? defaultMeetingLabel,
      });
    }

    weekLessons.forEach((lesson, idx) => {
      agenda.push({
        kind: 'lesson',
        id: `lesson:${lesson.id}`,
        sortDate: firstMeetingDate,
        sortMinutes: firstMeetingMinutes + idx,
        lesson,
      });
    });

    for (const asg of scopedAsg) {
      agenda.push({
        kind: 'assignment',
        id: `asg:${asg.id}`,
        sortDate: isValidIsoDate(asg.dueDate) ? asg.dueDate : null,
        sortMinutes: parseTimeToMinutes(asg.dueTime) ?? 23 * 60 + 59,
        assignment: asg,
        isQuiz: isQuizAssignment(asg),
        sectionName: hasText(asg.sectionId) ? sectionNameById.get(asg.sectionId) ?? null : null,
        lecturerStats:
          role === 'dosen' ? computeLecturerAssignmentStats(asg, activeSingleSectionId) : undefined,
      });
    }

    const kindRank = (item: WeeklyAgendaItem): number => {
      switch (item.kind) {
        case 'live_session':
          return 0;
        case 'attendance':
          return 1;
        case 'lesson':
          return 2;
        case 'assignment':
          return 3;
      }
    };

    agenda.sort((a, b) => {
      if (a.sortDate !== b.sortDate) {
        if (a.sortDate === null) return 1;
        if (b.sortDate === null) return -1;
        return a.sortDate.localeCompare(b.sortDate);
      }
      if (a.sortMinutes !== b.sortMinutes) {
        return a.sortMinutes - b.sortMinutes;
      }
      return kindRank(a) - kindRank(b);
    });

    // Build per-class summary lines when in "Semua" view across multiple classes
    const classLines: ClassWeekSummaryLine[] = [];
    if (selection === 'all' && classSections.length > 1) {
      for (const sec of classSections) {
        const secLive = weekLiveAll
          .filter((s) => s.sectionId === sec.id)
          .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
        const secAtt = weekAttAll
          .filter((a) => a.sectionId === sec.id)
          .sort((a, b) => a.date.localeCompare(b.date));

        let secMeetingLabel: string | null = null;
        if (secLive.length > 0) {
          secMeetingLabel = formatDayAndTimeFromIso(
            secLive[0].scheduledDate,
            secLive[0].startTime,
            dayNames
          );
        } else if (secAtt.length > 0) {
          secMeetingLabel = formatDayAndTimeFromIso(secAtt[0].date, null, dayNames);
        } else {
          const fallbackMeeting = hasConfiguredMeeting(sec.meeting)
            ? sec.meeting
            : hasConfiguredMeeting(courseMeeting)
              ? courseMeeting
              : null;
          secMeetingLabel = formatDayAndTimeFromMeeting(fallbackMeeting, dayNames);
        }

        const secAsg = weekAsgAll.filter((a) => !hasText(a.sectionId) || a.sectionId === sec.id);
        const secQuizCount = secAsg.filter((a) => isQuizAssignment(a)).length;
        const secTaskCount = secAsg.length - secQuizCount;

        let submittedSum = 0;
        let totalExpected = 0;
        let needsGradingSum = 0;
        if (role === 'dosen' && secAsg.length > 0) {
          for (const asg of secAsg) {
            const st = computeLecturerAssignmentStats(asg, sec.id);
            submittedSum += st.submittedCount;
            totalExpected += st.totalStudents;
            needsGradingSum += st.needsGradingCount;
          }
        }

        classLines.push({
          sectionId: sec.id,
          sectionName: sec.name,
          meetingScheduleLabel: secMeetingLabel,
          taskCount: secTaskCount,
          quizCount: secQuizCount,
          submittedCount: submittedSum,
          totalStudents: totalExpected,
          needsGradingCount: needsGradingSum,
        });
      }
    }

    const meetings = buildWeekMeetings({
      week,
      dateRange,
      isExamWeek: examKind !== null,
      classes: meetingClasses,
      liveSessions: scopedLive,
      attendanceSessions: scopedAtt,
    });

    const outcomeCodes = dedupeStrings([
      ...(rpsSection?.cpmkCodes ?? []),
      ...(rpsSection?.subCpmkCodes ?? []),
      ...weekLessons.flatMap((l) => l.outcomeCodes ?? []),
    ]);

    return {
      week,
      title,
      topic,
      meetingTypeLabel: effectiveMeetingType,
      meetingDayTimeLabel,
      section: rpsSection,
      dateRange,
      status,
      examKind,
      isCurrent,
      isStudentCompleted,
      completedMateriCount,
      materiCount,
      tugasCount,
      kuisCount,
      hasTasks: tugasCount + kuisCount > 0,
      lessons: weekLessons,
      liveSessions: sortedLive,
      attendanceSessions: sortedAtt,
      assignments: scopedAsg,
      agenda,
      classLines,
      meetings,
      outcomeCodes,
    };
  });

  const currentWeekNumber = builtWeeks.find((w) => w.isCurrent)?.week ?? null;
  const completedWeeks =
    role === 'mahasiswa'
      ? builtWeeks.filter((w) => w.isStudentCompleted).length
      : builtWeeks.filter((w) => w.status === 'past').length;

  return {
    weeks: builtWeeks,
    totalWeeks: builtWeeks.length,
    completedWeeks,
    currentWeekNumber,
    unlinkedLiveSessions: filterItemsByClassScope(allUnlinkedLive, selection),
    unlinkedAssignments: filterItemsByClassScope(allUnlinkedAssignments, selection),
  };
}
