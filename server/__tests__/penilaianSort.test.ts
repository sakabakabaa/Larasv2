import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareNim,
  filterBySection,
  sortParticipants,
  type SortableParticipant,
} from '../../src/shared/penilaianSort.ts';

type Row = SortableParticipant & { tag?: string; sectionId?: string | null };

const names = (rows: readonly { name: string }[]) => rows.map((row) => row.name);

test('name A-Z is case-insensitive and accent-aware', () => {
  const rows: Row[] = [{ name: 'Zahra' }, { name: 'bima' }, { name: 'Ana' }, { name: 'Édgar' }, { name: 'fajar' }];
  assert.deepEqual(names(sortParticipants(rows, 'name-asc')), ['Ana', 'bima', 'Édgar', 'fajar', 'Zahra']);
});

test('name Z-A reverses the name order', () => {
  const rows: Row[] = [{ name: 'Zahra' }, { name: 'bima' }, { name: 'Ana' }, { name: 'Édgar' }, { name: 'fajar' }];
  assert.deepEqual(names(sortParticipants(rows, 'name-desc')), ['Zahra', 'fajar', 'Édgar', 'bima', 'Ana']);
});

test('name ties use NIM as tie-breaker', () => {
  const rows: Row[] = [
    { name: 'Dina', nim: '2024010' },
    { name: 'dina', nim: '2024002' },
  ];
  assert.deepEqual(
    sortParticipants(rows, 'name-asc').map((row) => row.nim),
    ['2024002', '2024010'],
  );
});

test('compareNim sorts naturally and treats missing values as last', () => {
  assert.ok(compareNim('2024002', '2024010') < 0);
  assert.ok(compareNim('2024010', '2024002') > 0);
  assert.equal(compareNim('2024010', '2024010'), 0);
  assert.ok(compareNim(null, '1') > 0);
  assert.ok(compareNim('', '1') > 0);
  assert.ok(compareNim('1', undefined) < 0);
  assert.equal(compareNim(null, undefined), 0);
});

test('NIM ascending is natural numeric order', () => {
  const rows: Row[] = [
    { name: 'C', nim: '2024100' },
    { name: 'A', nim: '2024010' },
    { name: 'B', nim: '2024002' },
  ];
  assert.deepEqual(
    sortParticipants(rows, 'nim-asc').map((row) => row.nim),
    ['2024002', '2024010', '2024100'],
  );
});

test('NIM descending is natural numeric order reversed', () => {
  const rows: Row[] = [
    { name: 'B', nim: '2024002' },
    { name: 'C', nim: '2024100' },
    { name: 'A', nim: '2024010' },
  ];
  assert.deepEqual(
    sortParticipants(rows, 'nim-desc').map((row) => row.nim),
    ['2024100', '2024010', '2024002'],
  );
});

test('missing NIM is last in both NIM directions', () => {
  const rows: Row[] = [
    { name: 'A', nim: null },
    { name: 'B', nim: '2' },
    { name: 'C', nim: undefined },
    { name: 'D', nim: '' },
    { name: 'E', nim: '1' },
  ];
  assert.deepEqual(names(sortParticipants(rows, 'nim-asc')), ['E', 'B', 'A', 'C', 'D']);
  assert.deepEqual(names(sortParticipants(rows, 'nim-desc')), ['B', 'E', 'A', 'C', 'D']);
});

test('score-desc is high to low, ungraded last, ties by name', () => {
  const rows: Row[] = [
    { name: 'Bima', score: null },
    { name: 'Ana', score: 80 },
    { name: 'Citra', score: 95 },
    { name: 'Dina', score: Number.NaN },
    { name: 'Eka', score: 80 },
    { name: 'Fajar', score: undefined },
  ];
  assert.deepEqual(names(sortParticipants(rows, 'score-desc')), [
    'Citra',
    'Ana',
    'Eka',
    'Bima',
    'Dina',
    'Fajar',
  ]);
});

test('score-asc is low to high, ungraded still last, ties by name', () => {
  const rows: Row[] = [
    { name: 'Bima', score: null },
    { name: 'Ana', score: 80 },
    { name: 'Citra', score: 95 },
    { name: 'Dina', score: Number.NaN },
    { name: 'Eka', score: 80 },
    { name: 'Fajar', score: undefined },
  ];
  assert.deepEqual(names(sortParticipants(rows, 'score-asc')), [
    'Ana',
    'Eka',
    'Citra',
    'Bima',
    'Dina',
    'Fajar',
  ]);
});

test('newest sorts by parsed time from strings, Dates and numbers', () => {
  const rows: Row[] = [
    { name: 'Ana', submittedAt: '2026-11-20T10:00:00Z' },
    { name: 'Bima', submittedAt: new Date('2026-11-28T08:00:00Z') },
    { name: 'Citra', submittedAt: 'not a date' },
    { name: 'Dina', submittedAt: null },
    { name: 'Eka', submittedAt: '2026-11-28T08:00:00Z' },
    { name: 'Fajar' },
    { name: 'Gilang', submittedAt: Date.parse('2026-11-25T00:00:00Z') },
  ];
  assert.deepEqual(names(sortParticipants(rows, 'newest')), [
    'Bima',
    'Eka',
    'Gilang',
    'Ana',
    'Citra',
    'Dina',
    'Fajar',
  ]);
});

test('sortParticipants does not mutate its input and returns a new array', () => {
  const rows: Row[] = [{ name: 'Zahra', score: 1 }, { name: 'Ana', score: 2 }];
  const snapshot = structuredClone(rows);
  const result = sortParticipants(rows, 'name-asc');
  assert.notEqual(result, rows);
  assert.deepEqual(rows, snapshot);
  assert.deepEqual(names(rows), ['Zahra', 'Ana']);
});

test('sort is stable for fully equal keys', () => {
  const rows: Row[] = [
    { name: 'Ana', score: 70, nim: '1', tag: 'first' },
    { name: 'ana', score: 70, nim: '1', tag: 'second' },
    { name: 'Ana', score: 70, nim: '1', tag: 'third' },
  ];
  for (const key of ['name-asc', 'score-desc', 'nim-asc'] as const) {
    assert.deepEqual(
      sortParticipants(rows, key).map((row) => row.tag),
      ['first', 'second', 'third'],
      key,
    );
  }
});

test('filterBySection handles all, unassigned and a specific section id', () => {
  const rows: Row[] = [
    { name: 'A', sectionId: 'S1' },
    { name: 'B', sectionId: null },
    { name: 'C', sectionId: undefined },
    { name: 'D', sectionId: '' },
    { name: 'E', sectionId: 'S2' },
  ];

  const all = filterBySection(rows, 'all');
  assert.deepEqual(names(all), ['A', 'B', 'C', 'D', 'E']);
  assert.notEqual(all, rows);

  assert.deepEqual(names(filterBySection(rows, 'unassigned')), ['B', 'C', 'D']);
  assert.deepEqual(names(filterBySection(rows, 'S1')), ['A']);
  assert.deepEqual(names(filterBySection(rows, 'S2')), ['E']);
  assert.deepEqual(names(filterBySection(rows, 'S3')), []);
});
