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

test('default timers work when setTimeout rejects any this other than the global (browser Illegal invocation)', async () => {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  // Browsers throw "Illegal invocation" when these are invoked as methods of another object.
  const strictSet = function (this: unknown, ...args: Parameters<typeof setTimeout>) {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    return realSet(...args);
  } as typeof setTimeout;
  const strictClear = function (this: unknown, id?: Parameters<typeof clearTimeout>[0]) {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    return realClear(id);
  } as typeof clearTimeout;
  globalThis.setTimeout = strictSet;
  globalThis.clearTimeout = strictClear;
  try {
    let saved = 0;
    const saver = createAutosaver({ delayMs: 1, save: async () => { saved++; return { revision: 1 }; } });
    saver.edit({ answer: 'x' }); // schedules through the default timers
    saver.edit({ answer: 'y' }); // reschedules, clearing the earlier timer
    await new Promise((resolve) => realSet(resolve, 30));
    assert.ok(saved >= 1, "the debounced save fired through the default timers");
    saver.dispose();
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  }
});
