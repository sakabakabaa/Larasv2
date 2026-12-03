import type { Course } from '../types/lms';
import type { ClassSection } from '../data/api/types';
import type {
  ResolvedGradebookCell,
  ResolvedGradebookColumn,
  ResolvedStudentRow,
} from './gradebook';
import {
  KIND_GROUP_ORDER,
  PASS_LINE_PCT,
  classifyStudentGradeStatus,
  computeEffectiveFinalGrade,
  computeGroupSubtotalPct,
  resolveColumnKindGroup,
  type ColumnKindGroupKey,
  type EffectiveFinalGrade,
  type FinalGradeOverrideRecord,
  type StudentGradeStatus,
} from './penilaianWorkspace';

export type ReportCardAudience = 'lecturer' | 'student';

export type ReportCardItemStatus =
  | 'graded'
  | 'needs_grading'
  | 'excused'
  | 'missing'
  | 'not_graded';

export interface ReportCardItem {
  column: ResolvedGradebookColumn;
  cell: ResolvedGradebookCell | undefined;
  groupKey: ColumnKindGroupKey;
  status: ReportCardItemStatus;
  score: number | null;
  maxPoints: number;
  normalizedPct: number | null;
  isUnpublished: boolean;
  /** Explicit column weight % when configured on the column itself. */
  itemWeightPct: number | null;
  /** Bonus point cap when column kind is 'bonus'. */
  bonusCap: number | null;
}

export interface ReportCardGroup {
  groupKey: ColumnKindGroupKey;
  /** Stable unique key for rendering (component-scoped in student RPS mode, groupKey otherwise). */
  sectionKey: string;
  /** Plain RPS component title when grouped by RPS component, null when falling back to kind group label. */
  componentTitle: string | null;
  /** True when the section has one item titled like the section; the row then omits its title. */
  compactItem: boolean;
  /** True when items have no own weight, share one component and equal max points. */
  weightSharedEqually: boolean;
  items: ReportCardItem[];
  /** Configured weight % attributed to this group, or null when unweighted/bonus. */
  weightPct: number | null;
  /** Points-weighted subtotal percentage across scored items in this group. */
  subtotalPct: number | null;
  /** Contribution to the final score in points (e.g. 26.4 pts or +4.0 bonus pts). */
  contributionPts: number | null;
  isBonus: boolean;
  scoredCount: number;
  totalCount: number;
}

export type ReportCardAttentionKind =
  | 'missing_assignments'
  | 'missing_items'
  | 'weight_unbalanced';

export interface ReportCardAttentionFlag {
  kind: ReportCardAttentionKind;
  count: number;
  /** Column ID to scroll to (or '__breakdown__' for weight warning). */
  targetColumnId: string;
  targetGroupKey: ColumnKindGroupKey | null;
  /** Used for weight_unbalanced details. */
  totalWeightPct?: number;
}

export interface ReportCardCpmkRow {
  code: string;
  description: string;
  achievementPct: number | null;
  scoredItemCount: number;
  totalItemCount: number;
}

export interface ReportCardCoverage {
  mode: 'weighted' | 'items';
  covered: number;
  total: number;
  percent: number;
}

export interface StudentReportCardModel {
  audience: ReportCardAudience;
  initials: string;
  sectionLabel: string | null;
  effective: EffectiveFinalGrade;
  status: StudentGradeStatus;
  /** True when grade is provisional (missing/unpublished components or no final score yet). */
  provisional: boolean;
  /** True in student mode when hidden graded items or ungraded/unpublished components remain. */
  hasUnpublishedNotice: boolean;
  /** True when effective.finalPercentage >= PASS_LINE_PCT, false when below, null when ungraded or provisional in student mode. */
  passed: boolean | null;
  passLinePct: number;
  /** Alternate empty-cell mode comparison line (null when overridden, equal, or student audience). */
  alternateEmptyMode: {
    mode: 'skip' | 'zero';
    score: number;
  } | null;
  coverage: ReportCardCoverage;
  groups: ReportCardGroup[];
  /** Lecturer only: graded items whose scores are not published to the student yet. */
  unpublishedCount: number;
  /** Publication state whose rows get a marker (the minority among graded rows); null when there is no split. */
  minorityPublication: 'published' | 'unpublished' | null;
  attentionFlags: ReportCardAttentionFlag[];
  cpmkRows: ReportCardCpmkRow[];
  applicableItemCount: number;
  scoredOrExcusedCount: number;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function getStudentInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function classifyItemStatus(
  col: ResolvedGradebookColumn,
  cell: ResolvedGradebookCell | undefined,
  isStudent: boolean
): ReportCardItemStatus {
  if (cell?.status === 'excused') return 'excused';
  if (isStudent) {
    // Student view never exposes unpublished scores or lecturer-side "missing" / "needs_grading" flags.
    if (cell && cell.published && cell.score !== null && cell.score !== undefined) {
      return 'graded';
    }
    return 'not_graded';
  }
  if (cell && cell.score !== null && cell.score !== undefined) return 'graded';
  if (cell?.needsGrading) return 'needs_grading';
  if (cell?.status === 'missing') return 'missing';
  // Past-due unsubmitted assignment without a score counts as missing if marked so;
  // otherwise remains not_graded.
  void col;
  return 'not_graded';
}

function computePublishedGroupSubtotalPct(
  row: ResolvedStudentRow,
  groupColumns: readonly ResolvedGradebookColumn[]
): number | null {
  let earned = 0;
  let possible = 0;
  for (const col of groupColumns) {
    if (!col.includeInTotal || col.kind === 'bonus' || !col.published) continue;
    const cell = row.cellsByColumnId[col.id];
    if (!cell || cell.notApplicable || cell.status === 'excused') continue;
    if (!cell.published || cell.score === null || cell.score === undefined) continue;
    const maxPts = col.maxPoints > 0 ? col.maxPoints : 100;
    earned += Math.max(0, Math.min(cell.score, maxPts));
    possible += maxPts;
  }
  if (possible <= 0) return null;
  return round1((earned / possible) * 100);
}

function buildCpmkRows(
  course: Course,
  row: ResolvedStudentRow,
  applicableColumns: readonly ResolvedGradebookColumn[]
): ReportCardCpmkRow[] {
  const cpmkOutcomes = course.cpmkOutcomes ?? [];
  const components = course.assessmentComponents ?? [];
  if (cpmkOutcomes.length === 0 || components.length === 0) return [];

  const validCpmkCodes = new Set(cpmkOutcomes.map((c) => c.code));
  const subToCpmk = new Map<string, string>();
  for (const sub of course.subCpmkOutcomes ?? []) {
    if (sub.code && sub.cpmkCode && validCpmkCodes.has(sub.cpmkCode)) {
      subToCpmk.set(sub.code, sub.cpmkCode);
    }
  }

  // Collect componentCode -> Set<parentCpmkCode> from AssessmentComponent.subCpmkCodes
  // and (when component itself omits subCpmkCodes) from CourseSection.assessmentCodes links.
  const compToCpmks = new Map<string, Set<string>>();
  const addCompCpmk = (compCode: string, cpmkCode: string) => {
    if (!validCpmkCodes.has(cpmkCode)) return;
    let set = compToCpmks.get(compCode);
    if (!set) {
      set = new Set<string>();
      compToCpmks.set(compCode, set);
    }
    set.add(cpmkCode);
  };

  for (const comp of components) {
    for (const rawCode of comp.subCpmkCodes ?? []) {
      const parent = subToCpmk.get(rawCode) ?? (validCpmkCodes.has(rawCode) ? rawCode : null);
      if (parent) addCompCpmk(comp.code, parent);
    }
  }

  for (const section of course.sections ?? []) {
    const linkedAssessments = section.assessmentCodes ?? [];
    if (linkedAssessments.length === 0) continue;
    const sectionCpmks = new Set<string>();
    for (const cCode of section.cpmkCodes ?? []) {
      if (validCpmkCodes.has(cCode)) sectionCpmks.add(cCode);
    }
    for (const sCode of section.subCpmkCodes ?? []) {
      const parent = subToCpmk.get(sCode);
      if (parent) sectionCpmks.add(parent);
    }
    if (sectionCpmks.size === 0) continue;
    for (const compCode of linkedAssessments) {
      if (compToCpmks.has(compCode)) continue;
      for (const cpmkCode of sectionCpmks) {
        addCompCpmk(compCode, cpmkCode);
      }
    }
  }

  if (compToCpmks.size === 0) return [];

  // Map each CPMK to its applicable included regular columns & mapped components.
  const colsByCompCode = new Map<string, ResolvedGradebookColumn[]>();
  for (const col of applicableColumns) {
    if (!col.includeInTotal || col.kind === 'bonus' || !col.componentCode) continue;
    const list = colsByCompCode.get(col.componentCode);
    if (list) list.push(col);
    else colsByCompCode.set(col.componentCode, [col]);
  }

  const rows: ReportCardCpmkRow[] = [];
  for (const cpmk of cpmkOutcomes) {
    const mappedCompCodes: string[] = [];
    for (const comp of components) {
      if (compToCpmks.get(comp.code)?.has(cpmk.code)) {
        mappedCompCodes.push(comp.code);
      }
    }
    if (mappedCompCodes.length === 0) continue;

    const mappedCols: ResolvedGradebookColumn[] = [];
    for (const code of mappedCompCodes) {
      const cols = colsByCompCode.get(code);
      if (cols) mappedCols.push(...cols);
    }
    if (mappedCols.length === 0) continue;

    // Prefer weighted roll-up across mapped component subtotals when available;
    // otherwise fall back to points-weighted percentage across mapped columns.
    let weightedSum = 0;
    let weightTotal = 0;
    let unweightedSum = 0;
    let unweightedCount = 0;
    let scoredItemCount = 0;

    for (const col of mappedCols) {
      const cell = row.cellsByColumnId[col.id];
      if (cell && cell.status !== 'excused' && cell.score !== null) {
        scoredItemCount += 1;
      }
    }

    for (const compCode of mappedCompCodes) {
      const sub = row.componentSubtotals[compCode];
      if (sub && sub.percentage !== null) {
        if (sub.weight > 0) {
          weightedSum += sub.percentage * sub.weight;
          weightTotal += sub.weight;
        }
        unweightedSum += sub.percentage;
        unweightedCount += 1;
      }
    }

    let achievementPct: number | null = null;
    if (weightTotal > 0) {
      achievementPct = round1(weightedSum / weightTotal);
    } else if (unweightedCount > 0) {
      achievementPct = round1(unweightedSum / unweightedCount);
    } else {
      achievementPct = computeGroupSubtotalPct(row, mappedCols);
    }

    rows.push({
      code: cpmk.code,
      description: cpmk.description,
      achievementPct,
      scoredItemCount,
      totalItemCount: mappedCols.length,
    });
  }

  return rows;
}

interface ReportCardSectionSpec {
  sectionKey: string;
  groupKey: ColumnKindGroupKey;
  cols: ResolvedGradebookColumn[];
  /** RPS component code of this section; null for bonus or columns without a component. */
  componentCode: string | null;
  /** Name before disambiguation; null means show the kind label. */
  baseTitle: string | null;
  /** Section header: baseTitle, plus the code when another component has the same name. */
  displayTitle: string | null;
}

/**
 * Splits each kind group into one section per RPS component, in RPS component order, so a
 * mixed group (e.g. "Manual" holding several components) reads as one block per component.
 * Naming matches the Penilaian grid bands (RPS title; a lone column without a component uses
 * its own title). Bonus stays one section. Shared by both audiences: the audience only changes
 * which columns and scores reach colsByGroup.
 */
function buildReportCardSections(
  course: Course,
  colsByGroup: ReadonlyMap<ColumnKindGroupKey, ResolvedGradebookColumn[]>,
  rpsTitleByCode: ReadonlyMap<string, string>
): ReportCardSectionSpec[] {
  const rpsOrder = new Map<string, number>();
  (course.assessmentComponents ?? []).forEach((comp, idx) => {
    if (comp.code && !rpsOrder.has(comp.code)) rpsOrder.set(comp.code, idx);
  });

  const specs: Omit<ReportCardSectionSpec, 'displayTitle'>[] = [];
  for (const groupKey of KIND_GROUP_ORDER) {
    const groupCols = colsByGroup.get(groupKey);
    if (!groupCols || groupCols.length === 0) continue;

    if (groupKey === 'bonus') {
      specs.push({
        sectionKey: groupKey,
        groupKey,
        cols: groupCols,
        componentCode: null,
        baseTitle: null,
      });
      continue;
    }

    const byCode = new Map<string | null, ResolvedGradebookColumn[]>();
    for (const col of groupCols) {
      const code = col.componentCode || null;
      const list = byCode.get(code);
      if (list) list.push(col);
      else byCode.set(code, [col]);
    }

    const codes = [...byCode.keys()].sort((a, b) => {
      if (a === b) return 0;
      if (a === null) return 1;
      if (b === null) return -1;
      return (
        (rpsOrder.get(a) ?? Number.MAX_SAFE_INTEGER) - (rpsOrder.get(b) ?? Number.MAX_SAFE_INTEGER)
      );
    });

    for (const code of codes) {
      const cols = byCode.get(code) ?? [];
      let baseTitle: string | null;
      if (code !== null) {
        baseTitle = rpsTitleByCode.get(code) ?? null;
      } else {
        baseTitle = cols.length === 1 ? cols[0].title.trim() || null : null;
      }
      specs.push({
        sectionKey: `${groupKey}:${code ?? 'none'}`,
        groupKey,
        cols,
        componentCode: code,
        baseTitle,
      });
    }
  }

  // Two different components with the same name would look identical: append the code only when
  // it differs from the display name (ignoring case).
  const componentsByTitle = new Map<string, Set<string>>();
  for (const spec of specs) {
    if (!spec.baseTitle || !spec.componentCode) continue;
    const key = spec.baseTitle.trim().toLowerCase();
    const set = componentsByTitle.get(key) ?? new Set<string>();
    set.add(spec.componentCode);
    componentsByTitle.set(key, set);
  }

  return specs.map((spec) => {
    const baseKey = spec.baseTitle?.trim().toLowerCase() ?? null;
    const clashes =
      baseKey !== null &&
      spec.componentCode !== null &&
      (componentsByTitle.get(baseKey)?.size ?? 0) > 1;
    const codeDiffers =
      clashes && spec.componentCode!.trim().toLowerCase() !== baseKey;
    return {
      ...spec,
      displayTitle: codeDiffers ? `${spec.baseTitle} (${spec.componentCode})` : spec.baseTitle,
    };
  });
}

export function buildStudentReportCardModel(params: {
  course: Course;
  row: ResolvedStudentRow;
  columns: readonly ResolvedGradebookColumn[];
  sections?: readonly ClassSection[];
  override?: FinalGradeOverrideRecord | null;
  audience?: ReportCardAudience;
}): StudentReportCardModel {
  const {
    course,
    row,
    columns,
    sections = [],
    override = null,
    audience = 'lecturer',
  } = params;
  const isStudent = audience === 'student';

  const initials = getStudentInitials(row.student.name);
  const sectionLabel = row.student.sectionId
    ? sections.find((s) => s.id === row.student.sectionId)?.name ?? row.student.sectionName ?? null
    : row.student.sectionName ?? null;

  const rawEffective = computeEffectiveFinalGrade(row, override);
  // In student mode, display the final score plainly without lecturer override explanation or provenance.
  const effective: EffectiveFinalGrade = isStudent
    ? {
        finalPercentage: rawEffective.finalPercentage,
        letterGrade: rawEffective.letterGrade,
        mutu: rawEffective.mutu,
        isOverridden: false,
        overrideNote: null,
      }
    : rawEffective;

  const status = classifyStudentGradeStatus(row, columns, isStudent ? null : override);

  // Alternate empty-cell mode comparison (lecturer only; hidden when overridden or equal)
  const activeEmptyMode: 'skip' | 'zero' = course.emptyCellMode ?? 'skip';
  const skipPct = isStudent
    ? null
    : computeEffectiveFinalGrade(row, override, 'skip').finalPercentage;
  const zeroPct = isStudent
    ? null
    : computeEffectiveFinalGrade(row, override, 'zero').finalPercentage;
  let alternateEmptyMode: StudentReportCardModel['alternateEmptyMode'] = null;
  if (!isStudent && !effective.isOverridden && skipPct !== zeroPct) {
    if (activeEmptyMode === 'skip' && zeroPct !== null) {
      alternateEmptyMode = { mode: 'zero', score: zeroPct };
    } else if (activeEmptyMode === 'zero' && skipPct !== null) {
      alternateEmptyMode = { mode: 'skip', score: skipPct };
    }
  }

  // Hide other-class (notApplicable) items; for student audience also strictly strip unpublished columns.
  const hasHiddenUnpublishedColumn =
    isStudent &&
    columns.some((col) => !col.published && !row.cellsByColumnId[col.id]?.notApplicable);
  const applicableColumns = columns.filter((col) => {
    if (row.cellsByColumnId[col.id]?.notApplicable) return false;
    if (isStudent && !col.published) return false;
    return true;
  });
  const hasHiddenUnpublishedCell =
    isStudent &&
    applicableColumns.some((col) => {
      const cell = row.cellsByColumnId[col.id];
      return Boolean(cell && cell.score !== null && !cell.published);
    });
  const includedRegularCols = applicableColumns.filter(
    (c) => c.includeInTotal && c.kind !== 'bonus'
  );

  // Determine weight model consistent with gradebook.ts
  const isRpsWeighted = row.configuredWeightPct > 0;
  const explicitColumnWeightSum = includedRegularCols
    .filter((c) => typeof c.weight === 'number' && c.weight > 0)
    .reduce((sum, c) => sum + Number(c.weight ?? 0), 0);
  const effectiveTotalWeight = isRpsWeighted
    ? row.configuredWeightPct
    : round1(explicitColumnWeightSum);

  // Helper to materialize one item row (never exposing unpublished scores in student mode)
  let scoredOrExcusedCount = 0;
  const buildReportItem = (
    col: ResolvedGradebookColumn,
    groupKey: ColumnKindGroupKey,
    isBonus: boolean
  ): ReportCardItem => {
    const rawCell = row.cellsByColumnId[col.id];
    const safeCell =
      isStudent && rawCell && !rawCell.published
        ? { ...rawCell, score: null }
        : rawCell;
    const itemStatus = classifyItemStatus(col, safeCell, isStudent);
    const score = itemStatus === 'graded' ? safeCell!.score! : null;
    if (itemStatus === 'graded' || itemStatus === 'excused') {
      scoredOrExcusedCount += 1;
    }
    const normalizedPct =
      score !== null && col.maxPoints > 0
        ? round1((Math.max(0, Math.min(score, col.maxPoints)) / col.maxPoints) * 100)
        : null;
    const isUnpublished = isStudent
      ? false
      : itemStatus === 'graded' && (!col.published || !rawCell?.published);
    const itemWeightPct =
      col.includeInTotal && !isBonus && typeof col.weight === 'number' && col.weight > 0
        ? round1(col.weight)
        : null;
    const bonusCap = isBonus
      ? col.bonusMax > 0
        ? col.bonusMax
        : col.maxPoints
      : null;

    return {
      column: col,
      cell: safeCell,
      groupKey,
      status: itemStatus,
      score,
      maxPoints: col.maxPoints,
      normalizedPct,
      isUnpublished,
      itemWeightPct,
      bonusCap,
    };
  };

  const courseComponents = course.assessmentComponents ?? [];

  // One grouping path for both audiences. The audience only filters the data above
  // (applicableColumns, buildReportItem, and published-only subtotals for students).
  const colsByGroup = new Map<ColumnKindGroupKey, ResolvedGradebookColumn[]>();
  for (const col of applicableColumns) {
    const groupKey = resolveColumnKindGroup(col);
    const list = colsByGroup.get(groupKey);
    if (list) list.push(col);
    else colsByGroup.set(groupKey, [col]);
  }
  const rpsTitleByCode = new Map<string, string>();
  for (const comp of courseComponents) {
    if (comp.code && comp.title) rpsTitleByCode.set(comp.code, comp.title);
  }
  const sectionSpecs = buildReportCardSections(course, colsByGroup, rpsTitleByCode);

  // Regular columns per RPS component: a component split across sections shares its weight.
  const totalColsPerCompCode = new Map<string, number>();
  if (isRpsWeighted) {
    for (const col of includedRegularCols) {
      if (!col.componentCode) continue;
      totalColsPerCompCode.set(
        col.componentCode,
        (totalColsPerCompCode.get(col.componentCode) ?? 0) + 1
      );
    }
  }
  const denom = effectiveTotalWeight > 0 ? effectiveTotalWeight : 100;

  const groups: ReportCardGroup[] = [];
  for (const spec of sectionSpecs) {
    const { groupKey, cols: sectionCols } = spec;
    const isBonus = groupKey === 'bonus';
    const items: ReportCardItem[] = sectionCols.map((col) =>
      buildReportItem(col, groupKey, isBonus)
    );
    const scoredCount = items.filter((i) => i.status === 'graded').length;
    // Students get published-only subtotals; lecturers get subtotals over all entered scores.
    const subtotalPct = isBonus
      ? null
      : isStudent
      ? computePublishedGroupSubtotalPct(row, sectionCols)
      : computeGroupSubtotalPct(row, sectionCols);

    let weightPct: number | null = null;
    let contributionPts: number | null = null;

    if (isBonus) {
      let bonusEarned = 0;
      let anyScoredBonus = false;
      for (const item of items) {
        if (!item.column.includeInTotal || item.score === null) continue;
        const cap = item.bonusCap ?? item.maxPoints;
        bonusEarned += Math.max(0, Math.min(item.score, cap));
        anyScoredBonus = true;
      }
      contributionPts = anyScoredBonus ? round1(bonusEarned) : null;
    } else if (isRpsWeighted) {
      const regularCols = sectionCols.filter((c) => c.includeInTotal && c.kind !== 'bonus');
      const code = spec.componentCode;
      if (code !== null && regularCols.length > 0) {
        const sub = row.componentSubtotals[code];
        const totalInComp = totalColsPerCompCode.get(code) ?? regularCols.length;
        const share = totalInComp > 0 ? regularCols.length / totalInComp : 1;
        const attributedWeight = (sub ? sub.weight : 0) * share;
        if (attributedWeight > 0) {
          weightPct = round1(attributedWeight);
          const pctToUse = isStudent
            ? computePublishedGroupSubtotalPct(row, regularCols)
            : share < 1
            ? computeGroupSubtotalPct(row, regularCols)
            : sub?.percentage ?? null;
          if (pctToUse !== null) {
            contributionPts = round1((pctToUse * attributedWeight) / denom);
          }
        }
      }
    } else if (explicitColumnWeightSum > 0) {
      const weightedCols = sectionCols.filter(
        (c) =>
          c.includeInTotal &&
          c.kind !== 'bonus' &&
          typeof c.weight === 'number' &&
          c.weight > 0
      );
      const grpWeight = weightedCols.reduce((sum, c) => sum + Number(c.weight ?? 0), 0);
      weightPct = grpWeight > 0 ? round1(grpWeight) : null;

      let grpContribution = 0;
      let hasScoredContribution = false;
      for (const item of items) {
        if (item.normalizedPct !== null && item.itemWeightPct !== null) {
          grpContribution += (item.normalizedPct * item.itemWeightPct) / explicitColumnWeightSum;
          hasScoredContribution = true;
        }
      }
      contributionPts = hasScoredContribution ? round1(grpContribution) : null;
    }

    const weightSharedEqually =
      !isBonus &&
      weightPct !== null &&
      spec.displayTitle !== null &&
      sectionCols.length >= 2 &&
      sectionCols.every((c) => !(typeof c.weight === 'number' && c.weight > 0)) &&
      new Set(sectionCols.map((c) => c.maxPoints)).size === 1;

    const compactItem =
      !isBonus &&
      items.length === 1 &&
      spec.baseTitle !== null &&
      sectionCols[0].title.trim().toLowerCase() === spec.baseTitle.trim().toLowerCase();

    groups.push({
      groupKey,
      sectionKey: spec.sectionKey,
      componentTitle: spec.displayTitle,
      compactItem,
      weightSharedEqually,
      items,
      weightPct,
      subtotalPct,
      contributionPts,
      isBonus,
      scoredCount,
      totalCount: items.length,
    });
  }

  // Covered weight / item progress bar
  let coverage: ReportCardCoverage;
  if (isRpsWeighted) {
    const covered = round1(row.coveredWeightPct);
    const total = round1(row.configuredWeightPct);
    const percent = total > 0 ? Math.min(100, Math.max(0, Math.round((covered / total) * 100))) : 0;
    coverage = { mode: 'weighted', covered, total, percent };
  } else if (explicitColumnWeightSum > 0) {
    let covered = 0;
    for (const col of includedRegularCols) {
      if (!col.weight || col.weight <= 0) continue;
      const cell = row.cellsByColumnId[col.id];
      const cellAllowed = !isStudent || Boolean(cell?.published);
      if (cell && cellAllowed && cell.status !== 'excused' && cell.score !== null) {
        covered += col.weight;
      }
    }
    const coveredRounded = round1(covered);
    const totalRounded = round1(explicitColumnWeightSum);
    const percent =
      totalRounded > 0
        ? Math.min(100, Math.max(0, Math.round((coveredRounded / totalRounded) * 100)))
        : 0;
    coverage = { mode: 'weighted', covered: coveredRounded, total: totalRounded, percent };
  } else {
    const baseCols = includedRegularCols.length > 0 ? includedRegularCols : applicableColumns;
    const covered = baseCols.filter((col) => {
      const cell = row.cellsByColumnId[col.id];
      if (!cell) return false;
      if (cell.status === 'excused') return true;
      if (isStudent && !cell.published) return false;
      return cell.score !== null;
    }).length;
    const total = baseCols.length;
    const percent = total > 0 ? Math.min(100, Math.max(0, Math.round((covered / total) * 100))) : 0;
    coverage = { mode: 'items', covered, total, percent };
  }

  const allItems = groups.flatMap((g) => g.items);

  // Lecturer publication summary: one banner for unpublished graded scores, and a marker only on
  // the minority publication state among graded rows (ties mark the unpublished rows).
  const unpublishedCount = allItems.filter((item) => item.isUnpublished).length;
  const unpublishedGraded = allItems.filter(
    (item) => item.status === 'graded' && item.isUnpublished
  ).length;
  const publishedGraded = allItems.filter(
    (item) => item.status === 'graded' && !item.isUnpublished
  ).length;
  let minorityPublication: StudentReportCardModel['minorityPublication'] = null;
  if (unpublishedGraded > 0 && publishedGraded > 0) {
    minorityPublication = unpublishedGraded <= publishedGraded ? 'unpublished' : 'published';
  }

  // Provisional & Pass/Not pass gating
  let hasUnpublishedNotice = false;
  let provisional = false;
  let passed: boolean | null = null;

  if (isStudent) {
    const missingConfiguredComponent = isRpsWeighted
      ? courseComponents.some((comp) => {
          const w = typeof comp.weight === 'number' ? comp.weight : 0;
          if (w <= 0) return false;
          const sub = row.componentSubtotals[comp.code];
          return !sub || sub.percentage === null || sub.percentage === undefined;
        }) || (coverage.total > 0 && coverage.covered + 0.01 < coverage.total)
      : coverage.total > 0 && coverage.covered < coverage.total;

    const hasUngradedVisibleItem = allItems.some(
      (item) =>
        item.column.includeInTotal &&
        item.column.kind !== 'bonus' &&
        item.status !== 'graded' &&
        item.status !== 'excused'
    );

    hasUnpublishedNotice = Boolean(
      row.hasHiddenGraded ||
        hasHiddenUnpublishedColumn ||
        hasHiddenUnpublishedCell ||
        missingConfiguredComponent ||
        hasUngradedVisibleItem
    );
    provisional = effective.finalPercentage === null || hasUnpublishedNotice;
    // Never show Pass / Not pass on a provisional student report card.
    passed =
      !provisional && effective.finalPercentage !== null
        ? effective.finalPercentage >= PASS_LINE_PCT
        : null;
  } else {
    // Same rule as the student card: no pass verdict until the final result is complete
    // (status complete/published and covered weight 100%). A lecturer override is final.
    const isFinalStatus = status === 'complete' || status === 'published';
    const coverageIncomplete = coverage.total > 0 && coverage.covered < coverage.total - 0.01;
    provisional =
      effective.finalPercentage !== null &&
      !effective.isOverridden &&
      (!isFinalStatus || coverageIncomplete);
    passed =
      effective.finalPercentage !== null && !provisional
        ? effective.finalPercentage >= PASS_LINE_PCT
        : null;
  }

  // Attention Strip flags (lecturer only, up to 3)
  const attentionFlags: ReportCardAttentionFlag[] = [];
  if (!isStudent) {
    // 1) Missing / unsubmitted items (assignments without submission/score or explicit 'missing' items)
    const missingItems = allItems.filter((item) => {
      if (!item.column.includeInTotal || item.column.kind === 'bonus') return false;
      if (item.status === 'missing') return true;
      if (item.column.sourceType === 'assignment' && item.status === 'not_graded') return true;
      return false;
    });
    if (missingItems.length > 0) {
      const allAssignments = missingItems.every((i) => i.column.sourceType === 'assignment');
      attentionFlags.push({
        kind: allAssignments ? 'missing_assignments' : 'missing_items',
        count: missingItems.length,
        targetColumnId: missingItems[0].column.id,
        targetGroupKey: missingItems[0].groupKey,
      });
    }

    // Unpublished scores are shown once as a banner, not as an attention flag.

    // 2) Course weights not totaling 100%
    if (effectiveTotalWeight > 0 && Math.abs(effectiveTotalWeight - 100) >= 0.01) {
      attentionFlags.push({
        kind: 'weight_unbalanced',
        count: 1,
        targetColumnId: '__breakdown__',
        targetGroupKey: null,
        totalWeightPct: effectiveTotalWeight,
      });
    }
  }

  // Optional CPMK roll-up outcomes (lecturer only; omitted on student print sheet)
  const cpmkRows = isStudent ? [] : buildCpmkRows(course, row, applicableColumns);

  return {
    audience,
    initials,
    sectionLabel,
    effective,
    status,
    provisional,
    hasUnpublishedNotice,
    passed,
    passLinePct: PASS_LINE_PCT,
    alternateEmptyMode,
    coverage,
    groups,
    unpublishedCount,
    minorityPublication,
    attentionFlags: attentionFlags.slice(0, 3),
    cpmkRows,
    applicableItemCount: applicableColumns.length,
    scoredOrExcusedCount,
  };
}
