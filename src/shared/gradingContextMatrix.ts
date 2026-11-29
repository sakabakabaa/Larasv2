import type {
  Assignment,
  AssignmentGradingRule,
  ContextLinkRole,
  ContextMaterialScope,
  ContextSourceItem,
  Course,
  CriterionAppliedRule,
  CriterionBudgetSummary,
  CriterionEvidenceQuote,
  GradingContextLink,
  GradingContextMatrix,
  GradingHardFlag,
  GradingRouteBucket,
  RubricCriterion,
  RubricLevel,
} from '../types/lms';

export const DEFAULT_COURSE_CONFIDENCE_THRESHOLD = 70;
export const DEFAULT_CRITERION_TOKEN_LIMIT = 4000;
export const CRITERION_WARNING_RATIO = 0.75;

export const LINK_ROLE_CYCLE: Array<ContextLinkRole | null> = [
  null,
  'judge_against',
  'check_content',
  'align_to',
];

export function nextLinkRole(current: ContextLinkRole | null | undefined): ContextLinkRole | null {
  const idx = LINK_ROLE_CYCLE.indexOf(current ?? null);
  const nextIdx = (idx + 1) % LINK_ROLE_CYCLE.length;
  return LINK_ROLE_CYCLE[nextIdx];
}

export function estimateTokens(text: string): number {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return 0;
  return Math.max(1, Math.ceil(trimmed.length / 4));
}

/**
 * Deterministic isomorphic hash (FNV-1a 64-bit split hex) that produces identical
 * hashes in both browser and Node.js runtimes without external dependencies.
 */
export function stableHashString(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`;
}

export function computeMatrixConfigHash(params: {
  status?: string;
  effectiveConfidenceThreshold: number;
  lecturerNotes: GradingContextMatrix['lecturerNotes'];
  links: Array<Pick<GradingContextLink, 'criterionId' | 'sourceType' | 'sourceId' | 'role' | 'scope'>>;
  rules: Array<Pick<AssignmentGradingRule, 'ruleType' | 'criterionId' | 'enabled' | 'params'>>;
  rubric: RubricCriterion[];
}): string {
  const normalizedLinks = [...params.links]
    .map((l) => ({
      criterionId: l.criterionId,
      sourceType: l.sourceType,
      sourceId: l.sourceId,
      role: l.role,
      chapter: l.scope?.chapter?.trim() ?? '',
      pageRange: l.scope?.pageRange?.trim() ?? '',
      tag: l.scope?.tag?.trim() ?? '',
    }))
    .sort((a, b) =>
      `${a.criterionId}:${a.sourceType}:${a.sourceId}:${a.role}`.localeCompare(
        `${b.criterionId}:${b.sourceType}:${b.sourceId}:${b.role}`
      )
    );

  const normalizedRules = [...params.rules]
    .filter((r) => r.enabled)
    .map((r) => ({
      ruleType: r.ruleType,
      criterionId: r.criterionId ?? '',
      params: r.params,
    }))
    .sort((a, b) =>
      `${a.ruleType}:${a.criterionId}:${JSON.stringify(a.params)}`.localeCompare(
        `${b.ruleType}:${b.criterionId}:${JSON.stringify(b.params)}`
      )
    );

  const normalizedRubric = (params.rubric ?? []).map((c) => ({
    id: c.id,
    title: c.title,
    maxPoints: c.maxPoints,
    levels: (c.levels ?? []).map((lv) => ({
      label: lv.label,
      points: lv.points,
      description: lv.description,
    })),
  }));

  const canonical = JSON.stringify({
    threshold: params.effectiveConfidenceThreshold,
    notes: {
      modelAnswer: (params.lecturerNotes?.modelAnswer ?? '').trim(),
      includeCommonErrors: Boolean(params.lecturerNotes?.includeCommonErrors),
      sampleResponses: (params.lecturerNotes?.sampleResponses ?? []).map((s) => ({
        label: s.label.trim(),
        levelLabel: (s.levelLabel ?? '').trim(),
        text: s.text.trim(),
      })),
    },
    links: normalizedLinks,
    rules: normalizedRules,
    rubric: normalizedRubric,
  });

  return `mx_${stableHashString(canonical)}`;
}

/**
 * Extracts a narrowed excerpt of a course file's extracted text when the lecturer
 * scopes the link to a chapter, page range, or tag.
 */
export function extractScopedMaterialExcerpt(
  fullText: string,
  scope?: ContextMaterialScope | null,
  maxChars = 12_000
): string {
  const raw = (fullText ?? '').trim();
  if (!raw) return '';

  const chapter = scope?.chapter?.trim();
  const pageRange = scope?.pageRange?.trim();
  const tag = scope?.tag?.trim();

  if (!chapter && !pageRange && !tag) {
    return raw.slice(0, maxChars);
  }

  const lines = raw.split(/\r?\n/);

  // 1. Page range narrowing (e.g., "10-15", "p. 3-5", "4")
  if (pageRange) {
    const match = pageRange.match(/(\d+)\s*(?:[-–—to]+\s*(\d+))?/i);
    if (match) {
      const startPage = Math.max(1, Number(match[1]));
      const endPage = Math.max(startPage, match[2] ? Number(match[2]) : startPage);
      // Look for explicit page markers like "Page 3", "Hal. 3", "--- 3 ---", or fall back to proportional slice
      const pageRegex = /(?:^|\n)\s*(?:page|p\.|halaman|hal\.?|---)\s*(\d+)\b/gi;
      const markers: Array<{ page: number; index: number }> = [];
      let m: RegExpExecArray | null;
      while ((m = pageRegex.exec(raw)) !== null) {
        markers.push({ page: Number(m[1]), index: m.index });
      }
      if (markers.length > 0) {
        const startMarker = markers.find((mk) => mk.page >= startPage);
        const endMarker = markers.find((mk) => mk.page > endPage);
        if (startMarker) {
          const slice = raw.slice(startMarker.index, endMarker ? endMarker.index : raw.length);
          return `[Pages ${startPage}-${endPage}]\n${slice.trim().slice(0, maxChars)}`;
        }
      }
      // Proportional fallback: assume ~2200 chars per textbook page
      const charsPerPage = 2200;
      const startIdx = Math.min(raw.length, Math.max(0, (startPage - 1) * charsPerPage));
      const endIdx = Math.min(raw.length, endPage * charsPerPage);
      const proportional = raw.slice(startIdx, Math.max(startIdx + 600, endIdx)).trim();
      if (proportional) {
        return `[Pages ${startPage}-${endPage}]\n${proportional.slice(0, maxChars)}`;
      }
    }
  }

  // 2. Chapter or heading match
  if (chapter) {
    const needle = chapter.toLowerCase();
    const startLineIdx = lines.findIndex((ln) => ln.toLowerCase().includes(needle));
    if (startLineIdx >= 0) {
      const collected: string[] = [lines[startLineIdx]];
      let charCount = lines[startLineIdx].length;
      for (let i = startLineIdx + 1; i < lines.length; i += 1) {
        const line = lines[i];
        // Stop at the next top-level chapter heading if we already gathered meaningful text
        if (
          charCount > 400 &&
          /^(?:chapter|bab|unit|modul|bagian|kapitel)\s+\d+/i.test(line.trim())
        ) {
          break;
        }
        collected.push(line);
        charCount += line.length + 1;
        if (charCount >= maxChars) break;
      }
      return `[Chapter: ${chapter}]\n${collected.join('\n').trim().slice(0, maxChars)}`;
    }
  }

  // 3. Tag / keyword paragraph filter
  if (tag) {
    const needle = tag.toLowerCase();
    const paragraphs = raw.split(/\n{2,}/);
    const matching = paragraphs.filter((p) => p.toLowerCase().includes(needle));
    if (matching.length > 0) {
      return `[Tag: ${tag}]\n${matching.join('\n\n').slice(0, maxChars)}`;
    }
  }

  const scopeHeader = [
    chapter ? `Chapter: ${chapter}` : '',
    pageRange ? `Pages: ${pageRange}` : '',
    tag ? `Tag: ${tag}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return `[Scope: ${scopeHeader}]\n${raw.slice(0, Math.min(maxChars, 4000))}`;
}

export function computeCriterionBudgets(params: {
  rubric: RubricCriterion[];
  links: GradingContextLink[];
  sourceById: Map<string, ContextSourceItem>;
  tokenLimit?: number;
}): Record<string, CriterionBudgetSummary> {
  const tokenLimit = params.tokenLimit ?? DEFAULT_CRITERION_TOKEN_LIMIT;
  const result: Record<string, CriterionBudgetSummary> = {};

  for (const crit of params.rubric ?? []) {
    const rubricText = [
      crit.title,
      ...(crit.levels ?? []).map((l) => `${l.label} (${l.points}): ${l.description}`),
    ].join('\n');
    let totalChars = rubricText.length;
    const critLinks = params.links.filter((l) => l.criterionId === crit.id);

    let longestSourceId: string | null = null;
    let longestSourceTitle: string | null = null;
    let longestChars = 0;

    for (const link of critLinks) {
      const src = params.sourceById.get(link.sourceId);
      const hasScope = Boolean(
        link.scope?.chapter?.trim() || link.scope?.pageRange?.trim() || link.scope?.tag?.trim()
      );
      const baseLen = src ? src.fullTextLength : 0;
      // Scoped materials estimate a bounded excerpt (~35% or max 3600 chars)
      const effectiveLen =
        typeof link.estimatedTokens === 'number' && link.estimatedTokens > 0
          ? link.estimatedTokens * 4
          : hasScope
          ? Math.min(baseLen, Math.max(800, Math.round(baseLen * 0.35), 3600))
          : baseLen;
      totalChars += effectiveLen;
      if (effectiveLen > longestChars && src) {
        longestChars = effectiveLen;
        longestSourceId = src.id;
        longestSourceTitle = src.title;
      }
    }

    const estimatedTokens = Math.ceil(totalChars / 4);
    const utilizationPct = Math.round((estimatedTokens / Math.max(1, tokenLimit)) * 100);
    const status: CriterionBudgetSummary['status'] =
      estimatedTokens > tokenLimit
        ? 'over_limit'
        : estimatedTokens >= tokenLimit * CRITERION_WARNING_RATIO
        ? 'warning'
        : 'ok';

    result[crit.id] = {
      criterionId: crit.id,
      estimatedTokens,
      estimatedChars: totalChars,
      tokenLimit,
      utilizationPct,
      status,
      linkCount: critLinks.length,
      longestSourceId,
      longestSourceTitle,
    };
  }

  return result;
}

export function findUnassessedRpsOutcomes(params: {
  cpmkOutcomes: Course['cpmkOutcomes'];
  subCpmkOutcomes?: Course['subCpmkOutcomes'];
  links: GradingContextLink[];
}): Array<{ code: string; description: string; kind: 'cpmk' | 'sub_cpmk' }> {
  const linkedSourceIds = new Set(
    params.links
      .filter((l) => l.sourceType === 'rps_outcome')
      .map((l) => l.sourceId)
  );

  const missing: Array<{ code: string; description: string; kind: 'cpmk' | 'sub_cpmk' }> = [];

  for (const c of params.cpmkOutcomes ?? []) {
    const id = `rps:cpmk:${c.code}`;
    if (!linkedSourceIds.has(id)) {
      missing.push({ code: c.code, description: c.description, kind: 'cpmk' });
    }
  }
  for (const sub of params.subCpmkOutcomes ?? []) {
    const id = `rps:sub_cpmk:${sub.code}`;
    if (!linkedSourceIds.has(id)) {
      missing.push({ code: sub.code, description: sub.description, kind: 'sub_cpmk' });
    }
  }
  return missing;
}

/**
 * Verifies that a quote returned by the AI actually exists verbatim inside the
 * student's submission text. Normalizes only CRLF -> LF so genuine line breaks
 * match while preventing hallucinated paraphrases from passing as verbatim.
 */
export function verifyVerbatimQuote(
  studentText: string,
  quote: string
): { verified: boolean; startIndex?: number; endIndex?: number } {
  const cleanQuote = (quote ?? '').replace(/\r\n/g, '\n').trim();
  const cleanText = (studentText ?? '').replace(/\r\n/g, '\n');
  if (!cleanQuote || cleanQuote.length < 2 || !cleanText) {
    return { verified: false };
  }
  const idx = cleanText.indexOf(cleanQuote);
  if (idx >= 0) {
    return { verified: true, startIndex: idx, endIndex: idx + cleanQuote.length };
  }
  return { verified: false };
}

export function countWordsInText(text: string): number {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function computeDaysLate(dueDate: string, dueTime: string, submittedAt?: string | null): number {
  if (!submittedAt || !dueDate) return 0;
  const dueIso = `${dueDate}T${dueTime && /^\d{2}:\d{2}/.test(dueTime) ? dueTime : '23:59'}:00`;
  const dueMs = Date.parse(dueIso);
  const subMs = Date.parse(submittedAt);
  if (!Number.isFinite(dueMs) || !Number.isFinite(subMs) || subMs <= dueMs) return 0;
  return Math.ceil((subMs - dueMs) / (24 * 60 * 60 * 1000));
}

export function sortRubricLevelsAsc(levels: RubricLevel[]): RubricLevel[] {
  return [...(levels ?? [])].sort((a, b) => a.points - b.points);
}

/**
 * Resolves an AI-returned chosen level label strictly against the rubric's
 * defined levels (case-insensitive exact match, falling back to closest match).
 * The AI NEVER calculates points; points come strictly from this lookup.
 */
export function resolveRubricLevel(
  criterion: RubricCriterion,
  chosenLevelLabel: string
): { level: RubricLevel; levelIndexAsc: number; sortedAsc: RubricLevel[] } {
  const sortedAsc = sortRubricLevelsAsc(
    criterion.levels && criterion.levels.length > 0
      ? criterion.levels
      : [
          { label: 'Developing', points: Math.round(criterion.maxPoints * 0.4), description: '' },
          { label: 'Proficient', points: Math.round(criterion.maxPoints * 0.75), description: '' },
          { label: 'Exemplary', points: criterion.maxPoints, description: '' },
        ]
  );

  const normalized = (chosenLevelLabel ?? '').trim().toLowerCase();
  let idx = sortedAsc.findIndex((lv) => lv.label.trim().toLowerCase() === normalized);
  if (idx === -1 && normalized) {
    idx = sortedAsc.findIndex(
      (lv) =>
        lv.label.trim().toLowerCase().includes(normalized) ||
        normalized.includes(lv.label.trim().toLowerCase())
    );
  }
  if (idx === -1) {
    // Safe deterministic midpoint fallback
    idx = Math.floor(sortedAsc.length / 2);
  }
  return { level: sortedAsc[idx], levelIndexAsc: idx, sortedAsc };
}

/**
 * Determines whether a criterion's chosen level sits adjacent to a rubric boundary
 * and warrants a targeted second AI pass (so we ONLY run the 2nd pass on borderline items).
 */
export function isBorderlineCriterionResult(params: {
  criterion: RubricCriterion;
  chosenLevelLabel: string;
  confidence: number;
  threshold: number;
  hardFlags: GradingHardFlag[];
}): boolean {
  // Don't waste a 2nd pass if hard flags already force review/block
  if (params.hardFlags.length > 0) return false;
  const { sortedAsc, levelIndexAsc } = resolveRubricLevel(
    params.criterion,
    params.chosenLevelLabel
  );
  if (sortedAsc.length < 2) return false;
  // Adjacent to a boundary: either confidence sits within a +/- 12 band around threshold
  // OR an intermediate level with confidence < 85
  const nearThreshold =
    params.confidence >= Math.max(40, params.threshold - 10) &&
    params.confidence <= Math.min(92, params.threshold + 12);
  const isIntermediateLevel = levelIndexAsc > 0 && levelIndexAsc < sortedAsc.length - 1;
  return nearThreshold || (isIntermediateLevel && params.confidence < 82);
}

export interface RawAiCriterionOutput {
  criterionId: string;
  chosenLevel: string;
  confidence: number; // 0..100
  oneLineReason: string;
  evidence: Array<{
    quote: string;
    referenceLabel: string;
    referenceType?: 'rubric_level' | 'source';
    sourceId?: string | null;
  }>;
  hardFlags?: Array<'too_short' | 'off_topic' | 'prompt_injection' | 'wrong_language'>;
}

export interface DeterministicCriterionEvaluation {
  criterionId: string;
  criterionTitle: string;
  originalChosenLevel: string;
  chosenLevel: string;
  derivedPoints: number;
  finalPoints: number;
  maxPoints: number;
  confidence: number;
  oneLineReason: string;
  evidence: CriterionEvidenceQuote[];
  appliedRules: CriterionAppliedRule[];
  hardFlags: GradingHardFlag[];
  routingStatus: GradingRouteBucket;
  routingReasons: string[];
  secondPassRun: boolean;
  secondPassChosenLevel: string | null;
  secondPassAgreed: boolean | null;
}

export interface DeterministicSubmissionEvaluation {
  criteria: DeterministicCriterionEvaluation[];
  subtotalPoints: number;
  latePenaltyPoints: number;
  totalPoints: number;
  overallRoute: GradingRouteBucket;
  overallReasons: string[];
  submissionAppliedRules: CriterionAppliedRule[];
}

export function evaluateDeterministicGrading(params: {
  assignment: Assignment;
  studentText: string;
  submittedAt?: string | null;
  isLate?: boolean;
  confidenceThreshold: number;
  rules: AssignmentGradingRule[];
  rawOutputs: RawAiCriterionOutput[];
  secondPassByCriterionId?: Map<string, { chosenLevel: string }>;
  heuristicHardFlags?: Array<'too_short' | 'off_topic' | 'prompt_injection' | 'wrong_language'>;
}): DeterministicSubmissionEvaluation {
  const wordCount = countWordsInText(params.studentText);
  const daysLate = computeDaysLate(
    params.assignment.dueDate,
    params.assignment.dueTime,
    params.submittedAt
  );
  const isActuallyLate = Boolean(params.isLate || daysLate > 0);
  const enabledRules = (params.rules ?? []).filter((r) => r.enabled);
  const rawByCriterion = new Map(params.rawOutputs.map((r) => [r.criterionId, r]));

  const evaluatedCriteria: DeterministicCriterionEvaluation[] = [];

  for (const crit of params.assignment.rubric ?? []) {
    const raw = rawByCriterion.get(crit.id);
    const resolved = resolveRubricLevel(crit, raw?.chosenLevel ?? '');
    let currentIndex = resolved.levelIndexAsc;
    const originalChosenLevel = resolved.level.label;
    const derivedPoints = resolved.level.points;

    const confidence = Math.max(
      0,
      Math.min(100, Math.round(Number(raw?.confidence ?? 50) || 0))
    );

    const flags = new Set<GradingHardFlag>();
    const routingReasons: string[] = [];
    const appliedRules: CriterionAppliedRule[] = [];

    for (const f of raw?.hardFlags ?? []) {
      flags.add(f);
    }
    for (const f of params.heuristicHardFlags ?? []) {
      flags.add(f);
    }

    // 1. Verbatim quote verification (every evidence quote must appear verbatim in student text)
    const verifiedEvidence: CriterionEvidenceQuote[] = (raw?.evidence ?? [])
      .filter((e) => typeof e.quote === 'string' && e.quote.trim().length > 0)
      .slice(0, 6)
      .map((e) => {
        const check = verifyVerbatimQuote(params.studentText, e.quote);
        return {
          quote: e.quote.trim(),
          referenceLabel: (e.referenceLabel || resolved.level.label).trim(),
          referenceType: e.referenceType === 'source' ? 'source' : 'rubric_level',
          sourceId: e.sourceId ?? null,
          verifiedVerbatim: check.verified,
          startIndex: check.startIndex,
          endIndex: check.endIndex,
        };
      });

    if (verifiedEvidence.some((e) => !e.verifiedVerbatim)) {
      flags.add('unverified_quote');
      routingReasons.push('unverified_quote');
    }

    // 2. Borderline 2nd-pass check
    const secondPass = params.secondPassByCriterionId?.get(crit.id);
    let secondPassRun = false;
    let secondPassChosenLevel: string | null = null;
    let secondPassAgreed: boolean | null = null;
    if (secondPass) {
      secondPassRun = true;
      const secondResolved = resolveRubricLevel(crit, secondPass.chosenLevel);
      secondPassChosenLevel = secondResolved.level.label;
      secondPassAgreed = secondResolved.level.label === originalChosenLevel;
      if (!secondPassAgreed) {
        flags.add('borderline_disagreement');
        routingReasons.push('borderline_disagreement');
      }
    }

    // 3. Apply criterion-scoped & global structured rules
    let route: GradingRouteBucket = 'ai_suggested';

    const applicableRules = enabledRules.filter(
      (r) => !r.criterionId || r.criterionId === crit.id
    );

    for (const rule of applicableRules) {
      if (rule.ruleType === 'cap_level_on_condition') {
        const cond = rule.params.condition ?? 'word_count_lt';
        const triggered =
          (cond === 'word_count_lt' && wordCount < (rule.params.minWords ?? 50)) ||
          (cond === 'late_submission' && isActuallyLate);
        if (triggered && rule.params.maxLevelLabel) {
          const capResolved = resolveRubricLevel(crit, rule.params.maxLevelLabel);
          if (currentIndex > capResolved.levelIndexAsc) {
            const beforePts = resolved.sortedAsc[currentIndex].points;
            currentIndex = capResolved.levelIndexAsc;
            const afterPts = resolved.sortedAsc[currentIndex].points;
            appliedRules.push({
              ruleId: rule.id,
              ruleType: rule.ruleType,
              label: rule.label,
              effect: `Capped at ${capResolved.level.label} (${afterPts} pts)`,
              pointsDelta: afterPts - beforePts,
              cappedToLevel: capResolved.level.label,
            });
          }
        }
      } else if (rule.ruleType === 'require_elements') {
        const required = (rule.params.requiredElements ?? [])
          .map((s) => s.trim())
          .filter(Boolean);
        const lowerText = params.studentText.toLowerCase();
        const missing = required.filter((el) => !lowerText.includes(el.toLowerCase()));
        if (missing.length > 0) {
          flags.add('missing_required_element');
          if (rule.params.missingAction === 'lower_level' && currentIndex > 0) {
            const beforePts = resolved.sortedAsc[currentIndex].points;
            currentIndex -= 1;
            const afterPts = resolved.sortedAsc[currentIndex].points;
            appliedRules.push({
              ruleId: rule.id,
              ruleType: rule.ruleType,
              label: rule.label,
              effect: `Missing required element (${missing.join(', ')}): lowered to ${resolved.sortedAsc[currentIndex].label}`,
              pointsDelta: afterPts - beforePts,
              cappedToLevel: resolved.sortedAsc[currentIndex].label,
            });
          } else {
            route = 'needs_review';
            routingReasons.push('missing_required_element');
            appliedRules.push({
              ruleId: rule.id,
              ruleType: rule.ruleType,
              label: rule.label,
              effect: `Missing required element (${missing.join(', ')}): flagged for review`,
              forcedRoute: 'needs_review',
            });
          }
        }
      } else if (rule.ruleType === 'force_review_on_condition') {
        const cond = rule.params.condition;
        const triggered =
          (cond === 'word_count_lt' && wordCount < (rule.params.minWords ?? 50)) ||
          (cond === 'late_submission' && isActuallyLate) ||
          (cond === 'confidence_lt' && confidence < (rule.params.confidenceThreshold ?? params.confidenceThreshold)) ||
          (cond === 'off_topic' && flags.has('off_topic')) ||
          (cond === 'wrong_language' && flags.has('wrong_language')) ||
          (cond === 'prompt_injection' && flags.has('prompt_injection'));
        if (triggered) {
          flags.add('forced_review_rule');
          if (route !== 'blocked') route = 'needs_review';
          routingReasons.push('forced_review_rule');
          appliedRules.push({
            ruleId: rule.id,
            ruleType: rule.ruleType,
            label: rule.label,
            effect: 'Forced lecturer review',
            forcedRoute: 'needs_review',
          });
        }
      } else if (rule.ruleType === 'block_on_condition') {
        const triggers = rule.params.blockConditions ?? ['off_topic', 'wrong_language', 'prompt_injection'];
        const matched = triggers.filter((trig) => flags.has(trig));
        if (matched.length > 0) {
          route = 'blocked';
          routingReasons.push(...matched);
          appliedRules.push({
            ruleId: rule.id,
            ruleType: rule.ruleType,
            label: rule.label,
            effect: `Blocked (${matched.join(', ')})`,
            forcedRoute: 'blocked',
          });
        }
      }
    }

    // 4. Hard-flag & confidence threshold routing guardrails
    if (route !== 'blocked') {
      if (
        flags.has('too_short') ||
        flags.has('off_topic') ||
        flags.has('prompt_injection') ||
        flags.has('wrong_language') ||
        flags.has('unverified_quote') ||
        flags.has('borderline_disagreement')
      ) {
        route = 'needs_review';
        for (const f of flags) {
          if (!routingReasons.includes(f)) routingReasons.push(f);
        }
      }
      if (confidence < params.confidenceThreshold) {
        flags.add('below_confidence_threshold');
        route = 'needs_review';
        if (!routingReasons.includes('below_confidence_threshold')) {
          routingReasons.push('below_confidence_threshold');
        }
      }
    }

    const finalLevel = resolved.sortedAsc[currentIndex];
    evaluatedCriteria.push({
      criterionId: crit.id,
      criterionTitle: crit.title,
      originalChosenLevel,
      chosenLevel: finalLevel.label,
      derivedPoints,
      finalPoints: finalLevel.points,
      maxPoints: crit.maxPoints,
      confidence,
      oneLineReason: (raw?.oneLineReason ?? '').trim(),
      evidence: verifiedEvidence,
      appliedRules,
      hardFlags: Array.from(flags),
      routingStatus: route,
      routingReasons: Array.from(new Set(routingReasons)),
      secondPassRun,
      secondPassChosenLevel,
      secondPassAgreed,
    });
  }

  // 5. Submission-level late penalty rule
  const subtotalPoints = evaluatedCriteria.reduce((acc, c) => acc + c.finalPoints, 0);
  let latePenaltyPoints = 0;
  const submissionAppliedRules: CriterionAppliedRule[] = [];

  if (daysLate > 0) {
    for (const rule of enabledRules) {
      if (rule.ruleType === 'late_penalty_per_day') {
        const perDay = Math.max(0, Number(rule.params.penaltyPointsPerDay ?? 0));
        if (perDay > 0) {
          const rawPenalty = perDay * daysLate;
          const cap =
            typeof rule.params.maxPenaltyPoints === 'number' && rule.params.maxPenaltyPoints > 0
              ? rule.params.maxPenaltyPoints
              : params.assignment.points;
          const applied = Math.min(cap, rawPenalty);
          latePenaltyPoints += applied;
          submissionAppliedRules.push({
            ruleId: rule.id,
            ruleType: rule.ruleType,
            label: rule.label,
            effect: `-${applied} pts (${daysLate}d late × ${perDay}/day)`,
            pointsDelta: -applied,
          });
        }
      }
    }
  }

  const totalPoints = Math.max(
    0,
    Math.min(params.assignment.points, Math.round(subtotalPoints - latePenaltyPoints))
  );

  // Overall submission bucket: blocked > needs_review > ai_suggested
  let overallRoute: GradingRouteBucket = 'ai_suggested';
  if (evaluatedCriteria.some((c) => c.routingStatus === 'blocked')) {
    overallRoute = 'blocked';
  } else if (evaluatedCriteria.some((c) => c.routingStatus === 'needs_review')) {
    overallRoute = 'needs_review';
  }

  const overallReasons = Array.from(
    new Set(evaluatedCriteria.flatMap((c) => c.routingReasons))
  );

  return {
    criteria: evaluatedCriteria,
    subtotalPoints,
    latePenaltyPoints,
    totalPoints,
    overallRoute,
    overallReasons,
    submissionAppliedRules,
  };
}

/**
 * Produces the clean, student-safe "Judged against" source label list per criterion
 * (e.g. ["CEFR A2 Writing", "CPMK-2"]) shown ONLY after grade release.
 * Never includes prompts, confidence scores, model notes, or lecturer-only notes.
 */
export function buildStudentJudgedAgainstMap(params: {
  rubric: RubricCriterion[];
  links: GradingContextLink[];
  sourceLabelById: Map<string, string>;
}): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const crit of params.rubric ?? []) {
    const labels: string[] = [];
    for (const link of params.links) {
      if (link.criterionId !== crit.id) continue;
      // Never expose private lecturer notes (model answers / common errors) to students
      if (link.sourceType === 'lecturer_note') continue;
      const label = params.sourceLabelById.get(link.sourceId);
      if (label && !labels.includes(label)) {
        labels.push(label);
      }
    }
    if (labels.length > 0) {
      out[crit.id] = labels;
    }
  }
  return out;
}
