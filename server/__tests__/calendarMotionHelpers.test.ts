import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCalendarNavDirection,
  getCalendarPeriodKey,
  getCalendarSlideOffsets,
  getCalendarViewZoom,
} from '../../src/shared/calendarMotionHelpers';

test('computeCalendarNavDirection resolves forward, backward, and neutral dates', () => {
  assert.equal(computeCalendarNavDirection('2026-11-20', '2026-11-27'), 1);
  assert.equal(computeCalendarNavDirection('2026-11-27', '2026-11-20'), -1);
  assert.equal(computeCalendarNavDirection('2026-11-27', '2026-11-27'), 0);
  assert.equal(computeCalendarNavDirection('', '2026-11-27'), 0);
});

test('getCalendarSlideOffsets returns opposing horizontal vectors and zeroes under reduced motion', () => {
  const forward = getCalendarSlideOffsets(1, false, 24);
  assert.ok(forward.enterX > 0);
  assert.ok(forward.exitX < 0);

  const backward = getCalendarSlideOffsets(-1, false, 24);
  assert.ok(backward.enterX < 0);
  assert.ok(backward.exitX > 0);

  assert.deepEqual(getCalendarSlideOffsets(0, false, 24), { enterX: 0, exitX: 0 });
  assert.deepEqual(getCalendarSlideOffsets(1, true, 24), { enterX: 0, exitX: 0 });
  assert.deepEqual(getCalendarSlideOffsets(-1, true, 24), { enterX: 0, exitX: 0 });
});

test('getCalendarViewZoom drills in from month to week/day and zooms out in reverse', () => {
  const drillIn = getCalendarViewZoom('month', 'week', false);
  assert.ok(drillIn.enterScale < 1);
  assert.ok(drillIn.exitScale > 1);

  const zoomOut = getCalendarViewZoom('day', 'month', false);
  assert.ok(zoomOut.enterScale > 1);
  assert.ok(zoomOut.exitScale < 1);

  const toAgenda = getCalendarViewZoom('week', 'agenda', false);
  assert.equal(toAgenda.enterScale, 1);
  assert.ok(toAgenda.enterY > 0);

  const reduced = getCalendarViewZoom('month', 'day', true);
  assert.deepEqual(reduced, { enterScale: 1, exitScale: 1, enterY: 0, exitY: 0 });
});

test('getCalendarPeriodKey stays stable within the same week or month', () => {
  assert.equal(
    getCalendarPeriodKey('month', '2026-11-05'),
    getCalendarPeriodKey('month', '2026-11-27')
  );
  assert.notEqual(
    getCalendarPeriodKey('month', '2026-11-27'),
    getCalendarPeriodKey('month', '2026-12-01')
  );

  assert.equal(
    getCalendarPeriodKey('week', '2026-11-24', '2026-11-23'),
    getCalendarPeriodKey('week', '2026-11-26', '2026-11-23')
  );
  assert.notEqual(
    getCalendarPeriodKey('week', '2026-11-26', '2026-11-23'),
    getCalendarPeriodKey('week', '2026-12-01', '2026-11-30')
  );

  assert.notEqual(
    getCalendarPeriodKey('day', '2026-11-26'),
    getCalendarPeriodKey('day', '2026-11-27')
  );
});
