import type { ClassSection } from '../data/api/types';

/**
 * Classes that have a grade book to show: the ones with students, in the course's order.
 * If the class list could not be loaded, the students still carry their class; those are
 * sorted by name so the first class never depends on which student comes first.
 */
export function listGradedClasses(
  sections: readonly ClassSection[],
  students: ReadonlyArray<{ sectionId?: string | null; sectionName?: string | null }>
): ClassSection[] {
  const found = new Map<string, { name: string; count: number }>();
  for (const s of students) {
    if (!s.sectionId) continue;
    const seen = found.get(s.sectionId);
    if (seen) seen.count += 1;
    else found.set(s.sectionId, { name: s.sectionName ?? s.sectionId, count: 1 });
  }
  const listed = sections.filter((s) => found.has(s.id));
  if (listed.length > 0) return listed;
  return [...found]
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .map(([id, { name, count }], sortOrder) => ({ id, name, sortOrder, studentCount: count }));
}
