import test from 'node:test';
import assert from 'node:assert/strict';
import { greetingName } from '../../src/utils/formatters.ts';

test('greeting keeps the title and only the first real name', () => {
  assert.equal(greetingName('Dr. Elena Rostova'), 'Dr. Elena');
  assert.equal(greetingName('Prof. Dr. Budi Santoso'), 'Prof. Dr. Budi');
  assert.equal(greetingName('Maya Chen'), 'Maya');
  assert.equal(greetingName('Dr.'), 'Dr.');
  assert.equal(greetingName(''), 'User');
  assert.equal(greetingName(undefined), 'User');
});
