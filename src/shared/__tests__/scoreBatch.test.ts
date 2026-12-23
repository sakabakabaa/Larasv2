import assert from 'node:assert/strict';
import test from 'node:test';
import { matchStudent, planScoreBatch, type ScoreBatchPayload } from '../scoreBatch.ts';

const CLASS = [
  { id: '1', name: 'Budi Santoso', nim: '2401001' },
  { id: '2', name: 'Budi Hartono', nim: '2401002' },
  { id: '3', name: 'Ani Lestari', nim: '2401003' },
  { id: '4', name: "Nur'aini Müller", nim: '2401004' },
  { id: '5', name: 'Muhammad Rizky', nim: '' },
];
const match = (nim: string, name: string) => matchStudent({ nim, name }, CLASS);

test('a clear NIM or name finds its student', () => {
  assert.equal(match('2401001', '').studentId, '1');
  assert.equal(match('24.01-001', 'budi').studentId, '1');
  assert.equal(match('', 'ANI').studentId, '3');
  assert.equal(match('', 'Lestari, Ani').studentId, '3');
  assert.equal(match('', 'Nuraini Muller').studentId, '4');
  assert.equal(match('', 'M. Rizky').studentId, '5');
});

test('anything unclear is left for the lecturer, never guessed', () => {
  assert.deepEqual(match('', 'Budi'), { studentId: null, problem: 'ambiguous', candidates: ['1', '2'] });
  assert.equal(match('', 'Bude Santosso').studentId, null);
  assert.equal(match('', 'Santosa').problem, 'not_found');
  // A NIM outside the class does not fall back on the name.
  assert.equal(match('9999999', 'Ani Lestari').problem, 'not_found');
  assert.deepEqual(match('9999999', 'Ani Lestari').candidates, ['3']);
  assert.equal(match('2401001', 'Ani Lestari').problem, 'name_differs');
  assert.equal(match('', '').studentId, null);
  assert.equal(match('', 'M').studentId, null);
});

const batch = (rows: Array<[string | null, string]>, replaceExisting = false): ScoreBatchPayload => ({
  sectionId: 'A',
  className: 'A',
  columns: [{ id: 'uts', sourceType: 'manual', sourceId: null, title: 'UTS', maxPoints: 100 }],
  students: CLASS.map((s) => ({
    ...s,
    current: (s.id === '1' ? { uts: { score: 70, status: 'normal' } } : s.id === '2' ? { uts: { score: null, status: 'excused' } } : {}) as ScoreBatchPayload['students'][number]['current'],
  })),
  rows: rows.map(([studentId, value], i) => ({ key: `r${i}`, source: '', studentId, values: { uts: value } })),
  replaceExisting,
});
const states = (p: ScoreBatchPayload) => planScoreBatch(p).rows.map((r) => r.cells[0].state);

test('existing scores stay unless the lecturer replaces them', () => {
  assert.deepEqual(states(batch([['1', '80'], ['2', '80'], ['3', '80']])), ['kept', 'kept', 'save']);
  assert.deepEqual(states(batch([['1', '80'], ['2', '80'], ['3', '80']], true)), ['save', 'save', 'save']);
  assert.deepEqual(states(batch([['1', '70'], ['3', '']], true)), ['same', 'blank']);
});

test('impossible scores and double rows are never saved', () => {
  assert.deepEqual(states(batch([['3', '105'], ['4', 'A-'], ['5', '-3'], [null, '80']], true)), ['over_max', 'invalid', 'invalid', 'no_student']);
  assert.deepEqual(states(batch([['3', '80'], ['3', '85']], true)), ['duplicate', 'duplicate']);
  const plan = planScoreBatch(batch([['3', '85,5'], ['4', 'izin'], ['1', 'hapus']], true));
  assert.deepEqual(plan.rows.map((r) => r.cells[0].after), [
    { score: 85.5, status: 'normal' },
    { score: null, status: 'excused' },
    { score: null, status: 'normal' },
  ]);
  assert.equal(plan.saveCount, 3);
});
