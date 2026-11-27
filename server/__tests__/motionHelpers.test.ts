import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampProgressPercent,
  getPaneSlideOffset,
  getPopoverOrigin,
  getStaggerDelay,
  parseMotionPreference,
  resolvePanelDurationMs,
  resolveReducedMotion,
} from '../../src/shared/motionHelpers';

test('parseMotionPreference accepts valid modes and defaults safely to system', () => {
  assert.equal(parseMotionPreference('system'), 'system');
  assert.equal(parseMotionPreference('full'), 'full');
  assert.equal(parseMotionPreference('reduced'), 'reduced');
  assert.equal(parseMotionPreference('invalid'), 'system');
  assert.equal(parseMotionPreference(null), 'system');
  assert.equal(parseMotionPreference(undefined), 'system');
});

test('resolveReducedMotion honors explicit overrides and falls back to OS preference', () => {
  assert.equal(resolveReducedMotion('reduced', false), true);
  assert.equal(resolveReducedMotion('reduced', true), true);
  assert.equal(resolveReducedMotion('full', true), false);
  assert.equal(resolveReducedMotion('full', false), false);
  assert.equal(resolveReducedMotion('system', true), true);
  assert.equal(resolveReducedMotion('system', false), false);
});

test('getStaggerDelay grows monotonically and caps at max delay', () => {
  assert.equal(getStaggerDelay(0), 0);
  assert.equal(getStaggerDelay(-3), 0);
  assert.equal(getStaggerDelay(Number.NaN), 0);
  assert.ok(Math.abs(getStaggerDelay(2, 0.03, 0.18) - 0.06) < 1e-9);
  assert.equal(getStaggerDelay(20, 0.03, 0.18), 0.18);
  assert.equal(getStaggerDelay(100, 0.028, 0.18), 0.18);
});

test('clampProgressPercent clamps values into [0, 100]', () => {
  assert.equal(clampProgressPercent(-12), 0);
  assert.equal(clampProgressPercent(0), 0);
  assert.equal(clampProgressPercent(47.5), 47.5);
  assert.equal(clampProgressPercent(145), 100);
  assert.equal(clampProgressPercent(Number.NaN), 0);
});

test('getPaneSlideOffset returns directional offset and zeroes out under reduced motion', () => {
  assert.equal(getPaneSlideOffset('left', false), -12);
  assert.equal(getPaneSlideOffset('right', false), 12);
  assert.equal(getPaneSlideOffset('left', false, 16), -16);
  assert.equal(getPaneSlideOffset('right', false, 999), 40);
  assert.equal(getPaneSlideOffset('left', false, -5), -12);
  assert.equal(getPaneSlideOffset('left', true), 0);
  assert.equal(getPaneSlideOffset('right', true), 0);
});

test('getPopoverOrigin maps placements to trigger-aligned origins and lifts', () => {
  assert.deepEqual(getPopoverOrigin('bottom-right', false), {
    transformOrigin: 'top right',
    initialY: -5,
    initialScale: 0.96,
  });
  assert.deepEqual(getPopoverOrigin('top-left', false), {
    transformOrigin: 'bottom left',
    initialY: 5,
    initialScale: 0.96,
  });
  assert.deepEqual(getPopoverOrigin('top-center', true), {
    transformOrigin: 'bottom center',
    initialY: 0,
    initialScale: 1,
  });
});

test('resolvePanelDurationMs clamps normal durations and collapses to 80ms when reduced', () => {
  assert.equal(resolvePanelDurationMs(true, 200), 80);
  assert.equal(resolvePanelDurationMs(false, 200), 200);
  assert.equal(resolvePanelDurationMs(false, 40), 100);
  assert.equal(resolvePanelDurationMs(false, 900), 320);
  assert.equal(resolvePanelDurationMs(false, Number.NaN), 200);
});

