import type { ActivityElement, ActivityMeta, Assignment } from '../types/lms';
import { isElementAnswered, isElementRequired } from '../utils/answerCompleteness';
import { groupIntoActivities } from './activities';
import { isAutoGradableElement, scoreAutoGradableElement } from './liveScoring';

export const MAX_SINGLE_ELEMENT_ANSWER_CHARS = 20_000;
export const MAX_TOTAL_ELEMENT_ANSWERS_BYTES = 120_000;

export interface RequiredQuestionEntry {
  element: ActivityElement;
  /** 0-based index inside assignment.elements */
  blockIndex: number;
  /** 1-based ordinal among required/answerable questions */
  questionNumber: number;
}

export function isInteractiveAssignment(
  assignment?: Pick<Assignment, 'elements'> | null
): boolean {
  return Boolean(Array.isArray(assignment?.elements) && assignment.elements.length > 0);
}

/**
 * Strip answer keys, explanations, and aligned pairs from an activity element before
 * returning it to students prior to grade release.
 */
export function sanitizeActivityElementForStudent(element: ActivityElement): ActivityElement {
  const {
    correctOptionIndex: _correctOptionIndex,
    answerKeyText: _answerKeyText,
    gapAnswers: _gapAnswers,
    explanation: _explanation,
    ...rest
  } = element;

  if (rest.type === 'pair_match' && Array.isArray(rest.pairs) && rest.pairs.length > 0) {
    const originalRights = rest.pairs.map((p) => p.right);
    const sortedRights = [...originalRights].sort((a, b) => a.localeCompare(b));
    const decoupledRights =
      sortedRights.length > 1 && sortedRights.every((r, idx) => r === originalRights[idx])
        ? [...sortedRights.slice(1), sortedRights[0]]
        : sortedRights;
    return {
      ...rest,
      pairs: rest.pairs.map((p, idx) => ({ left: p.left, right: decoupledRights[idx] })),
    };
  }

  return rest;
}

export function getRequiredInteractiveElements(
  elements: ActivityElement[] | undefined | null
): RequiredQuestionEntry[] {
  if (!Array.isArray(elements)) return [];
  const result: RequiredQuestionEntry[] = [];
  let questionNumber = 0;
  elements.forEach((element, blockIndex) => {
    if (isElementRequired(element)) {
      questionNumber += 1;
      result.push({ element, blockIndex, questionNumber });
    }
  });
  return result;
}

export interface InteractiveProgressSummary {
  answered: number;
  total: number;
  missing: Array<{ elementId: string; questionNumber: number; title: string }>;
}

export function countInteractiveProgress(
  elements: ActivityElement[] | undefined | null,
  answers: Record<string, unknown>
): InteractiveProgressSummary {
  const required = getRequiredInteractiveElements(elements);
  let answered = 0;
  const missing: Array<{ elementId: string; questionNumber: number; title: string }> = [];

  for (const entry of required) {
    if (isElementAnswered(entry.element, answers[entry.element.id])) {
      answered += 1;
    } else {
      missing.push({
        elementId: entry.element.id,
        questionNumber: entry.questionNumber,
        title: entry.element.title,
      });
    }
  }

  return {
    answered,
    total: required.length,
    missing,
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function measureValueChars(value: unknown): number {
  if (typeof value === 'string') return value.length;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).length;
  if (Array.isArray(value)) {
    return value.reduce((sum, item) => sum + measureValueChars(item), 0);
  }
  if (isPlainRecord(value)) {
    return Object.entries(value).reduce(
      (sum, [k, v]) => sum + k.length + measureValueChars(v),
      0
    );
  }
  return 0;
}

export type ElementAnswersValidationResult =
  | {
      ok: true;
      answers: Record<string, unknown>;
    }
  | {
      ok: false;
      error: string;
      code:
        | 'invalid_object'
        | 'payload_too_large'
        | 'unknown_element'
        | 'invalid_answer_type'
        | 'answer_too_long'
        | 'required_missing';
      elementId?: string;
      questionNumber?: number;
    };

/**
 * Validate `elementAnswers` on both draft save (`requireAllRequired: false`) and
 * final submit (`requireAllRequired: true`).
 */
export function validateElementAnswersPayload(
  elements: ActivityElement[],
  rawAnswers: unknown,
  options: { requireAllRequired: boolean }
): ElementAnswersValidationResult {
  if (!isPlainRecord(rawAnswers)) {
    return {
      ok: false,
      code: 'invalid_object',
      error: 'elementAnswers must be a plain JSON object.',
    };
  }

  let serializedBytes = 0;
  try {
    serializedBytes = new TextEncoder().encode(JSON.stringify(rawAnswers)).byteLength;
  } catch {
    return {
      ok: false,
      code: 'invalid_object',
      error: 'elementAnswers could not be serialized.',
    };
  }
  if (serializedBytes > MAX_TOTAL_ELEMENT_ANSWERS_BYTES) {
    return {
      ok: false,
      code: 'payload_too_large',
      error: `elementAnswers exceeds the maximum allowed size (${MAX_TOTAL_ELEMENT_ANSWERS_BYTES} bytes).`,
    };
  }

  const elementById = new Map<string, ActivityElement>();
  for (const el of elements) {
    elementById.set(el.id, el);
  }

  const clean: Record<string, unknown> = {};

  for (const [key, val] of Object.entries(rawAnswers)) {
    const element = elementById.get(key);
    if (!element) {
      return {
        ok: false,
        code: 'unknown_element',
        elementId: key,
        error: `Unknown element id "${key}" in elementAnswers.`,
      };
    }

    if (val === undefined || val === null) {
      continue;
    }

    if (measureValueChars(val) > MAX_SINGLE_ELEMENT_ANSWER_CHARS) {
      return {
        ok: false,
        code: 'answer_too_long',
        elementId: key,
        error: `Answer for element "${element.title || key}" exceeds maximum length (${MAX_SINGLE_ELEMENT_ANSWER_CHARS} characters).`,
      };
    }

    if (!isElementRequired(element)) {
      return {
        ok: false,
        code: 'invalid_answer_type',
        elementId: key,
        error: `Element "${key}" (${element.type}) does not accept a student answer.`,
      };
    }

    switch (element.type) {
      case 'mcq': {
        const optionCount = element.options?.length ?? 0;
        if (
          typeof val !== 'number' ||
          !Number.isInteger(val) ||
          val < 0 ||
          (optionCount > 0 && val >= optionCount)
        ) {
          return {
            ok: false,
            code: 'invalid_answer_type',
            elementId: key,
            error: `Answer for multiple-choice element "${key}" must be a valid option index.`,
          };
        }
        clean[key] = val;
        break;
      }

      case 'short_answer':
      case 'writing':
      case 'reflection':
      case 'passage': {
        if (typeof val !== 'string') {
          return {
            ok: false,
            code: 'invalid_answer_type',
            elementId: key,
            error: `Answer for text element "${key}" must be a string.`,
          };
        }
        clean[key] = val;
        break;
      }

      case 'gap_fill': {
        const expectedBlanks =
          element.gapAnswers?.length ??
          Math.max(0, (element.gapTemplate ?? '').split('___').length - 1);
        const maxLen = Math.max(expectedBlanks, 100);
        if (
          !Array.isArray(val) ||
          val.length > maxLen ||
          !val.every((entry) => typeof entry === 'string')
        ) {
          return {
            ok: false,
            code: 'invalid_answer_type',
            elementId: key,
            error: `Answer for gap-fill element "${key}" must be an array of strings.`,
          };
        }
        clean[key] = val;
        break;
      }

      case 'pair_match': {
        if (!isPlainRecord(val)) {
          return {
            ok: false,
            code: 'invalid_answer_type',
            elementId: key,
            error: `Answer for pairing element "${key}" must be an object mapping left items to right items.`,
          };
        }
        const pairs = element.pairs ?? [];
        const validLefts = new Set(pairs.map((p) => p.left));
        const validRights = new Set(pairs.map((p) => p.right));
        const normalizedMap: Record<string, string> = {};
        for (const [leftKey, rightVal] of Object.entries(val)) {
          if (typeof rightVal !== 'string') {
            return {
              ok: false,
              code: 'invalid_answer_type',
              elementId: key,
              error: `Pairing answer for element "${key}" must map strings to strings.`,
            };
          }
          if (pairs.length > 0 && !validLefts.has(leftKey)) {
            return {
              ok: false,
              code: 'invalid_answer_type',
              elementId: key,
              error: `Pairing answer for element "${key}" contains an unknown left item.`,
            };
          }
          if (rightVal !== '' && pairs.length > 0 && !validRights.has(rightVal)) {
            return {
              ok: false,
              code: 'invalid_answer_type',
              elementId: key,
              error: `Pairing answer for element "${key}" contains an unknown right item.`,
            };
          }
          if (rightVal !== '') {
            normalizedMap[leftKey] = rightVal;
          }
        }
        clean[key] = normalizedMap;
        break;
      }

      case 'sort_list': {
        const sortItems = element.sortItems ?? [];
        const maxLen = Math.max(sortItems.length, 100);
        if (
          !Array.isArray(val) ||
          val.length > maxLen ||
          !val.every((entry) => typeof entry === 'string')
        ) {
          return {
            ok: false,
            code: 'invalid_answer_type',
            elementId: key,
            error: `Answer for sorting element "${key}" must be an array of strings.`,
          };
        }
        const validChoices = new Set(['', 'JA', 'NEIN', ...sortItems]);
        if (sortItems.length > 0 && !val.every((entry) => validChoices.has(entry))) {
          return {
            ok: false,
            code: 'invalid_answer_type',
            elementId: key,
            error: `Answer for sorting element "${key}" contains an invalid choice.`,
          };
        }
        clean[key] = val;
        break;
      }

      case 'read_confirm': {
        if (typeof val !== 'boolean') {
          return {
            ok: false,
            code: 'invalid_answer_type',
            elementId: key,
            error: `Answer for read-confirmation element "${key}" must be a boolean.`,
          };
        }
        clean[key] = val;
        break;
      }

      default:
        return {
          ok: false,
          code: 'invalid_answer_type',
          elementId: key,
          error: `Unsupported element type for "${key}".`,
        };
    }
  }

  if (options.requireAllRequired) {
    const requiredEntries = getRequiredInteractiveElements(elements);
    for (const entry of requiredEntries) {
      if (!isElementAnswered(entry.element, clean[entry.element.id])) {
        return {
          ok: false,
          code: 'required_missing',
          elementId: entry.element.id,
          questionNumber: entry.questionNumber,
          error: `Question ${entry.questionNumber} is not answered.`,
        };
      }
    }
  }

  return { ok: true, answers: clean };
}

export interface ElementScoreBreakdown {
  earned: number | null;
  max: number;
  autoGradable: boolean;
  isCorrect: boolean | null;
  needsLecturerGrading: boolean;
}

export interface InteractiveScoringSummary {
  /** Sum of auto-graded element points (raw element scale). */
  autoScore: number;
  /** Maximum points across auto-gradable elements. */
  autoMaxPoints: number;
  /** Maximum points across open-ended elements (short_answer, writing, reflection, passage). */
  openEndedMaxPoints: number;
  /** Total element points across all elements with points > 0. */
  totalElementPoints: number;
  /** Scaled score in assignment.points scale (only meaningful when isPurelyAutoGradable). */
  scaledFinalScore: number | null;
  hasAutoGradable: boolean;
  hasOpenEnded: boolean;
  /** True when there is at least one gradable element and none are open-ended. */
  isPurelyAutoGradable: boolean;
  perElement: Record<string, ElementScoreBreakdown>;
}

/**
 * Score an interactive assignment submission.
 * Objective elements (`mcq`, `gap_fill`, `pair_match`, `sort_list`) are auto-scored
 * using the exact live-class objective scorer. Open-ended elements (`short_answer`,
 * `writing`, `reflection`, `passage`) remain ungraded (`earned: null`) for lecturer grading.
 */
export function scoreInteractiveAssignment(
  elements: ActivityElement[],
  answers: Record<string, unknown>,
  assignmentMaxPoints?: number
): InteractiveScoringSummary {
  let autoScore = 0;
  let autoMaxPoints = 0;
  let openEndedMaxPoints = 0;
  let hasAutoGradable = false;
  let hasOpenEnded = false;
  const perElement: Record<string, ElementScoreBreakdown> = {};

  for (const element of elements) {
    const max = Number.isFinite(element.points) && element.points > 0 ? element.points : 0;
    if (isAutoGradableElement(element)) {
      if (max > 0) hasAutoGradable = true;
      autoMaxPoints += max;
      const earned = max > 0 ? scoreAutoGradableElement(element, answers[element.id]) : 0;
      autoScore += earned;
      perElement[element.id] = {
        earned: max > 0 ? earned : 0,
        max,
        autoGradable: true,
        isCorrect: max > 0 ? earned === max : null,
        needsLecturerGrading: false,
      };
    } else if (
      element.type === 'short_answer' ||
      element.type === 'writing' ||
      element.type === 'reflection' ||
      (element.type === 'passage' && isElementRequired(element))
    ) {
      if (max > 0 || isElementRequired(element)) {
        hasOpenEnded = true;
      }
      openEndedMaxPoints += max;
      perElement[element.id] = {
        earned: null,
        max,
        autoGradable: false,
        isCorrect: null,
        needsLecturerGrading: true,
      };
    } else {
      perElement[element.id] = {
        earned: null,
        max,
        autoGradable: false,
        isCorrect: null,
        needsLecturerGrading: false,
      };
    }
  }

  const totalElementPoints = autoMaxPoints + openEndedMaxPoints;
  const isPurelyAutoGradable = hasAutoGradable && !hasOpenEnded && autoMaxPoints > 0;

  let scaledFinalScore: number | null = null;
  if (isPurelyAutoGradable) {
    const cap =
      typeof assignmentMaxPoints === 'number' && assignmentMaxPoints > 0
        ? assignmentMaxPoints
        : totalElementPoints;
    if (totalElementPoints > 0 && cap !== totalElementPoints) {
      scaledFinalScore = Math.max(0, Math.min(cap, Math.round((autoScore / totalElementPoints) * cap)));
    } else {
      scaledFinalScore = Math.max(0, Math.min(cap, autoScore));
    }
  }

  return {
    autoScore,
    autoMaxPoints,
    openEndedMaxPoints,
    totalElementPoints,
    scaledFinalScore,
    hasAutoGradable,
    hasOpenEnded,
    isPurelyAutoGradable,
    perElement,
  };
}

/** Format a single element answer into readable plain text (used for AI grading & previews). */
export function formatElementAnswerText(element: ActivityElement, answer: unknown): string {
  if (answer === undefined || answer === null || answer === '') return '';
  switch (element.type) {
    case 'mcq':
      if (typeof answer === 'number') {
        const opt = element.options?.[answer];
        const letter = String.fromCharCode(65 + answer);
        return opt ? `${letter}. ${opt}` : letter;
      }
      return '';
    case 'gap_fill':
      return Array.isArray(answer)
        ? answer.map((v, i) => `[${i + 1}] ${String(v ?? '').trim()}`).join(' | ')
        : '';
    case 'pair_match':
      if (isPlainRecord(answer)) {
        return Object.entries(answer)
          .map(([left, right]) => `${left} -> ${String(right ?? '')}`)
          .join('; ');
      }
      return '';
    case 'sort_list':
      return Array.isArray(answer)
        ? answer
            .map((v, i) => {
              const item = element.sortItems?.[i];
              return item ? `${i + 1}. ${item}: ${String(v ?? '')}` : `${i + 1}. ${String(v ?? '')}`;
            })
            .join('; ')
        : '';
    case 'read_confirm':
      return answer === true ? 'Confirmed' : '';
    default:
      return typeof answer === 'string' ? answer.trim() : String(answer);
  }
}

/** Build a readable plain-text summary across all answerable elements (for AI draft / content hashing / export). */
export function buildInteractiveSubmissionPlainText(
  elements: ActivityElement[] | undefined | null,
  answers: Record<string, unknown> | undefined | null,
  activities?: ActivityMeta[] | null
): string {
  if (!Array.isArray(elements) || !answers) return '';
  const required = getRequiredInteractiveElements(elements);

  if (Array.isArray(activities) && activities.length > 0) {
    const questionNumberById = new Map<string, number>();
    for (const entry of required) {
      questionNumberById.set(entry.element.id, entry.questionNumber);
    }
    const grouped = groupIntoActivities(elements, activities, { legacy: 'single' });
    const partBlocks: string[] = [];
    for (const group of grouped) {
      const entries: string[] = [];
      for (const el of group.elements) {
        const questionNumber = questionNumberById.get(el.id);
        if (questionNumber === undefined) continue;
        const formatted = formatElementAnswerText(el, answers[el.id]);
        if (!formatted) continue;
        entries.push(`Q${questionNumber}. ${el.title || el.type}\n${formatted}`);
      }
      if (entries.length === 0) continue;
      const heading = group.title || `Part ${group.index + 1}`;
      partBlocks.push(`=== ${heading} ===\n\n${entries.join('\n\n')}`);
    }
    return partBlocks.join('\n\n');
  }

  const sections: string[] = [];
  for (const { element, questionNumber } of required) {
    const formatted = formatElementAnswerText(element, answers[element.id]);
    if (!formatted) continue;
    sections.push(`Q${questionNumber}. ${element.title || element.type}\n${formatted}`);
  }
  return sections.join('\n\n');
}
