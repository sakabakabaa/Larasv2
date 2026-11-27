import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeUnseenDelta,
  getBubbleLaunchConfig,
  getMobileSlideOffsets,
  isNearScrollBottom,
  shouldAnimateAppendedMessage,
} from '../../src/shared/chatMotionHelpers.ts';

test('getBubbleLaunchConfig returns directional iMessage vectors and honors reduced motion', () => {
  const own = getBubbleLaunchConfig('own', false);
  assert.equal(own.transformOrigin, 'bottom right');
  assert.ok(own.initialX > 0);
  assert.ok(own.initialY > 0);
  assert.ok(own.initialScale < 1);

  const incoming = getBubbleLaunchConfig('incoming', false);
  assert.equal(incoming.transformOrigin, 'bottom left');
  assert.ok(incoming.initialX < 0);
  assert.ok(incoming.initialY > 0);
  assert.ok(incoming.initialScale < 1);

  const reducedOwn = getBubbleLaunchConfig('own', true);
  assert.deepEqual(reducedOwn, {
    transformOrigin: 'bottom right',
    initialX: 0,
    initialY: 0,
    initialScale: 1,
  });

  const reducedIncoming = getBubbleLaunchConfig('incoming', true);
  assert.deepEqual(reducedIncoming, {
    transformOrigin: 'bottom left',
    initialX: 0,
    initialY: 0,
    initialScale: 1,
  });
});

test('isNearScrollBottom accurately detects bottom anchor vs scrolled-up state', () => {
  // Exactly at bottom
  assert.equal(
    isNearScrollBottom({ scrollTop: 600, clientHeight: 400, scrollHeight: 1000 }),
    true
  );
  // Within 84px threshold (60px away)
  assert.equal(
    isNearScrollBottom({ scrollTop: 540, clientHeight: 400, scrollHeight: 1000 }),
    true
  );
  // Scrolled up past threshold (150px away)
  assert.equal(
    isNearScrollBottom({ scrollTop: 450, clientHeight: 400, scrollHeight: 1000 }),
    false
  );
  // Content shorter than viewport -> always near bottom
  assert.equal(
    isNearScrollBottom({ scrollTop: 0, clientHeight: 500, scrollHeight: 300 }),
    true
  );
  // Defensive against NaN / Infinity
  assert.equal(
    isNearScrollBottom({ scrollTop: Number.NaN, clientHeight: 400, scrollHeight: 1000 }),
    true
  );
});

test('shouldAnimateAppendedMessage skips hydrated history and animates newly appended IDs', () => {
  const hydrated = new Set(['m-1', 'm-2', 'm-3']);
  assert.equal(shouldAnimateAppendedMessage('m-1', hydrated), false);
  assert.equal(shouldAnimateAppendedMessage('m-3', hydrated), false);
  assert.equal(shouldAnimateAppendedMessage('m-4', hydrated), true);
  assert.equal(shouldAnimateAppendedMessage('', hydrated), false);
});

test('computeUnseenDelta counts only incoming messages received while scrolled up', () => {
  // User is scrolled up and 2 counterpart messages arrive
  assert.equal(computeUnseenDelta(10, 12, false, false), 2);
  // User is already at bottom -> 0 unseen
  assert.equal(computeUnseenDelta(10, 12, true, false), 0);
  // User sent their own message -> 0 unseen (scroll snaps down)
  assert.equal(computeUnseenDelta(10, 11, false, true), 0);
  // No new messages -> 0 unseen
  assert.equal(computeUnseenDelta(10, 10, false, false), 0);
  assert.equal(computeUnseenDelta(10, 8, false, false), 0);
});

test('getMobileSlideOffsets returns opposing push/pop vectors and zero under reduced motion', () => {
  assert.deepEqual(getMobileSlideOffsets(1, false), { enterX: '24%', exitX: '-12%' });
  assert.deepEqual(getMobileSlideOffsets(-1, false), { enterX: '-12%', exitX: '24%' });
  assert.deepEqual(getMobileSlideOffsets(1, true), { enterX: 0, exitX: 0 });
  assert.deepEqual(getMobileSlideOffsets(-1, true), { enterX: 0, exitX: 0 });
});
