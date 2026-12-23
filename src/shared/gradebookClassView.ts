/**
 * Pure row helpers for the course gradebook: filter rows by class and sort by name,
 * NIM or final score. No React or server imports, so the UI, the CSV export and tests
 * share one set of rules.
 */
import {
  filterBySection,
  sortParticipants,
  type PenilaianSortKey,
  type SectionSelection,
} from './penilaianSort';
import type { CourseGradebookLedger, ResolvedStudentRow } from './gradebook';

/** Sort orders offered in the gradebook: name, NIM and final score. */
export type GradebookSortKey = Extract<
  PenilaianSortKey,
  'name-asc' | 'name-desc' | 'nim-asc' | 'score-desc' | 'score-asc'
>;

export const DEFAULT_GRADEBOOK_SORT: GradebookSortKey = 'name-asc';

/** studentId -> class of that student in one course. */
export type StudentSectionMap = ReadonlyMap<
  string,
  { sectionId: string | null; sectionName: string | null }
>;

/** True when any student in the ledger belongs to a class. */
export function ledgerHasSections(ledger: Pick<CourseGradebookLedger, 'rows'>): boolean {
  return ledger.rows.some((row) => Boolean(row.student.sectionId));
}

/** Rows in the chosen class ('all', 'unassigned' or a class id). Returns a new array. */
export function filterGradebookRows(
  rows: readonly ResolvedStudentRow[],
  selection: SectionSelection
): ResolvedStudentRow[] {
  if (selection === 'all') return [...rows];
  const wrapped = rows.map((row) => ({ row, sectionId: row.student.sectionId ?? null }));
  return filterBySection(wrapped, selection).map((item) => item.row);
}

/** Sorts rows by name, NIM or final percentage. Ungraded students always sort last. */
export function sortGradebookRows(
  rows: readonly ResolvedStudentRow[],
  key: GradebookSortKey
): ResolvedStudentRow[] {
  const wrapped = rows.map((row) => ({
    row,
    name: row.student.name,
    nim: row.student.nim,
    score: row.finalPercentage,
  }));
  return sortParticipants(wrapped, key).map((item) => item.row);
}
