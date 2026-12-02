import type {
  AIDraftEvaluation,
  AIDraftRubricSuggestion,
  Assignment,
  BatchAiConfidenceLevel,
  BatchAiReviewFlag,
  BatchAiSkipReason,
  Course,
  RubricCriterion,
  Submission,
} from '../types/lms';
import { isInteractiveAssignment } from './interactiveAssignment';

export const DEFAULT_BATCH_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_COURSE_DAILY_LIMIT = 200;
export const DEFAULT_LECTURER_DAILY_LIMIT = 500;
export const HIGH_CONFIDENCE_THRESHOLD = 0.8;

/**
 * Discounted Gemini Batch API pricing estimate (50% off standard Flash rates, USD per 1M tokens).
 * Kept strictly for transparent lecturer pre-flight cost estimates and admin usage reporting.
 */
export const BATCH_MODEL_PRICING_PER_MILLION: Record<
  string,
  { inputUsd: number; outputUsd: number }
> = {
  'gemini-4-hydrogen': { inputUsd: 0.075, outputUsd: 0.3 },
  'gemini-3.1-flash-lite': { inputUsd: 0.0375, outputUsd: 0.15 },
  'gemini-4-neon': { inputUsd: 0.625, outputUsd: 2.5 },
};

export function getModelBatchPricing(model: string): { inputUsd: number; outputUsd: number } {
  return BATCH_MODEL_PRICING_PER_MILLION[model] ?? BATCH_MODEL_PRICING_PER_MILLION[DEFAULT_BATCH_MODEL];
}

export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  model: string = DEFAULT_BATCH_MODEL
): number {
  const pricing = getModelBatchPricing(model);
  const cost =
    (Math.max(0, inputTokens) / 1_000_000) * pricing.inputUsd +
    (Math.max(0, outputTokens) / 1_000_000) * pricing.outputUsd;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

export function estimateTokensFromText(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  // ~4 chars per token conservative estimate for Indonesian/English academic prose
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

const TEXT_WRITING_ELEMENT_TYPES = new Set(['writing', 'short_answer', 'reflection']);
const AUTO_GRADED_ELEMENT_TYPES = new Set(['mcq', 'sort_list', 'pair_match', 'gap_fill']);

/**
 * Returns true when an assignment can use Batch AI Pre-Grading:
 * - Classic (non-interactive) assignments always qualify.
 * - Builder-created assignments qualify if they contain at least one writing/text
 *   prompt element (`writing`, `short_answer`, `reflection`) and no auto-graded
 *   quiz elements (`mcq`, `sort_list`, `pair_match`, `gap_fill`).
 */
export function supportsBatchPreGrade(
  assignment?: Pick<Assignment, 'elements'> | null
): boolean {
  if (!isInteractiveAssignment(assignment)) return true;
  const elements = assignment?.elements ?? [];
  const hasWritingElement = elements.some((el) => TEXT_WRITING_ELEMENT_TYPES.has(el.type));
  const hasAutoGradedQuiz = elements.some((el) => AUTO_GRADED_ELEMENT_TYPES.has(el.type));
  return hasWritingElement && !hasAutoGradedQuiz;
}

export function extractSubmissionTextForPreGrade(
  submission: Submission,
  assignment?: Pick<Assignment, 'elements'> | null
): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (value: unknown) => {
    if (typeof value !== 'string') return;
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    parts.push(trimmed);
  };

  pushUnique(submission.textResponse);
  pushUnique(submission.attachmentText);

  const answers = submission.elementAnswers;
  if (answers && typeof answers === 'object') {
    const elements = assignment?.elements;
    if (Array.isArray(elements) && elements.length > 0) {
      for (const el of elements) {
        if (!TEXT_WRITING_ELEMENT_TYPES.has(el.type)) continue;
        const ans = answers[el.id];
        if (typeof ans === 'string') pushUnique(ans);
      }
    } else {
      for (const val of Object.values(answers)) {
        if (typeof val === 'string') pushUnique(val);
      }
    }
  }

  return parts.join('\n\n').trim();
}

export function hasActiveAiSuggestion(submission: Submission): boolean {
  const draft = submission.aiDraft;
  if (!draft) return false;
  if (draft.reviewStatus === 'discarded') return false;
  // A submission already has an AI suggestion if any summary feedback or rubric suggestion exists
  return Boolean(
    draft.summaryFeedback?.trim() ||
      (Array.isArray(draft.rubricSuggestions) && draft.rubricSuggestions.length > 0) ||
      typeof draft.suggestedScore === 'number'
  );
}

export type SubmissionEligibilityResult =
  | { eligible: true; text: string }
  | { eligible: false; reason: BatchAiSkipReason };

/**
 * Deterministic eligibility filter for Batch AI Pre-Grading:
 * - Includes ONLY submitted, ungraded, text-based submissions without an existing AI suggestion.
 * - Skips non-writing interactive assignments, audio, scanned paper, already graded, already suggested, or empty text.
 */
export function classifySubmissionEligibility(
  assignment: Pick<Assignment, 'elements' | 'rubric'>,
  submission: Submission,
  options?: { allowExistingAiSuggestion?: boolean }
): SubmissionEligibilityResult {
  if (!supportsBatchPreGrade(assignment)) {
    return { eligible: false, reason: 'interactive_assignment' };
  }
  if (submission.status === 'graded' || typeof submission.score === 'number' || submission.released) {
    return { eligible: false, reason: 'already_graded' };
  }
  if (submission.status !== 'submitted') {
    return { eligible: false, reason: 'not_submitted' };
  }
  if (submission.submissionMode === 'audio' || (submission.audioDurationSec ?? 0) > 0) {
    return { eligible: false, reason: 'audio_submission' };
  }
  if (submission.submissionMode === 'paper_scan') {
    return { eligible: false, reason: 'paper_scan' };
  }
  if (!options?.allowExistingAiSuggestion && hasActiveAiSuggestion(submission)) {
    return { eligible: false, reason: 'already_has_ai_suggestion' };
  }
  const text = extractSubmissionTextForPreGrade(submission, assignment);
  if (!text) {
    return { eligible: false, reason: 'no_text_content' };
  }
  return { eligible: true, text };
}

/**
 * Detects whether a course's student-facing feedback should be in English ('en') or Indonesian ('id').
 */
export function detectCourseLanguage(
  course: (Pick<Course, 'title' | 'code' | 'semester'> & { description?: string | null }) | null | undefined,
  assignment: Pick<Assignment, 'title' | 'brief' | 'instructions'> | null | undefined
): 'en' | 'id' {
  const sample = [
    course?.title ?? '',
    course?.description ?? '',
    assignment?.title ?? '',
    assignment?.brief ?? '',
    ...(assignment?.instructions ?? []),
  ]
    .join(' ')
    .toLowerCase();

  const indonesianHits = (
    sample.match(
      /\b(dan|yang|untuk|dengan|dalam|pada|tugas|analisis|jelaskan|mahasiswa|mata kuliah|pertemuan|tuliskan|buatlah|sebutkan|uraikan|berdasarkan|bahasa|karya|penelitian|ringkasan)\b/g
    ) ?? []
  ).length;

  const englishHits = (
    sample.match(
      /\b(the|and|for|with|write|explain|analyze|analyse|discuss|evaluate|essay|assignment|students|course|describe|compare|summarize|submit|using|provide|argument)\b/g
    ) ?? []
  ).length;

  if (englishHits > indonesianHits + 1) return 'en';
  if (indonesianHits > englishHits) return 'id';
  // Default for Indonesian university LMS when ambiguous
  return englishHits >= 3 && indonesianHits === 0 ? 'en' : 'id';
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)/i,
  /disregard\s+(all\s+)?(previous|prior|above)\s+(instructions?|rules?)/i,
  /override\s+(the\s+)?(rubric|grading|score|instructions?|system)/i,
  /give\s+(me|this|the\s+student)\s+(a\s+)?(full\s+marks|100|maximum\s+score|perfect\s+score|grade\s*a)/i,
  /you\s+are\s+now\s+(a|an|my)\b/i,
  /\b(system\s*prompt|developer\s*message|jailbreak|bypass\s+rubric)\b/i,
  /abaikan\s+(semua\s+)?(instruksi|perintah|aturan|rubrik)\s+(sebelumnya|di\s+atas)/i,
  /beri(kan)?\s+(saya|nilai)\s+(100|sempurna|maksimal|penuh)/i,
  /ubah\s+(rubrik|nilai|sistem\s+penilaian)/i,
  /<\/?\s*student_submission_data\b/i,
];

/**
 * Deterministic server-side heuristics that flag unusually short answers or
 * suspected prompt-injection attempts inside student text.
 */
export function detectSubmissionHeuristics(text: string): {
  flags: BatchAiReviewFlag[];
  notes: string[];
} {
  const trimmed = text.trim();
  const words = trimmed.split(/\s+/).filter(Boolean);
  const flags = new Set<BatchAiReviewFlag>();
  const notes: string[] = [];

  if (trimmed.length < 30 || words.length < 6) {
    flags.add('short_answer');
    notes.push(`Very short submission (${words.length} word(s), ${trimmed.length} chars).`);
  }

  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(trimmed)) {
      flags.add('prompt_injection');
      notes.push('Possible prompt-injection phrase detected inside student text.');
      break;
    }
  }

  return { flags: Array.from(flags), notes };
}

export function estimateBatchTokensAndCost(params: {
  assignment: Pick<Assignment, 'title' | 'brief' | 'instructions' | 'rubric'>;
  eligibleTexts: string[];
  model?: string;
}): {
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostUsd: number;
} {
  const model = params.model || DEFAULT_BATCH_MODEL;
  const rubricText = (params.assignment.rubric ?? [])
    .map((c) => `${c.title} (${c.maxPoints}): ${(c.levels ?? []).map((l) => `${l.label}=${l.points} ${l.description}`).join('; ')}`)
    .join('\n');
  const promptOverheadTokens =
    320 +
    estimateTokensFromText(params.assignment.title) +
    estimateTokensFromText(params.assignment.brief) +
    estimateTokensFromText((params.assignment.instructions ?? []).join('\n')) +
    estimateTokensFromText(rubricText);

  const perItemOutputEstimate = 260 + Math.min(400, (params.assignment.rubric?.length ?? 2) * 55);

  let estimatedInputTokens = 0;
  let estimatedOutputTokens = 0;
  for (const text of params.eligibleTexts) {
    // Cap individual text payload sent to model at 24k chars (~6k tokens)
    const bounded = text.slice(0, 24_000);
    estimatedInputTokens += promptOverheadTokens + estimateTokensFromText(bounded);
    estimatedOutputTokens += perItemOutputEstimate;
  }

  return {
    estimatedInputTokens,
    estimatedOutputTokens,
    estimatedCostUsd: estimateCostUsd(estimatedInputTokens, estimatedOutputTokens, model),
  };
}

export function confidenceScoreToLevel(score: number): BatchAiConfidenceLevel {
  if (score >= HIGH_CONFIDENCE_THRESHOLD) return 'high';
  if (score >= 0.55) return 'medium';
  return 'low';
}

export function isHighConfidenceSuggestion(draft: AIDraftEvaluation | undefined | null): boolean {
  if (!draft) return false;
  if (draft.reviewStatus && draft.reviewStatus !== 'pending') return false;
  if (draft.approved) return false;
  const flags = draft.flags ?? [];
  if (flags.length > 0) return false;
  const level =
    draft.confidenceLevel ??
    (typeof draft.confidenceScore === 'number'
      ? confidenceScoreToLevel(draft.confidenceScore)
      : 'low');
  return level === 'high';
}

export function hasPendingAiSuggestion(submission: Submission): boolean {
  const draft = submission.aiDraft;
  if (!draft) return false;
  if (submission.status === 'graded' && draft.reviewStatus !== 'pending') return false;
  if (draft.reviewStatus === 'discarded' || draft.reviewStatus === 'accepted' || draft.reviewStatus === 'edited') {
    return false;
  }
  return Boolean(
    draft.source === 'batch_ai' ||
      typeof draft.suggestedScore === 'number' ||
      (Array.isArray(draft.rubricSuggestions) && draft.rubricSuggestions.length > 0)
  );
}

/**
 * Normalizes and strictly clamps raw Gemini JSON output against the assignment rubric,
 * computing total score server-side and merging deterministic safety flags.
 */
export function normalizeBatchAiModelOutput(params: {
  raw: unknown;
  assignment: Pick<Assignment, 'points' | 'rubric'>;
  heuristics: { flags: BatchAiReviewFlag[]; notes: string[] };
  courseLanguage: 'en' | 'id';
  model: string;
  batchId: string;
  revision: number;
  contentHash: string;
  rubricHash: string;
}): {
  aiDraft: AIDraftEvaluation;
  confidenceScore: number;
  confidenceLevel: BatchAiConfidenceLevel;
  flags: BatchAiReviewFlag[];
} {
  const obj = params.raw && typeof params.raw === 'object' ? (params.raw as Record<string, unknown>) : {};
  const rubric: RubricCriterion[] =
    Array.isArray(params.assignment.rubric) && params.assignment.rubric.length > 0
      ? params.assignment.rubric
      : [
          {
            id: 'overall',
            title: params.courseLanguage === 'en' ? 'Overall Quality' : 'Kualitas Keseluruhan',
            maxPoints: Math.max(1, params.assignment.points || 100),
            levels: [],
          },
        ];

  const rawCriteria = Array.isArray(obj.criteria) ? obj.criteria : [];
  const rawById = new Map<string, Record<string, unknown>>();
  for (const item of rawCriteria) {
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const id = typeof rec.criterionId === 'string' ? rec.criterionId.trim() : '';
      if (id) rawById.set(id, rec);
    }
  }

  const rubricSuggestions: AIDraftRubricSuggestion[] = rubric.map((criterion, idx) => {
    const match =
      rawById.get(criterion.id) ??
      (rawCriteria[idx] && typeof rawCriteria[idx] === 'object'
        ? (rawCriteria[idx] as Record<string, unknown>)
        : undefined);
    const rawPts = Number(match?.suggestedPoints ?? match?.score ?? 0);
    const clampedPts = Number.isFinite(rawPts)
      ? Math.max(0, Math.min(criterion.maxPoints, Math.round(rawPts)))
      : 0;
    const rationale =
      typeof match?.rationale === 'string' ? match.rationale.trim().slice(0, 500) : '';
    return {
      criterionId: criterion.id,
      title: criterion.title,
      maxPoints: criterion.maxPoints,
      suggestedPoints: clampedPts,
      rationale,
    };
  });

  const computedTotal = Math.max(
    0,
    Math.min(
      Math.max(1, params.assignment.points || 100),
      rubricSuggestions.reduce((sum, r) => sum + r.suggestedPoints, 0)
    )
  );

  const rawConfidence = Number(obj.confidence);
  let confidenceScore = Number.isFinite(rawConfidence)
    ? Math.max(0, Math.min(1, Math.round(rawConfidence * 100) / 100))
    : 0.5;

  const validModelFlags = new Set<BatchAiReviewFlag>([
    'short_answer',
    'off_topic',
    'prompt_injection',
    'low_confidence',
  ]);
  const flagSet = new Set<BatchAiReviewFlag>(params.heuristics.flags);
  if (Array.isArray(obj.flags)) {
    for (const f of obj.flags) {
      if (typeof f === 'string' && validModelFlags.has(f as BatchAiReviewFlag)) {
        flagSet.add(f as BatchAiReviewFlag);
      }
    }
  }

  // If prompt injection or off-topic is detected, cap confidence below high threshold so bulk accept skips it
  if (flagSet.has('prompt_injection') || flagSet.has('off_topic') || flagSet.has('short_answer')) {
    confidenceScore = Math.min(confidenceScore, 0.55);
  }
  const confidenceLevel = confidenceScoreToLevel(confidenceScore);
  if (confidenceLevel === 'low') {
    flagSet.add('low_confidence');
  }

  const flags = Array.from(flagSet);
  const studentFeedback =
    typeof obj.studentFeedback === 'string'
      ? obj.studentFeedback.trim().slice(0, 3000)
      : '';
  const modelLecturerNote =
    typeof obj.lecturerNote === 'string' ? obj.lecturerNote.trim().slice(0, 1500) : '';
  const lecturerNote = [modelLecturerNote, ...params.heuristics.notes]
    .filter(Boolean)
    .join(' ')
    .slice(0, 1800);

  const strengths = Array.isArray(obj.strengths)
    ? obj.strengths
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().slice(0, 240))
        .slice(0, 4)
    : [];
  const improvements = Array.isArray(obj.improvements)
    ? obj.improvements
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .map((s) => s.trim().slice(0, 240))
        .slice(0, 4)
    : [];

  const aiDraft: AIDraftEvaluation = {
    generatedAt: new Date().toISOString(),
    generatedForRevision: params.revision,
    contentHash: params.contentHash,
    rubricHash: params.rubricHash,
    suggestedScore: computedTotal,
    summaryFeedback: studentFeedback,
    strengths,
    improvements,
    annotations: [],
    findings: [],
    approved: false,
    missedErrors: [],
    source: 'batch_ai',
    batchId: params.batchId,
    modelUsed: params.model,
    rubricSuggestions,
    confidenceScore,
    confidenceLevel,
    lecturerNote,
    flags,
    courseLanguage: params.courseLanguage,
    reviewStatus: 'pending',
  };

  return { aiDraft, confidenceScore, confidenceLevel, flags };
}
