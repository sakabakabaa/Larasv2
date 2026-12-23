import test from 'node:test';
import assert from 'node:assert/strict';
import {
  answersEqual,
  flushAutosaverBeforeDispose,
  shouldAdoptServerRevision,
} from '../liveSessionRevision.ts';
import { createAutosaver } from '../../utils/autosave.ts';

test('answersEqual compares objects canonically regardless of key order or undefined fields', () => {
  assert.equal(
    answersEqual({ a: 'hi', b: 'ok' }, { b: 'ok', a: 'hi' }),
    true
  );
  assert.equal(
    answersEqual({ a: 'hi', b: undefined }, { a: 'hi' }),
    true
  );
  assert.equal(
    answersEqual({ a: { x: 1, y: 2 } }, { a: { y: 2, x: 1 } }),
    true
  );
  assert.equal(answersEqual({ a: 'old' }, { a: 'new' }), false);
  assert.equal(answersEqual({ a: ['1', '2'] }, { a: ['2', '1'] }), false);
});

test('shouldAdoptServerRevision refuses newer revision while local edits are pending', () => {
  assert.equal(
    shouldAdoptServerRevision({
      localRevision: 1,
      serverRevision: 2,
      hasPendingSave: true,
      localAnswers: { q1: 'same' },
      serverAnswers: { q1: 'same' },
    }),
    false
  );
});

test('shouldAdoptServerRevision refuses newer revision when local answers differ from server', () => {
  assert.equal(
    shouldAdoptServerRevision({
      localRevision: 1,
      serverRevision: 2,
      hasPendingSave: false,
      localAnswers: { q1: 'tab-a-draft' },
      serverAnswers: { q1: 'tab-b-saved' },
    }),
    false
  );
});

test('shouldAdoptServerRevision refuses invalid or older server revision', () => {
  assert.equal(
    shouldAdoptServerRevision({
      localRevision: 3,
      serverRevision: 2,
      hasPendingSave: false,
      localAnswers: { q1: 'same' },
      serverAnswers: { q1: 'same' },
    }),
    false
  );
  assert.equal(
    shouldAdoptServerRevision({
      localRevision: 1,
      serverRevision: undefined,
      hasPendingSave: false,
      localAnswers: { q1: 'same' },
      serverAnswers: { q1: 'same' },
    }),
    false
  );
  assert.equal(
    shouldAdoptServerRevision({
      localRevision: 2,
      serverRevision: 2,
      hasPendingSave: false,
      localAnswers: { q1: 'same' },
      serverAnswers: { q1: 'same' },
    }),
    false
  );
});

test('shouldAdoptServerRevision adopts newer revision only when clean and answers match', () => {
  assert.equal(
    shouldAdoptServerRevision({
      localRevision: 1,
      serverRevision: 2,
      hasPendingSave: false,
      localAnswers: { q1: 'same', q2: 'x' },
      serverAnswers: { q2: 'x', q1: 'same' },
    }),
    true
  );
});

test('flushAutosaverBeforeDispose flushes pending edit immediately and does not retry after dispose', async () => {
  const calls: Array<Record<string, unknown>> = [];
  const scheduled: Array<() => void> = [];
  const saver = createAutosaver({
    delayMs: 5000,
    timers: {
      set: ((fn: () => void) => {
        scheduled.push(fn);
        return scheduled.length as unknown as ReturnType<typeof setTimeout>;
      }) as typeof setTimeout,
      clear: (() => {}) as typeof clearTimeout,
    },
    save: async (payload) => {
      calls.push(payload.answers);
      throw new TypeError('network error');
    },
  });

  saver.edit({ q1: 'unsaved-before-unmount' });
  const beforeScheduledCount = scheduled.length;
  flushAutosaverBeforeDispose(saver);

  // Flush must trigger save immediately before dispose prevents further timers.
  assert.deepEqual(calls, [{ q1: 'unsaved-before-unmount' }]);
  await new Promise((resolve) => setImmediate(resolve));
  // The failed save may have asked for a retry; after dispose that retry must do nothing.
  scheduled.slice(beforeScheduledCount).forEach((fn) => fn());
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls.length, 1);
});

test('flushAutosaverBeforeDispose still sends an edit made while another save is in flight', async () => {
  const calls: Array<Record<string, unknown>> = [];
  let finishFirst: () => void = () => {};
  const saver = createAutosaver({
    delayMs: 5000,
    save: async (payload) => {
      calls.push(payload.answers);
      if (calls.length === 1) await new Promise<void>((resolve) => { finishFirst = resolve; });
      return { revision: calls.length };
    },
  });
  saver.edit({ q1: 'first' });
  void saver.flush();
  saver.edit({ q1: 'latest' });
  flushAutosaverBeforeDispose(saver);
  finishFirst();
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls.at(-1), { q1: 'latest' });
});

test('flushAutosaverBeforeDispose does not call save when nothing is pending', () => {
  let called = 0;
  const saver = createAutosaver({
    delayMs: 100,
    save: async () => {
      called++;
      return { revision: 1 };
    },
  });
  flushAutosaverBeforeDispose(saver);
  assert.equal(called, 0);
});
