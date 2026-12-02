import React from 'react';
import { useT } from '../../../i18n';
import { DEFAULT_SKELETON_DELAY_MS } from '../../../shared/skeletonRouting';
import {
  SkeletonAvatar,
  SkeletonBentoCard,
  SkeletonBlock,
  SkeletonRegion,
  SkeletonTable,
  SkeletonToolbar,
} from './primitives';

interface AdminSkeletonProps {
  label?: string;
  delayMs?: number;
  embedded?: boolean;
  className?: string;
}

const wrapIfPage = (embedded: boolean, children: React.ReactNode, className = '') =>
  embedded ? (
    <div className={className}>{children}</div>
  ) : (
    <div className={`max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-10 ${className}`}>{children}</div>
  );

/** Admin Overview dashboard skeleton */
export const AdminOverviewSkeleton: React.FC<AdminSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  embedded = false,
  className = '',
}) => {
  const t = useT();
  return wrapIfPage(
    embedded,
    <SkeletonRegion
      label={label ?? t('adminOverview.loading')}
      delayMs={delayMs}
      minHeightClass="min-h-[480px]"
      className="space-y-5"
    >
      {!embedded && <SkeletonToolbar hasSubtitle actions={1} />}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        {Array.from({ length: 4 }).map((_, idx) => (
          <SkeletonBentoCard key={idx} className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <SkeletonBlock className="h-3.5 w-24" tone="subtle" rounded="md" />
              <SkeletonBlock className="h-8 w-8" rounded="xl" />
            </div>
            <SkeletonBlock className="h-7 w-16" rounded="md" />
            <SkeletonBlock className="h-3 w-28" tone="subtle" rounded="md" />
          </SkeletonBentoCard>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <SkeletonBentoCard className="lg:col-span-7 p-5 space-y-3">
          <SkeletonBlock className="h-4 w-44" rounded="md" />
          {Array.from({ length: 4 }).map((_, idx) => (
            <SkeletonBlock key={idx} className="h-12 w-full" rounded="xl" />
          ))}
        </SkeletonBentoCard>
        <SkeletonBentoCard className="lg:col-span-5 p-5 space-y-3">
          <SkeletonBlock className="h-4 w-36" rounded="md" />
          {Array.from({ length: 4 }).map((_, idx) => (
            <SkeletonBlock key={idx} className="h-12 w-full" tone="subtle" rounded="xl" />
          ))}
        </SkeletonBentoCard>
      </div>
    </SkeletonRegion>,
    className
  );
};

/** Admin Support Board / Inbox skeleton */
export const AdminSupportSkeleton: React.FC<AdminSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  embedded = false,
  className = '',
}) => {
  const t = useT();
  return wrapIfPage(
    embedded,
    <SkeletonRegion
      label={label ?? t('adminSupport.loading')}
      delayMs={delayMs}
      minHeightClass="min-h-[460px]"
      className="space-y-4"
    >
      {!embedded && <SkeletonToolbar hasSubtitle actions={1} tabs={3} hasSearch />}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, idx) => (
          <SkeletonBentoCard key={idx} className="p-3.5 space-y-2">
            <SkeletonBlock className="h-3 w-20" tone="subtle" rounded="md" />
            <SkeletonBlock className="h-6 w-12" rounded="md" />
          </SkeletonBentoCard>
        ))}
      </div>
      <SkeletonTable rows={6} columns={['avatar', 'wide', 'badge', 'numeric', 'action']} />
    </SkeletonRegion>,
    className
  );
};

/** Admin Users Directory skeleton */
export const AdminUsersSkeleton: React.FC<AdminSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  embedded = false,
  className = '',
}) => {
  const t = useT();
  return wrapIfPage(
    embedded,
    <SkeletonRegion
      label={label ?? t('adminUsers.loading')}
      delayMs={delayMs}
      minHeightClass="min-h-[440px]"
      className="space-y-4"
    >
      {!embedded && <SkeletonToolbar hasSubtitle actions={2} hasSearch />}
      <SkeletonTable rows={7} columns={['avatar', 'text', 'badge', 'badge', 'numeric', 'action']} />
    </SkeletonRegion>,
    className
  );
};

/** Admin User 360 profile skeleton */
export const AdminUser360Skeleton: React.FC<AdminSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  embedded = false,
  className = '',
}) => {
  const t = useT();
  return wrapIfPage(
    embedded,
    <SkeletonRegion
      label={label ?? t('adminUser360.loading')}
      delayMs={delayMs}
      minHeightClass="min-h-[480px]"
      className="space-y-5"
    >
      <SkeletonBentoCard className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <SkeletonAvatar size="xl" />
          <div className="space-y-2">
            <SkeletonBlock className="h-6 w-52 max-w-full" rounded="lg" />
            <SkeletonBlock className="h-3.5 w-64 max-w-full" tone="subtle" rounded="md" />
            <div className="flex items-center gap-2">
              <SkeletonBlock className="h-5 w-16" rounded="full" />
              <SkeletonBlock className="h-5 w-20" tone="subtle" rounded="full" />
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <SkeletonBlock className="h-9 w-28" rounded="xl" />
          <SkeletonBlock className="h-9 w-24" rounded="xl" />
        </div>
      </SkeletonBentoCard>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {Array.from({ length: 4 }).map((_, idx) => (
          <SkeletonBentoCard key={idx} className="p-4 space-y-2">
            <SkeletonBlock className="h-3 w-20" tone="subtle" rounded="md" />
            <SkeletonBlock className="h-6 w-14" rounded="md" />
          </SkeletonBentoCard>
        ))}
      </div>

      <SkeletonTable rows={5} columns={['wide', 'badge', 'numeric']} />
    </SkeletonRegion>,
    className
  );
};

/** Admin Academic Calendar skeleton */
export const AdminCalendarSkeleton: React.FC<AdminSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  embedded = false,
  className = '',
}) => {
  const t = useT();
  return wrapIfPage(
    embedded,
    <SkeletonRegion
      label={label ?? t('states.loading.adminCalendar')}
      delayMs={delayMs}
      minHeightClass="min-h-[460px]"
      className="space-y-5"
    >
      {!embedded && <SkeletonToolbar hasSubtitle actions={2} tabs={2} />}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <SkeletonBentoCard className="lg:col-span-4 p-4 space-y-2.5">
          <SkeletonBlock className="h-4 w-32" rounded="md" />
          {Array.from({ length: 4 }).map((_, idx) => (
            <SkeletonBlock key={idx} className="h-14 w-full" tone={idx === 0 ? 'default' : 'subtle'} rounded="xl" />
          ))}
        </SkeletonBentoCard>
        <div className="lg:col-span-8">
          <SkeletonTable rows={6} columns={['wide', 'badge', 'numeric', 'action']} />
        </div>
      </div>
    </SkeletonRegion>,
    className
  );
};

/** Admin Courses management table skeleton */
export const AdminCoursesSkeleton: React.FC<AdminSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  embedded = false,
  className = '',
}) => {
  const t = useT();
  return wrapIfPage(
    embedded,
    <SkeletonRegion
      label={label ?? t('states.loading.adminCourses')}
      delayMs={delayMs}
      minHeightClass="min-h-[440px]"
      className="space-y-4"
    >
      {!embedded && <SkeletonToolbar hasSubtitle actions={1} hasSearch />}
      <SkeletonTable rows={6} columns={['wide', 'avatar', 'badge', 'numeric', 'action']} />
    </SkeletonRegion>,
    className
  );
};

/** Admin AI Providers configuration skeleton */
export const AdminAiProvidersSkeleton: React.FC<AdminSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  embedded = false,
  className = '',
}) => {
  const t = useT();
  return wrapIfPage(
    embedded,
    <SkeletonRegion
      label={label ?? t('aiSettings.loading')}
      delayMs={delayMs}
      minHeightClass="min-h-[460px]"
      className="space-y-5"
    >
      {!embedded && <SkeletonToolbar hasSubtitle actions={1} />}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: 3 }).map((_, idx) => (
          <SkeletonBentoCard key={idx} className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <SkeletonBlock className="h-9 w-9" rounded="xl" />
                <div className="space-y-1.5">
                  <SkeletonBlock className="h-4 w-28" rounded="md" />
                  <SkeletonBlock className="h-3 w-20" tone="subtle" rounded="md" />
                </div>
              </div>
              <SkeletonBlock className="h-5 w-16" rounded="full" />
            </div>
            <SkeletonBlock className="h-9 w-full" rounded="xl" />
            <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
              <SkeletonBlock className="h-3 w-24" tone="subtle" rounded="md" />
              <SkeletonBlock className="h-8 w-20" rounded="xl" />
            </div>
          </SkeletonBentoCard>
        ))}
      </div>
      <SkeletonBentoCard className="p-5 space-y-3">
        <SkeletonBlock className="h-4 w-44" rounded="md" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <SkeletonBlock className="h-11 w-full" rounded="xl" />
          <SkeletonBlock className="h-11 w-full" rounded="xl" />
        </div>
      </SkeletonBentoCard>
    </SkeletonRegion>,
    className
  );
};

/** Admin Error Logs skeleton */
export const AdminErrorsSkeleton: React.FC<AdminSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  embedded = false,
  className = '',
}) => {
  const t = useT();
  return wrapIfPage(
    embedded,
    <SkeletonRegion
      label={label ?? t('adminErrors.loading')}
      delayMs={delayMs}
      minHeightClass="min-h-[440px]"
      className="space-y-4"
    >
      {!embedded && <SkeletonToolbar hasSubtitle actions={1} tabs={3} hasSearch />}
      <SkeletonTable rows={7} columns={['badge', 'wide', 'text', 'numeric', 'action']} />
    </SkeletonRegion>,
    className
  );
};

/** Admin Audit Logs skeleton */
export const AdminAuditSkeleton: React.FC<AdminSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  embedded = false,
  className = '',
}) => {
  const t = useT();
  return wrapIfPage(
    embedded,
    <SkeletonRegion
      label={label ?? t('audit.loading')}
      delayMs={delayMs}
      minHeightClass="min-h-[440px]"
      className="space-y-4"
    >
      {!embedded && <SkeletonToolbar hasSubtitle actions={1} hasSearch />}
      <SkeletonTable rows={7} columns={['avatar', 'wide', 'badge', 'numeric']} />
    </SkeletonRegion>,
    className
  );
};
