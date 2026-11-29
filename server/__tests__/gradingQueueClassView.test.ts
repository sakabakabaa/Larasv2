import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssignmentParticipants,
  filterAndSortParticipants,
} from '../../src/shared/gradingRules.ts';
import type { Assignment, StudentProfile, Submission } from '../../src/types/lms.ts';

const assignment = {
  id: 'a1', courseId: 'c1', title: 'Essay', category: 'Assignments', points: 100,
  dueDate: '2030-01-01', dueTime: '23:59', published: true, rubric: [],
} as unknown as Assignment;

function student(id: string, name: string, nim: string, sectionId: string | null): StudentProfile {
  return {
    id, name, nim, email: `${id}@x.test`, major: 'M', year: '1', initials: id,
    language: 'en', practiceSessionsCount: 0, feedbackUptakeRate: 0, sectionId, sectionName: sectionId,
  } as StudentProfile;
}

function sub(studentId: string, score: number | null, submittedAt: string): Submission {
  return {
    id: `s-${studentId}`, assignmentId: 'a1', courseId: 'c1', studentId,
    status: score === null ? 'submitted' : 'graded', score: score ?? undefined, submittedAt,
    released: false, revisions: [{}], annotations: [],
  } as unknown as Submission;
}

const rows = buildAssignmentParticipants({
  assignment,
  students: [
    student('s1', 'Citra', '2024003', 'A'),
    student('s2', 'Budi', '2024010', 'A'),
    student('s3', 'Ayu', '2024002', 'B'),
    student('s4', 'Dewi', '2024001', null),
  ],
  submissions: [
    sub('s1', 90, '2026-11-01T10:00:00.000Z'),
    sub('s2', 60, '2026-11-03T10:00:00.000Z'),
    sub('s3', null, '2026-11-02T10:00:00.000Z'),
  ],
});

const ids = (list: { student: { id: string } }[]) => list.map((r) => r.student.id);
const base = { filter: 'all' as const, search: '' };

test('class filter limits the list, and the order follows each sort key', () => {
  assert.deepEqual(ids(filterAndSortParticipants(rows, { ...base, sort: 'name-asc', section: 'A' })), ['s2', 's1']);
  assert.deepEqual(ids(filterAndSortParticipants(rows, { ...base, sort: 'name-desc', section: 'A' })), ['s1', 's2']);
  assert.deepEqual(ids(filterAndSortParticipants(rows, { ...base, sort: 'nim-asc', section: 'A' })), ['s1', 's2']);
  assert.deepEqual(ids(filterAndSortParticipants(rows, { ...base, sort: 'score-desc', section: 'A' })), ['s1', 's2']);
  assert.deepEqual(ids(filterAndSortParticipants(rows, { ...base, sort: 'score-asc', section: 'A' })), ['s2', 's1']);
  assert.deepEqual(ids(filterAndSortParticipants(rows, { ...base, sort: 'newest', section: 'A' })), ['s2', 's1']);
  assert.deepEqual(ids(filterAndSortParticipants(rows, { ...base, sort: 'name-asc', section: 'unassigned' })), ['s4']);
  assert.equal(filterAndSortParticipants(rows, { ...base, sort: 'name-asc' }).length, 4);
});

test('ungraded students sort last for both score directions, across all classes', () => {
  assert.deepEqual(ids(filterAndSortParticipants(rows, { ...base, sort: 'score-desc' })), ['s1', 's2', 's3', 's4']);
  assert.deepEqual(ids(filterAndSortParticipants(rows, { ...base, sort: 'score-asc' })), ['s2', 's1', 's3', 's4']);
});

test('class, search and status filter work together', () => {
  const searched = filterAndSortParticipants(rows, { filter: 'graded', search: 'it', sort: 'name-asc', section: 'A' });
  assert.deepEqual(ids(searched), ['s1']);
  assert.deepEqual(ids(filterAndSortParticipants(rows, { filter: 'graded', search: '', sort: 'name-asc', section: 'B' })), []);
});

test('legacy sort keys still work', () => {
  assert.deepEqual(ids(filterAndSortParticipants(rows, { ...base, sort: 'name' })), ['s3', 's2', 's1', 's4']);
  assert.deepEqual(ids(filterAndSortParticipants(rows, { ...base, sort: 'grade' })), ['s1', 's2', 's3', 's4']);
  assert.deepEqual(ids(filterAndSortParticipants(rows, { ...base, sort: 'newest' })), ['s2', 's3', 's1', 's4']);
});
