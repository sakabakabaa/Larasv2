import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRosterView,
  countRosterBySection,
  effectiveSectionSelection,
  matchesRosterSearch,
} from '../../src/shared/rosterView.ts';

const rows = [
  { name: 'Zahra', email: 'zahra@x.id', nim: '2024010', sectionId: 'a' },
  { name: 'bima', email: 'bima@x.id', nim: '2024002', sectionId: 'b' },
  { name: 'Ana', email: 'ana@x.id', nim: '2024005', sectionId: null },
  { name: 'Dina', email: 'dina@x.id', nim: '2024001', sectionId: 'a' },
];

const names = (list: readonly { name: string }[]) => list.map((r) => r.name);

test('search matches name, email and NIM case-insensitively', () => {
  assert.equal(matchesRosterSearch(rows[0], 'ZAH'), true);
  assert.equal(matchesRosterSearch(rows[0], 'x.id'), true);
  assert.equal(matchesRosterSearch(rows[0], '2024010'), true);
  assert.equal(matchesRosterSearch(rows[0], 'nope'), false);
  assert.equal(matchesRosterSearch(rows[0], '  '), true);
});

test('class filter, search and sort combine', () => {
  assert.deepEqual(
    names(buildRosterView(rows, { search: '', section: 'a', sort: 'name-asc' })),
    ['Dina', 'Zahra']
  );
  assert.deepEqual(
    names(buildRosterView(rows, { search: 'z', section: 'a', sort: 'name-asc' })),
    ['Zahra']
  );
  assert.deepEqual(
    names(buildRosterView(rows, { search: '', section: 'unassigned', sort: 'name-asc' })),
    ['Ana']
  );
  assert.deepEqual(
    names(buildRosterView(rows, { search: '', section: 'all', sort: 'nim-asc' })),
    ['Dina', 'bima', 'Ana', 'Zahra']
  );
  assert.deepEqual(
    names(buildRosterView(rows, { search: '', section: 'all', sort: 'name-desc' })),
    ['Zahra', 'Dina', 'bima', 'Ana']
  );
});

test('view does not mutate the input', () => {
  const copy = rows.map((r) => ({ ...r }));
  buildRosterView(rows, { search: '', section: 'all', sort: 'name-asc' });
  assert.deepEqual(rows, copy);
});

test('counts per class', () => {
  assert.deepEqual(countRosterBySection(rows), { all: 4, unassigned: 1, bySection: { a: 2, b: 1 } });
});

test('selection falls back to all for a missing class or no classes', () => {
  assert.equal(effectiveSectionSelection('a', ['a', 'b']), 'a');
  assert.equal(effectiveSectionSelection('gone', ['a', 'b']), 'all');
  assert.equal(effectiveSectionSelection('unassigned', ['a']), 'unassigned');
  assert.equal(effectiveSectionSelection('unassigned', []), 'all');
});
