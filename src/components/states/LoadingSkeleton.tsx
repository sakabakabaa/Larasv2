import React from 'react';
import { useT } from '../../i18n';

export type LoadingSkeletonVariant =
  | 'dashboard'
  | 'course-list'
  | 'card-grid'
  | 'list'
  | 'detail'
  | 'chat';

export interface LoadingSkeletonProps {
  variant?: LoadingSkeletonVariant;
  count?: number;
  label?: string;
  className?: string;
}

const Block: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    aria-hidden="true"
    className={`animate-pulse rounded-lg bg-[var(--bg-surface-2)] ${className}`}
  />
);

export const LoadingSkeleton: React.FC<LoadingSkeletonProps> = ({
  variant = 'list',
  count = 4,
  label,
  className = '',
}) => {
  const t = useT();
  const resolvedLabel = label ?? t('states.loading.default');
  const items = Array.from({ length: count });

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={resolvedLabel}
      className={`space-y-4 ${className}`}
    >
      <span className="sr-only">{resolvedLabel}</span>

      {variant === 'dashboard' && (
        <div className="space-y-5">
          <div className="bento-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-2 flex-1">
                <Block className="h-3.5 w-28" />
                <Block className="h-7 w-56 max-w-full" />
              </div>
              <Block className="h-9 w-28 rounded-xl shrink-0" />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {Array.from({ length: 5 }).map((_, idx) => (
                <Block key={idx} className="h-11 rounded-xl" />
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 bento-card p-5 space-y-3">
              <Block className="h-4 w-40" />
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[var(--border-subtle)] p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="space-y-2 flex-1">
                    <Block className="h-4 w-44 max-w-full" />
                    <Block className="h-3 w-32" />
                  </div>
                  <Block className="h-8 w-20 rounded-lg shrink-0" />
                </div>
              ))}
            </div>
            <div className="lg:col-span-5 bento-card p-5 space-y-3">
              <Block className="h-4 w-36" />
              {Array.from({ length: 3 }).map((_, idx) => (
                <Block key={idx} className="h-16 rounded-xl" />
              ))}
            </div>
          </div>
        </div>
      )}

      {variant === 'course-list' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {items.map((_, idx) => (
            <div key={idx} className="bento-card overflow-hidden">
              <Block className="h-24 w-full rounded-none" />
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <Block className="h-4 w-20 rounded-full" />
                  <Block className="h-4 w-16" />
                </div>
                <Block className="h-5 w-4/5" />
                <Block className="h-3.5 w-3/5" />
                <div className="pt-2 flex items-center justify-between">
                  <Block className="h-3 w-24" />
                  <Block className="h-8 w-24 rounded-xl" />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {variant === 'card-grid' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((_, idx) => (
            <div key={idx} className="bento-card p-4 space-y-3">
              <Block className="h-4 w-24" />
              <Block className="h-5 w-3/4" />
              <Block className="h-3.5 w-full" />
              <Block className="h-3.5 w-2/3" />
            </div>
          ))}
        </div>
      )}

      {variant === 'list' && (
        <div className="space-y-2.5">
          {items.map((_, idx) => (
            <div
              key={idx}
              className="bento-tile p-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <Block className="h-10 w-10 rounded-xl shrink-0" />
                <div className="space-y-2 flex-1 min-w-0">
                  <Block className="h-4 w-48 max-w-full" />
                  <Block className="h-3 w-32 max-w-full" />
                </div>
              </div>
              <Block className="h-8 w-20 rounded-xl shrink-0" />
            </div>
          ))}
        </div>
      )}

      {variant === 'detail' && (
        <div className="bento-card p-5 space-y-4">
          <div className="flex items-center gap-3">
            <Block className="h-11 w-11 rounded-xl shrink-0" />
            <div className="space-y-2 flex-1">
              <Block className="h-5 w-60 max-w-full" />
              <Block className="h-3.5 w-40 max-w-full" />
            </div>
          </div>
          <Block className="h-28 w-full rounded-xl" />
          <div className="space-y-2">
            <Block className="h-4 w-full" />
            <Block className="h-4 w-5/6" />
            <Block className="h-4 w-2/3" />
          </div>
        </div>
      )}

      {variant === 'chat' && (
        <div className="space-y-3 p-3">
          {items.map((_, idx) => (
            <div
              key={idx}
              className={`flex ${idx % 2 === 0 ? 'justify-start' : 'justify-end'}`}
            >
              <Block
                className={`h-12 rounded-2xl ${
                  idx % 2 === 0 ? 'w-3/4' : 'w-2/3'
                }`}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
