import type { StudentSectionMap } from './gradebookClassView';

/**
 * Students who belong to a live class. A class limited to one section covers only that section's
 * students; a whole-course class (no section) covers everyone. While the class map has not loaded
 * yet we return everyone rather than briefly showing an empty roster.
 */
export function studentsInSection<T extends { id: string }>(
  students: readonly T[],
  sectionId: string | null | undefined,
  sections: StudentSectionMap
): T[] {
  if (!sectionId || sections.size === 0) return [...students];
  return students.filter((student) => sections.get(student.id)?.sectionId === sectionId);
}
