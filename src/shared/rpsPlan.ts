import type {
  AcademicCalendarEvent,
  AcademicTerm,
  AssessmentComponent,
  CPLOutcome,
  CPMKOutcome,
  CourseDetails,
  CourseSection,
  SubCPMKOutcome,
  WorkloadDetails,
} from '../types/lms';
import {
  filterEventsForTerm,
  getBlockingEventsOnDate,
  isDateInEventRange,
} from './academicSchedule';
import { isValidIsoDate } from './calendarLayout';

export type RpsIssueSeverity = 'error' | 'warning' | 'info';

export type RpsIssueKind =
  | 'subCpmkMissing'
  | 'noSubCpmkDefined'
  | 'cpmkMissing'
  | 'weekIncomplete'
  | 'weightsNotHundred'
  | 'cpmkWeightsNotHundred'
  | 'sectionWeightRange'
  | 'workloadMismatch'
  | 'workloadSks'
  | 'duplicateWeek'
  | 'weekCountLow'
  | 'missingMidterm'
  | 'missingFinal'
  | 'orphanCpmk'
  | 'orphanSubCpmk'
  | 'unassessedCpmk'
  | 'unknownCode'
  | 'weekDateBlocked'
  | 'weekDateOutsideTerm'
  | 'weekDateOutOfOrder'
  | 'examWeekOutsidePeriod'
  | 'noTermSet';

export interface RpsAcademicContext {
  term?: AcademicTerm | null;
  events?: AcademicCalendarEvent[];
  checkMissingTerm?: boolean;
}

export interface RpsIssue {
  kind: RpsIssueKind;
  severity: RpsIssueSeverity;
  params: Record<string, string | number>;
  tab: 'outcomes' | 'plan' | 'assessment' | 'details';
  targetId?: string;
}

export interface RpsPlanInput {
  cplOutcomes: CPLOutcome[];
  cpmkOutcomes: CPMKOutcome[];
  subCpmkOutcomes: SubCPMKOutcome[];
  sections: CourseSection[];
  assessmentComponents: AssessmentComponent[];
  courseDetails: CourseDetails;
}

export type RpsLinkKind = 'cpmk' | 'subCpmk' | 'assessment';

export interface PlanCoverage {
  cpmk: {
    code: string;
    cplCode: string;
    description: string;
    weeks: number[];
    assessed: boolean;
    subCount: number;
  }[];
  subCpmk: {
    code: string;
    cpmkCode: string;
    description: string;
    weeks: number[];
    assessed: boolean;
  }[];
  cpl: { code: string; cpmkCodes: string[]; assessed: boolean }[];
  unlinkedWeeks: number[];
  summary: {
    cpmkTotal: number;
    cpmkAssessed: number;
    subTotal: number;
    subAssessed: number;
    weeksLinked: number;
    weeksTotal: number;
  };
}

const TAB_ORDER: RpsIssue['tab'][] = ['outcomes', 'plan', 'assessment', 'details'];
const SEVERITY_ORDER: RpsIssueSeverity[] = ['error', 'warning', 'info'];
const EXPECTED_TEACHING_WEEKS = 14;
const SKS_HOURS_PER_CREDIT = 16;
const FULL_WEIGHT = 100;

interface PlanData {
  cpls: CPLOutcome[];
  cpmks: CPMKOutcome[];
  subs: SubCPMKOutcome[];
  sections: CourseSection[];
  components: AssessmentComponent[];
  details: CourseDetails;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  v != null && typeof v === 'object';

const list = <T extends object>(value: T[] | null | undefined): T[] =>
  Array.isArray(value) ? value.filter(isObject) as T[] : [];

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const text = (v: unknown): string => str(v).trim();

const codes = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((c): c is string => typeof c === 'string') : [];

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

const round2 = (n: number): number => Math.round(n * 100) / 100;

const isNormal = (s: CourseSection) => !s.specialWeek || s.specialWeek === 'normal';

const isBonus = (c: AssessmentComponent) => text(c.componentType).toLowerCase() === 'bonus';

const isAssessed = (s: CourseSection) =>
  text(s.assessmentNote) !== '' || codes(s.assessmentCodes).length > 0;

const weekList = (sections: CourseSection[]): number[] =>
  [...new Set(sections.map((s) => num(s.week)).filter((w): w is number => w !== null))].sort(
    (a, b) => a - b,
  );

const formatWeeks = (sections: CourseSection[]) =>
  weekList(sections).join(', ');

const readPlan = (input: RpsPlanInput | null | undefined): PlanData => {
  const source: Partial<RpsPlanInput> = isObject(input) ? input : {};
  return {
    cpls: list(source.cplOutcomes),
    cpmks: list(source.cpmkOutcomes),
    subs: list(source.subCpmkOutcomes),
    sections: list(source.sections).sort((a, b) => (num(a.week) ?? 0) - (num(b.week) ?? 0)),
    components: list(source.assessmentComponents),
    details: isObject(source.courseDetails) ? source.courseDetails : {},
  };
};

const linkList = (section: CourseSection, kind: RpsLinkKind): string[] => {
  if (kind === 'cpmk') return codes(section.cpmkCodes);
  if (kind === 'subCpmk') return codes(section.subCpmkCodes);
  return codes(section.assessmentCodes);
};

const withLinks = (section: CourseSection, kind: RpsLinkKind, next: string[]): CourseSection => {
  if (kind === 'cpmk') return { ...section, cpmkCodes: next };
  if (kind === 'subCpmk') return { ...section, subCpmkCodes: next };
  return { ...section, assessmentCodes: next };
};

const linkedSections = (cpmk: CPMKOutcome, sections: CourseSection[]) =>
  sections.filter(
    (s) => codes(s.cpmkCodes).includes(cpmk.code) || codes(cpmk.linkedSectionIds).includes(s.id),
  );

const gradeSeverity = (total: number): RpsIssueSeverity | null => {
  if (total > FULL_WEIGHT) return 'error';
  if (total > 0 && total < FULL_WEIGHT) return 'warning';
  return null;
};

export function validateRpsPlan(
  input: RpsPlanInput,
  academicContext?: RpsAcademicContext
): RpsIssue[] {
  const plan = readPlan(input);
  const issues: RpsIssue[] = [];
  const normal = plan.sections.filter(isNormal);

  if (plan.subs.length > 0) {
    const missing = normal.filter((s) => codes(s.subCpmkCodes).length === 0);
    if (missing.length > 0) {
      issues.push({
        kind: 'subCpmkMissing',
        severity: 'warning',
        tab: 'plan',
        params: { count: missing.length, weeks: formatWeeks(missing) },
      });
    }
  } else if (normal.length > 0) {
    issues.push({
      kind: 'noSubCpmkDefined',
      severity: 'info',
      tab: 'outcomes',
      params: { count: normal.length },
    });
  }

  if (plan.cpmks.length > 0) {
    const missing = normal.filter((s) => codes(s.cpmkCodes).length === 0);
    if (missing.length > 0) {
      issues.push({
        kind: 'cpmkMissing',
        severity: 'warning',
        tab: 'plan',
        params: { count: missing.length, weeks: formatWeeks(missing) },
      });
    }
  }

  // Only a week without any title or topic is flagged. The detail fields (indicator, materials,
  // methods) are optional on purpose, so leaving them empty is never a warning.
  for (const s of normal) {
    if (!text(s.title) && !text(s.topic)) {
      issues.push({
        kind: 'weekIncomplete',
        severity: 'warning',
        tab: 'plan',
        targetId: s.id,
        params: { week: s.week, missing: 'title' },
      });
    }
  }

  const graded = plan.components.filter((c) => !isBonus(c));
  if (graded.some((c) => num(c.weight) !== null)) {
    const { total } = weightTotals(plan.components);
    const severity = gradeSeverity(total);
    if (severity) {
      issues.push({ kind: 'weightsNotHundred', severity, tab: 'assessment', params: { total } });
    }
  }

  if (plan.cpmks.some((c) => num(c.weight) !== null)) {
    const total = round2(plan.cpmks.reduce((n, c) => n + (num(c.weight) ?? 0), 0));
    const severity = gradeSeverity(total);
    if (severity) {
      issues.push({ kind: 'cpmkWeightsNotHundred', severity, tab: 'outcomes', params: { total } });
    }
  }

  for (const s of plan.sections) {
    const w = num(s.details?.assessmentWeight);
    if (w !== null && (w < 0 || w > 100)) {
      issues.push({
        kind: 'sectionWeightRange',
        severity: 'error',
        tab: 'plan',
        targetId: s.id,
        params: { week: s.week, value: w },
      });
    }
  }

  const workload: WorkloadDetails = plan.details.workload ?? {};
  const partSum = [workload.lecture, workload.tutorial, workload.practice, workload.independent]
    .reduce<number>((n, v) => n + (num(v) ?? 0), 0);
  const total = num(workload.total);
  if (total !== null && partSum > 0 && total !== partSum) {
    issues.push({
      kind: 'workloadMismatch',
      severity: 'warning',
      tab: 'details',
      params: { sum: partSum, total },
    });
  }
  const credits = num(plan.details.credits);
  if (credits !== null && credits > 0 && total !== null && total > 0) {
    const expected = credits * SKS_HOURS_PER_CREDIT;
    if (total < expected * 0.5 || total > expected * 2) {
      issues.push({
        kind: 'workloadSks',
        severity: 'info',
        tab: 'details',
        params: { total, credits, expected },
      });
    }
  }

  const weekCounts = new Map<number | undefined, number>();
  for (const s of plan.sections) weekCounts.set(s.week, (weekCounts.get(s.week) ?? 0) + 1);
  for (const s of plan.sections) {
    if ((weekCounts.get(s.week) ?? 0) > 1) {
      issues.push({
        kind: 'duplicateWeek',
        severity: 'error',
        tab: 'plan',
        targetId: s.id,
        params: { week: s.week },
      });
    }
  }

  if (plan.sections.length > 0) {
    const distinct = weekList(plan.sections).length;
    if (distinct < EXPECTED_TEACHING_WEEKS) {
      issues.push({
        kind: 'weekCountLow',
        severity: 'info',
        tab: 'plan',
        params: { count: distinct, expected: EXPECTED_TEACHING_WEEKS },
      });
    }
    if (!plan.sections.some((s) => s.specialWeek === 'uts')) {
      issues.push({ kind: 'missingMidterm', severity: 'info', tab: 'plan', params: {} });
    }
    if (!plan.sections.some((s) => s.specialWeek === 'uas')) {
      issues.push({ kind: 'missingFinal', severity: 'info', tab: 'plan', params: {} });
    }
  }

  for (const c of plan.cpmks) {
    const code = str(c.code);
    if (linkedSections(c, plan.sections).length === 0) {
      issues.push({
        kind: 'orphanCpmk',
        severity: 'warning',
        tab: 'plan',
        targetId: code,
        params: { code },
      });
    }
  }

  for (const sub of plan.subs) {
    const code = str(sub.code);
    if (!plan.sections.some((s) => codes(s.subCpmkCodes).includes(code))) {
      issues.push({
        kind: 'orphanSubCpmk',
        severity: 'warning',
        tab: 'plan',
        targetId: code,
        params: { code },
      });
    }
  }

  for (const c of plan.cpmks) {
    const linked = linkedSections(c, plan.sections);
    if (linked.length > 0 && !linked.some(isAssessed)) {
      issues.push({
        kind: 'unassessedCpmk',
        severity: 'info',
        tab: 'assessment',
        targetId: str(c.code),
        params: { code: str(c.code) },
      });
    }
  }

  const known: Record<RpsLinkKind, Set<string>> = {
    cpmk: new Set(plan.cpmks.map((c) => str(c.code))),
    subCpmk: new Set(plan.subs.map((s) => str(s.code))),
    assessment: new Set(plan.components.map((c) => str(c.code))),
  };
  for (const s of plan.sections) {
    for (const kind of ['cpmk', 'subCpmk', 'assessment'] as const) {
      for (const code of linkList(s, kind)) {
        if (!known[kind].has(code)) {
          issues.push({
            kind: 'unknownCode',
            severity: 'error',
            tab: 'plan',
            targetId: s.id,
            params: { code, where: kind },
          });
        }
      }
    }
  }

  // Academic calendar checks (only run when academicContext is provided)
  if (academicContext) {
    const term = academicContext.term ?? null;
    const events = academicContext.events ?? [];

    if (!term && academicContext.checkMissingTerm !== false) {
      issues.push({
        kind: 'noTermSet',
        severity: 'info',
        tab: 'details',
        params: {},
      });
    }

    const applicableEvents = term ? filterEventsForTerm(events, term.id) : events;
    let prevDated: { week: number; date: string } | null = null;

    for (const s of plan.sections) {
      const iso = typeof s.date === 'string' && isValidIsoDate(s.date) ? s.date.trim() : null;
      if (!iso) continue;

      const blocking = getBlockingEventsOnDate(iso, events, term?.id ?? null);
      if (blocking.length > 0) {
        issues.push({
          kind: 'weekDateBlocked',
          severity: 'warning',
          tab: 'plan',
          targetId: s.id,
          params: {
            week: s.week,
            date: iso,
            holiday: blocking.map((e) => e.title).join(', '),
          },
        });
      }

      if (
        term &&
        isValidIsoDate(term.startDate) &&
        isValidIsoDate(term.endDate) &&
        (iso < term.startDate || iso > term.endDate)
      ) {
        issues.push({
          kind: 'weekDateOutsideTerm',
          severity: 'warning',
          tab: 'plan',
          targetId: s.id,
          params: {
            week: s.week,
            date: iso,
            term: term.name,
          },
        });
      }

      if (prevDated && iso < prevDated.date) {
        issues.push({
          kind: 'weekDateOutOfOrder',
          severity: 'warning',
          tab: 'plan',
          targetId: s.id,
          params: {
            week: s.week,
            date: iso,
            prevWeek: prevDated.week,
            prevDate: prevDated.date,
          },
        });
      }
      prevDated = { week: s.week, date: iso };

      if (s.specialWeek === 'uts' || s.specialWeek === 'uas') {
        const examPeriods = applicableEvents.filter(
          (e) => e.category === 'exam_period' && e.examKind === s.specialWeek
        );
        if (examPeriods.length > 0 && !examPeriods.some((e) => isDateInEventRange(iso, e))) {
          issues.push({
            kind: 'examWeekOutsidePeriod',
            severity: 'warning',
            tab: 'plan',
            targetId: s.id,
            params: {
              week: s.week,
              examKind: s.specialWeek.toUpperCase(),
              date: iso,
            },
          });
        }
      }
    }
  }

  return issues
    .map((issue, index) => ({ issue, index }))
    .sort(
      (a, b) =>
        SEVERITY_ORDER.indexOf(a.issue.severity) - SEVERITY_ORDER.indexOf(b.issue.severity) ||
        TAB_ORDER.indexOf(a.issue.tab) - TAB_ORDER.indexOf(b.issue.tab) ||
        a.index - b.index,
    )
    .map(({ issue }) => issue);
}

export function weekHasLink(section: CourseSection, kind: RpsLinkKind, code: string): boolean {
  return linkList(section, kind).includes(code);
}

export function toggleSectionLink(
  sections: CourseSection[],
  subCpmkOutcomes: SubCPMKOutcome[],
  sectionId: string,
  kind: RpsLinkKind,
  code: string,
): CourseSection[] {
  const target = sections.find((s) => s.id === sectionId);
  if (!target) return sections;

  const current = linkList(target, kind);
  const linked = current.includes(code);
  let updated = withLinks(
    target,
    kind,
    linked ? current.filter((c) => c !== code) : [...current, code],
  );

  if (!linked && kind === 'subCpmk') {
    const parent = list(subCpmkOutcomes).find((s) => s.code === code)?.cpmkCode;
    const parentCodes = codes(target.cpmkCodes);
    if (parent && !parentCodes.includes(parent)) {
      updated = { ...updated, cpmkCodes: [...parentCodes, parent] };
    }
  }

  return sections.map((s) => (s.id === sectionId ? updated : s));
}

export function syncLinkedSectionIds(
  cpmkOutcomes: CPMKOutcome[],
  sections: CourseSection[],
): CPMKOutcome[] {
  const ordered = list(sections).sort((a, b) => (num(a.week) ?? 0) - (num(b.week) ?? 0));
  return list(cpmkOutcomes).map((c) => ({
    ...c,
    linkedSectionIds: ordered
      .filter((s) => codes(s.cpmkCodes).includes(c.code))
      .map((s) => s.id),
  }));
}

export function computePlanCoverage(input: RpsPlanInput): PlanCoverage {
  const plan = readPlan(input);

  const cpmk = plan.cpmks.map((c) => {
    const linked = linkedSections(c, plan.sections);
    return {
      code: str(c.code),
      cplCode: str(c.cplCode),
      description: str(c.description),
      weeks: weekList(linked),
      assessed: linked.some(isAssessed),
      subCount: plan.subs.filter((s) => s.cpmkCode === c.code).length,
    };
  });

  const subCpmk = plan.subs.map((sub) => {
    const linked = plan.sections.filter((s) => codes(s.subCpmkCodes).includes(str(sub.code)));
    return {
      code: str(sub.code),
      cpmkCode: str(sub.cpmkCode),
      description: str(sub.description),
      weeks: weekList(linked),
      assessed: linked.some(isAssessed),
    };
  });

  const cpl = plan.cpls.map((p) => {
    const cpmkCodes = plan.cpmks.filter((c) => c.cplCode === p.code).map((c) => str(c.code));
    return {
      code: str(p.code),
      cpmkCodes,
      assessed: cpmk.some((c) => c.assessed && cpmkCodes.includes(c.code)),
    };
  });

  const teaching = plan.sections.filter(isNormal);
  const linkedWeekSet = new Set(
    teaching.filter((s) => codes(s.cpmkCodes).length > 0).map((s) => num(s.week)),
  );
  const unlinkedWeeks = weekList(teaching).filter((w) => !linkedWeekSet.has(w));
  const weeksTotal = weekList(teaching).length;

  return {
    cpmk,
    subCpmk,
    cpl,
    unlinkedWeeks,
    summary: {
      cpmkTotal: cpmk.length,
      cpmkAssessed: cpmk.filter((c) => c.assessed).length,
      subTotal: subCpmk.length,
      subAssessed: subCpmk.filter((s) => s.assessed).length,
      weeksLinked: weeksTotal - unlinkedWeeks.length,
      weeksTotal,
    },
  };
}

export function weightTotals(components: AssessmentComponent[]): { total: number; remaining: number } {
  const sum = list(components)
    .filter((c) => !isBonus(c))
    .reduce((n, c) => n + (num(c.weight) ?? 0), 0);
  const total = round2(sum);
  return { total, remaining: round2(FULL_WEIGHT - total) };
}
