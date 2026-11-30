// Maps a v1 class/section reference (a section record id or a plain name such as "A") onto the v2 course_sections
// row of the same course. Used by the stage 3 section mapping and the live class import. Match is case-insensitive;
// unknown or empty means "whole course" (null).
import { like } from 'drizzle-orm';
import { courseSections } from '../../server/db/schema.ts';
import type { V1Source } from './v1Source.ts';
import type { Tx } from './dbUtil.ts';
import { V1_ID_PREFIX, normalizeV1SectionName, relationId, str, targetId } from './transform.ts';

export interface SectionMatch {
  /** v2 course_sections id, or null for the whole course. */
  id: string | null;
  /** True when the v1 value was empty (nothing to match). */
  empty: boolean;
}

export interface SectionResolver {
  resolve(v1Course: string, raw: unknown): SectionMatch;
}

const lower = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();
const stripPrefix = (s: string): string => lower(s).replace(/^(kelas|class|section)\s+/, '');

export async function buildSectionResolver(tx: Tx, src: V1Source): Promise<SectionResolver> {
  const v1ById = new Map(src.courseSections().map((s) => [str(s.id), s]));
  const exact = new Map<string, string>(); // `${v2 course}\0${lower name}` -> section id
  const loose = new Map<string, string | null>(); // same, with a leading "Kelas "/"Class " removed; null = ambiguous
  for (const s of await tx.select().from(courseSections).where(like(courseSections.courseId, `${V1_ID_PREFIX}%`))) {
    exact.set(`${s.courseId}\0${lower(s.name)}`, s.id);
    const k = `${s.courseId}\0${stripPrefix(s.name)}`;
    loose.set(k, loose.has(k) ? null : s.id);
  }

  const find = (courseId: string, name: string): string | null => {
    const candidates = [name, normalizeV1SectionName(name).name ?? ''].filter(Boolean);
    for (const c of candidates) {
      const hit = exact.get(`${courseId}\0${lower(c)}`);
      if (hit) return hit;
    }
    for (const c of candidates) {
      const hit = loose.get(`${courseId}\0${stripPrefix(c)}`);
      if (hit) return hit;
    }
    return null;
  };

  return {
    resolve(v1Course, raw) {
      const value = relationId(raw) || str(raw);
      if (!value) return { id: null, empty: true };
      const courseId = targetId(v1Course);
      const rec = v1ById.get(value);
      // A value that is the id of a v1 section record of the same course resolves through that record's name.
      const name = rec && relationId(rec.course) === v1Course ? str(rec.name) : value;
      return { id: find(courseId, name), empty: false };
    },
  };
}
