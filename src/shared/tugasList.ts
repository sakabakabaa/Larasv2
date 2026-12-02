/**
 * Pure grouping, filtering and sorting for the Tugas list.
 * No React or API imports so it can be unit tested.
 */

export type TugasGroupKey = 'perhatian' | 'minggu_ini' | 'nanti' | 'selesai';
export type TugasStatusFilter = 'all' | 'draft' | 'perhatian' | 'akan_datang' | 'selesai';
export type TugasSort = 'tenggat' | 'judul' | 'kelas';

export interface TugasRow {
  id: string;
  courseId: string;
  courseCode: string;
  title: string;
  category: string;
  dueDate: string; // YYYY-MM-DD
  dueTime?: string;
  points: number;
  /** False for unpublished lecturer drafts. Defaults to true when omitted. */
  published?: boolean;
  /** Needs the viewer's attention now (lecturer: ungraded submissions; student: overdue or due very soon). */
  attention: boolean;
  /** Nothing left to do (lecturer: past due and fully graded; student: submitted or graded). */
  done: boolean;
}

export interface TugasFilters {
  query: string;
  courseId: string; // 'all' or a course id
  category: string; // 'all' or a category
  status: TugasStatusFilter;
}

export const DEFAULT_TUGAS_FILTERS: TugasFilters = {
  query: '',
  courseId: 'all',
  category: 'all',
  status: 'all',
};

export const TUGAS_GROUP_ORDER: TugasGroupKey[] = ['perhatian', 'minggu_ini', 'nanti', 'selesai'];

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.floor(Date.UTC(y, (m || 1) - 1, d || 1) / 86_400_000);
}

export function daysUntil(todayIso: string, dueIso: string): number {
  return dayNumber(dueIso) - dayNumber(todayIso);
}

export function groupOfRow(row: TugasRow, todayIso: string): TugasGroupKey {
  if (row.published === false) return 'perhatian';
  if (row.done) return 'selesai';
  if (row.attention) return 'perhatian';
  return daysUntil(todayIso, row.dueDate) <= 7 ? 'minggu_ini' : 'nanti';
}

function dueKey(row: TugasRow): string {
  return `${row.dueDate} ${row.dueTime ?? '00:00'}`;
}

export function matchesFilters(row: TugasRow, filters: TugasFilters, todayIso: string): boolean {
  if (filters.courseId !== 'all' && row.courseId !== filters.courseId) return false;
  if (filters.category !== 'all' && row.category !== filters.category) return false;

  if (filters.status !== 'all') {
    if (filters.status === 'draft') {
      if (row.published !== false) return false;
    } else {
      const group = groupOfRow(row, todayIso);
      if (filters.status === 'perhatian' && group !== 'perhatian') return false;
      if (filters.status === 'selesai' && group !== 'selesai') return false;
      if (filters.status === 'akan_datang' && group !== 'minggu_ini' && group !== 'nanti') return false;
    }
  }

  const q = filters.query.trim().toLowerCase();
  if (q) {
    const haystack = `${row.title} ${row.courseCode} ${row.category}`.toLowerCase();
    if (!q.split(/\s+/).every((term) => haystack.includes(term))) return false;
  }
  return true;
}

export function hasActiveFilters(filters: TugasFilters): boolean {
  return (
    filters.query.trim() !== '' ||
    filters.courseId !== 'all' ||
    filters.category !== 'all' ||
    filters.status !== 'all'
  );
}

export interface TugasGroup {
  key: TugasGroupKey;
  rows: TugasRow[];
}

/** Groups rows by urgency. Empty groups are omitted. Done rows are newest first. */
export function groupRows(rows: TugasRow[], todayIso: string): TugasGroup[] {
  const buckets: Record<TugasGroupKey, TugasRow[]> = {
    perhatian: [],
    minggu_ini: [],
    nanti: [],
    selesai: [],
  };
  for (const row of rows) buckets[groupOfRow(row, todayIso)].push(row);
  for (const key of TUGAS_GROUP_ORDER) {
    buckets[key].sort((a, b) =>
      key === 'selesai' ? dueKey(b).localeCompare(dueKey(a)) : dueKey(a).localeCompare(dueKey(b))
    );
  }
  return TUGAS_GROUP_ORDER.filter((key) => buckets[key].length > 0).map((key) => ({
    key,
    rows: buckets[key],
  }));
}

/** Flat sort used when the user picks a sort other than the grouped due-date view. */
export function sortRows(rows: TugasRow[], sort: Exclude<TugasSort, 'tenggat'>): TugasRow[] {
  const copy = [...rows];
  copy.sort((a, b) => {
    const primary =
      sort === 'judul'
        ? a.title.localeCompare(b.title, 'id')
        : a.courseCode.localeCompare(b.courseCode, 'id');
    return primary !== 0 ? primary : dueKey(a).localeCompare(dueKey(b));
  });
  return copy;
}
