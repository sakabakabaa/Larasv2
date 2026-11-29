/**
 * Pure class (section) view helpers for the course gradebook: filter rows by class,
 * sort by name, NIM or final score, and recompute the summary numbers for the
 * visible class. No React or server imports, so the UI, the CSV export and tests
 * share one set of rules.
 */
import type { StudentProfile } from '../types/lms';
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

function roundOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Returns the ledger limited to one class. Rows, the class average and the
 * unreleased count are recomputed for that class; columns and groups are kept
 * as they are. 'all' returns the ledger unchanged.
 */
export function scopeGradebookLedger(
  ledger: CourseGradebookLedger,
  selection: SectionSelection
): CourseGradebookLedger {
  if (selection === 'all') return ledger;
  const rows = filterGradebookRows(ledger.rows, selection);
  const finals = rows
    .map((row) => row.finalPercentage)
    .filter((value): value is number => value !== null);
  const classAveragePct =
    finals.length > 0
      ? roundOneDecimal(finals.reduce((sum, value) => sum + value, 0) / finals.length)
      : null;
  const unpublished = new Set(ledger.columns.filter((col) => !col.published).map((col) => col.id));
  let totalUnreleasedCount = 0;
  for (const row of rows) {
    for (const columnId of unpublished) {
      if (row.cellsByColumnId[columnId]?.score != null) totalUnreleasedCount += 1;
    }
  }
  return { ...ledger, rows, classAveragePct, totalUnreleasedCount };
}

/**
 * Copies each student's class (from a per-course lookup) onto the ledger rows.
 * Students missing from the map keep what they have. Returns the same ledger when
 * nothing changes.
 */
export function withStudentSections(
  ledger: CourseGradebookLedger,
  sections: StudentSectionMap
): CourseGradebookLedger {
  if (sections.size === 0) return ledger;
  const rows = ledger.rows.map((row) => {
    const found = sections.get(row.student.id);
    if (!found) return row;
    const student: StudentProfile = {
      ...row.student,
      sectionId: found.sectionId,
      sectionName: found.sectionName,
    };
    return { ...row, student };
  });
  return { ...ledger, rows };
}
