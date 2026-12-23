import test from 'node:test';
import assert from 'node:assert/strict';
import type { GradebookColumn, GradebookEntry } from '../../types/lms.ts';
import {
  rollbackGradebookColumnDelete,
  rollbackGradebookColumnUpdate,
  rollbackGradebookEntriesDelete,
  rollbackGradebookEntryUpsert,
} from '../gradebookRollback.ts';

function makeCol(id: string, title: string, weight = 10, published = false): GradebookColumn {
  return {
    id,
    courseId: 'c1',
    sourceType: 'manual',
    sourceId: null,
    kind: 'assignment',
    title,
    componentCode: null,
    maxPoints: 100,
    weight,
    bonusMax: 0,
    attendanceCredit: 0,
    sortOrder: 0,
    published,
    locked: false,
    includeInTotal: true,
    dueDate: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeEntry(
  id: string,
  columnId: string,
  studentId: string,
  score: number | null,
  updatedAt = '2026-01-01T00:00:00.000Z'
): GradebookEntry {
  return {
    id,
    columnId,
    courseId: 'c1',
    studentId,
    score,
    status: score === null ? 'missing' : 'normal',
    note: null,
    updatedById: 'u1',
    updatedByName: 'Lec',
    updatedAt,
  };
}

test('rollbackGradebookColumnUpdate reverts only the failed column patched fields', () => {
  const prevColA = makeCol('col-a', 'Old A', 10, false);
  // Concurrent state: col-a also had its weight changed by another edit, col-b was edited, col-c was added.
  const current = [
    { ...prevColA, title: 'Failed A', weight: 25 },
    makeCol('col-b', 'Concurrent B', 30, true),
    makeCol('col-c', 'New C', 40, false),
  ];

  const rolled = rollbackGradebookColumnUpdate(current, 'col-a', prevColA, ['title']);
  assert.equal(rolled.length, 3);
  assert.equal(rolled[0].title, 'Old A');
  assert.equal(rolled[0].weight, 25);
  assert.equal(rolled[1].title, 'Concurrent B');
  assert.equal(rolled[2].id, 'col-c');
});

test('rollbackGradebookColumnUpdate ignores column deleted concurrently', () => {
  const prevColA = makeCol('col-a', 'Old A');
  const current = [makeCol('col-b', 'B')];
  const rolled = rollbackGradebookColumnUpdate(current, 'col-a', prevColA, ['title']);
  assert.deepEqual(rolled, current);
});

test('rollbackGradebookColumnDelete restores only the deleted column and its entries', () => {
  const deletedCol = makeCol('col-a', 'Col A');
  const currentCols = [makeCol('col-b', 'Col B Updated'), makeCol('col-c', 'Col C Added')];
  const restoredCols = rollbackGradebookColumnDelete(currentCols, deletedCol, 0);
  assert.deepEqual(
    restoredCols.map((c) => c.id),
    ['col-a', 'col-b', 'col-c']
  );
  assert.equal(restoredCols[1].title, 'Col B Updated');

  const deletedEntries = [makeEntry('e1', 'col-a', 's1', 80), makeEntry('e2', 'col-a', 's2', 90)];
  const currentEntries = [
    makeEntry('e3', 'col-b', 's1', 77),
    makeEntry('e4', 'col-c', 's1', 95),
  ];
  const restoredEntries = rollbackGradebookEntriesDelete(currentEntries, deletedEntries);
  assert.equal(restoredEntries.length, 4);
  assert.equal(restoredEntries.find((e) => e.id === 'e3')?.score, 77);
  assert.equal(restoredEntries.find((e) => e.id === 'e4')?.score, 95);
  assert.equal(restoredEntries.find((e) => e.id === 'e1')?.score, 80);
});

test('rollbackGradebookEntryUpsert reverts only the failed cell when it existed before', () => {
  const prevA1 = makeEntry('e-a1', 'col-a', 's1', 70, '2026-01-01T00:00:00.000Z');
  const current = [
    makeEntry('e-a1', 'col-a', 's1', 50, '2026-01-02T00:00:00.000Z'), // our failed optimistic update
    makeEntry('e-a2', 'col-a', 's2', 88, '2026-01-02T00:00:01.000Z'), // concurrent edit to another cell
    makeEntry('e-b1', 'col-b', 's1', 92, '2026-01-02T00:00:02.000Z'), // concurrent new cell
  ];

  const rolled = rollbackGradebookEntryUpsert(current, {
    columnId: 'col-a',
    studentId: 's1',
    previousEntry: prevA1,
    optimisticId: 'e-a1',
    optimisticUpdatedAt: '2026-01-02T00:00:00.000Z',
  });
  assert.equal(rolled.length, 3);
  assert.equal(rolled.find((e) => e.studentId === 's1' && e.columnId === 'col-a')?.score, 70);
  assert.equal(rolled.find((e) => e.studentId === 's2' && e.columnId === 'col-a')?.score, 88);
  assert.equal(rolled.find((e) => e.studentId === 's1' && e.columnId === 'col-b')?.score, 92);
});

test('rollbackGradebookEntryUpsert removes only the failed new cell and keeps newer concurrent edits', () => {
  const current = [
    makeEntry('gb-opt-col-a-s1-req1', 'col-a', 's1', 60, '2026-01-02T00:00:00.000Z'),
    makeEntry('e-a2', 'col-a', 's2', 85, '2026-01-02T00:00:01.000Z'),
  ];
  const rolledNew = rollbackGradebookEntryUpsert(current, {
    columnId: 'col-a',
    studentId: 's1',
    previousEntry: undefined,
    optimisticId: 'gb-opt-col-a-s1-req1',
    optimisticUpdatedAt: '2026-01-02T00:00:00.000Z',
  });
  assert.deepEqual(
    rolledNew.map((e) => e.id),
    ['e-a2']
  );

  // If a newer edit already replaced the same cell, rollback must NOT clobber it.
  const newerCurrent = [
    makeEntry('gb-opt-col-a-s1-req2', 'col-a', 's1', 99, '2026-01-02T00:00:05.000Z'),
  ];
  const untouched = rollbackGradebookEntryUpsert(newerCurrent, {
    columnId: 'col-a',
    studentId: 's1',
    previousEntry: undefined,
    optimisticId: 'gb-opt-col-a-s1-req1',
    optimisticUpdatedAt: '2026-01-02T00:00:00.000Z',
  });
  assert.deepEqual(untouched, newerCurrent);
});
