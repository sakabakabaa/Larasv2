import test from 'node:test';
import assert from 'node:assert/strict';
import { studentsInSection } from '../../src/shared/liveSessionAudience.ts';

const students = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
const map = new Map([
  ['a', { sectionId: 's1', sectionName: 'A' }],
  ['b', { sectionId: 's2', sectionName: 'B' }],
  ['c', { sectionId: null, sectionName: null }],
]);

test('a whole-course class covers everyone', () => {
  assert.deepEqual(studentsInSection(students, null, map).map((s) => s.id), ['a', 'b', 'c']);
  assert.deepEqual(studentsInSection(students, undefined, map).map((s) => s.id), ['a', 'b', 'c']);
});

test('a class-limited session covers only that section', () => {
  assert.deepEqual(studentsInSection(students, 's1', map).map((s) => s.id), ['a']);
  assert.deepEqual(studentsInSection(students, 's2', map).map((s) => s.id), ['b']);
});

test('before the class map loads nobody is hidden', () => {
  assert.deepEqual(studentsInSection(students, 's1', new Map()).map((s) => s.id), ['a', 'b', 'c']);
});
