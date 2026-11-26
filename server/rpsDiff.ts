import type { CourseSection } from '../src/types/lms.ts';

export interface RpsChange { id: string; before?: CourseSection; after?: CourseSection }

export function diffRpsSections(before: CourseSection[], after: CourseSection[]): RpsChange[] {
  const oldById = new Map(before.map((section) => [section.id, section]));
  const newById = new Map(after.map((section) => [section.id, section]));
  const ids = [...new Set([...oldById.keys(), ...newById.keys()])];
  return ids.flatMap((id) => {
    const old = oldById.get(id), next = newById.get(id);
    if (JSON.stringify(old) === JSON.stringify(next)) return [];
    return [{ id, ...(old ? { before: old } : {}), ...(next ? { after: next } : {}) }];
  });
}
