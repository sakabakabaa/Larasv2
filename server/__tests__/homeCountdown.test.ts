import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeHomeLiveCountdown,
  type HomeLiveClassInput,
} from '../../src/shared/homeCountdown.ts';

const MIN = 60_000;

const baseClass: HomeLiveClassInput = {
  date: '2026-11-28',
  startTime: '10:00',
  checkInOpenTime: '09:45',
  checkInCloseTime: '10:15',
  endTime: '11:30',
  status: 'scheduled',
};

test('phases progress cleanly across before_checkin -> checkin_open -> running -> ended as now advances', () => {
  // 09:00 WIB = 02:00Z -> 45 min before check-in opens (09:45 WIB)
  const before = computeHomeLiveCountdown({
    now: new Date('2026-11-28T02:00:00Z'),
    nextLiveClass: baseClass,
  });
  assert.deepEqual(before, {
    phase: 'before_checkin',
    targetMs: 45 * MIN,
    progressPct: 0,
  });

  // 09:45 WIB = 02:45Z -> exact moment check-in opens (30 min until close at 10:15 WIB)
  const openStart = computeHomeLiveCountdown({
    now: new Date('2026-11-28T02:45:00Z'),
    nextLiveClass: baseClass,
  });
  assert.deepEqual(openStart, {
    phase: 'checkin_open',
    targetMs: 30 * MIN,
    progressPct: 0,
  });

  // 10:00 WIB = 03:00Z -> halfway through check-in window (15 min until close)
  const openMid = computeHomeLiveCountdown({
    now: new Date('2026-11-28T03:00:00Z'),
    nextLiveClass: baseClass,
  });
  assert.deepEqual(openMid, {
    phase: 'checkin_open',
    targetMs: 15 * MIN,
    progressPct: 50,
  });

  // 10:15 WIB = 03:15Z -> check-in closed, class running (75 min left; 15/90 = 17%)
  const runningAfterClose = computeHomeLiveCountdown({
    now: new Date('2026-11-28T03:15:00Z'),
    nextLiveClass: baseClass,
  });
  assert.deepEqual(runningAfterClose, {
    phase: 'running',
    targetMs: 75 * MIN,
    progressPct: 17,
  });

  // 10:45 WIB = 03:45Z -> halfway through class (45/90 = 50%)
  const runningMid = computeHomeLiveCountdown({
    now: new Date('2026-11-28T03:45:00Z'),
    nextLiveClass: baseClass,
  });
  assert.deepEqual(runningMid, {
    phase: 'running',
    targetMs: 45 * MIN,
    progressPct: 50,
  });

  // 11:30 WIB = 04:30Z -> class ended (no targetMs, no progressPct)
  const ended = computeHomeLiveCountdown({
    now: new Date('2026-11-28T04:30:00Z'),
    nextLiveClass: baseClass,
  });
  assert.deepEqual(ended, { phase: 'ended' });
  assert.equal('targetMs' in ended, false);
  assert.equal('progressPct' in ended, false);
});

test('completed and cancelled classes return no target and no progress', () => {
  const cancelled = computeHomeLiveCountdown({
    now: new Date('2026-11-28T02:00:00Z'),
    nextLiveClass: { ...baseClass, status: 'cancelled' },
  });
  assert.deepEqual(cancelled, { phase: 'cancelled' });
  assert.equal('targetMs' in cancelled, false);
  assert.equal('progressPct' in cancelled, false);

  const completed = computeHomeLiveCountdown({
    now: new Date('2026-11-28T02:00:00Z'),
    nextLiveClass: { ...baseClass, status: 'completed' },
  });
  assert.deepEqual(completed, { phase: 'ended' });
  assert.equal('targetMs' in completed, false);
  assert.equal('progressPct' in completed, false);
});

test('missing check-in close and end times default to start + 15m and start + 90m; missing/invalid start returns none', () => {
  const minimal: HomeLiveClassInput = {
    date: '2026-11-28',
    startTime: '14:00', // 07:00Z
    status: 'live',
  };

  // 14:05 WIB = 07:05Z -> check-in open (13:45–14:15 WIB), 10 min left, 20/30 = 67%
  const inCheckin = computeHomeLiveCountdown({
    now: new Date('2026-11-28T07:05:00Z'),
    nextLiveClass: minimal,
  });
  assert.deepEqual(inCheckin, {
    phase: 'checkin_open',
    targetMs: 10 * MIN,
    progressPct: 67,
  });

  // 15:00 WIB = 08:00Z -> running until 15:30 WIB (30 min left, 60/90 = 67%)
  const running = computeHomeLiveCountdown({
    now: new Date('2026-11-28T08:00:00Z'),
    nextLiveClass: minimal,
  });
  assert.deepEqual(running, {
    phase: 'running',
    targetMs: 30 * MIN,
    progressPct: 67,
  });

  // Missing or invalid start time returns none
  assert.deepEqual(
    computeHomeLiveCountdown({
      now: new Date('2026-11-28T07:00:00Z'),
      nextLiveClass: { date: '2026-11-28', startTime: '', status: 'scheduled' },
    }),
    { phase: 'none' }
  );

  assert.deepEqual(
    computeHomeLiveCountdown({
      now: new Date('2026-11-28T07:00:00Z'),
      nextLiveClass: { date: '2026-11-28', startTime: '25:99', status: 'live' },
    }),
    { phase: 'none' }
  );

  assert.deepEqual(
    computeHomeLiveCountdown({
      now: new Date('2026-11-28T07:00:00Z'),
      nextLiveClass: { date: '2026-02-30', startTime: '10:00', status: 'scheduled' },
    }),
    { phase: 'none' }
  );
});

test('no live class falls back to future assignment_deadline or none', () => {
  const futureDue = computeHomeLiveCountdown({
    now: new Date('2026-11-28T03:00:00Z'), // 10:00 WIB
    nextLiveClass: null,
    nextAssignment: { dueDate: '2026-11-28', dueTime: '12:00' }, // 05:00Z
  });
  assert.deepEqual(futureDue, {
    phase: 'assignment_deadline',
    targetMs: 2 * 60 * MIN,
  });
  assert.equal('progressPct' in futureDue, false);

  const pastDue = computeHomeLiveCountdown({
    now: new Date('2026-11-28T06:00:00Z'), // 13:00 WIB
    nextLiveClass: null,
    nextAssignment: { dueDate: '2026-11-28', dueTime: '12:00' },
  });
  assert.deepEqual(pastDue, { phase: 'none' });

  const nothing = computeHomeLiveCountdown({
    now: new Date('2026-11-28T03:00:00Z'),
    nextLiveClass: null,
    nextAssignment: null,
  });
  assert.deepEqual(nothing, { phase: 'none' });
});

test('handles midnight day boundary in Asia/Jakarta for both late-night and post-midnight classes', () => {
  // Class starts 23:50 WIB on 2026-11-28 (16:50Z); default check-in close 00:05 WIB next day, end 01:20 WIB next day
  const lateClass: HomeLiveClassInput = {
    date: '2026-11-28',
    startTime: '23:50',
    status: 'live',
  };

  // 00:00 WIB on 2026-11-29 = 17:00Z -> still inside check-in window (5 min until 00:05 WIB)
  const atMidnight = computeHomeLiveCountdown({
    now: new Date('2026-11-28T17:00:00Z'),
    nextLiveClass: lateClass,
  });
  assert.deepEqual(atMidnight, {
    phase: 'checkin_open',
    targetMs: 5 * MIN,
    progressPct: 83, // 25 / 30 = 83.33 -> 83
  });

  // 00:35 WIB on 2026-11-29 = 17:35Z -> running (45 min left, 45/90 = 50%)
  const afterMidnight = computeHomeLiveCountdown({
    now: new Date('2026-11-28T17:35:00Z'),
    nextLiveClass: lateClass,
  });
  assert.deepEqual(afterMidnight, {
    phase: 'running',
    targetMs: 45 * MIN,
    progressPct: 50,
  });

  // Explicit time-of-day crossing midnight backward (check-in opens 23:50 prev day for 00:05 class)
  const earlyClass: HomeLiveClassInput = {
    date: '2026-11-29',
    startTime: '00:05',
    checkInOpenTime: '23:50',
    checkInCloseTime: '00:20',
    endTime: '01:35',
    status: 'scheduled',
  };
  // 23:55 WIB on 2026-11-28 = 16:55Z -> check-in open (25 min left, 5/30 = 17%)
  const preMidnightCheckin = computeHomeLiveCountdown({
    now: new Date('2026-11-28T16:55:00Z'),
    nextLiveClass: earlyClass,
  });
  assert.deepEqual(preMidnightCheckin, {
    phase: 'checkin_open',
    targetMs: 25 * MIN,
    progressPct: 17,
  });
});

test('clamps progressPct to 0-100 when check-in closes before class start', () => {
  const earlyCloseClass: HomeLiveClassInput = {
    date: '2026-11-28',
    startTime: '10:00',
    checkInOpenTime: '09:45',
    checkInCloseTime: '09:55',
    endTime: '11:30',
    status: 'live',
  };

  // 09:57 WIB = 02:57Z -> after check-in close, 3 min before class start -> running with progress clamped to 0
  const result = computeHomeLiveCountdown({
    now: new Date('2026-11-28T02:57:00Z'),
    nextLiveClass: earlyCloseClass,
  });
  assert.deepEqual(result, {
    phase: 'running',
    targetMs: 93 * MIN,
    progressPct: 0,
  });
});

test('always interprets class times in Asia/Jakarta regardless of process TZ', () => {
  const prevTz = process.env.TZ;
  try {
    process.env.TZ = 'America/Los_Angeles';
    const resultLa = computeHomeLiveCountdown({
      now: new Date('2026-11-28T03:00:00Z'), // 10:00 WIB
      nextLiveClass: baseClass,
    });
    process.env.TZ = 'UTC';
    const resultUtc = computeHomeLiveCountdown({
      now: new Date('2026-11-28T03:00:00Z'),
      nextLiveClass: baseClass,
    });
    assert.deepEqual(resultLa, resultUtc);
    assert.deepEqual(resultLa, {
      phase: 'checkin_open',
      targetMs: 15 * MIN,
      progressPct: 50,
    });
  } finally {
    if (prevTz === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = prevTz;
    }
  }
});
