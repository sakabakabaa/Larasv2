import type { ActivityElement } from '../types/lms';

/** The shared deterministic score used by live class submission in both runtimes. */
export function scoreLiveAnswers(elements: ActivityElement[], answers: Record<string, unknown>): number {
  let score = 0;
  for (const element of elements) {
    const answer = answers[element.id];
    switch (element.type) {
      case 'mcq':
        if (typeof answer === 'number' && answer === element.correctOptionIndex) score += element.points;
        break;
      case 'short_answer':
        if (typeof answer === 'string' && element.answerKeyText && answer.trim().toLowerCase() === element.answerKeyText.trim().toLowerCase()) score += element.points;
        break;
      case 'gap_fill':
        if (Array.isArray(answer) && element.gapAnswers && element.gapAnswers.every((expected, index) => String(answer[index] ?? '').trim().toLowerCase() === expected.trim().toLowerCase())) score += element.points;
        break;
      case 'pair_match':
        if (answer && typeof answer === 'object' && !Array.isArray(answer) && element.pairs?.length) {
          const map = answer as Record<string, unknown>;
          const correct = element.pairs.reduce((count, pair) => count + (map[pair.left] === pair.right ? 1 : 0), 0);
          score += Math.floor(element.points * correct / element.pairs.length);
        }
        break;
      case 'sort_list':
        if (Array.isArray(answer) && element.sortItems?.length) {
          const correct = element.sortItems.reduce((count, item, index) => count + (answer[index] === item ? 1 : 0), 0);
          score += Math.floor(element.points * correct / element.sortItems.length);
        }
        break;
      case 'writing':
      case 'reflection': {
        const hasContent = typeof answer === 'string'
          ? Boolean(answer.trim())
          : Array.isArray(answer)
            ? answer.some((part) => typeof part === 'string' && Boolean(part.trim()))
            : Boolean(answer && typeof answer === 'object' && !Array.isArray(answer) && Object.values(answer as Record<string, unknown>).some((part) => typeof part === 'string' && Boolean(part.trim())));
        if (element.points > 0 && hasContent) score += Math.round(element.points * 0.85);
        break;
      }
      default:
        break;
    }
  }
  return score;
}
