import type { ActivityElement, ActivityMeta } from '../types/lms';
import { MAX_ACTIVITIES, groupIntoActivities, type LegacyActivityMode } from './activities';

/**
 * Pure helpers behind the Visual Builder's activity containers.
 *
 * Model: a flat element list where each element carries an `activityId`, plus an ordered
 * `activities` meta list. The builder invariant ("materialized doc") is:
 *   - every element has an `activityId` that exists in `activities`
 *   - elements of one activity are contiguous, and activity order == meta order
 * Empty activities are allowed while drafting (the publish check flags them).
 */

export interface BuilderDoc {
  elements: ActivityElement[];
  activities: ActivityMeta[];
}

export interface BuilderSection {
  meta: ActivityMeta;
  elements: ActivityElement[];
}

export type PlaceLocation =
  | { kind: 'end'; activityId: string }
  | { kind: 'before' | 'after'; elementId: string }
  | { kind: 'new-activity'; meta: ActivityMeta; index?: number };

export interface TemplateGroup {
  title: string;
  titleDe?: string;
  count: number;
}

let activityIdCounter = 0;
export function newActivityId(): string {
  activityIdCounter += 1;
  return `act-${Date.now().toString(36)}-${activityIdCounter.toString(36)}`;
}

export function toSections(doc: BuilderDoc): BuilderSection[] {
  const byId = new Map<string, BuilderSection>();
  const sections: BuilderSection[] = [];
  for (const meta of doc.activities) {
    if (byId.has(meta.id)) continue;
    const section: BuilderSection = { meta, elements: [] };
    byId.set(meta.id, section);
    sections.push(section);
  }
  const orphans: ActivityElement[] = [];
  for (const el of doc.elements) {
    const id = typeof el.activityId === 'string' ? el.activityId.trim() : '';
    const section = id ? byId.get(id) : undefined;
    if (section) section.elements.push(el);
    else orphans.push(el);
  }
  if (orphans.length > 0) {
    let id = 'act-unassigned';
    while (byId.has(id)) id += '_';
    sections.push({ meta: { id, title: '' }, elements: orphans });
  }
  return sections;
}

export function fromSections(sections: BuilderSection[]): BuilderDoc {
  const elements: ActivityElement[] = [];
  const activities: ActivityMeta[] = [];
  for (const section of sections) {
    activities.push(section.meta);
    for (const el of section.elements) {
      elements.push(el.activityId === section.meta.id ? el : { ...el, activityId: section.meta.id });
    }
  }
  return { elements, activities };
}

/**
 * Turn any stored shape (legacy per-element live class, legacy single-page lesson, or already
 * grouped) into the builder's materialized doc. Mirrors `groupIntoActivities` so what the
 * lecturer sees in the builder is exactly the student's step structure.
 */
export function materializeDoc(
  elements: ActivityElement[],
  activities: ActivityMeta[] | undefined | null,
  legacy: LegacyActivityMode
): BuilderDoc {
  const metaList = Array.isArray(activities) ? activities.filter((m) => m && typeof m.id === 'string') : [];
  const metaById = new Map(metaList.map((m) => [m.id, m]));
  const groups = groupIntoActivities(elements, metaList, { legacy });

  const usedIds = new Set<string>(metaList.map((m) => m.id));
  const uniqueId = (base: string) => {
    let id = base;
    while (usedIds.has(id)) id += '_';
    usedIds.add(id);
    return id;
  };

  const ordered: BuilderSection[] = groups.map((group) => {
    const existing = metaById.get(group.id);
    const isVirtual = !existing && group.elements.every((el) => !(el.activityId ?? '').trim());
    let finalId = group.id;
    if (isVirtual) {
      finalId = uniqueId(legacy === 'single' ? 'act-main' : `act-${group.elements[0]?.id ?? group.id}`);
    }
    const meta: ActivityMeta = { id: finalId, title: group.title };
    if (group.titleDe) meta.titleDe = group.titleDe;
    if (typeof existing?.plannedMinutes === 'number') meta.plannedMinutes = existing.plannedMinutes;
    return { meta, elements: group.elements };
  });

  // Re-insert activities that have no elements, after their meta-order predecessor.
  const presentIds = new Set(ordered.map((s) => s.meta.id));
  for (let i = 0; i < metaList.length; i += 1) {
    const meta = metaList[i];
    if (presentIds.has(meta.id)) continue;
    let insertAt = 0;
    for (let j = i - 1; j >= 0; j -= 1) {
      const pos = ordered.findIndex((s) => s.meta.id === metaList[j].id);
      if (pos >= 0) {
        insertAt = pos + 1;
        break;
      }
    }
    ordered.splice(insertAt, 0, { meta: { ...meta }, elements: [] });
    presentIds.add(meta.id);
  }

  return fromSections(ordered);
}

export function addActivity(doc: BuilderDoc, meta: ActivityMeta, index?: number): BuilderDoc {
  if (doc.activities.length >= MAX_ACTIVITIES) return doc;
  if (doc.activities.some((a) => a.id === meta.id)) return doc;
  const sections = toSections(doc);
  const at = index === undefined ? sections.length : Math.max(0, Math.min(index, sections.length));
  sections.splice(at, 0, { meta, elements: [] });
  return fromSections(sections);
}

export function updateActivity(
  doc: BuilderDoc,
  id: string,
  patch: Partial<Omit<ActivityMeta, 'id'>>
): BuilderDoc {
  return {
    elements: doc.elements,
    activities: doc.activities.map((a) => {
      if (a.id !== id) return a;
      const next: ActivityMeta = { ...a, ...patch };
      if (next.titleDe !== undefined && !next.titleDe.trim()) delete next.titleDe;
      if (next.plannedMinutes === undefined || !Number.isFinite(next.plannedMinutes)) {
        delete next.plannedMinutes;
      }
      return next;
    }),
  };
}

export function moveActivity(doc: BuilderDoc, id: string, delta: number): BuilderDoc {
  const sections = toSections(doc);
  const from = sections.findIndex((s) => s.meta.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= sections.length) return doc;
  const [moved] = sections.splice(from, 1);
  sections.splice(to, 0, moved);
  return fromSections(sections);
}

/**
 * Remove an activity. `merge` keeps its elements by appending them to the previous activity
 * (or the next one when it is first); `delete` removes the elements too.
 */
export function removeActivity(doc: BuilderDoc, id: string, mode: 'delete' | 'merge'): BuilderDoc {
  const sections = toSections(doc);
  const idx = sections.findIndex((s) => s.meta.id === id);
  if (idx < 0) return doc;
  const [removed] = sections.splice(idx, 1);
  if (mode === 'merge' && removed.elements.length > 0 && sections.length > 0) {
    if (idx > 0) {
      sections[idx - 1] = {
        ...sections[idx - 1],
        elements: [...sections[idx - 1].elements, ...removed.elements],
      };
    } else {
      sections[0] = { ...sections[0], elements: [...removed.elements, ...sections[0].elements] };
    }
  }
  return fromSections(sections);
}

export function duplicateActivity(
  doc: BuilderDoc,
  id: string,
  ids: { activityId: string; makeElementId: () => string; titleSuffix?: string }
): BuilderDoc {
  if (doc.activities.length >= MAX_ACTIVITIES) return doc;
  const sections = toSections(doc);
  const idx = sections.findIndex((s) => s.meta.id === id);
  if (idx < 0) return doc;
  const source = sections[idx];
  const suffix = ids.titleSuffix ?? ' (Copy)';
  const clone: BuilderSection = {
    meta: {
      ...source.meta,
      id: ids.activityId,
      title: source.meta.title ? `${source.meta.title}${suffix}` : source.meta.title,
    },
    elements: source.elements.map((el) => ({
      ...(JSON.parse(JSON.stringify(el)) as ActivityElement),
      id: ids.makeElementId(),
      activityId: ids.activityId,
    })),
  };
  sections.splice(idx + 1, 0, clone);
  return fromSections(sections);
}

/** Insert a new element, or move an existing one (matched by id), to the given location. */
export function placeElement(doc: BuilderDoc, element: ActivityElement, loc: PlaceLocation): BuilderDoc {
  const sections = toSections(doc).map((s) => ({
    meta: s.meta,
    elements: s.elements.filter((e) => e.id !== element.id),
  }));

  if (loc.kind === 'new-activity') {
    if (sections.length >= MAX_ACTIVITIES) return doc;
    const at = loc.index === undefined ? sections.length : Math.max(0, Math.min(loc.index, sections.length));
    sections.splice(at, 0, { meta: loc.meta, elements: [element] });
    return fromSections(sections);
  }

  if (loc.kind === 'end') {
    const section = sections.find((s) => s.meta.id === loc.activityId) ?? sections[sections.length - 1];
    if (!section) return doc;
    section.elements.push(element);
    return fromSections(sections);
  }

  for (const section of sections) {
    const idx = section.elements.findIndex((e) => e.id === loc.elementId);
    if (idx >= 0) {
      section.elements.splice(loc.kind === 'before' ? idx : idx + 1, 0, element);
      return fromSections(sections);
    }
  }
  const last = sections[sections.length - 1];
  if (!last) return doc;
  last.elements.push(element);
  return fromSections(sections);
}

export function removeElementFromDoc(doc: BuilderDoc, elementId: string): BuilderDoc {
  return { elements: doc.elements.filter((e) => e.id !== elementId), activities: doc.activities };
}

/** Move one step up/down; crosses activity boundaries (into the previous/next activity). */
export function moveElementByDelta(doc: BuilderDoc, elementId: string, delta: -1 | 1): BuilderDoc {
  const sections = toSections(doc);
  const si = sections.findIndex((s) => s.elements.some((e) => e.id === elementId));
  if (si < 0) return doc;
  const section = sections[si];
  const ei = section.elements.findIndex((e) => e.id === elementId);
  const to = ei + delta;
  if (to >= 0 && to < section.elements.length) {
    const copy = [...section.elements];
    const [moved] = copy.splice(ei, 1);
    copy.splice(to, 0, moved);
    sections[si] = { ...section, elements: copy };
    return fromSections(sections);
  }
  const neighbour = si + delta;
  if (neighbour < 0 || neighbour >= sections.length) return doc;
  const [moved] = section.elements.slice(ei, ei + 1);
  sections[si] = { ...section, elements: section.elements.filter((e) => e.id !== elementId) };
  const target = sections[neighbour];
  sections[neighbour] = {
    ...target,
    elements: delta < 0 ? [...target.elements, moved] : [moved, ...target.elements],
  };
  return fromSections(sections);
}

/** Split a template's flat element list into activities using its group sizes. */
export function buildDocFromGroups(
  elements: ActivityElement[],
  groups: TemplateGroup[] | undefined,
  makeId: () => string = newActivityId
): BuilderDoc {
  const defs: TemplateGroup[] =
    groups && groups.length > 0 ? groups : [{ title: elements[0]?.title ?? '', count: elements.length }];
  const sections: BuilderSection[] = [];
  let cursor = 0;
  defs.forEach((def, i) => {
    const isLast = i === defs.length - 1;
    const count = isLast ? elements.length - cursor : Math.max(0, def.count);
    const slice = elements.slice(cursor, cursor + count);
    cursor += slice.length;
    const meta: ActivityMeta = { id: makeId(), title: def.title };
    if (def.titleDe) meta.titleDe = def.titleDe;
    sections.push({ meta, elements: slice });
  });
  return fromSections(sections.filter((s) => s.elements.length > 0));
}

/**
 * Group sizes for imported notes: a heading (a 'text' block) starts a new activity and the
 * paragraphs after it join that activity. Paragraphs before the first heading form their own group.
 */
export function importGroupDefs(
  elements: Array<Pick<ActivityElement, 'type' | 'title'>>
): TemplateGroup[] {
  const defs: TemplateGroup[] = [];
  for (const el of elements) {
    if (el.type === 'text' || defs.length === 0) defs.push({ title: el.title, count: 1 });
    else defs[defs.length - 1].count += 1;
  }
  return defs;
}

export function appendDocs(a: BuilderDoc, b: BuilderDoc): BuilderDoc {
  const room = Math.max(0, MAX_ACTIVITIES - a.activities.length);
  const sectionsB = toSections(b).slice(0, room);
  return fromSections([...toSections(a), ...sectionsB]);
}

export interface SectionStats {
  elementCount: number;
  points: number;
  minutes: number;
}

export function sectionStats(section: BuilderSection): SectionStats {
  const points = section.elements.reduce((sum, el) => sum + (el.points ?? 0), 0);
  const elementMinutes = section.elements.reduce((sum, el) => sum + (el.plannedMinutes ?? 0), 0);
  const minutes =
    typeof section.meta.plannedMinutes === 'number' && Number.isFinite(section.meta.plannedMinutes)
      ? section.meta.plannedMinutes
      : elementMinutes;
  return { elementCount: section.elements.length, points, minutes };
}

/**
 * After a move/delete, drop activities that were non-empty before and are empty now, so
 * deleting or dragging out an activity's last element doesn't leave an empty container behind.
 * Containers the lecturer added on purpose (already empty before) are kept.
 */
export function pruneEmptiedActivities(before: BuilderDoc, after: BuilderDoc): BuilderDoc {
  const hadElements = new Set<string>();
  for (const el of before.elements) {
    const id = typeof el.activityId === 'string' ? el.activityId.trim() : '';
    if (id) hadElements.add(id);
  }
  const nowHas = new Set<string>();
  for (const el of after.elements) {
    const id = typeof el.activityId === 'string' ? el.activityId.trim() : '';
    if (id) nowHas.add(id);
  }
  const activities = after.activities.filter((a) => nowHas.has(a.id) || !hadElements.has(a.id));
  return activities.length === after.activities.length ? after : { elements: after.elements, activities };
}
