// Pure helpers for the attendance matrix (students x meetings). No React, no server imports.
import type { AttendanceSession, AttendanceStatus, StudentProfile } from '../types/lms';
import { computeAttendancePercentage } from './gradebook';
import { isValidIsoDate } from './calendarLayout';
import type { ExportSheetModel, ExportTableCell } from './gradebookSpreadsheet';

export type AttendanceCode = 'H' | 'T' | 'S' | 'A';

export const STATUS_CODE: Record<AttendanceStatus, AttendanceCode> = {
  present: 'H',
  late: 'T',
  excused: 'S',
  absent: 'A',
};

export const DEFAULT_LOW_ATTENDANCE_THRESHOLD = 75;

export type ParsedAttendanceCell =
  | { status: AttendanceStatus | null; note?: string }
  | { error: string };

const CELL_ALIASES: Record<string, { status: AttendanceStatus; note?: string }> = {
  v: { status: 'present' },
  h: { status: 'present' },
  hadir: { status: 'present' },
  '✓': { status: 'present' },
  t: { status: 'late' },
  telat: { status: 'late' },
  terlambat: { status: 'late' },
  s: { status: 'excused', note: 'sakit' },
  sakit: { status: 'excused', note: 'sakit' },
  i: { status: 'excused', note: 'izin' },
  izin: { status: 'excused', note: 'izin' },
  e: { status: 'excused' },
  excused: { status: 'excused' },
  a: { status: 'absent' },
  x: { status: 'absent' },
  '×': { status: 'absent' },
  alpa: { status: 'absent' },
  alfa: { status: 'absent' },
  absen: { status: 'absent' },
  absent: { status: 'absent' },
};

/**
 * Reads one typed or pasted matrix cell. Matching ignores case and surrounding spaces.
 * Empty text means "clear the cell" (status null). Unknown text is an error.
 */
export function parseAttendanceCell(raw: string): ParsedAttendanceCell {
  const key = raw.trim().toLowerCase();
  if (key === '') return { status: null };
  const hit = Object.prototype.hasOwnProperty.call(CELL_ALIASES, key) ? CELL_ALIASES[key] : undefined;
  if (!hit) return { error: `Unrecognized attendance code "${raw.trim()}".` };
  return hit.note ? { status: hit.status, note: hit.note } : { status: hit.status };
}

/**
 * Drops blank lines at the end of clipboard text (a stray newline or spaces in a textarea
 * must not add rows that clear cells).
 */
export function trimTrailingBlankLines(text: string): string {
  return text.replace(/((\r\n|\r|\n)[ \t]*)+$/, '');
}

/**
 * Splits clipboard text into raw cell strings (tab-separated columns, newline-separated rows).
 * Tolerates CRLF line endings and one trailing newline (dropped). Rows are clipped to
 * rowCount and every row to colCount.
 */
export function splitAttendancePaste(text: string, rowCount: number, colCount: number): string[][] {
  if (text === '' || rowCount <= 0 || colCount <= 0) return [];
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const body = normalized.endsWith('\n') ? normalized.slice(0, -1) : normalized;
  if (body === '') return [];
  return body
    .split('\n')
    .slice(0, rowCount)
    .map((line) => line.split('\t').slice(0, colCount));
}

/**
 * Parses clipboard text (see splitAttendancePaste) into a grid of parsed cells.
 * Empty text returns no rows.
 */
export function parseAttendancePaste(
  text: string,
  rowCount: number,
  colCount: number
): ParsedAttendanceCell[][] {
  return splitAttendancePaste(text, rowCount, colCount).map((cells) =>
    cells.map((cell) => parseAttendanceCell(cell))
  );
}

export interface AttendanceSectionInfo {
  id: string;
  name?: string;
}

export interface AttendanceMatrixCell {
  status: AttendanceStatus | null;
  note?: string;
}

export interface AttendanceSessionSummary {
  /** Share of counted students who were present or late. null when nobody is counted. */
  presentRate: number | null;
  /** Students with any status (excused included). */
  recorded: number;
  /** Students in the matrix rows. */
  total: number;
}

export interface AttendanceMatrixColumn {
  sessionId: string;
  title: string;
  date: string;
  sectionId: string | null;
  summary: AttendanceSessionSummary;
}

export interface AttendanceStudentSummary {
  /** Recorded meetings that count: present, late or absent (excused and missing cells do not). */
  counted: number;
  /** Counted meetings the student attended: present or late. */
  attended: number;
  /** Present = 1, late = 0.75, summed over counted meetings. */
  presentEquivalent: number;
  /** Same value computeAttendancePercentage returns for the matrix columns. null when counted is 0. */
  percent: number | null;
  /** Meetings in the matrix with no record for this student. */
  unrecorded: number;
}

export interface AttendanceMatrixRow {
  studentId: string;
  name: string;
  /** Index-aligned with matrix.columns. */
  cells: AttendanceMatrixCell[];
  summary: AttendanceStudentSummary;
}

export interface AttendanceMatrix {
  columns: AttendanceMatrixColumn[];
  rows: AttendanceMatrixRow[];
}

function compareSessions(a: AttendanceSession, b: AttendanceSession): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const byTitle = a.title.localeCompare(b.title);
  return byTitle !== 0 ? byTitle : a.id.localeCompare(b.id);
}

/**
 * Builds the matrix for one class section. Columns are the sessions of that section plus
 * sessions with no section, sorted by date then title. Rows are the students of that
 * section (all students when sectionId is null), sorted by name.
 */
export function buildAttendanceMatrix({
  sessions,
  students,
  sectionId,
}: {
  sessions: AttendanceSession[];
  students: Pick<StudentProfile, 'id' | 'name' | 'sectionId'>[];
  sectionId: string | null;
}): AttendanceMatrix {
  const columnSessions = sessions
    .filter((s) => !s.sectionId || s.sectionId === sectionId)
    .slice()
    .sort(compareSessions);

  const rowStudents = students
    .filter((s) => sectionId === null || s.sectionId === sectionId)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  const total = rowStudents.length;
  const rows: AttendanceMatrixRow[] = rowStudents.map((student) => {
    let counted = 0;
    let attended = 0;
    let presentEquivalent = 0;
    let unrecorded = 0;
    const cells = columnSessions.map((session) => {
      const status = session.records[student.id] ?? null;
      const note = session.notes?.[student.id];
      if (status === null) unrecorded += 1;
      else if (status !== 'excused') {
        counted += 1;
        if (status === 'present') {
          attended += 1;
          presentEquivalent += 1;
        } else if (status === 'late') {
          attended += 1;
          presentEquivalent += 0.75;
        }
      }
      return note ? { status, note } : { status };
    });
    return {
      studentId: student.id,
      name: student.name,
      cells,
      summary: {
        counted,
        attended,
        presentEquivalent: Math.round(presentEquivalent * 100) / 100,
        percent: computeAttendancePercentage(columnSessions, student.id),
        unrecorded,
      },
    };
  });

  const columns: AttendanceMatrixColumn[] = columnSessions.map((session) => {
    let recorded = 0;
    let counted = 0;
    let attended = 0;
    for (const student of rowStudents) {
      const status = session.records[student.id];
      if (!status) continue;
      recorded += 1;
      if (status === 'excused') continue;
      counted += 1;
      if (status === 'present' || status === 'late') attended += 1;
    }
    return {
      sessionId: session.id,
      title: session.title,
      date: session.date,
      sectionId: session.sectionId ?? null,
      summary: {
        presentRate: counted === 0 ? null : Math.round((attended / counted) * 1000) / 10,
        recorded,
        total,
      },
    };
  });

  return { columns, rows };
}

/** True when a student's percent is known and below the threshold. */
export function isLowAttendance(
  percent: number | null,
  threshold: number = DEFAULT_LOW_ATTENDANCE_THRESHOLD
): boolean {
  return percent !== null && percent < threshold;
}

export interface AttendancePlanRow {
  id: string;
  week: number;
  date?: string;
  title: string;
  topic: string;
}

/** Parses a YYYY-MM-DD string as a local calendar date. Null when the text is not that shape. */
export function parseIsoDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** dd/MM from a YYYY-MM-DD string. Other input is returned unchanged. */
export function formatShortDate(iso: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[2]}/${m[1]}` : iso;
}

/**
 * Suggested meeting title: "Pertemuan {week} · {className}". Without a week the number is
 * left out; without a class the class part is left out.
 */
export function suggestMeetingTitle({
  week,
  className,
}: {
  week: number | null;
  className: string | null;
}): string {
  const base = week === null ? 'Pertemuan' : `Pertemuan ${week}`;
  return className ? `${base} · ${className}` : base;
}

/** Week number of the first plan row dated on this ISO date, or null. */
export function planWeekForDate(planWeeks: AttendancePlanRow[], date: string): number | null {
  const row = planWeeks.find((r) => r.date?.trim() === date);
  return row ? row.week : null;
}

export interface AttendancePlannedSession {
  planRowId: string;
  week: number;
  date: string;
  /** Suggested title, e.g. "Pertemuan 3 · Kelas A". */
  title: string;
  topic: string;
}

/**
 * Lists weekly-plan meetings that still need an attendance session for this class:
 * a valid ISO date and no existing session with the same date and section.
 */
export function planSessionsToCreate({
  planWeeks,
  existingSessions,
  sectionId,
  className,
}: {
  planWeeks: AttendancePlanRow[];
  existingSessions: Pick<AttendanceSession, 'date' | 'sectionId'>[];
  sectionId: string | null;
  className: string;
}): AttendancePlannedSession[] {
  const taken = new Set(
    existingSessions
      .filter((s) => (s.sectionId ?? null) === sectionId)
      .map((s) => s.date)
  );
  const planned: AttendancePlannedSession[] = [];
  for (const row of planWeeks) {
    const date = row.date?.trim() ?? '';
    if (!isValidIsoDate(date) || taken.has(date)) continue;
    taken.add(date);
    planned.push({
      planRowId: row.id,
      week: row.week,
      date,
      title: suggestMeetingTitle({ week: row.week, className: className || null }),
      topic: row.topic,
    });
  }
  return planned;
}

/**
 * Applies cell edits to sessions locally (optimistic UI), mirroring the server rules:
 * status null removes the record; a note of undefined/null keeps the stored note, '' clears it.
 * Returns new session objects for the touched sessions; other sessions are returned as-is.
 */
export function applyAttendanceChangesLocally(
  sessions: AttendanceSession[],
  changes: { sessionId: string; studentId: string; status: AttendanceStatus | null; note?: string | null }[]
): AttendanceSession[] {
  const bySession = new Map<string, typeof changes>();
  for (const change of changes) {
    const list = bySession.get(change.sessionId) ?? [];
    list.push(change);
    bySession.set(change.sessionId, list);
  }
  return sessions.map((session) => {
    const edits = bySession.get(session.id);
    if (!edits) return session;
    const records = { ...session.records };
    const notes = { ...(session.notes ?? {}) };
    for (const edit of edits) {
      if (edit.status === null) {
        delete records[edit.studentId];
        delete notes[edit.studentId];
        continue;
      }
      records[edit.studentId] = edit.status;
      if (typeof edit.note === 'string') {
        const trimmed = edit.note.trim();
        if (trimmed === '') delete notes[edit.studentId];
        else notes[edit.studentId] = trimmed;
      }
    }
    const next: AttendanceSession = { ...session, records };
    if (Object.keys(notes).length > 0) next.notes = notes;
    else delete next.notes;
    return next;
  });
}

/** Lowercase code the lecturer uses on the paper sheet, as written in the export. */
export function attendanceExportCode(cell: AttendanceMatrixCell): string | null {
  switch (cell.status) {
    case 'present':
      return 'v';
    case 'late':
      return 'telat';
    case 'absent':
      return 'alpa';
    case 'excused':
      return cell.note === 'sakit' ? 'sakit' : 'izin';
    default:
      return null;
  }
}

export interface AttendanceExportInput {
  sheetName: string;
  columns: Pick<AttendanceMatrixColumn, 'date'>[];
  rows: {
    nim: string;
    name: string;
    cells: AttendanceMatrixCell[];
    summary: Pick<AttendanceStudentSummary, 'attended' | 'counted' | 'percent'>;
  }[];
}

/**
 * One sheet for the class matrix, laid out like the lecturer's own sheet: No, NIM, Name,
 * one column per meeting (dd/MM), then Attended, Counted and Percent. Cells hold the
 * re-importable codes (v, telat, sakit, izin, alpa); not entered is blank.
 */
export function buildAttendanceExportRows(input: AttendanceExportInput): ExportSheetModel {
  const dateHeaders = input.columns.map((col) => formatShortDate(col.date));
  const headers = ['No', 'NIM', 'Name', ...dateHeaders, 'Attended', 'Counted', 'Percent'];
  const colWidths = [6, 14, 30, ...dateHeaders.map(() => 9), 10, 10, 10];
  const rows: ExportTableCell[][] = input.rows.map((row, index) => {
    const meetings: ExportTableCell[] = row.cells.map((cell) => ({
      value: attendanceExportCode(cell),
      kind: 'text',
      align: 'center',
    }));
    return [
      { value: index + 1, kind: 'number', align: 'center' },
      { value: row.nim, kind: 'text' },
      { value: row.name, kind: 'text' },
      ...meetings,
      { value: row.summary.attended, kind: 'number', align: 'center' },
      { value: row.summary.counted, kind: 'number', align: 'center' },
      { value: row.summary.percent, kind: 'number', format: '0.0', align: 'center' },
    ];
  });
  return { sheetName: input.sheetName, headers, colWidths, rows };
}

/** attendance-{courseCode}-{className or all}-{YYYY-MM-DD}.{ext} with unsafe characters replaced. */
export function attendanceExportFilename({
  courseCode,
  className,
  date,
  format,
}: {
  courseCode: string;
  className: string | null;
  date: string;
  format: 'xlsx' | 'csv';
}): string {
  const slug = (value: string) => value.trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'all';
  return `attendance-${slug(courseCode)}-${slug(className ?? 'all')}-${date}.${format}`;
}
