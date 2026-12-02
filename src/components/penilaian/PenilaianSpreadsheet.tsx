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
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Edit3,
  Eraser,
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
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type { Course } from '../../types/lms';
import type { ClassSection } from '../../data/api/types';
import type {
  ResolvedGradebookColumn,
  ResolvedStudentRow,
} from '../../shared/gradebook';
import {
  buildKindGroupedGridColumns,
  clampColumnWidth,
  classifyStudentGradeStatus,
  COL_DEFAULT_WIDTH,
  computeColumnWindow,
  computeEffectiveFinalGrade,
  computeGroupSubtotalPct,
  computeRowWindow,
  isEmptyCountedCell,
  DEFAULT_LAYOUT_PREFS,
  GROUP_SUMMARY_COL_WIDTH,
  loadLayoutPrefs,
  RESULT_FINAL_WIDTH,
  RESULT_GRADE_WIDTH,
  RESULT_STATUS_WIDTH,
  ROW_HEIGHT_COMFORTABLE,
  ROW_HEIGHT_COMPACT,
  saveLayoutPrefs,
  STUDENT_COL_DEFAULT_WIDTH,
  type ColumnKindGroupKey,
  type FinalGradeOverrideRecord,
  type GridDisplayColumn,
  type PenilaianLayoutPrefs,
  type PenilaianStatusFilter,
  type StudentGradeStatus,
} from '../../shared/penilaianWorkspace';
import { useT } from '../../i18n';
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
  /** Class scope shared with the ClassScopeControl (one source of truth in the workspace). */
  sectionSelection: SectionSelection;
  onSectionChange: (next: SectionSelection) => void;
  sectionCounts: { total: number; unassigned: number; bySectionId: Record<string, number> };
  /** Course rule for empty cells in the final grade. Changing it goes through the workspace confirm dialog. */
  emptyCellMode: 'skip' | 'zero';
  onEmptyCellModeChange?: (next: 'skip' | 'zero') => void;
  /** Column ids where an empty, counted cell is zero-filled in the zero version (from the ledger). */
  zeroFillColumnIds: readonly string[];
}

const formatFinalPct = (value: number | null): string => (value === null ? '-' : value.toFixed(1));

const STATUS_BADGE_CLASSES: Record<StudentGradeStatus, string> = {
  published:
    'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border-[var(--semantic-success)]/30',
  complete:
    'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] border-[var(--semantic-info)]/30',
  incomplete:
    'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30',
  ungraded:
    'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border-[var(--border-subtle)]',
};

const RESULT_TOTAL_WIDTH = RESULT_FINAL_WIDTH + RESULT_GRADE_WIDTH + RESULT_STATUS_WIDTH;
const KELAS_COL_W = 96;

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
    sectionSelection,
    onSectionChange,
    sectionCounts,
    emptyCellMode,
    onEmptyCellModeChange,
    zeroFillColumnIds,
  },
  ref
) {
  const t = useT();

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
  // Column header sort (key: name | nim | kelas | final | status | col:<id>) and per-score-column filters
  const [sort, setSort] = useState<ColumnSort>({ key: 'name', dir: 'asc' });
  const [columnFilters, setColumnFilters] = useState<Record<string, ColumnFilterValue>>({});
  const [onlyNeedsGradingCols, setOnlyNeedsGradingCols] = useState(false);
  const [columnsPopoverOpen, setColumnsPopoverOpen] = useState(false);
  const [jumpQuery, setJumpQuery] = useState('');
  const [jumpOpen, setJumpOpen] = useState(false);
  const [highlightedColId, setHighlightedColId] = useState<string | null>(null);

  // Header menu & column drag-reorder state
  const [openHeaderMenuColId, setOpenHeaderMenuColId] = useState<string | null>(null);
  const [openSummaryMenu, setOpenSummaryMenu] = useState(false);
  // Excel-style sort/filter menu on a header. One at a time. Key: student | kelas | final | grade | status | col:<id>
  const [openSortMenu, setOpenSortMenu] = useState<string | null>(null);
  const [dragColId, setDragColId] = useState<string | null>(null);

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
        setColumnsPopoverOpen(false);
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
    if (openSortMenu && (columnsPopoverOpen || openHeaderMenuColId || openSummaryMenu || jumpOpen)) {
      setOpenSortMenu(null);
    }
  }, [openSortMenu, columnsPopoverOpen, openHeaderMenuColId, openSummaryMenu, jumpOpen]);

  const setSortMenu = useCallback((key: string, open: boolean) => {
    if (!open) {
      setOpenSortMenu((prev) => (prev === key ? null : prev));
      return;
    }
    setColumnsPopoverOpen(false);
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

  // 1. Ordered & filtered columns
  const orderedAllColumns = useMemo(() => {
    const orderIdx = new Map<string, number>();
    prefs.order.forEach((id, idx) => orderIdx.set(id, idx));
    return [...columns].sort((a, b) => {
      const ia = orderIdx.has(a.id) ? orderIdx.get(a.id)! : 10000 + a.sortOrder;
      const ib = orderIdx.has(b.id) ? orderIdx.get(b.id)! : 10000 + b.sortOrder;
      return ia - ib;
    });
  }, [columns, prefs.order]);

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

  const collapsedGroupSet = useMemo(
    () => new Set<ColumnKindGroupKey>(prefs.collapsedGroups),
    [prefs.collapsedGroups]
  );

  const { bands, displayColumns } = useMemo(
    () => buildKindGroupedGridColumns(visibleColumns, collapsedGroupSet),
    [visibleColumns, collapsedGroupSet]
  );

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

  // 2. Filtered & sorted rows
  const processedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filterEntries = Object.entries(columnFilters) as [string, ColumnFilterValue][];
    const list = rows
      .map((row) => {
        const override = overridesByStudentId.get(row.student.id) ?? null;
        const effective = computeEffectiveFinalGrade(row, override);
        const status = classifyStudentGradeStatus(row, columns, override);
        return { row, override, effective, status };
      })
      .filter(({ row, status }) => {
        if (statusFilter !== 'all' && status !== statusFilter) return false;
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
  }, [rows, columns, overridesByStudentId, searchQuery, statusFilter, columnFilters, sort, sortContext]);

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
  const studentColWidth = clampColumnWidth(prefs.studentWidth, true);
  // Whole sticky-left block: Student cell + Kelas cell
  const frozenWidth = studentColWidth + KELAS_COL_W;
  const pinnedRightWidth = prefs.rightPinned ? RESULT_TOTAL_WIDTH : 0;
  const middleViewportWidth = Math.max(200, viewportSize.width - frozenWidth - pinnedRightWidth);

  const rowWindow = useMemo(
    () =>
      computeRowWindow({
        scrollTop: scrollPos.top,
        viewportHeight: Math.max(200, viewportSize.height - 96),
        totalRows: processedRows.length,
        rowHeight,
        overscan: 6,
      }),
    [scrollPos.top, viewportSize.height, processedRows.length, rowHeight]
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

  const totalTableWidth = frozenWidth + colWindow.totalWidthPx + RESULT_TOTAL_WIDTH;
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

  // Edge arrows/shadows must reflect size changes (resize, column widths, filters) without a scroll event.
  useEffect(() => {
    scheduleScrollState();
  }, [totalTableWidth, viewportSize.width, viewportSize.height, processedRows.length, scheduleScrollState]);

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
      const headerHeight = 96;
      const visibleTop = el.scrollTop;
      const visibleBottom = el.scrollTop + Math.max(120, el.clientHeight - headerHeight);
      if (rowTop < visibleTop) {
        el.scrollTop = Math.max(0, rowTop);
      } else if (rowBottom > visibleBottom) {
        el.scrollTop = Math.max(0, rowBottom - (el.clientHeight - headerHeight));
      }
    },
    [displayColumns.length, colWindow.offsets, displayColWidths, middleViewportWidth, rowHeight]
  );

  // Jump to column
  const jumpMatches = useMemo(() => {
    const q = jumpQuery.trim().toLowerCase();
    if (!q) return visibleColumns.slice(0, 8);
    return visibleColumns
      .filter((c) => c.title.toLowerCase().includes(q))
      .slice(0, 8);
  }, [jumpQuery, visibleColumns]);

  const handleJumpToColumn = useCallback(
    (col: ResolvedGradebookColumn) => {
      // If column's group is collapsed, expand it first
      const targetDisplayIdx = displayColumns.findIndex((dc) => dc.id === col.id);
      if (targetDisplayIdx >= 0) {
        ensureCellVisible(0, targetDisplayIdx);
      } else {
        updatePrefs((prev) => ({
          ...prev,
          collapsedGroups: [],
        }));
      }
      setHighlightedColId(col.id);
      setJumpQuery('');
      setJumpOpen(false);
      setTimeout(() => setHighlightedColId(null), 1600);
    },
    [displayColumns, ensureCellVisible, updatePrefs]
  );

  // Column resize drag & double-click auto-fit
  const startColumnResize = useCallback(
    (e: React.MouseEvent, colId: string, isStudentCol: boolean, initialWidth: number) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const frameRect = frameRef.current?.getBoundingClientRect();
      setResizeGuideX(frameRect ? e.clientX - frameRect.left : null);

      const onMove = (ev: MouseEvent) => {
        const delta = ev.clientX - startX;
        const nextW = clampColumnWidth(initialWidth + delta, isStudentCol);
        if (frameRect) {
          setResizeGuideX(ev.clientX - frameRect.left);
        }
        updatePrefs((prev) =>
          isStudentCol
            ? { ...prev, studentWidth: nextW }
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

  const autoFitColumn = useCallback(
    (colId: string, isStudentCol: boolean, col?: ResolvedGradebookColumn) => {
      if (isStudentCol) {
        const maxLen = Math.max(
          16,
          ...processedRows.slice(0, 80).map((r) => r.row.student.name.length)
        );
        const fitW = clampColumnWidth(maxLen * 8 + 76, true);
        updatePrefs((prev) => ({ ...prev, studentWidth: fitW }));
        return;
      }
      if (!col) return;
      const titleLen = col.title.length;
      const fitW = clampColumnWidth(Math.max(108, titleLen * 7.5 + 48), false);
      updatePrefs((prev) => ({ ...prev, widths: { ...prev.widths, [colId]: fitW } }));
    },
    [processedRows, updatePrefs]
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
      widths: {},
    }));
    setOpenHeaderMenuColId(null);
    setOpenSummaryMenu(false);
  }, [updatePrefs]);

  // Reorder helper for Columns popover
  const moveColumnOrder = useCallback(
    (colId: string, direction: -1 | 1) => {
      const currentOrder = orderedAllColumns.map((c) => c.id);
      const idx = currentOrder.indexOf(colId);
      const nextIdx = idx + direction;
      if (idx < 0 || nextIdx < 0 || nextIdx >= currentOrder.length) return;
      const copy = [...currentOrder];
      const [moved] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, moved);
      updatePrefs((prev) => ({ ...prev, order: copy }));
    },
    [orderedAllColumns, updatePrefs]
  );

  const dropReorderColumn = useCallback(
    (targetColId: string) => {
      if (!dragColId || dragColId === targetColId) return;
      const currentOrder = orderedAllColumns.map((c) => c.id);
      const fromIdx = currentOrder.indexOf(dragColId);
      const toIdx = currentOrder.indexOf(targetColId);
      if (fromIdx < 0 || toIdx < 0) return;
      const copy = [...currentOrder];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      updatePrefs((prev) => ({ ...prev, order: copy }));
      setDragColId(null);
    },
    [dragColId, orderedAllColumns, updatePrefs]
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
    (e: React.KeyboardEvent, rowIdx: number, colIdx: number, dc: GridDisplayColumn) => {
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
      processedRows.length,
      ensureCellVisible,
      beginCellEdit,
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
            columnsPopoverOpen ||
            openHeaderMenuColId ||
            openSummaryMenu ||
            openSortMenu ||
            jumpOpen
        ),
      closeActivePopover: () => {
        if (columnsPopoverOpen || openHeaderMenuColId || openSummaryMenu || openSortMenu || jumpOpen) {
          setColumnsPopoverOpen(false);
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
      columnsPopoverOpen,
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

  const toggleGroupCollapsed = (groupKey: ColumnKindGroupKey) => {
    updatePrefs((prev) => {
      const exists = prev.collapsedGroups.includes(groupKey);
      return {
        ...prev,
        collapsedGroups: exists
          ? prev.collapsedGroups.filter((g) => g !== groupKey)
          : [...prev.collapsedGroups, groupKey],
      };
    });
  };

  const statusChips: { id: PenilaianStatusFilter; label: string }[] = [
    { id: 'all', label: t('penilaian.toolbar.statusAll') },
    { id: 'ungraded', label: t('penilaian.toolbar.statusUngraded') },
    { id: 'incomplete', label: t('penilaian.toolbar.statusIncomplete') },
    { id: 'complete', label: t('penilaian.toolbar.statusComplete') },
    { id: 'published', label: t('penilaian.toolbar.statusPublished') },
  ];

  const hasFilters =
    Boolean(searchQuery.trim()) ||
    statusFilter !== 'all' ||
    Object.keys(columnFilters).length > 0 ||
    sectionSelection !== 'all';

  const clearAllFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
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
      {/* Toolbar */}
      <div
        className={
          isExpanded
            ? 'shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2'
            : 'rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2.5'
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Search + Status chips */}
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('penilaian.toolbar.searchPlaceholder')}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
            </div>

            {hasFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-2 py-1.5 rounded-lg text-xs font-medium text-[var(--brand-text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
              >
                {t('penilaian.state.clearFilters')}
              </button>
            )}

            <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t('penilaian.grid.colStatus')}>
              {statusChips.map((chip) => {
                const active = statusFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setStatusFilter(chip.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/35'
                        : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] border border-transparent'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right controls: Sort, Density, Jump to column, Columns popover */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Empty cells rule (lecturer): skipped or counted as 0 in the final grade */}
            <div
              className="inline-flex items-center gap-1.5"
              title={isGradesLocked ? t('penilaian.emptyMode.disabledLocked') : undefined}
            >
              <span className="text-[11px] font-medium text-[var(--text-ink-3)] whitespace-nowrap">
                {t('penilaian.emptyMode.label')}
              </span>
              <div
                role="group"
                aria-label={t('penilaian.emptyMode.label')}
                className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-0.5"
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
                      title={mode === 'skip' ? t('penilaian.emptyMode.hintSkip') : t('penilaian.emptyMode.hintZero')}
                      onClick={() => {
                        if (!active) onEmptyCellModeChange?.(mode);
                      }}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                        active
                          ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                          : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                      }`}
                    >
                      {mode === 'skip' ? t('penilaian.emptyMode.skip') : t('penilaian.emptyMode.zero')}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Density toggle */}
            <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-0.5">
              <button
                type="button"
                onClick={() => updatePrefs((p) => ({ ...p, density: 'comfortable' }))}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  prefs.density === 'comfortable'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                {t('penilaian.toolbar.densityComfortable')}
              </button>
              <button
                type="button"
                onClick={() => updatePrefs((p) => ({ ...p, density: 'compact' }))}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                  prefs.density === 'compact'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                {t('penilaian.toolbar.densityCompact')}
              </button>
            </div>

            {/* Jump to column */}
            <div className="relative" data-penilaian-popover>
              <input
                type="text"
                value={jumpQuery}
                onFocus={() => setJumpOpen(true)}
                onChange={(e) => {
                  setJumpQuery(e.target.value);
                  setJumpOpen(true);
                }}
                placeholder={t('penilaian.toolbar.jumpColumnPlaceholder')}
                className="w-36 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
              {jumpOpen && visibleColumns.length > 0 && (
                <div className="absolute right-0 mt-1.5 w-60 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-40 py-1 max-h-64 overflow-y-auto">
                  {jumpMatches.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-[var(--text-ink-3)]">
                      {t('penilaian.toolbar.jumpNoMatch')}
                    </p>
                  ) : (
                    jumpMatches.map((col) => (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => handleJumpToColumn(col)}
                        className="w-full px-3 py-2 text-left text-xs hover:bg-[var(--bg-surface-2)] flex items-center justify-between gap-2"
                      >
                        <span className="truncate font-medium text-[var(--text-ink)]">
                          {col.title}
                        </span>
                        <span className="text-[10.5px] font-mono text-[var(--text-ink-3)] shrink-0">
                          {col.weight ? `${col.weight}%` : `/${col.maxPoints}`}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Columns visibility & reorder popover */}
            <div className="relative" data-penilaian-popover>
              <button
                type="button"
                onClick={() => setColumnsPopoverOpen((v) => !v)}
                aria-expanded={columnsPopoverOpen}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-medium text-[var(--text-ink)] hover:border-[var(--border-strong)]"
              >
                <Columns3 className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                <span>
                  {t('penilaian.toolbar.columnsBtn', {
                    visible: visibleColumns.length,
                    total: columns.length,
                  })}
                </span>
              </button>

              {columnsPopoverOpen && (
                <div className="absolute right-0 mt-1.5 w-72 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl z-40 p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-ink)]">
                      {t('penilaian.toolbar.columnsTitle')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setOnlyNeedsGradingCols(false);
                        updatePrefs((p) => ({
                          ...p,
                          hiddenIds: [],
                          order: [],
                          collapsedGroups: [],
                        }));
                      }}
                      className="text-[11px] font-medium text-[var(--brand-text)] hover:underline"
                    >
                      {t('penilaian.toolbar.showAllColumns')}
                    </button>
                  </div>

                  <label className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink-2)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onlyNeedsGradingCols}
                      onChange={(e) => setOnlyNeedsGradingCols(e.target.checked)}
                    />
                    <span>{t('penilaian.toolbar.onlyNeedsGrading')}</span>
                  </label>

                  <div className="max-h-60 overflow-y-auto divide-y divide-[var(--border-subtle)]/60">
                    {orderedAllColumns.map((col, idx) => {
                      const isVisible = !hiddenSet.has(col.id);
                      return (
                        <div
                          key={col.id}
                          draggable
                          onDragStart={() => setDragColId(col.id)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => dropReorderColumn(col.id)}
                          className="py-1.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              title={t('penilaian.toolbar.dragToReorder')}
                              className="cursor-grab text-[var(--text-ink-3)]"
                            >
                              <GripVertical className="w-3.5 h-3.5" />
                            </span>
                            <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isVisible}
                                onChange={() =>
                                  updatePrefs((p) => ({
                                    ...p,
                                    hiddenIds: isVisible
                                      ? [...p.hiddenIds, col.id]
                                      : p.hiddenIds.filter((id) => id !== col.id),
                                  }))
                                }
                              />
                              <span className="truncate text-[var(--text-ink)]">{col.title}</span>
                            </label>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveColumnOrder(col.id, -1)}
                              aria-label="Move up"
                              className="p-1 rounded hover:bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] disabled:opacity-30"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === orderedAllColumns.length - 1}
                              onClick={() => moveColumnOrder(col.id, 1)}
                              aria-label="Move down"
                              className="p-1 rounded hover:bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] disabled:opacity-30"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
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
            style={{ left: `${frozenWidth + 8}px` }}
            className="absolute top-14 z-30 w-7 h-7 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 shadow-md flex items-center justify-center text-[var(--text-ink)] hover:border-[var(--brand-action)] hover:text-[var(--brand-text)] transition-colors"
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
            style={{ right: `${pinnedRightWidth + 8}px` }}
            className="absolute top-14 z-30 w-7 h-7 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)]/95 shadow-md flex items-center justify-center text-[var(--text-ink)] hover:border-[var(--brand-action)] hover:text-[var(--brand-text)] transition-colors"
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

                  {/* Middle Kind Bands */}
                  <div className="flex items-stretch shrink-0" style={{ width: `${colWindow.totalWidthPx}px` }}>
                    {bands.map((band) => {
                      const bandWidth = band.displayColumns.reduce((sum, dc) => {
                        const w = dc.isGroupSummary
                          ? GROUP_SUMMARY_COL_WIDTH
                          : clampColumnWidth(prefs.widths[dc.id] ?? COL_DEFAULT_WIDTH, false);
                        return sum + w;
                      }, 0);
                      const groupLabel = t(`penilaian.grid.group.${band.groupKey}`);
                      return (
                        <div
                          key={band.groupKey}
                          style={{ width: `${bandWidth}px` }}
                          className="shrink-0 px-2 flex items-center justify-between border-r border-[var(--border-subtle)] overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => toggleGroupCollapsed(band.groupKey)}
                            title={
                              band.collapsed
                                ? t('penilaian.grid.groupExpand', {
                                    group: groupLabel,
                                    count: band.totalColumnsInGroup,
                                  })
                                : t('penilaian.grid.groupCollapse', {
                                    group: groupLabel,
                                    count: band.totalColumnsInGroup,
                                  })
                            }
                            className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--text-ink-2)] hover:text-[var(--brand-text)] truncate"
                          >
                            {band.collapsed ? (
                              <ChevronRight className="w-3 h-3 shrink-0" />
                            ) : (
                              <ChevronDown className="w-3 h-3 shrink-0" />
                            )}
                            <span className="truncate">{groupLabel}</span>
                            <span className="font-mono text-[10px] opacity-75">
                              ({band.totalColumnsInGroup})
                            </span>
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Right Summary Corner */}
                  <div
                    style={{ width: `${RESULT_TOTAL_WIDTH}px` }}
                    className={`${
                      prefs.rightPinned ? 'sticky right-0 z-30' : ''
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
                      {openSummaryMenu && (
                        <div className="absolute right-0 mt-1 w-60 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-50 py-1 text-xs normal-case tracking-normal font-normal text-[var(--text-ink)]">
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
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Row 2: Column Headers */}
              <div className="flex items-stretch h-16 bg-[var(--bg-surface)]">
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
                        const delta = e.key === 'ArrowLeft' ? -8 : 8;
                        updatePrefs((p) => ({
                          ...p,
                          studentWidth: clampColumnWidth(p.studentWidth + delta, true),
                        }));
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
                      onMouseDown={(e) =>
                        startColumnResize(e, '__student__', true, studentColWidth)
                      }
                      onDoubleClick={() => autoFitColumn('__student__', true)}
                      title={t('penilaian.colMenu.resetWidths')}
                      className="absolute top-0 right-0 bottom-0 w-1.5 cursor-col-resize hover:bg-[var(--brand-action)]/45 transition-colors"
                    />
                  </div>
                  <div
                    role="columnheader"
                    style={{ width: `${KELAS_COL_W}px` }}
                    className="shrink-0 px-2 py-2 flex items-center gap-1 bg-[var(--bg-surface)] border-r border-[var(--border-subtle)]"
                  >
                    <span className="flex-1 min-w-0 text-xs font-semibold text-[var(--text-ink)] truncate">
                      {t('penilaian.grid.colClass')}
                    </span>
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
                      const groupLabel = t(`penilaian.grid.group.${dc.groupKey}`);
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
                              onClick={() => toggleGroupCollapsed(dc.groupKey)}
                              className="text-left group min-w-0 flex-1"
                            >
                              <span className="text-[11px] font-semibold text-[var(--brand-text)] group-hover:underline block truncate">
                                {t('penilaian.grid.groupSubtotal', { group: groupLabel })}
                              </span>
                              <span className="text-[10px] text-[var(--text-ink-3)] font-mono">
                                {dc.sourceColumns.length} col (%)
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
                    const tooltipText = [
                      col.title,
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
                        className={`shrink-0 px-2.5 py-2 border-r border-[var(--border-subtle)] relative flex flex-col justify-between transition-colors ${
                          isHighlighted ? 'bg-[var(--brand-tint)]' : 'bg-[var(--bg-surface)]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-1 min-w-0">
                          <button
                            type="button"
                            data-penilaian-popover
                            onClick={() =>
                              setOpenHeaderMenuColId(menuOpen ? null : col.id)
                            }
                            className="flex items-center gap-1.5 min-w-0 text-left group flex-1"
                          >
                            {sourceIcon(col)}
                            <span className="text-xs font-semibold text-[var(--text-ink)] group-hover:text-[var(--brand-text)] truncate">
                              {col.title}
                            </span>
                          </button>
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

                        <div className="flex items-center justify-between gap-1 text-[10.5px] font-mono tabular-nums text-[var(--text-ink-3)]">
                          <span className="truncate">
                            {t('penilaian.grid.maxShort', { max: col.maxPoints })}
                          </span>
                          <span className="shrink-0 font-semibold text-[var(--text-ink-2)]">
                            {col.weight !== null && col.weight > 0
                              ? `${col.weight}%`
                              : col.kind === 'bonus'
                              ? `+${col.bonusMax ?? 10}`
                              : '-'}
                          </span>
                        </div>

                        {/* Column header action menu */}
                        {menuOpen && (
                          <div
                            data-penilaian-popover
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
                          </div>
                        )}

                        {/* 6px Right-edge Resize Handle */}
                        <div
                          data-resize-handle
                          onMouseDown={(e) => startColumnResize(e, col.id, false, width)}
                          onDoubleClick={() => autoFitColumn(col.id, false, col)}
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
                  style={{ width: `${RESULT_TOTAL_WIDTH}px` }}
                  className={`${
                    prefs.rightPinned ? 'sticky right-0 z-30' : ''
                  } shrink-0 flex items-stretch bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] ${
                    prefs.rightPinned && canScrollRight
                      ? 'shadow-[-4px_0_10px_-4px_rgba(0,0,0,0.18)]'
                      : ''
                  }`}
                >
                  <div
                    role="columnheader"
                    style={{ width: `${RESULT_FINAL_WIDTH}px` }}
                    className="shrink-0 px-2 py-2 flex items-center justify-between gap-1 text-xs font-semibold text-[var(--text-ink)] border-r border-[var(--border-subtle)]"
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
                  </div>
                  <div
                    role="columnheader"
                    style={{ width: `${RESULT_GRADE_WIDTH}px` }}
                    className="shrink-0 px-1.5 py-2 flex items-center justify-between gap-0.5 text-xs font-semibold text-[var(--text-ink)] border-r border-[var(--border-subtle)]"
                  >
                    <span className="truncate min-w-0">{t('penilaian.grid.colGrade')}</span>
                    <HeaderSortMenu
                      label={t('penilaian.grid.colGrade')}
                      open={openSortMenu === 'grade'}
                      onOpenChange={(o) => setSortMenu('grade', o)}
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
                  </div>
                  <div
                    role="columnheader"
                    style={{ width: `${RESULT_STATUS_WIDTH}px` }}
                    className="shrink-0 px-2.5 py-2 flex items-center justify-between gap-1 text-xs font-semibold text-[var(--text-ink)]"
                  >
                    <span className="truncate min-w-0">{t('penilaian.grid.colStatus')}</span>
                    <HeaderSortMenu
                      label={t('penilaian.grid.colStatus')}
                      open={openSortMenu === 'status'}
                      onOpenChange={(o) => setSortMenu('status', o)}
                      sortDir={sortDirFor('status')}
                      filterActive={statusFilter !== 'all'}
                    >
                      <MenuSection title={t('penilaian.colSort.statusRank')}>
                        <MenuItem active={isSortActive('status', 'asc')} onClick={() => pickSort('status', 'asc')}>
                          {t('penilaian.colSort.lowHigh')}
                        </MenuItem>
                        <MenuItem active={isSortActive('status', 'desc')} onClick={() => pickSort('status', 'desc')}>
                          {t('penilaian.colSort.highLow')}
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
                          style={{ width: `${KELAS_COL_W}px` }}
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

                          const readOnlyTooltip =
                            col.sourceType === 'assignment'
                              ? t('penilaian.grid.tooltipAssignment')
                              : col.sourceType === 'live_session'
                              ? isUnreleasedLive
                                ? t('penilaian.grid.tooltipLiveUnreleased')
                                : t('penilaian.grid.tooltipLive')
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
                                  : showEmptyRed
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
                                  onOpenAssignment(col.sourceId);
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
                                    <span className="text-xs font-mono tabular-nums font-medium text-[var(--text-ink)]">
                                      {cell.score}
                                    </span>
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
                        style={{ width: `${RESULT_TOTAL_WIDTH}px` }}
                        className={`${
                          prefs.rightPinned ? 'sticky right-0 z-10' : ''
                        } shrink-0 flex items-stretch bg-[var(--bg-surface)] group-hover:bg-[var(--bg-surface-2)] border-l border-[var(--border-subtle)] cursor-pointer transition-colors ${
                          prefs.rightPinned && canScrollRight
                            ? 'shadow-[-4px_0_10px_-4px_rgba(0,0,0,0.16)]'
                            : ''
                        }`}
                      >
                        <div
                          title={finalCellTitle}
                          style={{ width: `${RESULT_FINAL_WIDTH}px` }}
                          className="shrink-0 px-2.5 flex items-center justify-end font-mono tabular-nums text-xs font-bold text-[var(--text-ink)] border-r border-[var(--border-subtle)]/70"
                        >
                          {effective.finalPercentage !== null
                            ? effective.finalPercentage.toFixed(1)
                            : '-'}
                        </div>
                        <div
                          style={{ width: `${RESULT_GRADE_WIDTH}px` }}
                          className="shrink-0 px-2 flex items-center justify-center border-r border-[var(--border-subtle)]/70"
                        >
                          {effective.letterGrade ? (
                            <span className="px-2 py-0.5 rounded-md bg-[var(--brand-tint)] text-[var(--brand-text)] text-xs font-bold font-mono">
                              {effective.letterGrade}
                            </span>
                          ) : (
                            <span className="text-xs text-[var(--text-ink-3)]/50">-</span>
                          )}
                        </div>
                        <div
                          style={{ width: `${RESULT_STATUS_WIDTH}px` }}
                          className="shrink-0 px-2 flex items-center justify-center"
                        >
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10.5px] font-semibold truncate ${STATUS_BADGE_CLASSES[status]}`}
                          >
                            {t(`penilaian.status.${status}`)}
                          </span>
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
          <span className="inline-flex items-center gap-1 font-mono tabular-nums">
            <Check className="w-3 h-3 text-[var(--semantic-success)]" />
            {processedRows.length}/{rows.length}
          </span>
        </div>
      </div>
    </div>
  );
});
