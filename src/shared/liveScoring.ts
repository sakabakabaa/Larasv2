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

export function getSortListAnswerKey(element: Pick<ActivityElement, 'answerKeyText' | 'sortItems'>): string[] {
  const tokens = (element.answerKeyText ?? '')
    .split(',')
    .map((token) => token.trim().toUpperCase())
    .filter((token) => token === 'JA' || token === 'NEIN');
  return tokens.length === element.sortItems?.length ? tokens : [];
}

/**
 * Deterministic scoring for a single objective auto-gradable element
 * (`mcq`, `gap_fill`, `pair_match`, `sort_list`). Shared by live classes and
 * interactive assignments.
 */
export function scoreAutoGradableElement(element: ActivityElement, answer: unknown): number {
  return isAutoGradableElement(element) ? evaluateLiveAnswerKey(element, answer).earned : 0;
}

export function evaluateLiveAnswerKey(element: ActivityElement, answer: unknown): { correct: boolean; earned: number } {
  const points = Number.isFinite(element.points) && element.points > 0 ? element.points : 0;
  const exact = (correct: boolean) => ({ correct, earned: correct ? points : 0 });
  const partial = (matched: number, count: number) => ({
    correct: matched === count,
    earned: Math.floor((points * matched) / count),
  });

  switch (element.type) {
    case 'mcq':
      return exact(typeof answer === 'number' && answer === element.correctOptionIndex);
    case 'short_answer':
      return exact(typeof answer === 'string' && Boolean(element.answerKeyText) &&
        answer.trim().toLowerCase() === element.answerKeyText?.trim().toLowerCase());
    case 'gap_fill':
      return exact(Array.isArray(answer) && Boolean(element.gapAnswers?.length) &&
        Boolean(element.gapAnswers?.every((expected, index) =>
          String(answer[index] ?? '').trim().toLowerCase() === expected.trim().toLowerCase())));
    case 'pair_match': {
      if (!answer || typeof answer !== 'object' || Array.isArray(answer) || !element.pairs?.length) break;
      const map = answer as Record<string, unknown>;
      return partial(element.pairs.filter((pair) => map[pair.left] === pair.right).length, element.pairs.length);
    }
    case 'sort_list': {
      if (!Array.isArray(answer) || !element.sortItems?.length) break;
      const keyTokens = getSortListAnswerKey(element);
      const matched = keyTokens.length
        ? keyTokens.filter((expected, index) => String(answer[index] ?? '').trim().toUpperCase() === expected).length
        : element.sortItems.filter((item, index) => answer[index] === item).length;
      return partial(matched, element.sortItems.length);
    }
  }
  return exact(false);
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
        if (evaluateLiveAnswerKey(element, answer).correct) {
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
