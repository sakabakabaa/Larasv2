import React, { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { DEFAULT_LOADING_DELAY_MS } from '../../shared/loadingDelay';
import { useDelayedLoading } from './useDelayedLoading';
import { MobileShellSkeleton, MobileSkeleton, type MobileSkeletonKind } from './MobileSkeleton';

export type LogoLoaderMode = 'bloom' | 'wave' | 'breathe';
export type LogoLoaderSize = 'sm' | 'md' | 'lg';

export interface LogoLoaderProps {
  /** Accessible status label (also shown softly below the mark when `showLabel` is true). */
  label?: string;
  /** Animation style from the LARAS logo loader spec. Default: 'bloom'. */
  mode?: LogoLoaderMode;
  /** Icon sizing: 'sm' (44px inline/drawer), 'md' (76px), 'lg' (104px full-screen). */
  size?: LogoLoaderSize;
  /** Cover the entire app, sidebar included. Only for app start: anywhere else it looks like a hard blink. */
  fullScreen?: boolean;
  /** Compact container for tabs, cards, drawers, or popovers. Without it the loader fills the page's content area. */
  embedded?: boolean;
  /** Render the subtle pulsing label below the SVG mark. Default: true. */
  showLabel?: boolean;
  /**
   * Anti-flash delay in milliseconds before showing the loader.
   * Defaults to 0 for app start and 150ms elsewhere, or 0 when it takes over from
   * another loader (page code downloaded, now its data loads), so the logo does not flicker.
   */
  delayMs?: number;
  /** Override container min-height class when needed (embedded mode). */
  minHeightClass?: string;
  className?: string;
  /**
   * Shape of the skeleton shown instead of the logo below the `lg` breakpoint.
   * Defaults to a generic page skeleton.
   */
  skeleton?: MobileSkeletonKind;
}

const SIZE_PX: Record<LogoLoaderSize, number> = {
  sm: 44,
  md: 76,
  lg: 104,
};

const HANDOVER_MS = 100;
let shownCount = 0;
let lastHiddenAt = -Infinity;
const takesOverFromAnotherLoader = () => shownCount > 0 || Date.now() - lastHiddenAt < HANDOVER_MS;

/**
 * Branded 4-petal animated LARAS logo loader.
 * Stays inside the content area, so the sidebar and top bar remain visible.
 * Only `fullScreen` (app start) covers the entire app.
 */
export const LogoLoader: React.FC<LogoLoaderProps> = ({
  label,
  mode = 'bloom',
  size,
  fullScreen = false,
  embedded = false,
  showLabel = true,
  delayMs,
  minHeightClass,
  className = '',
  skeleton = 'page',
}) => {
  const t = useT();
  const uid = useId().replace(/:/g, '');
  const isFullScreen = fullScreen;
  const [takesOver] = useState(takesOverFromAnotherLoader);
  const resolvedSize: LogoLoaderSize = size ?? (isFullScreen ? 'lg' : 'sm');
  const resolvedDelay = delayMs ?? (isFullScreen || takesOver ? 0 : DEFAULT_LOADING_DELAY_MS);
  const visible = useDelayedLoading(true, resolvedDelay);
  useEffect(() => {
    if (!visible) return;
    shownCount += 1;
    return () => {
      shownCount -= 1;
      lastHiddenAt = Date.now();
    };
  }, [visible]);
  const statusLabel = label ?? t('states.loading.default');

  const containerClass = isFullScreen
    ? `fixed inset-0 z-[100] w-screen h-dvh bg-[var(--bg-canvas)] text-[var(--text-ink)] hidden lg:flex items-center justify-center p-6 ${className}`
    : `w-full hidden lg:flex items-center justify-center ${
        minHeightClass ?? (embedded ? 'min-h-[180px] py-8' : 'min-h-[50vh]')
      } px-4 ${className}`;

  // Below `lg` the logo is replaced by a skeleton (app boot = full shell, pages/embeds = content only).
  const renderNode = (node: React.ReactElement, showSkeleton: boolean) => {
    const desktop =
      isFullScreen && typeof document !== 'undefined' && document.body
        ? createPortal(node, document.body)
        : node;
    let mobile: React.ReactNode;
    if (!showSkeleton) {
      mobile = (
        <div role="status" aria-busy="true" aria-label={statusLabel} className="lg:hidden">
          <span className="sr-only">{statusLabel}</span>
        </div>
      );
    } else if (fullScreen) {
      mobile =
        typeof document !== 'undefined' && document.body
          ? createPortal(<MobileShellSkeleton label={statusLabel} />, document.body)
          : null;
    } else {
      mobile = (
        <MobileSkeleton
          kind={skeleton}
          label={statusLabel}
          layout={embedded ? 'inline' : 'page'}
          className={className}
        />
      );
    }
    return (
      <>
        {mobile}
        {desktop}
      </>
    );
  };

  if (!visible) {
    return renderNode(
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={statusLabel}
        className={containerClass}
      >
        <span className="sr-only">{statusLabel}</span>
      </div>,
      !embedded
    );
  }

  const px = SIZE_PX[resolvedSize];
  const gradP1 = `${uid}-grad-p1`;
  const gradP2 = `${uid}-grad-p2`;
  const gradP3 = `${uid}-grad-p3`;
  const gradP4 = `${uid}-grad-p4`;
  const gradGloss = `${uid}-gloss`;

  return renderNode(
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={statusLabel}
      className={containerClass}
    >
      <div
        className={`laras-logo-loader laras-loader-mode-${mode}`}
        style={{ '--loader-size': `${px}px` } as React.CSSProperties}
      >
        <svg viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <defs>
            <linearGradient id={gradP1} x1="15%" y1="95%" x2="85%" y2="10%">
              <stop offset="0%" stopColor="#5c060d" />
              <stop offset="55%" stopColor="#b80c16" />
              <stop offset="100%" stopColor="#f21e24" />
            </linearGradient>
            <linearGradient id={gradP2} x1="10%" y1="90%" x2="90%" y2="10%">
              <stop offset="0%" stopColor="#d6121b" />
              <stop offset="60%" stopColor="#fa3d2b" />
              <stop offset="100%" stopColor="#ff7a52" />
            </linearGradient>
            <linearGradient id={gradP3} x1="0%" y1="80%" x2="100%" y2="20%">
              <stop offset="0%" stopColor="#9e0a16" />
              <stop offset="55%" stopColor="#e82321" />
              <stop offset="100%" stopColor="#ff714a" />
            </linearGradient>
            <linearGradient id={gradP4} x1="0%" y1="60%" x2="100%" y2="40%">
              <stop offset="0%" stopColor="#960915" />
              <stop offset="55%" stopColor="#ec2522" />
              <stop offset="100%" stopColor="#ff764e" />
            </linearGradient>
            <linearGradient id={gradGloss} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </linearGradient>
          </defs>

          <g className="laras-loader-petal laras-loader-petal-1">
            <path
              d="M 36 240 C 12 224, 2 204, 2 180 L 2 116 C 2 96, 12 84, 28 74 L 86 40 L 86 178 C 86 206, 68 224, 36 240 Z"
              fill={`url(#${gradP1})`}
            />
            <path
              d="M 2 132 C 2 98, 14 84, 30 74 L 86 40 L 86 92 C 52 108, 22 128, 2 162 Z"
              fill={`url(#${gradGloss})`}
            />
          </g>

          <g className="laras-loader-petal laras-loader-petal-2">
            <path
              d="M 98 2 C 154 18, 174 62, 166 98 C 158 134, 134 158, 98 178 Z"
              fill={`url(#${gradP2})`}
            />
            <path
              d="M 98 2 C 154 18, 174 62, 166 98 C 156 124, 140 140, 122 154 C 142 118, 146 64, 98 2 Z"
              fill={`url(#${gradGloss})`}
            />
          </g>

          <g className="laras-loader-petal laras-loader-petal-3">
            <path
              d="M 94 202 C 122 148, 186 128, 252 152 C 218 192, 162 184, 94 202 Z"
              fill={`url(#${gradP3})`}
            />
          </g>

          <g className="laras-loader-petal laras-loader-petal-4">
            <path
              d="M 38 240 C 110 192, 200 182, 256 254 C 190 246, 114 252, 38 240 Z"
              fill={`url(#${gradP4})`}
            />
          </g>
        </svg>

        {showLabel ? (
          <span
            className={`laras-loader-label ${
              resolvedSize === 'sm' ? 'text-[11px]' : 'text-[12px]'
            }`}
          >
            {statusLabel}
          </span>
        ) : (
          <span className="sr-only">{statusLabel}</span>
        )}
      </div>
    </div>,
    true
  );
};
