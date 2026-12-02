import test from 'node:test';
import assert from 'node:assert/strict';
import type { AttendanceSession } from '../../types/lms';
import { buildAttendanceMatrix } from '../attendanceMatrix';
import {
  buildInverseChanges,
  planAttendancePaste,
  cellEditChanges,
  cellKeyEdit,
  clampGridPos,
  columnActionChanges,
  isInRect,
  moveGridPos,
  rectCellCount,
  selectionRect,
} from '../attendanceMatrixEditing';

const students = [
  { id: 'stu-b', name: 'Bintang', sectionId: 'sec-a' },
  { id: 'stu-a', name: 'Anggun', sectionId: 'sec-a' },
  { id: 'stu-c', name: 'Cahya', sectionId: 'sec-b' },
];

function session(
  id: string,
  date: string,
  sectionId: string | null,
  records: AttendanceSession['records'],
  notes?: AttendanceSession['notes']
): AttendanceSession {
  return {
    id,
    courseId: 'course-x',
    title: `Meeting ${id}`,
    date,
    sectionId,
    records,
    ...(notes ? { notes } : {}),
  };
}

const sessions: AttendanceSession[] = [
  session('m2', '2026-09-08', 'sec-a', { 'stu-a': 'late', 'stu-b': 'present' }, { 'stu-b': 'sakit' }),
  session('m1', '2026-09-01', 'sec-a', { 'stu-a': 'present', 'stu-b': 'absent' }),
  session('m3', '2026-09-15', null, { 'stu-a': 'excused' }),
];

// Class A: stu-a, stu-b. Columns (date order): m1, m2, m3 (whole-course session).
const matrix = buildAttendanceMatrix({ sessions, students, sectionId: 'sec-a' });

test('selectionRect normalises reversed corners and counts cells', () => {
  const rect = selectionRect({ row: 3, col: 5 }, { row: 1, col: 2 });
  assert.deepEqual(rect, { top: 1, bottom: 3, left: 2, right: 5 });
  assert.equal(rectCellCount(rect), 12);
  assert.equal(isInRect(rect, 2, 4), true);
  assert.equal(isInRect(rect, 0, 4), false);
  assert.equal(isInRect(rect, 2, 6), false);
});

test('moveGridPos clamps at the edges and Home/End jump within the row', () => {
  const bounds = { rowCount: 2, colCount: 3 };
  assert.deepEqual(moveGridPos({ row: 0, col: 0 }, 'ArrowUp', bounds), { row: 0, col: 0 });
  assert.deepEqual(moveGridPos({ row: 1, col: 2 }, 'ArrowDown', bounds), { row: 1, col: 2 });
  assert.deepEqual(moveGridPos({ row: 1, col: 0 }, 'ArrowLeft', bounds), { row: 1, col: 0 });
  assert.deepEqual(moveGridPos({ row: 0, col: 1 }, 'ArrowRight', bounds), { row: 0, col: 2 });
  assert.deepEqual(moveGridPos({ row: 1, col: 1 }, 'Home', bounds), { row: 1, col: 0 });
  assert.deepEqual(moveGridPos({ row: 0, col: 1 }, 'End', bounds), { row: 0, col: 2 });
  assert.deepEqual(clampGridPos({ row: 9, col: -4 }, bounds), { row: 1, col: 0 });
});

test('cellKeyEdit maps typed letters case-insensitively and ignores other keys', () => {
  assert.deepEqual(cellKeyEdit('h'), { status: 'present' });
  assert.deepEqual(cellKeyEdit('V'), { status: 'present' });
  assert.deepEqual(cellKeyEdit('T'), { status: 'late' });
  assert.deepEqual(cellKeyEdit('s'), { status: 'excused' });
  assert.deepEqual(cellKeyEdit('A'), { status: 'absent' });
  assert.deepEqual(cellKeyEdit('x'), { status: 'absent' });
  assert.deepEqual(cellKeyEdit('Backspace'), { status: null });
  assert.deepEqual(cellKeyEdit('Delete'), { status: null });
  assert.equal(cellKeyEdit('z'), null);
  assert.equal(cellKeyEdit('Enter'), null);
  assert.equal(cellKeyEdit('Escape'), null);
});

test('cellEditChanges yields one change per rectangle cell with the right ids', () => {
  const rect = selectionRect({ row: 0, col: 0 }, { row: 1, col: 1 });
  const changes = cellEditChanges(matrix.rows, matrix.columns, rect, { status: 'absent' });
  assert.equal(changes.length, 4);
  assert.deepEqual(changes[0], { sessionId: 'm1', studentId: 'stu-a', status: 'absent' });
  // stu-b on m2 carries the note "sakit", so leaving excused clears it.
  assert.deepEqual(changes[3], { sessionId: 'm2', studentId: 'stu-b', status: 'absent', note: '' });
});

test('cellEditChanges clears a note when a noted cell moves away from excused', () => {
  const noted = buildAttendanceMatrix({
    sessions: [session('n1', '2026-09-02', 'sec-a', { 'stu-b': 'excused' }, { 'stu-b': 'izin' })],
    students,
    sectionId: 'sec-a',
  });
  const bRow = noted.rows.findIndex((r) => r.studentId === 'stu-b');
  const rect = selectionRect({ row: bRow, col: 0 }, { row: bRow, col: 0 });
  const changes = cellEditChanges(noted.rows, noted.columns, rect, { status: 'present' });
  assert.deepEqual(changes, [{ sessionId: 'n1', studentId: 'stu-b', status: 'present', note: '' }]);
});

test('cellEditChanges sends note only for excused edits and omits it when not given', () => {
  const rect = selectionRect({ row: 1, col: 0 }, { row: 1, col: 0 });
  const withNote = cellEditChanges(matrix.rows, matrix.columns, rect, { status: 'excused', note: 'sakit' });
  assert.deepEqual(withNote, [{ sessionId: 'm1', studentId: 'stu-b', status: 'excused', note: 'sakit' }]);
  const keepNote = cellEditChanges(matrix.rows, matrix.columns, rect, { status: 'excused' });
  assert.deepEqual(keepNote, [{ sessionId: 'm1', studentId: 'stu-b', status: 'excused' }]);
});

test('cellEditChanges with status null clears the cell', () => {
  const rect = selectionRect({ row: 0, col: 1 }, { row: 0, col: 1 });
  const changes = cellEditChanges(matrix.rows, matrix.columns, rect, { status: null });
  assert.deepEqual(changes, [{ sessionId: 'm2', studentId: 'stu-a', status: null }]);
});

test('cellEditChanges skips indexes outside the visible rows and columns', () => {
  const rect = selectionRect({ row: 0, col: 0 }, { row: 5, col: 5 });
  const changes = cellEditChanges(matrix.rows, matrix.columns, rect, { status: 'present' });
  assert.equal(changes.length, matrix.rows.length * matrix.columns.length);
});

test('columnActionChanges marks only blanks or everyone, and clears only recorded cells', () => {
  // Column 2 (m3, whole course): stu-a excused, stu-b blank.
  const everyone = columnActionChanges(matrix.rows, matrix.columns, 2, 'markAllPresent');
  assert.deepEqual(everyone, [
    { sessionId: 'm3', studentId: 'stu-a', status: 'present' },
    { sessionId: 'm3', studentId: 'stu-b', status: 'present' },
  ]);

  const blanksPresent = columnActionChanges(matrix.rows, matrix.columns, 2, 'markBlanksPresent');
  assert.deepEqual(blanksPresent, [{ sessionId: 'm3', studentId: 'stu-b', status: 'present' }]);

  const blanksAbsent = columnActionChanges(matrix.rows, matrix.columns, 2, 'markBlanksAbsent');
  assert.deepEqual(blanksAbsent, [{ sessionId: 'm3', studentId: 'stu-b', status: 'absent' }]);

  const cleared = columnActionChanges(matrix.rows, matrix.columns, 2, 'clearColumn');
  assert.deepEqual(cleared, [{ sessionId: 'm3', studentId: 'stu-a', status: null }]);
});

test('columnActionChanges clears the stored note of a noted cell it overwrites', () => {
  // Column 0 (m1): stu-a present, stu-b absent. Column 1 (m2): stu-b present with note "sakit".
  const changes = columnActionChanges(matrix.rows, matrix.columns, 1, 'markAllPresent');
  const bChange = changes.find((c) => c.studentId === 'stu-b');
  assert.deepEqual(bChange, { sessionId: 'm2', studentId: 'stu-b', status: 'present', note: '' });
  assert.deepEqual(columnActionChanges(matrix.rows, matrix.columns, 9, 'clearColumn'), []);
});

test('buildInverseChanges restores status and note, and clears cells that were blank', () => {
  const sessions: AttendanceSession[] = [
    {
      id: 's1',
      courseId: 'c',
      title: 'P1',
      date: '2026-09-03',
      sectionId: 'sec-a',
      records: { 'stu-a': 'excused', 'stu-b': 'present' },
      notes: { 'stu-a': 'sakit' },
    },
  ];
  const inverse = buildInverseChanges(sessions, [
    { sessionId: 's1', studentId: 'stu-a', status: 'absent', note: '' },
    { sessionId: 's1', studentId: 'stu-c', status: 'present' },
    { sessionId: 's1', studentId: 'stu-b', status: null },
  ]);
  assert.deepEqual(inverse, [
    { sessionId: 's1', studentId: 'stu-a', status: 'excused', note: 'sakit' },
    { sessionId: 's1', studentId: 'stu-c', status: null },
    { sessionId: 's1', studentId: 'stu-b', status: 'present', note: '' },
  ]);
});

test('buildInverseChanges undoes a change list when applied on top of the result', () => {
  const sessions: AttendanceSession[] = [
    { id: 's1', courseId: 'c', title: 'P1', date: '2026-09-03', sectionId: 'sec-a', records: { 'stu-a': 'present' } },
  ];
  const changes = [{ sessionId: 's1', studentId: 'stu-a', status: 'late' as const }];
  const inverse = buildInverseChanges(sessions, changes);
  assert.deepEqual(inverse, [{ sessionId: 's1', studentId: 'stu-a', status: 'present', note: '' }]);
});

const pasteStudents = [
  { id: 'stu-a', name: 'Alpha', sectionId: 'sec-a' },
  { id: 'stu-b', name: 'Beta', sectionId: 'sec-a' },
  { id: 'stu-c', name: 'Gamma', sectionId: 'sec-a' },
];
const pasteSessions: AttendanceSession[] = [
  {
    id: 's1',
    courseId: 'c',
    title: 'P1',
    date: '2026-09-03',
    sectionId: 'sec-a',
    records: { 'stu-a': 'present', 'stu-b': 'excused' },
    notes: { 'stu-b': 'izin' },
  },
  { id: 's2', courseId: 'c', title: 'P2', date: '2026-09-10', sectionId: 'sec-a', records: {} },
];

function pasteGrid() {
  const matrix = buildAttendanceMatrix({ sessions: pasteSessions, students: pasteStudents, sectionId: 'sec-a' });
  return { rows: matrix.rows, columns: matrix.columns };
}

test('planAttendancePaste anchors at the given cell and reports changes, unchanged and unrecognised', () => {
  const { rows, columns } = pasteGrid();
  const plan = planAttendancePaste({
    text: 'v\tv\nsakit\tz',
    anchor: { row: 0, col: 0 },
    rows,
    columns,
  });
  assert.deepEqual(plan.unrecognised, ['z']);
  assert.equal(plan.unchanged, 1);
  // stu-a s1 present -> present (unchanged); stu-a s2 blank -> present; stu-b s1 excused -> sakit (note change)
  assert.deepEqual(plan.changes, [
    { sessionId: 's2', studentId: 'stu-a', status: 'present' },
    { sessionId: 's1', studentId: 'stu-b', status: 'excused', note: 'sakit' },
  ]);
});

test('planAttendancePaste starts the block at a selected cell and ignores cells outside the grid', () => {
  const { rows, columns } = pasteGrid();
  const plan = planAttendancePaste({
    text: 'a\tt\tv\nh\tt\tv',
    anchor: { row: 1, col: 1 },
    rows,
    columns,
  });
  assert.equal(plan.outside, 4);
  assert.deepEqual(plan.unrecognised, []);
  // a -> s2/Beta (absent), h -> s2/Gamma (present); the rest falls right of the two meetings.
  assert.deepEqual(
    plan.changes.map((c) => [c.sessionId, c.studentId, c.status]),
    [
      ['s2', 'stu-b', 'absent'],
      ['s2', 'stu-c', 'present'],
    ]
  );
});

test('planAttendancePaste clears a cell for a blank value and only touches recognised cells', () => {
  const { rows, columns } = pasteGrid();
  const plan = planAttendancePaste({ text: '\tA', anchor: { row: 0, col: 0 }, rows, columns });
  assert.deepEqual(plan.unrecognised, []);
  // The leading blank clears Alpha's first meeting; A marks the second meeting absent.
  assert.deepEqual(plan.changes, [
    { sessionId: 's1', studentId: 'stu-a', status: null },
    { sessionId: 's2', studentId: 'stu-a', status: 'absent' },
  ]);
  const cleared = planAttendancePaste({ text: '', anchor: { row: 0, col: 0 }, rows, columns });
  assert.deepEqual(cleared.changes, []);
  const blankOverBlank = planAttendancePaste({ text: '\n', anchor: { row: 0, col: 1 }, rows, columns });
  assert.equal(blankOverBlank.changes.length, 0);
});

test('planAttendancePaste does not clear cells when the pasted block has a stray trailing newline', () => {
  const { rows, columns } = pasteGrid();
  const plan = planAttendancePaste({ text: 'v\n\n', anchor: { row: 0, col: 0 }, rows, columns });
  assert.deepEqual(plan.changes.map((c) => c.studentId), []);
  assert.equal(plan.unchanged, 1);
});
