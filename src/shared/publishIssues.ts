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

export interface PublishIssue { elementId: string; title: string; issue: string }
export function validateBuilderText(elements: unknown): string | null {
  if (!Array.isArray(elements)) return 'Elements must be an array.';
  for (const [index, value] of elements.entries()) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return `Element ${index} must be an object.`;
    const el = value as Record<string, unknown>;
    for (const field of ['instructionDe', 'instructionId', 'subtitleId'] as const) {
      if (el[field] !== undefined && typeof el[field] !== 'string') return `${field} must be text.`;
      if (typeof el[field] === 'string' && el[field].length > 10000) return `${field} is too long.`;
    }
    if (el.showIndonesianSubtitle !== undefined && typeof el.showIndonesianSubtitle !== 'boolean') return 'showIndonesianSubtitle must be a boolean.';
  }
  return null;
}
export function checkPublishIssues(elements: BuilderElementLike[]) {
  const mustFix: PublishIssue[] = [];
  const warnings: PublishIssue[] = [];
  for (const el of elements) {
    const elementId = String(el.id ?? '');
    const title = String(el.title ?? 'Untitled');
    const add = (issue: string) => mustFix.push({ elementId, title, issue });
    if (['text', 'short_answer', 'long_answer', 'writing', 'reflection', 'passage'].includes(String(el.type)) && !String(el.instruction ?? el.bodyText ?? el.passageText ?? '').trim()) add('Required text is empty.');
    if (el.type === 'image' && !String(el.altText ?? '').trim()) add('Missing alt text on image block.');
    if (['image', 'audio', 'video', 'file'].includes(String(el.type)) && !el.mediaUrl && !el.mediaName) add(`Missing ${el.type} media file.`);
    if (el.type === 'mcq' && (!Array.isArray(el.options) || !el.options.length || !Number.isInteger(el.correctOptionIndex))) add('Multiple choice block needs a correct answer.');
    if (el.type === 'video' && !String(el.captions ?? '').trim()) warnings.push({ elementId, title, issue: 'Add captions for this video.' });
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
    if (!ours || !theirs) { const surviving = ours ?? theirs; if (JSON.stringify(surviving) !== JSON.stringify(before)) conflicts.push({ elementId:id, field:'$element', base:before, current:ours, incoming:theirs }); else if (surviving) result.push(surviving); continue; }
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
    const id = `import-${index + 1}`;
    return heading
      ? { id, type: 'text', title: heading[2], instruction: heading[2], instructionDe: heading[2], showGerman: true, points: 0 }
      : { id, type: 'passage', title: `Imported paragraph ${index + 1}`, instruction: 'Read this section.', instructionDe: 'Lesen Sie diesen Abschnitt.', passageText: line, points: 0 };
  });
}
