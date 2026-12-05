import type { ActivityElement, ActivityElementType } from '../types/lms';
import { getSortListAnswerKey } from './liveScoring';

export interface ClosedTokenExpectedLine {
  index: number;
  lineNumber: number | null;
  label: string | null;
  expected: string;
  normalized: string;
}

export interface ClosedTokenLineVerdict {
  index: number;
  label: string | null;
  expected: string;
  student: string | null;
  correct: boolean;
}

export interface ClosedTokenEvaluation {
  lines: ClosedTokenLineVerdict[];
  matchedCount: number;
  totalCount: number;
  allCorrect: boolean;
}

export interface StudentClosedListRow {
  index: number;
  item: string;
  answer: string;
}

export type LiveElementClassification =
  | 'non_answerable'
  | 'keyed_standard'
  | 'keyed_closed_list'
  | 'manual_no_key'
  | 'manual_essay';

const ANSWERABLE_TYPES: ReadonlySet<ActivityElementType> = new Set([
  'mcq',
  'multi_select',
  'short_answer',
  'sort_list',
  'pair_match',
  'categorize',
  'gap_fill',
  'writing',
  'reflection',
  'hotspot',
  'likert_poll',
  'code_math',
  'file_upload',
]);

export function isLiveAnswerableElement(element: ActivityElement): boolean {
  if (!ANSWERABLE_TYPES.has(element.type)) return false;
  if (element.type === 'hotspot') return element.hotspotMode === 'quiz';
  if (element.type === 'code_math') {
    return Boolean(element.allowStudentResponse || (Number.isFinite(element.points) && element.points > 0));
  }
  return true;
}

/**
 * Known closed-vocabulary tokens across German, Indonesian, and English exercises.
 */
const KNOWN_CLOSED_TOKENS: ReadonlySet<string> = new Set([
  // German binary / true-false
  'ja',
  'nein',
  'richtig',
  'falsch',
  'wahr',
  'stimmt',
  'stimmt nicht',
  'positiv',
  'negativ',
  'formell',
  'informell',
  // English binary / true-false
  'yes',
  'no',
  'true',
  'false',
  'correct',
  'incorrect',
  'right',
  'wrong',
  'formal',
  'informal',
  'positive',
  'negative',
  // Indonesian binary / true-false
  'ya',
  'tidak',
  'benar',
  'salah',
  'betul',
  'tepat',
  'kurang tepat',
  // German articles & grammar labels
  'der',
  'die',
  'das',
  'den',
  'dem',
  'des',
  'ein',
  'eine',
  'einen',
  'einem',
  'einer',
  'kein',
  'keine',
  'keinen',
  'keinem',
  'keiner',
  'nominativ',
  'akkusativ',
  'dativ',
  'genitiv',
  'singular',
  'plural',
  'maskulin',
  'feminin',
  'neutrum',
]);

const SINGLE_OPTION_LETTER_RE = /^[a-h]$/i;
const SMALL_NUMBER_RE = /^\d{1,2}$/;

const SHORT_ANSWER_PROMPT_CUE_RE =
  /\b(short answer|briefly|in one word|one word|1 word|one sentence|1 sentence|1 kalimat|satu kata|jawaban singkat|singkat saja|kurz|kurze antwort|ein wort|ein satz|stichwort|stichpunkte|max\.?\s*[1-4]\s*(?:words?|wörter|kata))\b/i;

function nonEmptyText(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

export function normalizeClosedToken(raw: string): string {
  return raw
    .trim()
    .replace(/^[\s([{"'«„–—•-]+/, '')
    .replace(/[\s)\]}"'»“.,!?;:]+$/, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function isKnownClosedToken(normalized: string): boolean {
  if (!normalized) return false;
  if (KNOWN_CLOSED_TOKENS.has(normalized)) return true;
  if (SINGLE_OPTION_LETTER_RE.test(normalized)) return true;
  return false;
}

function tokenWordCount(normalized: string): number {
  if (!normalized) return 0;
  return normalized.split(/\s+/).filter(Boolean).length;
}

interface ParsedLine {
  lineNumber: number | null;
  label: string | null;
  displayToken: string;
  normalized: string;
}

/**
 * Parse a single line such as:
 * - "1. der Kugelschreiber / NEIN"
 * - "2) das Parfüm: JA"
 * - "3. NEIN"
 * - "JA"
 * - "der Kugelschreiber - NEIN"
 */
function parseClosedLine(rawLine: string): ParsedLine | null {
  let text = rawLine.trim();
  if (!text) return null;

  let lineNumber: number | null = null;
  const numPrefix = /^(?:\(?(\d{1,3})\s*[.):-]\s*|#(\d{1,3})\s+)/.exec(text);
  if (numPrefix) {
    lineNumber = Number(numPrefix[1] ?? numPrefix[2]);
    text = text.slice(numPrefix[0].length).trim();
  } else {
    // Strip bullet prefixes like "- " or "• "
    text = text.replace(/^[-•*]\s+/, '').trim();
  }
  if (!text) return null;

  let label: string | null = null;
  let candidate = text;

  // Check for label + separator + token (preferring the rightmost separator).
  // Supports " / ", " | ", " : ", ": ", " — ", " – ", " - ", " → ", " -> ", " = "
  const sepPatterns = [
    /\s+\/\s+/,
    /\s+\|\s+/,
    /\s*→\s*/,
    /\s*->\s*/,
    /\s*=\s*/,
    /\s*:\s+/,
    /\s+[—–-]\s+/,
  ];

  let splitIdx = -1;
  let splitLen = 0;
  for (const re of sepPatterns) {
    const globalRe = new RegExp(re.source, 'g');
    let match: RegExpExecArray | null;
    let lastMatch: RegExpExecArray | null = null;
    while ((match = globalRe.exec(text)) !== null) {
      lastMatch = match;
    }
    if (lastMatch && lastMatch.index > splitIdx) {
      splitIdx = lastMatch.index;
      splitLen = lastMatch[0].length;
    }
  }

  // Also tolerate compact slash like "der Kugelschreiber/NEIN" when right side is a known closed token
  if (splitIdx < 0 && text.includes('/')) {
    const slashIdx = text.lastIndexOf('/');
    const rightSide = text.slice(slashIdx + 1).trim();
    const leftSide = text.slice(0, slashIdx).trim();
    if (leftSide && isKnownClosedToken(normalizeClosedToken(rightSide))) {
      splitIdx = slashIdx;
      splitLen = 1;
    }
  }

  if (splitIdx > 0) {
    const left = text.slice(0, splitIdx).trim();
    const right = text.slice(splitIdx + splitLen).trim();
    if (left && right) {
      label = left;
      candidate = right;
    }
  }

  const normalized = normalizeClosedToken(candidate);
  if (!normalized) return null;

  const displayToken = candidate
    .trim()
    .replace(/^[\s([{"']+/, '')
    .replace(/[\s)\]}"'.,;!?]+$/, '')
    .trim();

  return {
    lineNumber,
    label,
    displayToken: displayToken || normalized,
    normalized,
  };
}

/**
 * Splits a raw key or answer string into logical entries, handling both newline-separated
 * lists and single-line comma/semicolon/slash/numbered lists.
 */
function splitRawEntries(raw: string, expectedLineCount?: number): string[] {
  const newlineParts = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (newlineParts.length > 1) {
    return newlineParts;
  }
  const single = newlineParts[0];
  if (!single) return [];

  // Numbered inline list: "1. JA 2. NEIN 3. JA" or "1) JA, 2) NEIN"
  if (/\b1[.)]\s*/.test(single) && /\b2[.)]\s*/.test(single)) {
    const numbered = single
      .split(/(?=(?:^|[\s,;]+)\d{1,2}[.)]\s*)/)
      .map((part) => part.replace(/^[\s,;]+|[\s,;]+$/g, '').trim())
      .filter(Boolean);
    if (numbered.length >= 2) return numbered;
  }

  // Comma or semicolon separated list: "JA, NEIN, JA" or "richtig; falsch"
  if (/[,;]/.test(single)) {
    const parts = single
      .split(/\s*[,;]\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length >= 2) {
      const parsed = parts.map(parseClosedLine);
      if (parsed.every((p) => p !== null && tokenWordCount(p.normalized) <= 2)) {
        return parts;
      }
    }
  }

  // Slash-separated standalone tokens: "JA / NEIN / JA" (only when ALL parts are standalone known tokens)
  if (single.includes('/')) {
    const parts = single
      .split(/\s*\/\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (
      parts.length >= 2 &&
      parts.every((p) => isKnownClosedToken(normalizeClosedToken(p)) || SMALL_NUMBER_RE.test(normalizeClosedToken(p)))
    ) {
      return parts;
    }
  }

  // Whitespace-separated known closed tokens when matching a multi-line expected key: "JA NEIN JA"
  if (expectedLineCount && expectedLineCount > 1) {
    const spaceParts = single.split(/\s+/).filter(Boolean);
    if (
      spaceParts.length === expectedLineCount &&
      spaceParts.every(
        (p) => isKnownClosedToken(normalizeClosedToken(p)) || SMALL_NUMBER_RE.test(normalizeClosedToken(p))
      )
    ) {
      return spaceParts;
    }
  }

  return [single];
}

/**
 * Detects whether an expected answer key text is a closed-token list (e.g., JA/NEIN,
 * richtig/falsch, a/b/c, or a numbered multi-line list of short fixed tokens).
 * Returns the parsed expected lines if it is a closed-token list, or null otherwise.
 */
export function parseClosedTokenExpectedKey(rawKey: string | null | undefined): ClosedTokenExpectedLine[] | null {
  const cleaned = nonEmptyText(rawKey);
  if (!cleaned) return null;

  const rawEntries = splitRawEntries(cleaned);
  if (rawEntries.length === 0) return null;

  const parsed: ParsedLine[] = [];
  for (const entry of rawEntries) {
    const line = parseClosedLine(entry);
    if (!line) return null;
    if (tokenWordCount(line.normalized) > 2 || line.normalized.length > 20) {
      return null;
    }
    // Reject tokens that still contain sentence-like internal punctuation
    if (/[.!?]/.test(line.normalized)) {
      return null;
    }
    parsed.push(line);
  }

  if (parsed.length === 1) {
    // A single-item key is a closed-token key ONLY if its token is in our known closed set
    // (e.g., JA, NEIN, richtig, falsch, a/b/c/d, der/die/das).
    if (!isKnownClosedToken(parsed[0].normalized)) {
      return null;
    }
  } else {
    const allKnownOrDigit = parsed.every(
      (p) => isKnownClosedToken(p.normalized) || SMALL_NUMBER_RE.test(p.normalized)
    );
    if (!allKnownOrDigit) {
      // Allow repeating small closed vocabularies across >= 3 lines (e.g. "Kunde" / "Verkäufer")
      const uniqueTokens = new Set(parsed.map((p) => p.normalized));
      const allShort = parsed.every((p) => p.normalized.length <= 16 && tokenWordCount(p.normalized) <= 2);
      if (!(parsed.length >= 3 && uniqueTokens.size <= 3 && allShort)) {
        return null;
      }
    }
  }

  return parsed.map((line, idx) => ({
    index: idx + 1,
    lineNumber: line.lineNumber,
    label: line.label,
    expected: line.displayToken,
    normalized: line.normalized,
  }));
}

/**
 * Evaluates a student's raw answer line-by-line against a parsed closed-token expected key.
 */
export function evaluateClosedTokenAnswer(
  expectedLines: ClosedTokenExpectedLine[],
  rawAnswer: unknown
): ClosedTokenEvaluation {
  let rawEntries: string[] = [];
  if (typeof rawAnswer === 'string' && rawAnswer.trim()) {
    rawEntries = splitRawEntries(rawAnswer, expectedLines.length);
  } else if (Array.isArray(rawAnswer)) {
    rawEntries = rawAnswer
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean);
  }

  const parsedStudent = rawEntries
    .map(parseClosedLine)
    .filter((line): line is ParsedLine => line !== null);

  const byLineNum = new Map<number, ParsedLine>();
  const unnumbered: ParsedLine[] = [];
  for (const entry of parsedStudent) {
    if (entry.lineNumber !== null && !byLineNum.has(entry.lineNumber)) {
      byLineNum.set(entry.lineNumber, entry);
    } else {
      unnumbered.push(entry);
    }
  }

  const useLineNumbers =
    byLineNum.size > 0 &&
    expectedLines.some((exp) => byLineNum.has(exp.lineNumber ?? exp.index));

  let unnumberedCursor = 0;
  let matchedCount = 0;

  const verdicts: ClosedTokenLineVerdict[] = expectedLines.map((exp, idx) => {
    let matchedStudent: ParsedLine | undefined;
    if (useLineNumbers) {
      matchedStudent = byLineNum.get(exp.lineNumber ?? exp.index);
      if (!matchedStudent && unnumberedCursor < unnumbered.length) {
        matchedStudent = unnumbered[unnumberedCursor];
        unnumberedCursor += 1;
      }
    } else {
      matchedStudent = parsedStudent[idx];
    }

    const correct = Boolean(matchedStudent && matchedStudent.normalized === exp.normalized);
    if (correct) matchedCount += 1;

    return {
      index: exp.index,
      label: exp.label,
      expected: exp.expected,
      student: matchedStudent ? matchedStudent.displayToken : null,
      correct,
    };
  });

  return {
    lines: verdicts,
    matchedCount,
    totalCount: expectedLines.length,
    allCorrect: expectedLines.length > 0 && matchedCount === expectedLines.length,
  };
}

/**
 * Returns the closed-token expected lines for an element if its key is a closed-token list,
 * or null otherwise.
 */
export function getElementClosedTokenKey(element: ActivityElement): ClosedTokenExpectedLine[] | null {
  if (
    element.type !== 'short_answer' &&
    element.type !== 'writing' &&
    element.type !== 'reflection'
  ) {
    return null;
  }
  return parseClosedTokenExpectedKey(element.answerKeyText);
}

/**
 * Single source of truth for classifying a live session element across grading cards,
 * stats/status counts, and AI eligibility.
 *
 * Rules:
 * - Closed-token lists (JA/NEIN, richtig/falsch, a/b/c, etc.) -> `keyed_closed_list` (auto-graded, NEVER AI)
 * - Standard keyed items (MCQ, gap_fill, pair_match, sort_list, keyed short_answer) -> `keyed_standard`
 * - Unkeyed `short_answer` (no key or v1 reference-mode free-text model answer) -> `manual_no_key` ("Tanpa kunci", NEVER AI)
 * - Open essays (`writing`, `reflection` without closed-token key) -> `manual_essay` (AI-eligible)
 */
export function classifyLiveElement(element: ActivityElement): LiveElementClassification {
  if (!isLiveAnswerableElement(element)) {
    return 'non_answerable';
  }

  // Closed-token list check first (catches JA/NEIN even when stored with points === 0 in v1 reference mode)
  if (getElementClosedTokenKey(element) !== null) {
    return 'keyed_closed_list';
  }

  switch (element.type) {
    case 'mcq': {
      const valid =
        typeof element.correctOptionIndex === 'number' &&
        Number.isInteger(element.correctOptionIndex) &&
        element.correctOptionIndex >= 0 &&
        Boolean(element.options?.[element.correctOptionIndex]?.trim());
      return valid ? 'keyed_standard' : 'manual_no_key';
    }
    case 'multi_select': {
      const opts = element.options ?? [];
      const valid = (element.correctOptionIndices ?? []).some(
        (idx) => typeof idx === 'number' && Number.isInteger(idx) && idx >= 0 && Boolean(opts[idx]?.trim())
      );
      return valid ? 'keyed_standard' : 'manual_no_key';
    }
    case 'gap_fill':
      return (element.gapAnswers ?? []).some((a) => Boolean(nonEmptyText(a)))
        ? 'keyed_standard'
        : 'manual_no_key';
    case 'pair_match':
      return (element.pairs ?? []).length > 0 ? 'keyed_standard' : 'manual_no_key';
    case 'categorize':
      return (element.categories ?? []).length > 0 &&
        (element.categorizeItems ?? []).some((it) => Boolean(it.categoryId))
        ? 'keyed_standard'
        : 'manual_no_key';
    case 'sort_list': {
      const tokens = getSortListAnswerKey(element);
      return tokens.length > 0 || (element.sortItems ?? []).length > 0
        ? 'keyed_standard'
        : 'manual_no_key';
    }
    case 'hotspot': {
      if (element.hotspotMode !== 'quiz') return 'non_answerable';
      const hasTargets = (element.hotspots ?? []).some((z) => z.isTarget !== false);
      return hasTargets ? 'keyed_standard' : 'manual_no_key';
    }
    case 'short_answer': {
      const keyText = nonEmptyText(element.answerKeyText);
      if (!keyText) return 'manual_no_key';
      const explanation = nonEmptyText(element.explanation);
      const isV1ReferenceMode =
        (!Number.isFinite(element.points) || element.points <= 0) &&
        Boolean(explanation) &&
        !explanation!.startsWith('Also accepted:');
      if (isV1ReferenceMode) {
        return 'manual_no_key';
      }
      return 'keyed_standard';
    }
    case 'likert_poll':
    case 'code_math':
    case 'file_upload':
      return 'manual_no_key';
    case 'writing':
    case 'reflection':
      return 'manual_essay';
    default:
      return 'non_answerable';
  }
}

export function isManualLiveElement(element: ActivityElement): boolean {
  const kind = classifyLiveElement(element);
  return kind === 'manual_essay' || kind === 'manual_no_key';
}

export function isAiEligibleLiveElement(element: ActivityElement): boolean {
  return classifyLiveElement(element) === 'manual_essay';
}

export function countAnswerWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed
    .split(/\s+/)
    .filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

export function isPromptAskingForShortAnswer(element: ActivityElement): boolean {
  const haystack = [
    element.title,
    element.instruction,
    element.instructionDe,
    element.instructionId,
    element.bodyText,
  ]
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .join(' ');
  return SHORT_ANSWER_PROMPT_CUE_RE.test(haystack);
}

/**
 * Checks if a student's answer text is too short to send to AI (< 5 words),
 * unless the question prompt explicitly asks for a short answer.
 */
export function isLiveAnswerTooShortForAi(element: ActivityElement, studentText: string): boolean {
  const words = countAnswerWords(studentText);
  if (words >= 5) return false;
  if (isPromptAskingForShortAnswer(element)) return false;
  return true;
}

const INLINE_NUMBERED_SPLIT_RE =
  /(?:\s*\/\s*|\s*;\s*|\s*,\s*|\s+)(?=\d{1,2}\s*[.)]\s+)/;

function splitStudentClosedListLines(raw: string): string[] {
  const baseLines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const expanded: string[] = [];
  for (const line of baseLines) {
    // Handle inline numbered sequences such as:
    // "1. der Kugelschreiber / NEIN / 2. das Parfüm / JA / 3. die Kamera / NEIN"
    // or "1. Berlin – die Hauptstadt / A / 2. Der Filmpreis von Berlin / B"
    if (/\b1\s*[.)]\s+/.test(line) && /\b2\s*[.)]\s+/.test(line)) {
      const parts = line
        .split(INLINE_NUMBERED_SPLIT_RE)
        .map((p) => p.replace(/^[\s/,;]+|[\s/,;]+$/g, '').trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        expanded.push(...parts);
        continue;
      }
    }
    expanded.push(line);
  }
  return expanded;
}

function isShortClosedListAnswerValue(rawAnswer: string, normalized: string): boolean {
  if (!normalized) return false;
  if (isKnownClosedToken(normalized) || SMALL_NUMBER_RE.test(normalized)) {
    return true;
  }
  // Confirmed rule: strict tokens PLUS 1-2 word numbered answers (no full sentences)
  if (/[.!?]/.test(rawAnswer.replace(/\b\d+\./g, ''))) {
    return false;
  }
  const words = countAnswerWords(rawAnswer);
  return words >= 1 && words <= 2 && rawAnswer.trim().length <= 24;
}

const NUMBERED_ITEM_LINE_RE = /^\s*\(?(\d{1,3})\s*[.)]\s*(\S.*)$/;

/** Tokens that may follow an item on the same line after a space only (no separator). Articles excluded. */
const SPACE_SPLIT_CLOSED_TOKENS: ReadonlySet<string> = new Set([
  'ja', 'nein', 'richtig', 'falsch', 'wahr', 'stimmt', 'stimmt nicht',
  'positiv', 'negativ', 'formell', 'informell',
  'yes', 'no', 'true', 'false', 'correct', 'incorrect', 'right', 'wrong',
  'formal', 'informal', 'positive', 'negative',
  'ya', 'tidak', 'benar', 'salah', 'betul', 'tepat', 'kurang tepat',
]);

/** A token line under an item: short, closed token, single letter, or small integer. */
function isStandaloneClosedTokenLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 24 || trimmed.split(/\s+/).length > 2) return false;
  const normalized = normalizeClosedToken(trimmed);
  if (!normalized) return false;
  return (
    isKnownClosedToken(normalized) ||
    /^[a-z]$/i.test(normalized) ||
    SMALL_NUMBER_RE.test(normalized)
  );
}

/** Leading ordinal such as "1. " in a floor code like "1. Stock". */
const ORDINAL_PREFIX_RE = /^\d{1,2}\.\s+/;
const SENTENCE_PUNCTUATION_RE = /[.!?;:]/;

/**
 * Short non-standard token under an item, e.g. floor codes `EG`, `UG`, `1. Stock`.
 * At most 2 words and 14 characters, no sentence punctuation (the ordinal dot is allowed),
 * and no long lowercase words, which mark prose.
 */
function isShortNonStandardTokenLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 14) return false;
  if (SENTENCE_PUNCTUATION_RE.test(trimmed.replace(ORDINAL_PREFIX_RE, ''))) return false;
  const words = trimmed.split(/\s+/);
  if (words.length > 2 || !/\p{L}/u.test(trimmed)) return false;
  return !words.some((word) => /^\p{Ll}/u.test(word) && word.length > 12);
}

/** Token key that treats ordinal variants of one code as the same value ("1. Stock" ~ "2. Stock"). */
function shortTokenKey(line: string): string {
  return normalizeClosedToken(line).replace(/^\d{1,2}\.\s*/, '');
}

/**
 * Whole-answer gate for short non-standard token lines. Requires at least 3 numbered items,
 * at least 90% of them with a short token line, and few distinct codes (real lists repeat them).
 */
function shortTokenPatternHolds(entries: string[]): boolean {
  let itemCount = 0;
  let shortCount = 0;
  const distinct = new Set<string>();
  for (let i = 0; i < entries.length; i++) {
    const match = NUMBERED_ITEM_LINE_RE.exec(entries[i].trim());
    if (!match) continue;
    itemCount += 1;
    const next = entries[i + 1];
    if (next === undefined) continue;
    const trimmed = next.trim();
    const nextNumber = NUMBERED_ITEM_LINE_RE.exec(trimmed);
    if (nextNumber && Number(nextNumber[1]) === Number(match[1]) + 1) continue;
    if (!isStandaloneClosedTokenLine(trimmed) && !isShortNonStandardTokenLine(trimmed)) continue;
    shortCount += 1;
    distinct.add(shortTokenKey(trimmed));
    i += 1; // the token line is consumed, not a new item
  }
  if (itemCount < 3 || shortCount * 10 < itemCount * 9) return false;
  return distinct.size <= Math.max(4, itemCount / 2);
}

/**
 * Token line directly under an item. A numbered line counts only when it cannot be the next item
 * (e.g. `4. die Tasse` followed by `1. Stock`) and the whole-answer short-token gate holds.
 */
function tokenLineForItem(next: string | undefined, index: number, allowShort: boolean): string | null {
  if (next === undefined) return null;
  const trimmed = next.trim();
  const nextNumber = NUMBERED_ITEM_LINE_RE.exec(trimmed);
  if (!nextNumber) {
    return isStandaloneClosedTokenLine(trimmed) || (allowShort && isShortNonStandardTokenLine(trimmed))
      ? trimmed
      : null;
  }
  if (allowShort && Number(nextNumber[1]) !== index + 1 && isShortNonStandardTokenLine(trimmed)) {
    return trimmed;
  }
  return null;
}

function cleanClosedListItemText(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/\s*[:–—-]\s*$/, '').trim();
}

function cleanClosedListTokenText(text: string): string {
  return text
    .trim()
    .replace(/^[\s([{"']+/, '')
    .replace(/[\s)\]}"'.,;!?]+$/, '')
    .trim();
}

/** Multi-sentence or paragraph-length item text is an essay, not a list item. */
function isProseClosedListItem(text: string): boolean {
  return /[.!?]\s+\S/.test(text) || text.length > 160;
}

/** Splits a trailing closed token off an item body, e.g. "der Kugelschreiber NEIN" or "der Schal:JA". */
function splitTrailingClosedToken(body: string): { item: string; token: string } | null {
  const colon = /^(.+?)\s*:\s*(\S+)$/.exec(body);
  if (colon && SPACE_SPLIT_CLOSED_TOKENS.has(normalizeClosedToken(colon[2]))) {
    return { item: colon[1], token: colon[2] };
  }
  const words = body.split(/\s+/);
  for (const n of [2, 1]) {
    if (words.length <= n) continue;
    const tail = words.slice(-n).join(' ');
    if (SPACE_SPLIT_CLOSED_TOKENS.has(normalizeClosedToken(tail))) {
      return { item: words.slice(0, -n).join(' '), token: tail };
    }
  }
  return null;
}

/**
 * Item-line + token-line layout, as stored for `writing` worksheets:
 *   1. der Kugelschreiber\nNEIN\n\n2. das Parfüm\nJA
 * Also accepts single-line variants (`1. der Kugelschreiber NEIN`, `1. der Kugelschreiber: NEIN`,
 * `1. der Kugelschreiber / NEIN`). Every non-empty line must be a numbered item or a token line
 * directly under an item; anything else (prose, unnumbered lines) returns null.
 */
function parseItemTokenClosedList(entries: string[]): StudentClosedListRow[] | null {
  const rows: StudentClosedListRow[] = [];
  let answered = 0;
  const allowShort = shortTokenPatternHolds(entries);

  for (let i = 0; i < entries.length; i++) {
    const line = entries[i].trim();
    const match = NUMBERED_ITEM_LINE_RE.exec(line);
    if (!match) return null;
    const index = Number(match[1]);
    const body = match[2].trim();
    const next = entries[i + 1];
    const tokenLine = tokenLineForItem(next, index, allowShort);

    if (tokenLine !== null) {
      // Item line followed by its token line.
      const item = cleanClosedListItemText(body);
      if (!item || isProseClosedListItem(item)) return null;
      rows.push({ index, item, answer: cleanClosedListTokenText(tokenLine) });
      answered += 1;
      i += 1;
      continue;
    }
    if (next !== undefined && !NUMBERED_ITEM_LINE_RE.test(next.trim())) return null;

    // Single-line item, or an unanswered item.
    const parsed = parseClosedLine(line);
    if (parsed && parsed.label !== null) {
      if (!isShortClosedListAnswerValue(parsed.displayToken, parsed.normalized)) return null;
      const item = cleanClosedListItemText(parsed.label);
      if (!item || isProseClosedListItem(item)) return null;
      rows.push({ index, item, answer: parsed.displayToken });
      answered += 1;
      continue;
    }

    const trailing = splitTrailingClosedToken(body);
    if (trailing) {
      const item = cleanClosedListItemText(trailing.item);
      if (!item || isProseClosedListItem(item)) return null;
      rows.push({ index, item, answer: cleanClosedListTokenText(trailing.token) });
      answered += 1;
      continue;
    }

    const item = cleanClosedListItemText(body);
    if (!item || isProseClosedListItem(item)) return null;
    rows.push({ index, item, answer: '' });
  }

  if (rows.length < 2) return null;
  if (answered < 2 || answered < Math.ceil(rows.length * 0.8)) return null;
  return rows;
}

/**
 * Detects whether a student's free-text response to an unkeyed element (e.g., v1 slot-900
 * `writing` worksheet like 10a/10b/10c) is a closed-list answer without a key:
 * - Numbered items paired with strict closed tokens (`JA/NEIN`, `richtig/falsch`, `a-d`, `1-4`)
 *   or 1-2 word short answers (`1. der Kugelschreiber / NEIN`, `1. Berlin – die Hauptstadt / A`,
 *   `1. das Parfüm / im Erdgeschoss`).
 * - Item-line + token-line layout (`1. der Kugelschreiber\nNEIN\n\n2. das Parfüm\nJA`).
 * - Supports both newline-separated lists and inline slash-separated numbered lists.
 * - Never classifies normal prose or multi-clause sentences as closed lists.
 */
export function parseStudentClosedListAnswer(rawAnswer: unknown): StudentClosedListRow[] | null {
  const legacy = parseLegacyStudentClosedListAnswer(rawAnswer);
  if (legacy) return legacy;

  let rawText = '';
  if (typeof rawAnswer === 'string') {
    rawText = rawAnswer.trim();
  } else if (Array.isArray(rawAnswer)) {
    rawText = rawAnswer
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean)
      .join('\n');
  }
  if (!rawText) return null;

  const entries = splitStudentClosedListLines(rawText);
  if (entries.length < 2) return null;
  return parseItemTokenClosedList(entries);
}

function parseLegacyStudentClosedListAnswer(rawAnswer: unknown): StudentClosedListRow[] | null {
  let rawText = '';
  if (typeof rawAnswer === 'string') {
    rawText = rawAnswer.trim();
  } else if (Array.isArray(rawAnswer)) {
    rawText = rawAnswer
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter(Boolean)
      .join('\n');
  }
  if (!rawText) return null;

  const entries = splitStudentClosedListLines(rawText);
  if (entries.length < 2) return null;

  const parsedEntries: ParsedLine[] = [];
  for (const entry of entries) {
    const parsed = parseClosedLine(entry);
    if (!parsed) return null;
    parsedEntries.push(parsed);
  }

  const numberedCount = parsedEntries.filter((p) => p.lineNumber !== null).length;
  const labeledCount = parsedEntries.filter((p) => p.label !== null).length;
  const allNumbered = numberedCount === parsedEntries.length;
  const mostlyNumbered = numberedCount >= Math.ceil(parsedEntries.length * 0.8);
  const allLabeled = labeledCount === parsedEntries.length;

  // Case 1: Numbered items with explicit item / answer separator (e.g. "1. der Kugelschreiber / NEIN")
  if (mostlyNumbered && labeledCount >= Math.ceil(parsedEntries.length * 0.8)) {
    const valid = parsedEntries.every((p) =>
      isShortClosedListAnswerValue(p.displayToken, p.normalized)
    );
    if (!valid) return null;
    return parsedEntries.map((p, idx) => ({
      index: p.lineNumber ?? idx + 1,
      item: p.label ?? '',
      answer: p.displayToken,
    }));
  }

  // Case 2: Numbered standalone short tokens (e.g. "1. NEIN\n2. JA\n3. NEIN" or "1. A\n2. B")
  if (allNumbered) {
    const allStrict = parsedEntries.every(
      (p) => isKnownClosedToken(p.normalized) || SMALL_NUMBER_RE.test(p.normalized)
    );
    const allShortWords =
      parsedEntries.length >= 3 &&
      parsedEntries.every((p) => isShortClosedListAnswerValue(p.displayToken, p.normalized));
    if (allStrict || allShortWords) {
      return parsedEntries.map((p, idx) => ({
        index: p.lineNumber ?? idx + 1,
        item: p.label ?? '',
        answer: p.displayToken,
      }));
    }
    return null;
  }

  // Case 3: Unnumbered multi-line "item / strict-closed-token" (e.g. "der Kugelschreiber / NEIN")
  if (allLabeled) {
    const allStrict = parsedEntries.every(
      (p) => isKnownClosedToken(p.normalized) || SMALL_NUMBER_RE.test(p.normalized)
    );
    if (allStrict) {
      return parsedEntries.map((p, idx) => ({
        index: idx + 1,
        item: p.label ?? '',
        answer: p.displayToken,
      }));
    }
  }

  return null;
}

