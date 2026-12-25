import type {
  AIDraftFinding,
  AIFindingReviewStatus,
  AnnotationSeverity,
  Submission,
  TextAnnotation,
} from '../types/lms';
import type { AssignmentParticipantRow } from './gradingRules';
import { MAX_FEEDBACK_LENGTH } from './gradingRules';
import { isAiNote, noteForStudent } from './aiComments';

const AI_ANNOTATION_AUTHORS = new Set(['laras ai', 'ai', 'ai grader', 'ai assistant']);

export function isAiAnnotationAuthor(author?: string | null): boolean {
  const normalized = (author ?? '').trim().toLowerCase();
  return normalized.length > 0 && AI_ANNOTATION_AUTHORS.has(normalized);
}

export interface ScriptMarkItem {
  id: string;
  source: 'ai' | 'lecturer';
  /** True when the mark came from AI (either an aiDraft finding or an AI-authored persisted annotation). */
  authoredByAi?: boolean;
  quote: string;
  comment: string;
  severity: AnnotationSeverity;
  status: AIFindingReviewStatus | 'manual';
  criterionId?: string | null;
  author?: string;
  /** What the student reads with this mark: null when it stays with the lecturer, '' for the mark alone. */
  studentText?: string | null;
}

export interface MarkedSegment {
  text: string;
  start: number;
  end: number;
  markId?: string;
  severity?: AnnotationSeverity;
  source?: 'ai' | 'lecturer';
  status?: ScriptMarkItem['status'];
}

export interface MarkedLine {
  lineNumber: number;
  rawText: string;
  start: number;
  end: number;
  segments: MarkedSegment[];
}

export interface BuiltMarksResult {
  segments: MarkedSegment[];
  anchoredMarkIds: Set<string>;
  unanchoredMarks: ScriptMarkItem[];
}

const SEVERITY_PRIORITY: Record<AnnotationSeverity, number> = {
  major: 3,
  minor: 2,
  positive: 1,
};

/**
 * Combines AI draft findings and lecturer inline annotations into a single
 * ordered list of mark items for inline highlighting and the unified findings tray.
 * When `isAiStale` is true, AI marks are excluded from text highlighting because
 * their quotes belong to an earlier text/rubric snapshot, while lecturer marks remain.
 */
export function buildScriptMarks(
  submission: Pick<Submission, 'annotations' | 'aiDraft'>,
  options?: { isAiStale?: boolean; includeRejected?: boolean }
): ScriptMarkItem[] {
  const isAiStale = Boolean(options?.isAiStale);
  const includeRejected = Boolean(options?.includeRejected);
  const items: ScriptMarkItem[] = [];

  // A finding shown to the student lives on as a note.
  const promoted = new Set((submission.annotations ?? []).map((ann) => ann.sourceFindingId).filter(Boolean));

  if (!isAiStale && submission.aiDraft) {
    if (submission.aiDraft.findings?.length) {
      for (const f of submission.aiDraft.findings as AIDraftFinding[]) {
        if (!includeRejected && f.status === 'rejected') continue;
        if (promoted.has(f.id)) continue;
        items.push({
          id: f.id,
          source: 'ai',
          authoredByAi: true,
          quote: (f.quote ?? '').trim(),
          comment: (f.status === 'edited' && f.editedComment ? f.editedComment : f.comment).trim(),
          severity: f.severity ?? 'minor',
          status: f.status,
          criterionId: f.criterionId ?? null,
        });
      }
    } else if (submission.aiDraft.annotations?.length) {
      submission.aiDraft.annotations.forEach((ann, idx) => {
        const quote = (ann.quote ?? '').trim();
        const comment = (ann.comment ?? '').trim();
        if (!quote && !comment) return;
        items.push({
          id: `ai-ann-${idx}`,
          source: 'ai',
          authoredByAi: true,
          quote,
          comment,
          severity: 'minor',
          status: submission.aiDraft?.approved ? 'approved' : 'pending',
        });
      });
    }
  }

  for (const ann of (submission.annotations ?? []) as TextAnnotation[]) {
    items.push({
      id: ann.id,
      source: 'lecturer',
      authoredByAi: isAiNote(ann),
      studentText: noteForStudent(ann)?.comment ?? null,
      quote: (ann.quote ?? '').trim(),
      comment: (ann.comment ?? '').trim(),
      severity: ann.severity ?? 'minor',
      status: 'manual',
      author: ann.author,
    });
  }

  return items;
}

function findQuoteRange(
  text: string,
  quote: string,
  occupied: Array<{ start: number; end: number }>
): { start: number; end: number } | null {
  if (!quote) return null;

  const isFree = (start: number, end: number) =>
    !occupied.some((r) => start < r.end && end > r.start);

  // 1. Exact substring search, preferring an unoccupied occurrence first
  let searchFrom = 0;
  let firstMatch: { start: number; end: number } | null = null;
  while (searchFrom <= text.length - quote.length) {
    const idx = text.indexOf(quote, searchFrom);
    if (idx === -1) break;
    const candidate = { start: idx, end: idx + quote.length };
    if (!firstMatch) firstMatch = candidate;
    if (isFree(candidate.start, candidate.end)) return candidate;
    searchFrom = idx + 1;
  }
  if (firstMatch) return firstMatch;

  // 2. Case-insensitive fallback
  const lowerText = text.toLowerCase();
  const lowerQuote = quote.toLowerCase();
  searchFrom = 0;
  while (searchFrom <= lowerText.length - lowerQuote.length) {
    const idx = lowerText.indexOf(lowerQuote, searchFrom);
    if (idx === -1) break;
    const candidate = { start: idx, end: idx + quote.length };
    if (!firstMatch) firstMatch = candidate;
    if (isFree(candidate.start, candidate.end)) return candidate;
    searchFrom = idx + 1;
  }
  return firstMatch;
}

/**
 * Anchors marks onto `text` and emits non-overlapping contiguous segments covering
 * 100% of `text` without altering any characters.
 */
export function buildMarkedSegments(text: string, marks: ScriptMarkItem[]): BuiltMarksResult {
  if (!text) {
    return { segments: [], anchoredMarkIds: new Set(), unanchoredMarks: [...marks] };
  }

  // Sort by priority so higher-severity / lecturer marks claim contested spans first
  const ranked = [...marks].sort((a, b) => {
    const sevDiff = SEVERITY_PRIORITY[b.severity] - SEVERITY_PRIORITY[a.severity];
    if (sevDiff !== 0) return sevDiff;
    if (a.source !== b.source) return a.source === 'lecturer' ? -1 : 1;
    return b.quote.length - a.quote.length;
  });

  const placed: Array<{ start: number; end: number; mark: ScriptMarkItem }> = [];
  const anchoredMarkIds = new Set<string>();
  const unanchoredMarks: ScriptMarkItem[] = [];

  for (const mark of ranked) {
    const range = findQuoteRange(text, mark.quote, placed);
    if (!range) {
      unanchoredMarks.push(mark);
      continue;
    }
    // Check overlap with already placed higher-priority marks
    const overlaps = placed.some((p) => range.start < p.end && range.end > p.start);
    if (overlaps) {
      // Keep it listed in unanchored/tray rather than corrupting text offsets
      unanchoredMarks.push(mark);
      continue;
    }
    placed.push({ start: range.start, end: range.end, mark });
    anchoredMarkIds.add(mark.id);
  }

  placed.sort((a, b) => a.start - b.start);

  const segments: MarkedSegment[] = [];
  let cursor = 0;
  for (const item of placed) {
    if (item.start > cursor) {
      segments.push({
        text: text.slice(cursor, item.start),
        start: cursor,
        end: item.start,
      });
    }
    segments.push({
      text: text.slice(item.start, item.end),
      start: item.start,
      end: item.end,
      markId: item.mark.id,
      severity: item.mark.severity,
      source: item.mark.source,
      status: item.mark.status,
    });
    cursor = item.end;
  }
  if (cursor < text.length) {
    segments.push({
      text: text.slice(cursor),
      start: cursor,
      end: text.length,
    });
  }

  return { segments, anchoredMarkIds, unanchoredMarks };
}

/**
 * Slices flat marked segments along newline boundaries for line-numbered display.
 */
export function sliceSegmentsByLines(text: string, segments: MarkedSegment[]): MarkedLine[] {
  const lines: MarkedLine[] = [];
  const rawLines = text.split('\n');
  let offset = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const rawText = rawLines[i];
    const start = offset;
    const end = start + rawText.length;
    offset = end + 1; // account for '\n'

    const lineSegs: MarkedSegment[] = [];
    for (const seg of segments) {
      if (seg.end <= start) continue;
      if (seg.start >= end) break;
      const sliceStart = Math.max(seg.start, start);
      const sliceEnd = Math.min(seg.end, end);
      if (sliceEnd > sliceStart) {
        lineSegs.push({
          ...seg,
          start: sliceStart,
          end: sliceEnd,
          text: text.slice(sliceStart, sliceEnd),
        });
      }
    }

    lines.push({
      lineNumber: i + 1,
      rawText,
      start,
      end,
      segments: lineSegs,
    });
  }

  return lines;
}

/**
 * Non-destructive AI feedback merge (Laras v1 parity):
 * - Empty lecturer field -> fills with AI text.
 * - Already contains the AI suggestion -> returns current text unchanged.
 * - Otherwise -> appends AI suggestion below lecturer's own notes with a blank line.
 */
export function mergeAiFeedback(
  current: string,
  aiSuggestion: string,
  maxLength = MAX_FEEDBACK_LENGTH
): string {
  const suggestion = aiSuggestion.trim();
  if (!suggestion) return current;
  const own = current.trim();
  if (!own) return suggestion.slice(0, maxLength);
  if (own.includes(suggestion)) return current;
  return `${current.trimEnd()}\n\n${suggestion}`.slice(0, maxLength);
}

export function countWords(text: string | undefined | null): number {
  const clean = (text ?? '').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).length;
}

/**
 * Extracts an inline language-learning correction (e.g. `Koreksi: einen Kaffee — Akkusativ...`
 * or `... → meinem Bruder`) so the inline popover can render the correction prominently
 * like the original Laras app.
 */
export function parseCorrectionComment(comment: string): {
  correction: string | null;
  explanation: string;
} {
  const trimmed = (comment ?? '').trim();
  if (!trimmed) return { correction: null, explanation: '' };

  const prefixMatch = trimmed.match(/^Koreksi\s*:\s*([^—\n]+?)(?:\s*[—–-]\s*([\s\S]+))?$/i);
  if (prefixMatch) {
    return {
      correction: prefixMatch[1].trim(),
      explanation: (prefixMatch[2] ?? '').trim(),
    };
  }

  return { correction: null, explanation: trimmed };
}

export function formatCorrectionComment(correction: string, note: string): string {
  const cleanCorr = correction.trim();
  const cleanNote = note.trim();
  if (cleanCorr && cleanNote) return `Koreksi: ${cleanCorr} — ${cleanNote}`;
  if (cleanCorr) return `Koreksi: ${cleanCorr}`;
  return cleanNote;
}

export interface AssignmentScoreStats {
  totalParticipants: number;
  collectedCount: number;
  collectionPct: number;
  gradedCount: number;
  releasedCount: number;
  averageScore: number | null;
  highestScore: number | null;
  lowestScore: number | null;
}

export function computeScoreStats(rows: AssignmentParticipantRow[]): AssignmentScoreStats {
  const totalParticipants = rows.length;
  let collectedCount = 0;
  let gradedCount = 0;
  let releasedCount = 0;
  const scores: number[] = [];

  for (const row of rows) {
    const sub = row.submission;
    if (!sub || sub.status === 'not_started' || sub.status === 'missing') continue;
    collectedCount++;
    if (sub.status === 'graded') {
      gradedCount++;
      if (sub.released) releasedCount++;
      if (typeof row.effectiveScore === 'number' && Number.isFinite(row.effectiveScore)) {
        scores.push(row.effectiveScore);
      }
    }
  }

  const collectionPct =
    totalParticipants > 0 ? Math.round((collectedCount / totalParticipants) * 100) : 0;

  if (scores.length === 0) {
    return {
      totalParticipants,
      collectedCount,
      collectionPct,
      gradedCount,
      releasedCount,
      averageScore: null,
      highestScore: null,
      lowestScore: null,
    };
  }

  const sum = scores.reduce((a, b) => a + b, 0);
  return {
    totalParticipants,
    collectedCount,
    collectionPct,
    gradedCount,
    releasedCount,
    averageScore: Math.round((sum / scores.length) * 10) / 10,
    highestScore: Math.max(...scores),
    lowestScore: Math.min(...scores),
  };
}
