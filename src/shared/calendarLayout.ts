import type {
  AcademicCalendarEvent,
  Assignment,
  ClassMeeting,
  Course,
  CourseExam,
  LiveClassSession,
  PersonalCalendarEvent,
  PersonalEventCategory,
} from '../types/lms.ts';

export type CalendarEventKind =
  | 'class_meeting'
  | 'live_class'
  | 'assignment'
  | 'exam'
  | 'personal'
  | 'holiday'
  | 'academic';

export interface CalendarDisplayEvent {
  id: string;
  sourceId: string;
  kind: CalendarEventKind;
  courseId: string | null;
  courseCode?: string;
  courseTitle?: string;
  title: string;
  date: string; // YYYY-MM-DD
  startMinutes: number; // 0..1439
  endMinutes: number; // 1..1440
  startTimeLabel: string; // HH:MM
  endTimeLabel: string; // HH:MM
  allDay: boolean;
  location?: string;
  notes?: string;
  accentColor: string;
  status?: string;
  category?: string;
  completed?: boolean;
  points?: number;
  liveSession?: LiveClassSession;
  assignment?: Assignment;
  exam?: CourseExam;
  personalEvent?: PersonalCalendarEvent;
  academicEvent?: AcademicCalendarEvent;
  blocksTeaching?: boolean;
  isMultiDay?: boolean;
  daySpanIndex?: number;
  daySpanTotal?: number;
  sectionId?: string;
  sectionName?: string;
}

export interface PositionedCalendarEvent {
  event: CalendarDisplayEvent;
  colIndex: number;
  colCount: number;
}

export interface CalendarEventValidationInput {
  title?: unknown;
  category?: unknown;
  eventDate?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  allDay?: unknown;
  courseId?: unknown;
  location?: unknown;
  notes?: unknown;
  completed?: unknown;
}

export interface ValidatedPersonalEventInput {
  title: string;
  category: PersonalEventCategory;
  eventDate: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  courseId: string | null;
  location: string;
  notes: string;
  completed: boolean;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_24_RE = /^(\d{1,2}):(\d{2})$/;
const TIME_12_RE = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i;
const PERSONAL_CATEGORIES = new Set<PersonalEventCategory>(['study', 'reminder', 'meeting']);

export function isValidIsoDate(value: string): boolean {
  const m = ISO_DATE_RE.exec(value.trim());
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function parseIsoDate(iso: string): Date {
  const m = ISO_DATE_RE.exec(iso.trim());
  if (!m) {
    return new Date(Date.UTC(2026, 10, 25));
  }
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

export function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysIso(iso: string, deltaDays: number): string {
  const dt = parseIsoDate(iso);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatIsoDate(dt);
}

export function addMonthsIso(iso: string, deltaMonths: number): string {
  const dt = parseIsoDate(iso);
  const originalDay = dt.getUTCDate();
  dt.setUTCDate(1);
  dt.setUTCMonth(dt.getUTCMonth() + deltaMonths);
  const maxDay = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
  dt.setUTCDate(Math.min(originalDay, maxDay));
  return formatIsoDate(dt);
}

/** Returns JS day of week: 0 = Sun, 1 = Mon, ..., 6 = Sat */
export function getIsoDayOfWeek(iso: string): number {
  return parseIsoDate(iso).getUTCDay();
}

/** Returns Monday of the ISO week containing `iso`. */
export function startOfWeekIso(iso: string): string {
  const dow = getIsoDayOfWeek(iso); // 0 Sun .. 6 Sat
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addDaysIso(iso, diffToMonday);
}

export function getWeekDatesIso(anchorIso: string): string[] {
  const monday = startOfWeekIso(anchorIso);
  return Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
}

export function startOfMonthIso(iso: string): string {
  const dt = parseIsoDate(iso);
  return formatIsoDate(new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), 1)));
}

/** Returns a 42-day (6-week, Monday-first) matrix covering the month of `anchorIso`. */
export function getMonthGridIso(anchorIso: string): string[] {
  const first = startOfMonthIso(anchorIso);
  const gridStart = startOfWeekIso(first);
  return Array.from({ length: 42 }, (_, i) => addDaysIso(gridStart, i));
}

export function isSameMonthIso(a: string, b: string): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

export function isValidTime24(value: string): boolean {
  const m = TIME_24_RE.exec(value.trim());
  if (!m) return false;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h >= 0 && h <= 23 && min >= 0 && min <= 59;
}

/**
 * Parses either 24h ("09:30", "23:59") or 12h ("10:00 AM", "1:30 PM") strings
 * into minutes since midnight (0..1439). Returns null if invalid.
 */
export function parseTimeToMinutes(raw: string): number | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  const twelve = TIME_12_RE.exec(text);
  if (twelve) {
    let hour = Number(twelve[1]);
    const minute = Number(twelve[2]);
    if (hour < 1 || hour > 12 || minute < 0 || minute > 59) return null;
    const isPm = twelve[3].toUpperCase() === 'PM';
    hour = (hour % 12) + (isPm ? 12 : 0);
    return hour * 60 + minute;
  }
  const twentyFour = TIME_24_RE.exec(text);
  if (twentyFour) {
    const hour = Number(twentyFour[1]);
    const minute = Number(twentyFour[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return hour * 60 + minute;
  }
  return null;
}

export function formatMinutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function normalizeTimeToHHMM(raw: string, fallback = '09:00'): string {
  const parsed = parseTimeToMinutes(raw);
  if (parsed === null) return fallback;
  return formatMinutesToHHMM(parsed);
}

export function addMinutesToTime(rawTime: string, deltaMinutes: number): string {
  const base = parseTimeToMinutes(rawTime) ?? 9 * 60;
  return formatMinutesToHHMM(Math.min(23 * 60 + 59, Math.max(0, base + deltaMinutes)));
}

/**
 * Shared client + server validation for personal calendar events.
 */
export function validatePersonalEventInput(
  input: CalendarEventValidationInput
): { ok: true; data: ValidatedPersonalEventInput } | { ok: false; error: string } {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title || title.length > 160) {
    return { ok: false, error: 'Title must be between 1 and 160 characters.' };
  }

  const rawCategory =
    typeof input.category === 'string' && input.category.trim()
      ? input.category.trim()
      : 'study';
  if (!PERSONAL_CATEGORIES.has(rawCategory as PersonalEventCategory)) {
    return { ok: false, error: 'Category must be study, reminder, or meeting.' };
  }

  const eventDate = typeof input.eventDate === 'string' ? input.eventDate.trim() : '';
  if (!isValidIsoDate(eventDate)) {
    return { ok: false, error: 'Date must be a valid YYYY-MM-DD value.' };
  }

  const allDay = Boolean(input.allDay);
  const rawStart = typeof input.startTime === 'string' ? input.startTime.trim() : '09:00';
  const rawEnd = typeof input.endTime === 'string' ? input.endTime.trim() : '10:00';

  let startTime = '00:00';
  let endTime = '23:59';

  if (!allDay) {
    const startMin = parseTimeToMinutes(rawStart);
    const endMin = parseTimeToMinutes(rawEnd);
    if (startMin === null) {
      return { ok: false, error: 'Start time must be a valid HH:MM time.' };
    }
    if (endMin === null) {
      return { ok: false, error: 'End time must be a valid HH:MM time.' };
    }
    if (endMin <= startMin) {
      return { ok: false, error: 'End time must be after start time.' };
    }
    startTime = formatMinutesToHHMM(startMin);
    endTime = formatMinutesToHHMM(endMin);
  }

  const courseId =
    typeof input.courseId === 'string' && input.courseId.trim().length > 0
      ? input.courseId.trim()
      : null;

  const location = typeof input.location === 'string' ? input.location.trim() : '';
  if (location.length > 160) {
    return { ok: false, error: 'Location must be 160 characters or fewer.' };
  }

  const notes = typeof input.notes === 'string' ? input.notes.trim() : '';
  if (notes.length > 2000) {
    return { ok: false, error: 'Notes must be 2000 characters or fewer.' };
  }

  const completed = Boolean(input.completed);

  return {
    ok: true,
    data: {
      title,
      category: rawCategory as PersonalEventCategory,
      eventDate,
      startTime,
      endTime,
      allDay,
      courseId,
      location,
      notes,
      completed,
    },
  };
}

export function validateExamInput(input: {
  title: unknown;
  date: unknown;
  time: unknown;
  room: unknown;
}):
  | { ok: true; data: { title: string; date: string; time: string; room: string } }
  | { ok: false; error: string } {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title || title.length > 160) {
    return { ok: false, error: 'Exam title must be between 1 and 160 characters.' };
  }
  const date = typeof input.date === 'string' ? input.date.trim() : '';
  if (!isValidIsoDate(date)) {
    return { ok: false, error: 'Exam date must be a valid YYYY-MM-DD value.' };
  }
  const rawTime = typeof input.time === 'string' ? input.time.trim() : '';
  const parsedTime = parseTimeToMinutes(rawTime);
  if (parsedTime === null) {
    return { ok: false, error: 'Exam time must be a valid time (e.g. 09:00).' };
  }
  const room = typeof input.room === 'string' ? input.room.trim() : '';
  if (!room || room.length > 120) {
    return { ok: false, error: 'Room must be between 1 and 120 characters.' };
  }
  return {
    ok: true,
    data: {
      title,
      date,
      time: formatMinutesToHHMM(parsedTime),
      room,
    },
  };
}

export const COURSE_MEETING_ROOM_MAX = 80;
export const COURSE_CREDITS_MIN = 0;
export const COURSE_CREDITS_MAX = 24;

export const ISO_WEEKDAY_SHORT_EN: Readonly<Record<number, string>> = {
  1: 'Mon',
  2: 'Tue',
  3: 'Wed',
  4: 'Thu',
  5: 'Fri',
  6: 'Sat',
  7: 'Sun',
};

export interface CourseMeetingValidationInput {
  daysOfWeek?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  room?: unknown;
  credits?: unknown;
}

export interface ValidatedCourseMeetingInput {
  meeting: ClassMeeting;
  creditsProvided: boolean;
  credits: number | null;
}

/**
 * Normalizes a course's stored daysOfWeek array to sorted distinct ISO weekdays (1=Mon..7=Sun).
 * Tolerates legacy JS Sunday (0) by mapping it to 7 so existing data keeps working.
 */
export function normalizeMeetingDaysOfWeek(rawDays: unknown): number[] {
  if (!Array.isArray(rawDays)) return [];
  const unique = new Set<number>();
  for (const item of rawDays) {
    const n = Number(item);
    if (!Number.isInteger(n)) continue;
    if (n >= 1 && n <= 7) unique.add(n);
    else if (n === 0) unique.add(7);
  }
  return Array.from(unique).sort((a, b) => a - b);
}

/**
 * Shared client + server validation for course weekly class schedule and optional SKS credits.
 * Weekday convention: ISO 8601 (1 = Monday .. 7 = Sunday).
 * Stores canonical 24h HH:MM times while accepting both HH:MM and legacy 12h AM/PM inputs.
 */
export function validateCourseMeetingInput(
  input: CourseMeetingValidationInput
): { ok: true; data: ValidatedCourseMeetingInput } | { ok: false; error: string } {
  if (!Array.isArray(input.daysOfWeek) || input.daysOfWeek.length === 0) {
    return { ok: false, error: 'daysOfWeek must be a non-empty array of integers from 1 (Mon) to 7 (Sun).' };
  }
  const seenDays = new Set<number>();
  for (const rawDay of input.daysOfWeek) {
    if (typeof rawDay !== 'number' || !Number.isInteger(rawDay) || rawDay < 1 || rawDay > 7) {
      return { ok: false, error: 'Each day in daysOfWeek must be an integer from 1 (Mon) to 7 (Sun).' };
    }
    if (seenDays.has(rawDay)) {
      return { ok: false, error: 'daysOfWeek must not contain duplicate weekdays.' };
    }
    seenDays.add(rawDay);
  }
  const daysOfWeek = Array.from(seenDays).sort((a, b) => a - b);

  const rawStart = typeof input.startTime === 'string' ? input.startTime.trim() : '';
  const rawEnd = typeof input.endTime === 'string' ? input.endTime.trim() : '';
  const startMin = parseTimeToMinutes(rawStart);
  if (startMin === null) {
    return { ok: false, error: 'Start time must be a valid time (HH:MM).' };
  }
  const endMin = parseTimeToMinutes(rawEnd);
  if (endMin === null) {
    return { ok: false, error: 'End time must be a valid time (HH:MM).' };
  }
  if (endMin <= startMin) {
    return { ok: false, error: 'End time must be after start time.' };
  }

  let room = '';
  if (input.room !== undefined && input.room !== null) {
    if (typeof input.room !== 'string') {
      return { ok: false, error: 'Room must be a string.' };
    }
    room = input.room.trim();
    if (room.length > COURSE_MEETING_ROOM_MAX) {
      return { ok: false, error: `Room must be ${COURSE_MEETING_ROOM_MAX} characters or fewer.` };
    }
  }

  let creditsProvided = false;
  let credits: number | null = null;
  if ('credits' in input && input.credits !== undefined) {
    creditsProvided = true;
    const rawCredits = input.credits;
    if (rawCredits === null || (typeof rawCredits === 'string' && rawCredits.trim() === '')) {
      credits = null;
    } else if (typeof rawCredits === 'number') {
      if (!Number.isInteger(rawCredits) || rawCredits < COURSE_CREDITS_MIN || rawCredits > COURSE_CREDITS_MAX) {
        return {
          ok: false,
          error: `Credits (SKS) must be an integer between ${COURSE_CREDITS_MIN} and ${COURSE_CREDITS_MAX}.`,
        };
      }
      credits = rawCredits;
    } else if (typeof rawCredits === 'string') {
      const trimmed = rawCredits.trim();
      if (!/^\d+$/.test(trimmed)) {
        return {
          ok: false,
          error: `Credits (SKS) must be an integer between ${COURSE_CREDITS_MIN} and ${COURSE_CREDITS_MAX}.`,
        };
      }
      const parsed = Number(trimmed);
      if (!Number.isInteger(parsed) || parsed < COURSE_CREDITS_MIN || parsed > COURSE_CREDITS_MAX) {
        return {
          ok: false,
          error: `Credits (SKS) must be an integer between ${COURSE_CREDITS_MIN} and ${COURSE_CREDITS_MAX}.`,
        };
      }
      credits = parsed;
    } else {
      return {
        ok: false,
        error: `Credits (SKS) must be an integer between ${COURSE_CREDITS_MIN} and ${COURSE_CREDITS_MAX}.`,
      };
    }
  }

  return {
    ok: true,
    data: {
      meeting: {
        daysOfWeek,
        startTime: formatMinutesToHHMM(startMin),
        endTime: formatMinutesToHHMM(endMin),
        room,
      },
      creditsProvided,
      credits,
    },
  };
}

/**
 * Formats a ClassMeeting into a display schedule label such as "Mon, Wed · 09:00-10:20".
 * Handles both canonical 24h HH:MM and legacy 12h AM/PM time strings, and empty meetings.
 */
export function formatCourseScheduleLabel(
  meeting: Partial<ClassMeeting> | null | undefined,
  dayNames: Readonly<Record<number, string>> = ISO_WEEKDAY_SHORT_EN
): string {
  const days = normalizeMeetingDaysOfWeek(meeting?.daysOfWeek);
  if (days.length === 0) return '';
  const startMin = typeof meeting?.startTime === 'string' ? parseTimeToMinutes(meeting.startTime) : null;
  if (startMin === null) return '';
  const endMin = typeof meeting?.endTime === 'string' ? parseTimeToMinutes(meeting.endTime) : null;
  const dayText = days.map((d) => dayNames[d] ?? ISO_WEEKDAY_SHORT_EN[d]).join(', ');
  const startText = formatMinutesToHHMM(startMin);
  const timeText =
    endMin !== null && endMin > startMin ? `${startText}-${formatMinutesToHHMM(endMin)}` : startText;
  return `${dayText} · ${timeText}`;
}

export function hasConfiguredMeeting(meeting: Partial<ClassMeeting> | null | undefined): meeting is ClassMeeting {
  return normalizeMeetingDaysOfWeek(meeting?.daysOfWeek).length > 0;
}

/**
 * Formats a ClassMeeting compactly without an inner middle-dot, e.g. "Tue 13:00-16:30".
 * Suitable for listing multiple classes separated by " · ".
 */
export function formatCompactScheduleLabel(
  meeting: Partial<ClassMeeting> | null | undefined,
  dayNames: Readonly<Record<number, string>> = ISO_WEEKDAY_SHORT_EN
): string {
  const days = normalizeMeetingDaysOfWeek(meeting?.daysOfWeek);
  if (days.length === 0) return '';
  const startMin = typeof meeting?.startTime === 'string' ? parseTimeToMinutes(meeting.startTime) : null;
  if (startMin === null) return '';
  const endMin = typeof meeting?.endTime === 'string' ? parseTimeToMinutes(meeting.endTime) : null;
  const dayText = days.map((d) => dayNames[d] ?? ISO_WEEKDAY_SHORT_EN[d]).join(', ');
  const startText = formatMinutesToHHMM(startMin);
  const timeText =
    endMin !== null && endMin > startMin ? `${startText}-${formatMinutesToHHMM(endMin)}` : startText;
  return `${dayText} ${timeText}`;
}

export function formatCourseNextClassLabel(room: string | null | undefined): string {
  const trimmed = typeof room === 'string' ? room.trim() : '';
  return trimmed ? `Next class · ${trimmed}` : 'Next class';
}

export interface CalendarCourseSection {
  id: string;
  name: string;
  sortOrder?: number;
  meeting?: ClassMeeting | null;
}

export interface CalendarStudentSection {
  sectionId: string;
  sectionName: string;
  meeting?: ClassMeeting | null;
}

export interface BuildCalendarEventsParams {
  courses: Course[];
  liveSessions: LiveClassSession[];
  assignments: Assignment[];
  exams: CourseExam[];
  personalEvents: PersonalCalendarEvent[];
  academicEvents?: AcademicCalendarEvent[];
  rangeStartIso: string;
  rangeEndIso: string;
  filterCourseId?: string;
  /** Lecturer view: class sections per courseId (from workspace `courseSections`). */
  courseSectionsByCourse?: Record<string, ReadonlyArray<CalendarCourseSection>>;
  /** Student view: the logged-in student's own class per courseId (from workspace `studentSections`). */
  studentSectionByCourse?: Record<string, CalendarStudentSection | null | undefined>;
}

const PERSONAL_ACCENT: Record<PersonalEventCategory, string> = {
  study: '#0D9488',
  reminder: '#D97706',
  meeting: '#6366F1',
};

/**
 * Unifies recurring weekly course lectures, scheduled live classes, assignment
 * deadlines, course exams, and personal blocks into a sorted list of display events
 * within [rangeStartIso, rangeEndIso].
 */
export function buildCalendarEvents(params: BuildCalendarEventsParams): CalendarDisplayEvent[] {
  const {
    courses,
    liveSessions,
    assignments,
    exams,
    personalEvents,
    academicEvents = [],
    rangeStartIso,
    rangeEndIso,
    filterCourseId,
    courseSectionsByCourse,
    studentSectionByCourse,
  } = params;

  const courseById = new Map<string, Course>();
  for (const c of courses) {
    courseById.set(c.id, c);
  }

  const events: CalendarDisplayEvent[] = [];

  // 1. Recurring course meetings projected across [rangeStartIso, rangeEndIso]
  const startDt = parseIsoDate(rangeStartIso);
  const endDt = parseIsoDate(rangeEndIso);
  const totalDays = Math.min(
    180,
    Math.max(0, Math.round((endDt.getTime() - startDt.getTime()) / 86_400_000))
  );

  const projectMeeting = (
    course: Course,
    meeting: Partial<ClassMeeting> | null | undefined,
    section?: { id: string; name: string; suffixTitle: boolean }
  ) => {
    const days = normalizeMeetingDaysOfWeek(meeting?.daysOfWeek);
    if (days.length === 0) return;
    const startRaw = typeof meeting?.startTime === 'string' ? meeting.startTime : '';
    const endRaw = typeof meeting?.endTime === 'string' ? meeting.endTime : '';
    const startMin = parseTimeToMinutes(startRaw) ?? 9 * 60;
    const parsedEnd = parseTimeToMinutes(endRaw);
    const endMin =
      parsedEnd !== null && parsedEnd > startMin ? parsedEnd : Math.min(23 * 60 + 59, startMin + 80);
    const room = typeof meeting?.room === 'string' ? meeting.room : '';
    const title = section?.suffixTitle
      ? `${course.code} ${section.name} · ${course.title}`
      : `${course.code} · ${course.title}`;

    for (let offset = 0; offset <= totalDays; offset++) {
      const dateIso = addDaysIso(rangeStartIso, offset);
      const jsDow = getIsoDayOfWeek(dateIso); // 0 Sun .. 6 Sat
      const isoDow = jsDow === 0 ? 7 : jsDow; // 1 Mon .. 7 Sun
      if (!days.includes(isoDow)) continue;
      events.push({
        id: section?.suffixTitle
          ? `meeting:${course.id}:${section.id}:${dateIso}`
          : `meeting:${course.id}:${dateIso}`,
        sourceId: course.id,
        kind: 'class_meeting',
        courseId: course.id,
        courseCode: course.code,
        courseTitle: course.title,
        title,
        date: dateIso,
        startMinutes: startMin,
        endMinutes: endMin,
        startTimeLabel: formatMinutesToHHMM(startMin),
        endTimeLabel: formatMinutesToHHMM(endMin),
        allDay: false,
        location: room,
        accentColor: course.accentColor || '#3730A3',
        ...(section ? { sectionId: section.id, sectionName: section.name } : {}),
      });
    }
  };

  for (const course of courses) {
    if (filterCourseId && course.id !== filterCourseId) continue;

    if (studentSectionByCourse !== undefined) {
      // Student view: use their own class meeting when set, otherwise fall back to course meeting.
      const ownSection = studentSectionByCourse[course.id];
      if (ownSection && hasConfiguredMeeting(ownSection.meeting)) {
        projectMeeting(course, ownSection.meeting, {
          id: ownSection.sectionId,
          name: ownSection.sectionName,
          suffixTitle: false,
        });
      } else {
        projectMeeting(course, course.meeting);
      }
      continue;
    }

    if (courseSectionsByCourse !== undefined) {
      // Lecturer view: project each class with its own schedule; fall back to course meeting only when none override.
      const sectionsWithMeeting = (courseSectionsByCourse[course.id] ?? []).filter((s) =>
        hasConfiguredMeeting(s.meeting)
      );
      if (sectionsWithMeeting.length > 0) {
        for (const sec of sectionsWithMeeting) {
          projectMeeting(course, sec.meeting, {
            id: sec.id,
            name: sec.name,
            suffixTitle: true,
          });
        }
        continue;
      }
    }

    projectMeeting(course, course.meeting);
  }

  // 1b. Dated weekly-plan (RPS) meetings, shown as read-only all-day markers. They are skipped
  // on days that already have a recurring meeting or a live class for the same course, so a
  // planned week never doubles an actual session.
  const occupied = new Set<string>();
  for (const ev of events) if (ev.courseId) occupied.add(`${ev.courseId}:${ev.date}`);
  for (const session of liveSessions) occupied.add(`${session.courseId}:${session.scheduledDate}`);
  for (const course of courses) {
    if (filterCourseId && course.id !== filterCourseId) continue;
    for (const week of course.sections ?? []) {
      const dateIso = week.date;
      if (!dateIso || !isValidIsoDate(dateIso)) continue;
      if (dateIso < rangeStartIso || dateIso > rangeEndIso) continue;
      if (occupied.has(`${course.id}:${dateIso}`)) continue;
      occupied.add(`${course.id}:${dateIso}`);
      const label = (week.title || week.topic || '').trim();
      events.push({
        id: `plan:${course.id}:${week.id}`,
        sourceId: course.id,
        kind: 'class_meeting',
        courseId: course.id,
        courseCode: course.code,
        courseTitle: course.title,
        title: label ? `${course.code} · ${label}` : `${course.code} · ${course.title}`,
        date: dateIso,
        startMinutes: 0,
        endMinutes: 23 * 60 + 59,
        startTimeLabel: '00:00',
        endTimeLabel: '23:59',
        allDay: true,
        notes: week.topic && week.topic !== label ? week.topic : undefined,
        accentColor: course.accentColor || '#3730A3',
      });
    }
  }

  // 2. Live class sessions
  for (const session of liveSessions) {
    if (filterCourseId && session.courseId !== filterCourseId) continue;
    if (!isValidIsoDate(session.scheduledDate)) continue;
    if (session.scheduledDate < rangeStartIso || session.scheduledDate > rangeEndIso) continue;
    const course = courseById.get(session.courseId);
    const startMin = parseTimeToMinutes(session.startTime) ?? 10 * 60;
    let durationMin =
      typeof session.durationMinutes === 'number' &&
      Number.isFinite(session.durationMinutes) &&
      session.durationMinutes > 0
        ? Math.round(session.durationMinutes)
        : 60;
    if (
      (session.durationMinutes === undefined || session.durationMinutes === null) &&
      session.endsAt
    ) {
      const endDt = new Date(session.endsAt);
      const joinUntilDt = session.joinUntil ? new Date(session.joinUntil) : null;
      if (
        !Number.isNaN(endDt.getTime()) &&
        joinUntilDt &&
        !Number.isNaN(joinUntilDt.getTime())
      ) {
        // joinUntil is start + 15m, so start = joinUntil - 15m
        const derivedStartMs = joinUntilDt.getTime() - 15 * 60_000;
        const derivedMin = Math.round((endDt.getTime() - derivedStartMs) / 60_000);
        if (derivedMin >= 15 && derivedMin <= 480) {
          durationMin = derivedMin;
        }
      }
    }
    const endMin = Math.min(23 * 60 + 59, startMin + durationMin);
    const sectionRoom = session.sectionId
      ? courseSectionsByCourse?.[session.courseId]?.find((s) => s.id === session.sectionId)?.meeting?.room
      : studentSectionByCourse?.[session.courseId]?.meeting?.room;
    const liveLocation =
      typeof sectionRoom === 'string' && sectionRoom.trim()
        ? sectionRoom.trim()
        : typeof course?.meeting?.room === 'string'
        ? course.meeting.room
        : undefined;
    events.push({
      id: `live:${session.id}`,
      sourceId: session.id,
      kind: 'live_class',
      courseId: session.courseId,
      courseCode: course?.code,
      courseTitle: course?.title,
      title: session.title,
      date: session.scheduledDate,
      startMinutes: startMin,
      endMinutes: endMin,
      startTimeLabel: formatMinutesToHHMM(startMin),
      endTimeLabel: formatMinutesToHHMM(endMin),
      allDay: false,
      location: liveLocation,
      accentColor: '#DC2626',
      status: session.status,
      liveSession: session,
    });
  }

  // 3. Assignment deadlines (treated as All-Day tray milestones so 23:59 deadlines stay prominent)
  for (const asg of assignments) {
    if (filterCourseId && asg.courseId !== filterCourseId) continue;
    if (!isValidIsoDate(asg.dueDate)) continue;
    if (asg.dueDate < rangeStartIso || asg.dueDate > rangeEndIso) continue;
    const course = courseById.get(asg.courseId);
    const dueMin = parseTimeToMinutes(asg.dueTime) ?? 23 * 60 + 59;
    events.push({
      id: `assignment:${asg.id}`,
      sourceId: asg.id,
      kind: 'assignment',
      courseId: asg.courseId,
      courseCode: course?.code,
      courseTitle: course?.title,
      title: asg.title,
      date: asg.dueDate,
      startMinutes: dueMin,
      endMinutes: Math.min(23 * 60 + 59, dueMin + 30),
      startTimeLabel: formatMinutesToHHMM(dueMin),
      endTimeLabel: formatMinutesToHHMM(dueMin),
      allDay: true,
      accentColor: '#D97706',
      category: asg.category,
      points: asg.points,
      notes: asg.brief,
      assignment: asg,
    });
  }

  // 4. Course exams
  for (const exam of exams) {
    if (filterCourseId && exam.courseId !== filterCourseId) continue;
    if (!isValidIsoDate(exam.date)) continue;
    if (exam.date < rangeStartIso || exam.date > rangeEndIso) continue;
    const course = courseById.get(exam.courseId);
    const startMin = parseTimeToMinutes(exam.time) ?? 9 * 60;
    const endMin = Math.min(23 * 60 + 59, startMin + 90);
    events.push({
      id: `exam:${exam.id}`,
      sourceId: exam.id,
      kind: 'exam',
      courseId: exam.courseId,
      courseCode: course?.code,
      courseTitle: course?.title,
      title: exam.title,
      date: exam.date,
      startMinutes: startMin,
      endMinutes: endMin,
      startTimeLabel: formatMinutesToHHMM(startMin),
      endTimeLabel: formatMinutesToHHMM(endMin),
      allDay: false,
      location: exam.room,
      accentColor: '#7C3AED',
      exam,
    });
  }

  // 5. Personal study blocks & reminders
  for (const p of personalEvents) {
    if (filterCourseId && p.courseId !== filterCourseId) continue;
    if (!isValidIsoDate(p.eventDate)) continue;
    if (p.eventDate < rangeStartIso || p.eventDate > rangeEndIso) continue;
    const course = p.courseId ? courseById.get(p.courseId) : undefined;
    const startMin = p.allDay ? 0 : (parseTimeToMinutes(p.startTime) ?? 9 * 60);
    const parsedEnd = p.allDay ? 23 * 60 + 59 : parseTimeToMinutes(p.endTime);
    const endMin =
      parsedEnd !== null && parsedEnd > startMin ? parsedEnd : Math.min(23 * 60 + 59, startMin + 60);
    events.push({
      id: `personal:${p.id}`,
      sourceId: p.id,
      kind: 'personal',
      courseId: p.courseId,
      courseCode: course?.code,
      courseTitle: course?.title,
      title: p.title,
      date: p.eventDate,
      startMinutes: startMin,
      endMinutes: endMin,
      startTimeLabel: formatMinutesToHHMM(startMin),
      endTimeLabel: formatMinutesToHHMM(endMin),
      allDay: p.allDay,
      location: p.location || undefined,
      notes: p.notes || undefined,
      accentColor: course?.accentColor || PERSONAL_ACCENT[p.category] || '#0D9488',
      category: p.category,
      completed: p.completed,
      personalEvent: p,
    });
  }

  // 6. Academic calendar events (national holidays, collective leave, institutional dates)
  for (const ev of academicEvents) {
    if (!isValidIsoDate(ev.startDate)) continue;
    const effectiveEnd =
      ev.endDate && isValidIsoDate(ev.endDate) && ev.endDate >= ev.startDate
        ? ev.endDate
        : ev.startDate;
    if (effectiveEnd < rangeStartIso || ev.startDate > rangeEndIso) continue;

    const spanStart = ev.startDate < rangeStartIso ? rangeStartIso : ev.startDate;
    const spanEnd = effectiveEnd > rangeEndIso ? rangeEndIso : effectiveEnd;

    const totalEventDays =
      Math.max(
        0,
        Math.round(
          (parseIsoDate(effectiveEnd).getTime() - parseIsoDate(ev.startDate).getTime()) / 86_400_000
        )
      ) + 1;
    const visibleSpanDays = Math.min(
      180,
      Math.max(
        0,
        Math.round(
          (parseIsoDate(spanEnd).getTime() - parseIsoDate(spanStart).getTime()) / 86_400_000
        )
      )
    );

    const isHoliday =
      ev.category === 'national_holiday' || ev.category === 'collective_leave';
    const kind: CalendarEventKind = isHoliday ? 'holiday' : 'academic';
    const accentColor = (() => {
      if (isHoliday) return 'var(--semantic-danger)';
      if (ev.category === 'exam_period') return 'var(--semantic-warning)';
      if (ev.category === 'graduation') return '#7C3AED';
      if (ev.category === 'registration') return '#0284C7';
      if (ev.category === 'other') return '#0D9488';
      return totalEventDays > 14 ? '#64748B' : 'var(--semantic-info)';
    })();

    for (let offset = 0; offset <= visibleSpanDays; offset++) {
      const dateIso = addDaysIso(spanStart, offset);
      const daySpanIndex = Math.round(
        (parseIsoDate(dateIso).getTime() - parseIsoDate(ev.startDate).getTime()) / 86_400_000
      );
      events.push({
        id: `academic:${ev.id}:${dateIso}`,
        sourceId: ev.id,
        kind,
        courseId: null,
        title: ev.title,
        date: dateIso,
        startMinutes: 0,
        endMinutes: 23 * 60 + 59,
        startTimeLabel: '00:00',
        endTimeLabel: '23:59',
        allDay: true,
        notes: ev.note ?? undefined,
        accentColor,
        category: ev.category,
        academicEvent: ev,
        blocksTeaching: ev.blocksTeaching,
        isMultiDay: totalEventDays > 1,
        daySpanIndex,
        daySpanTotal: totalEventDays,
      });
    }
  }

  events.sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
    if (a.allDay && b.allDay) {
      const rankDiff = allDayPriorityRank(a) - allDayPriorityRank(b);
      if (rankDiff !== 0) return rankDiff;
      const spanA = a.daySpanTotal ?? 1;
      const spanB = b.daySpanTotal ?? 1;
      if (spanA !== spanB) return spanA - spanB;
    }
    if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
    return a.title.localeCompare(b.title);
  });

  return events;
}

/**
 * Priority rank for all-day events so holidays, exams, deadlines, and short milestones
 * always surface above multi-week/multi-month background periods.
 */
export function allDayPriorityRank(ev: CalendarDisplayEvent): number {
  if (ev.kind === 'holiday' || ev.blocksTeaching) return 0;
  if (ev.category === 'exam_period') return 1;
  if (ev.kind !== 'academic') return 2;
  const span = ev.daySpanTotal ?? 1;
  if (span <= 7) return 3;
  if (span <= 14) return 4;
  return 5;
}

export interface AllDayEventSpan {
  id: string;
  event: CalendarDisplayEvent;
  /** 0-based start column inside `dates` */
  startCol: number;
  /** Number of columns spanned (>= 1) */
  spanCols: number;
  /** True if the underlying event started before `dates[0]` */
  continuesLeft: boolean;
  /** True if the underlying event continues after `dates[dates.length - 1]` */
  continuesRight: boolean;
  lane: number;
  priority: number;
}

/**
 * Merges consecutive daily instances of the same all-day event into single horizontal
 * spanning bars across `dates`, sorted by priority and packed into compact lanes.
 */
export function layoutAllDayEventSpans(
  dates: string[],
  allDayEvents: CalendarDisplayEvent[]
): { spans: AllDayEventSpan[]; laneCount: number } {
  if (dates.length === 0 || allDayEvents.length === 0) {
    return { spans: [], laneCount: 0 };
  }
  const colByDate = new Map<string, number>();
  dates.forEach((d, idx) => colByDate.set(d, idx));

  // Group daily entries by logical event key so multi-day events collapse into continuous runs
  const grouped = new Map<string, Array<{ col: number; ev: CalendarDisplayEvent }>>();
  for (const ev of allDayEvents) {
    const col = colByDate.get(ev.date);
    if (col === undefined) continue;
    const key = `${ev.kind}::${ev.sourceId}`;
    const list = grouped.get(key);
    if (list) list.push({ col, ev });
    else grouped.set(key, [{ col, ev }]);
  }

  const rawSpans: Omit<AllDayEventSpan, 'lane'>[] = [];
  for (const [key, items] of grouped.entries()) {
    items.sort((a, b) => a.col - b.col);
    let runStartIdx = 0;
    while (runStartIdx < items.length) {
      let runEndIdx = runStartIdx;
      while (
        runEndIdx + 1 < items.length &&
        items[runEndIdx + 1].col === items[runEndIdx].col + 1
      ) {
        runEndIdx += 1;
      }
      const first = items[runStartIdx];
      const last = items[runEndIdx];
      const spanCols = last.col - first.col + 1;
      const continuesLeft = Boolean(first.ev.isMultiDay && (first.ev.daySpanIndex ?? 0) > 0);
      const continuesRight = Boolean(
        last.ev.isMultiDay &&
          last.ev.daySpanTotal &&
          (last.ev.daySpanIndex ?? 0) < last.ev.daySpanTotal - 1
      );
      rawSpans.push({
        id: `${key}:${first.col}:${spanCols}`,
        event: first.ev,
        startCol: first.col,
        spanCols,
        continuesLeft,
        continuesRight,
        priority: allDayPriorityRank(first.ev),
      });
      runStartIdx = runEndIdx + 1;
    }
  }

  rawSpans.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.startCol !== b.startCol) return a.startCol - b.startCol;
    if (a.spanCols !== b.spanCols) return b.spanCols - a.spanCols;
    return a.event.title.localeCompare(b.event.title);
  });

  // Greedy lane packing: place each span into the earliest lane with no column overlap
  const laneEndCols: number[] = [];
  const spans: AllDayEventSpan[] = rawSpans.map((span) => {
    const spanEndCol = span.startCol + span.spanCols - 1;
    let chosenLane = -1;
    for (let i = 0; i < laneEndCols.length; i += 1) {
      if (laneEndCols[i] < span.startCol) {
        chosenLane = i;
        laneEndCols[i] = spanEndCol;
        break;
      }
    }
    if (chosenLane === -1) {
      chosenLane = laneEndCols.length;
      laneEndCols.push(spanEndCol);
    }
    return { ...span, lane: chosenLane };
  });

  return { spans, laneCount: laneEndCols.length };
}

/**
 * Packs overlapping timed events on a single day into clean side-by-side columns
 * (classic Apple Calendar cluster layout).
 */
export function layoutOverlappingEvents(
  dayTimedEvents: CalendarDisplayEvent[]
): PositionedCalendarEvent[] {
  if (dayTimedEvents.length === 0) return [];

  const sorted = [...dayTimedEvents].sort((a, b) => {
    if (a.startMinutes !== b.startMinutes) return a.startMinutes - b.startMinutes;
    return b.endMinutes - a.endMinutes;
  });

  const positioned: PositionedCalendarEvent[] = [];
  let cluster: CalendarDisplayEvent[] = [];
  let clusterEnd = -1;

  const flushCluster = (items: CalendarDisplayEvent[]) => {
    if (items.length === 0) return;
    const colEndTimes: number[] = [];
    const placements: Array<{ event: CalendarDisplayEvent; colIndex: number }> = [];

    for (const ev of items) {
      const effectiveEnd = Math.max(ev.endMinutes, ev.startMinutes + 25);
      let placedCol = -1;
      for (let i = 0; i < colEndTimes.length; i++) {
        if (colEndTimes[i] <= ev.startMinutes) {
          placedCol = i;
          colEndTimes[i] = effectiveEnd;
          break;
        }
      }
      if (placedCol === -1) {
        placedCol = colEndTimes.length;
        colEndTimes.push(effectiveEnd);
      }
      placements.push({ event: ev, colIndex: placedCol });
    }

    const colCount = Math.max(1, colEndTimes.length);
    for (const p of placements) {
      positioned.push({
        event: p.event,
        colIndex: p.colIndex,
        colCount,
      });
    }
  };

  for (const ev of sorted) {
    const effectiveEnd = Math.max(ev.endMinutes, ev.startMinutes + 25);
    if (cluster.length === 0) {
      cluster = [ev];
      clusterEnd = effectiveEnd;
    } else if (ev.startMinutes < clusterEnd) {
      cluster.push(ev);
      if (effectiveEnd > clusterEnd) clusterEnd = effectiveEnd;
    } else {
      flushCluster(cluster);
      cluster = [ev];
      clusterEnd = effectiveEnd;
    }
  }
  flushCluster(cluster);

  return positioned;
}
