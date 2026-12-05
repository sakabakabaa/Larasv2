export interface BuilderElementLike {
  id?: string;
  type?: string;
  title?: string;
  instruction?: string;
  altText?: string;
  mediaUrl?: string;
  mediaName?: string;
  linkUrl?: string;
  options?: unknown[];
  correctOptionIndex?: number;
  [key: string]: unknown;
}

/** `code` is the stable machine id for UI translation; `issue` remains the English server text. */
export interface PublishIssue { elementId: string; title: string; issue: string; code: string }

const BUILDER_TEXT_FIELD_LIMITS: ReadonlyArray<readonly [string, number]> = [
  ['id', 200],
  ['activityId', 200],
  ['type', 100],
  ['title', 500],
  ['instruction', 10000],
  ['instructionDe', 10000],
  ['instructionId', 10000],
  ['explanation', 10000],
  ['bodyText', 50000],
  ['passageText', 50000],
  ['linkUrl', 2048],
  ['linkLabel', 500],
  ['mediaUrl', 2048],
  ['mediaName', 500],
  ['altText', 2000],
  ['answerKeyText', 10000],
  ['gapTemplate', 20000],
  ['captions', 20000],
  ['scaleMinLabel', 200],
  ['scaleMaxLabel', 200],
  ['codeLanguage', 60],
  ['codeSnippet', 50000],
  ['formulaLatex', 10000],
  ['hotspotMode', 40],
  ['stemMode', 40],
];

export function isSafeBuilderUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (/[\u0000-\u001f\u007f\s]/.test(trimmed)) return false;
  if (
    trimmed.startsWith('/api/') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('/media/lessons/')
  ) {
    return !trimmed.startsWith('//') && !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function validateBuilderText(elements: unknown): string | null {
  if (!Array.isArray(elements)) return 'Elements must be an array.';
  if (elements.length > 500) return 'Too many builder elements.';
  for (const [index, value] of elements.entries()) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return `Element ${index} must be an object.`;
    }
    const el = value as Record<string, unknown>;
    for (const [field, maxLen] of BUILDER_TEXT_FIELD_LIMITS) {
      const v = el[field];
      if (v !== undefined) {
        if (typeof v !== 'string') return `${field} must be text.`;
        if (v.length > maxLen) return `${field} is too long.`;
      }
    }
    for (const urlField of ['linkUrl', 'mediaUrl'] as const) {
      const v = el[urlField];
      if (typeof v === 'string' && v.trim() !== '' && !isSafeBuilderUrl(v)) {
        return `${urlField} must be a valid http(s) or app-relative URL.`;
      }
    }
    for (const arrField of ['options', 'sortItems', 'gapAnswers', 'scaleStatements', 'acceptedMediaKinds'] as const) {
      const arr = el[arrField];
      if (arr !== undefined) {
        if (!Array.isArray(arr)) return `${arrField} must be an array.`;
        if (arr.length > 100) return `${arrField} has too many items.`;
        for (const item of arr) {
          if (typeof item !== 'string') return `${arrField} items must be text.`;
          if (item.length > 2000) return `${arrField} item is too long.`;
        }
      }
    }
    if (el.correctOptionIndices !== undefined) {
      if (!Array.isArray(el.correctOptionIndices)) return 'correctOptionIndices must be an array.';
      if (el.correctOptionIndices.length > 100) return 'correctOptionIndices has too many items.';
      for (const idx of el.correctOptionIndices) {
        if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0) {
          return 'correctOptionIndices items must be non-negative integers.';
        }
      }
    }
    if (el.flashcards !== undefined) {
      if (!Array.isArray(el.flashcards)) return 'flashcards must be an array.';
      if (el.flashcards.length > 100) return 'flashcards has too many items.';
      for (const card of el.flashcards) {
        if (!card || typeof card !== 'object' || Array.isArray(card)) return 'flashcards items must be objects.';
        const c = card as Record<string, unknown>;
        if (c.id !== undefined && (typeof c.id !== 'string' || c.id.length > 200)) return 'flashcards.id is invalid.';
        if (c.front !== undefined && (typeof c.front !== 'string' || c.front.length > 2000)) return 'flashcards.front is invalid.';
        if (c.back !== undefined && (typeof c.back !== 'string' || c.back.length > 5000)) return 'flashcards.back is invalid.';
        if (c.hint !== undefined && (typeof c.hint !== 'string' || c.hint.length > 1000)) return 'flashcards.hint is invalid.';
      }
    }
    if (el.accordionItems !== undefined) {
      if (!Array.isArray(el.accordionItems)) return 'accordionItems must be an array.';
      if (el.accordionItems.length > 50) return 'accordionItems has too many items.';
      for (const item of el.accordionItems) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return 'accordionItems items must be objects.';
        const a = item as Record<string, unknown>;
        if (a.id !== undefined && (typeof a.id !== 'string' || a.id.length > 200)) return 'accordionItems.id is invalid.';
        if (a.heading !== undefined && (typeof a.heading !== 'string' || a.heading.length > 500)) return 'accordionItems.heading is invalid.';
        if (a.body !== undefined && (typeof a.body !== 'string' || a.body.length > 15000)) return 'accordionItems.body is invalid.';
      }
    }
    if (el.categories !== undefined) {
      if (!Array.isArray(el.categories)) return 'categories must be an array.';
      if (el.categories.length > 20) return 'categories has too many items.';
      for (const cat of el.categories) {
        if (!cat || typeof cat !== 'object' || Array.isArray(cat)) return 'categories items must be objects.';
        const c = cat as Record<string, unknown>;
        if (c.id !== undefined && (typeof c.id !== 'string' || c.id.length > 200)) return 'categories.id is invalid.';
        if (c.label !== undefined && (typeof c.label !== 'string' || c.label.length > 300)) return 'categories.label is invalid.';
      }
    }
    if (el.categorizeItems !== undefined) {
      if (!Array.isArray(el.categorizeItems)) return 'categorizeItems must be an array.';
      if (el.categorizeItems.length > 100) return 'categorizeItems has too many items.';
      for (const item of el.categorizeItems) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return 'categorizeItems items must be objects.';
        const it = item as Record<string, unknown>;
        if (it.id !== undefined && (typeof it.id !== 'string' || it.id.length > 200)) return 'categorizeItems.id is invalid.';
        if (it.text !== undefined && (typeof it.text !== 'string' || it.text.length > 1000)) return 'categorizeItems.text is invalid.';
        if (it.categoryId !== undefined && (typeof it.categoryId !== 'string' || it.categoryId.length > 200)) return 'categorizeItems.categoryId is invalid.';
      }
    }
    if (el.hotspots !== undefined) {
      if (!Array.isArray(el.hotspots)) return 'hotspots must be an array.';
      if (el.hotspots.length > 50) return 'hotspots has too many items.';
      for (const zone of el.hotspots) {
        if (!zone || typeof zone !== 'object' || Array.isArray(zone)) return 'hotspots items must be objects.';
        const z = zone as Record<string, unknown>;
        if (z.id !== undefined && (typeof z.id !== 'string' || z.id.length > 200)) return 'hotspots.id is invalid.';
        if (typeof z.xPct !== 'number' || !Number.isFinite(z.xPct) || z.xPct < 0 || z.xPct > 100) return 'hotspots.xPct must be 0..100.';
        if (typeof z.yPct !== 'number' || !Number.isFinite(z.yPct) || z.yPct < 0 || z.yPct > 100) return 'hotspots.yPct must be 0..100.';
        if (z.radiusPct !== undefined && (typeof z.radiusPct !== 'number' || !Number.isFinite(z.radiusPct) || z.radiusPct < 1 || z.radiusPct > 50)) return 'hotspots.radiusPct is invalid.';
        if (z.label !== undefined && (typeof z.label !== 'string' || z.label.length > 300)) return 'hotspots.label is invalid.';
        if (z.detail !== undefined && (typeof z.detail !== 'string' || z.detail.length > 4000)) return 'hotspots.detail is invalid.';
        if (z.isTarget !== undefined && typeof z.isTarget !== 'boolean') return 'hotspots.isTarget must be boolean.';
      }
    }
    if (el.pairs !== undefined) {
      if (!Array.isArray(el.pairs)) return 'pairs must be an array.';
      if (el.pairs.length > 100) return 'pairs has too many items.';
      for (const pair of el.pairs) {
        if (!pair || typeof pair !== 'object' || Array.isArray(pair)) return 'pairs items must be objects.';
        const p = pair as Record<string, unknown>;
        for (const side of ['left', 'right'] as const) {
          if (p[side] !== undefined && typeof p[side] !== 'string') return `pairs.${side} must be text.`;
          if (typeof p[side] === 'string' && p[side].length > 2000) return `pairs.${side} is too long.`;
        }
      }
    }
    if (el.explainerSteps !== undefined) {
      if (!Array.isArray(el.explainerSteps)) return 'explainerSteps must be an array.';
      if (el.explainerSteps.length > 50) return 'explainerSteps has too many items.';
      for (const step of el.explainerSteps) {
        if (!step || typeof step !== 'object' || Array.isArray(step)) return 'explainerSteps items must be objects.';
        const s = step as Record<string, unknown>;
        if (s.heading !== undefined && typeof s.heading !== 'string') return 'explainerSteps.heading must be text.';
        if (typeof s.heading === 'string' && s.heading.length > 500) return 'explainerSteps.heading is too long.';
        if (s.detail !== undefined && typeof s.detail !== 'string') return 'explainerSteps.detail must be text.';
        if (typeof s.detail === 'string' && s.detail.length > 10000) return 'explainerSteps.detail is too long.';
      }
    }
    for (const boolField of ['showGerman', 'showIndonesianSubtitle', 'accordionAllowMultiple', 'partialCredit', 'allowStudentResponse'] as const) {
      if (el[boolField] !== undefined && typeof el[boolField] !== 'boolean') return `${boolField} must be a boolean.`;
    }
    for (const numField of ['scaleMin', 'scaleMax', 'maxUploadMb'] as const) {
      if (el[numField] !== undefined && (typeof el[numField] !== 'number' || !Number.isFinite(el[numField]))) {
        return `${numField} must be a number.`;
      }
    }
  }
  return null;
}

export interface ActivityMetaLike {
  id?: string;
  title?: string;
  titleDe?: string;
  plannedMinutes?: number;
}

export function checkPublishIssues(elements: BuilderElementLike[], activities?: ActivityMetaLike[] | null) {
  const mustFix: PublishIssue[] = [];
  const warnings: PublishIssue[] = [];
  for (const el of elements) {
    const elementId = String(el.id ?? '');
    const title = String(el.title ?? 'Untitled');
    const add = (code: string, issue: string) => mustFix.push({ elementId, title, issue, code });
    if (['text', 'short_answer', 'long_answer', 'writing', 'reflection', 'passage'].includes(String(el.type)) && !String(el.instruction ?? el.bodyText ?? el.passageText ?? '').trim()) add('requiredTextEmpty', 'Required text is empty.');
    if (el.type === 'image' && !String(el.altText ?? '').trim()) add('imageAltMissing', 'Missing alt text on image block.');
    if (['image', 'audio', 'video', 'file'].includes(String(el.type)) && !el.mediaUrl && !el.mediaName) add('mediaMissing', `Missing ${el.type} media file.`);
    if (typeof el.linkUrl === 'string' && el.linkUrl.trim() !== '' && !isSafeBuilderUrl(el.linkUrl)) {
      add('linkUrlInvalid', 'Link URL must be a valid http(s) or app-relative URL.');
    }
    if (typeof el.mediaUrl === 'string' && el.mediaUrl.trim() !== '' && !isSafeBuilderUrl(el.mediaUrl)) {
      add('mediaUrlInvalid', 'Media URL must be a valid http(s) or app-relative URL.');
    }
    if (el.type === 'mcq' && (!Array.isArray(el.options) || !el.options.length || !Number.isInteger(el.correctOptionIndex))) add('mcqAnswerMissing', 'Multiple choice block needs a correct answer.');
    if (el.type === 'multi_select') {
      const opts = Array.isArray(el.options) ? el.options : [];
      const correct = Array.isArray(el.correctOptionIndices) ? el.correctOptionIndices : [];
      if (opts.length < 2 || correct.length === 0) add('multiSelectAnswerMissing', 'Multi-select block needs at least two options and one correct answer.');
    }
    if (el.type === 'categorize') {
      const cats = Array.isArray(el.categories) ? el.categories : [];
      const items = Array.isArray(el.categorizeItems) ? el.categorizeItems : [];
      if (cats.length < 2 || items.length < 2) add('categorizeInvalid', 'Categorize block needs at least two categories and two items.');
    }
    if (el.type === 'flashcards') {
      const cards = Array.isArray(el.flashcards) ? el.flashcards : [];
      if (cards.length === 0) add('flashcardsEmpty', 'Flashcards block needs at least one card.');
    }
    if (el.type === 'accordion') {
      const items = Array.isArray(el.accordionItems) ? el.accordionItems : [];
      if (items.length === 0) add('accordionEmpty', 'Accordion block needs at least one section.');
    }
    if (el.type === 'hotspot') {
      if (!el.mediaUrl) add('hotspotImageMissing', 'Image hotspot block needs an image.');
      const zones = Array.isArray(el.hotspots) ? el.hotspots : [];
      if (zones.length === 0) add('hotspotZonesMissing', 'Image hotspot block needs at least one pin or target zone.');
    }
    if (el.type === 'code_math') {
      const hasSnippet = String(el.codeSnippet ?? '').trim().length > 0;
      const hasFormula = String(el.formulaLatex ?? '').trim().length > 0;
      const hasInstruction = String(el.instruction ?? '').trim().length > 0;
      if (!hasSnippet && !hasFormula && !hasInstruction) add('codeMathEmpty', 'Code or math block needs content.');
    }
    if (el.type === 'video' && !String(el.captions ?? '').trim()) warnings.push({ elementId, title, issue: 'Add captions for this video.', code: 'videoCaptionsSuggested' });
  }
  if (Array.isArray(activities) && activities.length > 0) {
    const countByActivity = new Map<string, number>();
    for (const el of elements) {
      const actId = typeof el.activityId === 'string' ? el.activityId.trim() : '';
      if (actId) countByActivity.set(actId, (countByActivity.get(actId) ?? 0) + 1);
    }
    for (const act of activities) {
      const actId = String(act?.id ?? '').trim();
      const rawTitle = typeof act?.title === 'string' ? act.title.trim() : '';
      const label = rawTitle || actId || 'Untitled activity';
      if (actId && (countByActivity.get(actId) ?? 0) === 0) {
        mustFix.push({
          elementId: actId,
          title: label,
          issue: 'Activity has no elements.',
          code: 'activityEmpty',
        });
      }
      if (!rawTitle) {
        warnings.push({
          elementId: actId,
          title: label,
          issue: 'Activity is missing a title.',
          code: 'activityTitleMissing',
        });
      }
    }
  }
  return { mustFix, warnings };
}

export interface MergeConflict { elementId: string; field: string; base: unknown; current: unknown; incoming: unknown }
export function mergeDraftElements<T extends { id: string }>(base: T[], current: T[], incoming: T[]) {
  const b = new Map(base.map((e) => [e.id, e]));
  const c = new Map(current.map((e) => [e.id, e]));
  const i = new Map(incoming.map((e) => [e.id, e]));
  const conflicts: MergeConflict[] = [];
  const result: T[] = [];
  for (const id of new Set([...b.keys(), ...c.keys(), ...i.keys()])) {
    const before = b.get(id), ours = c.get(id), theirs = i.get(id);
    if (!before) { if (ours && theirs && JSON.stringify(ours) !== JSON.stringify(theirs)) conflicts.push({ elementId:id, field:'$element', base:undefined, current:ours, incoming:theirs }); else if (ours ?? theirs) result.push((ours ?? theirs)!); continue; }
    if (!ours && !theirs) continue;
    if (!ours || !theirs) {
      const surviving = ours ?? theirs;
      if (surviving && JSON.stringify(surviving) !== JSON.stringify(before)) {
        conflicts.push({ elementId: id, field: '$element', base: before, current: ours, incoming: theirs });
      }
      continue;
    }
    const merged = { ...before } as T;
    for (const field of new Set([...Object.keys(before), ...Object.keys(ours), ...Object.keys(theirs)])) {
      const bv = (before as Record<string, unknown>)[field], cv = (ours as Record<string, unknown>)[field], iv = (theirs as Record<string, unknown>)[field];
      if (JSON.stringify(cv) === JSON.stringify(iv)) (merged as Record<string, unknown>)[field] = cv;
      else if (JSON.stringify(cv) === JSON.stringify(bv)) (merged as Record<string, unknown>)[field] = iv;
      else if (JSON.stringify(iv) === JSON.stringify(bv)) (merged as Record<string, unknown>)[field] = cv;
      else { conflicts.push({ elementId:id, field, base:bv, current:cv, incoming:iv }); (merged as Record<string, unknown>)[field] = cv; }
    }
    result.push(merged);
  }
  return { elements: result, conflicts };
}

export function importDocumentText(raw: string) {
  return raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line, index) => {
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    const uniqueSuffix =
      typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}-${index}`;
    const id = `import-${uniqueSuffix}`;
    return heading
      ? { id, type: 'text', title: heading[2], instruction: heading[2], instructionDe: heading[2], showGerman: true, points: 0 }
      : { id, type: 'passage', title: `Imported paragraph ${index + 1}`, instruction: 'Read this section.', instructionDe: 'Lesen Sie diesen Abschnitt.', passageText: line, points: 0 };
  });
}
