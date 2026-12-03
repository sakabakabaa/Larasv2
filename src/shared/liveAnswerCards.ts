import type { ActivityElement, ActivityMeta } from '../types/lms';
import { groupIntoActivities } from './activities';
import { getElementBilingualCopy } from './liveClassHelpers';
import { evaluateLiveAnswerKey, getSortListAnswerKey } from './liveScoring';

export type LiveAnswerValue = string | (string | null)[];
export type LiveAnswerVerdict = 'correct' | 'wrong' | 'manual' | 'unanswered';

export interface LiveAnswerCard {
  id: string;
  number: number;
  title: string;
  prompt: string;
  answer: LiveAnswerValue | null;
  expected: LiveAnswerValue | null;
  verdict: LiveAnswerVerdict;
  possible: number;
  earned: number | null;
}

interface AutoSummary {
  count: number;
  needsAttention: number;
  earned: number;
  possible: number;
}

export interface LiveAnswerActivity {
  id: string;
  title: string;
  cards: LiveAnswerCard[];
  auto: AutoSummary;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function list(values: (string | null)[]): LiveAnswerValue | null {
  return values.some((value) => value !== null) ? values : null;
}

function answerValue(element: ActivityElement, value: unknown): LiveAnswerValue | null {
  switch (element.type) {
    case 'mcq':
      return typeof value === 'number' && Number.isInteger(value) && value >= 0
        ? text(element.options?.[value]) : null;
    case 'gap_fill':
    case 'sort_list':
      return Array.isArray(value) ? list(Array.from(value, text)) : null;
    case 'pair_match': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
      const pairs = value as Record<string, unknown>;
      const leftLabels = element.pairs?.map(({ left }) => left) ?? Object.keys(pairs);
      return list(leftLabels.flatMap((left) => {
        const right = Object.hasOwn(pairs, left) ? text(pairs[left]) : null;
        return right === null ? [] : [`${left} → ${right}`];
      }));
    }
    case 'writing':
    case 'reflection': {
      const parts = Array.isArray(value) ? value : value && typeof value === 'object' ? Object.values(value) : null;
      return parts ? text(parts.map(text).filter(Boolean).join('\n\n')) : text(value);
    }
    default:
      return text(value);
  }
}

function expectedValue(element: ActivityElement): LiveAnswerValue | null {
  switch (element.type) {
    case 'mcq':
      return answerValue(element, element.correctOptionIndex);
    case 'gap_fill':
      return list((element.gapAnswers ?? []).map(text));
    case 'pair_match':
      return list((element.pairs ?? []).map(({ left, right }) => `${left} → ${right}`));
    case 'sort_list': {
      const tokens = getSortListAnswerKey(element);
      return list(tokens.length ? tokens : (element.sortItems ?? []).map(text));
    }
    default:
      return text(element.answerKeyText);
  }
}

function summarizeAuto(cards: LiveAnswerCard[]): AutoSummary {
  const summary = { count: 0, needsAttention: 0, earned: 0, possible: 0 };
  for (const card of cards) {
    if (card.earned === null) continue;
    summary.count += 1;
    if (card.verdict !== 'correct') summary.needsAttention += 1;
    summary.earned += card.earned;
    summary.possible += card.possible;
  }
  return summary;
}

export function buildLiveAnswerCards(
  elements: ActivityElement[],
  activities: ActivityMeta[] | undefined,
  answers: Record<string, unknown>,
) {
  const groups = groupIntoActivities(elements, activities, { legacy: 'per-element' });
  const cardsById = new Map<string, LiveAnswerCard>();
  for (const [index, element] of elements.entries()) {
    if (!['mcq', 'short_answer', 'sort_list', 'pair_match', 'gap_fill', 'writing', 'reflection'].includes(element.type)) continue;
    const expected = expectedValue(element);
    const value = answers[element.id];
    const answer = answerValue(element, value);
    const manual = expected === null || element.type === 'writing' || element.type === 'reflection';
    const evaluation = !manual && answer !== null ? evaluateLiveAnswerKey(element, value) : null;
    const instruction = getElementBilingualCopy(element).german;
    const questionText = element.type === 'gap_fill' ? text(element.gapTemplate)
      : element.type === 'sort_list' && getSortListAnswerKey(element).length
        ? element.sortItems?.map((statement, position) => `${position + 1}. ${statement}`).join('\n') : null;
    cardsById.set(element.id, {
      id: element.id,
      number: index + 1,
      title: element.title?.trim() ?? '',
      prompt: [instruction, questionText].filter(Boolean).join('\n'),
      answer,
      expected,
      verdict: answer === null ? 'unanswered' : !evaluation ? 'manual' : evaluation.correct ? 'correct' : 'wrong',
      possible: Number.isFinite(element.points) ? Math.max(0, element.points) : 0,
      earned: manual ? null : evaluation?.earned ?? 0,
    });
  }

  const manualActivities: LiveAnswerActivity[] = [];
  const autoActivities: LiveAnswerActivity[] = [];
  for (const group of groups) {
    const cards = group.elements.flatMap((element) => cardsById.get(element.id) ?? []);
    if (!cards.length) continue;
    const title = group.title === group.elements[0]?.title && !cardsById.has(group.elements[0].id)
      ? cards[0].title : group.title;
    const activity = { id: group.id, title, cards, auto: summarizeAuto(cards) };
    (cards.some((card) => card.earned === null) ? manualActivities : autoActivities).push(activity);
  }
  const autoSummary = summarizeAuto(autoActivities.flatMap(({ cards }) => cards));
  return {
    showActivityHeadings: groups.length > 1,
    manualActivities,
    autoActivities,
    autoSummary: {
      ...autoSummary,
      percent: autoSummary.possible > 0 ? Math.round(100 * autoSummary.earned / autoSummary.possible) : null,
    },
  };
}
