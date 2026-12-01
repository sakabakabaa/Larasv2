import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDisplayDate,
  formatTime,
  parseTypedDate,
  parseTypedTime,
} from '../controls/dateFormat.ts';

test('formatDisplayDate renders Indonesian and English formats without TZ shift', () => {
  assert.equal(formatDisplayDate('2026-12-01', 'id'), '01 Des 2026');
  assert.equal(formatDisplayDate('2026-12-01', 'en'), 'Dec 1, 2026');
  assert.equal(formatDisplayDate('bad', 'en'), '');
});

test('parseTypedDate respects locale day-first vs month-first and display formats', () => {
  assert.equal(parseTypedDate('2026-12-01', 'id'), '2026-12-01');
  assert.equal(parseTypedDate('01/12/2026', 'id'), '2026-12-01');
  assert.equal(parseTypedDate('01-12-2026', 'id'), '2026-12-01');
  assert.equal(parseTypedDate('01 Des 2026', 'id'), '2026-12-01');

  assert.equal(parseTypedDate('12/1/2026', 'en'), '2026-12-01');
  assert.equal(parseTypedDate('Dec 1, 2026', 'en'), '2026-12-01');
  assert.equal(parseTypedDate('31/02/2026', 'id'), null);
  assert.equal(parseTypedDate('hello', 'en'), null);
});

test('formatTime and parseTypedTime handle 24h and 12h formats', () => {
  assert.equal(formatTime('14:05', false), '14:05');
  assert.equal(formatTime('14:05', true), '2:05 PM');
  assert.equal(formatTime('00:30', true), '12:30 AM');
  assert.equal(parseTypedTime('9:5'), '09:05');
  assert.equal(parseTypedTime('2:30 pm'), '14:30');
  assert.equal(parseTypedTime('12:00 am'), '00:00');
  assert.equal(parseTypedTime('12:00 pm'), '12:00');
  assert.equal(parseTypedTime('25:00'), null);
});
