import type {
  ActivityElement,
  ActivityMeta,
  RubricCriterion,
  RubricLevel,
} from '../types/lms';
import { getRequiredInteractiveElements } from './interactiveAssignment';
import {
  checkPublishIssues,
  type BuilderElementLike,
  type PublishIssue,
} from './publishIssues';

export const ALLOWED_ASSIGNMENT_CATEGORIES_LIST = [
  'Assignments',
  'Quizzes',
  'Midterm',
  'Final',
  'Labs',
  'Essays',
] as const;

export function defaultAssignmentDueDate(now: Date = new Date()): string {
  const target = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, '0');
  const day = String(target.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeRubricTotalPoints(
  rubric: ReadonlyArray<Pick<RubricCriterion, 'maxPoints'>> | undefined | null
): number {
  if (!Array.isArray(rubric)) return 0;
  return rubric.reduce(
    (sum, criterion) =>
      sum + (typeof criterion?.maxPoints === 'number' && Number.isFinite(criterion.maxPoints) ? criterion.maxPoints : 0),
    0
  );
}

export function computeElementsTotalPoints(
  elements: ReadonlyArray<Pick<ActivityElement, 'points'>> | undefined | null
): number {
  if (!Array.isArray(elements)) return 0;
  return elements.reduce(
    (sum, el) =>
      sum + (typeof el?.points === 'number' && Number.isFinite(el.points) && el.points > 0 ? el.points : 0),
    0
  );
}

export function buildRubricCriterion(input: {
  id?: string;
  title: string;
  maxPoints: number;
  exemplary?: string;
  proficient?: string;
  developing?: string;
  levels?: RubricLevel[];
}): RubricCriterion {
  const maxPoints = Math.max(0, Math.round(input.maxPoints));
  const id = input.id?.trim() || `rc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const levels: RubricLevel[] =
    Array.isArray(input.levels) && input.levels.length > 0
      ? input.levels.map((lvl) => ({
          label: String(lvl.label ?? '').trim() || 'Level',
          points: Number.isFinite(lvl.points) ? Math.max(0, Math.round(lvl.points)) : 0,
          description: String(lvl.description ?? '').trim(),
        }))
      : [
          {
            label: 'Exemplary',
            points: maxPoints,
            description: input.exemplary?.trim() || 'Exceeds expectations cleanly.',
          },
          {
            label: 'Proficient',
            points: Math.round(maxPoints * 0.8),
            description: input.proficient?.trim() || 'Meets core goals.',
          },
          {
            label: 'Developing',
            points: Math.round(maxPoints * 0.55),
            description: input.developing?.trim() || 'Needs further depth.',
          },
        ];

  return {
    id,
    title: input.title.trim(),
    maxPoints,
    levels,
  };
}

export function deriveAssignmentBriefFromElements(
  brief: string | undefined | null,
  elements: ReadonlyArray<ActivityElement> | undefined | null
): string {
  const trimmed = (brief ?? '').trim();
  if (trimmed) return trimmed;
  if (!Array.isArray(elements) || elements.length === 0) return '';

  const preferredOrder = ['text', 'passage', 'writing', 'short_answer', 'reflection'];
  const candidates = [
    ...elements.filter((el) => preferredOrder.includes(el.type)),
    ...elements.filter((el) => !preferredOrder.includes(el.type)),
  ];

  for (const el of candidates) {
    const raw =
      (el.bodyText ?? '').trim() ||
      (el.passageText ?? '').trim() ||
      (el.instruction ?? '').trim() ||
      (el.title ?? '').trim();
    if (!raw) continue;
    const singleLine = raw.replace(/\s+/g, ' ').trim();
    if (singleLine.length <= 240) return singleLine;
    return `${singleLine.slice(0, 237).trimEnd()}...`;
  }
  return '';
}

export interface AssignmentPublishValidationResult {
  mustFix: PublishIssue[];
  warnings: PublishIssue[];
}

/**
 * Validate an assignment before transitioning from Draft -> Published.
 * Covers assignment metadata (title, points, rubric sum), activity structure,
 * answerable block presence, and objective answer keys.
 */
export function checkAssignmentPublishIssues(params: {
  title: string;
  points: number;
  elements: ActivityElement[];
  activities?: ActivityMeta[] | null;
  rubric?: RubricCriterion[] | null;
}): AssignmentPublishValidationResult {
  const { title, points, elements, activities, rubric } = params;
  const base = checkPublishIssues(elements as unknown as BuilderElementLike[], activities);
  const mustFix: PublishIssue[] = [...base.mustFix];
  const warnings: PublishIssue[] = [...base.warnings];

  if (!title || !title.trim()) {
    mustFix.push({
      elementId: '__assignment__',
      title: 'Assignment Settings',
      code: 'assignmentTitleMissing',
      issue: 'Assignment title is required.',
    });
  }

  if (typeof points !== 'number' || !Number.isFinite(points) || points <= 0) {
    mustFix.push({
      elementId: '__assignment__',
      title: 'Assignment Settings',
      code: 'assignmentPointsInvalid',
      issue: 'Total points must be greater than 0.',
    });
  }

  const requiredElements = getRequiredInteractiveElements(elements);
  if (requiredElements.length === 0) {
    mustFix.push({
      elementId: '__assignment__',
      title: 'Assignment Blocks',
      code: 'assignmentNoAnswerableBlock',
      issue: 'Add at least one answerable question or writing block before publishing.',
    });
  }

  // Objective answer key checks (gap_fill, pair_match, sort_list; mcq is already checked by checkPublishIssues)
  for (const el of elements) {
    const elTitle = el.title?.trim() || 'Untitled';
    if (el.type === 'mcq') {
      const options = Array.isArray(el.options) ? el.options : [];
      const validIdx =
        typeof el.correctOptionIndex === 'number' &&
        Number.isInteger(el.correctOptionIndex) &&
        el.correctOptionIndex >= 0 &&
        el.correctOptionIndex < options.length;
      const alreadyReported = mustFix.some(
        (m) => m.elementId === el.id && m.code === 'mcqAnswerMissing'
      );
      if (!alreadyReported && (!validIdx || options.some((o) => !String(o ?? '').trim()))) {
        mustFix.push({
          elementId: el.id,
          title: elTitle,
          code: 'mcqAnswerMissing',
          issue: 'Multiple choice block needs valid non-empty options and a correct answer.',
        });
      }
    } else if (el.type === 'gap_fill') {
      const blanks = Math.max(0, (el.gapTemplate ?? '').split('___').length - 1);
      const answers = Array.isArray(el.gapAnswers) ? el.gapAnswers : [];
      if (blanks === 0 || answers.length < blanks || answers.slice(0, blanks).some((a) => !a.trim())) {
        mustFix.push({
          elementId: el.id,
          title: elTitle,
          code: 'gapFillKeyMissing',
          issue: 'Gap-fill block needs at least one ___ blank and matching non-empty answer keys.',
        });
      }
    } else if (el.type === 'pair_match') {
      const pairs = Array.isArray(el.pairs) ? el.pairs : [];
      if (pairs.length === 0 || pairs.some((p) => !p.left?.trim() || !p.right?.trim())) {
        mustFix.push({
          elementId: el.id,
          title: elTitle,
          code: 'pairMatchKeyMissing',
          issue: 'Pairing match block needs at least one complete left/right pair.',
        });
      }
    } else if (el.type === 'sort_list') {
      const items = Array.isArray(el.sortItems) ? el.sortItems : [];
      if (items.length < 2 || items.some((item) => !item.trim())) {
        mustFix.push({
          elementId: el.id,
          title: elTitle,
          code: 'sortListItemsMissing',
          issue: 'Sorting list block needs at least two non-empty items.',
        });
      }
    } else if (el.type === 'multi_select') {
      const options = Array.isArray(el.options) ? el.options : [];
      const correct = Array.isArray(el.correctOptionIndices) ? el.correctOptionIndices : [];
      const validCorrect = correct.filter(
        (idx) => typeof idx === 'number' && Number.isInteger(idx) && idx >= 0 && idx < options.length
      );
      const alreadyReported = mustFix.some(
        (m) => m.elementId === el.id && m.code === 'multiSelectAnswerMissing'
      );
      if (!alreadyReported && (options.length < 2 || validCorrect.length === 0 || options.some((o) => !String(o ?? '').trim()))) {
        mustFix.push({
          elementId: el.id,
          title: elTitle,
          code: 'multiSelectAnswerMissing',
          issue: 'Multi-select block needs valid non-empty options and at least one correct answer.',
        });
      }
    } else if (el.type === 'categorize') {
      const cats = Array.isArray(el.categories) ? el.categories : [];
      const catIds = new Set(cats.map((c) => c.id));
      const items = Array.isArray(el.categorizeItems) ? el.categorizeItems : [];
      const alreadyReported = mustFix.some(
        (m) => m.elementId === el.id && m.code === 'categorizeInvalid'
      );
      if (
        !alreadyReported &&
        (cats.length < 2 ||
          items.length < 2 ||
          cats.some((c) => !c.label?.trim()) ||
          items.some((it) => !it.text?.trim() || !it.categoryId || !catIds.has(it.categoryId)))
      ) {
        mustFix.push({
          elementId: el.id,
          title: elTitle,
          code: 'categorizeInvalid',
          issue: 'Categorize block needs labeled categories and items assigned to valid categories.',
        });
      }
    } else if (el.type === 'hotspot' && el.hotspotMode === 'quiz') {
      const targets = (Array.isArray(el.hotspots) ? el.hotspots : []).filter((z) => z.isTarget !== false);
      const alreadyReported = mustFix.some(
        (m) => m.elementId === el.id && m.code === 'hotspotZonesMissing'
      );
      if (!alreadyReported && targets.length === 0) {
        mustFix.push({
          elementId: el.id,
          title: elTitle,
          code: 'hotspotZonesMissing',
          issue: 'Hotspot quiz block needs at least one target zone.',
        });
      }
    }
  }

  if (Array.isArray(rubric) && rubric.length > 0) {
    for (const criterion of rubric) {
      if (!criterion.title?.trim()) {
        mustFix.push({
          elementId: '__rubric__',
          title: 'Rubric',
          code: 'rubricCriterionTitleMissing',
          issue: 'Every rubric criterion needs a title.',
        });
        break;
      }
      if (typeof criterion.maxPoints !== 'number' || !Number.isFinite(criterion.maxPoints) || criterion.maxPoints <= 0) {
        mustFix.push({
          elementId: '__rubric__',
          title: criterion.title || 'Rubric',
          code: 'rubricCriterionPointsInvalid',
          issue: 'Every rubric criterion must have max points greater than 0.',
        });
        break;
      }
    }
    const rubricTotal = computeRubricTotalPoints(rubric);
    if (Number.isFinite(points) && points > 0 && rubricTotal !== points) {
      mustFix.push({
        elementId: '__rubric__',
        title: 'Rubric',
        code: 'rubricSumMismatch',
        issue: `Rubric criteria total (${rubricTotal}) must equal assignment points (${points}).`,
      });
    }
  }

  return { mustFix, warnings };
}

export function validateRubricPayload(
  raw: unknown
): { ok: true; rubric: RubricCriterion[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'rubric must be an array.' };
  }
  if (raw.length > 50) {
    return { ok: false, error: 'rubric cannot exceed 50 criteria.' };
  }

  const clean: RubricCriterion[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: `rubric[${i}] must be an object.` };
    }
    const rec = item as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    if (!title || title.length > 200) {
      return { ok: false, error: `rubric[${i}].title must be 1–200 characters.` };
    }
    if (
      typeof rec.maxPoints !== 'number' ||
      !Number.isFinite(rec.maxPoints) ||
      rec.maxPoints <= 0 ||
      rec.maxPoints > 10_000
    ) {
      return {
        ok: false,
        error: `rubric[${i}].maxPoints must be a positive number (<= 10000).`,
      };
    }
    const id =
      typeof rec.id === 'string' && rec.id.trim().length > 0 && rec.id.trim().length <= 120
        ? rec.id.trim()
        : `rc-${Date.now().toString(36)}-${i}`;

    let levels: RubricLevel[] | undefined;
    if (rec.levels !== undefined) {
      if (!Array.isArray(rec.levels) || rec.levels.length > 10) {
        return { ok: false, error: `rubric[${i}].levels must be an array of up to 10 items.` };
      }
      levels = [];
      for (let j = 0; j < rec.levels.length; j += 1) {
        const lvl = rec.levels[j];
        if (!lvl || typeof lvl !== 'object' || Array.isArray(lvl)) {
          return { ok: false, error: `rubric[${i}].levels[${j}] must be an object.` };
        }
        const lRec = lvl as Record<string, unknown>;
        const label = typeof lRec.label === 'string' ? lRec.label.trim() : '';
        if (!label || label.length > 80) {
          return { ok: false, error: `rubric[${i}].levels[${j}].label is invalid.` };
        }
        if (
          typeof lRec.points !== 'number' ||
          !Number.isFinite(lRec.points) ||
          lRec.points < 0 ||
          lRec.points > 10_000
        ) {
          return { ok: false, error: `rubric[${i}].levels[${j}].points is invalid.` };
        }
        const description = typeof lRec.description === 'string' ? lRec.description.trim() : '';
        if (description.length > 1000) {
          return { ok: false, error: `rubric[${i}].levels[${j}].description is too long.` };
        }
        levels.push({
          label,
          points: Math.round(lRec.points),
          description,
        });
      }
    }

    clean.push(
      buildRubricCriterion({
        id,
        title,
        maxPoints: Math.round(rec.maxPoints),
        levels,
      })
    );
  }

  return { ok: true, rubric: clean };
}

export function normalizeRubricSignature(
  rubric: ReadonlyArray<RubricCriterion> | undefined | null
): string {
  if (!Array.isArray(rubric)) return '[]';
  return JSON.stringify(
    rubric.map((criterion) => ({
      id: String(criterion.id ?? '').trim(),
      title: String(criterion.title ?? '').trim(),
      maxPoints:
        typeof criterion.maxPoints === 'number' && Number.isFinite(criterion.maxPoints)
          ? Math.max(0, Math.round(criterion.maxPoints))
          : 0,
      levels: Array.isArray(criterion.levels)
        ? criterion.levels.map((lvl: RubricLevel) => ({
            label: String(lvl.label ?? '').trim(),
            points:
              typeof lvl.points === 'number' && Number.isFinite(lvl.points)
                ? Math.max(0, Math.round(lvl.points))
                : 0,
            description: String(lvl.description ?? '').trim(),
          }))
        : [],
    }))
  );
}

export function shouldSyncRubricDraft(params: {
  assignmentChanged: boolean;
  isRubricFocused: boolean;
  pendingCommits: number;
  isDirty: boolean;
  incomingSignature: string;
  draftSignature: string;
  prevPropSignature: string;
}): boolean {
  if (params.assignmentChanged) return true;
  if (params.isRubricFocused) return false;
  if (params.pendingCommits > 0) return false;
  if (params.isDirty) {
    if (params.incomingSignature === params.draftSignature) return true;
    return params.incomingSignature !== params.prevPropSignature;
  }
  return params.incomingSignature !== params.draftSignature;
}

export function resolveRubricMaxPointsCommit(
  raw: string,
  fallbackMaxPoints: number
): { maxPoints: number; display: string } {
  const safeFallback =
    typeof fallbackMaxPoints === 'number' && Number.isFinite(fallbackMaxPoints)
      ? Math.max(1, Math.min(10_000, Math.round(fallbackMaxPoints)))
      : 1;
  const trimmed = raw.trim();
  if (!trimmed) {
    return { maxPoints: safeFallback, display: String(safeFallback) };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return { maxPoints: safeFallback, display: String(safeFallback) };
  }
  const clamped = Math.max(1, Math.min(10_000, Math.round(parsed)));
  return { maxPoints: clamped, display: String(clamped) };
}
