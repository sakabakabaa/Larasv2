/**
 * Pure sort and filter rules for the penilaian spreadsheet column headers.
 * No React imports, so the same rules run in the UI and in node tests.
 */
import type {
  ResolvedGradebookCell,
  ResolvedGradebookColumn,
  ResolvedStudentRow,
} from './gradebook';
import {
  computeGroupSubtotalPct,
  type EffectiveFinalGrade,
  type StudentGradeStatus,
} from './penilaianWorkspace';

/**
 * Sort key: 'name' | 'nim' | 'kelas' | 'final' | 'status' | 'col:<displayColumnId>'.
 * 'final' is shared by the Final and Grade headers.
 */
export interface ColumnSort {
  key: string;
  dir: 'asc' | 'desc';
}

/** Per-score-column filter. A column without an entry shows all rows. */
export type ColumnFilterValue = 'empty' | 'filled';

export interface ColumnSortableRow {
  row: ResolvedStudentRow;
  effective: Pick<EffectiveFinalGrade, 'finalPercentage'>;
  status: StudentGradeStatus;
}

export interface ColumnSortContext {
  /** Class id to class name, the same map the Kelas cell uses. */
  sectionNameMap: ReadonlyMap<string, string>;
  /** Source columns of each group-summary display column, keyed by its display id. */
  groupSourcesById: ReadonlyMap<string, readonly ResolvedGradebookColumn[]>;
}

const STATUS_RANK: Record<StudentGradeStatus, number> = {
  ungraded: 0,
  incomplete: 1,
  complete: 2,
  published: 3,
};

/** Class name shown in the Kelas column, or null when the student has no class. */
export function resolveSectionName(
  student: { sectionId?: string | null; sectionName?: string | null },
  sectionNameMap: ReadonlyMap<string, string>
): string | null {
  const name = student.sectionId
    ? sectionNameMap.get(student.sectionId) ?? student.sectionName
    : student.sectionName;
  return name && name.trim() !== '' ? name : null;
}

type SortValue = string | number | null;

function sortValueOf(
  item: ColumnSortableRow,
  sort: ColumnSort,
  ctx: ColumnSortContext
): SortValue {
  switch (sort.key) {
    case 'name':
      return item.row.student.name;
    case 'nim': {
      const nim = (item.row.student.nim ?? '').trim();
      return nim === '' ? null : nim;
    }
    case 'kelas':
      return resolveSectionName(item.row.student, ctx.sectionNameMap);
    case 'final':
      return item.effective.finalPercentage;
    case 'status':
      return STATUS_RANK[item.status];
    default:
      break;
  }
  if (sort.key.startsWith('col:')) {
    const id = sort.key.slice('col:'.length);
    const sources = ctx.groupSourcesById.get(id);
    if (sources) return computeGroupSubtotalPct(item.row, sources);
    return item.row.cellsByColumnId[id]?.score ?? null;
  }
  return null;
}

function compareNonNull(a: string | number, b: string | number, key: string): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = String(a);
  const sb = String(b);
  if (key === 'nim') return sa.localeCompare(sb, 'id', { numeric: true });
  return sa.localeCompare(sb, 'id', { sensitivity: 'base' });
}

function compareNames(a: string, b: string): number {
  return a.localeCompare(b, 'id', { sensitivity: 'base' });
}

/**
 * Comparator for the spreadsheet rows. Empty values always sort last, in both
 * directions. Ties fall back to student name A to Z.
 */
export function compareRowsByColumn(
  a: ColumnSortableRow,
  b: ColumnSortableRow,
  sort: ColumnSort,
  ctx: ColumnSortContext
): number {
  const va = sortValueOf(a, sort, ctx);
  const vb = sortValueOf(b, sort, ctx);
  if (va === null && vb !== null) return 1;
  if (va !== null && vb === null) return -1;
  if (va !== null && vb !== null) {
    const cmp = compareNonNull(va, vb, sort.key);
    if (cmp !== 0) return sort.dir === 'asc' ? cmp : -cmp;
  }
  return compareNames(a.row.student.name, b.row.student.name);
}

/**
 * 'empty' keeps cells with no score that are not excused.
 * 'filled' keeps cells with a score. A missing cell counts as empty.
 */
export function matchesColumnFilter(
  cell: ResolvedGradebookCell | undefined,
  filter: ColumnFilterValue
): boolean {
  const score = cell?.score ?? null;
  if (filter === 'filled') return score !== null;
  return score === null && cell?.status !== 'excused';
}
