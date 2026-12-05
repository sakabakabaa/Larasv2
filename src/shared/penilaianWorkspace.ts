/**
 * Pure domain helpers for the dedicated Penilaian (Grades) workspace:
 * - Student row status classification & final grade overrides
 * - KPI strip & active weight calculations
 * - Kind grouping & collapsible group subtotals
 * - Analytics grade distribution, score histogram & needs-attention list
 * - 2D viewport windowing (row + horizontal column virtualization)
 * - Column layout persistence (widths, visibility, order, pinning, density)
 */
import type {
  Course,
  GradebookColumnKind,
  GradebookColumnSourceType,
} from '../types/lms';
import {
  INDONESIAN_GRADE_SCALE,
  percentToIndonesianGrade,
  type CourseGradebookLedger,
  type IndonesianLetterGrade,
  type ResolvedGradebookCell,
  type ResolvedGradebookColumn,
  type ResolvedStudentRow,
} from './gradebook';

export type PenilaianTab = 'nilai' | 'komponen' | 'analitik';

export type PenilaianStatusFilter =
  | 'all'
  | 'ungraded'
  | 'incomplete'
  | 'complete'
  | 'published';

export type StudentGradeStatus =
  | 'ungraded'
  | 'incomplete'
  | 'complete'
  | 'published';

export type PenilaianGridDensity = 'comfortable' | 'compact';

export type ColumnKindGroupKey =
  | 'assignment'
  | 'live_session'
  | 'attendance'
  | 'exam'
  | 'bonus'
  | 'manual';

export interface FinalGradeOverrideRecord {
  courseId: string;
  studentId: string;
  score: number;
  note: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface EffectiveFinalGrade {
  finalPercentage: number | null;
  letterGrade: IndonesianLetterGrade | null;
  mutu: number | null;
  isOverridden: boolean;
  overrideNote: string | null;
}

export interface PenilaianKpiSummary {
  studentCount: number;
  averagePct: number | null;
  highestPct: number | null;
  lowestPct: number | null;
  incompleteCount: number;
  completeCount: number;
  ungradedCount: number;
  publishedCount: number;
  completionRatePct: number;
}

export interface ActiveWeightSummary {
  totalWeightPct: number;
  isBalanced: boolean;
  hasAnyWeights: boolean;
  activeColumnCount: number;
}

export const PASS_LINE_PCT = 60;
export const ROW_HEIGHT_COMFORTABLE = 40;
export const ROW_HEIGHT_COMPACT = 32;
export const COL_MIN_WIDTH = 72;
export const COL_MAX_WIDTH = 320;
export const COL_DEFAULT_WIDTH = 168;
export const STUDENT_COL_MIN_WIDTH = 140;
export const STUDENT_COL_MAX_WIDTH = 380;
export const STUDENT_COL_DEFAULT_WIDTH = 224;
export const KELAS_COL_MIN_WIDTH = 68;
export const KELAS_COL_MAX_WIDTH = 220;
export const KELAS_COL_DEFAULT_WIDTH = 96;
export const GROUP_SUMMARY_COL_WIDTH = 112;
export const RESULT_FINAL_MIN_WIDTH = 84;
export const RESULT_FINAL_MAX_WIDTH = 200;
export const RESULT_FINAL_WIDTH = 120;
export const RESULT_GRADE_MIN_WIDTH = 64;
export const RESULT_GRADE_MAX_WIDTH = 160;
export const RESULT_GRADE_WIDTH = 88;
export const RESULT_STATUS_MIN_WIDTH = 88;
export const RESULT_STATUS_MAX_WIDTH = 220;
export const RESULT_STATUS_WIDTH = 128;
export const MIDDLE_MIN_VIEWPORT_WIDTH = 280;

export type PinnedColumnKey = 'student' | 'kelas' | 'final' | 'grade' | 'status';

export type PinnedColumnWidths = Record<PinnedColumnKey, number>;

export const PINNED_COLUMN_BOUNDS: Readonly<
  Record<PinnedColumnKey, { min: number; max: number; defaultWidth: number }>
> = {
  student: {
    min: STUDENT_COL_MIN_WIDTH,
    max: STUDENT_COL_MAX_WIDTH,
    defaultWidth: STUDENT_COL_DEFAULT_WIDTH,
  },
  kelas: {
    min: KELAS_COL_MIN_WIDTH,
    max: KELAS_COL_MAX_WIDTH,
    defaultWidth: KELAS_COL_DEFAULT_WIDTH,
  },
  final: {
    min: RESULT_FINAL_MIN_WIDTH,
    max: RESULT_FINAL_MAX_WIDTH,
    defaultWidth: RESULT_FINAL_WIDTH,
  },
  grade: {
    min: RESULT_GRADE_MIN_WIDTH,
    max: RESULT_GRADE_MAX_WIDTH,
    defaultWidth: RESULT_GRADE_WIDTH,
  },
  status: {
    min: RESULT_STATUS_MIN_WIDTH,
    max: RESULT_STATUS_MAX_WIDTH,
    defaultWidth: RESULT_STATUS_WIDTH,
  },
};

export const DEFAULT_PINNED_WIDTHS: Readonly<PinnedColumnWidths> = {
  student: STUDENT_COL_DEFAULT_WIDTH,
  kelas: KELAS_COL_DEFAULT_WIDTH,
  final: RESULT_FINAL_WIDTH,
  grade: RESULT_GRADE_WIDTH,
  status: RESULT_STATUS_WIDTH,
};

const LEFT_PINNED_KEYS: readonly PinnedColumnKey[] = ['student', 'kelas'];
const ALL_PINNED_KEYS: readonly PinnedColumnKey[] = ['student', 'kelas', 'final', 'grade', 'status'];

export const KIND_GROUP_ORDER: readonly ColumnKindGroupKey[] = [
  'assignment',
  'live_session',
  'attendance',
  'exam',
  'bonus',
  'manual',
] as const;

export interface StandardPresetSpec {
  title: string;
  kind: GradebookColumnKind;
  sourceType: GradebookColumnSourceType;
  weight: number;
  maxPoints: number;
  bonusMax?: number;
}

export const STANDARD_GRADEBOOK_PRESET: readonly StandardPresetSpec[] = [
  { title: 'Kehadiran', kind: 'attendance', sourceType: 'attendance', weight: 10, maxPoints: 100 },
  { title: 'Tugas', kind: 'assignment', sourceType: 'manual', weight: 30, maxPoints: 100 },
  { title: 'UTS', kind: 'exam', sourceType: 'manual', weight: 25, maxPoints: 100 },
  { title: 'UAS', kind: 'exam', sourceType: 'manual', weight: 35, maxPoints: 100 },
  { title: 'Keaktivan', kind: 'bonus', sourceType: 'manual', weight: 0, maxPoints: 100, bonusMax: 10 },
] as const;

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

export function clampColumnWidth(width: number, isStudentCol = false): number {
  const min = isStudentCol ? STUDENT_COL_MIN_WIDTH : COL_MIN_WIDTH;
  const max = isStudentCol ? STUDENT_COL_MAX_WIDTH : COL_MAX_WIDTH;
  if (!Number.isFinite(width)) return isStudentCol ? STUDENT_COL_DEFAULT_WIDTH : COL_DEFAULT_WIDTH;
  return Math.round(Math.min(max, Math.max(min, width)));
}

export function clampPinnedColumnWidth(key: PinnedColumnKey, width: number): number {
  const bounds = PINNED_COLUMN_BOUNDS[key];
  if (!Number.isFinite(width)) return bounds.defaultWidth;
  return Math.round(Math.min(bounds.max, Math.max(bounds.min, width)));
}

/**
 * Resolves live pinned column widths for the current viewport so sticky panes
 * never overlap and the scrollable middle area keeps at least `minMiddleWidth`
 * (default 280px) whenever the viewport can accommodate the minimum pinned widths.
 * Non-destructive: saved prefs remain intact when the viewport temporarily narrows.
 */
export function resolveEffectivePinnedWidths(
  desired: PinnedColumnWidths,
  params: {
    viewportWidth: number;
    rightPinned: boolean;
    minMiddleWidth?: number;
    includeStatus?: boolean;
  }
): PinnedColumnWidths {
  const minMiddle = params.minMiddleWidth ?? MIDDLE_MIN_VIEWPORT_WIDTH;
  const includeStatus = params.includeStatus ?? true;
  const result: PinnedColumnWidths = {
    student: clampPinnedColumnWidth('student', desired.student),
    kelas: clampPinnedColumnWidth('kelas', desired.kelas),
    final: clampPinnedColumnWidth('final', desired.final),
    grade: clampPinnedColumnWidth('grade', desired.grade),
    status: includeStatus ? clampPinnedColumnWidth('status', desired.status) : 0,
  };

  if (!Number.isFinite(params.viewportWidth) || params.viewportWidth <= 0) {
    return result;
  }

  const activeKeys = params.rightPinned
    ? includeStatus
      ? ALL_PINNED_KEYS
      : (['student', 'kelas', 'final', 'grade'] as const)
    : LEFT_PINNED_KEYS;
  const budget = Math.max(0, Math.floor(params.viewportWidth - minMiddle));
  const activeTotal = activeKeys.reduce((sum, key) => sum + result[key], 0);
  if (activeTotal <= budget) {
    return result;
  }

  const excess = activeTotal - budget;
  const slacks = activeKeys.map((key) => ({
    key,
    slack: Math.max(0, result[key] - PINNED_COLUMN_BOUNDS[key].min),
  }));
  const totalSlack = slacks.reduce((sum, item) => sum + item.slack, 0);
  if (totalSlack <= 0) {
    return result;
  }

  const reducible = Math.min(excess, totalSlack);
  let reduced = 0;
  const fractions: Array<{ key: PinnedColumnKey; frac: number; remainingSlack: number }> = [];

  for (const { key, slack } of slacks) {
    if (slack <= 0) continue;
    const exact = (slack / totalSlack) * reducible;
    const whole = Math.min(slack, Math.floor(exact));
    result[key] -= whole;
    reduced += whole;
    fractions.push({ key, frac: exact - whole, remainingSlack: slack - whole });
  }

  let leftover = reducible - reduced;
  fractions.sort((a, b) => b.frac - a.frac);
  for (const entry of fractions) {
    if (leftover <= 0) break;
    if (entry.remainingSlack <= 0) continue;
    result[entry.key] -= 1;
    leftover -= 1;
  }

  return result;
}

/**
 * Clamps a single pinned column's desired width during drag, auto-fit, or keyboard resize
 * so the middle scrollable viewport retains at least `minMiddleWidth` (default 280px).
 */
export function clampPinnedColumnWidthForViewport(params: {
  key: PinnedColumnKey;
  desiredWidth: number;
  currentWidths: PinnedColumnWidths;
  viewportWidth: number;
  rightPinned: boolean;
  minMiddleWidth?: number;
  includeStatus?: boolean;
}): number {
  const { key, desiredWidth, currentWidths, viewportWidth, rightPinned } = params;
  const minMiddle = params.minMiddleWidth ?? MIDDLE_MIN_VIEWPORT_WIDTH;
  const includeStatus = params.includeStatus ?? true;
  const bounds = PINNED_COLUMN_BOUNDS[key];
  const baseClamped = clampPinnedColumnWidth(key, desiredWidth);

  const isKeySticky =
    key === 'student' || key === 'kelas' || rightPinned;
  if (!isKeySticky || !Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return baseClamped;
  }

  const activeKeys = rightPinned
    ? includeStatus
      ? ALL_PINNED_KEYS
      : (['student', 'kelas', 'final', 'grade'] as const)
    : LEFT_PINNED_KEYS;
  const otherPinnedTotal = activeKeys.reduce(
    (sum, k) => (k === key ? sum : sum + clampPinnedColumnWidth(k, currentWidths[k])),
    0
  );
  const maxAllowedForViewport = Math.floor(viewportWidth - minMiddle - otherPinnedTotal);
  const effectiveMax = Math.max(bounds.min, Math.min(bounds.max, maxAllowedForViewport));
  return Math.round(Math.min(effectiveMax, Math.max(bounds.min, baseClamped)));
}

export function resolveColumnKindGroup(col: Pick<ResolvedGradebookColumn, 'kind' | 'sourceType'>): ColumnKindGroupKey {
  if (col.kind === 'bonus') return 'bonus';
  if (col.kind === 'exam') return 'exam';
  if (col.kind === 'attendance' || col.sourceType === 'attendance') return 'attendance';
  if (col.sourceType === 'live_session' || col.kind === 'participation') return 'live_session';
  if (col.sourceType === 'assignment' || col.kind === 'assignment' || col.kind === 'quiz') {
    return 'assignment';
  }
  return 'manual';
}

/**
 * Final grade shown for a student. 'official' (default) is the course's mode ('skip' or 'zero');
 * 'skip' and 'zero' pick one version for comparison. A lecturer override wins in every case.
 */
export function computeEffectiveFinalGrade(
  row: Pick<
    ResolvedStudentRow,
    | 'finalPercentage'
    | 'letterGrade'
    | 'mutu'
    | 'finalPercentageSkip'
    | 'letterGradeSkip'
    | 'mutuSkip'
    | 'finalPercentageZero'
    | 'letterGradeZero'
    | 'mutuZero'
  >,
  override?: FinalGradeOverrideRecord | null,
  which: 'official' | 'skip' | 'zero' = 'official'
): EffectiveFinalGrade {
  if (override && Number.isFinite(override.score)) {
    const pct = roundOneDecimal(Math.max(0, Math.min(100, override.score)));
    const tier = percentToIndonesianGrade(pct);
    return {
      finalPercentage: pct,
      letterGrade: tier.letter,
      mutu: tier.mutu,
      isOverridden: true,
      overrideNote: override.note?.trim() || null,
    };
  }
  if (which === 'skip') {
    return {
      finalPercentage: row.finalPercentageSkip,
      letterGrade: row.letterGradeSkip,
      mutu: row.mutuSkip,
      isOverridden: false,
      overrideNote: null,
    };
  }
  if (which === 'zero') {
    return {
      finalPercentage: row.finalPercentageZero,
      letterGrade: row.letterGradeZero,
      mutu: row.mutuZero,
      isOverridden: false,
      overrideNote: null,
    };
  }
  return {
    finalPercentage: row.finalPercentage,
    letterGrade: row.letterGrade,
    mutu: row.mutu,
    isOverridden: false,
    overrideNote: null,
  };
}

/**
 * True when a Penilaian grid or drawer cell represents a student assignment submission
 * that can link directly to that student's submission in the grading studio.
 *
 * Rules:
 * - Assignment columns only (`sourceType === 'assignment'` with a non-empty `sourceId`).
 * - Cell must have a non-empty `submissionId` and must not be `notApplicable` or `excused`.
 * - Scored cells (including 0) and needs-grading cells with a `submissionId` are linkable;
 *   empty/red cells without a score or needs-grading submission are not.
 */
export function isSubmissionCellLinkable(
  col: Pick<ResolvedGradebookColumn, 'sourceType' | 'sourceId'> | null | undefined,
  cell:
    | Pick<ResolvedGradebookCell, 'submissionId' | 'notApplicable' | 'status' | 'score' | 'needsGrading'>
    | null
    | undefined
): boolean {
  if (!col || col.sourceType !== 'assignment' || !col.sourceId) return false;
  if (!cell) return false;
  if (cell.notApplicable) return false;
  if (cell.status === 'excused') return false;
  if (typeof cell.submissionId !== 'string' || cell.submissionId.trim().length === 0) return false;
  return (cell.score !== null && cell.score !== undefined) || Boolean(cell.needsGrading);
}

export function isLiveAttemptCellLinkable(
  col: Pick<ResolvedGradebookColumn, 'sourceType' | 'sourceId'> | null | undefined,
  cell: Pick<ResolvedGradebookCell, 'notApplicable' | 'status' | 'score' | 'needsGrading' | 'participated'> | null | undefined
): boolean {
  return Boolean(
    col?.sourceType === 'live_session' && col.sourceId?.trim() && cell &&
    !cell.notApplicable && cell.status !== 'excused' &&
    (cell.score != null || cell.needsGrading || cell.participated)
  );
}

/**
 * True when a grid cell is an empty score that counts in the final grade (the zero-fill rule of the
 * resolver): the cell exists, has no score, is not excused, is not waiting for grading, and its
 * column is one of the zero-fill columns of the ledger.
 */
export function isEmptyCountedCell(
  cell: Pick<ResolvedGradebookCell, 'score' | 'status' | 'needsGrading' | 'notApplicable'> | null | undefined,
  columnId: string,
  zeroFillColumnIds: readonly string[]
): boolean {
  if (!cell) return false;
  if (cell.notApplicable) return false;
  if (cell.score !== null) return false;
  if (cell.status === 'excused') return false;
  if (cell.needsGrading) return false;
  return zeroFillColumnIds.includes(columnId);
}

/**
 * Number of students whose final grade changes when the course switches between 'skip' and 'zero'.
 * Students with a lecturer final override are not counted: the override wins in both modes.
 */
export function countStudentsAffectedByEmptyMode(
  rows: readonly Pick<ResolvedStudentRow, 'finalPercentageSkip' | 'finalPercentageZero' | 'student'>[],
  overridesByStudentId: ReadonlyMap<string, unknown>
): number {
  let count = 0;
  for (const row of rows) {
    if (overridesByStudentId.has(row.student.id)) continue;
    if (row.finalPercentageSkip !== row.finalPercentageZero) count += 1;
  }
  return count;
}

export function classifyStudentGradeStatus(
  row: ResolvedStudentRow,
  columns: readonly ResolvedGradebookColumn[],
  override?: FinalGradeOverrideRecord | null
): StudentGradeStatus {
  const activeCols = columns.filter((col) => col.includeInTotal);
  const baseCols = activeCols.length > 0 ? activeCols : columns;
  const checkCols = baseCols.filter((col) => !row.cellsByColumnId[col.id]?.notApplicable);
  if (checkCols.length === 0) {
    return override ? 'complete' : 'ungraded';
  }

  let scoredOrExcused = 0;
  let publishedScored = 0;
  let totalScoredNonExcused = 0;

  for (const col of checkCols) {
    const cell = row.cellsByColumnId[col.id];
    if (!cell) continue;
    if (cell.status === 'excused') {
      scoredOrExcused += 1;
      continue;
    }
    if (cell.score !== null && cell.score !== undefined) {
      scoredOrExcused += 1;
      totalScoredNonExcused += 1;
      if (cell.published && col.published) {
        publishedScored += 1;
      }
    }
  }

  if (scoredOrExcused === 0 && !override) {
    return 'ungraded';
  }

  const allComplete = scoredOrExcused >= checkCols.length || Boolean(override);
  const allPublished =
    totalScoredNonExcused > 0 &&
    publishedScored === totalScoredNonExcused &&
    checkCols.every((c) => c.published);

  if (allComplete && allPublished) {
    return 'published';
  }
  if (allComplete) {
    return 'complete';
  }
  return 'incomplete';
}

const UAS_COLUMN_RE = /\buas\b|ujian\s+akhir\s+semester|\bfinal\s+exam\b/i;

/** Returns true when a gradebook column represents the UAS / Final Exam component. */
export function isUasGradebookColumn(
  col: Pick<ResolvedGradebookColumn, 'title' | 'componentCode' | 'kind'>
): boolean {
  const combined = `${col.componentCode ?? ''} ${col.title ?? ''}`.trim();
  if (!combined) return false;
  if (UAS_COLUMN_RE.test(combined)) return true;
  if (col.kind === 'exam' && /\bfinal\b/i.test(combined)) return true;
  return false;
}

export type CoursePublishState = 'unpublished' | 'pre_uas' | 'published';

/**
 * Classifies course-level grade publication:
 * - 'unpublished': no columns are published yet
 * - 'published': every column (including UAS, if present) is published
 * - 'pre_uas': some columns are published while others (e.g. UAS) remain unpublished
 */
export function getCoursePublishState(
  columns: readonly ResolvedGradebookColumn[]
): CoursePublishState {
  if (columns.length === 0) return 'unpublished';
  const publishedCount = columns.filter((c) => c.published).length;
  if (publishedCount === 0) return 'unpublished';
  if (publishedCount === columns.length) return 'published';
  return 'pre_uas';
}

export type PreUasReadinessStatus = 'eligible' | 'missing' | 'no_requirements';

export interface PreUasReadiness {
  status: PreUasReadinessStatus;
  totalRequired: number;
  completedCount: number;
  missingColumns: ResolvedGradebookColumn[];
}

/**
 * Checks whether a student has completed all counted non-UAS components
 * (assignments, quizzes, UTS, attendance, etc.) required before UAS.
 */
export function computeStudentPreUasReadiness(
  row: ResolvedStudentRow,
  columns: readonly ResolvedGradebookColumn[],
  options?: { publishedOnly?: boolean }
): PreUasReadiness {
  const publishedOnly = options?.publishedOnly ?? false;
  const requiredCols = columns.filter((col) => {
    if (!col.includeInTotal) return false;
    if (isUasGradebookColumn(col)) return false;
    if (publishedOnly && !col.published) return false;
    if (row.cellsByColumnId[col.id]?.notApplicable) return false;
    return true;
  });

  if (requiredCols.length === 0) {
    return {
      status: 'no_requirements',
      totalRequired: 0,
      completedCount: 0,
      missingColumns: [],
    };
  }

  let completedCount = 0;
  const missingColumns: ResolvedGradebookColumn[] = [];
  for (const col of requiredCols) {
    const cell = row.cellsByColumnId[col.id];
    const isCompleted =
      Boolean(cell) &&
      (cell.status === 'excused' || (cell.score !== null && cell.score !== undefined));
    if (isCompleted) {
      completedCount += 1;
    } else {
      missingColumns.push(col);
    }
  }

  return {
    status: missingColumns.length === 0 ? 'eligible' : 'missing',
    totalRequired: requiredCols.length,
    completedCount,
    missingColumns,
  };
}

export function computePenilaianKpis(
  rows: readonly ResolvedStudentRow[],
  columns: readonly ResolvedGradebookColumn[],
  overridesByStudentId: ReadonlyMap<string, FinalGradeOverrideRecord>
): PenilaianKpiSummary {
  const studentCount = rows.length;
  const finals: number[] = [];
  let incompleteCount = 0;
  let completeCount = 0;
  let ungradedCount = 0;
  let publishedCount = 0;

  for (const row of rows) {
    const override = overridesByStudentId.get(row.student.id) ?? null;
    const eff = computeEffectiveFinalGrade(row, override);
    if (eff.finalPercentage !== null) {
      finals.push(eff.finalPercentage);
    }
    const status = classifyStudentGradeStatus(row, columns, override);
    if (status === 'published') publishedCount += 1;
    else if (status === 'complete') completeCount += 1;
    else if (status === 'ungraded') ungradedCount += 1;
    else incompleteCount += 1;
  }

  const averagePct =
    finals.length > 0
      ? roundOneDecimal(finals.reduce((sum, v) => sum + v, 0) / finals.length)
      : null;
  const highestPct = finals.length > 0 ? roundOneDecimal(Math.max(...finals)) : null;
  const lowestPct = finals.length > 0 ? roundOneDecimal(Math.min(...finals)) : null;
  const completedTotal = completeCount + publishedCount;
  const completionRatePct =
    studentCount > 0 ? Math.round((completedTotal / studentCount) * 100) : 0;

  return {
    studentCount,
    averagePct,
    highestPct,
    lowestPct,
    incompleteCount: incompleteCount + ungradedCount,
    completeCount,
    ungradedCount,
    publishedCount,
    completionRatePct,
  };
}

export function computeActiveWeightSummary(
  ledger: Pick<CourseGradebookLedger, 'columns' | 'calculationMode' | 'configuredWeightPct' | 'rpsWeightBalanced'>
): ActiveWeightSummary {
  const activeCols = ledger.columns.filter((c) => c.includeInTotal && c.kind !== 'bonus');
  const explicitWeightCols = activeCols.filter((c) => typeof c.weight === 'number' && c.weight > 0);
  if (ledger.calculationMode === 'rps_weighted' && ledger.configuredWeightPct > 0) {
    const total = roundOneDecimal(ledger.configuredWeightPct);
    return {
      totalWeightPct: total,
      isBalanced: Math.abs(total - 100) < 0.01,
      hasAnyWeights: total > 0,
      activeColumnCount: activeCols.length,
    };
  }
  if (explicitWeightCols.length > 0) {
    const total = roundOneDecimal(
      explicitWeightCols.reduce((sum, col) => sum + Number(col.weight ?? 0), 0)
    );
    return {
      totalWeightPct: total,
      isBalanced: Math.abs(total - 100) < 0.01,
      hasAnyWeights: total > 0,
      activeColumnCount: activeCols.length,
    };
  }
  return {
    totalWeightPct: 0,
    isBalanced: activeCols.length === 0,
    hasAnyWeights: false,
    activeColumnCount: activeCols.length,
  };
}

export interface GridDisplayColumn {
  id: string;
  groupKey: ColumnKindGroupKey;
  isGroupSummary: boolean;
  column?: ResolvedGradebookColumn;
  sourceColumns: ResolvedGradebookColumn[];
}

export interface GridColumnGroupBand {
  groupKey: ColumnKindGroupKey;
  collapsed: boolean;
  columnCount: number;
  totalColumnsInGroup: number;
  displayColumns: GridDisplayColumn[];
}

export function buildKindGroupedGridColumns(
  orderedVisibleColumns: readonly ResolvedGradebookColumn[],
  collapsedGroups: ReadonlySet<ColumnKindGroupKey>
): { bands: GridColumnGroupBand[]; displayColumns: GridDisplayColumn[] } {
  const byKind = new Map<ColumnKindGroupKey, ResolvedGradebookColumn[]>();
  for (const col of orderedVisibleColumns) {
    const kind = resolveColumnKindGroup(col);
    const list = byKind.get(kind);
    if (list) list.push(col);
    else byKind.set(kind, [col]);
  }

  const bands: GridColumnGroupBand[] = [];
  const displayColumns: GridDisplayColumn[] = [];

  for (const groupKey of KIND_GROUP_ORDER) {
    const cols = byKind.get(groupKey);
    if (!cols || cols.length === 0) continue;
    const collapsed = collapsedGroups.has(groupKey);
    if (collapsed) {
      const summaryCol: GridDisplayColumn = {
        id: `__group_summary__:${groupKey}`,
        groupKey,
        isGroupSummary: true,
        sourceColumns: cols,
      };
      bands.push({
        groupKey,
        collapsed: true,
        columnCount: 1,
        totalColumnsInGroup: cols.length,
        displayColumns: [summaryCol],
      });
      displayColumns.push(summaryCol);
    } else {
      const expandedCols: GridDisplayColumn[] = cols.map((col) => ({
        id: col.id,
        groupKey,
        isGroupSummary: false,
        column: col,
        sourceColumns: [col],
      }));
      bands.push({
        groupKey,
        collapsed: false,
        columnCount: expandedCols.length,
        totalColumnsInGroup: cols.length,
        displayColumns: expandedCols,
      });
      displayColumns.push(...expandedCols);
    }
  }

  return { bands, displayColumns };
}

export function computeGroupSubtotalPct(
  row: ResolvedStudentRow,
  groupColumns: readonly ResolvedGradebookColumn[]
): number | null {
  let earned = 0;
  let possible = 0;
  for (const col of groupColumns) {
    const cell = row.cellsByColumnId[col.id];
    if (!cell || cell.status === 'excused' || cell.score === null) continue;
    if (col.maxPoints <= 0) continue;
    earned += Math.max(0, Math.min(cell.score, col.maxPoints));
    possible += col.maxPoints;
  }
  if (possible <= 0) return null;
  return roundOneDecimal((earned / possible) * 100);
}

export interface GradeDistributionBucket {
  letter: IndonesianLetterGrade;
  minPct: number;
  count: number;
  pctOfScored: number;
}

export interface ScoreHistogramBucket {
  id: string;
  label: string;
  min: number;
  max: number;
  count: number;
  pctOfScored: number;
}

export interface NeedsAttentionStudent {
  row: ResolvedStudentRow;
  effective: EffectiveFinalGrade;
  missingComponentsCount: number;
  belowPassLine: boolean;
  status: StudentGradeStatus;
}

export interface PenilaianAnalyticsData {
  kpis: PenilaianKpiSummary;
  scoredCount: number;
  gradeDistribution: GradeDistributionBucket[];
  histogram: ScoreHistogramBucket[];
  needsAttention: NeedsAttentionStudent[];
  passCount: number;
  failCount: number;
}

const HISTOGRAM_DEFS = [
  { id: '0-39', label: '0-39', min: 0, max: 39.99 },
  { id: '40-54', label: '40-54', min: 40, max: 54.99 },
  { id: '55-59', label: '55-59', min: 55, max: 59.99 },
  { id: '60-69', label: '60-69', min: 60, max: 69.99 },
  { id: '70-79', label: '70-79', min: 70, max: 79.99 },
  { id: '80-89', label: '80-89', min: 80, max: 89.99 },
  { id: '90-100', label: '90-100', min: 90, max: 100.01 },
] as const;

export function computePenilaianAnalytics(
  rows: readonly ResolvedStudentRow[],
  columns: readonly ResolvedGradebookColumn[],
  overridesByStudentId: ReadonlyMap<string, FinalGradeOverrideRecord>,
  passThresholdPct = PASS_LINE_PCT
): PenilaianAnalyticsData {
  const kpis = computePenilaianKpis(rows, columns, overridesByStudentId);
  const gradeCounts = new Map<IndonesianLetterGrade, number>();
  for (const entry of INDONESIAN_GRADE_SCALE) {
    gradeCounts.set(entry.letter, 0);
  }
  const histCounts = new Map<string, number>();
  for (const h of HISTOGRAM_DEFS) {
    histCounts.set(h.id, 0);
  }

  const activeCols = columns.filter((c) => c.includeInTotal);
  const checkCols = activeCols.length > 0 ? activeCols : columns;

  let scoredCount = 0;
  let passCount = 0;
  let failCount = 0;
  const needsAttention: NeedsAttentionStudent[] = [];

  for (const row of rows) {
    const override = overridesByStudentId.get(row.student.id) ?? null;
    const effective = computeEffectiveFinalGrade(row, override);
    const status = classifyStudentGradeStatus(row, columns, override);

    let missingComponentsCount = 0;
    for (const col of checkCols) {
      const cell = row.cellsByColumnId[col.id];
      if (!cell || (cell.status !== 'excused' && cell.score === null)) {
        missingComponentsCount += 1;
      }
    }

    let belowPassLine = false;
    if (effective.finalPercentage !== null && effective.letterGrade !== null) {
      scoredCount += 1;
      gradeCounts.set(
        effective.letterGrade,
        (gradeCounts.get(effective.letterGrade) ?? 0) + 1
      );
      if (effective.finalPercentage >= passThresholdPct) {
        passCount += 1;
      } else {
        failCount += 1;
        belowPassLine = true;
      }

      const bucket = HISTOGRAM_DEFS.find(
        (b) =>
          effective.finalPercentage! >= b.min &&
          effective.finalPercentage! <= b.max
      );
      if (bucket) {
        histCounts.set(bucket.id, (histCounts.get(bucket.id) ?? 0) + 1);
      }
    }

    if (belowPassLine || missingComponentsCount > 0) {
      needsAttention.push({
        row,
        effective,
        missingComponentsCount,
        belowPassLine,
        status,
      });
    }
  }

  needsAttention.sort((a, b) => {
    if (a.belowPassLine !== b.belowPassLine) return a.belowPassLine ? -1 : 1;
    const sa = a.effective.finalPercentage ?? 999;
    const sb = b.effective.finalPercentage ?? 999;
    if (sa !== sb) return sa - sb;
    if (b.missingComponentsCount !== a.missingComponentsCount) {
      return b.missingComponentsCount - a.missingComponentsCount;
    }
    return a.row.student.name.localeCompare(b.row.student.name);
  });

  const gradeDistribution: GradeDistributionBucket[] = INDONESIAN_GRADE_SCALE.map((tier) => {
    const count = gradeCounts.get(tier.letter) ?? 0;
    return {
      letter: tier.letter,
      minPct: tier.minPct,
      count,
      pctOfScored: scoredCount > 0 ? Math.round((count / scoredCount) * 100) : 0,
    };
  });

  const histogram: ScoreHistogramBucket[] = HISTOGRAM_DEFS.map((b) => {
    const count = histCounts.get(b.id) ?? 0;
    return {
      id: b.id,
      label: b.label,
      min: b.min,
      max: b.max,
      count,
      pctOfScored: scoredCount > 0 ? Math.round((count / scoredCount) * 100) : 0,
    };
  });

  return {
    kpis,
    scoredCount,
    gradeDistribution,
    histogram,
    needsAttention,
    passCount,
    failCount,
  };
}

// ==========================================
// 2D VIRTUALIZATION WINDOWING MATH
// ==========================================
export interface RowWindowResult {
  startIndex: number;
  endIndex: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
}

export function computeRowWindow(params: {
  scrollTop: number;
  viewportHeight: number;
  totalRows: number;
  rowHeight: number;
  overscan?: number;
}): RowWindowResult {
  const { totalRows, rowHeight } = params;
  const overscan = params.overscan ?? 6;
  if (totalRows <= 0 || rowHeight <= 0) {
    return { startIndex: 0, endIndex: 0, topSpacerPx: 0, bottomSpacerPx: 0 };
  }
  const safeTop = Math.max(0, params.scrollTop);
  const safeHeight = Math.max(rowHeight, params.viewportHeight);
  const firstVisible = Math.floor(safeTop / rowHeight);
  const visibleCount = Math.ceil(safeHeight / rowHeight) + 1;
  const startIndex = Math.max(0, firstVisible - overscan);
  const endIndex = Math.min(totalRows, firstVisible + visibleCount + overscan);
  const topSpacerPx = startIndex * rowHeight;
  const bottomSpacerPx = Math.max(0, (totalRows - endIndex) * rowHeight);
  return { startIndex, endIndex, topSpacerPx, bottomSpacerPx };
}

export interface ColumnWindowResult {
  startCol: number;
  endCol: number;
  leftSpacerPx: number;
  rightSpacerPx: number;
  totalWidthPx: number;
  offsets: number[];
}

export function computeColumnWindow(params: {
  scrollLeft: number;
  viewportWidth: number;
  columnWidths: readonly number[];
  overscanPx?: number;
}): ColumnWindowResult {
  const { columnWidths } = params;
  const overscanPx = params.overscanPx ?? 240;
  const n = columnWidths.length;
  const offsets: number[] = new Array(n);
  let totalWidthPx = 0;
  for (let i = 0; i < n; i++) {
    offsets[i] = totalWidthPx;
    totalWidthPx += Math.max(COL_MIN_WIDTH, columnWidths[i] ?? COL_DEFAULT_WIDTH);
  }
  if (n === 0) {
    return {
      startCol: 0,
      endCol: 0,
      leftSpacerPx: 0,
      rightSpacerPx: 0,
      totalWidthPx: 0,
      offsets: [],
    };
  }
  const safeLeft = Math.max(0, params.scrollLeft);
  const safeViewport = Math.max(200, params.viewportWidth);
  const minX = Math.max(0, safeLeft - overscanPx);
  const maxX = safeLeft + safeViewport + overscanPx;

  let startCol = 0;
  while (startCol < n && offsets[startCol] + columnWidths[startCol] < minX) {
    startCol++;
  }
  let endCol = startCol;
  while (endCol < n && offsets[endCol] < maxX) {
    endCol++;
  }
  if (endCol <= startCol && n > 0) {
    endCol = Math.min(n, startCol + 1);
  }

  const leftSpacerPx = startCol < n ? offsets[startCol] : totalWidthPx;
  const endRightEdge = endCol < n ? offsets[endCol] : totalWidthPx;
  const rightSpacerPx = Math.max(0, totalWidthPx - endRightEdge);

  return {
    startCol,
    endCol,
    leftSpacerPx,
    rightSpacerPx,
    totalWidthPx,
    offsets,
  };
}

// ==========================================
// LAYOUT PERSISTENCE (localStorage-safe)
// ==========================================
export interface PenilaianLayoutPrefs {
  studentWidth: number;
  kelasWidth: number;
  finalWidth: number;
  gradeWidth: number;
  statusWidth: number;
  widths: Record<string, number>;
  order: string[];
  hiddenIds: string[];
  rightPinned: boolean;
  density: PenilaianGridDensity;
  expandedHeaders: boolean;
  collapsedGroups: ColumnKindGroupKey[];
}

export const DEFAULT_LAYOUT_PREFS: PenilaianLayoutPrefs = {
  studentWidth: STUDENT_COL_DEFAULT_WIDTH,
  kelasWidth: KELAS_COL_DEFAULT_WIDTH,
  finalWidth: RESULT_FINAL_WIDTH,
  gradeWidth: RESULT_GRADE_WIDTH,
  statusWidth: RESULT_STATUS_WIDTH,
  widths: {},
  order: [],
  hiddenIds: [],
  rightPinned: true,
  density: 'comfortable',
  expandedHeaders: false,
  collapsedGroups: [],
};

function createDefaultLayoutPrefs(): PenilaianLayoutPrefs {
  return {
    ...DEFAULT_LAYOUT_PREFS,
    widths: {},
    order: [],
    hiddenIds: [],
    collapsedGroups: [],
  };
}

export function layoutPrefsStorageKey(lecturerId: string, courseId: string): string {
  return `laras:penilaian:layout:${lecturerId || 'default'}:${courseId}`;
}

export function loadLayoutPrefs(lecturerId: string, courseId: string): PenilaianLayoutPrefs {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return createDefaultLayoutPrefs();
    const raw = window.localStorage.getItem(layoutPrefsStorageKey(lecturerId, courseId));
    if (!raw) return createDefaultLayoutPrefs();
    const parsed = JSON.parse(raw) as Partial<PenilaianLayoutPrefs>;
    const widths: Record<string, number> = {};
    if (parsed.widths && typeof parsed.widths === 'object') {
      for (const [k, v] of Object.entries(parsed.widths)) {
        if (typeof v === 'number' && Number.isFinite(v)) {
          widths[k] = clampColumnWidth(v, false);
        }
      }
    }
    return {
      studentWidth: clampPinnedColumnWidth('student', parsed.studentWidth ?? STUDENT_COL_DEFAULT_WIDTH),
      kelasWidth: clampPinnedColumnWidth('kelas', parsed.kelasWidth ?? KELAS_COL_DEFAULT_WIDTH),
      finalWidth: clampPinnedColumnWidth('final', parsed.finalWidth ?? RESULT_FINAL_WIDTH),
      gradeWidth: clampPinnedColumnWidth('grade', parsed.gradeWidth ?? RESULT_GRADE_WIDTH),
      statusWidth: clampPinnedColumnWidth('status', parsed.statusWidth ?? RESULT_STATUS_WIDTH),
      widths,
      order: Array.isArray(parsed.order) ? parsed.order.filter((x): x is string => typeof x === 'string') : [],
      hiddenIds: Array.isArray(parsed.hiddenIds)
        ? parsed.hiddenIds.filter((x): x is string => typeof x === 'string')
        : [],
      rightPinned: typeof parsed.rightPinned === 'boolean' ? parsed.rightPinned : true,
      density: parsed.density === 'compact' ? 'compact' : 'comfortable',
      expandedHeaders: parsed.expandedHeaders === true,
      collapsedGroups: Array.isArray(parsed.collapsedGroups)
        ? parsed.collapsedGroups.filter((g): g is ColumnKindGroupKey =>
            (KIND_GROUP_ORDER as readonly string[]).includes(g)
          )
        : [],
    };
  } catch {
    return createDefaultLayoutPrefs();
  }
}

export function saveLayoutPrefs(
  lecturerId: string,
  courseId: string,
  prefs: PenilaianLayoutPrefs
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(layoutPrefsStorageKey(lecturerId, courseId), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

const LAST_COURSE_STORAGE_KEY = 'laras:penilaian:lastCourseId';

export function loadLastPenilaianCourseId(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const val = window.localStorage.getItem(LAST_COURSE_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

export function saveLastPenilaianCourseId(courseId: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(LAST_COURSE_STORAGE_KEY, courseId);
  } catch {
    // Ignore storage errors
  }
}

export function expandedPrefStorageKey(lecturerId: string): string {
  return `laras:penilaian:expanded:${lecturerId || 'default'}`;
}

export function loadExpandedPref(lecturerId: string): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(expandedPrefStorageKey(lecturerId)) === '1';
  } catch {
    return false;
  }
}

export function saveExpandedPref(lecturerId: string, expanded: boolean): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(expandedPrefStorageKey(lecturerId), expanded ? '1' : '0');
  } catch {
    // Ignore storage quota / privacy mode failures
  }
}

export function parseExpandedQueryParam(raw: string | null | undefined): boolean | undefined {
  if (raw === '1' || raw === 'true') return true;
  if (raw === '0' || raw === 'false') return false;
  return undefined;
}

export function resolveInitialExpandedState(params: {
  urlExpanded?: boolean;
  lecturerId: string;
  activeTab?: PenilaianTab;
}): boolean {
  if (params.activeTab && params.activeTab !== 'nilai') {
    return false;
  }
  if (params.urlExpanded !== undefined) {
    return params.urlExpanded;
  }
  return loadExpandedPref(params.lecturerId);
}

export function formatCourseSummaryLine(course: Course): string {
  return `${course.code} - ${course.title}`;
}

