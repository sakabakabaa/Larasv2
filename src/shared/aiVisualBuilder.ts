import { createDefaultElement, makeElementId } from '../data/builderCatalog';
import { normalizeActivitiesMeta, normalizeElementActivityIds } from './activities';
import { isSafeBuilderUrl } from './publishIssues';
import type {
  AccordionItem,
  ActivityElement,
  ActivityElementType,
  ActivityMeta,
  CategorizeBucket,
  CategorizeItem,
  ElementMediaKind,
  FlashcardItem,
  ImageHotspotZone,
} from '../types/lms';

export const ALL_VISUAL_ELEMENT_TYPES: readonly ActivityElementType[] = [
  'text',
  'passage',
  'image',
  'video',
  'audio',
  'link_file',
  'code_math',
  'explainer',
  'flashcards',
  'accordion',
  'hotspot',
  'mcq',
  'multi_select',
  'gap_fill',
  'sort_list',
  'pair_match',
  'categorize',
  'short_answer',
  'writing',
  'reflection',
  'likert_poll',
  'file_upload',
  'read_confirm',
] as const;

const VALID_ELEMENT_TYPE_SET = new Set<string>(ALL_VISUAL_ELEMENT_TYPES);
const VALID_MEDIA_KINDS = new Set<ElementMediaKind>(['document', 'image', 'audio']);

export const MAX_AI_VISUAL_ELEMENTS = 30;
export const MAX_AI_TEXT_LENGTH = 8000;

function trimText(raw: unknown, fallback = '', maxLen = 4000): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampNum(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function safeUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 1000);
  if (!trimmed) return undefined;
  return isSafeBuilderUrl(trimmed) ? trimmed : undefined;
}

function normalizeSingleElement(
  rawItem: unknown,
  usedIds: Set<string>,
  fallbackActivityId?: string
): { element: ActivityElement; partTitle?: string; partIndex?: number } | null {
  if (!rawItem || typeof rawItem !== 'object') return null;
  const rec = rawItem as Record<string, unknown>;
  const rawType = typeof rec.type === 'string' ? rec.type.trim().toLowerCase() : '';
  if (!VALID_ELEMENT_TYPE_SET.has(rawType)) return null;

  const type = rawType as ActivityElementType;
  const layoutWidth: 'full' | 'half' = rec.layoutWidth === 'half' ? 'half' : 'full';
  const base = createDefaultElement(type, layoutWidth);

  let id =
    typeof rec.id === 'string' && rec.id.trim().length > 0 && rec.id.trim().length <= 120
      ? rec.id.trim()
      : makeElementId('el');
  while (usedIds.has(id)) {
    id = makeElementId('el');
  }
  usedIds.add(id);

  const rawActId =
    typeof rec.activityId === 'string' && rec.activityId.trim()
      ? rec.activityId.trim().slice(0, 120)
      : fallbackActivityId;
  const partTitle = trimText(rec.partTitle, '', 160) || undefined;
  const partIndex =
    typeof rec.partIndex === 'number' && Number.isInteger(rec.partIndex) && rec.partIndex >= 0
      ? rec.partIndex
      : undefined;

  const element: ActivityElement = {
    ...base,
    id,
    ...(rawActId ? { activityId: rawActId } : {}),
    type,
    layoutWidth,
    title: trimText(rec.title, base.title, 200),
    instruction: trimText(rec.instruction, base.instruction, 1500),
    instructionDe: trimText(rec.instructionDe, '', 1500),
    showGerman: Boolean(rec.showGerman && typeof rec.instructionDe === 'string' && rec.instructionDe.trim()),
    plannedMinutes: clampInt(rec.plannedMinutes, 0, 180, base.plannedMinutes ?? 3),
    points: clampInt(rec.points, 0, 500, base.points ?? 0),
    ...(trimText(rec.explanation, '', 2000) ? { explanation: trimText(rec.explanation, '', 2000) } : {}),
  };

  switch (type) {
    case 'text': {
      element.bodyText = trimText(rec.bodyText ?? rec.content, base.bodyText ?? '', MAX_AI_TEXT_LENGTH);
      break;
    }
    case 'passage': {
      element.passageText = trimText(
        rec.passageText ?? rec.bodyText ?? rec.content,
        base.passageText ?? '',
        MAX_AI_TEXT_LENGTH
      );
      break;
    }
    case 'image':
    case 'video':
    case 'audio': {
      const url = safeUrl(rec.mediaUrl ?? rec.url);
      if (url) element.mediaUrl = url;
      else delete element.mediaUrl;
      const mediaName = trimText(rec.mediaName, base.mediaName ?? '', 240);
      if (mediaName) element.mediaName = mediaName;
      const altText = trimText(rec.altText, base.altText ?? '', 400);
      if (altText) element.altText = altText;
      break;
    }
    case 'link_file': {
      const url = safeUrl(rec.linkUrl ?? rec.url);
      element.linkUrl = url ?? base.linkUrl;
      element.linkLabel = trimText(rec.linkLabel, base.linkLabel ?? 'Open Reference', 200);
      break;
    }
    case 'code_math': {
      const mode = rec.stemMode === 'code' || rec.stemMode === 'math'
        ? rec.stemMode
        : typeof rec.codeSnippet === 'string' && rec.codeSnippet.trim() && !rec.formulaLatex
          ? 'code'
          : 'math';
      element.stemMode = mode;
      element.codeLanguage = trimText(rec.codeLanguage, base.codeLanguage ?? 'python', 40);
      element.codeSnippet = trimText(rec.codeSnippet, base.codeSnippet ?? '', MAX_AI_TEXT_LENGTH);
      element.formulaLatex = trimText(rec.formulaLatex, base.formulaLatex ?? '', 2000);
      element.allowStudentResponse = Boolean(rec.allowStudentResponse);
      break;
    }
    case 'explainer': {
      const rawSteps = Array.isArray(rec.explainerSteps ?? rec.steps)
        ? ((rec.explainerSteps ?? rec.steps) as unknown[])
        : [];
      const steps = rawSteps
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const s = item as Record<string, unknown>;
          const heading = trimText(s.heading ?? s.title, '', 200);
          const detail = trimText(s.detail ?? s.body ?? s.content, '', 2000);
          if (!heading && !detail) return null;
          return { heading: heading || 'Step', detail: detail || heading };
        })
        .filter((x): x is { heading: string; detail: string } => x !== null)
        .slice(0, 12);
      if (steps.length > 0) element.explainerSteps = steps;
      break;
    }
    case 'flashcards': {
      const rawCards = Array.isArray(rec.flashcards ?? rec.cards)
        ? ((rec.flashcards ?? rec.cards) as unknown[])
        : [];
      const cards: FlashcardItem[] = rawCards
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const c = item as Record<string, unknown>;
          const front = trimText(c.front ?? c.term, '', 600);
          const back = trimText(c.back ?? c.definition, '', 1500);
          if (!front || !back) return null;
          const hint = trimText(c.hint, '', 400);
          return {
            id: trimText(c.id, makeElementId('fc'), 80),
            front,
            back,
            ...(hint ? { hint } : {}),
          };
        })
        .filter((x): x is FlashcardItem => x !== null)
        .slice(0, 20);
      if (cards.length > 0) element.flashcards = cards;
      break;
    }
    case 'accordion': {
      const rawItems = Array.isArray(rec.accordionItems ?? rec.items)
        ? ((rec.accordionItems ?? rec.items) as unknown[])
        : [];
      const items: AccordionItem[] = rawItems
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const a = item as Record<string, unknown>;
          const heading = trimText(a.heading ?? a.title, '', 240);
          const body = trimText(a.body ?? a.content ?? a.detail, '', 3000);
          if (!heading || !body) return null;
          return {
            id: trimText(a.id, makeElementId('acc'), 80),
            heading,
            body,
          };
        })
        .filter((x): x is AccordionItem => x !== null)
        .slice(0, 15);
      if (items.length > 0) element.accordionItems = items;
      element.accordionAllowMultiple = Boolean(rec.accordionAllowMultiple);
      break;
    }
    case 'hotspot': {
      const url = safeUrl(rec.mediaUrl ?? rec.url);
      if (url) element.mediaUrl = url;
      else delete element.mediaUrl;
      element.altText = trimText(rec.altText, base.altText ?? 'Annotated diagram', 400);
      element.hotspotMode = rec.hotspotMode === 'quiz' ? 'quiz' : 'explore';
      const rawZones = Array.isArray(rec.hotspots) ? (rec.hotspots as unknown[]) : [];
      const zones: ImageHotspotZone[] = rawZones
        .map((item, idx): ImageHotspotZone | null => {
          if (!item || typeof item !== 'object') return null;
          const z = item as Record<string, unknown>;
          const label = trimText(z.label ?? z.title, '', 160);
          if (!label) return null;
          const detail = trimText(z.detail ?? z.description, '', 1000);
          return {
            id: trimText(z.id, makeElementId('hs'), 80),
            label,
            ...(detail ? { detail } : {}),
            xPct: Math.round(clampNum(z.xPct, 5, 95, Math.min(85, 20 + idx * 22))),
            yPct: Math.round(clampNum(z.yPct, 5, 95, idx % 2 === 0 ? 40 : 60)),
            radiusPct: Math.round(clampNum(z.radiusPct, 5, 20, 9)),
            isTarget: Boolean(z.isTarget),
          };
        })
        .filter((x): x is ImageHotspotZone => x !== null)
        .slice(0, 12);
      if (zones.length > 0) {
        if (element.hotspotMode === 'quiz' && !zones.some((z) => z.isTarget)) {
          zones[0] = { ...zones[0], isTarget: true };
        }
        element.hotspots = zones;
      }
      break;
    }
    case 'mcq': {
      const options = Array.isArray(rec.options)
        ? rec.options.map((o) => trimText(o, '', 400)).filter(Boolean).slice(0, 8)
        : [];
      if (options.length >= 2) {
        element.options = options;
        const rawIdx = rec.correctOptionIndex ?? rec.correctIndex ?? 0;
        element.correctOptionIndex = clampInt(rawIdx, 0, options.length - 1, 0);
      }
      break;
    }
    case 'multi_select': {
      const options = Array.isArray(rec.options)
        ? rec.options.map((o) => trimText(o, '', 400)).filter(Boolean).slice(0, 8)
        : [];
      if (options.length >= 2) {
        element.options = options;
        const rawIndices = Array.isArray(rec.correctOptionIndices)
          ? rec.correctOptionIndices
          : [];
        const cleanIndices = Array.from(
          new Set(
            rawIndices
              .map((n) => Number(n))
              .filter((n) => Number.isInteger(n) && n >= 0 && n < options.length)
          )
        ).sort((a, b) => a - b);
        element.correctOptionIndices = cleanIndices.length > 0 ? cleanIndices : [0];
      }
      element.partialCredit = rec.partialCredit === undefined ? true : Boolean(rec.partialCredit);
      break;
    }
    case 'gap_fill': {
      const template = trimText(rec.gapTemplate, '', 3000);
      const answers = Array.isArray(rec.gapAnswers)
        ? rec.gapAnswers.map((a) => trimText(a, '', 200)).filter(Boolean).slice(0, 15)
        : [];
      if (template && template.includes('___') && answers.length > 0) {
        element.gapTemplate = template;
        element.gapAnswers = answers;
      }
      break;
    }
    case 'sort_list': {
      const sortItems = Array.isArray(rec.sortItems)
        ? rec.sortItems.map((s) => trimText(s, '', 400)).filter(Boolean).slice(0, 12)
        : [];
      if (sortItems.length >= 2) {
        element.sortItems = sortItems;
      }
      break;
    }
    case 'pair_match': {
      const rawPairs = Array.isArray(rec.pairs) ? (rec.pairs as unknown[]) : [];
      const pairs = rawPairs
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const p = item as Record<string, unknown>;
          const left = trimText(p.left, '', 300);
          const right = trimText(p.right, '', 300);
          if (!left || !right) return null;
          return { left, right };
        })
        .filter((x): x is { left: string; right: string } => x !== null)
        .slice(0, 12);
      if (pairs.length >= 2) element.pairs = pairs;
      break;
    }
    case 'categorize': {
      const rawCats = Array.isArray(rec.categories) ? (rec.categories as unknown[]) : [];
      const categories: CategorizeBucket[] = rawCats
        .map((item, idx) => {
          if (typeof item === 'string' && item.trim()) {
            return { id: makeElementId(`cat${idx}`), label: item.trim().slice(0, 120) };
          }
          if (!item || typeof item !== 'object') return null;
          const c = item as Record<string, unknown>;
          const label = trimText(c.label ?? c.title ?? c.name, '', 120);
          if (!label) return null;
          return {
            id: trimText(c.id, makeElementId(`cat${idx}`), 80),
            label,
          };
        })
        .filter((x): x is CategorizeBucket => x !== null)
        .slice(0, 6);

      if (categories.length >= 2) {
        const catById = new Map(categories.map((c) => [c.id, c.id]));
        const catByLabel = new Map(categories.map((c) => [c.label.toLowerCase(), c.id]));
        const rawItems = Array.isArray(rec.categorizeItems ?? rec.items)
          ? ((rec.categorizeItems ?? rec.items) as unknown[])
          : [];
        const items: CategorizeItem[] = rawItems
          .map((item): CategorizeItem | null => {
            if (!item || typeof item !== 'object') return null;
            const ci = item as Record<string, unknown>;
            const text = trimText(ci.text ?? ci.label, '', 400);
            if (!text) return null;
            let resolvedCatId = categories[0].id;
            const rawCatId = trimText(ci.categoryId, '', 80);
            const rawCatLabel = trimText(ci.categoryLabel ?? ci.category, '', 120).toLowerCase();
            if (rawCatId && catById.has(rawCatId)) {
              resolvedCatId = catById.get(rawCatId)!;
            } else if (rawCatId && catByLabel.has(rawCatId.toLowerCase())) {
              resolvedCatId = catByLabel.get(rawCatId.toLowerCase())!;
            } else if (rawCatLabel && catByLabel.has(rawCatLabel)) {
              resolvedCatId = catByLabel.get(rawCatLabel)!;
            } else if (
              typeof ci.categoryIndex === 'number' &&
              Number.isInteger(ci.categoryIndex) &&
              ci.categoryIndex >= 0 &&
              ci.categoryIndex < categories.length
            ) {
              resolvedCatId = categories[ci.categoryIndex].id;
            }
            return {
              id: trimText(ci.id, makeElementId('ci'), 80),
              text,
              categoryId: resolvedCatId,
            };
          })
          .filter((x): x is CategorizeItem => x !== null)
          .slice(0, 20);

        if (items.length >= 2) {
          element.categories = categories;
          element.categorizeItems = items;
        }
      }
      break;
    }
    case 'short_answer': {
      const key = trimText(rec.answerKeyText, base.answerKeyText ?? '', 2000);
      if (key) element.answerKeyText = key;
      break;
    }
    case 'writing': {
      element.minWords = clampInt(rec.minWords, 10, 5000, base.minWords ?? 60);
      break;
    }
    case 'likert_poll': {
      const scaleMin = clampInt(rec.scaleMin, 0, 1, base.scaleMin ?? 1);
      const scaleMax = clampInt(rec.scaleMax, Math.max(3, scaleMin + 2), 10, base.scaleMax ?? 5);
      element.scaleMin = scaleMin;
      element.scaleMax = scaleMax;
      element.scaleMinLabel = trimText(rec.scaleMinLabel, base.scaleMinLabel ?? 'Low', 100);
      element.scaleMaxLabel = trimText(rec.scaleMaxLabel, base.scaleMaxLabel ?? 'High', 100);
      element.scaleStatements = Array.isArray(rec.scaleStatements)
        ? rec.scaleStatements.map((s) => trimText(s, '', 300)).filter(Boolean).slice(0, 10)
        : [];
      break;
    }
    case 'file_upload': {
      const kinds = Array.isArray(rec.acceptedMediaKinds)
        ? rec.acceptedMediaKinds.filter(
            (k): k is ElementMediaKind => typeof k === 'string' && VALID_MEDIA_KINDS.has(k as ElementMediaKind)
          )
        : [];
      element.acceptedMediaKinds = kinds.length > 0 ? Array.from(new Set(kinds)) : ['document', 'image', 'audio'];
      element.maxUploadMb = clampInt(rec.maxUploadMb, 1, 50, base.maxUploadMb ?? 10);
      break;
    }
    case 'reflection':
    case 'read_confirm':
      break;
  }

  return { element, partTitle, partIndex };
}

export function normalizeAiVisualElements(
  rawElements: unknown,
  rawActivities?: unknown
): { elements: ActivityElement[]; activities?: ActivityMeta[] } {
  if (!Array.isArray(rawElements) || rawElements.length === 0) {
    return { elements: [] };
  }

  const usedIds = new Set<string>();
  const parsedItems = rawElements
    .slice(0, MAX_AI_VISUAL_ELEMENTS)
    .map((item) => normalizeSingleElement(item, usedIds))
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (parsedItems.length === 0) {
    return { elements: [] };
  }

  // Reconcile explicit activities array if provided
  const rawActList = Array.isArray(rawActivities)
    ? rawActivities
        .map((a, idx): ActivityMeta | null => {
          if (typeof a === 'string' && a.trim()) {
            return { id: makeElementId(`act${idx}`), title: a.trim().slice(0, 200) };
          }
          if (!a || typeof a !== 'object') return null;
          const rec = a as Record<string, unknown>;
          const title = trimText(rec.title, '', 200);
          if (!title) return null;
          return {
            id: trimText(rec.id, makeElementId(`act${idx}`), 120),
            title,
            ...(trimText(rec.titleDe, '', 200) ? { titleDe: trimText(rec.titleDe, '', 200) } : {}),
            ...(typeof rec.plannedMinutes === 'number' && Number.isFinite(rec.plannedMinutes)
              ? { plannedMinutes: clampInt(rec.plannedMinutes, 0, 300, 10) }
              : {}),
          };
        })
        .filter((x): x is ActivityMeta => x !== null)
        .slice(0, 12)
    : [];

  let elements: ActivityElement[] = parsedItems.map((p) => p.element);
  let activities: ActivityMeta[] | undefined;

  if (rawActList.length > 0) {
    const actIds = new Set(rawActList.map((a) => a.id));
    const actByTitle = new Map(rawActList.map((a) => [a.title.toLowerCase(), a.id]));
    elements = parsedItems.map(({ element, partTitle, partIndex }) => {
      if (element.activityId && actIds.has(element.activityId)) {
        return element;
      }
      if (partIndex !== undefined && partIndex < rawActList.length) {
        return { ...element, activityId: rawActList[partIndex].id };
      }
      if (partTitle && actByTitle.has(partTitle.toLowerCase())) {
        return { ...element, activityId: actByTitle.get(partTitle.toLowerCase())! };
      }
      return { ...element, activityId: rawActList[0].id };
    });
    const usedActIds = new Set(elements.map((e) => e.activityId).filter(Boolean));
    const filteredActs = rawActList.filter((a) => usedActIds.has(a.id));
    if (filteredActs.length > 0) {
      activities = normalizeActivitiesMeta(filteredActs) ?? undefined;
    }
  } else if (parsedItems.some((p) => Boolean(p.partTitle))) {
    // Auto-build activities from element partTitle hints
    const builtActs: ActivityMeta[] = [];
    const titleToId = new Map<string, string>();
    elements = parsedItems.map(({ element, partTitle }) => {
      const label = partTitle || builtActs[builtActs.length - 1]?.title || 'Part 1';
      const key = label.toLowerCase();
      let actId = titleToId.get(key);
      if (!actId) {
        actId = makeElementId(`act${builtActs.length}`);
        titleToId.set(key, actId);
        builtActs.push({ id: actId, title: label });
      }
      return { ...element, activityId: actId };
    });
    if (builtActs.length > 0) {
      activities = normalizeActivitiesMeta(builtActs) ?? undefined;
    }
  } else {
    // Strip dangling activityIds if no activities array was supplied
    elements = elements.map((el) => {
      const copy = { ...el };
      delete copy.activityId;
      return copy;
    });
  }

  return {
    elements: normalizeElementActivityIds(elements),
    ...(activities && activities.length > 0 ? { activities } : {}),
  };
}

export function summarizeElementForAgent(el: ActivityElement, index: number): Record<string, unknown> {
  const base: Record<string, unknown> = {
    index,
    id: el.id,
    type: el.type,
    title: el.title,
    layoutWidth: el.layoutWidth ?? 'full',
    points: el.points ?? 0,
    ...(el.activityId ? { activityId: el.activityId } : {}),
    ...(el.instruction ? { instruction: el.instruction.slice(0, 180) } : {}),
  };

  if (el.bodyText) base.bodyPreview = el.bodyText.slice(0, 180);
  if (el.passageText) base.passagePreview = el.passageText.slice(0, 180);
  if (el.options?.length) base.optionCount = el.options.length;
  if (el.flashcards?.length) base.flashcardCount = el.flashcards.length;
  if (el.accordionItems?.length) base.accordionItemCount = el.accordionItems.length;
  if (el.explainerSteps?.length) base.stepCount = el.explainerSteps.length;
  if (el.categories?.length) base.categoryCount = el.categories.length;
  if (el.categorizeItems?.length) base.categorizeItemCount = el.categorizeItems.length;
  if (el.pairs?.length) base.pairCount = el.pairs.length;
  if (el.sortItems?.length) base.sortItemCount = el.sortItems.length;
  if (el.hotspots?.length) base.hotspotCount = el.hotspots.length;
  if (el.stemMode) base.stemMode = el.stemMode;
  if (el.scaleStatements?.length) base.statementCount = el.scaleStatements.length;
  return base;
}

const ELEMENT_TYPE_LABELS_ID: Record<ActivityElementType, string> = {
  text: 'Teks & Instruksi',
  passage: 'Teks Bacaan',
  image: 'Gambar',
  video: 'Video',
  audio: 'Audio',
  link_file: 'Tautan / Berkas',
  code_math: 'Kode / Rumus',
  explainer: 'Panduan Bertahap',
  flashcards: 'Kartu Flashcard',
  accordion: 'Akordeon Konsep',
  hotspot: 'Hotspot Gambar',
  mcq: 'Pilihan Ganda',
  multi_select: 'Pilih Banyak',
  gap_fill: 'Isian Rumpang',
  sort_list: 'Urutkan Langkah',
  pair_match: 'Pasangkan Istilah',
  categorize: 'Kategorisasi / B-S',
  short_answer: 'Jawaban Singkat',
  writing: 'Esai / Tulisan',
  reflection: 'Refleksi',
  likert_poll: 'Skala / Polling',
  file_upload: 'Unggah Media',
  read_confirm: 'Konfirmasi Baca',
};

const ELEMENT_TYPE_LABELS_EN: Record<ActivityElementType, string> = {
  text: 'Text & Instructions',
  passage: 'Reading Passage',
  image: 'Image',
  video: 'Video',
  audio: 'Audio',
  link_file: 'Link / File',
  code_math: 'Code / Formula',
  explainer: 'Step Guide',
  flashcards: 'Flashcards',
  accordion: 'Accordion',
  hotspot: 'Image Hotspot',
  mcq: 'Multiple Choice',
  multi_select: 'Multi-Select',
  gap_fill: 'Fill Blanks',
  sort_list: 'Sort Steps',
  pair_match: 'Match Pairs',
  categorize: 'Categorize / T-F',
  short_answer: 'Short Answer',
  writing: 'Essay / Writing',
  reflection: 'Reflection',
  likert_poll: 'Rating / Poll',
  file_upload: 'Media Upload',
  read_confirm: 'Read Checkpoint',
};

export function formatElementTypeLabel(
  type: ActivityElementType,
  lang: 'id' | 'en' = 'id'
): string {
  return lang === 'en'
    ? ELEMENT_TYPE_LABELS_EN[type] ?? type
    : ELEMENT_TYPE_LABELS_ID[type] ?? type;
}
