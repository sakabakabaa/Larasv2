import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Download,
  Eye,
  EyeOff,
  FileText,
  GitPullRequest,
  History,
  Lock,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Trash2,
  Unlock,
  Users,
} from 'lucide-react';
import type {
  Course,
  GradebookBulkAction,
  GradebookCsvScope,
  GradebookEntryStatus,
  StudentProfile,
} from '../../types/lms';
import {
  CourseGradebookLedger,
  ResolvedGradebookCell,
  ResolvedGradebookColumn,
  UNMAPPED_COMPONENT_CODE,
} from '../../shared/gradebook';
import {
  DEFAULT_GRADEBOOK_SORT,
  filterGradebookRows,
  scopeGradebookLedger,
  sortGradebookRows,
  type GradebookSortKey,
} from '../../shared/gradebookClassView';
import { countRosterBySection, effectiveSectionSelection } from '../../shared/rosterView';
import type { SectionSelection } from '../../shared/penilaianSort';
import { ClassFilterSelect, useClassSelectionLabel } from '../course/ClassFilterSelect';
import type { ClassSection } from '../../data/api/types';
import { useLMS } from '../../context/LMSContext';
import { ApiError, generateRequestId, getApi } from '../../data/api';
import { useT, type TKey } from '../../i18n';
import { EmptyState, ErrorState } from '../states';
import {
  ColumnFormValues,
  GradebookCellModal,
  GradebookColumnModal,
  GradebookConfirmModal,
  GradebookExportModal,
  PendingBulkConfirmation,
} from './GradebookModals';
import { GradebookChangeSetsModal } from './GradebookChangeSetsModal';
import {
  ClassSegmentedControl,
  DropdownMenu,
  MenuSeparator,
  menuItemClass,
  menuItemDangerClass,
} from './GradebookControls';
import { Select } from '../ui/controls';

interface GradebookLecturerGridProps {
  course: Course;
  ledger: CourseGradebookLedger;
  /** Classes of the course. Class controls show only when there is at least one. */
  sections?: ClassSection[];
}

const GRADEBOOK_SORT_OPTIONS: { key: GradebookSortKey; label: TKey }[] = [
  { key: 'name-asc', label: 'sections.sort.nameAsc' },
  { key: 'name-desc', label: 'sections.sort.nameDesc' },
  { key: 'nim-asc', label: 'sections.sort.nimAsc' },
  { key: 'score-desc', label: 'gradebook.sort.finalDesc' },
  { key: 'score-asc', label: 'gradebook.sort.finalAsc' },
];

const toolbarSelectClass =
  'h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)] max-w-full';

/** Chevron for a sortable header: active direction, or a faint neutral icon. */
const SortChevron: React.FC<{ direction: 'ascending' | 'descending' | 'none' }> = ({ direction }) =>
  direction === 'ascending' ? (
    <ChevronUp className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
  ) : direction === 'descending' ? (
    <ChevronDown className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
  ) : (
    <ChevronsUpDown className="w-3 h-3 opacity-50" aria-hidden="true" />
  );

interface EditingCellState {
  rowIdx: number;
  colIdx: number;
  value: string;
}

export const GradebookLecturerGrid: React.FC<GradebookLecturerGridProps> = ({
  course,
  ledger,
  sections = [],
}) => {
  const {
    submissions,
    navigate,
    pushToast,
    releaseBatchForCourseOrAssignment,
    createOrUpsertGradebookColumn,
    ensurePersistedGradebookColumn,
    updateGradebookColumn,
    deleteGradebookColumn,
    upsertGradebookEntry,
    applyGradebookBulkAction,
    syncGradebookWithRps,
    exportGradebookCsv,
    refreshWorkspace,
  } = useLMS();
  const t = useT();

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [componentFilter, setComponentFilter] = useState<string>('ALL');
  const [classFilter, setClassFilter] = useState<SectionSelection>('all');
  const [sortKey, setSortKey] = useState<GradebookSortKey>(DEFAULT_GRADEBOOK_SORT);

  // Header "More" menu and per-column "..." menu (DropdownMenu handles keyboard and outside press)
  const [moreOpen, setMoreOpen] = useState(false);
  const [openMenuColId, setOpenMenuColId] = useState<string | null>(null);

  // Inline editing & keyboard focus
  const [focusedPos, setFocusedPos] = useState<{ rowIdx: number; colIdx: number } | null>(null);
  const [editing, setEditing] = useState<EditingCellState | null>(null);
  const [savingCellKey, setSavingCellKey] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cellRefs = useRef<Record<string, HTMLTableCellElement | null>>({});

  // Modals & async flags
  const [colModalState, setColModalState] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    column: ResolvedGradebookColumn | null;
  }>({ open: false, mode: 'create', column: null });
  const [colSaving, setColSaving] = useState(false);

  const [cellModalState, setCellModalState] = useState<{
    open: boolean;
    column: ResolvedGradebookColumn | null;
    student: StudentProfile | null;
    cell: ResolvedGradebookCell | null;
  }>({ open: false, column: null, student: null, cell: null });
  const [cellModalSaving, setCellModalSaving] = useState(false);

  const [pendingBulk, setPendingBulk] = useState<PendingBulkConfirmation | null>(null);
  const [pendingDeleteCol, setPendingDeleteCol] = useState<ResolvedGradebookColumn | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [syncingRps, setSyncingRps] = useState(false);

  const [releasing, setReleasing] = useState(false);
  const [releaseError, setReleaseError] = useState<ApiError | null>(null);
  const pendingReleaseReqRef = useRef<string | null>(null);

  // Staged Change Sets workflow
  const [stageMode, setStageMode] = useState(false);
  const [stagedChanges, setStagedChanges] = useState<
    Record<
      string,
      {
        column: ResolvedGradebookColumn;
        studentId: string;
        studentName: string;
        score: number | null;
        status: GradebookEntryStatus;
        note: string | null;
      }
    >
  >({});
  const [changeSetTitle, setChangeSetTitle] = useState('');
  const [changeSetReason, setChangeSetReason] = useState('');
  const [submittingChangeSet, setSubmittingChangeSet] = useState(false);
  const [changeSetsModalOpen, setChangeSetsModalOpen] = useState(false);

  const stagedList = useMemo(() => Object.values(stagedChanges), [stagedChanges]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing?.rowIdx, editing?.colIdx]);

  // Class view: filter by class, then search, then sort. Summary numbers and visible columns follow the class.
  const hasSections = sections.length > 0;
  const sectionIds = useMemo(() => sections.map((sec) => sec.id), [sections]);
  const activeClass = effectiveSectionSelection(classFilter, sectionIds);
  const classCounts = useMemo(
    () => countRosterBySection(ledger.rows.map((r) => ({ sectionId: r.student.sectionId ?? null }))),
    [ledger.rows]
  );
  const classLabelOf = useClassSelectionLabel(sections);
  const scopedLedger = useMemo(
    () => scopeGradebookLedger(ledger, activeClass),
    [ledger, activeClass]
  );
  const showClassLabels = hasSections && activeClass === 'all';

  // Filtered groups & flat columns (from scopedLedger so class filtering hides non-applicable columns)
  const visibleGroups = useMemo(() => {
    if (componentFilter === 'ALL') {
      return scopedLedger.groups.filter((g) => g.columns.length > 0);
    }
    return scopedLedger.groups.filter((g) => g.code === componentFilter && g.columns.length > 0);
  }, [scopedLedger.groups, componentFilter]);

  const flatColumns = useMemo(
    () => visibleGroups.flatMap((g) => g.columns),
    [visibleGroups]
  );

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const inClass = filterGradebookRows(ledger.rows, activeClass);
    const matched = q
      ? inClass.filter(
          (r) =>
            r.student.name.toLowerCase().includes(q) ||
            r.student.nim.toLowerCase().includes(q)
        )
      : inClass;
    return sortGradebookRows(matched, sortKey);
  }, [ledger.rows, activeClass, searchQuery, sortKey]);

  // Row positions change with class, search and sort, so drop any cell focus or edit.
  useEffect(() => {
    setFocusedPos(null);
    setEditing(null);
  }, [activeClass, sortKey]);

  const toggleNameSort = () => setSortKey((k) => (k === 'name-asc' ? 'name-desc' : 'name-asc'));
  const toggleScoreSort = () => setSortKey((k) => (k === 'score-desc' ? 'score-asc' : 'score-desc'));
  const nameSortDir =
    sortKey === 'name-asc' ? 'ascending' : sortKey === 'name-desc' ? 'descending' : 'none';
  const scoreSortDir =
    sortKey === 'score-asc' ? 'ascending' : sortKey === 'score-desc' ? 'descending' : 'none';

  // Unreleased graded submissions count (compatible with existing batch release flow)
  const unreleasedSubmissionsCount = useMemo(
    () =>
      submissions.filter(
        (s) => s.courseId === course.id && s.status === 'graded' && !s.released
      ).length,
    [submissions, course.id]
  );

  const unpublishedManualOrLiveCols = useMemo(
    () =>
      ledger.columns.filter(
        (c) => !c.published && c.unreleasedCount > 0 && c.sourceType !== 'assignment'
      ),
    [ledger.columns]
  );

  const totalPublishableItems = unreleasedSubmissionsCount + unpublishedManualOrLiveCols.length;

  const focusCellElement = useCallback((rowIdx: number, colIdx: number) => {
    setFocusedPos({ rowIdx, colIdx });
    const el = cellRefs.current[`${rowIdx}:${colIdx}`];
    if (el) el.focus();
  }, []);

  const commitInlineEdit = useCallback(
    async (
      rowIdx: number,
      colIdx: number,
      rawValue: string,
      move?: 'down' | 'up' | 'right' | 'left' | 'none'
    ) => {
      const row = filteredRows[rowIdx];
      const col = flatColumns[colIdx];
      setEditing(null);

      const moveFocus = () => {
        if (!move || move === 'none') {
          focusCellElement(rowIdx, colIdx);
          return;
        }
        let nextRow = rowIdx;
        let nextCol = colIdx;
        if (move === 'down') nextRow = Math.min(filteredRows.length - 1, rowIdx + 1);
        else if (move === 'up') nextRow = Math.max(0, rowIdx - 1);
        else if (move === 'right') {
          if (colIdx + 1 < flatColumns.length) nextCol = colIdx + 1;
          else if (rowIdx + 1 < filteredRows.length) {
            nextRow = rowIdx + 1;
            nextCol = 0;
          }
        } else if (move === 'left') {
          if (colIdx - 1 >= 0) nextCol = colIdx - 1;
          else if (rowIdx - 1 >= 0) {
            nextRow = rowIdx - 1;
            nextCol = Math.max(0, flatColumns.length - 1);
          }
        }
        focusCellElement(nextRow, nextCol);
      };

      if (!row || !col || col.locked) {
        moveFocus();
        return;
      }

      const existingCell = row.cellsByColumnId[col.id];
      const trimmed = rawValue.trim();

      let nextStatus: GradebookEntryStatus = 'normal';
      let nextScore: number | null = null;

      if (/^(e|ex|excused|izin|i)$/i.test(trimmed)) {
        nextStatus = 'excused';
        nextScore = null;
      } else if (/^(m|missing|kosong)$/i.test(trimmed)) {
        nextStatus = 'missing';
        nextScore = 0;
      } else if (trimmed === '' || trimmed === '-') {
        nextStatus = 'normal';
        nextScore = null;
      } else {
        const num = Number(trimmed.replace(',', '.'));
        if (!Number.isFinite(num) || num < 0 || num > col.maxPoints * 2) {
          pushToast(t('gradebook.modal.scoreRangeError', { max: col.maxPoints }), 'error');
          moveFocus();
          return;
        }
        nextStatus = 'normal';
        nextScore = Math.round(num * 100) / 100;
      }

      // Skip network request if unchanged
      if (
        existingCell &&
        existingCell.status === nextStatus &&
        existingCell.score === nextScore
      ) {
        moveFocus();
        return;
      }

      const cellKey = `${col.id}:${row.student.id}`;
      moveFocus();

      if (stageMode) {
        setStagedChanges((prev) => ({
          ...prev,
          [cellKey]: {
            column: col,
            studentId: row.student.id,
            studentName: row.student.name,
            score: nextScore,
            status: nextStatus,
            note: existingCell?.note ?? null,
          },
        }));
        return;
      }

      setSavingCellKey(cellKey);
      const ensured = await ensurePersistedGradebookColumn(course.id, col);
      if (ensured.ok) {
        await upsertGradebookEntry(course.id, ensured.data.column.id, row.student.id, {
          score: nextScore,
          status: nextStatus,
          note: existingCell?.note ?? null,
        });
      }
      setSavingCellKey((prev) => (prev === cellKey ? null : prev));
    },
    [
      filteredRows,
      flatColumns,
      focusCellElement,
      course.id,
      stageMode,
      ensurePersistedGradebookColumn,
      upsertGradebookEntry,
      pushToast,
      t,
    ]
  );

  const startEditingCell = useCallback(
    (rowIdx: number, colIdx: number, seedChar?: string) => {
      const row = filteredRows[rowIdx];
      const col = flatColumns[colIdx];
      if (!row || !col || col.locked) return;
      const cell = row.cellsByColumnId[col.id];
      const initial =
        seedChar !== undefined
          ? seedChar
          : cell?.status === 'excused'
          ? 'E'
          : cell?.score !== null && cell?.score !== undefined
          ? String(cell.score)
          : '';
      setFocusedPos({ rowIdx, colIdx });
      setEditing({ rowIdx, colIdx, value: initial });
    },
    [filteredRows, flatColumns]
  );

  const handleCellKeyDown = (
    e: React.KeyboardEvent<HTMLTableCellElement>,
    rowIdx: number,
    colIdx: number
  ) => {
    if (editing && editing.rowIdx === rowIdx && editing.colIdx === colIdx) return;
    const row = filteredRows[rowIdx];
    const col = flatColumns[colIdx];
    if (!row || !col) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusCellElement(Math.min(filteredRows.length - 1, rowIdx + 1), colIdx);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusCellElement(Math.max(0, rowIdx - 1), colIdx);
    } else if (e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault();
      if (colIdx + 1 < flatColumns.length) focusCellElement(rowIdx, colIdx + 1);
      else if (rowIdx + 1 < filteredRows.length) focusCellElement(rowIdx + 1, 0);
    } else if (e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault();
      if (colIdx - 1 >= 0) focusCellElement(rowIdx, colIdx - 1);
      else if (rowIdx - 1 >= 0) focusCellElement(rowIdx - 1, Math.max(0, flatColumns.length - 1));
    } else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      startEditingCell(rowIdx, colIdx);
    } else if ((e.key === 'e' || e.key === 'E') && !e.metaKey && !e.ctrlKey && !col.locked) {
      e.preventDefault();
      void commitInlineEdit(rowIdx, colIdx, 'E', 'none');
    } else if (
      /^[0-9.]$/.test(e.key) &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !col.locked
    ) {
      e.preventDefault();
      startEditingCell(rowIdx, colIdx, e.key);
    }
  };

  // Column actions
  const handleToggleColumnFlag = async (
    col: ResolvedGradebookColumn,
    patch: { published?: boolean; locked?: boolean; includeInTotal?: boolean }
  ) => {
    setOpenMenuColId(null);
    const ensured = await ensurePersistedGradebookColumn(course.id, col);
    if (!ensured.ok) return;
    const res = await updateGradebookColumn(course.id, ensured.data.column.id, patch);
    if (res.ok) {
      if (typeof patch.published === 'boolean') {
        pushToast(
          patch.published
            ? t('gradebook.toast.columnPublished', { title: col.title })
            : t('gradebook.toast.columnHidden', { title: col.title }),
          'success'
        );
      } else if (typeof patch.locked === 'boolean') {
        pushToast(
          patch.locked
            ? t('gradebook.toast.columnLocked', { title: col.title })
            : t('gradebook.toast.columnUnlocked', { title: col.title }),
          'info'
        );
      }
    }
  };

  const handleSaveColumnModal = async (values: ColumnFormValues) => {
    setColSaving(true);
    try {
      if (colModalState.mode === 'create') {
        const nextSort =
          ledger.columns.reduce((max, c) => Math.max(max, c.sortOrder), 0) + 10;
        const res = await createOrUpsertGradebookColumn(course.id, {
          sourceType: 'manual',
          sourceId: null,
          kind: values.kind,
          title: values.title,
          componentCode: values.componentCode,
          maxPoints: values.maxPoints,
          weight: values.weight,
          bonusMax: values.bonusMax,
          attendanceCredit: values.attendanceCredit,
          sortOrder: nextSort,
          published: values.published,
          locked: false,
          includeInTotal: values.includeInTotal,
          dueDate: values.dueDate,
        });
        if (res.ok) {
          pushToast(t('gradebook.toast.columnCreated', { title: values.title }), 'success');
          setColModalState({ open: false, mode: 'create', column: null });
        }
      } else if (colModalState.column) {
        const ensured = await ensurePersistedGradebookColumn(course.id, colModalState.column);
        if (ensured.ok) {
          const res = await updateGradebookColumn(course.id, ensured.data.column.id, {
            title: values.title,
            kind: values.kind,
            componentCode: values.componentCode,
            maxPoints:
              colModalState.column.sourceType === 'manual' ? values.maxPoints : undefined,
            weight: values.weight,
            bonusMax: values.bonusMax,
            attendanceCredit: values.attendanceCredit,
            dueDate: colModalState.column.sourceType === 'manual' ? values.dueDate : undefined,
            published: values.published,
            includeInTotal: values.includeInTotal,
          });
          if (res.ok) {
            pushToast(t('gradebook.toast.columnUpdated', { title: values.title }), 'success');
            setColModalState({ open: false, mode: 'create', column: null });
          }
        }
      }
    } finally {
      setColSaving(false);
    }
  };

  const handleSaveCellModal = async (payload: {
    score: number | null;
    status: GradebookEntryStatus;
    note: string | null;
  }) => {
    if (!cellModalState.column || !cellModalState.student) return;
    if (stageMode) {
      const cellKey = `${cellModalState.column.id}:${cellModalState.student.id}`;
      setStagedChanges((prev) => ({
        ...prev,
        [cellKey]: {
          column: cellModalState.column!,
          studentId: cellModalState.student!.id,
          studentName: cellModalState.student!.name,
          score: payload.score,
          status: payload.status,
          note: payload.note,
        },
      }));
      setCellModalState({ open: false, column: null, student: null, cell: null });
      return;
    }
    setCellModalSaving(true);
    try {
      const ensured = await ensurePersistedGradebookColumn(course.id, cellModalState.column);
      if (ensured.ok) {
        const res = await upsertGradebookEntry(
          course.id,
          ensured.data.column.id,
          cellModalState.student.id,
          payload
        );
        if (res.ok) {
          pushToast(t('gradebook.toast.cellSaved'), 'success');
          setCellModalState({ open: false, column: null, student: null, cell: null });
        }
      }
    } finally {
      setCellModalSaving(false);
    }
  };

  const handleSubmitStagedChangeSet = async () => {
    if (stagedList.length === 0 || submittingChangeSet) return;
    const title = changeSetTitle.trim() || t('gradebook.changeSet.defaultTitle');
    setSubmittingChangeSet(true);
    try {
      const persistedIdByColKey = new Map<string, string>();
      for (const item of stagedList) {
        if (!persistedIdByColKey.has(item.column.id)) {
          const ensured = await ensurePersistedGradebookColumn(course.id, item.column);
          if (!ensured.ok) return;
          persistedIdByColKey.set(item.column.id, ensured.data.column.id);
        }
      }
      const api = getApi();
      const res = await api.gradebook.createChangeSet(
        course.id,
        {
          title,
          reason: changeSetReason.trim() || undefined,
          submitForApproval: true,
          items: stagedList.map((item) => ({
            columnId: persistedIdByColKey.get(item.column.id)!,
            studentId: item.studentId,
            score: item.score,
            status: item.status,
            note: item.note,
          })),
        },
        generateRequestId()
      );
      if (res.ok) {
        setStagedChanges({});
        setChangeSetTitle('');
        setChangeSetReason('');
        pushToast(t('gradebook.changeSet.toastStaged'), 'success');
        setChangeSetsModalOpen(true);
      } else {
        pushToast(res.error.message, 'error');
      }
    } finally {
      setSubmittingChangeSet(false);
    }
  };

  const openBulkConfirm = (col: ResolvedGradebookColumn, action: GradebookBulkAction) => {
    setOpenMenuColId(null);
    let affected = 0;
    for (const row of ledger.rows) {
      const cell = row.cellsByColumnId[col.id];
      if (action === 'set_missing_zero' || action === 'excuse_missing') {
        if (!cell || (cell.score === null && cell.status !== 'excused')) affected += 1;
      } else if (action === 'clear_zeros') {
        if (cell && (cell.score === 0 || cell.status === 'missing')) affected += 1;
      }
    }
    setPendingBulk({ column: col, action, affectedCount: affected });
  };

  const handleConfirmBulk = async () => {
    if (!pendingBulk) return;
    setConfirmBusy(true);
    try {
      const ensured = await ensurePersistedGradebookColumn(course.id, pendingBulk.column);
      if (ensured.ok) {
        const res = await applyGradebookBulkAction(
          course.id,
          ensured.data.column.id,
          pendingBulk.action
        );
        if (res.ok) {
          setPendingBulk(null);
        }
      }
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleConfirmDeleteCol = async () => {
    if (!pendingDeleteCol?.persistedId) return;
    setConfirmBusy(true);
    try {
      const res = await deleteGradebookColumn(course.id, pendingDeleteCol.persistedId);
      if (res.ok) {
        setPendingDeleteCol(null);
      }
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleSyncRps = async () => {
    if (syncingRps) return;
    setSyncingRps(true);
    try {
      await syncGradebookWithRps(course.id);
    } finally {
      setSyncingRps(false);
    }
  };

  const handlePublishReadyGrades = async () => {
    if (releasing) return;
    setReleasing(true);
    setReleaseError(null);
    try {
      if (unreleasedSubmissionsCount > 0) {
        const reqId = pendingReleaseReqRef.current ?? generateRequestId();
        pendingReleaseReqRef.current = reqId;
        const res = await releaseBatchForCourseOrAssignment(course.id, undefined, reqId);
        if (res.ok) {
          pendingReleaseReqRef.current = null;
        } else {
          setReleaseError(res.error);
          return;
        }
      }
      // Also publish any manual/live/attendance columns that have unpublished scores
      for (const col of unpublishedManualOrLiveCols) {
        const ensured = await ensurePersistedGradebookColumn(course.id, col);
        if (ensured.ok) {
          await updateGradebookColumn(course.id, ensured.data.column.id, { published: true });
        }
      }
      if (unreleasedSubmissionsCount === 0 && unpublishedManualOrLiveCols.length > 0) {
        pushToast(
          t('gradebook.toast.columnsPublishedCount', {
            count: unpublishedManualOrLiveCols.length,
          }),
          'success'
        );
      }
    } finally {
      setReleasing(false);
    }
  };

  const handleDownloadCsv = async (options: {
    scope: GradebookCsvScope;
    delimiter: ',' | ';';
  }) => {
    setExporting(true);
    try {
      const res = await exportGradebookCsv(course.id, {
        ...options,
        ...(hasSections && activeClass !== 'all' ? { sectionId: activeClass } : {}),
      });
      if (res.ok) {
        const blob = new Blob([res.data.csv], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = res.data.filename;
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        pushToast(t('gradebook.toast.exportSuccess'), 'success');
        setExportModalOpen(false);
      }
    } finally {
      setExporting(false);
    }
  };

  const renderSourceTag = (col: ResolvedGradebookColumn) => {
    switch (col.sourceType) {
      case 'assignment':
        return t('gradebook.sourceShort.assignment');
      case 'live_session':
        return t('gradebook.sourceShort.live_session');
      case 'attendance':
        return t('gradebook.sourceShort.attendance');
      default:
        return t('gradebook.sourceShort.manual');
    }
  };

  return (
    <div className="space-y-4">
      {releaseError && (
        <ErrorState
          error={releaseError}
          title={t('courseGrades.releaseFailed')}
          onRetry={handlePublishReadyGrades}
        />
      )}

      {/* RPS Weight Status Banner (when unconfigured or != 100%) */}
      {!ledger.rpsWeightBalanced && (
        <div
          role="status"
          className="rounded-xl border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div>
              <p className="font-semibold text-[var(--text-ink)]">
                {ledger.calculationMode === 'points_fallback'
                  ? t('gradebook.rpsBanner.unconfiguredTitle')
                  : t('gradebook.rpsBanner.imbalancedTitle', {
                      total: ledger.configuredWeightPct,
                    })}
              </p>
              <p className="text-[var(--text-ink-2)] mt-0.5">
                {ledger.calculationMode === 'points_fallback'
                  ? t('gradebook.rpsBanner.unconfiguredDesc')
                  : t('gradebook.rpsBanner.imbalancedDesc')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate({ view: 'rps', courseId: course.id })}
            className="px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap self-start sm:self-center"
          >
            {t('gradebook.rpsBanner.openRps')}
          </button>
        </div>
      )}

      {/* Band 1: quiet summary on the left, one primary action plus More on the right */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 pb-3 border-b border-[var(--border-subtle)]">
          <dl className="flex flex-wrap items-center gap-y-2 text-xs m-0">
            <div className="flex items-baseline gap-2 pr-4">
              <dt className="text-[var(--text-ink-3)]">{t('gradebook.kpi.classAvg')}</dt>
              <dd className="m-0 font-mono-tabular font-medium text-sm text-[var(--text-ink)]">
                {scopedLedger.classAveragePct !== null ? `${scopedLedger.classAveragePct}%` : '–'}
              </dd>
            </div>
            <div className="flex items-baseline gap-2 px-4 border-l border-[var(--border-subtle)]">
              <dt className="text-[var(--text-ink-3)]">{t('gradebook.kpi.students')}</dt>
              <dd className="m-0 font-mono-tabular font-medium text-sm text-[var(--text-ink)]">
                {scopedLedger.rows.length}
              </dd>
            </div>
            <div className="flex items-baseline gap-2 pl-4 border-l border-[var(--border-subtle)]">
              <dt className="text-[var(--text-ink-3)]">{t('gradebook.kpi.unreleased')}</dt>
              <dd
                className={`m-0 font-mono-tabular font-medium text-sm ${
                  scopedLedger.totalUnreleasedCount > 0
                    ? 'text-[var(--brand-text)]'
                    : 'text-[var(--text-ink)]'
                }`}
              >
                {scopedLedger.totalUnreleasedCount}
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-2">
            {stageMode && (
              <span
                role="status"
                title={t('gradebook.changeSet.stageModeOn')}
                className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-text)] mr-1"
              >
                <GitPullRequest className="w-3.5 h-3.5" aria-hidden="true" />
                {t('gradebook.changeSet.stagingShort')}
              </span>
            )}

            {totalPublishableItems > 0 ? (
              <button
                type="button"
                disabled={releasing}
                onClick={() => void handlePublishReadyGrades()}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                {releasing
                  ? t('courseGrades.publishing')
                  : t('gradebook.action.publishReady', {
                      count: ledger.totalUnreleasedCount || totalPublishableItems,
                    })}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setColModalState({ open: true, mode: 'create', column: null })}
                className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                {t('gradebook.action.addColumn')}
              </button>
            )}

            <DropdownMenu
              open={moreOpen}
              onOpenChange={setMoreOpen}
              ariaLabel={t('gradebook.action.more')}
              placement="bottom-right"
              menuClassName="w-60"
              renderTrigger={(triggerProps) => (
                <button
                  {...triggerProps}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] aria-expanded:bg-[var(--bg-surface-2)] aria-expanded:text-[var(--text-ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 whitespace-nowrap"
                >
                  <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('gradebook.action.more')}
                  <ChevronDown className="w-3 h-3 opacity-60" aria-hidden="true" />
                </button>
              )}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => setColModalState({ open: true, mode: 'create', column: null })}
                className={menuItemClass}
              >
                <Plus className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                {t('gradebook.action.addColumn')}
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={syncingRps}
                onClick={() => void handleSyncRps()}
                className={menuItemClass}
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 text-[var(--text-ink-3)] ${syncingRps ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {t('gradebook.action.syncRps')}
              </button>
              <MenuSeparator />
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={stageMode}
                onClick={() => setStageMode((v) => !v)}
                className={menuItemClass}
              >
                <GitPullRequest
                  className={`w-3.5 h-3.5 ${stageMode ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'}`}
                  aria-hidden="true"
                />
                <span className="flex-1">{t('gradebook.action.stageMode')}</span>
                {stageMode && (
                  <Check className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => setChangeSetsModalOpen(true)}
                className={menuItemClass}
              >
                <History className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                {t('gradebook.changeSet.openModalBtn')}
              </button>
              <MenuSeparator />
              <button
                type="button"
                role="menuitem"
                onClick={() => setExportModalOpen(true)}
                className={menuItemClass}
              >
                <Download className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                {t('gradebook.action.exportCsv')}
              </button>
            </DropdownMenu>
          </div>
        </div>

        {/* Band 2: one control row (class, search, sort, component tabs); wraps below 1100px */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {hasSections &&
            (sections.length <= 4 ? (
              <ClassSegmentedControl
                value={activeClass}
                onChange={setClassFilter}
                sections={sections}
                counts={classCounts}
              />
            ) : (
              <ClassFilterSelect
                value={activeClass}
                onChange={setClassFilter}
                sections={sections}
                counts={classCounts}
                className={toolbarSelectClass}
              />
            ))}

          <div className="relative w-full sm:w-56">
            <Search
              className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('gradebook.searchPlaceholder')}
              aria-label={t('gradebook.searchPlaceholder')}
              className="w-full h-8 pl-8 pr-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:border-[var(--brand-action)] focus:bg-[var(--bg-surface)]"
            />
          </div>

          <Select
            aria-label={t('sections.sortLabel')}
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as GradebookSortKey)}
            className={toolbarSelectClass}
          >
            {GRADEBOOK_SORT_OPTIONS.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {t(opt.label)}
              </option>
            ))}
          </Select>

          {/* RPS component tabs: quiet underline tabs, own row below 1100px */}
          <div
            role="group"
            aria-label={t('gradebook.filter.componentsLabel')}
            className="flex items-center gap-1 overflow-x-auto min-w-0 basis-full min-[1100px]:basis-auto min-[1100px]:ml-auto"
          >
            {[
              { code: 'ALL', label: t('gradebook.filter.all'), weight: 0 },
              ...ledger.groups
                .filter((g) => g.columns.length > 0)
                .map((g) => ({
                  code: g.code,
                  label: g.code === UNMAPPED_COMPONENT_CODE ? t('gradebook.unmapped') : g.title,
                  weight: g.weight,
                })),
            ].map((tab) => {
              const active = componentFilter === tab.code;
              return (
                <button
                  key={tab.code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setComponentFilter(tab.code)}
                  className={`h-8 px-2.5 -mb-px border-b-2 text-xs whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]/40 rounded-t ${
                    active
                      ? 'border-[var(--brand-action)] text-[var(--text-ink)] font-medium bg-[var(--brand-tint)]/40'
                      : 'border-transparent text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {tab.label}
                  {tab.weight > 0 && (
                    <span className="font-mono-tabular text-[10.5px] text-[var(--text-ink-3)] ml-1.5">
                      {tab.weight}%
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Staged Change Set Submission Bar */}
      {stagedList.length > 0 && (
        <div className="rounded-xl border border-[var(--brand-action)]/40 bg-[var(--brand-tint)] px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <span className="font-semibold text-[var(--brand-text)] whitespace-nowrap">
              {t('gradebook.changeSet.stagedCount', { count: stagedList.length })}
            </span>
            <input
              type="text"
              value={changeSetTitle}
              onChange={(e) => setChangeSetTitle(e.target.value)}
              placeholder={t('gradebook.changeSet.titlePlaceholder')}
              maxLength={140}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] min-w-[180px] flex-1"
            />
            <input
              type="text"
              value={changeSetReason}
              onChange={(e) => setChangeSetReason(e.target.value)}
              placeholder={t('gradebook.changeSet.reasonPlaceholder')}
              maxLength={300}
              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] min-w-[180px] flex-1"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={submittingChangeSet}
              onClick={() => setStagedChanges({})}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
            >
              {t('gradebook.changeSet.discardBtn')}
            </button>
            <button
              type="button"
              disabled={submittingChangeSet}
              onClick={() => void handleSubmitStagedChangeSet()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
            >
              <GitPullRequest className="w-3.5 h-3.5" />
              {submittingChangeSet ? t('common.saving') : t('gradebook.changeSet.submitStagedBtn')}
            </button>
          </div>
        </div>
      )}

      {/* Spreadsheet Grid */}
      {ledger.rows.length === 0 ? (
        <EmptyState
          icon={Users}
          title={t('gradebook.empty.noStudentsTitle')}
          description={t('gradebook.empty.noStudentsDesc')}
        />
      ) : flatColumns.length === 0 ? (
        <EmptyState
          icon={Calculator}
          title={t('gradebook.empty.noColumnsTitle')}
          description={t('gradebook.empty.noColumnsDesc')}
          action={{
            label: t('gradebook.action.addColumn'),
            onClick: () => setColModalState({ open: true, mode: 'create', column: null }),
          }}
        />
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                {/* Row 1: component group headers, plus the sortable Student and Final Grade headers */}
                <tr className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-ink-2)]">
                  <th
                    rowSpan={2}
                    aria-sort={nameSortDir}
                    className="sticky left-0 z-20 bg-[var(--bg-surface-2)] border-r border-[var(--border-subtle)] py-2.5 px-4 font-medium min-w-[200px] align-bottom"
                  >
                    <button
                      type="button"
                      onClick={toggleNameSort}
                      aria-label={t('gradebook.sortByName')}
                      className="inline-flex items-center gap-1 uppercase tracking-wide text-[11px] font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 rounded"
                    >
                      {t('courseGrades.colStudent')}
                      <SortChevron direction={nameSortDir} />
                    </button>
                  </th>

                  {visibleGroups.map((group) => (
                    <th
                      key={group.code}
                      colSpan={group.columns.length}
                      className="py-1.5 px-3 font-medium text-[var(--text-ink-2)] border-r border-[var(--border-subtle)] text-left whitespace-nowrap"
                    >
                      <span>
                        {group.code === UNMAPPED_COMPONENT_CODE
                          ? t('gradebook.unmapped')
                          : group.title}
                      </span>
                      {group.weight > 0 && (
                        <span className="font-mono-tabular font-normal text-[var(--text-ink-3)] ml-1.5">
                          {group.weight}%
                        </span>
                      )}
                    </th>
                  ))}

                  <th
                    rowSpan={2}
                    aria-sort={scoreSortDir}
                    className="sticky right-0 z-20 bg-[var(--bg-surface-2)] border-l border-[var(--border-subtle)] py-2.5 px-4 font-medium text-right min-w-[144px] align-bottom"
                  >
                    <button
                      type="button"
                      onClick={toggleScoreSort}
                      aria-label={t('gradebook.sortByFinal')}
                      className="inline-flex items-center gap-1 uppercase tracking-wide text-[11px] font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 rounded"
                    >
                      {t('gradebook.col.finalGrade')}
                      <SortChevron direction={scoreSortDir} />
                    </button>
                  </th>
                </tr>

                {/* Row 2: title and max score; status and actions live in the "..." menu */}
                <tr className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-ink-3)]">
                  {flatColumns.map((col) => {
                    const isMenuOpen = openMenuColId === col.id;
                    const stateText = [
                      !col.published ? t('gradebook.colState.hidden') : null,
                      col.locked ? t('gradebook.colState.locked') : null,
                      !col.includeInTotal ? t('gradebook.excludedShort') : null,
                    ]
                      .filter(Boolean)
                      .join(', ');
                    return (
                      <th
                        key={col.id}
                        className="group/col py-2 pl-1.5 pr-3 font-normal border-r border-[var(--border-subtle)] min-w-[128px] max-w-[180px] align-bottom"
                      >
                        <div className="flex items-end gap-0.5">
                          <DropdownMenu
                            open={isMenuOpen}
                            onOpenChange={(next) => setOpenMenuColId(next ? col.id : null)}
                            ariaLabel={t('gradebook.colMenu.aria', { title: col.title })}
                            placement="bottom-left"
                            menuClassName="w-56"
                            className="shrink-0"
                            renderTrigger={(triggerProps) => (
                              <button
                                {...triggerProps}
                                aria-label={t('gradebook.colMenu.aria', { title: col.title })}
                                className="p-1 rounded text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 transition-opacity lg:opacity-0 lg:group-hover/col:opacity-100 lg:group-focus-within/col:opacity-100 lg:pointer-coarse:opacity-100 aria-expanded:opacity-100 aria-expanded:bg-[var(--bg-surface-3)]"
                              >
                                <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            )}
                          >
                            {/* Quiet status summary: where the column comes from and its state */}
                            <div className="px-3 pt-1 pb-2 mb-1 border-b border-[var(--border-subtle)]">
                              <div className="text-xs font-medium text-[var(--text-ink)] truncate">
                                {col.title}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-[var(--text-ink-3)]">
                                <span>{renderSourceTag(col)}</span>
                                {!col.published && (
                                  <span className="inline-flex items-center gap-1">
                                    <EyeOff className="w-3 h-3" aria-hidden="true" />
                                    {t('gradebook.colState.hidden')}
                                  </span>
                                )}
                                {col.locked && (
                                  <span className="inline-flex items-center gap-1 text-[var(--semantic-warning)]">
                                    <Lock className="w-3 h-3" aria-hidden="true" />
                                    {t('gradebook.colState.locked')}
                                  </span>
                                )}
                                {!col.includeInTotal && <span>{t('gradebook.excludedShort')}</span>}
                              </div>
                            </div>

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() =>
                                void handleToggleColumnFlag(col, { published: !col.published })
                              }
                              className={menuItemClass}
                            >
                              {col.published ? (
                                <EyeOff className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                              ) : (
                                <Eye className="w-3.5 h-3.5 text-[var(--semantic-success)]" aria-hidden="true" />
                              )}
                              <span>
                                {col.published
                                  ? t('gradebook.colMenu.hide')
                                  : t('gradebook.colMenu.publish')}
                              </span>
                            </button>

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() =>
                                void handleToggleColumnFlag(col, { locked: !col.locked })
                              }
                              className={menuItemClass}
                            >
                              {col.locked ? (
                                <Unlock className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                              ) : (
                                <Lock className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                              )}
                              <span>
                                {col.locked
                                  ? t('gradebook.colMenu.unlock')
                                  : t('gradebook.colMenu.lock')}
                              </span>
                            </button>

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuColId(null);
                                setColModalState({ open: true, mode: 'edit', column: col });
                              }}
                              className={menuItemClass}
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                              <span>{t('gradebook.colMenu.edit')}</span>
                            </button>

                            <button
                              type="button"
                              role="menuitem"
                              onClick={() =>
                                void handleToggleColumnFlag(col, {
                                  includeInTotal: !col.includeInTotal,
                                })
                              }
                              className={menuItemClass}
                            >
                              <Calculator className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                              <span>
                                {col.includeInTotal
                                  ? t('gradebook.colMenu.excludeFromTotal')
                                  : t('gradebook.colMenu.includeInTotal')}
                              </span>
                            </button>

                            {!col.locked && (
                              <>
                                <MenuSeparator />
                                <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                                  {t('gradebook.colMenu.bulkSection')}
                                </div>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => openBulkConfirm(col, 'set_missing_zero')}
                                  className={menuItemClass}
                                >
                                  {t('gradebook.bulk.setMissingZero')}
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => openBulkConfirm(col, 'excuse_missing')}
                                  className={menuItemClass}
                                >
                                  {t('gradebook.bulk.excuseMissing')}
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => openBulkConfirm(col, 'clear_zeros')}
                                  className={menuItemClass}
                                >
                                  {t('gradebook.bulk.clearZeros')}
                                </button>
                              </>
                            )}

                            {col.sourceType === 'manual' && col.persistedId && (
                              <>
                                <MenuSeparator />
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuColId(null);
                                    setPendingDeleteCol(col);
                                  }}
                                  className={menuItemDangerClass}
                                >
                                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{t('gradebook.colMenu.delete')}</span>
                                </button>
                              </>
                            )}
                          </DropdownMenu>

                          <div className="min-w-0 flex-1 text-right">
                            <div
                              className="text-xs font-medium text-[var(--text-ink)] truncate"
                              title={col.title}
                            >
                              {col.title}
                            </div>
                            <div className="text-[10.5px] leading-tight font-mono-tabular text-[var(--text-ink-3)]">
                              /{col.maxPoints}
                            </div>
                            {stateText && <span className="sr-only">{stateText}</span>}
                          </div>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={flatColumns.length + 2}
                      className="py-8 text-center text-xs text-[var(--text-ink-3)]"
                    >
                      {t('gradebook.empty.noSearchResults')}
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row, rowIdx) => (
                    <tr
                      key={row.student.id}
                      className="h-11 hover:bg-[var(--bg-surface-2)]/60 transition-colors group"
                    >
                      {/* Sticky Left Student Column */}
                      <td className="sticky left-0 z-10 bg-[var(--bg-surface)] group-hover:bg-[var(--bg-surface-2)] border-r border-[var(--border-subtle)] py-1.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-[var(--text-ink)] leading-tight truncate max-w-[180px]">
                          {row.student.name}
                        </div>
                        <div className="font-mono text-[11px] text-[var(--text-ink-3)] tabular-nums leading-tight">
                          {row.student.nim}
                          {showClassLabels && (
                            <span className="font-sans ml-1.5 text-[10.5px] text-[var(--text-ink-3)]/80">
                              {row.student.sectionName
                                ? t('sections.label', { name: row.student.sectionName })
                                : t('sections.unassigned')}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Editable Score Cells */}
                      {flatColumns.map((col, colIdx) => {
                        const cell = row.cellsByColumnId[col.id];
                        const isNotApplicable = Boolean(cell?.notApplicable);
                        const isEditingThis =
                          !isNotApplicable &&
                          editing?.rowIdx === rowIdx &&
                          editing?.colIdx === colIdx;
                        const isFocused =
                          focusedPos?.rowIdx === rowIdx && focusedPos?.colIdx === colIdx;
                        const cellKey = `${col.id}:${row.student.id}`;
                        const stagedItem = stagedChanges[cellKey];
                        const displayCell = stagedItem
                          ? {
                              ...(cell ?? {
                                columnId: col.id,
                                studentId: row.student.id,
                                sourceScore: null,
                                isOverridden: true,
                                published: col.published,
                                needsGrading: false,
                              }),
                              score: stagedItem.score,
                              status: stagedItem.status,
                              note: stagedItem.note,
                            }
                          : cell;
                        const isSavingThis = savingCellKey === cellKey;

                        return (
                          <td
                            key={col.id}
                            ref={(el) => {
                              cellRefs.current[`${rowIdx}:${colIdx}`] = el;
                            }}
                            tabIndex={0}
                            title={isNotApplicable ? t('gradebook.cell.notHeldForClass') : undefined}
                            onFocus={() => setFocusedPos({ rowIdx, colIdx })}
                            onKeyDown={(e) => handleCellKeyDown(e, rowIdx, colIdx)}
                            onClick={() => {
                              if (!isEditingThis && !col.locked && !isNotApplicable) {
                                startEditingCell(rowIdx, colIdx);
                              }
                            }}
                            onDoubleClick={() => {
                              if (cell && !isNotApplicable) {
                                setEditing(null);
                                setCellModalState({
                                  open: true,
                                  column: col,
                                  student: row.student,
                                  cell,
                                });
                              }
                            }}
                            className={`border-r border-[var(--border-subtle)] px-2.5 py-1 font-mono tabular-nums text-right whitespace-nowrap outline-none relative transition-colors ${
                              isNotApplicable
                                ? 'bg-[var(--bg-surface-2)]/35 cursor-default'
                                : col.locked
                                ? 'bg-[var(--bg-surface-2)]/40 cursor-not-allowed'
                                : 'cursor-text'
                            } ${
                              isFocused && !isEditingThis
                                ? 'ring-2 ring-inset ring-[var(--brand-action)]'
                                : ''
                            }`}
                          >
                            {isEditingThis ? (
                              <input
                                ref={inputRef}
                                type="text"
                                inputMode="decimal"
                                value={editing.value}
                                onChange={(e) =>
                                  setEditing((prev) =>
                                    prev ? { ...prev, value: e.target.value } : null
                                  )
                                }
                                onBlur={() =>
                                  void commitInlineEdit(rowIdx, colIdx, editing.value, 'none')
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void commitInlineEdit(
                                      rowIdx,
                                      colIdx,
                                      editing.value,
                                      e.shiftKey ? 'up' : 'down'
                                    );
                                  } else if (e.key === 'Tab') {
                                    e.preventDefault();
                                    void commitInlineEdit(
                                      rowIdx,
                                      colIdx,
                                      editing.value,
                                      e.shiftKey ? 'left' : 'right'
                                    );
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault();
                                    setEditing(null);
                                    focusCellElement(rowIdx, colIdx);
                                  }
                                }}
                                aria-label={`${row.student.name} ${col.title}`}
                                className="w-full h-7 px-1.5 text-right font-mono text-xs bg-[var(--bg-surface)] text-[var(--text-ink)] border border-[var(--brand-action)] rounded focus:outline-none"
                              />
                            ) : isNotApplicable ? (
                              <div className="flex items-center justify-end min-h-[26px]">
                                <span
                                  aria-label={t('gradebook.cell.notHeldForClass')}
                                  className="text-[var(--text-ink-3)]/55 select-none"
                                >
                                  -
                                </span>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between gap-1.5 min-h-[26px]">
                                {/* Left micro-indicators (note / detail trigger) */}
                                <div className="flex items-center gap-1">
                                  {cell?.note && (
                                    <button
                                      type="button"
                                      title={cell.note}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setCellModalState({
                                          open: true,
                                          column: col,
                                          student: row.student,
                                          cell,
                                        });
                                      }}
                                      className="text-[var(--brand-text)] hover:opacity-80"
                                      aria-label={t('gradebook.cell.openNote')}
                                    >
                                      <FileText className="w-3 h-3" />
                                    </button>
                                  )}
                                  {!cell?.note && cell && (
                                    <button
                                      type="button"
                                      title={t('gradebook.cell.inspect')}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setCellModalState({
                                          open: true,
                                          column: col,
                                          student: row.student,
                                          cell,
                                        });
                                      }}
                                      className="opacity-0 group-hover:opacity-60 hover:!opacity-100 focus-visible:opacity-100 text-[var(--text-ink-3)] focus:outline-none"
                                      aria-label={t('gradebook.cell.inspect')}
                                    >
                                      <SlidersHorizontal className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>

                                {/* Right-aligned score / status. The trailing slot has a fixed width so digits line up. */}
                                <div className="flex items-center justify-end">
                                  {isSavingThis ? (
                                    <span className="text-[11px] text-[var(--text-ink-3)] font-sans">
                                      …
                                    </span>
                                  ) : displayCell?.status === 'excused' ? (
                                    <span className="text-[11px] font-sans font-medium text-[var(--text-ink-3)]">
                                      {t('gradebook.status.excused')}
                                      {stagedItem ? ' •' : ''}
                                    </span>
                                  ) : displayCell?.status === 'missing' ? (
                                    <>
                                      <span className="text-[var(--semantic-danger)] font-medium">
                                        {displayCell.score ?? 0}
                                      </span>
                                      <span className="w-5 ml-0.5 text-left text-[10px] font-sans text-[var(--semantic-danger)]">
                                        {t('gradebook.statusShort.missing')}
                                        {stagedItem ? '•' : ''}
                                      </span>
                                    </>
                                  ) : displayCell?.score !== null && displayCell?.score !== undefined ? (
                                    <>
                                      <span
                                        className={
                                          stagedItem
                                            ? 'font-medium text-[var(--brand-text)] underline decoration-dotted'
                                            : displayCell.published
                                            ? 'font-medium text-[var(--text-ink)]'
                                            : 'font-medium text-[var(--brand-text)]'
                                        }
                                      >
                                        {displayCell.score}
                                      </span>
                                      <span
                                        title={
                                          displayCell.isOverridden && !stagedItem
                                            ? t('gradebook.cell.overridden')
                                            : undefined
                                        }
                                        className="w-5 ml-0.5 text-left text-[10px] text-[var(--semantic-warning)] font-sans"
                                      >
                                        {displayCell.isOverridden && !stagedItem ? '*' : ''}
                                      </span>
                                    </>
                                  ) : displayCell?.needsGrading ? (
                                    <span className="text-[11px] font-sans text-[var(--semantic-warning)]">
                                      {t('courseGrades.needsGrade')}
                                    </span>
                                  ) : (
                                    <span className="text-[var(--text-ink-3)]">–</span>
                                  )}
                                </div>
                              </div>
                            )}
                          </td>
                        );
                      })}

                      {/* Sticky Right Final Grade Column */}
                      <td className="sticky right-0 z-10 bg-[var(--bg-surface)] group-hover:bg-[var(--bg-surface-2)] border-l border-[var(--border-subtle)] py-1.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {row.finalPercentage !== null ? (
                          <div className="flex items-baseline justify-end gap-2">
                            <span className="font-semibold text-[var(--text-ink)]">
                              {row.finalPercentage}%
                            </span>
                            <span className="font-semibold text-[var(--brand-text)] w-6 text-left">
                              {row.letterGrade}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[var(--text-ink-3)]">–</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Subtle Keyboard Hint Footer */}
          <div className="px-4 py-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-ink-3)]">
            <span>{t('gradebook.keyboardHint')}</span>
            <span className="inline-flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <Check className="w-3 h-3 text-[var(--text-ink)]" />
                {t('gradebook.legend.published')}
              </span>
              <span className="inline-flex items-center gap-1 text-[var(--brand-text)]">
                ● {t('gradebook.legend.draft')}
              </span>
            </span>
          </div>
        </div>
      )}

      {/* Modals */}
      <GradebookColumnModal
        open={colModalState.open}
        mode={colModalState.mode}
        initialColumn={colModalState.column}
        components={ledger.components}
        saving={colSaving}
        onClose={() => setColModalState({ open: false, mode: 'create', column: null })}
        onSubmit={handleSaveColumnModal}
      />

      <GradebookCellModal
        open={cellModalState.open}
        column={cellModalState.column}
        student={cellModalState.student}
        cell={cellModalState.cell}
        saving={cellModalSaving}
        onClose={() =>
          setCellModalState({ open: false, column: null, student: null, cell: null })
        }
        onOpenAssignment={(assignmentId) =>
          navigate({ view: 'assignment', courseId: course.id, assignmentId })
        }
        onSave={handleSaveCellModal}
      />

      <GradebookConfirmModal
        open={Boolean(pendingBulk)}
        title={
          pendingBulk
            ? t(
                pendingBulk.action === 'set_missing_zero'
                  ? 'gradebook.bulk.confirmTitle.setMissingZero'
                  : pendingBulk.action === 'excuse_missing'
                  ? 'gradebook.bulk.confirmTitle.excuseMissing'
                  : 'gradebook.bulk.confirmTitle.clearZeros',
                { title: pendingBulk.column.title }
              )
            : ''
        }
        description={
          pendingBulk
            ? t(
                pendingBulk.action === 'set_missing_zero'
                  ? 'gradebook.bulk.confirmDesc.setMissingZero'
                  : pendingBulk.action === 'excuse_missing'
                  ? 'gradebook.bulk.confirmDesc.excuseMissing'
                  : 'gradebook.bulk.confirmDesc.clearZeros',
                { count: pendingBulk.affectedCount }
              )
            : ''
        }
        confirmLabel={t('gradebook.bulk.applyBtn')}
        busy={confirmBusy}
        onClose={() => setPendingBulk(null)}
        onConfirm={handleConfirmBulk}
      />

      <GradebookConfirmModal
        open={Boolean(pendingDeleteCol)}
        title={t('gradebook.deleteCol.title', { title: pendingDeleteCol?.title ?? '' })}
        description={t('gradebook.deleteCol.desc')}
        confirmLabel={t('common.delete')}
        destructive
        busy={confirmBusy}
        onClose={() => setPendingDeleteCol(null)}
        onConfirm={handleConfirmDeleteCol}
      />

      <GradebookExportModal
        open={exportModalOpen}
        ledger={ledger}
        classLabel={hasSections ? classLabelOf(activeClass) : null}
        section={hasSections ? activeClass : 'all'}
        exporting={exporting}
        onClose={() => setExportModalOpen(false)}
        onDownload={handleDownloadCsv}
      />

      <GradebookChangeSetsModal
        open={changeSetsModalOpen}
        courseId={course.id}
        onClose={() => setChangeSetsModalOpen(false)}
        onEntriesChanged={refreshWorkspace}
      />
    </div>
  );
};
