import type {
  ActivityElement,
  ActivityMeta,
  AIDraftEvaluation,
  AIDraftFinding,
  BatchAiConfidenceLevel,
  BatchAiReviewFlag,
  LiveAttemptAiDraftMap,
  LiveAttemptAnnotations,
  LiveStudentAttempt,
  TextAnnotation,
} from '../types/lms';
import { buildLiveAnswerCards } from './liveAnswerCards';
import { confidenceScoreToLevel } from './batchPreGrading';
import { isAttemptLecturerGraded } from './liveClassHelpers';
import { buildFeedbackFromApprovedFindings, countDraftFindings } from './gradingRules';
import type { ScriptMarkItem } from './markedScript';

function nonEmptyText(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Matches the manual/written item definition on the Live Class grading page:
 * - `writing` and `reflection` elements are always written answers.
 * - `short_answer` without an answer key (or v1 reference-mode short answers with points <= 0
 *   and an explanation that isn't "Also accepted:") are written answers.
 * - Auto-keyed items (`mcq`, `gap_fill`, `pair_match`, `sort_list`, keyed `short_answer`)
 *   are NEVER written answers and NEVER sent to AI.
 */
export function isWrittenLiveElement(element: ActivityElement): boolean {
  if (element.type === 'writing' || element.type === 'reflection') return true;
  if (element.type !== 'short_answer') return false;
  const keyText = nonEmptyText(element.answerKeyText);
  if (!keyText) return true;
  const explanation = nonEmptyText(element.explanation);
  return (
    (!Number.isFinite(element.points) || element.points <= 0) &&
    Boolean(explanation) &&
    !explanation!.startsWith('Also accepted:')
  );
}

/**
 * Returns the student's plain written text for a written live element, including the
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
      authoredByAi: false,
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
    .filter((el) => extractWrittenLiveAnswerText(el, answers, elements).length > 0)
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
  const lecturerGraded = Boolean(attempt && isAttemptLecturerGraded(attempt));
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
  /** Combined auto + AI-written suggested score scaled to 0–100 (or null if no AI score yet). */
  combinedScore100: number | null;
}

/**
 * Computes the combined 0–100 suggested score hint from auto-keyed answers (respecting
 * lecturer overrides) plus AI suggested scores on written answers.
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
  const autoEarned = cardsResult.autoSummary.earned;
  const autoPossible = cardsResult.autoSummary.possible;

  const draftMap = attempt.aiDraft ?? {};
  const manualCards = cardsResult.manualCards;

  // Determine per-card max weight: use element points if > 0; if all written cards have 0 points,
  // treat each written card as 100 pts (or equal weight when no auto points exist).
  const writtenHasPoints = manualCards.some((c) => c.possible > 0);
  const fallbackWeight = writtenHasPoints ? 10 : 100;

  let aiWrittenEarned = 0;
  let aiWrittenPossible = 0;
  let scoredCount = 0;

  for (const card of manualCards) {
    const weight = card.possible > 0 ? card.possible : fallbackWeight;
    aiWrittenPossible += weight;
    const draft = draftMap[card.id];
    if (draft && typeof draft.suggestedScore === 'number' && Number.isFinite(draft.suggestedScore)) {
      scoredCount += 1;
      // Draft suggestedScore is normalized to the element's max points (weight)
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
