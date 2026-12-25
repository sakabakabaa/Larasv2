import type {
  ActivityElement,
  ActivityMeta,
  AIDraftEvaluation,
  AIDraftFinding,
  BatchAiConfidenceLevel,
  BatchAiReviewFlag,
  BatchAiSkipReason,
  LiveAttemptAiDraftMap,
  LiveAttemptAnnotations,
  LiveStudentAttempt,
  TextAnnotation,
} from '../types/lms';
import { buildLiveAnswerCards } from './liveAnswerCards';
import { confidenceScoreToLevel } from './batchPreGrading';
import { isAttemptLecturerGraded } from './liveClassHelpers';
import { isAiNote, noteForStudent } from './aiComments';
import { buildFeedbackFromApprovedFindings, countDraftFindings } from './gradingRules';
import type { ScriptMarkItem } from './markedScript';
import {
  classifyLiveElement,
  isAiEligibleLiveElement,
  isLiveAnswerTooShortForAi,
  parseStudentClosedListAnswer,
} from './liveClosedToken';

/** Hard cap on written answers processed in a single Live Class Bulk AI run. */
export const LIVE_BATCH_AI_MAX_ITEMS = 50;

function nonEmptyText(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Returns true ONLY for open written essay elements (`writing` / `reflection` without a
 * closed-token answer key).
 * - Closed-token lists (`JA/NEIN`, `richtig/falsch`, `a/b/c`, etc.) are classified as keyed -> false.
 * - Unkeyed `short_answer` items ("Tanpa kunci") are manual-only -> false.
 * - Standard keyed items (`mcq`, `gap_fill`, `pair_match`, `sort_list`, keyed `short_answer`) -> false.
 */
export function isWrittenLiveElement(element: ActivityElement): boolean {
  return isAiEligibleLiveElement(element);
}

/**
 * Returns the student's plain written text for an answerable live element, including the
 * legacy v1 fallback when a single writing/reflection prompt stored text at `answers.text`.
 */
export function extractWrittenLiveAnswerText(
  element: ActivityElement,
  answers: Record<string, unknown>,
  allElements: ActivityElement[]
): string {
  if (!isWrittenLiveElement(element)) return '';

  let raw = answers[element.id];
  if (raw === undefined && (element.type === 'writing' || element.type === 'reflection')) {
    const writingEls = allElements.filter(
      (el) => el.type === 'writing' || el.type === 'reflection'
    );
    if (writingEls.length === 1 && typeof answers.text === 'string' && answers.text.trim()) {
      raw = answers.text;
    }
  }

  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw)) {
    return raw.map(nonEmptyText).filter(Boolean).join('\n\n').trim();
  }
  if (raw && typeof raw === 'object') {
    return Object.values(raw as Record<string, unknown>)
      .map(nonEmptyText)
      .filter(Boolean)
      .join('\n\n')
      .trim();
  }
  return '';
}

function hasAnyRawAnswerForElement(
  element: ActivityElement,
  answers: Record<string, unknown>
): boolean {
  const raw = answers[element.id];
  if (typeof raw === 'string') return raw.trim().length > 0;
  if (Array.isArray(raw)) return raw.some((v) => nonEmptyText(v) !== null);
  if (raw && typeof raw === 'object') {
    return Object.values(raw as Record<string, unknown>).some((v) => nonEmptyText(v) !== null);
  }
  return false;
}

export type LiveAnswerAiEligibility =
  | { eligible: true; studentText: string }
  | {
      eligible: false;
      reason:
        | 'closed_list'
        | 'closed_list_no_key'
        | 'no_key'
        | 'no_text_content'
        | 'too_short'
        | 'already_has_ai_suggestion'
        | 'already_annotated'
        | 'interactive_assignment';
    };

/**
 * Single source of truth for deciding whether a specific (element, attempt) written answer
 * may be sent to AI.
 * Never sends:
 * - keyed closed-token lists (`closed_list`)
 * - unkeyed closed-list student answers (`closed_list_no_key`)
 * - unkeyed short answers (`no_key`)
 * - standard auto-keyed or non-answerable elements (`interactive_assignment`)
 * - empty answers (`no_text_content`)
 * - answers under 5 words unless the prompt explicitly asks for a short answer (`too_short`)
 * - answers that already have a lecturer inline annotation (`already_annotated`)
 * - answers that already have a usable AI draft (`already_has_ai_suggestion`, unless allowExistingDraft is true for explicit single-question re-run)
 */
export function evaluateLiveAnswerAiEligibility(
  element: ActivityElement,
  attempt: Pick<LiveStudentAttempt, 'answers' | 'aiDraft' | 'annotations'> | undefined | null,
  allElements: ActivityElement[],
  options?: { allowExistingDraft?: boolean }
): LiveAnswerAiEligibility {
  const classification = classifyLiveElement(element);
  if (classification === 'keyed_closed_list') {
    return { eligible: false, reason: 'closed_list' };
  }
  if (classification === 'manual_no_key') {
    const rawVal = attempt?.answers?.[element.id];
    if (parseStudentClosedListAnswer(rawVal) !== null) {
      return { eligible: false, reason: 'closed_list_no_key' };
    }
    return { eligible: false, reason: 'no_key' };
  }
  if (classification !== 'manual_essay') {
    return { eligible: false, reason: 'interactive_assignment' };
  }

  const studentText = extractWrittenLiveAnswerText(
    element,
    attempt?.answers ?? {},
    allElements
  );
  if (!studentText) {
    return { eligible: false, reason: 'no_text_content' };
  }
  if (parseStudentClosedListAnswer(studentText) !== null) {
    return { eligible: false, reason: 'closed_list_no_key' };
  }
  if (isLiveAnswerTooShortForAi(element, studentText)) {
    return { eligible: false, reason: 'too_short' };
  }
  if ((attempt?.annotations?.[element.id]?.length ?? 0) > 0) {
    return { eligible: false, reason: 'already_annotated' };
  }
  if (!options?.allowExistingDraft && isUsableLiveElementAiDraft(attempt?.aiDraft?.[element.id])) {
    return { eligible: false, reason: 'already_has_ai_suggestion' };
  }

  return { eligible: true, studentText };
}

export interface EligibleLiveWorkUnit {
  studentId: string;
  element: ActivityElement;
  studentText: string;
  attemptRevision: number;
}

/**
 * Collects eligible written answers for Live Class Bulk AI along with an exact skip-reason breakdown
 * shared by both the server service and mock API.
 */
export function collectEligibleLiveWorkUnits(params: {
  elements: ActivityElement[];
  attempts: Record<string, LiveStudentAttempt>;
  scopedStudentIds: Set<string> | null;
}): {
  units: EligibleLiveWorkUnit[];
  skippedCount: number;
  skipBreakdown: Partial<Record<BatchAiSkipReason, number>>;
} {
  const writtenElements: ActivityElement[] = [];
  const closedListElements: ActivityElement[] = [];
  const noKeyElements: ActivityElement[] = [];

  for (const el of params.elements) {
    const kind = classifyLiveElement(el);
    if (kind === 'manual_essay') writtenElements.push(el);
    else if (kind === 'keyed_closed_list') closedListElements.push(el);
    else if (kind === 'manual_no_key') noKeyElements.push(el);
  }

  const skipBreakdown: Partial<Record<BatchAiSkipReason, number>> = {};
  let skippedCount = 0;
  const addSkip = (reason: BatchAiSkipReason, count = 1) => {
    if (count <= 0) return;
    skippedCount += count;
    skipBreakdown[reason] = (skipBreakdown[reason] ?? 0) + count;
  };

  const attemptsList = Object.values(params.attempts).filter(
    (att) => !params.scopedStudentIds || params.scopedStudentIds.has(att.studentId)
  );

  // If the session has no essays, closed-list items, or unkeyed short answers, mark as interactive/auto-only
  if (
    writtenElements.length === 0 &&
    closedListElements.length === 0 &&
    noKeyElements.length === 0
  ) {
    addSkip('interactive_assignment', attemptsList.length);
    return { units: [], skippedCount, skipBreakdown };
  }

  const units: EligibleLiveWorkUnit[] = [];

  for (const att of attemptsList) {
    if (Number.isFinite(att.score) || isAttemptLecturerGraded(att)) {
      addSkip('already_graded');
      continue;
    }
    if (!att.submittedAt) {
      addSkip('not_submitted');
      continue;
    }

    const answers = att.answers ?? {};

    // Count answered closed-token list items & unkeyed short answers explicitly as skipped reasons
    for (const el of closedListElements) {
      if (hasAnyRawAnswerForElement(el, answers)) {
        addSkip('closed_list');
      }
    }
    for (const el of noKeyElements) {
      if (hasAnyRawAnswerForElement(el, answers)) {
        if (parseStudentClosedListAnswer(answers[el.id]) !== null) {
          addSkip('closed_list_no_key');
        } else {
          addSkip('no_key');
        }
      }
    }

    for (const el of writtenElements) {
      const check = evaluateLiveAnswerAiEligibility(el, att, params.elements);
      if (!check.eligible) {
        addSkip(check.reason);
        continue;
      }
      units.push({
        studentId: att.studentId,
        element: el,
        studentText: check.studentText,
        attemptRevision: att.revision ?? 0,
      });
    }
  }

  return { units, skippedCount, skipBreakdown };
}

/**
 * Builds the unified ScriptMarkItem list for a single written live element.
 * Approved/edited findings that have already been promoted into lecturer `annotations`
 * are deduplicated so the text never renders overlapping duplicate marks.
 */
export function buildLiveElementScriptMarks(
  annotations: TextAnnotation[] | undefined | null,
  draft: AIDraftEvaluation | undefined | null,
  options?: { includeRejected?: boolean; lecturerReadOnlyStudent?: boolean }
): ScriptMarkItem[] {
  const items: ScriptMarkItem[] = [];
  const lecturerAnns = Array.isArray(annotations) ? annotations : [];
  const promotedFindingIds = new Set<string>();

  for (const ann of lecturerAnns) {
    if (ann.sourceFindingId) {
      promotedFindingIds.add(ann.sourceFindingId);
    }
  }

  if (!options?.lecturerReadOnlyStudent && draft && Array.isArray(draft.findings)) {
    for (const f of draft.findings) {
      if (!options?.includeRejected && f.status === 'rejected') continue;
      if (promotedFindingIds.has(f.id)) continue;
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
  }

  for (const ann of lecturerAnns) {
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

export function isUsableLiveElementAiDraft(draft: AIDraftEvaluation | undefined | null): boolean {
  if (!draft) return false;
  if (draft.reviewStatus === 'discarded') return false;
  return Boolean(
    draft.summaryFeedback?.trim() ||
      (Array.isArray(draft.findings) && draft.findings.length > 0) ||
      typeof draft.suggestedScore === 'number'
  );
}

export function isLiveElementHighConfidence(draft: AIDraftEvaluation | undefined | null): boolean {
  if (!isUsableLiveElementAiDraft(draft)) return false;
  if (!draft) return false;
  if (draft.reviewStatus && draft.reviewStatus !== 'pending') return false;
  const flags = draft.flags ?? [];
  if (flags.length > 0) return false;
  const level =
    draft.confidenceLevel ??
    (typeof draft.confidenceScore === 'number'
      ? confidenceScoreToLevel(draft.confidenceScore)
      : 'low');
  return level === 'high';
}

export interface LiveAttemptAiSummary {
  writtenElementIds: string[];
  answeredWrittenElementIds: string[];
  eligibleWrittenElementIds: string[];
  draftCount: number;
  totalFindings: number;
  pendingFindings: number;
  approvedFindings: number;
  editedFindings: number;
  rejectedFindings: number;
  hasAnyAiDraft: boolean;
  hasPendingSuggestion: boolean;
  confidenceLevel: BatchAiConfidenceLevel | null;
  confidenceScore: number | null;
  flags: BatchAiReviewFlag[];
  isHighConfidenceQualifying: boolean;
}

/**
 * Summarizes AI draft status across all written elements of a single student's live attempt.
 */
export function summarizeLiveAttemptAi(
  attempt: LiveStudentAttempt | undefined | null,
  elements: ActivityElement[]
): LiveAttemptAiSummary {
  const writtenEls = elements.filter(isWrittenLiveElement);
  const writtenElementIds = writtenEls.map((el) => el.id);
  const answers = attempt?.answers ?? {};
  const answeredWrittenElementIds = writtenEls
    .filter((el) => {
      const txt = extractWrittenLiveAnswerText(el, answers, elements);
      return txt.length > 0 && parseStudentClosedListAnswer(txt) === null;
    })
    .map((el) => el.id);
  const eligibleWrittenElementIds = writtenEls
    .filter((el) => evaluateLiveAnswerAiEligibility(el, attempt, elements).eligible)
    .map((el) => el.id);

  const draftMap: LiveAttemptAiDraftMap = attempt?.aiDraft ?? {};
  const drafts: AIDraftEvaluation[] = [];

  let totalFindings = 0;
  let pendingFindings = 0;
  let approvedFindings = 0;
  let editedFindings = 0;
  let rejectedFindings = 0;
  const flagSet = new Set<BatchAiReviewFlag>();
  const confidenceScores: number[] = [];

  for (const elId of writtenElementIds) {
    const d = draftMap[elId];
    if (!isUsableLiveElementAiDraft(d)) continue;
    drafts.push(d);
    const counts = countDraftFindings(d);
    totalFindings += counts.total;
    pendingFindings += counts.pending;
    approvedFindings += counts.approved;
    editedFindings += counts.edited;
    rejectedFindings += counts.rejected;
    for (const flag of d.flags ?? []) {
      flagSet.add(flag);
    }
    if (typeof d.confidenceScore === 'number' && Number.isFinite(d.confidenceScore)) {
      confidenceScores.push(d.confidenceScore);
    }
  }

  const hasAnyAiDraft = drafts.length > 0;
  const lecturerGraded = Boolean(
    attempt && (Number.isFinite(attempt.score) || isAttemptLecturerGraded(attempt))
  );
  const hasPendingDraft = drafts.some(
    (d) => !d.reviewStatus || d.reviewStatus === 'pending'
  );
  const hasPendingSuggestion =
    hasAnyAiDraft && (!lecturerGraded || pendingFindings > 0) && (hasPendingDraft || pendingFindings > 0);

  const minConfidenceScore =
    confidenceScores.length > 0 ? Math.min(...confidenceScores) : null;
  const confidenceLevel: BatchAiConfidenceLevel | null = !hasAnyAiDraft
    ? null
    : flagSet.size > 0
    ? minConfidenceScore !== null && minConfidenceScore < 0.55
      ? 'low'
      : 'medium'
    : minConfidenceScore !== null
    ? confidenceScoreToLevel(minConfidenceScore)
    : drafts.every((d) => d.confidenceLevel === 'high')
    ? 'high'
    : drafts.some((d) => d.confidenceLevel === 'low')
    ? 'low'
    : 'medium';

  // An attempt qualifies for "Terima semua keyakinan tinggi" when:
  // - It is submitted and NOT yet graded by lecturer
  // - Every answered written element has a usable high-confidence, zero-flag pending AI draft
  const isHighConfidenceQualifying =
    Boolean(attempt?.submittedAt) &&
    !lecturerGraded &&
    answeredWrittenElementIds.length > 0 &&
    answeredWrittenElementIds.every((elId) => isLiveElementHighConfidence(draftMap[elId]));

  return {
    writtenElementIds,
    answeredWrittenElementIds,
    eligibleWrittenElementIds,
    draftCount: drafts.length,
    totalFindings,
    pendingFindings,
    approvedFindings,
    editedFindings,
    rejectedFindings,
    hasAnyAiDraft,
    hasPendingSuggestion,
    confidenceLevel,
    confidenceScore: minConfidenceScore,
    flags: Array.from(flagSet),
    isHighConfidenceQualifying,
  };
}

export interface LiveCombinedScoreHint {
  autoEarned: number;
  autoPossible: number;
  aiWrittenEarned: number;
  aiWrittenPossible: number;
  hasAiWrittenScore: boolean;
  /** Combined auto + AI-written suggested score scaled to 0–100 (or null if no AI score yet or unmappable). */
  combinedScore100: number | null;
}

/**
 * Computes the combined 0–100 suggested score hint from auto-keyed answers (respecting
 * lecturer overrides) plus AI suggested scores on written essay answers.
 */
export function computeLiveCombinedSuggestedScore(
  elements: ActivityElement[],
  activities: ActivityMeta[] | undefined,
  attempt: LiveStudentAttempt | undefined | null
): LiveCombinedScoreHint {
  if (!attempt) {
    return {
      autoEarned: 0,
      autoPossible: 0,
      aiWrittenEarned: 0,
      aiWrittenPossible: 0,
      hasAiWrittenScore: false,
      combinedScore100: null,
    };
  }

  const cardsResult = buildLiveAnswerCards(
    elements,
    activities,
    attempt.answers ?? {},
    attempt.answerOverrides
  );
  if (cardsResult.unmappedAnswers || cardsResult.noRealAnswers) {
    return {
      autoEarned: 0,
      autoPossible: 0,
      aiWrittenEarned: 0,
      aiWrittenPossible: 0,
      hasAiWrittenScore: false,
      combinedScore100: null,
    };
  }

  const autoEarned = cardsResult.autoSummary.earned;
  const autoPossible = cardsResult.autoSummary.possible;

  const draftMap = attempt.aiDraft ?? {};
  const essayCards = cardsResult.manualCards.filter((c) => c.manualReason === 'essay');

  // Determine per-card max weight: use element points if > 0; if all written cards have 0 points,
  // treat each written card as 100 pts (or equal weight when no auto points exist).
  const writtenHasPoints = essayCards.some((c) => c.possible > 0);
  const fallbackWeight = writtenHasPoints ? 10 : 100;

  let aiWrittenEarned = 0;
  let aiWrittenPossible = 0;
  let scoredCount = 0;

  for (const card of essayCards) {
    const weight = card.possible > 0 ? card.possible : fallbackWeight;
    aiWrittenPossible += weight;
    const draft = draftMap[card.id];
    if (draft && typeof draft.suggestedScore === 'number' && Number.isFinite(draft.suggestedScore)) {
      scoredCount += 1;
      aiWrittenEarned += Math.max(0, Math.min(weight, draft.suggestedScore));
    }
  }

  if (scoredCount === 0) {
    return {
      autoEarned,
      autoPossible,
      aiWrittenEarned: 0,
      aiWrittenPossible,
      hasAiWrittenScore: false,
      combinedScore100: null,
    };
  }

  const totalEarned = autoEarned + aiWrittenEarned;
  const totalPossible = autoPossible + aiWrittenPossible;
  const combinedScore100 =
    totalPossible > 0
      ? Math.max(0, Math.min(100, Math.round((100 * totalEarned) / totalPossible)))
      : null;

  return {
    autoEarned,
    autoPossible,
    aiWrittenEarned: Math.round(aiWrittenEarned * 10) / 10,
    aiWrittenPossible,
    hasAiWrittenScore: true,
    combinedScore100,
  };
}

/**
 * Aggregates lecturer-ready summary feedback across all written elements with AI drafts.
 */
export function buildLiveAttemptAiSummaryFeedback(
  elements: ActivityElement[],
  attempt: LiveStudentAttempt | undefined | null
): string {
  if (!attempt?.aiDraft) return '';
  const writtenEls = elements.filter(isWrittenLiveElement);
  const sections: string[] = [];
  const multiple = writtenEls.length > 1;

  for (let i = 0; i < writtenEls.length; i += 1) {
    const el = writtenEls[i];
    const draft = attempt.aiDraft[el.id];
    if (!isUsableLiveElementAiDraft(draft)) continue;
    const block = buildFeedbackFromApprovedFindings(draft).trim();
    if (!block) continue;
    if (multiple) {
      const heading = el.title?.trim() || `#${i + 1}`;
      sections.push(`${heading}:\n${block}`);
    } else {
      sections.push(block);
    }
  }

  return sections.join('\n\n').trim();
}

export function getElementMaxPointsForAi(element: ActivityElement, allElements: ActivityElement[]): number {
  if (Number.isFinite(element.points) && element.points > 0) {
    return Math.round(element.points);
  }
  const writtenEls = allElements.filter(isWrittenLiveElement);
  const anyHasPoints = writtenEls.some((el) => Number.isFinite(el.points) && el.points > 0);
  return anyHasPoints ? 10 : 100;
}

export function countAttemptLecturerAnnotations(
  annotations: LiveAttemptAnnotations | undefined | null
): number {
  if (!annotations) return 0;
  let total = 0;
  for (const list of Object.values(annotations)) {
    if (Array.isArray(list)) total += list.length;
  }
  return total;
}

export function normalizeFindingFromAi(
  raw: Partial<AIDraftFinding>,
  index: number
): AIDraftFinding | null {
  const quote = typeof raw.quote === 'string' ? raw.quote.trim().slice(0, 400) : '';
  const comment = typeof raw.comment === 'string' ? raw.comment.trim().slice(0, 1000) : '';
  if (!quote && !comment) return null;
  const severity =
    raw.severity === 'major' || raw.severity === 'minor' || raw.severity === 'positive'
      ? raw.severity
      : 'minor';
  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 100)
        : `finding-${index + 1}-${Math.random().toString(36).slice(2, 8)}`,
    quote,
    comment,
    severity,
    status:
      raw.status === 'approved' || raw.status === 'edited' || raw.status === 'rejected'
        ? raw.status
        : 'pending',
    ...(typeof raw.editedComment === 'string' && raw.editedComment.trim()
      ? { editedComment: raw.editedComment.trim().slice(0, 2000) }
      : {}),
  };
}
