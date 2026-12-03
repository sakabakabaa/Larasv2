import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCourseGradebook,
  formatGradebookCsv,
  makeVirtualColumnId,
  type CourseGradebookLedger,
} from '../../src/shared/gradebook.ts';
import {
  filterGradebookRows,
  ledgerHasSections,
  scopeGradebookLedger,
  sortGradebookRows,
  withStudentSections,
} from '../../src/shared/gradebookClassView.ts';
import { sanitizeLiveSessionForStudent } from '../repositories/liveSessionsRepo.ts';
import type { Assignment, Course, LiveClassSession, StudentProfile, Submission } from '../../src/types/lms.ts';

const course = { id: 'c1', code: 'GB101', title: 'Gradebook', semester: 'Test', sections: [] } as unknown as Course;

const assignment = {
  id: 'a1',
  courseId: 'c1',
  title: 'Essay',
  category: 'Assignments',
  points: 100,
  dueDate: '2030-01-01',
  dueTime: '23:59',
  published: true,
  rubric: [],
} as unknown as Assignment;

function student(id: string, name: string, nim: string, sectionId: string | null, sectionName: string | null): StudentProfile {
  return {
    id, name, nim, email: `${id}@x.test`, major: 'M', year: '1', initials: id.slice(0, 2),
    language: 'en', practiceSessionsCount: 0, feedbackUptakeRate: 0, sectionId, sectionName,
  } as StudentProfile;
}

function graded(studentId: string, score: number, released: boolean): Submission {
  return {
    id: `s-${studentId}`, assignmentId: 'a1', courseId: 'c1', studentId, status: 'graded',
    score, released, revisions: [], annotations: [],
  } as unknown as Submission;
}

const students = [
  student('s1', 'Citra', '2024003', 'secA', 'A'),
  student('s2', 'Budi', '2024010', 'secA', 'A'),
  student('s3', 'Ayu', '2024002', 'secB', 'B'),
  student('s4', 'Dewi', '2024001', null, null),
];

function ledger(): CourseGradebookLedger {
  return buildCourseGradebook({
    course,
    students,
    assignments: [assignment],
    submissions: [graded('s1', 90, true), graded('s2', 60, false), graded('s3', 80, false)],
    liveSessions: [],
    attendance: [],
    // One unpublished manual column: s1 and s2 (class A) and s3 (class B) have scores in it.
    persistedColumns: [
      {
        id: 'col-m', courseId: 'c1', sourceType: 'manual', sourceId: null, title: 'Quiz',
        componentCode: null, maxPoints: 100, sortOrder: 1, published: false, locked: false, includeInTotal: true,
      },
    ],
    persistedEntries: [
      { id: 'e1', courseId: 'c1', columnId: 'col-m', studentId: 's1', score: 90, status: 'normal' },
      { id: 'e2', courseId: 'c1', columnId: 'col-m', studentId: 's2', score: 60, status: 'normal' },
      { id: 'e3', courseId: 'c1', columnId: 'col-m', studentId: 's3', score: 80, status: 'normal' },
    ],
    viewerRole: 'dosen',
  });
}

const names = (rows: { student: { name: string } }[]) => rows.map((r) => r.student.name);

test('ledgerHasSections is true only when a student has a class', () => {
  assert.equal(ledgerHasSections(ledger()), true);
  const none = buildCourseGradebook({
    course, students: students.map((s) => ({ ...s, sectionId: null, sectionName: null })),
    assignments: [assignment], submissions: [], liveSessions: [], attendance: [],
    persistedColumns: [], persistedEntries: [], viewerRole: 'dosen',
  });
  assert.equal(ledgerHasSections(none), false);
});

test('filterGradebookRows keeps all, unassigned or one class', () => {
  const l = ledger();
  assert.equal(filterGradebookRows(l.rows, 'all').length, 4);
  assert.deepEqual(names(filterGradebookRows(l.rows, 'secA')).sort(), ['Budi', 'Citra']);
  assert.deepEqual(names(filterGradebookRows(l.rows, 'secB')), ['Ayu']);
  assert.deepEqual(names(filterGradebookRows(l.rows, 'unassigned')), ['Dewi']);
});

test('sortGradebookRows sorts by name, NIM and final score with ungraded last', () => {
  const rows = ledger().rows;
  assert.deepEqual(names(sortGradebookRows(rows, 'name-asc')), ['Ayu', 'Budi', 'Citra', 'Dewi']);
  assert.deepEqual(names(sortGradebookRows(rows, 'name-desc')), ['Dewi', 'Citra', 'Budi', 'Ayu']);
  assert.deepEqual(names(sortGradebookRows(rows, 'nim-asc')), ['Dewi', 'Ayu', 'Citra', 'Budi']);
  assert.deepEqual(names(sortGradebookRows(rows, 'score-desc')), ['Citra', 'Ayu', 'Budi', 'Dewi']);
  assert.deepEqual(names(sortGradebookRows(rows, 'score-asc')), ['Budi', 'Ayu', 'Citra', 'Dewi']);
});

test('scopeGradebookLedger recomputes the average, count and unreleased total for the class', () => {
  const l = ledger();
  assert.equal(scopeGradebookLedger(l, 'all'), l);
  const a = scopeGradebookLedger(l, 'secA');
  assert.equal(a.rows.length, 2);
  assert.equal(a.classAveragePct, 75);
  assert.equal(l.totalUnreleasedCount, 3);
  assert.equal(a.totalUnreleasedCount, 2);
  const b = scopeGradebookLedger(l, 'secB');
  assert.equal(b.classAveragePct, 80);
  assert.equal(b.totalUnreleasedCount, 1);
  const none = scopeGradebookLedger(l, 'unassigned');
  assert.equal(none.classAveragePct, null);
  assert.equal(none.totalUnreleasedCount, 0);
});

test('withStudentSections copies classes onto rows and leaves the rest alone', () => {
  const bare = buildCourseGradebook({
    course, students: students.map((s) => ({ ...s, sectionId: undefined, sectionName: undefined })),
    assignments: [assignment], submissions: [], liveSessions: [], attendance: [],
    persistedColumns: [], persistedEntries: [], viewerRole: 'dosen',
  });
  assert.equal(ledgerHasSections(bare), false);
  const same = withStudentSections(bare, new Map());
  assert.equal(same, bare);
  const enriched = withStudentSections(bare, new Map([['s1', { sectionId: 'secA', sectionName: 'A' }]]));
  assert.equal(enriched.rows.find((r) => r.student.id === 's1')?.student.sectionName, 'A');
  assert.equal(enriched.rows.find((r) => r.student.id === 's2')?.student.sectionId, undefined);
});

test('CSV for All adds a Class column; a single class exports only its students without it', () => {
  const l = ledger();
  const all = formatGradebookCsv(l, { scope: 'summary', includeBom: false }).split('\r\n');
  assert.equal(all[0].split(',')[2], 'Class');
  assert.equal(all.length, 5);
  assert.ok(all.some((line) => line.startsWith('2024003,Citra,A,')));
  assert.ok(all.some((line) => line.startsWith('2024001,Dewi,,')), 'unassigned has an empty class');

  const onlyB = formatGradebookCsv(l, { scope: 'summary', includeBom: false, section: 'secB' }).split('\r\n');
  assert.equal(onlyB.length, 2);
  assert.ok(!onlyB[0].includes('Class'));
  assert.ok(onlyB[1].startsWith('2024002,Ayu,'));

  const unassigned = formatGradebookCsv(l, { scope: 'summary', includeBom: false, section: 'unassigned' }).split('\r\n');
  assert.equal(unassigned.length, 2);
  assert.ok(unassigned[1].startsWith('2024001,Dewi,'));
});

test('CSV keeps the BOM and protects the Class column from formula injection', () => {
  const tricky = buildCourseGradebook({
    course,
    students: [student('s1', 'Citra', '2024003', 'secA', '=SUM(A1)'), student('s2', 'Ayu', '2024002', 'secB', 'B,1')],
    assignments: [assignment], submissions: [], liveSessions: [], attendance: [],
    persistedColumns: [], persistedEntries: [], viewerRole: 'dosen',
  });
  const csv = formatGradebookCsv(tricky, { scope: 'summary' });
  assert.ok(csv.startsWith('\uFEFFNIM,Nama Mahasiswa,Class,'));
  assert.ok(csv.includes("2024003,Citra,'=SUM(A1),"));
  assert.ok(csv.includes('2024002,Ayu,"B,1",'));
});

test('a course without classes keeps the original CSV columns', () => {
  const plain = buildCourseGradebook({
    course, students: students.map((s) => ({ ...s, sectionId: null, sectionName: null })),
    assignments: [assignment], submissions: [], liveSessions: [], attendance: [],
    persistedColumns: [], persistedEntries: [], viewerRole: 'dosen',
  });
  const header = formatGradebookCsv(plain, { scope: 'summary', includeBom: false }).split('\r\n')[0];
  assert.ok(header.startsWith('NIM,Nama Mahasiswa,Nilai Akhir'));
});

test('scopeGradebookLedger hides other-class explicit and auto-detected live_session columns for a selected class', () => {
  const makeSession = (
    id: string,
    title: string,
    extra: Partial<LiveClassSession> = {}
  ): LiveClassSession => ({
    id,
    courseId: 'c1',
    title,
    scheduledDate: '2026-03-10',
    startTime: '09:00',
    joinWindowLabel: '09:00-09:15',
    joinWindowOpen: false,
    status: 'completed',
    resultsReleasedAt: '2026-03-10T11:00:00Z',
    sectionId: null,
    elements: [],
    versions: [],
    attempts: {},
    ...extra,
  });

  const liveVerstehen = makeSession('live-v', 'Verstehen', {
    sectionId: null,
    scheduledDate: '2026-03-09',
    attempts: {
      s1: { studentId: 's1', checkedInAt: '2026-03-09T09:00:00Z', lastSavedAt: '2026-03-09T09:20:00Z', answers: {}, score: 95 },
    },
  });
  const liveSchreiben = makeSession('live-s', 'Schreiben', {
    sectionId: null,
    scheduledDate: '2026-03-10',
    attempts: {
      s3: { studentId: 's3', checkedInAt: '2026-03-10T09:00:00Z', lastSavedAt: '2026-03-10T09:20:00Z', answers: {}, score: 88 },
    },
  });
  const liveExplicitB = makeSession('live-b', 'Sprechen B', {
    sectionId: 'secB',
    resultsReleasedAt: null, // unpublished to also verify totalUnreleasedCount stays consistent
    scheduledDate: '2026-03-11',
    attempts: {
      s3: { studentId: 's3', checkedInAt: '2026-03-11T09:00:00Z', lastSavedAt: '2026-03-11T09:20:00Z', answers: {}, score: 77 },
    },
  });

  const full = buildCourseGradebook({
    course: { ...course, emptyCellMode: 'zero' } as Course,
    students,
    assignments: [assignment],
    submissions: [graded('s1', 90, true), graded('s3', 80, true)],
    liveSessions: [liveVerstehen, liveSchreiben, liveExplicitB],
    attendance: [],
    persistedColumns: [],
    persistedEntries: [],
    viewerRole: 'dosen',
  });

  const colV = makeVirtualColumnId('live_session', 'live-v');
  const colS = makeVirtualColumnId('live_session', 'live-s');
  const colB = makeVirtualColumnId('live_session', 'live-b');

  // 'all' keeps all columns unchanged
  const allScoped = scopeGradebookLedger(full, 'all');
  assert.equal(allScoped, full);
  assert.ok(allScoped.columns.some((c) => c.id === colV));
  assert.ok(allScoped.columns.some((c) => c.id === colS));
  assert.ok(allScoped.columns.some((c) => c.id === colB));

  // Scoping to Kelas A hides Schreiben (auto-detected Kelas B) and Sprechen B (explicit secB), keeps Verstehen & Essay
  const scopedA = scopeGradebookLedger(full, 'secA');
  const colIdsA = scopedA.columns.map((c) => c.id);
  assert.ok(colIdsA.includes(colV), 'Kelas A keeps Verstehen');
  assert.ok(!colIdsA.includes(colS), 'Kelas A hides auto-detected Kelas B Schreiben');
  assert.ok(!colIdsA.includes(colB), 'Kelas A hides explicit secB Sprechen B');
  assert.equal(
    scopedA.groups.flatMap((g) => g.columns.map((c) => c.id)).includes(colS),
    false,
    'groups stay consistent with filtered columns'
  );
  assert.equal(scopedA.totalUnreleasedCount, 0);

  // Scoping to Kelas B hides Verstehen (auto-detected Kelas A), keeps Schreiben & Sprechen B
  const scopedB = scopeGradebookLedger(full, 'secB');
  const colIdsB = scopedB.columns.map((c) => c.id);
  assert.ok(!colIdsB.includes(colV), 'Kelas B hides auto-detected Kelas A Verstehen');
  assert.ok(colIdsB.includes(colS), 'Kelas B keeps Schreiben');
  assert.ok(colIdsB.includes(colB), 'Kelas B keeps explicit secB Sprechen B');
  assert.equal(scopedB.totalUnreleasedCount, 1);
});

test('sanitizeLiveSessionForStudent preserves activeSectionIds while stripping sectionId and unreleased scores', () => {
  const session: LiveClassSession = {
    id: 'live-1',
    courseId: 'c1',
    title: 'Schreiben',
    scheduledDate: '2026-03-10',
    startTime: '09:00',
    joinWindowLabel: '09:00-09:15',
    joinWindowOpen: false,
    status: 'completed',
    resultsReleasedAt: null,
    sectionId: 'secB',
    activeSectionIds: ['secB'],
    elements: [],
    versions: [{ id: 'v1', savedAt: '2026-03-10T08:00:00Z', label: 'v1', elements: [] }],
    attempts: {
      s1: {
        studentId: 's1',
        checkedInAt: '2026-03-10T09:00:00Z',
        submittedAt: '2026-03-10T09:20:00Z',
        lastSavedAt: '2026-03-10T09:20:00Z',
        answers: {},
        score: 88,
        feedback: 'Secret draft',
      },
    },
  };

  const sanitized = sanitizeLiveSessionForStudent(session);
  assert.deepEqual(sanitized.activeSectionIds, ['secB']);
  assert.equal('sectionId' in sanitized, false);
  assert.deepEqual(sanitized.versions, []);
  assert.equal(sanitized.attempts.s1.score, undefined);
  assert.equal(sanitized.attempts.s1.feedback, undefined);
});

test('lecturer live gradebook cells expose check-in and attendance participation without a score', () => {
  const date = '2026-03-10';
  const checkedInAt = `${date}T09:00:00Z`;
  const liveSession: LiveClassSession = {
    id: 'live-1', courseId: course.id, title: 'Live', scheduledDate: date,
    startTime: '09:00', joinWindowLabel: '', joinWindowOpen: false, status: 'completed',
    elements: [], versions: [],
    attempts: { s4: { studentId: 's4', checkedInAt, lastSavedAt: checkedInAt, answers: {} } },
  };
  const gradebook = buildCourseGradebook({
    course, students, liveSessions: [liveSession],
    assignments: [], submissions: [], persistedColumns: [], persistedEntries: [],
    attendance: [{ id: 'live-1', courseId: course.id, title: liveSession.title, date, records: { s2: 'late' } }],
    viewerRole: 'dosen',
  });
  const colId = makeVirtualColumnId('live_session', liveSession.id);
  const cellFor = (studentId: string) => gradebook.rows.find((row) => row.student.id === studentId)?.cellsByColumnId[colId];
  assert.equal(cellFor('s4')?.participated, true);
  assert.equal(cellFor('s4')?.score, null);
  assert.equal(cellFor('s4')?.needsGrading, false);
  assert.equal(cellFor('s2')?.participated, true);
  assert.equal(cellFor('s1')?.participated, undefined);
});
