import * as courseSectionsRepo from '../repositories/courseSectionsRepo.ts';

export interface ClassChoice {
  sectionId: string | null;
  className: string | null;
}
const strip = (s: string) => s.toLowerCase().replace(/^(kelas|class|klasse)\s+/, '').trim();
const ALL = new Set(['all', 'semua', 'alle', 'all classes', 'semua kelas', 'alle klassen']);

/** The class the lecturer named, or every class (null) for "all". Never picks one by itself. */
export async function chooseClass(courseId: string, raw: unknown): Promise<ClassChoice> {
  const wanted = typeof raw === 'string' ? raw.trim() : '';
  if (ALL.has(wanted.toLowerCase())) return { sectionId: null, className: null };
  const { sections } = await courseSectionsRepo.listSectionsWithCounts(courseId);
  if (sections.length === 0) return { sectionId: null, className: null };
  const hit = sections.find((s) => strip(s.name) === strip(wanted));
  if (!hit) throw new Error(`Ask which class this is for: ${sections.map((s) => s.name).join(', ')}, or "all".`);
  return { sectionId: hit.id, className: hit.name };
}

/** Class id from a card, checked against the course. */
export async function classFromCard(courseId: string, raw: unknown): Promise<ClassChoice> {
  if (raw === undefined || raw === null || raw === '') return { sectionId: null, className: null };
  const section = typeof raw === 'string' ? await courseSectionsRepo.findSectionById(raw) : null;
  if (!section || section.courseId !== courseId) throw new Error('This class is not part of the course.');
  return { sectionId: section.id, className: section.name };
}
