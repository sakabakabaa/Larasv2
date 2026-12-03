import type {
  ActivityElement,
  ActivityElementType,
  ActivityMeta,
  LiveAnswerOverride,
  LiveAnswerOverrides,
} from '../types/lms';
import { groupIntoActivities } from './activities';
import { getElementBilingualCopy } from './liveClassHelpers';
import { evaluateLiveAnswerKey, getSortListAnswerKey } from './liveScoring';

export type LiveAnswerValue = string | (string | null)[];
export type LiveAnswerVerdict = 'correct' | 'wrong' | 'manual' | 'unanswered';

export interface LiveAnswerCard {
  id: string;
  number: number;
  type: ActivityElementType;
  title: string;
  prompt: string;
  answer: LiveAnswerValue | null;
  expected: LiveAnswerValue | null;
  modelAnswer: string | null;
  rubric: string | null;
  isKeyed: boolean;
  autoVerdict: LiveAnswerVerdict;
  override: LiveAnswerOverride | null;
  verdict: LiveAnswerVerdict;
  possible: number;
  earned: number | null;
}

export interface AutoSummary {
  activityCount: number;
  count: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
  needsAttention: number;
  overrideCount: number;
  earned: number;
  possible: number;
}

export interface LiveAnswerActivity {
  id: string;
  title: string;
  cards: LiveAnswerCard[];
  manualCards: LiveAnswerCard[];
  keyedCards: LiveAnswerCard[];
  attentionKeyedCards: LiveAnswerCard[];
  auto: AutoSummary;
  isFullyKeyed: boolean;
}

export interface LiveAnswerCardsResult {
  showActivityHeadings: boolean;
  activities: LiveAnswerActivity[];
  manualActivities: LiveAnswerActivity[];
  autoActivities: LiveAnswerActivity[];
  allCards: LiveAnswerCard[];
  manualCards: LiveAnswerCard[];
  keyedCards: LiveAnswerCard[];
  attentionKeyedCards: LiveAnswerCard[];
  unmappedAnswers: boolean;
  verdictCounts: {
    correct: number;
    wrong: number;
    needsReview: number;
  };
  autoSummary: AutoSummary & {
    percent: number | null;
    scaledScore100: number | null;
  };
}

const ANSWERABLE_TYPES: ReadonlySet<ActivityElementType> = new Set([
  'mcq',
  'short_answer',
  'sort_list',
  'pair_match',
  'gap_fill',
  'writing',
  'reflection',
]);

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function list(values: (string | null)[]): LiveAnswerValue | null {
  return values.some((value) => value !== null) ? values : null;
}

function normalizeTextForCompare(value: string): string {
  return value.trim().replace(/\s+/g, ' ').replace(/[.!?]+$/g, '').toLowerCase();
}

function parseAlsoAccepted(explanation: string | null): string[] {
  if (!explanation) return [];
  const prefix = 'Also accepted:';
  if (!explanation.startsWith(prefix)) return [];
  return explanation
    .slice(prefix.length)
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
}

function answerValue(element: ActivityElement, value: unknown): LiveAnswerValue | null {
  switch (element.type) {
    case 'mcq': {
      if (typeof value === 'number' && Number.isInteger(value) && value >= 0) {
        return text(element.options?.[value]);
      }
      if (typeof value === 'string' && value.trim()) {
        // Tolerate migrated v1 string option labels or numeric strings
        if (/^\d+$/.test(value.trim())) {
          const idx = Number(value.trim());
          const opt = text(element.options?.[idx]);
          if (opt) return opt;
        }
        return value.trim();
      }
      return null;
    }
    case 'gap_fill':
    case 'sort_list':
      return Array.isArray(value) ? list(Array.from(value, text)) : text(value);
    case 'pair_match': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return text(value);
      const pairs = value as Record<string, unknown>;
      const leftLabels = element.pairs?.map(({ left }) => left) ?? Object.keys(pairs);
      return list(
        leftLabels.flatMap((left) => {
          const right = Object.hasOwn(pairs, left) ? text(pairs[left]) : null;
          return right === null ? [] : [`${left} → ${right}`];
        })
      );
    }
    case 'writing':
    case 'reflection': {
      const parts = Array.isArray(value)
        ? value
        : value && typeof value === 'object'
        ? Object.values(value)
        : null;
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

function isReferenceShortAnswer(element: ActivityElement, expected: LiveAnswerValue | null): boolean {
  if (element.type !== 'short_answer') return false;
  if (expected === null) return false;
  const explanation = text(element.explanation);
  // v1 importer stores reference-mode items with points === 0 and modelAnswer/rubric in answerKeyText/explanation
  return (
    (!Number.isFinite(element.points) || element.points <= 0) &&
    Boolean(explanation) &&
    !explanation!.startsWith('Also accepted:')
  );
}

function evaluateKeyedElement(
  element: ActivityElement,
  value: unknown,
  alsoAccepted: string[]
): { correct: boolean; earned: number } {
  const base = evaluateLiveAnswerKey(element, value);
  if (base.correct) return base;
  const points = Number.isFinite(element.points) && element.points > 0 ? element.points : 0;

  // Tolerate migrated v1 string-based MCQ answers and "Also accepted: ..." alternates
  if (element.type === 'mcq' && typeof value === 'string' && element.options) {
    const expectedText =
      element.correctOptionIndex !== undefined ? element.options[element.correctOptionIndex] : undefined;
    const normVal = normalizeTextForCompare(value);
    const acceptedTexts = [expectedText, ...alsoAccepted].filter((s): s is string => Boolean(s));
    if (acceptedTexts.some((candidate) => normalizeTextForCompare(candidate) === normVal)) {
      return { correct: true, earned: points };
    }
  }
  if (element.type === 'mcq' && typeof value === 'number' && element.options && alsoAccepted.length > 0) {
    const chosen = element.options[value];
    if (
      chosen &&
      alsoAccepted.some((candidate) => normalizeTextForCompare(candidate) === normalizeTextForCompare(chosen))
    ) {
      return { correct: true, earned: points };
    }
  }
  if (element.type === 'short_answer' && typeof value === 'string') {
    const normVal = normalizeTextForCompare(value);
    const expectedText = text(element.answerKeyText);
    const candidates = [expectedText, ...alsoAccepted].filter((s): s is string => Boolean(s));
    if (normVal && candidates.some((candidate) => normalizeTextForCompare(candidate) === normVal)) {
      return { correct: true, earned: points };
    }
  }
  return base;
}

function summarizeAuto(cards: LiveAnswerCard[], activityCount = 0): AutoSummary {
  const summary: AutoSummary = {
    activityCount,
    count: 0,
    correctCount: 0,
    wrongCount: 0,
    unansweredCount: 0,
    needsAttention: 0,
    overrideCount: 0,
    earned: 0,
    possible: 0,
  };
  for (const card of cards) {
    if (!card.isKeyed) continue;
    summary.count += 1;
    if (card.override) summary.overrideCount += 1;
    if (card.verdict === 'correct') {
      summary.correctCount += 1;
    } else if (card.verdict === 'wrong') {
      summary.wrongCount += 1;
      summary.needsAttention += 1;
    } else {
      summary.unansweredCount += 1;
      summary.needsAttention += 1;
    }
    summary.earned += card.earned ?? 0;
    summary.possible += card.possible;
  }
  return summary;
}

function hasAnyMeaningfulAnswerValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.some(hasAnyMeaningfulAnswerValue);
  if (typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).some(hasAnyMeaningfulAnswerValue);
  }
  return false;
}

export function buildLiveAnswerCards(
  elements: ActivityElement[],
  activities: ActivityMeta[] | undefined,
  answers: Record<string, unknown>,
  answerOverrides?: LiveAnswerOverrides | null
): LiveAnswerCardsResult {
  const groups = groupIntoActivities(elements, activities, { legacy: 'per-element' });
  const overrides = answerOverrides ?? {};
  const cardsById = new Map<string, LiveAnswerCard>();

  const answerableElements = elements.filter((el) => ANSWERABLE_TYPES.has(el.type));
  const writingElements = answerableElements.filter(
    (el) => el.type === 'writing' || el.type === 'reflection'
  );
  const rawFreeTextFallback =
    writingElements.length === 1 && typeof answers.text === 'string' && answers.text.trim()
      ? answers.text.trim()
      : null;

  let matchedAnswerCount = 0;

  answerableElements.forEach((element, idx) => {
    const expected = expectedValue(element);
    const explanation = text(element.explanation);
    const alsoAccepted = parseAlsoAccepted(explanation);
    const referenceMode = isReferenceShortAnswer(element, expected);
    const manual =
      expected === null ||
      element.type === 'writing' ||
      element.type === 'reflection' ||
      referenceMode;

    let rawVal = answers[element.id];
    if (
      rawVal === undefined &&
      (element.type === 'writing' || element.type === 'reflection') &&
      rawFreeTextFallback !== null
    ) {
      rawVal = rawFreeTextFallback;
    }

    const answer = answerValue(element, rawVal);
    if (answer !== null) {
      matchedAnswerCount += 1;
    }

    const evaluation = !manual && answer !== null ? evaluateKeyedElement(element, rawVal, alsoAccepted) : null;
    const autoVerdict: LiveAnswerVerdict =
      answer === null
        ? 'unanswered'
        : manual
        ? 'manual'
        : evaluation?.correct
        ? 'correct'
        : 'wrong';

    const rawOverride = !manual ? overrides[element.id] : undefined;
    const override: LiveAnswerOverride | null =
      rawOverride === 'correct' || rawOverride === 'wrong' ? rawOverride : null;
    const verdict: LiveAnswerVerdict = override ?? autoVerdict;

    const possible = Number.isFinite(element.points) ? Math.max(0, element.points) : 0;
    const earned: number | null = manual
      ? null
      : override === 'correct'
      ? possible
      : override === 'wrong'
      ? 0
      : evaluation?.earned ?? 0;

    const bilingual = getElementBilingualCopy(element);
    const instruction = bilingual.german || bilingual.indonesian;
    const questionText =
      element.type === 'gap_fill'
        ? text(element.gapTemplate)
        : element.type === 'sort_list' && getSortListAnswerKey(element).length
        ? element.sortItems?.map((statement, position) => `${position + 1}. ${statement}`).join('\n')
        : null;

    const modelAnswer = manual
      ? text(element.answerKeyText)
      : alsoAccepted.length > 0 && typeof expected === 'string'
      ? `${expected} (${alsoAccepted.join(' / ')})`
      : null;
    const rubric =
      explanation && !explanation.startsWith('Also accepted:')
        ? explanation
        : null;

    const expectedDisplay: LiveAnswerValue | null =
      !manual && typeof expected === 'string' && alsoAccepted.length > 0
        ? [expected, ...alsoAccepted].join(' / ')
        : expected;

    cardsById.set(element.id, {
      id: element.id,
      number: idx + 1,
      type: element.type,
      title: element.title?.trim() ?? '',
      prompt: [instruction, questionText].filter(Boolean).join('\n'),
      answer,
      expected: manual ? null : expectedDisplay,
      modelAnswer: manual ? modelAnswer : null,
      rubric,
      isKeyed: !manual,
      autoVerdict,
      override,
      verdict,
      possible,
      earned,
    });
  });

  const hasRawAnswers = Object.values(answers).some(hasAnyMeaningfulAnswerValue);
  const unmappedAnswers = hasRawAnswers && matchedAnswerCount === 0;

  const builtActivities: LiveAnswerActivity[] = [];
  const manualActivities: LiveAnswerActivity[] = [];
  const autoActivities: LiveAnswerActivity[] = [];

  for (const group of groups) {
    const cards = group.elements.flatMap((element) => cardsById.get(element.id) ?? []);
    if (!cards.length) continue;
    const title =
      group.title === group.elements[0]?.title && !cardsById.has(group.elements[0].id)
        ? cards[0].title
        : group.title;
    const manualCards = cards.filter((card) => !card.isKeyed);
    const keyedCards = cards.filter((card) => card.isKeyed);
    const attentionKeyedCards = keyedCards.filter((card) => card.verdict !== 'correct');
    const isFullyKeyed = manualCards.length === 0 && keyedCards.length > 0;
    const activity: LiveAnswerActivity = {
      id: group.id,
      title,
      cards,
      manualCards,
      keyedCards,
      attentionKeyedCards,
      auto: summarizeAuto(cards, keyedCards.length > 0 ? 1 : 0),
      isFullyKeyed,
    };
    builtActivities.push(activity);
    if (manualCards.length > 0) {
      manualActivities.push(activity);
    } else {
      autoActivities.push(activity);
    }
  }

  const allCards = builtActivities.flatMap((a) => a.cards);
  const manualCards = builtActivities.flatMap((a) => a.manualCards);
  const keyedCards = builtActivities.flatMap((a) => a.keyedCards);
  const attentionKeyedCards = builtActivities.flatMap((a) => a.attentionKeyedCards);
  const keyedActivityCount = builtActivities.filter((a) => a.keyedCards.length > 0).length;
  const rawAutoSummary = summarizeAuto(keyedCards, keyedActivityCount);
  const scaledScore100 =
    rawAutoSummary.possible > 0
      ? Math.max(0, Math.min(100, Math.round((100 * rawAutoSummary.earned) / rawAutoSummary.possible)))
      : null;

  const verdictCounts = {
    correct: keyedCards.filter((card) => card.verdict === 'correct').length,
    wrong: keyedCards.filter((card) => card.verdict === 'wrong').length,
    needsReview:
      manualCards.length + keyedCards.filter((card) => card.verdict === 'unanswered').length,
  };

  return {
    showActivityHeadings: builtActivities.length > 1,
    activities: builtActivities,
    manualActivities,
    autoActivities,
    allCards,
    manualCards,
    keyedCards,
    attentionKeyedCards,
    unmappedAnswers,
    verdictCounts,
    autoSummary: {
      ...rawAutoSummary,
      percent: scaledScore100,
      scaledScore100,
    },
  };
}
