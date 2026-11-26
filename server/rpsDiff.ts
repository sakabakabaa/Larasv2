import type { CPLOutcome, CPMKOutcome, CourseSection } from '../src/types/lms.ts';

export interface RpsChange { id: string; before?: CourseSection; after?: CourseSection }

export function diffRpsSections(before: CourseSection[], after: CourseSection[]): RpsChange[] {
  const oldById = new Map(before.map((section) => [section.id, section]));
  const newById = new Map(after.map((section) => [section.id, section]));
  const ids = [...new Set([...oldById.keys(), ...newById.keys()])];
  return ids.flatMap((id) => {
    const old = oldById.get(id), next = newById.get(id);
    if (JSON.stringify(old) === JSON.stringify(next)) return [];
    return [{ id, ...(old ? { before: old } : {}), ...(next ? { after: next } : {}) }];
  });
}

export function applyRpsDecisions(
  before: CourseSection[],
  proposed: CourseSection[],
  decisions: Record<string, 'accept' | 'reject' | string>
): { ok: true; sections: CourseSection[]; changes: RpsChange[] } | { ok: false; error: string } {
  const changes = diffRpsSections(before, proposed);
  const proposedById = new Map(proposed.map((section) => [section.id, section]));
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
