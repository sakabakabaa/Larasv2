import type { CPLOutcome, CPMKOutcome, CourseSection } from '../src/types/lms.ts';
import { normalizeSectionExtras } from './rpsPlanPayload.ts';

export interface RpsChange { id: string; before?: CourseSection; after?: CourseSection }

/** JSON with sorted keys, so two sections with the same content never differ by key order. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v
  );
}

export function diffRpsSections(before: CourseSection[], after: CourseSection[]): RpsChange[] {
  const oldById = new Map(before.map((section) => [section.id, section]));
  const newById = new Map(after.map((section) => [section.id, section]));
  const ids = [...new Set([...oldById.keys(), ...newById.keys()])];
  return ids.flatMap((id) => {
    const old = oldById.get(id), next = newById.get(id);
    if (canonicalJson(old) === canonicalJson(next)) return [];
    return [{ id, ...(old ? { before: old } : {}), ...(next ? { after: next } : {}) }];
  });
}

export function validateRpsSections(
  sections: unknown,
  options: { allowEmptyTitle?: boolean } = {}
): { ok: true; sections: CourseSection[] } | { ok: false; error: string } {
  if (!Array.isArray(sections)) {
    return { ok: false, error: 'Proposed sections must be an array.' };
  }
  if (sections.length > 100) {
    return { ok: false, error: 'Too many RPS sections.' };
  }
  const seenIds = new Set<string>();
  const normalized: CourseSection[] = [];
  for (const [index, raw] of sections.entries()) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, error: `Section ${index} must be an object.` };
    }
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== 'string' || !item.id.trim()) {
      return { ok: false, error: `Section ${index} id is required.` };
    }
    if (item.id.length > 200) {
      return { ok: false, error: `Section ${item.id} id is too long.` };
    }
    if (seenIds.has(item.id)) {
      return { ok: false, error: `Duplicate section id: ${item.id}.` };
    }
    seenIds.add(item.id);

    if (
      typeof item.week !== 'number' ||
      !Number.isInteger(item.week) ||
      item.week < 1 ||
      item.week > 100
    ) {
      return { ok: false, error: `Section ${item.id} week must be an integer between 1 and 100.` };
    }
    if (typeof item.title !== 'string' || (!options.allowEmptyTitle && !item.title.trim())) {
      return { ok: false, error: `Section ${item.id} title is required.` };
    }
    if (item.title.length > 500) {
      return { ok: false, error: `Section ${item.id} title is too long.` };
    }
    if (typeof item.topic !== 'string' || item.topic.length > 2000) {
      return { ok: false, error: `Section ${item.id} topic must be text up to 2000 characters.` };
    }
    if (typeof item.learningActivity !== 'string' || item.learningActivity.length > 2000) {
      return {
        ok: false,
        error: `Section ${item.id} learningActivity must be text up to 2000 characters.`,
      };
    }
    if (typeof item.assessmentNote !== 'string' || item.assessmentNote.length > 2000) {
      return {
        ok: false,
        error: `Section ${item.id} assessmentNote must be text up to 2000 characters.`,
      };
    }
    if (!Array.isArray(item.cpmkCodes) || item.cpmkCodes.length > 50) {
      return { ok: false, error: `Section ${item.id} cpmkCodes must be an array.` };
    }
    for (const code of item.cpmkCodes) {
      if (typeof code !== 'string' || !code.trim() || code.length > 100) {
        return {
          ok: false,
          error: `Section ${item.id} cpmkCodes entries must be non-empty text up to 100 characters.`,
        };
      }
    }

    const extras = normalizeSectionExtras(item, `Section ${item.id}`);
    if (!extras.ok) return { ok: false, error: extras.error };

    normalized.push({
      id: item.id,
      week: item.week,
      title: item.title,
      topic: item.topic,
      cpmkCodes: item.cpmkCodes as string[],
      learningActivity: item.learningActivity,
      assessmentNote: item.assessmentNote,
      ...extras.value,
    });
  }
  return { ok: true, sections: normalized };
}

export function applyRpsDecisions(
  before: CourseSection[],
  proposed: CourseSection[],
  decisions: Record<string, 'accept' | 'reject' | string>
): { ok: true; sections: CourseSection[]; changes: RpsChange[] } | { ok: false; error: string } {
  if (!decisions || typeof decisions !== 'object' || Array.isArray(decisions)) {
    return { ok: false, error: 'Decisions object is required.' };
  }
  const validated = validateRpsSections(proposed);
  if (!validated.ok) {
    return validated;
  }
  const validProposed = validated.sections;
  const changes = diffRpsSections(before, validProposed);
  const proposedById = new Map(validProposed.map((section) => [section.id, section]));
  const resolved = [...before];
  for (const change of changes) {
    const decision = decisions[change.id];
    if (decision === 'reject') continue;
    if (decision !== 'accept') {
      return { ok: false, error: `Choose accept or reject for ${change.id}.` };
    }
    const index = resolved.findIndex((section) => section.id === change.id);
    const next = proposedById.get(change.id);
    if (next && index >= 0) resolved[index] = next;
    else if (next) resolved.push(next);
    else if (index >= 0) resolved.splice(index, 1);
  }
  return { ok: true, sections: resolved, changes };
}

export function computeOutcomeCoverage(
  cplOutcomes: CPLOutcome[],
  cpmkOutcomes: CPMKOutcome[],
  sections: CourseSection[]
) {
  const coverage = cpmkOutcomes.map((outcome) => {
    const linked = sections.filter(
      (section) =>
        outcome.linkedSectionIds.includes(section.id) ||
        (Array.isArray(section.cpmkCodes) && section.cpmkCodes.includes(outcome.code))
    );
    return {
      code: outcome.code,
      cplCode: outcome.cplCode,
      description: outcome.description,
      assessed: linked.some((section) => Boolean(section.assessmentNote?.trim())),
      sections: linked.map((section) => ({
        id: section.id,
        week: section.week,
        assessmentNote: section.assessmentNote,
      })),
    };
  });

  const cplCoverage = cplOutcomes.map((cpl) => {
    const linkedCpmk = coverage.filter((item) => item.cplCode === cpl.code);
    return {
      code: cpl.code,
      description: cpl.description,
      assessed: linkedCpmk.some((item) => item.assessed),
      cpmkCodes: linkedCpmk.map((item) => item.code),
    };
  });

  return {
    coverage,
    cplCoverage,
    uncovered: coverage.filter((item) => !item.assessed),
    uncoveredCpl: cplCoverage.filter((item) => !item.assessed),
  };
}
