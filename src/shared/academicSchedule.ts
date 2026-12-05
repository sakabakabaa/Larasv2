import type {
  AcademicCalendarEvent,
  AcademicCalendarEventCategory,
  AcademicExamKind,
  AcademicSemester,
  AcademicTerm,
  ClassMeeting,
  CourseSection,
  LiveClassSession,
} from '../types/lms.ts';
import {
  addDaysIso,
  getIsoDayOfWeek,
  isValidIsoDate,
  normalizeMeetingDaysOfWeek,
  parseIsoDate,
  startOfWeekIso,
} from './calendarLayout.ts';

export const ACADEMIC_SEMESTERS: readonly AcademicSemester[] = ['ganjil', 'genap'] as const;

export const ACADEMIC_EVENT_CATEGORIES: readonly AcademicCalendarEventCategory[] = [
  'national_holiday',
  'collective_leave',
  'term_marker',
  'exam_period',
  'registration',
  'graduation',
  'other',
] as const;

export const ACADEMIC_EXAM_KINDS: readonly AcademicExamKind[] = ['uts', 'uas'] as const;

export function defaultBlocksTeachingForCategory(
  category: AcademicCalendarEventCategory
): boolean {
  return category === 'national_holiday' || category === 'collective_leave';
}

/** ISO weekday: 1 = Monday .. 7 = Sunday */
export function isoWeekday1To7(isoDate: string): number {
  const jsDay = getIsoDayOfWeek(isoDate);
  return jsDay === 0 ? 7 : jsDay;
}

/** Exact integer day difference (endIso - startIso) using UTC date math. */
export function diffDaysIso(startIso: string, endIso: string): number {
  const a = parseIsoDate(startIso).getTime();
  const b = parseIsoDate(endIso).getTime();
  return Math.round((b - a) / 86_400_000);
}

/** True when `dateIso` falls inside `[event.startDate, event.endDate ?? event.startDate]` inclusive. */
export function isDateInEventRange(
  dateIso: string,
  event: Pick<AcademicCalendarEvent, 'startDate' | 'endDate'>
): boolean {
  if (!isValidIsoDate(dateIso) || !isValidIsoDate(event.startDate)) return false;
  const effectiveEnd =
    event.endDate && isValidIsoDate(event.endDate) ? event.endDate : event.startDate;
  return dateIso >= event.startDate && dateIso <= effectiveEnd;
}

/** Filter events that apply to a given term (global `termId === null` plus matching `termId`). */
export function filterEventsForTerm(
  events: AcademicCalendarEvent[],
  termId: string | null | undefined
): AcademicCalendarEvent[] {
  if (!termId) return events.filter((e) => e.termId === null);
  return events.filter((e) => e.termId === null || e.termId === termId);
}

/**
 * Returns blocking teaching events covering `dateIso`.
 * Note: `exam_period` events are never treated as blocking teaching/exam scheduling.
 */
export function getBlockingEventsOnDate(
  dateIso: string,
  events: AcademicCalendarEvent[],
  termId?: string | null
): AcademicCalendarEvent[] {
  if (!isValidIsoDate(dateIso)) return [];
  const scoped =
    termId === undefined ? events : filterEventsForTerm(events, termId);
  return scoped.filter(
    (e) => e.blocksTeaching && e.category !== 'exam_period' && isDateInEventRange(dateIso, e)
  );
}

export function isDateBlocked(
  dateIso: string,
  events: AcademicCalendarEvent[],
  termId?: string | null
): boolean {
  return getBlockingEventsOnDate(dateIso, events, termId).length > 0;
}

export const ACADEMIC_YEAR_RE = /^(\d{4})\/(\d{4})$/;

/**
 * Validates academic year string in strict `YYYY/YYYY` format where endYear = startYear + 1
 * (e.g. `2026/2027`).
 */
export function validateAcademicYearFormat(
  raw: unknown
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'academicYear must be a string in YYYY/YYYY format (e.g. 2026/2027).' };
  }
  const trimmed = raw.trim();
  const match = ACADEMIC_YEAR_RE.exec(trimmed);
  if (!match) {
    return { ok: false, error: 'academicYear must be in YYYY/YYYY format (e.g. 2026/2027).' };
  }
  const startYear = Number(match[1]);
  const endYear = Number(match[2]);
  if (startYear < 2000 || startYear > 2100 || endYear !== startYear + 1) {
    return {
      ok: false,
      error: 'academicYear must be consecutive years in YYYY/YYYY format (e.g. 2026/2027).',
    };
  }
  return { ok: true, value: `${startYear}/${endYear}` };
}

export function isValidCurriculumSemester(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 8;
}

/**
 * True when curriculumSemester parity conflicts with term semester:
 * ganjil = odd (1, 3, 5, 7); genap = even (2, 4, 6, 8).
 */
export function isCurriculumSemesterParityMismatch(
  curriculumSemester: number | null | undefined,
  termSemester: AcademicSemester | null | undefined
): boolean {
  if (!isValidCurriculumSemester(curriculumSemester) || !termSemester) return false;
  return termSemester === 'ganjil'
    ? curriculumSemester % 2 === 0
    : curriculumSemester % 2 === 1;
}

/** Find the academic term whose `[startDate, endDate]` covers `dateIso`. */
export function findActiveTermForDate(
  dateIso: string,
  terms: AcademicTerm[]
): AcademicTerm | null {
  if (!isValidIsoDate(dateIso)) return null;
  for (const term of terms) {
    if (
      isValidIsoDate(term.startDate) &&
      isValidIsoDate(term.endDate) &&
      dateIso >= term.startDate &&
      dateIso <= term.endDate
    ) {
      return term;
    }
  }
  return null;
}

/**
 * Resolves the institution's current academic term deterministically:
 * 1. Explicit admin-pinned `isCurrent === true` term
 * 2. Term whose `[startDate, endDate]` covers `today`
 * 3. Nearest upcoming term (`startDate > today`, earliest startDate)
 * 4. Most recent past term (`endDate < today`, latest endDate)
 * 5. First available term, or `null` when none exist.
 */
export function resolveCurrentTerm(
  terms: readonly AcademicTerm[],
  today: string
): AcademicTerm | null {
  if (!terms || terms.length === 0) return null;

  const pinned = terms.find((t) => Boolean(t.isCurrent));
  if (pinned) return pinned;

  if (isValidIsoDate(today)) {
    const active = findActiveTermForDate(today, [...terms]);
    if (active) return active;

    const upcoming = terms
      .filter((t) => isValidIsoDate(t.startDate) && t.startDate > today)
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
    if (upcoming.length > 0) return upcoming[0];

    const past = terms
      .filter((t) => isValidIsoDate(t.endDate) && t.endDate < today)
      .sort((a, b) => b.endDate.localeCompare(a.endDate));
    if (past.length > 0) return past[0];
  }

  return terms[0] ?? null;
}

/**
 * Compute the 1-based Monday-week number of `dateIso` relative to `term.startDate`.
 * Week 1 is the Monday-based week containing `term.startDate`.
 * Returns `null` when `dateIso` is outside `[1..term.teachingWeeks]`.
 */
export function getTeachingWeekForDate(
  dateIso: string,
  term: Pick<AcademicTerm, 'startDate' | 'teachingWeeks'>
): number | null {
  if (!isValidIsoDate(dateIso) || !isValidIsoDate(term.startDate)) return null;
  const week1Monday = startOfWeekIso(term.startDate);
  const targetMonday = startOfWeekIso(dateIso);
  const diffDays = diffDaysIso(week1Monday, targetMonday);
  const weekNum = Math.floor(diffDays / 7) + 1;
  if (weekNum < 1 || weekNum > term.teachingWeeks) return null;
  return weekNum;
}

export type GeneratedWeekReasonKind =
  | 'manual'
  | 'anchor'
  | 'holiday_shift'
  | 'exam_period'
  | 'no_free_day';

export interface GeneratedRpsWeekDate {
  sectionId: string;
  week: number;
  currentDate: string | null;
  proposedDate: string | null;
  anchorDate: string;
  shifted: boolean;
  dateManual: boolean;
  noFreeDay: boolean;
  reasonKind: GeneratedWeekReasonKind;
  reasonLabel?: string;
}

function normalizedMeetingDays(meeting?: Pick<ClassMeeting, 'daysOfWeek'> | null): number[] {
  const valid = normalizeMeetingDaysOfWeek(meeting?.daysOfWeek);
  return valid.length > 0 ? valid : [1];
}

/**
 * Deterministic, no-drift RPS week date generator.
 *
 * Rules:
 * 1. Week 1 lands on the course's first meeting weekday on or after `term.startDate`.
 *    Subsequent weeks N anchor independently on the course's first meeting weekday inside
 *    teaching week N (additional meeting days in the same week are not extra RPS rows).
 * 2. If a week's anchor date is blocked (`blocksTeaching`), move forward day by day inside
 *    that same Monday-Sunday teaching week to the next free date. Never cross into the next
 *    teaching week; if no free day exists, mark `noFreeDay: true`. Following weeks stay on
 *    their own anchors (no drift).
 * 3. Weeks with `specialWeek === 'uts' | 'uas'` snap to the first available date inside the
 *    term's matching `exam_period` event (preferring a course meeting weekday), otherwise fall
 *    back to Rules 1-2. Exam periods are never treated as blocked.
 * 4. Sections with `dateManual === true` keep their existing date untouched.
 */
export function generateRpsWeekDates(params: {
  sections: CourseSection[];
  term: AcademicTerm;
  meeting?: Pick<ClassMeeting, 'daysOfWeek'> | null;
  events: AcademicCalendarEvent[];
}): GeneratedRpsWeekDate[] {
  const { sections, term, meeting, events } = params;
  if (!isValidIsoDate(term.startDate)) return [];

  const meetingDays = normalizedMeetingDays(meeting);
  const primaryDow = meetingDays[0];
  const applicableEvents = filterEventsForTerm(events, term.id);

  // Find the course's first meeting day on or after term.startDate (within 7 days)
  let week1MeetingDate = term.startDate;
  for (let offset = 0; offset < 7; offset += 1) {
    const candidate = addDaysIso(term.startDate, offset);
    if (meetingDays.includes(isoWeekday1To7(candidate))) {
      week1MeetingDate = candidate;
      break;
    }
  }

  const termStartMonday = startOfWeekIso(term.startDate);
  const week1Monday = startOfWeekIso(week1MeetingDate);
  // If week 1's first meeting day had to wrap into the following Monday-week
  // (e.g., term starts Wednesday, course only meets Mondays), anchor Week 1's grid
  // at week1Monday so Week 1 and Week 2 never collide.
  const gridBaseMonday = week1Monday > termStartMonday ? week1Monday : termStartMonday;

  const findExamPeriod = (kind: AcademicExamKind): AcademicCalendarEvent | null => {
    const matching = applicableEvents.filter(
      (e) => e.category === 'exam_period' && e.examKind === kind && isValidIsoDate(e.startDate)
    );
    if (matching.length === 0) return null;
    const inTermWindow = (e: AcademicCalendarEvent): boolean =>
      isValidIsoDate(term.startDate) &&
      isValidIsoDate(term.endDate) &&
      e.startDate >= term.startDate &&
      e.startDate <= term.endDate;
    // Prefer term-specific event, then global event inside [term.startDate, term.endDate], then earliest startDate
    const sorted = [...matching].sort((a, b) => {
      if (a.termId === term.id && b.termId !== term.id) return -1;
      if (b.termId === term.id && a.termId !== term.id) return 1;
      const aIn = inTermWindow(a);
      const bIn = inTermWindow(b);
      if (aIn && !bIn) return -1;
      if (bIn && !aIn) return 1;
      return a.startDate.localeCompare(b.startDate);
    });
    return sorted[0];
  };

  return sections.map((section) => {
    const weekIndex = Math.max(1, section.week);
    const thisWeekMonday = addDaysIso(gridBaseMonday, (weekIndex - 1) * 7);
    const thisWeekSunday = addDaysIso(thisWeekMonday, 6);
    const anchorDate =
      weekIndex === 1
        ? week1MeetingDate
        : addDaysIso(thisWeekMonday, primaryDow - 1);

    const currentDate =
      section.date && isValidIsoDate(section.date) ? section.date : null;

    // Rule 4: Keep manual dates untouched
    if (section.dateManual && currentDate) {
      return {
        sectionId: section.id,
        week: section.week,
        currentDate,
        proposedDate: currentDate,
        anchorDate,
        shifted: false,
        dateManual: true,
        noFreeDay: false,
        reasonKind: 'manual',
      };
    }

    // Rule 3: Snap UTS / UAS weeks to matching exam_period
    if (section.specialWeek === 'uts' || section.specialWeek === 'uas') {
      const examEvent = findExamPeriod(section.specialWeek);
      if (examEvent) {
        const examEnd =
          examEvent.endDate && isValidIsoDate(examEvent.endDate)
            ? examEvent.endDate
            : examEvent.startDate;
        const span = Math.max(0, Math.min(60, diffDaysIso(examEvent.startDate, examEnd)));
        let chosen = examEvent.startDate;
        for (let offset = 0; offset <= span; offset += 1) {
          const d = addDaysIso(examEvent.startDate, offset);
          if (meetingDays.includes(isoWeekday1To7(d))) {
            chosen = d;
            break;
          }
        }
        return {
          sectionId: section.id,
          week: section.week,
          currentDate,
          proposedDate: chosen,
          anchorDate,
          shifted: chosen !== anchorDate,
          dateManual: false,
          noFreeDay: false,
          reasonKind: 'exam_period',
          reasonLabel: examEvent.title,
        };
      }
    }

    // Rule 1 & 2: Check blocking events on anchorDate; shift forward within same Monday-Sunday week
    const blocking = getBlockingEventsOnDate(anchorDate, applicableEvents, term.id);
    if (blocking.length === 0) {
      return {
        sectionId: section.id,
        week: section.week,
        currentDate,
        proposedDate: anchorDate,
        anchorDate,
        shifted: false,
        dateManual: false,
        noFreeDay: false,
        reasonKind: 'anchor',
      };
    }

    const reasonLabel = blocking.map((e) => e.title).join(', ');
    const remainingDaysInWeek = diffDaysIso(anchorDate, thisWeekSunday);
    for (let offset = 1; offset <= remainingDaysInWeek; offset += 1) {
      const candidate = addDaysIso(anchorDate, offset);
      if (!isDateBlocked(candidate, applicableEvents, term.id)) {
        return {
          sectionId: section.id,
          week: section.week,
          currentDate,
          proposedDate: candidate,
          anchorDate,
          shifted: true,
          dateManual: false,
          noFreeDay: false,
          reasonKind: 'holiday_shift',
          reasonLabel,
        };
      }
    }

    return {
      sectionId: section.id,
      week: section.week,
      currentDate,
      proposedDate: null,
      anchorDate,
      shifted: false,
      dateManual: false,
      noFreeDay: true,
      reasonKind: 'no_free_day',
      reasonLabel,
    };
  });
}

// ==========================================
// LIVE SESSION SCHEDULING WARNINGS
// ==========================================
export type LiveSessionDateWarning =
  | { kind: 'blocked_day'; titles: string[] }
  | { kind: 'outside_term'; termName: string; startDate: string; endDate: string }
  | { kind: 'same_day_conflict'; sessionTitle: string };

export function evaluateLiveSessionDateWarnings(params: {
  dateIso: string;
  courseTerm: AcademicTerm | null;
  events: AcademicCalendarEvent[];
  existingSessions: Pick<LiveClassSession, 'id' | 'title' | 'scheduledDate' | 'status'>[];
  excludeSessionId?: string;
}): LiveSessionDateWarning[] {
  const { dateIso, courseTerm, events, existingSessions, excludeSessionId } = params;
  if (!isValidIsoDate(dateIso)) return [];

  const warnings: LiveSessionDateWarning[] = [];

  const blocking = getBlockingEventsOnDate(dateIso, events, courseTerm?.id ?? null);
  if (blocking.length > 0) {
    warnings.push({
      kind: 'blocked_day',
      titles: blocking.map((e) => e.title),
    });
  }

  if (
    courseTerm &&
    isValidIsoDate(courseTerm.startDate) &&
    isValidIsoDate(courseTerm.endDate) &&
    (dateIso < courseTerm.startDate || dateIso > courseTerm.endDate)
  ) {
    warnings.push({
      kind: 'outside_term',
      termName: courseTerm.name,
      startDate: courseTerm.startDate,
      endDate: courseTerm.endDate,
    });
  }

  const conflict = existingSessions.find(
    (s) =>
      s.id !== excludeSessionId &&
      s.status !== 'cancelled' &&
      s.scheduledDate === dateIso
  );
  if (conflict) {
    warnings.push({
      kind: 'same_day_conflict',
      sessionTitle: conflict.title,
    });
  }

  return warnings;
}

// ==========================================
// V1 ACADEMIC CALENDAR JSON IMPORT & EXPORT
// ==========================================
export type V1CalendarCategory = 'national' | 'collective' | 'upi' | 'courses';

export interface V1CalendarSource {
  label?: string;
  url?: string;
}

export interface V1CalendarTermItem {
  name?: string;
  academicYear?: string;
  semester?: string;
  startDate?: string;
  endDate?: string;
  teachingWeeks?: number;
  isCurrent?: boolean;
}

export interface V1CalendarEventItem {
  id?: string;
  title?: string;
  start?: string;
  end?: string;
  category?: string;
  note?: string;
  academicYear?: string;
  semester?: string;
}

export interface V1CalendarJsonPayload {
  range?: { start?: string; end?: string };
  sources?: V1CalendarSource[] | Record<string, unknown>;
  terms?: V1CalendarTermItem[];
  events: V1CalendarEventItem[];
}

export interface ParsedCalendarTermInput {
  name: string;
  academicYear: string;
  semester: AcademicSemester;
  startDate: string;
  endDate: string;
  teachingWeeks: number;
  isCurrent: boolean;
}

export type ParseV1TermResult =
  | { status: 'ready'; term: ParsedCalendarTermInput }
  | { status: 'invalid'; reason: string };

export function termLookupKey(academicYear: string, semester: AcademicSemester): string {
  return `${academicYear.trim()}::${semester}`;
}

export function parseV1TermItem(raw: unknown): ParseV1TermResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { status: 'invalid', reason: 'Term entry must be an object.' };
  }
  const item = raw as Record<string, unknown>;
  const yearCheck = validateAcademicYearFormat(item.academicYear);
  if (!yearCheck.ok) {
    return { status: 'invalid', reason: yearCheck.error };
  }
  const rawSem = typeof item.semester === 'string' ? item.semester.trim().toLowerCase() : '';
  if (rawSem !== 'ganjil' && rawSem !== 'genap') {
    return { status: 'invalid', reason: `Invalid semester "${String(item.semester ?? '')}". Expected "ganjil" or "genap".` };
  }
  const semester = rawSem as AcademicSemester;
  const startDate = typeof item.startDate === 'string' ? item.startDate.trim() : '';
  const endDate = typeof item.endDate === 'string' ? item.endDate.trim() : '';
  if (!isValidIsoDate(startDate)) {
    return { status: 'invalid', reason: `Invalid term startDate "${startDate}".` };
  }
  if (!isValidIsoDate(endDate)) {
    return { status: 'invalid', reason: `Invalid term endDate "${endDate}".` };
  }
  if (endDate < startDate) {
    return { status: 'invalid', reason: `Term endDate "${endDate}" is before startDate "${startDate}".` };
  }
  let teachingWeeks = 16;
  if (item.teachingWeeks !== undefined && item.teachingWeeks !== null && item.teachingWeeks !== '') {
    const parsed = Number(item.teachingWeeks);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 24) {
      return { status: 'invalid', reason: 'teachingWeeks must be an integer between 1 and 24.' };
    }
    teachingWeeks = parsed;
  }
  const rawName = typeof item.name === 'string' ? item.name.trim() : '';
  const name =
    rawName || `${semester === 'genap' ? 'Genap' : 'Ganjil'} ${yearCheck.value}`;
  if (name.length > 120) {
    return { status: 'invalid', reason: 'Term name exceeds 120 characters.' };
  }
  return {
    status: 'ready',
    term: {
      name,
      academicYear: yearCheck.value,
      semester,
      startDate,
      endDate,
      teachingWeeks,
      isCurrent: Boolean(item.isCurrent),
    },
  };
}

export interface MappedAcademicEventInput {
  termId: string | null;
  termLabel?: string | null;
  title: string;
  startDate: string;
  endDate: string | null;
  category: AcademicCalendarEventCategory;
  examKind: AcademicExamKind | null;
  blocksTeaching: boolean;
  sourceLabel: string | null;
  sourceUrl: string | null;
  note: string | null;
}

export type MapV1RowResult =
  | { status: 'ready'; event: MappedAcademicEventInput }
  | { status: 'skipped_category'; reason: string }
  | { status: 'invalid'; reason: string };

export function inferUpiEventCategory(title: string): {
  category: AcademicCalendarEventCategory;
  examKind: AcademicExamKind | null;
} {
  const normalized = title.trim().toLowerCase();
  if (/\buts\b/.test(normalized) || normalized.includes('ujian tengah semester')) {
    return { category: 'exam_period', examKind: 'uts' };
  }
  if (/\buas\b/.test(normalized) || normalized.includes('ujian akhir semester')) {
    return { category: 'exam_period', examKind: 'uas' };
  }
  if (normalized.includes('wisuda') || normalized.includes('graduation')) {
    return { category: 'graduation', examKind: null };
  }
  if (
    normalized.includes('registrasi') ||
    normalized.includes('perwalian') ||
    normalized.includes('kontrak kuliah') ||
    /\bkrs\b/.test(normalized) ||
    normalized.includes('registration')
  ) {
    return { category: 'registration', examKind: null };
  }
  return { category: 'term_marker', examKind: null };
}

export function mapV1EventToAcademicEvent(
  raw: unknown,
  options: {
    termId: string | null;
    termLabel?: string | null;
    sourceLabel?: string | null;
    sourceUrl?: string | null;
    resolveTermByYearSemester?: (
      academicYear: string,
      semester: AcademicSemester
    ) => { id: string; name: string } | null;
  }
): MapV1RowResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { status: 'invalid', reason: 'Event entry must be an object.' };
  }
  const item = raw as Record<string, unknown>;
  const rawCategory = typeof item.category === 'string' ? item.category.trim().toLowerCase() : '';

  if (rawCategory === 'courses') {
    return { status: 'skipped_category', reason: 'Course meetings are skipped during calendar import.' };
  }

  const title = typeof item.title === 'string' ? item.title.trim() : '';
  if (!title) {
    return { status: 'invalid', reason: 'Event title is required.' };
  }
  if (title.length > 200) {
    return { status: 'invalid', reason: 'Event title exceeds 200 characters.' };
  }

  const startDate = typeof item.start === 'string' ? item.start.trim() : '';
  if (!isValidIsoDate(startDate)) {
    return { status: 'invalid', reason: `Invalid start date "${startDate}".` };
  }

  let endDate: string | null = null;
  if (item.end !== undefined && item.end !== null && String(item.end).trim() !== '') {
    const candidateEnd = typeof item.end === 'string' ? item.end.trim() : '';
    if (!isValidIsoDate(candidateEnd)) {
      return { status: 'invalid', reason: `Invalid end date "${candidateEnd}".` };
    }
    if (candidateEnd < startDate) {
      return { status: 'invalid', reason: `End date "${candidateEnd}" is before start date "${startDate}".` };
    }
    endDate = candidateEnd === startDate ? null : candidateEnd;
  }

  let note: string | null = null;
  if (item.note !== undefined && item.note !== null) {
    if (typeof item.note !== 'string') {
      return { status: 'invalid', reason: 'Event note must be text.' };
    }
    const trimmedNote = item.note.trim();
    if (trimmedNote.length > 1000) {
      return { status: 'invalid', reason: 'Event note exceeds 1000 characters.' };
    }
    note = trimmedNote || null;
  }

  let category: AcademicCalendarEventCategory;
  let examKind: AcademicExamKind | null = null;
  let blocksTeaching = false;

  if (rawCategory === 'national' || rawCategory === 'national_holiday') {
    category = 'national_holiday';
    blocksTeaching = true;
  } else if (rawCategory === 'collective' || rawCategory === 'collective_leave') {
    category = 'collective_leave';
    blocksTeaching = true;
  } else if (rawCategory === 'upi') {
    const inferred = inferUpiEventCategory(title);
    category = inferred.category;
    examKind = inferred.examKind;
    blocksTeaching = false;
  } else if (
    ACADEMIC_EVENT_CATEGORIES.includes(rawCategory as AcademicCalendarEventCategory)
  ) {
    category = rawCategory as AcademicCalendarEventCategory;
    if (category === 'exam_period') {
      const inferred = inferUpiEventCategory(title);
      examKind = inferred.examKind;
    }
    blocksTeaching = defaultBlocksTeachingForCategory(category);
  } else {
    return { status: 'invalid', reason: `Unsupported event category "${rawCategory}".` };
  }

  // National holidays and collective leave default to global (termId: null) unless explicitly scoped,
  // while UPI / institutional events resolve per-event academicYear+semester first, then fall back to options.termId.
  const hasYear =
    item.academicYear !== undefined &&
    item.academicYear !== null &&
    String(item.academicYear).trim() !== '';
  const hasSem =
    item.semester !== undefined &&
    item.semester !== null &&
    String(item.semester).trim() !== '';
  let effectiveTermId: string | null =
    category === 'national_holiday' || category === 'collective_leave'
      ? null
      : options.termId;
  let effectiveTermLabel: string | null = effectiveTermId ? (options.termLabel ?? null) : null;

  if (hasYear || hasSem) {
    if (!hasYear || !hasSem) {
      return {
        status: 'invalid',
        reason: 'Event must specify both academicYear and semester when mapping to a term.',
      };
    }
    const yearCheck = validateAcademicYearFormat(item.academicYear);
    if (!yearCheck.ok) {
      return { status: 'invalid', reason: yearCheck.error };
    }
    const rawSem = typeof item.semester === 'string' ? item.semester.trim().toLowerCase() : '';
    if (rawSem !== 'ganjil' && rawSem !== 'genap') {
      return {
        status: 'invalid',
        reason: `Invalid event semester "${String(item.semester ?? '')}". Expected "ganjil" or "genap".`,
      };
    }
    const resolved = options.resolveTermByYearSemester?.(
      yearCheck.value,
      rawSem as AcademicSemester
    );
    if (!resolved) {
      return {
        status: 'invalid',
        reason: `No academic term found for ${rawSem === 'genap' ? 'Genap' : 'Ganjil'} ${yearCheck.value}. Include it in "terms" or create the term first.`,
      };
    }
    effectiveTermId = resolved.id;
    effectiveTermLabel = resolved.name;
  }

  return {
    status: 'ready',
    event: {
      termId: effectiveTermId,
      termLabel: effectiveTermLabel,
      title,
      startDate,
      endDate,
      category,
      examKind,
      blocksTeaching,
      sourceLabel: options.sourceLabel ?? null,
      sourceUrl: options.sourceUrl ?? null,
      note,
    },
  };
}

export function eventDuplicateKey(
  termId: string | null,
  title: string,
  startDate: string
): string {
  return `${termId ?? '__global__'}::${title.trim().toLowerCase()}::${startDate.trim()}`;
}

export function exportAcademicEventsToV1Json(
  events: AcademicCalendarEvent[],
  terms?: AcademicTerm[]
): V1CalendarJsonPayload {
  const sorted = [...events].sort((a, b) =>
    a.startDate === b.startDate
      ? a.title.localeCompare(b.title)
      : a.startDate.localeCompare(b.startDate)
  );
  const startDates = sorted.map((e) => e.startDate).filter(isValidIsoDate);
  const endDates = sorted
    .map((e) => e.endDate ?? e.startDate)
    .filter(isValidIsoDate);
  const minDate = startDates.length ? startDates[0] : undefined;
  const maxDate = endDates.length
    ? [...endDates].sort((a, b) => a.localeCompare(b))[endDates.length - 1]
    : undefined;

  const sourceMap = new Map<string, V1CalendarSource>();
  for (const ev of sorted) {
    if (ev.sourceLabel || ev.sourceUrl) {
      const key = `${ev.sourceLabel ?? ''}::${ev.sourceUrl ?? ''}`;
      if (!sourceMap.has(key)) {
        sourceMap.set(key, {
          ...(ev.sourceLabel ? { label: ev.sourceLabel } : {}),
          ...(ev.sourceUrl ? { url: ev.sourceUrl } : {}),
        });
      }
    }
  }

  const termById = new Map<string, AcademicTerm>();
  const exportedTerms: V1CalendarTermItem[] = [];
  if (Array.isArray(terms) && terms.length > 0) {
    const sortedTerms = [...terms].sort((a, b) => a.startDate.localeCompare(b.startDate));
    for (const term of sortedTerms) {
      termById.set(term.id, term);
      exportedTerms.push({
        name: term.name,
        academicYear: term.academicYear,
        semester: term.semester,
        startDate: term.startDate,
        endDate: term.endDate,
        teachingWeeks: term.teachingWeeks,
        ...(term.isCurrent ? { isCurrent: true } : {}),
      });
    }
  }

  return {
    ...(minDate && maxDate ? { range: { start: minDate, end: maxDate } } : {}),
    ...(sourceMap.size > 0 ? { sources: Array.from(sourceMap.values()) } : {}),
    ...(exportedTerms.length > 0 ? { terms: exportedTerms } : {}),
    events: sorted.map((ev) => {
      const linkedTerm = ev.termId ? termById.get(ev.termId) : undefined;
      return {
        id: ev.id,
        title: ev.title,
        start: ev.startDate,
        ...(ev.endDate ? { end: ev.endDate } : {}),
        category: ev.category,
        ...(linkedTerm
          ? { academicYear: linkedTerm.academicYear, semester: linkedTerm.semester }
          : {}),
        ...(ev.note ? { note: ev.note } : {}),
      };
    }),
  };
}
