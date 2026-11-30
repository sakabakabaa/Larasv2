// Pure v1 -> v2 mapping for stage 5 (live class content and results). No database access here.
//   scheduled_class_activities (+ snapshot, materials)  ->  live_sessions.activities + live_sessions.elements
//   scheduled_activity_attempts                         ->  live_attempts.answers (keyed by the element ids built here)
// Element ids are deterministic: `v1-<v1 activity id>-<slot>`. The slot is a fixed number per kind of element
// (not a running counter), so ids stay the same when a file is imported later or a drop reason changes.
import type { ActivityElement, ActivityMeta } from '../../src/types/lms.ts';
import { isSafeBuilderUrl } from '../../src/shared/publishIssues.ts';
import { num, parseJson, relationIds, str, targetId, type Row } from './transform.ts';

export type Counts = Record<string, number>;
export const bump = (c: Counts, key: string, n = 1): void => {
  if (n > 0) c[key] = (c[key] ?? 0) + n;
};
export const addCounts = (into: Counts, from: Counts): void => {
  for (const [k, v] of Object.entries(from)) bump(into, k, v);
};

// v2 builder limits (src/shared/publishIssues.ts validateBuilderText, src/shared/activities.ts)
export const MAX_ELEMENTS = 500;
export const MAX_ACTIVITIES = 100;
const MAX_TITLE = 500;
const MAX_INSTRUCTION = 10_000;
const MAX_BODY = 50_000;
const MAX_ANSWER = 20_000;
const MAX_OPTION = 2_000;
const MAX_OPTIONS = 100;
const MAX_STEPS = 50;
const MAX_MINUTES = 600;

/** Element id slots (fixed per kind of element, see the file comment). */
export const SLOT = { text: 1, lesson: 2, url: 4, video: 10, file: 20, item: 100, kind: 900 } as const;

const clip = (s: string, max: number): string => (s.length > max ? s.slice(0, max) : s);
/** A string value, trimmed; anything else is empty. */
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const pair = (v: unknown): { de: string; id: string } => {
  const o = obj(v);
  return { de: text(o?.de), id: text(o?.id) };
};

export const elementId = (activityId: string, slot: number): string => `${activityId}-${slot}`;

/** German text in the German fields, Indonesian in instructionId (the v2 seed convention: `instruction` mirrors the Indonesian). */
function bilingual(de: string, id: string): Pick<ActivityElement, 'instruction' | 'instructionDe' | 'showGerman'> & { instructionId?: string } {
  return {
    instruction: clip(id || de, MAX_INSTRUCTION),
    instructionDe: clip(de, MAX_INSTRUCTION),
    ...(id ? { instructionId: clip(id, MAX_INSTRUCTION) } : {}),
    showGerman: Boolean(de && id && de !== id),
  };
}

export interface FileRef {
  name: string;
  sizeKb: number;
}
/** Resolves a v1 file_library id to the imported v2 course file of the session's course, or says why not. */
export type FileLookup = (v1FileId: string) => { ok: true; file: FileRef } | { ok: false; reason: string };

export interface PlanContext {
  files: FileLookup;
  /** Grading mode of an activity is 'ungraded' in scheduled_grading_settings. */
  ungraded: (v1ActivityId: string) => boolean;
  /** At least one v1 attempt of the activity has a non-empty free `text` answer (then a writing element is kept for it). */
  hasText: (v1ActivityId: string) => boolean;
}

export interface ActivityPlan {
  /** v2 activity id (`v1-<v1 id>`), the group id of its elements. */
  activityId: string;
  v1Id: string;
  kind: string;
  scored: boolean;
  elements: ActivityElement[];
  worksheet: Map<string, { elementId: string; select: boolean; options: string[] }>;
  /** By v1 question index; null when that question could not become an element. */
  quiz: Array<{ elementId: string; optionCount: number } | null>;
  ackElementId?: string;
  textElementId?: string;
}

export interface SessionPlan {
  activities: ActivityMeta[];
  elements: ActivityElement[];
  plans: ActivityPlan[];
  /** Elements and activities that were not carried over, by reason. */
  drops: Counts;
  /** Elements created, by type. */
  created: Counts;
  /** At least one element carries points (so the session max is exactly 100 and scores can be imported). */
  scorable: boolean;
}

/** Largest remainder: integer shares that sum to `total`, in proportion to `weights` (equal when all are zero). */
export function apportion(total: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const sum = weights.reduce((a, b) => a + (b > 0 ? b : 0), 0);
  const w = sum > 0 ? weights.map((x) => (x > 0 ? x : 0)) : weights.map(() => 1);
  const wsum = w.reduce((a, b) => a + b, 0);
  const quota = w.map((x) => (x / wsum) * total);
  const out = quota.map((q) => Math.floor(q));
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = quota.map((q, i) => ({ i, r: q - Math.floor(q) })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left -= 1) out[order[k].i] += 1;
  return out;
}

const SCORED_KINDS = new Set(['assignment', 'quiz']);
const isScorable = (e: ActivityElement): boolean => e.type === 'writing' || e.type === 'short_answer' || (e.type === 'mcq' && Number.isInteger(e.correctOptionIndex));

/** Builds the v2 activities and elements of one class from its v1 activity rows (already ordered by position). */
export function buildSessionPlan(activityRows: Row[], ctx: PlanContext): SessionPlan {
  const drops: Counts = {};
  const created: Counts = {};
  const metas: ActivityMeta[] = [];
  const elements: ActivityElement[] = [];
  const plans: ActivityPlan[] = [];
  const quizWeight = new Map<string, number>();

  activityRows.forEach((a, i) => {
    if (i >= MAX_ACTIVITIES) {
      bump(drops, 'activity_over_limit_dropped');
      return;
    }
    const v1Id = str(a.id);
    const aid = targetId(v1Id);
    const title = clip(text(a.title), 200) || `Activity ${i + 1}`;
    const minutes = Math.round(num(a.minutes));
    metas.push({ id: aid, title, ...(minutes > 0 ? { plannedMinutes: Math.min(minutes, MAX_MINUTES) } : {}) });

    const kind = str(a.kind).toLowerCase();
    const plan: ActivityPlan = { activityId: aid, v1Id, kind, scored: SCORED_KINDS.has(kind) && !ctx.ungraded(v1Id), elements: [], worksheet: new Map(), quiz: [], };
    plans.push(plan);
    const snap = obj(parseJson(a.snapshot)) ?? {};

    const add = (slot: number, el: Omit<ActivityElement, 'id' | 'activityId'>): ActivityElement | null => {
      if (elements.length >= MAX_ELEMENTS) {
        bump(drops, 'elements_over_limit_dropped');
        return null;
      }
      const full = { id: elementId(aid, slot), activityId: aid, ...el, title: clip(el.title, MAX_TITLE) } as ActivityElement;
      elements.push(full);
      plan.elements.push(full);
      bump(created, full.type);
      return full;
    };
    const base = { instruction: '', instructionDe: '', showGerman: false, points: 0 } as const;

    // lecturer text
    const content = text(snap.content);
    if (content) {
      if (content.length > MAX_BODY) bump(drops, 'content_truncated');
      // v2's publish check reads `instruction ?? bodyText`, so an empty instruction would flag the text as empty
      add(SLOT.text, { ...base, instruction: title, type: 'text', title, bodyText: clip(content, MAX_BODY) });
    }

    // lesson -> explainer (+ videos)
    const lesson = obj(snap.lesson);
    if (lesson) {
      const goal = pair(lesson.goal);
      const steps: Array<{ heading: string; detail: string }> = [];
      const step = (de: string, id: string): void => {
        if (de || id) steps.push({ heading: clip(de || id, MAX_TITLE), detail: clip(de && id ? id : '', MAX_INSTRUCTION) });
      };
      for (const s of arr(lesson.steps)) {
        const p = pair(s);
        step(p.de, p.id);
      }
      for (const sc of arr(lesson.scenes)) {
        const scene = obj(sc);
        if (!scene) continue;
        const t = pair(scene.title);
        const intro = pair(scene.intro);
        const lines: string[] = [];
        if (t.de && t.id && t.de !== t.id) lines.push(t.id);
        if (intro.de) lines.push(intro.de);
        if (intro.id && intro.id !== intro.de) lines.push(intro.id);
        let tone = false;
        for (const c of arr(scene.cards)) {
          const card = obj(c);
          if (!card) continue;
          const label = text(card.label);
          const body = text(card.text);
          if (label || body) lines.push(label && body ? `${label}: ${body}` : label || body);
          if (text(card.tone)) tone = true;
        }
        const heading = t.de || t.id || text(scene.kind) || `Scene ${steps.length + 1}`;
        steps.push({ heading: clip(heading, MAX_TITLE), detail: clip(lines.join('\n'), MAX_INSTRUCTION) });
        if (obj(scene.sentence)) bump(drops, 'lesson_scene_sentence_dropped');
        if (tone) bump(drops, 'lesson_card_tone_dropped');
      }
      const note = pair(lesson.note);
      step(note.de, note.id);
      if (steps.length > MAX_STEPS) {
        bump(drops, 'lesson_steps_over_limit_dropped', steps.length - MAX_STEPS);
        steps.length = MAX_STEPS;
      }
      if (goal.de || goal.id || steps.length) add(SLOT.lesson, { ...base, ...bilingual(goal.de, goal.id), type: 'explainer', title, explainerSteps: steps });
      else bump(drops, 'lesson_empty_dropped');
      if (text(pair(lesson.videoNote).de) || text(pair(lesson.videoNote).id)) bump(drops, 'lesson_video_note_dropped');
      if (obj(lesson.source)) bump(drops, 'lesson_source_dropped');
      arr(lesson.videos).forEach((v, vi) => {
        const video = obj(v);
        if (!video) return;
        const src = text(video.src);
        const vt = pair(video.title);
        if (!/^https?:\/\//i.test(src) || !isSafeBuilderUrl(src)) {
          bump(drops, 'video_src_not_absolute_url');
          return;
        }
        add(SLOT.video + vi, {
          ...base,
          ...bilingual(vt.de, vt.id),
          type: 'video',
          title: vt.de || vt.id || title,
          mediaUrl: src,
          mediaName: clip(vt.de || vt.id || text(video.id) || title, 500),
        });
      });
    }
    if (obj(snap._beforeLessonVideos)) bump(drops, 'before_lesson_videos_dropped');

    // plain link
    const url = text(snap.url);
    if (url) {
      if (/^https?:\/\//i.test(url) && isSafeBuilderUrl(url)) add(SLOT.url, { ...base, type: 'link_file', title, linkUrl: url, linkLabel: clip(url, 500) });
      else bump(drops, 'url_not_absolute');
    }

    // files: v1 materials first, then snapshot sources not already listed
    const fileIds = [...relationIds(a.materials)];
    for (const s of arr(snap.sources)) {
      const id = text(obj(s)?.id);
      if (id && !fileIds.includes(id)) fileIds.push(id);
    }
    fileIds.forEach((fid, fi) => {
      const res = ctx.files(fid);
      if (!res.ok) {
        bump(drops, res.reason);
        return;
      }
      // v2 link_file has no reference to a course file: it carries the file name (and size) as the v2 seed does.
      add(SLOT.file + fi, { ...base, type: 'link_file', title: res.file.name, linkLabel: clip(res.file.name, 500), mediaName: clip(res.file.name, 500), ...(res.file.sizeKb > 0 ? { mediaSizeKb: res.file.sizeKb } : {}) });
    });

    // worksheet -> mcq (no answer key) / short_answer
    const worksheet = obj(snap.worksheet);
    arr(worksheet?.items).forEach((it, ii) => {
      const item = obj(it);
      if (!item) return;
      const itemKey = str(item.id) || String(ii);
      const prompt = text(item.prompt);
      const translation = text(item.translation);
      const itemTitle = clip(prompt, 80) || `Item ${ii + 1}`;
      const copy = bilingual(prompt, translation);
      if (!copy.instruction) copy.instruction = itemTitle;
      if (text(item.image)) bump(drops, 'worksheet_image_dropped');
      const options = arr(item.options).filter((o): o is string => typeof o === 'string').map((o) => clip(o, MAX_OPTION)).slice(0, MAX_OPTIONS);
      const type = text(item.type);
      let el: ActivityElement | null;
      if (type === 'select' && options.length > 0) {
        el = add(SLOT.item + ii, { ...base, ...copy, type: 'mcq', title: itemTitle, options });
        if (el) plan.worksheet.set(itemKey, { elementId: el.id, select: true, options });
      } else {
        if (type === 'select') bump(drops, 'select_without_options_as_short_answer');
        else if (type !== 'text') bump(drops, 'worksheet_type_unknown_as_short_answer');
        el = add(SLOT.item + ii, { ...base, ...copy, type: 'short_answer', title: itemTitle });
        if (el) plan.worksheet.set(itemKey, { elementId: el.id, select: false, options: [] });
      }
    });

    // quiz -> mcq with the answer key
    arr(snap.questions).forEach((q, qi) => {
      const qo = obj(q);
      if (!qo) {
        plan.quiz[qi] = null;
        return;
      }
      const qtext = text(qo.text);
      const options = arr(qo.options).filter((o): o is string => typeof o === 'string').map((o) => clip(o, MAX_OPTION)).slice(0, MAX_OPTIONS);
      if (options.length === 0) {
        bump(drops, 'quiz_question_without_options');
        plan.quiz[qi] = null;
        return;
      }
      const correct = typeof qo.correctIndex === 'number' && Number.isInteger(qo.correctIndex) && qo.correctIndex >= 0 && qo.correctIndex < options.length ? qo.correctIndex : undefined;
      if (correct === undefined) bump(drops, 'quiz_correct_index_invalid');
      if (str(qo.sourceId) || text(qo.sourceQuote)) bump(drops, 'quiz_source_dropped');
      const explanation = text(qo.explanation);
      const el = add(SLOT.item + qi, {
        ...base,
        instruction: clip(qtext, MAX_INSTRUCTION) || `Question ${qi + 1}`,
        instructionDe: clip(qtext, MAX_INSTRUCTION),
        type: 'mcq',
        title: clip(qtext, 80) || `Question ${qi + 1}`,
        options,
        ...(correct !== undefined ? { correctOptionIndex: correct } : {}),
        ...(explanation ? { explanation: clip(explanation, MAX_INSTRUCTION) } : {}),
      });
      if (el) {
        plan.quiz[qi] = { elementId: el.id, optionCount: options.length };
        quizWeight.set(el.id, Math.max(0, num(qo.points)));
      } else plan.quiz[qi] = null;
    });

    // the kind decides how the v1 free text / acknowledgement is kept
    const hasWorksheet = plan.worksheet.size > 0;
    if (kind === 'material') {
      const el = add(SLOT.kind, { ...base, type: 'read_confirm', title });
      if (el) plan.ackElementId = el.id;
      if (ctx.hasText(v1Id)) {
        const w = add(SLOT.kind + 1, { ...base, instruction: title, instructionDe: '', type: 'writing', title });
        if (w) plan.textElementId = w.id;
      }
    } else if (kind === 'exit_ticket') {
      const el = add(SLOT.kind, { ...base, instruction: title, instructionDe: '', type: 'reflection', title });
      if (el) plan.textElementId = el.id;
    } else if (kind === 'assignment' && (!hasWorksheet || ctx.hasText(v1Id))) {
      // without a worksheet the writing element is the answer; with one it only keeps the students' free text (when there is any)
      const el = add(SLOT.kind, { ...base, instruction: title, instructionDe: '', type: 'writing', title });
      if (el) plan.textElementId = el.id;
    } else if (!SCORED_KINDS.has(kind) && kind !== 'exit_ticket' && kind !== 'material') bump(drops, 'activity_kind_unknown');
    if (plan.elements.length === 0) bump(drops, 'activity_without_content');
  });

  // Points: the session total is exactly 100, shared equally by the scored activities that have something to score,
  // and inside an activity by the v1 question points (equal otherwise).
  const scoring = plans.filter((p) => p.scored && p.elements.some(isScorable));
  if (scoring.length > 0) {
    const shares = apportion(100, scoring.map(() => 1));
    scoring.forEach((p, k) => {
      const targets = p.elements.filter(isScorable);
      const pts = apportion(shares[k], targets.map((e) => quizWeight.get(e.id) ?? 1));
      targets.forEach((e, j) => {
        e.points = pts[j];
      });
    });
  }
  return { activities: metas, elements, plans, drops, created, scorable: scoring.length > 0 };
}

export interface MappedAnswers {
  answers: Record<string, unknown>;
  mapped: number;
  dropped: Counts;
}

/** Maps one v1 activity attempt's `answers` JSON onto the element ids of that activity. */
export function mapActivityAnswers(plan: ActivityPlan, raw: unknown): MappedAnswers {
  const out: MappedAnswers = { answers: {}, mapped: 0, dropped: {} };
  const set = (id: string, value: unknown): void => {
    out.answers[id] = value;
    out.mapped += 1;
  };
  const drop = (reason: string): void => bump(out.dropped, reason);
  const a = obj(parseJson(raw));
  if (!a) {
    drop('answers_unparsable');
    return out;
  }

  const responses = obj(a.responses);
  if (responses) {
    for (const [key, val] of Object.entries(responses)) {
      const item = plan.worksheet.get(key);
      if (!item) {
        drop('response_unknown_item');
        continue;
      }
      if (item.select) {
        // v1 stores the chosen option's text; match it exactly first, then trimmed and case-insensitive, and only then
        // fall back to a single letter (a, b, c ...) read as the option position.
        const value = typeof val === 'string' ? val : '';
        if (!value.trim()) continue;
        let idx = item.options.indexOf(value);
        if (idx < 0) {
          const norm = value.trim().toLowerCase();
          idx = item.options.findIndex((o) => o.trim().toLowerCase() === norm);
        }
        if (idx >= 0) {
          set(item.elementId, idx);
          continue;
        }
        const letter = value.trim();
        if (!/^[a-z]$/i.test(letter)) {
          drop('select_value_invalid');
          continue;
        }
        const pos = letter.toLowerCase().charCodeAt(0) - 97;
        if (pos >= item.options.length) drop('select_letter_out_of_range');
        else set(item.elementId, pos);
      } else {
        const s = typeof val === 'string' ? val.trim() : '';
        if (s) set(item.elementId, clip(s, MAX_ANSWER));
      }
    }
  }

  for (const [key, val] of Object.entries(a)) {
    const m = /^q(\d+)$/.exec(key);
    if (!m) continue;
    const q = plan.quiz[Number(m[1])];
    if (!q) {
      drop(plan.quiz.length > Number(m[1]) ? 'quiz_question_not_imported' : 'quiz_answer_unknown_question');
      continue;
    }
    const n = typeof val === 'number' ? val : typeof val === 'string' && /^\d+$/.test(val.trim()) ? Number(val) : NaN;
    if (!Number.isInteger(n)) drop('quiz_answer_invalid');
    else if (n < 0 || n >= q.optionCount) drop('quiz_answer_out_of_range');
    else set(q.elementId, n);
  }

  if (a.acknowledged === true || a.acknowledged === 'true') {
    if (plan.ackElementId) set(plan.ackElementId, true);
    else drop('acknowledged_no_element');
  }
  const free = typeof a.text === 'string' ? a.text.trim() : '';
  if (free) {
    if (plan.textElementId) set(plan.textElementId, clip(free, MAX_ANSWER));
    else drop('text_no_target_element');
  }
  return out;
}

/** v2 score of a student: the rounded mean of the v1 percent scores, never outside 0..100. */
export function sessionScore(percents: number[]): number | null {
  if (percents.length === 0) return null;
  const mean = percents.reduce((a, b) => a + Math.min(100, Math.max(0, b)), 0) / percents.length;
  return Math.max(0, Math.min(100, Math.round(mean)));
}

/** Key order independent JSON, to compare jsonb values read back from Postgres. */
export function canonical(v: unknown): string {
  const norm = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(norm);
    if (x && typeof x === 'object') {
      return Object.fromEntries(
        Object.entries(x as Record<string, unknown>)
          .filter(([, val]) => val !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([k, val]) => [k, norm(val)])
      );
    }
    return x;
  };
  return JSON.stringify(norm(v));
}
