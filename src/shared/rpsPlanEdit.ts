import type {
  AssessmentComponent,
  CPLOutcome,
  CPMKOutcome,
  CourseSection,
  RpsPlan,
  SubCPMKOutcome,
} from '../types/lms';

/**
 * Pure edit operations for the RPS editor. Every function returns a new plan and keeps the
 * references between outcomes, weeks and assessments consistent (no dangling codes).
 */

export type OutcomeKind = 'cpl' | 'cpmk' | 'subCpmk' | 'assessment';

export function nextCode(prefix: string, existing: string[]): string {
  const taken = new Set(existing);
  let n = 1;
  while (taken.has(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

export function nextSubCode(cpmkCode: string, existing: string[]): string {
  const digits = cpmkCode.match(/(\d+)\s*$/)?.[1];
  const base = digits ? `SUB-${digits}` : 'SUB';
  const taken = new Set(existing);
  let n = 1;
  while (taken.has(`${base}.${n}`)) n += 1;
  return `${base}.${n}`;
}

export function addCpl(plan: RpsPlan): RpsPlan {
  const code = nextCode('CPL', plan.cplOutcomes.map((item) => item.code));
  return { ...plan, cplOutcomes: [...plan.cplOutcomes, { code, description: '' }] };
}

export function addCpmk(plan: RpsPlan, cplCode: string): RpsPlan {
  const code = nextCode('CPMK', plan.cpmkOutcomes.map((item) => item.code));
  const cpmk: CPMKOutcome = { code, cplCode, description: '', linkedSectionIds: [] };
  return { ...plan, cpmkOutcomes: [...plan.cpmkOutcomes, cpmk] };
}

export function addSubCpmk(plan: RpsPlan, cpmkCode: string): RpsPlan {
  const code = nextSubCode(cpmkCode, plan.subCpmkOutcomes.map((item) => item.code));
  const sub: SubCPMKOutcome = { code, cpmkCode, description: '' };
  return { ...plan, subCpmkOutcomes: [...plan.subCpmkOutcomes, sub] };
}

export function addAssessment(plan: RpsPlan, kind: AssessmentComponent['kind']): RpsPlan {
  const code = nextCode('ASM', plan.assessmentComponents.map((item) => item.code));
  const item: AssessmentComponent = { code, title: '', weight: null, kind };
  return { ...plan, assessmentComponents: [...plan.assessmentComponents, item] };
}

export function nextWeekNumber(sections: CourseSection[]): number {
  return sections.reduce((max, section) => Math.max(max, section.week), 0) + 1;
}

export function newSectionId(): string {
  return `sec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
}

export function addSection(plan: RpsPlan, overrides: Partial<CourseSection> = {}): RpsPlan {
  const section: CourseSection = {
    id: newSectionId(),
    week: nextWeekNumber(plan.sections),
    title: '',
    topic: '',
    cpmkCodes: [],
    learningActivity: '',
    assessmentNote: '',
    ...overrides,
  };
  return { ...plan, sections: [...plan.sections, section] };
}

function dropEmptyArrays(section: CourseSection): CourseSection {
  const next = { ...section };
  if (next.subCpmkCodes && next.subCpmkCodes.length === 0) delete next.subCpmkCodes;
  if (next.assessmentCodes && next.assessmentCodes.length === 0) delete next.assessmentCodes;
  return next;
}

function dropFrom(list: string[] | undefined, removed: Set<string>): string[] | undefined {
  return list ? list.filter((code) => !removed.has(code)) : list;
}

/** Removes a CPL, CPMK, Sub-CPMK or assessment together with everything that hangs off it. */
export function removeOutcome(plan: RpsPlan, kind: OutcomeKind, code: string): RpsPlan {
  let cpl = plan.cplOutcomes;
  let cpmk = plan.cpmkOutcomes;
  let sub = plan.subCpmkOutcomes;
  let assessments = plan.assessmentComponents;

  if (kind === 'cpl') {
    cpl = cpl.filter((item) => item.code !== code);
    const goneCpmk = new Set(cpmk.filter((item) => item.cplCode === code).map((item) => item.code));
    cpmk = cpmk.filter((item) => !goneCpmk.has(item.code));
    const goneSub = new Set(sub.filter((item) => goneCpmk.has(item.cpmkCode)).map((item) => item.code));
    sub = sub.filter((item) => !goneSub.has(item.code));
    return finishRemove(plan, { cpl, cpmk, sub, assessments }, goneCpmk, goneSub, new Set());
  }
  if (kind === 'cpmk') {
    cpmk = cpmk.filter((item) => item.code !== code);
    const goneSub = new Set(sub.filter((item) => item.cpmkCode === code).map((item) => item.code));
    sub = sub.filter((item) => !goneSub.has(item.code));
    return finishRemove(plan, { cpl, cpmk, sub, assessments }, new Set([code]), goneSub, new Set());
  }
  if (kind === 'subCpmk') {
    sub = sub.filter((item) => item.code !== code);
    return finishRemove(plan, { cpl, cpmk, sub, assessments }, new Set(), new Set([code]), new Set());
  }
  assessments = assessments.filter((item) => item.code !== code);
  return finishRemove(plan, { cpl, cpmk, sub, assessments }, new Set(), new Set(), new Set([code]));
}

function finishRemove(
  plan: RpsPlan,
  next: {
    cpl: CPLOutcome[];
    cpmk: CPMKOutcome[];
    sub: SubCPMKOutcome[];
    assessments: AssessmentComponent[];
  },
  goneCpmk: Set<string>,
  goneSub: Set<string>,
  goneAssessment: Set<string>
): RpsPlan {
  const sections = plan.sections.map((section) =>
    dropEmptyArrays({
      ...section,
      cpmkCodes: section.cpmkCodes.filter((code) => !goneCpmk.has(code)),
      subCpmkCodes: dropFrom(section.subCpmkCodes, goneSub),
      assessmentCodes: dropFrom(section.assessmentCodes, goneAssessment),
    })
  );
  const assessments = next.assessments.map((item) => {
    if (!item.subCpmkCodes) return item;
    const subCpmkCodes = item.subCpmkCodes.filter((code) => !goneSub.has(code));
    const { subCpmkCodes: _drop, ...rest } = item;
    return subCpmkCodes.length ? { ...rest, subCpmkCodes } : rest;
  });
  return {
    ...plan,
    cplOutcomes: next.cpl,
    cpmkOutcomes: next.cpmk,
    subCpmkOutcomes: next.sub,
    assessmentComponents: assessments,
    sections,
  };
}

/** Removes one week and its references from the CPMK link lists. */
export function removeSection(plan: RpsPlan, sectionId: string): RpsPlan {
  return {
    ...plan,
    sections: plan.sections.filter((section) => section.id !== sectionId),
    cpmkOutcomes: plan.cpmkOutcomes.map((item) => ({
      ...item,
      linkedSectionIds: item.linkedSectionIds.filter((id) => id !== sectionId),
    })),
  };
}

/** Changes a code everywhere it is referenced. Returns the plan unchanged when the new code is taken or empty. */
export function renameCode(plan: RpsPlan, kind: OutcomeKind, oldCode: string, rawNext: string): RpsPlan {
  const next = rawNext.trim();
  if (!next || next === oldCode) return plan;
  const pool =
    kind === 'cpl'
      ? plan.cplOutcomes
      : kind === 'cpmk'
        ? plan.cpmkOutcomes
        : kind === 'subCpmk'
          ? plan.subCpmkOutcomes
          : plan.assessmentComponents;
  if (pool.some((item) => item.code === next)) return plan;
  const swap = (code: string) => (code === oldCode ? next : code);
  const swapList = (list: string[] | undefined) => (list ? list.map(swap) : list);

  const out: RpsPlan = { ...plan };
  if (kind === 'cpl') {
    out.cplOutcomes = plan.cplOutcomes.map((item) => (item.code === oldCode ? { ...item, code: next } : item));
    out.cpmkOutcomes = plan.cpmkOutcomes.map((item) =>
      item.cplCode === oldCode ? { ...item, cplCode: next } : item
    );
  } else if (kind === 'cpmk') {
    out.cpmkOutcomes = plan.cpmkOutcomes.map((item) => (item.code === oldCode ? { ...item, code: next } : item));
    out.subCpmkOutcomes = plan.subCpmkOutcomes.map((item) =>
      item.cpmkCode === oldCode ? { ...item, cpmkCode: next } : item
    );
    out.sections = plan.sections.map((section) => ({ ...section, cpmkCodes: section.cpmkCodes.map(swap) }));
  } else if (kind === 'subCpmk') {
    out.subCpmkOutcomes = plan.subCpmkOutcomes.map((item) => (item.code === oldCode ? { ...item, code: next } : item));
    out.sections = plan.sections.map((section) =>
      section.subCpmkCodes ? { ...section, subCpmkCodes: swapList(section.subCpmkCodes) } : section
    );
    out.assessmentComponents = plan.assessmentComponents.map((item) =>
      item.subCpmkCodes ? { ...item, subCpmkCodes: swapList(item.subCpmkCodes) } : item
    );
  } else {
    out.assessmentComponents = plan.assessmentComponents.map((item) =>
      item.code === oldCode ? { ...item, code: next } : item
    );
    out.sections = plan.sections.map((section) =>
      section.assessmentCodes ? { ...section, assessmentCodes: swapList(section.assessmentCodes) } : section
    );
  }
  return out;
}

export function patchSection(plan: RpsPlan, sectionId: string, patch: Partial<CourseSection>): RpsPlan {
  return {
    ...plan,
    sections: plan.sections.map((section) => (section.id === sectionId ? { ...section, ...patch } : section)),
  };
}

/** Manually set or clear a section's ISO date. Non-empty manual edits set dateManual: true. */
export function setSectionDate(plan: RpsPlan, sectionId: string, rawDate: string): RpsPlan {
  const trimmed = rawDate.trim();
  return {
    ...plan,
    sections: plan.sections.map((section) => {
      if (section.id !== sectionId) return section;
      if (!trimmed) {
        const { date: _d, dateManual: _m, ...rest } = section;
        return rest;
      }
      return { ...section, date: trimmed, dateManual: true };
    }),
  };
}

/** Clear the manual date lock on a section so the date generator can manage it again. */
export function unlockSectionDate(plan: RpsPlan, sectionId: string): RpsPlan {
  return {
    ...plan,
    sections: plan.sections.map((section) => {
      if (section.id !== sectionId) return section;
      const { dateManual: _m, ...rest } = section;
      return rest;
    }),
  };
}

/** Apply accepted generated week dates from the preview modal, clearing dateManual on accepted rows. */
export function applyGeneratedWeekDates(
  plan: RpsPlan,
  proposedBySectionId: Record<string, string>
): RpsPlan {
  const keys = Object.keys(proposedBySectionId);
  if (keys.length === 0) return plan;
  return {
    ...plan,
    sections: plan.sections.map((section) => {
      const nextDate = proposedBySectionId[section.id];
      if (!nextDate) return section;
      const { dateManual: _m, ...rest } = section;
      return { ...rest, date: nextDate };
    }),
  };
}

export function patchCpmk(plan: RpsPlan, code: string, patch: Partial<CPMKOutcome>): RpsPlan {
  return {
    ...plan,
    cpmkOutcomes: plan.cpmkOutcomes.map((item) => (item.code === code ? { ...item, ...patch } : item)),
  };
}

export function patchCpl(plan: RpsPlan, code: string, patch: Partial<CPLOutcome>): RpsPlan {
  return {
    ...plan,
    cplOutcomes: plan.cplOutcomes.map((item) => (item.code === code ? { ...item, ...patch } : item)),
  };
}

export function patchSubCpmk(plan: RpsPlan, code: string, patch: Partial<SubCPMKOutcome>): RpsPlan {
  return {
    ...plan,
    subCpmkOutcomes: plan.subCpmkOutcomes.map((item) => (item.code === code ? { ...item, ...patch } : item)),
  };
}

export function patchAssessment(plan: RpsPlan, code: string, patch: Partial<AssessmentComponent>): RpsPlan {
  return {
    ...plan,
    assessmentComponents: plan.assessmentComponents.map((item) =>
      item.code === code ? { ...item, ...patch } : item
    ),
  };
}

export function planFromCourse(course: {
  cplOutcomes: CPLOutcome[];
  cpmkOutcomes: CPMKOutcome[];
  subCpmkOutcomes?: SubCPMKOutcome[];
  sections: CourseSection[];
  assessmentComponents?: AssessmentComponent[];
  courseDetails?: RpsPlan['courseDetails'];
}): RpsPlan {
  return {
    cplOutcomes: course.cplOutcomes,
    cpmkOutcomes: course.cpmkOutcomes,
    subCpmkOutcomes: course.subCpmkOutcomes ?? [],
    sections: course.sections,
    assessmentComponents: course.assessmentComponents ?? [],
    courseDetails: course.courseDetails ?? {},
  };
}

export interface OutlineRow {
  key: string;
  week: number;
  title: string;
  topic: string;
  assessmentNote: string;
  /** Set when the line targets a week that already exists, so applying it updates that week. */
  existingId?: string;
}

/**
 * Parses pasted outline text, one week per line: `Title | Topic | Assessment`.
 * A leading week number (`3 | Title | ...`) updates that week when it exists. Other lines are
 * appended as new weeks after the highest existing week.
 */
export function parseOutline(text: string, sections: CourseSection[]): OutlineRow[] {
  const rows: OutlineRow[] = [];
  let nextWeek = nextWeekNumber(sections);
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  lines.forEach((line, index) => {
    const cells = line.split('|').map((cell) => cell.trim());
    let week: number | null = null;
    if (cells.length > 1 && /^\d{1,3}$/.test(cells[0])) {
      week = Number(cells[0]);
      cells.shift();
    }
    const [title = '', topic = '', assessmentNote = ''] = cells;
    if (!title && !topic) return;
    const existing = week !== null ? sections.find((section) => section.week === week) : undefined;
    if (existing) {
      rows.push({ key: `u-${index}`, week: existing.week, title, topic, assessmentNote, existingId: existing.id });
    } else {
      const assigned = week !== null && week >= 1 && week <= 100 ? week : nextWeek;
      nextWeek = Math.max(nextWeek, assigned + 1);
      rows.push({ key: `n-${index}`, week: assigned, title, topic, assessmentNote });
    }
  });
  return rows;
}

export function applyOutlineRows(plan: RpsPlan, rows: OutlineRow[]): RpsPlan {
  let next = plan;
  for (const row of rows) {
    if (row.existingId) {
      const patch: Partial<CourseSection> = {};
      if (row.title) patch.title = row.title;
      if (row.topic) patch.topic = row.topic;
      if (row.assessmentNote) patch.assessmentNote = row.assessmentNote;
      next = patchSection(next, row.existingId, patch);
    } else {
      next = addSection(next, {
        week: row.week,
        title: row.title,
        topic: row.topic,
        assessmentNote: row.assessmentNote,
      });
    }
  }
  return next;
}
