import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  AssessmentComponent,
  CourseDetails,
  CourseSection,
  CPLOutcome,
  CPMKOutcome,
  SubCPMKOutcome,
} from '../../src/types/lms.ts';
import {
  computePlanCoverage,
  syncLinkedSectionIds,
  toggleSectionLink,
  validateRpsPlan,
  weekHasLink,
  weightTotals,
  type RpsIssue,
  type RpsIssueKind,
  type RpsPlanInput,
} from '../../src/shared/rpsPlan.ts';

const section = (id: string, week: number, extra: Partial<CourseSection> = {}): CourseSection => ({
  id,
  week,
  title: `Pertemuan ${week}`,
  topic: `Topik ${week}`,
  cpmkCodes: ['CPMK1'],
  learningActivity: 'Kuliah',
  assessmentNote: 'Kuis',
  subCpmkCodes: ['SUB1'],
  assessmentCodes: [],
  details: {
    learningIndicator: 'Mahasiswa menjelaskan konsep',
    learningMaterial: 'Materi',
    synchronousMethod: 'Kuliah',
    assessmentMethod: 'Kuis',
  },
  ...extra,
});

const basePlan = (): RpsPlanInput => ({
  cplOutcomes: [{ code: 'CPL1', description: 'Capaian 1' } satisfies CPLOutcome],
  cpmkOutcomes: [
    {
      code: 'CPMK1',
      cplCode: 'CPL1',
      description: 'Kemampuan 1',
      linkedSectionIds: ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10', 's11', 's12', 's13', 's14', 's15', 's16'],
      weight: 100,
    } satisfies CPMKOutcome,
  ],
  subCpmkOutcomes: [{ code: 'SUB1', cpmkCode: 'CPMK1', description: 'Sub 1' } satisfies SubCPMKOutcome],
  sections: Array.from({ length: 16 }, (_, i) => {
    const week = i + 1;
    const special = week === 8 ? 'uts' : week === 16 ? 'uas' : undefined;
    return section(`s${week}`, week, special ? { specialWeek: special } : {});
  }),
  assessmentComponents: [
    { code: 'UTS', title: 'UTS', weight: 30, kind: 'component' },
    { code: 'UAS', title: 'UAS', weight: 40, kind: 'component' },
    { code: 'TUG', title: 'Tugas', weight: 30, kind: 'component' },
  ],
  courseDetails: {
    credits: 3,
    workload: { lecture: 24, tutorial: 0, practice: 0, independent: 24, total: 48 },
  } satisfies CourseDetails,
});

const kindsOf = (issues: RpsIssue[]) => issues.map((i) => i.kind);
const byKind = (issues: RpsIssue[], kind: RpsIssueKind) => issues.filter((i) => i.kind === kind);

test('a complete plan produces no issues', () => {
  assert.deepEqual(validateRpsPlan(basePlan()), []);
});

test('subCpmkMissing lists normal weeks without sub-CPMK links as a plan warning', () => {
  const input = basePlan();
  input.sections = input.sections.map((s) => (s.week === 2 || s.week === 5 ? { ...s, subCpmkCodes: [] } : s));
  const [issue] = byKind(validateRpsPlan(input), 'subCpmkMissing');
  assert.equal(issue.severity, 'warning');
  assert.equal(issue.tab, 'plan');
  assert.deepEqual(issue.params, { count: 2, weeks: '2, 5' });
});

test('noSubCpmkDefined is informational when no sub-CPMK exist for normal weeks', () => {
  const input = basePlan();
  input.subCpmkOutcomes = [];
  input.sections = input.sections.map((s) => ({ ...s, subCpmkCodes: [] }));
  const issues = validateRpsPlan(input);
  assert.equal(byKind(issues, 'subCpmkMissing').length, 0);
  const [issue] = byKind(issues, 'noSubCpmkDefined');
  assert.equal(issue.severity, 'info');
  assert.equal(issue.tab, 'outcomes');
});

test('cpmkMissing flags normal weeks with no CPMK link', () => {
  const input = basePlan();
  input.sections = input.sections.map((s) => (s.week === 3 ? { ...s, cpmkCodes: [] } : s));
  const [issue] = byKind(validateRpsPlan(input), 'cpmkMissing');
  assert.equal(issue.severity, 'warning');
  assert.deepEqual(issue.params, { count: 1, weeks: '3' });
});

test('weekIncomplete only reports a week that has neither title nor topic', () => {
  const input = basePlan();
  input.sections = input.sections.map((s) =>
    s.week === 4
      ? { ...s, title: '', topic: '', details: { ...s.details, learningIndicator: '' } }
      : s,
  );
  const [issue] = byKind(validateRpsPlan(input), 'weekIncomplete');
  assert.equal(issue.targetId, 's4');
  assert.equal(issue.severity, 'warning');
  assert.deepEqual(issue.params, { week: 4, missing: 'title' });
});

test('weekIncomplete does not nag about empty optional details', () => {
  const input = basePlan();
  input.sections = input.sections.map((s) => ({ ...s, details: {} }));
  assert.equal(byKind(validateRpsPlan(input), 'weekIncomplete').length, 0);
});

test('weekIncomplete ignores special weeks', () => {
  const input = basePlan();
  input.sections = input.sections.map((s) => (s.specialWeek === 'uts' ? { ...s, details: {}, title: '', topic: '' } : s));
  assert.equal(byKind(validateRpsPlan(input), 'weekIncomplete').length, 0);
});

test('weightsNotHundred is an error above 100 and a warning below 100', () => {
  const over = basePlan();
  over.assessmentComponents[2].weight = 40;
  const [overIssue] = byKind(validateRpsPlan(over), 'weightsNotHundred');
  assert.equal(overIssue.severity, 'error');
  assert.equal(overIssue.tab, 'assessment');
  assert.deepEqual(overIssue.params, { total: 110 });

  const under = basePlan();
  under.assessmentComponents[2].weight = 20;
  const [underIssue] = byKind(validateRpsPlan(under), 'weightsNotHundred');
  assert.equal(underIssue.severity, 'warning');
  assert.deepEqual(underIssue.params, { total: 90 });
});

test('weightsNotHundred is skipped when no component carries a weight', () => {
  const input = basePlan();
  input.assessmentComponents = input.assessmentComponents.map((c) => ({ ...c, weight: null }));
  assert.equal(byKind(validateRpsPlan(input), 'weightsNotHundred').length, 0);
});

test('cpmkWeightsNotHundred checks CPMK weights when present', () => {
  const input = basePlan();
  input.cpmkOutcomes = [
    { ...input.cpmkOutcomes[0], weight: 50 },
    { ...input.cpmkOutcomes[0], code: 'CPMK2', weight: 40, linkedSectionIds: [] },
  ];
  input.sections = input.sections.map((s) => ({ ...s, cpmkCodes: ['CPMK1', 'CPMK2'] }));
  const [issue] = byKind(validateRpsPlan(input), 'cpmkWeightsNotHundred');
  assert.equal(issue.severity, 'warning');
  assert.equal(issue.tab, 'outcomes');
  assert.deepEqual(issue.params, { total: 90 });
});

test('cpmkWeightsNotHundred is skipped when no CPMK has a weight', () => {
  const input = basePlan();
  input.cpmkOutcomes = input.cpmkOutcomes.map((c) => ({ ...c, weight: null }));
  assert.equal(byKind(validateRpsPlan(input), 'cpmkWeightsNotHundred').length, 0);
});

test('sectionWeightRange is an error for a section weight outside 0-100', () => {
  const input = basePlan();
  input.sections = input.sections.map((s) =>
    s.week === 6 ? { ...s, details: { ...s.details, assessmentWeight: 120 } } : s,
  );
  const [issue] = byKind(validateRpsPlan(input), 'sectionWeightRange');
  assert.equal(issue.severity, 'error');
  assert.equal(issue.targetId, 's6');
});

test('workloadMismatch compares component sum with the stated total', () => {
  const input = basePlan();
  input.courseDetails = { ...input.courseDetails, workload: { ...input.courseDetails.workload, total: 50 } };
  const [issue] = byKind(validateRpsPlan(input), 'workloadMismatch');
  assert.equal(issue.severity, 'warning');
  assert.equal(issue.tab, 'details');
  assert.deepEqual(issue.params, { sum: 48, total: 50 });
});

test('workloadSks is informational when total hours are far from credits times 16', () => {
  const input = basePlan();
  input.courseDetails = {
    credits: 3,
    workload: { lecture: 100, tutorial: 0, practice: 0, independent: 100, total: 200 },
  };
  const [issue] = byKind(validateRpsPlan(input), 'workloadSks');
  assert.equal(issue.severity, 'info');
  assert.deepEqual(issue.params, { total: 200, credits: 3, expected: 48 });
});

test('duplicateWeek is an error on every section sharing a week', () => {
  const input = basePlan();
  input.sections = [...input.sections, section('s3b', 3)];
  const issues = byKind(validateRpsPlan(input), 'duplicateWeek');
  assert.deepEqual(issues.map((i) => i.targetId), ['s3', 's3b']);
  assert.equal(issues[0].severity, 'error');
});

test('weekCountLow is informational under 14 weeks', () => {
  const input = basePlan();
  input.sections = input.sections.filter((s) => s.week <= 10);
  const [issue] = byKind(validateRpsPlan(input), 'weekCountLow');
  assert.equal(issue.severity, 'info');
  assert.deepEqual(issue.params, { count: 10, expected: 14 });
});

test('missingMidterm and missingFinal fire when no UTS or UAS week is marked', () => {
  const input = basePlan();
  input.sections = input.sections.map((s) => (s.specialWeek ? { ...s, specialWeek: 'khusus' as const } : s));
  const kinds = kindsOf(validateRpsPlan(input));
  assert.ok(kinds.includes('missingMidterm'));
  assert.ok(kinds.includes('missingFinal'));
  assert.equal(byKind(validateRpsPlan(input), 'missingFinal')[0].severity, 'info');
});

test('orphanCpmk flags a CPMK referenced by no section, even with a stale linkedSectionIds', () => {
  const input = basePlan();
  input.cpmkOutcomes = [...input.cpmkOutcomes, { code: 'CPMK2', cplCode: 'CPL1', description: 'Kemampuan 2', linkedSectionIds: ['ghost'] }];
  const [issue] = byKind(validateRpsPlan(input), 'orphanCpmk');
  assert.equal(issue.targetId, 'CPMK2');
  assert.equal(issue.severity, 'warning');
  assert.equal(issue.tab, 'plan');
});

test('orphanSubCpmk flags a sub-CPMK no section links', () => {
  const input = basePlan();
  input.subCpmkOutcomes = [...input.subCpmkOutcomes, { code: 'SUB2', cpmkCode: 'CPMK1', description: 'Sub 2' }];
  const [issue] = byKind(validateRpsPlan(input), 'orphanSubCpmk');
  assert.equal(issue.targetId, 'SUB2');
  assert.equal(issue.severity, 'warning');
});

test('unassessedCpmk is informational when every linked section lacks assessment', () => {
  const input = basePlan();
  input.sections = input.sections.map((s) => ({ ...s, assessmentNote: '', assessmentCodes: [] }));
  const [issue] = byKind(validateRpsPlan(input), 'unassessedCpmk');
  assert.equal(issue.severity, 'info');
  assert.equal(issue.tab, 'assessment');
  assert.equal(issue.targetId, 'CPMK1');
});

test('unknownCode is an error for section links to codes missing from the plan', () => {
  const input = basePlan();
  input.sections = input.sections.map((s) =>
    s.week === 2 ? { ...s, cpmkCodes: ['CPMK9'], subCpmkCodes: ['SUB9'], assessmentCodes: ['NOPE'] } : s,
  );
  const issues = byKind(validateRpsPlan(input), 'unknownCode');
  assert.deepEqual(
    issues.map((i) => i.params),
    [
      { code: 'CPMK9', where: 'cpmk' },
      { code: 'SUB9', where: 'subCpmk' },
      { code: 'NOPE', where: 'assessment' },
    ],
  );
  assert.ok(issues.every((i) => i.severity === 'error' && i.targetId === 's2'));
});

test('issues are ordered by severity, then tab', () => {
  const input = basePlan();
  input.assessmentComponents[2].weight = 40;
  input.sections = input.sections.map((s) => (s.week === 2 ? { ...s, cpmkCodes: ['CPMK9'], details: {} } : s));
  const issues = validateRpsPlan(input);
  const rank = { error: 0, warning: 1, info: 2 } as const;
  const severities = issues.map((i) => rank[i.severity]);
  assert.deepEqual(severities, [...severities].sort((a, b) => a - b));
  assert.equal(issues[0].severity, 'error');
});

test('validateRpsPlan never throws on empty or malformed input', () => {
  assert.deepEqual(
    validateRpsPlan({
      cplOutcomes: [],
      cpmkOutcomes: [],
      subCpmkOutcomes: [],
      sections: [],
      assessmentComponents: [],
      courseDetails: {},
    }),
    [],
  );
  const garbage = {
    sections: [null, 'x', { id: 'a' }, { id: 'b', week: 2, cpmkCodes: null }],
    cpmkOutcomes: [{ code: 'C', linkedSectionIds: undefined }],
    assessmentComponents: [{ code: 'A', weight: Number.NaN }],
    courseDetails: { workload: { total: Number.NaN } },
  } as unknown as RpsPlanInput;
  assert.ok(Array.isArray(validateRpsPlan(garbage)));
  assert.ok(Array.isArray(validateRpsPlan({} as RpsPlanInput)));
  assert.ok(Array.isArray(validateRpsPlan(null as unknown as RpsPlanInput)));
  assert.ok(Array.isArray(computePlanCoverage({} as RpsPlanInput).cpmk));
});

test('weekHasLink reads each link kind', () => {
  const s = section('s1', 1, { cpmkCodes: ['CPMK1'], subCpmkCodes: ['SUB1'], assessmentCodes: ['UTS'] });
  assert.equal(weekHasLink(s, 'cpmk', 'CPMK1'), true);
  assert.equal(weekHasLink(s, 'subCpmk', 'SUB1'), true);
  assert.equal(weekHasLink(s, 'assessment', 'UTS'), true);
  assert.equal(weekHasLink(s, 'assessment', 'TUG'), false);
  assert.equal(weekHasLink(section('s2', 2, { subCpmkCodes: undefined }), 'subCpmk', 'SUB1'), false);
});

test('toggleSectionLink adds and removes a link without mutating the input', () => {
  const sections = [section('s1', 1, { cpmkCodes: [], subCpmkCodes: [] }), section('s2', 2)];
  const snapshot = structuredClone(sections);
  const next = toggleSectionLink(sections, [], 's1', 'cpmk', 'CPMK1');
  assert.deepEqual(sections, snapshot);
  assert.deepEqual(next[0].cpmkCodes, ['CPMK1']);
  assert.equal(next[1], sections[1]);
  const back = toggleSectionLink(next, [], 's1', 'cpmk', 'CPMK1');
  assert.deepEqual(back[0].cpmkCodes, []);
});

test('toggling a sub-CPMK on also links its parent CPMK', () => {
  const subs: SubCPMKOutcome[] = [{ code: 'SUB7', cpmkCode: 'CPMK3', description: 'Sub 7' }];
  const sections = [section('s1', 1, { cpmkCodes: [], subCpmkCodes: [] })];
  const next = toggleSectionLink(sections, subs, 's1', 'subCpmk', 'SUB7');
  assert.deepEqual(next[0].subCpmkCodes, ['SUB7']);
  assert.deepEqual(next[0].cpmkCodes, ['CPMK3']);
});

test('removing a CPMK link keeps its sub-CPMK links', () => {
  const sections = [section('s1', 1, { cpmkCodes: ['CPMK1'], subCpmkCodes: ['SUB1'] })];
  const next = toggleSectionLink(sections, [], 's1', 'cpmk', 'CPMK1');
  assert.deepEqual(next[0].cpmkCodes, []);
  assert.deepEqual(next[0].subCpmkCodes, ['SUB1']);
});

test('toggleSectionLink returns the input unchanged for an unknown section', () => {
  const sections = [section('s1', 1)];
  assert.equal(toggleSectionLink(sections, [], 'nope', 'cpmk', 'CPMK1'), sections);
});

test('toggleSectionLink works on assessment codes', () => {
  const sections = [section('s1', 1, { assessmentCodes: undefined })];
  const next = toggleSectionLink(sections, [], 's1', 'assessment', 'UTS');
  assert.deepEqual(next[0].assessmentCodes, ['UTS']);
  assert.equal(sections[0].assessmentCodes, undefined);
});

test('syncLinkedSectionIds recomputes linked section ids sorted by week', () => {
  const cpmks: CPMKOutcome[] = [{ code: 'CPMK1', cplCode: 'CPL1', description: 'd', linkedSectionIds: [] }];
  const sections = [section('late', 5), section('early', 2), section('none', 3, { cpmkCodes: [] })];
  const synced = syncLinkedSectionIds(cpmks, sections);
  assert.deepEqual(synced[0].linkedSectionIds, ['early', 'late']);
  assert.deepEqual(cpmks[0].linkedSectionIds, []);
  assert.notEqual(synced[0], cpmks[0]);
});

test('computePlanCoverage reports full coverage for a complete plan', () => {
  const coverage = computePlanCoverage(basePlan());
  assert.equal(coverage.cpmk[0].code, 'CPMK1');
  assert.equal(coverage.cpmk[0].cplCode, 'CPL1');
  assert.equal(coverage.cpmk[0].weeks.length, 16);
  assert.equal(coverage.cpmk[0].assessed, true);
  assert.equal(coverage.cpmk[0].subCount, 1);
  assert.equal(coverage.subCpmk[0].weeks.length, 16);
  assert.equal(coverage.subCpmk[0].assessed, true);
  assert.deepEqual(coverage.cpl, [{ code: 'CPL1', cpmkCodes: ['CPMK1'], assessed: true }]);
  assert.deepEqual(coverage.unlinkedWeeks, []);
  assert.deepEqual(coverage.summary, {
    cpmkTotal: 1,
    cpmkAssessed: 1,
    subTotal: 1,
    subAssessed: 1,
    weeksLinked: 14,
    weeksTotal: 14,
  });
});

test('computePlanCoverage counts unlinked weeks and unassessed outcomes', () => {
  const input = basePlan();
  input.sections = input.sections.map((s) =>
    s.week === 3 ? { ...s, cpmkCodes: [] } : { ...s, assessmentNote: '' },
  );
  const coverage = computePlanCoverage(input);
  assert.deepEqual(coverage.unlinkedWeeks, [3]);
  assert.equal(coverage.summary.weeksLinked, 13);
  assert.equal(coverage.summary.weeksTotal, 14);
  assert.equal(coverage.cpmk[0].assessed, true);
  assert.equal(coverage.summary.cpmkAssessed, 1);
  input.sections = input.sections.map((s) => ({ ...s, assessmentNote: '' }));
  const unassessed = computePlanCoverage(input);
  assert.equal(unassessed.cpmk[0].assessed, false);
  assert.equal(unassessed.summary.cpmkAssessed, 0);
  assert.equal(unassessed.subCpmk[0].assessed, false);
  assert.equal(unassessed.cpl[0].assessed, false);
});

test('computePlanCoverage counts sub-CPMK weeks and their assessment', () => {
  const input = basePlan();
  input.sections = input.sections.map((s) => (s.week <= 4 ? { ...s, subCpmkCodes: ['SUB1'] } : { ...s, subCpmkCodes: [] }));
  const coverage = computePlanCoverage(input);
  assert.deepEqual(coverage.subCpmk[0].weeks, [1, 2, 3, 4]);
  assert.equal(coverage.summary.subTotal, 1);
  assert.equal(coverage.summary.subAssessed, 1);
});

test('weightTotals excludes bonus, treats null as zero and rounds to two decimals', () => {
  const components: AssessmentComponent[] = [
    { code: 'A', title: 'A', weight: 33.335, kind: 'component' },
    { code: 'B', title: 'B', weight: 33.335, kind: 'component' },
    { code: 'C', title: 'C', weight: null, kind: 'component' },
    { code: 'D', title: 'Bonus', weight: 10, kind: 'component', componentType: 'bonus' },
  ];
  assert.deepEqual(weightTotals(components), { total: 66.67, remaining: 33.33 });
  assert.deepEqual(weightTotals([]), { total: 0, remaining: 100 });
});
