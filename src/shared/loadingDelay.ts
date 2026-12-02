export const DEFAULT_LOADING_DELAY_MS = 150;

export interface DelayedLoadingTransition {
  showLoader: boolean;
  scheduleTimer: boolean;
  delayMs: number;
}

/**
 * Pure state-transition rule for the anti-flash loading delay gate:
 * - When loading becomes false: hide immediately and cancel any timer.
 * - When loading is true and delayMs <= 0 (or already visible): show immediately.
 * - When loading is true and delayMs > 0 and not yet visible: keep hidden & schedule timer.
 */
export function computeDelayedLoadingTransition(
  loading: boolean,
  currentlyVisible: boolean,
  delayMs: number = DEFAULT_LOADING_DELAY_MS
): DelayedLoadingTransition {
  const safeDelay = Math.max(0, Math.floor(delayMs));
  if (!loading) {
    return { showLoader: false, scheduleTimer: false, delayMs: safeDelay };
  }
  if (currentlyVisible || safeDelay === 0) {
    return { showLoader: true, scheduleTimer: false, delayMs: safeDelay };
  }
  return { showLoader: false, scheduleTimer: true, delayMs: safeDelay };
}
