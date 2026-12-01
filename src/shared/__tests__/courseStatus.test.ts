import test from 'node:test';
import assert from 'node:assert/strict';
import { getCourseStatus } from '../courseStatus';
import type { CourseSection } from '../../types/lms';

function makeSection(week: number, date?: string): CourseSection {
  return {
    id: `sec-${week}`,
    week,
    date,
    title: `Week ${week}`,
    topic: `Topic ${week}`,
    cpmkCodes: [],
    learningActivity: '',
    assessmentNote: '',
  };
}

test('getCourseStatus: archivedAt takes priority over active term and future plan dates', () => {
  const status = getCourseStatus({
    course: {
      archivedAt: '2026-10-15T08:00:00.000Z',
      sections: [makeSection(1, '2026-11-20')],
    },
    term: { endDate: '2026-12-30' },
    today: '2026-10-20',
  });
  assert.equal(status, 'archived');
});

test('getCourseStatus: term endDate applies 14-day grace window accurately', () => {
  const course = { archivedAt: null, sections: [makeSection(1, '2026-09-01')] };
  const term = { endDate: '2026-12-01' };

  // Day 0 (endDate itself) -> current
  assert.equal(getCourseStatus({ course, term, today: '2026-12-01' }), 'current');
  // Day 14 (inclusive grace) -> current
  assert.equal(getCourseStatus({ course, term, today: '2026-12-15' }), 'current');
  // Day 15 (past grace) -> past
  assert.equal(getCourseStatus({ course, term, today: '2026-12-16' }), 'past');
});

test('getCourseStatus: falls back to latest dated weekly plan row when no term is linked', () => {
  const course = {
    archivedAt: null,
    sections: [
      makeSection(1, '2026-09-01'),
      makeSection(2, undefined),
      makeSection(3, '2026-10-01'),
    ],
  };

  assert.equal(getCourseStatus({ course, term: null, today: '2026-10-15' }), 'current');
  assert.equal(getCourseStatus({ course, term: null, today: '2026-10-16' }), 'past');
});

test('getCourseStatus: course with no term and no plan dates stays current', () => {
  const course = {
    archivedAt: null,
    sections: [makeSection(1), makeSection(2)],
  };

  assert.equal(getCourseStatus({ course, term: null, today: '2026-12-01' }), 'current');
});

test('getCourseStatus: term endDate takes precedence over earlier plan dates', () => {
  const course = {
    archivedAt: null,
    sections: [makeSection(1, '2026-08-01')],
  };
  const term = { endDate: '2026-12-20' };

  assert.equal(getCourseStatus({ course, term, today: '2026-10-01' }), 'current');
});
