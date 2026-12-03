import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyKomponenModalEdit,
  buildKomponenModel,
  buildKomponenSyncPayload,
  buildOrderedGridColumns,
  buildSyncedAssessmentComponents,
  computeAutoFillWeights,
  computeContributionPoints,
  flattenOrderedColumnIds,
  formatContributionTag,
  getLinkableAssignments,
  removeColumnFromKomponenModel,
  reorderMainItems,
  reorderSubItemsInGroup,
  resolveComponentModalMode,
  validateMainWeightChange,
} from '../penilaianComponents.ts';
import { buildCourseGradebook, type CourseGradebookLedger, type ResolvedGradebookColumn } from '../gradebook.ts';
import type { Course, GradebookColumn, GradebookEntry, StudentProfile } from '../../types/lms.ts';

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

// ==========================================
// REGRESSION TESTS FOR COMMIT a8eacc7 FIXES
// ==========================================

test('Issue 1: zero-weight grouped component stays grouped in gradebook ledger, Komponen model, and spreadsheet bands', () => {
  const course = {
    id: 'c1',
    code: 'TIF-101',
    title: 'Zero Weight Group',
    semester: 'Test',
    sections: [],
    assessmentComponents: [
      { code: 'TUGAS', title: 'Tugas', weight: 0, kind: 'task' as const },
      { code: 'UTS', title: 'UTS', weight: 50, kind: 'component' as const },
      { code: 'UAS', title: 'UAS', weight: 50, kind: 'component' as const },
    ],
  } as unknown as Course;

  const student = {
    id: 's1',
    name: 'Ani',
    nim: '2026001',
    email: 'ani@example.test',
    major: 'IF',
    year: '1',
    initials: 'AN',
    language: 'en',
    practiceSessionsCount: 0,
    feedbackUptakeRate: 0,
    sectionId: null,
    sectionName: null,
  } as unknown as StudentProfile;

  const gradebookColumns: GradebookColumn[] = [
    {
      id: 'tp1',
      courseId: 'c1',
      sourceType: 'manual',
      sourceId: null,
      title: 'TP1',
      componentCode: 'TUGAS',
      kind: 'manual',
      weight: null,
      maxPoints: 100,
      bonusMax: 0,
      attendanceCredit: 0,
      sortOrder: 10,
      published: true,
      locked: false,
      includeInTotal: true,
      dueDate: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'tp2',
      courseId: 'c1',
      sourceType: 'manual',
      sourceId: null,
      title: 'TP2',
      componentCode: 'TUGAS',
      kind: 'manual',
      weight: null,
      maxPoints: 100,
      bonusMax: 0,
      attendanceCredit: 0,
      sortOrder: 20,
      published: true,
      locked: false,
      includeInTotal: true,
      dueDate: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'uts',
      courseId: 'c1',
      sourceType: 'manual',
      sourceId: null,
      title: 'UTS',
      componentCode: 'UTS',
      kind: 'exam',
      weight: 50,
      maxPoints: 100,
      bonusMax: 0,
      attendanceCredit: 0,
      sortOrder: 30,
      published: true,
      locked: false,
      includeInTotal: true,
      dueDate: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'uas',
      courseId: 'c1',
      sourceType: 'manual',
      sourceId: null,
      title: 'UAS',
      componentCode: 'UAS',
      kind: 'exam',
      weight: 50,
      maxPoints: 100,
      bonusMax: 0,
      attendanceCredit: 0,
      sortOrder: 40,
      published: true,
      locked: false,
      includeInTotal: true,
      dueDate: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ];

  const entries: GradebookEntry[] = [
    { id: 'e1', courseId: 'c1', columnId: 'tp1', studentId: 's1', score: 100, status: 'normal', note: null, updatedById: null, updatedByName: null, updatedAt: '2026-01-01T00:00:00Z' },
    { id: 'e2', courseId: 'c1', columnId: 'tp2', studentId: 's1', score: 100, status: 'normal', note: null, updatedById: null, updatedByName: null, updatedAt: '2026-01-01T00:00:00Z' },
    { id: 'e3', courseId: 'c1', columnId: 'uts', studentId: 's1', score: 80, status: 'normal', note: null, updatedById: null, updatedByName: null, updatedAt: '2026-01-01T00:00:00Z' },
    { id: 'e4', courseId: 'c1', columnId: 'uas', studentId: 's1', score: 90, status: 'normal', note: null, updatedById: null, updatedByName: null, updatedAt: '2026-01-01T00:00:00Z' },
  ];

  const ledger = buildCourseGradebook({
    course,
    students: [student],
    assignments: [],
    submissions: [],
    attendance: [],
    liveSessions: [],
    persistedColumns: gradebookColumns,
    persistedEntries: entries,
    viewerRole: 'dosen',
  });

  // Columns stay bound to TUGAS and group does not shatter into unmappedCols
  assert.equal(ledger.calculationMode, 'rps_weighted');
  assert.equal(ledger.columns.find((c) => c.id === 'tp1')?.componentCode, 'TUGAS');
  assert.equal(ledger.columns.find((c) => c.id === 'tp2')?.componentCode, 'TUGAS');
  const tugasGroup = ledger.groups.find((g) => g.code === 'TUGAS');
  assert.ok(tugasGroup, '0% TUGAS must stay in ledger.groups');
  assert.equal(tugasGroup.isUnmapped, false);
  assert.deepEqual(
    tugasGroup.columns.map((c) => c.id),
    ['tp1', 'tp2']
  );
  assert.equal(tugasGroup.weight, 0);

  // Zero-weight group contributes 0 to weightedSum / coveredWeightPct
  const row = ledger.rows[0];
  assert.equal(row.finalPercentage, 85);
  assert.equal(row.coveredWeightPct, 100);
  assert.equal(row.componentSubtotals['TUGAS']?.weight, 0);
  assert.equal(row.componentSubtotals['TUGAS']?.percentage, 100);

  // Komponen model & Spreadsheet bands keep Tugas (0%) intact as a single group
  const model = buildKomponenModel(course, ledger);
  const tugasMain = model.mainItems.find((m) => m.componentCode === 'TUGAS');
  assert.ok(tugasMain);
  assert.equal(tugasMain.isGroup, true);
  assert.equal(tugasMain.weight, 0);
  assert.deepEqual(
    tugasMain.columns.map((c) => c.id),
    ['tp1', 'tp2']
  );

  const { bands } = buildOrderedGridColumns(ledger.columns, new Set(), course.assessmentComponents ?? []);
  const tugasBand = bands.find((b) => b.bandKey === 'comp:TUGAS');
  assert.ok(tugasBand);
  assert.equal(tugasBand.isCollapsible, true);
  assert.equal(tugasBand.weight, 0);
  assert.equal(tugasBand.totalColumnsInGroup, 2);

  // Even when ALL components are set to 0%, group binding stays intact
  const allZeroCourse = {
    ...course,
    assessmentComponents: [
      { code: 'TUGAS', title: 'Tugas', weight: 0, kind: 'task' as const },
      { code: 'UTS', title: 'UTS', weight: 0, kind: 'component' as const },
      { code: 'UAS', title: 'UAS', weight: 0, kind: 'component' as const },
    ],
  } as unknown as Course;
  const allZeroLedger = buildCourseGradebook({
    course: allZeroCourse,
    students: [student],
    assignments: [],
    submissions: [],
    attendance: [],
    liveSessions: [],
    persistedColumns: gradebookColumns,
    persistedEntries: entries,
    viewerRole: 'dosen',
  });
  assert.notEqual(allZeroLedger.calculationMode, 'rps_weighted');
  assert.equal(allZeroLedger.columns.find((c) => c.id === 'tp1')?.componentCode, 'TUGAS');
  assert.equal(buildKomponenModel(allZeroCourse, allZeroLedger).mainItems.find((m) => m.componentCode === 'TUGAS')?.isGroup, true);
});

test('Issue 2 & 4: resolveComponentModalMode, Main <-> Bonus conversion, and sub-item edits', () => {
  const course: Pick<Course, 'assessmentComponents'> = {
    assessmentComponents: [
      { code: 'KUIS', title: 'Kuis', weight: 20, kind: 'component' },
      { code: 'TUGAS', title: 'Tugas', weight: 30, kind: 'task' },
      { code: 'UTS', title: 'UTS', weight: 50, kind: 'component' },
    ],
  };
  const cols: ResolvedGradebookColumn[] = [
    makeCol({ id: 'c-kuis', title: 'Kuis', kind: 'manual', sourceType: 'manual', componentCode: 'KUIS', weight: 20, maxPoints: 100, sortOrder: 10 }),
    makeCol({ id: 'c-tp1', title: 'TP1', kind: 'assignment', sourceType: 'assignment', sourceId: 'a1', componentCode: 'TUGAS', maxPoints: 100, sortOrder: 20 }),
    makeCol({ id: 'c-tp2', title: 'TP2', kind: 'assignment', sourceType: 'assignment', sourceId: 'a2', componentCode: 'TUGAS', maxPoints: 100, sortOrder: 30 }),
    makeCol({ id: 'c-uts', title: 'UTS', kind: 'manual', sourceType: 'manual', componentCode: 'UTS', weight: 50, maxPoints: 100, sortOrder: 40 }),
    makeCol({ id: 'c-bonus', title: 'Keaktivan', kind: 'bonus', sourceType: 'manual', weight: 0, maxPoints: 5, bonusMax: 5, sortOrder: 50 }),
    makeCol({ id: 'c-hadir', title: 'Kehadiran', kind: 'attendance', sourceType: 'attendance', weight: 0, maxPoints: 100, sortOrder: 60 }),
  ];

  const model = buildKomponenModel(course, { columns: cols, rows: [] });
  const kuisMain = model.mainItems.find((m) => m.title === 'Kuis')!;
  const tugasMain = model.mainItems.find((m) => m.componentCode === 'TUGAS')!;
  const utsMain = model.mainItems.find((m) => m.componentCode === 'UTS')!;
  const hadirMain = model.mainItems.find((m) => m.source === 'attendance')!;
  const bonusItem = model.bonusItems[0]!;
  const tp1Col = tugasMain.columns[0]!;

  // Category switch guard checks
  assert.equal(resolveComponentModalMode({}).canSwitchCategory, true);
  assert.equal(resolveComponentModalMode({ editingMainItem: kuisMain }).canSwitchCategory, true);
  assert.equal(resolveComponentModalMode({ editingBonusItem: bonusItem }).canSwitchCategory, true);
  assert.equal(resolveComponentModalMode({ editingMainItem: tugasMain }).canSwitchCategory, false);
  assert.equal(resolveComponentModalMode({ editingMainItem: hadirMain }).canSwitchCategory, false);

  // Issue 4: Editing a sub-item sets isEditingSubItem=true, hides category toggle, and preserves parent group weight/title
  const subMode = resolveComponentModalMode({ editingColumn: tp1Col });
  assert.equal(subMode.isEditing, true);
  assert.equal(subMode.isEditingGroup, false);
  assert.equal(subMode.isEditingSubItem, true);
  assert.equal(subMode.canSwitchCategory, false);

  const afterSubEdit = applyKomponenModalEdit(model.mainItems, model.bonusItems, {
    category: 'main',
    title: 'TP1 Revisi',
    maxPoints: 50,
    weight: 0,
    bonusMax: 0,
    editingColumn: tp1Col,
  });
  const updatedTugas = afterSubEdit.mainItems.find((m) => m.componentCode === 'TUGAS')!;
  assert.equal(updatedTugas.title, 'Tugas');
  assert.equal(updatedTugas.weight, 30);
  assert.equal(updatedTugas.columns[0].title, 'TP1 Revisi');
  assert.equal(updatedTugas.columns[0].maxPoints, 50);

  // Issue 2a: Main -> Bonus moves column into bonusItems and removes from assessmentComponents
  const mainToBonus = applyKomponenModalEdit(model.mainItems, model.bonusItems, {
    category: 'bonus',
    title: 'Kuis Bonus',
    maxPoints: 8,
    weight: 0,
    bonusMax: 8,
    editingMainItem: kuisMain,
  });
  assert.equal(mainToBonus.mainItems.some((m) => m.key === kuisMain.key), false);
  const movedBonus = mainToBonus.bonusItems.find((b) => b.column.id === 'c-kuis');
  assert.ok(movedBonus);
  assert.equal(movedBonus.maxBonus, 8);
  const mainToBonusSync = buildKomponenSyncPayload(
    mainToBonus.mainItems,
    mainToBonus.bonusItems,
    course.assessmentComponents ?? []
  );
  assert.equal(mainToBonusSync.assessmentComponents.some((c) => c.code === 'KUIS'), false);
  const syncedKuisBonusCol = mainToBonusSync.columns.find((c) => c.persistedId === 'c-kuis');
  assert.ok(syncedKuisBonusCol);
  assert.equal(syncedKuisBonusCol.kind, 'bonus');
  assert.equal(syncedKuisBonusCol.componentCode, null);
  assert.equal(syncedKuisBonusCol.weight, 0);
  assert.equal(syncedKuisBonusCol.bonusMax, 8);

  // Issue 2b: Bonus -> Main moves column into mainItems with kind='manual', bonusMax=0, and donor deduction
  const bonusToMain = applyKomponenModalEdit(model.mainItems, model.bonusItems, {
    category: 'main',
    title: 'Keaktivan Utama',
    maxPoints: 100,
    weight: 10,
    bonusMax: 0,
    reduceOtherKey: utsMain.key,
    reduceOtherBy: 10,
    editingBonusItem: bonusItem,
  });
  assert.equal(bonusToMain.bonusItems.some((b) => b.key === bonusItem.key), false);
  const movedMain = bonusToMain.mainItems.find((m) => m.columns.some((c) => c.id === 'c-bonus'));
  assert.ok(movedMain);
  assert.equal(movedMain.weight, 10);
  assert.equal(bonusToMain.mainItems.find((m) => m.key === utsMain.key)?.weight, 40);

  const bonusToMainSync = buildKomponenSyncPayload(
    bonusToMain.mainItems,
    bonusToMain.bonusItems,
    course.assessmentComponents ?? []
  );
  const syncedMainCol = bonusToMainSync.columns.find((c) => c.persistedId === 'c-bonus');
  assert.ok(syncedMainCol);
  assert.equal(syncedMainCol.kind, 'manual');
  assert.equal(syncedMainCol.bonusMax, 0);
  assert.equal(syncedMainCol.weight, 10);
  assert.ok(syncedMainCol.componentCode);
  assert.ok(
    bonusToMainSync.assessmentComponents.some((c) => c.title === 'Keaktivan Utama' && c.weight === 10)
  );
});

test('Issue 3: un-columned RPS components stay visible, survive edits/deletes, and can be deleted cleanly', () => {
  const course: Pick<Course, 'assessmentComponents'> = {
    assessmentComponents: [
      { code: 'HADIR', title: 'Kehadiran', weight: 10, kind: 'component' },
      { code: 'TUGAS', title: 'Tugas', weight: 30, kind: 'task' },
      { code: 'UTS', title: 'UTS', weight: 25, kind: 'component' },
      { code: 'UAS', title: 'UAS', weight: 35, kind: 'component' },
    ],
  };

  // Only HADIR and TUGAS (TP1, TP2) have gradebook columns; UTS and UAS do NOT yet
  const cols: ResolvedGradebookColumn[] = [
    makeCol({ id: 'c-hadir', title: 'Kehadiran', sourceType: 'attendance', kind: 'attendance', componentCode: 'HADIR', weight: 10, sortOrder: 10 }),
    makeCol({ id: 'c-tp1', title: 'TP1', sourceType: 'assignment', kind: 'assignment', sourceId: 'a1', componentCode: 'TUGAS', maxPoints: 80, sortOrder: 20 }),
    makeCol({ id: 'c-tp2', title: 'TP2', sourceType: 'assignment', kind: 'assignment', sourceId: 'a2', componentCode: 'TUGAS', maxPoints: 50, sortOrder: 30 }),
  ];

  const model = buildKomponenModel(course, { columns: cols, rows: [] });
  assert.deepEqual(
    model.mainItems.map((m) => m.componentCode),
    ['HADIR', 'TUGAS', 'UTS', 'UAS']
  );
  assert.equal(model.totalMainWeightPct, 100);
  assert.equal(model.isBalanced, true);

  const utsItem = model.mainItems.find((m) => m.componentCode === 'UTS')!;
  assert.equal(utsItem.columns.length, 0);
  assert.equal(utsItem.subItems.length, 0);
  assert.equal(utsItem.weight, 25);
  assert.equal(resolveComponentModalMode({ editingMainItem: utsItem }).canSwitchCategory, false);

  // Reordering or editing HADIR preserves UTS & UAS in synced assessmentComponents
  const reordered = reorderMainItems(model.mainItems, 'comp:TUGAS', 'comp:HADIR');
  const syncAfterReorder = buildKomponenSyncPayload(
    reordered,
    model.bonusItems,
    course.assessmentComponents ?? []
  );
  assert.deepEqual(
    syncAfterReorder.assessmentComponents.map((c) => [c.code, c.weight]),
    [
      ['TUGAS', 30],
      ['HADIR', 10],
      ['UTS', 25],
      ['UAS', 35],
    ]
  );

  // Deleting TP1 shrinks TUGAS to TP2 (preserving TP2's title and maxPoints=50) AND keeps un-columned UTS/UAS intact!
  const afterDeleteTp1 = removeColumnFromKomponenModel(model.mainItems, model.bonusItems, 'c-tp1');
  const shrunkTugas = afterDeleteTp1.mainItems.find((m) => m.componentCode === 'TUGAS')!;
  assert.equal(shrunkTugas.isGroup, false);
  assert.equal(shrunkTugas.title, 'TP2');
  assert.equal(shrunkTugas.maxPoints, 50);
  assert.deepEqual(
    afterDeleteTp1.mainItems.map((m) => m.componentCode),
    ['HADIR', 'TUGAS', 'UTS', 'UAS']
  );

  // Deleting an un-columned RPS item directly removes it from assessmentComponents without deleting other items
  const withoutUts = model.mainItems.filter((m) => m.key !== 'comp:UTS');
  const syncWithoutUts = buildKomponenSyncPayload(
    withoutUts,
    model.bonusItems,
    course.assessmentComponents ?? []
  );
  assert.deepEqual(
    syncWithoutUts.assessmentComponents.map((c) => c.code),
    ['HADIR', 'TUGAS', 'UAS']
  );

  // Editing an un-columned RPS item with custom maxPoints !== 100 materializes a manual column
  const editedUts = applyKomponenModalEdit(model.mainItems, model.bonusItems, {
    category: 'main',
    title: 'UTS Praktik',
    maxPoints: 60,
    weight: 25,
    bonusMax: 0,
    editingMainItem: utsItem,
  });
  const syncEditedUts = buildKomponenSyncPayload(
    editedUts.mainItems,
    editedUts.bonusItems,
    course.assessmentComponents ?? []
  );
  const materializedUts = syncEditedUts.columns.find((c) => c.componentCode === 'UTS');
  assert.ok(materializedUts);
  assert.equal(materializedUts.persistedId, null);
  assert.equal(materializedUts.maxPoints, 60);
  assert.equal(materializedUts.title, 'UTS Praktik');
});

test('Issue 5: getLinkableAssignments includes grouped, excluded, bonus, and uncolumned assignments', () => {
  const assignments = [
    { id: 'asg-standalone', title: 'Essay Standalone' },
    { id: 'asg-grouped-1', title: 'TP1' },
    { id: 'asg-grouped-2', title: 'TP2' },
    { id: 'asg-excluded', title: 'Latihan Tidak Masuk Total' },
    { id: 'asg-bonus', title: 'Tugas Bonus' },
    { id: 'asg-uncolumned', title: 'Tugas Baru Belum Ada Kolom' },
  ];

  const course: Pick<Course, 'assessmentComponents'> = {
    assessmentComponents: [
      { code: 'ESSAY', title: 'Essay', weight: 40, kind: 'task' },
      { code: 'TUGAS', title: 'Tugas', weight: 60, kind: 'task' },
    ],
  };

  const cols: ResolvedGradebookColumn[] = [
    makeCol({ id: 'c1', title: 'Essay', sourceType: 'assignment', sourceId: 'asg-standalone', kind: 'assignment', componentCode: 'ESSAY', weight: 40, sortOrder: 10 }),
    makeCol({ id: 'c2', title: 'TP1', sourceType: 'assignment', sourceId: 'asg-grouped-1', kind: 'assignment', componentCode: 'TUGAS', sortOrder: 20 }),
    makeCol({ id: 'c3', title: 'TP2', sourceType: 'assignment', sourceId: 'asg-grouped-2', kind: 'assignment', componentCode: 'TUGAS', sortOrder: 30 }),
    makeCol({ id: 'c4', title: 'Latihan', sourceType: 'assignment', sourceId: 'asg-excluded', kind: 'assignment', includeInTotal: false, sortOrder: 40 }),
    makeCol({ id: 'c5', title: 'Tugas Bonus', sourceType: 'assignment', sourceId: 'asg-bonus', kind: 'bonus', bonusMax: 5, maxPoints: 5, sortOrder: 50 }),
  ];

  const model = buildKomponenModel(course, { columns: cols, rows: [] });
  const linkable = getLinkableAssignments(assignments, cols, model.mainItems);

  assert.deepEqual(
    linkable.map((a) => a.id),
    ['asg-grouped-1', 'asg-grouped-2', 'asg-excluded', 'asg-bonus', 'asg-uncolumned']
  );
});
