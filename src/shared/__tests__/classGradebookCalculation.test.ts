import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCourseGradebook, type BuildCourseGradebookInput } from '../gradebook.ts';

// Made-up data. Class A has no live session; class B has one. Task T2 is graded in A only.
const student = (id: string, sectionId: string | null) => ({ id, name: id, nim: id, sectionId });
const task = (id: string) => ({ id, courseId: 'c1', title: id, points: 100, category: 'Assignments' });
const graded = (assignmentId: string, studentId: string, score: number) => ({
  id: `${assignmentId}-${studentId}`, courseId: 'c1', assignmentId, studentId, status: 'graded', score, released: false,
});
const column = (id: string, sectionId: string, sourceId: string) => ({
  id, courseId: 'c1', sectionId, sourceType: 'assignment', sourceId, title: sourceId, componentCode: 'TGS',
  maxPoints: 100, sortOrder: 10, published: false, locked: false, includeInTotal: true,
});

const input = (extra: Partial<BuildCourseGradebookInput> = {}) =>
  ({
    course: {
      id: 'c1', code: 'C1', title: 'C', semester: 'T',
      assessmentComponents: [{ code: 'TGS', title: 'Tugas', weight: 100, kind: 'component' }],
    },
    students: [student('a1', 'A'), student('a2', 'A'), student('b1', 'B'), student('n1', null)],
    assignments: [task('T1'), task('T2')],
    submissions: [graded('T1', 'a1', 80), graded('T2', 'a1', 60), graded('T1', 'a2', 90), graded('T1', 'b1', 70)],
    liveSessions: [
      { id: 'L1', courseId: 'c1', title: 'Live', status: 'completed', scheduledDate: '2026-12-01', attempts: { b1: { score: 100 } } },
    ],
    attendance: [],
    persistedColumns: ['A', 'B'].flatMap((s) => [column(`${s}1`, s, 'T1'), column(`${s}2`, s, 'T2')]),
    persistedEntries: [],
    classGradebooks: ['A', 'B'].map((sectionId) => ({ courseId: 'c1', sectionId, assessmentComponents: null })),
    viewerRole: 'dosen',
    ...extra,
  }) as unknown as BuildCourseGradebookInput;

const finals = (i: BuildCourseGradebookInput) =>
  Object.fromEntries(buildCourseGradebook(i).rows.map((r) => [r.student.id, r.finalPercentage]));

test('each class is calculated from its own columns, live sessions and scores only', () => {
  const a = buildCourseGradebook(input({ bookSectionId: 'A' }));
  const b = buildCourseGradebook(input({ bookSectionId: 'B' }));
  assert.deepEqual(a.columns.map((c) => c.id), ['A1', 'A2'], 'no live session in A');
  assert.deepEqual(b.columns.map((c) => c.sourceId).sort(), ['L1', 'T1', 'T2']);
  // T2 is scored in A, so an empty T2 counts as 0 there. Nobody in B has a T2 score, so B is not zeroed.
  assert.deepEqual(finals(input({ bookSectionId: 'A' })), { a1: 70, a2: 45 });
  assert.deepEqual(finals(input({ bookSectionId: 'B' })), { b1: 85 });
});

test('a class with its own weights does not change the other class', () => {
  const classGradebooks = [
    {
      courseId: 'c1', sectionId: 'A',
      assessmentComponents: [{ code: 'UTS', title: 'UTS', weight: 100, kind: 'component' }] as never,
    },
    { courseId: 'c1', sectionId: 'B', assessmentComponents: null },
  ];
  assert.deepEqual(finals(input({ bookSectionId: 'A', classGradebooks })), { a1: null, a2: null }, 'A grades on UTS alone and has no UTS score yet');
  assert.deepEqual(finals(input({ bookSectionId: 'B', classGradebooks })), { b1: 85 });
});

test('the book follows the only student given, and a mixed list must name a class', () => {
  const only = input({ students: [student('b1', 'B')] as never });
  assert.deepEqual(finals(only), { b1: 85 });
  assert.deepEqual(finals(input({ bookSectionId: null })), { n1: null });
  assert.throws(() => buildCourseGradebook(input()), /choose a class/);
});
