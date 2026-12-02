import { useEffect, useState } from 'react';
import {
  computeDelayedLoadingTransition,
  DEFAULT_LOADING_DELAY_MS,
} from '../../shared/loadingDelay';

/**
 * Delays showing a loading indicator by `delayMs` (default 150ms) when loading starts
 * so sub-150ms responses never flicker, and clears immediately when loading ends.
 */
export function useDelayedLoading(
  loading: boolean,
  delayMs: number = DEFAULT_LOADING_DELAY_MS
): boolean {
  const [visible, setVisible] = useState<boolean>(() => loading && delayMs <= 0);

  useEffect(() => {
    const next = computeDelayedLoadingTransition(loading, visible, delayMs);

    if (!next.scheduleTimer) {
      setVisible(next.showLoader);
      return;
    }

    const timer = window.setTimeout(() => {
      setVisible(true);
    }, next.delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [loading, delayMs, visible]);

  return visible;
}
