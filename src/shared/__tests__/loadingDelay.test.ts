import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeDelayedLoadingTransition,
  DEFAULT_LOADING_DELAY_MS,
} from '../loadingDelay';

describe('computeDelayedLoadingTransition', () => {
  it('schedules a timer on initial delayed load', () => {
    assert.deepEqual(computeDelayedLoadingTransition(true, false), {
      showLoader: false,
      scheduleTimer: true,
      delayMs: DEFAULT_LOADING_DELAY_MS,
    });
  });

  it('shows immediately when delayMs is zero or negative', () => {
    assert.deepEqual(computeDelayedLoadingTransition(true, false, 0), {
      showLoader: true,
      scheduleTimer: false,
      delayMs: 0,
    });
    assert.deepEqual(computeDelayedLoadingTransition(true, false, -20), {
      showLoader: true,
      scheduleTimer: false,
      delayMs: 0,
    });
  });

  it('stays visible without rescheduling when already visible', () => {
    assert.deepEqual(computeDelayedLoadingTransition(true, true, 150), {
      showLoader: true,
      scheduleTimer: false,
      delayMs: 150,
    });
  });

  it('hides immediately when loading finishes', () => {
    assert.deepEqual(computeDelayedLoadingTransition(false, true, 150), {
      showLoader: false,
      scheduleTimer: false,
      delayMs: 150,
    });
  });
});
