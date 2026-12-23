import type {
  AssessmentComponent,
  Assignment,
  AttendanceSession,
  ClassGradebook,
  Course,
  GradebookColumn,
  GradebookColumnKind,
  GradebookColumnSourceType,
  GradebookCsvScope,
  GradebookEntry,
  GradebookEntryStatus,
  LiveClassSession,
  StudentProfile,
  Submission,
} from '../types/lms';
import { filterBySection, type SectionSelection } from './penilaianSort';

// ==========================================
// 1. INDONESIAN UNIVERSITY GRADING SCALE (UPI / DIKTI 9-TIER)
// ==========================================
/** How an empty score cell counts in the final grade. Course setting, default 'skip'. */
export type EmptyCellMode = 'skip' | 'zero';

export type IndonesianLetterGrade =
  | 'A'
  | 'A-'
  | 'B+'
  | 'B'
  | 'B-'
  | 'C+'
  | 'C'
  | 'D'
  | 'E';

export interface IndonesianGradeScaleEntry {
  letter: IndonesianLetterGrade;
  minPct: number;
  mutu: number;
  labelId: string;
  labelEn: string;
}

export const INDONESIAN_GRADE_SCALE: readonly IndonesianGradeScaleEntry[] = [
  { letter: 'A', minPct: 92, mutu: 4.0, labelId: 'Istimewa', labelEn: 'Excellent' },
  { letter: 'A-', minPct: 86, mutu: 3.7, labelId: 'Hampir Istimewa', labelEn: 'Very Good' },
  { letter: 'B+', minPct: 81, mutu: 3.4, labelId: 'Baik Sekali', labelEn: 'Good Plus' },
  { letter: 'B', minPct: 76, mutu: 3.0, labelId: 'Baik', labelEn: 'Good' },
  { letter: 'B-', minPct: 71, mutu: 2.7, labelId: 'Cukup Baik', labelEn: 'Above Average' },
  { letter: 'C+', minPct: 66, mutu: 2.4, labelId: 'Lebih dari Cukup', labelEn: 'Fair Plus' },
  { letter: 'C', minPct: 60, mutu: 2.0, labelId: 'Cukup', labelEn: 'Fair' },
  { letter: 'D', minPct: 55, mutu: 1.0, labelId: 'Kurang', labelEn: 'Poor' },
  { letter: 'E', minPct: 0, mutu: 0.0, labelId: 'Gagal', labelEn: 'Fail' },
] as const;

export function percentToIndonesianGrade(pct: number): IndonesianGradeScaleEntry {
  const safe = Number.isFinite(pct) ? pct : 0;
  for (const tier of INDONESIAN_GRADE_SCALE) {
    if (safe >= tier.minPct) return tier;
  }
  return INDONESIAN_GRADE_SCALE[INDONESIAN_GRADE_SCALE.length - 1];
}

// ==========================================
// 2. RESOLVED GRADEBOOK LEDGER TYPES
// ==========================================
export interface ResolvedGradebookColumn {
  /** Persisted DB ID if saved, or deterministic virtual ID (`vcol:...`) until persisted. */
  id: string;
  persistedId: string | null;
  courseId: string;
  /** Class whose grade book this column is in; null = students without a class, absent = whole course. */
  bookSectionId?: string | null;
  sourceType: GradebookColumnSourceType;
  sourceId: string | null;
  title: string;
  componentCode: string | null;
  kind: GradebookColumnKind;
  weight: number | null;
  maxPoints: number;
  bonusMax: number;
  attendanceCredit: number;
  sortOrder: number;
  published: boolean;
  locked: boolean;
  includeInTotal: boolean;
  dueDate: string | null;
  /** Explicit class scope from the source assignment or live session, or null for whole-course. */
  sectionId: string | null;
  /** Distinct non-null class sectionIds that participated in a live session, or null if not populated. */
  activeSectionIds: string[] | null;
  /** Number of graded/scored cells in this column that are still unpublished. */
  unreleasedCount: number;
}

export interface ResolvedGradebookCell {
  columnId: string;
  studentId: string;
  /** Effective numeric score shown in grid (null if ungraded or excused). */
  score: number | null;
  /** Underlying raw score from submission / live attempt / attendance before override. */
  sourceScore: number | null;
  maxPoints: number;
  status: GradebookEntryStatus;
  /** True when the cell is explicitly overridden via gradebook_entries or submission.overrideScore. */
  isOverridden: boolean;
  /** True when a submission exists waiting to be graded. */
  needsGrading: boolean;
  participated?: boolean;
  /** True when this cell is visible to students. */
  published: boolean;
  /** True when the column does not apply to this student's class (explicit other class or live session held only by other classes). */
  notApplicable?: boolean;
  note: string | null;
  /** Linked submission metadata for quick jump / feedback status. */
  submissionId: string | null;
  feedbackReadAt: string | null;
  feedbackActedOn: boolean;
  hasFeedback: boolean;
}

export interface ResolvedComponentSubtotal {
  componentCode: string;
  title: string;
  weight: number;
  /** Points-weighted percentage across scored non-excused items in this component, or null if none. */
  percentage: number | null;
  earnedPoints: number;
  possiblePoints: number;
  scoredCount: number;
  totalColumnCount: number;
}

export interface ResolvedStudentRow {
  student: StudentProfile;
  cellsByColumnId: Record<string, ResolvedGradebookCell>;
  componentSubtotals: Record<string, ResolvedComponentSubtotal>;
  /** Running course percentage (0..100, 1 decimal) across graded components/items, or null if none. */
  finalPercentage: number | null;
  letterGrade: IndonesianLetterGrade | null;
  mutu: number | null;
  /** Sum of RPS component weights that have at least one scored item for this student. */
  coveredWeightPct: number;
  /** Sum of all configured RPS component weights for the course. */
  configuredWeightPct: number;
  /** Count of cells with status 'missing' or unsubmitted past due. */
  missingCount: number;
  /** True when student has graded scores not yet published (safe boolean for student notice). */
  hasHiddenGraded: boolean;
  /** Final with empty cells ignored ('skip'). Same value as finalPercentage when the course mode is 'skip'. */
  finalPercentageSkip: number | null;
  letterGradeSkip: IndonesianLetterGrade | null;
  mutuSkip: number | null;
  /** Final with empty cells counted as 0 ('zero'), for columns somebody has scored. */
  finalPercentageZero: number | null;
  letterGradeZero: IndonesianLetterGrade | null;
  mutuZero: number | null;
}

export interface ResolvedComponentGroup {
  code: string;
  title: string;
  weight: number;
  isUnmapped: boolean;
  columns: ResolvedGradebookColumn[];
}

export interface CourseGradebookLedger {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  semester: string;
  calculationMode: 'rps_weighted' | 'points_fallback';
  configuredWeightPct: number;
  rpsWeightBalanced: boolean;
  components: AssessmentComponent[];
  groups: ResolvedComponentGroup[];
  columns: ResolvedGradebookColumn[];
  rows: ResolvedStudentRow[];
  /** Total unpublished graded cells across the course (lecturer view). */
  totalUnreleasedCount: number;
  /** Class average final percentage across students with a final score. */
  classAveragePct: number | null;
  /** Column ids where an empty, counted cell is zero-filled in the 'zero' final version. */
  zeroFillColumnIds: string[];
  /** Per-section list of column IDs that are not applicable to that section. */
  notApplicableColumnIdsBySection?: Record<string, string[]>;
}

export interface BuildCourseGradebookInput {
  course: Course;
  students: StudentProfile[];
  assignments: Assignment[];
  submissions: Submission[];
  liveSessions: LiveClassSession[];
  attendance: AttendanceSession[];
  persistedColumns: GradebookColumn[];
  persistedEntries: GradebookEntry[];
  viewerRole: 'dosen' | 'mahasiswa';
  viewerStudentId?: string;
  /** Classes that have their own grade book. Empty or absent = one book for the whole course. */
  classGradebooks?: readonly ClassGradebook[];
  /**
   * Which class's book to build; null = students without a class. When absent it follows the
   * viewer (student view) or the only student given.
   */
  bookSectionId?: string | null;
}

// ==========================================
// 3. HELPERS: COMPONENT INFERENCE & ATTENDANCE
// ==========================================
export const UNMAPPED_COMPONENT_CODE = '__UNMAPPED__';
export const ATTENDANCE_SOURCE_ID = '__attendance__';

export function makeVirtualColumnId(
  sourceType: GradebookColumnSourceType,
  sourceId: string | null
): string {
  return `vcol:${sourceType}:${sourceId ?? 'default'}`;
}

function normalizeToken(value: string | undefined | null): string {
  return (value ?? '').trim().toLowerCase();
}

/**
 * Matches a graded item (assignment, live session, attendance, or manual title)
 * to the best matching RPS AssessmentComponent code when no explicit mapping exists.
 */
export function inferRpsComponentCode(
  components: AssessmentComponent[],
  sourceType: GradebookColumnSourceType,
  title: string,
  category?: string
): string | null {
  const weighted = components.filter((c) => typeof c.weight === 'number' && c.weight > 0);
  if (weighted.length === 0) return null;

  const haystack = `${normalizeToken(title)} ${normalizeToken(category)}`;

  if (sourceType === 'attendance') {
    const match = weighted.find((c) => {
      const text = `${normalizeToken(c.code)} ${normalizeToken(c.title)} ${normalizeToken(c.componentType)}`;
      return (
        text.includes('hadir') ||
        text.includes('absen') ||
        text.includes('attendance') ||
        text.includes('partisip') ||
        text.includes('keaktif')
      );
    });
    return match?.code ?? null;
  }

  if (sourceType === 'live_session') {
    const match = weighted.find((c) => {
      const text = `${normalizeToken(c.code)} ${normalizeToken(c.title)} ${normalizeToken(c.componentType)}`;
      return (
        text.includes('kuis') ||
        text.includes('quiz') ||
        text.includes('partisip') ||
        text.includes('kelas') ||
        text.includes('live') ||
        text.includes('latihan') ||
        text.includes('tugas')
      );
    });
    return match?.code ?? weighted[0].code;
  }

  // Exam detection (UTS / UAS)
  if (/\buts\b/.test(haystack) || haystack.includes('tengah semester') || haystack.includes('midterm')) {
    const uts = weighted.find((c) => {
      const text = `${normalizeToken(c.code)} ${normalizeToken(c.title)} ${normalizeToken(c.componentType)}`;
      return /\buts\b/.test(text) || text.includes('tengah') || text.includes('midterm');
    });
    if (uts) return uts.code;
  }

  if (/\buas\b/.test(haystack) || haystack.includes('akhir semester') || haystack.includes('final')) {
    const uas = weighted.find((c) => {
      const text = `${normalizeToken(c.code)} ${normalizeToken(c.title)} ${normalizeToken(c.componentType)}`;
      return /\buas\b/.test(text) || text.includes('akhir') || text.includes('final');
    });
    if (uas) return uas.code;
  }

  // Quiz / Writing / Speaking / Project / Tugas matching
  const categoryNorm = normalizeToken(category);
  if (categoryNorm) {
    const byCat = weighted.find((c) => {
      const text = `${normalizeToken(c.code)} ${normalizeToken(c.title)} ${normalizeToken(c.componentType)}`;
      return text.includes(categoryNorm) || categoryNorm.includes(normalizeToken(c.title));
    });
    if (byCat) return byCat.code;
  }

  const byTask = weighted.find((c) => {
    const text = `${normalizeToken(c.code)} ${normalizeToken(c.title)} ${normalizeToken(c.componentType)}`;
    return (
      c.kind === 'task' ||
      text.includes('tugas') ||
      text.includes('assignment') ||
      text.includes('project') ||
      text.includes('proyek') ||
      text.includes('latihan')
    );
  });
  return byTask?.code ?? weighted[0].code;
}

/**
 * Computes a student's attendance percentage (0..100) across course attendance sessions:
 * present = 100%, late = 75%, excused = excluded from denominator, absent = 0%.
 * Returns null if the student has no countable attendance records.
 */
export function computeAttendancePercentage(
  sessions: AttendanceSession[],
  studentId: string
): number | null {
  let earned = 0;
  let countable = 0;
  for (const session of sessions) {
    const status = session.records[studentId];
    if (!status || status === 'excused') continue;
    countable += 1;
    if (status === 'present') earned += 100;
    else if (status === 'late') earned += 75;
  }
  if (countable === 0) return null;
  return Math.round((earned / countable) * 10) / 10;
}

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Pure two-layer applicability check for whether a gradebook column applies to a student's class:
 * - Layer 1 (explicit class scope): if `col.sectionId` is set, only students in that exact class apply.
 * - Layer 2 (auto-detection for unscoped live sessions): when a course has 2+ classes and an unscoped
 *   `live_session` column has participation in at least one class, classes with 0 participants are skipped.
 */
export function isColumnApplicableToStudent(
  col: Pick<ResolvedGradebookColumn, 'id' | 'sourceType' | 'sectionId' | 'activeSectionIds'>,
  studentSectionId: string | null | undefined,
  courseSectionIds: ReadonlySet<string>,
  participatingSectionsByColId: ReadonlyMap<string, ReadonlySet<string>>
): boolean {
  if (col.sectionId) {
    return Boolean(studentSectionId) && studentSectionId === col.sectionId;
  }

  if (col.sourceType === 'live_session') {
    if (!studentSectionId) return true;
    const participating = participatingSectionsByColId.get(col.id);
    const effectiveParticipating =
      participating && participating.size > 0
        ? participating
        : col.activeSectionIds && col.activeSectionIds.length > 0
          ? new Set(col.activeSectionIds)
          : null;

    if (!effectiveParticipating || effectiveParticipating.size === 0) {
      return true;
    }

    if (courseSectionIds.size >= 2 && !effectiveParticipating.has(studentSectionId)) {
      return false;
    }
  }

  return true;
}

/**
 * Returns attendance sessions that unambiguously belong to a specific live session:
 * matches by identical ID, or by same date when either titles match or only one live session
 * occurred on that date (avoiding false cross-class attribution when two classes hold different
 * live sessions on the same day with a shared attendance sheet).
 */
function findLinkedAttendanceSessions(
  session: LiveClassSession,
  courseLive: readonly LiveClassSession[],
  courseAttendance: readonly AttendanceSession[]
): AttendanceSession[] {
  const sameDateLiveCount = courseLive.filter((s) => s.scheduledDate === session.scheduledDate).length;
  const sessionTitleNorm = normalizeToken(session.title);
  return courseAttendance.filter((att) => {
    if (att.id === session.id) return true;
    if (att.date !== session.scheduledDate) return false;
    if (session.sectionId && att.sectionId && att.sectionId !== session.sectionId) return false;
    if (sameDateLiveCount === 1) return true;
    return sessionTitleNorm.length > 0 && normalizeToken(att.title) === sessionTitleNorm;
  });
}

// ==========================================
// 4. MAIN PURE LEDGER BUILDER
// ==========================================
/** The course as one class grades it: its own weights and empty-score rule where it has them. */
export function courseForClass(
  course: Course,
  classGradebooks: readonly ClassGradebook[] | undefined,
  sectionId: string | null | undefined
): Course {
  const book = sectionId
    ? classGradebooks?.find((b) => b.courseId === course.id && b.sectionId === sectionId)
    : undefined;
  if (!book || (!book.assessmentComponents && !book.emptyCellMode)) return course;
  return {
    ...course,
    assessmentComponents: book.assessmentComponents ?? course.assessmentComponents,
    emptyCellMode: book.emptyCellMode ?? course.emptyCellMode,
  };
}

/** Classes whose students took part in a live session, from every signal the input holds. */
function liveSessionClasses(
  session: LiveClassSession,
  input: BuildCourseGradebookInput,
  attendance: readonly AttendanceSession[],
  live: readonly LiveClassSession[]
): Set<string> {
  const out = new Set<string>((session.activeSectionIds ?? []).filter(Boolean));
  const columnIds = new Set(
    input.persistedColumns
      .filter((c) => c.sourceType === 'live_session' && c.sourceId === session.id)
      .map((c) => c.id)
  );
  const scored = new Set(
    input.persistedEntries
      .filter((e) => columnIds.has(e.columnId) && e.score !== null && e.status !== 'excused')
      .map((e) => e.studentId)
  );
  const linked = findLinkedAttendanceSessions(session, live, attendance);
  for (const student of input.students) {
    if (!student.sectionId || out.has(student.sectionId)) continue;
    const attended = linked.some(
      ({ records }) => records[student.id] === 'present' || records[student.id] === 'late'
    );
    if (session.attempts[student.id] || scored.has(student.id) || attended) out.add(student.sectionId);
  }
  return out;
}

/**
 * Narrows the input to one class's grade book: its students, its columns, its live sessions and
 * its settings. Everything after this only ever sees that class, so classes cannot affect each other.
 */
function narrowToClassBook(input: BuildCourseGradebookInput): BuildCourseGradebookInput {
  const { course } = input;
  const books = (input.classGradebooks ?? []).filter((b) => b.courseId === course.id);
  let sectionId = input.bookSectionId;
  if (sectionId === undefined) {
    if (books.length === 0) return input;
    const only =
      input.viewerRole === 'mahasiswa'
        ? input.students.find((s) => s.id === input.viewerStudentId)
        : input.students.length === 1
        ? input.students[0]
        : undefined;
    if (!only) throw new Error('This course has one grade book per class; choose a class.');
    sectionId = only.sectionId ?? null;
  }
  // A class without its own columns yet still reads the shared ones.
  const columnSection = books.some((b) => b.sectionId === sectionId) ? sectionId : null;

  const live = input.liveSessions.filter((s) => s.courseId === course.id);
  const attendance = input.attendance.filter((a) => a.courseId === course.id);
  const students = input.students.filter((s) => (s.sectionId ?? null) === sectionId);
  return {
    ...input,
    bookSectionId: sectionId,
    course: courseForClass(course, books, sectionId),
    students,
    assignments: input.assignments.filter((a) => !a.sectionId || a.sectionId === sectionId),
    liveSessions: live.filter((session) => {
      if (sectionId === null) return !session.sectionId;
      if (session.sectionId) return session.sectionId === sectionId;
      const classes = liveSessionClasses(session, input, attendance, live);
      return classes.size === 0 || classes.has(sectionId);
    }),
    // Kept whole when it holds a record of one of these students (they may have changed class).
    attendance: attendance.filter(
      (a) => !a.sectionId || a.sectionId === sectionId || students.some((s) => a.records[s.id])
    ),
    persistedColumns: input.persistedColumns.filter(
      (c) => c.courseId === course.id && (c.sectionId ?? null) === columnSection
    ),
  };
}

export function buildCourseGradebook(
  rawInput: BuildCourseGradebookInput
): CourseGradebookLedger {
  const input = narrowToClassBook(rawInput);
  const {
    course,
    assignments,
    submissions,
    liveSessions,
    attendance,
    persistedColumns,
    persistedEntries,
    viewerRole,
    viewerStudentId,
  } = input;

  const isStudentView = viewerRole === 'mahasiswa';
  const students = isStudentView
    ? input.students.filter((s) => s.id === viewerStudentId)
    : input.students;

  const courseAsgs = assignments.filter((a) => a.courseId === course.id);
  const courseSubs = submissions.filter((s) => s.courseId === course.id);
  const courseLive = liveSessions.filter(
    (s) => s.courseId === course.id && s.status !== 'draft' && s.status !== 'cancelled'
  );
  const courseAttendance = attendance.filter((a) => a.courseId === course.id);
  const courseCols = persistedColumns.filter((c) => c.courseId === course.id);
  const courseEntries = persistedEntries.filter((e) => e.courseId === course.id);

  // RPS assessment components (including 0%-weight groups so columns keep their group binding)
  const rpsComponents: AssessmentComponent[] = (course.assessmentComponents ?? []).filter(
    (c) => c.code && c.title
  );
  const weightedComponents = rpsComponents.filter(
    (c) => typeof c.weight === 'number' && Number.isFinite(c.weight) && c.weight > 0
  );
  const configuredWeightPct = Math.round(
    weightedComponents.reduce((sum, c) => sum + Number(c.weight ?? 0), 0) * 10
  ) / 10;
  const calculationMode: 'rps_weighted' | 'points_fallback' =
    weightedComponents.length > 0 ? 'rps_weighted' : 'points_fallback';
  const rpsWeightBalanced =
    calculationMode === 'rps_weighted' && Math.abs(configuredWeightPct - 100) < 0.01;
  const validComponentCodes = new Set(rpsComponents.map((c) => c.code));

  const persistedBySourceKey = new Map<string, GradebookColumn>();
  for (const col of courseCols) {
    if (col.sourceType !== 'manual' && col.sourceId) {
      persistedBySourceKey.set(`${col.sourceType}:${col.sourceId}`, col);
    }
  }

  const entryMap = new Map<string, GradebookEntry>();
  for (const entry of courseEntries) {
    entryMap.set(`${entry.columnId}:${entry.studentId}`, entry);
  }

  const subByAsgStudent = new Map<string, Submission>();
  for (const sub of courseSubs) {
    subByAsgStudent.set(`${sub.assignmentId}:${sub.studentId}`, sub);
  }

  // 1) Reconcile all columns: assignments, live sessions, attendance, manual columns
  const allColumns: ResolvedGradebookColumn[] = [];
  let autoOrder = 10;

  for (const asg of courseAsgs) {
    const persisted = persistedBySourceKey.get(`assignment:${asg.id}`);
    const asgSubs = courseSubs.filter((s) => s.assignmentId === asg.id);
    const anyReleased = asgSubs.some((s) => s.released);
    const inferredCode = inferRpsComponentCode(
      weightedComponents,
      'assignment',
      asg.title,
      asg.category
    );
    const chosenCode =
      persisted !== undefined
        ? persisted.componentCode && validComponentCodes.has(persisted.componentCode)
          ? persisted.componentCode
          : null
        : inferredCode;

    allColumns.push({
      id: persisted?.id ?? makeVirtualColumnId('assignment', asg.id),
      persistedId: persisted?.id ?? null,
      courseId: course.id,
      sourceType: 'assignment',
      sourceId: asg.id,
      title: persisted?.title ?? asg.title,
      componentCode: chosenCode,
      kind: persisted?.kind ?? 'assignment',
      weight: persisted?.weight ?? null,
      maxPoints: persisted?.maxPoints ?? Math.max(1, asg.points || 100),
      bonusMax: Math.max(0, Number(persisted?.bonusMax ?? 0)),
      attendanceCredit: Math.max(0, Number(persisted?.attendanceCredit ?? 0)),
      sortOrder: persisted?.sortOrder ?? autoOrder,
      published: persisted ? persisted.published : anyReleased,
      locked: persisted?.locked ?? false,
      includeInTotal: persisted?.includeInTotal ?? true,
      dueDate: persisted?.dueDate ?? asg.dueDate ?? null,
      sectionId: asg.sectionId ?? null,
      activeSectionIds: null,
      unreleasedCount: 0,
    });
    autoOrder += 10;
  }

  for (const session of courseLive) {
    const persisted = persistedBySourceKey.get(`live_session:${session.id}`);
    const inferredCode = inferRpsComponentCode(
      weightedComponents,
      'live_session',
      session.title
    );
    const chosenCode =
      persisted !== undefined
        ? persisted.componentCode && validComponentCodes.has(persisted.componentCode)
          ? persisted.componentCode
          : null
        : inferredCode;

    allColumns.push({
      id: persisted?.id ?? makeVirtualColumnId('live_session', session.id),
      persistedId: persisted?.id ?? null,
      courseId: course.id,
      sourceType: 'live_session',
      sourceId: session.id,
      title: persisted?.title ?? session.title,
      componentCode: chosenCode,
      kind: persisted?.kind ?? 'participation',
      weight: persisted?.weight ?? null,
      maxPoints: persisted?.maxPoints ?? 100,
      bonusMax: Math.max(0, Number(persisted?.bonusMax ?? 0)),
      attendanceCredit: Math.max(0, Number(persisted?.attendanceCredit ?? 0)),
      sortOrder: persisted?.sortOrder ?? autoOrder,
      published: persisted ? persisted.published : Boolean(session.resultsReleasedAt),
      locked: persisted?.locked ?? false,
      includeInTotal: persisted?.includeInTotal ?? true,
      dueDate: persisted?.dueDate ?? session.scheduledDate ?? null,
      sectionId: session.sectionId ?? null,
      activeSectionIds: session.activeSectionIds
        ? [...new Set(session.activeSectionIds.filter((id): id is string => Boolean(id)))]
        : null,
      unreleasedCount: 0,
    });
    autoOrder += 10;
  }

  // Attendance column appears whenever course has attendance sessions OR a persisted attendance column
  const persistedAttendance = persistedBySourceKey.get(`attendance:${ATTENDANCE_SOURCE_ID}`);
  if (courseAttendance.length > 0 || persistedAttendance) {
    const inferredCode = inferRpsComponentCode(
      weightedComponents,
      'attendance',
      'Kehadiran'
    );
    const chosenCode =
      persistedAttendance !== undefined
        ? persistedAttendance.componentCode &&
          validComponentCodes.has(persistedAttendance.componentCode)
          ? persistedAttendance.componentCode
          : null
        : inferredCode;

    allColumns.push({
      id: persistedAttendance?.id ?? makeVirtualColumnId('attendance', ATTENDANCE_SOURCE_ID),
      persistedId: persistedAttendance?.id ?? null,
      courseId: course.id,
      sourceType: 'attendance',
      sourceId: ATTENDANCE_SOURCE_ID,
      title: persistedAttendance?.title ?? 'Kehadiran',
      componentCode: chosenCode,
      kind: persistedAttendance?.kind ?? 'attendance',
      weight: persistedAttendance?.weight ?? null,
      maxPoints: persistedAttendance?.maxPoints ?? 100,
      bonusMax: Math.max(0, Number(persistedAttendance?.bonusMax ?? 0)),
      attendanceCredit: Math.max(0, Number(persistedAttendance?.attendanceCredit ?? 0)),
      sortOrder: persistedAttendance?.sortOrder ?? autoOrder,
      published: persistedAttendance?.published ?? false,
      locked: persistedAttendance?.locked ?? false,
      includeInTotal: persistedAttendance?.includeInTotal ?? true,
      dueDate: null,
      sectionId: null,
      activeSectionIds: null,
      unreleasedCount: 0,
    });
    autoOrder += 10;
  }

  // Persisted manual columns (UTS, UAS, Oral, Lab, Bonus, etc.)
  for (const col of courseCols.filter((c) => c.sourceType === 'manual')) {
    const chosenCode =
      col.componentCode && validComponentCodes.has(col.componentCode)
        ? col.componentCode
        : null;
    allColumns.push({
      id: col.id,
      persistedId: col.id,
      courseId: course.id,
      sourceType: 'manual',
      sourceId: null,
      title: col.title,
      componentCode: chosenCode,
      kind: col.kind ?? 'manual',
      weight: col.weight ?? null,
      maxPoints: Math.max(1, col.maxPoints || 100),
      bonusMax: Math.max(0, Number(col.bonusMax ?? 0)),
      attendanceCredit: Math.max(0, Number(col.attendanceCredit ?? 0)),
      sortOrder: col.sortOrder,
      published: col.published,
      locked: col.locked,
      includeInTotal: col.includeInTotal,
      dueDate: col.dueDate ?? null,
      sectionId: null,
      activeSectionIds: null,
      unreleasedCount: 0,
    });
  }

  if (!isStudentView && input.bookSectionId !== undefined) {
    for (const col of allColumns) col.bookSectionId = input.bookSectionId;
  }
  allColumns.sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));

  // Student privacy: strip unpublished columns completely from visible columns
  const visibleColumns = isStudentView
    ? allColumns.filter((col) => col.published)
    : allColumns;

  // Live session lookup by id & linked attendance sessions
  const liveById = new Map(courseLive.map((s) => [s.id, s]));
  const linkedAttendanceByLiveId = new Map<string, AttendanceSession[]>();
  for (const session of courseLive) {
    linkedAttendanceByLiveId.set(
      session.id,
      findLinkedAttendanceSessions(session, courseLive, courseAttendance)
    );
  }

  // Known classes in this course (union of students, explicit column scopes, server activeSectionIds, and attendance)
  const courseSectionIds = new Set<string>();
  for (const s of input.students) {
    if (s.sectionId) courseSectionIds.add(s.sectionId);
  }
  for (const col of allColumns) {
    if (col.sectionId) courseSectionIds.add(col.sectionId);
    if (col.activeSectionIds) {
      for (const secId of col.activeSectionIds) {
        if (secId) courseSectionIds.add(secId);
      }
    }
  }
  for (const att of courseAttendance) {
    if (att.sectionId) courseSectionIds.add(att.sectionId);
  }

  // Track which classes participated in each column (used for live_session Layer 2 auto-detection)
  const participatingSectionsByColId = new Map<string, Set<string>>();
  const markSectionParticipating = (colId: string, sectionId: string | null | undefined) => {
    if (!sectionId) return;
    let set = participatingSectionsByColId.get(colId);
    if (!set) {
      set = new Set<string>();
      participatingSectionsByColId.set(colId, set);
    }
    set.add(sectionId);
  };
  for (const col of allColumns) {
    if (col.activeSectionIds) {
      for (const secId of col.activeSectionIds) {
        markSectionParticipating(col.id, secId);
      }
    }
  }

  // 2) Build student rows + cells
  let totalUnreleasedCount = 0;
  const pass1 = students.map((student) => {
    const cellsByColumnId: Record<string, ResolvedGradebookCell> = {};
    let missingCount = 0;
    let hasHiddenGraded = false;
    const hiddenColIds = new Set<string>();

    for (const col of allColumns) {
      const entry = col.persistedId
        ? entryMap.get(`${col.persistedId}:${student.id}`) ?? null
        : null;

      let sourceScore: number | null = null;
      let needsGrading = false;
      let submissionId: string | null = null;
      let feedbackReadAt: string | null = null;
      let feedbackActedOn = false;
      let hasFeedback = false;
      let cellPublished = col.published;
      let subOverrideReason: string | null = null;
      let subWasOverridden = false;

      if (col.sourceType === 'assignment' && col.sourceId) {
        const sub = subByAsgStudent.get(`${col.sourceId}:${student.id}`);
        if (sub) {
          submissionId = sub.id;
          feedbackReadAt = sub.feedbackReadAt ?? null;
          feedbackActedOn = Boolean(sub.feedbackActedOn);
          hasFeedback = Boolean(sub.feedback && sub.feedback.trim().length > 0);
          const eff = sub.overrideScore !== undefined ? sub.overrideScore : sub.score;
          if (sub.status === 'graded' && eff !== undefined) {
            sourceScore = eff;
            subWasOverridden = sub.overrideScore !== undefined;
            subOverrideReason = sub.overrideReason ?? null;
          } else if (sub.status === 'submitted') {
            needsGrading = true;
          }
          // For assignments, a cell is published to student only when column is published OR submission.released is true
          cellPublished = col.persistedId ? col.published && sub.released !== false : Boolean(sub.released);
          if (sub.status === 'graded' && !cellPublished) {
            hasHiddenGraded = true;
          }
        }
      } else if (col.sourceType === 'live_session' && col.sourceId) {
        const session = liveById.get(col.sourceId);
        const attempt = session?.attempts[student.id];
        if (attempt) {
          if (typeof attempt.score === 'number' && Number.isFinite(attempt.score)) {
            // Stored on 0-100; a column can carry another maximum.
            sourceScore = roundOneDecimal((attempt.score / 100) * col.maxPoints);
            if (!col.published) hasHiddenGraded = true;
          } else if (attempt.submittedAt) {
            needsGrading = true;
          }
          hasFeedback = Boolean(attempt.feedback && attempt.feedback.trim().length > 0);
        }
      } else if (col.sourceType === 'attendance') {
        const pct = computeAttendancePercentage(courseAttendance, student.id);
        if (pct !== null) {
          sourceScore = roundOneDecimal((pct / 100) * col.maxPoints);
          if (!col.published) hasHiddenGraded = true;
        }
      } else if (col.sourceType === 'manual') {
        if (entry && entry.score !== null && !col.published) {
          hasHiddenGraded = true;
        }
      }

      // Overlay explicit gradebook_entry (manual scores, excuses, missing flags, or lecturer inline overrides)
      let status: GradebookEntryStatus = entry?.status ?? 'normal';
      let score: number | null = sourceScore;
      let isOverridden = subWasOverridden;
      let note: string | null = entry?.note ?? subOverrideReason;

      if (entry) {
        if (entry.status === 'excused') {
          score = null;
          needsGrading = false;
        } else if (entry.status === 'missing') {
          score = entry.score ?? 0;
          needsGrading = false;
        } else if (entry.score !== null) {
          score = entry.score;
          if (col.sourceType !== 'manual' && sourceScore !== entry.score) {
            isOverridden = true;
          }
          needsGrading = false;
        }
      } else if (col.sourceType === 'assignment' && col.sourceId) {
        const sub = subByAsgStudent.get(`${col.sourceId}:${student.id}`);
        if (sub?.status === 'missing') {
          status = 'missing';
        }
      }

      if (!col.published && score !== null) {
        col.unreleasedCount += 1;
        totalUnreleasedCount += 1;
      }

      // Student view: never expose unpublished cell scores
      if (isStudentView) {
        if (!col.published) continue;
        if (!cellPublished) {
          hiddenColIds.add(col.id);
          cellsByColumnId[col.id] = {
            columnId: col.id,
            studentId: student.id,
            score: null,
            sourceScore: null,
            maxPoints: col.maxPoints,
            status: 'normal',
            isOverridden: false,
            needsGrading,
            published: false,
            note: null,
            submissionId,
            feedbackReadAt: null,
            feedbackActedOn: false,
            hasFeedback: false,
          };
          continue;
        }
      }

      if (status === 'missing') {
        missingCount += 1;
      }

      const liveSourceId = col.sourceType === 'live_session' ? col.sourceId : null;
      const participated = Boolean(liveSourceId && (
        liveById.get(liveSourceId)?.attempts[student.id] ||
        linkedAttendanceByLiveId.get(liveSourceId)?.some(({ records }) =>
          records[student.id] === 'present' || records[student.id] === 'late'
        )
      ));
      const studentSectionId = student.sectionId;
      if (studentSectionId && ((score !== null && status !== 'excused') || needsGrading || participated)) {
        markSectionParticipating(col.id, studentSectionId);
      }

      cellsByColumnId[col.id] = {
        columnId: col.id,
        studentId: student.id,
        score,
        sourceScore: isStudentView ? null : sourceScore,
        maxPoints: col.maxPoints,
        status,
        isOverridden,
        needsGrading,
        ...(!isStudentView && participated ? { participated } : {}),
        published: cellPublished,
        note: isStudentView ? null : note,
        submissionId,
        feedbackReadAt,
        feedbackActedOn,
        hasFeedback,
      };
    }

    return { student, cellsByColumnId, missingCount, hasHiddenGraded, hiddenColIds };
  });

  // Expose detected participating sections on live_session columns so downstream views stay consistent
  for (const col of allColumns) {
    if (col.sourceType === 'live_session') {
      const participating = participatingSectionsByColId.get(col.id);
      if (participating && participating.size > 0) {
        col.activeSectionIds = [...participating];
      }
    }
  }

  // Flag cells that are not applicable to a student's class (Layer 1 explicit sectionId + Layer 2 auto-detection)
  for (const pass of pass1) {
    const studentSectionId = pass.student.sectionId ?? null;
    for (const col of visibleColumns) {
      if (
        !isColumnApplicableToStudent(
          col,
          studentSectionId,
          courseSectionIds,
          participatingSectionsByColId
        )
      ) {
        const cell = pass.cellsByColumnId[col.id];
        if (cell) {
          cell.notApplicable = true;
        }
      }
    }
  }

  const notApplicableColumnIdsBySection: Record<string, string[]> = {};
  for (const secId of courseSectionIds) {
    const naCols = visibleColumns
      .filter(
        (col) =>
          !isColumnApplicableToStudent(col, secId, courseSectionIds, participatingSectionsByColId)
      )
      .map((col) => col.id);
    if (naCols.length > 0) {
      notApplicableColumnIdsBySection[secId] = naCols;
    }
  }

  // 3) Final grades. Two versions: 'skip' (empty cells ignored) and 'zero' (empty cells count as 0).
  const includedCols = visibleColumns.filter((c) => c.includeInTotal);
  const regularCols = includedCols.filter((c) => c.kind !== 'bonus');
  const bonusCols = includedCols.filter((c) => c.kind === 'bonus');

  // Columns where an empty cell counts as 0 in the zero version: regular, in the total, not attendance,
  // and either published or scored by at least one student. A column that is neither (e.g. UAS before the exam)
  // is never zero-filled. A student's own view only holds that student's data, so it cannot see classmates'
  // scores: there the rule is simply "the column is published" (students only see published columns).
  const zeroFillColIds = new Set<string>();
  for (const col of regularCols) {
    if (col.sourceType === 'attendance') continue;
    if (isStudentView || col.published) {
      zeroFillColIds.add(col.id);
      continue;
    }
    const someoneScored = pass1.some((p) => {
      const cell = p.cellsByColumnId[col.id];
      return !!cell && cell.score !== null && cell.status !== 'excused';
    });
    if (someoneScored) zeroFillColIds.add(col.id);
  }

  const pass1ById = new Map(pass1.map((p) => [p.student.id, p]));
  const rows: ResolvedStudentRow[] = students.map((student) => {
    const pass = pass1ById.get(student.id)!;
    const { cellsByColumnId, missingCount, hasHiddenGraded, hiddenColIds } = pass;

    // Compute extra-credit bonus points from dedicated bonus columns (capped by bonusMax || maxPoints)
    let totalBonusPoints = 0;
    for (const bCol of bonusCols) {
      const cell = cellsByColumnId[bCol.id];
      if (!cell || cell.notApplicable || cell.status === 'excused' || cell.score === null) continue;
      if (isStudentView && !cell.published) continue;
      const cap = bCol.bonusMax > 0 ? bCol.bonusMax : bCol.maxPoints;
      totalBonusPoints += Math.max(0, Math.min(cell.score, cap));
    }

    // Compute attendance credit boost from any included column with attendanceCredit > 0
    const studentAttendancePct = computeAttendancePercentage(courseAttendance, student.id);
    let totalAttendanceCredit = 0;
    if (studentAttendancePct !== null) {
      for (const col of includedCols) {
        if (col.attendanceCredit > 0) {
          if (isStudentView && !col.published) continue;
          if (cellsByColumnId[col.id]?.notApplicable) continue;
          totalAttendanceCredit += (studentAttendancePct / 100) * col.attendanceCredit;
        }
      }
    }

    // Score that feeds the final for one column, or null when it does not count.
    // zeroFill: an empty cell counts as 0 (never notApplicable, never excused, never waiting for grading, never a hidden placeholder).
    const scoreForFinal = (col: ResolvedGradebookColumn, zeroFill: boolean): number | null => {
      const cell = cellsByColumnId[col.id];
      if (!cell || cell.notApplicable || cell.status === 'excused') return null;
      if (isStudentView && !cell.published) return null;
      if (cell.score !== null) return cell.score;
      if (!zeroFill || !zeroFillColIds.has(col.id) || cell.needsGrading) return null;
      if (isStudentView && hiddenColIds.has(col.id)) return null;
      return 0;
    };

    const computeFinal = (zeroFill: boolean) => {
      const componentSubtotals: Record<string, ResolvedComponentSubtotal> = {};

      if (calculationMode === 'rps_weighted') {
        let weightedSum = 0;
        let coveredWeightPct = 0;

        for (const comp of rpsComponents) {
          const compCols = regularCols.filter((c) => c.componentCode === comp.code);
          let earnedPoints = 0;
          let possiblePoints = 0;
          let scoredCount = 0;

          for (const col of compCols) {
            const score = scoreForFinal(col, zeroFill);
            if (score === null) continue;
            const maxWithBonus = col.maxPoints + Math.max(0, col.bonusMax);
            const cappedScore = Math.max(0, Math.min(score, maxWithBonus));
            const colWeight = col.weight && col.weight > 0 ? col.weight : null;
            if (colWeight !== null) {
              earnedPoints += (cappedScore / col.maxPoints) * colWeight;
              possiblePoints += colWeight;
            } else {
              earnedPoints += cappedScore;
              possiblePoints += col.maxPoints;
            }
            scoredCount += 1;
          }

          const applicableColCount = compCols.filter(
            (col) => !cellsByColumnId[col.id]?.notApplicable
          ).length;
          const pct = possiblePoints > 0 ? roundOneDecimal((earnedPoints / possiblePoints) * 100) : null;
          const weight = Math.max(0, Number(comp.weight ?? 0));
          componentSubtotals[comp.code] = {
            componentCode: comp.code,
            title: comp.title,
            weight,
            percentage: pct,
            earnedPoints: roundOneDecimal(earnedPoints),
            possiblePoints: roundOneDecimal(possiblePoints),
            scoredCount,
            totalColumnCount: applicableColCount,
          };

          if (pct !== null && weight > 0) {
            weightedSum += pct * weight;
            coveredWeightPct += weight;
          }
        }

        const basePct =
          coveredWeightPct > 0 ? weightedSum / coveredWeightPct : null;
        const finalPercentage =
          basePct !== null
            ? roundOneDecimal(Math.min(100, basePct + totalBonusPoints + totalAttendanceCredit))
            : null;
        const gradeInfo = finalPercentage !== null ? percentToIndonesianGrade(finalPercentage) : null;

        return {
          finalPercentage,
          letterGrade: gradeInfo?.letter ?? null,
          mutu: gradeInfo?.mutu ?? null,
          componentSubtotals,
          coveredWeightPct: roundOneDecimal(coveredWeightPct),
          configuredWeightPct,
        };
      }

      // Fallback when course has no RPS weights yet: column-weighted or total points earned / possible
      let earnedPoints = 0;
      let possiblePoints = 0;
      const anyExplicitWeight = regularCols.some((c) => typeof c.weight === 'number' && c.weight > 0);
      for (const col of regularCols) {
        const score = scoreForFinal(col, zeroFill);
        if (score === null) continue;
        const maxWithBonus = col.maxPoints + Math.max(0, col.bonusMax);
        const cappedScore = Math.max(0, Math.min(score, maxWithBonus));
        if (anyExplicitWeight && col.weight && col.weight > 0) {
          earnedPoints += (cappedScore / col.maxPoints) * col.weight;
          possiblePoints += col.weight;
        } else {
          earnedPoints += cappedScore;
          possiblePoints += col.maxPoints;
        }
      }
      const basePct = possiblePoints > 0 ? (earnedPoints / possiblePoints) * 100 : null;
      const finalPercentage =
        basePct !== null
          ? roundOneDecimal(Math.min(100, basePct + totalBonusPoints + totalAttendanceCredit))
          : null;
      const gradeInfo = finalPercentage !== null ? percentToIndonesianGrade(finalPercentage) : null;

      return {
        finalPercentage,
        letterGrade: gradeInfo?.letter ?? null,
        mutu: gradeInfo?.mutu ?? null,
        componentSubtotals,
        coveredWeightPct: finalPercentage !== null ? 100 : 0,
        configuredWeightPct: 0,
      };
    };

    const skip = computeFinal(false);
    const zero = computeFinal(true);
    const official = course.emptyCellMode === 'zero' ? zero : skip;

    return {
      student,
      cellsByColumnId,
      componentSubtotals: official.componentSubtotals,
      finalPercentage: official.finalPercentage,
      letterGrade: official.letterGrade,
      mutu: official.mutu,
      coveredWeightPct: official.coveredWeightPct,
      configuredWeightPct: official.configuredWeightPct,
      missingCount,
      hasHiddenGraded,
      finalPercentageSkip: skip.finalPercentage,
      letterGradeSkip: skip.letterGrade,
      mutuSkip: skip.mutu,
      finalPercentageZero: zero.finalPercentage,
      letterGradeZero: zero.letterGrade,
      mutuZero: zero.mutu,
    };
  });

  // 4) Group visible columns by RPS component
  const groups: ResolvedComponentGroup[] = [];
  for (const comp of rpsComponents) {
    const weight = Math.max(0, Number(comp.weight ?? 0));
    const cols = visibleColumns.filter((c) => c.componentCode === comp.code);
    if (weight > 0 || cols.length > 0) {
      groups.push({
        code: comp.code,
        title: comp.title,
        weight,
        isUnmapped: false,
        columns: cols,
      });
    }
  }
  const unmappedCols = visibleColumns.filter(
    (c) => !c.componentCode || !validComponentCodes.has(c.componentCode)
  );
  if (unmappedCols.length > 0 || groups.length === 0) {
    groups.push({
      code: UNMAPPED_COMPONENT_CODE,
      title: 'Unassigned',
      weight: 0,
      isUnmapped: true,
      columns: unmappedCols,
    });
  }

  const scoredFinals = rows
    .map((r) => r.finalPercentage)
    .filter((v): v is number => v !== null);
  const classAveragePct =
    scoredFinals.length > 0
      ? roundOneDecimal(scoredFinals.reduce((a, b) => a + b, 0) / scoredFinals.length)
      : null;

  return {
    courseId: course.id,
    courseCode: course.code,
    courseTitle: course.title,
    semester: course.semester,
    calculationMode,
    configuredWeightPct,
    rpsWeightBalanced,
    components: weightedComponents,
    groups,
    columns: visibleColumns,
    rows,
    totalUnreleasedCount: isStudentView ? 0 : totalUnreleasedCount,
    classAveragePct,
    zeroFillColumnIds: [...zeroFillColIds],
    notApplicableColumnIdsBySection,
  };
}

// ==========================================
// 5. SIAK-READY CSV EXPORT (WITH FORMULA-INJECTION SAFETY)
// ==========================================
const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function sanitizeCsvCell(raw: string | number | null | undefined, delimiter: ',' | ';'): string {
  if (raw === null || raw === undefined) return '';
  let text = String(raw);
  // Neutralize spreadsheet formula injection when opened in Excel/LibreOffice
  if (FORMULA_PREFIX_RE.test(text)) {
    text = `'${text}`;
  }
  if (
    text.includes(delimiter) ||
    text.includes('"') ||
    text.includes('\n') ||
    text.includes('\r')
  ) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function formatGradebookCsv(
  ledger: CourseGradebookLedger,
  options: {
    scope: GradebookCsvScope;
    delimiter?: ',' | ';';
    includeBom?: boolean;
    /**
     * Class to export: 'all' (default), 'unassigned' or a class id. When exporting
     * all students of a course that has classes, a `Class` column is added.
     */
    section?: SectionSelection;
  }
): string {
  const delimiter = options.delimiter ?? ',';
  const includeBom = options.includeBom ?? true;
  const section = options.section ?? 'all';
  const sourceRows =
    section === 'all'
      ? ledger.rows
      : filterBySection(
          ledger.rows.map((row) => ({ row, sectionId: row.student.sectionId ?? null })),
          section
        ).map((item) => item.row);
  const includeClassColumn =
    section === 'all' && ledger.rows.some((row) => Boolean(row.student.sectionId));
  const headers: string[] = ['NIM', 'Nama Mahasiswa'];
  if (includeClassColumn) headers.push('Class');

  const detailCols = options.scope === 'detailed' ? ledger.columns : [];
  for (const col of detailCols) {
    headers.push(`${col.title} (${col.maxPoints})`);
  }

  if (ledger.calculationMode === 'rps_weighted') {
    for (const comp of ledger.components) {
      headers.push(`${comp.title} (${comp.weight ?? 0}%)`);
    }
  }

  headers.push('Nilai Akhir', 'Nilai Huruf', 'Mutu');

  const lines: string[] = [
    headers.map((h) => sanitizeCsvCell(h, delimiter)).join(delimiter),
  ];

  for (const row of sourceRows) {
    const cells: Array<string | number | null> = [
      row.student.nim || row.student.id,
      row.student.name,
    ];
    if (includeClassColumn) cells.push(row.student.sectionName ?? '');

    for (const col of detailCols) {
      const cell = row.cellsByColumnId[col.id];
      if (!cell || cell.notApplicable) {
        cells.push('');
      } else if (cell.status === 'excused') {
        cells.push('Izin');
      } else if (cell.score === null) {
        cells.push('');
      } else {
        cells.push(cell.score);
      }
    }

    if (ledger.calculationMode === 'rps_weighted') {
      for (const comp of ledger.components) {
        const sub = row.componentSubtotals[comp.code];
        cells.push(sub?.percentage !== null && sub?.percentage !== undefined ? sub.percentage : '');
      }
    }

    cells.push(
      row.finalPercentage !== null ? row.finalPercentage : '',
      row.letterGrade ?? '',
      row.mutu !== null ? row.mutu.toFixed(2) : ''
    );

    lines.push(cells.map((v) => sanitizeCsvCell(v, delimiter)).join(delimiter));
  }

  const csv = lines.join('\r\n');
  return includeBom ? `\uFEFF${csv}` : csv;
}
