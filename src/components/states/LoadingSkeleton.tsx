import React from 'react';
import { useT } from '../../i18n';
import { DEFAULT_SKELETON_DELAY_MS } from '../../shared/skeletonRouting';
import {
  SkeletonAvatar,
  SkeletonBentoCard,
  SkeletonBlock,
  SkeletonRegion,
  SkeletonTable,
  SkeletonText,
} from './skeletons/primitives';

export type LoadingSkeletonVariant =
  | 'dashboard'
  | 'course-list'
  | 'card-grid'
  | 'list'
  | 'detail'
  | 'chat'
  | 'table'
  | 'notifications'
  | 'drawer-detail'
  | 'attendance-matrix';

export interface LoadingSkeletonProps {
  variant?: LoadingSkeletonVariant;
  count?: number;
  label?: string;
  delayMs?: number;
  className?: string;
}

export const LoadingSkeleton: React.FC<LoadingSkeletonProps> = ({
  variant = 'list',
  count = 4,
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  className = '',
}) => {
  const t = useT();
  const resolvedLabel = label ?? t('states.loading.default');
  const items = Array.from({ length: count });

  return (
    <SkeletonRegion
      label={resolvedLabel}
      delayMs={delayMs}
      minHeightClass={variant === 'chat' || variant === 'notifications' ? 'min-h-[160px]' : 'min-h-[220px]'}
      className={`space-y-4 ${className}`}
    >
      {variant === 'dashboard' && (
        <div className="space-y-5">
          <SkeletonBentoCard className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-2 flex-1">
                <SkeletonBlock className="h-3.5 w-28" tone="subtle" rounded="md" />
                <SkeletonBlock className="h-7 w-56 max-w-full" rounded="lg" />
              </div>
              <SkeletonBlock className="h-9 w-28 shrink-0" rounded="xl" />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {Array.from({ length: 4 }).map((_, idx) => (
                <SkeletonBlock key={idx} className="h-14" rounded="xl" />
              ))}
            </div>
          </SkeletonBentoCard>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <SkeletonBentoCard className="lg:col-span-7 p-5 space-y-3">
              <SkeletonBlock className="h-4 w-40" rounded="md" />
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[var(--border-subtle)] p-3.5 flex items-center justify-between gap-3"
                >
                  <div className="space-y-2 flex-1">
                    <SkeletonBlock className="h-4 w-44 max-w-full" rounded="md" />
                    <SkeletonBlock className="h-3 w-32" tone="subtle" rounded="md" />
                  </div>
                  <SkeletonBlock className="h-8 w-20 shrink-0" rounded="lg" />
                </div>
              ))}
            </SkeletonBentoCard>
            <SkeletonBentoCard className="lg:col-span-5 p-5 space-y-3">
              <SkeletonBlock className="h-4 w-36" rounded="md" />
              {Array.from({ length: 3 }).map((_, idx) => (
                <SkeletonBlock key={idx} className="h-16" rounded="xl" />
              ))}
            </SkeletonBentoCard>
          </div>
        </div>
      )}

      {variant === 'course-list' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {items.map((_, idx) => (
            <SkeletonBentoCard key={idx} className="overflow-hidden">
              <SkeletonBlock className="h-24 w-full" rounded="none" />
              <div className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <SkeletonBlock className="h-4 w-20" rounded="full" />
                  <SkeletonBlock className="h-4 w-16" tone="subtle" rounded="md" />
                </div>
                <SkeletonBlock className="h-5 w-4/5" rounded="md" />
                <SkeletonBlock className="h-3.5 w-3/5" tone="subtle" rounded="md" />
                <div className="pt-2 flex items-center justify-between">
                  <SkeletonBlock className="h-3 w-24" tone="subtle" rounded="md" />
                  <SkeletonBlock className="h-8 w-24" rounded="xl" />
                </div>
              </div>
            </SkeletonBentoCard>
          ))}
        </div>
      )}

      {variant === 'card-grid' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((_, idx) => (
            <SkeletonBentoCard key={idx} className="p-4 space-y-3">
              <SkeletonBlock className="h-4 w-24" tone="subtle" rounded="md" />
              <SkeletonBlock className="h-5 w-3/4" rounded="md" />
              <SkeletonText lines={2} variant="body" />
            </SkeletonBentoCard>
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
                <SkeletonBlock className="h-10 w-10 shrink-0" rounded="xl" />
                <div className="space-y-2 flex-1 min-w-0">
                  <SkeletonBlock className="h-4 w-48 max-w-full" rounded="md" />
                  <SkeletonBlock className="h-3 w-32 max-w-full" tone="subtle" rounded="md" />
                </div>
              </div>
              <SkeletonBlock className="h-8 w-20 shrink-0" rounded="xl" />
            </div>
          ))}
        </div>
      )}

      {variant === 'table' && (
        <SkeletonTable
          rows={count}
          columns={['avatar', 'wide', 'badge', 'numeric', 'action']}
        />
      )}

      {variant === 'notifications' && (
        <div className="space-y-3">
          {items.map((_, idx) => (
            <div key={idx} aria-hidden="true" className="flex items-start gap-3">
              <SkeletonBlock className="w-8 h-8 shrink-0" rounded="xl" />
              <div className="flex-1 min-w-0 space-y-2 pt-0.5">
                <SkeletonBlock className="h-3.5 w-3/4 max-w-full" rounded="md" />
                <SkeletonBlock className="h-3 w-1/2 max-w-full" tone="subtle" rounded="md" />
              </div>
            </div>
          ))}
        </div>
      )}

      {variant === 'drawer-detail' && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <SkeletonAvatar size="md" shape="rounded" />
            <div className="space-y-2 flex-1 min-w-0">
              <SkeletonBlock className="h-4 w-48 max-w-full" rounded="md" />
              <SkeletonBlock className="h-3 w-32" tone="subtle" rounded="md" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <SkeletonBlock className="h-14" rounded="xl" />
            <SkeletonBlock className="h-14" rounded="xl" />
          </div>
          <SkeletonBlock className="h-24 w-full" rounded="xl" />
          <SkeletonText lines={3} />
        </div>
      )}

      {variant === 'attendance-matrix' && (
        <SkeletonBentoCard className="overflow-hidden">
          <div className="h-10 px-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 flex items-center gap-3">
            <SkeletonBlock className="h-3 w-36 shrink-0" tone="subtle" rounded="md" />
            <div className="flex-1 grid grid-cols-6 gap-2">
              {Array.from({ length: 6 }).map((_, idx) => (
                <SkeletonBlock key={idx} className="h-3 w-8 mx-auto" tone="subtle" rounded="md" />
              ))}
            </div>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {items.map((_, rowIdx) => (
              <div key={rowIdx} className="h-12 px-4 flex items-center gap-3">
                <div className="w-36 shrink-0 flex items-center gap-2">
                  <SkeletonAvatar size="xs" />
                  <SkeletonBlock className="h-3.5 w-24" rounded="md" />
                </div>
                <div className="flex-1 grid grid-cols-6 gap-2">
                  {Array.from({ length: 6 }).map((_, colIdx) => (
                    <SkeletonBlock key={colIdx} className="h-6 w-6 mx-auto" rounded="full" />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </SkeletonBentoCard>
      )}

      {variant === 'detail' && (
        <SkeletonBentoCard className="p-5 space-y-4">
          <div className="flex items-center gap-3">
            <SkeletonBlock className="h-11 w-11 shrink-0" rounded="xl" />
            <div className="space-y-2 flex-1">
              <SkeletonBlock className="h-5 w-60 max-w-full" rounded="md" />
              <SkeletonBlock className="h-3.5 w-40 max-w-full" tone="subtle" rounded="md" />
            </div>
          </div>
          <SkeletonBlock className="h-28 w-full" rounded="xl" />
          <SkeletonText lines={3} />
        </SkeletonBentoCard>
      )}

      {variant === 'chat' && (
        <div className="space-y-3 p-3">
          {items.map((_, idx) => (
            <div
              key={idx}
              className={`flex ${idx % 2 === 0 ? 'justify-start' : 'justify-end'}`}
            >
              <SkeletonBlock
                rounded="2xl"
                className={`h-12 ${idx % 2 === 0 ? 'w-3/4' : 'w-2/3'}`}
              />
            </div>
          ))}
        </div>
      )}
    </SkeletonRegion>
  );
};
