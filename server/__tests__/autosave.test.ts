import test from 'node:test';
import assert from 'node:assert/strict';
import { createAutosaver } from '../../src/utils/autosave.ts';

test('a changed answer after a lost response replays the old payload before using a fresh request id', async () => {
  let id = 0;
  let calls = 0;
  const seen: Array<{ requestId: string; answers: Record<string, unknown>; baseRevision: number }> = [];
  const saver = createAutosaver({
    delayMs: 1,
    requestId: () => `request-${++id}`,
    save: async (payload) => {
      seen.push({ requestId: payload.requestId, answers: payload.answers, baseRevision: payload.baseRevision });
      calls++;
      if (calls === 1) throw new TypeError('response lost');
      return { revision: calls };
    },
  });
  saver.edit({ answer: 'first' });
  assert.equal(await saver.flush(), false);
  saver.edit({ answer: 'second' });
  assert.equal(await saver.flush(), true);
  assert.equal(await saver.flush(), true);
  assert.deepEqual(seen, [
    { requestId: 'request-1', answers: { answer: 'first' }, baseRevision: 0 },
    { requestId: 'request-1', answers: { answer: 'first' }, baseRevision: 0 },
    { requestId: 'request-2', answers: { answer: 'second' }, baseRevision: 2 },
  ]);
  saver.dispose();
});
