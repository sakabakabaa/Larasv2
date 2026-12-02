import type { Assignment, RevisionRequest, Submission, SubmissionRevision } from '../types/lms';
import { buildInteractiveSubmissionPlainText } from './interactiveAssignment';

/**
 * Revision rounds. A submission has numbered revisions; the latest round keeps its live grade on
 * the submission itself, earlier rounds keep theirs in `revisions[n].grade`. A lecturer can ask for
 * a revision after a grade is released; each request grants exactly one extra attempt.
 */

export const MAX_REVISION_NOTE_LENGTH = 2000;

type RevisionSubmissionLike = Pick<
  Submission,
  'status' | 'released' | 'score' | 'overrideScore' | 'revisions' | 'revisionRequests' | 'extraAttempts'
>;

export function getOpenRevisionRequest(
  sub: Pick<Submission, 'revisionRequests'>
): RevisionRequest | undefined {
  return (sub.revisionRequests ?? []).find((r) => r.status === 'open');
}

export function effectiveAttemptLimit(allowedAttempts: number, extraAttempts: number | undefined): number {
  return allowedAttempts + Math.max(0, extraAttempts ?? 0);
}

export function hasCurrentGrade(sub: Pick<Submission, 'status' | 'score' | 'overrideScore'>): boolean {
  return sub.status === 'graded' && (sub.overrideScore ?? sub.score) !== undefined && (sub.overrideScore ?? sub.score) !== null;
}

/** A revision can be requested once the current round is graded and its grade is released. */
export function canRequestRevision(
  sub: RevisionSubmissionLike
): { ok: true } | { ok: false; reason: 'not_graded' | 'not_released' | 'already_open' } {
  if (getOpenRevisionRequest(sub)) return { ok: false, reason: 'already_open' };
  if (!hasCurrentGrade(sub)) return { ok: false, reason: 'not_graded' };
  if (!sub.released) return { ok: false, reason: 'not_released' };
  return { ok: true };
}

export function buildRevisionRequest(params: {
  id: string;
  now: string;
  note: string;
  dueAt?: string;
  basedOnRevision: number;
  requestedById?: string;
  requestedByName?: string;
}): RevisionRequest {
  return {
    id: params.id,
    requestedAt: params.now,
    requestedById: params.requestedById,
    requestedByName: params.requestedByName,
    note: params.note,
    ...(params.dueAt ? { dueAt: params.dueAt } : {}),
    basedOnRevision: params.basedOnRevision,
    status: 'open',
    source: 'lecturer',
  };
}

export function applyRevisionRequest(
  sub: Pick<Submission, 'revisionRequests' | 'extraAttempts'>,
  request: RevisionRequest
): { revisionRequests: RevisionRequest[]; extraAttempts: number } {
  return {
    revisionRequests: [...(sub.revisionRequests ?? []), request],
    extraAttempts: Math.max(0, sub.extraAttempts ?? 0) + 1,
  };
}

/** Cancelling an open request takes its extra attempt back (never below zero). */
export function cancelRevisionRequest(
  sub: Pick<Submission, 'revisionRequests' | 'extraAttempts'>,
  requestId: string
): { revisionRequests: RevisionRequest[]; extraAttempts: number } | null {
  const list = sub.revisionRequests ?? [];
  const target = list.find((r) => r.id === requestId);
  if (!target || target.status !== 'open') return null;
  return {
    revisionRequests: list.map((r) => (r.id === requestId ? { ...r, status: 'cancelled' as const } : r)),
    extraAttempts: Math.max(0, (sub.extraAttempts ?? 0) - 1),
  };
}

export interface FinalGrade {
  score: number;
  /** Revision number whose grade this is. */
  revision: number;
  /** True while a later revision is waiting to be graded: the score is from an earlier round. */
  provisional: boolean;
}

function gradedScore(g: { score?: number; overrideScore?: number } | undefined): number | undefined {
  if (!g) return undefined;
  const v = g.overrideScore ?? g.score;
  return typeof v === 'number' ? v : undefined;
}

/**
 * The grade that counts: the latest GRADED revision. While the latest revision is not graded yet,
 * the previous graded round counts as provisional so nobody drops to empty during a revision.
 */
export function getFinalGrade(
  sub: Pick<Submission, 'status' | 'score' | 'overrideScore' | 'revisions'>
): FinalGrade | undefined {
  const revisions: SubmissionRevision[] = sub.revisions ?? [];
  const latest = Math.max(revisions.length, 1);
  const current = hasCurrentGrade(sub) ? (sub.overrideScore ?? sub.score) : undefined;
  if (typeof current === 'number') return { score: current, revision: latest, provisional: false };
  for (let i = revisions.length - 2; i >= 0; i -= 1) {
    const prev = gradedScore(revisions[i]?.grade);
    if (prev !== undefined) return { score: prev, revision: revisions[i].version ?? i + 1, provisional: true };
  }
  return undefined;
}

export interface RoundView {
  version: number;
  submittedAt: string;
  text: string;
  attachmentName?: string;
  score?: number;
  feedback?: string;
  annotations: import('../types/lms').TextAnnotation[];
  graded: boolean;
  gradedByAi?: boolean;
  released: boolean;
  isLatest: boolean;
  source?: SubmissionRevision['source'];
}

function extractPlainStringsFromAnswers(
  answers: Record<string, unknown> | undefined | null
): string {
  if (!answers || typeof answers !== 'object') return '';
  const chunks: string[] = [];
  for (const val of Object.values(answers)) {
    if (typeof val === 'string' && val.trim()) {
      chunks.push(val.trim());
    } else if (Array.isArray(val)) {
      const items = val.map((v) => String(v ?? '').trim()).filter(Boolean);
      if (items.length > 0) chunks.push(items.join(' | '));
    } else if (val && typeof val === 'object') {
      const pairs = Object.entries(val as Record<string, unknown>)
        .map(([k, v]) => `${k} -> ${String(v ?? '').trim()}`)
        .filter((s) => !s.endsWith('-> '));
      if (pairs.length > 0) chunks.push(pairs.join('; '));
    }
  }
  return chunks.join('\n\n').trim();
}

function resolveRoundText(
  textResponse: string | undefined | null,
  attachmentText: string | undefined | null,
  elementAnswers: Record<string, unknown> | undefined | null,
  assignment?: (Pick<Assignment, 'elements'> & Partial<Pick<Assignment, 'activities'>>) | null
): string {
  if (typeof textResponse === 'string' && textResponse.trim().length > 0) {
    return textResponse;
  }
  if (typeof attachmentText === 'string' && attachmentText.trim().length > 0) {
    return attachmentText;
  }
  if (elementAnswers && typeof elementAnswers === 'object') {
    if (Array.isArray(assignment?.elements) && assignment.elements.length > 0) {
      const built = buildInteractiveSubmissionPlainText(
        assignment.elements,
        elementAnswers,
        assignment.activities
      );
      if (built.trim().length > 0) return built;
    }
    const fallback = extractPlainStringsFromAnswers(elementAnswers);
    if (fallback.length > 0) return fallback;
  }
  return textResponse ?? attachmentText ?? '';
}

/**
 * One entry per revision round. The latest round reads its live grade from the submission itself,
 * earlier rounds from their archived grade.
 */
export function listRevisionRounds(
  sub: Pick<
    Submission,
    | 'revisions'
    | 'textResponse'
    | 'attachmentText'
    | 'status'
    | 'score'
    | 'overrideScore'
    | 'feedback'
    | 'annotations'
    | 'released'
    | 'gradedByAi'
    | 'submittedAt'
  > &
    Partial<Pick<Submission, 'elementAnswers' | 'attachmentName'>>,
  assignment?: (Pick<Assignment, 'elements'> & Partial<Pick<Assignment, 'activities'>>) | null
): RoundView[] {
  const revisions = sub.revisions ?? [];
  return revisions.map((rev, idx) => {
    const isLatest = idx === revisions.length - 1;
    if (isLatest) {
      const graded = hasCurrentGrade(sub);
      return {
        version: rev.version,
        submittedAt: rev.submittedAt,
        text: resolveRoundText(
          sub.textResponse ?? rev.textResponse,
          sub.attachmentText ?? rev.attachmentText,
          sub.elementAnswers ?? rev.elementAnswers,
          assignment
        ),
        attachmentName: sub.attachmentName ?? rev.attachmentName,
        score: graded ? (sub.overrideScore ?? sub.score) : undefined,
        feedback: sub.feedback,
        annotations: sub.annotations ?? [],
        graded,
        gradedByAi: Boolean(sub.gradedByAi),
        released: Boolean(sub.released),
        isLatest,
        source: rev.source,
      };
    }
    const g = rev.grade;
    return {
      version: rev.version,
      submittedAt: rev.submittedAt,
      text: resolveRoundText(
        rev.textResponse,
        rev.attachmentText,
        rev.elementAnswers,
        assignment
      ),
      attachmentName: rev.attachmentName,
      score: g ? (g.overrideScore ?? g.score) : undefined,
      feedback: g?.feedback,
      annotations: g?.annotations ?? [],
      graded: Boolean(g) && (g?.overrideScore ?? g?.score) !== undefined,
      gradedByAi: Boolean(g?.gradedByAi),
      released: Boolean(g?.released),
      isLatest,
      source: rev.source,
    };
  });
}

export interface TextSegment {
  text: string;
  annotation?: import('../types/lms').TextAnnotation;
}

/** Splits a text into plain and annotated pieces: each quote marks its first free occurrence. */
export function segmentTextWithAnnotations(
  text: string,
  annotations: import('../types/lms').TextAnnotation[]
): TextSegment[] {
  const spans: { start: number; end: number; annotation: import('../types/lms').TextAnnotation }[] = [];
  for (const ann of annotations) {
    if (!ann.quote) continue;
    let from = 0;
    while (from <= text.length) {
      const start = text.indexOf(ann.quote, from);
      if (start < 0) break;
      const end = start + ann.quote.length;
      if (!spans.some((s) => start < s.end && end > s.start)) {
        spans.push({ start, end, annotation: ann });
        break;
      }
      from = start + 1;
    }
  }
  spans.sort((a, b) => a.start - b.start);
  const out: TextSegment[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) out.push({ text: text.slice(cursor, span.start) });
    out.push({ text: text.slice(span.start, span.end), annotation: span.annotation });
    cursor = span.end;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor) });
  return out.length > 0 ? out : [{ text }];
}
