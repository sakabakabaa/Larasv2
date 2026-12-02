// Pure editing helpers for the attendance matrix grid: selection rectangles, keyboard
// navigation, key-to-edit mapping and the change lists sent to the server. No React.
import type { AttendanceCellChange, AttendanceSession, AttendanceStatus } from '../types/lms';
import {
  parseAttendancePaste,
  splitAttendancePaste,
  trimTrailingBlankLines,
  type AttendanceMatrixColumn,
  type AttendanceMatrixRow,
} from './attendanceMatrix';

export interface GridPos {
  row: number;
  col: number;
}

/** Inclusive rectangle of grid indexes. */
export interface GridRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface GridBounds {
  rowCount: number;
  colCount: number;
}

function clampIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return Math.min(Math.max(index, 0), count - 1);
}

export function clampGridPos(pos: GridPos, bounds: GridBounds): GridPos {
  return {
    row: clampIndex(pos.row, bounds.rowCount),
    col: clampIndex(pos.col, bounds.colCount),
  };
}

/** Normalised rectangle spanned by an anchor cell and a focus cell (either order). */
export function selectionRect(anchor: GridPos, focus: GridPos): GridRect {
  return {
    top: Math.min(anchor.row, focus.row),
    bottom: Math.max(anchor.row, focus.row),
    left: Math.min(anchor.col, focus.col),
    right: Math.max(anchor.col, focus.col),
  };
}

export function isInRect(rect: GridRect, row: number, col: number): boolean {
  return row >= rect.top && row <= rect.bottom && col >= rect.left && col <= rect.right;
}

export function rectCellCount(rect: GridRect): number {
  return (rect.bottom - rect.top + 1) * (rect.right - rect.left + 1);
}

export type GridNavKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End';

export function isGridNavKey(key: string): key is GridNavKey {
  return (
    key === 'ArrowUp' ||
    key === 'ArrowDown' ||
    key === 'ArrowLeft' ||
    key === 'ArrowRight' ||
    key === 'Home' ||
    key === 'End'
  );
}

/** Next focus cell for a navigation key. Home/End go to the row start/end. Clamped to the grid. */
export function moveGridPos(pos: GridPos, key: GridNavKey, bounds: GridBounds): GridPos {
  switch (key) {
    case 'ArrowUp':
      return clampGridPos({ row: pos.row - 1, col: pos.col }, bounds);
    case 'ArrowDown':
      return clampGridPos({ row: pos.row + 1, col: pos.col }, bounds);
    case 'ArrowLeft':
      return clampGridPos({ row: pos.row, col: pos.col - 1 }, bounds);
    case 'ArrowRight':
      return clampGridPos({ row: pos.row, col: pos.col + 1 }, bounds);
    case 'Home':
      return clampGridPos({ row: pos.row, col: 0 }, bounds);
    case 'End':
      return clampGridPos({ row: pos.row, col: bounds.colCount - 1 }, bounds);
  }
}

/** One cell edit. status null clears the cell. note undefined keeps the stored note. */
export interface CellEdit {
  status: AttendanceStatus | null;
  note?: string;
}

const TYPED_STATUS: Record<string, AttendanceStatus> = {
  h: 'present',
  v: 'present',
  t: 'late',
  s: 'excused',
  a: 'absent',
  x: 'absent',
};

/**
 * Maps a pressed key to a cell edit: h/v present, t late, s excused, a/x absent (case-insensitive),
 * Backspace/Delete clear. Any other key returns null. Typed s keeps the stored note.
 */
export function cellKeyEdit(key: string): CellEdit | null {
  if (key === 'Backspace' || key === 'Delete') return { status: null };
  if (key.length !== 1) return null;
  const status = TYPED_STATUS[key.toLowerCase()];
  return status ? { status } : null;
}

/** The server change for one cell edit. hadNote tells whether the cell currently has a note. */
export function cellChange(
  studentId: string,
  sessionId: string,
  hadNote: boolean,
  edit: CellEdit
): AttendanceCellChange {
  const change: AttendanceCellChange = { sessionId, studentId, status: edit.status };
  if (edit.status === 'excused') {
    if (edit.note !== undefined) change.note = edit.note;
  } else if (edit.status !== null && hadNote) {
    // Only excused cells keep a note; moving to another status clears it.
    change.note = '';
  }
  return change;
}

/**
 * One change per cell in the rectangle, in row-major order. `rows` and `columns` are the
 * indexes the grid shows (visible rows after search). Cells outside them are skipped.
 */
export function cellEditChanges(
  rows: readonly AttendanceMatrixRow[],
  columns: readonly AttendanceMatrixColumn[],
  rect: GridRect,
  edit: CellEdit
): AttendanceCellChange[] {
  const changes: AttendanceCellChange[] = [];
  for (let r = rect.top; r <= rect.bottom; r++) {
    const row = rows[r];
    if (!row) continue;
    for (let c = rect.left; c <= rect.right; c++) {
      const column = columns[c];
      const cell = row.cells[c];
      if (!column || !cell) continue;
      changes.push(cellChange(row.studentId, column.sessionId, Boolean(cell.note), edit));
    }
  }
  return changes;
}

export type ColumnAction = 'markAllPresent' | 'markBlanksPresent' | 'markBlanksAbsent' | 'clearColumn';

/**
 * Changes for one meeting column. Pass every student of the class (not the search-filtered
 * view) so a column action always covers the whole class.
 */
export function columnActionChanges(
  rows: readonly AttendanceMatrixRow[],
  columns: readonly AttendanceMatrixColumn[],
  colIndex: number,
  action: ColumnAction
): AttendanceCellChange[] {
  const column = columns[colIndex];
  if (!column) return [];
  const changes: AttendanceCellChange[] = [];
  for (const row of rows) {
    const cell = row.cells[colIndex];
    if (!cell) continue;
    const blank = cell.status === null;
    let edit: CellEdit | null = null;
    switch (action) {
      case 'markAllPresent':
        edit = { status: 'present' };
        break;
      case 'markBlanksPresent':
        if (blank) edit = { status: 'present' };
        break;
      case 'markBlanksAbsent':
        if (blank) edit = { status: 'absent' };
        break;
      case 'clearColumn':
        if (!blank) edit = { status: null };
        break;
    }
    if (edit) changes.push(cellChange(row.studentId, column.sessionId, Boolean(cell.note), edit));
  }
  return changes;
}

/**
 * Changes that undo the given changes. Each one restores the cell's status and note as they
 * were in `sessions` (the state before the action). A cell that was blank becomes a clear.
 */
export function buildInverseChanges(
  sessions: readonly AttendanceSession[],
  changes: readonly AttendanceCellChange[]
): AttendanceCellChange[] {
  const byId = new Map(sessions.map((session) => [session.id, session] as const));
  return changes.map((change) => {
    const session = byId.get(change.sessionId);
    const status = session?.records[change.studentId] ?? null;
    if (status === null) return { sessionId: change.sessionId, studentId: change.studentId, status: null };
    const note = session?.notes?.[change.studentId] ?? '';
    return { sessionId: change.sessionId, studentId: change.studentId, status, note };
  });
}

export interface AttendancePastePlan {
  /** One change per in-grid cell whose value differs. Empty when nothing would change. */
  changes: AttendanceCellChange[];
  /** In-grid cells that already hold the pasted value. */
  unchanged: number;
  /** Pasted cells that fall outside the visible grid. They are ignored. */
  outside: number;
  /** Raw text of every pasted cell that is not a known code, in reading order. */
  unrecognised: string[];
}

/**
 * Maps pasted text onto the visible grid. The block's top-left cell lands on `anchor`
 * (a row index into `rows`, a column index into `columns`). Cells outside the grid are
 * dropped. The caller must not apply anything when `unrecognised` is not empty.
 */
export function planAttendancePaste({
  text,
  anchor,
  rows,
  columns,
}: {
  text: string;
  anchor: GridPos;
  rows: readonly AttendanceMatrixRow[];
  columns: readonly AttendanceMatrixColumn[];
}): AttendancePastePlan {
  const max = Number.MAX_SAFE_INTEGER;
  // Trailing blank lines are not rows: a stray newline must not clear the cells below.
  const body = trimTrailingBlankLines(text);
  const raw = splitAttendancePaste(body, max, max);
  const parsed = parseAttendancePaste(body, max, max);
  const plan: AttendancePastePlan = { changes: [], unchanged: 0, outside: 0, unrecognised: [] };

  parsed.forEach((line, i) => {
    line.forEach((cell, j) => {
      if ('error' in cell) {
        plan.unrecognised.push(raw[i]?.[j]?.trim() ?? '');
        return;
      }
      const row = rows[anchor.row + i];
      const column = columns[anchor.col + j];
      const current = row?.cells[anchor.col + j];
      if (!row || !column || !current) {
        plan.outside += 1;
        return;
      }
      const sameStatus = current.status === cell.status;
      const sameNote =
        cell.note === undefined || cell.note === (current.note ?? '');
      if (sameStatus && (cell.status === null || sameNote)) {
        plan.unchanged += 1;
        return;
      }
      plan.changes.push(
        cellChange(
          row.studentId,
          column.sessionId,
          Boolean(current.note),
          cell.status === null ? { status: null } : { status: cell.status, note: cell.note }
        )
      );
    });
  });
  return plan;
}
