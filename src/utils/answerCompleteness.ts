import type { ActivityElement, ActivityElementType } from '../types/lms';

export const NON_REQUIRED_ELEMENT_TYPES: ReadonlySet<ActivityElementType> = new Set([
  'text',
  'link_file',
  'image',
  'audio',
  'video',
  'explainer',
]);

/**
 * Whether an activity element is required to submit / complete an activity.
 * Reading passages (`passage`) with 0 points act as read-only source material;
 * passages with positive points require a written comprehension/analysis response.
 */
export function isElementRequired(
  element: Pick<ActivityElement, 'type'> & { points?: number }
): boolean {
  if (NON_REQUIRED_ELEMENT_TYPES.has(element.type)) return false;
  if (element.type === 'passage') {
    return typeof element.points === 'number' && Number.isFinite(element.points) && element.points > 0;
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
