import type {
  AcademicTerm,
  Announcement,
  Assignment,
  AttendanceSession,
  ClassMeeting,
  Course,
  CourseSection,
  GradebookColumn,
  GradebookEntry,
  LiveClassSession,
  Submission,
} from '../types/lms.ts';
import type { GradeNotification } from './notifications.ts';
import {
  addDaysIso,
  formatMinutesToHHMM,
  hasConfiguredMeeting,
  isValidIsoDate,
  parseTimeToMinutes,
} from './calendarLayout.ts';
import { diffDaysIso, isoWeekday1To7 } from './academicSchedule.ts';
import { computeAttendancePercentage } from './gradebook.ts';

// ==========================================
// 1. COVER IMAGE & TERM NORMALIZATION
// ==========================================

const STOCK_PLACEHOLDER_PATTERNS: readonly RegExp[] = [
  /\/src\/assets\/images\/course_data_science_/i,
  /\/src\/assets\/images\/course_world_history_/i,
  /\/src\/assets\/images\/course_cognitive_psych_/i,
  /\/src\/assets\/images\/course_microeconomics_/i,
  /\/assets\/course_(data_science|world_history|cognitive_psych|microeconomics)_/i,
];

/**
 * Returns true only when a course has a real custom cover image (e.g. uploaded thumbnail),
 * filtering out empty strings and the bundled stock placeholder images.
 */
export function isCustomCoverImage(coverImage?: string | null): boolean {
  if (!coverImage || typeof coverImage !== 'string') return false;
  const trimmed = coverImage.trim();
  if (!trimmed) return false;
  return !STOCK_PLACEHOLDER_PATTERNS.some((re) => re.test(trimmed));
}

/**
 * Normalizes a linked AcademicTerm or inconsistent free-text `course.semester`
 * (e.g., "Fall 2026", "Semester Ganjil 2026/2027", "Genap 2026-2027") into a consistent
 * display label like "Ganjil 2026/2027" or "Genap 2026/2027".
 */
export function normalizeSemesterLabel(
  term?: Pick<AcademicTerm, 'name' | 'academicYear' | 'semester'> | null,
  semesterText?: string | null
): string {
  if (term) {
    const trimmedName = term.name?.trim();
    if (trimmedName) return trimmedName;
    const sem = term.semester === 'genap' ? 'Genap' : 'Ganjil';
    return term.academicYear ? `${sem} ${term.academicYear.trim()}` : sem;
  }

  const raw = (semesterText ?? '').trim().replace(/\s+/g, ' ');
  if (!raw) return '';

  const isGanjil = /\b(ganjil|odd|fall|autumn|gasal)\b/i.test(raw);
  const isGenap = /\b(genap|even|spring)\b/i.test(raw);

  const pairMatch = /(\d{4})\s*[/\-]\s*(\d{4})/.exec(raw);
  if (pairMatch) {
    const pair = `${pairMatch[1]}/${pairMatch[2]}`;
    if (isGanjil) return `Ganjil ${pair}`;
    if (isGenap) return `Genap ${pair}`;
    return raw.replace(/\s*-\s*/, '/');
  }

  const singleYearMatch = /\b(20\d{2})\b/.exec(raw);
  if (singleYearMatch) {
    const year = Number(singleYearMatch[1]);
    if (isGanjil) return `Ganjil ${year}/${year + 1}`;
    if (isGenap) return `Genap ${year - 1}/${year}`;
  }

  if (isGanjil) return 'Ganjil';
  if (isGenap) return 'Genap';
  return raw;
}

export interface CourseTermOption {
  key: string;
  label: string;
}

export function getCourseTermOption(
  course: Pick<Course, 'termId' | 'semester'>,
  termsById: ReadonlyMap<string, AcademicTerm>
): CourseTermOption | null {
  const linked = course.termId ? termsById.get(course.termId) ?? null : null;
  if (linked) {
    return {
      key: `term:${linked.id}`,
      label: normalizeSemesterLabel(linked, course.semester),
    };
  }
  const normalized = normalizeSemesterLabel(null, course.semester);
  if (!normalized) return null;
  return {
    key: `sem:${normalized.toLowerCase()}`,
    label: normalized,
  };
}

/**
 * Formats a course's display semester/term label from its linked AcademicTerm when available,
 * falling back to normalized `course.semester`.
 */
export function formatCourseTerm(
  course: Pick<Course, 'termId' | 'semester'>,
  terms: ReadonlyMap<string, AcademicTerm> | readonly AcademicTerm[]
): string {
  const linked = course.termId
    ? terms instanceof Map
      ? terms.get(course.termId) ?? null
      : (terms as readonly AcademicTerm[]).find((t) => t.id === course.termId) ?? null
    : null;
  return normalizeSemesterLabel(linked, course.semester);
}

/**
 * Returns local calendar date as YYYY-MM-DD for browser callers.
 * Pure functions in this module always take `today` explicitly.
 */
export function todayIsoLocal(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// ==========================================
// 2. PLAN PROGRESS & NEXT CLASS
// ==========================================

export type PlanProgressKind = 'no_dates' | 'upcoming' | 'in_progress';

export interface PlanProgressResult {
  kind: PlanProgressKind;
  currentWeek: number;
  totalWeeks: number;
  percent: number;
  daysUntilStart: number | null;
}

type PlanRowLike = Pick<CourseSection, 'week' | 'date'> & {
  title?: string;
  topic?: string;
};

/**
 * Computes course progress from dated weekly plan rows relative to `today` (YYYY-MM-DD):
 * - No valid dates -> `kind: 'no_dates'` (caller hides progress bar)
 * - Today is before the earliest plan date -> `kind: 'upcoming'` with `daysUntilStart`
 * - Otherwise -> week index of the most recent plan date on or before `today`, over total plan rows.
 */
export function planProgress(
  planRows: ReadonlyArray<PlanRowLike>,
  today: string
): PlanProgressResult {
  const totalWeeks = planRows.length;
  if (totalWeeks === 0 || !isValidIsoDate(today)) {
    return {
      kind: 'no_dates',
      currentWeek: 0,
      totalWeeks,
      percent: 0,
      daysUntilStart: null,
    };
  }

  const indexed = planRows.map((row, idx) => ({
    row,
    order: idx + 1,
    date: typeof row.date === 'string' && isValidIsoDate(row.date.trim()) ? row.date.trim() : null,
  }));

  const dated = indexed
    .filter((item): item is typeof item & { date: string } => item.date !== null)
    .sort((a, b) => a.date.localeCompare(b.date) || a.row.week - b.row.week || a.order - b.order);

  if (dated.length === 0) {
    return {
      kind: 'no_dates',
      currentWeek: 0,
      totalWeeks,
      percent: 0,
      daysUntilStart: null,
    };
  }

  const first = dated[0];
  if (today < first.date) {
    return {
      kind: 'upcoming',
      currentWeek: 0,
      totalWeeks,
      percent: 0,
      daysUntilStart: Math.max(1, diffDaysIso(today, first.date)),
    };
  }

  let latest = first;
  for (const item of dated) {
    if (item.date <= today) {
      latest = item;
    } else {
      break;
    }
  }

  const rawWeek =
    typeof latest.row.week === 'number' && Number.isFinite(latest.row.week) && latest.row.week > 0
      ? Math.round(latest.row.week)
      : latest.order;
  const currentWeek = Math.min(totalWeeks, Math.max(1, rawWeek));
  const percent = Math.min(100, Math.max(0, Math.round((currentWeek / totalWeeks) * 100)));

  return {
    kind: 'in_progress',
    currentWeek,
    totalWeeks,
    percent,
    daysUntilStart: null,
  };
}

export interface NextClassResult {
  date: string; // YYYY-MM-DD
  weekdayIso: number; // 1 = Monday .. 7 = Sunday
  isToday: boolean;
  daysAway: number;
  week: number;
  title: string;
  startTime: string | null;
  endTime: string | null;
  room: string | null;
}

/**
 * Returns the next scheduled class meeting from dated weekly plan rows on or after `today`,
 * enriched with time and room from `meeting` when configured. Returns null if none remain.
 */
export function nextClass(
  planRows: ReadonlyArray<PlanRowLike>,
  meeting: Partial<ClassMeeting> | null | undefined,
  today: string
): NextClassResult | null {
  if (!isValidIsoDate(today) || planRows.length === 0) return null;

  const upcoming = planRows
    .map((row) => ({
      row,
      date: typeof row.date === 'string' && isValidIsoDate(row.date.trim()) ? row.date.trim() : null,
    }))
    .filter((item): item is { row: PlanRowLike; date: string } => item.date !== null && item.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.row.week - b.row.week);

  if (upcoming.length === 0) return null;

  const normalizeMeetingTime = (raw: unknown): string | null => {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = parseTimeToMinutes(trimmed);
    return parsed !== null ? formatMinutesToHHMM(parsed) : trimmed;
  };
  const next = upcoming[0];
  const startTime = normalizeMeetingTime(meeting?.startTime);
  const endTime = normalizeMeetingTime(meeting?.endTime);
  const room = typeof meeting?.room === 'string' && meeting.room.trim() ? meeting.room.trim() : null;

  return {
    date: next.date,
    weekdayIso: isoWeekday1To7(next.date),
    isToday: next.date === today,
    daysAway: Math.max(0, diffDaysIso(today, next.date)),
    week: next.row.week,
    title: (next.row.title || next.row.topic || '').trim(),
    startTime,
    endTime,
    room,
  };
}

// ==========================================
// 3. LECTURER GRADING, ATTENDANCE & ATTENTION
// ==========================================

export type GradingSummaryKind = 'waiting_to_grade' | 'drafts_unreleased' | 'all_clear';

export interface GradingSummaryResult {
  kind: GradingSummaryKind;
  waitingToGradeCount: number;
  draftUnreleasedCount: number;
  releasedSubmissionCount: number;
  unpublishedColumnsWithScoresCount: number;
  hasUnreleasedScores: boolean;
  totalAttentionCount: number;
}

export function gradingSummary(input: {
  courseId: string;
  assignments?: ReadonlyArray<Pick<Assignment, 'id' | 'courseId'>>;
  submissions: ReadonlyArray<
    Pick<Submission, 'id' | 'courseId' | 'assignmentId' | 'status' | 'score' | 'overrideScore' | 'released'>
  >;
  gradebookColumns: ReadonlyArray<
    Pick<GradebookColumn, 'id' | 'courseId' | 'sourceType' | 'sourceId' | 'published'>
  >;
  gradebookEntries?: ReadonlyArray<
    Pick<GradebookEntry, 'courseId' | 'columnId' | 'score' | 'status'>
  >;
  liveSessions?: ReadonlyArray<
    Pick<LiveClassSession, 'id' | 'courseId' | 'status' | 'resultsReleasedAt' | 'attempts'>
  >;
}): GradingSummaryResult {
  const {
    courseId,
    submissions,
    gradebookColumns,
    gradebookEntries = [],
    liveSessions = [],
  } = input;

  const courseSubs = submissions.filter((s) => s.courseId === courseId);
  const courseCols = gradebookColumns.filter((c) => c.courseId === courseId);
  const courseEntries = gradebookEntries.filter((e) => e.courseId === courseId);
  const courseLive = liveSessions.filter(
    (s) => s.courseId === courseId && s.status !== 'draft' && s.status !== 'cancelled'
  );

  let waitingToGradeCount = 0;
  let draftUnreleasedCount = 0;
  let releasedSubmissionCount = 0;

  const assignmentsWithGradedSubs = new Set<string>();
  const assignmentsWithDraftSubs = new Set<string>();

  for (const sub of courseSubs) {
    if (sub.status === 'submitted') {
      waitingToGradeCount += 1;
    } else if (sub.status === 'graded') {
      assignmentsWithGradedSubs.add(sub.assignmentId);
      if (sub.released) {
        releasedSubmissionCount += 1;
      } else {
        draftUnreleasedCount += 1;
        assignmentsWithDraftSubs.add(sub.assignmentId);
      }
    }
  }

  // Persisted unpublished gradebook columns that contain at least one score
  const entryCountByCol = new Map<string, number>();
  for (const entry of courseEntries) {
    if (entry.score !== null && entry.status !== 'excused') {
      entryCountByCol.set(entry.columnId, (entryCountByCol.get(entry.columnId) ?? 0) + 1);
    }
  }

  const persistedSourceKeys = new Set<string>();
  let unpublishedColumnsWithScoresCount = 0;
  const countedItems = new Set<string>();

  for (const col of courseCols) {
    if (col.sourceType !== 'manual' && col.sourceId) {
      persistedSourceKeys.add(`${col.sourceType}:${col.sourceId}`);
    }
    if (col.published) continue;

    let hasScores = (entryCountByCol.get(col.id) ?? 0) > 0;
    if (!hasScores && col.sourceType === 'assignment' && col.sourceId) {
      hasScores = assignmentsWithGradedSubs.has(col.sourceId);
    }
    if (!hasScores && col.sourceType === 'live_session' && col.sourceId) {
      const sess = courseLive.find((l) => l.id === col.sourceId);
      if (sess) {
        hasScores = Object.values(sess.attempts ?? {}).some(
          (a) => typeof a.score === 'number' && Number.isFinite(a.score)
        );
      }
    }
    // The same task has a column in each class's grade book; it is still one thing to publish.
    const itemKey = col.sourceType !== 'manual' && col.sourceId ? `${col.sourceType}:${col.sourceId}` : col.id;
    if (hasScores && !countedItems.has(itemKey)) {
      countedItems.add(itemKey);
      unpublishedColumnsWithScoresCount += 1;
    }
  }

  // Also check virtual (not yet persisted as gradebook_columns) assignments with draft grades
  for (const assignmentId of assignmentsWithDraftSubs) {
    if (!persistedSourceKeys.has(`assignment:${assignmentId}`)) {
      unpublishedColumnsWithScoresCount += 1;
    }
  }

  // Also check virtual live sessions with unreleased scored attempts
  for (const sess of courseLive) {
    if (sess.resultsReleasedAt) continue;
    if (persistedSourceKeys.has(`live_session:${sess.id}`)) continue;
    const hasScoredAttempt = Object.values(sess.attempts ?? {}).some(
      (a) => typeof a.score === 'number' && Number.isFinite(a.score)
    );
    if (hasScoredAttempt) {
      unpublishedColumnsWithScoresCount += 1;
    }
  }

  const hasUnreleasedScores =
    draftUnreleasedCount > 0 || unpublishedColumnsWithScoresCount > 0;

  const kind: GradingSummaryKind =
    waitingToGradeCount > 0
      ? 'waiting_to_grade'
      : hasUnreleasedScores
      ? 'drafts_unreleased'
      : 'all_clear';

  return {
    kind,
    waitingToGradeCount,
    draftUnreleasedCount,
    releasedSubmissionCount,
    unpublishedColumnsWithScoresCount,
    hasUnreleasedScores,
    totalAttentionCount: waitingToGradeCount + draftUnreleasedCount,
  };
}

export interface ClassAttendanceCount {
  sectionId: string;
  sectionName: string;
  recordedPastCount: number;
  pastMeetingsCount: number;
  missingPastCount: number;
  totalRecordedSessions: number;
}

export interface AttendanceSummaryResult {
  hasClasses: boolean;
  pastMeetingsCount: number;
  totalPlannedMeetingsCount: number;
  recordedPastCount: number;
  totalRecordedSessions: number;
  missingPastDates: string[];
  hasMissingPastAttendance: boolean;
  perClass: ClassAttendanceCount[];
}

export function attendanceSummary(input: {
  courseId: string;
  planRows: ReadonlyArray<Pick<CourseSection, 'week' | 'date'>>;
  attendanceSessions: ReadonlyArray<
    Pick<AttendanceSession, 'id' | 'courseId' | 'date' | 'sectionId'>
  >;
  courseSections?: ReadonlyArray<{ id: string; name: string; sortOrder?: number }>;
  today: string;
}): AttendanceSummaryResult {
  const {
    courseId,
    planRows,
    attendanceSessions,
    courseSections = [],
    today,
  } = input;

  const validPlanDates = Array.from(
    new Set(
      planRows
        .map((r) => (typeof r.date === 'string' ? r.date.trim() : ''))
        .filter((d) => isValidIsoDate(d))
    )
  ).sort((a, b) => a.localeCompare(b));

  const pastPlanDates = isValidIsoDate(today)
    ? validPlanDates.filter((d) => d < today)
    : [];

  const courseAtt = attendanceSessions.filter((s) => s.courseId === courseId);

  const wholeCourseDates = new Set<string>();
  const datesBySectionId = new Map<string, Set<string>>();
  const allRecordedDates = new Set<string>();

  for (const sess of courseAtt) {
    const d = typeof sess.date === 'string' ? sess.date.trim() : '';
    if (!isValidIsoDate(d)) continue;
    allRecordedDates.add(d);
    if (!sess.sectionId) {
      wholeCourseDates.add(d);
    } else {
      const set = datesBySectionId.get(sess.sectionId) ?? new Set<string>();
      set.add(d);
      datesBySectionId.set(sess.sectionId, set);
    }
  }

  const sortedSections = [...courseSections].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name)
  );

  if (sortedSections.length === 0) {
    const missingPastDates = pastPlanDates.filter((d) => !allRecordedDates.has(d));
    const recordedPastCount = pastPlanDates.length - missingPastDates.length;
    return {
      hasClasses: false,
      pastMeetingsCount: pastPlanDates.length,
      totalPlannedMeetingsCount: validPlanDates.length,
      recordedPastCount,
      totalRecordedSessions: courseAtt.length,
      missingPastDates,
      hasMissingPastAttendance: missingPastDates.length > 0,
      perClass: [],
    };
  }

  const missingDateSet = new Set<string>();
  const perClass: ClassAttendanceCount[] = sortedSections.map((sec) => {
    const secDates = datesBySectionId.get(sec.id) ?? new Set<string>();
    let recordedPast = 0;
    for (const d of pastPlanDates) {
      if (wholeCourseDates.has(d) || secDates.has(d)) {
        recordedPast += 1;
      } else {
        missingDateSet.add(d);
      }
    }
    const totalRecordedForSec = courseAtt.filter(
      (s) => !s.sectionId || s.sectionId === sec.id
    ).length;
    return {
      sectionId: sec.id,
      sectionName: sec.name,
      recordedPastCount: recordedPast,
      pastMeetingsCount: pastPlanDates.length,
      missingPastCount: Math.max(0, pastPlanDates.length - recordedPast),
      totalRecordedSessions: totalRecordedForSec,
    };
  });

  const missingPastDates = Array.from(missingDateSet).sort((a, b) => a.localeCompare(b));
  const recordedPastCount = pastPlanDates.length - missingPastDates.length;

  return {
    hasClasses: true,
    pastMeetingsCount: pastPlanDates.length,
    totalPlannedMeetingsCount: validPlanDates.length,
    recordedPastCount,
    totalRecordedSessions: courseAtt.length,
    missingPastDates,
    hasMissingPastAttendance: missingPastDates.length > 0,
    perClass,
  };
}

export type CourseAttentionReason =
  | 'waiting_to_grade'
  | 'unreleased_grades'
  | 'missing_attendance';

export interface CourseNeedsAttentionResult {
  needsAttention: boolean;
  reasons: CourseAttentionReason[];
}

export function courseNeedsAttention(input: {
  grading: Pick<GradingSummaryResult, 'waitingToGradeCount' | 'hasUnreleasedScores'>;
  attendance: Pick<AttendanceSummaryResult, 'hasMissingPastAttendance'>;
}): CourseNeedsAttentionResult {
  const reasons: CourseAttentionReason[] = [];
  if (input.grading.waitingToGradeCount > 0) reasons.push('waiting_to_grade');
  if (input.grading.hasUnreleasedScores) reasons.push('unreleased_grades');
  if (input.attendance.hasMissingPastAttendance) reasons.push('missing_attendance');
  return {
    needsAttention: reasons.length > 0,
    reasons,
  };
}

// ==========================================
// 4. CLASS ENROLLMENT BREAKDOWN
// ==========================================

export interface CourseClassBreakdown {
  hasClasses: boolean;
  classes: Array<{ id: string; name: string; count: number }>;
  unassignedCount: number;
  totalStudents: number;
}

export function getCourseClassBreakdown(input: {
  enrolledCount: number;
  courseSections?: ReadonlyArray<{ id: string; name: string; sortOrder?: number }>;
  studentSections?: Readonly<Record<string, { sectionId: string; sectionName: string }>>;
}): CourseClassBreakdown {
  const { enrolledCount, courseSections = [], studentSections = {} } = input;
  const safeEnrolled = Math.max(0, enrolledCount || 0);

  if (courseSections.length === 0) {
    return {
      hasClasses: false,
      classes: [],
      unassignedCount: 0,
      totalStudents: safeEnrolled,
    };
  }

  const countBySectionId = new Map<string, number>();
  let assignedTotal = 0;
  for (const assignment of Object.values(studentSections)) {
    if (!assignment?.sectionId) continue;
    countBySectionId.set(
      assignment.sectionId,
      (countBySectionId.get(assignment.sectionId) ?? 0) + 1
    );
    assignedTotal += 1;
  }

  const sorted = [...courseSections].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name)
  );
  const classes = sorted.map((sec) => ({
    id: sec.id,
    name: sec.name,
    count: countBySectionId.get(sec.id) ?? 0,
  }));

  const totalStudents = Math.max(safeEnrolled, assignedTotal);
  const unassignedCount = Math.max(0, totalStudents - assignedTotal);

  return {
    hasClasses: true,
    classes,
    unassignedCount,
    totalStudents,
  };
}

// ==========================================
// 5. BASIC PAST-COURSE CHECK (PRE-PART B)
// ==========================================

export const DEFAULT_PAST_GRACE_DAYS = 14;

/**
 * Derives whether a course is past its teaching window using ISO YYYY-MM-DD comparison:
 * - If linked term has a valid `endDate`: past when `endDate + graceDays < today`
 * - Else if dated weekly plan rows exist: past when `lastPlanDate + graceDays < today`
 * - Else: false (current)
 */
export function isCoursePastBySchedule(input: {
  term?: Pick<AcademicTerm, 'endDate'> | null;
  planRows: ReadonlyArray<Pick<CourseSection, 'date'>>;
  today: string;
  graceDays?: number;
}): boolean {
  const { term, planRows, today, graceDays = DEFAULT_PAST_GRACE_DAYS } = input;
  if (!isValidIsoDate(today)) return false;

  if (term?.endDate && isValidIsoDate(term.endDate)) {
    return addDaysIso(term.endDate, graceDays) < today;
  }

  const validDates = planRows
    .map((r) => (typeof r.date === 'string' ? r.date.trim() : ''))
    .filter((d) => isValidIsoDate(d))
    .sort((a, b) => a.localeCompare(b));

  if (validDates.length > 0) {
    const lastDate = validDates[validDates.length - 1];
    return addDaysIso(lastDate, graceDays) < today;
  }

  return false;
}

// ==========================================
// 6. STUDENT-SAFE CARD SUMMARY
// ==========================================

export interface StudentNextDeadline {
  assignmentId: string;
  title: string;
  dueDate: string;
  dueTime: string;
  daysUntil: number;
}

export interface StudentLatestReleasedGrade {
  assignmentId: string;
  title: string;
  score: number;
  maxPoints: number;
  percentage: number;
  releasedAt: string | null;
}

export interface StudentCardSummaryResult {
  progress: PlanProgressResult;
  nextClass: NextClassResult | null;
  enrolledClassName: string | null;
  openRevisionRequestsCount: number;
  nextOpenDeadline: StudentNextDeadline | null;
  dueWithin7DaysCount: number;
  latestReleasedGrade: StudentLatestReleasedGrade | null;
  hasSubmittedAwaitingRelease: boolean;
  attendancePublished: boolean;
  attendancePct: number | null;
  newItemsCount: number;
}

function parseTimestampMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Pure student-safe summary for a single course card.
 * Strict privacy guarantees:
 * - Never reads or returns scores from submissions where `released !== true`.
 * - Never computes or returns attendance percentage unless the course's attendance
 *   gradebook column has `published === true`.
 * - Only inspects records belonging to `studentId`.
 */
export function studentCardSummary(input: {
  course: Pick<Course, 'id' | 'sections' | 'meeting'>;
  studentId: string;
  assignments: ReadonlyArray<
    Pick<Assignment, 'id' | 'courseId' | 'title' | 'dueDate' | 'dueTime' | 'points' | 'published'>
  >;
  submissions: ReadonlyArray<
    Pick<
      Submission,
      | 'id'
      | 'courseId'
      | 'assignmentId'
      | 'studentId'
      | 'status'
      | 'score'
      | 'overrideScore'
      | 'released'
      | 'releasedAt'
      | 'gradedAt'
      | 'submittedAt'
      | 'feedback'
      | 'feedbackReadAt'
      | 'revisionRequests'
    >
  >;
  attendance: ReadonlyArray<AttendanceSession>;
  gradebookColumns: ReadonlyArray<
    Pick<GradebookColumn, 'id' | 'courseId' | 'sourceType' | 'published'>
  >;
  announcements: ReadonlyArray<Pick<Announcement, 'id' | 'courseId' | 'unread'>>;
  notifications?: ReadonlyArray<
    Pick<GradeNotification, 'id' | 'kind' | 'courseId' | 'targetId' | 'seenAt' | 'unavailable'>
  >;
  enrolledClassName?: string | null;
  enrolledClassMeeting?: Partial<ClassMeeting> | null;
  today: string;
}): StudentCardSummaryResult {
  const {
    course,
    studentId,
    assignments,
    submissions,
    attendance,
    gradebookColumns,
    announcements,
    notifications = [],
    enrolledClassName = null,
    enrolledClassMeeting = null,
    today,
  } = input;

  const planRows = course.sections ?? [];
  const progress = planProgress(planRows, today);
  const effectiveMeeting = hasConfiguredMeeting(enrolledClassMeeting)
    ? enrolledClassMeeting
    : course.meeting;
  const upcomingClass = nextClass(planRows, effectiveMeeting, today);

  const courseAsgs = assignments.filter((a) => a.courseId === course.id && a.published !== false);
  const asgById = new Map(courseAsgs.map((a) => [a.id, a]));
  const studentSubs = submissions.filter(
    (s) => s.courseId === course.id && s.studentId === studentId
  );
  const subByAsgId = new Map(studentSubs.map((s) => [s.assignmentId, s]));

  // Open revision requests
  const revisionAssignmentIds = new Set<string>();
  let openRevisionRequestsCount = 0;
  for (const sub of studentSubs) {
    const openRevs = (sub.revisionRequests ?? []).filter((r) => r.status === 'open');
    if (openRevs.length > 0) {
      openRevisionRequestsCount += openRevs.length;
      revisionAssignmentIds.add(sub.assignmentId);
    }
  }

  // Next open deadline & assignments due within 7 days
  const sevenDaysOut = isValidIsoDate(today) ? addDaysIso(today, 7) : '';
  let dueWithin7DaysCount = 0;
  const openUpcomingDeadlines: StudentNextDeadline[] = [];

  for (const asg of courseAsgs) {
    const sub = subByAsgId.get(asg.id);
    const alreadySubmitted = sub && (sub.status === 'submitted' || sub.status === 'graded');
    if (alreadySubmitted) continue;

    const due = typeof asg.dueDate === 'string' ? asg.dueDate.trim() : '';
    if (!isValidIsoDate(due) || !isValidIsoDate(today)) continue;

    if (due >= today) {
      const daysUntil = diffDaysIso(today, due);
      openUpcomingDeadlines.push({
        assignmentId: asg.id,
        title: asg.title,
        dueDate: due,
        dueTime: (asg.dueTime ?? '').trim(),
        daysUntil,
      });
      if (due <= sevenDaysOut) {
        dueWithin7DaysCount += 1;
      }
    }
  }

  openUpcomingDeadlines.sort(
    (a, b) => a.dueDate.localeCompare(b.dueDate) || a.dueTime.localeCompare(b.dueTime)
  );
  const nextOpenDeadline = openUpcomingDeadlines[0] ?? null;

  // Latest released grade (NEVER reads unreleased grades)
  let latestReleasedGrade: StudentLatestReleasedGrade | null = null;
  let latestReleasedTs = -1;
  let hasSubmittedAwaitingRelease = false;

  for (const sub of studentSubs) {
    if (sub.status === 'submitted' || (sub.status === 'graded' && !sub.released)) {
      hasSubmittedAwaitingRelease = true;
      continue;
    }
    if (!sub.released || sub.status !== 'graded') continue;

    const effScore =
      typeof sub.overrideScore === 'number' && Number.isFinite(sub.overrideScore)
        ? sub.overrideScore
        : typeof sub.score === 'number' && Number.isFinite(sub.score)
        ? sub.score
        : null;
    if (effScore === null) continue;

    const asg = asgById.get(sub.assignmentId);
    const maxPoints = asg && asg.points > 0 ? asg.points : 100;
    const ts = parseTimestampMs(sub.releasedAt ?? sub.gradedAt ?? sub.submittedAt);

    if (!latestReleasedGrade || ts >= latestReleasedTs) {
      latestReleasedTs = ts;
      latestReleasedGrade = {
        assignmentId: sub.assignmentId,
        title: asg?.title ?? '',
        score: effScore,
        maxPoints,
        percentage: Math.round((effScore / maxPoints) * 100),
        releasedAt: sub.releasedAt ?? sub.gradedAt ?? null,
      };
    }
  }

  // Attendance: ONLY shown when attendance gradebook column is published
  const attendancePublished = gradebookColumns.some(
    (col) =>
      col.courseId === course.id &&
      col.sourceType === 'attendance' &&
      col.published === true
  );
  const courseAttendance = attendance.filter((a) => a.courseId === course.id);
  const attendancePct = attendancePublished
    ? computeAttendancePercentage(courseAttendance, studentId)
    : null;

  // New / unopened items count (deduplicated across announcements, notifications, unread feedback, open revisions)
  const unreadAnnouncements = announcements.filter(
    (a) => a.courseId === course.id && a.unread
  ).length;

  const unseenCourseNotifs = notifications.filter(
    (n) => n.courseId === course.id && !n.seenAt && !n.unavailable
  );
  const unseenNotifAssignmentIds = new Set(
    unseenCourseNotifs
      .filter((n) => n.kind === 'grade_released')
      .map((n) => n.targetId)
  );

  let unreadFeedbackCount = 0;
  for (const sub of studentSubs) {
    if (
      sub.released &&
      sub.feedback &&
      sub.feedback.trim().length > 0 &&
      !sub.feedbackReadAt &&
      !unseenNotifAssignmentIds.has(sub.assignmentId)
    ) {
      unreadFeedbackCount += 1;
    }
  }

  let extraRevisionCount = 0;
  for (const asgId of revisionAssignmentIds) {
    if (!unseenNotifAssignmentIds.has(asgId)) {
      extraRevisionCount += 1;
    }
  }

  const newItemsCount =
    unreadAnnouncements +
    unseenCourseNotifs.length +
    unreadFeedbackCount +
    extraRevisionCount;

  const cleanClassName =
    typeof enrolledClassName === 'string' && enrolledClassName.trim()
      ? enrolledClassName.trim()
      : null;

  return {
    progress,
    nextClass: upcomingClass,
    enrolledClassName: cleanClassName,
    openRevisionRequestsCount,
    nextOpenDeadline,
    dueWithin7DaysCount,
    latestReleasedGrade,
    hasSubmittedAwaitingRelease,
    attendancePublished,
    attendancePct,
    newItemsCount,
  };
}
