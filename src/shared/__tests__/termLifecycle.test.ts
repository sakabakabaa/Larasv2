import test from 'node:test';
import assert from 'node:assert/strict';
import type { AcademicTerm } from '../../types/lms.ts';
import {
  isCurriculumSemesterParityMismatch,
  isValidCurriculumSemester,
  resolveCurrentTerm,
  validateAcademicYearFormat,
} from '../academicSchedule.ts';
import { formatCourseTerm } from '../courseOverview.ts';
import { filterAndSortCourses } from '../adminCourses.ts';
import type { AdminCourseRowDTO } from '../../data/api/types.ts';

const termGanjil: AcademicTerm = {
  id: 'term-ganjil-26',
  name: 'Ganjil 2026/2027',
  academicYear: '2026/2027',
  semester: 'ganjil',
  startDate: '2026-09-01',
  endDate: '2026-12-20',
  teachingWeeks: 16,
  isCurrent: false,
};

const termGenap: AcademicTerm = {
  id: 'term-genap-26',
  name: 'Genap 2026/2027',
  academicYear: '2026/2027',
  semester: 'genap',
  startDate: '2027-02-01',
  endDate: '2027-05-30',
  teachingWeeks: 16,
  isCurrent: false,
};

test('validateAcademicYearFormat enforces strict consecutive YYYY/YYYY format', () => {
  assert.deepEqual(validateAcademicYearFormat('2026/2027'), { ok: true, value: '2026/2027' });
  assert.deepEqual(validateAcademicYearFormat(' 2025/2026 '), { ok: true, value: '2025/2026' });
  assert.equal(validateAcademicYearFormat('2026-2027').ok, false);
  assert.equal(validateAcademicYearFormat('2026/2028').ok, false);
  assert.equal(validateAcademicYearFormat('2026').ok, false);
  assert.equal(validateAcademicYearFormat('').ok, false);
});

test('resolveCurrentTerm prefers isCurrent, then date range, then upcoming, then most recent past', () => {
  const pinnedGenap = { ...termGenap, isCurrent: true };
  assert.equal(
    resolveCurrentTerm([termGanjil, pinnedGenap], '2026-10-15')?.id,
    'term-genap-26'
  );

  // Date range match when none is pinned
  assert.equal(
    resolveCurrentTerm([termGanjil, termGenap], '2026-10-15')?.id,
    'term-ganjil-26'
  );

  // Gap between semesters -> nearest upcoming term
  assert.equal(
    resolveCurrentTerm([termGanjil, termGenap], '2027-01-10')?.id,
    'term-genap-26'
  );

  // After all terms -> most recent past term
  assert.equal(
    resolveCurrentTerm([termGanjil, termGenap], '2027-08-01')?.id,
    'term-genap-26'
  );

  assert.equal(resolveCurrentTerm([], '2026-10-15'), null);
});

test('curriculumSemester validation and Ganjil/Genap parity mismatch detection', () => {
  assert.equal(isValidCurriculumSemester(1), true);
  assert.equal(isValidCurriculumSemester(8), true);
  assert.equal(isValidCurriculumSemester(0), false);
  assert.equal(isValidCurriculumSemester(9), false);
  assert.equal(isValidCurriculumSemester(1.5), false);
  assert.equal(isValidCurriculumSemester(null), false);

  assert.equal(isCurriculumSemesterParityMismatch(1, 'ganjil'), false);
  assert.equal(isCurriculumSemesterParityMismatch(2, 'ganjil'), true);
  assert.equal(isCurriculumSemesterParityMismatch(2, 'genap'), false);
  assert.equal(isCurriculumSemesterParityMismatch(3, 'genap'), true);
  assert.equal(isCurriculumSemesterParityMismatch(null, 'ganjil'), false);
});

test('formatCourseTerm resolves linked AcademicTerm ahead of stale semester string', () => {
  const map = new Map<string, AcademicTerm>([
    [termGanjil.id, termGanjil],
    [termGenap.id, termGenap],
  ]);
  assert.equal(
    formatCourseTerm({ termId: termGenap.id, semester: 'Fall 2025' }, map),
    'Genap 2026/2027'
  );
  assert.equal(
    formatCourseTerm({ termId: null, semester: 'Fall 2026' }, [termGanjil]),
    'Ganjil 2026/2027'
  );
});

test('filterAndSortCourses filters by specific termId and unlinked', () => {
  const base: Omit<AdminCourseRowDTO, 'id' | 'code' | 'termId'> = {
    title: 'Test',
    semester: 'Ganjil 2026/2027',
    curriculumSemester: 1,
    lecturer: { id: 'l1', name: 'Dr. A', email: 'a@test.edu' },
    studentCount: 10,
    sections: [],
    unassignedStudentCount: 0,
    enrollment: { mode: 'closed', closesAt: null, codeSet: false },
    assignmentCount: 1,
    toGradeCount: 0,
    lastActivityAt: '2026-11-30T10:00:00Z',
    createdAt: '2026-08-01T00:00:00Z',
    archivedAt: null,
  };
  const rows: AdminCourseRowDTO[] = [
    { ...base, id: '1', code: 'C1', termId: 'term-ganjil-26' },
    { ...base, id: '2', code: 'C2', termId: 'term-genap-26' },
    { ...base, id: '3', code: 'C3', termId: null },
  ];

  assert.deepEqual(
    filterAndSortCourses(rows, { query: '', filter: 'active', sort: 'code', termId: 'term-ganjil-26' }).map((r) => r.code),
    ['C1']
  );
  assert.deepEqual(
    filterAndSortCourses(rows, { query: '', filter: 'active', sort: 'code', termId: 'unlinked' }).map((r) => r.code),
    ['C3']
  );
  assert.deepEqual(
    filterAndSortCourses(rows, { query: '', filter: 'active', sort: 'code', termId: 'all' }).map((r) => r.code),
    ['C1', 'C2', 'C3']
  );
});
