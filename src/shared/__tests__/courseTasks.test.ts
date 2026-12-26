import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Assignment, Submission } from '../../types/lms.ts';
import { groupLecturerTasks, groupStudentTasks } from '../courseTasks.ts';

// Tuesday 24 November 2026, 09:00 in Jakarta
const now = new Date('2026-11-24T02:00:00Z');

function task(id: string, dueDate: string, over: Partial<Assignment> = {}): Assignment {
  return {
    id,
    courseId: 'c',
    title: id,
    category: 'Assignments',
    dueDate,
    dueTime: '23:59',
    points: 100,
    allowedAttempts: 1,
    publicToken: id,
    published: true,
    brief: '',
    instructions: [],
    rubric: [],
    attachments: [],
    ...over,
  };
}

function sub(assignmentId: string, status: Submission['status'], over: Partial<Submission> = {}): Submission {
  return {
    id: `${assignmentId}-${over.studentId ?? 's1'}`,
    assignmentId,
    courseId: 'c',
    studentId: 's1',
    status,
    revisions: [],
    annotations: [],
    released: false,
    ...over,
  };
}

const ids = (rows: Array<{ task: Assignment }>) => rows.map((r) => r.task.id);

describe('lecturer tasks', () => {
  it('sorts open tasks by due time and keeps drafts apart', () => {
    const groups = groupLecturerTasks({
      tasks: [task('wed', '2026-11-25'), task('draft', '2026-11-20', { published: false }), task('tue', '2026-11-24')],
      submissions: [],
      now,
    });
    assert.deepEqual(ids(groups.open), ['tue', 'wed']);
    assert.deepEqual(ids(groups.drafts), ['draft']);
    assert.deepEqual(ids(groups.finished), []);
  });

  it('counts answers to grade and grades not shared yet separately', () => {
    const [row] = groupLecturerTasks({
      tasks: [task('a', '2026-11-25')],
      submissions: [
        sub('a', 'submitted', { studentId: 's1' }),
        sub('a', 'submitted', { studentId: 's2' }),
        sub('a', 'graded', { studentId: 's3' }),
        sub('a', 'graded', { studentId: 's4', released: true }),
        sub('a', 'missing', { studentId: 's5' }),
        sub('other', 'submitted', { studentId: 's1' }),
      ],
      now,
    }).open;
    assert.equal(row.handedIn, 4);
    assert.equal(row.toGrade, 2);
    assert.equal(row.unshared, 1);
  });

  it('folds a past task only when nothing is left to grade or share', () => {
    const groups = groupLecturerTasks({
      tasks: [
        task('done-old', '2026-11-04'),
        task('done-new', '2026-11-11'),
        task('to-grade', '2026-11-18'),
        task('to-share', '2026-11-12'),
      ],
      submissions: [sub('done-new', 'graded', { released: true }), sub('to-grade', 'submitted'), sub('to-share', 'graded')],
      now,
    });
    assert.deepEqual(ids(groups.pastUnfinished), ['to-share', 'to-grade']);
    assert.deepEqual(ids(groups.finished), ['done-new', 'done-old']);
  });

  it('closes a task at its due time in Jakarta, and never closes one without a date', () => {
    const groups = groupLecturerTasks({
      tasks: [task('none', ''), task('eight', '2026-11-24', { dueTime: '08:00' }), task('ten', '2026-11-24', { dueTime: '10:00' })],
      submissions: [],
      now,
    });
    assert.deepEqual(ids(groups.open), ['ten', 'none']);
    assert.deepEqual(ids(groups.finished), ['eight']);
  });
});

describe('student tasks', () => {
  it('puts late tasks first, then the soonest, and hides drafts', () => {
    const { todo, done } = groupStudentTasks({
      tasks: [
        task('later', '2026-11-30'),
        task('today', '2026-11-24'),
        task('late', '2026-11-20'),
        task('draft', '2026-11-25', { published: false }),
      ],
      submissions: [sub('late', 'missing')],
      studentId: 's1',
      now,
    });
    assert.deepEqual(ids(todo), ['late', 'today', 'later']);
    assert.deepEqual(todo.map((r) => r.isLate), [true, false, false]);
    assert.deepEqual(todo.map((r) => r.daysLeft), [-4, 0, 6]);
    assert.deepEqual(done, []);
  });

  it('never shows a score or comment before the lecturer shares the grade', () => {
    const { done } = groupStudentTasks({
      tasks: [task('secret', '2026-11-20'), task('shared', '2026-11-11')],
      submissions: [
        sub('secret', 'graded', { score: 40, feedback: 'Not yet' }),
        sub('shared', 'graded', { score: 86, feedback: 'Gut!', released: true }),
      ],
      studentId: 's1',
      now,
    });
    assert.deepEqual(ids(done), ['secret', 'shared']);
    assert.deepEqual([done[0].score, done[0].hasComment], [null, false]);
    assert.deepEqual([done[1].score, done[1].hasComment], [86, true]);
  });

  it('ignores answers of other students', () => {
    const { todo } = groupStudentTasks({
      tasks: [task('a', '2026-11-30')],
      submissions: [sub('a', 'submitted', { studentId: 's2' })],
      studentId: 's1',
      now,
    });
    assert.deepEqual(ids(todo), ['a']);
  });

  it('brings a task back when the lecturer asks for a revision', () => {
    const request = {
      id: 'r1',
      requestedAt: '2026-11-22T00:00:00Z',
      note: 'Bitte neu',
      dueAt: '2026-11-27T16:59:00Z',
      basedOnRevision: 1,
      status: 'open' as const,
      source: 'lecturer' as const,
    };
    const { todo, done } = groupStudentTasks({
      tasks: [task('a', '2026-11-11'), task('b', '2026-11-30')],
      submissions: [sub('a', 'graded', { score: 60, released: true, revisionRequests: [request] })],
      studentId: 's1',
      now,
    });
    assert.deepEqual(ids(todo), ['a', 'b']);
    assert.deepEqual([todo[0].isRevision, todo[0].isLate, todo[0].dueDate, todo[0].dueTime], [true, false, '2026-11-27', '23:59']);
    assert.deepEqual(done, []);
  });
});
