import type { ActivityElement } from '../types/lms';

/** The shared deterministic score used by live class submission in both runtimes. */
export function scoreLiveAnswers(elements: ActivityElement[], answers: Record<string, unknown>): number {
  let score = 0;
  for (const element of elements) {
    const answer = answers[element.id];
    if (element.type === 'mcq' && typeof answer === 'number' && answer === element.correctOptionIndex) {
      score += element.points;
    } else if (element.type === 'short_answer' && typeof answer === 'string' && element.answerKeyText && answer.trim().toLowerCase() === element.answerKeyText.trim().toLowerCase()) {
      score += element.points;
    } else if (element.type === 'gap_fill' && Array.isArray(answer) && element.gapAnswers) {
      if (element.gapAnswers.every((expected, index) => String(answer[index] ?? '').trim().toLowerCase() === expected.trim().toLowerCase())) score += element.points;
    } else if (element.type === 'pair_match' && answer && typeof answer === 'object' && element.pairs?.length) {
      const pairs = element.pairs;
      const map = answer as Record<string, unknown>;
      const correct = pairs.reduce((count, pair) => count + (map[pair.left] === pair.right ? 1 : 0), 0);
      // Partial matching floors consistently award the fraction of points earned.
      score += Math.floor(element.points * correct / pairs.length);
    } else if (element.type === 'sort_list' && Array.isArray(answer) && element.sortItems?.length) {
      const correct = element.sortItems.reduce((count, item, index) => count + (answer[index] === item ? 1 : 0), 0);
      score += Math.floor(element.points * correct / element.sortItems.length);
    } else if (element.points > 0 && answer) {
      score += Math.round(element.points * 0.85);
    }
  }
  return score;
}
