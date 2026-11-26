import test from 'node:test';
import assert from 'node:assert/strict';
import { diffRpsSections } from '../rpsDiff.ts';

test('RPS diff reports changed, added, and removed sections', () => {
  const one = { id: 'one', week: 1, title: 'A', topic: '', cpmkCodes: [], learningActivity: '', assessmentNote: '' };
  const changed = { ...one, title: 'B' };
  const added = { ...one, id: 'two' };
  assert.deepEqual(diffRpsSections([one], [changed, added]), [
    { id: 'one', before: one, after: changed },
    { id: 'two', after: added },
  ]);
  assert.deepEqual(diffRpsSections([one], []), [{ id: 'one', before: one }]);
});
