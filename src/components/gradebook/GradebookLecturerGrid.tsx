import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Check,
  Download,
  Eye,
  EyeOff,
  FileText,
  GitPullRequest,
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
import { useLMS } from '../../context/LMSContext';
import { ApiError, generateRequestId, getApi } from '../../data/api';
import { useT } from '../../i18n';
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

interface GradebookLecturerGridProps {
  course: Course;
  ledger: CourseGradebookLedger;
}

interface EditingCellState {
  rowIdx: number;
  colIdx: number;
  value: string;
}

export const GradebookLecturerGrid: React.FC<GradebookLecturerGridProps> = ({
  course,
  ledger,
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

  // Column popover menu
  const [openMenuColId, setOpenMenuColId] = useState<string | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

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

  // Close column menu on outside click / Esc
  useEffect(() => {
    if (!openMenuColId) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuColId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuColId(null);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenuColId]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing?.rowIdx, editing?.colIdx]);

  // Filtered groups & flat columns
  const visibleGroups = useMemo(() => {
    if (componentFilter === 'ALL') {
      return ledger.groups.filter((g) => g.columns.length > 0);
    }
    return ledger.groups.filter((g) => g.code === componentFilter && g.columns.length > 0);
  }, [ledger.groups, componentFilter]);

  const flatColumns = useMemo(
    () => visibleGroups.flatMap((g) => g.columns),
    [visibleGroups]
  );

  // Filtered rows
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return ledger.rows;
    return ledger.rows.filter(
      (r) =>
        r.student.name.toLowerCase().includes(q) ||
        r.student.nim.toLowerCase().includes(q)
    );
  }, [ledger.rows, searchQuery]);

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
      const res = await exportGradebookCsv(course.id, options);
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

      {/* Single-Elevation Gradebook Toolbar & KPI Summary */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Compact Typographic Metrics */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[var(--text-ink-3)]">{t('gradebook.kpi.classAvg')}</span>
              <span className="font-mono font-semibold text-sm text-[var(--text-ink)] tabular-nums">
                {ledger.classAveragePct !== null ? `${ledger.classAveragePct}%` : '—'}
              </span>
            </div>
            <span className="text-[var(--border-strong)]" aria-hidden="true">·</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[var(--text-ink-3)]">{t('gradebook.kpi.students')}</span>
              <span className="font-mono font-semibold text-sm text-[var(--text-ink)] tabular-nums">
                {ledger.rows.length}
              </span>
            </div>
            <span className="text-[var(--border-strong)]" aria-hidden="true">·</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[var(--text-ink-3)]">{t('gradebook.kpi.columns')}</span>
              <span className="font-mono font-semibold text-sm text-[var(--text-ink)] tabular-nums">
                {ledger.columns.length}
              </span>
            </div>
            <span className="text-[var(--border-strong)]" aria-hidden="true">·</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-[var(--text-ink-3)]">{t('gradebook.kpi.unreleased')}</span>
              <span className="font-mono font-semibold text-sm text-[var(--brand-text)] tabular-nums">
                {ledger.totalUnreleasedCount}
              </span>
            </div>
          </div>

          {/* Action Buttons — one solid primary CTA, secondary hairline actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setColModalState({ open: true, mode: 'create', column: null })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('gradebook.action.addColumn')}
            </button>

            <button
              type="button"
              disabled={syncingRps}
              onClick={() => void handleSyncRps()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingRps ? 'animate-spin' : ''}`} />
              {t('gradebook.action.syncRps')}
            </button>

            <button
              type="button"
              onClick={() => setStageMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors ${
                stageMode
                  ? 'border-[var(--brand-action)] bg-[var(--brand-tint)] text-[var(--brand-text)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
              }`}
            >
              <GitPullRequest className="w-3.5 h-3.5" />
              {stageMode ? t('gradebook.changeSet.stageModeOn') : t('gradebook.changeSet.stageModeOff')}
            </button>

            <button
              type="button"
              onClick={() => setChangeSetsModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
            >
              {t('gradebook.changeSet.openModalBtn')}
            </button>

            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {t('gradebook.action.exportCsv')}
            </button>

            {totalPublishableItems > 0 && (
              <button
                type="button"
                disabled={releasing}
                onClick={() => void handlePublishReadyGrades()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                {releasing
                  ? t('courseGrades.publishing')
                  : t('gradebook.action.publishReady', {
                      count: ledger.totalUnreleasedCount || totalPublishableItems,
                    })}
              </button>
            )}
          </div>
        </div>

        {/* Search + RPS Component Filter Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[var(--border-subtle)]">
          <div className="relative w-full sm:w-64">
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
              className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:border-[var(--brand-action)] focus:bg-[var(--bg-surface)]"
            />
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 text-xs">
            <button
              type="button"
              onClick={() => setComponentFilter('ALL')}
              className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                componentFilter === 'ALL'
                  ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                  : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
              }`}
            >
              {t('gradebook.filter.all')}
            </button>
            {ledger.groups
              .filter((g) => g.columns.length > 0)
              .map((group) => (
                <button
                  key={group.code}
                  type="button"
                  onClick={() => setComponentFilter(group.code)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors ${
                    componentFilter === group.code
                      ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                  }`}
                >
                  {group.code === UNMAPPED_COMPONENT_CODE
                    ? t('gradebook.unmapped')
                    : group.title}
                  {group.weight > 0 && (
                    <span className="font-mono text-[11px] opacity-75 ml-1">
                      {group.weight}%
                    </span>
                  )}
                </button>
              ))}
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
                {/* Row 1: RPS Component Group Headers */}
                <tr className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-ink-2)]">
                  <th
                    rowSpan={2}
                    className="sticky left-0 z-20 bg-[var(--bg-surface-2)] border-r border-[var(--border-subtle)] py-2.5 px-4 font-semibold text-[var(--text-ink-3)] uppercase tracking-wider min-w-[200px] align-bottom"
                  >
                    {t('courseGrades.colStudent')}
                  </th>

                  {visibleGroups.map((group) => (
                    <th
                      key={group.code}
                      colSpan={group.columns.length}
                      className="py-1.5 px-3 font-semibold border-r border-[var(--border-subtle)] text-left whitespace-nowrap"
                    >
                      <span>
                        {group.code === UNMAPPED_COMPONENT_CODE
                          ? t('gradebook.unmapped')
                          : group.title}
                      </span>
                      {group.weight > 0 && (
                        <span className="font-mono font-normal text-[var(--text-ink-3)] ml-1.5">
                          · {group.weight}%
                        </span>
                      )}
                    </th>
                  ))}

                  <th
                    rowSpan={2}
                    className="sticky right-0 z-20 bg-[var(--bg-surface-2)] border-l border-[var(--border-subtle)] py-2.5 px-4 font-semibold text-[var(--text-ink-3)] uppercase tracking-wider text-right min-w-[144px] align-bottom"
                  >
                    {t('gradebook.col.finalGrade')}
                  </th>
                </tr>

                {/* Row 2: Individual Graded Column Headers */}
                <tr className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-ink-3)]">
                  {flatColumns.map((col) => {
                    const isMenuOpen = openMenuColId === col.id;
                    return (
                      <th
                        key={col.id}
                        className="py-2 px-3 font-medium border-r border-[var(--border-subtle)] min-w-[128px] max-w-[180px] align-top relative"
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="min-w-0">
                            <div
                              className="font-semibold text-[var(--text-ink)] truncate"
                              title={col.title}
                            >
                              {col.title}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-mono tabular-nums text-[var(--text-ink-3)]">
                              <span>/{col.maxPoints}</span>
                              <span>·</span>
                              <span className="font-sans">{renderSourceTag(col)}</span>
                              {!col.published && (
                                <span
                                  title={t('gradebook.colState.hidden')}
                                  className="inline-flex items-center text-[var(--text-ink-3)]"
                                >
                                  <EyeOff className="w-3 h-3" aria-label={t('gradebook.colState.hidden')} />
                                </span>
                              )}
                              {col.locked && (
                                <span
                                  title={t('gradebook.colState.locked')}
                                  className="inline-flex items-center text-[var(--semantic-warning)]"
                                >
                                  <Lock className="w-3 h-3" aria-label={t('gradebook.colState.locked')} />
                                </span>
                              )}
                              {!col.includeInTotal && (
                                <span title={t('gradebook.excludedShort')}>✕</span>
                              )}
                            </div>
                          </div>

                          <div
                            className="relative shrink-0"
                            ref={isMenuOpen ? menuContainerRef : undefined}
                          >
                            <button
                              type="button"
                              aria-label={t('gradebook.colMenu.aria', { title: col.title })}
                              aria-expanded={isMenuOpen}
                              onClick={() =>
                                setOpenMenuColId((prev) => (prev === col.id ? null : col.id))
                              }
                              className="p-1 rounded hover:bg-[var(--bg-surface-3)] text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                            >
                              <MoreHorizontal className="w-3.5 h-3.5" />
                            </button>

                            {isMenuOpen && (
                              <div
                                role="menu"
                                className="absolute right-0 top-full mt-1 z-40 w-52 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-lg py-1.5 text-xs text-[var(--text-ink)] font-normal"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() =>
                                    void handleToggleColumnFlag(col, {
                                      published: !col.published,
                                    })
                                  }
                                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                                >
                                  {col.published ? (
                                    <EyeOff className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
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
                                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                                >
                                  {col.locked ? (
                                    <Unlock className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                                  ) : (
                                    <Lock className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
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
                                    setColModalState({
                                      open: true,
                                      mode: 'edit',
                                      column: col,
                                    });
                                  }}
                                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                                >
                                  <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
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
                                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-surface-2)] flex items-center gap-2"
                                >
                                  <Calculator className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                                  <span>
                                    {col.includeInTotal
                                      ? t('gradebook.colMenu.excludeFromTotal')
                                      : t('gradebook.colMenu.includeInTotal')}
                                  </span>
                                </button>

                                {!col.locked && (
                                  <>
                                    <div className="my-1 border-t border-[var(--border-subtle)]" />
                                    <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                                      {t('gradebook.colMenu.bulkSection')}
                                    </div>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => openBulkConfirm(col, 'set_missing_zero')}
                                      className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-surface-2)]"
                                    >
                                      {t('gradebook.bulk.setMissingZero')}
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => openBulkConfirm(col, 'excuse_missing')}
                                      className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-surface-2)]"
                                    >
                                      {t('gradebook.bulk.excuseMissing')}
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => openBulkConfirm(col, 'clear_zeros')}
                                      className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-surface-2)]"
                                    >
                                      {t('gradebook.bulk.clearZeros')}
                                    </button>
                                  </>
                                )}

                                {col.sourceType === 'manual' && col.persistedId && (
                                  <>
                                    <div className="my-1 border-t border-[var(--border-subtle)]" />
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenMenuColId(null);
                                        setPendingDeleteCol(col);
                                      }}
                                      className="w-full px-3 py-1.5 text-left hover:bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] flex items-center gap-2"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      <span>{t('gradebook.colMenu.delete')}</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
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
                      className="h-10 hover:bg-[var(--bg-surface-2)]/60 transition-colors group"
                    >
                      {/* Sticky Left Student Column */}
                      <td className="sticky left-0 z-10 bg-[var(--bg-surface)] group-hover:bg-[var(--bg-surface-2)] border-r border-[var(--border-subtle)] py-1.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-[var(--text-ink)] leading-tight truncate max-w-[180px]">
                          {row.student.name}
                        </div>
                        <div className="font-mono text-[11px] text-[var(--text-ink-3)] tabular-nums leading-tight">
                          {row.student.nim}
                        </div>
                      </td>

                      {/* Editable Score Cells */}
                      {flatColumns.map((col, colIdx) => {
                        const cell = row.cellsByColumnId[col.id];
                        const isEditingThis =
                          editing?.rowIdx === rowIdx && editing?.colIdx === colIdx;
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
                            onFocus={() => setFocusedPos({ rowIdx, colIdx })}
                            onKeyDown={(e) => handleCellKeyDown(e, rowIdx, colIdx)}
                            onClick={() => {
                              if (!isEditingThis && !col.locked) {
                                startEditingCell(rowIdx, colIdx);
                              }
                            }}
                            onDoubleClick={() => {
                              if (cell) {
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
                              col.locked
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
                                      className="opacity-0 group-hover:opacity-60 hover:!opacity-100 text-[var(--text-ink-3)]"
                                      aria-label={t('gradebook.cell.inspect')}
                                    >
                                      <SlidersHorizontal className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>

                                {/* Right-aligned score / status */}
                                <div className="flex items-center gap-1">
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
                                    <span className="text-[var(--semantic-danger)] font-semibold">
                                      {displayCell.score ?? 0}
                                      <span className="text-[10px] font-sans font-normal ml-1">
                                        {t('gradebook.statusShort.missing')}
                                      </span>
                                      {stagedItem ? ' •' : ''}
                                    </span>
                                  ) : displayCell?.score !== null && displayCell?.score !== undefined ? (
                                    <>
                                      <span
                                        className={
                                          stagedItem
                                            ? 'font-semibold text-[var(--brand-text)] underline decoration-dotted'
                                            : displayCell.published
                                            ? 'font-semibold text-[var(--text-ink)]'
                                            : 'font-semibold text-[var(--brand-text)]'
                                        }
                                      >
                                        {displayCell.score}
                                      </span>
                                      {displayCell.isOverridden && !stagedItem && (
                                        <span
                                          title={t('gradebook.cell.overridden')}
                                          className="text-[10px] text-[var(--semantic-warning)] font-sans"
                                        >
                                          *
                                        </span>
                                      )}
                                    </>
                                  ) : displayCell?.needsGrading ? (
                                    <span className="text-[11px] font-sans text-[var(--semantic-warning)]">
                                      {t('courseGrades.needsGrade')}
                                    </span>
                                  ) : (
                                    <span className="text-[var(--text-ink-3)]">—</span>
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
                          <span className="text-[var(--text-ink-3)]">—</span>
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
