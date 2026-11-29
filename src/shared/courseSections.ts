// Class sections (A/B) of one course: shared name rules used by the server.
export const SECTION_NAME_MAX = 24;
export const SECTIONS_PER_COURSE_MAX = 12;

const SECTION_NAME_PATTERN = /^[\p{L}\p{N} _-]+$/u;

/**
 * Trims, collapses internal whitespace and validates a class name.
 * Returns the normalized name, or null when invalid (not a string, empty,
 * longer than SECTION_NAME_MAX, or containing characters other than
 * letters, digits, space, dash and underscore).
 */
export function normalizeSectionName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length < 1 || name.length > SECTION_NAME_MAX) return null;
  if (!SECTION_NAME_PATTERN.test(name)) return null;
  return name;
}
