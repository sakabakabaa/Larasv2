import type { ActivityElement, ActivityElementType } from '../types/lms';

export const NON_REQUIRED_ELEMENT_TYPES: ReadonlySet<ActivityElementType> = new Set([
  'text',
  'link_file',
  'image',
  'audio',
  'video',
  'explainer',
  'flashcards',
  'accordion',
]);

/**
 * Whether an activity element is required to submit / complete an activity.
 * - Reading passages (`passage`) with 0 points act as read-only source material.
 * - Image hotspots (`hotspot`) in explore mode are optional study aids; quiz mode is required.
 * - STEM code/math blocks (`code_math`) are read-only unless `allowStudentResponse` is on or points > 0.
 */
export function isElementRequired(
  element: Pick<ActivityElement, 'type'> & {
    points?: number;
    hotspotMode?: 'explore' | 'quiz';
    allowStudentResponse?: boolean;
  }
): boolean {
  if (NON_REQUIRED_ELEMENT_TYPES.has(element.type)) return false;
  if (element.type === 'passage') {
    return typeof element.points === 'number' && Number.isFinite(element.points) && element.points > 0;
  }
  if (element.type === 'hotspot') {
    return element.hotspotMode === 'quiz';
  }
  if (element.type === 'code_math') {
    return Boolean(
      element.allowStudentResponse ||
        (typeof element.points === 'number' && Number.isFinite(element.points) && element.points > 0)
    );
  }
  return true;
}

/** Whether a required activity element has a valid, complete answer. */
export function isElementAnswered(element: ActivityElement, answer: unknown): boolean {
  if (!isElementRequired(element)) return false;
  switch (element.type) {
    case 'mcq':
      return (
        typeof answer === 'number' &&
        Number.isInteger(answer) &&
        answer >= 0 &&
        answer < (element.options?.length ?? 0)
      );
    case 'multi_select':
      return (
        Array.isArray(answer) &&
        answer.length > 0 &&
        answer.every(
          (idx) =>
            typeof idx === 'number' &&
            Number.isInteger(idx) &&
            idx >= 0 &&
            idx < (element.options?.length ?? 0)
        )
      );
    case 'pair_match': {
      const map = answer as Record<string, unknown> | null;
      return Boolean(
        map &&
          typeof map === 'object' &&
          !Array.isArray(map) &&
          element.pairs?.length &&
          element.pairs.every((pair) => typeof map[pair.left] === 'string' && map[pair.left] !== '')
      );
    }
    case 'categorize': {
      const map = answer as Record<string, unknown> | null;
      const validCatIds = new Set((element.categories ?? []).map((c) => c.id));
      return Boolean(
        map &&
          typeof map === 'object' &&
          !Array.isArray(map) &&
          element.categorizeItems?.length &&
          validCatIds.size > 0 &&
          element.categorizeItems.every(
            (item) => typeof map[item.id] === 'string' && validCatIds.has(map[item.id] as string)
          )
      );
    }
    case 'sort_list':
      return Boolean(
        Array.isArray(answer) &&
          element.sortItems?.length &&
          answer.length === element.sortItems.length &&
          answer.every((item) => Boolean(item))
      );
    case 'gap_fill': {
      const blankCount =
        element.gapAnswers?.length ?? Math.max(0, (element.gapTemplate ?? '').split('___').length - 1);
      return Boolean(
        Array.isArray(answer) &&
          blankCount > 0 &&
          Array.from({ length: blankCount }).every(
            (_, idx) => typeof answer[idx] === 'string' && Boolean((answer[idx] as string).trim())
          )
      );
    }
    case 'hotspot': {
      if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return false;
      const rec = answer as Record<string, unknown>;
      return (
        typeof rec.xPct === 'number' &&
        Number.isFinite(rec.xPct) &&
        rec.xPct >= 0 &&
        rec.xPct <= 100 &&
        typeof rec.yPct === 'number' &&
        Number.isFinite(rec.yPct) &&
        rec.yPct >= 0 &&
        rec.yPct <= 100
      );
    }
    case 'likert_poll': {
      const min = typeof element.scaleMin === 'number' && Number.isFinite(element.scaleMin) ? element.scaleMin : 1;
      const max = typeof element.scaleMax === 'number' && Number.isFinite(element.scaleMax) ? element.scaleMax : 5;
      const statements = (element.scaleStatements ?? []).filter((s) => s.trim().length > 0);
      if (statements.length > 1) {
        return (
          Array.isArray(answer) &&
          answer.length === statements.length &&
          answer.every((v) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max)
        );
      }
      if (typeof answer === 'number' && Number.isInteger(answer) && answer >= min && answer <= max) {
        return true;
      }
      if (Array.isArray(answer) && answer.length === 1) {
        const v = answer[0];
        return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
      }
      return false;
    }
    case 'code_math':
      return typeof answer === 'string' && Boolean(answer.trim());
    case 'file_upload': {
      if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return false;
      const rec = answer as Record<string, unknown>;
      return (
        typeof rec.mediaId === 'string' &&
        rec.mediaId.trim().length > 0 &&
        typeof rec.fileName === 'string' &&
        rec.fileName.trim().length > 0
      );
    }
    case 'read_confirm':
      return answer === true;
    default:
      if (typeof answer === 'string') return Boolean(answer.trim());
      if (Array.isArray(answer)) return answer.length > 0 && answer.every((item) => item !== '' && item != null);
      return answer !== undefined && answer !== null;
  }
}

export function liveAnswerIssue(elements: ActivityElement[], answers: Record<string, unknown>): 'incomplete' | 'too_long' | null {
  const tooLong = (value: unknown): boolean => typeof value === 'string' ? value.length > 20000 : Array.isArray(value) ? value.some(tooLong) : Boolean(value && typeof value === 'object' && Object.values(value).some(tooLong));
  for (const element of elements) if (tooLong(answers[element.id])) return 'too_long';
  for (const element of elements) {
    if (!isElementRequired(element)) continue;
    if (!isElementAnswered(element, answers[element.id])) return 'incomplete';
  }
  return null;
}
