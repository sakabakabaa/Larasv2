import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countStudentsAffectedByEmptyMode,
  isEmptyCountedCell,
} from '../penilaianWorkspace.ts';
import type { FinalGradeOverrideRecord } from '../penilaianWorkspace.ts';
import type { ResolvedGradebookCell, ResolvedStudentRow } from '../gradebook.ts';

function makeCell(extra: Partial<ResolvedGradebookCell> = {}): ResolvedGradebookCell {
  return {
    columnId: 'col-a',
    studentId: 'stu-1',
    score: null,
    sourceScore: null,
    maxPoints: 100,
    status: 'graded',
    isOverridden: false,
    needsGrading: false,
    published: true,
    ...extra,
  } as ResolvedGradebookCell;
}

test('isEmptyCountedCell: empty, counted, graded-by-rule cell is true', () => {
  assert.equal(isEmptyCountedCell(makeCell(), 'col-a', ['col-a']), true);
});

test('isEmptyCountedCell: false when the cell is missing', () => {
  assert.equal(isEmptyCountedCell(undefined, 'col-a', ['col-a']), false);
  assert.equal(isEmptyCountedCell(null, 'col-a', ['col-a']), false);
});

test('isEmptyCountedCell: false when the cell has a score', () => {
  assert.equal(isEmptyCountedCell(makeCell({ score: 0 }), 'col-a', ['col-a']), false);
  assert.equal(isEmptyCountedCell(makeCell({ score: 55 }), 'col-a', ['col-a']), false);
});

test('isEmptyCountedCell: false when excused or waiting for grading', () => {
  assert.equal(isEmptyCountedCell(makeCell({ status: 'excused' }), 'col-a', ['col-a']), false);
  assert.equal(isEmptyCountedCell(makeCell({ needsGrading: true }), 'col-a', ['col-a']), false);
});

test('isEmptyCountedCell: false when the column is not a zero-fill column', () => {
  assert.equal(isEmptyCountedCell(makeCell(), 'col-a', []), false);
  assert.equal(isEmptyCountedCell(makeCell(), 'col-a', ['col-b']), false);
});

type RowPick = Pick<ResolvedStudentRow, 'student' | 'finalPercentageSkip' | 'finalPercentageZero'>;

function makeRow(id: string, skip: number | null, zero: number | null): RowPick {
  return {
    student: { id, name: `Mahasiswa ${id}` } as ResolvedStudentRow['student'],
    finalPercentageSkip: skip,
    finalPercentageZero: zero,
  };
}

function override(studentId: string): FinalGradeOverrideRecord {
  return { courseId: 'c1', studentId, score: 70, note: 'Catatan', updatedAt: '2026-12-01T00:00:00Z' };
}

test('countStudentsAffectedByEmptyMode: counts rows whose skip and zero finals differ', () => {
  const rows = [
    makeRow('a', 74.2, 61),
    makeRow('b', 80, 80),
    makeRow('c', 50, 40),
  ] as ResolvedStudentRow[];
  assert.equal(countStudentsAffectedByEmptyMode(rows, new Map()), 2);
});

test('countStudentsAffectedByEmptyMode: null equals null, null vs number differs', () => {
  const rows = [
    makeRow('a', null, null),
    makeRow('b', null, 0),
    makeRow('c', 0, null),
  ] as ResolvedStudentRow[];
  assert.equal(countStudentsAffectedByEmptyMode(rows, new Map()), 2);
});

test('countStudentsAffectedByEmptyMode: students with a lecturer override are not counted', () => {
  const rows = [makeRow('a', 74.2, 61), makeRow('b', 50, 40)] as ResolvedStudentRow[];
  const overrides = new Map([['a', override('a')]]);
  assert.equal(countStudentsAffectedByEmptyMode(rows, overrides), 1);
});

test('countStudentsAffectedByEmptyMode: empty input returns 0', () => {
  assert.equal(countStudentsAffectedByEmptyMode([], new Map()), 0);
});
