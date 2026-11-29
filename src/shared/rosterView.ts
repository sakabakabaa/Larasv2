/**
 * Pure roster view helpers: search + class filter + sort, and per-class counts.
 * No React imports, so the same rules run in the UI and in tests.
 */
import {
  filterBySection,
  sortParticipants,
  type PenilaianSortKey,
  type SectionSelection,
} from './penilaianSort';

export interface RosterViewRow {
  name: string;
  email?: string | null;
  nim?: string | null;
  sectionId?: string | null;
}

export interface RosterViewOptions {
  search: string;
  section: SectionSelection;
  sort: PenilaianSortKey;
}

/** Case-insensitive match on name, email or NIM. An empty query matches everyone. */
export function matchesRosterSearch(row: RosterViewRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    row.name.toLowerCase().includes(q) ||
    (row.email?.toLowerCase().includes(q) ?? false) ||
    (row.nim?.toLowerCase().includes(q) ?? false)
  );
}

/** Class filter, then search, then sort. Returns a new array. */
export function buildRosterView<T extends RosterViewRow>(
  rows: readonly T[],
  { search, section, sort }: RosterViewOptions
): T[] {
  const inClass = filterBySection(rows, section);
  const matched = inClass.filter((row) => matchesRosterSearch(row, search));
  return sortParticipants(matched, sort);
}

export interface RosterCounts {
  all: number;
  unassigned: number;
  bySection: Record<string, number>;
}

/** Counts per class over the given rows (use the unfiltered roster). */
export function countRosterBySection(rows: readonly Pick<RosterViewRow, 'sectionId'>[]): RosterCounts {
  const counts: RosterCounts = { all: rows.length, unassigned: 0, bySection: {} };
  for (const row of rows) {
    if (row.sectionId) counts.bySection[row.sectionId] = (counts.bySection[row.sectionId] ?? 0) + 1;
    else counts.unassigned += 1;
  }
  return counts;
}

/** Falls back to 'all' when the chosen class no longer exists or there are no classes. */
export function effectiveSectionSelection(
  selection: SectionSelection,
  sectionIds: readonly string[]
): SectionSelection {
  if (sectionIds.length === 0) return 'all';
  if (selection === 'all' || selection === 'unassigned') return selection;
  return sectionIds.includes(selection) ? selection : 'all';
}
