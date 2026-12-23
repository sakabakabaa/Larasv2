import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isEmptyCountedCell,
} from '../penilaianWorkspace.ts';
import type { ResolvedGradebookCell } from '../gradebook.ts';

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
