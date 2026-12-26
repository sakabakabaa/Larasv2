import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { AttendanceSession, LiveClassSession } from '../../types/lms';
import {
  buildWeekMeetings,
  findNextMeetingId,
  foldPastWeeks,
  getDateTileParts,
  relativeMeetingDay,
  type WeekMeeting,
} from '../weekMeetings';

const range = { startIso: '2026-12-21', endIso: '2026-12-27' };
const classA = {
  id: 'a',
  name: 'A',
  meeting: { daysOfWeek: [2], startTime: '13:00', endTime: '15:30', room: 'R.202' },
};
const classB = {
  id: 'b',
  name: 'B',
  meeting: { daysOfWeek: [4], startTime: '9:00 AM', endTime: '11:30 AM', room: 'R.204' },
};
const live = (over: Partial<LiveClassSession>) =>
  ({
    id: 'l1',
    scheduledDate: '2026-12-23',
    startTime: '10:00',
    durationMinutes: 60,
    status: 'scheduled',
    ...over,
  }) as LiveClassSession;
const att = (over: Partial<AttendanceSession>) =>
  ({ id: 'p1', date: '2026-12-22', records: {}, ...over }) as AttendanceSession;
const build = (over: Partial<Parameters<typeof buildWeekMeetings>[0]> = {}) =>
  buildWeekMeetings({
    week: 4,
    dateRange: range,
    isExamWeek: false,
    classes: [classA, classB],
    liveSessions: [],
    attendanceSessions: [],
    ...over,
  });
const brief = (ms: WeekMeeting[]) =>
  ms.map((m) => `${m.sectionName ?? '-'} ${m.dateIso} ${m.startTime ?? '?'}-${m.endTime ?? '?'}`);

describe('buildWeekMeetings', () => {
  it('turns the weekly class times into real dates of that week', () => {
    assert.deepEqual(brief(build()), ['A 2026-12-22 13:00-15:30', 'B 2026-12-24 09:00-11:30']);
    assert.equal(build()[0].room, 'R.202');
  });

  it('uses the real session of a class instead of its usual time', () => {
    assert.deepEqual(brief(build({ liveSessions: [live({ sectionId: 'a' })] })), [
      'A 2026-12-23 10:00-11:00',
      'B 2026-12-24 09:00-11:30',
    ]);
  });

  it('shows a session for everyone once', () => {
    assert.deepEqual(brief(build({ liveSessions: [live({ sectionId: null })] })), ['- 2026-12-23 10:00-11:00']);
  });

  it('does not show a cancelled class, nor the usual time in its place', () => {
    assert.deepEqual(brief(build({ classes: [classA], liveSessions: [live({ sectionId: 'a', status: 'cancelled' })] })), []);
  });

  it('takes the time of an attendance day from the class schedule only when the day matches', () => {
    assert.deepEqual(brief(build({ classes: [classA], attendanceSessions: [att({ sectionId: 'a' })] })), [
      'A 2026-12-22 13:00-15:30',
    ]);
    assert.deepEqual(
      brief(build({ classes: [classA], attendanceSessions: [att({ sectionId: 'a', date: '2026-12-25' })] })),
      ['A 2026-12-25 ?-?']
    );
  });

  it('does not repeat an attendance day that already has a live class', () => {
    assert.equal(
      build({
        classes: [classA],
        liveSessions: [live({ sectionId: 'a', scheduledDate: '2026-12-22' })],
        attendanceSessions: [att({ sectionId: 'a' })],
      }).length,
      1
    );
  });

  it('handles a class that meets on Sunday', () => {
    const sunday = { ...classA, meeting: { ...classA.meeting, daysOfWeek: [7] } };
    assert.deepEqual(brief(build({ classes: [sunday] })), ['A 2026-12-27 13:00-15:30']);
  });

  it('keeps a recorded attendance day when the live class that day was cancelled', () => {
    assert.deepEqual(
      build({
        classes: [classA],
        liveSessions: [live({ sectionId: 'a', scheduledDate: '2026-12-22', status: 'cancelled' })],
        attendanceSessions: [att({ sectionId: 'a' })],
      }).map((m) => m.id),
      ['att:p1']
    );
  });

  it('never invents dates: no week range or an exam week gives no usual class', () => {
    assert.deepEqual(build({ dateRange: null }), []);
    assert.deepEqual(build({ isExamWeek: true }), []);
    assert.equal(build({ isExamWeek: true, liveSessions: [live({ sectionId: 'a' })] }).length, 1);
  });
});

describe('findNextMeetingId', () => {
  const [a, b] = build();
  const noTime = { ...a, id: 'n', startTime: null, endTime: null };

  it('keeps a class as next until it ends, then moves on (Jakarta time)', () => {
    assert.equal(findNextMeetingId([b, a], new Date('2026-12-21T02:00:00Z')), a.id);
    assert.equal(findNextMeetingId([a, b], new Date('2026-12-22T08:29:00Z')), a.id); // 15:29 WIB
    assert.equal(findNextMeetingId([a, b], new Date('2026-12-22T08:30:00Z')), b.id); // 15:30 WIB
    assert.equal(findNextMeetingId([a, b], new Date('2026-12-26T00:00:00Z')), null);
  });

  it('counts a class without a time until the day is over', () => {
    assert.equal(findNextMeetingId([noTime], new Date('2026-12-22T16:59:00Z')), 'n');
    assert.equal(findNextMeetingId([noTime], new Date('2026-12-22T17:00:00Z')), null);
  });
});

describe('relativeMeetingDay', () => {
  it('names today and tomorrow, also across a month end', () => {
    assert.equal(relativeMeetingDay('2026-12-22', '2026-12-22'), 'today');
    assert.equal(relativeMeetingDay('2027-01-01', '2026-12-31'), 'tomorrow');
    assert.equal(relativeMeetingDay('2026-12-24', '2026-12-22'), null);
    assert.equal(relativeMeetingDay('2026-12-21', '2026-12-22'), null);
  });
});

describe('getDateTileParts', () => {
  it('shows the same day in every browser time zone', () => {
    const before = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      assert.deepEqual(getDateTileParts('2026-12-01', 'id'), { weekday: 'Sel', day: '1', month: 'Des' });
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  it('gives short names in the page language', () => {
    assert.deepEqual(getDateTileParts('2026-12-22', 'id'), { weekday: 'Sel', day: '22', month: 'Des' });
    assert.deepEqual(getDateTileParts('2026-12-22', 'en'), { weekday: 'Tue', day: '22', month: 'Dec' });
    assert.deepEqual(getDateTileParts('2026-12-22', 'de'), { weekday: 'Di', day: '22', month: 'Dez' });
    assert.equal(getDateTileParts('not a date', 'id'), null);
  });
});

describe('foldPastWeeks', () => {
  const w = (week: number, status: 'past' | 'current' | 'upcoming') => ({ week, status });

  it('folds two or more passed weeks before the rest', () => {
    const weeks = [w(1, 'past'), w(2, 'past'), w(3, 'current'), w(4, 'upcoming')];
    const { folded, visible } = foldPastWeeks(weeks);
    assert.deepEqual(folded.map((x) => x.week), [1, 2]);
    assert.deepEqual(visible.map((x) => x.week), [3, 4]);
  });

  it('does not fold a single week, or a semester that is over', () => {
    assert.equal(foldPastWeeks([w(1, 'past'), w(2, 'current')]).folded.length, 0);
    assert.equal(foldPastWeeks([w(1, 'past'), w(2, 'past')]).folded.length, 0);
  });
});
