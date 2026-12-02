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

function isColumnVisibleForSection(
  ledger: CourseGradebookLedger,
  col: CourseGradebookLedger['columns'][number],
  sectionId: string,
  sectionRows: readonly ResolvedStudentRow[],
  knownSectionIds: ReadonlySet<string>
): boolean {
  const precomputedNa = ledger.notApplicableColumnIdsBySection?.[sectionId];
  if (precomputedNa && precomputedNa.includes(col.id)) {
    return false;
  }
  if (col.sectionId && col.sectionId !== sectionId) {
    return false;
  }
  if (col.sourceType === 'live_session' && !col.sectionId) {
    if (
      col.activeSectionIds &&
      col.activeSectionIds.length > 0 &&
      knownSectionIds.size >= 2 &&
      !col.activeSectionIds.includes(sectionId)
    ) {
      return false;
    }
    if (
      sectionRows.length > 0 &&
      sectionRows.every((row) => row.cellsByColumnId[col.id]?.notApplicable === true)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Returns the ledger limited to one class. Rows, applicable columns, groups, the
 * class average and the unreleased count are recomputed for that class.
 * 'all' returns the ledger unchanged.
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

  let columns = ledger.columns;
  let groups = ledger.groups;
  let zeroFillColumnIds = ledger.zeroFillColumnIds;

  if (selection !== 'unassigned') {
    const knownSectionIds = new Set<string>([selection]);
    for (const row of ledger.rows) {
      if (row.student.sectionId) knownSectionIds.add(row.student.sectionId);
    }
    for (const col of ledger.columns) {
      if (col.sectionId) knownSectionIds.add(col.sectionId);
      if (col.activeSectionIds) {
        for (const secId of col.activeSectionIds) {
          if (secId) knownSectionIds.add(secId);
        }
      }
    }

    columns = ledger.columns.filter((col) =>
      isColumnVisibleForSection(ledger, col, selection, rows, knownSectionIds)
    );
    const visibleColIds = new Set(columns.map((col) => col.id));
    const nextGroups = ledger.groups
      .map((group) => ({
        ...group,
        columns: group.columns.filter((col) => visibleColIds.has(col.id)),
      }))
      .filter((group) => !group.isUnmapped || group.columns.length > 0 || ledger.groups.length === 1);
    groups = nextGroups;
    zeroFillColumnIds = ledger.zeroFillColumnIds.filter((id) => visibleColIds.has(id));
  }

  const unpublished = new Set(columns.filter((col) => !col.published).map((col) => col.id));
  let totalUnreleasedCount = 0;
  for (const row of rows) {
    for (const columnId of unpublished) {
      const cell = row.cellsByColumnId[columnId];
      if (cell && !cell.notApplicable && cell.score != null) totalUnreleasedCount += 1;
    }
  }
  return {
    ...ledger,
    columns,
    groups,
    zeroFillColumnIds,
    rows,
    classAveragePct,
    totalUnreleasedCount,
  };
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
