import type {
  ActivityElement,
  ActivityElementType,
  ActivityMeta,
  AttendanceStatus,
  LiveClassSession,
  LiveStudentAttempt,
  StudentProfile,
} from '../types/lms';
import {
  NON_REQUIRED_ELEMENT_TYPES,
  isElementAnswered,
  isElementRequired,
} from '../utils/answerCompleteness';
import {
  groupIntoActivities,
  isActivityDone,
  type ActivityGroup,
} from './activities';
import { zonedDateTimeToUtc } from './gradingRules';
import { isManualLiveElement } from './liveClosedToken';
import { scoreLiveAnswers } from './liveScoring';
import type { LiveClassRouteTab } from './navigation';

export { NON_REQUIRED_ELEMENT_TYPES, isElementAnswered, isElementRequired };

export const JAKARTA_TIMEZONE = 'Asia/Jakarta';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TS_RE = /^\d{4}-\d{2}-\d{2}T/;

export const READING_FOLD_DEFAULT_OPEN_TYPES: ReadonlySet<ActivityElementType> = new Set([
  'passage',
  'text',
  'explainer',
  'image',
  'audio',
  'video',
  'link_file',
  'flashcards',
  'accordion',
  'code_math',
]);

export type StudentPreClassState = 'dibatalkan' | 'tunggu' | 'checkin' | 'tutup';
export type LiveSessionDisplayStatus = 'draft' | 'scheduled' | 'live' | 'completed' | 'cancelled';

export type LiveAttemptGradingStatus =
  | 'not_submitted'
  | 'needs_review'
  | 'graded'
  | 'published';

export function liveAttemptNeedsGrading(attempt?: LiveStudentAttempt): boolean {
  return Boolean(attempt?.submittedAt && !Number.isFinite(attempt.score));
}

export function countLiveAttemptsNeedingGrading(attempts: LiveClassSession['attempts']): number {
  return Object.values(attempts).filter(liveAttemptNeedsGrading).length;
}

/**
 * Single source of truth for classifying a student's grading status in a live class session.
 * A stored numeric score always means `graded` (or `published` once released) — never `needs_review`.
 */
export function resolveLiveAttemptStatus(
  attempt: LiveStudentAttempt | undefined,
  session: Pick<LiveClassSession, 'resultsReleasedAt'>
): LiveAttemptGradingStatus {
  if (!attempt) return 'not_submitted';
  if (Number.isFinite(attempt.score)) {
    return session.resultsReleasedAt ? 'published' : 'graded';
  }
  if (attempt.submittedAt) return 'needs_review';
  return 'not_submitted';
}

export interface LiveSessionGradingStats {
  totalStudents: number;
  submittedCount: number;
  needsReviewCount: number;
  gradedCount: number;
  awaitingReleaseCount: number;
  publishedCount: number;
  notSubmittedCount: number;
  autoScoredCount: number;
}

/**
 * Compute consistent session-level grading counts shared across Home, Tugas, Live Grading, and Sidebar.
 */
export function computeLiveSessionGradingStats(
  session: Pick<LiveClassSession, 'attempts' | 'resultsReleasedAt' | 'elements'>,
  rosterStudentIds?: readonly string[]
): LiveSessionGradingStats {
  const idSet = new Set<string>(rosterStudentIds ?? []);
  for (const sid of Object.keys(session.attempts)) {
    idSet.add(sid);
  }
  const hasManualOnlyElements = session.elements.some(isManualLiveElement);
  let submittedCount = 0;
  let needsReviewCount = 0;
  let gradedCount = 0;
  let awaitingReleaseCount = 0;
  let publishedCount = 0;
  let notSubmittedCount = 0;
  let autoScoredCount = 0;

  for (const sid of idSet) {
    const attempt = session.attempts[sid];
    const status = resolveLiveAttemptStatus(attempt, session);
    if (status === 'not_submitted') {
      notSubmittedCount += 1;
      continue;
    }
    submittedCount += 1;
    if (status === 'needs_review') {
      needsReviewCount += 1;
    } else if (status === 'graded') {
      gradedCount += 1;
      awaitingReleaseCount += 1;
    } else if (status === 'published') {
      gradedCount += 1;
      publishedCount += 1;
    }
    if (
      attempt &&
      Number.isFinite(attempt.score) &&
      (!attempt.gradedAt || (!hasManualOnlyElements && !attempt.feedback))
    ) {
      autoScoredCount += 1;
    }
  }

  return {
    totalStudents: idSet.size,
    submittedCount,
    needsReviewCount,
    gradedCount,
    awaitingReleaseCount,
    publishedCount,
    notSubmittedCount,
    autoScoredCount,
  };
}

export interface LecturerLiveGradingOverview {
  awaitingReleaseTotal: number;
  needsReviewTotal: number;
  newestAttentionSession: LiveClassSession | null;
}

/**
 * Aggregate live-class grading attention counts across a lecturer's sessions and pick the newest session needing attention.
 */
export function summarizeLecturerLiveSessions(
  sessions: readonly LiveClassSession[]
): LecturerLiveGradingOverview {
  let awaitingReleaseTotal = 0;
  let needsReviewTotal = 0;
  const attentionCandidates: LiveClassSession[] = [];

  for (const session of sessions) {
    if (session.status === 'cancelled' || session.status === 'draft') continue;
    const stats = computeLiveSessionGradingStats(session);
    awaitingReleaseTotal += stats.awaitingReleaseCount;
    needsReviewTotal += stats.needsReviewCount;
    if (stats.needsReviewCount > 0 || stats.awaitingReleaseCount > 0) {
      attentionCandidates.push(session);
    }
  }

  attentionCandidates.sort((a, b) => {
    const aKey = `${a.scheduledDate}T${a.startTime}`;
    const bKey = `${b.scheduledDate}T${b.startTime}`;
    return bKey.localeCompare(aKey);
  });

  return {
    awaitingReleaseTotal,
    needsReviewTotal,
    newestAttentionSession: attentionCandidates[0] ?? null,
  };
}

export interface LiveSessionWindowInfo {
  startsAt: Date | null;
  joinOpensAt: Date | null;
  joinUntil: Date | null;
  endsAt: Date | null;
  joinWindowOpen: boolean;
  classWindowOpen: boolean;
  isCancelled: boolean;
  isCompleted: boolean;
  isBeforeOpen: boolean;
  isAfterJoinClosed: boolean;
  isClosingSoon: boolean;
  remainingMs: number;
  untilOpenMs: number;
  preClassState: StudentPreClassState;
  displayStatus: LiveSessionDisplayStatus;
  joinRangeText: string;
  classRangeText: string;
  joinWindowLabel: string;
}

export function defaultLecturerLiveTab(
  session: Pick<LiveClassSession, 'status' | 'resultsReleasedAt'>,
  windowInfo: Pick<LiveSessionWindowInfo, 'isCompleted' | 'isBeforeOpen' | 'startsAt'>,
  now: Date
): LiveClassRouteTab {
  if (session.resultsReleasedAt) return 'work';
  if (session.status === 'draft') return 'materials';
  if (windowInfo.isCompleted) return 'work';
  if (windowInfo.isBeforeOpen || (windowInfo.startsAt && now < windowInfo.startsAt)) return 'materials';
  return 'overview';
}

/** Parse a local YYYY-MM-DD and 12h/24h time string in Asia/Jakarta into a UTC Date. */
export function parseScheduledStartJakarta(dateText: string, timeText: string): Date | null {
  const dateMatch = DATE_RE.exec((dateText ?? '').trim());
  if (!dateMatch) return null;
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);

  const trimmed = (timeText ?? '').trim();
  const twelveHour = /^(\d{1,2})[:.](\d{2})\s*(AM|PM)$/i.exec(trimmed);
  const twentyFourHour = /^(\d{1,2})[:.](\d{2})$/.exec(trimmed);

  let hour: number;
  let minute: number;
  if (twelveHour) {
    hour = Number(twelveHour[1]);
    minute = Number(twelveHour[2]);
    if (hour < 1 || hour > 12 || minute > 59) return null;
    hour = (hour % 12) + (/PM/i.test(twelveHour[3]) ? 12 : 0);
  } else if (twentyFourHour) {
    hour = Number(twentyFourHour[1]);
    minute = Number(twentyFourHour[2]);
    if (hour > 23 || minute > 59) return null;
  } else {
    return null;
  }

  return zonedDateTimeToUtc(year, month, day, hour, minute, JAKARTA_TIMEZONE);
}

/** Normalize a date/ISO string into a Date object, interpreting bare YYYY-MM-DD at midday Jakarta to avoid day shifts. */
function toJakartaDateObject(input: Date | string): Date | null {
  if (input instanceof Date) {
    return Number.isNaN(input.getTime()) ? null : input;
  }
  const trimmed = input.trim();
  if (DATE_RE.test(trimmed)) {
    const [, y, m, d] = DATE_RE.exec(trimmed)!;
    return zonedDateTimeToUtc(Number(y), Number(m), Number(d), 12, 0, JAKARTA_TIMEZONE);
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Format a date as "Rabu, 25 Nov" (id) or "Wed, 25 Nov" (en) in Asia/Jakarta. */
export function formatJakartaDateShort(input: Date | string, locale: 'id' | 'en' = 'id'): string {
  const date = toJakartaDateObject(input);
  if (!date) return typeof input === 'string' ? input : '';
  const localeTag = locale === 'en' ? 'en-GB' : 'id-ID';
  const parts = new Intl.DateTimeFormat(localeTag, {
    timeZone: JAKARTA_TIMEZONE,
    weekday: locale === 'id' ? 'long' : 'short',
    day: 'numeric',
    month: 'short',
  }).formatToParts(date);

  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const month = (parts.find((p) => p.type === 'month')?.value ?? '').replace(/\.$/, '');
  if (!weekday || !day || !month) {
    return new Intl.DateTimeFormat(localeTag, {
      timeZone: JAKARTA_TIMEZONE,
      weekday: locale === 'id' ? 'long' : 'short',
      day: 'numeric',
      month: 'short',
    }).format(date);
  }
  return `${weekday}, ${day} ${month}`;
}

/** Format a Date or timestamp string into 24-hour "10.00" format in Asia/Jakarta. */
export function formatJakartaTime24(input: Date | string): string {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return '';
    // Handle standalone time strings like "10:00 AM", "2:00 PM", "14:30", "10.00"
    if (!ISO_TS_RE.test(trimmed) && !DATE_RE.test(trimmed)) {
      const parsedStandalone = parseScheduledStartJakarta('2026-01-01', trimmed);
      if (parsedStandalone) {
        return formatJakartaTime24(parsedStandalone);
      }
      return trimmed;
    }
  }
  const date = toJakartaDateObject(input);
  if (!date) return typeof input === 'string' ? input : '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: JAKARTA_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = (parts.find((p) => p.type === 'hour')?.value ?? '00').replace(/^24$/, '00');
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour}.${minute}`;
}

/** Format a Date into 24-hour "10.06.42" live clock format in Asia/Jakarta. */
export function formatJakartaClockSeconds(input: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: JAKARTA_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(input);
  const hour = (parts.find((p) => p.type === 'hour')?.value ?? '00').replace(/^24$/, '00');
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  const second = parts.find((p) => p.type === 'second')?.value ?? '00';
  return `${hour}.${minute}.${second}`;
}

/** Return today's YYYY-MM-DD date in Asia/Jakarta. */
export function getJakartaTodayIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: JAKARTA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

/** Shift a YYYY-MM-DD string by deltaDays using pure UTC calendar math. */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const match = DATE_RE.exec(isoDate);
  if (!match) return isoDate;
  const utc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays));
  const y = String(utc.getUTCFullYear()).padStart(4, '0');
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export interface JakartaWeekDay {
  iso: string;
  dayOfWeek: number; // 1 = Mon .. 7 = Sun
  isToday: boolean;
  label: string;
}

export interface JakartaWeekRange {
  mondayIso: string;
  sundayIso: string;
  days: JakartaWeekDay[];
}

/** Build a Monday-start 7-day week containing anchorIso, formatted in Asia/Jakarta. */
export function getJakartaMondayWeek(
  anchorIso: string,
  locale: 'id' | 'en' = 'id',
  now: Date = new Date()
): JakartaWeekRange {
  const todayIso = getJakartaTodayIso(now);
  const match = DATE_RE.exec(anchorIso);
  const safeAnchor = match ? anchorIso : todayIso;
  const [, y, m, d] = DATE_RE.exec(safeAnchor)!;
  const utcMid = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  // JS getUTCDay: 0=Sun..6=Sat -> offset from Monday
  const jsDay = utcMid.getUTCDay();
  const daysFromMonday = jsDay === 0 ? 6 : jsDay - 1;
  const mondayIso = shiftIsoDate(safeAnchor, -daysFromMonday);
  const sundayIso = shiftIsoDate(mondayIso, 6);

  const days: JakartaWeekDay[] = Array.from({ length: 7 }, (_, i) => {
    const iso = shiftIsoDate(mondayIso, i);
    return {
      iso,
      dayOfWeek: i + 1,
      isToday: iso === todayIso,
      label: formatJakartaDateShort(iso, locale),
    };
  });

  return { mondayIso, sundayIso, days };
}

/** Format remaining duration compactly: "2 j 49 m" (id) or "2 h 49 m" (en). */
export function formatRemainingDuration(ms: number, locale: 'id' | 'en' = 'id'): string {
  const clamped = Math.max(0, ms);
  const totalMinutes = Math.ceil(clamped / 60_000);
  if (totalMinutes <= 0) return locale === 'en' ? '0 m' : '0 m';
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  const hUnit = locale === 'en' ? 'h' : 'j';
  if (hours > 0 && mins > 0) return `${hours} ${hUnit} ${mins} m`;
  if (hours > 0) return `${hours} ${hUnit}`;
  return `${mins} m`;
}

/** Format a countdown ms duration into HH:MM:SS or MM:SS. */
export function formatCountdownClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
}

/** Compute dynamic live session window, join range, countdown, and phase from current time + start/end. */
export function computeLiveSessionWindow(
  session: Pick<
    LiveClassSession,
    'scheduledDate' | 'startTime' | 'status' | 'joinWindowOpen' | 'joinUntil' | 'endsAt' | 'classWindowOpen' | 'durationMinutes'
  >,
  now: Date = new Date(),
  locale: 'id' | 'en' = 'id'
): LiveSessionWindowInfo {
  const rawStatus = session.status as string;
  const isCancelled = rawStatus === 'cancelled' || rawStatus === 'canceled';
  const startsAt = parseScheduledStartJakarta(session.scheduledDate, session.startTime);
  const joinOpensAt = startsAt ? new Date(startsAt.getTime() - 15 * 60_000) : null;

  const parsedJoinUntil = session.joinUntil ? new Date(session.joinUntil) : null;
  const joinUntil =
    parsedJoinUntil && !Number.isNaN(parsedJoinUntil.getTime())
      ? parsedJoinUntil
      : startsAt
      ? new Date(startsAt.getTime() + 15 * 60_000)
      : null;

  const fallbackDurationMin =
    typeof session.durationMinutes === 'number' &&
    Number.isFinite(session.durationMinutes) &&
    session.durationMinutes > 0
      ? session.durationMinutes
      : 90;
  const parsedEndsAt = session.endsAt ? new Date(session.endsAt) : null;
  const endsAt =
    parsedEndsAt && !Number.isNaN(parsedEndsAt.getTime())
      ? parsedEndsAt
      : startsAt
      ? new Date(startsAt.getTime() + fallbackDurationMin * 60_000)
      : null;

  const nowMs = now.getTime();
  const openMs = joinOpensAt?.getTime() ?? null;
  const joinUntilMs = joinUntil?.getTime() ?? null;
  const endMs = endsAt?.getTime() ?? null;

  const isCompleted = session.status === 'completed' || (!isCancelled && endMs !== null && nowMs >= endMs);
  const isBeforeOpen =
    !isCancelled &&
    !isCompleted &&
    (session.status === 'draft' ||
      session.status === 'scheduled' ||
      (openMs !== null && nowMs < openMs));

  const withinJoinTime =
    openMs !== null && joinUntilMs !== null && endMs !== null
      ? nowMs >= openMs && nowMs <= joinUntilMs && nowMs < endMs
      : Boolean(session.joinWindowOpen);

  const joinWindowOpen = !isCancelled && !isCompleted && session.status === 'live' && withinJoinTime;
  const classWindowOpen =
    !isCancelled &&
    !isCompleted &&
    session.status === 'live' &&
    (endMs !== null ? nowMs >= (openMs ?? 0) && nowMs < endMs : Boolean(session.classWindowOpen ?? session.joinWindowOpen));

  const isAfterJoinClosed = !isCancelled && !isBeforeOpen && !joinWindowOpen;
  const remainingMs = endMs !== null ? Math.max(0, endMs - nowMs) : 0;
  const untilOpenMs = openMs !== null ? Math.max(0, openMs - nowMs) : 0;
  const isClosingSoon = classWindowOpen && remainingMs > 0 && remainingMs <= 10 * 60_000;

  let preClassState: StudentPreClassState = 'tutup';
  if (isCancelled) {
    preClassState = 'dibatalkan';
  } else if (joinWindowOpen) {
    preClassState = 'checkin';
  } else if (isBeforeOpen) {
    preClassState = 'tunggu';
  } else {
    preClassState = 'tutup';
  }

  let displayStatus: LiveSessionDisplayStatus = session.status;
  if (isCancelled) {
    displayStatus = 'cancelled';
  } else if (isCompleted) {
    displayStatus = 'completed';
  } else if (session.status === 'live' && classWindowOpen) {
    displayStatus = 'live';
  } else if (session.status === 'live' && isBeforeOpen) {
    displayStatus = 'scheduled';
  }

  const joinRangeText =
    joinOpensAt && joinUntil
      ? `${formatJakartaTime24(joinOpensAt)} – ${formatJakartaTime24(joinUntil)} WIB`
      : formatJakartaTime24(session.startTime);

  const classRangeText =
    startsAt && endsAt
      ? `${formatJakartaTime24(startsAt)} – ${formatJakartaTime24(endsAt)} WIB`
      : formatJakartaTime24(session.startTime);

  let joinWindowLabel: string;
  if (isCancelled) {
    joinWindowLabel = locale === 'en' ? `Cancelled · ${classRangeText}` : `Dibatalkan · ${classRangeText}`;
  } else if (isCompleted) {
    joinWindowLabel = locale === 'en' ? `Ended · ${classRangeText}` : `Selesai · ${classRangeText}`;
  } else if (joinWindowOpen) {
    joinWindowLabel = locale === 'en' ? `Open · ${joinRangeText}` : `Dibuka · ${joinRangeText}`;
  } else if (isBeforeOpen && joinOpensAt) {
    const openTime = formatJakartaTime24(joinOpensAt);
    joinWindowLabel = locale === 'en' ? `Opens ${openTime} WIB` : `Presensi dibuka ${openTime} WIB`;
  } else {
    joinWindowLabel = locale === 'en' ? `Check-in closed · ${joinRangeText}` : `Batas presensi lewat · ${joinRangeText}`;
  }

  return {
    startsAt,
    joinOpensAt,
    joinUntil,
    endsAt,
    joinWindowOpen,
    classWindowOpen,
    isCancelled,
    isCompleted,
    isBeforeOpen,
    isAfterJoinClosed,
    isClosingSoon,
    remainingMs,
    untilOpenMs,
    preClassState,
    displayStatus,
    joinRangeText,
    classRangeText,
    joinWindowLabel,
  };
}

export function countActivityProgress(
  elements: ActivityElement[],
  answers: Record<string, unknown>,
  viewedOptionalIds?: ReadonlySet<string>
): {
  totalAll: number;
  doneAll: number;
  totalRequired: number;
  doneRequired: number;
  remainingRequired: number;
} {
  let totalRequired = 0;
  let doneRequired = 0;
  let doneAll = 0;

  for (const el of elements) {
    if (isElementRequired(el)) {
      totalRequired += 1;
      if (isElementAnswered(el, answers[el.id])) {
        doneRequired += 1;
        doneAll += 1;
      }
    } else if (viewedOptionalIds?.has(el.id)) {
      doneAll += 1;
    }
  }

  return {
    totalAll: elements.length,
    doneAll,
    totalRequired,
    doneRequired,
    remainingRequired: Math.max(0, totalRequired - doneRequired),
  };
}

/**
 * Correct/wrong colours and the Results screen appear ONLY after the class has ended
 * AND the lecturer has explicitly released results (`resultsReleasedAt` is set).
 */
export function isLiveResultsReleased(
  session: Pick<LiveClassSession, 'status' | 'resultsReleasedAt'>,
  attempt?: Pick<LiveStudentAttempt, 'submittedAt' | 'score' | 'feedback'>
): boolean {
  if (session.status !== 'completed') return false;
  if (!session.resultsReleasedAt) return false;
  if (!attempt?.submittedAt) return false;
  return true;
}

/**
 * Resolve German-first instruction + smaller grey Indonesian subtitle underneath.
 * Lecturer can switch subtitle off per element (`showIndonesianSubtitle === false`)
 * or per activity (`activityShowSubtitle === false`).
 */
export function getElementBilingualCopy(
  element: Pick<ActivityElement, 'instruction' | 'instructionDe' | 'instructionId' | 'showIndonesianSubtitle'>,
  activityShowSubtitle = true
): { german: string; indonesian: string; showSubtitle: boolean } {
  const german = (element.instructionDe || element.instruction || '').trim();
  const indonesian = (element.instructionId || element.instruction || '').trim();
  const subtitleAllowed = activityShowSubtitle && element.showIndonesianSubtitle !== false;
  const showSubtitle = Boolean(subtitleAllowed && indonesian && indonesian !== german);
  return { german, indonesian, showSubtitle };
}

/** Split an MCQ option into German main line + optional Indonesian subtitle (delimited by " — " or " | "). */
export function splitBilingualOption(option: string): { german: string; indonesian?: string } {
  const sepMatch = /\s+(?:—|\|)\s+/.exec(option);
  if (!sepMatch) return { german: option };
  const idx = sepMatch.index;
  const german = option.slice(0, idx).trim();
  const indonesian = option.slice(idx + sepMatch[0].length).trim();
  if (!german || !indonesian) return { german: option };
  return { german, indonesian };
}

export const OPEN_ENDED_ELEMENT_TYPES: ReadonlySet<ActivityElementType> = new Set([
  'writing',
  'reflection',
  'file_upload',
]);

export function isOpenEndedElement(
  element: Pick<ActivityElement, 'type'> & { allowStudentResponse?: boolean; points?: number }
): boolean {
  if (OPEN_ENDED_ELEMENT_TYPES.has(element.type)) return true;
  // A short answer with a key is auto-graded; without one it waits for the lecturer.
  if (element.type === 'short_answer') return isManualLiveElement(element as ActivityElement);
  if (element.type === 'code_math') {
    return Boolean(element.allowStudentResponse || (typeof element.points === 'number' && element.points > 0));
  }
  return false;
}

export function isAttemptLecturerGraded(
  attempt?: Pick<LiveStudentAttempt, 'gradedAt' | 'feedback'>
): boolean {
  return Boolean(attempt?.gradedAt || attempt?.feedback?.trim());
}

/**
 * Derive per-element scores for open-ended elements once a lecturer has graded the attempt.
 * `attempt.score` is 0-100, so it is converted to points first; what the keyed answers did not earn is
 * distributed across open-ended elements with points > 0.
 */
export function computeOpenEndedElementScores(
  elements: ActivityElement[],
  attempt?: Pick<LiveStudentAttempt, 'answers' | 'score' | 'gradedAt' | 'feedback'>
): Record<string, number> {
  if (!attempt || attempt.score === undefined || !isAttemptLecturerGraded(attempt)) {
    return {};
  }
  const openElements = elements.filter((el) => el.points > 0 && isOpenEndedElement(el));
  if (openElements.length === 0) return {};

  const autoElements = elements.filter((el) => el.points > 0 && !isOpenEndedElement(el));
  const autoScore = scoreLiveAnswers(autoElements, attempt.answers);
  const openTotalMax = openElements.reduce((sum, el) => sum + el.points, 0);
  const totalMax = elements.reduce((sum, el) => sum + Math.max(0, el.points), 0);
  const earnedPoints = Math.round((attempt.score * totalMax) / 100);
  const openEarnedTotal = Math.max(0, Math.min(openTotalMax, earnedPoints - autoScore));

  if (openElements.length === 1) {
    return { [openElements[0].id]: openEarnedTotal };
  }

  const result: Record<string, number> = {};
  let allocated = 0;
  openElements.forEach((el, idx) => {
    if (idx === openElements.length - 1) {
      result[el.id] = Math.max(0, Math.min(el.points, openEarnedTotal - allocated));
    } else {
      const share = Math.max(
        0,
        Math.min(el.points, Math.round((openEarnedTotal * el.points) / openTotalMax))
      );
      result[el.id] = share;
      allocated += share;
    }
  });
  return result;
}

/** Evaluate a single element's score for Results review and Per-Kegiatan stats. */
export function evaluateSingleElement(
  element: ActivityElement,
  answer: unknown,
  options?: { lecturerGraded?: boolean; openEndedScore?: number }
): {
  earned: number;
  max: number;
  isGradable: boolean;
  isCorrect: boolean | null;
  awaitingGrading: boolean;
} {
  const max = element.points ?? 0;
  if (max <= 0) {
    return { earned: 0, max: 0, isGradable: false, isCorrect: null, awaitingGrading: false };
  }
  if (isOpenEndedElement(element)) {
    if (options?.lecturerGraded && typeof options.openEndedScore === 'number') {
      return {
        earned: options.openEndedScore,
        max,
        isGradable: true,
        isCorrect: null,
        awaitingGrading: false,
      };
    }
    return {
      earned: 0,
      max,
      isGradable: true,
      isCorrect: null,
      awaitingGrading: true,
    };
  }
  const earned = scoreLiveAnswers([element], { [element.id]: answer });
  const isCorrect = earned === max;
  return { earned, max, isGradable: true, isCorrect, awaitingGrading: false };
}

export interface PerActivityStatRow {
  element: ActivityElement;
  index: number;
  required: boolean;
  completedCount: number;
  totalStudents: number;
  averageScore: number | null;
  maxPoints: number;
  awaitingGrading: boolean;
}

/** Aggregate lecturer "Per kegiatan" completion count and average score per element. */
export function computePerActivityStats(
  elements: ActivityElement[],
  attempts: Record<string, LiveStudentAttempt>,
  totalStudents: number
): PerActivityStatRow[] {
  const attemptValues = Object.values(attempts);
  const openScoresByAttempt = attemptValues.map((att) => computeOpenEndedElementScores(elements, att));

  return elements.map((element, index) => {
    const required = isElementRequired(element);
    const openEnded = isOpenEndedElement(element);
    let completedCount = 0;
    let scoreSum = 0;
    let scoredCount = 0;

    attemptValues.forEach((att, attIdx) => {
      const val = att.answers[element.id];
      const done = required ? isElementAnswered(element, val) : Boolean(att.checkedInAt);
      if (done) completedCount += 1;

      if (element.points > 0 && isElementAnswered(element, val)) {
        if (openEnded) {
          const openScore = openScoresByAttempt[attIdx][element.id];
          if (typeof openScore === 'number') {
            scoreSum += openScore;
            scoredCount += 1;
          }
        } else {
          scoreSum += scoreLiveAnswers([element], { [element.id]: val });
          scoredCount += 1;
        }
      }
    });

    const awaitingGrading = openEnded && element.points > 0 && completedCount > 0 && scoredCount === 0;

    return {
      element,
      index,
      required,
      completedCount,
      totalStudents,
      averageScore: scoredCount > 0 ? Math.round((scoreSum / scoredCount) * 10) / 10 : null,
      maxPoints: element.points,
      awaitingGrading,
    };
  });
}

export interface PerActivityGroupStatRow {
  group: ActivityGroup;
  index: number;
  required: boolean;
  completedCount: number;
  totalStudents: number;
  averageScore: number | null;
  maxPoints: number;
  awaitingGrading: boolean;
  elementRows: PerActivityStatRow[];
}

/**
 * Aggregate lecturer "Per activity" completion count and average score grouped by ActivityGroup,
 * while preserving per-element stat rows for expandable inspection.
 * Works identically for grouped sessions and legacy sessions (1 element per activity).
 */
export function computeGroupedPerActivityStats(
  elements: ActivityElement[],
  activitiesMeta: ActivityMeta[] | undefined | null,
  attempts: Record<string, LiveStudentAttempt>,
  totalStudents: number
): PerActivityGroupStatRow[] {
  const groups = groupIntoActivities(elements, activitiesMeta, { legacy: 'per-element' });
  const elementStats = computePerActivityStats(elements, attempts, totalStudents);
  const statByElementId = new Map(elementStats.map((row) => [row.element.id, row]));
  const attemptValues = Object.values(attempts);
  const openScoresByAttempt = attemptValues.map((att) => computeOpenEndedElementScores(elements, att));

  return groups.map((group, index) => {
    const elementRows = group.elements
      .map((el) => statByElementId.get(el.id))
      .filter((r): r is PerActivityStatRow => Boolean(r));

    const gradableElements = group.elements.filter((el) => el.points > 0);
    let completedCount = 0;
    let groupScoreSum = 0;
    let groupScoredCount = 0;

    attemptValues.forEach((att, attIdx) => {
      const done = group.required
        ? isActivityDone(group, att.answers)
        : Boolean(att.checkedInAt);
      if (done) completedCount += 1;

      if (gradableElements.length > 0) {
        let studentHasAnyScored = false;
        let studentGroupScore = 0;
        for (const el of gradableElements) {
          const val = att.answers[el.id];
          if (!isElementAnswered(el, val)) continue;
          if (isOpenEndedElement(el)) {
            const openScore = openScoresByAttempt[attIdx][el.id];
            if (typeof openScore === 'number') {
              studentGroupScore += openScore;
              studentHasAnyScored = true;
            }
          } else {
            studentGroupScore += scoreLiveAnswers([el], { [el.id]: val });
            studentHasAnyScored = true;
          }
        }
        if (studentHasAnyScored) {
          groupScoreSum += studentGroupScore;
          groupScoredCount += 1;
        }
      }
    });

    const awaitingGrading = elementRows.some((r) => r.awaitingGrading);

    return {
      group,
      index,
      required: group.required,
      completedCount,
      totalStudents,
      averageScore:
        groupScoredCount > 0 ? Math.round((groupScoreSum / groupScoredCount) * 10) / 10 : null,
      maxPoints: group.points,
      awaitingGrading,
      elementRows,
    };
  });
}

export type RosterAttendanceBadge = 'not_checked_in' | AttendanceStatus;

/** Derive a student's attendance badge from linked attendance record + live check-in timestamp. */
export function resolveStudentAttendanceStatus(params: {
  linkedStatus?: AttendanceStatus;
  attempt?: LiveStudentAttempt;
  startsAt: Date | null;
}): RosterAttendanceBadge {
  if (params.linkedStatus) return params.linkedStatus;
  if (!params.attempt) return 'not_checked_in';
  if (params.startsAt && ISO_TS_RE.test(params.attempt.checkedInAt)) {
    const checkedMs = Date.parse(params.attempt.checkedInAt);
    if (Number.isFinite(checkedMs) && checkedMs > params.startsAt.getTime()) {
      return 'late';
    }
  }
  return 'present';
}

function escapeCsvCell(value: string | number): string {
  const text = String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function formatElementAnswerForCsv(element: ActivityElement, answer: unknown): string {
  if (answer === undefined || answer === null || answer === '') return '';
  if (element.type === 'mcq' && typeof answer === 'number') {
    return element.options?.[answer] ?? String(answer);
  }
  if (element.type === 'multi_select' && Array.isArray(answer)) {
    return answer
      .map((idx) => (typeof idx === 'number' ? element.options?.[idx] ?? String(idx) : String(idx ?? '')))
      .join('; ');
  }
  if (element.type === 'categorize' && typeof answer === 'object' && !Array.isArray(answer)) {
    const catById = new Map((element.categories ?? []).map((c) => [c.id, c.label]));
    const itemById = new Map((element.categorizeItems ?? []).map((it) => [it.id, it.text]));
    return Object.entries(answer as Record<string, unknown>)
      .map(([itemId, catId]) => `${itemById.get(itemId) ?? itemId}=${catById.get(String(catId)) ?? String(catId ?? '')}`)
      .join('; ');
  }
  if (element.type === 'hotspot' && typeof answer === 'object' && !Array.isArray(answer)) {
    const rec = answer as Record<string, unknown>;
    if (typeof rec.xPct === 'number' && typeof rec.yPct === 'number') {
      return `(${Math.round(rec.xPct)}%, ${Math.round(rec.yPct)}%)`;
    }
  }
  if (element.type === 'file_upload' && typeof answer === 'object' && !Array.isArray(answer)) {
    const rec = answer as Record<string, unknown>;
    if (typeof rec.fileName === 'string') return rec.fileName;
  }
  if (element.type === 'read_confirm') {
    return answer === true ? 'Confirmed' : '';
  }
  if (Array.isArray(answer)) {
    return answer.map((v) => String(v ?? '')).join('; ');
  }
  if (typeof answer === 'object') {
    return Object.entries(answer as Record<string, unknown>)
      .map(([k, v]) => `${k}=${String(v ?? '')}`)
      .join('; ');
  }
  return String(answer);
}

/** Build an RFC-4180 CSV summary for lecturer "Unduh rekap (CSV)". */
export function buildLiveClassCsv(params: {
  session: LiveClassSession;
  students: StudentProfile[];
  attendanceMap?: Record<string, AttendanceStatus>;
  startsAt: Date | null;
  statusLabels: Record<RosterAttendanceBadge, string>;
  submissionLabels: { submitted: string; saved: string; notStarted: string };
  headers: string[];
  activityHeader?: string;
}): string {
  const {
    session,
    students,
    attendanceMap,
    startsAt,
    statusLabels,
    submissionLabels,
    headers,
    activityHeader = 'Activity',
  } = params;
  const groups = groupIntoActivities(session.elements, session.activities, {
    legacy: 'per-element',
  });
  // Same definition as the monitor: progress counts activities that must be completed
  // (or all of them when the class only has material).
  const progressGroups = groups.some((g) => g.required) ? groups.filter((g) => g.required) : groups;
  const totalActivities = progressGroups.length;
  const totalPoints = session.elements.reduce((acc, el) => acc + el.points, 0);

  const groupTitleByElementId = new Map<string, string>();
  for (const g of groups) {
    for (const el of g.elements) {
      groupTitleByElementId.set(el.id, g.title);
    }
  }

  const elementHeaders = session.elements.map((el) => {
    const actTitle = groupTitleByElementId.get(el.id);
    if (actTitle && actTitle !== el.title) {
      return `${actTitle} — ${el.title}`;
    }
    return el.title;
  });

  const rows: string[][] = [[...headers, activityHeader, ...elementHeaders]];
  for (const stu of students) {
    const att = session.attempts[stu.id];
    const badge = resolveStudentAttendanceStatus({
      linkedStatus: attendanceMap?.[stu.id],
      attempt: att,
      startsAt,
    });
    const doneActivities = att
      ? progressGroups.filter((g) => isActivityDone(g, att.answers)).length
      : 0;
    const subState = !att
      ? submissionLabels.notStarted
      : att.submittedAt
      ? submissionLabels.submitted
      : submissionLabels.saved;
    const scoreText = att?.score !== undefined ? `${att.score}/100` : '';
    const activitySummary = groups
      .map((g) => {
        if (!att) return `${g.index + 1}. ${g.title}`;
        if (!g.required) return `${g.index + 1}. ${g.title}`;
        return `${g.index + 1}. ${g.title} [${isActivityDone(g, att.answers) ? 'OK' : '-'}]`;
      })
      .join(' | ');
    const elementCells = session.elements.map((el) =>
      att ? formatElementAnswerForCsv(el, att.answers[el.id]) : ''
    );

    rows.push([
      stu.nim,
      stu.name,
      statusLabels[badge],
      att ? formatJakartaTime24(att.checkedInAt) : '-',
      att ? formatJakartaTime24(att.lastSavedAt) : '-',
      `${doneActivities}/${totalActivities}`,
      subState,
      scoreText,
      activitySummary,
      ...elementCells,
    ]);
  }

  return '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}
