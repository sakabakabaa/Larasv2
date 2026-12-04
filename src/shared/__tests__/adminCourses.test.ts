import test from 'node:test';
import assert from 'node:assert/strict';
import type { AdminCourseRowDTO } from '../../data/api/types.ts';
import { courseFlags, daysSince, filterAndSortCourses } from '../adminCourses.ts';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const row = (over: Partial<AdminCourseRowDTO>): AdminCourseRowDTO => ({
  id: 'c1', code: 'JR241', title: 'Verstehen A1', semester: 'Ganjil 2026/2027',
  termId: null, curriculumSemester: null,
  lecturer: { id: 'l1', name: 'Dr. Ana', email: 'ana@example.test' },
  studentCount: 10, sections: [{ id: 's1', name: 'A', studentCount: 10 }], unassignedStudentCount: 0,
  enrollment: { mode: 'closed', closesAt: null, codeSet: false },
  assignmentCount: 3, toGradeCount: 0, lastActivityAt: '2026-11-30T10:00:00Z', createdAt: '2026-08-01T00:00:00Z', archivedAt: null,
  ...over,
});

test('healthy course has no flags', () => {
  assert.deepEqual(courseFlags(row({}), NOW), []);
});

test('flags: no students, inactive, open past close date, students without a class', () => {
  assert.deepEqual(courseFlags(row({ studentCount: 0, sections: [] }), NOW), ['noStudents']);
  assert.deepEqual(courseFlags(row({ lastActivityAt: '2026-09-01T00:00:00Z' }), NOW), ['inactive']);
  assert.deepEqual(courseFlags(row({ lastActivityAt: null }), NOW), ['inactive']);
  assert.deepEqual(
    courseFlags(row({ enrollment: { mode: 'open', closesAt: '2026-11-01T00:00:00Z', codeSet: false } }), NOW),
    ['openPastClose']
  );
  assert.deepEqual(
    courseFlags(row({ enrollment: { mode: 'closed', closesAt: '2026-11-01T00:00:00Z', codeSet: false } }), NOW),
    [],
    'a closed course with an old close date is fine'
  );
  assert.deepEqual(courseFlags(row({ unassignedStudentCount: 2 }), NOW), ['unassignedStudents']);
});

test('search, filters and sorting', () => {
  const rows = [
    row({ id: 'a', code: 'JR242', title: 'Schreiben A1', studentCount: 78, toGradeCount: 414, lecturer: { id: 'l1', name: 'Dr. Ana', email: 'a@x.test' } }),
    row({ id: 'b', code: 'JR241', title: 'Verstehen A1', studentCount: 39, enrollment: { mode: 'code_required', closesAt: null, codeSet: true } }),
    row({ id: 'c', code: 'TEST101', title: 'Sandbox', studentCount: 0, sections: [], lecturer: { id: 'l2', name: 'Test Dosen', email: 't@x.test' }, lastActivityAt: null }),
  ];
  const ids = (o: Parameters<typeof filterAndSortCourses>[1]) => filterAndSortCourses(rows, { ...o, now: NOW }).map((r) => r.id);
  assert.deepEqual(ids({ query: '', filter: 'active', sort: 'code' }), ['b', 'a', 'c']);
  assert.deepEqual(ids({ query: '', filter: 'all', sort: 'code' }), ['b', 'a', 'c']);
  assert.deepEqual(ids({ query: '', filter: 'all', sort: 'students' }), ['a', 'b', 'c']);
  assert.deepEqual(ids({ query: '', filter: 'all', sort: 'toGrade' }), ['a', 'b', 'c']);
  assert.deepEqual(ids({ query: 'test dosen', filter: 'all', sort: 'code' }), ['c']);
  assert.deepEqual(ids({ query: 'schreiben', filter: 'all', sort: 'code' }), ['a']);
  assert.deepEqual(ids({ query: '', filter: 'attention', sort: 'code' }), ['c']);
  assert.deepEqual(ids({ query: '', filter: 'openEnrollment', sort: 'code' }), ['b']);
});

test('daysSince never goes negative and tolerates bad input', () => {
  assert.equal(daysSince('2026-11-28T12:00:00Z', NOW), 3);
  assert.equal(daysSince('2027-01-01T00:00:00Z', NOW), 0);
  assert.equal(daysSince(null, NOW), null);
  assert.equal(daysSince('nope', NOW), null);
});

test('archived courses leave the active and attention lists and show under Archived', () => {
  const rows = [
    row({ id: 'a', code: 'JR241' }),
    row({ id: 'z', code: 'OLD100', archivedAt: '2026-10-01T00:00:00Z', studentCount: 0, sections: [] }),
  ];
  const ids = (filter: Parameters<typeof filterAndSortCourses>[1]['filter']) =>
    filterAndSortCourses(rows, { query: '', filter, sort: 'code', now: NOW }).map((r) => r.id);
  assert.deepEqual(ids('active'), ['a']);
  assert.deepEqual(ids('attention'), []);
  assert.deepEqual(ids('archived'), ['z']);
  assert.deepEqual(ids('all'), ['a', 'z']);
  assert.deepEqual(courseFlags(rows[1]!, NOW), []);
});
