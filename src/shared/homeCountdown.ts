import { zonedDateTimeToUtc } from './gradingRules';

export const DEFAULT_HOME_COUNTDOWN_TIMEZONE = 'Asia/Jakarta';

const DEFAULT_CHECKIN_OPEN_BEFORE_MS = 15 * 60_000;
const DEFAULT_CHECKIN_CLOSE_AFTER_MS = 15 * 60_000;
const DEFAULT_CLASS_DURATION_MS = 90 * 60_000;
const ONE_DAY_MS = 24 * 60 * 60_000;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const NAIVE_ISO_DT_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/;
const OFFSET_ISO_DT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})$/i;
const TIME_12H_RE = /^(\d{1,2})[:.](\d{2})(?::(\d{2}))?\s*(AM|PM)$/i;
const TIME_24H_RE = /^(\d{1,2})[:.](\d{2})(?::(\d{2}))?$/;

export type HomeLiveClassStatus = 'scheduled' | 'live' | 'completed' | 'cancelled';

export interface HomeCountdownLiveClass {
  /** Session date in YYYY-MM-DD interpreted in the course time zone. */
  scheduledDate?: string | null;
  /** Alias for scheduledDate. */
  date?: string | null;
  /** Session start time (e.g. "10:00", "10.00", "10:00 AM", or ISO datetime) in the course time zone. */
  startTime?: string | null;
  /** Optional check-in opening instant (Date, ISO string, or wall-clock time). Defaults to start - 15 min. */
  checkInOpensAt?: Date | string | null;
  /** Alias for checkInOpensAt. */
  checkInOpenTime?: Date | string | null;
  /** Optional check-in closing instant (Date, ISO string, or wall-clock time). Defaults to start + 15 min. */
  checkInClosesAt?: Date | string | null;
  /** Alias for checkInClosesAt. */
  checkInCloseTime?: Date | string | null;
  /** Optional class end instant (Date, ISO string, or wall-clock time). Defaults to start + 90 min. */
  endsAt?: Date | string | null;
  /** Alias for endsAt. */
  endTime?: Date | string | null;
  status: HomeLiveClassStatus;
}

export type HomeLiveClassInput = HomeCountdownLiveClass;

export interface HomeCountdownAssignment {
  /** Assignment due date (YYYY-MM-DD in course time zone, or ISO datetime). */
  dueDate?: string | null;
  /** Optional due time in course time zone (e.g. "23:59", "11:59 PM"). Defaults to 23:59. */
  dueTime?: string | null;
}

export interface ComputeHomeCountdownInput {
  /** Current moment in time (Date or UTC epoch ms). */
  now: Date | number;
  /** Next live class for the learner, if any. */
  nextLiveClass?: HomeCountdownLiveClass | null;
  /** Next upcoming assignment deadline, if any. */
  nextAssignment?: HomeCountdownAssignment | null;
  /** Course IANA time zone. Defaults to "Asia/Jakarta". */
  timeZone?: string;
}

export type HomeCountdownPhase =
  | 'before_checkin'
  | 'checkin_open'
  | 'running'
  | 'ended'
  | 'cancelled'
  | 'assignment_deadline'
  | 'none';

export type HomeCountdownResult =
  | { phase: 'before_checkin'; targetMs: number; progressPct: 0 }
  | { phase: 'checkin_open'; targetMs: number; progressPct: number }
  | { phase: 'running'; targetMs: number; progressPct: number }
  | { phase: 'ended' }
  | { phase: 'cancelled' }
  | { phase: 'assignment_deadline'; targetMs: number }
  | { phase: 'none' };

interface ParsedWallClock {
  hour: number;
  minute: number;
  second: number;
}

function resolveTimeZone(raw?: string): string {
  const candidate = (raw ?? '').trim();
  if (!candidate) return DEFAULT_HOME_COUNTDOWN_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate });
    return candidate;
  } catch {
    return DEFAULT_HOME_COUNTDOWN_TIMEZONE;
  }
}

function parseWallClock(raw: string): ParsedWallClock | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const match12 = TIME_12H_RE.exec(trimmed);
  if (match12) {
    const rawHour = Number(match12[1]);
    const minute = Number(match12[2]);
    const second = match12[3] !== undefined ? Number(match12[3]) : 0;
    if (rawHour < 1 || rawHour > 12 || minute > 59 || second > 59) return null;
    const isPm = match12[4].toUpperCase() === 'PM';
    const hour = (rawHour % 12) + (isPm ? 12 : 0);
    return { hour, minute, second };
  }

  const match24 = TIME_24H_RE.exec(trimmed);
  if (match24) {
    const hour = Number(match24[1]);
    const minute = Number(match24[2]);
    const second = match24[3] !== undefined ? Number(match24[3]) : 0;
    if (hour > 23 || minute > 59 || second > 59) return null;
    return { hour, minute, second };
  }

  return null;
}

function zonedPartsToEpochMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms: number,
  timeZone: string
): number | null {
  const base = zonedDateTimeToUtc(year, month, day, hour, minute, timeZone);
  if (!base) return null;
  return base.getTime() + second * 1000 + ms;
}

function parseDateAndTimeInZone(
  dateStr: string,
  timeStr: string,
  timeZone: string
): number | null {
  const dateMatch = ISO_DATE_RE.exec(dateStr.trim());
  if (!dateMatch) return null;
  const clock = parseWallClock(timeStr);
  if (!clock) return null;
  return zonedPartsToEpochMs(
    Number(dateMatch[1]),
    Number(dateMatch[2]),
    Number(dateMatch[3]),
    clock.hour,
    clock.minute,
    clock.second,
    0,
    timeZone
  );
}

function shiftIsoDateByDays(dateStr: string, deltaDays: number): string | null {
  const match = ISO_DATE_RE.exec(dateStr.trim());
  if (!match) return null;
  const utc = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays)
  );
  const y = String(utc.getUTCFullYear()).padStart(4, '0');
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseInstant(
  value: Date | string | null | undefined,
  anchorDateStr: string | null | undefined,
  timeZone: string,
  dayRollHint?: { referenceMs: number; direction: 'before' | 'after' }
): number | null {
  if (value === null || value === undefined) return null;

  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }

  const trimmed = value.trim();
  if (!trimmed) return null;

  // Unambiguous ISO timestamp with explicit offset or Z
  if (OFFSET_ISO_DT_RE.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  // Naive ISO datetime (YYYY-MM-DDTHH:MM[:SS]) — interpret strictly in course time zone
  const naiveMatch = NAIVE_ISO_DT_RE.exec(trimmed);
  if (naiveMatch) {
    const year = Number(naiveMatch[1]);
    const month = Number(naiveMatch[2]);
    const day = Number(naiveMatch[3]);
    const hour = Number(naiveMatch[4]);
    const minute = Number(naiveMatch[5]);
    const second = naiveMatch[6] !== undefined ? Number(naiveMatch[6]) : 0;
    const frac = naiveMatch[7] !== undefined ? Number(naiveMatch[7].padEnd(3, '0')) : 0;
    if (hour > 23 || minute > 59 || second > 59) return null;
    return zonedPartsToEpochMs(year, month, day, hour, minute, second, frac, timeZone);
  }

  // Standalone wall-clock time anchored to anchorDateStr in course time zone
  if (anchorDateStr) {
    const ms = parseDateAndTimeInZone(anchorDateStr, trimmed, timeZone);
    if (ms === null) return null;
    if (dayRollHint) {
      if (dayRollHint.direction === 'after' && ms < dayRollHint.referenceMs) {
        const nextDate = shiftIsoDateByDays(anchorDateStr, 1);
        return nextDate ? parseDateAndTimeInZone(nextDate, trimmed, timeZone) : ms + ONE_DAY_MS;
      }
      if (dayRollHint.direction === 'before' && ms > dayRollHint.referenceMs) {
        const prevDate = shiftIsoDateByDays(anchorDateStr, -1);
        return prevDate ? parseDateAndTimeInZone(prevDate, trimmed, timeZone) : ms - ONE_DAY_MS;
      }
    }
    return ms;
  }

  return null;
}

function parseAssignmentDueMs(
  assignment: HomeCountdownAssignment,
  timeZone: string
): number | null {
  const rawDate = (assignment.dueDate ?? '').trim();
  if (!rawDate) return null;

  // Support full ISO timestamp directly in dueDate
  if (OFFSET_ISO_DT_RE.test(rawDate) || NAIVE_ISO_DT_RE.test(rawDate)) {
    return parseInstant(rawDate, null, timeZone);
  }

  const dateMatch = ISO_DATE_RE.exec(rawDate);
  if (!dateMatch) return null;

  const rawTime = (assignment.dueTime ?? '').trim();
  const clock = rawTime ? parseWallClock(rawTime) : { hour: 23, minute: 59, second: 0 };
  if (!clock) return null;

  return zonedPartsToEpochMs(
    Number(dateMatch[1]),
    Number(dateMatch[2]),
    Number(dateMatch[3]),
    clock.hour,
    clock.minute,
    clock.second,
    0,
    timeZone
  );
}

function clampProgressPct(rawPct: number): number {
  if (!Number.isFinite(rawPct)) return 0;
  return Math.max(0, Math.min(100, Math.round(rawPct)));
}

/**
 * Pure function that computes the learner Home screen countdown state for a single moment (`now`).
 * All wall-clock dates and times are interpreted strictly in the course time zone (default: Asia/Jakarta),
 * independent of the viewer's local time zone, and recomputed fresh from `now` on every call.
 */
export function computeHomeLiveCountdown(
  input: ComputeHomeCountdownInput
): HomeCountdownResult {
  const nowMs = input.now instanceof Date ? input.now.getTime() : input.now;
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
    return { phase: 'none' };
  }

  const timeZone = resolveTimeZone(input.timeZone);
  const liveClass = input.nextLiveClass ?? null;

  if (liveClass) {
    if (liveClass.status === 'cancelled') {
      return { phase: 'cancelled' };
    }
    if (liveClass.status === 'completed') {
      return { phase: 'ended' };
    }

    const baseDate = liveClass.scheduledDate ?? liveClass.date;
    const startMs = parseInstant(liveClass.startTime, baseDate, timeZone);
    if (startMs === null) {
      return { phase: 'none' };
    }

    const parsedOpenMs = parseInstant(
      liveClass.checkInOpensAt ?? liveClass.checkInOpenTime,
      baseDate,
      timeZone,
      { referenceMs: startMs, direction: 'before' }
    );
    const openMs = parsedOpenMs ?? startMs - DEFAULT_CHECKIN_OPEN_BEFORE_MS;

    const parsedCloseMs = parseInstant(
      liveClass.checkInClosesAt ?? liveClass.checkInCloseTime,
      baseDate,
      timeZone,
      { referenceMs: openMs, direction: 'after' }
    );
    const closeMs = parsedCloseMs ?? startMs + DEFAULT_CHECKIN_CLOSE_AFTER_MS;

    const parsedEndMs = parseInstant(
      liveClass.endsAt ?? liveClass.endTime,
      baseDate,
      timeZone,
      { referenceMs: startMs, direction: 'after' }
    );
    const endMs = parsedEndMs ?? startMs + DEFAULT_CLASS_DURATION_MS;

    if (nowMs >= endMs) {
      return { phase: 'ended' };
    }

    const effectiveCloseMs = Math.min(closeMs, endMs);

    if (nowMs < openMs) {
      return {
        phase: 'before_checkin',
        targetMs: Math.max(0, Math.round(openMs - nowMs)),
        progressPct: 0,
      };
    }

    if (nowMs < effectiveCloseMs) {
      const spanMs = effectiveCloseMs - openMs;
      const pct = spanMs > 0 ? ((nowMs - openMs) / spanMs) * 100 : 100;
      return {
        phase: 'checkin_open',
        targetMs: Math.max(0, Math.round(effectiveCloseMs - nowMs)),
        progressPct: clampProgressPct(pct),
      };
    }

    const classSpanMs = endMs - startMs;
    const runningPct = classSpanMs > 0 ? ((nowMs - startMs) / classSpanMs) * 100 : 100;
    return {
      phase: 'running',
      targetMs: Math.max(0, Math.round(endMs - nowMs)),
      progressPct: clampProgressPct(runningPct),
    };
  }

  const nextAssignment = input.nextAssignment ?? null;
  if (nextAssignment) {
    const dueMs = parseAssignmentDueMs(nextAssignment, timeZone);
    if (dueMs !== null && dueMs > nowMs) {
      return {
        phase: 'assignment_deadline',
        targetMs: Math.max(0, Math.round(dueMs - nowMs)),
      };
    }
  }

  return { phase: 'none' };
}

/**
 * Minutes since midnight for a session start time ("09:45 AM", "12:30", "9.45 pm",
 * or a naive ISO datetime). Returns null when the value cannot be read.
 */
export function parseHomeStartMinutes(raw?: string | null): number | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  const naive = NAIVE_ISO_DT_RE.exec(trimmed);
  if (naive) return Number(naive[4]) * 60 + Number(naive[5]);
  const clock = parseWallClock(trimmed);
  return clock ? clock.hour * 60 + clock.minute : null;
}

/**
 * Orders two live classes by scheduled date, then start time (Asia/Jakarta wall clock).
 * Missing or unreadable values sort last. Intended for `Array.prototype.sort`.
 */
export function compareHomeClassSchedule(
  a: { scheduledDate?: string | null; startTime?: string | null },
  b: { scheduledDate?: string | null; startTime?: string | null }
): number {
  const dateA = (a.scheduledDate ?? '').trim();
  const dateB = (b.scheduledDate ?? '').trim();
  if (dateA !== dateB) {
    if (!dateA) return 1;
    if (!dateB) return -1;
    return dateA < dateB ? -1 : 1;
  }
  const minA = parseHomeStartMinutes(a.startTime);
  const minB = parseHomeStartMinutes(b.startTime);
  if (minA === minB) return 0;
  if (minA === null) return 1;
  if (minB === null) return -1;
  return minA - minB;
}

/**
 * Calendar date (YYYY-MM-DD) of `now` in the course time zone (default Asia/Jakarta).
 */
export function getHomeIsoDate(now: Date | number, timeZone?: string): string {
  const instant = now instanceof Date ? now : new Date(now);
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: resolveTimeZone(timeZone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = formatter.formatToParts(instant);
  const pick = (type: 'year' | 'month' | 'day') =>
    parts.find((part) => part.type === type)?.value ?? '00';
  return `${pick('year')}-${pick('month')}-${pick('day')}`;
}
