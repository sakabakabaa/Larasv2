import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildKomponenModel,
  buildOrderedGridColumns,
  buildSyncedAssessmentComponents,
  computeAutoFillWeights,
  computeContributionPoints,
  flattenOrderedColumnIds,
  formatContributionTag,
  reorderMainItems,
  reorderSubItemsInGroup,
  validateMainWeightChange,
} from '../penilaianComponents.ts';
import type { Course } from '../../types/lms.ts';
import type { CourseGradebookLedger, ResolvedGradebookColumn } from '../gradebook.ts';

function makeCol(overrides: Partial<ResolvedGradebookColumn> & { id: string; title: string }): ResolvedGradebookColumn {
  return {
    persistedId: overrides.id,
    courseId: 'c1',
    sourceType: 'manual',
    sourceId: null,
    componentCode: null,
    kind: 'manual',
    weight: null,
    maxPoints: 100,
    bonusMax: 0,
    attendanceCredit: 0,
    sortOrder: 10,
    published: false,
    locked: false,
    includeInTotal: true,
    dueDate: null,
    sectionId: null,
    activeSectionIds: null,
    unreleasedCount: 0,
    ...overrides,
  };
}

test('buildKomponenModel groups multi-column RPS components and separates bonus items', () => {
  const course: Pick<Course, 'assessmentComponents'> = {
    assessmentComponents: [
      { code: 'HADIR', title: 'Kehadiran', weight: 10, kind: 'component' },
      { code: 'TUGAS', title: 'Tugas', weight: 25, kind: 'task' },
      { code: 'WORT', title: 'Lernwortschatz', weight: 5, kind: 'component' },
      { code: 'UTS', title: 'UTS', weight: 25, kind: 'component' },
      { code: 'UAS', title: 'UAS', weight: 35, kind: 'component' },
    ],
  };

  const columns: ResolvedGradebookColumn[] = [
    makeCol({ id: 'c-hadir', title: 'Kehadiran', sourceType: 'attendance', kind: 'attendance', componentCode: 'HADIR', weight: 10, sortOrder: 10 }),
    makeCol({ id: 'c-tp1', title: 'TP1', sourceType: 'assignment', kind: 'assignment', componentCode: 'TUGAS', sortOrder: 20 }),
    makeCol({ id: 'c-tp2', title: 'TP2', sourceType: 'assignment', kind: 'assignment', componentCode: 'TUGAS', sortOrder: 30 }),
    makeCol({ id: 'c-wort', title: 'Lernwortschatz', kind: 'manual', componentCode: 'WORT', weight: 5, maxPoints: 12, sortOrder: 40 }),
    makeCol({ id: 'c-uts', title: 'UTS', kind: 'exam', componentCode: 'UTS', weight: 25, sortOrder: 50 }),
    makeCol({ id: 'c-uas', title: 'UAS', kind: 'exam', componentCode: 'UAS', weight: 35, sortOrder: 60 }),
    makeCol({ id: 'c-bonus', title: 'Keaktivan', kind: 'bonus', weight: 0, maxPoints: 5, bonusMax: 5, sortOrder: 70 }),
  ];

  const ledger: Pick<CourseGradebookLedger, 'columns' | 'rows'> = {
    columns,
    rows: [],
  };

  const model = buildKomponenModel(course, ledger);
  assert.equal(model.mainItems.length, 5);
  assert.equal(model.bonusItems.length, 1);
  assert.equal(model.totalMainWeightPct, 100);
  assert.equal(model.remainingWeightPct, 0);
  assert.equal(model.isBalanced, true);
  assert.equal(model.totalBonusMax, 5);

  const tugas = model.mainItems.find((i) => i.componentCode === 'TUGAS');
  assert.ok(tugas);
  assert.equal(tugas.isGroup, true);
  assert.equal(tugas.columns.length, 2);
  assert.deepEqual(
    tugas.columns.map((c) => c.id),
    ['c-tp1', 'c-tp2']
  );
});

test('validateMainWeightChange strictly enforces hard 100% cap', () => {
  const okRes = validateMainWeightChange(75, 25);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.clampedWeight, 25);
  assert.equal(okRes.remainingAfter, 0);

  const overRes = validateMainWeightChange(85, 20);
  assert.equal(overRes.ok, false);
  assert.equal(overRes.maxAllowed, 15);
  assert.equal(overRes.clampedWeight, 15);
  assert.equal(overRes.exceededBy, 5);
});

test('computeAutoFillWeights fills unweighted items first and sums to 100', () => {
  const filled = computeAutoFillWeights([
    { key: 'a', weight: 40 },
    { key: 'b', weight: 0 },
    { key: 'c', weight: 0 },
  ]);
  assert.deepEqual(filled, [
    { key: 'a', weight: 40 },
    { key: 'b', weight: 30 },
    { key: 'c', weight: 30 },
  ]);

  const distributed = computeAutoFillWeights([
    { key: 'a', weight: 20 },
    { key: 'b', weight: 30 },
    { key: 'c', weight: 35 },
  ]);
  const sum = distributed.reduce((s, x) => s + x.weight, 0);
  assert.equal(sum, 100);
});

test('computeContributionPoints and formatContributionTag calculate non-100 max score contributions', () => {
  assert.equal(computeContributionPoints(12, 12, 5), 5);
  assert.equal(computeContributionPoints(6, 12, 5), 2.5);
  assert.equal(formatContributionTag(12, 5), '12/12 = +5,0');
  assert.equal(formatContributionTag(100, 25), null);
});

test('reorderMainItems, reorderSubItemsInGroup, and buildOrderedGridColumns preserve exact order', () => {
  const course: Pick<Course, 'assessmentComponents'> = {
    assessmentComponents: [
      { code: 'HADIR', title: 'Kehadiran', weight: 10, kind: 'component' },
      { code: 'TUGAS', title: 'Tugas', weight: 25, kind: 'task' },
      { code: 'UTS', title: 'UTS', weight: 65, kind: 'component' },
    ],
  };
  const cols = [
    makeCol({ id: 'c1', title: 'Kehadiran', componentCode: 'HADIR', sortOrder: 10 }),
    makeCol({ id: 'tp1', title: 'TP1', componentCode: 'TUGAS', sortOrder: 20 }),
    makeCol({ id: 'tp2', title: 'TP2', componentCode: 'TUGAS', sortOrder: 30 }),
    makeCol({ id: 'uts', title: 'UTS', componentCode: 'UTS', sortOrder: 40 }),
  ];

  const model = buildKomponenModel(course, { columns: cols, rows: [] });
  const movedMain = reorderMainItems(model.mainItems, 'comp:UTS', 'comp:HADIR');
  assert.deepEqual(
    movedMain.map((m) => m.componentCode),
    ['UTS', 'HADIR', 'TUGAS']
  );

  const movedSub = reorderSubItemsInGroup(movedMain, 'comp:TUGAS', 'tp2', 'tp1');
  const flatIds = flattenOrderedColumnIds(movedSub, []);
  assert.deepEqual(flatIds, ['uts', 'c1', 'tp2', 'tp1']);

  const reorderedCols = flatIds.map((id, idx) => ({
    ...cols.find((c) => c.id === id)!,
    sortOrder: (idx + 1) * 10,
  }));
  const { bands, displayColumns } = buildOrderedGridColumns(
    reorderedCols,
    new Set(),
    course.assessmentComponents ?? []
  );
  assert.deepEqual(
    bands.map((b) => b.title),
    ['UTS', 'Kehadiran', 'Tugas']
  );
  assert.deepEqual(
    displayColumns.map((dc) => dc.id),
    ['uts', 'c1', 'tp2', 'tp1']
  );
});

test('buildSyncedAssessmentComponents keeps order, weights, and preserves existing metadata', () => {
  const existing = [
    {
      code: 'TUGAS',
      title: 'Tugas Lama',
      weight: 30,
      subCpmkCodes: ['CPMK-2'],
      kind: 'task' as const,
    },
  ];
  const { assessmentComponents, codeByIndex } = buildSyncedAssessmentComponents(
    [
      { title: 'Tugas', componentCode: 'TUGAS', weight: 25, kind: 'assignment', source: 'assignment' },
      { title: 'Lernwortschatz', componentCode: null, weight: 5, kind: 'manual', source: 'manual' },
    ],
    existing
  );
  assert.equal(assessmentComponents.length, 2);
  assert.equal(assessmentComponents[0].code, 'TUGAS');
  assert.equal(assessmentComponents[0].weight, 25);
  assert.deepEqual(assessmentComponents[0].subCpmkCodes, ['CPMK-2']);
  assert.equal(assessmentComponents[1].title, 'Lernwortschatz');
  assert.equal(assessmentComponents[1].weight, 5);
  assert.equal(codeByIndex[1], assessmentComponents[1].code);
});
