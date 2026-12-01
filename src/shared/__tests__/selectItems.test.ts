import test from 'node:test';
import assert from 'node:assert/strict';
import {
  firstEnabledIndex,
  jumpEnabledIndex,
  lastEnabledIndex,
  matchTypeAhead,
  nextEnabledIndex,
  normalise,
  parseOptionItems,
  previousEnabledIndex,
} from '../controls/selectItems.ts';

const SAMPLE = parseOptionItems([
  { value: 'a1', label: 'Anfänger A1', group: 'Stufen' },
  { value: 'a2', label: 'Aufbau A2', disabled: true, group: 'Stufen' },
  { value: 'b1', label: 'Brücke B1', group: 'Stufen' },
  { value: 'u1', label: 'Übung 1', group: 'Praxis' },
  { value: 'o1', label: 'Öffnen', group: 'Praxis' },
  { value: 'o2', label: 'Ordnen', disabled: true, group: 'Praxis' },
]).options;

test('normalise lowercases and strips diacritics', () => {
  assert.equal(normalise('  Übung  '), 'ubung');
  assert.equal(normalise('Äpfel & Öl'), 'apfel & ol');
});

test('parseOptionItems inserts group headers and ignores them in flat options', () => {
  const parsed = parseOptionItems([
    { value: '1', label: 'One', group: 'Alpha' },
    { value: '2', label: 'Two', group: 'Alpha' },
    { value: '3', label: 'Three', group: 'Beta' },
  ]);
  assert.equal(parsed.options.length, 3);
  assert.equal(parsed.entries.length, 5);
  assert.equal(parsed.entries[0].kind, 'group');
  assert.equal(parsed.entries[3].kind, 'group');
});

test('nextEnabledIndex and previousEnabledIndex skip disabled items and wrap around', () => {
  assert.equal(nextEnabledIndex(SAMPLE, 0), 2);
  assert.equal(nextEnabledIndex(SAMPLE, 4), 0);
  assert.equal(previousEnabledIndex(SAMPLE, 2), 0);
  assert.equal(previousEnabledIndex(SAMPLE, 0), 4);
});

test('firstEnabledIndex, lastEnabledIndex and jumpEnabledIndex handle disabled edges', () => {
  assert.equal(firstEnabledIndex(SAMPLE), 0);
  assert.equal(lastEnabledIndex(SAMPLE), 4);
  assert.equal(jumpEnabledIndex(SAMPLE, 0, 10), 4);
  assert.equal(jumpEnabledIndex(SAMPLE, 4, -10), 0);
});

test('matchTypeAhead matches accents, prefixes and repeated letters', () => {
  assert.equal(matchTypeAhead(SAMPLE, 'u', 0), 3);
  assert.equal(matchTypeAhead(SAMPLE, 'of', 0), 4);
  assert.equal(matchTypeAhead(SAMPLE, 'br', 0), 2);
  // Repeated letter cycles enabled items starting with "a" (index 1 is disabled)
  assert.equal(matchTypeAhead(SAMPLE, 'aa', 0), 0);
  // Disabled item "Ordnen" is skipped
  assert.equal(matchTypeAhead(SAMPLE, 'or', 0), -1);
});

test('empty list and all-disabled list return -1 safely', () => {
  assert.equal(nextEnabledIndex([], 0), -1);
  assert.equal(previousEnabledIndex([], 0), -1);
  assert.equal(matchTypeAhead([], 'a', 0), -1);
  const allDisabled = parseOptionItems([
    { value: 'x', label: 'X', disabled: true },
    { value: 'y', label: 'Y', disabled: true },
  ]).options;
  assert.equal(firstEnabledIndex(allDisabled), -1);
  assert.equal(nextEnabledIndex(allDisabled, 0), -1);
  assert.equal(matchTypeAhead(allDisabled, 'x', 0), -1);
});
