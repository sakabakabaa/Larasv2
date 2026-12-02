import React, { useEffect, useState } from 'react';
import {
  computeDelayedLoadingTransition,
  DEFAULT_SKELETON_DELAY_MS,
} from '../../../shared/skeletonRouting';

/**
 * Delays showing a skeleton by `delayMs` (default 150ms) when loading starts
 * so sub-150ms responses never flicker, and clears immediately when loading ends.
 */
export function useDelayedLoading(
  loading: boolean,
  delayMs: number = DEFAULT_SKELETON_DELAY_MS
): boolean {
  const [visible, setVisible] = useState<boolean>(() => loading && delayMs <= 0);

  useEffect(() => {
    const next = computeDelayedLoadingTransition(loading, visible, delayMs);

    if (!next.scheduleTimer) {
      setVisible(next.showSkeleton);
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

export interface DelayedSkeletonGateProps {
  loading: boolean;
  delayMs?: number;
  minHeightClass?: string;
  label?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Wraps a skeleton region so that during the initial 150ms grace window
 * layout height is quietly reserved on the canvas without flashing placeholders.
 */
export const DelayedSkeletonGate: React.FC<DelayedSkeletonGateProps> = ({
  loading,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  minHeightClass = 'min-h-[240px]',
  label,
  className = '',
  children,
}) => {
  const showSkeleton = useDelayedLoading(loading, delayMs);

  if (!loading) return null;

  if (!showSkeleton) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={label}
        className={`${minHeightClass} ${className}`}
      >
        {label ? <span className="sr-only">{label}</span> : null}
      </div>
    );
  }

  return <>{children}</>;
};
