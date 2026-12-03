import type {
  AssessmentComponent,
  Course,
  GradebookColumnKind,
  GradebookColumnSourceType,
} from '../types/lms';
import type { GradebookComponentSyncColumnInput } from '../data/api/types';
import type { CourseGradebookLedger, ResolvedGradebookColumn } from './gradebook';

// ==========================================
// 1. DETERMINISTIC COMPONENT COLOR PALETTE
// ==========================================
export const BONUS_COLOR = '#16a34a';
export const REMAINDER_COLOR = '#e5e7eb';

export const COMPONENT_PALETTE: readonly string[] = [
  '#2563eb', // Blue (Kehadiran)
  '#b3261e', // Laras Crimson (Tugas)
  '#0d9488', // Teal (Lernwortschatz / Manual)
  '#d97706', // Amber (UTS)
  '#7c3aed', // Violet (UAS)
  '#0891b2', // Cyan
  '#db2777', // Pink
  '#4f46e5', // Indigo
] as const;

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

export function roundWeight(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

export function formatIndonesianDecimal(value: number, decimals = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toFixed(decimals).replace('.', ',');
}

export function formatWeightNumber(value: number): string {
  const rounded = roundWeight(value);
  return Number.isInteger(rounded) ? String(rounded) : formatIndonesianDecimal(rounded, 1);
}

/**
 * Picks a distinct, predictable color for each main component so the Donut chart,
 * legend, and component rows match consistently across sessions.
 */
export function resolveComponentColor(
  title: string,
  kind: GradebookColumnKind,
  sourceType: GradebookColumnSourceType,
  usedColors: Set<string>,
  fallbackIndex: number
): string {
  if (kind === 'bonus') return BONUS_COLOR;

  const hay = normalizeText(title);
  let preferred: string | null = null;
  if (sourceType === 'attendance' || kind === 'attendance' || hay.includes('hadir') || hay.includes('absen')) {
    preferred = '#2563eb';
  } else if (hay.includes('uts') || hay.includes('tengah') || hay.includes('midterm')) {
    preferred = '#d97706';
  } else if (hay.includes('uas') || hay.includes('akhir') || hay.includes('final')) {
    preferred = '#7c3aed';
  } else if (sourceType === 'assignment' || kind === 'assignment' || hay.includes('tugas') || hay.includes('tp')) {
    preferred = '#b3261e';
  } else if (hay.includes('wortschatz') || hay.includes('kosakata') || hay.includes('kuis') || kind === 'quiz') {
    preferred = '#0d9488';
  }

  if (preferred && !usedColors.has(preferred)) {
    usedColors.add(preferred);
    return preferred;
  }

  for (let i = 0; i < COMPONENT_PALETTE.length; i += 1) {
    const candidate = COMPONENT_PALETTE[(fallbackIndex + i) % COMPONENT_PALETTE.length];
    if (!usedColors.has(candidate)) {
      usedColors.add(candidate);
      return candidate;
    }
  }
  return COMPONENT_PALETTE[fallbackIndex % COMPONENT_PALETTE.length];
}

// ==========================================
// 2. UNIFIED KOMPONEN VIEW MODEL
// ==========================================
export type KomponenSourceBadge = 'attendance' | 'assignment' | 'manual' | 'live_session';

export interface KomponenSubItem {
  column: ResolvedGradebookColumn;
  filledCount: number;
  totalStudents: number;
}

export interface KomponenMainItem {
  /** Stable identifier: `comp:<code>` for grouped/RPS-backed items, or `col:<col.id>` for standalone columns. */
  key: string;
  title: string;
  componentCode: string | null;
  color: string;
  weight: number;
  maxPoints: number;
  source: KomponenSourceBadge;
  kind: GradebookColumnKind;
  isGroup: boolean;
  columns: ResolvedGradebookColumn[];
  subItems: KomponenSubItem[];
  filledCount: number;
  totalStudents: number;
  sortOrder: number;
}

export interface KomponenBonusItem {
  key: string;
  column: ResolvedGradebookColumn;
  title: string;
  maxBonus: number;
  color: string;
  source: KomponenSourceBadge;
  filledCount: number;
  totalStudents: number;
  sortOrder: number;
}

export interface KomponenWorkspaceModel {
  mainItems: KomponenMainItem[];
  bonusItems: KomponenBonusItem[];
  totalMainWeightPct: number;
  remainingWeightPct: number;
  isBalanced: boolean;
  totalBonusMax: number;
  totalStudents: number;
}

function countFilledCells(
  ledger: { rows: readonly CourseGradebookLedger['rows'][number][] },
  colId: string
): number {
  let filled = 0;
  for (const row of ledger.rows) {
    const cell = row.cellsByColumnId[colId];
    if (cell && !cell.notApplicable && (cell.score !== null || cell.status === 'excused')) {
      filled += 1;
    }
  }
  return filled;
}

function resolveItemSource(cols: readonly ResolvedGradebookColumn[]): KomponenSourceBadge {
  if (cols.some((c) => c.sourceType === 'attendance')) return 'attendance';
  if (cols.some((c) => c.sourceType === 'assignment')) return 'assignment';
  if (cols.some((c) => c.sourceType === 'live_session')) return 'live_session';
  return 'manual';
}

/**
 * Builds the unified Main Components (single + expandable groups) and Bonus model
 * from the resolved gradebook ledger and course RPS assessment components.
 */
export function buildKomponenModel(
  course: Pick<Course, 'assessmentComponents'>,
  ledger: {
    columns: readonly ResolvedGradebookColumn[];
    rows: readonly CourseGradebookLedger['rows'][number][];
  }
): KomponenWorkspaceModel {
  const totalStudents = ledger.rows.length;
  const rpsComponents = (course.assessmentComponents ?? []).filter((c) => c.code && c.title);
  const rpsByCode = new Map<string, AssessmentComponent>();
  rpsComponents.forEach((c) => rpsByCode.set(c.code, c));

  const sortedCols = [...ledger.columns].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title)
  );

  const bonusCols: ResolvedGradebookColumn[] = [];
  const mainCols: ResolvedGradebookColumn[] = [];
  for (const col of sortedCols) {
    if (!col.includeInTotal) continue;
    if (col.kind === 'bonus') bonusCols.push(col);
    else mainCols.push(col);
  }

  // Group columns that share a valid componentCode when there are 2+ columns in that group
  const colsByCode = new Map<string, ResolvedGradebookColumn[]>();
  for (const col of mainCols) {
    if (col.componentCode && rpsByCode.has(col.componentCode)) {
      const list = colsByCode.get(col.componentCode);
      if (list) list.push(col);
      else colsByCode.set(col.componentCode, [col]);
    }
  }

  const emittedCodes = new Set<string>();
  const rawMainItems: Omit<KomponenMainItem, 'color'>[] = [];

  for (const col of mainCols) {
    const code = col.componentCode && rpsByCode.has(col.componentCode) ? col.componentCode : null;
    if (code) {
      if (emittedCodes.has(code)) continue;
      emittedCodes.add(code);
      const groupCols = colsByCode.get(code) ?? [col];
      const rps = rpsByCode.get(code)!;
      const isGroup = groupCols.length > 1;
      const subItems: KomponenSubItem[] = groupCols.map((c) => ({
        column: c,
        filledCount: countFilledCells(ledger, c.id),
        totalStudents,
      }));
      const filledCount = isGroup
        ? subItems.reduce((sum, s) => sum + (s.filledCount > 0 ? 1 : 0), 0)
        : subItems[0]?.filledCount ?? 0;
      const weight =
        typeof rps.weight === 'number' && Number.isFinite(rps.weight) && rps.weight >= 0
          ? roundWeight(rps.weight)
          : roundWeight(col.weight ?? 0);

      rawMainItems.push({
        key: `comp:${code}`,
        title: isGroup ? rps.title : col.title,
        componentCode: code,
        weight,
        maxPoints: isGroup ? 100 : col.maxPoints,
        source: resolveItemSource(groupCols),
        kind: col.kind,
        isGroup,
        columns: groupCols,
        subItems,
        filledCount: isGroup
          ? Math.round(
              subItems.reduce((sum, s) => sum + s.filledCount, 0) / Math.max(1, subItems.length)
            )
          : filledCount,
        totalStudents,
        sortOrder: Math.min(...groupCols.map((c) => c.sortOrder)),
      });
    } else {
      const filled = countFilledCells(ledger, col.id);
      rawMainItems.push({
        key: `col:${col.id}`,
        title: col.title,
        componentCode: null,
        weight: roundWeight(col.weight ?? 0),
        maxPoints: col.maxPoints,
        source: resolveItemSource([col]),
        kind: col.kind,
        isGroup: false,
        columns: [col],
        subItems: [{ column: col, filledCount: filled, totalStudents }],
        filledCount: filled,
        totalStudents,
        sortOrder: col.sortOrder,
      });
    }
  }

  const sortByCode = new Map<string, number>();
  for (const item of rawMainItems) {
    if (item.componentCode) sortByCode.set(item.componentCode, item.sortOrder);
  }

  // Preserve un-columned RPS components so Donut, 100% cap, and saves never silently drop them
  for (let i = 0; i < rpsComponents.length; i += 1) {
    const rps = rpsComponents[i];
    if (emittedCodes.has(rps.code)) continue;

    // Collect contiguous un-columned run so relative RPS order is preserved cleanly
    let runEnd = i;
    while (runEnd + 1 < rpsComponents.length && !emittedCodes.has(rpsComponents[runEnd + 1].code)) {
      runEnd += 1;
    }

    let prevSort: number | null = null;
    for (let p = i - 1; p >= 0; p -= 1) {
      const s = sortByCode.get(rpsComponents[p].code);
      if (s !== undefined) {
        prevSort = s;
        break;
      }
    }
    let nextSort: number | null = null;
    for (let n = runEnd + 1; n < rpsComponents.length; n += 1) {
      const s = sortByCode.get(rpsComponents[n].code);
      if (s !== undefined) {
        nextSort = s;
        break;
      }
    }

    const runLen = runEnd - i + 1;
    for (let r = 0; r < runLen; r += 1) {
      const targetRps = rpsComponents[i + r];
      emittedCodes.add(targetRps.code);
      let sortOrder: number;
      if (prevSort !== null && nextSort !== null && prevSort < nextSort) {
        sortOrder = prevSort + ((nextSort - prevSort) * (r + 1)) / (runLen + 1);
      } else if (prevSort === null && nextSort !== null) {
        sortOrder = nextSort - (runLen - r) * 0.1;
      } else if (prevSort !== null) {
        sortOrder = prevSort + (r + 1) * 0.1;
      } else {
        sortOrder = (i + r + 1) * 10;
      }

      rawMainItems.push({
        key: `comp:${targetRps.code}`,
        title: targetRps.title,
        componentCode: targetRps.code,
        weight: roundWeight(Math.max(0, Number(targetRps.weight ?? 0))),
        maxPoints: 100,
        source: 'manual',
        kind: 'manual',
        isGroup: false,
        columns: [],
        subItems: [],
        filledCount: 0,
        totalStudents,
        sortOrder,
      });
    }
    i = runEnd;
  }

  rawMainItems.sort((a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title));

  const usedColors = new Set<string>();
  const mainItems: KomponenMainItem[] = rawMainItems.map((item, idx) => ({
    ...item,
    color: resolveComponentColor(item.title, item.kind, item.source, usedColors, idx),
  }));

  const bonusItems: KomponenBonusItem[] = bonusCols.map((col) => ({
    key: `bonus:${col.id}`,
    column: col,
    title: col.title,
    maxBonus: col.bonusMax > 0 ? col.bonusMax : col.maxPoints,
    color: BONUS_COLOR,
    source: resolveItemSource([col]),
    filledCount: countFilledCells(ledger, col.id),
    totalStudents,
    sortOrder: col.sortOrder,
  }));

  const totalMainWeightPct = roundWeight(mainItems.reduce((sum, item) => sum + item.weight, 0));
  const remainingWeightPct = Math.max(0, roundWeight(100 - totalMainWeightPct));
  const isBalanced = mainItems.length > 0 && Math.abs(totalMainWeightPct - 100) < 0.05;
  const totalBonusMax = roundWeight(bonusItems.reduce((sum, item) => sum + item.maxBonus, 0));

  return {
    mainItems,
    bonusItems,
    totalMainWeightPct,
    remainingWeightPct,
    isBalanced,
    totalBonusMax,
    totalStudents,
  };
}

/**
 * Assignments selectable in "Dari Tugas": uncolumned assignments, excluded/bonus
 * assignment columns, or assignments currently grouped inside a multi-column RPS component
 * (so they can be promoted into their own standalone weighted component).
 */
export function getLinkableAssignments<T extends { id: string }>(
  courseAssignments: readonly T[],
  existingColumns: readonly ResolvedGradebookColumn[],
  mainItems: readonly KomponenMainItem[]
): T[] {
  const standaloneMainAssignmentIds = new Set<string>();
  for (const item of mainItems) {
    if (!item.isGroup) {
      for (const col of item.columns) {
        if (col.sourceType === 'assignment' && col.sourceId) {
          standaloneMainAssignmentIds.add(col.sourceId);
        }
      }
    }
  }

  // Keep reference to existingColumns so callers passing ledger columns stay explicit
  void existingColumns;
  return courseAssignments.filter((asg) => !standaloneMainAssignmentIds.has(asg.id));
}

// ==========================================
// 3. HARD 100% WEIGHT CAP & AUTO-FILL
// ==========================================
export interface WeightCapValidationResult {
  ok: boolean;
  clampedWeight: number;
  maxAllowed: number;
  remainingAfter: number;
  exceededBy: number;
}

export function validateMainWeightChange(
  totalOtherMainWeight: number,
  proposedWeight: number
): WeightCapValidationResult {
  const safeOther = Math.max(0, roundWeight(totalOtherMainWeight));
  const maxAllowed = Math.max(0, roundWeight(100 - safeOther));
  const safeProposed = Number.isFinite(proposedWeight) ? Math.max(0, roundWeight(proposedWeight)) : 0;

  if (safeProposed > maxAllowed + 0.001) {
    return {
      ok: false,
      clampedWeight: maxAllowed,
      maxAllowed,
      remainingAfter: 0,
      exceededBy: roundWeight(safeProposed - maxAllowed),
    };
  }

  return {
    ok: true,
    clampedWeight: safeProposed,
    maxAllowed,
    remainingAfter: Math.max(0, roundWeight(100 - (safeOther + safeProposed))),
    exceededBy: 0,
  };
}

/**
 * Distributes the unallocated percentage below 100% cleanly across main components.
 * - If any components currently have weight === 0, fills those evenly first.
 * - Otherwise distributes proportionally across existing main components.
 * Always sums to exactly 100% when items.length > 0.
 */
export function computeAutoFillWeights<T extends { key: string; weight: number }>(
  items: readonly T[]
): Array<{ key: string; weight: number }> {
  if (items.length === 0) return [];
  const currentTotal = roundWeight(items.reduce((sum, it) => sum + Math.max(0, it.weight), 0));
  const remaining = roundWeight(100 - currentTotal);
  if (remaining <= 0) {
    return items.map((it) => ({ key: it.key, weight: roundWeight(it.weight) }));
  }

  const zeroItems = items.filter((it) => it.weight <= 0);
  const targets = zeroItems.length > 0 ? zeroItems : items;
  const targetKeys = new Set(targets.map((t) => t.key));

  // Distribute in integer steps when remaining is integer, else 0.5 steps
  const useInteger = Number.isInteger(remaining) && items.every((it) => Number.isInteger(it.weight));
  const baseShare = useInteger
    ? Math.floor(remaining / targets.length)
    : Math.floor((remaining / targets.length) * 10) / 10;

  let distributed = 0;
  const result = items.map((it) => ({ key: it.key, weight: roundWeight(it.weight) }));
  const targetIndices: number[] = [];
  result.forEach((entry, idx) => {
    if (targetKeys.has(entry.key)) targetIndices.push(idx);
  });

  for (const idx of targetIndices) {
    result[idx].weight = roundWeight(result[idx].weight + baseShare);
    distributed = roundWeight(distributed + baseShare);
  }

  let leftover = roundWeight(remaining - distributed);
  const step = useInteger ? 1 : 0.1;
  let cursor = 0;
  while (leftover >= step - 0.0001 && targetIndices.length > 0) {
    const idx = targetIndices[cursor % targetIndices.length];
    result[idx].weight = roundWeight(result[idx].weight + step);
    leftover = roundWeight(leftover - step);
    cursor += 1;
  }

  return result;
}

// ==========================================
// 4. LIVE MATH PREVIEW & CONTRIBUTION TAG
// ==========================================
export function computeContributionPoints(
  score: number,
  maxScore: number,
  weight: number
): number {
  if (!Number.isFinite(score) || !Number.isFinite(maxScore) || maxScore <= 0) return 0;
  if (!Number.isFinite(weight) || weight <= 0) return 0;
  const ratio = Math.max(0, Math.min(score, maxScore)) / maxScore;
  return Math.round(ratio * weight * 10) / 10;
}

/**
 * Compact contribution hint for non-100 max scores, e.g. "12/12 = +5,0".
 */
export function formatContributionTag(maxPoints: number, weight: number): string | null {
  if (!Number.isFinite(maxPoints) || maxPoints <= 0 || maxPoints === 100) return null;
  if (!Number.isFinite(weight) || weight <= 0) return null;
  const fullPts = computeContributionPoints(maxPoints, maxPoints, weight);
  return `${maxPoints}/${maxPoints} = +${formatIndonesianDecimal(fullPts, 1)}`;
}

// ==========================================
// 5. REORDERING & RPS SYNC HELPERS
// ==========================================
export function arrayMove<T>(list: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return [...list];
  }
  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function flattenOrderedColumnIds(
  mainItems: readonly Pick<KomponenMainItem, 'columns'>[],
  bonusItems: readonly Pick<KomponenBonusItem, 'column'>[]
): string[] {
  const ids: string[] = [];
  for (const item of mainItems) {
    for (const col of item.columns) {
      ids.push(col.id);
    }
  }
  for (const b of bonusItems) {
    ids.push(b.column.id);
  }
  return ids;
}

export function reorderMainItems(
  mainItems: readonly KomponenMainItem[],
  fromKey: string,
  toKey: string
): KomponenMainItem[] {
  const fromIdx = mainItems.findIndex((item) => item.key === fromKey);
  const toIdx = mainItems.findIndex((item) => item.key === toKey);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return [...mainItems];
  return arrayMove(mainItems, fromIdx, toIdx);
}

export function reorderSubItemsInGroup(
  mainItems: readonly KomponenMainItem[],
  groupKey: string,
  fromColId: string,
  toColId: string
): KomponenMainItem[] {
  return mainItems.map((item) => {
    if (item.key !== groupKey) return item;
    const fromIdx = item.columns.findIndex((c) => c.id === fromColId);
    const toIdx = item.columns.findIndex((c) => c.id === toColId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return item;
    const nextCols = arrayMove(item.columns, fromIdx, toIdx);
    const nextSubs = arrayMove(item.subItems, fromIdx, toIdx);
    return { ...item, columns: nextCols, subItems: nextSubs };
  });
}

function makeSlugCode(title: string, usedCodes: Set<string>): string {
  const cleaned = title
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18);
  const base = cleaned || 'KOMP';
  if (!usedCodes.has(base)) {
    usedCodes.add(base);
    return base;
  }
  let n = 2;
  while (usedCodes.has(`${base}_${n}`)) n += 1;
  const code = `${base}_${n}`;
  usedCodes.add(code);
  return code;
}

export interface ComponentModalModeResolution {
  isEditing: boolean;
  isEditingGroup: boolean;
  isEditingSubItem: boolean;
  canSwitchCategory: boolean;
}

/**
 * Resolves modal edit mode flags and whether Main <-> Bonus category toggling is permitted.
 * Only standalone manual items (or fresh creations) can switch between Main and Bonus.
 */
export function resolveComponentModalMode(params: {
  editingMainItem?: KomponenMainItem | null;
  editingBonusItem?: KomponenBonusItem | null;
  editingColumn?: ResolvedGradebookColumn | null;
}): ComponentModalModeResolution {
  const editingMainItem = params.editingMainItem ?? null;
  const editingBonusItem = params.editingBonusItem ?? null;
  const editingColumn = params.editingColumn ?? null;
  const isEditing = Boolean(editingMainItem || editingBonusItem || editingColumn);
  const isEditingGroup = Boolean(editingMainItem?.isGroup);
  const isEditingSubItem = Boolean(editingColumn);
  const canSwitchCategory =
    !isEditing ||
    (!isEditingGroup &&
      !isEditingSubItem &&
      ((editingBonusItem !== null && editingBonusItem.column.sourceType === 'manual') ||
        (editingMainItem !== null &&
          editingMainItem.columns.length === 1 &&
          editingMainItem.columns[0]?.sourceType === 'manual')));

  return {
    isEditing,
    isEditingGroup,
    isEditingSubItem,
    canSwitchCategory,
  };
}

export interface KomponenModalEditInput {
  category: 'main' | 'bonus';
  title: string;
  maxPoints: number;
  weight: number;
  bonusMax: number;
  reduceOtherKey?: string;
  reduceOtherBy?: number;
  editingMainItem?: KomponenMainItem | null;
  editingBonusItem?: KomponenBonusItem | null;
  editingColumn?: ResolvedGradebookColumn | null;
}

/**
 * Purely applies donor weight reduction and edit-mode mutations (including Main <-> Bonus
 * conversion for standalone manual columns, group/standalone edits, and sub-item edits).
 */
export function applyKomponenModalEdit(
  mainItems: readonly KomponenMainItem[],
  bonusItems: readonly KomponenBonusItem[],
  payload: KomponenModalEditInput
): { mainItems: KomponenMainItem[]; bonusItems: KomponenBonusItem[] } {
  let nextMain = mainItems.map((m) => {
    if (payload.reduceOtherKey && m.key === payload.reduceOtherKey && payload.reduceOtherBy) {
      return {
        ...m,
        weight: Math.max(0, roundWeight(m.weight - payload.reduceOtherBy)),
      };
    }
    return m;
  });
  let nextBonus = [...bonusItems];

  if (payload.editingMainItem) {
    const targetKey = payload.editingMainItem.key;
    if (
      payload.category === 'bonus' &&
      !payload.editingMainItem.isGroup &&
      payload.editingMainItem.columns.length === 1 &&
      payload.editingMainItem.columns[0]?.sourceType === 'manual'
    ) {
      const srcCol = payload.editingMainItem.columns[0];
      nextMain = nextMain.filter((m) => m.key !== targetKey);
      nextBonus.push({
        key: `bonus:${srcCol.id}`,
        column: {
          ...srcCol,
          title: payload.title,
          kind: 'bonus',
          componentCode: null,
          weight: 0,
          maxPoints: payload.bonusMax,
          bonusMax: payload.bonusMax,
        },
        title: payload.title,
        maxBonus: payload.bonusMax,
        color: BONUS_COLOR,
        source: 'manual',
        filledCount: payload.editingMainItem.filledCount,
        totalStudents: payload.editingMainItem.totalStudents,
        sortOrder: payload.editingMainItem.sortOrder,
      });
    } else {
      nextMain = nextMain.map((m) =>
        m.key === targetKey
          ? {
              ...m,
              title: payload.title,
              weight: roundWeight(payload.weight),
              maxPoints: m.isGroup ? m.maxPoints : payload.maxPoints,
            }
          : m
      );
    }
  } else if (payload.editingBonusItem) {
    const targetKey = payload.editingBonusItem.key;
    if (payload.category === 'main' && payload.editingBonusItem.column.sourceType === 'manual') {
      const srcCol = payload.editingBonusItem.column;
      nextBonus = nextBonus.filter((b) => b.key !== targetKey);
      nextMain.push({
        key: `col:${srcCol.id}`,
        title: payload.title,
        componentCode: null,
        color: '#0d9488',
        weight: roundWeight(payload.weight),
        maxPoints: payload.maxPoints,
        source: 'manual',
        kind: 'manual',
        isGroup: false,
        columns: [
          {
            ...srcCol,
            title: payload.title,
            kind: 'manual',
            componentCode: null,
            weight: roundWeight(payload.weight),
            maxPoints: payload.maxPoints,
            bonusMax: 0,
          },
        ],
        subItems: [],
        filledCount: payload.editingBonusItem.filledCount,
        totalStudents: payload.editingBonusItem.totalStudents,
        sortOrder: payload.editingBonusItem.sortOrder,
      });
    } else {
      nextBonus = nextBonus.map((b) =>
        b.key === targetKey
          ? {
              ...b,
              title: payload.title,
              maxBonus: payload.bonusMax,
            }
          : b
      );
    }
  } else if (payload.editingColumn) {
    const colId = payload.editingColumn.id;
    nextMain = nextMain.map((m) => ({
      ...m,
      columns: m.columns.map((c) =>
        c.id === colId ? { ...c, title: payload.title, maxPoints: payload.maxPoints } : c
      ),
    }));
  }

  return { mainItems: nextMain, bonusItems: nextBonus };
}

/**
 * Removes a single column (by id / persistedId) from main & bonus items without dropping
 * any pre-existing un-columned RPS items, and shrinks 2->1 column groups cleanly.
 */
export function removeColumnFromKomponenModel(
  mainItems: readonly KomponenMainItem[],
  bonusItems: readonly KomponenBonusItem[],
  deletedId: string,
  persistedId?: string | null
): { mainItems: KomponenMainItem[]; bonusItems: KomponenBonusItem[] } {
  const matchesDeleted = (c: ResolvedGradebookColumn) =>
    c.id === deletedId || (Boolean(persistedId) && c.persistedId === persistedId);

  const nextMain = mainItems
    .map((m) => {
      const hadCols = m.columns.length > 0;
      const keptCols = m.columns.filter((c) => !matchesDeleted(c));
      if (keptCols.length === m.columns.length) {
        return { hadCols, item: m };
      }
      const shrunkToSingle = m.isGroup && keptCols.length === 1;
      return {
        hadCols,
        item: {
          ...m,
          title: shrunkToSingle ? keptCols[0].title : m.title,
          maxPoints: shrunkToSingle ? keptCols[0].maxPoints : m.maxPoints,
          columns: keptCols,
          subItems: m.subItems.filter((s) => !matchesDeleted(s.column)),
          isGroup: keptCols.length > 1,
        },
      };
    })
    .filter(({ hadCols, item }) => (hadCols ? item.columns.length > 0 : true))
    .map(({ item }) => item);

  const nextBonus = bonusItems.filter((b) => !matchesDeleted(b.column));
  return { mainItems: nextMain, bonusItems: nextBonus };
}

/**
 * Builds the atomic `{ columns, assessmentComponents }` sync payload from the updated
 * main & bonus models, preserving un-columned RPS items (or materializing a manual
 * column when edited with a custom maxPoints) and ensuring columns moved from Bonus -> Main
 * flip cleanly to `kind: 'manual'` with `bonusMax: 0`.
 */
export function buildKomponenSyncPayload(
  nextMainItems: readonly KomponenMainItem[],
  nextBonusItems: readonly KomponenBonusItem[],
  existingAssessmentComponents: readonly AssessmentComponent[],
  extraNewColumns: readonly GradebookComponentSyncColumnInput[] = []
): {
  columns: GradebookComponentSyncColumnInput[];
  assessmentComponents: AssessmentComponent[];
} {
  const { assessmentComponents, codeByIndex } = buildSyncedAssessmentComponents(
    nextMainItems,
    existingAssessmentComponents
  );

  const columns: GradebookComponentSyncColumnInput[] = [];
  let sortCursor = 10;

  nextMainItems.forEach((item, idx) => {
    const syncedCode = codeByIndex[idx] ?? null;
    if (item.columns.length === 0) {
      if (item.maxPoints !== 100) {
        columns.push({
          persistedId: null,
          title: item.title,
          kind: 'manual',
          sourceType: 'manual',
          sourceId: null,
          componentCode: syncedCode,
          maxPoints: item.maxPoints,
          weight: roundWeight(item.weight),
          bonusMax: 0,
          dueDate: null,
          sortOrder: sortCursor,
          includeInTotal: true,
          published: false,
        });
        sortCursor += 10;
      }
      return;
    }

    item.columns.forEach((col) => {
      columns.push({
        persistedId: col.persistedId ?? null,
        title: item.isGroup ? col.title : item.title,
        kind: col.kind === 'bonus' ? 'manual' : col.kind,
        sourceType: col.sourceType,
        sourceId: col.sourceId ?? null,
        componentCode: syncedCode,
        maxPoints: item.isGroup ? col.maxPoints : item.maxPoints,
        weight: item.isGroup ? null : roundWeight(item.weight),
        bonusMax: 0,
        dueDate: col.dueDate ?? null,
        sortOrder: sortCursor,
        includeInTotal: true,
        published: col.published,
      });
      sortCursor += 10;
    });
  });

  nextBonusItems.forEach((bonus) => {
    const col = bonus.column;
    columns.push({
      persistedId: col.persistedId ?? null,
      title: bonus.title,
      kind: 'bonus',
      sourceType: col.sourceType,
      sourceId: col.sourceId ?? null,
      componentCode: null,
      maxPoints: bonus.maxBonus,
      weight: 0,
      bonusMax: bonus.maxBonus,
      dueDate: col.dueDate ?? null,
      sortOrder: sortCursor,
      includeInTotal: true,
      published: col.published,
    });
    sortCursor += 10;
  });

  extraNewColumns.forEach((extra) => {
    columns.push({
      ...extra,
      sortOrder: sortCursor,
    });
    sortCursor += 10;
  });

  return { columns, assessmentComponents };
}

/**
 * Generates an authoritative AssessmentComponent[] array for `course.assessmentComponents`
 * directly from the current ordered main components, preserving existing RPS metadata
 * (code, cpmkCode, description, kind, componentType) where matched.
 */
export function buildSyncedAssessmentComponents(
  mainItems: readonly Pick<KomponenMainItem, 'title' | 'componentCode' | 'weight' | 'kind' | 'source'>[],
  existingComponents: readonly AssessmentComponent[]
): {
  assessmentComponents: AssessmentComponent[];
  codeByIndex: string[];
} {
  const existingByCode = new Map<string, AssessmentComponent>();
  for (const comp of existingComponents) {
    if (comp.code) existingByCode.set(comp.code, comp);
  }

  const usedCodes = new Set<string>();
  const assessmentComponents: AssessmentComponent[] = [];
  const codeByIndex: string[] = [];

  for (const item of mainItems) {
    const existing = item.componentCode ? existingByCode.get(item.componentCode) : undefined;
    let code: string;
    if (existing && !usedCodes.has(existing.code)) {
      code = existing.code;
      usedCodes.add(code);
    } else if (item.componentCode && !usedCodes.has(item.componentCode)) {
      code = item.componentCode;
      usedCodes.add(code);
    } else {
      code = makeSlugCode(item.title, usedCodes);
    }

    const mappedKind: AssessmentComponent['kind'] =
      existing?.kind ??
      (item.source === 'assignment' || item.kind === 'assignment' ? 'task' : 'component');

    assessmentComponents.push({
      code,
      title: item.title,
      weight: roundWeight(Math.max(0, item.weight)),
      kind: mappedKind,
      ...(existing?.componentType ? { componentType: existing.componentType } : {}),
      ...(existing?.bonusMax !== undefined ? { bonusMax: existing.bonusMax } : {}),
      ...(existing?.subCpmkCodes ? { subCpmkCodes: existing.subCpmkCodes } : {}),
      ...(existing?.details ? { details: existing.details } : {}),
    });
    codeByIndex.push(code);
  }

  return { assessmentComponents, codeByIndex };
}

// ==========================================
// 6. ORDER-PRESERVING SPREADSHEET BANDS
// ==========================================
export interface OrderedGridDisplayColumn {
  id: string;
  bandKey: string;
  isGroupSummary: boolean;
  column?: ResolvedGradebookColumn;
  sourceColumns: ResolvedGradebookColumn[];
}

export interface OrderedGridBand {
  bandKey: string;
  title: string;
  weight: number | null;
  bonusMax: number | null;
  color: string;
  isBonus: boolean;
  isCollapsible: boolean;
  collapsed: boolean;
  columnCount: number;
  totalColumnsInGroup: number;
  displayColumns: OrderedGridDisplayColumn[];
}

/**
 * Builds spreadsheet header bands in the EXACT canonical order of `orderedVisibleColumns`.
 * Adjacent columns sharing the same valid RPS `componentCode` (e.g. Tugas -> TP1..TP6)
 * are grouped into one collapsible band; single columns remain in their exact left-to-right position.
 */
export function buildOrderedGridColumns(
  orderedVisibleColumns: readonly ResolvedGradebookColumn[],
  collapsedBandKeys: ReadonlySet<string>,
  rpsComponents: readonly AssessmentComponent[]
): { bands: OrderedGridBand[]; displayColumns: OrderedGridDisplayColumn[] } {
  const rpsByCode = new Map<string, AssessmentComponent>();
  for (const c of rpsComponents) {
    if (c.code) rpsByCode.set(c.code, c);
  }

  // Count how many visible columns belong to each componentCode so 2+ columns form a named group band
  const countByCode = new Map<string, number>();
  for (const col of orderedVisibleColumns) {
    if (col.kind !== 'bonus' && col.componentCode && rpsByCode.has(col.componentCode)) {
      countByCode.set(col.componentCode, (countByCode.get(col.componentCode) ?? 0) + 1);
    }
  }

  const usedColors = new Set<string>();
  const colorByBandKey = new Map<string, string>();
  const getBandColor = (
    bandKey: string,
    title: string,
    kind: GradebookColumnKind,
    sourceType: GradebookColumnSourceType,
    idx: number
  ) => {
    const cached = colorByBandKey.get(bandKey);
    if (cached) return cached;
    const c = resolveComponentColor(title, kind, sourceType, usedColors, idx);
    colorByBandKey.set(bandKey, c);
    return c;
  };

  // Partition into contiguous runs preserving exact column order
  const runs: Array<{
    bandKey: string;
    title: string;
    weight: number | null;
    bonusMax: number | null;
    isBonus: boolean;
    cols: ResolvedGradebookColumn[];
  }> = [];

  for (const col of orderedVisibleColumns) {
    const isBonus = col.kind === 'bonus';
    const rps = !isBonus && col.componentCode ? rpsByCode.get(col.componentCode) : undefined;
    const isMultiCode = Boolean(rps && (countByCode.get(rps.code) ?? 0) > 1);
    const bandKey = isMultiCode && rps ? `comp:${rps.code}` : `col:${col.id}`;
    const last = runs[runs.length - 1];

    if (isMultiCode && last && last.bandKey === bandKey) {
      last.cols.push(col);
    } else {
      const weight = isBonus
        ? null
        : rps && typeof rps.weight === 'number'
        ? roundWeight(rps.weight)
        : col.weight !== null && col.weight !== undefined
        ? roundWeight(col.weight)
        : null;
      const bonusMax = isBonus ? (col.bonusMax > 0 ? col.bonusMax : col.maxPoints) : null;
      runs.push({
        bandKey,
        title: isMultiCode && rps ? rps.title : col.title,
        weight,
        bonusMax,
        isBonus,
        cols: [col],
      });
    }
  }

  const bands: OrderedGridBand[] = [];
  const displayColumns: OrderedGridDisplayColumn[] = [];

  runs.forEach((run, runIdx) => {
    const first = run.cols[0];
    const color = getBandColor(run.bandKey, run.title, first.kind, first.sourceType, runIdx);
    const isCollapsible = run.cols.length > 1;
    const collapsed = isCollapsible && collapsedBandKeys.has(run.bandKey);

    if (collapsed) {
      const summaryCol: OrderedGridDisplayColumn = {
        id: `__group_summary__:${run.bandKey}`,
        bandKey: run.bandKey,
        isGroupSummary: true,
        sourceColumns: run.cols,
      };
      bands.push({
        bandKey: run.bandKey,
        title: run.title,
        weight: run.weight,
        bonusMax: run.bonusMax,
        color,
        isBonus: run.isBonus,
        isCollapsible,
        collapsed: true,
        columnCount: 1,
        totalColumnsInGroup: run.cols.length,
        displayColumns: [summaryCol],
      });
      displayColumns.push(summaryCol);
    } else {
      const expandedCols: OrderedGridDisplayColumn[] = run.cols.map((col) => ({
        id: col.id,
        bandKey: run.bandKey,
        isGroupSummary: false,
        column: col,
        sourceColumns: [col],
      }));
      bands.push({
        bandKey: run.bandKey,
        title: run.title,
        weight: run.weight,
        bonusMax: run.bonusMax,
        color,
        isBonus: run.isBonus,
        isCollapsible,
        collapsed: false,
        columnCount: expandedCols.length,
        totalColumnsInGroup: run.cols.length,
        displayColumns: expandedCols,
      });
      displayColumns.push(...expandedCols);
    }
  });

  return { bands, displayColumns };
}
