/** A task belongs to one class, or to every class when it names none. */
export function isTaskForClass(
  task: { sectionId?: string | null },
  sectionId: string | null | undefined
): boolean {
  return !task.sectionId || task.sectionId === sectionId;
}

/** How many students a task is meant for: its class, or the whole course. */
export function countTaskStudents(
  task: { sectionId?: string | null },
  enrolledCount: number,
  studentSections: Readonly<Record<string, { sectionId: string }>> | undefined
): number {
  if (!task.sectionId) return enrolledCount;
  return Object.values(studentSections ?? {}).filter((s) => s.sectionId === task.sectionId).length;
}
