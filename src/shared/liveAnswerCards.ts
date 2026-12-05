import type {
  ActivityElement,
  ActivityElementType,
  ActivityMeta,
  LiveAnswerOverride,
  LiveAnswerOverrides,
  LiveStudentAttempt,
  StudentElementMediaRef,
} from '../types/lms';
import { groupIntoActivities } from './activities';
import { getElementBilingualCopy } from './liveClassHelpers';
import { evaluateLiveAnswerKey, getSortListAnswerKey } from './liveScoring';
import {
  classifyLiveElement,
  evaluateClosedTokenAnswer,
  getElementClosedTokenKey,
  isLiveAnswerableElement,
  parseStudentClosedListAnswer,
  type ClosedTokenLineVerdict,
  type StudentClosedListRow,
} from './liveClosedToken';

export type { ClosedTokenLineVerdict, StudentClosedListRow };
export type LiveAnswerValue = string | (string | null)[];
export type LiveAnswerVerdict = 'correct' | 'wrong' | 'manual' | 'unanswered';
export type LiveManualReason = 'essay' | 'no_key' | 'closed_list_no_key';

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
  /** Non-null only for manual cards: 'essay' (AI-eligible), 'no_key' ("Tanpa kunci"), or 'closed_list_no_key' (student-answer closed list without key). */
  manualReason: LiveManualReason | null;
  /** Per-line verdicts when this card is a keyed closed-token list (e.g., JA/NEIN, richtig/falsch). */
  closedListLines?: ClosedTokenLineVerdict[];
  /** Parsed item/answer pairs when this card is an unkeyed closed-list detected from the student answer. */
  unkeyedClosedListRows?: StudentClosedListRow[];
  autoVerdict: LiveAnswerVerdict;
  override: LiveAnswerOverride | null;
  verdict: LiveAnswerVerdict;
  possible: number;
  earned: number | null;
  /** Structured uploaded media reference for `file_upload` answers. */
  mediaRef?: StudentElementMediaRef | null;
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
  closedListNoKeyCards: LiveAnswerCard[];
  keyedCards: LiveAnswerCard[];
  attentionKeyedCards: LiveAnswerCard[];
  /** True ONLY when answers contain unknown keys that match zero elements in the session. */
  unmappedAnswers: boolean;
  /** True when the attempt contains zero mapped answers to any answerable element (e.g., empty or read_confirm only). */
  noRealAnswers: boolean;
  /** True when noRealAnswers is true and the attempt has at least one read_confirm / non-answerable material acknowledgement. */
  onlyReadConfirmations: boolean;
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

function parseMediaRef(value: unknown): StudentElementMediaRef | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const rec = value as Record<string, unknown>;
  if (typeof rec.mediaId !== 'string' || !rec.mediaId.trim()) return null;
  if (typeof rec.fileName !== 'string' || !rec.fileName.trim()) return null;
  const kind =
    rec.kind === 'image' || rec.kind === 'audio' || rec.kind === 'document'
      ? rec.kind
      : 'document';
  return {
    mediaId: rec.mediaId.trim(),
    courseId: typeof rec.courseId === 'string' ? rec.courseId.trim() : undefined,
    fileName: rec.fileName.trim(),
    mimeType: typeof rec.mimeType === 'string' ? rec.mimeType : 'application/octet-stream',
    sizeBytes: typeof rec.sizeBytes === 'number' && Number.isFinite(rec.sizeBytes) ? rec.sizeBytes : 0,
    kind,
    durationSec: typeof rec.durationSec === 'number' && Number.isFinite(rec.durationSec) ? rec.durationSec : undefined,
  };
}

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
    case 'multi_select': {
      if (!Array.isArray(value)) return null;
      return list(
        value
          .filter((idx): idx is number => typeof idx === 'number' && Number.isInteger(idx) && idx >= 0)
          .map((idx) => text(element.options?.[idx]) ?? `Option ${idx + 1}`)
      );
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
    case 'categorize': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
      const map = value as Record<string, unknown>;
      const catById = new Map((element.categories ?? []).map((c) => [c.id, c.label]));
      const items = element.categorizeItems ?? [];
      return list(
        items.flatMap((item) => {
          const cid = typeof map[item.id] === 'string' ? (map[item.id] as string) : '';
          if (!cid) return [];
          return [`${item.text} → ${catById.get(cid) ?? cid}`];
        })
      );
    }
    case 'hotspot': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
      const rec = value as Record<string, unknown>;
      if (typeof rec.xPct === 'number' && Number.isFinite(rec.xPct) && typeof rec.yPct === 'number' && Number.isFinite(rec.yPct)) {
        return `(${Math.round(rec.xPct)}%, ${Math.round(rec.yPct)}%)`;
      }
      return null;
    }
    case 'likert_poll': {
      const max = element.scaleMax ?? 5;
      const statements = (element.scaleStatements ?? []).filter((s) => s.trim().length > 0);
      if (Array.isArray(value)) {
        return list(
          value.map((v, idx) => {
            if (typeof v !== 'number' || !Number.isFinite(v)) return null;
            return statements[idx] ? `${statements[idx]}: ${v}/${max}` : `${v}/${max}`;
          })
        );
      }
      if (typeof value === 'number' && Number.isFinite(value)) {
        return `${value} / ${max}`;
      }
      return null;
    }
    case 'code_math':
      return text(value);
    case 'file_upload': {
      const media = parseMediaRef(value);
      if (!media) return null;
      const kb = Math.max(1, Math.round(media.sizeBytes / 1024));
      return `${media.fileName} (${kb} KB)`;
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
    case 'multi_select':
      return answerValue(element, element.correctOptionIndices);
    case 'gap_fill':
      return list((element.gapAnswers ?? []).map(text));
    case 'pair_match':
      return list((element.pairs ?? []).map(({ left, right }) => `${left} → ${right}`));
    case 'categorize': {
      const catById = new Map((element.categories ?? []).map((c) => [c.id, c.label]));
      return list(
        (element.categorizeItems ?? []).flatMap((item) =>
          item.categoryId ? [`${item.text} → ${catById.get(item.categoryId) ?? item.categoryId}`] : []
        )
      );
    }
    case 'hotspot': {
      if (element.hotspotMode !== 'quiz') return null;
      const targets = (element.hotspots ?? []).filter((z) => z.isTarget !== false);
      if (targets.length === 0) return null;
      return list(targets.map((z) => `${z.label || 'Target'} (${Math.round(z.xPct)}%, ${Math.round(z.yPct)}%)`));
    }
    case 'sort_list': {
      const tokens = getSortListAnswerKey(element);
      return list(tokens.length ? tokens : (element.sortItems ?? []).map(text));
    }
    default:
      return text(element.answerKeyText);
  }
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

/**
 * Deterministically resolves a student's raw answer for an element, supporting
 * exact element ID lookup plus unambiguous legacy v1 shapes:
 * - single writing/reflection stored at `answers.text`
 * - legacy raw quiz keys `q0`, `q1`, ... mapped to MCQ elements by index
 * - legacy raw worksheet `answers.responses` object mapped by exact id or unambiguous index
 * - single-activity `v1-<actId>-<slot>` suffix match when an activity id changed
 */
function buildDeterministicAnswerLookup(
  elements: ActivityElement[],
  answerableElements: ActivityElement[],
  answers: Record<string, unknown>,
  activityGroupCount: number
): Map<string, unknown> {
  const resolved = new Map<string, unknown>();
  const usedAnswerKeys = new Set<string>();

  // 1. Exact ID match
  for (const el of answerableElements) {
    if (Object.hasOwn(answers, el.id) && answers[el.id] !== undefined) {
      resolved.set(el.id, answers[el.id]);
      usedAnswerKeys.add(el.id);
    }
  }

  // 2. Single writing/reflection stored at `answers.text`
  const writingElements = answerableElements.filter(
    (el) => el.type === 'writing' || el.type === 'reflection'
  );
  if (
    writingElements.length === 1 &&
    !resolved.has(writingElements[0].id) &&
    typeof answers.text === 'string' &&
    answers.text.trim()
  ) {
    resolved.set(writingElements[0].id, answers.text.trim());
    usedAnswerKeys.add('text');
  }

  // 3. Legacy raw v1 quiz keys (`q0`, `q1`, ...) when no MCQ matched directly
  const mcqElements = answerableElements.filter((el) => el.type === 'mcq');
  if (mcqElements.length > 0 && mcqElements.every((el) => !resolved.has(el.id))) {
    mcqElements.forEach((el, idx) => {
      const legacyKey = `q${idx}`;
      if (Object.hasOwn(answers, legacyKey) && answers[legacyKey] !== undefined) {
        resolved.set(el.id, answers[legacyKey]);
        usedAnswerKeys.add(legacyKey);
      }
    });
  }

  // 4. Legacy raw v1 worksheet `answers.responses` map
  const rawResponses = answers.responses;
  if (rawResponses && typeof rawResponses === 'object' && !Array.isArray(rawResponses)) {
    const respObj = rawResponses as Record<string, unknown>;
    for (const el of answerableElements) {
      if (resolved.has(el.id)) continue;
      if (Object.hasOwn(respObj, el.id) && respObj[el.id] !== undefined) {
        resolved.set(el.id, respObj[el.id]);
      }
    }
    const unmatchedEls = answerableElements.filter((el) => !resolved.has(el.id));
    const respKeys = Object.keys(respObj);
    if (
      unmatchedEls.length > 0 &&
      unmatchedEls.length === respKeys.length &&
      respKeys.every((k) => !resolved.has(k))
    ) {
      unmatchedEls.forEach((el, idx) => {
        const val = respObj[respKeys[idx]];
        if (val !== undefined) resolved.set(el.id, val);
      });
    }
  }

  // 5. Single-activity v1 deterministic slot match (`v1-<oldActId>-<slot>` -> `v1-<actId>-<slot>`)
  if (activityGroupCount === 1 && resolved.size === 0) {
    const nonAnswerableIds = new Set(
      elements.filter((el) => !isLiveAnswerableElement(el)).map((el) => el.id)
    );
    const unmatchedKeysBySlot = new Map<string, string[]>();
    for (const key of Object.keys(answers)) {
      if (usedAnswerKeys.has(key) || nonAnswerableIds.has(key)) continue;
      const slotMatch = /^v1-.+-(\d+)$/.exec(key);
      if (!slotMatch) continue;
      const slot = slotMatch[1];
      const bucket = unmatchedKeysBySlot.get(slot) ?? [];
      bucket.push(key);
      unmatchedKeysBySlot.set(slot, bucket);
    }
    for (const el of answerableElements) {
      if (resolved.has(el.id)) continue;
      const slotMatch = /^v1-.+-(\d+)$/.exec(el.id);
      if (!slotMatch) continue;
      const candidates = unmatchedKeysBySlot.get(slotMatch[1]);
      if (candidates && candidates.length === 1) {
        resolved.set(el.id, answers[candidates[0]]);
        usedAnswerKeys.add(candidates[0]);
      }
    }
  }

  return resolved;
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

  const answerableElements = elements.filter(isLiveAnswerableElement);
  const nonAnswerableIds = new Set(
    elements.filter((el) => !isLiveAnswerableElement(el)).map((el) => el.id)
  );
  const resolvedAnswers = buildDeterministicAnswerLookup(
    elements,
    answerableElements,
    answers,
    groups.length
  );

  let matchedAnswerCount = 0;
  let matchedKeyedAnswerCount = 0;

  answerableElements.forEach((element, idx) => {
    const classification = classifyLiveElement(element);
    const isClosedList = classification === 'keyed_closed_list';
    const isKeyed = classification === 'keyed_standard' || isClosedList;
    const manual = !isKeyed;

    const expected = expectedValue(element);
    const explanation = text(element.explanation);
    const alsoAccepted = parseAlsoAccepted(explanation);

    const rawVal = resolvedAnswers.get(element.id);
    const answer = answerValue(element, rawVal);
    if (answer !== null) {
      matchedAnswerCount += 1;
      if (isKeyed) matchedKeyedAnswerCount += 1;
    }

    const unkeyedClosedListRows =
      manual && answer !== null ? parseStudentClosedListAnswer(rawVal) ?? undefined : undefined;

    const manualReason: LiveManualReason | null = !manual
      ? null
      : unkeyedClosedListRows
      ? 'closed_list_no_key'
      : classification === 'manual_essay'
      ? 'essay'
      : 'no_key';

    let autoVerdict: LiveAnswerVerdict;
    let possible: number;
    let autoEarned = 0;
    let closedListLines: ClosedTokenLineVerdict[] | undefined;
    let expectedDisplay: LiveAnswerValue | null = null;

    if (isClosedList) {
      const closedExpected = getElementClosedTokenKey(element) ?? [];
      const storedPoints = Number.isFinite(element.points) && element.points > 0 ? element.points : 0;
      // Confirmed rule: score 1 point per line when stored points is 0.
      possible = storedPoints > 0 ? storedPoints : closedExpected.length;

      if (answer === null) {
        autoVerdict = 'unanswered';
        autoEarned = 0;
        closedListLines = closedExpected.map((line) => ({
          index: line.index,
          label: line.label,
          expected: line.expected,
          student: null,
          correct: false,
        }));
      } else {
        const evalClosed = evaluateClosedTokenAnswer(closedExpected, rawVal);
        closedListLines = evalClosed.lines;
        autoVerdict = evalClosed.allCorrect ? 'correct' : 'wrong';
        autoEarned =
          storedPoints > 0 && evalClosed.totalCount > 0
            ? Math.round((storedPoints * evalClosed.matchedCount) / evalClosed.totalCount)
            : evalClosed.matchedCount;
      }

      expectedDisplay =
        closedExpected.length === 1
          ? closedExpected[0].expected
          : closedExpected.map((line) =>
              line.label ? `${line.label} / ${line.expected}` : line.expected
            );
    } else {
      const evaluation =
        !manual && answer !== null ? evaluateKeyedElement(element, rawVal, alsoAccepted) : null;
      autoVerdict =
        answer === null
          ? 'unanswered'
          : manual
          ? 'manual'
          : evaluation?.correct
          ? 'correct'
          : 'wrong';
      possible = Number.isFinite(element.points) ? Math.max(0, element.points) : 0;
      autoEarned = evaluation?.earned ?? 0;
      expectedDisplay =
        !manual && typeof expected === 'string' && alsoAccepted.length > 0
          ? [expected, ...alsoAccepted].join(' / ')
          : expected;
    }

    const rawOverride = !manual ? overrides[element.id] : undefined;
    const override: LiveAnswerOverride | null =
      rawOverride === 'correct' || rawOverride === 'wrong' ? rawOverride : null;
    const verdict: LiveAnswerVerdict = override ?? autoVerdict;

    const earned: number | null = manual
      ? null
      : override === 'correct'
      ? possible
      : override === 'wrong'
      ? 0
      : autoEarned;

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

    const mediaRef = element.type === 'file_upload' ? parseMediaRef(rawVal) : null;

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
      isKeyed,
      manualReason,
      ...(closedListLines ? { closedListLines } : {}),
      ...(unkeyedClosedListRows ? { unkeyedClosedListRows } : {}),
      autoVerdict,
      override,
      verdict,
      possible,
      earned,
      ...(mediaRef ? { mediaRef } : {}),
    });
  });

  // Distinguish:
  // - `unmappedAnswers`: answers contain unknown keys that match zero session elements (neither answerable nor read_confirm/content).
  // - `onlyReadConfirmations`: answers only match read_confirm / non-answerable material keys (e.g. `{ "v1-<id>-900": true }`).
  // - `noRealAnswers`: attempt has zero mapped answers to any answerable element (empty or read_confirm only).
  let matchedNonAnswerableCount = 0;
  let hasUnknownRawAnswers = false;
  for (const [key, value] of Object.entries(answers)) {
    if (!hasAnyMeaningfulAnswerValue(value)) continue;
    if (nonAnswerableIds.has(key)) {
      matchedNonAnswerableCount += 1;
    } else {
      hasUnknownRawAnswers = true;
    }
  }
  const unmappedAnswers = hasUnknownRawAnswers && matchedAnswerCount === 0;
  const noRealAnswers = !unmappedAnswers && matchedAnswerCount === 0;
  const onlyReadConfirmations = noRealAnswers && matchedNonAnswerableCount > 0;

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
  const closedListNoKeyCards = manualCards.filter(
    (card) => card.manualReason === 'closed_list_no_key'
  );
  const keyedCards = builtActivities.flatMap((a) => a.keyedCards);
  const attentionKeyedCards = builtActivities.flatMap((a) => a.attentionKeyedCards);
  const keyedActivityCount = builtActivities.filter((a) => a.keyedCards.length > 0).length;
  const rawAutoSummary = summarizeAuto(keyedCards, keyedActivityCount);

  // Never suggest or prefill 0 when answers are unmappable, empty/read-confirm-only, or when no keyed answer was mapped/overridden.
  const canDeriveAutoScore =
    !unmappedAnswers &&
    !noRealAnswers &&
    rawAutoSummary.possible > 0 &&
    (matchedKeyedAnswerCount > 0 || rawAutoSummary.overrideCount > 0);
  const scaledScore100 = canDeriveAutoScore
    ? Math.max(0, Math.min(100, Math.round((100 * rawAutoSummary.earned) / rawAutoSummary.possible)))
    : null;

  const activeManualNeedsReview = manualCards.filter(
    (card) => card.manualReason !== 'closed_list_no_key'
  ).length;

  const verdictCounts =
    unmappedAnswers || noRealAnswers
      ? { correct: 0, wrong: 0, needsReview: 0 }
      : {
          correct: keyedCards.filter((card) => card.verdict === 'correct').length,
          wrong: keyedCards.filter((card) => card.verdict === 'wrong').length,
          needsReview:
            activeManualNeedsReview +
            keyedCards.filter((card) => card.verdict === 'unanswered').length,
        };

  return {
    showActivityHeadings: builtActivities.length > 1,
    activities: builtActivities,
    manualActivities,
    autoActivities,
    allCards,
    manualCards,
    closedListNoKeyCards,
    keyedCards,
    attentionKeyedCards,
    unmappedAnswers,
    noRealAnswers,
    onlyReadConfirmations,
    verdictCounts,
    autoSummary: {
      ...rawAutoSummary,
      percent: scaledScore100,
      scaledScore100,
    },
  };
}

/**
 * Lightweight classifier for the participant rail and summary badges to detect
 * submitted attempts that have zero real answers (e.g., read_confirm only).
 */
export function classifyLiveAttemptAnswersPresence(
  attempt: Pick<LiveStudentAttempt, 'submittedAt' | 'answers'> | undefined | null,
  elements: ActivityElement[],
  activities?: ActivityMeta[]
): { noRealAnswers: boolean; onlyReadConfirmations: boolean; unmappedAnswers: boolean } {
  if (!attempt?.submittedAt) {
    return { noRealAnswers: false, onlyReadConfirmations: false, unmappedAnswers: false };
  }
  const answers = attempt.answers ?? {};
  const answerableElements = elements.filter(isLiveAnswerableElement);
  const nonAnswerableIds = new Set(
    elements.filter((el) => !isLiveAnswerableElement(el)).map((el) => el.id)
  );
  const groups = groupIntoActivities(elements, activities, { legacy: 'per-element' });
  const resolved = buildDeterministicAnswerLookup(
    elements,
    answerableElements,
    answers,
    groups.length
  );

  let matchedAnswerCount = 0;
  for (const el of answerableElements) {
    if (answerValue(el, resolved.get(el.id)) !== null) {
      matchedAnswerCount += 1;
    }
  }

  let matchedNonAnswerableCount = 0;
  let hasUnknownRawAnswers = false;
  for (const [key, value] of Object.entries(answers)) {
    if (!hasAnyMeaningfulAnswerValue(value)) continue;
    if (nonAnswerableIds.has(key)) {
      matchedNonAnswerableCount += 1;
    } else {
      hasUnknownRawAnswers = true;
    }
  }

  const unmappedAnswers = hasUnknownRawAnswers && matchedAnswerCount === 0;
  const noRealAnswers = !unmappedAnswers && matchedAnswerCount === 0;
  const onlyReadConfirmations = noRealAnswers && matchedNonAnswerableCount > 0;
  return { noRealAnswers, onlyReadConfirmations, unmappedAnswers };
}
