/**
 * Pure sort and filter helpers for the penilaian (grading) participant list.
 * No React or server imports, so the same rules run in the UI and in tests.
 */

/** Supported sort orders for participant lists. */
export type PenilaianSortKey =
  | 'name-asc'
  | 'name-desc'
  | 'nim-asc'
  | 'nim-desc'
  | 'score-desc'
  | 'score-asc'
  | 'newest';

/** Fields the sorter reads from each participant. */
export interface SortableParticipant {
  name: string;
  nim?: string | null;
  /** Final or assignment score. null, undefined or NaN means ungraded. */
  score?: number | null;
  /** Submission time, used by 'newest'. Strings are parsed with Date.parse. */
  submittedAt?: string | number | Date | null;
}

/** 'all', 'unassigned', or a section id. */
export type SectionSelection = 'all' | 'unassigned' | string;

/** True when the value is a string with at least one non-space character. */
function hasText(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** Case-insensitive, accent-insensitive, Indonesian-locale name compare. */
function compareName(a: string, b: string): number {
  return a.localeCompare(b, 'id', { sensitivity: 'base' });
}

/** Numeric-aware text compare, so '2024002' sorts before '2024010'. */
function compareNumericText(a: string, b: string): number {
  return a.localeCompare(b, 'id', { numeric: true });
}

/**
 * Ascending NIM compare. Missing or empty NIMs always sort last.
 * Returns 0 when both are missing.
 */
export function compareNim(a?: string | null, b?: string | null): number {
  if (!hasText(a) || !hasText(b)) {
    if (!hasText(a) && !hasText(b)) return 0;
    return hasText(a) ? -1 : 1;
  }
  return compareNumericText(a, b);
}

/** Score as a number, or null when the participant is ungraded. */
function gradeOf(score: number | null | undefined): number | null {
  return typeof score === 'number' && !Number.isNaN(score) ? score : null;
}

/** Submission time in epoch ms, or null when missing or invalid. */
function timeOf(value: SortableParticipant['submittedAt']): number | null {
  if (value === null || value === undefined || value === '') return null;
  const ms =
    value instanceof Date
      ? value.getTime()
      : typeof value === 'number'
        ? value
        : Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/** Score compare in the given direction. Ungraded values always sort last. */
function compareScore(a: number | null, b: number | null, direction: 'asc' | 'desc'): number {
  if (a === null || b === null) {
    if (a === null && b === null) return 0;
    return a === null ? 1 : -1;
  }
  return direction === 'desc' ? b - a : a - b;
}

/**
 * Returns a comparator for the given sort key.
 * Ties fall back to the key's documented tie-breakers, then original order.
 */
export function compareParticipants<T extends SortableParticipant>(
  key: PenilaianSortKey,
): (a: T, b: T) => number {
  switch (key) {
    case 'name-asc':
      return (a, b) => compareName(a.name, b.name) || compareNim(a.nim, b.nim);
    case 'name-desc':
      return (a, b) => compareName(b.name, a.name) || compareNim(a.nim, b.nim);
    case 'nim-asc':
      return (a, b) => compareNim(a.nim, b.nim) || compareName(a.name, b.name);
    case 'nim-desc':
      // Reverse only when both NIMs exist. A missing NIM still sorts last.
      return (a, b) => {
        const bothPresent = hasText(a.nim) && hasText(b.nim);
        const nimOrder = bothPresent
          ? compareNumericText(b.nim as string, a.nim as string)
          : compareNim(a.nim, b.nim);
        return nimOrder || compareName(a.name, b.name);
      };
    case 'score-desc':
      return (a, b) =>
        compareScore(gradeOf(a.score), gradeOf(b.score), 'desc') || compareName(a.name, b.name);
    case 'score-asc':
      return (a, b) =>
        compareScore(gradeOf(a.score), gradeOf(b.score), 'asc') || compareName(a.name, b.name);
    case 'newest':
    default:
      // Most recent first. Missing or invalid times sort last.
      return (a, b) => {
        const ta = timeOf(a.submittedAt);
        const tb = timeOf(b.submittedAt);
        let order: number;
        if (ta === null || tb === null) {
          order = ta === tb ? 0 : ta === null ? 1 : -1;
        } else {
          order = tb - ta;
        }
        return order || compareName(a.name, b.name);
      };
  }
}

/**
 * Returns a new sorted array. The input is not changed, and equal items keep
 * their original order (the sort is stable).
 */
export function sortParticipants<T extends SortableParticipant>(
  items: readonly T[],
  key: PenilaianSortKey,
): T[] {
  return [...items].sort(compareParticipants<T>(key));
}

/**
 * Filters by section. 'all' returns a copy of every item. 'unassigned' keeps
 * items with no section id (null, undefined or empty). Any other value keeps
 * items whose sectionId matches it exactly.
 */
export function filterBySection<T extends { sectionId?: string | null }>(
  items: readonly T[],
  selection: SectionSelection,
): T[] {
  if (selection === 'all') return [...items];
  if (selection === 'unassigned') return items.filter((item) => !hasText(item.sectionId));
  return items.filter((item) => item.sectionId === selection);
}
