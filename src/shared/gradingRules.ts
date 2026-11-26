import type {
  AIDraftEvaluation,
  AIDraftFinding,
  ActivityElement,
  AnnotationSeverity,
  Assignment,
  RubricCriterion,
  StudentProfile,
  Submission,
} from '../types/lms';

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
}): string {
  const canonical = JSON.stringify({
    text: (input.textResponse ?? '').trim().replace(/\r\n/g, '\n'),
    attachmentText: (input.attachmentText ?? '').trim().replace(/\r\n/g, '\n'),
    attachmentName: (input.attachmentName ?? '').trim(),
    linkUrl: (input.linkUrl ?? '').trim(),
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

/**
 * Regenerating an AI draft preserves any saved lecturer decisions on matching findings
 * and keeps previously flagged missedErrors intact.
 */
export function mergeDraftPreservingLecturerDecisions(
  previous: AIDraftEvaluation | null | undefined,
  incoming: AIDraftEvaluation,
  currentSubmissionText?:
    | string
    | { textResponse?: string | null; attachmentText?: string | null }
): AIDraftEvaluation {
  if (!previous) return incoming;

  const hasTextContext = currentSubmissionText !== undefined;
  const combinedText =
    typeof currentSubmissionText === 'string'
      ? currentSubmissionText
      : currentSubmissionText
      ? `${currentSubmissionText.textResponse ?? ''}\n${currentSubmissionText.attachmentText ?? ''}`
      : '';
  const normalizedCurrentText = combinedText.toLowerCase().replace(/\s+/g, ' ').trim();
  const isQuoteInCurrentText = (quote?: string): boolean => {
    if (!hasTextContext) return true;
    const q = (quote ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    return q.length > 0 && normalizedCurrentText.includes(q);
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
  // that the new AI run omitted ONLY when their quote still appears as a substring of
  // the current submission text (attachment text included); drop any whose quote no longer appears.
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
    approved: mergedFindings.length > 0 ? !hasPending && previous.approved : previous.approved,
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

export const DEFAULT_COURSE_TIMEZONE = 'Asia/Jakarta';

export function getCourseTimeZone(): string {
  const envTz =
    typeof process !== 'undefined' && process.env ? process.env.LIVE_CLASS_TZ : undefined;
  return envTz && envTz.trim() ? envTz.trim() : DEFAULT_COURSE_TIMEZONE;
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
export type GradingQueueFilter =
  | 'all'
  | 'pending_ai'
  | 'ready_to_approve'
  | 'graded'
  | 'late'
  | 'not_submitted';

export type GradingQueueSort = 'name' | 'grade' | 'newest';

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
  }
): AssignmentParticipantRow[] {
  const query = options.search.trim().toLowerCase();
  const filtered = rows.filter((row) => {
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

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (options.sort === 'grade') {
      const sa = a.effectiveScore ?? -1;
      const sb = b.effectiveScore ?? -1;
      if (sb !== sa) return sb - sa;
      return a.student.name.localeCompare(b.student.name);
    }
    if (options.sort === 'newest') {
      if (b.submittedTimestamp !== a.submittedTimestamp) {
        return b.submittedTimestamp - a.submittedTimestamp;
      }
      return a.student.name.localeCompare(b.student.name);
    }
    return a.student.name.localeCompare(b.student.name);
  });
  return sorted;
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
            message: err instanceof Error ? err.message : 'Request failed.',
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
