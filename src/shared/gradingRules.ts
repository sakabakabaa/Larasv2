import type {
  AIDraftEvaluation,
  AIDraftFinding,
  AIDraftRubricSuggestion,
  ActivityElement,
  AnnotationSeverity,
  Assignment,
  BatchAiConfidenceLevel,
  BatchAiReviewFlag,
  BatchAiSuggestionReviewStatus,
  RubricCriterion,
  StudentProfile,
  Submission,
} from '../types/lms';
import { t } from '../i18n/store';
import {
  filterBySection,
  sortParticipants,
  type PenilaianSortKey,
  type SectionSelection,
} from './penilaianSort';

/**
 * Deterministic 64-bit FNV-1a hex hash that runs identically on Node and browsers
 * (no async SubtleCrypto dependency) for submission text & rubric staleness checks.
 */
export function deterministicHashHex(input: string): string {
  let h1 = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < input.length; i++) {
    h1 ^= BigInt(input.charCodeAt(i));
    h1 = (h1 * prime) & mask;
  }
  return h1.toString(16).padStart(16, '0');
}

export function computeSubmissionContentHash(input: {
  textResponse?: string | null;
  attachmentText?: string | null;
  attachmentName?: string | null;
  linkUrl?: string | null;
  elementAnswers?: Record<string, unknown> | null;
}): string {
  const canonicalAnswers =
    input.elementAnswers && typeof input.elementAnswers === 'object'
      ? Object.keys(input.elementAnswers)
          .sort()
          .reduce<Record<string, unknown>>((acc, key) => {
            acc[key] = input.elementAnswers![key];
            return acc;
          }, {})
      : undefined;
  const canonical = JSON.stringify({
    text: (input.textResponse ?? '').trim().replace(/\r\n/g, '\n'),
    attachmentText: (input.attachmentText ?? '').trim().replace(/\r\n/g, '\n'),
    attachmentName: (input.attachmentName ?? '').trim(),
    linkUrl: (input.linkUrl ?? '').trim(),
    ...(canonicalAnswers ? { elementAnswers: canonicalAnswers } : {}),
  });
  return deterministicHashHex(`sub:${canonical}`);
}

export function computeRubricHash(rubric: RubricCriterion[] | undefined | null): string {
  const list = Array.isArray(rubric) ? rubric : [];
  const canonical = JSON.stringify(
    list.map((c) => ({
      id: c.id,
      title: (c.title ?? '').trim(),
      maxPoints: Number(c.maxPoints ?? 0),
    }))
  );
  return deterministicHashHex(`rubric:${canonical}`);
}

export type StaleReason =
  | 'invalid_timestamp'
  | 'revision_changed'
  | 'text_changed'
  | 'rubric_changed';

export interface StaleEvaluationResult {
  stale: boolean;
  reasons: StaleReason[];
}

export function evaluateAiDraftStaleness(params: {
  draft: AIDraftEvaluation | null | undefined;
  submissionRevisionCount: number;
  currentContentHash?: string;
  currentRubricHash?: string;
  rubricUpdatedAt?: Date | string | null;
  now?: Date;
}): StaleEvaluationResult {
  const { draft, submissionRevisionCount, currentContentHash, currentRubricHash } = params;
  if (!draft) return { stale: false, reasons: [] };

  const reasons: StaleReason[] = [];
  const nowMs = (params.now ?? new Date()).getTime();
  const generatedMs = Date.parse(String(draft.generatedAt ?? ''));

  if (!Number.isFinite(generatedMs) || generatedMs > nowMs + 5_000) {
    reasons.push('invalid_timestamp');
  }

  if (
    typeof draft.generatedForRevision !== 'number' ||
    !Number.isFinite(draft.generatedForRevision) ||
    draft.generatedForRevision !== submissionRevisionCount
  ) {
    reasons.push('revision_changed');
  }

  if (draft.contentHash && currentContentHash && draft.contentHash !== currentContentHash) {
    reasons.push('text_changed');
  }

  // Use assignment updatedAt fallback ONLY when the draft has no rubricHash; when rubricHash exists, compare hashes only.
  if (draft.rubricHash) {
    if (currentRubricHash && draft.rubricHash !== currentRubricHash) {
      reasons.push('rubric_changed');
    }
  } else if (params.rubricUpdatedAt) {
    const rubricMs =
      params.rubricUpdatedAt instanceof Date
        ? params.rubricUpdatedAt.getTime()
        : Date.parse(String(params.rubricUpdatedAt));
    if (Number.isFinite(rubricMs) && Number.isFinite(generatedMs) && generatedMs < rubricMs) {
      reasons.push('rubric_changed');
    }
  }

  return { stale: reasons.length > 0, reasons };
}

export interface ScoreValidationResult {
  ok: boolean;
  error?: string;
}

export function validateNumericScore(
  score: unknown,
  maxPoints: number,
  label = 'Score'
): ScoreValidationResult {
  if (typeof score !== 'number' || !Number.isFinite(score)) {
    return { ok: false, error: `${label} must be a valid number.` };
  }
  if (!Number.isInteger(score)) {
    return { ok: false, error: `${label} must be a whole number.` };
  }
  if (score < 0 || score > maxPoints) {
    return {
      ok: false,
      error: `${label} must be between 0 and ${maxPoints}.`,
    };
  }
  return { ok: true };
}

export function validateRubricAndTotal(params: {
  score: number;
  rubric: RubricCriterion[];
  rubricScores?: Record<string, number> | null;
  maxPoints: number;
  requireAllCriteria: boolean;
}): ScoreValidationResult {
  const base = validateNumericScore(params.score, params.maxPoints, 'Score');
  if (!base.ok) return base;

  const rubric = params.rubric ?? [];
  if (rubric.length === 0) return { ok: true };

  const supplied = params.rubricScores ?? {};
  const suppliedKeys = Object.keys(supplied);

  if (suppliedKeys.length === 0) {
    if (params.requireAllCriteria) {
      return {
        ok: false,
        error: 'Every rubric criterion must be scored before publishing.',
      };
    }
    return { ok: true };
  }

  const criterionById = new Map(rubric.map((c) => [c.id, c]));
  for (const key of suppliedKeys) {
    const crit = criterionById.get(key);
    if (!crit) {
      return { ok: false, error: `Unknown rubric criterion: ${key}.` };
    }
    const pts = supplied[key];
    if (typeof pts !== 'number' || !Number.isFinite(pts)) {
      return { ok: false, error: `Score for "${crit.title}" must be a valid number.` };
    }
    if (!Number.isInteger(pts)) {
      return { ok: false, error: `Score for "${crit.title}" must be a whole number.` };
    }
    if (pts < 0 || pts > crit.maxPoints) {
      return {
        ok: false,
        error: `Score for "${crit.title}" must be between 0 and ${crit.maxPoints}.`,
      };
    }
  }

  const missingCriteria = rubric.filter((c) => supplied[c.id] === undefined);
  if (missingCriteria.length > 0) {
    if (params.requireAllCriteria) {
      return {
        ok: false,
        error: `Missing score for rubric criteria: ${missingCriteria.map((c) => c.title).join(', ')}.`,
      };
    }
    return { ok: true };
  }

  const sum = rubric.reduce((acc, c) => acc + Number(supplied[c.id] ?? 0), 0);
  if (Math.abs(sum - params.score) > 0.001) {
    return {
      ok: false,
      error: `Rubric criteria sum (${sum}) must equal total score (${params.score}).`,
    };
  }

  return { ok: true };
}

export function computeLiveSessionMaxPoints(elements: ActivityElement[] | undefined | null): number {
  const list = Array.isArray(elements) ? elements : [];
  const total = list.reduce((acc, el) => acc + (Number.isFinite(el.points) ? Math.max(0, el.points) : 0), 0);
  return total > 0 ? total : 100;
}

export function normalizeFindingSeverity(value: unknown): AnnotationSeverity {
  if (value === 'major' || value === 'positive' || value === 'minor') return value;
  return 'minor';
}

export function countDraftFindings(draft: AIDraftEvaluation | null | undefined): {
  total: number;
  pending: number;
  approved: number;
  edited: number;
  rejected: number;
} {
  const findings = draft?.findings ?? [];
  let pending = 0;
  let approved = 0;
  let edited = 0;
  let rejected = 0;
  for (const f of findings) {
    if (f.status === 'pending') pending++;
    else if (f.status === 'approved') approved++;
    else if (f.status === 'edited') edited++;
    else if (f.status === 'rejected') rejected++;
  }
  return { total: findings.length, pending, approved, edited, rejected };
}

export function hasPendingAiFindings(draft: AIDraftEvaluation | null | undefined): boolean {
  return countDraftFindings(draft).pending > 0;
}

export function buildFeedbackFromApprovedFindings(draft: AIDraftEvaluation | null | undefined): string {
  if (!draft) return '';
  const findings = draft.findings ?? [];
  const accepted = findings.filter((f) => f.status === 'approved' || f.status === 'edited');
  const lines: string[] = [];
  if (draft.summaryFeedback?.trim()) {
    lines.push(draft.summaryFeedback.trim());
  }
  if (accepted.length > 0) {
    lines.push('');
    lines.push('Catatan terverifikasi:');
    for (const f of accepted) {
      const note = (f.status === 'edited' && f.editedComment?.trim() ? f.editedComment.trim() : f.comment).trim();
      const prefix = f.quote?.trim() ? `"${f.quote.trim()}" — ` : '';
      lines.push(`• ${prefix}${note}`);
    }
  }
  return lines.join('\n').trim();
}

function findingMatchKey(f: { quote?: string; comment?: string }): string {
  const q = (f.quote ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (q.length >= 6) return `q:${q}`;
  return `c:${(f.comment ?? '').trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

export function rubricScoresEqual(
  a: Record<string, number> | null | undefined,
  b: Record<string, number> | null | undefined
): boolean {
  const keysA = Object.keys(a ?? {}).filter((k) => a?.[k] !== undefined).sort();
  const keysB = Object.keys(b ?? {}).filter((k) => b?.[k] !== undefined).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i];
    if (k !== keysB[i]) return false;
    if ((a as Record<string, number>)[k] !== (b as Record<string, number>)[k]) return false;
  }
  return true;
}

/**
 * Regenerating an AI draft preserves any saved lecturer decisions on matching findings
 * and keeps previously flagged missedErrors intact.
 */
export function mergeDraftPreservingLecturerDecisions(
  previous: AIDraftEvaluation | null | undefined,
  incoming: AIDraftEvaluation,
  currentSubmissionText?:
    | string
    | {
        textResponse?: string | null;
        attachmentText?: string | null;
        elementAnswers?: Record<string, unknown> | null;
      }
): AIDraftEvaluation {
  if (!previous) return incoming;

  const hasTextContext = currentSubmissionText !== undefined;
  const textSubmission =
    typeof currentSubmissionText === 'string'
      ? { textResponse: currentSubmissionText, attachmentText: null, elementAnswers: null }
      : currentSubmissionText ?? { textResponse: null, attachmentText: null, elementAnswers: null };
  const isQuoteInCurrentText = (quote?: string): boolean => {
    if (!hasTextContext) return true;
    const trimmed = (quote ?? '').trim();
    return isAnnotationQuoteInSubmission(trimmed, textSubmission);
  };

  const prevDecisions = new Map<string, AIDraftFinding>();
  for (const f of previous.findings ?? []) {
    if (f.status !== 'pending' && isQuoteInCurrentText(f.quote)) {
      prevDecisions.set(findingMatchKey(f), f);
    }
  }

  const mergedFindings: AIDraftFinding[] = (incoming.findings ?? []).map((f) => {
    const matched = prevDecisions.get(findingMatchKey(f));
    if (!matched) return f;
    return {
      ...f,
      status: matched.status,
      editedComment: matched.editedComment,
    };
  });

  // Carry forward approved/edited findings (including lecturer-authored manual findings)
  // that the new AI run omitted ONLY when their quote still appears as an exact substring
  // of textResponse alone OR attachmentText alone; drop any whose quote no longer appears.
  const incomingKeys = new Set(mergedFindings.map((f) => findingMatchKey(f)));
  for (const prevF of previous.findings ?? []) {
    if (
      (prevF.status === 'approved' || prevF.status === 'edited') &&
      !incomingKeys.has(findingMatchKey(prevF)) &&
      isQuoteInCurrentText(prevF.quote)
    ) {
      mergedFindings.push(prevF);
    }
  }

  const mergedMissed = Array.from(
    new Set([...(previous.missedErrors ?? []), ...(incoming.missedErrors ?? [])])
  );

  const hasPending = mergedFindings.some((f) => f.status === 'pending');

  return {
    ...incoming,
    findings: mergedFindings,
    missedErrors: mergedMissed,
    approved: mergedFindings.length > 0 ? !hasPending : incoming.approved,
  };
}

export interface PublishReadinessResult {
  ready: boolean;
  reasons: string[];
  isStale: boolean;
  staleReasons: StaleReason[];
  pendingFindingsCount: number;
}

export function checkSubmissionPublishReadiness(params: {
  submission: {
    score?: number | null;
    overrideScore?: number | null;
    rubricScores?: Record<string, number> | null;
    revisions?: unknown[] | null;
    textResponse?: string | null;
    elementAnswers?: Record<string, unknown> | null;
    attachmentText?: string | null;
    attachmentName?: string | null;
    linkUrl?: string | null;
    aiDraft?: AIDraftEvaluation | null;
  };
  assignment: {
    points: number;
    rubric: RubricCriterion[];
    updatedAt?: Date | string | null;
    rubricHash?: string;
  };
  approvePendingFindings?: boolean;
  now?: Date;
}): PublishReadinessResult {
  const { submission, assignment } = params;
  const reasons: string[] = [];

  const hasOverride =
    submission.overrideScore !== undefined && submission.overrideScore !== null;
  const effectiveScore = hasOverride ? submission.overrideScore : submission.score;

  if (effectiveScore === undefined || effectiveScore === null || !Number.isFinite(effectiveScore)) {
    reasons.push('Score is not set.');
  } else {
    const scoreCheck = validateNumericScore(effectiveScore, assignment.points, 'Score');
    if (!scoreCheck.ok && scoreCheck.error) reasons.push(scoreCheck.error);
  }

  // Override never waives the base grade or "all criteria scored" for the base grade.
  if (hasOverride) {
    if (submission.score === undefined || submission.score === null || !Number.isFinite(submission.score)) {
      reasons.push('Base grade score must be set before releasing.');
    } else {
      const baseScoreCheck = validateNumericScore(submission.score, assignment.points, 'Base score');
      if (!baseScoreCheck.ok && baseScoreCheck.error) reasons.push(baseScoreCheck.error);
    }
  }

  const rubric = assignment.rubric ?? [];
  if (rubric.length > 0) {
    const baseScore = submission.score ?? Number.NaN;
    if (Number.isFinite(baseScore)) {
      const rubricCheck = validateRubricAndTotal({
        score: baseScore,
        rubric,
        rubricScores: submission.rubricScores,
        maxPoints: assignment.points,
        requireAllCriteria: true,
      });
      if (!rubricCheck.ok && rubricCheck.error) reasons.push(rubricCheck.error);
    }
  }

  const draft = submission.aiDraft ?? null;
  const currentContentHash = computeSubmissionContentHash({
    textResponse: submission.textResponse,
    attachmentText: submission.attachmentText,
    attachmentName: submission.attachmentName,
    linkUrl: submission.linkUrl,
    elementAnswers: submission.elementAnswers,
  });
  const currentRubricHash = assignment.rubricHash ?? computeRubricHash(rubric);
  const staleEval = evaluateAiDraftStaleness({
    draft,
    submissionRevisionCount: Array.isArray(submission.revisions) ? submission.revisions.length : 0,
    currentContentHash,
    currentRubricHash,
    rubricUpdatedAt: assignment.updatedAt,
    now: params.now,
  });

  if (staleEval.stale) {
    reasons.push('AI draft is stale because the submission or rubric changed. Regenerate it before releasing.');
  }

  const pendingFindingsCount = countDraftFindings(draft).pending;
  if (pendingFindingsCount > 0 && !params.approvePendingFindings) {
    reasons.push(
      `${pendingFindingsCount} AI finding(s) are still pending review. Approve, edit, or reject them before publishing.`
    );
  }

  return {
    ready: reasons.length === 0,
    reasons,
    isStale: staleEval.stale,
    staleReasons: staleEval.reasons,
    pendingFindingsCount,
  };
}

/**
 * Stable UI codes for the publish/score validation messages above. The English
 * strings remain the server/API output (tests and responses assert them verbatim);
 * the UI translates by code via `t('grading.issue.<code>', params)` and falls
 * back to the raw message when `describeGradingMessage` returns null.
 */
export type GradingIssueCode =
  | 'scoreNotSet'
  | 'baseScoreRequired'
  | 'rubricAllRequired'
  | 'aiDraftStale'
  | 'aiFindingsPending'
  | 'scoreInvalid'
  | 'scoreNotWhole'
  | 'scoreOutOfRange'
  | 'baseScoreInvalid'
  | 'baseScoreNotWhole'
  | 'baseScoreOutOfRange'
  | 'overrideScoreInvalid'
  | 'overrideScoreNotWhole'
  | 'overrideScoreOutOfRange'
  | 'criterionScoreInvalid'
  | 'criterionScoreNotWhole'
  | 'criterionScoreOutOfRange'
  | 'rubricUnknown'
  | 'rubricMissing'
  | 'rubricSumMismatch';

export interface GradingIssueMatch {
  code: GradingIssueCode;
  params?: Record<string, string | number>;
}

const EXACT_GRADING_ISSUES: ReadonlyArray<readonly [string, GradingIssueCode]> = [
  ['Score is not set.', 'scoreNotSet'],
  ['Base grade score must be set before releasing.', 'baseScoreRequired'],
  ['Every rubric criterion must be scored before publishing.', 'rubricAllRequired'],
  [
    'AI draft is stale because the submission or rubric changed. Regenerate it before releasing.',
    'aiDraftStale',
  ],
];

const PATTERN_GRADING_ISSUES: ReadonlyArray<readonly [RegExp, GradingIssueCode, readonly string[]]> = [
  [/^(\d+) AI finding\(s\) are still pending review\. Approve, edit, or reject them before publishing\.$/, 'aiFindingsPending', ['count']],
  [/^Score must be a valid number\.$/, 'scoreInvalid', []],
  [/^Score must be a whole number\.$/, 'scoreNotWhole', []],
  [/^Score must be between 0 and (.+)\.$/, 'scoreOutOfRange', ['max']],
  [/^Base score must be a valid number\.$/, 'baseScoreInvalid', []],
  [/^Base score must be a whole number\.$/, 'baseScoreNotWhole', []],
  [/^Base score must be between 0 and (.+)\.$/, 'baseScoreOutOfRange', ['max']],
  [/^Override score must be a valid number\.$/, 'overrideScoreInvalid', []],
  [/^Override score must be a whole number\.$/, 'overrideScoreNotWhole', []],
  [/^Override score must be between 0 and (.+)\.$/, 'overrideScoreOutOfRange', ['max']],
  [/^Score for "(.*)" must be a valid number\.$/, 'criterionScoreInvalid', ['title']],
  [/^Score for "(.*)" must be a whole number\.$/, 'criterionScoreNotWhole', ['title']],
  [/^Score for "(.*)" must be between 0 and (.+)\.$/, 'criterionScoreOutOfRange', ['title', 'max']],
  [/^Unknown rubric criterion: (.+)\.$/, 'rubricUnknown', ['key']],
  [/^Missing score for rubric criteria: (.+)\.$/, 'rubricMissing', ['titles']],
  [/^Rubric criteria sum \((.+)\) must equal total score \((.+)\)\.$/, 'rubricSumMismatch', ['sum', 'total']],
];

/** Maps a server validation/blocker message to its UI code and params, or null if unknown. */
export function describeGradingMessage(message: string): GradingIssueMatch | null {
  const exact = EXACT_GRADING_ISSUES.find(([text]) => text === message);
  if (exact) return { code: exact[1] };
  for (const [pattern, code, names] of PATTERN_GRADING_ISSUES) {
    const match = pattern.exec(message);
    if (!match) continue;
    const params: Record<string, string | number> = {};
    names.forEach((name, index) => {
      const raw = match[index + 1] ?? '';
      params[name] = /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
    });
    return { code, params };
  }
  return null;
}

export const DEFAULT_COURSE_TIMEZONE = 'Asia/Jakarta';

const warnedInvalidTimeZones = new Set<string>();

export function getCourseTimeZone(): string {
  const envTz =
    typeof process !== 'undefined' && process.env ? process.env.LIVE_CLASS_TZ : undefined;
  const trimmed = envTz && envTz.trim() ? envTz.trim() : '';
  if (!trimmed) return DEFAULT_COURSE_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: trimmed });
    return trimmed;
  } catch {
    if (!warnedInvalidTimeZones.has(trimmed)) {
      warnedInvalidTimeZones.add(trimmed);
      console.warn(
        `[gradingRules] Invalid LIVE_CLASS_TZ "${trimmed}"; falling back to "${DEFAULT_COURSE_TIMEZONE}".`
      );
    }
    return DEFAULT_COURSE_TIMEZONE;
  }
}

export function zonedDateTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone = getCourseTimeZone()
): Date | null {
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute);
  let candidate = desiredUtc;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    for (let i = 0; i < 3; i++) {
      const parts = Object.fromEntries(
        formatter.formatToParts(new Date(candidate)).map((part) => [part.type, part.value])
      );
      const represented = Date.UTC(
        Number(parts.year),
        Number(parts.month) - 1,
        Number(parts.day),
        Number(parts.hour),
        Number(parts.minute)
      );
      const delta = desiredUtc - represented;
      candidate += delta;
      if (!delta) break;
    }
  } catch {
    return null;
  }
  return new Date(candidate);
}

/**
 * Parses an assignment dueDate (YYYY-MM-DD) + dueTime ("HH:MM" or "h:mm AM/PM")
 * in the fixed course timezone (Asia/Jakarta / LIVE_CLASS_TZ), independent of process TZ.
 * Strictly validates hour/minute bounds; if dueTime is missing or unparseable, falls
 * back to end of day 23:59 in the course timezone.
 */
export function parseAssignmentDeadline(
  dueDate: string,
  dueTime?: string | null,
  timeZone = getCourseTimeZone()
): Date | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dueDate ?? '').trim());
  if (!dateMatch) return null;
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);

  // Fallback for missing or unparseable dueTime: end of day 23:59 in course timezone.
  let hours = 23;
  let minutes = 59;
  const rawTime = (dueTime ?? '').trim();
  const ampmMatch = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(rawTime);
  const h24Match = /^(\d{1,2}):(\d{2})$/.exec(rawTime);

  if (ampmMatch) {
    const h = Number(ampmMatch[1]);
    const m = Number(ampmMatch[2]);
    if (h >= 1 && h <= 12 && m >= 0 && m <= 59) {
      const meridiem = ampmMatch[3].toUpperCase();
      hours = (h % 12) + (meridiem === 'PM' ? 12 : 0);
      minutes = m;
    }
  } else if (h24Match) {
    const h = Number(h24Match[1]);
    const m = Number(h24Match[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      hours = h;
      minutes = m;
    }
  }

  const minuteInstant = zonedDateTimeToUtc(year, month, day, hours, minutes, timeZone);
  if (!minuteInstant) return null;
  return new Date(minuteInstant.getTime() + 59_999);
}

export function computeSubmissionIsLate(
  dueDate: string,
  dueTime: string | undefined | null,
  now = new Date()
): boolean {
  const deadline = parseAssignmentDeadline(dueDate, dueTime);
  if (!deadline) return false;
  return now.getTime() > deadline.getTime();
}

// ==========================================
// G3. WORKSPACE PARTICIPANT FILTERS, SORT & SUMMARY
// ==========================================
/** Studio filters by item type (assignments / live attempts):
 * `needs_grading`: submitted status / submitted without a finite score.
 * `graded`: any graded submission / any scored attempt (draft + published).
 * `draft`, `published`: split graded work by submission release / session release.
 * `ready_to_approve`: assignment publish-readiness / draft from a completed session.
 * `pending_ai`, `late`, and `not_submitted` match assignments only.
 */
export type GradingQueueFilter =
  | 'all'
  | 'needs_grading'
  | 'draft'
  | 'published'
  | 'pending_ai'
  | 'ready_to_approve'
  | 'graded'
  | 'late'
  | 'not_submitted';

/** Legacy keys ('name', 'grade', 'newest') are kept; new code uses PenilaianSortKey values. */
export type GradingQueueSort = 'name' | 'grade' | 'newest' | PenilaianSortKey;

const LEGACY_SORT_KEYS: Record<'name' | 'grade' | 'newest', PenilaianSortKey> = {
  name: 'name-asc',
  grade: 'score-desc',
  newest: 'newest',
};

export interface AssignmentParticipantRow {
  student: StudentProfile;
  submission: Submission | null;
  assignment: Assignment;
  readiness: PublishReadinessResult | null;
  hasPendingAi: boolean;
  isReadyToPublish: boolean;
  isGraded: boolean;
  isLate: boolean;
  effectiveScore: number | null;
  submittedTimestamp: number;
}

export function buildAssignmentParticipants(params: {
  assignment: Assignment;
  students: StudentProfile[];
  submissions: Submission[];
}): AssignmentParticipantRow[] {
  const subByStudent = new Map<string, Submission>();
  for (const s of params.submissions) {
    if (s.assignmentId === params.assignment.id) {
      subByStudent.set(s.studentId, s);
    }
  }

  return params.students.map((student) => {
    const submission = subByStudent.get(student.id) ?? null;
    const readiness = submission
      ? checkSubmissionPublishReadiness({ submission, assignment: params.assignment })
      : null;

    const effectiveScore = submission
      ? (submission.overrideScore ?? submission.score ?? null)
      : null;
    const hasSubmission =
      submission !== null && (submission.status === 'submitted' || submission.status === 'graded');
    const isGraded = submission?.status === 'graded';
    const pendingFindings = countDraftFindings(submission?.aiDraft).pending;
    const hasPendingAi =
      hasSubmission &&
      !submission.released &&
      (!submission.aiDraft || pendingFindings > 0 || Boolean(readiness?.isStale));
    const isReadyToPublish =
      Boolean(submission) &&
      submission!.status === 'graded' &&
      !submission!.released &&
      Boolean(readiness?.ready);
    const isLate = Boolean(submission?.isLate);

    let submittedTimestamp = 0;
    if (submission?.submittedAt) {
      const parsed = Date.parse(submission.submittedAt);
      submittedTimestamp = Number.isFinite(parsed)
        ? parsed
        : (submission.revisions?.length ?? 1) * 1000;
    }

    return {
      student,
      submission,
      assignment: params.assignment,
      readiness,
      hasPendingAi,
      isReadyToPublish,
      isGraded,
      isLate,
      effectiveScore,
      submittedTimestamp,
    };
  });
}

export function filterAndSortParticipants(
  rows: AssignmentParticipantRow[],
  options: {
    filter: GradingQueueFilter;
    search: string;
    sort: GradingQueueSort;
    /** Class filter: 'all' (default), 'unassigned' or a class id. */
    section?: SectionSelection;
  }
): AssignmentParticipantRow[] {
  const query = options.search.trim().toLowerCase();
  const inSection = filterBySection(
    rows.map((row) => ({ row, sectionId: row.student.sectionId ?? null })),
    options.section ?? 'all'
  ).map((item) => item.row);
  const filtered = inSection.filter((row) => {
    if (query) {
      const matchName = row.student.name.toLowerCase().includes(query);
      const matchNim = (row.student.nim ?? '').toLowerCase().includes(query);
      if (!matchName && !matchNim) return false;
    }

    switch (options.filter) {
      case 'pending_ai':
        return row.hasPendingAi;
      case 'ready_to_approve':
        return row.isReadyToPublish;
      case 'graded':
        return row.isGraded;
      case 'needs_grading':
        return row.submission?.status === 'submitted';
      case 'draft':
        return row.isGraded && !row.submission?.released;
      case 'published':
        return row.isGraded && Boolean(row.submission?.released);
      case 'late':
        return row.isLate;
      case 'not_submitted':
        return (
          !row.submission ||
          row.submission.status === 'not_started' ||
          row.submission.status === 'missing'
        );
      case 'all':
      default:
        return true;
    }
  });

  const key: PenilaianSortKey =
    options.sort === 'name' || options.sort === 'grade' || options.sort === 'newest'
      ? LEGACY_SORT_KEYS[options.sort]
      : options.sort;
  const sortable = filtered.map((row) => ({
    row,
    name: row.student.name,
    nim: row.student.nim,
    score: row.effectiveScore,
    submittedAt: row.submittedTimestamp > 0 ? row.submittedTimestamp : null,
  }));
  return sortParticipants(sortable, key).map((item) => item.row);
}

export interface WorkspaceSummaryCounts {
  total: number;
  graded: number;
  pending: number;
  late: number;
  ready: number;
  notSubmitted: number;
}

export function computeWorkspaceSummary(rows: AssignmentParticipantRow[]): WorkspaceSummaryCounts {
  let graded = 0;
  let pending = 0;
  let late = 0;
  let ready = 0;
  let notSubmitted = 0;

  for (const row of rows) {
    if (
      !row.submission ||
      row.submission.status === 'not_started' ||
      row.submission.status === 'missing'
    ) {
      notSubmitted++;
      continue;
    }
    if (row.isGraded) graded++;
    else pending++;
    if (row.isLate) late++;
    if (row.isReadyToPublish) ready++;
  }

  return {
    total: rows.length,
    graded,
    pending,
    late,
    ready,
    notSubmitted,
  };
}

// ==========================================
// G4. WAVE-OF-3 BULK RUNNER (WITH ABORT)
// ==========================================
export interface WaveProgress {
  completed: number;
  total: number;
  succeeded: number;
  failed: number;
  cancelled: boolean;
}

export async function runInWaves<T>(
  items: T[],
  waveSize: number,
  worker: (item: T, signal: AbortSignal) => Promise<void>,
  options?: {
    signal?: AbortSignal;
    onProgress?: (progress: WaveProgress) => void;
  }
): Promise<{
  succeeded: number;
  failed: number;
  cancelled: boolean;
  errors: Array<{ item: T; message: string }>;
}> {
  const safeWaveSize = Math.max(1, Math.floor(waveSize));
  let completed = 0;
  let succeeded = 0;
  let failed = 0;
  const errors: Array<{ item: T; message: string }> = [];
  const controller = new AbortController();
  const signal = options?.signal ?? controller.signal;

  const notify = (cancelled: boolean) => {
    options?.onProgress?.({
      completed,
      total: items.length,
      succeeded,
      failed,
      cancelled,
    });
  };

  notify(false);

  for (let i = 0; i < items.length; i += safeWaveSize) {
    if (signal.aborted) {
      notify(true);
      return { succeeded, failed, cancelled: true, errors };
    }
    const wave = items.slice(i, i + safeWaveSize);
    await Promise.all(
      wave.map(async (item) => {
        if (signal.aborted) return;
        try {
          await worker(item, signal);
          succeeded++;
        } catch (err) {
          if (signal.aborted) return;
          failed++;
          errors.push({
            item,
            message: err instanceof Error ? err.message : t('grading.batch.requestFailed'),
          });
        } finally {
          if (!signal.aborted) {
            completed++;
            notify(false);
          }
        }
      })
    );
  }

  const cancelled = signal.aborted;
  notify(cancelled);
  return { succeeded, failed, cancelled, errors };
}

// ==========================================
// G9. STATE MACHINE TRANSITION GUARDS
// ==========================================
export const ALLOWED_RECOMMENDATION_TRANSITIONS: Record<
  'pending' | 'approved' | 'dismissed',
  ReadonlyArray<'pending' | 'approved' | 'dismissed'>
> = {
  pending: ['approved', 'dismissed'],
  approved: [],
  dismissed: [],
};

export const ALLOWED_AGENT_TASK_TRANSITIONS: Record<
  'running' | 'awaiting_approval' | 'approved' | 'discarded',
  ReadonlyArray<'running' | 'awaiting_approval' | 'approved' | 'discarded'>
> = {
  running: ['awaiting_approval', 'discarded'],
  awaiting_approval: ['approved', 'discarded'],
  approved: [],
  discarded: [],
};

export function isRecommendationTransitionAllowed(
  from: 'pending' | 'approved' | 'dismissed',
  to: 'pending' | 'approved' | 'dismissed'
): boolean {
  return (ALLOWED_RECOMMENDATION_TRANSITIONS[from] ?? []).includes(to);
}

export function isAgentTaskTransitionAllowed(
  from: 'running' | 'awaiting_approval' | 'approved' | 'discarded',
  to: 'running' | 'awaiting_approval' | 'approved' | 'discarded'
): boolean {
  return (ALLOWED_AGENT_TASK_TRANSITIONS[from] ?? []).includes(to);
}

// ==========================================
// BATCH 3: INPUT VALIDATION, AI DRAFT SANITIZATION & EDITOR HELPERS
// ==========================================
export const MAX_ANNOTATION_QUOTE_LENGTH = 500;
export const MAX_ANNOTATION_COMMENT_LENGTH = 2000;
export const MAX_FEEDBACK_LENGTH = 10_000;
export const MAX_SUBMISSION_TEXT_LENGTH = 50_000;
export const MAX_REASON_LENGTH = 500;
export const MAX_AI_SUMMARY_LENGTH = 5000;
export const MAX_AI_FINDINGS = 40;
export const MAX_AI_FINDING_QUOTE_LENGTH = 300;
export const MAX_AI_FINDING_COMMENT_LENGTH = 600;
export const ALLOWED_ANNOTATION_SEVERITIES = ['minor', 'major', 'positive'] as const;
export const ALLOWED_SUBMISSION_MODES = ['typed', 'file', 'audio', 'paper_scan'] as const;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isAllowedAnnotationSeverity(value: unknown): value is AnnotationSeverity {
  return value === 'minor' || value === 'major' || value === 'positive';
}

function doesElementAnswerContainQuote(quote: string, value: unknown): boolean {
  if (typeof value === 'string') return value.includes(quote);
  if (Array.isArray(value)) {
    if (value.some((item) => typeof item === 'string' && item.includes(quote))) return true;
    const joined = value.map((v, i) => `[${i + 1}] ${String(v ?? '').trim()}`).join(' | ');
    return joined.includes(quote);
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === 'string' && (v.includes(quote) || `${k} -> ${v}`.includes(quote))) {
        return true;
      }
    }
  }
  return false;
}

export function isAnnotationQuoteInSubmission(
  quote: string,
  submission: {
    textResponse?: string | null;
    attachmentText?: string | null;
    elementAnswers?: Record<string, unknown> | null;
  }
): boolean {
  if (!quote) return false;
  const textResponse = submission.textResponse ?? '';
  const attachmentText = submission.attachmentText ?? '';
  if (textResponse.includes(quote) || attachmentText.includes(quote)) return true;
  if (isPlainObject(submission.elementAnswers)) {
    for (const val of Object.values(submission.elementAnswers)) {
      if (doesElementAnswerContainQuote(quote, val)) return true;
    }
  }
  return false;
}

export function validateAnnotationInput(params: {
  quote?: unknown;
  comment?: unknown;
  severity?: unknown;
  requireQuoteAndComment: boolean;
  textResponse?: string | null;
  attachmentText?: string | null;
  elementAnswers?: Record<string, unknown> | null;
}):
  | { ok: true; quote?: string; comment?: string; severity?: AnnotationSeverity }
  | { ok: false; error: string } {
  let cleanQuote: string | undefined;
  let cleanComment: string | undefined;
  let cleanSeverity: AnnotationSeverity | undefined;

  if (params.quote !== undefined) {
    if (typeof params.quote !== 'string') {
      return { ok: false, error: 'Quote must be a string.' };
    }
    const trimmed = params.quote.trim();
    if (!trimmed) {
      return { ok: false, error: 'Quote cannot be empty.' };
    }
    if (trimmed.length > MAX_ANNOTATION_QUOTE_LENGTH) {
      return {
        ok: false,
        error: `Quote must be at most ${MAX_ANNOTATION_QUOTE_LENGTH} characters.`,
      };
    }
    if (
      !isAnnotationQuoteInSubmission(trimmed, {
        textResponse: params.textResponse,
        attachmentText: params.attachmentText,
        elementAnswers: params.elementAnswers,
      })
    ) {
      return {
        ok: false,
        error: 'Quote must be an exact substring of the submission text or attachment text.',
      };
    }
    cleanQuote = trimmed;
  } else if (params.requireQuoteAndComment) {
    return { ok: false, error: 'Quote and comment are required.' };
  }

  if (params.comment !== undefined) {
    if (typeof params.comment !== 'string') {
      return { ok: false, error: 'Comment must be a string.' };
    }
    const trimmed = params.comment.trim();
    if (!trimmed) {
      return { ok: false, error: 'Comment cannot be empty.' };
    }
    if (trimmed.length > MAX_ANNOTATION_COMMENT_LENGTH) {
      return {
        ok: false,
        error: `Comment must be at most ${MAX_ANNOTATION_COMMENT_LENGTH} characters.`,
      };
    }
    cleanComment = trimmed;
  } else if (params.requireQuoteAndComment) {
    return { ok: false, error: 'Quote and comment are required.' };
  }

  if (params.severity !== undefined) {
    if (typeof params.severity !== 'string' || !isAllowedAnnotationSeverity(params.severity)) {
      return {
        ok: false,
        error: `Severity must be one of: ${ALLOWED_ANNOTATION_SEVERITIES.join(', ')}.`,
      };
    }
    cleanSeverity = params.severity;
  }

  return {
    ok: true,
    ...(cleanQuote !== undefined ? { quote: cleanQuote } : {}),
    ...(cleanComment !== undefined ? { comment: cleanComment } : {}),
    ...(cleanSeverity !== undefined ? { severity: cleanSeverity } : {}),
  };
}

export function validateStringField(
  value: unknown,
  label: string,
  options: { required?: boolean; minLen?: number; maxLen: number; trim?: boolean }
): { ok: true; value?: string } | { ok: false; error: string } {
  if (value === undefined) {
    if (options.required) {
      return { ok: false, error: `${label} is required.` };
    }
    return { ok: true, value: undefined };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: `${label} must be a string.` };
  }
  const processed = options.trim === false ? value : value.trim();
  const minLen = options.minLen ?? (options.required ? 1 : 0);
  if (processed.length < minLen) {
    return {
      ok: false,
      error:
        minLen === 1
          ? `${label} cannot be empty.`
          : `${label} must be at least ${minLen} characters.`,
    };
  }
  if (processed.length > options.maxLen) {
    return {
      ok: false,
      error: `${label} must be at most ${options.maxLen} characters.`,
    };
  }
  return { ok: true, value: processed };
}

export function validateAndSanitizeAiDraft(params: {
  raw: unknown;
  maxPoints: number;
  rubric: RubricCriterion[];
  textResponse?: string | null;
  attachmentText?: string | null;
  elementAnswers?: Record<string, unknown> | null;
  preserveStatuses?: boolean;
  capturedRevision?: number;
  contentHash?: string;
  rubricHash?: string;
  now?: Date;
}): { ok: true; draft: AIDraftEvaluation } | { ok: false; error: string } {
  if (!isPlainObject(params.raw)) {
    return { ok: false, error: 'AI evaluation output must be a JSON object.' };
  }
  const raw = params.raw;
  const safeMaxPoints = Number.isFinite(params.maxPoints) ? Math.max(0, Math.round(params.maxPoints)) : 100;

  let suggestedScore: number | undefined;
  if (typeof raw.suggestedScore === 'number' && Number.isFinite(raw.suggestedScore)) {
    suggestedScore = Math.min(safeMaxPoints, Math.max(0, Math.round(raw.suggestedScore)));
  }

  const summaryFeedback =
    typeof raw.summaryFeedback === 'string'
      ? raw.summaryFeedback.trim().slice(0, MAX_AI_SUMMARY_LENGTH)
      : '';

  const sanitizeStringArray = (val: unknown, maxItems = 20, maxLen = 500): string[] => {
    if (!Array.isArray(val)) return [];
    const out: string[] = [];
    for (const item of val) {
      if (out.length >= maxItems) break;
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed) continue;
      out.push(trimmed.slice(0, maxLen));
    }
    return out;
  };

  const validCriterionIds = new Set((params.rubric ?? []).map((c) => c.id));
  const quoteExists = (quote: string): boolean =>
    isAnnotationQuoteInSubmission(quote, {
      textResponse: params.textResponse,
      attachmentText: params.attachmentText,
      elementAnswers: params.elementAnswers,
    });

  const sourceFindings =
    Array.isArray(raw.findings) && raw.findings.length > 0
      ? raw.findings
      : Array.isArray(raw.annotations)
      ? raw.annotations
      : [];

  const now = params.now ?? new Date();
  const findings: AIDraftFinding[] = [];
  for (let i = 0; i < sourceFindings.length && findings.length < MAX_AI_FINDINGS; i++) {
    const item = sourceFindings[i];
    if (!isPlainObject(item)) continue;
    if (typeof item.quote !== 'string') continue;
    const rawComment =
      typeof item.comment === 'string'
        ? item.comment
        : item.comment === undefined && typeof item.note === 'string'
        ? item.note
        : null;
    if (rawComment === null) continue;

    const trimmedQuote = item.quote.trim();
    const trimmedComment = rawComment.trim();
    if (!trimmedQuote || !trimmedComment) continue;
    if (!quoteExists(trimmedQuote)) continue;

    const criterionId =
      typeof item.criterionId === 'string' && validCriterionIds.has(item.criterionId)
        ? item.criterionId
        : null;

    const status =
      params.preserveStatuses &&
      (item.status === 'approved' ||
        item.status === 'edited' ||
        item.status === 'rejected' ||
        item.status === 'pending')
        ? item.status
        : 'pending';

    const editedComment =
      params.preserveStatuses && typeof item.editedComment === 'string' && item.editedComment.trim()
        ? item.editedComment.trim().slice(0, MAX_AI_FINDING_COMMENT_LENGTH)
        : undefined;

    const id =
      params.preserveStatuses && typeof item.id === 'string' && item.id.trim()
        ? item.id.trim().slice(0, 120)
        : `fnd-${now.getTime().toString(36)}-${findings.length}`;

    findings.push({
      id,
      criterionId,
      quote: trimmedQuote.slice(0, MAX_AI_FINDING_QUOTE_LENGTH),
      comment: trimmedComment.slice(0, MAX_AI_FINDING_COMMENT_LENGTH),
      severity: normalizeFindingSeverity(item.severity),
      status,
      ...(editedComment !== undefined ? { editedComment } : {}),
    });
  }

  const annotations: Array<{ quote: string; comment: string }> = [];
  if (Array.isArray(raw.annotations)) {
    for (let i = 0; i < raw.annotations.length && annotations.length < MAX_AI_FINDINGS; i++) {
      const a = raw.annotations[i];
      if (!isPlainObject(a)) continue;
      if (typeof a.quote !== 'string' || typeof a.comment !== 'string') continue;
      const q = a.quote.trim();
      const c = a.comment.trim();
      if (!q || !c || !quoteExists(q)) continue;
      annotations.push({
        quote: q.slice(0, MAX_AI_FINDING_QUOTE_LENGTH),
        comment: c.slice(0, MAX_AI_FINDING_COMMENT_LENGTH),
      });
    }
  }

  const missedErrors = params.preserveStatuses
    ? sanitizeStringArray(raw.missedErrors, MAX_AI_FINDINGS, 500)
    : [];

  const hasPending = findings.some((f) => f.status === 'pending');
  const approved =
    findings.length > 0
      ? !hasPending
      : params.preserveStatuses && typeof raw.approved === 'boolean'
      ? raw.approved
      : true;

  const rubricById = new Map((params.rubric ?? []).map((c) => [c.id, c]));
  let rubricSuggestions: AIDraftRubricSuggestion[] | undefined;
  if (Array.isArray(raw.rubricSuggestions)) {
    const seenCriteria = new Set<string>();
    const list: AIDraftRubricSuggestion[] = [];
    for (const item of raw.rubricSuggestions) {
      if (!isPlainObject(item)) continue;
      const cid = typeof item.criterionId === 'string' ? item.criterionId.trim() : '';
      const crit = rubricById.get(cid);
      if (!crit || seenCriteria.has(cid)) continue;
      if (typeof item.suggestedPoints !== 'number' || !Number.isFinite(item.suggestedPoints)) continue;
      seenCriteria.add(cid);
      const clampedPts = Math.max(0, Math.min(crit.maxPoints, Math.round(item.suggestedPoints)));
      const rationale =
        typeof item.rationale === 'string' ? item.rationale.trim().slice(0, 500) : '';
      list.push({
        criterionId: crit.id,
        title: crit.title,
        maxPoints: crit.maxPoints,
        suggestedPoints: clampedPts,
        rationale,
      });
    }
    if (list.length > 0) rubricSuggestions = list;
  }

  let confidenceScore: number | undefined;
  if (typeof raw.confidenceScore === 'number' && Number.isFinite(raw.confidenceScore)) {
    confidenceScore = Math.max(0, Math.min(1, Math.round(raw.confidenceScore * 100) / 100));
  }

  let confidenceLevel: BatchAiConfidenceLevel | undefined;
  if (
    raw.confidenceLevel === 'high' ||
    raw.confidenceLevel === 'medium' ||
    raw.confidenceLevel === 'low'
  ) {
    confidenceLevel = raw.confidenceLevel;
  } else if (confidenceScore !== undefined) {
    confidenceLevel =
      confidenceScore >= 0.8 ? 'high' : confidenceScore >= 0.55 ? 'medium' : 'low';
  }

  const allowedFlags = new Set<BatchAiReviewFlag>([
    'short_answer',
    'off_topic',
    'prompt_injection',
    'low_confidence',
  ]);
  let flags: BatchAiReviewFlag[] | undefined;
  if (Array.isArray(raw.flags)) {
    const flagSet = new Set<BatchAiReviewFlag>();
    for (const f of raw.flags) {
      if (typeof f === 'string' && allowedFlags.has(f as BatchAiReviewFlag)) {
        flagSet.add(f as BatchAiReviewFlag);
      }
    }
    flags = Array.from(flagSet);
  }

  const source =
    raw.source === 'single_ai' || raw.source === 'batch_ai' ? raw.source : undefined;

  let reviewStatus: BatchAiSuggestionReviewStatus | undefined;
  if (
    raw.reviewStatus === 'pending' ||
    (params.preserveStatuses &&
      (raw.reviewStatus === 'accepted' ||
        raw.reviewStatus === 'edited' ||
        raw.reviewStatus === 'discarded'))
  ) {
    reviewStatus = raw.reviewStatus;
  }

  const courseLanguage =
    raw.courseLanguage === 'en' || raw.courseLanguage === 'id'
      ? raw.courseLanguage
      : undefined;

  const lecturerNote =
    typeof raw.lecturerNote === 'string' && raw.lecturerNote.trim()
      ? raw.lecturerNote.trim().slice(0, 1800)
      : undefined;

  const draft: AIDraftEvaluation = {
    generatedAt: now.toISOString(),
    generatedForRevision: params.capturedRevision ?? 0,
    ...(params.contentHash ? { contentHash: params.contentHash } : {}),
    ...(params.rubricHash ? { rubricHash: params.rubricHash } : {}),
    ...(suggestedScore !== undefined ? { suggestedScore } : {}),
    summaryFeedback,
    strengths: sanitizeStringArray(raw.strengths),
    improvements: sanitizeStringArray(raw.improvements),
    annotations,
    findings,
    approved,
    missedErrors,
    ...(source ? { source } : {}),
    ...(rubricSuggestions ? { rubricSuggestions } : {}),
    ...(confidenceScore !== undefined ? { confidenceScore } : {}),
    ...(confidenceLevel ? { confidenceLevel } : {}),
    ...(flags !== undefined ? { flags } : {}),
    ...(reviewStatus ? { reviewStatus } : {}),
    ...(courseLanguage ? { courseLanguage } : {}),
    ...(lecturerNote ? { lecturerNote } : {}),
  };

  return { ok: true, draft };
}

export function buildInitialRubricScores(
  assignment: Pick<Assignment, 'rubric'>,
  submission: Pick<Submission, 'status' | 'rubricScores'> | null
): Record<string, number> {
  const init: Record<string, number> = {};
  if (!submission || submission.status !== 'graded') {
    return init;
  }
  for (const c of assignment.rubric) {
    if (
      submission.rubricScores &&
      typeof submission.rubricScores[c.id] === 'number' &&
      Number.isFinite(submission.rubricScores[c.id])
    ) {
      init[c.id] = submission.rubricScores[c.id];
    }
  }
  return init;
}

export interface GradingEditorContextKey {
  submissionId?: string;
  studentId?: string;
  assignmentId?: string;
  revisionCount: number;
  submittedAt?: string;
}

export function decideGradingEditorReset(
  prev: GradingEditorContextKey | null,
  next: GradingEditorContextKey
): { shouldReset: boolean; resubmitted: boolean } {
  if (!prev) {
    return { shouldReset: true, resubmitted: false };
  }
  if (
    prev.submissionId !== next.submissionId ||
    prev.studentId !== next.studentId ||
    prev.assignmentId !== next.assignmentId
  ) {
    return { shouldReset: true, resubmitted: false };
  }
  if (prev.revisionCount !== next.revisionCount || prev.submittedAt !== next.submittedAt) {
    return { shouldReset: true, resubmitted: true };
  }
  return { shouldReset: false, resubmitted: false };
}
