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
  | 'unpublished_scores'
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

  const groups: ReportCardGroup[] = [];
  const courseComponents = course.assessmentComponents ?? [];

  if (isStudent && isRpsWeighted && courseComponents.length > 0) {
    // Student RPS-weighted report card: one clean section per configured RPS component (using plain titles),
    // followed by any remaining unmapped or bonus columns grouped by kind.
    const denom = effectiveTotalWeight > 0 ? effectiveTotalWeight : 100;
    const assignedColIds = new Set<string>();

    for (const comp of courseComponents) {
      const compCols = applicableColumns.filter(
        (col) => col.componentCode === comp.code && col.kind !== 'bonus'
      );
      if (compCols.length === 0) continue;

      const primaryGroupKey = resolveColumnKindGroup(compCols[0]);
      const items = compCols.map((col) => {
        assignedColIds.add(col.id);
        return buildReportItem(col, primaryGroupKey, false);
      });
      const scoredCount = items.filter((i) => i.status === 'graded').length;
      const subtotalPct = computePublishedGroupSubtotalPct(row, compCols);
      const compWeight =
        typeof comp.weight === 'number' && comp.weight > 0 ? round1(comp.weight) : null;
      const contributionPts =
        subtotalPct !== null && compWeight !== null && denom > 0
          ? round1((subtotalPct * compWeight) / denom)
          : null;
      const plainTitle = comp.title?.trim() || comp.code;

      groups.push({
        groupKey: primaryGroupKey,
        sectionKey: `comp:${comp.code}`,
        componentTitle: plainTitle,
        items,
        weightPct: compWeight,
        subtotalPct,
        contributionPts,
        isBonus: false,
        scoredCount,
        totalCount: items.length,
      });
    }

    // Remaining applicable published columns (e.g., bonus or unmapped items)
    const remainingByGroup = new Map<ColumnKindGroupKey, ResolvedGradebookColumn[]>();
    for (const col of applicableColumns) {
      if (assignedColIds.has(col.id)) continue;
      const gKey = resolveColumnKindGroup(col);
      const list = remainingByGroup.get(gKey);
      if (list) list.push(col);
      else remainingByGroup.set(gKey, [col]);
    }

    for (const groupKey of KIND_GROUP_ORDER) {
      const groupCols = remainingByGroup.get(groupKey);
      if (!groupCols || groupCols.length === 0) continue;
      const isBonus = groupKey === 'bonus';
      const items = groupCols.map((col) => buildReportItem(col, groupKey, isBonus));
      const scoredCount = items.filter((i) => i.status === 'graded').length;
      const subtotalPct = isBonus ? null : computePublishedGroupSubtotalPct(row, groupCols);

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
      }

      groups.push({
        groupKey,
        sectionKey: `group:${groupKey}`,
        componentTitle: null,
        items,
        weightPct: null,
        subtotalPct,
        contributionPts,
        isBonus,
        scoredCount,
        totalCount: items.length,
      });
    }
  } else {
    // Count applicable regular columns per RPS componentCode (to split weight fairly if a component spans groups)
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

    // Group applicable columns in canonical KIND_GROUP_ORDER
    const colsByGroup = new Map<ColumnKindGroupKey, ResolvedGradebookColumn[]>();
    for (const col of applicableColumns) {
      const groupKey = resolveColumnKindGroup(col);
      const list = colsByGroup.get(groupKey);
      if (list) list.push(col);
      else colsByGroup.set(groupKey, [col]);
    }

    for (const groupKey of KIND_GROUP_ORDER) {
      const groupCols = colsByGroup.get(groupKey);
      if (!groupCols || groupCols.length === 0) continue;

      const isBonus = groupKey === 'bonus';
      const items: ReportCardItem[] = groupCols.map((col) =>
        buildReportItem(col, groupKey, isBonus)
      );

      const scoredCount = items.filter((i) => i.status === 'graded').length;
      const subtotalPct = isBonus
        ? null
        : isStudent
        ? computePublishedGroupSubtotalPct(row, groupCols)
        : computeGroupSubtotalPct(row, groupCols);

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
        const groupRegularCols = groupCols.filter((c) => c.includeInTotal && c.kind !== 'bonus');
        const countByComp = new Map<string, number>();
        for (const col of groupRegularCols) {
          if (!col.componentCode) continue;
          countByComp.set(col.componentCode, (countByComp.get(col.componentCode) ?? 0) + 1);
        }
        let grpWeight = 0;
        let grpContribution = 0;
        let hasScoredContribution = false;
        const denom = effectiveTotalWeight > 0 ? effectiveTotalWeight : 100;

        for (const [compCode, countInGroup] of countByComp.entries()) {
          const sub = row.componentSubtotals[compCode];
          const totalInComp = totalColsPerCompCode.get(compCode) ?? countInGroup;
          const share = totalInComp > 0 ? countInGroup / totalInComp : 1;
          const compWeight = sub ? sub.weight : 0;
          const attributedWeight = compWeight * share;
          grpWeight += attributedWeight;

          if (sub && sub.percentage !== null && attributedWeight > 0) {
            const compGroupCols = groupRegularCols.filter((c) => c.componentCode === compCode);
            const pctToUse =
              share < 1
                ? isStudent
                  ? computePublishedGroupSubtotalPct(row, compGroupCols)
                  : computeGroupSubtotalPct(row, compGroupCols)
                : sub.percentage;
            if (pctToUse !== null) {
              grpContribution += (pctToUse * attributedWeight) / denom;
              hasScoredContribution = true;
            }
          }
        }

        weightPct = grpWeight > 0 ? round1(grpWeight) : null;
        contributionPts = hasScoredContribution ? round1(grpContribution) : null;
      } else if (explicitColumnWeightSum > 0) {
        const groupWeightedCols = groupCols.filter(
          (c) =>
            c.includeInTotal &&
            c.kind !== 'bonus' &&
            typeof c.weight === 'number' &&
            c.weight > 0
        );
        const grpWeight = groupWeightedCols.reduce((sum, c) => sum + Number(c.weight ?? 0), 0);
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

      groups.push({
        groupKey,
        sectionKey: `group:${groupKey}`,
        componentTitle: null,
        items,
        weightPct,
        subtotalPct,
        contributionPts,
        isBonus,
        scoredCount,
        totalCount: items.length,
      });
    }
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
    provisional =
      status === 'incomplete' || status === 'ungraded' || effective.finalPercentage === null;
    passed =
      effective.finalPercentage !== null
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

    // 2) Unpublished graded scores
    const unpublishedItems = allItems.filter((item) => item.isUnpublished);
    if (unpublishedItems.length > 0) {
      attentionFlags.push({
        kind: 'unpublished_scores',
        count: unpublishedItems.length,
        targetColumnId: unpublishedItems[0].column.id,
        targetGroupKey: unpublishedItems[0].groupKey,
      });
    }

    // 3) Course weights not totaling 100%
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
    attentionFlags: attentionFlags.slice(0, 3),
    cpmkRows,
    applicableItemCount: applicableColumns.length,
    scoredOrExcusedCount,
  };
}
