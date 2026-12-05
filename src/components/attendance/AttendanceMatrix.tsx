import React, { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarCheck, ChevronDown, Search } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMotionPreference } from '../../context/MotionContext';
import { CALM_EASE } from '../motion';
import type { AttendanceCellChange, AttendanceSession, AttendanceStatus } from '../../types/lms';
import type { ClassSection } from '../../data/api/types';
import {
  attendanceExportFilename,
  buildAttendanceExportRows,
  buildAttendanceMatrix,
  isLowAttendance,
  parseIsoDate,
  planSessionsToCreate,
  planWeekForDate,
  type AttendanceMatrixRow,
  type AttendancePlanRow,
} from '../../shared/attendanceMatrix';
import {
  buildInverseChanges,
  cellEditChanges,
  cellKeyEdit,
  clampGridPos,
  columnActionChanges,
  isGridNavKey,
  isInRect,
  moveGridPos,
  planAttendancePaste,
  rectCellCount,
  selectionRect,
  type CellEdit,
  type ColumnAction,
  type GridPos,
} from '../../shared/attendanceMatrixEditing';
import { downloadGradebookExport } from '../../utils/gradebookExcelIO';
import { useI18n, useT, type TKey } from '../../i18n';
import {
  MeetingDialog,
  PasteDialog,
  PlanMeetingsDialog,
  unrecognisedMessage,
  type CreateMeetingsInput,
  type CreateMeetingsResult,
} from './AttendanceDialogs';
import { AttendanceStatusTile } from './AttendanceStatusMark';
import {
  ATTENDANCE_VISUAL_SPEC,
  nextRollAttendanceStatus,
  shouldAnimateAttendanceChange,
} from '../../shared/attendanceVisualSpec';

export interface AttendanceMatrixStudent {
  id: string;
  name: string;
  nim: string;
  sectionId: string | null;
}

export interface AttendanceMatrixProps {
  sessions: AttendanceSession[];
  students: AttendanceMatrixStudent[];
  sections: ClassSection[];
  /** One call per user action. The context wrapper applies the change optimistically. */
  onApplyChanges: (changes: AttendanceCellChange[]) => void;
  /** Extra controls, rendered at the start of the right-hand toolbar group. */
  toolbarExtra?: React.ReactNode;
  /** Course code, used in the export file name. */
  courseCode: string;
  /** The course weekly plan, used for suggested titles and the "From weekly plan" list. */
  planRows: AttendancePlanRow[];
  /** Today as YYYY-MM-DD (WIB). */
  todayIso: string;
  onCreateMeetings: (input: CreateMeetingsInput) => Promise<CreateMeetingsResult>;
  onNotify: (message: string, tone?: 'success' | 'info' | 'error') => void;
}

const UNDO_LIMIT = 20;
const BTN_TOOL =
  'tactile-press inline-flex items-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] whitespace-nowrap hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-2)] disabled:cursor-not-allowed disabled:opacity-45';
const BTN_TOOL_PRIMARY =
  'btn-brand inline-flex items-center rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap';

const MEETING_COL_PX = 68;
const NAME_COL_PX = 216;
const HTOTAL_COL_PX = 84;
const PERCENT_COL_PX = 68;

const STATUS_KEY: Record<AttendanceStatus, TKey> = {
  present: 'attendanceMatrix.status.present',
  late: 'attendanceMatrix.status.late',
  excused: 'attendanceMatrix.status.excused',
  absent: 'attendanceMatrix.status.absent',
};

const STATUS_OPTIONS: { status: AttendanceStatus; labelKey: TKey }[] = [
  { status: 'present', labelKey: 'attendanceMatrix.status.present' },
  { status: 'late', labelKey: 'attendanceMatrix.status.late' },
  { status: 'excused', labelKey: 'attendanceMatrix.status.excused' },
  { status: 'absent', labelKey: 'attendanceMatrix.status.absent' },
];

const COLUMN_ACTIONS: { action: ColumnAction; labelKey: TKey }[] = [
  { action: 'markAllPresent', labelKey: 'attendanceMatrix.columnMenu.everyoneHadir' },
  { action: 'markBlanksPresent', labelKey: 'attendanceMatrix.columnMenu.blanksHadir' },
  { action: 'markBlanksAbsent', labelKey: 'attendanceMatrix.columnMenu.blanksAlpa' },
  { action: 'clearColumn', labelKey: 'attendanceMatrix.columnMenu.clear' },
];

const NOTE_CHIPS: { labelKey: TKey }[] = [
  { labelKey: 'attendanceMatrix.note.chipSick' },
  { labelKey: 'attendanceMatrix.note.chipPermit' },
];

const NOTE_MAX_LENGTH = 200;

interface CellViewProps {
  row: number;
  col: number;
  status: AttendanceStatus | null;
  note: string | undefined;
  selected: boolean;
  focused: boolean;
  label: string;
  onCellClick: (row: number, col: number, shift: boolean) => void;
  onCellContextMenu: (row: number, col: number, el: HTMLElement) => void;
}

/** One matrix cell. Memoised on primitive props so a state change re-renders only the cells it touches. */
const CellView = memo(function CellView({
  row,
  col,
  status,
  note,
  selected,
  focused,
  label,
  onCellClick,
  onCellContextMenu,
}: CellViewProps) {
  const [roll, setRoll] = useState<{
    previous: AttendanceStatus | null;
    current: AttendanceStatus | null;
    tick: number;
  }>(() => ({ previous: status, current: status, tick: 0 }));

  if (shouldAnimateAttendanceChange(roll.current, status)) {
    setRoll({ previous: roll.current, current: status, tick: roll.tick + 1 });
  }

  return (
    <td
      role="gridcell"
      aria-selected={selected}
      aria-label={label}
      title={note}
      tabIndex={focused ? 0 : -1}
      data-cell={`${row}-${col}`}
      onClick={(e) => onCellClick(row, col, e.shiftKey)}
      onContextMenu={(e) => {
        e.preventDefault();
        onCellContextMenu(row, col, e.currentTarget);
      }}
      className={`cursor-pointer select-none border-b border-[var(--border-subtle)]/70 p-1.5 text-center align-middle outline-none transition-colors ${
        selected ? 'bg-[var(--brand-tint-soft)]' : ''
      }`}
    >
      <AttendanceStatusTile
        status={status}
        previousStatus={roll.tick > 0 ? roll.previous : undefined}
        size="md"
        hasNote={Boolean(note)}
        focused={focused}
        interactive
        animKey={roll.tick}
        className="mx-auto"
      />
    </td>
  );
});

interface FloatingPanelProps {
  anchor: DOMRect;
  label: string;
  role: 'dialog' | 'menu';
  /** restoreFocus is true for Escape and item actions, false for outside click, scroll and resize. */
  onClose: (restoreFocus: boolean) => void;
  children: React.ReactNode;
}

/**
 * Fixed-position layer rendered through a portal, so scroll containers and transformed
 * ancestors cannot clip it. Positioned from the anchor's bounding rect; closed on outside
 * click, scroll, resize or Escape.
 */
function FloatingPanel({ anchor, label, role, onClose, children }: FloatingPanelProps) {
  const ref = useRef<HTMLDivElement>(null);
  const { reducedMotion } = useMotionPreference();
  const [pos, setPos] = useState<{ top: number; left: number; opensUpward: boolean } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const gap = 6;
    const margin = 8;
    const left = Math.max(margin, Math.min(anchor.left, window.innerWidth - width - margin));
    let top = anchor.bottom + gap;
    let opensUpward = false;
    if (top + height > window.innerHeight - margin) {
      top = Math.max(margin, anchor.top - height - gap);
      opensUpward = true;
    }
    setPos({ top, left, opensUpward });
  }, [anchor]);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Element;
      if (ref.current?.contains(target)) return;
      // The trigger toggles its own menu on click, so it must not close the menu first.
      if (target.closest?.('[data-attendance-trigger]')) return;
      onClose(false);
    };
    const onScrollOrResize = () => onClose(false);
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [onClose]);

  const initialY = reducedMotion ? 0 : pos?.opensUpward ? 5 : -5;

  return (
    <motion.div
      ref={ref}
      role={role}
      aria-label={label}
      onKeyDown={(e) => {
        // Keys pressed here must not reach the grid's key handler.
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose(true);
        }
      }}
      initial={{
        opacity: 0,
        scale: reducedMotion ? 1 : 0.96,
        y: initialY,
      }}
      animate={{
        opacity: 1,
        scale: 1,
        y: 0,
        transition: reducedMotion
          ? { duration: 0.08 }
          : { duration: 0.15, ease: CALM_EASE },
      }}
      exit={{
        opacity: 0,
        scale: reducedMotion ? 1 : 0.97,
        y: reducedMotion ? 0 : Math.round(initialY * 0.6),
        transition: reducedMotion
          ? { duration: 0.08 }
          : { duration: 0.11, ease: CALM_EASE },
      }}
      style={
        pos
          ? {
              top: pos.top,
              left: pos.left,
              transformOrigin: pos.opensUpward ? 'bottom left' : 'top left',
            }
          : { top: 0, left: 0, visibility: 'hidden', transformOrigin: 'top left' }
      }
      className="fixed z-50 min-w-56 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[0_14px_36px_-10px_rgba(20,24,31,0.18)]"
    >
      {children}
    </motion.div>
  );
}

interface CellPopoverProps {
  selectionCount: number;
  currentStatus: AttendanceStatus | null;
  initialNote: string;
  onPick: (edit: CellEdit) => void;
  onClear: () => void;
}

function CellPopover({
  selectionCount,
  currentStatus,
  initialNote,
  onPick,
  onClear,
}: CellPopoverProps) {
  const t = useT();
  const noteId = useId();
  const noteRef = useRef<HTMLInputElement>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState(initialNote);

  useEffect(() => {
    if (noteOpen) noteRef.current?.focus();
  }, [noteOpen]);

  const saveExcused = () => onPick({ status: 'excused', note: note.trim() });

  return (
    <div className="p-1.5">
      {selectionCount > 1 ? (
        <p className="px-2.5 pb-1.5 pt-1 text-[11px] font-medium text-[var(--text-ink-3)]">
          {t('attendanceMatrix.popover.selection', { count: selectionCount })}
        </p>
      ) : null}
      <div className="space-y-0.5">
        {STATUS_OPTIONS.map((opt) => {
          const spec = ATTENDANCE_VISUAL_SPEC[opt.status];
          const isActive = selectionCount === 1 && currentStatus === opt.status;
          const shortcutText = spec.alternateShortcutKey
            ? `${spec.shortcutKey}/${spec.alternateShortcutKey}`
            : spec.shortcutKey;
          return (
            <button
              key={opt.status}
              type="button"
              onClick={() =>
                opt.status === 'excused' ? setNoteOpen(true) : onPick({ status: opt.status })
              }
              className={`tactile-press flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink)]'
                  : 'text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
              }`}
            >
              <AttendanceStatusTile status={opt.status} size="sm" />
              <span className="flex-1 truncate">{t(opt.labelKey)}</span>
              <kbd className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-ink-3)]">
                {shortcutText}
              </kbd>
            </button>
          );
        })}
      </div>

      <div className="mt-1 border-t border-[var(--border-subtle)] pt-1">
        <button
          type="button"
          onClick={onClear}
          className="tactile-press flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]"
        >
          <AttendanceStatusTile status={null} size="sm" />
          <span className="flex-1">{t('attendanceMatrix.popover.clear')}</span>
          <kbd className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--text-ink-3)]">
            ⌫
          </kbd>
        </button>
      </div>

      {noteOpen ? (
        <div className="mt-1.5 space-y-2 border-t border-[var(--border-subtle)] p-2">
          <label htmlFor={noteId} className="block text-xs font-medium text-[var(--text-ink-2)]">
            {t('attendanceMatrix.note.label')}
          </label>
          <input
            id={noteId}
            ref={noteRef}
            value={note}
            maxLength={NOTE_MAX_LENGTH}
            placeholder={t('attendanceMatrix.note.placeholder')}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                saveExcused();
              }
            }}
            className="w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
          />
          <div className="flex flex-wrap gap-1.5">
            {NOTE_CHIPS.map((chip) => (
              <button
                key={chip.labelKey}
                type="button"
                onClick={() => setNote(t(chip.labelKey))}
                className="tactile-press rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-ink-2)] hover:border-[var(--border-strong)] hover:text-[var(--text-ink)]"
              >
                {t(chip.labelKey)}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={saveExcused}
            className="btn-brand w-full rounded-xl px-3 py-1.5 text-xs font-semibold text-white"
          >
            {t('attendanceMatrix.note.save')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

type PanelState =
  | { kind: 'cell'; anchor: DOMRect; returnTo: HTMLElement }
  | { kind: 'column'; col: number; anchor: DOMRect; returnTo: HTMLElement }
  | { kind: 'export'; anchor: DOMRect; returnTo: HTMLElement }
  | null;

type DialogKind = 'paste' | 'plan' | 'meeting' | null;

interface SelectionState {
  anchor: GridPos;
  focus: GridPos;
}

export const AttendanceMatrix: React.FC<AttendanceMatrixProps> = ({
  sessions,
  students,
  sections,
  onApplyChanges,
  toolbarExtra,
  courseCode,
  planRows,
  todayIso,
  onCreateMeetings,
  onNotify,
}) => {
  const t = useT();
  const { formatDate, formatNumber } = useI18n();
  const classLabelId = useId();
  const gridRef = useRef<HTMLTableElement>(null);
  const headRef = useRef<HTMLTableSectionElement>(null);
  const [headHeight, setHeadHeight] = useState(0);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [undoStack, setUndoStack] = useState<AttendanceCellChange[][]>([]);
  const [pasteError, setPasteError] = useState<string | null>(null);

  const hasClasses = sections.length > 0;
  const [classChoice, setClassChoice] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<SelectionState>({
    anchor: { row: 0, col: 0 },
    focus: { row: 0, col: 0 },
  });
  const [panel, setPanel] = useState<PanelState>(null);
  const panelRef = useRef<PanelState>(null);
  useEffect(() => {
    panelRef.current = panel;
  }, [panel]);

  // The class shown: the user's choice, else the class of the earliest session, else the first class.
  const defaultClassId = useMemo(() => {
    if (!hasClasses) return null;
    const known = new Set(sections.map((s) => s.id));
    const earliest = sessions
      .filter((s) => s.sectionId && known.has(s.sectionId))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))[0];
    return earliest?.sectionId ?? sections[0]?.id ?? null;
  }, [sessions, sections, hasClasses]);

  const activeClassId =
    hasClasses && classChoice !== null && sections.some((s) => s.id === classChoice)
      ? classChoice
      : defaultClassId;

  // Without classes every session is a whole-course session, so none is hidden by a stale class id.
  const matrixSessions = useMemo(
    () => (hasClasses ? sessions : sessions.map((s) => (s.sectionId ? { ...s, sectionId: null } : s))),
    [sessions, hasClasses]
  );

  const matrix = useMemo(
    () => buildAttendanceMatrix({ sessions: matrixSessions, students, sectionId: activeClassId }),
    [matrixSessions, students, activeClassId]
  );

  const activeClassName = sections.find((s) => s.id === activeClassId)?.name ?? null;

  const plannedMeetings = useMemo(
    () =>
      planSessionsToCreate({
        planWeeks: planRows,
        existingSessions: matrixSessions,
        sectionId: activeClassId,
        className: activeClassName ?? '',
      }),
    [planRows, matrixSessions, activeClassId, activeClassName]
  );

  const nimById = useMemo(() => new Map(students.map((s) => [s.id, s.nim])), [students]);

  const needle = query.trim().toLowerCase();
  const visibleRows = useMemo(
    () =>
      needle === ''
        ? matrix.rows
        : matrix.rows.filter(
            (row) =>
              row.name.toLowerCase().includes(needle) ||
              (nimById.get(row.studentId) ?? '').toLowerCase().includes(needle)
          ),
    [matrix.rows, nimById, needle]
  );

  const columnMeta = useMemo(() => {
    return matrix.columns.map((col) => {
      const d = parseIsoDate(col.date);
      if (!d) return { dateLabel: col.date, sub: '' };
      // Week number comes from the weekly plan row with the same date; no plan row, no week label.
      const planWeek = planWeekForDate(planRows, col.date);
      const weekday = formatDate(d, { weekday: 'short' });
      return {
        dateLabel: formatDate(d, { day: '2-digit', month: 'short' }),
        sub: planWeek === null ? weekday : `${weekday} · ${t('attendanceMatrix.weekLabel', { n: planWeek })}`,
      };
    });
  }, [matrix.columns, planRows, formatDate, t]);

  const averagePercent = useMemo(() => {
    const values = matrix.rows
      .map((row) => row.summary.percent)
      .filter((p): p is number => p !== null);
    if (values.length === 0) return null;
    return Math.round((values.reduce((sum, p) => sum + p, 0) / values.length) * 10) / 10;
  }, [matrix.rows]);

  const hasColumns = matrix.columns.length > 0;
  useLayoutEffect(() => {
    const el = headRef.current;
    if (!el) return;
    const measure = () => setHeadHeight(el.getBoundingClientRect().height);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasColumns]);

  const bounds = { rowCount: visibleRows.length, colCount: matrix.columns.length };
  const focus = clampGridPos(selection.focus, bounds);
  const anchor = clampGridPos(selection.anchor, bounds);
  const rect = selectionRect(anchor, focus);
  const focusedCell = visibleRows[focus.row]?.cells[focus.col];

  const focusCell = useCallback((row: number, col: number) => {
    gridRef.current?.querySelector<HTMLElement>(`[data-cell="${row}-${col}"]`)?.focus();
  }, []);

  // Every user change goes through here so Undo can restore the state before it.
  const applyChanges = useCallback(
    (changes: AttendanceCellChange[]) => {
      if (changes.length === 0) return;
      const inverse = buildInverseChanges(sessions, changes);
      setUndoStack((prev) => [...prev, inverse].slice(-UNDO_LIMIT));
      setPasteError(null);
      onApplyChanges(changes);
    },
    [sessions, onApplyChanges]
  );

  // Keep latest matrix state in refs so click/contextMenu callbacks stay referentially stable for memoised cells.
  const gridStateRef = useRef({
    visibleRows,
    columns: matrix.columns,
    rect,
    applyChanges,
  });
  gridStateRef.current = {
    visibleRows,
    columns: matrix.columns,
    rect,
    applyChanges,
  };

  const handleCellClick = useCallback((row: number, col: number, shift: boolean) => {
    setPanel(null);
    if (shift) {
      setSelection((prev) => ({ anchor: prev.anchor, focus: { row, col } }));
      return;
    }
    setSelection({ anchor: { row, col }, focus: { row, col } });
    const { visibleRows: rowsNow, columns: colsNow, applyChanges: commit } = gridStateRef.current;
    const cell = rowsNow[row]?.cells[col];
    if (!cell) return;
    const nextStatus = nextRollAttendanceStatus(cell.status);
    const singleRect = { top: row, bottom: row, left: col, right: col };
    commit(cellEditChanges(rowsNow, colsNow, singleRect, { status: nextStatus }));
  }, []);

  const handleCellOpen = useCallback((el: HTMLElement) => {
    setPanel({ kind: 'cell', anchor: el.getBoundingClientRect(), returnTo: el });
  }, []);

  const handleCellContextMenu = useCallback((row: number, col: number, el: HTMLElement) => {
    const { rect: currentRect } = gridStateRef.current;
    if (!isInRect(currentRect, row, col)) {
      setSelection({ anchor: { row, col }, focus: { row, col } });
    }
    setPanel({ kind: 'cell', anchor: el.getBoundingClientRect(), returnTo: el });
  }, []);

  const closePanel = useCallback((restoreFocus: boolean) => {
    const current = panelRef.current;
    setPanel(null);
    if (restoreFocus && current) current.returnTo.focus();
  }, []);

  const applyFromPanel = (edit: CellEdit) => {
    applyChanges(cellEditChanges(visibleRows, matrix.columns, rect, edit));
    closePanel(true);
  };

  const applyColumnAction = (col: number, action: ColumnAction) => {
    applyChanges(columnActionChanges(matrix.rows, matrix.columns, col, action));
    closePanel(true);
  };

  const undoLast = () => {
    const last = undoStack[undoStack.length - 1];
    if (!last) return;
    setUndoStack(undoStack.slice(0, -1));
    setPasteError(null);
    // Undo is not itself recorded, so it cannot be undone.
    onApplyChanges(last);
  };

  const anchorPos: GridPos = { row: rect.top, col: rect.left };
  const pastePlanFor = (text: string) =>
    planAttendancePaste({ text, anchor: anchorPos, rows: visibleRows, columns: matrix.columns });

  const handleGridPaste = (e: React.ClipboardEvent<HTMLTableElement>) => {
    const target = e.target as HTMLElement;
    if (target.getAttribute('role') !== 'gridcell') return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    e.preventDefault();
    const plan = pastePlanFor(text);
    if (plan.unrecognised.length > 0) {
      setPasteError(unrecognisedMessage(t, plan.unrecognised));
      return;
    }
    applyChanges(plan.changes);
  };

  const createMeetings = async (input: CreateMeetingsInput): Promise<CreateMeetingsResult> => {
    const result = await onCreateMeetings(input);
    if (result.created > 0) {
      onNotify(t('attendanceMatrix.toast.created', { count: result.created }), 'success');
      if (result.skipped > 0) {
        onNotify(t('attendanceMatrix.toast.skipped', { count: result.skipped }), 'info');
      }
    }
    return result;
  };

  const exportMatrix = (format: 'xlsx' | 'csv') => {
    const model = buildAttendanceExportRows({
      sheetName: activeClassName ?? courseCode,
      columns: matrix.columns,
      rows: matrix.rows.map((row) => ({
        nim: nimById.get(row.studentId) ?? '-',
        name: row.name,
        cells: row.cells,
        summary: row.summary,
      })),
    });
    const filename = attendanceExportFilename({
      courseCode,
      className: activeClassName,
      date: todayIso,
      format,
    });
    closePanel(true);
    downloadGradebookExport(model, { format, filename }).catch(() =>
      onNotify(t('attendanceMatrix.toast.exportFailed'), 'error')
    );
  };

  const selectClass = (id: string) => {
    setClassChoice(id);
    setPanel(null);
    setSelection({ anchor: { row: 0, col: 0 }, focus: { row: 0, col: 0 } });
  };

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLTableElement>) => {
    const target = e.target as HTMLElement;
    if (target.getAttribute('role') !== 'gridcell') return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undoLast();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (isGridNavKey(e.key)) {
      e.preventDefault();
      const next = moveGridPos(focus, e.key, bounds);
      setSelection(e.shiftKey ? { anchor, focus: next } : { anchor: next, focus: next });
      focusCell(next.row, next.col);
      return;
    }
    if (e.key === 'Escape') {
      if (rectCellCount(rect) > 1) {
        e.preventDefault();
        setSelection({ anchor: focus, focus });
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      handleCellOpen(target);
      return;
    }
    if (e.key === ' ') {
      e.preventDefault();
      const nextStatus = nextRollAttendanceStatus(focusedCell?.status ?? null);
      applyChanges(cellEditChanges(visibleRows, matrix.columns, rect, { status: nextStatus }));
      return;
    }
    const edit = cellKeyEdit(e.key);
    if (edit) {
      e.preventDefault();
      applyChanges(cellEditChanges(visibleRows, matrix.columns, rect, edit));
    }
  };

  const legend: { key: string; status: AttendanceStatus | null; label: string }[] = [
    { key: 'present', status: 'present', label: t('attendanceMatrix.legend.present') },
    { key: 'late', status: 'late', label: t('attendanceMatrix.legend.late') },
    { key: 'excused', status: 'excused', label: t('attendanceMatrix.legend.excused') },
    { key: 'absent', status: 'absent', label: t('attendanceMatrix.legend.absent') },
    { key: 'none', status: null, label: t('attendanceMatrix.legend.none') },
  ];

  const fmtPercent = (value: number) => `${formatNumber(value, { maximumFractionDigits: 1 })}%`;

  const panelCell = panel?.kind === 'cell' ? panel : null;
  const panelColumn = panel?.kind === 'column' ? panel : null;

  return (
    <div className="bento-card overflow-hidden">
      {/* Top command bar */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5 border-b border-[var(--border-subtle)] px-4 py-3.5">
        {hasClasses ? (
          <div className="flex items-center gap-2">
            <span id={classLabelId} className="text-xs font-medium text-[var(--text-ink-3)]">
              {t('attendanceMatrix.classLabel')}
            </span>
            <div
              role="group"
              aria-labelledby={classLabelId}
              className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-0.5"
            >
              {sections.map((sec) => {
                const on = sec.id === activeClassId;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => selectClass(sec.id)}
                    className={`tactile-press rounded-[9px] px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                      on
                        ? 'bg-[var(--brand-action)] text-white shadow-sm'
                        : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {sec.name}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-ink-3)]"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t('attendanceMatrix.searchLabel')}
            placeholder={t('attendanceMatrix.searchPlaceholder')}
            className="w-56 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 py-1.5 pl-8 pr-3 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:border-[var(--brand-action)]/45 focus:bg-[var(--bg-surface)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/25"
          />
        </div>

        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
          {toolbarExtra}
          <button
            type="button"
            onClick={undoLast}
            disabled={undoStack.length === 0}
            title={t('attendanceMatrix.toolbar.undoHint')}
            className={BTN_TOOL}
          >
            {t('attendanceMatrix.toolbar.undo')}
          </button>
          <button type="button" onClick={() => setDialog('paste')} className={BTN_TOOL}>
            {t('attendanceMatrix.toolbar.paste')}
          </button>
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={panel?.kind === 'export'}
            data-attendance-trigger=""
            onClick={(e) => {
              const el = e.currentTarget;
              setPanel((prev) =>
                prev?.kind === 'export'
                  ? null
                  : { kind: 'export', anchor: el.getBoundingClientRect(), returnTo: el }
              );
            }}
            className={BTN_TOOL}
          >
            {t('attendanceMatrix.toolbar.export')}
          </button>
          <button type="button" onClick={() => setDialog('plan')} className={BTN_TOOL}>
            {t('attendanceMatrix.toolbar.fromPlan')}
          </button>
          <button type="button" onClick={() => setDialog('meeting')} className={BTN_TOOL_PRIMARY}>
            {t('attendanceMatrix.toolbar.addMeeting')}
          </button>
        </div>
      </div>

      {/* Unified visual legend + keyboard hint strip */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 px-4 py-2.5">
        <ul
          aria-label={t('attendanceMatrix.legendLabel')}
          className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-ink-2)]"
        >
          {legend.map((item) => (
            <li key={item.key} className="flex items-center gap-1.5 whitespace-nowrap">
              <AttendanceStatusTile status={item.status} size="xs" />
              <span>{item.label}</span>
            </li>
          ))}
        </ul>
        <p className="text-[11px] text-[var(--text-ink-3)]">{t('attendanceMatrix.keyHint')}</p>
      </div>

      {pasteError ? (
        <p
          role="alert"
          className="border-b border-[var(--semantic-danger)]/20 bg-[var(--semantic-danger-tint)] px-4 py-2 text-xs font-medium text-[var(--semantic-danger)]"
        >
          {pasteError}
        </p>
      ) : null}

      {matrix.columns.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <CalendarCheck className="mx-auto h-7 w-7 text-[var(--text-ink-3)]" aria-hidden="true" />
          <p className="mt-2.5 text-sm font-semibold text-[var(--text-ink)]">
            {t('attendanceMatrix.emptyMeetings.title')}
          </p>
          <p className="mt-1 text-xs text-[var(--text-ink-3)]">
            {t('attendanceMatrix.emptyMeetings.hint')}
          </p>
        </div>
      ) : (
        <div
          className="relative max-h-[70vh] overflow-auto bg-[var(--bg-surface)]"
          style={{
            // Keeps a focused cell clear of the sticky student column, summary columns and header.
            scrollPaddingLeft: NAME_COL_PX,
            scrollPaddingRight: HTOTAL_COL_PX + PERCENT_COL_PX,
            scrollPaddingTop: headHeight,
          }}
        >
          <table
            ref={gridRef}
            role="grid"
            aria-label={t('attendanceMatrix.title')}
            onKeyDown={handleGridKeyDown}
            onPaste={handleGridPaste}
            className="min-w-full border-separate border-spacing-0 text-sm text-[var(--text-ink)]"
          >
            <thead ref={headRef}>
              <tr role="row">
                <th
                  role="columnheader"
                  scope="col"
                  style={{ width: NAME_COL_PX, minWidth: NAME_COL_PX }}
                  className="sticky left-0 top-0 z-30 border-b border-r border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-left align-bottom text-xs font-medium text-[var(--text-ink-2)]"
                >
                  {t('attendanceMatrix.colStudent')}
                </th>
                {matrix.columns.map((col, c) => {
                  const meta = columnMeta[c];
                  const menuOpen = panelColumn?.col === c;
                  return (
                    <th
                      key={col.sessionId}
                      role="columnheader"
                      scope="col"
                      title={col.title}
                      style={{ width: MEETING_COL_PX, minWidth: MEETING_COL_PX }}
                      className="sticky top-0 z-20 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-1 py-2 text-center align-bottom"
                    >
                      <div className="whitespace-nowrap text-xs font-semibold text-[var(--text-ink)]">
                        {meta?.dateLabel ?? col.date}
                      </div>
                      <div className="whitespace-nowrap text-[10px] text-[var(--text-ink-3)]">{meta?.sub}</div>
                      <button
                        type="button"
                        aria-label={t('attendanceMatrix.columnMenu.label', { date: meta?.dateLabel ?? col.date })}
                        aria-haspopup="menu"
                        aria-expanded={menuOpen}
                        data-attendance-trigger=""
                        onClick={(e) => {
                          const el = e.currentTarget;
                          setPanel((prev) =>
                            prev?.kind === 'column' && prev.col === c
                              ? null
                              : { kind: 'column', col: c, anchor: el.getBoundingClientRect(), returnTo: el }
                          );
                        }}
                        className="mx-auto mt-1 flex h-4 w-6 items-center justify-center rounded text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)]"
                      >
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </th>
                  );
                })}
                <th
                  role="columnheader"
                  scope="col"
                  title={t('attendanceMatrix.colHTotalHint')}
                  style={{ right: PERCENT_COL_PX, width: HTOTAL_COL_PX, minWidth: HTOTAL_COL_PX }}
                  className="sticky top-0 z-30 border-b border-l border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2 py-2 text-center align-bottom text-xs font-medium text-[var(--text-ink-2)]"
                >
                  {t('attendanceMatrix.colHTotal')}
                </th>
                <th
                  role="columnheader"
                  scope="col"
                  title={t('attendanceMatrix.colPercentHint')}
                  style={{ right: 0, width: PERCENT_COL_PX, minWidth: PERCENT_COL_PX }}
                  className="sticky top-0 z-30 border-b border-l border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2 py-2 text-center align-bottom text-xs font-medium text-[var(--text-ink-2)]"
                >
                  {t('attendanceMatrix.colPercent')}
                </th>
              </tr>
            </thead>

            <tbody>
              {matrix.rows.length === 0 ? (
                <tr role="row">
                  <td
                    role="gridcell"
                    colSpan={matrix.columns.length + 3}
                    className="px-5 py-8 text-center text-sm text-[var(--text-ink-3)]"
                  >
                    {t('attendanceMatrix.emptyStudents')}
                  </td>
                </tr>
              ) : visibleRows.length === 0 ? (
                <tr role="row">
                  <td
                    role="gridcell"
                    colSpan={matrix.columns.length + 3}
                    className="px-5 py-8 text-center text-sm text-[var(--text-ink-3)]"
                  >
                    <p>{t('attendanceMatrix.emptyNoMatch')}</p>
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      className="mt-2 text-xs font-medium text-[var(--brand-text)] underline-offset-2 hover:underline"
                    >
                      {t('attendanceMatrix.resetSearch')}
                    </button>
                  </td>
                </tr>
              ) : (
                visibleRows.map((row: AttendanceMatrixRow, r) => (
                  <tr
                    key={row.studentId}
                    role="row"
                    className="group transition-colors hover:bg-[var(--bg-surface-2)]/45"
                  >
                    <th
                      role="rowheader"
                      scope="row"
                      style={{ width: NAME_COL_PX, minWidth: NAME_COL_PX }}
                      className="sticky left-0 z-10 border-b border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-left font-normal transition-colors group-hover:bg-[var(--bg-surface-2)]/70"
                    >
                      <div className="truncate text-sm font-medium text-[var(--text-ink)]">{row.name}</div>
                      <div className="font-mono-tabular text-[11px] text-[var(--text-ink-3)]">
                        {nimById.get(row.studentId) ?? '-'}
                      </div>
                    </th>
                    {row.cells.map((cell, c) => {
                      const column = matrix.columns[c];
                      const meta = columnMeta[c];
                      const statusText = cell.status ? t(STATUS_KEY[cell.status]) : t('attendanceMatrix.status.none');
                      const dateText = meta?.dateLabel ?? column?.date ?? '';
                      const label = `${row.name}, ${dateText}, ${statusText}${cell.note ? `, ${cell.note}` : ''}`;
                      return (
                        <CellView
                          key={column?.sessionId ?? c}
                          row={r}
                          col={c}
                          status={cell.status}
                          note={cell.note}
                          selected={rect.top <= r && r <= rect.bottom && rect.left <= c && c <= rect.right}
                          focused={focus.row === r && focus.col === c}
                          label={label}
                          onCellClick={handleCellClick}
                          onCellContextMenu={handleCellContextMenu}
                        />
                      );
                    })}
                    <td
                      role="gridcell"
                      aria-readonly="true"
                      style={{ right: PERCENT_COL_PX, width: HTOTAL_COL_PX, minWidth: HTOTAL_COL_PX }}
                      className="sticky z-10 border-b border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-2 text-center font-mono-tabular text-xs text-[var(--text-ink-2)] transition-colors group-hover:bg-[var(--bg-surface-2)]/70"
                    >
                      {`${row.summary.attended}/${row.summary.counted}`}
                    </td>
                    <td
                      role="gridcell"
                      aria-readonly="true"
                      style={{ right: 0, width: PERCENT_COL_PX, minWidth: PERCENT_COL_PX }}
                      className="sticky z-10 border-b border-l border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-2 text-center font-mono-tabular text-xs font-semibold transition-colors group-hover:bg-[var(--bg-surface-2)]/70"
                    >
                      <span
                        className={
                          isLowAttendance(row.summary.percent)
                            ? 'text-[var(--semantic-danger)]'
                            : 'text-[var(--text-ink)]'
                        }
                      >
                        {row.summary.percent === null ? '-' : fmtPercent(row.summary.percent)}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>

            <tfoot>
              <tr role="row" className="bg-[var(--bg-surface-2)]">
                <th
                  role="rowheader"
                  scope="row"
                  className="sticky left-0 z-10 border-r border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3.5 py-2.5 text-left text-xs font-medium text-[var(--text-ink-2)]"
                >
                  {t('attendanceMatrix.footer.rate')}
                </th>
                {matrix.columns.map((col) => (
                  <td
                    key={col.sessionId}
                    role="gridcell"
                    aria-readonly="true"
                    className="border-t border-[var(--border-subtle)] px-1 py-2.5 text-center font-mono-tabular text-xs text-[var(--text-ink-2)]"
                  >
                    {col.summary.presentRate === null ? '-' : fmtPercent(col.summary.presentRate)}
                  </td>
                ))}
                <td
                  role="gridcell"
                  aria-readonly="true"
                  style={{ right: PERCENT_COL_PX, width: HTOTAL_COL_PX, minWidth: HTOTAL_COL_PX }}
                  className="sticky z-10 border-l border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]"
                />
                <td
                  role="gridcell"
                  aria-readonly="true"
                  title={t('attendanceMatrix.footer.average')}
                  style={{ right: 0, width: PERCENT_COL_PX, minWidth: PERCENT_COL_PX }}
                  className="sticky z-10 border-l border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2 py-2.5 text-center font-mono-tabular text-xs font-semibold text-[var(--text-ink)]"
                >
                  {averagePercent === null ? '-' : fmtPercent(averagePercent)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {panelCell && (
              <FloatingPanel
                key="attendance-cell-popover"
                anchor={panelCell.anchor}
                role="dialog"
                label={t('attendanceMatrix.popover.label')}
                onClose={closePanel}
              >
                <CellPopover
                  selectionCount={rectCellCount(rect)}
                  currentStatus={focusedCell?.status ?? null}
                  initialNote={focusedCell?.note ?? ''}
                  onPick={applyFromPanel}
                  onClear={() => applyFromPanel({ status: null })}
                />
              </FloatingPanel>
            )}
          </AnimatePresence>,
          document.body
        )}

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {panel?.kind === 'export' && (
              <FloatingPanel
                key="attendance-export-menu"
                anchor={panel.anchor}
                role="menu"
                label={t('attendanceMatrix.export.menuLabel')}
                onClose={closePanel}
              >
                <div className="p-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => exportMatrix('xlsx')}
                    className="block w-full rounded-md px-3 py-2 text-left text-sm text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
                  >
                    {t('attendanceMatrix.export.xlsx')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => exportMatrix('csv')}
                    className="block w-full rounded-md px-3 py-2 text-left text-sm text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
                  >
                    {t('attendanceMatrix.export.csv')}
                  </button>
                </div>
              </FloatingPanel>
            )}
          </AnimatePresence>,
          document.body
        )}

      <PasteDialog
        open={dialog === 'paste'}
        onClose={() => setDialog(null)}
        planFor={pastePlanFor}
        onApply={applyChanges}
      />
      <PlanMeetingsDialog
        open={dialog === 'plan'}
        onClose={() => setDialog(null)}
        sectionId={activeClassId}
        planned={plannedMeetings}
        todayIso={todayIso}
        onCreate={createMeetings}
      />
      <MeetingDialog
        open={dialog === 'meeting'}
        onClose={() => setDialog(null)}
        className={activeClassName}
        sectionId={activeClassId}
        planWeeks={planRows}
        todayIso={todayIso}
        onCreate={createMeetings}
      />

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {panelColumn && (
              <FloatingPanel
                key={`attendance-col-menu-${panelColumn.col}`}
                anchor={panelColumn.anchor}
                role="menu"
                label={t('attendanceMatrix.columnMenu.label', {
                  date: columnMeta[panelColumn.col]?.dateLabel ?? '',
                })}
                onClose={closePanel}
              >
                <div className="p-1">
                  {COLUMN_ACTIONS.map((item) => (
                    <button
                      key={item.action}
                      type="button"
                      role="menuitem"
                      onClick={() => applyColumnAction(panelColumn.col, item.action)}
                      className="block w-full rounded-md px-3 py-2 text-left text-sm text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
                    >
                      {t(item.labelKey)}
                    </button>
                  ))}
                </div>
              </FloatingPanel>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
