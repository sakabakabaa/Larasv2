import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eraser,
  Filter,
  GripVertical,
  Lock,
  Maximize2,
  Minimize2,
  MoreVertical,
  PenLine,
  Pin,
  PinOff,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  Trash2,
  UserCheck,
  WrapText,
  X,
} from 'lucide-react';
import type { Course } from '../../types/lms';
import type { ClassSection } from '../../data/api/types';
import { AnimatedPopover } from '../motion';
import type {
  ResolvedGradebookColumn,
  ResolvedStudentRow,
} from '../../shared/gradebook';
import {
  clampColumnWidth,
  clampPinnedColumnWidthForViewport,
  classifyStudentGradeStatus,
  COL_DEFAULT_WIDTH,
  computeColumnWindow,
  computeEffectiveFinalGrade,
  computeGroupSubtotalPct,
  computeRowWindow,
  computeStudentPreUasReadiness,
  isEmptyCountedCell,
  isUasGradebookColumn,
  isSubmissionCellLinkable,
  isLiveAttemptCellLinkable,
  GROUP_SUMMARY_COL_WIDTH,
  KELAS_COL_DEFAULT_WIDTH,
  loadLayoutPrefs,
  MIDDLE_MIN_VIEWPORT_WIDTH,
  PASS_LINE_PCT,
  resolveEffectivePinnedWidths,
  RESULT_FINAL_WIDTH,
  RESULT_GRADE_WIDTH,
  RESULT_STATUS_WIDTH,
  ROW_HEIGHT_COMFORTABLE,
  ROW_HEIGHT_COMPACT,
  saveLayoutPrefs,
  STUDENT_COL_DEFAULT_WIDTH,
  type FinalGradeOverrideRecord,
  type PenilaianLayoutPrefs,
  type PenilaianStatusFilter,
  type PinnedColumnKey,
  type PinnedColumnWidths,
  type StudentGradeStatus,
} from '../../shared/penilaianWorkspace';
import {
  buildBandHeaderTitles,
  canShowBandSharedPrefix,
  computeColumnHeaderRowHeight,
  computeStickyHeaderHeight,
  formatColumnDueDate,
  type ColumnHeaderMode,
  type GroupColumnTitleDisplay,
} from '../../shared/penilaianColumnHeaders';
import {
  buildKomponenModel,
  buildOrderedGridColumns,
  formatWeightNumber,
  type OrderedGridDisplayColumn,
} from '../../shared/penilaianComponents';
import { useI18n } from '../../i18n';
import { routeToPath } from '../../shared/navigationHistory';
import {
  compareRowsByColumn,
  matchesColumnFilter,
  type ColumnFilterValue,
  type ColumnSort,
  type ColumnSortContext,
} from '../../shared/penilaianColumnSort';
import type { SectionSelection } from '../../shared/penilaianSort';
import { HeaderSortMenu, MenuItem, MenuSection } from './HeaderSortMenu';

export interface PenilaianSpreadsheetHandle {
  /** True when an inline cell editor or internal popover/menu is open. */
  hasActiveEditorOrPopover: () => boolean;
  /** Closes any open spreadsheet popover/menu; returns true if something was closed. */
  closeActivePopover: () => boolean;
  /** Moves focus to the active/first grid cell unless a cell editor is already open. */
  focusGridCell: () => void;
}

export interface PenilaianSpreadsheetProps {
  course: Course;
  lecturerId: string;
  rows: readonly ResolvedStudentRow[];
  columns: readonly ResolvedGradebookColumn[];
  sections: readonly ClassSection[];
  overridesByStudentId: ReadonlyMap<string, FinalGradeOverrideRecord>;
  isGradesLocked: boolean;
  isExpanded?: boolean;
  onToggleExpanded?: () => void;
  expandButtonRef?: React.RefObject<HTMLButtonElement | null>;
  onRequestUnlock: () => void;
  onCommitManualScore: (
    col: ResolvedGradebookColumn,
    row: ResolvedStudentRow,
    score: number | null
  ) => Promise<void>;
  onSelectStudentRow: (row: ResolvedStudentRow) => void;
  onEditColumn: (col: ResolvedGradebookColumn) => void;
  onFillFromAssignment: (col: ResolvedGradebookColumn) => void;
  onRequestClearColumn: (col: ResolvedGradebookColumn) => void;
  onRequestDeleteColumn: (col: ResolvedGradebookColumn) => void;
  onOpenAssignment: (assignmentId: string) => void;
  onOpenSubmission: (assignmentId: string, submissionId: string) => void;
  getSubmissionHref?: (assignmentId: string, submissionId: string) => string;
  onOpenLiveAttempt: (sessionId: string, studentId: string) => void;
  getLiveAttemptHref: (sessionId: string, studentId: string) => string | undefined;
  /** Class scope shared with the ClassScopeControl (one source of truth in the workspace). */
  sectionSelection: SectionSelection;
  onSectionChange: (next: SectionSelection) => void;
  sectionCounts: { total: number; unassigned: number; bySectionId: Record<string, number> };
  /** Course rule for empty cells in the final grade. Changing it goes through the workspace confirm dialog. */
  emptyCellMode: 'skip' | 'zero';
  onEmptyCellModeChange?: (next: 'skip' | 'zero') => void;
  /** Column ids where an empty, counted cell is zero-filled in the zero version (from the ledger). */
  zeroFillColumnIds: readonly string[];
  /** Synced canonical reordering callbacks (updates backend sortOrder + RPS order). */
  onReorderMainItems?: (fromKey: string, toKey: string) => Promise<void>;
  onReorderGroupSubItems?: (
    groupKey: string,
    fromColId: string,
    toColId: string
  ) => Promise<void>;
}

const formatFinalPct = (value: number | null): string => (value === null ? '-' : value.toFixed(1));

const getGradeBadgeClasses = (
  finalPercentage: number | null,
  status: StudentGradeStatus
): string => {
  if (status === 'incomplete') {
    return 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30';
  }
  if (finalPercentage !== null && finalPercentage < PASS_LINE_PCT) {
    return 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border-[var(--semantic-danger)]/30';
  }
  return 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border-[var(--semantic-success)]/30';
};

const PINNED_PREF_KEY: Record<
  PinnedColumnKey,
  'studentWidth' | 'kelasWidth' | 'finalWidth' | 'gradeWidth' | 'statusWidth'
> = {
  student: 'studentWidth',
  kelas: 'kelasWidth',
  final: 'finalWidth',
  grade: 'gradeWidth',
  status: 'statusWidth',
};

export const PenilaianSpreadsheet = forwardRef<
  PenilaianSpreadsheetHandle,
  PenilaianSpreadsheetProps
>(function PenilaianSpreadsheet(
  {
    course,
    lecturerId,
    rows,
    columns,
    sections,
    overridesByStudentId,
    isGradesLocked,
    isExpanded = false,
    onToggleExpanded,
    expandButtonRef,
    onRequestUnlock,
    onCommitManualScore,
    onSelectStudentRow,
    onEditColumn,
    onFillFromAssignment,
    onRequestClearColumn,
    onRequestDeleteColumn,
    onOpenAssignment,
    onOpenSubmission,
    getSubmissionHref,
    onOpenLiveAttempt,
    getLiveAttemptHref,
    sectionSelection,
    onSectionChange,
    sectionCounts,
    emptyCellMode,
    onEmptyCellModeChange,
    zeroFillColumnIds,
    onReorderMainItems,
    onReorderGroupSubItems,
  },
  ref
) {
  const { t, locale } = useI18n();

  // Persisted layout prefs per lecturer + course
  const [prefs, setPrefs] = useState<PenilaianLayoutPrefs>(() =>
    loadLayoutPrefs(lecturerId, course.id)
  );

  useEffect(() => {
    setPrefs(loadLayoutPrefs(lecturerId, course.id));
  }, [lecturerId, course.id]);

  const updatePrefs = useCallback(
    (updater: (prev: PenilaianLayoutPrefs) => PenilaianLayoutPrefs) => {
      setPrefs((prev) => {
        const next = updater(prev);
        saveLayoutPrefs(lecturerId, course.id, next);
        return next;
      });
    },
    [lecturerId, course.id]
  );

  // Toolbar filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<PenilaianStatusFilter>('all');
  const [preUasFilter, setPreUasFilter] = useState<'all' | 'eligible' | 'missing'>('all');
  // Column header sort (key: name | nim | kelas | final | status | col:<id>) and per-score-column filters
  const [sort, setSort] = useState<ColumnSort>({ key: 'name', dir: 'asc' });
  const [columnFilters, setColumnFilters] = useState<Record<string, ColumnFilterValue>>({});
  const [onlyNeedsGradingCols, setOnlyNeedsGradingCols] = useState(false);
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [settingsPopoverOpen, setSettingsPopoverOpen] = useState(false);
  const [jumpQuery, setJumpQuery] = useState('');
  const [jumpOpen, setJumpOpen] = useState(false);
  const [highlightedColId, setHighlightedColId] = useState<string | null>(null);

  // Header menu & column drag-reorder state
  const [openHeaderMenuColId, setOpenHeaderMenuColId] = useState<string | null>(null);
  const [openSummaryMenu, setOpenSummaryMenu] = useState(false);
  // Excel-style sort/filter menu on a header. One at a time. Key: student | kelas | final | grade | status | col:<id>
  const [openSortMenu, setOpenSortMenu] = useState<string | null>(null);
  const [collapsedBands, setCollapsedBands] = useState<Set<string>>(() => new Set());
  const [expandedPopoverGroups, setExpandedPopoverGroups] = useState<Record<string, boolean>>({});
  const [dragMainKey, setDragMainKey] = useState<string | null>(null);
  const [dragOverMainKey, setDragOverMainKey] = useState<string | null>(null);
  const [dragSubItem, setDragSubItem] = useState<{ groupKey: string; colId: string } | null>(null);
  const [dragOverSubId, setDragOverSubId] = useState<string | null>(null);

  useEffect(() => {
    setCollapsedBands(new Set());
    setExpandedPopoverGroups({});
  }, [course.id]);

  // Active grid focus & inline editing state
  const [focusedCell, setFocusedCell] = useState<{ rowIdx: number; colIdx: number } | null>(null);
  const [editingCell, setEditingCell] = useState<{
    rowIdx: number;
    colIdx: number;
    studentId: string;
    columnId: string;
    draft: string;
    error: string | null;
  } | null>(null);

  // Resize live guide state
  const [resizeGuideX, setResizeGuideX] = useState<number | null>(null);

  // Scroll & viewport dimensions for 2D virtualization
  const frameRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const topMirrorRef = useRef<HTMLDivElement>(null);
  // Echo guards for the main <-> top-mirror scroll sync: a scroll caused by our own assignment must not
  // be copied back (that fight is what made side scrolling jitter at fractional or momentum positions).
  const mirrorEchoRef = useRef<{ value: number; at: number } | null>(null);
  const mainEchoRef = useRef<{ value: number; at: number } | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const panStateRef = useRef<{ active: boolean; startX: number; startScrollLeft: number }>({
    active: false,
    startX: 0,
    startScrollLeft: 0,
  });
  const [isPanning, setIsPanning] = useState(false);
  // Quantised scroll position that drives virtualisation (the windows have wide overscan), so the grid
  // re-renders only when the visible window can actually change, not on every scroll event.
  const [scrollPos, setScrollPos] = useState({ top: 0, left: 0 });
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });
  const [viewportSize, setViewportSize] = useState({ width: 960, height: 520 });

  // Measure viewport via ResizeObserver (adapts to 150% zoom & sidebar toggle)
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      setViewportSize({
        width: Math.max(320, el.clientWidth),
        height: Math.max(240, el.clientHeight),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  // Close menus on outside click
  useEffect(() => {
    const handleDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (!target.closest('[data-penilaian-popover]')) {
        setFilterPopoverOpen(false);
        setSettingsPopoverOpen(false);
        setOpenHeaderMenuColId(null);
        setOpenSummaryMenu(false);
        setOpenSortMenu(null);
        setJumpOpen(false);
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, []);

  // Keep one menu open at a time: any other popover opening closes the header sort menu
  useEffect(() => {
    if (
      openSortMenu &&
      (filterPopoverOpen || settingsPopoverOpen || openHeaderMenuColId || openSummaryMenu || jumpOpen)
    ) {
      setOpenSortMenu(null);
    }
  }, [openSortMenu, filterPopoverOpen, settingsPopoverOpen, openHeaderMenuColId, openSummaryMenu, jumpOpen]);

  const setSortMenu = useCallback((key: string, open: boolean) => {
    if (!open) {
      setOpenSortMenu((prev) => (prev === key ? null : prev));
      return;
    }
    setFilterPopoverOpen(false);
    setSettingsPopoverOpen(false);
    setOpenHeaderMenuColId(null);
    setOpenSummaryMenu(false);
    setJumpOpen(false);
    setOpenSortMenu(key);
  }, []);

  // Apply a sort from a header menu and close that menu
  const pickSort = useCallback((key: string, dir: 'asc' | 'desc') => {
    setSort({ key, dir });
    setOpenSortMenu(null);
  }, []);

  const setColumnFilter = useCallback((colId: string, value: ColumnFilterValue | null) => {
    setColumnFilters((prev) => {
      const next = { ...prev };
      if (value === null) delete next[colId];
      else next[colId] = value;
      return next;
    });
    setOpenSortMenu(null);
  }, []);

  const sortDirFor = (key: string): 'asc' | 'desc' | null => (sort.key === key ? sort.dir : null);
  const isSortActive = (key: string, dir: 'asc' | 'desc') => sort.key === key && sort.dir === dir;

  const sectionNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const sec of sections) map.set(sec.id, sec.name);
    return map;
  }, [sections]);

  // 1. Ordered & filtered columns (canonical backend sortOrder synced with Komponen)
  const orderedAllColumns = useMemo(() => {
    return [...columns].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.title.localeCompare(b.title)
    );
  }, [columns]);

  const komponenModel = useMemo(
    () => buildKomponenModel(course, { columns: orderedAllColumns, rows }),
    [course, orderedAllColumns, rows]
  );

  const hiddenSet = useMemo(() => new Set(prefs.hiddenIds), [prefs.hiddenIds]);

  const visibleColumns = useMemo(() => {
    return orderedAllColumns.filter((col) => {
      if (hiddenSet.has(col.id)) return false;
      if (onlyNeedsGradingCols) {
        const hasMissing = rows.some((r) => {
          const cell = r.cellsByColumnId[col.id];
          return !cell || (cell.status !== 'excused' && cell.score === null);
        });
        if (!hasMissing) return false;
      }
      return true;
    });
  }, [orderedAllColumns, hiddenSet, onlyNeedsGradingCols, rows]);

  const { bands, displayColumns } = useMemo(
    () => buildOrderedGridColumns(visibleColumns, collapsedBands, course.assessmentComponents ?? []),
    [visibleColumns, collapsedBands, course.assessmentComponents]
  );

  const bandByKey = useMemo(() => {
    const map = new Map<string, (typeof bands)[number]>();
    for (const band of bands) map.set(band.bandKey, band);
    return map;
  }, [bands]);

  const { bandHeaderTitleMap, bandSharedPrefixMap } = useMemo(() => {
    const titleMap = new Map<
      string,
      GroupColumnTitleDisplay & { showGroupNumber: boolean }
    >();
    const prefixMap = new Map<string, string | null>();
    for (const band of bands) {
      const sourceCols = band.collapsed
        ? band.displayColumns.flatMap((dc) => dc.sourceColumns)
        : band.displayColumns
            .filter((dc) => !dc.isGroupSummary && dc.column)
            .map((dc) => dc.column!);
      const headerTitles = buildBandHeaderTitles(sourceCols.map((c) => c.title));
      const showGroupNumber = band.totalColumnsInGroup > 1;
      prefixMap.set(band.bandKey, headerTitles[0]?.sharedPrefix ?? null);
      sourceCols.forEach((col, idx) => {
        const entry = headerTitles[idx];
        if (entry) {
          titleMap.set(col.id, { ...entry, showGroupNumber });
        }
      });
    }
    return { bandHeaderTitleMap: titleMap, bandSharedPrefixMap: prefixMap };
  }, [bands]);

  const displayColWidths = useMemo(() => {
    return displayColumns.map((dc) => {
      if (dc.isGroupSummary) return GROUP_SUMMARY_COL_WIDTH;
      return clampColumnWidth(prefs.widths[dc.id] ?? COL_DEFAULT_WIDTH, false);
    });
  }, [displayColumns, prefs.widths]);

  // Group-summary display columns: their source columns drive the subtotal sort
  const groupSourcesById = useMemo(() => {
    const map = new Map<string, ResolvedGradebookColumn[]>();
    for (const dc of displayColumns) {
      if (dc.isGroupSummary) map.set(dc.id, dc.sourceColumns);
    }
    return map;
  }, [displayColumns]);

  const sortContext = useMemo<ColumnSortContext>(
    () => ({ sectionNameMap, groupSourcesById }),
    [sectionNameMap, groupSourcesById]
  );

  const preUasSummary = useMemo(() => {
    const hasUas = columns.some(isUasGradebookColumn);
    const hasNonUasCounted = columns.some((c) => c.includeInTotal && !isUasGradebookColumn(c));
    if (!hasNonUasCounted || rows.length === 0) {
      return { hasUas, eligibleCount: 0, missingCount: 0, totalCount: 0 };
    }
    let eligibleCount = 0;
    let missingCount = 0;
    for (const row of rows) {
      const r = computeStudentPreUasReadiness(row, columns);
      if (r.status === 'eligible') eligibleCount += 1;
      else if (r.status === 'missing') missingCount += 1;
    }
    return { hasUas, eligibleCount, missingCount, totalCount: eligibleCount + missingCount };
  }, [rows, columns]);

  // 2. Filtered & sorted rows
  const processedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filterEntries = Object.entries(columnFilters) as [string, ColumnFilterValue][];
    const list = rows
      .map((row) => {
        const override = overridesByStudentId.get(row.student.id) ?? null;
        const effective = computeEffectiveFinalGrade(row, override);
        const status = classifyStudentGradeStatus(row, columns, override);
        const preUas = computeStudentPreUasReadiness(row, columns);
        return { row, override, effective, status, preUas };
      })
      .filter(({ row, status, preUas }) => {
        if (statusFilter !== 'all' && status !== statusFilter) return false;
        if (preUasFilter === 'eligible' && preUas.status !== 'eligible') return false;
        if (preUasFilter === 'missing' && preUas.status !== 'missing') return false;
        if (q) {
          const hay = `${row.student.name} ${row.student.nim} ${row.student.email}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        for (const [colId, filter] of filterEntries) {
          if (!matchesColumnFilter(row.cellsByColumnId[colId], filter)) return false;
        }
        return true;
      });

    list.sort((a, b) => compareRowsByColumn(a, b, sort, sortContext));

    return list;
  }, [
    rows,
    columns,
    overridesByStudentId,
    searchQuery,
    statusFilter,
    preUasFilter,
    columnFilters,
    sort,
    sortContext,
  ]);

  // 3. 2D Virtualization windows
  const rowHeight = prefs.density === 'compact' ? ROW_HEIGHT_COMPACT : ROW_HEIGHT_COMFORTABLE;

  const hasEmptyCountedCells = useMemo(
    () =>
      rows.some((row) =>
        displayColumns.some(
          (dc) =>
            !!dc.column && isEmptyCountedCell(row.cellsByColumnId[dc.column.id], dc.column.id, zeroFillColumnIds)
        )
      ),
    [rows, displayColumns, zeroFillColumnIds]
  );

  const emptyZeroMarker =
    emptyCellMode === 'zero' ? (
      <span
        title={t('penilaian.emptyMode.finalMarkerTitle')}
        className="ml-1 font-mono text-[10px] font-medium text-[var(--text-ink-3)]"
      >
        (0)
      </span>
    ) : null;
  const desiredPinnedWidths = useMemo<PinnedColumnWidths>(
    () => ({
      student: prefs.studentWidth,
      kelas: prefs.kelasWidth,
      final: prefs.finalWidth,
      grade: prefs.gradeWidth,
      status: prefs.statusWidth,
    }),
    [
      prefs.studentWidth,
      prefs.kelasWidth,
      prefs.finalWidth,
      prefs.gradeWidth,
      prefs.statusWidth,
    ]
  );

  const effectivePinnedWidths = useMemo(
    () =>
      resolveEffectivePinnedWidths(desiredPinnedWidths, {
        viewportWidth: viewportSize.width,
        rightPinned: prefs.rightPinned,
        minMiddleWidth: MIDDLE_MIN_VIEWPORT_WIDTH,
        includeStatus: false,
      }),
    [desiredPinnedWidths, viewportSize.width, prefs.rightPinned]
  );

  const studentColWidth = effectivePinnedWidths.student;
  const kelasColWidth = effectivePinnedWidths.kelas;
  const finalColWidth = effectivePinnedWidths.final;
  const gradeColWidth = effectivePinnedWidths.grade;
  // Whole sticky-left block: Student cell + Kelas cell
  const frozenWidth = studentColWidth + kelasColWidth;
  // Whole right summary block: Nilai Akhir + Grade
  const resultTotalWidth = finalColWidth + gradeColWidth;
  const pinnedRightWidth = prefs.rightPinned ? resultTotalWidth : 0;
  const middleViewportWidth = Math.max(200, viewportSize.width - frozenWidth - pinnedRightWidth);

  const headerMode: ColumnHeaderMode = prefs.expandedHeaders ? 'expanded' : 'collapsed';

  const columnHeaderHeight = useMemo(() => {
    if (headerMode === 'collapsed') {
      return computeColumnHeaderRowHeight([], 'collapsed');
    }
    const items = displayColumns.map((dc, idx) => {
      const widthPx = displayColWidths[idx] ?? COL_DEFAULT_WIDTH;
      if (dc.isGroupSummary) {
        const band = bandByKey.get(dc.bandKey);
        const groupLabel = band?.title ?? dc.bandKey;
        return {
          displayTitle: t('penilaian.grid.groupSubtotal', { group: groupLabel }),
          widthPx,
        };
      }
      const meta = dc.column ? bandHeaderTitleMap.get(dc.column.id) : undefined;
      return {
        displayTitle: meta?.displayTitle ?? dc.column?.title ?? '',
        widthPx,
      };
    });
    return computeColumnHeaderRowHeight(items, 'expanded');
  }, [headerMode, displayColumns, displayColWidths, bandByKey, bandHeaderTitleMap, t]);

  const computedStickyHeaderHeight = computeStickyHeaderHeight(
    bands.length > 0,
    columnHeaderHeight
  );
  const stickyHeaderRef = useRef<HTMLDivElement>(null);
  const [measuredHeader, setMeasuredHeader] = useState<{
    expected: number;
    actual: number;
  } | null>(null);

  useEffect(() => {
    const el = stickyHeaderRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h > 0) {
        setMeasuredHeader((prev) =>
          prev && prev.expected === computedStickyHeaderHeight && prev.actual === h
            ? prev
            : { expected: computedStickyHeaderHeight, actual: h }
        );
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [computedStickyHeaderHeight]);

  const stickyHeaderHeight =
    measuredHeader && measuredHeader.expected === computedStickyHeaderHeight
      ? measuredHeader.actual
      : computedStickyHeaderHeight;

  const rowWindow = useMemo(
    () =>
      computeRowWindow({
        scrollTop: scrollPos.top,
        viewportHeight: Math.max(200, viewportSize.height - stickyHeaderHeight),
        totalRows: processedRows.length,
        rowHeight,
        overscan: 6,
      }),
    [scrollPos.top, viewportSize.height, stickyHeaderHeight, processedRows.length, rowHeight]
  );

  const colWindow = useMemo(
    () =>
      computeColumnWindow({
        scrollLeft: scrollPos.left,
        viewportWidth: middleViewportWidth,
        columnWidths: displayColWidths,
        overscanPx: 260,
      }),
    [scrollPos.left, middleViewportWidth, displayColWidths]
  );

  const totalTableWidth = frozenWidth + colWindow.totalWidthPx + resultTotalWidth;
  const maxScrollLeft = Math.max(0, totalTableWidth - viewportSize.width);
  const canScrollLeft = scrollEdges.left;
  const canScrollRight = scrollEdges.right;

  // Synchronized scrolling (Main <-> Top Mirror)
  const SCROLL_STEP_X = 40;
  const SCROLL_STEP_Y = 24;
  const SCROLL_ECHO_MS = 160;

  const flushScrollState = useCallback(() => {
    scrollRafRef.current = null;
    const el = scrollContainerRef.current;
    if (!el) return;
    const left = el.scrollLeft;
    const top = el.scrollTop;
    const qLeft = Math.floor(left / SCROLL_STEP_X) * SCROLL_STEP_X;
    const qTop = Math.floor(top / SCROLL_STEP_Y) * SCROLL_STEP_Y;
    setScrollPos((prev) => (prev.left === qLeft && prev.top === qTop ? prev : { top: qTop, left: qLeft }));
    const maxLeft = Math.max(0, el.scrollWidth - el.clientWidth);
    const nextLeft = left > 4;
    const nextRight = maxLeft > 4 && left < maxLeft - 4;
    setScrollEdges((prev) =>
      prev.left === nextLeft && prev.right === nextRight ? prev : { left: nextLeft, right: nextRight }
    );
  }, []);

  const scheduleScrollState = useCallback(() => {
    if (scrollRafRef.current === null) {
      scrollRafRef.current = requestAnimationFrame(flushScrollState);
    }
  }, [flushScrollState]);

  useEffect(
    () => () => {
      if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    },
    []
  );

  const isScrollEcho = (ref: React.MutableRefObject<{ value: number; at: number } | null>, value: number) => {
    const echo = ref.current;
    if (!echo) return false;
    if (performance.now() - echo.at > SCROLL_ECHO_MS) {
      ref.current = null;
      return false;
    }
    return Math.abs(value - echo.value) <= 1.5;
  };

  const handleMainScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    scheduleScrollState();
    if (isScrollEcho(mainEchoRef, el.scrollLeft)) return;
    const mirror = topMirrorRef.current;
    if (mirror && Math.abs(mirror.scrollLeft - el.scrollLeft) > 1) {
      mirrorEchoRef.current = { value: el.scrollLeft, at: performance.now() };
      mirror.scrollLeft = el.scrollLeft;
    }
  }, [scheduleScrollState]);

  const handleMirrorScroll = useCallback(() => {
    const mirror = topMirrorRef.current;
    const main = scrollContainerRef.current;
    if (!mirror || !main) return;
    if (isScrollEcho(mirrorEchoRef, mirror.scrollLeft)) return;
    if (Math.abs(main.scrollLeft - mirror.scrollLeft) > 1) {
      mainEchoRef.current = { value: mirror.scrollLeft, at: performance.now() };
      main.scrollLeft = mirror.scrollLeft;
    }
    scheduleScrollState();
  }, [scheduleScrollState]);

  // Edge arrows/shadows must reflect size changes (resize, column widths, filters, header mode) without a scroll event.
  useEffect(() => {
    scheduleScrollState();
  }, [
    totalTableWidth,
    frozenWidth,
    pinnedRightWidth,
    viewportSize.width,
    viewportSize.height,
    processedRows.length,
    stickyHeaderHeight,
    scheduleScrollState,
  ]);

  // Shift + wheel horizontal pan
  const handleGridWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, []);

  // Click-and-drag pan on empty header/band space
  const startHeaderPan = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('input') ||
      target.closest('[data-resize-handle]')
    ) {
      return;
    }
    const el = scrollContainerRef.current;
    if (!el) return;
    panStateRef.current = {
      active: true,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
    };
    setIsPanning(true);
  }, []);

  useEffect(() => {
    if (!isPanning) return;
    const onMove = (e: MouseEvent) => {
      if (!panStateRef.current.active || !scrollContainerRef.current) return;
      const dx = e.clientX - panStateRef.current.startX;
      scrollContainerRef.current.scrollLeft = panStateRef.current.startScrollLeft - dx;
    };
    const onUp = () => {
      panStateRef.current.active = false;
      setIsPanning(false);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isPanning]);

  const scrollByStep = useCallback(
    (dir: -1 | 1) => {
      const el = scrollContainerRef.current;
      if (!el) return;
      const step = Math.max(240, Math.round(middleViewportWidth * 0.7));
      el.scrollTo({
        left: Math.max(0, Math.min(maxScrollLeft, el.scrollLeft + dir * step)),
        behavior: 'smooth',
      });
    },
    [middleViewportWidth, maxScrollLeft]
  );

  // Ensure focused cell is never hidden behind frozen left or pinned right columns
  const ensureCellVisible = useCallback(
    (rowIdx: number, colIdx: number) => {
      const el = scrollContainerRef.current;
      if (!el) return;
      if (colIdx >= 0 && colIdx < displayColumns.length) {
        const colLeft = colWindow.offsets[colIdx] ?? 0;
        const colW = displayColWidths[colIdx] ?? COL_DEFAULT_WIDTH;
        const colRight = colLeft + colW;
        const visibleLeft = el.scrollLeft;
        const visibleRight = el.scrollLeft + middleViewportWidth;
        if (colLeft < visibleLeft) {
          el.scrollLeft = Math.max(0, colLeft - 16);
        } else if (colRight > visibleRight) {
          el.scrollLeft = Math.max(0, colRight - middleViewportWidth + 16);
        }
      }
      const rowTop = rowIdx * rowHeight;
      const rowBottom = rowTop + rowHeight;
      const headerHeight = stickyHeaderHeight;
      const visibleTop = el.scrollTop;
      const visibleBottom = el.scrollTop + Math.max(120, el.clientHeight - headerHeight);
      if (rowTop < visibleTop) {
        el.scrollTop = Math.max(0, rowTop);
      } else if (rowBottom > visibleBottom) {
        el.scrollTop = Math.max(0, rowBottom - (el.clientHeight - headerHeight));
      }
    },
    [
      displayColumns.length,
      colWindow.offsets,
      displayColWidths,
      middleViewportWidth,
      rowHeight,
      stickyHeaderHeight,
    ]
  );

  // Jump to column
  const jumpMatches = useMemo(() => {
    const q = jumpQuery.trim().toLowerCase();
    if (!q) return visibleColumns.slice(0, 8);
    return visibleColumns
      .filter((c) => {
        if (c.title.toLowerCase().includes(q)) return true;
        const formattedDue = formatColumnDueDate(c.dueDate, locale);
        if (formattedDue && formattedDue.toLowerCase().includes(q)) return true;
        const meta = bandHeaderTitleMap.get(c.id);
        if (meta?.showGroupNumber && `#${meta.orderInGroup}`.includes(q)) return true;
        return false;
      })
      .slice(0, 8);
  }, [jumpQuery, visibleColumns, locale, bandHeaderTitleMap]);

  const handleJumpToColumn = useCallback(
    (col: ResolvedGradebookColumn) => {
      // If column's group is collapsed, expand it first
      const targetDisplayIdx = displayColumns.findIndex((dc) => dc.id === col.id);
      if (targetDisplayIdx >= 0) {
        ensureCellVisible(0, targetDisplayIdx);
      } else {
        setCollapsedBands(new Set());
      }
      setHighlightedColId(col.id);
      setJumpQuery('');
      setJumpOpen(false);
      setSettingsPopoverOpen(false);
      setTimeout(() => setHighlightedColId(null), 1600);
    },
    [displayColumns, ensureCellVisible]
  );

  // Column resize drag & double-click auto-fit (middle columns + all left/right pinned columns)
  const startColumnResize = useCallback(
    (e: React.MouseEvent, colId: string, initialWidth: number) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const frameRect = frameRef.current?.getBoundingClientRect();
      const startGuideX = frameRect ? e.clientX - frameRect.left : null;
      setResizeGuideX(startGuideX);

      const onMove = (ev: MouseEvent) => {
        const delta = ev.clientX - startX;
        const nextW = clampColumnWidth(initialWidth + delta, false);
        if (startGuideX !== null) {
          setResizeGuideX(startGuideX + (nextW - initialWidth));
        }
        updatePrefs((prev) =>
          prev.widths[colId] === nextW
            ? prev
            : { ...prev, widths: { ...prev.widths, [colId]: nextW } }
        );
      };
      const onUp = () => {
        setResizeGuideX(null);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [updatePrefs]
  );

  const startPinnedColumnResize = useCallback(
    (e: React.MouseEvent, key: PinnedColumnKey, direction: 1 | -1) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const baseWidths = effectivePinnedWidths;
      const initialWidth = baseWidths[key];
      const frameRect = frameRef.current?.getBoundingClientRect();
      const startGuideX = frameRect ? e.clientX - frameRect.left : null;
      setResizeGuideX(startGuideX);
      const prefField = PINNED_PREF_KEY[key];

      const onMove = (ev: MouseEvent) => {
        const delta = (ev.clientX - startX) * direction;
        const nextW = clampPinnedColumnWidthForViewport({
          key,
          desiredWidth: initialWidth + delta,
          currentWidths: baseWidths,
          viewportWidth: viewportSize.width,
          rightPinned: prefs.rightPinned,
          minMiddleWidth: MIDDLE_MIN_VIEWPORT_WIDTH,
          includeStatus: false,
        });
        if (startGuideX !== null) {
          setResizeGuideX(startGuideX + (nextW - initialWidth) * direction);
        }
        updatePrefs((prev) =>
          prev[prefField] === nextW ? prev : { ...prev, [prefField]: nextW }
        );
      };
      const onUp = () => {
        setResizeGuideX(null);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [effectivePinnedWidths, viewportSize.width, prefs.rightPinned, updatePrefs]
  );

  const resizePinnedColumnByStep = useCallback(
    (key: PinnedColumnKey, delta: number) => {
      const prefField = PINNED_PREF_KEY[key];
      const nextW = clampPinnedColumnWidthForViewport({
        key,
        desiredWidth: effectivePinnedWidths[key] + delta,
        currentWidths: effectivePinnedWidths,
        viewportWidth: viewportSize.width,
        rightPinned: prefs.rightPinned,
        minMiddleWidth: MIDDLE_MIN_VIEWPORT_WIDTH,
        includeStatus: false,
      });
      updatePrefs((prev) => (prev[prefField] === nextW ? prev : { ...prev, [prefField]: nextW }));
    },
    [effectivePinnedWidths, viewportSize.width, prefs.rightPinned, updatePrefs]
  );

  const autoFitPinnedColumn = useCallback(
    (key: PinnedColumnKey) => {
      let desired = effectivePinnedWidths[key];
      if (key === 'student') {
        const headerLen = t('penilaian.grid.colStudent').length;
        const maxLen = Math.max(
          headerLen,
          14,
          ...processedRows.slice(0, 80).map((r) => r.row.student.name.length)
        );
        desired = maxLen * 7.5 + 64;
      } else if (key === 'kelas') {
        const headerLen = t('penilaian.grid.colClass').length;
        const maxSecLen = Math.max(
          headerLen,
          ...processedRows.slice(0, 80).map((r) => {
            const sec = r.row.student.sectionId
              ? sectionNameMap.get(r.row.student.sectionId) ?? r.row.student.sectionName
              : r.row.student.sectionName;
            return (sec ?? '').length;
          })
        );
        desired = Math.max(headerLen * 7.5 + 48, maxSecLen * 7.5 + 28);
      } else if (key === 'final') {
        const headerLen =
          t('penilaian.grid.colFinal').length + (emptyCellMode === 'zero' ? 4 : 0);
        desired = Math.max(96, headerLen * 7.5 + 48);
      } else if (key === 'grade') {
        const headerLen = t('penilaian.grid.colGrade').length;
        desired = Math.max(72, headerLen * 7.5 + 44);
      } else if (key === 'status') {
        const headerLen = t('penilaian.grid.colStatus').length;
        const statusLens = (['ungraded', 'incomplete', 'complete', 'published'] as const).map(
          (st) => t(`penilaian.status.${st}`).length
        );
        const maxStatusLen = Math.max(...statusLens);
        desired = Math.max(headerLen * 7.5 + 48, maxStatusLen * 7 + 40);
      }

      const fitW = clampPinnedColumnWidthForViewport({
        key,
        desiredWidth: desired,
        currentWidths: effectivePinnedWidths,
        viewportWidth: viewportSize.width,
        rightPinned: prefs.rightPinned,
        minMiddleWidth: MIDDLE_MIN_VIEWPORT_WIDTH,
        includeStatus: false,
      });
      const prefField = PINNED_PREF_KEY[key];
      updatePrefs((prev) => ({ ...prev, [prefField]: fitW }));
    },
    [
      effectivePinnedWidths,
      emptyCellMode,
      prefs.rightPinned,
      processedRows,
      sectionNameMap,
      t,
      updatePrefs,
      viewportSize.width,
    ]
  );

  const autoFitColumn = useCallback(
    (colId: string, col?: ResolvedGradebookColumn) => {
      if (!col) return;
      const meta = bandHeaderTitleMap.get(col.id);
      const displayText = meta?.displayTitle ?? col.title;
      const prefixWidth =
        prefs.expandedHeaders && meta?.sharedPrefix
          ? meta.sharedPrefix.length * 6.4 + 84
          : 0;
      const titleChromeWidth = prefs.expandedHeaders
        ? 32
        : (meta?.showGroupNumber ? 30 : 20) + 64;
      const titleWidth = displayText.length * 7.5 + titleChromeWidth;
      const fitW = clampColumnWidth(Math.max(108, titleWidth, prefixWidth), false);
      updatePrefs((prev) => ({ ...prev, widths: { ...prev.widths, [colId]: fitW } }));
    },
    [bandHeaderTitleMap, prefs.expandedHeaders, updatePrefs]
  );

  const equalizeAllWidths = useCallback(() => {
    const nextWidths: Record<string, number> = {};
    for (const c of columns) nextWidths[c.id] = COL_DEFAULT_WIDTH;
    updatePrefs((prev) => ({
      ...prev,
      widths: nextWidths,
    }));
    setOpenHeaderMenuColId(null);
    setOpenSummaryMenu(false);
  }, [columns, updatePrefs]);

  const resetAllWidths = useCallback(() => {
    updatePrefs((prev) => ({
      ...prev,
      studentWidth: STUDENT_COL_DEFAULT_WIDTH,
      kelasWidth: KELAS_COL_DEFAULT_WIDTH,
      finalWidth: RESULT_FINAL_WIDTH,
      gradeWidth: RESULT_GRADE_WIDTH,
      statusWidth: RESULT_STATUS_WIDTH,
      widths: {},
    }));
    setOpenHeaderMenuColId(null);
    setOpenSummaryMenu(false);
  }, [updatePrefs]);

  // Synced visibility toggle for a group or individual column
  const toggleColumnsVisibility = useCallback(
    (colIds: readonly string[], makeVisible: boolean) => {
      const idSet = new Set(colIds);
      updatePrefs((prev) => ({
        ...prev,
        hiddenIds: makeVisible
          ? prev.hiddenIds.filter((id) => !idSet.has(id))
          : Array.from(new Set([...prev.hiddenIds, ...colIds])),
      }));
    },
    [updatePrefs]
  );

  // Inline cell editing commit
  const beginCellEdit = useCallback(
    (rowIdx: number, colIdx: number, initialDraft?: string) => {
      const item = processedRows[rowIdx];
      const dc = displayColumns[colIdx];
      if (!item || !dc || dc.isGroupSummary || !dc.column) return;
      if (dc.column.sourceType !== 'manual') return;
      if (isGradesLocked) {
        onRequestUnlock();
        return;
      }
      const existing = item.row.cellsByColumnId[dc.column.id];
      setEditingCell({
        rowIdx,
        colIdx,
        studentId: item.row.student.id,
        columnId: dc.column.id,
        draft:
          initialDraft !== undefined
            ? initialDraft
            : existing?.score !== null && existing?.score !== undefined
            ? String(existing.score)
            : '',
        error: null,
      });
    },
    [processedRows, displayColumns, isGradesLocked, onRequestUnlock]
  );

  const commitActiveEdit = useCallback(
    async (moveDirection?: 'down' | 'right' | 'left') => {
      if (!editingCell) return;
      const item = processedRows[editingCell.rowIdx];
      const dc = displayColumns[editingCell.colIdx];
      if (!item || !dc?.column) {
        setEditingCell(null);
        return;
      }
      const raw = editingCell.draft.trim().replace(',', '.');
      let parsed: number | null = null;
      if (raw !== '') {
        const num = Number(raw);
        if (!Number.isFinite(num) || num < 0 || num > dc.column.maxPoints) {
          setEditingCell((prev) =>
            prev
              ? {
                  ...prev,
                  error: t('penilaian.state.invalidScore', { max: dc.column!.maxPoints }),
                }
              : null
          );
          return;
        }
        parsed = Math.round(num * 100) / 100;
      }

      const prevScore = item.row.cellsByColumnId[dc.column.id]?.score ?? null;
      const nextRowIdx =
        moveDirection === 'down'
          ? Math.min(processedRows.length - 1, editingCell.rowIdx + 1)
          : editingCell.rowIdx;
      const nextColIdx =
        moveDirection === 'right'
          ? Math.min(displayColumns.length - 1, editingCell.colIdx + 1)
          : moveDirection === 'left'
          ? Math.max(0, editingCell.colIdx - 1)
          : editingCell.colIdx;

      setEditingCell(null);
      setFocusedCell({ rowIdx: nextRowIdx, colIdx: nextColIdx });
      ensureCellVisible(nextRowIdx, nextColIdx);

      if (parsed !== prevScore) {
        await onCommitManualScore(dc.column, item.row, parsed);
      }
    },
    [editingCell, processedRows, displayColumns, t, ensureCellVisible, onCommitManualScore]
  );

  // Keyboard navigation on grid cells (Arrows, Enter, Tab, Alt+Left/Right resize)
  const handleCellKeyDown = useCallback(
    (e: React.KeyboardEvent, rowIdx: number, colIdx: number, dc: OrderedGridDisplayColumn) => {
      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !dc.isGroupSummary) {
        e.preventDefault();
        const delta = e.key === 'ArrowLeft' ? -8 : 8;
        const curW = prefs.widths[dc.id] ?? COL_DEFAULT_WIDTH;
        updatePrefs((prev) => ({
          ...prev,
          widths: { ...prev.widths, [dc.id]: clampColumnWidth(curW + delta, false) },
        }));
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const nextC = Math.min(displayColumns.length - 1, colIdx + 1);
        setFocusedCell({ rowIdx, colIdx: nextC });
        ensureCellVisible(rowIdx, nextC);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const nextC = Math.max(0, colIdx - 1);
        setFocusedCell({ rowIdx, colIdx: nextC });
        ensureCellVisible(rowIdx, nextC);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextR = Math.min(processedRows.length - 1, rowIdx + 1);
        setFocusedCell({ rowIdx: nextR, colIdx });
        ensureCellVisible(nextR, colIdx);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const nextR = Math.max(0, rowIdx - 1);
        setFocusedCell({ rowIdx: nextR, colIdx });
        ensureCellVisible(nextR, colIdx);
      } else if (e.key === 'Enter' || e.key === 'F2') {
        e.preventDefault();
        if (e.key === 'Enter' && !dc.isGroupSummary && dc.column) {
          const row = processedRows[rowIdx]?.row;
          const cell = row?.cellsByColumnId[dc.column.id];
          if (row && dc.column.sourceId && isLiveAttemptCellLinkable(dc.column, cell)) {
            onOpenLiveAttempt(dc.column.sourceId, row.student.id);
            return;
          }
          if (isSubmissionCellLinkable(dc.column, cell) && dc.column.sourceId && cell?.submissionId) {
            onOpenSubmission(dc.column.sourceId, cell.submissionId);
            return;
          }
        }
        beginCellEdit(rowIdx, colIdx);
      } else if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (!dc.isGroupSummary && dc.column?.sourceType === 'manual') {
          e.preventDefault();
          beginCellEdit(rowIdx, colIdx, e.key);
        }
      }
    },
    [
      prefs.widths,
      updatePrefs,
      displayColumns.length,
      processedRows,
      ensureCellVisible,
      beginCellEdit,
      onOpenSubmission,
      onOpenLiveAttempt,
    ]
  );

  // Focus active cell DOM node when keyboard focus shifts
  useEffect(() => {
    if (!focusedCell || editingCell) return;
    const selector = `[data-grid-cell="${focusedCell.rowIdx}:${focusedCell.colIdx}"]`;
    const el = scrollContainerRef.current?.querySelector<HTMLElement>(selector);
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
    }
  }, [focusedCell, editingCell]);

  // Grid-level shortcut: press F while grid has focus to toggle Expand mode
  const handleGridContainerKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (editingCell) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          target.closest('[data-penilaian-popover]'))
      ) {
        return;
      }
      if (
        (e.key === 'f' || e.key === 'F') &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        onToggleExpanded
      ) {
        e.preventDefault();
        onToggleExpanded();
      }
    },
    [editingCell, onToggleExpanded]
  );

  // Imperative handle so PenilaianWorkspace coordinates Esc precedence and focus transfer cleanly
  useImperativeHandle(
    ref,
    () => ({
      hasActiveEditorOrPopover: () =>
        Boolean(
          editingCell ||
            filterPopoverOpen ||
            settingsPopoverOpen ||
            openHeaderMenuColId ||
            openSummaryMenu ||
            openSortMenu ||
            jumpOpen
        ),
      closeActivePopover: () => {
        if (
          filterPopoverOpen ||
          settingsPopoverOpen ||
          openHeaderMenuColId ||
          openSummaryMenu ||
          openSortMenu ||
          jumpOpen
        ) {
          setFilterPopoverOpen(false);
          setSettingsPopoverOpen(false);
          setOpenHeaderMenuColId(null);
          setOpenSummaryMenu(false);
          setOpenSortMenu(null);
          setJumpOpen(false);
          return true;
        }
        return false;
      },
      focusGridCell: () => {
        // Never discard an active inline cell edit when entering focus mode
        if (editingCell) return;
        const target = focusedCell ?? (processedRows.length > 0 && displayColumns.length > 0 ? { rowIdx: 0, colIdx: 0 } : null);
        if (target) {
          setFocusedCell(target);
          const selector = `[data-grid-cell="${target.rowIdx}:${target.colIdx}"]`;
          const el = scrollContainerRef.current?.querySelector<HTMLElement>(selector);
          if (el) {
            el.focus({ preventScroll: true });
            return;
          }
        }
        scrollContainerRef.current?.focus({ preventScroll: true });
      },
    }),
    [
      editingCell,
      filterPopoverOpen,
      settingsPopoverOpen,
      openHeaderMenuColId,
      openSummaryMenu,
      openSortMenu,
      jumpOpen,
      focusedCell,
      processedRows.length,
      displayColumns.length,
    ]
  );

  const sourceIcon = (col: ResolvedGradebookColumn) => {
    if (col.sourceType === 'assignment') {
      return <BookOpen className="w-3 h-3 text-[var(--brand-text)] shrink-0" />;
    }
    if (col.sourceType === 'live_session') {
      return <Radio className="w-3 h-3 text-[var(--semantic-info)] shrink-0" />;
    }
    if (col.sourceType === 'attendance') {
      return <UserCheck className="w-3 h-3 text-[var(--semantic-success)] shrink-0" />;
    }
    return <PenLine className="w-3 h-3 text-[var(--text-ink-3)] shrink-0" />;
  };

  const sourceShortTag = (col: ResolvedGradebookColumn) => {
    if (col.sourceType === 'assignment') return t('penilaian.grid.sourceAssignment');
    if (col.sourceType === 'live_session') return t('penilaian.grid.sourceLive');
    if (col.sourceType === 'attendance') return t('penilaian.grid.sourceAttendance');
    return t('penilaian.grid.sourceManual');
  };

  const visibleMiddleCols = displayColumns.slice(colWindow.startCol, colWindow.endCol);
  const visibleRows = processedRows.slice(rowWindow.startIndex, rowWindow.endIndex);

  const toggleBandCollapsed = (bandKey: string) => {
    setCollapsedBands((prev) => {
      const next = new Set(prev);
      if (next.has(bandKey)) next.delete(bandKey);
      else next.add(bandKey);
      return next;
    });
  };

  const statusChips: { id: PenilaianStatusFilter; label: string }[] = [
    { id: 'all', label: t('penilaian.toolbar.statusAll') },
    { id: 'ungraded', label: t('penilaian.toolbar.statusUngraded') },
    { id: 'incomplete', label: t('penilaian.toolbar.statusIncomplete') },
    { id: 'complete', label: t('penilaian.toolbar.statusComplete') },
    { id: 'published', label: t('penilaian.toolbar.statusPublished') },
  ];

  const preUasChips: { id: 'all' | 'eligible' | 'missing'; label: string }[] = [
    { id: 'all', label: t('penilaian.preUas.filterAll') },
    { id: 'eligible', label: t('penilaian.preUas.filterEligible') },
    { id: 'missing', label: t('penilaian.preUas.filterMissing') },
  ];

  const activeFilterCount =
    (statusFilter !== 'all' ? 1 : 0) +
    (preUasFilter !== 'all' ? 1 : 0) +
    Object.keys(columnFilters).length +
    (sectionSelection !== 'all' ? 1 : 0);

  const hasFilters = Boolean(searchQuery.trim()) || activeFilterCount > 0;

  const activeStatusLabel =
    statusFilter !== 'all'
      ? statusChips.find((chip) => chip.id === statusFilter)?.label ?? ''
      : preUasFilter !== 'all'
        ? preUasChips.find((chip) => chip.id === preUasFilter)?.label ?? ''
        : '';

  const activeSettingsCount =
    (emptyCellMode === 'zero' ? 1 : 0) +
    (onlyNeedsGradingCols ? 1 : 0) +
    (visibleColumns.length < columns.length ? 1 : 0);

  const clearAllFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setPreUasFilter('all');
    setColumnFilters({});
    onSectionChange('all');
  };

  return (
    <div
      className={
        isExpanded
          ? 'flex-1 min-h-0 flex flex-col gap-2 px-3 pt-2.5 pb-3'
          : 'space-y-2.5'
      }
    >
      {/* Compact single-row toolbar */}
      <div
        className={
          isExpanded
            ? 'shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2'
            : 'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Left: Search + Filter popover + Quick reset chip */}
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('penilaian.toolbar.searchPlaceholder')}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
            </div>

            {/* Filter popover trigger right next to search */}
            <div className="relative" data-penilaian-popover>
              <button
                type="button"
                onClick={() => {
                  setSettingsPopoverOpen(false);
                  setOpenHeaderMenuColId(null);
                  setOpenSummaryMenu(false);
                  setOpenSortMenu(null);
                  setJumpOpen(false);
                  setFilterPopoverOpen((v) => !v);
                }}
                aria-expanded={filterPopoverOpen}
                aria-haspopup="menu"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                  activeFilterCount > 0 || filterPopoverOpen
                    ? 'border-[var(--brand-action)]/40 bg-[var(--brand-tint)] text-[var(--brand-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:border-[var(--border-strong)]'
                }`}
              >
                <Filter className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('penilaian.toolbar.filterBtn')}</span>
                {activeFilterCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand-action)] text-white font-mono tabular-nums text-[10.5px] leading-none">
                    {activeFilterCount}
                  </span>
                )}
              </button>

              <AnimatedPopover
                open={filterPopoverOpen}
                placement="bottom-left"
                role="menu"
                ariaLabel={t('penilaian.toolbar.filterStatusTitle')}
                className="absolute left-0 mt-1.5 w-56 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-40 p-2 space-y-1"
              >
                  <div className="flex items-center justify-between px-2 py-1">
                    <span className="text-[11px] font-semibold text-[var(--text-ink-2)]">
                      {t('penilaian.toolbar.filterStatusTitle')}
                    </span>
                    {(statusFilter !== 'all' || preUasFilter !== 'all') && (
                      <button
                        type="button"
                        onClick={() => {
                          setStatusFilter('all');
                          setPreUasFilter('all');
                          setFilterPopoverOpen(false);
                        }}
                        className="text-[11px] font-medium text-[var(--brand-text)] hover:underline"
                      >
                        {t('penilaian.toolbar.filterReset')}
                      </button>
                    )}
                  </div>
                  <div className="space-y-0.5">
                    {statusChips.map((chip) => {
                      const active = statusFilter === chip.id;
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          onClick={() => {
                            setStatusFilter(chip.id);
                            setFilterPopoverOpen(false);
                          }}
                          className={`w-full px-2.5 py-1.5 rounded-lg text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-medium'
                              : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
                          }`}
                        >
                          <span className="truncate">{chip.label}</span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                  {preUasSummary.totalCount > 0 && (
                    <>
                      <div className="my-1 border-t border-[var(--border-subtle)]" />
                      <div className="px-2 py-1 text-[11px] font-semibold text-[var(--text-ink-2)]">
                        {t('penilaian.preUas.filterTitle')}
                      </div>
                      <div className="space-y-0.5">
                        {preUasChips.map((chip) => {
                          const active = preUasFilter === chip.id;
                          return (
                            <button
                              key={chip.id}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              onClick={() => {
                                setPreUasFilter(chip.id);
                                setFilterPopoverOpen(false);
                              }}
                              className={`w-full px-2.5 py-1.5 rounded-lg text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                                active
                                  ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-medium'
                                  : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
                              }`}
                            >
                              <span className="truncate">{chip.label}</span>
                              {active && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
              </AnimatedPopover>
            </div>

            {/* Quick reset chip when any filter is active */}
            {hasFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                title={t('penilaian.state.clearFilters')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--brand-action)]/30 bg-[var(--brand-tint)]/75 text-xs font-medium text-[var(--brand-text)] hover:bg-[var(--brand-tint)] whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
              >
                <span className="max-w-[140px] truncate">
                  {activeFilterCount === 1 && (statusFilter !== 'all' || preUasFilter !== 'all') && !searchQuery.trim()
                    ? activeStatusLabel
                    : activeFilterCount > 1
                    ? t('penilaian.toolbar.activeFiltersCount', { count: activeFilterCount })
                    : t('penilaian.state.clearFilters')}
                </span>
                <X className="w-3 h-3 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Right: Header height toggle + Unified Settings popover + Expand */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                updatePrefs((p) => ({ ...p, expandedHeaders: !p.expandedHeaders }))
              }
              aria-pressed={prefs.expandedHeaders}
              title={t('penilaian.toolbar.expandedHeadersHint')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                prefs.expandedHeaders
                  ? 'border-[var(--brand-action)]/45 bg-[var(--brand-tint)] text-[var(--brand-text)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:border-[var(--border-strong)]'
              }`}
            >
              <WrapText className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('penilaian.toolbar.expandedHeaders')}</span>
            </button>

            <div className="relative" data-penilaian-popover>
              <button
                type="button"
                onClick={() => {
                  setFilterPopoverOpen(false);
                  setOpenHeaderMenuColId(null);
                  setOpenSummaryMenu(false);
                  setOpenSortMenu(null);
                  setJumpOpen(false);
                  setSettingsPopoverOpen((v) => !v);
                }}
                aria-expanded={settingsPopoverOpen}
                aria-haspopup="dialog"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                  settingsPopoverOpen || emptyCellMode === 'zero' || activeSettingsCount > 0
                    ? 'border-[var(--brand-action)]/35 bg-[var(--brand-tint)]/65 text-[var(--brand-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:border-[var(--border-strong)]'
                }`}
              >
                <Settings className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('penilaian.toolbar.settingsBtn')}</span>
                {activeSettingsCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand-action)] text-white font-mono tabular-nums text-[10.5px] leading-none">
                    {activeSettingsCount}
                  </span>
                )}
              </button>

              <AnimatedPopover
                open={settingsPopoverOpen}
                placement="bottom-right"
                role="dialog"
                ariaLabel={t('penilaian.toolbar.settingsTitle')}
                className="absolute right-0 mt-1.5 w-[340px] max-w-[calc(100vw-2rem)] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-40 overflow-hidden"
              >
                  {/* Section 1: Jump to column */}
                  <div className="p-3.5 space-y-2">
                    <span className="text-[11px] font-semibold text-[var(--text-ink-2)] block">
                      {t('penilaian.toolbar.settingsJumpLabel')}
                    </span>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={jumpQuery}
                        onFocus={() => setJumpOpen(true)}
                        onChange={(e) => {
                          setJumpQuery(e.target.value);
                          setJumpOpen(true);
                        }}
                        placeholder={t('penilaian.toolbar.jumpColumnPlaceholder')}
                        className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                      />
                    </div>
                    {(jumpOpen || jumpQuery.trim().length > 0) && visibleColumns.length > 0 && (
                      <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1 max-h-36 overflow-y-auto">
                        {jumpMatches.length === 0 ? (
                          <p className="px-2.5 py-1.5 text-xs text-[var(--text-ink-3)]">
                            {t('penilaian.toolbar.jumpNoMatch')}
                          </p>
                        ) : (
                          jumpMatches.map((col) => {
                            const meta = bandHeaderTitleMap.get(col.id);
                            const formattedDue = formatColumnDueDate(col.dueDate, locale);
                            const jumpTooltip = [
                              col.title,
                              formattedDue
                                ? t('penilaian.grid.dueShort', { date: formattedDue })
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ');
                            return (
                              <button
                                key={col.id}
                                type="button"
                                title={jumpTooltip}
                                onClick={() => handleJumpToColumn(col)}
                                className="w-full px-2.5 py-1.5 text-left text-xs hover:bg-[var(--bg-surface-2)] flex items-center justify-between gap-2"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    {meta?.showGroupNumber && (
                                      <span className="shrink-0 whitespace-nowrap px-1 py-0.5 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] font-mono tabular-nums text-[9.5px] font-semibold leading-none text-[var(--text-ink-2)]">
                                        #{meta.orderInGroup}
                                      </span>
                                    )}
                                    <span className="truncate font-medium text-[var(--text-ink)]">
                                      {col.title}
                                    </span>
                                  </div>
                                  {formattedDue && (
                                    <span className="block truncate text-[10.5px] text-[var(--text-ink-3)] mt-0.5">
                                      {t('penilaian.grid.dueShort', { date: formattedDue })}
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10.5px] font-mono tabular-nums text-[var(--text-ink-3)] shrink-0">
                                  {col.weight ? `${col.weight}%` : `/${col.maxPoints}`}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>

                  {/* Section 2: Calculation & display toggles */}
                  <div className="px-3.5 py-3 border-t border-[var(--border-subtle)] space-y-2.5">
                    <span className="text-[11px] font-semibold text-[var(--text-ink-2)] block">
                      {t('penilaian.toolbar.settingsDisplayTitle')}
                    </span>

                    {/* Empty cells rule */}
                    <div
                      className="flex items-center justify-between gap-2"
                      title={isGradesLocked ? t('penilaian.emptyMode.disabledLocked') : undefined}
                    >
                      <span className="text-xs text-[var(--text-ink)] whitespace-nowrap">
                        {t('penilaian.emptyMode.label')}
                      </span>
                      <div
                        role="group"
                        aria-label={t('penilaian.emptyMode.label')}
                        className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-0.5 shrink-0"
                      >
                        {(['skip', 'zero'] as const).map((mode) => {
                          const active = emptyCellMode === mode;
                          const disabled = !onEmptyCellModeChange || isGradesLocked;
                          return (
                            <button
                              key={mode}
                              type="button"
                              aria-pressed={active}
                              disabled={disabled}
                              title={
                                mode === 'skip'
                                  ? t('penilaian.emptyMode.hintSkip')
                                  : t('penilaian.emptyMode.hintZero')
                              }
                              onClick={() => {
                                if (!active) onEmptyCellModeChange?.(mode);
                              }}
                              className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                                active
                                  ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                                  : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                              }`}
                            >
                              {mode === 'skip'
                                ? t('penilaian.emptyMode.skip')
                                : t('penilaian.emptyMode.zero')}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Density toggle */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-[var(--text-ink)] whitespace-nowrap">
                        {t('penilaian.toolbar.densityLabel')}
                      </span>
                      <div
                        role="group"
                        aria-label={t('penilaian.toolbar.densityLabel')}
                        className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-0.5 shrink-0"
                      >
                        <button
                          type="button"
                          aria-pressed={prefs.density === 'comfortable'}
                          onClick={() => updatePrefs((p) => ({ ...p, density: 'comfortable' }))}
                          className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                            prefs.density === 'comfortable'
                              ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                              : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                          }`}
                        >
                          {t('penilaian.toolbar.densityComfortable')}
                        </button>
                        <button
                          type="button"
                          aria-pressed={prefs.density === 'compact'}
                          onClick={() => updatePrefs((p) => ({ ...p, density: 'compact' }))}
                          className={`px-2 py-1 rounded-md text-[11px] font-medium whitespace-nowrap transition-colors ${
                            prefs.density === 'compact'
                              ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                              : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                          }`}
                        >
                          {t('penilaian.toolbar.densityCompact')}
                        </button>
                      </div>
                    </div>

                    {/* Expanded column headers toggle */}
                    <label
                      title={t('penilaian.toolbar.expandedHeadersHint')}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink-2)] cursor-pointer hover:text-[var(--text-ink)]"
                    >
                      <span>{t('penilaian.toolbar.expandedHeaders')}</span>
                      <input
                        type="checkbox"
                        checked={prefs.expandedHeaders}
                        onChange={(e) =>
                          updatePrefs((p) => ({ ...p, expandedHeaders: e.target.checked }))
                        }
                        className="accent-[var(--brand-action)]"
                      />
                    </label>

                    {/* Only columns needing grading toggle */}
                    <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink-2)] cursor-pointer hover:text-[var(--text-ink)]">
                      <span>{t('penilaian.toolbar.onlyNeedsGrading')}</span>
                      <input
                        type="checkbox"
                        checked={onlyNeedsGradingCols}
                        onChange={(e) => setOnlyNeedsGradingCols(e.target.checked)}
                        className="accent-[var(--brand-action)]"
                      />
                    </label>
                  </div>

                  {/* Section 3: Column order & visibility (synced with Komponen) */}
                  <div className="px-3.5 py-3 border-t border-[var(--border-subtle)] space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-semibold text-[var(--text-ink-2)] block">
                          {t('penilaian.toolbar.settingsColumnsTitle')}
                        </span>
                        <span className="text-[10.5px] text-[var(--text-ink-3)]">
                          {t('penilaian.toolbar.reorderSyncedHint')}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={resetAllWidths}
                          title={t('penilaian.colMenu.resetWidths')}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--brand-text)] hover:underline shrink-0"
                        >
                          <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span>{t('penilaian.colMenu.resetWidths')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOnlyNeedsGradingCols(false);
                            setCollapsedBands(new Set());
                            updatePrefs((p) => ({
                              ...p,
                              hiddenIds: [],
                              order: [],
                              collapsedGroups: [],
                            }));
                          }}
                          className="text-[11px] font-medium text-[var(--brand-text)] hover:underline shrink-0"
                        >
                          {t('penilaian.toolbar.showAllColumns')}
                        </button>
                      </div>
                    </div>

                    <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5">
                      {komponenModel.mainItems.map((item, idx) => {
                        const memberIds = item.columns.map((c) => c.id);
                        const visibleCount = memberIds.filter((id) => !hiddenSet.has(id)).length;
                        const allVisible = visibleCount === memberIds.length;
                        const isExpandedGroup = Boolean(expandedPopoverGroups[item.key]);
                        const isDragOver = dragOverMainKey === item.key && dragMainKey !== item.key;

                        return (
                          <div
                            key={item.key}
                            className={`rounded-xl border transition-colors ${
                              isDragOver
                                ? 'border-[var(--brand-action)] bg-[var(--brand-tint)]/35'
                                : 'border-transparent hover:bg-[var(--bg-surface-2)]/70'
                            }`}
                          >
                            <div
                              draggable={Boolean(onReorderMainItems)}
                              onDragStart={() => setDragMainKey(item.key)}
                              onDragOver={(e) => {
                                if (!dragMainKey || dragMainKey === item.key) return;
                                e.preventDefault();
                                setDragOverMainKey(item.key);
                              }}
                              onDragLeave={() => {
                                if (dragOverMainKey === item.key) setDragOverMainKey(null);
                              }}
                              onDrop={() => {
                                if (dragMainKey && dragMainKey !== item.key && onReorderMainItems) {
                                  void onReorderMainItems(dragMainKey, item.key);
                                }
                                setDragMainKey(null);
                                setDragOverMainKey(null);
                              }}
                              onDragEnd={() => {
                                setDragMainKey(null);
                                setDragOverMainKey(null);
                              }}
                              className="px-2 py-1.5 flex items-center justify-between gap-1.5 text-xs"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {onReorderMainItems && (
                                  <span
                                    title={t('penilaian.toolbar.dragToReorder')}
                                    className="cursor-grab text-[var(--text-ink-3)] shrink-0"
                                  >
                                    <GripVertical className="w-3.5 h-3.5" />
                                  </span>
                                )}
                                <input
                                  type="checkbox"
                                  checked={allVisible}
                                  onChange={() => toggleColumnsVisibility(memberIds, !allVisible)}
                                  aria-label={item.title}
                                  className="accent-[var(--brand-action)]"
                                />
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: item.color }}
                                  aria-hidden="true"
                                />
                                <span className="truncate font-medium text-[var(--text-ink)]">
                                  {item.title}
                                </span>
                                <span className="font-mono tabular-nums text-[10.5px] text-[var(--text-ink-3)] shrink-0">
                                  {formatWeightNumber(item.weight)}%
                                </span>
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0">
                                {item.isGroup && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedPopoverGroups((prev) => ({
                                        ...prev,
                                        [item.key]: !prev[item.key],
                                      }))
                                    }
                                    aria-expanded={isExpandedGroup}
                                    aria-label={
                                      isExpandedGroup
                                        ? t('penilaian.komponen.collapseGroup')
                                        : t('penilaian.komponen.expandGroup')
                                    }
                                    className="p-1 rounded hover:bg-[var(--bg-surface)] text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                                  >
                                    {isExpandedGroup ? (
                                      <ChevronDown className="w-3 h-3" />
                                    ) : (
                                      <ChevronRight className="w-3 h-3" />
                                    )}
                                  </button>
                                )}
                                {onReorderMainItems && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => {
                                        const prevItem = komponenModel.mainItems[idx - 1];
                                        if (prevItem) void onReorderMainItems(item.key, prevItem.key);
                                      }}
                                      aria-label={t('penilaian.komponen.moveUp')}
                                      className="p-1 rounded hover:bg-[var(--bg-surface)] text-[var(--text-ink-3)] disabled:opacity-25"
                                    >
                                      <ArrowUp className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={idx === komponenModel.mainItems.length - 1}
                                      onClick={() => {
                                        const nextItem = komponenModel.mainItems[idx + 1];
                                        if (nextItem) void onReorderMainItems(item.key, nextItem.key);
                                      }}
                                      aria-label={t('penilaian.komponen.moveDown')}
                                      className="p-1 rounded hover:bg-[var(--bg-surface)] text-[var(--text-ink-3)] disabled:opacity-25"
                                    >
                                      <ArrowDown className="w-3 h-3" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            {/* Expandable sub-item ordering for multi-column groups (e.g. Tugas -> TP1..TP6) */}
                            {item.isGroup && isExpandedGroup && (
                              <div className="pl-7 pr-2 pb-1.5 space-y-0.5 border-t border-[var(--border-subtle)]/60 pt-1">
                                {item.columns.map((subCol, subIdx) => {
                                  const subVisible = !hiddenSet.has(subCol.id);
                                  const isSubOver =
                                    dragOverSubId === subCol.id &&
                                    dragSubItem?.groupKey === item.key &&
                                    dragSubItem.colId !== subCol.id;
                                  return (
                                    <div
                                      key={subCol.id}
                                      draggable={Boolean(onReorderGroupSubItems)}
                                      onDragStart={() =>
                                        setDragSubItem({ groupKey: item.key, colId: subCol.id })
                                      }
                                      onDragOver={(e) => {
                                        if (
                                          !dragSubItem ||
                                          dragSubItem.groupKey !== item.key ||
                                          dragSubItem.colId === subCol.id
                                        ) {
                                          return;
                                        }
                                        e.preventDefault();
                                        setDragOverSubId(subCol.id);
                                      }}
                                      onDragLeave={() => {
                                        if (dragOverSubId === subCol.id) setDragOverSubId(null);
                                      }}
                                      onDrop={() => {
                                        if (
                                          dragSubItem &&
                                          dragSubItem.groupKey === item.key &&
                                          dragSubItem.colId !== subCol.id &&
                                          onReorderGroupSubItems
                                        ) {
                                          void onReorderGroupSubItems(
                                            item.key,
                                            dragSubItem.colId,
                                            subCol.id
                                          );
                                        }
                                        setDragSubItem(null);
                                        setDragOverSubId(null);
                                      }}
                                      onDragEnd={() => {
                                        setDragSubItem(null);
                                        setDragOverSubId(null);
                                      }}
                                      className={`px-1.5 py-1 rounded-lg flex items-center justify-between gap-1.5 text-[11.5px] ${
                                        isSubOver
                                          ? 'bg-[var(--brand-tint)]/50 ring-1 ring-[var(--brand-action)]'
                                          : 'hover:bg-[var(--bg-surface)]'
                                      }`}
                                    >
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        {onReorderGroupSubItems && (
                                          <span className="cursor-grab text-[var(--text-ink-3)] shrink-0">
                                            <GripVertical className="w-3 h-3" />
                                          </span>
                                        )}
                                        <input
                                          type="checkbox"
                                          checked={subVisible}
                                          onChange={() =>
                                            toggleColumnsVisibility([subCol.id], !subVisible)
                                          }
                                          aria-label={subCol.title}
                                          className="accent-[var(--brand-action)]"
                                        />
                                        <span className="truncate text-[var(--text-ink-2)]">
                                          {subCol.title}
                                        </span>
                                      </div>
                                      {onReorderGroupSubItems && (
                                        <div className="flex items-center gap-0.5 shrink-0">
                                          <button
                                            type="button"
                                            disabled={subIdx === 0}
                                            onClick={() => {
                                              const prevSub = item.columns[subIdx - 1];
                                              if (prevSub) {
                                                void onReorderGroupSubItems(
                                                  item.key,
                                                  subCol.id,
                                                  prevSub.id
                                                );
                                              }
                                            }}
                                            aria-label={t('penilaian.komponen.moveUp')}
                                            className="p-0.5 rounded hover:bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] disabled:opacity-25"
                                          >
                                            <ArrowUp className="w-2.5 h-2.5" />
                                          </button>
                                          <button
                                            type="button"
                                            disabled={subIdx === item.columns.length - 1}
                                            onClick={() => {
                                              const nextSub = item.columns[subIdx + 1];
                                              if (nextSub) {
                                                void onReorderGroupSubItems(
                                                  item.key,
                                                  subCol.id,
                                                  nextSub.id
                                                );
                                              }
                                            }}
                                            aria-label={t('penilaian.komponen.moveDown')}
                                            className="p-0.5 rounded hover:bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] disabled:opacity-25"
                                          >
                                            <ArrowDown className="w-2.5 h-2.5" />
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {komponenModel.bonusItems.length > 0 && (
                        <div className="pt-1.5 mt-1.5 border-t border-[var(--border-subtle)] space-y-1">
                          {komponenModel.bonusItems.map((bonus) => {
                            const isVisible = !hiddenSet.has(bonus.column.id);
                            return (
                              <label
                                key={bonus.key}
                                className="px-2 py-1.5 rounded-xl hover:bg-[var(--bg-surface-2)]/70 flex items-center justify-between gap-2 text-xs cursor-pointer"
                              >
                                <span className="flex items-center gap-1.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={isVisible}
                                    onChange={() =>
                                      toggleColumnsVisibility([bonus.column.id], !isVisible)
                                    }
                                    className="accent-[var(--brand-action)]"
                                  />
                                  <span
                                    className="w-2 h-2 rounded-full shrink-0"
                                    style={{ backgroundColor: bonus.color }}
                                    aria-hidden="true"
                                  />
                                  <span className="truncate font-medium text-[var(--text-ink)]">
                                    {bonus.title}
                                  </span>
                                </span>
                                <span className="font-mono tabular-nums text-[10.5px] font-semibold text-[var(--semantic-success)] shrink-0">
                                  +{formatWeightNumber(bonus.maxBonus)}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
              </AnimatedPopover>
            </div>

            {/* Expand / Exit full view toggle button */}
            {onToggleExpanded && (
              <button
                ref={expandButtonRef}
                type="button"
                onClick={onToggleExpanded}
                aria-label={
                  isExpanded
                    ? t('penilaian.toolbar.exitExpandBtn')
                    : t('penilaian.toolbar.expandBtn')
                }
                aria-pressed={isExpanded}
                title={
                  isExpanded
                    ? t('penilaian.toolbar.exitExpandBtn')
                    : t('penilaian.toolbar.expandBtn')
                }
                className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-colors ${
                  isExpanded
                    ? 'border-[var(--brand-action)]/45 bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)]'
                }`}
              >
                {isExpanded ? (
                  <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Viewport-Bounded 2D-Virtualized Grid Frame */}
      <div
        ref={frameRef}
        className={`relative rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden flex flex-col ${
          isExpanded ? 'flex-1 min-h-0' : ''
        }`}
      >
        {/* Top mirror horizontal scrollbar (always synchronized with grid) */}
        <div
          ref={topMirrorRef}
          onScroll={handleMirrorScroll}
          aria-hidden="true"
          className="overflow-x-auto overflow-y-hidden h-3 bg-[var(--bg-surface-2)]/80 border-b border-[var(--border-subtle)] shrink-0"
        >
          <div style={{ width: `${totalTableWidth}px`, height: '1px' }} />
        </div>

        {/* Contextual Left / Right edge jump arrow buttons */}
        {canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollByStep(-1)}
            aria-label={t('penilaian.grid.scrollLeft')}
            title={t('penilaian.grid.scrollLeft')}
            style={{
              left: `${frozenWidth + 8}px`,
              top: `${Math.max(40, Math.round(stickyHeaderHeight / 2) + 6)}px`,
            }}
            className="absolute z-30 w-7 h-7 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 shadow-md flex items-center justify-center text-[var(--text-ink)] hover:border-[var(--brand-action)] hover:text-[var(--brand-text)] transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        )}
        {canScrollRight && (
          <button
            type="button"
            onClick={() => scrollByStep(1)}
            aria-label={t('penilaian.grid.scrollRight')}
            title={t('penilaian.grid.scrollRight')}
            style={{
              right: `${pinnedRightWidth + 8}px`,
              top: `${Math.max(40, Math.round(stickyHeaderHeight / 2) + 6)}px`,
            }}
            className="absolute z-30 w-7 h-7 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 shadow-md flex items-center justify-center text-[var(--text-ink)] hover:border-[var(--brand-action)] hover:text-[var(--brand-text)] transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}

        {/* Live column resize vertical guide */}
        {resizeGuideX !== null && (
          <div
            aria-hidden="true"
            style={{ left: `${resizeGuideX}px` }}
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-[var(--brand-action)] z-40"
          />
        )}

        {/* Main Bounded Scroll Viewport */}
        <div
          ref={scrollContainerRef}
          onScroll={handleMainScroll}
          onWheel={handleGridWheel}
          onKeyDown={handleGridContainerKeyDown}
          tabIndex={-1}
          role="grid"
          aria-rowcount={processedRows.length + 1}
          aria-colcount={displayColumns.length + 5}
          aria-label={t('penilaian.grid.caption', { course: `${course.code} ${course.title}` })}
          className={
            isExpanded
              ? 'relative flex-1 min-h-0 overflow-auto focus:outline-none'
              : 'relative overflow-auto max-h-[calc(100vh-340px)] min-h-[340px] focus:outline-none'
          }
          style={{ scrollbarGutter: 'stable' }}
        >
          <span className="sr-only">
            {t('penilaian.grid.caption', { course: `${course.code} ${course.title}` })}
          </span>

          <div style={{ width: `${totalTableWidth}px`, minWidth: '100%' }}>
            {/* STICKY HEADER BLOCK (Kind Group Band + Column Headers) */}
            <div
              ref={stickyHeaderRef}
              onMouseDown={startHeaderPan}
              className={`sticky top-0 z-20 bg-[var(--bg-surface)] border-b border-[var(--border-strong)] select-none ${
                isPanning ? 'cursor-grabbing' : 'cursor-grab'
              }`}
            >
              {/* Row 1: Collapsible Kind Group Band */}
              {bands.length > 0 && (
                <div className="flex items-stretch h-7 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                  {/* Frozen Left Corner */}
                  <div
                    style={{ width: `${frozenWidth}px` }}
                    className={`sticky left-0 z-30 shrink-0 px-3 flex items-center bg-[var(--bg-surface-2)] border-r border-[var(--border-subtle)] ${
                      canScrollLeft ? 'shadow-[4px_0_10px_-4px_rgba(0,0,0,0.18)]' : ''
                    }`}
                  >
                    <span>
                      {processedRows.length} {t('penilaian.kpi.students')}
                    </span>
                  </div>

                  {/* Middle Component Bands (exact canonical Komponen order) */}
                  <div className="flex items-stretch shrink-0" style={{ width: `${colWindow.totalWidthPx}px` }}>
                    {bands.map((band) => {
                      const bandWidth = band.displayColumns.reduce((sum, dc) => {
                        const w = dc.isGroupSummary
                          ? GROUP_SUMMARY_COL_WIDTH
                          : clampColumnWidth(prefs.widths[dc.id] ?? COL_DEFAULT_WIDTH, false);
                        return sum + w;
                      }, 0);
                      const badgeText = band.isBonus
                        ? `+${formatWeightNumber(band.bonusMax ?? 5)}`
                        : band.weight !== null
                        ? `${formatWeightNumber(band.weight)}%`
                        : null;
                      const bandSharedPrefix = bandSharedPrefixMap.get(band.bandKey) ?? null;
                      const showBandPrefix =
                        !prefs.expandedHeaders &&
                        !band.collapsed &&
                        canShowBandSharedPrefix({
                          bandWidthPx: bandWidth,
                          groupTitle: band.title,
                          count: band.totalColumnsInGroup,
                          badgeText,
                          sharedPrefix: bandSharedPrefix,
                          isCollapsible: band.isCollapsible,
                        });
                      const collapsibleBandTitle = [
                        band.collapsed
                          ? t('penilaian.grid.groupExpand', {
                              group: band.title,
                              count: band.totalColumnsInGroup,
                            })
                          : t('penilaian.grid.groupCollapse', {
                              group: band.title,
                              count: band.totalColumnsInGroup,
                            }),
                        bandSharedPrefix,
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      const staticBandTitle = [band.title, bandSharedPrefix]
                        .filter(Boolean)
                        .join(' · ');

                      return (
                        <div
                          key={band.bandKey}
                          style={{ width: `${bandWidth}px` }}
                          className="shrink-0 px-2.5 flex items-center justify-between gap-1.5 border-r border-[var(--border-subtle)] overflow-hidden"
                        >
                          {band.isCollapsible ? (
                            <button
                              type="button"
                              onClick={() => toggleBandCollapsed(band.bandKey)}
                              title={collapsibleBandTitle}
                              className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold normal-case tracking-normal text-[var(--text-ink)] hover:text-[var(--brand-text)] truncate min-w-0"
                            >
                              {band.collapsed ? (
                                <ChevronRight className="w-3 h-3 shrink-0" />
                              ) : (
                                <ChevronDown className="w-3 h-3 shrink-0" />
                              )}
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: band.color }}
                                aria-hidden="true"
                              />
                              <span className={showBandPrefix ? 'shrink-0' : 'truncate'}>
                                {band.title}
                              </span>
                              <span className="font-mono text-[10px] text-[var(--text-ink-3)] shrink-0">
                                ({band.totalColumnsInGroup})
                              </span>
                              {showBandPrefix && bandSharedPrefix && (
                                <span className="text-[10.5px] font-medium text-[var(--text-ink-3)] truncate min-w-0">
                                  · {bandSharedPrefix}
                                </span>
                              )}
                            </button>
                          ) : (
                            <div
                              title={staticBandTitle}
                              className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold normal-case tracking-normal text-[var(--text-ink-2)] truncate min-w-0"
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: band.color }}
                                aria-hidden="true"
                              />
                              <span className={showBandPrefix ? 'shrink-0' : 'truncate'}>
                                {band.title}
                              </span>
                              {showBandPrefix && bandSharedPrefix && (
                                <span className="text-[10.5px] font-medium text-[var(--text-ink-3)] truncate min-w-0">
                                  · {bandSharedPrefix}
                                </span>
                              )}
                            </div>
                          )}
                          {badgeText && (
                            <span
                              className={`font-mono tabular-nums text-[10.5px] font-semibold shrink-0 ${
                                band.isBonus
                                  ? 'text-[var(--semantic-success)]'
                                  : 'text-[var(--text-ink-2)]'
                              }`}
                            >
                              {badgeText}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Right Summary Corner */}
                  <div
                    style={{ width: `${resultTotalWidth}px` }}
                    className={`${
                      prefs.rightPinned ? 'sticky right-0 ml-auto z-30' : ''
                    } shrink-0 px-3 flex items-center justify-between bg-[var(--bg-surface-2)] border-l border-[var(--border-subtle)] ${
                      prefs.rightPinned && canScrollRight
                        ? 'shadow-[-4px_0_10px_-4px_rgba(0,0,0,0.18)]'
                        : ''
                    }`}
                  >
                    <span>
                      {t('penilaian.grid.colFinal')}
                      {emptyZeroMarker}
                    </span>
                    <div className="relative" data-penilaian-popover>
                      <button
                        type="button"
                        onClick={() => setOpenSummaryMenu((v) => !v)}
                        aria-label={t('penilaian.action.more')}
                        className="p-0.5 rounded hover:bg-[var(--bg-surface)] text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                      >
                        {prefs.rightPinned ? (
                          <Pin className="w-3 h-3 text-[var(--brand-text)]" />
                        ) : (
                          <PinOff className="w-3 h-3" />
                        )}
                      </button>
                      <AnimatedPopover
                        open={openSummaryMenu}
                        placement="bottom-right"
                        role="menu"
                        ariaLabel={t('penilaian.action.more')}
                        className="absolute right-0 mt-1 w-60 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-50 py-1 text-xs normal-case tracking-normal font-normal text-[var(--text-ink)]"
                      >
                          <button
                            type="button"
                            onClick={() => {
                              updatePrefs((p) => ({ ...p, rightPinned: !p.rightPinned }));
                              setOpenSummaryMenu(false);
                            }}
                            className="w-full px-3 py-2 text-left hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                          >
                            {prefs.rightPinned ? (
                              <PinOff className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                            ) : (
                              <Pin className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                            )}
                            <span>
                              {prefs.rightPinned
                                ? t('penilaian.colMenu.unpinSummary')
                                : t('penilaian.colMenu.pinSummary')}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={equalizeAllWidths}
                            className="w-full px-3 py-2 text-left hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                          >
                            <Maximize2 className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                            <span>{t('penilaian.colMenu.equalizeWidths')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={resetAllWidths}
                            className="w-full px-3 py-2 text-left hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                            <span>{t('penilaian.colMenu.resetWidths')}</span>
                          </button>
                      </AnimatedPopover>
                    </div>
                  </div>
                </div>
              )}

              {/* Row 2: Column Headers */}
              <div
                style={{ height: `${columnHeaderHeight}px` }}
                className="flex items-stretch bg-[var(--bg-surface)]"
              >
                {/* Frozen Left Block: Student + Kelas headers (one sticky block) */}
                <div
                  style={{ width: `${frozenWidth}px` }}
                  className={`sticky left-0 z-30 shrink-0 flex items-stretch bg-[var(--bg-surface)] ${
                    canScrollLeft ? 'shadow-[4px_0_10px_-4px_rgba(0,0,0,0.18)]' : ''
                  }`}
                >
                  <div
                    role="columnheader"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                        e.preventDefault();
                        resizePinnedColumnByStep('student', e.key === 'ArrowLeft' ? -8 : 8);
                      }
                    }}
                    style={{ width: `${studentColWidth}px` }}
                    className="shrink-0 px-3 py-2 flex items-center justify-between bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] relative"
                  >
                    <span className="text-xs font-semibold text-[var(--text-ink)] truncate min-w-0">
                      {t('penilaian.grid.colStudent')}
                    </span>
                    <div className="mr-1.5">
                      <HeaderSortMenu
                        label={t('penilaian.grid.colStudent')}
                        open={openSortMenu === 'student'}
                        onOpenChange={(o) => setSortMenu('student', o)}
                        sortDir={sort.key === 'name' || sort.key === 'nim' ? sort.dir : null}
                        filterActive={searchQuery.trim() !== ''}
                        align="left"
                      >
                        <MenuSection title={t('penilaian.colSort.sortHeading')}>
                          <MenuItem active={isSortActive('name', 'asc')} onClick={() => pickSort('name', 'asc')}>
                            {t('penilaian.colSort.nameAsc')}
                          </MenuItem>
                          <MenuItem active={isSortActive('name', 'desc')} onClick={() => pickSort('name', 'desc')}>
                            {t('penilaian.colSort.nameDesc')}
                          </MenuItem>
                          <MenuItem active={isSortActive('nim', 'asc')} onClick={() => pickSort('nim', 'asc')}>
                            {t('penilaian.colSort.nimAsc')}
                          </MenuItem>
                          <MenuItem active={isSortActive('nim', 'desc')} onClick={() => pickSort('nim', 'desc')}>
                            {t('penilaian.colSort.nimDesc')}
                          </MenuItem>
                        </MenuSection>
                        <MenuSection title={t('penilaian.colSort.filterHeading')}>
                          <div className="px-3 pt-1 pb-2">
                            <input
                              type="search"
                              value={searchQuery}
                              onChange={(e) => setSearchQuery(e.target.value)}
                              placeholder={t('penilaian.colSort.searchStudent')}
                              aria-label={t('penilaian.colSort.searchStudent')}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                            />
                          </div>
                        </MenuSection>
                      </HeaderSortMenu>
                    </div>
                    <div
                      data-resize-handle
                      onMouseDown={(e) => startPinnedColumnResize(e, 'student', 1)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        autoFitPinnedColumn('student');
                      }}
                      title={t('penilaian.grid.resizeHandleTitle')}
                      className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[var(--brand-action)]/45 transition-colors"
                    />
                  </div>
                  <div
                    role="columnheader"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                        e.preventDefault();
                        resizePinnedColumnByStep('kelas', e.key === 'ArrowLeft' ? -8 : 8);
                      }
                    }}
                    style={{ width: `${kelasColWidth}px` }}
                    className="shrink-0 px-2 py-2 flex items-center gap-1 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] relative"
                  >
                    <span className="flex-1 min-w-0 text-xs font-semibold text-[var(--text-ink)] truncate">
                      {t('penilaian.grid.colClass')}
                    </span>
                    <div className="mr-1">
                      <HeaderSortMenu
                        label={t('penilaian.grid.colClass')}
                        open={openSortMenu === 'kelas'}
                        onOpenChange={(o) => setSortMenu('kelas', o)}
                        sortDir={sortDirFor('kelas')}
                        filterActive={sectionSelection !== 'all'}
                      >
                        <MenuSection title={t('penilaian.colSort.sortHeading')}>
                          <MenuItem active={isSortActive('kelas', 'asc')} onClick={() => pickSort('kelas', 'asc')}>
                            {t('penilaian.colSort.classAsc')}
                          </MenuItem>
                          <MenuItem active={isSortActive('kelas', 'desc')} onClick={() => pickSort('kelas', 'desc')}>
                            {t('penilaian.colSort.classDesc')}
                          </MenuItem>
                        </MenuSection>
                        <MenuSection title={t('penilaian.colSort.classHeading')}>
                          <MenuItem
                            active={sectionSelection === 'all'}
                            onClick={() => {
                              onSectionChange('all');
                              setOpenSortMenu(null);
                            }}
                            trailing={sectionCounts.total}
                          >
                            {t('penilaian.classAll')}
                          </MenuItem>
                          {sections.map((sec) => (
                            <MenuItem
                              key={sec.id}
                              active={sectionSelection === sec.id}
                              onClick={() => {
                                onSectionChange(sec.id);
                                setOpenSortMenu(null);
                              }}
                              trailing={sectionCounts.bySectionId[sec.id] ?? 0}
                            >
                              {sec.name}
                            </MenuItem>
                          ))}
                          {sectionCounts.unassigned > 0 && (
                            <MenuItem
                              active={sectionSelection === 'unassigned'}
                              onClick={() => {
                                onSectionChange('unassigned');
                                setOpenSortMenu(null);
                              }}
                              trailing={sectionCounts.unassigned}
                            >
                              {t('penilaian.classUnassigned')}
                            </MenuItem>
                          )}
                        </MenuSection>
                      </HeaderSortMenu>
                    </div>
                    <div
                      data-resize-handle
                      onMouseDown={(e) => startPinnedColumnResize(e, 'kelas', 1)}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        autoFitPinnedColumn('kelas');
                      }}
                      title={t('penilaian.grid.resizeHandleTitle')}
                      className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[var(--brand-action)]/45 transition-colors"
                    />
                  </div>
                </div>

                {/* Virtualized Middle Headers */}
                <div className="flex items-stretch shrink-0" style={{ width: `${colWindow.totalWidthPx}px` }}>
                  {colWindow.leftSpacerPx > 0 && (
                    <div style={{ width: `${colWindow.leftSpacerPx}px` }} className="shrink-0" />
                  )}

                  {visibleMiddleCols.map((dc, localIdx) => {
                    const globalColIdx = colWindow.startCol + localIdx;
                    const width = displayColWidths[globalColIdx] ?? COL_DEFAULT_WIDTH;
                    const isHighlighted = highlightedColId === dc.id;

                    if (dc.isGroupSummary) {
                      const band = bandByKey.get(dc.bandKey);
                      const groupLabel = band?.title ?? dc.bandKey;
                      const groupSortKey = `col:${dc.id}`;
                      return (
                        <div
                          key={dc.id}
                          role="columnheader"
                          style={{ width: `${width}px` }}
                          className="shrink-0 px-2.5 py-2 border-r border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 flex flex-col justify-center"
                        >
                          <div className="flex items-start justify-between gap-1 min-w-0">
                            <button
                              type="button"
                              onClick={() => toggleBandCollapsed(dc.bandKey)}
                              className="text-left group min-w-0 flex-1"
                            >
                              <span className="text-[11px] font-semibold text-[var(--brand-text)] group-hover:underline block truncate">
                                {t('penilaian.grid.groupSubtotal', { group: groupLabel })}
                              </span>
                              <span className="text-[10px] text-[var(--text-ink-3)] font-mono">
                                {dc.sourceColumns.length} item (%)
                              </span>
                            </button>
                            <HeaderSortMenu
                              label={t('penilaian.grid.groupSubtotal', { group: groupLabel })}
                              open={openSortMenu === groupSortKey}
                              onOpenChange={(o) => setSortMenu(groupSortKey, o)}
                              sortDir={sortDirFor(groupSortKey)}
                              filterActive={false}
                            >
                              <MenuSection title={t('penilaian.colSort.sortHeading')}>
                                <MenuItem
                                  active={isSortActive(groupSortKey, 'asc')}
                                  onClick={() => pickSort(groupSortKey, 'asc')}
                                >
                                  {t('penilaian.colSort.lowHigh')}
                                </MenuItem>
                                <MenuItem
                                  active={isSortActive(groupSortKey, 'desc')}
                                  onClick={() => pickSort(groupSortKey, 'desc')}
                                >
                                  {t('penilaian.colSort.highLow')}
                                </MenuItem>
                              </MenuSection>
                            </HeaderSortMenu>
                          </div>
                        </div>
                      );
                    }

                    const col = dc.column!;
                    const menuOpen = openHeaderMenuColId === col.id;
                    const titleMeta = bandHeaderTitleMap.get(col.id);
                    const formattedDue = formatColumnDueDate(col.dueDate, locale);
                    const tooltipText = [
                      col.title,
                      formattedDue ? t('penilaian.grid.dueShort', { date: formattedDue }) : null,
                      sourceShortTag(col),
                      t('penilaian.grid.maxShort', { max: col.maxPoints }),
                      col.weight ? t('penilaian.grid.weightShort', { weight: col.weight }) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <div
                        key={col.id}
                        role="columnheader"
                        tabIndex={0}
                        title={tooltipText}
                        onKeyDown={(e) => {
                          if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                            e.preventDefault();
                            const delta = e.key === 'ArrowLeft' ? -8 : 8;
                            updatePrefs((p) => ({
                              ...p,
                              widths: {
                                ...p.widths,
                                [col.id]: clampColumnWidth(width + delta, false),
                              },
                            }));
                          }
                        }}
                        style={{ width: `${width}px` }}
                        className={`shrink-0 px-2.5 py-1.5 border-r border-[var(--border-subtle)] relative flex flex-col justify-between gap-1 transition-colors ${
                          isHighlighted ? 'bg-[var(--brand-tint)]' : 'bg-[var(--bg-surface)]'
                        }`}
                      >
                        <div className="min-w-0 flex flex-col gap-0.5">
                          <div className="flex items-center justify-between gap-1 min-w-0 h-[22px]">
                            <button
                              type="button"
                              data-penilaian-popover
                              onClick={() =>
                                setOpenHeaderMenuColId(menuOpen ? null : col.id)
                              }
                              className="flex items-center gap-1 min-w-0 text-left group flex-1"
                            >
                              {titleMeta?.showGroupNumber && (
                                <span className="shrink-0 whitespace-nowrap px-1 py-0.5 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] font-mono tabular-nums text-[10px] font-semibold leading-none text-[var(--text-ink-2)]">
                                  #{titleMeta.orderInGroup}
                                </span>
                              )}
                              {prefs.expandedHeaders ? (
                                <>
                                  {sourceIcon(col)}
                                  {titleMeta?.sharedPrefix && (
                                    <span className="text-[10px] font-medium leading-[14px] text-[var(--text-ink-3)] truncate min-w-0">
                                      {titleMeta.sharedPrefix}
                                    </span>
                                  )}
                                </>
                              ) : (
                                <>
                                  {!titleMeta?.showGroupNumber && sourceIcon(col)}
                                  <span className="text-xs font-semibold leading-[16px] text-[var(--text-ink)] group-hover:text-[var(--brand-text)] truncate min-w-0">
                                    {titleMeta?.displayTitle ?? col.title}
                                  </span>
                                </>
                              )}
                            </button>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                data-penilaian-popover
                                onClick={() =>
                                  setOpenHeaderMenuColId(menuOpen ? null : col.id)
                                }
                                aria-label={`${col.title} menu`}
                                className="p-0.5 rounded text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
                              >
                                <MoreVertical className="w-3.5 h-3.5" />
                              </button>
                              <HeaderSortMenu
                                label={col.title}
                                open={openSortMenu === `col:${col.id}`}
                                onOpenChange={(o) => setSortMenu(`col:${col.id}`, o)}
                                sortDir={sortDirFor(`col:${col.id}`)}
                                filterActive={columnFilters[col.id] !== undefined}
                              >
                                <MenuSection title={t('penilaian.colSort.sortHeading')}>
                                  <MenuItem
                                    active={isSortActive(`col:${col.id}`, 'asc')}
                                    onClick={() => pickSort(`col:${col.id}`, 'asc')}
                                  >
                                    {t('penilaian.colSort.lowHigh')}
                                  </MenuItem>
                                  <MenuItem
                                    active={isSortActive(`col:${col.id}`, 'desc')}
                                    onClick={() => pickSort(`col:${col.id}`, 'desc')}
                                  >
                                    {t('penilaian.colSort.highLow')}
                                  </MenuItem>
                                </MenuSection>
                                <MenuSection title={t('penilaian.colSort.filterHeading')}>
                                  <MenuItem
                                    active={columnFilters[col.id] === undefined}
                                    onClick={() => setColumnFilter(col.id, null)}
                                  >
                                    {t('penilaian.colSort.showAll')}
                                  </MenuItem>
                                  <MenuItem
                                    active={columnFilters[col.id] === 'empty'}
                                    onClick={() => setColumnFilter(col.id, 'empty')}
                                  >
                                    {t('penilaian.colSort.emptyOnly')}
                                  </MenuItem>
                                  <MenuItem
                                    active={columnFilters[col.id] === 'filled'}
                                    onClick={() => setColumnFilter(col.id, 'filled')}
                                  >
                                    {t('penilaian.colSort.filledOnly')}
                                  </MenuItem>
                                </MenuSection>
                              </HeaderSortMenu>
                            </div>
                          </div>
                          {prefs.expandedHeaders && (
                            <button
                              type="button"
                              data-penilaian-popover
                              onClick={() =>
                                setOpenHeaderMenuColId(menuOpen ? null : col.id)
                              }
                              className="w-full text-left group min-w-0"
                            >
                              <span className="block text-xs font-semibold leading-[16px] text-[var(--text-ink)] group-hover:text-[var(--brand-text)] line-clamp-2 break-words">
                                {titleMeta?.displayTitle ?? col.title}
                              </span>
                            </button>
                          )}
                        </div>

                        {(() => {
                          const parentBand = bandByKey.get(dc.bandKey);
                          const displayWeight =
                            parentBand && !parentBand.isCollapsible && !parentBand.isBonus
                              ? parentBand.weight
                              : col.weight;
                          const isBonusCol = col.kind === 'bonus';
                          const bonusCap = col.bonusMax > 0 ? col.bonusMax : col.maxPoints;
                          return (
                            <div className="flex items-center justify-between gap-1 text-[10.5px] font-mono tabular-nums text-[var(--text-ink-3)]">
                              <span className="truncate">/{col.maxPoints}</span>
                              {isBonusCol ? (
                                <span className="shrink-0 font-semibold text-[var(--semantic-success)]">
                                  +{formatWeightNumber(bonusCap)}
                                </span>
                              ) : parentBand?.isCollapsible ? (
                                <span className="shrink-0 text-[var(--text-ink-3)]">
                                  {parentBand.title}
                                </span>
                              ) : displayWeight !== null && displayWeight > 0 ? (
                                <span className="shrink-0 font-semibold text-[var(--text-ink-2)]">
                                  {formatWeightNumber(displayWeight)}%
                                </span>
                              ) : null}
                            </div>
                          );
                        })()}

                        {/* Column header action menu */}
                        <AnimatedPopover
                          open={menuOpen}
                          placement="bottom-left"
                          role="menu"
                          dataPenilaianPopover
                          className="absolute left-1 top-full mt-1 w-56 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl z-50 py-1 text-xs text-[var(--text-ink)]"
                        >
                            <button
                              type="button"
                              onClick={() => {
                                setOpenHeaderMenuColId(null);
                                onEditColumn(col);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                              <span>{t('penilaian.colMenu.edit')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenHeaderMenuColId(null);
                                onFillFromAssignment(col);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                            >
                              <RefreshCw className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                              <span>{t('penilaian.colMenu.fillFromAssignment')}</span>
                            </button>
                            {col.sourceType === 'manual' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenHeaderMenuColId(null);
                                  onRequestClearColumn(col);
                                }}
                                className="w-full px-3 py-2 text-left hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                              >
                                <Eraser className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                                <span>{t('penilaian.colMenu.clearColumn')}</span>
                              </button>
                            )}
                            <div className="my-1 border-t border-[var(--border-subtle)]" />
                            <button
                              type="button"
                              onClick={equalizeAllWidths}
                              className="w-full px-3 py-2 text-left hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                            >
                              <Maximize2 className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                              <span>{t('penilaian.colMenu.equalizeWidths')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={resetAllWidths}
                              className="w-full px-3 py-2 text-left hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                            >
                              <RotateCcw className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                              <span>{t('penilaian.colMenu.resetWidths')}</span>
                            </button>
                            <div className="my-1 border-t border-[var(--border-subtle)]" />
                            <button
                              type="button"
                              onClick={() => {
                                setOpenHeaderMenuColId(null);
                                onRequestDeleteColumn(col);
                              }}
                              className="w-full px-3 py-2 text-left hover:bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] flex items-center gap-2"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{t('penilaian.colMenu.delete')}</span>
                            </button>
                        </AnimatedPopover>

                        {/* 6px Right-edge Resize Handle */}
                        <div
                          data-resize-handle
                          onMouseDown={(e) => startColumnResize(e, col.id, width)}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            autoFitColumn(col.id, col);
                          }}
                          title={t('penilaian.grid.resizeHandleTitle')}
                          className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[var(--brand-action)]/45 transition-colors"
                        />
                      </div>
                    );
                  })}

                  {colWindow.rightSpacerPx > 0 && (
                    <div style={{ width: `${colWindow.rightSpacerPx}px` }} className="shrink-0" />
                  )}
                </div>

                {/* Right Summary Headers: Nilai Akhir, Grade, Status */}
                <div
                  style={{ width: `${resultTotalWidth}px` }}
                  className={`${
                    prefs.rightPinned ? 'sticky right-0 ml-auto z-30' : ''
                  } shrink-0 flex items-stretch bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] ${
                    prefs.rightPinned && canScrollRight
                      ? 'shadow-[-4px_0_10px_-4px_rgba(0,0,0,0.18)]'
                      : ''
                  }`}
                >
                  <div
                    role="columnheader"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                        e.preventDefault();
                        resizePinnedColumnByStep('final', e.key === 'ArrowLeft' ? -8 : 8);
                      }
                    }}
                    style={{ width: `${finalColWidth}px` }}
                    className="shrink-0 px-2 py-2 flex items-center justify-between gap-1 text-xs font-semibold text-[var(--text-ink)] border-r border-[var(--border-subtle)] relative"
                  >
                    <span className="truncate min-w-0">
                      {t('penilaian.grid.colFinal')}
                      {emptyZeroMarker}
                    </span>
                    <HeaderSortMenu
                      label={t('penilaian.grid.colFinal')}
                      open={openSortMenu === 'final'}
                      onOpenChange={(o) => setSortMenu('final', o)}
                      sortDir={sortDirFor('final')}
                      filterActive={false}
                    >
                      <MenuSection title={t('penilaian.colSort.sortHeading')}>
                        <MenuItem active={isSortActive('final', 'desc')} onClick={() => pickSort('final', 'desc')}>
                          {t('penilaian.colSort.highLow')}
                        </MenuItem>
                        <MenuItem active={isSortActive('final', 'asc')} onClick={() => pickSort('final', 'asc')}>
                          {t('penilaian.colSort.lowHigh')}
                        </MenuItem>
                      </MenuSection>
                    </HeaderSortMenu>
                    <div
                      data-resize-handle
                      onMouseDown={(e) =>
                        startPinnedColumnResize(e, 'final', prefs.rightPinned ? -1 : 1)
                      }
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        autoFitPinnedColumn('final');
                      }}
                      title={t('penilaian.grid.resizeHandleTitle')}
                      className={`absolute top-0 bottom-0 z-10 w-1.5 cursor-col-resize hover:bg-[var(--brand-action)]/45 transition-colors ${
                        prefs.rightPinned ? 'left-0' : 'right-0'
                      }`}
                    />
                  </div>
                  <div
                    role="columnheader"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                        e.preventDefault();
                        resizePinnedColumnByStep('grade', e.key === 'ArrowLeft' ? -8 : 8);
                      }
                    }}
                    style={{ width: `${gradeColWidth}px` }}
                    className="shrink-0 px-1.5 py-2 flex items-center justify-between gap-0.5 text-xs font-semibold text-[var(--text-ink)] relative"
                  >
                    <span className="truncate min-w-0">{t('penilaian.grid.colGrade')}</span>
                    <HeaderSortMenu
                      label={t('penilaian.grid.colGrade')}
                      open={openSortMenu === 'grade'}
                      onOpenChange={(o) => setSortMenu('grade', o)}
                      sortDir={sortDirFor('final')}
                      filterActive={statusFilter !== 'all'}
                    >
                      <MenuSection title={t('penilaian.colSort.sortHeading')}>
                        <MenuItem active={isSortActive('final', 'desc')} onClick={() => pickSort('final', 'desc')}>
                          {t('penilaian.colSort.highLow')}
                        </MenuItem>
                        <MenuItem active={isSortActive('final', 'asc')} onClick={() => pickSort('final', 'asc')}>
                          {t('penilaian.colSort.lowHigh')}
                        </MenuItem>
                      </MenuSection>
                      <MenuSection title={t('penilaian.colSort.filterHeading')}>
                        {statusChips.map((chip) => (
                          <MenuItem
                            key={chip.id}
                            active={statusFilter === chip.id}
                            onClick={() => {
                              setStatusFilter(chip.id);
                              setOpenSortMenu(null);
                            }}
                          >
                            {chip.label}
                          </MenuItem>
                        ))}
                      </MenuSection>
                    </HeaderSortMenu>
                    <div
                      data-resize-handle
                      onMouseDown={(e) =>
                        startPinnedColumnResize(e, 'grade', prefs.rightPinned ? -1 : 1)
                      }
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        autoFitPinnedColumn('grade');
                      }}
                      title={t('penilaian.grid.resizeHandleTitle')}
                      className={`absolute top-0 bottom-0 z-10 w-1.5 cursor-col-resize hover:bg-[var(--brand-action)]/45 transition-colors ${
                        prefs.rightPinned ? 'left-0' : 'right-0'
                      }`}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* BODY ROWS (2D Virtualized) */}
            {processedRows.length === 0 ? (
              <div className="py-12 px-6 text-center space-y-2">
                <p className="text-sm text-[var(--text-ink-2)]">
                  {hasFilters
                    ? t('penilaian.state.noFilterMatch')
                    : t('penilaian.state.noStudentsBody')}
                </p>
                {hasFilters && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-medium text-[var(--text-ink)] hover:border-[var(--brand-action)]"
                  >
                    <X className="w-3.5 h-3.5" />
                    {t('penilaian.state.clearFilters')}
                  </button>
                )}
              </div>
            ) : (
              <div>
                {rowWindow.topSpacerPx > 0 && (
                  <div style={{ height: `${rowWindow.topSpacerPx}px` }} aria-hidden="true" />
                )}

                {visibleRows.map((item, localRowIdx) => {
                  const globalRowIdx = rowWindow.startIndex + localRowIdx;
                  const { row, effective, status, override } = item;
                  const finalCellTitle = effective.isOverridden
                    ? effective.overrideNote || t('penilaian.grid.overrideTag')
                    : t('penilaian.emptyMode.finalTooltip', {
                        skip: formatFinalPct(computeEffectiveFinalGrade(row, override, 'skip').finalPercentage),
                        zero: formatFinalPct(computeEffectiveFinalGrade(row, override, 'zero').finalPercentage),
                      });
                  const sectionName = row.student.sectionId
                    ? sectionNameMap.get(row.student.sectionId) ?? row.student.sectionName
                    : row.student.sectionName;

                  return (
                    <div
                      key={row.student.id}
                      role="row"
                      aria-rowindex={globalRowIdx + 2}
                      style={{ height: `${rowHeight}px` }}
                      className="flex items-stretch border-b border-[var(--border-subtle)]/75 hover:bg-[var(--bg-surface-2)]/55 transition-colors group"
                    >
                      {/* Frozen Left Block: Student button + Kelas cell (one sticky block) */}
                      <div
                        style={{ width: `${frozenWidth}px` }}
                        className={`sticky left-0 z-10 shrink-0 flex items-stretch bg-[var(--bg-surface)] group-hover:bg-[var(--bg-surface-2)] transition-colors ${
                          canScrollLeft ? 'shadow-[4px_0_10px_-4px_rgba(0,0,0,0.16)]' : ''
                        }`}
                      >
                        {/* Student Cell (click opens Student Detail Drawer) */}
                        <button
                          type="button"
                          onClick={() => onSelectStudentRow(row)}
                          style={{ width: `${studentColWidth}px` }}
                          className="shrink-0 px-3 text-left flex items-center justify-between gap-2 bg-[var(--bg-surface)] group-hover:bg-[var(--bg-surface-2)] border-r border-[var(--border-subtle)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-xs font-semibold text-[var(--text-ink)] truncate">
                                {row.student.name}
                              </span>
                              {effective.isOverridden && (
                                <span
                                  title={t('penilaian.grid.overrideTag')}
                                  className="px-1.5 py-0.5 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-[9.5px] font-semibold shrink-0"
                                >
                                  {t('penilaian.grid.overrideTag')}
                                </span>
                              )}
                            </div>
                            {prefs.density === 'comfortable' && (
                              <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-ink-3)] truncate">
                                <span className="font-mono tabular-nums truncate">
                                  {row.student.nim?.trim()
                                    ? row.student.nim
                                    : t('penilaian.grid.nimMissing')}
                                </span>
                              </div>
                            )}
                          </div>
                        </button>

                        {/* Kelas Cell (class of the student; "-" when unassigned) */}
                        <div
                          role="gridcell"
                          title={sectionName || undefined}
                          style={{ width: `${kelasColWidth}px` }}
                          className="shrink-0 px-2 flex items-center border-r border-[var(--border-subtle)] text-xs text-[var(--text-ink-2)]"
                        >
                          <span className="truncate">{sectionName || '-'}</span>
                        </div>
                      </div>

                      {/* Virtualized Middle Score Cells */}
                      <div
                        className="flex items-stretch shrink-0"
                        style={{ width: `${colWindow.totalWidthPx}px` }}
                      >
                        {colWindow.leftSpacerPx > 0 && (
                          <div style={{ width: `${colWindow.leftSpacerPx}px` }} className="shrink-0" />
                        )}

                        {visibleMiddleCols.map((dc, localColIdx) => {
                          const globalColIdx = colWindow.startCol + localColIdx;
                          const width = displayColWidths[globalColIdx] ?? COL_DEFAULT_WIDTH;
                          const isFocused =
                            focusedCell?.rowIdx === globalRowIdx &&
                            focusedCell?.colIdx === globalColIdx;
                          const isHighlighted = highlightedColId === dc.id;

                          if (dc.isGroupSummary) {
                            const sub = computeGroupSubtotalPct(row, dc.sourceColumns);
                            return (
                              <div
                                key={`${row.student.id}:${dc.id}`}
                                role="gridcell"
                                data-grid-cell={`${globalRowIdx}:${globalColIdx}`}
                                tabIndex={isFocused ? 0 : -1}
                                onClick={() => {
                                  setFocusedCell({ rowIdx: globalRowIdx, colIdx: globalColIdx });
                                  onSelectStudentRow(row);
                                }}
                                onKeyDown={(e) => handleCellKeyDown(e, globalRowIdx, globalColIdx, dc)}
                                style={{ width: `${width}px` }}
                                className="shrink-0 px-2.5 flex items-center justify-end font-mono tabular-nums text-xs font-medium text-[var(--text-ink-2)] bg-[var(--bg-surface-2)]/30 border-r border-[var(--border-subtle)] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[var(--brand-action)]"
                              >
                                {sub !== null ? `${sub.toFixed(1)}%` : '-'}
                              </div>
                            );
                          }

                          const col = dc.column!;
                          const cell = row.cellsByColumnId[col.id];
                          const isManual = col.sourceType === 'manual';
                          const isNotApplicable = Boolean(cell?.notApplicable);
                          const isEditing =
                            !isNotApplicable &&
                            editingCell?.rowIdx === globalRowIdx &&
                            editingCell?.colIdx === globalColIdx;
                          const showEmptyRed =
                            !isEditing &&
                            !isNotApplicable &&
                            isEmptyCountedCell(cell, col.id, zeroFillColumnIds);
                          const isUnreleasedLive =
                            !isNotApplicable &&
                            col.sourceType === 'live_session' &&
                            cell?.score !== null &&
                            (!cell?.published || !col.published);
                          const isLinkableSubmission = isSubmissionCellLinkable(col, cell);
                          const openSubmissionTooltip = isLinkableSubmission
                            ? t('penilaian.grid.tooltipOpenSubmission', {
                                student: row.student.name,
                              })
                            : undefined;
                          const submissionHref =
                            isLinkableSubmission && col.sourceId && cell?.submissionId
                              ? getSubmissionHref
                                ? getSubmissionHref(col.sourceId, cell.submissionId)
                                : routeToPath({
                                    view: 'tugas',
                                    tab: 'perlu_dinilai',
                                    courseId: course.id,
                                    assignmentId: col.sourceId,
                                    submissionId: cell.submissionId,
                                  })
                              : undefined;
                          const liveHref = col.sourceId && isLiveAttemptCellLinkable(col, cell)
                            ? getLiveAttemptHref(col.sourceId, row.student.id)
                            : undefined;
                          const liveTooltip = liveHref
                            ? t('penilaian.grid.tooltipOpenLiveAttempt', { student: row.student.name })
                            : undefined;
                          const scoreHref = liveHref ?? submissionHref;
                          const scoreTooltip = liveTooltip ?? openSubmissionTooltip;
                          const openScoreLink = (event: React.MouseEvent<HTMLAnchorElement>) => {
                            event.stopPropagation();
                            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0 || !col.sourceId) return;
                            event.preventDefault();
                            if (liveHref) onOpenLiveAttempt(col.sourceId, row.student.id);
                            else if (cell?.submissionId) onOpenSubmission(col.sourceId, cell.submissionId);
                          };

                          const readOnlyTooltip =
                            col.sourceType === 'assignment'
                              ? openSubmissionTooltip ?? t('penilaian.grid.tooltipAssignment')
                              : col.sourceType === 'live_session'
                              ? liveTooltip ?? (isUnreleasedLive
                                ? t('penilaian.grid.tooltipLiveUnreleased')
                                : t('penilaian.grid.tooltipLive'))
                              : col.sourceType === 'attendance'
                              ? t('penilaian.grid.tooltipAttendance')
                              : undefined;

                          return (
                            <div
                              key={`${row.student.id}:${col.id}`}
                              role="gridcell"
                              aria-colindex={globalColIdx + 2}
                              data-grid-cell={`${globalRowIdx}:${globalColIdx}`}
                              tabIndex={isFocused || (globalRowIdx === 0 && globalColIdx === 0 && !focusedCell) ? 0 : -1}
                              title={
                                isNotApplicable
                                  ? t('gradebook.cell.notHeldForClass')
                                  : showEmptyRed && !liveHref
                                  ? t(
                                      emptyCellMode === 'zero'
                                        ? 'penilaian.emptyMode.cellEmptyZeroTitle'
                                        : 'penilaian.emptyMode.cellEmptySkipTitle'
                                    )
                                  : readOnlyTooltip ?? (cell?.score === null ? t('penilaian.grid.emptyCellTitle') : undefined)
                              }
                              onFocus={() => setFocusedCell({ rowIdx: globalRowIdx, colIdx: globalColIdx })}
                              onClick={(e) => {
                                e.stopPropagation();
                                setFocusedCell({ rowIdx: globalRowIdx, colIdx: globalColIdx });
                                if (isManual && !isNotApplicable) {
                                  beginCellEdit(globalRowIdx, globalColIdx);
                                }
                              }}
                              onDoubleClick={() => {
                                if (!isNotApplicable && col.sourceType === 'assignment' && col.sourceId) {
                                  if (isLinkableSubmission && cell?.submissionId) {
                                    onOpenSubmission(col.sourceId, cell.submissionId);
                                  } else {
                                    onOpenAssignment(col.sourceId);
                                  }
                                }
                              }}
                              onKeyDown={(e) => {
                                if (!isEditing) {
                                  handleCellKeyDown(e, globalRowIdx, globalColIdx, dc);
                                }
                              }}
                              style={{ width: `${width}px` }}
                              className={`shrink-0 px-2.5 flex items-center justify-end gap-1.5 border-r border-[var(--border-subtle)]/80 relative transition-colors focus:outline-none focus:ring-2 focus:ring-inset focus:ring-[var(--brand-action)] ${
                                isNotApplicable
                                  ? 'bg-[var(--bg-surface-2)]/35 cursor-default'
                                  : showEmptyRed
                                  ? 'bg-[var(--semantic-danger-tint)]'
                                  : isHighlighted
                                  ? 'bg-[var(--brand-tint-soft)]'
                                  : ''
                              } ${
                                isNotApplicable
                                  ? ''
                                  : isManual
                                  ? 'cursor-text'
                                  : `cursor-default ${showEmptyRed ? '' : 'bg-[var(--bg-surface-2)]/20'}`
                              }`}
                            >
                              {isEditing ? (
                                <div className="w-full relative">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    autoFocus
                                    value={editingCell.draft}
                                    onChange={(e) =>
                                      setEditingCell((prev) =>
                                        prev ? { ...prev, draft: e.target.value, error: null } : null
                                      )
                                    }
                                    onBlur={() => void commitActiveEdit()}
                                    onKeyDown={(e) => {
                                      e.stopPropagation();
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        void commitActiveEdit('down');
                                      } else if (e.key === 'Tab') {
                                        e.preventDefault();
                                        void commitActiveEdit(e.shiftKey ? 'left' : 'right');
                                      } else if (e.key === 'Escape') {
                                        e.preventDefault();
                                        setEditingCell(null);
                                      }
                                    }}
                                    className={`w-full px-1.5 py-0.5 rounded border text-right text-xs font-mono tabular-nums bg-[var(--bg-surface)] text-[var(--text-ink)] focus:outline-none ${
                                      editingCell.error
                                        ? 'border-[var(--semantic-danger)] ring-1 ring-[var(--semantic-danger)]'
                                        : 'border-[var(--brand-action)] ring-1 ring-[var(--brand-action)]'
                                    }`}
                                  />
                                  {editingCell.error && (
                                    <span className="absolute right-0 top-full mt-0.5 z-40 whitespace-nowrap px-2 py-0.5 rounded bg-[var(--semantic-danger)] text-white text-[10px] shadow-md">
                                      {editingCell.error}
                                    </span>
                                  )}
                                </div>
                              ) : isNotApplicable ? (
                                <span
                                  aria-label={t('gradebook.cell.notHeldForClass')}
                                  className="text-xs font-mono text-[var(--text-ink-3)]/55 select-none"
                                >
                                  -
                                </span>
                              ) : (
                                <>
                                  {!isManual && (
                                    <span className="inline-flex items-center gap-0.5 text-[9.5px] text-[var(--text-ink-3)] mr-auto shrink-0">
                                      {isUnreleasedLive && (
                                        <span
                                          title={t('penilaian.grid.unreleasedDot')}
                                          className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-warning)]"
                                        />
                                      )}
                                      <Lock className="w-2.5 h-2.5 opacity-60" aria-hidden="true" />
                                    </span>
                                  )}

                                  {cell?.status === 'excused' ? (
                                    <span className="text-[11px] font-medium text-[var(--semantic-info)]">
                                      Excused
                                    </span>
                                  ) : cell && cell.score !== null && cell.score !== undefined ? (
                                    scoreHref ? (
                                      <a
                                        href={scoreHref}
                                        tabIndex={-1}
                                        title={scoreTooltip}
                                        onClick={openScoreLink}
                                        className="group/sub inline-flex items-center gap-0.5 text-xs font-mono tabular-nums font-medium text-[var(--text-ink)] underline decoration-[var(--border-strong)]/70 underline-offset-2 hover:text-[var(--brand-text)] hover:decoration-[var(--brand-text)] cursor-pointer transition-colors"
                                      >
                                        <span>{cell.score}</span>
                                        <ArrowUpRight
                                          className="w-3 h-3 shrink-0 opacity-0 group-hover/sub:opacity-100 group-focus-visible/sub:opacity-100 transition-opacity"
                                          aria-hidden="true"
                                        />
                                      </a>
                                    ) : (
                                      <span className="text-xs font-mono tabular-nums font-medium text-[var(--text-ink)]">
                                        {cell.score}
                                      </span>
                                    )
                                  ) : scoreHref ? (
                                    <a
                                      href={scoreHref}
                                      tabIndex={-1}
                                      title={scoreTooltip}
                                      aria-label={liveTooltip}
                                      onClick={openScoreLink}
                                      className="group/sub inline-flex items-center gap-0.5 text-[11px] font-medium text-[var(--semantic-warning)] underline decoration-[var(--semantic-warning)]/50 underline-offset-2 hover:text-[var(--brand-text)] hover:decoration-[var(--brand-text)] cursor-pointer transition-colors truncate"
                                    >
                                      <span className="truncate">{cell?.needsGrading ? t('courseGrades.needsGrade') : showEmptyRed && emptyCellMode === 'zero' ? '0' : '-'}</span>
                                      <ArrowUpRight
                                        className="w-3 h-3 shrink-0 opacity-0 group-hover/sub:opacity-100 group-focus-visible/sub:opacity-100 transition-opacity"
                                        aria-hidden="true"
                                      />
                                    </a>
                                  ) : showEmptyRed ? (
                                    <span className="text-xs font-mono tabular-nums font-semibold text-[var(--semantic-danger)]">
                                      {emptyCellMode === 'zero' ? '0' : '-'}
                                    </span>
                                  ) : (
                                    <span
                                      aria-label={t('penilaian.grid.emptyCellTitle')}
                                      className="text-xs font-mono text-[var(--text-ink-3)]/50"
                                    >
                                      -
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        })}

                        {colWindow.rightSpacerPx > 0 && (
                          <div style={{ width: `${colWindow.rightSpacerPx}px` }} className="shrink-0" />
                        )}
                      </div>

                      {/* Right Summary Cells: Nilai Akhir, Grade, Status (click opens drawer) */}
                      <div
                        onClick={() => onSelectStudentRow(row)}
                        style={{ width: `${resultTotalWidth}px` }}
                        className={`${
                          prefs.rightPinned ? 'sticky right-0 ml-auto z-10' : ''
                        } shrink-0 flex items-stretch bg-[var(--bg-surface)] group-hover:bg-[var(--bg-surface-2)] border-l border-[var(--border-subtle)] cursor-pointer transition-colors ${
                          prefs.rightPinned && canScrollRight
                            ? 'shadow-[-4px_0_10px_-4px_rgba(0,0,0,0.16)]'
                            : ''
                        }`}
                      >
                        <div
                          title={finalCellTitle}
                          style={{ width: `${finalColWidth}px` }}
                          className="shrink-0 px-2.5 flex items-center justify-end font-mono tabular-nums text-xs font-bold text-[var(--text-ink)] border-r border-[var(--border-subtle)]/70"
                        >
                          {effective.finalPercentage !== null
                            ? effective.finalPercentage.toFixed(1)
                            : '-'}
                        </div>
                        <div
                          style={{ width: `${gradeColWidth}px` }}
                          className="shrink-0 px-2 flex items-center justify-center"
                        >
                          {effective.letterGrade ? (
                            <span
                              title={`${effective.letterGrade} · ${t(`penilaian.status.${status}`)}`}
                              className={`px-2 py-0.5 rounded-md border text-xs font-bold font-mono ${getGradeBadgeClasses(
                                effective.finalPercentage,
                                status
                              )}`}
                            >
                              {effective.letterGrade}
                            </span>
                          ) : (
                            <span
                              title={t(`penilaian.status.${status}`)}
                              className="text-xs text-[var(--text-ink-3)]/50"
                            >
                              -
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {rowWindow.bottomSpacerPx > 0 && (
                  <div style={{ height: `${rowWindow.bottomSpacerPx}px` }} aria-hidden="true" />
                )}
              </div>
            )}
          </div>
        </div>

        {/* Subtle keyboard & horizontal scroll hint footer */}
        <div
          className={`shrink-0 px-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-ink-3)] ${
            isExpanded ? 'py-1.5' : 'py-2'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{t('penilaian.grid.footerHint')}</span>
            {hasEmptyCountedCells && (
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="inline-block w-2.5 h-2.5 rounded-sm border border-[var(--semantic-danger)]/40 bg-[var(--semantic-danger-tint)]"
                />
                {t('penilaian.emptyMode.legendEmpty')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            {preUasSummary.hasUas && preUasSummary.totalCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  setPreUasFilter((prev) =>
                    prev === 'missing' ? 'all' : preUasSummary.missingCount > 0 ? 'missing' : 'eligible'
                  )
                }
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold transition-colors ${
                  preUasFilter === 'missing'
                    ? 'border-[var(--brand-action)] bg-[var(--brand-tint)] text-[var(--brand-text)]'
                    : preUasSummary.missingCount > 0
                      ? 'border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] hover:opacity-90'
                      : 'border-[var(--semantic-success)]/30 bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                }`}
              >
                {preUasSummary.missingCount > 0
                  ? t('penilaian.preUas.footerPill', { missing: preUasSummary.missingCount })
                  : t('penilaian.preUas.footerAllReady', { total: preUasSummary.totalCount })}
              </button>
            )}
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <Check className="w-3 h-3 text-[var(--semantic-success)]" />
              {processedRows.length}/{rows.length}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
});
