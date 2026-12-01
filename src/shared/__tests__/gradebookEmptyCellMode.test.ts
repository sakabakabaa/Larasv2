import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ATTENDANCE_SOURCE_ID,
  buildCourseGradebook,
  percentToIndonesianGrade,
  type CourseGradebookLedger,
  type ResolvedStudentRow,
} from '../gradebook.ts';
import { computeEffectiveFinalGrade, type FinalGradeOverrideRecord } from '../penilaianWorkspace.ts';
import type {
  Assignment,
  AssessmentComponent,
  Course,
  GradebookColumn,
  GradebookEntry,
  StudentProfile,
  Submission,
} from '../../types/lms.ts';

// Made-up data only. Two RPS components, each worth 50: TGS (tugas) and UTS.
const COMPONENTS = [
  { code: 'TGS', title: 'Tugas', weight: 50, kind: 'component' },
  { code: 'UTS', title: 'UTS', weight: 50, kind: 'component' },
] as unknown as AssessmentComponent[];

function makeCourse(extra: Partial<Course> = {}, withComponents = true): Course {
  return {
    id: 'c1',
    code: 'EC-1',
    title: 'Empty Cell Test',
    semester: 'Test',
    sections: [],
    assessmentComponents: withComponents ? COMPONENTS : [],
    ...extra,
  } as unknown as Course;
}

const studentProfiles: StudentProfile[] = [
  ['s1', 'Ani'],
  ['s2', 'Bima'],
  ['s3', 'Cakra'],
].map(([id, name]) => ({
  id,
  name,
  nim: `NIM-${id}`,
  email: `${id}@example.test`,
  major: 'Test',
  year: '1',
  initials: name.slice(0, 2).toUpperCase(),
  language: 'en',
  practiceSessionsCount: 0,
  feedbackUptakeRate: 0,
  sectionId: null,
  sectionName: null,
})) as unknown as StudentProfile[];

function manualCol(id: string, componentCode: string | null, extra: Partial<GradebookColumn> = {}): GradebookColumn {
  return {
    id,
    courseId: 'c1',
    sourceType: 'manual',
    sourceId: null,
    title: id,
    componentCode,
    maxPoints: 100,
    sortOrder: 10,
    published: true,
    locked: false,
    includeInTotal: true,
    ...extra,
  } as GradebookColumn;
}

function entry(columnId: string, studentId: string, score: number | null, status: GradebookEntry['status'] = 'normal'): GradebookEntry {
  return { id: `e-${columnId}-${studentId}`, courseId: 'c1', columnId, studentId, score, status };
}

const assignment = {
  id: 'a1',
  courseId: 'c1',
  title: 'Tugas Besar',
  category: 'Assignments',
  points: 100,
  dueDate: '2030-01-01',
  dueTime: '23:59',
  published: true,
  rubric: [],
} as unknown as Assignment;

function sub(studentId: string, status: 'graded' | 'submitted', score: number | undefined, released: boolean): Submission {
  return {
    id: `sub-${studentId}`,
    assignmentId: 'a1',
    courseId: 'c1',
    studentId,
    status,
    score,
    released,
    revisions: [],
    annotations: [],
  } as unknown as Submission;
}

interface Scenario {
  course?: Course;
  columns?: GradebookColumn[];
  entries?: GradebookEntry[];
  submissions?: Submission[];
  assignments?: Assignment[];
  viewerRole?: 'dosen' | 'mahasiswa';
  viewerStudentId?: string;
}

// Base class: TGS has tgs1 and tgs2, UTS has uts. Ani (s1) skipped tgs2; Bima (s2) has every cell.
function baseColumns(): GradebookColumn[] {
  return [manualCol('tgs1', 'TGS'), manualCol('tgs2', 'TGS'), manualCol('uts', 'UTS')];
}
function baseEntries(): GradebookEntry[] {
  return [
    entry('tgs1', 's1', 80),
    entry('uts', 's1', 60),
    entry('tgs1', 's2', 60),
    entry('tgs2', 's2', 40),
    entry('uts', 's2', 80),
  ];
}

function run(scenario: Scenario = {}): CourseGradebookLedger {
  return buildCourseGradebook({
    course: scenario.course ?? makeCourse(),
    students: studentProfiles,
    assignments: scenario.assignments ?? [],
    submissions: scenario.submissions ?? [],
    liveSessions: [],
    attendance: [],
    persistedColumns: scenario.columns ?? baseColumns(),
    persistedEntries: scenario.entries ?? baseEntries(),
    viewerRole: scenario.viewerRole ?? 'dosen',
    viewerStudentId: scenario.viewerStudentId,
  });
}

function rowOf(ledger: CourseGradebookLedger, studentId: string): ResolvedStudentRow {
  const row = ledger.rows.find((r) => r.student.id === studentId);
  assert.ok(row, `row for ${studentId}`);
  return row;
}

test('an empty graded-by-others cell lowers the zero version below the skip version', () => {
  // Ani: TGS 80 of 100 (tgs2 empty, but Bima scored tgs2), UTS 60. Skip: (80 + 60) / 2 = 70. Zero: TGS 80 of 200 = 40, (40 + 60) / 2 = 50.
  const ani = rowOf(run(), 's1');
  assert.equal(ani.finalPercentageSkip, 70);
  assert.equal(ani.finalPercentageZero, 50);
  assert.ok(ani.finalPercentageZero! < ani.finalPercentageSkip!);
  assert.equal(ani.letterGradeZero, percentToIndonesianGrade(50).letter);
  assert.equal(ani.mutuZero, percentToIndonesianGrade(50).mutu);
  assert.equal(ani.letterGradeSkip, percentToIndonesianGrade(70).letter);
  assert.equal(ani.mutuSkip, percentToIndonesianGrade(70).mutu);

  // A student with every cell filled has the same value in both versions.
  const bima = rowOf(run(), 's2');
  assert.equal(bima.finalPercentageSkip, 65);
  assert.equal(bima.finalPercentageZero, 65);
});

test('points fallback (no RPS weights) also zero-fills the empty cell', () => {
  const ledger = run({ course: makeCourse({}, false) });
  // Ani: earned 80 + 60 = 140 of 200 (skip) or 300 (zero, tgs2 counted as 0).
  const ani = rowOf(ledger, 's1');
  assert.equal(ani.finalPercentageSkip, 70);
  assert.equal(ani.finalPercentageZero, 46.7);
});

test('an excused cell is not zero-filled', () => {
  const entries = [...baseEntries(), entry('tgs2', 's1', null, 'excused')];
  const ani = rowOf(run({ entries }), 's1');
  // Skip: TGS 80 of 100 = 80, UTS 60 -> 70. Zero must match because tgs2 is excused.
  assert.equal(ani.finalPercentageSkip, 70);
  assert.equal(ani.finalPercentageZero, 70);
  assert.equal(ani.cellsByColumnId['tgs2'].status, 'excused');
  assert.equal(ani.cellsByColumnId['tgs2'].score, null);
});

test('a submitted but ungraded assignment (needsGrading) is not zero-filled', () => {
  // tgs2 is left out here so the only column under test is the assignment.
  const columns = [
    manualCol('tgs1', 'TGS'),
    manualCol('uts', 'UTS'),
    {
      id: 'c-asg',
      courseId: 'c1',
      sourceType: 'assignment',
      sourceId: 'a1',
      title: 'Tugas Besar',
      componentCode: 'TGS',
      maxPoints: 100,
      sortOrder: 20,
      published: true,
      locked: false,
      includeInTotal: true,
    } as GradebookColumn,
  ];
  const submissions = [
    sub('s1', 'submitted', undefined, true), // Ani: waiting for grading
    sub('s2', 'graded', 50, true), // Bima: graded, so someone has a score in the column
  ];
  const entries = baseEntries().filter((e) => e.columnId !== 'tgs2');
  const ledger = run({ columns, entries, submissions, assignments: [assignment] });
  const ani = rowOf(ledger, 's1');
  assert.equal(ani.cellsByColumnId['c-asg'].needsGrading, true);
  assert.equal(ani.cellsByColumnId['c-asg'].score, null);
  // Column is in the zero-fill set (Bima scored it), but Ani's cell is waiting for grading, so it stays out.
  assert.equal(ani.finalPercentageZero, ani.finalPercentageSkip);
  assert.equal(ani.finalPercentageSkip, 70);
  assert.equal(ani.finalPercentageZero, 70);
});

test('a column nobody has scored and that is unpublished is never zero-filled', () => {
  const withEmptyUas = run({
    columns: [...baseColumns(), manualCol('uas', 'UTS', { published: false })],
    entries: baseEntries(),
  });
  const without = run();
  // Adding an unpublished UTS column that no student has scored must not change anyone's zero version.
  for (const studentId of ['s1', 's2', 's3']) {
    assert.equal(rowOf(withEmptyUas, studentId).finalPercentageZero, rowOf(without, studentId).finalPercentageZero, studentId);
    assert.equal(rowOf(withEmptyUas, studentId).finalPercentageSkip, rowOf(without, studentId).finalPercentageSkip, studentId);
  }
});

test('an attendance column is never zero-filled', () => {
  const attendanceCol: GradebookColumn = {
    id: 'c-att',
    courseId: 'c1',
    sourceType: 'attendance',
    sourceId: ATTENDANCE_SOURCE_ID,
    title: 'Kehadiran',
    componentCode: 'UTS',
    maxPoints: 100,
    sortOrder: 30,
    published: true,
    locked: false,
    includeInTotal: true,
  } as GradebookColumn;
  // Bima has an attendance score, Ani does not. Ani's attendance must not turn into a 0.
  const entries = [...baseEntries(), entry('c-att', 's2', 90)];
  const withAtt = run({ columns: [...baseColumns(), attendanceCol], entries });
  const without = run({ entries: baseEntries() });
  assert.equal(rowOf(withAtt, 's1').cellsByColumnId['c-att'].score, null);
  assert.equal(rowOf(withAtt, 's1').finalPercentageZero, rowOf(without, 's1').finalPercentageZero);
  assert.equal(rowOf(withAtt, 's1').finalPercentageSkip, rowOf(without, 's1').finalPercentageSkip);
});

test('lecturer override wins over both versions in every mode', () => {
  const row = rowOf(run(), 's1');
  const override: FinalGradeOverrideRecord = {
    courseId: 'c1',
    studentId: 's1',
    score: 93,
    note: 'Remedial exam',
    updatedAt: new Date(0).toISOString(),
  };
  const expected = percentToIndonesianGrade(93);
  for (const which of [undefined, 'official', 'skip', 'zero'] as const) {
    const eff = computeEffectiveFinalGrade(row, override, which);
    assert.equal(eff.finalPercentage, 93, String(which));
    assert.equal(eff.letterGrade, expected.letter, String(which));
    assert.equal(eff.mutu, expected.mutu, String(which));
    assert.equal(eff.isOverridden, true, String(which));
    assert.equal(eff.overrideNote, 'Remedial exam', String(which));
  }
});

test('which selects the skip or zero version when there is no override', () => {
  const row = rowOf(run(), 's1');
  assert.equal(computeEffectiveFinalGrade(row, null, 'skip').finalPercentage, 70);
  assert.equal(computeEffectiveFinalGrade(row, null, 'zero').finalPercentage, 50);
  assert.equal(computeEffectiveFinalGrade(row, null, 'zero').letterGrade, percentToIndonesianGrade(50).letter);
  assert.equal(computeEffectiveFinalGrade(row, null, 'zero').isOverridden, false);
  // Default (official) follows the course mode, which is 'skip' here.
  assert.equal(computeEffectiveFinalGrade(row, null).finalPercentage, 70);
});

test('student view never zero-fills a hidden placeholder (graded but unreleased)', () => {
  // Bima's assignment grade is not released, so in student view his cell is a hidden placeholder.
  // Ani's grade for the same assignment is released, so the column is in the zero-fill set for the whole class.
  const columns = [
    ...baseColumns(),
    {
      id: 'c-asg',
      courseId: 'c1',
      sourceType: 'assignment',
      sourceId: 'a1',
      title: 'Tugas Besar',
      componentCode: 'TGS',
      maxPoints: 100,
      sortOrder: 20,
      published: true,
      locked: false,
      includeInTotal: true,
    } as GradebookColumn,
  ];
  const submissions = [sub('s1', 'graded', 70, true), sub('s2', 'graded', 50, false)];
  const ledger = run({
    columns,
    submissions,
    assignments: [assignment],
    viewerRole: 'mahasiswa',
    viewerStudentId: 's2',
  });
  assert.equal(ledger.rows.length, 1);
  const bima = ledger.rows[0];
  assert.equal(bima.cellsByColumnId['c-asg'].published, false);
  assert.equal(bima.cellsByColumnId['c-asg'].score, null);
  // Skip: TGS = tgs1 60 + tgs2 40 of 200 = 50 (hidden cell ignored), UTS 80 -> 65.
  assert.equal(bima.finalPercentageSkip, 65);
  // Zero: the hidden cell must not count as 0 (it would pull TGS to 50 of 300).
  assert.equal(bima.finalPercentageZero, 65);
});

test('course mode zero makes the official final equal the zero version', () => {
  const row = rowOf(run({ course: makeCourse({ emptyCellMode: 'zero' }) }), 's1');
  assert.equal(row.finalPercentage, 50);
  assert.equal(row.finalPercentage, row.finalPercentageZero);
  assert.equal(row.letterGrade, row.letterGradeZero);
  assert.equal(row.mutu, row.mutuZero);
  // The skip version stays available for comparison.
  assert.equal(row.finalPercentageSkip, 70);
});

test('default mode (undefined or skip) makes the official final equal the skip version', () => {
  for (const course of [makeCourse(), makeCourse({ emptyCellMode: 'skip' })]) {
    const row = rowOf(run({ course }), 's1');
    assert.equal(row.finalPercentage, 70);
    assert.equal(row.finalPercentage, row.finalPercentageSkip);
    assert.equal(row.letterGrade, row.letterGradeSkip);
    assert.equal(row.mutu, row.mutuSkip);
  }
});

test('regression: default mode keeps the existing row values and shape of the old resolver', () => {
  const ledger = run();
  const ani = rowOf(ledger, 's1');
  // Values the resolver returned before the zero version existed.
  assert.equal(ani.finalPercentage, 70);
  assert.equal(ani.letterGrade, percentToIndonesianGrade(70).letter);
  assert.equal(ani.mutu, percentToIndonesianGrade(70).mutu);
  assert.equal(ani.coveredWeightPct, 100);
  assert.equal(ani.configuredWeightPct, 100);
  assert.equal(ani.componentSubtotals.TGS.percentage, 80);
  assert.equal(ani.componentSubtotals.TGS.scoredCount, 1);
  assert.equal(ani.missingCount, 0);
  assert.equal(ani.hasHiddenGraded, false);

  // Explicit 'skip' and an absent setting produce the same rows.
  const explicitSkip = run({ course: makeCourse({ emptyCellMode: 'skip' }) });
  assert.deepEqual(explicitSkip.rows, ledger.rows);
});

test('a published column nobody has scored zero-fills in the lecturer view and the student view alike', () => {
  const columns = [...baseColumns(), manualCol('uas', 'UTS', { published: true })];
  const lecturer = run({ columns });
  const student = run({ columns, viewerRole: 'mahasiswa', viewerStudentId: 's1' });
  // Same student, same data: the official zero version must agree between the two views.
  assert.equal(rowOf(student, 's1').finalPercentageZero, rowOf(lecturer, 's1').finalPercentageZero);
  assert.ok((rowOf(lecturer, 's1').finalPercentageZero ?? 0) < (rowOf(lecturer, 's1').finalPercentageSkip ?? 0));
});

test('student view zero-fill does not need classmates data (single-student input)', () => {
  const full = run({ viewerRole: 'mahasiswa', viewerStudentId: 's1' });
  const single = buildCourseGradebook({
    course: makeCourse(),
    students: studentProfiles.filter((p) => p.id === 's1'),
    assignments: [],
    submissions: [],
    liveSessions: [],
    attendance: [],
    persistedColumns: baseColumns(),
    persistedEntries: baseEntries().filter((e) => e.studentId === 's1'),
    viewerRole: 'mahasiswa',
    viewerStudentId: 's1',
  });
  assert.equal(rowOf(single, 's1').finalPercentageZero, rowOf(full, 's1').finalPercentageZero);
});
