import type {
  AnnotationSeverity,
  Assignment,
  RubricCriterion,
  Submission,
  TextAnnotation,
} from '../types/lms.ts';
import {
  isAllowedAnnotationSeverity,
  isAnnotationQuoteInSubmission,
  isPlainObject,
  MAX_ANNOTATION_COMMENT_LENGTH,
  MAX_ANNOTATION_QUOTE_LENGTH,
  MAX_FEEDBACK_LENGTH,
  validateRubricAndTotal,
} from './gradingRules.ts';
import { buildInteractiveSubmissionPlainText } from './interactiveAssignment.ts';

// ==========================================
// CONSTANTS & LIMITS
// ==========================================
export const AI_GRADING_EXPORT_SCHEMA_VERSION = 1;
export const DEFAULT_EXPORT_CHUNK_SIZE = 12;
export const MIN_EXPORT_CHUNK_SIZE = 5;
export const MAX_EXPORT_CHUNK_SIZE = 25;
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_RESULTS = 200;
export const LOW_CONFIDENCE_THRESHOLD = 0.7;

export type ExportSelectionMode = 'ungraded_only' | 'include_drafts' | 'include_all';
export type ExportSkipReason = 'empty' | 'file_only' | 'released' | 'already_graded';

export interface AiGradingExportAssignment {
  id: string;
  title: string;
  taskPrompt: string;
  maxPoints: number;
  language: string;
}

export interface AiGradingExportRubricCriterion {
  id: string;
  title: string;
  maxPoints: number;
  levels: Array<{
    label: string;
    points: number;
    description: string;
  }>;
}

/**
 * Privacy invariant: NEVER include student name, NIM, email, section, or any
 * identifier other than submissionId.
 */
export interface AiGradingExportSubmission {
  submissionId: string;
  text: string;
}

export interface AiGradingExportPack {
  schemaVersion: 1;
  assignment: AiGradingExportAssignment;
  rubric: AiGradingExportRubricCriterion[];
  chunk: {
    index: number;
    total: number;
  };
  submissions: AiGradingExportSubmission[];
}

export interface AiGradingExportSummary {
  totalSubmissions: number;
  eligibleCount: number;
  chunkCount: number;
  chunkSize: number;
  skipped: Record<ExportSkipReason, number>;
  skippedTotal: number;
}

export interface AiGradingExportResult {
  summary: AiGradingExportSummary;
  chunks: Array<{
    fileName: string;
    index: number;
    total: number;
    pack: AiGradingExportPack;
    json: string;
  }>;
  combined: {
    fileName: string;
    pack: AiGradingExportPack;
    json: string;
  } | null;
}

// ==========================================
// PART A: EXPORT ENGINE (PRIVACY-SAFE, VERBATIM TEXT)
// ==========================================
export function slugifyAssignmentCode(codeOrTitle: string): string {
  const cleaned = (codeOrTitle ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'assignment';
}

export function formatExportPartFileName(
  assignmentCode: string,
  index: number,
  total: number
): string {
  const slug = slugifyAssignmentCode(assignmentCode);
  return `${slug}-part-${index}-of-${total}.json`;
}

export function formatExportCombinedFileName(assignmentCode: string): string {
  const slug = slugifyAssignmentCode(assignmentCode);
  return `${slug}-all.json`;
}

function extractFallbackElementAnswersText(
  elementAnswers: Record<string, unknown> | undefined | null
): string {
  if (!elementAnswers || typeof elementAnswers !== 'object') return '';
  const chunks: string[] = [];
  for (const val of Object.values(elementAnswers)) {
    if (typeof val === 'string' && val.trim()) {
      chunks.push(val.trim());
    } else if (Array.isArray(val)) {
      const items = val.map((v) => String(v ?? '').trim()).filter(Boolean);
      if (items.length > 0) chunks.push(items.join(' | '));
    } else if (isPlainObject(val)) {
      const pairs = Object.entries(val)
        .map(([k, v]) => `${k} -> ${String(v ?? '').trim()}`)
        .filter((s) => !s.endsWith('-> '));
      if (pairs.length > 0) chunks.push(pairs.join('; '));
    }
  }
  return chunks.join('\n\n').trim();
}

/**
 * Extracts the verbatim text string from a submission without trimming,
 * normalising, or re-encoding it so inline comments can quote it byte-for-byte.
 */
export function getVerbatimSubmissionText(
  submission: Pick<Submission, 'textResponse' | 'attachmentText'> &
    Partial<Pick<Submission, 'elementAnswers'>>,
  assignment?: (Pick<Assignment, 'elements'> & Partial<Pick<Assignment, 'activities'>>) | null
): string | null {
  if (typeof submission.textResponse === 'string' && submission.textResponse.trim().length > 0) {
    return submission.textResponse;
  }
  if (typeof submission.attachmentText === 'string' && submission.attachmentText.trim().length > 0) {
    return submission.attachmentText;
  }
  if (submission.elementAnswers && typeof submission.elementAnswers === 'object') {
    const fromElements =
      Array.isArray(assignment?.elements) && assignment.elements.length > 0
        ? buildInteractiveSubmissionPlainText(
            assignment.elements,
            submission.elementAnswers,
            assignment.activities
          )
        : extractFallbackElementAnswersText(submission.elementAnswers);
    if (fromElements.trim().length > 0) {
      return fromElements;
    }
  }
  return null;
}

export function hasLecturerGrade(submission: Pick<Submission, 'status' | 'score' | 'rubricScores'>): boolean {
  if (submission.status === 'graded') return true;
  if (typeof submission.score === 'number' && Number.isFinite(submission.score)) return true;
  if (submission.rubricScores && Object.keys(submission.rubricScores).length > 0) return true;
  return false;
}

export function buildAssignmentTaskPrompt(assignment: Pick<Assignment, 'brief' | 'instructions'>): string {
  const parts: string[] = [];
  if (typeof assignment.brief === 'string' && assignment.brief.trim()) {
    parts.push(assignment.brief.trim());
  }
  if (Array.isArray(assignment.instructions) && assignment.instructions.length > 0) {
    const cleanInstructions = assignment.instructions
      .map((line) => (typeof line === 'string' ? line.trim() : ''))
      .filter(Boolean);
    if (cleanInstructions.length > 0) {
      parts.push(cleanInstructions.map((line, i) => `${i + 1}. ${line}`).join('\n'));
    }
  }
  return parts.join('\n\n');
}

export function buildAiGradingExport(params: {
  assignment: Assignment;
  submissions: Submission[];
  assignmentCode?: string;
  selectionMode?: ExportSelectionMode;
  chunkSize?: number;
  language?: string;
}): AiGradingExportResult {
  const selectionMode: ExportSelectionMode = params.selectionMode ?? 'ungraded_only';
  const rawChunkSize = Number.isFinite(params.chunkSize)
    ? Math.round(params.chunkSize as number)
    : DEFAULT_EXPORT_CHUNK_SIZE;
  const chunkSize = Math.min(MAX_EXPORT_CHUNK_SIZE, Math.max(MIN_EXPORT_CHUNK_SIZE, rawChunkSize));
  const language = (params.language ?? 'de').trim() || 'de';
  const code = params.assignmentCode || params.assignment.title || params.assignment.id;

  const skipped: Record<ExportSkipReason, number> = {
    empty: 0,
    file_only: 0,
    released: 0,
    already_graded: 0,
  };

  const assignmentSubs = params.submissions.filter(
    (s) => s.assignmentId === params.assignment.id
  );

  const eligible: AiGradingExportSubmission[] = [];

  for (const sub of assignmentSubs) {
    if (sub.status === 'not_started' || sub.status === 'missing') {
      skipped.empty++;
      continue;
    }

    if (sub.released) {
      if (selectionMode !== 'include_all') {
        skipped.released++;
        continue;
      }
    }

    const graded = hasLecturerGrade(sub);
    if (graded && !sub.released && selectionMode === 'ungraded_only') {
      skipped.already_graded++;
      continue;
    }

    const verbatimText = getVerbatimSubmissionText(sub, params.assignment);
    if (verbatimText === null) {
      const hasAttachmentOnly =
        Boolean(sub.attachmentName) ||
        Boolean(sub.linkUrl) ||
        sub.submissionMode === 'file' ||
        sub.submissionMode === 'audio' ||
        sub.submissionMode === 'paper_scan';
      if (hasAttachmentOnly) {
        skipped.file_only++;
      } else {
        skipped.empty++;
      }
      continue;
    }

    // Strict privacy invariant: only submissionId and verbatim text
    eligible.push({
      submissionId: sub.id,
      text: verbatimText,
    });
  }

  const exportAssignment: AiGradingExportAssignment = {
    id: params.assignment.id,
    title: params.assignment.title,
    taskPrompt: buildAssignmentTaskPrompt(params.assignment),
    maxPoints: params.assignment.points,
    language,
  };

  const exportRubric: AiGradingExportRubricCriterion[] = (params.assignment.rubric ?? []).map(
    (criterion) => ({
      id: criterion.id,
      title: criterion.title,
      maxPoints: criterion.maxPoints,
      levels: (criterion.levels ?? []).map((lvl) => ({
        label: lvl.label,
        points: lvl.points,
        description: lvl.description,
      })),
    })
  );

  const totalChunks = eligible.length === 0 ? 0 : Math.ceil(eligible.length / chunkSize);
  const chunks: AiGradingExportResult['chunks'] = [];

  for (let i = 0; i < totalChunks; i++) {
    const index = i + 1;
    const slice = eligible.slice(i * chunkSize, (i + 1) * chunkSize);
    const pack: AiGradingExportPack = {
      schemaVersion: AI_GRADING_EXPORT_SCHEMA_VERSION,
      assignment: exportAssignment,
      rubric: exportRubric,
      chunk: { index, total: totalChunks },
      submissions: slice,
    };
    chunks.push({
      fileName: formatExportPartFileName(code, index, totalChunks),
      index,
      total: totalChunks,
      pack,
      json: JSON.stringify(pack, null, 2),
    });
  }

  const combinedPack: AiGradingExportPack | null =
    eligible.length > 0
      ? {
          schemaVersion: AI_GRADING_EXPORT_SCHEMA_VERSION,
          assignment: exportAssignment,
          rubric: exportRubric,
          chunk: { index: 1, total: 1 },
          submissions: eligible,
        }
      : null;

  const skippedTotal =
    skipped.empty + skipped.file_only + skipped.released + skipped.already_graded;

  return {
    summary: {
      totalSubmissions: assignmentSubs.length,
      eligibleCount: eligible.length,
      chunkCount: totalChunks,
      chunkSize,
      skipped,
      skippedTotal,
    },
    chunks,
    combined: combinedPack
      ? {
          fileName: formatExportCombinedFileName(code),
          pack: combinedPack,
          json: JSON.stringify(combinedPack, null, 2),
        }
      : null,
  };
}

// ==========================================
// PART B: IMPORT PARSING, QUOTE REPAIR & VALIDATION
// ==========================================
export interface RawImportedAnnotation {
  quote: string;
  comment: string;
  severity?: string;
}

export interface RawImportedResult {
  submissionId: string;
  rubricScores: Record<string, unknown>;
  score: unknown;
  feedback: unknown;
  annotations: RawImportedAnnotation[];
  confidence: number | null;
  flags: string[];
}

export type ParseImportErrorCode =
  | 'empty_input'
  | 'invalid_json'
  | 'invalid_shape'
  | 'wrong_assignment'
  | 'too_many_results';

export interface ParseGradingImportSuccess {
  ok: true;
  assignmentId: string;
  results: RawImportedResult[];
  strippedFence: boolean;
  strippedProse: boolean;
  ignoredUnknownKeysCount: number;
}

export interface ParseGradingImportFailure {
  ok: false;
  code: ParseImportErrorCode;
  message: string;
  line?: number;
  column?: number;
  foundAssignmentId?: string;
  expectedAssignmentId?: string;
  resultCount?: number;
}

export type ParseGradingImportOutcome =
  | ParseGradingImportSuccess
  | ParseGradingImportFailure;

export interface StripJsonWrapperResult {
  jsonText: string;
  strippedFence: boolean;
  strippedProse: boolean;
}

/**
 * Strips markdown ```json ... ``` code fences and surrounding commentary
 * that AI tools frequently wrap around JSON responses.
 */
export function stripCodeFencesAndProse(raw: string): StripJsonWrapperResult {
  const input = (raw ?? '').replace(/^\uFEFF/, '');
  const trimmed = input.trim();
  if (!trimmed) {
    return { jsonText: '', strippedFence: false, strippedProse: false };
  }

  // Prefer an explicit fenced block (```json ... ``` or ``` ... ```)
  const fenceRegex = /```(?:json|JSON)?\s*\r?\n([\s\S]*?)```/;
  const fenceMatch = fenceRegex.exec(trimmed);
  if (fenceMatch && fenceMatch[1]) {
    const inner = fenceMatch[1].trim();
    const beforeFence = trimmed.slice(0, fenceMatch.index).trim();
    const afterFence = trimmed.slice(fenceMatch.index + fenceMatch[0].length).trim();
    return {
      jsonText: inner,
      strippedFence: true,
      strippedProse: Boolean(beforeFence || afterFence),
    };
  }

  // If no code fence, check whether prose surrounds a top-level JSON object
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace > 0 || (lastBrace !== -1 && lastBrace < trimmed.length - 1)) {
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return {
        jsonText: trimmed.slice(firstBrace, lastBrace + 1),
        strippedFence: false,
        strippedProse: true,
      };
    }
  }

  return { jsonText: trimmed, strippedFence: false, strippedProse: false };
}

export function locateJsonParseError(
  jsonText: string,
  error: unknown
): { message: string; line?: number; column?: number } {
  const rawMessage = error instanceof Error ? error.message : 'Invalid JSON syntax.';

  // Match "line X column Y" (Firefox/Safari/some engines)
  const lcMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(rawMessage);
  if (lcMatch) {
    return {
      message: rawMessage,
      line: Number(lcMatch[1]),
      column: Number(lcMatch[2]),
    };
  }

  // Match "position N" (V8 / Node / Chromium)
  const posMatch = /position\s+(\d+)/i.exec(rawMessage);
  if (posMatch) {
    const pos = Math.max(0, Math.min(jsonText.length, Number(posMatch[1])));
    const before = jsonText.slice(0, pos);
    const lines = before.split(/\r?\n/);
    const line = lines.length;
    const column = (lines[lines.length - 1]?.length ?? 0) + 1;
    return { message: rawMessage, line, column };
  }

  return { message: rawMessage };
}

const KNOWN_TOP_KEYS = new Set(['assignmentId', 'results']);
const KNOWN_RESULT_KEYS = new Set([
  'submissionId',
  'rubricScores',
  'score',
  'feedback',
  'annotations',
  'confidence',
  'flags',
]);

/**
 * Pure parser for AI-graded JSON payloads.
 * Treats all input as untrusted, strips code fences/prose, reports JSON error
 * line/column, ignores unknown keys, checks assignmentId, and enforces the 200-result cap.
 */
export function parseGradingImport(
  raw: string,
  expectedAssignmentId?: string
): ParseGradingImportOutcome {
  const { jsonText, strippedFence, strippedProse } = stripCodeFencesAndProse(raw);
  if (!jsonText) {
    return {
      ok: false,
      code: 'empty_input',
      message: 'Input is empty.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    const loc = locateJsonParseError(jsonText, err);
    return {
      ok: false,
      code: 'invalid_json',
      message: loc.message,
      line: loc.line,
      column: loc.column,
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      code: 'invalid_shape',
      message: 'Root JSON value must be an object with assignmentId and results.',
    };
  }

  let ignoredUnknownKeysCount = 0;
  for (const key of Object.keys(parsed)) {
    if (!KNOWN_TOP_KEYS.has(key)) ignoredUnknownKeysCount++;
  }

  const assignmentId =
    typeof parsed.assignmentId === 'string' ? parsed.assignmentId.trim() : '';
  if (!assignmentId) {
    return {
      ok: false,
      code: 'invalid_shape',
      message: 'Missing required string field "assignmentId".',
    };
  }

  if (expectedAssignmentId && assignmentId !== expectedAssignmentId) {
    return {
      ok: false,
      code: 'wrong_assignment',
      message: `File assignmentId "${assignmentId}" does not match current assignment "${expectedAssignmentId}".`,
      foundAssignmentId: assignmentId,
      expectedAssignmentId,
    };
  }

  if (!Array.isArray(parsed.results)) {
    return {
      ok: false,
      code: 'invalid_shape',
      message: 'Field "results" must be an array.',
    };
  }

  if (parsed.results.length > MAX_IMPORT_RESULTS) {
    return {
      ok: false,
      code: 'too_many_results',
      message: `Import contains ${parsed.results.length} results, exceeding the limit of ${MAX_IMPORT_RESULTS}.`,
      resultCount: parsed.results.length,
    };
  }

  const results: RawImportedResult[] = [];
  for (const item of parsed.results) {
    if (!isPlainObject(item)) {
      results.push({
        submissionId: '',
        rubricScores: {},
        score: null,
        feedback: '',
        annotations: [],
        confidence: null,
        flags: [],
      });
      continue;
    }

    for (const key of Object.keys(item)) {
      if (!KNOWN_RESULT_KEYS.has(key)) ignoredUnknownKeysCount++;
    }

    const submissionId =
      typeof item.submissionId === 'string' ? item.submissionId.trim() : '';

    const rubricScores: Record<string, unknown> = isPlainObject(item.rubricScores)
      ? { ...item.rubricScores }
      : {};

    const rawAnnotations: RawImportedAnnotation[] = [];
    if (Array.isArray(item.annotations)) {
      for (const ann of item.annotations) {
        if (!isPlainObject(ann)) continue;
        rawAnnotations.push({
          quote: typeof ann.quote === 'string' ? ann.quote : '',
          comment: typeof ann.comment === 'string' ? ann.comment : '',
          severity: typeof ann.severity === 'string' ? ann.severity : undefined,
        });
      }
    }

    const confidence =
      typeof item.confidence === 'number' &&
      Number.isFinite(item.confidence) &&
      item.confidence >= 0 &&
      item.confidence <= 1
        ? item.confidence
        : null;

    const flags: string[] = Array.isArray(item.flags)
      ? item.flags
          .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
          .map((f) => f.trim().slice(0, 64))
      : [];

    results.push({
      submissionId,
      rubricScores,
      score: item.score,
      feedback: item.feedback,
      annotations: rawAnnotations,
      confidence,
      flags,
    });
  }

  return {
    ok: true,
    assignmentId,
    results,
    strippedFence,
    strippedProse,
    ignoredUnknownKeysCount,
  };
}

// ==========================================
// QUOTE REPAIR (EXACT + DETERMINISTIC SINGLE-MATCH NORMALIZED)
// ==========================================
export type QuoteRepairStatus = 'ok' | 'repaired' | 'unmatched';
export type QuoteUnmatchedReason = 'empty' | 'too_long' | 'not_found' | 'ambiguous';

export interface QuoteRepairResult {
  status: QuoteRepairStatus;
  originalQuote: string;
  repairedQuote: string | null;
  start: number;
  end: number;
  reason?: QuoteUnmatchedReason;
  matchCount?: number;
}

const SINGLE_QUOTE_CHARS = /[\u2018\u2019\u201A\u201B\u2032\u00B4`]/;
const DOUBLE_QUOTE_CHARS = /[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/;
const DASH_CHARS = /[\u2010\u2011\u2012\u2013\u2014\u2015\u2212]/;
const WHITESPACE_CHAR = /\s/;

interface NormalizedTextMap {
  norm: string;
  /** For each index i in norm, origStart[i] is the inclusive start index in the original string. */
  origStart: number[];
  /** For each index i in norm, origEnd[i] is the exclusive end index in the original string. */
  origEnd: number[];
}

function buildNormalizedTextMap(text: string): NormalizedTextMap {
  const chars: string[] = [];
  const origStart: number[] = [];
  const origEnd: number[] = [];

  let i = 0;
  while (i < text.length) {
    const ch = text[i];

    if (WHITESPACE_CHAR.test(ch)) {
      const startIdx = i;
      while (i < text.length && WHITESPACE_CHAR.test(text[i])) {
        i++;
      }
      // Skip leading whitespace in the normalized form
      if (chars.length > 0) {
        chars.push(' ');
        origStart.push(startIdx);
        origEnd.push(i);
      }
      continue;
    }

    let mapped: string;
    if (SINGLE_QUOTE_CHARS.test(ch)) {
      mapped = "'";
    } else if (DOUBLE_QUOTE_CHARS.test(ch)) {
      mapped = '"';
    } else if (DASH_CHARS.test(ch)) {
      mapped = '-';
    } else {
      mapped = ch.toLowerCase();
    }

    // Handle rare Unicode lowercase expansion (e.g., İ -> i + combining dot) cleanly
    for (let k = 0; k < mapped.length; k++) {
      chars.push(mapped[k]);
      origStart.push(i);
      origEnd.push(i + 1);
    }
    i++;
  }

  // Drop trailing collapsed whitespace
  while (chars.length > 0 && chars[chars.length - 1] === ' ') {
    chars.pop();
    origStart.pop();
    origEnd.pop();
  }

  return {
    norm: chars.join(''),
    origStart,
    origEnd,
  };
}

/**
 * Pure quote repair helper.
 * 1. Exact substring match -> 'ok'
 * 2. Normalised search (collapsed whitespace & newlines, curly/straight quotes
 *    and dashes folded, case-insensitive). If exactly ONE match exists in the
 *    original text and its original span is <= MAX_ANNOTATION_QUOTE_LENGTH,
 *    replaces the quote with the exact original span -> 'repaired'.
 * 3. Zero or multiple matches, empty, or > 500 chars -> 'unmatched'.
 */
export function repairQuote(quote: string, text: string): QuoteRepairResult {
  const rawQuote = typeof quote === 'string' ? quote : '';
  const trimmedQuote = rawQuote.trim();

  if (!trimmedQuote) {
    return {
      status: 'unmatched',
      originalQuote: rawQuote,
      repairedQuote: null,
      start: -1,
      end: -1,
      reason: 'empty',
      matchCount: 0,
    };
  }

  if (trimmedQuote.length > MAX_ANNOTATION_QUOTE_LENGTH) {
    return {
      status: 'unmatched',
      originalQuote: rawQuote,
      repairedQuote: null,
      start: -1,
      end: -1,
      reason: 'too_long',
      matchCount: 0,
    };
  }

  if (!text) {
    return {
      status: 'unmatched',
      originalQuote: rawQuote,
      repairedQuote: null,
      start: -1,
      end: -1,
      reason: 'not_found',
      matchCount: 0,
    };
  }

  // 1. Exact substring match (using trimmedQuote, matching server validateAnnotationInput)
  const exactIdx = text.indexOf(trimmedQuote);
  if (exactIdx !== -1) {
    return {
      status: 'ok',
      originalQuote: rawQuote,
      repairedQuote: trimmedQuote,
      start: exactIdx,
      end: exactIdx + trimmedQuote.length,
      matchCount: 1,
    };
  }

  // 2. Normalized search with exact original-span mapping
  const normQuoteMap = buildNormalizedTextMap(trimmedQuote);
  const normQuote = normQuoteMap.norm;
  if (!normQuote) {
    return {
      status: 'unmatched',
      originalQuote: rawQuote,
      repairedQuote: null,
      start: -1,
      end: -1,
      reason: 'empty',
      matchCount: 0,
    };
  }

  const normTextMap = buildNormalizedTextMap(text);
  const normText = normTextMap.norm;

  const matches: Array<{ start: number; end: number }> = [];
  let searchFrom = 0;
  while (searchFrom <= normText.length - normQuote.length) {
    const idx = normText.indexOf(normQuote, searchFrom);
    if (idx === -1) break;
    const origStart = normTextMap.origStart[idx];
    const origEnd = normTextMap.origEnd[idx + normQuote.length - 1];
    matches.push({ start: origStart, end: origEnd });
    searchFrom = idx + Math.max(1, normQuote.length);
  }

  if (matches.length === 0) {
    return {
      status: 'unmatched',
      originalQuote: rawQuote,
      repairedQuote: null,
      start: -1,
      end: -1,
      reason: 'not_found',
      matchCount: 0,
    };
  }

  if (matches.length > 1) {
    return {
      status: 'unmatched',
      originalQuote: rawQuote,
      repairedQuote: null,
      start: -1,
      end: -1,
      reason: 'ambiguous',
      matchCount: matches.length,
    };
  }

  const only = matches[0];
  const exactSpan = text.slice(only.start, only.end).trim();
  if (!exactSpan || exactSpan.length > MAX_ANNOTATION_QUOTE_LENGTH) {
    return {
      status: 'unmatched',
      originalQuote: rawQuote,
      repairedQuote: null,
      start: -1,
      end: -1,
      reason: exactSpan.length > MAX_ANNOTATION_QUOTE_LENGTH ? 'too_long' : 'not_found',
      matchCount: 1,
    };
  }

  const finalStart = text.indexOf(exactSpan, only.start);
  if (finalStart === -1) {
    return {
      status: 'unmatched',
      originalQuote: rawQuote,
      repairedQuote: null,
      start: -1,
      end: -1,
      reason: 'not_found',
      matchCount: 0,
    };
  }

  return {
    status: 'repaired',
    originalQuote: rawQuote,
    repairedQuote: exactSpan,
    start: finalStart,
    end: finalStart + exactSpan.length,
    matchCount: 1,
  };
}

// ==========================================
// RESULT VALIDATION & PREVIEW STATUS
// ==========================================
export type ImportRowStatus =
  | 'new'
  | 'overwrite_draft'
  | 'skipped_released'
  | 'skipped_graded'
  | 'error';

export interface ValidatedImportAnnotation {
  originalQuote: string;
  quote: string | null;
  comment: string;
  severity: AnnotationSeverity;
  status: QuoteRepairStatus;
  reason?: QuoteUnmatchedReason;
  matchCount?: number;
  start: number;
  end: number;
  sourceField: 'textResponse' | 'attachmentText' | 'elementAnswers' | 'none';
  commentTruncated: boolean;
  isDuplicate: boolean;
}

export interface ValidatedImportResult {
  submissionId: string;
  submission: Submission | null;
  status: ImportRowStatus;
  errors: string[];
  warnings: string[];
  rubricScores: Record<string, number>;
  reportedScore: number | null;
  effectiveScore: number | null;
  maxPoints: number;
  totalAdjusted: boolean;
  feedback: string;
  feedbackTruncated: boolean;
  annotations: ValidatedImportAnnotation[];
  annotationCounts: {
    ok: number;
    repaired: number;
    unmatched: number;
    duplicate: number;
    truncatedComments: number;
  };
  confidence: number | null;
  flags: string[];
  needsReview: boolean;
}

export function isDuplicateAnnotation(
  existing: ReadonlyArray<Pick<TextAnnotation, 'quote' | 'comment'>>,
  candidate: { quote: string; comment: string }
): boolean {
  const targetQuote = candidate.quote.trim();
  const targetComment = candidate.comment.trim();
  return existing.some(
    (ann) => ann.quote.trim() === targetQuote && ann.comment.trim() === targetComment
  );
}

/**
 * Appends unmatched annotation comments onto written feedback when enabled so
 * no AI note is lost, staying strictly within MAX_FEEDBACK_LENGTH.
 */
export function buildFinalFeedback(
  baseFeedback: string,
  unmatchedComments: string[],
  appendUnmatched: boolean,
  locale: 'id' | 'en' = 'id'
): string {
  const base = (baseFeedback ?? '').trim();
  if (!appendUnmatched || unmatchedComments.length === 0) {
    return base.slice(0, MAX_FEEDBACK_LENGTH);
  }
  const heading = locale === 'en' ? 'Additional notes:' : 'Catatan tambahan:';
  const bullets = unmatchedComments
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => `- ${c}`);
  if (bullets.length === 0) {
    return base.slice(0, MAX_FEEDBACK_LENGTH);
  }
  const combined = `${base}\n\n${heading}\n${bullets.join('\n')}`;
  if (combined.length <= MAX_FEEDBACK_LENGTH) {
    return combined;
  }
  return `${combined.slice(0, MAX_FEEDBACK_LENGTH - 3).trimEnd()}...`;
}

export function validateResult(
  result: RawImportedResult,
  submission: Submission | null,
  rubric: RubricCriterion[],
  options?: {
    maxPoints?: number;
    skipExistingGraded?: boolean;
    assignment?: (Pick<Assignment, 'elements'> & Partial<Pick<Assignment, 'activities'>>) | null;
  }
): ValidatedImportResult {
  const skipExistingGraded = options?.skipExistingGraded ?? true;
  const maxPoints =
    options?.maxPoints ??
    rubric.reduce((acc, c) => acc + (Number.isFinite(c.maxPoints) ? c.maxPoints : 0), 0);

  const errors: string[] = [];
  const warnings: string[] = [];

  if (!result.submissionId) {
    errors.push('Missing submissionId.');
  } else if (!submission) {
    errors.push(`Unknown submissionId "${result.submissionId}" for this assignment.`);
  }

  // Validate rubric criteria strictly
  const cleanRubricScores: Record<string, number> = {};
  const criterionById = new Map(rubric.map((c) => [c.id, c]));

  for (const [key, rawVal] of Object.entries(result.rubricScores ?? {})) {
    if (!criterionById.has(key)) {
      errors.push(`Unknown rubric criterion "${key}".`);
      continue;
    }
    const crit = criterionById.get(key)!;
    if (typeof rawVal !== 'number' || !Number.isFinite(rawVal)) {
      errors.push(`Criterion "${crit.title}" must be a valid number.`);
      continue;
    }
    if (!Number.isInteger(rawVal)) {
      errors.push(`Criterion "${crit.title}" must be a whole number.`);
      continue;
    }
    if (rawVal < 0 || rawVal > crit.maxPoints) {
      errors.push(`Criterion "${crit.title}" (${rawVal}) must be between 0 and ${crit.maxPoints}.`);
      continue;
    }
    cleanRubricScores[key] = rawVal;
  }

  for (const crit of rubric) {
    if (cleanRubricScores[crit.id] === undefined && !(crit.id in (result.rubricScores ?? {}))) {
      errors.push(`Missing score for rubric criterion "${crit.title}" (${crit.id}).`);
    }
  }

  const reportedScore =
    typeof result.score === 'number' && Number.isFinite(result.score) ? result.score : null;

  let effectiveScore: number | null = reportedScore;
  let totalAdjusted = false;

  if (rubric.length > 0 && Object.keys(cleanRubricScores).length === rubric.length) {
    const rubricSum = rubric.reduce((acc, c) => acc + cleanRubricScores[c.id], 0);
    if (reportedScore === null) {
      effectiveScore = rubricSum;
      totalAdjusted = true;
      warnings.push(`Missing total score; defaulted to rubric sum (${rubricSum}).`);
    } else {
      const check = validateRubricAndTotal({
        score: reportedScore,
        rubric,
        rubricScores: cleanRubricScores,
        maxPoints,
        requireAllCriteria: true,
      });
      if (!check.ok) {
        // Check whether the only issue is sum mismatch; if so default to rubric sum and flag
        const sumCheck = validateRubricAndTotal({
          score: rubricSum,
          rubric,
          rubricScores: cleanRubricScores,
          maxPoints,
          requireAllCriteria: true,
        });
        if (sumCheck.ok && Math.abs(rubricSum - reportedScore) > 0.001) {
          effectiveScore = rubricSum;
          totalAdjusted = true;
          warnings.push(`Total adjusted from ${reportedScore} to rubric sum ${rubricSum}.`);
        } else if (check.error) {
          errors.push(check.error);
        }
      } else {
        effectiveScore = reportedScore;
      }
    }
  } else if (rubric.length === 0) {
    if (reportedScore === null) {
      errors.push('Score must be a valid whole number.');
    } else {
      const check = validateRubricAndTotal({
        score: reportedScore,
        rubric: [],
        rubricScores: undefined,
        maxPoints,
        requireAllCriteria: false,
      });
      if (!check.ok && check.error) {
        errors.push(check.error);
      }
    }
  }

  // Feedback validation (non-empty string, capped at MAX_FEEDBACK_LENGTH)
  let cleanFeedback = '';
  let feedbackTruncated = false;
  if (typeof result.feedback !== 'string' || !result.feedback.trim()) {
    errors.push('Written feedback must be a non-empty string.');
  } else {
    const trimmed = result.feedback.trim();
    if (trimmed.length > MAX_FEEDBACK_LENGTH) {
      cleanFeedback = trimmed.slice(0, MAX_FEEDBACK_LENGTH);
      feedbackTruncated = true;
      warnings.push(`Feedback truncated to ${MAX_FEEDBACK_LENGTH} characters.`);
    } else {
      cleanFeedback = trimmed;
    }
  }

  // Validate & repair annotations against the submission text
  const validatedAnnotations: ValidatedImportAnnotation[] = [];
  const counts = {
    ok: 0,
    repaired: 0,
    unmatched: 0,
    duplicate: 0,
    truncatedComments: 0,
  };

  const existingAnnotations = submission?.annotations ?? [];
  const seenInBatch: Array<{ quote: string; comment: string }> = [];
  const primaryText = submission?.textResponse ?? '';
  const secondaryText = submission?.attachmentText ?? '';
  const interactiveFallbackText =
    submission?.elementAnswers && typeof submission.elementAnswers === 'object'
      ? Array.isArray(options?.assignment?.elements) && options.assignment.elements.length > 0
        ? buildInteractiveSubmissionPlainText(
            options.assignment.elements,
            submission.elementAnswers,
            options.assignment.activities
          )
        : extractFallbackElementAnswersText(submission.elementAnswers)
      : '';

  for (const rawAnn of result.annotations ?? []) {
    const rawComment = typeof rawAnn.comment === 'string' ? rawAnn.comment.trim() : '';
    if (!rawComment) continue;

    let cleanComment = rawComment;
    let commentTruncated = false;
    if (cleanComment.length > MAX_ANNOTATION_COMMENT_LENGTH) {
      cleanComment = cleanComment.slice(0, MAX_ANNOTATION_COMMENT_LENGTH);
      commentTruncated = true;
      counts.truncatedComments++;
    }

    const severity: AnnotationSeverity = isAllowedAnnotationSeverity(rawAnn.severity)
      ? rawAnn.severity
      : 'minor';

    let repair: QuoteRepairResult;
    let sourceField: 'textResponse' | 'attachmentText' | 'elementAnswers' | 'none' = 'none';

    if (submission) {
      // Check exact substring against textResponse, attachmentText, or elementAnswers (matches server rule)
      const trimmedQ = (rawAnn.quote ?? '').trim();
      if (
        trimmedQ &&
        trimmedQ.length <= MAX_ANNOTATION_QUOTE_LENGTH &&
        isAnnotationQuoteInSubmission(trimmedQ, submission)
      ) {
        if (primaryText.includes(trimmedQ)) {
          const idx = primaryText.indexOf(trimmedQ);
          repair = {
            status: 'ok',
            originalQuote: rawAnn.quote,
            repairedQuote: trimmedQ,
            start: idx,
            end: idx + trimmedQ.length,
            matchCount: 1,
          };
          sourceField = 'textResponse';
        } else if (secondaryText.includes(trimmedQ)) {
          const idx = secondaryText.indexOf(trimmedQ);
          repair = {
            status: 'ok',
            originalQuote: rawAnn.quote,
            repairedQuote: trimmedQ,
            start: idx,
            end: idx + trimmedQ.length,
            matchCount: 1,
          };
          sourceField = 'attachmentText';
        } else {
          const idx = interactiveFallbackText.indexOf(trimmedQ);
          repair = {
            status: 'ok',
            originalQuote: rawAnn.quote,
            repairedQuote: trimmedQ,
            start: idx >= 0 ? idx : 0,
            end: (idx >= 0 ? idx : 0) + trimmedQ.length,
            matchCount: 1,
          };
          sourceField = 'elementAnswers';
        }
      } else {
        // Attempt deterministic repair on primaryText, then secondaryText, then interactive elementAnswers
        const firstTry = primaryText ? repairQuote(rawAnn.quote, primaryText) : null;
        if (firstTry && firstTry.status !== 'unmatched') {
          repair = firstTry;
          sourceField = 'textResponse';
        } else {
          const secondTry = secondaryText ? repairQuote(rawAnn.quote, secondaryText) : null;
          if (secondTry && secondTry.status !== 'unmatched') {
            repair = secondTry;
            sourceField = 'attachmentText';
          } else {
            let thirdTry: QuoteRepairResult | null = null;
            if (interactiveFallbackText) {
              const candidate = repairQuote(rawAnn.quote, interactiveFallbackText);
              if (
                candidate.status !== 'unmatched' &&
                candidate.repairedQuote &&
                isAnnotationQuoteInSubmission(candidate.repairedQuote, submission)
              ) {
                thirdTry = candidate;
              }
            }
            if (!thirdTry && isPlainObject(submission.elementAnswers)) {
              for (const val of Object.values(submission.elementAnswers)) {
                if (typeof val !== 'string' || !val.trim()) continue;
                const candidate = repairQuote(rawAnn.quote, val);
                if (candidate.status !== 'unmatched') {
                  thirdTry = candidate;
                  break;
                }
              }
            }
            if (thirdTry) {
              repair = thirdTry;
              sourceField = 'elementAnswers';
            } else {
              repair =
                firstTry ??
                secondTry ??
                repairQuote(rawAnn.quote, interactiveFallbackText || '');
              sourceField = 'none';
            }
          }
        }
      }
    } else {
      repair = {
        status: 'unmatched',
        originalQuote: rawAnn.quote,
        repairedQuote: null,
        start: -1,
        end: -1,
        reason: 'not_found',
        matchCount: 0,
      };
    }

    const resolvedQuote = repair.repairedQuote;
    const isDup =
      resolvedQuote !== null &&
      (isDuplicateAnnotation(existingAnnotations, { quote: resolvedQuote, comment: cleanComment }) ||
        isDuplicateAnnotation(seenInBatch, { quote: resolvedQuote, comment: cleanComment }));

    if (resolvedQuote && !isDup) {
      seenInBatch.push({ quote: resolvedQuote, comment: cleanComment });
    }

    if (isDup) counts.duplicate++;
    if (repair.status === 'ok') counts.ok++;
    else if (repair.status === 'repaired') counts.repaired++;
    else counts.unmatched++;

    validatedAnnotations.push({
      originalQuote: rawAnn.quote,
      quote: resolvedQuote,
      comment: cleanComment,
      severity,
      status: repair.status,
      reason: repair.reason,
      matchCount: repair.matchCount,
      start: repair.start,
      end: repair.end,
      sourceField,
      commentTruncated,
      isDuplicate: isDup,
    });
  }

  if (counts.truncatedComments > 0) {
    warnings.push(
      `${counts.truncatedComments} annotation comment(s) truncated to ${MAX_ANNOTATION_COMMENT_LENGTH} characters.`
    );
  }

  // Determine final preview status (released is ALWAYS skipped and never overwritten)
  let status: ImportRowStatus;
  if (errors.length > 0 || !submission) {
    status = 'error';
  } else if (submission.released) {
    status = 'skipped_released';
  } else if (hasLecturerGrade(submission)) {
    status = skipExistingGraded ? 'skipped_graded' : 'overwrite_draft';
  } else {
    status = 'new';
  }

  const isLowConfidence =
    result.confidence !== null && result.confidence < LOW_CONFIDENCE_THRESHOLD;
  const needsReview =
    status === 'error' ||
    isLowConfidence ||
    result.flags.length > 0 ||
    counts.unmatched > 0 ||
    totalAdjusted ||
    counts.truncatedComments > 0 ||
    feedbackTruncated;

  return {
    submissionId: result.submissionId,
    submission,
    status,
    errors,
    warnings,
    rubricScores: cleanRubricScores,
    reportedScore,
    effectiveScore,
    maxPoints,
    totalAdjusted,
    feedback: cleanFeedback,
    feedbackTruncated,
    annotations: validatedAnnotations,
    annotationCounts: counts,
    confidence: result.confidence,
    flags: result.flags,
    needsReview,
  };
}

// ==========================================
// LOCAL FRONT-END ONLY "IMPOR AI" MARKER STORE
// ==========================================
const AI_IMPORTED_STORAGE_PREFIX = 'laras:aiGradingImported:v1:';

function safeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadAiImportedSubmissionIds(assignmentId: string): string[] {
  const ls = safeStorage();
  if (!ls || !assignmentId) return [];
  try {
    const raw = ls.getItem(`${AI_IMPORTED_STORAGE_PREFIX}${assignmentId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
  } catch {
    return [];
  }
}

export function addAiImportedSubmissionIds(
  assignmentId: string,
  submissionIds: string[]
): string[] {
  if (!assignmentId) return [];
  const existing = loadAiImportedSubmissionIds(assignmentId);
  const merged = Array.from(new Set([...existing, ...submissionIds.filter(Boolean)]));
  const ls = safeStorage();
  if (ls) {
    try {
      ls.setItem(`${AI_IMPORTED_STORAGE_PREFIX}${assignmentId}`, JSON.stringify(merged));
    } catch {
      // ignore storage quota errors
    }
  }
  return merged;
}
