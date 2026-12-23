import type { ActivityElement, ActivityElementType } from '../types/lms';
import { evaluateClosedTokenAnswer, getElementClosedTokenKey } from './liveClosedToken';

/** Objective activity element types that can be deterministically auto-scored. */
export const AUTO_GRADABLE_ELEMENT_TYPES: ReadonlySet<ActivityElementType> = new Set([
  'mcq',
  'multi_select',
  'gap_fill',
  'pair_match',
  'sort_list',
  'categorize',
]);

export function isAutoGradableElement(
  element: Pick<ActivityElement, 'type'> & { hotspotMode?: 'explore' | 'quiz' }
): boolean {
  if (AUTO_GRADABLE_ELEMENT_TYPES.has(element.type)) return true;
  if (element.type === 'hotspot' && element.hotspotMode === 'quiz') return true;
  return false;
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
 * (`mcq`, `multi_select`, `gap_fill`, `pair_match`, `sort_list`, `categorize`, quiz `hotspot`).
 * Shared by live classes and interactive assignments.
 */
export function scoreAutoGradableElement(element: ActivityElement, answer: unknown): number {
  return isAutoGradableElement(element) ? evaluateLiveAnswerKey(element, answer).earned : 0;
}

export function evaluateLiveAnswerKey(element: ActivityElement, answer: unknown): { correct: boolean; earned: number } {
  const points = Number.isFinite(element.points) && element.points > 0 ? element.points : 0;
  const exact = (correct: boolean) => ({ correct, earned: correct ? points : 0 });
  const partial = (matched: number, count: number) => ({
    correct: count > 0 && matched === count,
    earned: count > 0 ? Math.floor((points * Math.max(0, matched)) / count) : 0,
  });

  switch (element.type) {
    case 'mcq':
      return exact(typeof answer === 'number' && answer === element.correctOptionIndex);
    case 'multi_select': {
      const optionCount = element.options?.length ?? 0;
      const expected = Array.from(
        new Set(
          (element.correctOptionIndices ?? []).filter(
            (idx) => typeof idx === 'number' && Number.isInteger(idx) && idx >= 0 && (optionCount === 0 || idx < optionCount)
          )
        )
      );
      if (expected.length === 0 || !Array.isArray(answer)) break;
      const selected = new Set(
        answer.filter(
          (idx): idx is number =>
            typeof idx === 'number' && Number.isInteger(idx) && idx >= 0 && (optionCount === 0 || idx < optionCount)
        )
      );
      const expectedSet = new Set(expected);
      const allExact = selected.size === expectedSet.size && expected.every((idx) => selected.has(idx));
      if (element.partialCredit === false) {
        return exact(allExact);
      }
      let hits = 0;
      let wrongPicks = 0;
      for (const idx of selected) {
        if (expectedSet.has(idx)) hits += 1;
        else wrongPicks += 1;
      }
      const net = Math.max(0, hits - wrongPicks);
      return {
        correct: allExact,
        earned: allExact ? points : Math.floor((points * net) / expected.length),
      };
    }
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
    case 'categorize': {
      if (!answer || typeof answer !== 'object' || Array.isArray(answer) || !element.categorizeItems?.length) break;
      const itemsWithKey = element.categorizeItems.filter((it) => Boolean(it.categoryId));
      if (itemsWithKey.length === 0) break;
      const map = answer as Record<string, unknown>;
      const matched = itemsWithKey.filter((it) => map[it.id] === it.categoryId).length;
      return partial(matched, itemsWithKey.length);
    }
    case 'sort_list': {
      if (!Array.isArray(answer) || !element.sortItems?.length) break;
      const keyTokens = getSortListAnswerKey(element);
      const matched = keyTokens.length
        ? keyTokens.filter((expected, index) => String(answer[index] ?? '').trim().toUpperCase() === expected).length
        : element.sortItems.filter((item, index) => answer[index] === item).length;
      return partial(matched, element.sortItems.length);
    }
    case 'hotspot': {
      if (element.hotspotMode !== 'quiz' || !answer || typeof answer !== 'object' || Array.isArray(answer)) break;
      const rec = answer as Record<string, unknown>;
      if (
        typeof rec.xPct !== 'number' ||
        !Number.isFinite(rec.xPct) ||
        typeof rec.yPct !== 'number' ||
        !Number.isFinite(rec.yPct)
      ) {
        break;
      }
      const targets = (element.hotspots ?? []).filter((z) => z.isTarget !== false);
      if (targets.length === 0) break;
      const hit = targets.some((zone) => {
        const radius =
          typeof zone.radiusPct === 'number' && Number.isFinite(zone.radiusPct)
            ? Math.max(3, Math.min(50, zone.radiusPct))
            : 8;
        return Math.hypot(rec.xPct as number - zone.xPct, rec.yPct as number - zone.yPct) <= radius;
      });
      return exact(hit);
    }
  }
  return exact(false);
}

/** Lists such as "1. JA, 2. NEIN" earn partial credit; any other keyed short answer is all or nothing. */
function scoreKeyedShortAnswer(element: ActivityElement, answer: unknown): number {
  const lines = getElementClosedTokenKey(element);
  if (!lines) return evaluateLiveAnswerKey(element, answer).correct ? element.points : 0;
  const { matchedCount, totalCount } = evaluateClosedTokenAnswer(lines, answer);
  return totalCount > 0 ? Math.round((element.points * matchedCount) / totalCount) : 0;
}

/**
 * Points earned on answers that have a key, plus poll participation. Written work, code and uploads earn nothing
 * here: a lecturer scores them.
 */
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
        score += scoreKeyedShortAnswer(element, answer);
        break;
      case 'likert_poll': {
        const hasVote =
          (typeof answer === 'number' && Number.isFinite(answer)) ||
          (Array.isArray(answer) && answer.length > 0 && answer.every((v) => typeof v === 'number' && Number.isFinite(v)));
        if (element.points > 0 && hasVote) score += element.points;
        break;
      }
      default:
        break;
    }
  }
  return score;
}
