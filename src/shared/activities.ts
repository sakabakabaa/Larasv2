import type { ActivityElement, ActivityMeta } from '../types/lms';
import { isElementAnswered, isElementRequired } from '../utils/answerCompleteness';

export const MAX_ACTIVITIES = 100;
export const MAX_ACTIVITY_ID_LENGTH = 200;
export const MAX_ACTIVITY_TITLE_LENGTH = 500;
export const MAX_ACTIVITY_PLANNED_MINUTES = 600;

export type LegacyActivityMode = 'per-element' | 'single';

export interface ActivityGroup {
  id: string;
  index: number;
  title: string;
  titleDe?: string;
  elements: ActivityElement[];
  points: number;
  required: boolean;
  plannedMinutes: number;
}

export interface ActivityProgressEntry {
  required: boolean;
  done: boolean;
  totalRequiredElements: number;
  doneRequiredElements: number;
}

export interface ActivityProgressSummary {
  totalActivities: number;
  doneActivities: number;
  totalRequiredActivities: number;
  doneRequiredActivities: number;
  remainingRequiredActivities: number;
  byActivityId: Record<string, ActivityProgressEntry>;
}

export interface ActivityValidationResult {
  ok: boolean;
  error: string | null;
  emptyActivityIds: string[];
  blankTitleActivityIds: string[];
}

/**
 * Group a flat list of ActivityElements into student-facing ActivityGroups.
 *
 * - Elements with `activityId` are grouped by `activityId` in order of first appearance,
 *   preserving the relative order of elements within each group.
 * - Elements without `activityId`:
 *   - `legacy: 'per-element'` (live classes): each unassigned element becomes its own activity.
 *   - `legacy: 'single'` (lessons): all unassigned elements are combined into one activity
 *     at the position of the first unassigned element.
 */
export function groupIntoActivities(
  elements: ActivityElement[],
  activitiesMeta: ActivityMeta[] | undefined | null,
  options: { legacy: LegacyActivityMode }
): ActivityGroup[] {
  if (!Array.isArray(elements) || elements.length === 0) return [];

  const metaById = new Map<string, ActivityMeta>();
  if (Array.isArray(activitiesMeta)) {
    for (const meta of activitiesMeta) {
      if (meta && typeof meta.id === 'string' && meta.id.trim()) {
        metaById.set(meta.id, meta);
      }
    }
  }

  const orderedIds: string[] = [];
  const buckets = new Map<string, ActivityElement[]>();
  const legacySingleId = 'legacy-single';

  for (const el of elements) {
    const rawActivityId = typeof el.activityId === 'string' ? el.activityId.trim() : '';
    let bucketId: string;
    if (rawActivityId) {
      bucketId = rawActivityId;
    } else if (options.legacy === 'single') {
      bucketId = legacySingleId;
    } else {
      bucketId = el.id;
    }

    let bucket = buckets.get(bucketId);
    if (!bucket) {
      bucket = [];
      buckets.set(bucketId, bucket);
      orderedIds.push(bucketId);
    }
    bucket.push(el);
  }

  return orderedIds.map((id, index) => {
    const groupElements = buckets.get(id) ?? [];
    const meta = metaById.get(id);
    const firstTitle = groupElements[0]?.title ?? '';
    const title = meta?.title?.trim() ? meta.title.trim() : firstTitle;
    const titleDe = meta?.titleDe?.trim() ? meta.titleDe.trim() : undefined;
    const points = groupElements.reduce((sum, el) => sum + (el.points ?? 0), 0);
    const required = groupElements.some((el) => isElementRequired(el));
    const plannedMinutes =
      typeof meta?.plannedMinutes === 'number' &&
      Number.isFinite(meta.plannedMinutes) &&
      meta.plannedMinutes >= 0
        ? meta.plannedMinutes
        : groupElements.reduce((sum, el) => sum + (el.plannedMinutes ?? 0), 0);

    return {
      id,
      index,
      title,
      ...(titleDe ? { titleDe } : {}),
      elements: groupElements,
      points,
      required,
      plannedMinutes,
    };
  });
}

/**
 * An activity is done when all of its required elements are answered.
 * Activities with no required elements count as optional; when `viewedOptionalIds`
 * is provided, an optional activity is considered done once visited.
 */
export function isActivityDone(
  group: ActivityGroup,
  answers: Record<string, unknown>,
  viewedOptionalIds?: ReadonlySet<string>
): boolean {
  if (group.required) {
    return group.elements
      .filter((el) => isElementRequired(el))
      .every((el) => isElementAnswered(el, answers[el.id]));
  }
  if (!viewedOptionalIds) return false;
  return (
    viewedOptionalIds.has(group.id) ||
    group.elements.some((el) => viewedOptionalIds.has(el.id))
  );
}

/**
 * Compute activity-level progress across a list of ActivityGroups.
 */
export function countActivitiesProgress(
  groups: ActivityGroup[],
  answers: Record<string, unknown>,
  viewedOptionalIds?: ReadonlySet<string>
): ActivityProgressSummary {
  let doneActivities = 0;
  let totalRequiredActivities = 0;
  let doneRequiredActivities = 0;
  const byActivityId: Record<string, ActivityProgressEntry> = {};

  for (const group of groups) {
    const reqElements = group.elements.filter((el) => isElementRequired(el));
    const doneReqElements = reqElements.filter((el) =>
      isElementAnswered(el, answers[el.id])
    ).length;
    const done = isActivityDone(group, answers, viewedOptionalIds);

    if (done) doneActivities += 1;
    if (group.required) {
      totalRequiredActivities += 1;
      if (done) doneRequiredActivities += 1;
    }

    byActivityId[group.id] = {
      required: group.required,
      done,
      totalRequiredElements: reqElements.length,
      doneRequiredElements: doneReqElements,
    };
  }

  return {
    totalActivities: groups.length,
    doneActivities,
    totalRequiredActivities,
    doneRequiredActivities,
    remainingRequiredActivities: Math.max(0, totalRequiredActivities - doneRequiredActivities),
    byActivityId,
  };
}

/**
 * Validate `activities` metadata and `elements[].activityId` references on the server.
 *
 * - Rejects non-arrays, > MAX_ACTIVITIES entries, invalid shapes/types/lengths,
 *   duplicate activity IDs, and element.activityId references that do not exist in meta.
 * - Flags empty activities (meta entries with zero elements) in `emptyActivityIds`
 *   and blank titles in `blankTitleActivityIds`. When `allowEmptyActivities` is false,
 *   empty activities also fail validation (`ok: false`).
 */
export function validateActivities(
  elements: unknown,
  activitiesMeta: unknown,
  options?: { allowEmptyActivities?: boolean }
): ActivityValidationResult {
  const allowEmpty = options?.allowEmptyActivities ?? true;
  const elementList = Array.isArray(elements) ? elements : [];

  if (activitiesMeta === undefined || activitiesMeta === null) {
    for (const [index, raw] of elementList.entries()) {
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        const el = raw as Record<string, unknown>;
        if (el.activityId !== undefined && el.activityId !== null && el.activityId !== '') {
          if (typeof el.activityId !== 'string') {
            return {
              ok: false,
              error: `Element ${index} activityId must be text.`,
              emptyActivityIds: [],
              blankTitleActivityIds: [],
            };
          }
          return {
            ok: false,
            error: `Element ${String(el.id ?? index)} references unknown activityId "${el.activityId}".`,
            emptyActivityIds: [],
            blankTitleActivityIds: [],
          };
        }
      }
    }
    return { ok: true, error: null, emptyActivityIds: [], blankTitleActivityIds: [] };
  }

  if (!Array.isArray(activitiesMeta)) {
    return {
      ok: false,
      error: 'Activities must be an array.',
      emptyActivityIds: [],
      blankTitleActivityIds: [],
    };
  }

  if (activitiesMeta.length > MAX_ACTIVITIES) {
    return {
      ok: false,
      error: `Too many activities (maximum ${MAX_ACTIVITIES}).`,
      emptyActivityIds: [],
      blankTitleActivityIds: [],
    };
  }

  const seenIds = new Set<string>();
  const blankTitleActivityIds: string[] = [];

  for (const [index, raw] of activitiesMeta.entries()) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {
        ok: false,
        error: `Activity ${index} must be an object.`,
        emptyActivityIds: [],
        blankTitleActivityIds: [],
      };
    }
    const act = raw as Record<string, unknown>;
    if (typeof act.id !== 'string' || !act.id.trim()) {
      return {
        ok: false,
        error: `Activity ${index} id must be a non-empty string.`,
        emptyActivityIds: [],
        blankTitleActivityIds: [],
      };
    }
    const trimmedId = act.id.trim();
    if (trimmedId.length > MAX_ACTIVITY_ID_LENGTH) {
      return {
        ok: false,
        error: `Activity ${index} id is too long.`,
        emptyActivityIds: [],
        blankTitleActivityIds: [],
      };
    }
    if (seenIds.has(trimmedId)) {
      return {
        ok: false,
        error: `Duplicate activity id "${trimmedId}".`,
        emptyActivityIds: [],
        blankTitleActivityIds: [],
      };
    }
    seenIds.add(trimmedId);

    if (act.title !== undefined && typeof act.title !== 'string') {
      return {
        ok: false,
        error: `Activity "${trimmedId}" title must be text.`,
        emptyActivityIds: [],
        blankTitleActivityIds: [],
      };
    }
    if (typeof act.title === 'string' && act.title.length > MAX_ACTIVITY_TITLE_LENGTH) {
      return {
        ok: false,
        error: `Activity "${trimmedId}" title is too long.`,
        emptyActivityIds: [],
        blankTitleActivityIds: [],
      };
    }
    if (!act.title || !act.title.trim()) {
      blankTitleActivityIds.push(trimmedId);
    }

    if (act.titleDe !== undefined) {
      if (typeof act.titleDe !== 'string') {
        return {
          ok: false,
          error: `Activity "${trimmedId}" titleDe must be text.`,
          emptyActivityIds: [],
          blankTitleActivityIds: [],
        };
      }
      if (act.titleDe.length > MAX_ACTIVITY_TITLE_LENGTH) {
        return {
          ok: false,
          error: `Activity "${trimmedId}" titleDe is too long.`,
          emptyActivityIds: [],
          blankTitleActivityIds: [],
        };
      }
    }

    if (act.plannedMinutes !== undefined) {
      if (
        typeof act.plannedMinutes !== 'number' ||
        !Number.isFinite(act.plannedMinutes) ||
        act.plannedMinutes < 0 ||
        act.plannedMinutes > MAX_ACTIVITY_PLANNED_MINUTES
      ) {
        return {
          ok: false,
          error: `Activity "${trimmedId}" plannedMinutes must be a number between 0 and ${MAX_ACTIVITY_PLANNED_MINUTES}.`,
          emptyActivityIds: [],
          blankTitleActivityIds: [],
        };
      }
    }
  }

  const elementCountByActivity = new Map<string, number>();
  for (const [index, raw] of elementList.entries()) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const el = raw as Record<string, unknown>;
    if (el.activityId === undefined || el.activityId === null || el.activityId === '') continue;
    if (typeof el.activityId !== 'string') {
      return {
        ok: false,
        error: `Element ${index} activityId must be text.`,
        emptyActivityIds: [],
        blankTitleActivityIds: [],
      };
    }
    const refId = el.activityId.trim();
    if (refId.length > MAX_ACTIVITY_ID_LENGTH) {
      return {
        ok: false,
        error: `Element ${index} activityId is too long.`,
        emptyActivityIds: [],
        blankTitleActivityIds: [],
      };
    }
    if (!seenIds.has(refId)) {
      return {
        ok: false,
        error: `Element ${String(el.id ?? index)} references unknown activityId "${refId}".`,
        emptyActivityIds: [],
        blankTitleActivityIds: [],
      };
    }
    elementCountByActivity.set(refId, (elementCountByActivity.get(refId) ?? 0) + 1);
  }

  const emptyActivityIds = Array.from(seenIds).filter(
    (id) => (elementCountByActivity.get(id) ?? 0) === 0
  );

  if (!allowEmpty && emptyActivityIds.length > 0) {
    return {
      ok: false,
      error: `Activity "${emptyActivityIds[0]}" has no elements.`,
      emptyActivityIds,
      blankTitleActivityIds,
    };
  }

  return {
    ok: true,
    error: null,
    emptyActivityIds,
    blankTitleActivityIds,
  };
}

/** Normalize an array of ActivityMeta entries by trimming string fields and dropping blank optionals. */
export function normalizeActivitiesMeta(
  activitiesMeta: ActivityMeta[] | undefined | null
): ActivityMeta[] | undefined {
  if (!Array.isArray(activitiesMeta)) return undefined;
  return activitiesMeta.map((act) => {
    const normalized: ActivityMeta = {
      id: act.id.trim(),
      title: (act.title ?? '').trim(),
    };
    const titleDe = act.titleDe?.trim();
    if (titleDe) normalized.titleDe = titleDe;
    if (
      typeof act.plannedMinutes === 'number' &&
      Number.isFinite(act.plannedMinutes) &&
      act.plannedMinutes >= 0
    ) {
      normalized.plannedMinutes = act.plannedMinutes;
    }
    return normalized;
  });
}

/** Normalize elements' activityId references (trimming or removing empty strings). */
export function normalizeElementActivityIds(elements: ActivityElement[]): ActivityElement[] {
  return elements.map((el) => {
    if (el.activityId === undefined) return el;
    const trimmed = el.activityId.trim();
    if (!trimmed) {
      const { activityId: _removed, ...rest } = el;
      return rest;
    }
    return trimmed === el.activityId ? el : { ...el, activityId: trimmed };
  });
}

// ==========================================
// LESSON STEPPER PURE HELPERS
// ==========================================

export function lessonStepStorageKey(lessonId: string, viewerId?: string): string {
  return `laras:lesson-step:${viewerId || 'anon'}:${lessonId}`;
}

export function readSavedLessonStep(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  lessonId: string,
  totalSteps: number,
  viewerId?: string
): number {
  if (!storage || totalSteps <= 1) return 0;
  try {
    const raw = storage.getItem(lessonStepStorageKey(lessonId, viewerId));
    if (raw === null) return 0;
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return Math.min(parsed, totalSteps - 1);
  } catch {
    return 0;
  }
}

export function writeSavedLessonStep(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  lessonId: string,
  stepIndex: number,
  viewerId?: string
): void {
  if (!storage) return;
  try {
    const clamped = Math.max(0, Math.floor(stepIndex));
    storage.setItem(lessonStepStorageKey(lessonId, viewerId), String(clamped));
  } catch {
    // Ignore quota / privacy mode storage errors (per-viewer convenience only)
  }
}

/** Hide stepper chrome when a lesson resolves to a single activity (e.g. legacy 'single' mode). */
export function shouldShowLessonStepper(groups: ActivityGroup[]): boolean {
  return groups.length > 1;
}
