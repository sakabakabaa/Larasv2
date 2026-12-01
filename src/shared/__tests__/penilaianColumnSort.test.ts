import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  compareRowsByColumn,
  matchesColumnFilter,
  resolveSectionName,
  type ColumnSortableRow,
  type ColumnSortContext,
} from '../penilaianColumnSort';
import type {
  ResolvedGradebookCell,
  ResolvedGradebookColumn,
  ResolvedStudentRow,
} from '../gradebook';
import type { StudentGradeStatus } from '../penilaianWorkspace';

type Fixture = {
  id: string;
  name: string;
  nim: string;
  sectionId?: string | null;
  sectionName?: string | null;
  final?: number | null;
  status?: StudentGradeStatus;
  scores?: Record<string, number | null>;
  statuses?: Record<string, 'normal' | 'excused'>;
};

function cell(
  columnId: string,
  score: number | null,
  status: 'normal' | 'excused' = 'normal'
): ResolvedGradebookCell {
  return { columnId, score, status } as unknown as ResolvedGradebookCell;
}

function makeItem(f: Fixture): ColumnSortableRow {
  const cellsByColumnId: Record<string, ResolvedGradebookCell> = {};
  for (const [colId, score] of Object.entries(f.scores ?? {})) {
    cellsByColumnId[colId] = cell(colId, score, f.statuses?.[colId] ?? 'normal');
  }
  const row = {
    student: {
      id: f.id,
      name: f.name,
      nim: f.nim,
      email: `${f.id}@example.test`,
      sectionId: f.sectionId ?? null,
      sectionName: f.sectionName ?? null,
    },
    cellsByColumnId,
  } as unknown as ResolvedStudentRow;
  return {
    row,
    effective: { finalPercentage: f.final ?? null },
    status: f.status ?? 'ungraded',
  };
}

const ctx: ColumnSortContext = {
  sectionNameMap: new Map([
    ['sec-a', 'Kelas A'],
    ['sec-b', 'Kelas B'],
  ]),
  groupSourcesById: new Map(),
};

function sortedNames(items: ColumnSortableRow[], key: string, dir: 'asc' | 'desc', c = ctx) {
  return [...items]
    .sort((a, b) => compareRowsByColumn(a, b, { key, dir }, c))
    .map((i) => i.row.student.name);
}

const students: Fixture[] = [
  { id: 's1', name: 'Dina Contoh', nim: '2024010', sectionId: 'sec-b', final: 72, status: 'complete', scores: { c1: 80, c2: null } },
  { id: 's2', name: 'Ani Contoh', nim: '2024002', sectionId: 'sec-a', final: 91, status: 'published', scores: { c1: 55, c2: 40 } },
  { id: 's3', name: 'Budi Contoh', nim: '', sectionId: null, final: null, status: 'ungraded', scores: { c1: null, c2: 70 } },
  { id: 's4', name: 'Citra Contoh', nim: '2024100', sectionId: 'sec-a', final: 58, status: 'incomplete', scores: { c1: 90, c2: null } },
  { id: 's5', name: 'Eka Contoh', nim: '2024003', sectionId: null, sectionName: 'Kelas C', final: 64, status: 'incomplete', scores: { c1: null, c2: null } },
];

const items = students.map(makeItem);

describe('compareRowsByColumn: name', () => {
  it('sorts names A to Z and Z to A', () => {
    assert.deepEqual(sortedNames(items, 'name', 'asc'), [
      'Ani Contoh',
      'Budi Contoh',
      'Citra Contoh',
      'Dina Contoh',
      'Eka Contoh',
    ]);
    assert.deepEqual(sortedNames(items, 'name', 'desc'), [
      'Eka Contoh',
      'Dina Contoh',
      'Citra Contoh',
      'Budi Contoh',
      'Ani Contoh',
    ]);
  });
});

describe('compareRowsByColumn: nim', () => {
  it('orders NIM numerically (2024002 before 2024010) and puts missing NIM last', () => {
    const asc = sortedNames(items, 'nim', 'asc');
    assert.deepEqual(asc.slice(0, 4), ['Ani Contoh', 'Eka Contoh', 'Dina Contoh', 'Citra Contoh']);
    assert.equal(asc[4], 'Budi Contoh');
  });

  it('keeps missing NIM last in descending order too', () => {
    const desc = sortedNames(items, 'nim', 'desc');
    assert.deepEqual(desc.slice(0, 4), ['Citra Contoh', 'Dina Contoh', 'Eka Contoh', 'Ani Contoh']);
    assert.equal(desc[4], 'Budi Contoh');
  });
});

describe('compareRowsByColumn: kelas', () => {
  it('sorts by class name with unassigned students last in both directions', () => {
    const names = (dir: 'asc' | 'desc') =>
      sortedNames(items, 'kelas', dir).map((n) => n);
    const asc = names('asc');
    // Kelas A (Ani, Citra), Kelas B (Dina), Kelas C (Eka, from sectionName), unassigned (Budi)
    assert.deepEqual(asc.slice(0, 3), ['Ani Contoh', 'Citra Contoh', 'Dina Contoh']);
    assert.equal(asc[3], 'Eka Contoh');
    assert.equal(asc[4], 'Budi Contoh');
    const desc = names('desc');
    assert.equal(desc[0], 'Eka Contoh');
    assert.equal(desc[1], 'Dina Contoh');
    assert.equal(desc[4], 'Budi Contoh');
  });

  it('resolves the class name through the section map before the stored name', () => {
    const student = { sectionId: 'sec-a', sectionName: 'Old name' };
    assert.equal(resolveSectionName(student, ctx.sectionNameMap), 'Kelas A');
    assert.equal(resolveSectionName({ sectionId: null, sectionName: '  ' }, ctx.sectionNameMap), null);
  });
});

describe('compareRowsByColumn: score columns', () => {
  it('puts empty scores last in both directions', () => {
    // c1 scores: Ani 55, Dina 80, Citra 90; Budi and Eka are empty
    assert.deepEqual(sortedNames(items, 'col:c1', 'asc'), [
      'Ani Contoh',
      'Dina Contoh',
      'Citra Contoh',
      'Budi Contoh',
      'Eka Contoh',
    ]);
    const c1Desc = sortedNames(items, 'col:c1', 'desc');
    assert.deepEqual(c1Desc.slice(0, 3), ['Citra Contoh', 'Dina Contoh', 'Ani Contoh']);
    assert.deepEqual(c1Desc.slice(3), ['Budi Contoh', 'Eka Contoh']);
  });

  it('treats excused or missing cells as empty', () => {
    const extra = makeItem({ id: 's6', name: 'Fani Contoh', nim: '1', scores: { c1: 10 } });
    const withExcused = makeItem({
      id: 's7',
      name: 'Gilang Contoh',
      nim: '2',
      scores: { c1: null },
      statuses: { c1: 'excused' },
    });
    const list = [withExcused, extra];
    assert.deepEqual(sortedNames(list, 'col:c1', 'desc'), ['Fani Contoh', 'Gilang Contoh']);
    assert.deepEqual(sortedNames(list, 'col:c1', 'asc'), ['Fani Contoh', 'Gilang Contoh']);
  });

  it('sorts group-summary columns by their computed subtotal', () => {
    const groupCols = [
      { id: 'c1', maxPoints: 100 },
      { id: 'c2', maxPoints: 100 },
    ] as unknown as ResolvedGradebookColumn[];
    const groupCtx: ColumnSortContext = {
      sectionNameMap: ctx.sectionNameMap,
      groupSourcesById: new Map([['__group_summary__:tp', groupCols]]),
    };
    const low = makeItem({ id: 'g1', name: 'Hana Contoh', nim: '1', scores: { c1: 20, c2: 30 } });
    const high = makeItem({ id: 'g2', name: 'Iwan Contoh', nim: '2', scores: { c1: 90, c2: 70 } });
    const none = makeItem({ id: 'g3', name: 'Joko Contoh', nim: '3', scores: {} });
    const list = [none, low, high];
    const key = 'col:__group_summary__:tp';
    assert.deepEqual(sortedNames(list, key, 'asc', groupCtx), ['Hana Contoh', 'Iwan Contoh', 'Joko Contoh']);
    assert.deepEqual(sortedNames(list, key, 'desc', groupCtx), ['Iwan Contoh', 'Hana Contoh', 'Joko Contoh']);
  });
});

describe('compareRowsByColumn: final and status', () => {
  it('sorts the final percentage with empty last in both directions', () => {
    assert.deepEqual(sortedNames(items, 'final', 'desc').slice(0, 3), [
      'Ani Contoh',
      'Dina Contoh',
      'Eka Contoh',
    ]);
    assert.equal(sortedNames(items, 'final', 'desc')[4], 'Budi Contoh');
    assert.equal(sortedNames(items, 'final', 'asc')[4], 'Budi Contoh');
  });

  it('ranks status ungraded < incomplete < complete < published', () => {
    assert.deepEqual(sortedNames(items, 'status', 'asc'), [
      'Budi Contoh',
      'Citra Contoh',
      'Eka Contoh',
      'Dina Contoh',
      'Ani Contoh',
    ]);
    assert.deepEqual(sortedNames(items, 'status', 'desc').slice(0, 2), ['Ani Contoh', 'Dina Contoh']);
  });
});

describe('compareRowsByColumn: tie-break', () => {
  it('falls back to name A to Z when the sort values are equal', () => {
    const tieA = makeItem({ id: 't1', name: 'Zara Contoh', nim: '9', final: 80 });
    const tieB = makeItem({ id: 't2', name: 'Yusuf Contoh', nim: '8', final: 80 });
    assert.deepEqual(sortedNames([tieA, tieB], 'final', 'desc'), ['Yusuf Contoh', 'Zara Contoh']);
    assert.deepEqual(sortedNames([tieA, tieB], 'final', 'asc'), ['Yusuf Contoh', 'Zara Contoh']);
  });
});

describe('matchesColumnFilter', () => {
  it('empty keeps unscored, non-excused cells and missing cells', () => {
    assert.equal(matchesColumnFilter(cell('c1', null), 'empty'), true);
    assert.equal(matchesColumnFilter(undefined, 'empty'), true);
    assert.equal(matchesColumnFilter(cell('c1', null, 'excused'), 'empty'), false);
    assert.equal(matchesColumnFilter(cell('c1', 0), 'empty'), false);
  });

  it('filled keeps only cells with a score', () => {
    assert.equal(matchesColumnFilter(cell('c1', 0), 'filled'), true);
    assert.equal(matchesColumnFilter(cell('c1', null), 'filled'), false);
    assert.equal(matchesColumnFilter(undefined, 'filled'), false);
  });
});
