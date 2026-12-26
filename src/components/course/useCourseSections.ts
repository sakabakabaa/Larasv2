import { useCallback, useEffect, useRef, useState } from 'react';
import { api, toApiError } from '../../data/api';
import type { ClassSection, CourseSectionsListing } from '../../data/api/types';
import type { TKey } from '../../i18n';

const EMPTY: CourseSectionsListing = { sections: [], unassignedCount: 0 };

const KNOWN_ERROR_CODES = new Set([
  'invalid_name',
  'duplicate_name',
  'section_limit',
  'section_not_empty',
  'section_in_use',
  'not_enrolled',
  'no_account',
  'wrong_section',
  'invalid_nim',
]);

/** Friendly message for a class/enrollment API error, falling back to a generic line. */
export function sectionErrorMessage(t: (key: TKey) => string, err: unknown): string {
  const code = toApiError(err).code;
  if (KNOWN_ERROR_CODES.has(code)) return t(`sections.error.${code}` as TKey);
  return t('sections.error.generic');
}

/** `value` for a section filter or picker: 'all', 'unassigned' or a section id. */
export function sectionNameOf(sections: readonly ClassSection[], id: string | null | undefined): string | null {
  if (!id) return null;
  return sections.find((s) => s.id === id)?.name ?? null;
}

/**
 * Loads the classes (A/B) of a course for a lecturer. Does nothing when `enabled`
 * is false, so students never request class data. Pass `known` when the page already has
 * the classes: they show at once, and a fresh copy is still loaded.
 */
export function useCourseSections(courseId: string, enabled: boolean, known?: CourseSectionsListing) {
  const [listing, setListing] = useState<CourseSectionsListing>(known ?? EMPTY);
  const knownRef = useRef(known);
  knownRef.current = known;
  const [loading, setLoading] = useState(false);
  // Course whose sections have been loaded; lets callers tell "still loading" from "no classes".
  const [loadedCourseId, setLoadedCourseId] = useState<string | null>(null);
  const courseRef = useRef(courseId);
  courseRef.current = courseId;

  const reload = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    try {
      const res = await api.courseSections.list(courseId);
      if (courseRef.current === courseId && res.ok) {
        setListing({ sections: res.data.sections, unassignedCount: res.data.unassignedCount });
      }
    } finally {
      if (courseRef.current === courseId) setLoadedCourseId(courseId);
      setLoading(false);
    }
  }, [courseId, enabled]);

  useEffect(() => {
    setListing(knownRef.current ?? EMPTY);
    void reload();
  }, [reload]);

  const ready = !enabled || loadedCourseId === courseId || Boolean(known && known.sections.length > 0);
  return { sections: listing.sections, unassignedCount: listing.unassignedCount, loading, ready, setListing, reload };
}
