import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TUGAS_FILTERS,
  groupOfRow,
  groupRows,
  hasActiveFilters,
  matchesFilters,
  sortRows,
  type TugasRow,
} from '../../src/shared/tugasList.ts';

const TODAY = '2026-11-26';

function row(over: Partial<TugasRow> & { id: string }): TugasRow {
  return {
    courseId: 'data-101',
    courseCode: 'DATA 101',
    title: `Tugas ${over.id}`,
    category: 'Assignments',
    dueDate: '2026-12-20',
    points: 100,
    attention: false,
    done: false,
    ...over,
  };
}

test('rows are grouped by urgency; done wins over attention', () => {
  assert.equal(groupOfRow(row({ id: 'a', done: true, attention: true }), TODAY), 'selesai');
  assert.equal(groupOfRow(row({ id: 'b', attention: true }), TODAY), 'perhatian');
  assert.equal(groupOfRow(row({ id: 'c', dueDate: '2026-12-03' }), TODAY), 'minggu_ini');
  assert.equal(groupOfRow(row({ id: 'd', dueDate: '2026-12-04' }), TODAY), 'nanti');
  assert.equal(groupOfRow(row({ id: 'e', dueDate: '2026-11-20' }), TODAY), 'minggu_ini');
});

test('groupRows omits empty groups, sorts by due date and puts newest done first', () => {
  const groups = groupRows(
    [
      row({ id: 'late', dueDate: '2026-12-30' }),
      row({ id: 'soon2', dueDate: '2026-11-29' }),
      row({ id: 'soon1', dueDate: '2026-11-27' }),
      row({ id: 'old', dueDate: '2026-11-01', done: true }),
      row({ id: 'newer', dueDate: '2026-11-20', done: true }),
    ],
    TODAY
  );
  assert.deepEqual(
    groups.map((g) => g.key),
    ['minggu_ini', 'nanti', 'selesai']
  );
  assert.deepEqual(groups[0].rows.map((r) => r.id), ['soon1', 'soon2']);
  assert.deepEqual(groups[2].rows.map((r) => r.id), ['newer', 'old']);
});

test('filters combine: query, course, category and status', () => {
  const rows = [
    row({ id: '1', title: 'Probability Quiz', category: 'Quizzes' }),
    row({ id: '2', title: 'Lab Report', courseId: 'psyc-215', courseCode: 'PSYC 215', category: 'Labs', attention: true }),
    row({ id: '3', title: 'Old Essay', done: true }),
  ];
  const f = (over: Partial<typeof DEFAULT_TUGAS_FILTERS>) =>
    rows.filter((r) => matchesFilters(r, { ...DEFAULT_TUGAS_FILTERS, ...over }, TODAY)).map((r) => r.id);

  assert.deepEqual(f({}), ['1', '2', '3']);
  assert.deepEqual(f({ query: 'quiz' }), ['1']);
  assert.deepEqual(f({ query: 'psyc lab' }), ['2']);
  assert.deepEqual(f({ courseId: 'psyc-215' }), ['2']);
  assert.deepEqual(f({ category: 'Quizzes' }), ['1']);
  assert.deepEqual(f({ status: 'perhatian' }), ['2']);
  assert.deepEqual(f({ status: 'akan_datang' }), ['1']);
  assert.deepEqual(f({ status: 'selesai' }), ['3']);
  assert.deepEqual(f({ query: 'zzz' }), []);
});

test('hasActiveFilters ignores whitespace-only queries', () => {
  assert.equal(hasActiveFilters(DEFAULT_TUGAS_FILTERS), false);
  assert.equal(hasActiveFilters({ ...DEFAULT_TUGAS_FILTERS, query: '   ' }), false);
  assert.equal(hasActiveFilters({ ...DEFAULT_TUGAS_FILTERS, status: 'selesai' }), true);
});

test('sortRows orders by title or course code without mutating input', () => {
  const rows = [
    row({ id: '1', title: 'Zeta', courseCode: 'DATA 101' }),
    row({ id: '2', title: 'Alpha', courseCode: 'PSYC 215' }),
  ];
  assert.deepEqual(sortRows(rows, 'judul').map((r) => r.id), ['2', '1']);
  assert.deepEqual(sortRows(rows, 'kelas').map((r) => r.id), ['1', '2']);
  assert.deepEqual(rows.map((r) => r.id), ['1', '2']);
});

test('draft status filter matches unpublished rows only and drafts stay in perhatian', () => {
  const rows = [
    row({ id: 'pub-1', published: true, done: true }),
    row({ id: 'draft-1', published: false, done: false }),
    row({ id: 'pub-2', published: true }),
  ];
  assert.equal(groupOfRow(rows[1], TODAY), 'perhatian');
  assert.deepEqual(
    rows
      .filter((r) => matchesFilters(r, { ...DEFAULT_TUGAS_FILTERS, status: 'draft' }, TODAY))
      .map((r) => r.id),
    ['draft-1']
  );
});
