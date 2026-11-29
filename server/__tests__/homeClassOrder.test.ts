import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareHomeClassSchedule,
  getHomeIsoDate,
  parseHomeStartMinutes,
} from '../../src/shared/homeCountdown.ts';

test('parseHomeStartMinutes reads 12h, 24h and naive ISO start times', () => {
  assert.equal(parseHomeStartMinutes('09:45 AM'), 9 * 60 + 45);
  assert.equal(parseHomeStartMinutes('12:30 PM'), 12 * 60 + 30);
  assert.equal(parseHomeStartMinutes('12:05 AM'), 5);
  assert.equal(parseHomeStartMinutes('1:30 PM'), 13 * 60 + 30);
  assert.equal(parseHomeStartMinutes('14:05'), 14 * 60 + 5);
  assert.equal(parseHomeStartMinutes('2026-11-29T09:45:00'), 9 * 60 + 45);
  assert.equal(parseHomeStartMinutes(''), null);
  assert.equal(parseHomeStartMinutes(null), null);
  assert.equal(parseHomeStartMinutes('soon'), null);
});

test('same-day classes sort by start time, not array order', () => {
  const later = { scheduledDate: '2026-11-29', startTime: '12:30 PM', title: 'QA later' };
  const sooner = { scheduledDate: '2026-11-29', startTime: '09:45 AM', title: 'QA soon' };
  const sessions = [later, sooner];
  sessions.sort(compareHomeClassSchedule);
  assert.deepEqual(
    sessions.map((s) => s.title),
    ['QA soon', 'QA later']
  );
});

test('scheduled date decides before start time, and unreadable times sort last', () => {
  const sessions = [
    { scheduledDate: '2026-11-30', startTime: '08:00 AM', title: 'tomorrow' },
    { scheduledDate: '2026-11-29', startTime: null, title: 'today unknown time' },
    { scheduledDate: '2026-11-29', startTime: '03:00 PM', title: 'today afternoon' },
    { scheduledDate: '2026-11-29', startTime: '09:00 AM', title: 'today morning' },
  ];
  sessions.sort(compareHomeClassSchedule);
  assert.deepEqual(
    sessions.map((s) => s.title),
    ['today morning', 'today afternoon', 'today unknown time', 'tomorrow']
  );
});

test('getHomeIsoDate uses the Jakarta calendar day, not UTC', () => {
  // 2026-11-28 18:30 UTC is already 2026-11-29 01:30 in Jakarta (UTC+7).
  assert.equal(getHomeIsoDate(new Date('2026-11-28T18:30:00Z')), '2026-11-29');
  // 2026-11-29 16:59 UTC is still 2026-11-29 23:59 in Jakarta.
  assert.equal(getHomeIsoDate(new Date('2026-11-29T16:59:00Z')), '2026-11-29');
  // 2026-11-29 17:00 UTC is 2026-11-30 00:00 in Jakarta.
  assert.equal(getHomeIsoDate(new Date('2026-11-29T17:00:00Z')), '2026-11-30');
});
