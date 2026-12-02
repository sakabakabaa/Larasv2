import React from 'react';
import { useT } from '../../../i18n';
import { DEFAULT_SKELETON_DELAY_MS } from '../../../shared/skeletonRouting';
import { useDelayedLoading } from './useDelayedLoading';

export type SkeletonTone = 'default' | 'subtle';
export type SkeletonRounded = 'none' | 'md' | 'lg' | 'xl' | '2xl' | 'full';

const ROUNDED_CLASS: Record<SkeletonRounded, string> = {
  none: 'rounded-none',
  md: 'rounded-md',
  lg: 'rounded-lg',
  xl: 'rounded-xl',
  '2xl': 'rounded-2xl',
  full: 'rounded-full',
};

export interface SkeletonBlockProps {
  className?: string;
  tone?: SkeletonTone;
  rounded?: SkeletonRounded;
}

export const SkeletonBlock: React.FC<SkeletonBlockProps> = ({
  className = '',
  tone = 'default',
  rounded = 'lg',
}) => (
  <div
    aria-hidden="true"
    className={`skeleton-shimmer ${
      tone === 'subtle' ? 'skeleton-shimmer-subtle' : ''
    } ${ROUNDED_CLASS[rounded]} ${className}`}
  />
);

export interface SkeletonTextProps {
  lines?: number;
  variant?: 'title' | 'heading' | 'body' | 'caption';
  className?: string;
}

const TEXT_HEIGHT: Record<NonNullable<SkeletonTextProps['variant']>, string> = {
  title: 'h-7',
  heading: 'h-4',
  body: 'h-3.5',
  caption: 'h-3',
};

const LINE_WIDTHS = ['w-full', 'w-11/12', 'w-5/6', 'w-2/3', 'w-3/4'];

export const SkeletonText: React.FC<SkeletonTextProps> = ({
  lines = 2,
  variant = 'body',
  className = '',
}) => (
  <div aria-hidden="true" className={`space-y-2 ${className}`}>
    {Array.from({ length: lines }).map((_, idx) => {
      const isLast = idx === lines - 1 && lines > 1;
      const width = isLast ? 'w-2/3' : LINE_WIDTHS[idx % LINE_WIDTHS.length];
      return (
        <SkeletonBlock
          key={idx}
          className={`${TEXT_HEIGHT[variant]} ${width}`}
          rounded="md"
        />
      );
    })}
  </div>
);

export interface SkeletonAvatarProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  shape?: 'circle' | 'rounded';
  className?: string;
}

const AVATAR_SIZE: Record<NonNullable<SkeletonAvatarProps['size']>, string> = {
  xs: 'w-7 h-7',
  sm: 'w-8 h-8',
  md: 'w-10 h-10',
  lg: 'w-12 h-12',
  xl: 'w-16 h-16',
};

export const SkeletonAvatar: React.FC<SkeletonAvatarProps> = ({
  size = 'md',
  shape = 'circle',
  className = '',
}) => (
  <SkeletonBlock
    rounded={shape === 'circle' ? 'full' : 'xl'}
    className={`shrink-0 ${AVATAR_SIZE[size]} ${className}`}
  />
);

export interface SkeletonBentoCardProps {
  className?: string;
  children: React.ReactNode;
}

export const SkeletonBentoCard: React.FC<SkeletonBentoCardProps> = ({
  className = '',
  children,
}) => <div className={`bento-card ${className}`}>{children}</div>;

export interface SkeletonToolbarProps {
  hasSubtitle?: boolean;
  actions?: number;
  tabs?: number;
  hasSearch?: boolean;
  className?: string;
}

export const SkeletonToolbar: React.FC<SkeletonToolbarProps> = ({
  hasSubtitle = true,
  actions = 1,
  tabs = 0,
  hasSearch = false,
  className = '',
}) => (
  <div aria-hidden="true" className={`space-y-3 ${className}`}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-2 min-w-0">
        <SkeletonBlock className="h-7 w-52 max-w-full" rounded="lg" />
        {hasSubtitle && <SkeletonBlock className="h-3.5 w-72 max-w-full" tone="subtle" rounded="md" />}
      </div>
      {actions > 0 && (
        <div className="flex items-center gap-2 shrink-0">
          {Array.from({ length: actions }).map((_, idx) => (
            <SkeletonBlock
              key={idx}
              className={idx === actions - 1 ? 'h-9 w-28' : 'h-9 w-24'}
              rounded="xl"
            />
          ))}
        </div>
      )}
    </div>
    {(tabs > 0 || hasSearch) && (
      <div className="flex flex-wrap items-center justify-between gap-3">
        {tabs > 0 ? (
          <div className="inline-flex items-center gap-1.5 p-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
            {Array.from({ length: tabs }).map((_, idx) => (
              <SkeletonBlock
                key={idx}
                className={`h-8 ${idx === 0 ? 'w-24' : 'w-20'}`}
                tone={idx === 0 ? 'default' : 'subtle'}
                rounded="lg"
              />
            ))}
          </div>
        ) : (
          <div />
        )}
        {hasSearch && (
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-9 w-56 max-w-full" rounded="xl" />
            <SkeletonBlock className="h-9 w-24" rounded="xl" />
          </div>
        )}
      </div>
    )}
  </div>
);

export type SkeletonTableColumn = 'avatar' | 'text' | 'wide' | 'badge' | 'numeric' | 'action';

export interface SkeletonTableProps {
  rows?: number;
  columns?: SkeletonTableColumn[];
  header?: boolean;
  className?: string;
}

export const SkeletonTable: React.FC<SkeletonTableProps> = ({
  rows = 6,
  columns = ['avatar', 'wide', 'badge', 'numeric', 'action'],
  header = true,
  className = '',
}) => (
  <SkeletonBentoCard className={`overflow-hidden ${className}`}>
    {header && (
      <div
        aria-hidden="true"
        className="flex items-center gap-4 px-4 h-10 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50"
      >
        {columns.map((col, idx) => (
          <div
            key={idx}
            className={
              col === 'wide'
                ? 'flex-1 min-w-0'
                : col === 'avatar'
                  ? 'w-48 shrink-0'
                  : col === 'numeric'
                    ? 'w-20 shrink-0 flex justify-end'
                    : col === 'action'
                      ? 'w-16 shrink-0 flex justify-end'
                      : 'w-28 shrink-0 hidden sm:block'
            }
          >
            <SkeletonBlock className="h-3 w-16" tone="subtle" rounded="md" />
          </div>
        ))}
      </div>
    )}
    <div className="divide-y divide-[var(--border-subtle)]">
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <div
          key={rowIdx}
          aria-hidden="true"
          className="flex items-center gap-4 px-4 h-[52px]"
        >
          {columns.map((col, colIdx) => {
            if (col === 'avatar') {
              return (
                <div key={colIdx} className="flex items-center gap-2.5 w-48 min-w-0 shrink-0">
                  <SkeletonAvatar size="sm" />
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <SkeletonBlock
                      className={`h-3.5 ${rowIdx % 2 === 0 ? 'w-28' : 'w-24'} max-w-full`}
                      rounded="md"
                    />
                    <SkeletonBlock className="h-2.5 w-20 max-w-full" tone="subtle" rounded="md" />
                  </div>
                </div>
              );
            }
            if (col === 'wide') {
              return (
                <div key={colIdx} className="flex-1 min-w-0 space-y-1.5">
                  <SkeletonBlock
                    className={`h-3.5 ${rowIdx % 3 === 0 ? 'w-3/4' : rowIdx % 3 === 1 ? 'w-2/3' : 'w-4/5'} max-w-full`}
                    rounded="md"
                  />
                  <SkeletonBlock className="h-2.5 w-1/2 max-w-full" tone="subtle" rounded="md" />
                </div>
              );
            }
            if (col === 'badge') {
              return (
                <div key={colIdx} className="w-28 shrink-0 hidden sm:flex items-center">
                  <SkeletonBlock className="h-5 w-20" rounded="full" />
                </div>
              );
            }
            if (col === 'numeric') {
              return (
                <div key={colIdx} className="w-20 shrink-0 flex justify-end">
                  <SkeletonBlock className="h-3.5 w-12" rounded="md" />
                </div>
              );
            }
            if (col === 'action') {
              return (
                <div key={colIdx} className="w-16 shrink-0 flex justify-end">
                  <SkeletonBlock className="h-7 w-14" rounded="lg" />
                </div>
              );
            }
            return (
              <div key={colIdx} className="w-28 shrink-0 hidden md:block">
                <SkeletonBlock className="h-3.5 w-24" rounded="md" />
              </div>
            );
          })}
        </div>
      ))}
    </div>
  </SkeletonBentoCard>
);

export interface SkeletonRegionProps {
  label?: string;
  delayMs?: number;
  minHeightClass?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Accessible skeleton container with built-in 150ms anti-flash delay.
 * Pass `delayMs={0}` for child skeletons inside an already-gated parent.
 */
export const SkeletonRegion: React.FC<SkeletonRegionProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  minHeightClass = 'min-h-[200px]',
  className = '',
  children,
}) => {
  const t = useT();
  const resolvedLabel = label ?? t('states.loading.default');
  const visible = useDelayedLoading(true, delayMs);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={resolvedLabel}
      className={`${!visible ? minHeightClass : ''} ${className}`}
    >
      <span className="sr-only">{resolvedLabel}</span>
      {visible ? children : null}
    </div>
  );
};
