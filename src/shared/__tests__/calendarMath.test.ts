import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysIso,
  addMonthsIso,
  compareIso,
  daysInMonth,
  isInRange,
  isValidIso,
  isoWeekday,
  monthGrid,
} from '../controls/calendarMath.ts';

test('leap years and isValidIso handle 2000, 1900, 2024 and 2025', () => {
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2025, 2), 28);
  assert.equal(daysInMonth(2000, 2), 29);
  assert.equal(daysInMonth(1900, 2), 28);
  assert.equal(isValidIso('2024-02-29'), true);
  assert.equal(isValidIso('2025-02-29'), false);
  assert.equal(isValidIso('2026-13-01'), false);
  assert.equal(isValidIso('not-a-date'), false);
});

test('addDaysIso and addMonthsIso handle month ends cleanly', () => {
  assert.equal(addDaysIso('2024-02-28', 1), '2024-02-29');
  assert.equal(addDaysIso('2025-02-28', 1), '2025-03-01');
  assert.equal(addDaysIso('2026-01-01', -1), '2025-12-31');
  assert.equal(addMonthsIso('2024-01-31', 1), '2024-02-29');
  assert.equal(addMonthsIso('2025-01-31', 1), '2025-02-28');
  assert.equal(addMonthsIso('2026-03-31', -1), '2026-02-28');
  assert.equal(addMonthsIso('2026-12-15', 2), '2027-02-15');
});

test('isoWeekday and monthGrid support Monday and Sunday week starts', () => {
  // 2026-12-01 is a Tuesday (2)
  assert.equal(isoWeekday('2026-12-01'), 2);
  const monGrid = monthGrid(2026, 12, 1);
  assert.equal(monGrid.length, 6);
  assert.equal(monGrid[0].length, 7);
  assert.equal(monGrid[0][0], '2026-11-30');
  assert.equal(monGrid[0][1], '2026-12-01');

  const sunGrid = monthGrid(2026, 12, 7);
  assert.equal(sunGrid[0][0], '2026-11-29');
  assert.equal(sunGrid[0][2], '2026-12-01');
});

test('compareIso and isInRange enforce min and max bounds', () => {
  assert.equal(compareIso('2026-12-01', '2026-12-02'), -1);
  assert.equal(compareIso('2026-12-01', '2026-12-01'), 0);
  assert.equal(isInRange('2026-12-05', '2026-12-01', '2026-12-10'), true);
  assert.equal(isInRange('2026-11-30', '2026-12-01', '2026-12-10'), false);
  assert.equal(isInRange('2026-12-11', '2026-12-01', '2026-12-10'), false);
  assert.equal(isInRange('invalid', '2026-12-01', '2026-12-10'), false);
});
