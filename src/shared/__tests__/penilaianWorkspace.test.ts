import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildKindGroupedGridColumns,
  clampPinnedColumnWidth,
  clampPinnedColumnWidthForViewport,
  classifyStudentGradeStatus,
  computeActiveWeightSummary,
  computeColumnWindow,
  computeEffectiveFinalGrade,
  computeGroupSubtotalPct,
  computePenilaianAnalytics,
  computePenilaianKpis,
  computeRowWindow,
  computeStudentPreUasReadiness,
  DEFAULT_PINNED_WIDTHS,
  expandedPrefStorageKey,
  getCoursePublishState,
  isSubmissionCellLinkable,
  isLiveAttemptCellLinkable,
  isUasGradebookColumn,
  KELAS_COL_DEFAULT_WIDTH,
  layoutPrefsStorageKey,
  loadExpandedPref,
  loadLayoutPrefs,
  MIDDLE_MIN_VIEWPORT_WIDTH,
  parseExpandedQueryParam,
  PASS_LINE_PCT,
  PINNED_COLUMN_BOUNDS,
  resolveEffectivePinnedWidths,
  resolveInitialExpandedState,
  RESULT_FINAL_WIDTH,
  RESULT_GRADE_WIDTH,
  RESULT_STATUS_WIDTH,
  saveExpandedPref,
  saveLayoutPrefs,
  type ColumnKindGroupKey,
  type FinalGradeOverrideRecord,
  type PinnedColumnWidths,
} from '../penilaianWorkspace';
import {
  getSidebarSections,
  resolvePathDeepLink,
} from '../navigation';
import { isSameRoute, routeToPath, shouldReplace } from '../navigationHistory';
import type {
  ResolvedGradebookColumn,
  ResolvedStudentRow,
} from '../gradebook';

function makeCol(overrides: Partial<ResolvedGradebookColumn> & { id: string }): ResolvedGradebookColumn {
  return {
    id: overrides.id,
    persistedId: overrides.id,
    courseId: 'crs-1',
    title: overrides.title ?? overrides.id,
    kind: overrides.kind ?? 'manual',
    sourceType: overrides.sourceType ?? 'manual',
    sourceId: overrides.sourceId ?? null,
    componentCode: overrides.componentCode ?? null,
    maxPoints: overrides.maxPoints ?? 100,
    weight: overrides.weight ?? null,
    bonusMax: overrides.bonusMax ?? 0,
    attendanceCredit: overrides.attendanceCredit ?? 0,
    dueDate: null,
    sortOrder: overrides.sortOrder ?? 0,
    published: overrides.published ?? false,
    locked: false,
    includeInTotal: overrides.includeInTotal ?? true,
    sectionId: overrides.sectionId ?? null,
    activeSectionIds: overrides.activeSectionIds ?? null,
    unreleasedCount: 0,
  };
}

function makeRow(
  id: string,
  name: string,
  scores: Record<string, { score: number | null; published?: boolean; status?: 'normal' | 'excused' | 'missing' }>,
  finalPercentage: number | null
): ResolvedStudentRow {
  const cellsByColumnId: ResolvedStudentRow['cellsByColumnId'] = {};
  for (const [colId, val] of Object.entries(scores)) {
    cellsByColumnId[colId] = {
      columnId: colId,
      studentId: id,
      score: val.score,
      sourceScore: val.score,
      maxPoints: 100,
      status: val.status ?? 'normal',
      isOverridden: false,
      needsGrading: false,
      note: null,
      published: val.published ?? false,
      submissionId: null,
      feedbackReadAt: null,
      feedbackActedOn: false,
      hasFeedback: false,
    };
  }
  return {
    student: {
      id,
      name,
      nim: `2400${id}`,
      email: `${id}@example.edu`,
      major: 'CS',
      year: '2024',
      initials: name.slice(0, 2).toUpperCase(),
      practiceSessionsCount: 0,
      feedbackUptakeRate: 0,
      language: 'id',
    },
    cellsByColumnId,
    componentSubtotals: {},
    finalPercentage,
    letterGrade: finalPercentage !== null ? (finalPercentage >= 92 ? 'A' : finalPercentage >= 60 ? 'C' : 'D') : null,
    mutu: finalPercentage !== null ? (finalPercentage >= 92 ? 4 : finalPercentage >= 60 ? 2 : 1) : null,
    coveredWeightPct: 100,
    configuredWeightPct: 100,
    missingCount: 0,
    hasHiddenGraded: false,
    // Fixture: both versions equal the official final (no zero-fill modelled).
    finalPercentageSkip: finalPercentage,
    letterGradeSkip: finalPercentage !== null ? (finalPercentage >= 92 ? 'A' : finalPercentage >= 60 ? 'C' : 'D') : null,
    mutuSkip: finalPercentage !== null ? (finalPercentage >= 92 ? 4 : finalPercentage >= 60 ? 2 : 1) : null,
    finalPercentageZero: finalPercentage,
    letterGradeZero: finalPercentage !== null ? (finalPercentage >= 92 ? 'A' : finalPercentage >= 60 ? 'C' : 'D') : null,
    mutuZero: finalPercentage !== null ? (finalPercentage >= 92 ? 4 : finalPercentage >= 60 ? 2 : 1) : null,
  };
}

describe('penilaianWorkspace domain helpers', () => {
  it('classifies student grade status accurately (ungraded, incomplete, complete, published)', () => {
    const c1 = makeCol({ id: 'c1', published: true });
    const c2 = makeCol({ id: 'c2', published: true });

    const rUngraded = makeRow('s1', 'Ayu', { c1: { score: null }, c2: { score: null } }, null);
    const rIncomplete = makeRow('s2', 'Budi', { c1: { score: 80, published: true }, c2: { score: null } }, 80);
    const rComplete = makeRow(
      's3',
      'Citra',
      { c1: { score: 80, published: false }, c2: { score: 90, published: false } },
      85
    );
    const rPublished = makeRow(
      's4',
      'Dina',
      { c1: { score: 80, published: true }, c2: { score: 90, published: true } },
      85
    );

    assert.equal(classifyStudentGradeStatus(rUngraded, [c1, c2]), 'ungraded');
    assert.equal(classifyStudentGradeStatus(rIncomplete, [c1, c2]), 'incomplete');
    assert.equal(classifyStudentGradeStatus(rComplete, [c1, c2]), 'complete');
    assert.equal(classifyStudentGradeStatus(rPublished, [c1, c2]), 'published');
  });

  it('merges lecturer final grade overrides into KPIs and analytics (60% pass line)', () => {
    const c1 = makeCol({ id: 'c1', weight: 50 });
    const c2 = makeCol({ id: 'c2', weight: 50 });

    const r1 = makeRow('s1', 'Ayu', { c1: { score: 50 }, c2: { score: 50 } }, 50);
    const r2 = makeRow('s2', 'Budi', { c1: { score: 90 }, c2: { score: 90 } }, 90);
    const r3 = makeRow('s3', 'Citra', { c1: { score: 70 }, c2: { score: null } }, 70);

    const overrides = new Map<string, FinalGradeOverrideRecord>([
      [
        's1',
        {
          courseId: 'crs-1',
          studentId: 's1',
          score: 93,
          note: 'Remedial exam',
          updatedAt: new Date().toISOString(),
        },
      ],
    ]);

    const eff = computeEffectiveFinalGrade(r1, overrides.get('s1'));
    assert.equal(eff.finalPercentage, 93);
    assert.equal(eff.letterGrade, 'A');
    assert.equal(eff.isOverridden, true);

    const kpis = computePenilaianKpis([r1, r2, r3], [c1, c2], overrides);
    assert.equal(kpis.studentCount, 3);
    assert.equal(kpis.highestPct, 93);
    assert.equal(kpis.lowestPct, 70);
    assert.equal(kpis.incompleteCount, 1);

    const analytics = computePenilaianAnalytics([r1, r2, r3], [c1, c2], new Map(), PASS_LINE_PCT);
    assert.equal(analytics.passCount, 2);
    assert.equal(analytics.failCount, 1);
    assert.equal(analytics.needsAttention.length, 2);
    assert.equal(analytics.needsAttention[0].row.student.id, 's1');
    assert.equal(analytics.needsAttention[0].belowPassLine, true);
  });

  it('detects active weight imbalance accurately', () => {
    const c1 = makeCol({ id: 'c1', weight: 35 });
    const c2 = makeCol({ id: 'c2', weight: 50 });
    const summary = computeActiveWeightSummary({
      columns: [c1, c2],
      calculationMode: 'rps_weighted',
      configuredWeightPct: 0,
      rpsWeightBalanced: false,
    });
    assert.equal(summary.totalWeightPct, 85);
    assert.equal(summary.isBalanced, false);
  });

  it('collapses kind groups into 1 subtotal column and computes group subtotal %', () => {
    const a1 = makeCol({ id: 'a1', kind: 'assignment', sourceType: 'assignment', maxPoints: 100 });
    const a2 = makeCol({ id: 'a2', kind: 'assignment', sourceType: 'assignment', maxPoints: 50 });
    const m1 = makeCol({ id: 'm1', kind: 'manual', sourceType: 'manual', maxPoints: 100 });

    const { bands, displayColumns } = buildKindGroupedGridColumns(
      [a1, a2, m1],
      new Set<ColumnKindGroupKey>(['assignment'])
    );
    assert.equal(bands.length, 2);
    assert.equal(displayColumns.length, 2);
    assert.equal(displayColumns[0].isGroupSummary, true);

    const row = makeRow('s1', 'Ayu', { a1: { score: 80 }, a2: { score: 40 }, m1: { score: 90 } }, 83);
    assert.equal(computeGroupSubtotalPct(row, [a1, a2]), 80);
  });

  it('bounds 2D virtualization windows cleanly for 120 students x 40 columns', () => {
    const rowWin = computeRowWindow({
      scrollTop: 1200,
      viewportHeight: 480,
      totalRows: 120,
      rowHeight: 40,
      overscan: 4,
    });
    assert.ok(rowWin.startIndex > 0 && rowWin.endIndex < 120);
    assert.equal(rowWin.topSpacerPx, rowWin.startIndex * 40);
    assert.equal(rowWin.bottomSpacerPx, (120 - rowWin.endIndex) * 40);

    const colWidths = Array.from({ length: 40 }, () => 136);
    const colWin = computeColumnWindow({
      scrollLeft: 1400,
      viewportWidth: 700,
      columnWidths: colWidths,
      overscanPx: 200,
    });
    assert.ok(colWin.startCol > 0 && colWin.endCol < 40);
    assert.equal(colWin.totalWidthPx, 40 * 136);
    assert.ok(colWin.leftSpacerPx + colWin.rightSpacerPx < colWin.totalWidthPx);
  });
});

describe('Penilaian navigation & role visibility', () => {
  it('shows Penilaian in lecturer sidebar after Tugas and never in student sidebar', () => {
    const dosenTeaching = getSidebarSections('dosen').find((s) => s.id === 'mengajar');
    assert.ok(dosenTeaching);
    const ids = dosenTeaching!.items.map((i) => i.id);
    assert.equal(ids.indexOf('penilaian'), ids.indexOf('tugas') + 1);

    const studentItems = getSidebarSections('mahasiswa').flatMap((s) => s.items.map((i) => i.id));
    assert.equal(studentItems.includes('penilaian'), false);
  });

  it('round-trips /penilaian deep links and redirects students away', () => {
    const resolved = resolvePathDeepLink(
      '/penilaian',
      '?course=crs-data&class=sec-a&tab=komponen',
      'dosen'
    );
    assert.deepEqual(resolved?.route, {
      view: 'penilaian',
      courseId: 'crs-data',
      sectionId: 'sec-a',
      tab: 'komponen',
    });
    assert.equal(
      routeToPath(resolved!.route),
      '/penilaian?course=crs-data&class=sec-a&tab=komponen'
    );

    const studentResolved = resolvePathDeepLink('/penilaian', '?course=crs-data', 'mahasiswa');
    assert.equal(studentResolved?.route.view, 'tugas');
  });

  it('parses and serializes &expanded=1 while keeping replace navigation and old links working', () => {
    const expandedResolved = resolvePathDeepLink(
      '/penilaian',
      '?course=crs-data&class=sec-a&expanded=1',
      'dosen'
    );
    assert.deepEqual(expandedResolved?.route, {
      view: 'penilaian',
      courseId: 'crs-data',
      sectionId: 'sec-a',
      expanded: true,
    });
    assert.equal(
      routeToPath(expandedResolved!.route),
      '/penilaian?course=crs-data&class=sec-a&expanded=1'
    );

    const explicitOff = resolvePathDeepLink('/penilaian', '?course=crs-data&expanded=0', 'dosen');
    assert.deepEqual(explicitOff?.route, {
      view: 'penilaian',
      courseId: 'crs-data',
      expanded: false,
    });
    assert.equal(routeToPath(explicitOff!.route), '/penilaian?course=crs-data');

    const normalRoute = { view: 'penilaian' as const, courseId: 'crs-data', tab: 'nilai' as const };
    const focusRoute = { ...normalRoute, expanded: true };
    assert.equal(isSameRoute(normalRoute, focusRoute), false);
    assert.equal(shouldReplace(normalRoute, focusRoute), true);
    assert.equal(shouldReplace(focusRoute, normalRoute), true);
  });

  it('persists per-lecturer expand preference safely and lets URL param override localStorage', () => {
    assert.equal(parseExpandedQueryParam('1'), true);
    assert.equal(parseExpandedQueryParam('0'), false);
    assert.equal(parseExpandedQueryParam(null), undefined);

    // Without window/localStorage (Node environment), gracefully falls back to false
    assert.equal(loadExpandedPref('lec-1'), false);
    assert.equal(
      resolveInitialExpandedState({ lecturerId: 'lec-1', activeTab: 'nilai' }),
      false
    );
    assert.equal(
      resolveInitialExpandedState({ urlExpanded: true, lecturerId: 'lec-1', activeTab: 'nilai' }),
      true
    );
    assert.equal(
      resolveInitialExpandedState({ urlExpanded: true, lecturerId: 'lec-1', activeTab: 'komponen' }),
      false
    );

    // Mock browser window.localStorage to test persistence & URL precedence
    const store = new Map<string, string>();
    const prevWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    };
    try {
      saveExpandedPref('lec-a', true);
      saveExpandedPref('lec-b', false);
      assert.equal(store.get(expandedPrefStorageKey('lec-a')), '1');
      assert.equal(loadExpandedPref('lec-a'), true);
      assert.equal(loadExpandedPref('lec-b'), false);

      // Absent URL param uses localStorage
      assert.equal(
        resolveInitialExpandedState({ lecturerId: 'lec-a', activeTab: 'nilai' }),
        true
      );
      // Explicit URL param wins over localStorage
      assert.equal(
        resolveInitialExpandedState({ urlExpanded: false, lecturerId: 'lec-a', activeTab: 'nilai' }),
        false
      );
      assert.equal(
        resolveInitialExpandedState({ urlExpanded: true, lecturerId: 'lec-b', activeTab: 'nilai' }),
        true
      );
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = prevWindow;
      }
    }
  });

  it('renders ~20+ rows in an expanded 1280x800 viewport window', () => {
    const expandedWin = computeRowWindow({
      scrollTop: 0,
      viewportHeight: 640,
      totalRows: 80,
      rowHeight: 40,
      overscan: 4,
    });
    assert.equal(expandedWin.startIndex, 0);
    assert.ok(expandedWin.endIndex >= 20, `expected >= 20 rows, got ${expandedWin.endIndex}`);
  });
});

describe('isLiveAttemptCellLinkable', () => {
  const liveCol = makeCol({ id: 'col-live', sourceType: 'live_session', sourceId: 'live-1' });
  const emptyCell = { status: 'normal' as const, score: null, needsGrading: false };

  it('links scored, submitted-ungraded, and participating live cells', () => {
    assert.equal(isLiveAttemptCellLinkable(liveCol, { ...emptyCell, score: 85 }), true);
    assert.equal(isLiveAttemptCellLinkable(liveCol, { ...emptyCell, score: 0 }), true);
    assert.equal(isLiveAttemptCellLinkable(liveCol, { ...emptyCell, needsGrading: true }), true);
    assert.equal(isLiveAttemptCellLinkable(liveCol, { ...emptyCell, participated: true }), true);
  });

  it('does not link empty, inapplicable, excused, or unrelated cells', () => {
    const participating = { ...emptyCell, participated: true };
    assert.equal(isLiveAttemptCellLinkable(liveCol, emptyCell), false);
    assert.equal(isLiveAttemptCellLinkable(liveCol, null), false);
    assert.equal(isLiveAttemptCellLinkable(liveCol, { ...participating, notApplicable: true }), false);
    assert.equal(isLiveAttemptCellLinkable(liveCol, { ...participating, status: 'excused' }), false);
    assert.equal(isLiveAttemptCellLinkable({ ...liveCol, sourceId: null }, participating), false);
    assert.equal(isLiveAttemptCellLinkable({ ...liveCol, sourceId: ' ' }, participating), false);
    assert.equal(isLiveAttemptCellLinkable({ ...liveCol, sourceType: 'assignment' }, participating), false);
  });
});

describe('isSubmissionCellLinkable', () => {
  const assignmentCol = makeCol({
    id: 'col-asg',
    sourceType: 'assignment',
    sourceId: 'asg-1',
    kind: 'assignment',
  });
  const baseCell = {
    submissionId: 'sub-42',
    notApplicable: false,
    status: 'normal' as const,
    score: 88,
    needsGrading: false,
  };

  it('returns true for scored assignment cells with submissionId (including score 0)', () => {
    assert.equal(isSubmissionCellLinkable(assignmentCol, baseCell), true);
    assert.equal(isSubmissionCellLinkable(assignmentCol, { ...baseCell, score: 0 }), true);
  });

  it('returns true for needs-grading assignment cells with submissionId', () => {
    assert.equal(
      isSubmissionCellLinkable(assignmentCol, {
        ...baseCell,
        score: null,
        needsGrading: true,
      }),
      true
    );
  });

  it('returns false when submissionId is missing, empty, or cell is empty without needsGrading', () => {
    assert.equal(isSubmissionCellLinkable(assignmentCol, { ...baseCell, submissionId: null }), false);
    assert.equal(isSubmissionCellLinkable(assignmentCol, { ...baseCell, submissionId: '   ' }), false);
    assert.equal(
      isSubmissionCellLinkable(assignmentCol, {
        ...baseCell,
        score: null,
        needsGrading: false,
      }),
      false
    );
    assert.equal(isSubmissionCellLinkable(assignmentCol, null), false);
  });

  it('returns false for excused or notApplicable assignment cells even with submissionId', () => {
    assert.equal(
      isSubmissionCellLinkable(assignmentCol, { ...baseCell, status: 'excused', score: null }),
      false
    );
    assert.equal(
      isSubmissionCellLinkable(assignmentCol, { ...baseCell, notApplicable: true }),
      false
    );
  });

  it('returns false for non-assignment columns (manual, quiz manual, live_session, attendance) or missing sourceId', () => {
    assert.equal(
      isSubmissionCellLinkable(
        makeCol({ id: 'c-manual', sourceType: 'manual', kind: 'manual' }),
        baseCell
      ),
      false
    );
    assert.equal(
      isSubmissionCellLinkable(
        makeCol({ id: 'c-quiz', sourceType: 'manual', kind: 'quiz' }),
        baseCell
      ),
      false
    );
    assert.equal(
      isSubmissionCellLinkable(
        makeCol({ id: 'c-live', sourceType: 'live_session', sourceId: 'live-1' }),
        baseCell
      ),
      false
    );
    assert.equal(
      isSubmissionCellLinkable(
        makeCol({ id: 'c-att', sourceType: 'attendance', kind: 'attendance' }),
        baseCell
      ),
      false
    );
    assert.equal(
      isSubmissionCellLinkable(
        makeCol({ id: 'c-no-src', sourceType: 'assignment', sourceId: null }),
        baseCell
      ),
      false
    );
  });

  it('round-trips tugas submission link with returnTo back to penilaian filters', () => {
    const returnTo = routeToPath({
      view: 'penilaian',
      courseId: 'crs-1',
      sectionId: 'sec-b',
      expanded: true,
    });
    const gradingRoute = {
      view: 'tugas' as const,
      tab: 'perlu_dinilai' as const,
      courseId: 'crs-1',
      assignmentId: 'asg-1',
      submissionId: 'sub-42',
      returnTo,
    };
    const href = routeToPath(gradingRoute);
    const [pathname, query = ''] = href.split('?');
    const parsed = resolvePathDeepLink(pathname, query ? `?${query}` : '', 'dosen');
    assert.ok(parsed);
    assert.equal(isSameRoute(parsed.route, gradingRoute), true);
    assert.equal(parsed.route.view === 'tugas' ? parsed.route.returnTo : undefined, returnTo);
  });
});

describe('pinned column widths, viewport clamping, and layout persistence', () => {
  it('clamps each left and right pinned column to its sensible min/max bounds', () => {
    assert.equal(clampPinnedColumnWidth('student', 10), PINNED_COLUMN_BOUNDS.student.min);
    assert.equal(clampPinnedColumnWidth('student', 999), PINNED_COLUMN_BOUNDS.student.max);
    assert.equal(clampPinnedColumnWidth('kelas', 10), PINNED_COLUMN_BOUNDS.kelas.min);
    assert.equal(clampPinnedColumnWidth('kelas', 999), PINNED_COLUMN_BOUNDS.kelas.max);
    assert.equal(clampPinnedColumnWidth('final', 10), PINNED_COLUMN_BOUNDS.final.min);
    assert.equal(clampPinnedColumnWidth('grade', 10), PINNED_COLUMN_BOUNDS.grade.min);
    assert.equal(clampPinnedColumnWidth('status', 999), PINNED_COLUMN_BOUNDS.status.max);
    assert.equal(clampPinnedColumnWidth('kelas', Number.NaN), KELAS_COL_DEFAULT_WIDTH);
  });

  it('keeps middle viewport >= 280px by proportionally reducing pinned widths on narrow viewports', () => {
    const wideDesired: PinnedColumnWidths = {
      student: 340,
      kelas: 160,
      final: 160,
      grade: 120,
      status: 180,
    };
    // Total = 960; on a 1400px viewport there is 440px >= 280px left -> untouched
    const onWide = resolveEffectivePinnedWidths(wideDesired, {
      viewportWidth: 1400,
      rightPinned: true,
    });
    assert.deepEqual(onWide, wideDesired);

    // On a 900px viewport, budget is 900 - 280 = 620px
    const onNarrow = resolveEffectivePinnedWidths(wideDesired, {
      viewportWidth: 900,
      rightPinned: true,
    });
    const totalNarrow =
      onNarrow.student + onNarrow.kelas + onNarrow.final + onNarrow.grade + onNarrow.status;
    assert.equal(totalNarrow, 900 - MIDDLE_MIN_VIEWPORT_WIDTH);
    assert.ok(onNarrow.student >= PINNED_COLUMN_BOUNDS.student.min);
    assert.ok(onNarrow.kelas >= PINNED_COLUMN_BOUNDS.kelas.min);
    assert.ok(onNarrow.final >= PINNED_COLUMN_BOUNDS.final.min);
    assert.ok(onNarrow.grade >= PINNED_COLUMN_BOUNDS.grade.min);
    assert.ok(onNarrow.status >= PINNED_COLUMN_BOUNDS.status.min);

    // When rightPinned is false, only left columns count against viewport budget
    const unpinnedRight = resolveEffectivePinnedWidths(wideDesired, {
      viewportWidth: 900,
      rightPinned: false,
    });
    assert.equal(unpinnedRight.student, 340);
    assert.equal(unpinnedRight.kelas, 160);
    assert.equal(unpinnedRight.status, 180);
  });

  it('caps active drag resize so middle scroll viewport never drops below minimum width', () => {
    const base: PinnedColumnWidths = { ...DEFAULT_PINNED_WIDTHS };
    // Defaults sum to 224 + 96 + 120 + 88 + 128 = 656.
    // On a 1000px viewport with 280px min middle, max total pinned is 720 (+64px room).
    const maxStudent = clampPinnedColumnWidthForViewport({
      key: 'student',
      desiredWidth: 380,
      currentWidths: base,
      viewportWidth: 1000,
      rightPinned: true,
    });
    assert.equal(maxStudent, 224 + 64);

    const maxStatus = clampPinnedColumnWidthForViewport({
      key: 'status',
      desiredWidth: 220,
      currentWidths: base,
      viewportWidth: 1000,
      rightPinned: true,
    });
    assert.equal(maxStatus, 128 + 64);

    // When right pane is unpinned, right column can grow up to its own max
    const unpinnedStatus = clampPinnedColumnWidthForViewport({
      key: 'status',
      desiredWidth: 220,
      currentWidths: base,
      viewportWidth: 1000,
      rightPinned: false,
    });
    assert.equal(unpinnedStatus, PINNED_COLUMN_BOUNDS.status.max);
  });

  it('persists all pinned column widths per lecturer/course and upgrades legacy prefs safely', () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    };
    try {
      const defaults = loadLayoutPrefs('lec-1', 'crs-1');
      assert.equal(defaults.kelasWidth, KELAS_COL_DEFAULT_WIDTH);
      assert.equal(defaults.finalWidth, RESULT_FINAL_WIDTH);
      assert.equal(defaults.gradeWidth, RESULT_GRADE_WIDTH);
      assert.equal(defaults.statusWidth, RESULT_STATUS_WIDTH);
      assert.equal(defaults.expandedHeaders, false);

      saveLayoutPrefs('lec-1', 'crs-1', {
        ...defaults,
        studentWidth: 260,
        kelasWidth: 124,
        finalWidth: 144,
        gradeWidth: 96,
        statusWidth: 152,
        expandedHeaders: true,
        widths: { 'col-1': 210 },
      });

      const reloaded = loadLayoutPrefs('lec-1', 'crs-1');
      assert.equal(reloaded.studentWidth, 260);
      assert.equal(reloaded.kelasWidth, 124);
      assert.equal(reloaded.finalWidth, 144);
      assert.equal(reloaded.gradeWidth, 96);
      assert.equal(reloaded.statusWidth, 152);
      assert.equal(reloaded.expandedHeaders, true);
      assert.equal(reloaded.widths['col-1'], 210);

      // Isolated per course
      const otherCourse = loadLayoutPrefs('lec-1', 'crs-2');
      assert.equal(otherCourse.kelasWidth, KELAS_COL_DEFAULT_WIDTH);
      assert.equal(otherCourse.expandedHeaders, false);

      // Legacy stored JSON without new pinned fields falls back cleanly
      store.set(
        layoutPrefsStorageKey('lec-1', 'crs-legacy'),
        JSON.stringify({ studentWidth: 280, widths: { a: 150 }, rightPinned: false })
      );
      const legacy = loadLayoutPrefs('lec-1', 'crs-legacy');
      assert.equal(legacy.studentWidth, 280);
      assert.equal(legacy.kelasWidth, KELAS_COL_DEFAULT_WIDTH);
      assert.equal(legacy.finalWidth, RESULT_FINAL_WIDTH);
      assert.equal(legacy.gradeWidth, RESULT_GRADE_WIDTH);
      assert.equal(legacy.statusWidth, RESULT_STATUS_WIDTH);
      assert.equal(legacy.rightPinned, false);
      assert.equal(legacy.expandedHeaders, false);

      // Corrupted JSON falls back cleanly
      store.set(layoutPrefsStorageKey('lec-1', 'crs-bad'), '{not-valid-json');
      const bad = loadLayoutPrefs('lec-1', 'crs-bad');
      assert.equal(bad.studentWidth, DEFAULT_PINNED_WIDTHS.student);
      assert.equal(bad.expandedHeaders, false);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as Record<string, unknown>).window;
      } else {
        (globalThis as Record<string, unknown>).window = prevWindow;
      }
    }
  });
});

describe('Pre-UAS release & UAS readiness helpers', () => {
  it('detects UAS columns accurately without false positives on UTS or assignments', () => {
    assert.equal(isUasGradebookColumn({ title: 'UAS', componentCode: 'UAS', kind: 'exam' }), true);
    assert.equal(isUasGradebookColumn({ title: 'Ujian Akhir Semester', componentCode: 'EXAM', kind: 'exam' }), true);
    assert.equal(isUasGradebookColumn({ title: 'Final Exam', componentCode: 'FINAL', kind: 'exam' }), true);
    assert.equal(isUasGradebookColumn({ title: 'UTS', componentCode: 'UTS', kind: 'exam' }), false);
    assert.equal(isUasGradebookColumn({ title: 'Tugas Akhir Pekan', componentCode: 'TUGAS', kind: 'assignment' }), false);
  });

  it('classifies course publish state across unpublished, pre_uas, and published', () => {
    const tugas = makeCol({ id: 't1', title: 'Tugas 1', published: false });
    const uas = makeCol({ id: 'uas', title: 'UAS', componentCode: 'UAS', kind: 'exam', published: false });
    assert.equal(getCoursePublishState([tugas, uas]), 'unpublished');
    assert.equal(getCoursePublishState([{ ...tugas, published: true }, uas]), 'pre_uas');
    assert.equal(
      getCoursePublishState([{ ...tugas, published: true }, { ...uas, published: true }]),
      'published'
    );
  });

  it('evaluates student Pre-UAS readiness over all non-UAS counted components', () => {
    const t1 = makeCol({ id: 't1', title: 'Tugas 1', published: true });
    const uts = makeCol({ id: 'uts', title: 'UTS', componentCode: 'UTS', kind: 'exam', published: true });
    const uas = makeCol({ id: 'uas', title: 'UAS', componentCode: 'UAS', kind: 'exam', published: false });
    const cols = [t1, uts, uas];

    const readyRow = makeRow(
      's1',
      'Ayu',
      {
        t1: { score: 85, published: true },
        uts: { score: 78, published: true },
        uas: { score: null, published: false },
      },
      81.5
    );
    const ready = computeStudentPreUasReadiness(readyRow, cols);
    assert.equal(ready.status, 'eligible');
    assert.equal(ready.completedCount, 2);
    assert.equal(ready.totalRequired, 2);
    assert.equal(ready.missingColumns.length, 0);

    const missingRow = makeRow(
      's2',
      'Budi',
      {
        t1: { score: 85, published: true },
        uts: { score: null, published: true },
        uas: { score: null, published: false },
      },
      85
    );
    const missing = computeStudentPreUasReadiness(missingRow, cols);
    assert.equal(missing.status, 'missing');
    assert.equal(missing.completedCount, 1);
    assert.equal(missing.totalRequired, 2);
    assert.deepEqual(
      missing.missingColumns.map((c) => c.id),
      ['uts']
    );
  });
});

