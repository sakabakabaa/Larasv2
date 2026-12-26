import type { AttendanceSession, ClassMeeting, LiveClassSession } from '../types/lms';
import {
  addDaysIso,
  addMinutesToTime,
  getIsoDayOfWeek,
  hasConfiguredMeeting,
  isValidIsoDate,
  normalizeMeetingDaysOfWeek,
  normalizeTimeToHHMM,
  parseIsoDate,
  parseTimeToMinutes,
} from './calendarLayout';

/** One dated class meeting inside a week. */
export interface WeekMeeting {
  id: string;
  dateIso: string;
  /** 24-hour HH:MM in Jakarta time, or null when the time is not known. */
  startTime: string | null;
  endTime: string | null;
  room: string | null;
  /** Null when the meeting is for everyone in the course. */
  sectionName: string | null;
}

export interface WeekMeetingClass {
  id: string | null;
  name: string | null;
  meeting?: ClassMeeting | null;
}

const JAKARTA_OFFSET = '+07:00';
const DEFAULT_LIVE_MINUTES = 90;

function toHHMM(raw: string | null | undefined): string | null {
  return raw && parseTimeToMinutes(raw) !== null ? normalizeTimeToHHMM(raw) : null;
}

/** Usual time and room of a class, only when it normally meets on that weekday. */
function usualSlot(cls: WeekMeetingClass | undefined, dateIso: string) {
  const meeting = cls?.meeting;
  if (!hasConfiguredMeeting(meeting)) return null;
  // Class days count Sunday as 7, dates count it as 0.
  const weekday = getIsoDayOfWeek(dateIso) || 7;
  if (!normalizeMeetingDaysOfWeek(meeting.daysOfWeek).includes(weekday)) return null;
  return {
    startTime: toHHMM(meeting.startTime),
    endTime: toHHMM(meeting.endTime),
    room: meeting.room?.trim() || null,
  };
}

/**
 * Dated meetings of one week, in order. A class with a real session (even a cancelled one)
 * never also shows its usual time. The usual time needs a week date range, and is not
 * assumed for exam weeks.
 */
export function buildWeekMeetings(params: {
  week: number;
  dateRange: { startIso: string; endIso: string } | null;
  isExamWeek: boolean;
  classes: readonly WeekMeetingClass[];
  liveSessions: readonly LiveClassSession[];
  attendanceSessions: readonly AttendanceSession[];
}): WeekMeeting[] {
  const { week, dateRange, isExamWeek, classes, liveSessions, attendanceSessions } = params;
  const classOf = (sectionId?: string | null) =>
    sectionId ? classes.find((c) => c.id === sectionId) : classes.length === 1 ? classes[0] : undefined;
  const nameOf = (sectionId?: string | null) => (sectionId ? classOf(sectionId)?.name ?? null : null);
  const meetings: WeekMeeting[] = [];

  for (const s of liveSessions) {
    if (s.status === 'cancelled' || !isValidIsoDate(s.scheduledDate)) continue;
    const startTime = toHHMM(s.startTime);
    meetings.push({
      id: `live:${s.id}`,
      dateIso: s.scheduledDate,
      startTime,
      endTime: startTime ? addMinutesToTime(startTime, s.durationMinutes || DEFAULT_LIVE_MINUTES) : null,
      room: usualSlot(classOf(s.sectionId), s.scheduledDate)?.room ?? null,
      sectionName: nameOf(s.sectionId),
    });
  }

  for (const a of attendanceSessions) {
    if (!isValidIsoDate(a.date)) continue;
    const hasLive = liveSessions.some(
      (s) =>
        s.status !== 'cancelled' &&
        s.scheduledDate === a.date && (s.sectionId ?? null) === (a.sectionId ?? null)
    );
    if (hasLive) continue;
    const slot = usualSlot(classOf(a.sectionId), a.date);
    meetings.push({
      id: `att:${a.id}`,
      dateIso: a.date,
      startTime: slot?.startTime ?? null,
      endTime: slot?.endTime ?? null,
      room: slot?.room ?? null,
      sectionName: nameOf(a.sectionId),
    });
  }

  if (dateRange && !isExamWeek) {
    const recorded = [...liveSessions, ...attendanceSessions];
    for (const cls of classes) {
      if (recorded.some((r) => !r.sectionId || r.sectionId === cls.id)) continue;
      for (let i = 0; i < 7; i += 1) {
        const dateIso = addDaysIso(dateRange.startIso, i);
        const slot = usualSlot(cls, dateIso);
        if (!slot) continue;
        meetings.push({ id: `plan:${week}:${cls.id ?? 'course'}:${dateIso}`, dateIso, ...slot, sectionName: cls.name });
      }
    }
  }

  return meetings.sort(
    (a, b) =>
      a.dateIso.localeCompare(b.dateIso) || (a.startTime ?? '24:00').localeCompare(b.startTime ?? '24:00')
  );
}

function meetingEndMs(m: WeekMeeting): number {
  const end = m.endTime ?? (m.startTime ? addMinutesToTime(m.startTime, DEFAULT_LIVE_MINUTES) : null);
  // A class that ends "before" it starts runs past midnight; a class without a time lasts the day.
  if (!end || (m.startTime && end <= m.startTime)) {
    return Date.parse(`${addDaysIso(m.dateIso, 1)}T00:00:00${JAKARTA_OFFSET}`);
  }
  return Date.parse(`${m.dateIso}T${end}:00${JAKARTA_OFFSET}`);
}

/** The running class, or the first one still to come. */
export function findNextMeetingId(meetings: readonly WeekMeeting[], now: Date): string | null {
  let next: { id: string; end: number } | null = null;
  for (const m of meetings) {
    const end = meetingEndMs(m);
    if (end > now.getTime() && (!next || end < next.end)) next = { id: m.id, end };
  }
  return next?.id ?? null;
}

export function relativeMeetingDay(dateIso: string, todayIso: string): 'today' | 'tomorrow' | null {
  if (dateIso === todayIso) return 'today';
  return dateIso === addDaysIso(todayIso, 1) ? 'tomorrow' : null;
}

const TILE_LOCALES: Record<string, string> = { id: 'id-ID', en: 'en-GB', de: 'de-DE' };

/** Short weekday, day and month for a calendar tile. Null when the date is not valid. */
export function getDateTileParts(
  dateIso: string,
  locale: string
): { weekday: string; day: string; month: string } | null {
  if (!isValidIsoDate(dateIso)) return null;
  const tag = TILE_LOCALES[locale] ?? TILE_LOCALES.id;
  const date = parseIsoDate(dateIso);
  const part = (opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(tag, { ...opts, timeZone: 'UTC' }).format(date).replace(/\.$/, '');
  return {
    weekday: part({ weekday: 'short' }),
    day: String(Number(dateIso.slice(8, 10))),
    month: part({ month: 'short' }),
  };
}

/** Split off passed weeks so this week comes first. One passed week is not worth folding. */
export function foldPastWeeks<T extends { status: string }>(weeks: readonly T[]): { folded: T[]; visible: T[] } {
  const firstOpen = weeks.findIndex((w) => w.status !== 'past');
  if (firstOpen < 2) return { folded: [], visible: [...weeks] };
  return { folded: weeks.slice(0, firstOpen), visible: weeks.slice(firstOpen) };
}
