import test from 'node:test';
import assert from 'node:assert/strict';
import type { AttendanceSession } from '../../types/lms';
import { computeAttendancePercentage } from '../gradebook';
import {
  STATUS_CODE,
  applyAttendanceChangesLocally,
  attendanceExportFilename,
  attendanceExportCode,
  buildAttendanceExportRows,
  buildAttendanceMatrix,
  formatShortDate,
  isLowAttendance,
  parseAttendanceCell,
  parseAttendancePaste,
  planSessionsToCreate,
  planWeekForDate,
  splitAttendancePaste,
  suggestMeetingTitle,
  trimTrailingBlankLines,
} from '../attendanceMatrix';

const students = [
  { id: 'stu-b', name: 'Student Beta', sectionId: 'sec-a' },
  { id: 'stu-a', name: 'Student Alpha', sectionId: 'sec-a' },
  { id: 'stu-c', name: 'Student Gamma', sectionId: 'sec-b' },
];

function session(
  id: string,
  date: string,
  title: string,
  sectionId: string | null,
  records: AttendanceSession['records'],
  notes?: AttendanceSession['notes']
): AttendanceSession {
  return {
    id,
    courseId: 'course-1',
    title,
    date,
    sectionId,
    records,
    ...(notes ? { notes } : {}),
  };
}

test('STATUS_CODE maps each status to its matrix letter', () => {
  assert.deepEqual(STATUS_CODE, { present: 'H', late: 'T', excused: 'S', absent: 'A' });
});

test('parseAttendanceCell accepts the documented codes, case-insensitively and trimmed', () => {
  const present = ['v', 'V', 'h', 'H', 'hadir', ' Hadir ', '✓'];
  for (const raw of present) assert.deepEqual(parseAttendanceCell(raw), { status: 'present' }, raw);

  const late = ['t', 'T', 'telat', 'Terlambat', '  t  '];
  for (const raw of late) assert.deepEqual(parseAttendanceCell(raw), { status: 'late' }, raw);

  assert.deepEqual(parseAttendanceCell('s'), { status: 'excused', note: 'sakit' });
  assert.deepEqual(parseAttendanceCell('SAKIT'), { status: 'excused', note: 'sakit' });
  assert.deepEqual(parseAttendanceCell('i'), { status: 'excused', note: 'izin' });
  assert.deepEqual(parseAttendanceCell(' Izin '), { status: 'excused', note: 'izin' });
  assert.deepEqual(parseAttendanceCell('e'), { status: 'excused' });
  assert.deepEqual(parseAttendanceCell('excused'), { status: 'excused' });

  const absent = ['a', 'x', 'X', '×', 'alpa', 'Alfa', 'absen', 'ABSENT'];
  for (const raw of absent) assert.deepEqual(parseAttendanceCell(raw), { status: 'absent' }, raw);
});

test('parseAttendanceCell treats empty or whitespace-only text as a clear, and rejects anything else', () => {
  assert.deepEqual(parseAttendanceCell(''), { status: null });
  assert.deepEqual(parseAttendanceCell('   '), { status: null });

  for (const raw of ['z', 'hadirr', 'present pls', '1', 'v t']) {
    const result = parseAttendanceCell(raw);
    assert.ok('error' in result, `expected error for "${raw}"`);
    assert.match(result.error, /Unrecognized attendance code/);
  }
});

test('parseAttendancePaste splits tab columns and newline rows', () => {
  const grid = parseAttendancePaste('H\tT\tA\nv\ti\tz', 5, 5);
  assert.equal(grid.length, 2);
  assert.deepEqual(grid[0], [{ status: 'present' }, { status: 'late' }, { status: 'absent' }]);
  assert.deepEqual(grid[1][1], { status: 'excused', note: 'izin' });
  assert.deepEqual(grid[1][2], { error: 'Unrecognized attendance code "z".' });
});

test('parseAttendancePaste tolerates CRLF line endings and one trailing newline', () => {
  const crlf = parseAttendancePaste('H\tA\r\nT\tS\r\n', 10, 10);
  assert.equal(crlf.length, 2, 'trailing CRLF must not add a row');
  assert.deepEqual(crlf[1], [{ status: 'late' }, { status: 'excused', note: 'sakit' }]);

  const lf = parseAttendancePaste('H\tA\nT\tS\n', 10, 10);
  assert.deepEqual(lf, crlf);

  const bareCr = parseAttendancePaste('H\rA', 10, 10);
  assert.equal(bareCr.length, 2);
});

test('parseAttendancePaste keeps a blank middle row as clear cells and only drops the last newline', () => {
  const grid = parseAttendancePaste('H\n\nA\n\n', 10, 10);
  assert.equal(grid.length, 4);
  assert.deepEqual(grid[1], [{ status: null }]);
  assert.deepEqual(grid[3], [{ status: null }]);
});

test('parseAttendancePaste clips to the target size and returns nothing for empty input', () => {
  assert.deepEqual(parseAttendancePaste('', 3, 3), []);
  assert.deepEqual(parseAttendancePaste('H', 0, 3), []);
  assert.deepEqual(parseAttendancePaste('H', 3, 0), []);

  const clipped = parseAttendancePaste('H\tT\tA\tS\nv\tv\tv\tv\nt\tt\tt\tt', 2, 2);
  assert.equal(clipped.length, 2);
  assert.ok(clipped.every((row) => row.length === 2));
  assert.deepEqual(clipped[1], [{ status: 'present' }, { status: 'present' }]);

  // A ragged row keeps its own length instead of being padded with clears.
  const ragged = parseAttendancePaste('H\tT\tA\nV', 5, 5);
  assert.equal(ragged[0].length, 3);
  assert.equal(ragged[1].length, 1);
});

test('parseAttendancePaste trims surrounding spaces inside cells', () => {
  const grid = parseAttendancePaste(' H \t  izin\n', 5, 5);
  assert.deepEqual(grid, [[{ status: 'present' }, { status: 'excused', note: 'izin' }]]);
});

test('buildAttendanceMatrix orders columns by date then title and keeps the selected section plus unsectioned sessions', () => {
  const sessions = [
    session('s-late', '2026-09-10', 'Pertemuan 2', 'sec-a', {}),
    session('s-other', '2026-09-03', 'Kelas B minggu 1', 'sec-b', {}),
    session('s-open', '2026-09-03', 'Umum', null, {}),
    session('s-first', '2026-09-03', 'Pertemuan 1', 'sec-a', {}),
  ];
  const matrix = buildAttendanceMatrix({ sessions, students, sectionId: 'sec-a' });
  assert.deepEqual(
    matrix.columns.map((c) => c.sessionId),
    ['s-first', 's-open', 's-late']
  );
  assert.deepEqual(
    matrix.rows.map((r) => r.studentId),
    ['stu-a', 'stu-b'],
    'rows are the section students, sorted by name'
  );
});

test('buildAttendanceMatrix with no section shows every student and only unsectioned sessions', () => {
  const sessions = [
    session('s-a', '2026-09-03', 'Pertemuan 1', 'sec-a', {}),
    session('s-open', '2026-09-04', 'Umum', null, {}),
  ];
  const matrix = buildAttendanceMatrix({ sessions, students, sectionId: null });
  assert.deepEqual(matrix.columns.map((c) => c.sessionId), ['s-open']);
  assert.equal(matrix.rows.length, 3);
});

test('buildAttendanceMatrix fills cells, notes, and per-student counts (excused and missing are not counted)', () => {
  const sessions = [
    session('m1', '2026-09-03', 'P1', 'sec-a', { 'stu-a': 'present', 'stu-b': 'excused' }, { 'stu-b': 'sakit' }),
    session('m2', '2026-09-10', 'P2', 'sec-a', { 'stu-a': 'late', 'stu-b': 'absent' }),
    session('m3', '2026-09-17', 'P3', 'sec-a', { 'stu-a': 'present' }),
  ];
  const matrix = buildAttendanceMatrix({ sessions, students, sectionId: 'sec-a' });
  const alpha = matrix.rows.find((r) => r.studentId === 'stu-a')!;
  const beta = matrix.rows.find((r) => r.studentId === 'stu-b')!;

  assert.deepEqual(alpha.cells, [{ status: 'present' }, { status: 'late' }, { status: 'present' }]);
  assert.deepEqual(beta.cells[0], { status: 'excused', note: 'sakit' });
  assert.deepEqual(beta.cells[2], { status: null });

  // Alpha: present 1 + late 0.75 + present 1 = 2.75 over 3 counted meetings.
  assert.deepEqual(alpha.summary, {
    counted: 3,
    attended: 3,
    presentEquivalent: 2.75,
    percent: 91.7,
    unrecorded: 0,
  });
  // Beta: excused is not counted, absent counts as 0, and m3 has no record.
  assert.deepEqual(beta.summary, {
    counted: 1,
    attended: 0,
    presentEquivalent: 0,
    percent: 0,
    unrecorded: 1,
  });
});

test('per-student percent equals computeAttendancePercentage over the same matrix columns', () => {
  const sessions = [
    session('m1', '2026-09-03', 'P1', 'sec-a', { 'stu-a': 'present', 'stu-b': 'late' }),
    session('m2', '2026-09-10', 'P2', 'sec-a', { 'stu-a': 'absent', 'stu-b': 'excused' }),
    session('m3', '2026-09-17', 'P3', null, { 'stu-a': 'late', 'stu-b': 'present' }),
    session('m4', '2026-09-24', 'Other', 'sec-b', { 'stu-a': 'absent', 'stu-b': 'absent', 'stu-c': 'present' }),
    session('m5', '2026-10-01', 'Empty', 'sec-a', {}),
  ];
  const matrix = buildAttendanceMatrix({ sessions, students, sectionId: 'sec-a' });
  const columnSessions = sessions.filter((s) => s.sectionId === 'sec-a' || s.sectionId === null);
  for (const row of matrix.rows) {
    assert.equal(
      row.summary.percent,
      computeAttendancePercentage(columnSessions, row.studentId),
      `percent parity for ${row.studentId}`
    );
  }
  const alpha = matrix.rows.find((r) => r.studentId === 'stu-a')!;
  assert.equal(alpha.summary.percent, 58.3);
});

test('percent is null when a student has no countable meetings', () => {
  const sessions = [session('m1', '2026-09-03', 'P1', 'sec-a', { 'stu-a': 'excused' })];
  const matrix = buildAttendanceMatrix({ sessions, students, sectionId: 'sec-a' });
  const alpha = matrix.rows.find((r) => r.studentId === 'stu-a')!;
  assert.equal(alpha.summary.counted, 0);
  assert.equal(alpha.summary.percent, null);
  assert.equal(alpha.summary.unrecorded, 0);
});

test('per-session summary: presentRate, recorded and total', () => {
  const sessions = [
    session('m1', '2026-09-03', 'P1', 'sec-a', {
      'stu-a': 'present',
      'stu-b': 'late',
      'stu-c': 'present',
    }),
    session('m2', '2026-09-10', 'P2', 'sec-a', { 'stu-a': 'excused' }),
    session('m3', '2026-09-17', 'P3', 'sec-a', {}),
  ];
  // Student rows for sec-a are Alpha and Beta only (Gamma is in sec-b).
  const matrix = buildAttendanceMatrix({ sessions, students, sectionId: 'sec-a' });
  const [first, second, third] = matrix.columns.map((c) => c.summary);
  assert.deepEqual(first, { presentRate: 100, recorded: 2, total: 2 });
  assert.deepEqual(second, { presentRate: null, recorded: 1, total: 2 }, 'excused only: no counted students');
  assert.deepEqual(third, { presentRate: null, recorded: 0, total: 2 });
});

test('isLowAttendance uses 75 by default and ignores unknown percent', () => {
  assert.equal(isLowAttendance(74.9), true);
  assert.equal(isLowAttendance(75), false);
  assert.equal(isLowAttendance(75, 80), true);
  assert.equal(isLowAttendance(null), false);
  assert.equal(isLowAttendance(0), true);
});

test('planSessionsToCreate returns dated plan rows without a session for the same class and date', () => {
  const planWeeks = [
    { id: 'w1', week: 1, date: '2026-09-03', title: 'Intro', topic: 'Pengantar' },
    { id: 'w2', week: 2, date: '2026-09-10', title: 'Dasar', topic: 'Dasar' },
    { id: 'w3', week: 3, date: '2026-09-17', title: 'Lanjut', topic: 'Lanjut' },
    { id: 'w4', week: 4, date: 'not-a-date', title: 'Rusak', topic: '' },
    { id: 'w5', week: 5, date: '2026-02-30', title: 'Tanggal palsu', topic: '' },
    { id: 'w6', week: 6, title: 'Tanpa tanggal', topic: '' },
  ];
  const existingSessions = [
    { date: '2026-09-03', sectionId: 'sec-a' }, // same class: taken
    { date: '2026-09-10', sectionId: 'sec-b' }, // other class: does not block
    { date: '2026-09-17', sectionId: null }, // whole course: does not block a class session
  ];
  const planned = planSessionsToCreate({
    planWeeks,
    existingSessions,
    sectionId: 'sec-a',
    className: 'Kelas A',
  });
  assert.deepEqual(
    planned.map((p) => [p.planRowId, p.date, p.title]),
    [
      ['w2', '2026-09-10', 'Pertemuan 2 · Kelas A'],
      ['w3', '2026-09-17', 'Pertemuan 3 · Kelas A'],
    ]
  );
  assert.equal(planned[0].week, 2);
  assert.equal(planned[0].topic, 'Dasar');
});

test('planSessionsToCreate matches unsectioned classes against unsectioned sessions only', () => {
  const planned = planSessionsToCreate({
    planWeeks: [{ id: 'w1', week: 1, date: '2026-09-03', title: 'Intro', topic: '' }],
    existingSessions: [{ date: '2026-09-03', sectionId: 'sec-a' }],
    sectionId: null,
    className: 'Seluruh kelas',
  });
  assert.deepEqual(
    planned.map((p) => p.planRowId),
    ['w1'],
    'a session for section A does not cover the unsectioned class on that date'
  );
});

test('planSessionsToCreate does not plan the same date twice when the plan repeats it', () => {
  const planned = planSessionsToCreate({
    planWeeks: [
      { id: 'w1', week: 1, date: '2026-09-03', title: 'Intro', topic: '' },
      { id: 'w1b', week: 2, date: '2026-09-03', title: 'Dobel', topic: '' },
    ],
    existingSessions: [],
    sectionId: 'sec-a',
    className: 'Kelas A',
  });
  assert.deepEqual(planned.map((p) => p.planRowId), ['w1']);
});

test('applyAttendanceChangesLocally sets, clears, and edits notes like the server does', () => {
  const sessions = [
    session('m1', '2026-09-03', 'P1', 'sec-a', { 'stu-a': 'present' }, { 'stu-a': 'sakit' }),
    session('m2', '2026-09-10', 'P2', 'sec-a', { 'stu-a': 'late' }),
  ];
  const next = applyAttendanceChangesLocally(sessions, [
    { sessionId: 'm1', studentId: 'stu-a', status: 'excused', note: 'izin' },
    { sessionId: 'm1', studentId: 'stu-b', status: 'absent' },
    { sessionId: 'm2', studentId: 'stu-a', status: null },
  ]);
  assert.deepEqual(next[0], {
    ...sessions[0],
    records: { 'stu-a': 'excused', 'stu-b': 'absent' },
    notes: { 'stu-a': 'izin' },
  });
  assert.deepEqual(next[1], { ...sessions[1], records: {} });
  assert.equal(next[1].notes, undefined);

  // Keep the note when note is undefined or null; clear it with an empty string.
  const kept = applyAttendanceChangesLocally(next, [
    { sessionId: 'm1', studentId: 'stu-a', status: 'present', note: null },
  ]);
  assert.deepEqual(kept[0].notes, { 'stu-a': 'izin' });
  const cleared = applyAttendanceChangesLocally(kept, [
    { sessionId: 'm1', studentId: 'stu-a', status: 'present', note: '   ' },
  ]);
  assert.equal(cleared[0].notes, undefined);
});

test('applyAttendanceChangesLocally leaves sessions without changes as the same object', () => {
  const sessions = [session('m1', '2026-09-03', 'P1', 'sec-a', {})];
  const next = applyAttendanceChangesLocally(sessions, []);
  assert.equal(next[0], sessions[0]);
});

test('buildAttendanceMatrix counts attended as present or late over counted meetings', () => {
  const sessions = [
    session('m1', '2026-09-03', 'P1', 'sec-a', { 'stu-a': 'present', 'stu-b': 'absent' }),
    session('m2', '2026-09-10', 'P2', 'sec-a', { 'stu-a': 'late', 'stu-b': 'excused' }),
    session('m3', '2026-09-17', 'P3', 'sec-a', { 'stu-a': 'excused' }),
  ];
  const matrix = buildAttendanceMatrix({ sessions, students, sectionId: 'sec-a' });
  const alpha = matrix.rows.find((r) => r.studentId === 'stu-a')!;
  const beta = matrix.rows.find((r) => r.studentId === 'stu-b')!;
  assert.equal(alpha.summary.attended, 2);
  assert.equal(alpha.summary.counted, 2);
  assert.equal(alpha.summary.percent, 87.5);
  assert.equal(beta.summary.attended, 0);
  assert.equal(beta.summary.counted, 1);
});

test('formatShortDate returns dd/MM and passes other text through', () => {
  assert.equal(formatShortDate('2026-09-03'), '03/09');
  assert.equal(formatShortDate('2026-12-31'), '31/12');
  assert.equal(formatShortDate('3 Sep'), '3 Sep');
});

test('suggestMeetingTitle drops the week or the class when they are unknown', () => {
  assert.equal(suggestMeetingTitle({ week: 3, className: 'Kelas A' }), 'Pertemuan 3 · Kelas A');
  assert.equal(suggestMeetingTitle({ week: null, className: 'Kelas A' }), 'Pertemuan · Kelas A');
  assert.equal(suggestMeetingTitle({ week: 4, className: null }), 'Pertemuan 4');
  assert.equal(suggestMeetingTitle({ week: null, className: null }), 'Pertemuan');
});

test('planWeekForDate finds the plan week for an exact date', () => {
  const plan = [
    { id: 'w1', week: 1, date: '2026-09-03', title: '', topic: '' },
    { id: 'w2', week: 2, date: '2026-09-10', title: '', topic: '' },
  ];
  assert.equal(planWeekForDate(plan, '2026-09-10'), 2);
  assert.equal(planWeekForDate(plan, '2026-09-11'), null);
});

test('planSessionsToCreate uses the plain title when the course has no classes', () => {
  const planned = planSessionsToCreate({
    planWeeks: [{ id: 'w1', week: 5, date: '2026-10-01', title: '', topic: 'Topic' }],
    existingSessions: [],
    sectionId: null,
    className: '',
  });
  assert.equal(planned[0].title, 'Pertemuan 5');
});

test('attendanceExportCode maps statuses to the paper-sheet codes', () => {
  assert.equal(attendanceExportCode({ status: 'present' }), 'v');
  assert.equal(attendanceExportCode({ status: 'late' }), 'telat');
  assert.equal(attendanceExportCode({ status: 'absent' }), 'alpa');
  assert.equal(attendanceExportCode({ status: 'excused', note: 'sakit' }), 'sakit');
  assert.equal(attendanceExportCode({ status: 'excused', note: 'Ada acara keluarga' }), 'izin');
  assert.equal(attendanceExportCode({ status: 'excused' }), 'izin');
  assert.equal(attendanceExportCode({ status: null }), null);
});

test('buildAttendanceExportRows lays out No, NIM, Name, dd/MM meetings, then totals', () => {
  const model = buildAttendanceExportRows({
    sheetName: 'Kelas A',
    columns: [{ date: '2026-09-03' }, { date: '2026-09-10' }],
    rows: [
      {
        nim: '2510001',
        name: '=HYPERLINK("x")',
        cells: [{ status: 'present' }, { status: 'excused', note: 'sakit' }],
        summary: { attended: 1, counted: 1, percent: 100 },
      },
      {
        nim: '-',
        name: 'Beta',
        cells: [{ status: null }, { status: 'late' }],
        summary: { attended: 1, counted: 1, percent: 75 },
      },
    ],
  });
  assert.equal(model.sheetName, 'Kelas A');
  assert.deepEqual(model.headers, ['No', 'NIM', 'Name', '03/09', '10/09', 'Attended', 'Counted', 'Percent']);
  assert.equal(model.colWidths.length, model.headers.length);
  assert.deepEqual(
    model.rows[0].map((c) => c.value),
    [1, '2510001', '=HYPERLINK("x")', 'v', 'sakit', 1, 1, 100]
  );
  assert.deepEqual(
    model.rows[1].map((c) => c.value),
    [2, '-', 'Beta', null, 'telat', 1, 1, 75]
  );
});

test('attendanceExportFilename follows the agreed pattern and falls back to all', () => {
  assert.equal(
    attendanceExportFilename({ courseCode: 'JR241', className: 'Kelas A', date: '2026-12-01', format: 'xlsx' }),
    'attendance-JR241-Kelas-A-2026-12-01.xlsx'
  );
  assert.equal(
    attendanceExportFilename({ courseCode: 'JR 242/x', className: null, date: '2026-12-01', format: 'csv' }),
    'attendance-JR-242-x-all-2026-12-01.csv'
  );
});

test('splitAttendancePaste keeps blank middle rows and clips to the target size', () => {
  assert.deepEqual(splitAttendancePaste('H\tV\r\n\r\nT\tA\n', 10, 10), [
    ['H', 'V'],
    [''],
    ['T', 'A'],
  ]);
  assert.deepEqual(splitAttendancePaste('H\tV\tA', 1, 2), [['H', 'V']]);
});

test('trimTrailingBlankLines removes only blank lines at the end of the text', () => {
  assert.equal(trimTrailingBlankLines('H\n\nA\n  \n'), 'H\n\nA');
  assert.equal(trimTrailingBlankLines('H\tA'), 'H\tA');
  assert.equal(trimTrailingBlankLines('\n'), '');
});
