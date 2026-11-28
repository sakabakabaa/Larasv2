import type { ActivityElement, ActivityElementType } from '../types/lms';

/** Objective activity element types that can be deterministically auto-scored. */
export const AUTO_GRADABLE_ELEMENT_TYPES: ReadonlySet<ActivityElementType> = new Set([
  'mcq',
  'gap_fill',
  'pair_match',
  'sort_list',
]);

export function isAutoGradableElement(element: Pick<ActivityElement, 'type'>): boolean {
  return AUTO_GRADABLE_ELEMENT_TYPES.has(element.type);
}

/**
 * Deterministic scoring for a single objective auto-gradable element
 * (`mcq`, `gap_fill`, `pair_match`, `sort_list`). Shared by live classes and
 * interactive assignments.
 */
export function scoreAutoGradableElement(element: ActivityElement, answer: unknown): number {
  const maxPoints = Number.isFinite(element.points) && element.points > 0 ? element.points : 0;
  if (maxPoints <= 0) return 0;

  switch (element.type) {
    case 'mcq':
      return typeof answer === 'number' && answer === element.correctOptionIndex ? maxPoints : 0;
    case 'gap_fill':
      if (
        Array.isArray(answer) &&
        element.gapAnswers &&
        element.gapAnswers.length > 0 &&
        element.gapAnswers.every(
          (expected, index) =>
            String(answer[index] ?? '').trim().toLowerCase() === expected.trim().toLowerCase()
        )
      ) {
        return maxPoints;
      }
      return 0;
    case 'pair_match':
      if (answer && typeof answer === 'object' && !Array.isArray(answer) && element.pairs?.length) {
        const map = answer as Record<string, unknown>;
        const correct = element.pairs.reduce(
          (count, pair) => count + (map[pair.left] === pair.right ? 1 : 0),
          0
        );
        return Math.floor((maxPoints * correct) / element.pairs.length);
      }
      return 0;
    case 'sort_list':
      if (Array.isArray(answer) && element.sortItems?.length) {
        const keyTokens = (element.answerKeyText ?? '')
          .split(',')
          .map((token) => token.trim().toUpperCase())
          .filter((token) => token === 'JA' || token === 'NEIN');
        if (keyTokens.length === element.sortItems.length) {
          const correct = keyTokens.reduce(
            (count, expected, index) =>
              count + (String(answer[index] ?? '').trim().toUpperCase() === expected ? 1 : 0),
            0
          );
          return Math.floor((maxPoints * correct) / keyTokens.length);
        }
        const correct = element.sortItems.reduce(
          (count, item, index) => count + (answer[index] === item ? 1 : 0),
          0
        );
        return Math.floor((maxPoints * correct) / element.sortItems.length);
      }
      return 0;
    default:
      return 0;
  }
}

/** The shared deterministic score used by live class submission in both runtimes. */
export function scoreLiveAnswers(elements: ActivityElement[], answers: Record<string, unknown>): number {
  let score = 0;
  for (const element of elements) {
    const answer = answers[element.id];
    if (isAutoGradableElement(element)) {
      score += scoreAutoGradableElement(element, answer);
      continue;
    }
    switch (element.type) {
      case 'short_answer':
        if (
          typeof answer === 'string' &&
          element.answerKeyText &&
          answer.trim().toLowerCase() === element.answerKeyText.trim().toLowerCase()
        ) {
          score += element.points;
        }
        break;
      case 'writing':
      case 'reflection': {
        const hasContent = typeof answer === 'string'
          ? Boolean(answer.trim())
          : Array.isArray(answer)
            ? answer.some((part) => typeof part === 'string' && Boolean(part.trim()))
            : Boolean(
                answer &&
                  typeof answer === 'object' &&
                  !Array.isArray(answer) &&
                  Object.values(answer as Record<string, unknown>).some(
                    (part) => typeof part === 'string' && Boolean(part.trim())
                  )
              );
        if (element.points > 0 && hasContent) score += Math.round(element.points * 0.85);
        break;
      }
      default:
        break;
    }
  }
  return score;
}
