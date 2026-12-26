import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { listGradedClasses } from '../gradedClasses.ts';

const A = { id: 'a', name: 'A', sortOrder: 0, studentCount: 1 };
const B = { id: 'b', name: 'B', sortOrder: 1, studentCount: 2 };
const students = [
  { sectionId: 'b', sectionName: 'B' },
  { sectionId: 'a', sectionName: 'A' },
  { sectionId: 'b', sectionName: 'B' },
  { sectionId: null },
];

describe('classes with a grade book', () => {
  it('keeps the class order of the course and leaves out classes without students', () => {
    const empty = { id: 'c', name: 'C', sortOrder: 2, studentCount: 0 };
    assert.deepEqual(listGradedClasses([A, B, empty], students), [A, B]);
  });

  it('without a class list, uses the classes of the students by name, not by who comes first', () => {
    assert.deepEqual(
      listGradedClasses([], students).map((c) => [c.name, c.studentCount]),
      [['A', 1], ['B', 2]]
    );
  });
});
