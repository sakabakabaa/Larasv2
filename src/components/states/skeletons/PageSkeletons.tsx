import React from 'react';
import { useT } from '../../../i18n';
import type {
  CourseTab,
  NavUserRole,
  PenilaianRouteTab,
} from '../../../shared/navigation';
import { DEFAULT_SKELETON_DELAY_MS } from '../../../shared/skeletonRouting';
import {
  SkeletonAvatar,
  SkeletonBentoCard,
  SkeletonBlock,
  SkeletonRegion,
  SkeletonTable,
  SkeletonText,
  SkeletonToolbar,
} from './primitives';

interface BasePageSkeletonProps {
  label?: string;
  delayMs?: number;
  className?: string;
}

/** Centered auth / password-reset card skeleton for guest routes */
export const AuthPageSkeleton: React.FC<BasePageSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
}) => {
  const t = useT();
  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center px-4 py-10">
      <SkeletonRegion
        label={label ?? t('states.loading.auth')}
        delayMs={delayMs}
        minHeightClass="min-h-[380px] w-full max-w-md"
        className="w-full max-w-md"
      >
        <SkeletonBentoCard className="p-6 sm:p-8 space-y-6">
          <div className="flex flex-col items-center gap-3">
            <SkeletonBlock className="w-11 h-11" rounded="2xl" />
            <SkeletonBlock className="h-6 w-40" rounded="lg" />
            <SkeletonBlock className="h-3.5 w-56" tone="subtle" rounded="md" />
          </div>
          <div className="space-y-4">
            <div className="space-y-2">
              <SkeletonBlock className="h-3 w-24" tone="subtle" rounded="md" />
              <SkeletonBlock className="h-10 w-full" rounded="xl" />
            </div>
            <div className="space-y-2">
              <SkeletonBlock className="h-3 w-20" tone="subtle" rounded="md" />
              <SkeletonBlock className="h-10 w-full" rounded="xl" />
            </div>
            <SkeletonBlock className="h-10 w-full mt-2" rounded="xl" />
          </div>
          <div className="flex justify-center pt-1">
            <SkeletonBlock className="h-3 w-36" tone="subtle" rounded="md" />
          </div>
        </SkeletonBentoCard>
      </SkeletonRegion>
    </div>
  );
};

/** Home Dashboard skeleton (distinct Lecturer vs Student bento anatomy) */
export const HomeDashboardSkeleton: React.FC<
  BasePageSkeletonProps & { variant?: 'lecturer' | 'student' }
> = ({ variant = 'lecturer', label, delayMs = DEFAULT_SKELETON_DELAY_MS, className = '' }) => {
  const t = useT();
  return (
    <div className={`max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-8 ${className}`}>
      <SkeletonRegion
        label={label ?? t('homeDash.loading')}
        delayMs={delayMs}
        minHeightClass="min-h-[540px]"
        className="space-y-5"
      >
        {/* Greeting / Hero Banner */}
        <SkeletonBentoCard className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-2 flex-1 min-w-0">
              <SkeletonBlock className="h-3.5 w-32" tone="subtle" rounded="md" />
              <SkeletonBlock className="h-7 w-64 max-w-full" rounded="lg" />
              <SkeletonBlock className="h-3.5 w-80 max-w-full" tone="subtle" rounded="md" />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <SkeletonBlock className="h-9 w-28" rounded="xl" />
              {variant === 'lecturer' && <SkeletonBlock className="h-9 w-32" rounded="xl" />}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-3.5 space-y-2"
              >
                <SkeletonBlock className="h-3 w-20" tone="subtle" rounded="md" />
                <SkeletonBlock className="h-6 w-12" rounded="md" />
              </div>
            ))}
          </div>
        </SkeletonBentoCard>

        {/* Main 12-column Bento Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-4">
            <SkeletonBentoCard className="p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <SkeletonBlock className="h-4 w-40" rounded="md" />
                <SkeletonBlock className="h-7 w-20" tone="subtle" rounded="lg" />
              </div>
              <div className="space-y-2.5">
                {Array.from({ length: variant === 'lecturer' ? 3 : 4 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-[var(--border-subtle)] p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <SkeletonBlock className="h-10 w-10 shrink-0" rounded="xl" />
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <SkeletonBlock className="h-4 w-48 max-w-full" rounded="md" />
                        <SkeletonBlock className="h-3 w-36 max-w-full" tone="subtle" rounded="md" />
                      </div>
                    </div>
                    <SkeletonBlock className="h-8 w-20 shrink-0" rounded="xl" />
                  </div>
                ))}
              </div>
            </SkeletonBentoCard>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <SkeletonBentoCard className="p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <SkeletonBlock className="h-4 w-36" rounded="md" />
                <SkeletonBlock className="h-5 w-10" tone="subtle" rounded="full" />
              </div>
              <div className="space-y-2.5">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-[var(--border-subtle)] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <SkeletonBlock className="h-3.5 w-40 max-w-full" rounded="md" />
                      <SkeletonBlock className="h-5 w-16" tone="subtle" rounded="full" />
                    </div>
                    <SkeletonBlock className="h-3 w-28" tone="subtle" rounded="md" />
                  </div>
                ))}
              </div>
            </SkeletonBentoCard>
          </div>
        </div>
      </SkeletonRegion>
    </div>
  );
};

/** Courses Directory skeleton (compact banner card grid matching lecturer & student cards) */
export const CoursesDirectorySkeletonView: React.FC<
  BasePageSkeletonProps & { tiles?: 3 | 4; includeHeader?: boolean }
> = ({
  tiles = 3,
  includeHeader = true,
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  className = '',
}) => {
  const t = useT();
  return (
    <SkeletonRegion
      label={label ?? t('coursesDir.loading')}
      delayMs={delayMs}
      minHeightClass="min-h-[460px]"
      className={`space-y-5 ${className}`}
    >
      {includeHeader && (
        <SkeletonToolbar hasSubtitle actions={2} tabs={3} hasSearch />
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {Array.from({ length: tiles }).map((_, idx) => (
          <SkeletonBentoCard key={idx} className="p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <SkeletonBlock className="h-3.5 w-36" tone="subtle" rounded="md" />
                <SkeletonBlock className="h-5 w-24" rounded="lg" />
              </div>
              <SkeletonBlock className="h-5 w-3/4" rounded="md" />
              <div className="flex items-center justify-between gap-3">
                <SkeletonBlock className="h-3 w-28" tone="subtle" rounded="md" />
                <SkeletonBlock className="h-3 w-20" tone="subtle" rounded="md" />
              </div>
            </div>
            <div className="pt-2 space-y-2">
              <SkeletonBlock className="h-[68px] w-4/5" rounded="xl" />
              <div className="flex justify-end">
                <SkeletonBlock className="h-3 w-36" tone="subtle" rounded="md" />
              </div>
            </div>
            <SkeletonBlock className="h-[3px] w-full" rounded="full" />
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <SkeletonBlock className="h-8 w-16" rounded="xl" />
                <SkeletonBlock className="h-8 w-20" rounded="xl" />
                <SkeletonBlock className="h-8 w-24" rounded="xl" />
              </div>
              <SkeletonBlock className="h-8 w-16" rounded="xl" />
            </div>
          </SkeletonBentoCard>
        ))}
      </div>
    </SkeletonRegion>
  );
};

/** Calendar / Jadwal weekly grid + toolbar + inspector rail skeleton */
export const CalendarPageSkeleton: React.FC<BasePageSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  className = '',
}) => {
  const t = useT();
  return (
    <div className={`flex-1 flex flex-col min-h-[calc(100vh-4rem)] px-4 sm:px-6 lg:px-8 py-4 ${className}`}>
      <SkeletonRegion
        label={label ?? t('states.loading.calendar')}
        delayMs={delayMs}
        minHeightClass="min-h-[560px]"
        className="flex-1 flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-9 w-20" rounded="xl" />
            <SkeletonBlock className="h-9 w-9" rounded="xl" />
            <SkeletonBlock className="h-9 w-9" rounded="xl" />
            <SkeletonBlock className="h-6 w-40 ml-1" rounded="lg" />
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-9 w-40" rounded="xl" />
            <SkeletonBlock className="h-9 w-44" rounded="xl" />
          </div>
        </div>

        <div className="flex-1 grid grid-cols-1 xl:grid-cols-12 gap-4">
          <SkeletonBentoCard className="xl:col-span-9 overflow-hidden flex flex-col min-h-[480px]">
            <div className="grid grid-cols-7 border-b border-[var(--border-subtle)] px-3 py-2.5 gap-2">
              {Array.from({ length: 7 }).map((_, idx) => (
                <div key={idx} className="flex flex-col items-center gap-1.5">
                  <SkeletonBlock className="h-3 w-8" tone="subtle" rounded="md" />
                  <SkeletonBlock className="h-6 w-6" rounded="full" />
                </div>
              ))}
            </div>
            <div className="flex-1 grid grid-cols-7 divide-x divide-[var(--border-subtle)] p-2 gap-1.5">
              {Array.from({ length: 7 }).map((_, col) => (
                <div key={col} className="space-y-3 py-2 px-1">
                  {col % 2 === 0 && <SkeletonBlock className="h-16 w-full" rounded="xl" />}
                  {col % 3 === 1 && <SkeletonBlock className="h-24 w-full mt-8" rounded="xl" />}
                  {col % 2 === 1 && <SkeletonBlock className="h-14 w-full mt-4" tone="subtle" rounded="xl" />}
                </div>
              ))}
            </div>
          </SkeletonBentoCard>

          <SkeletonBentoCard className="hidden xl:flex xl:col-span-3 p-4 flex-col gap-3">
            <SkeletonBlock className="h-4 w-32" rounded="md" />
            <SkeletonBlock className="h-3 w-24" tone="subtle" rounded="md" />
            <div className="space-y-2.5 pt-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <SkeletonBlock key={idx} className="h-16 w-full" rounded="xl" />
              ))}
            </div>
          </SkeletonBentoCard>
        </div>
      </SkeletonRegion>
    </div>
  );
};

/** Tab-matched body skeleton for all 7 CourseWorkspace tabs */
export const CourseTabBodySkeleton: React.FC<
  BasePageSkeletonProps & { tab: CourseTab; role?: NavUserRole | null }
> = ({ tab, role, label, delayMs = 0, className = '' }) => {
  const t = useT();
  const content = (() => {
    switch (tab) {
      case 'materi':
        return (
          <div className="space-y-4">
            <SkeletonBentoCard className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <SkeletonBlock className="h-9 w-9" rounded="xl" />
                <div className="space-y-1.5">
                  <SkeletonBlock className="h-4 w-44" rounded="md" />
                  <SkeletonBlock className="h-3 w-32" tone="subtle" rounded="md" />
                </div>
              </div>
              <SkeletonBlock className="h-8 w-28" rounded="xl" />
            </SkeletonBentoCard>
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, idx) => (
                <SkeletonBentoCard key={idx} className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <SkeletonBlock className="h-6 w-16" rounded="full" />
                      <SkeletonBlock className="h-4 w-52 max-w-full" rounded="md" />
                    </div>
                    <SkeletonBlock className="h-4 w-16" tone="subtle" rounded="md" />
                  </div>
                  {idx < 2 && (
                    <div className="space-y-2 pl-2 pt-1">
                      <SkeletonBlock className="h-11 w-full" tone="subtle" rounded="xl" />
                      <SkeletonBlock className="h-11 w-full" tone="subtle" rounded="xl" />
                    </div>
                  )}
                </SkeletonBentoCard>
              ))}
            </div>
          </div>
        );

      case 'tugas':
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SkeletonBlock className="h-9 w-64 max-w-full" rounded="xl" />
              <div className="flex items-center gap-2">
                <SkeletonBlock className="h-9 w-28" rounded="xl" />
                <SkeletonBlock className="h-9 w-32" rounded="xl" />
              </div>
            </div>
            <div className="space-y-2.5">
              {Array.from({ length: 4 }).map((_, idx) => (
                <SkeletonBentoCard key={idx} className="p-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <SkeletonBlock className="h-10 w-10 shrink-0" rounded="xl" />
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <SkeletonBlock className="h-4 w-56 max-w-full" rounded="md" />
                      <SkeletonBlock className="h-3 w-40 max-w-full" tone="subtle" rounded="md" />
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <SkeletonBlock className="h-6 w-20" rounded="full" />
                    <SkeletonBlock className="h-8 w-20" rounded="xl" />
                  </div>
                </SkeletonBentoCard>
              ))}
            </div>
          </div>
        );

      case 'diskusi':
        return (
          <div className="space-y-4">
            <SkeletonBentoCard className="p-4 flex items-center gap-3">
              <SkeletonAvatar size="sm" />
              <SkeletonBlock className="h-9 flex-1" rounded="xl" />
              <SkeletonBlock className="h-9 w-24 shrink-0" rounded="xl" />
            </SkeletonBentoCard>
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, idx) => (
                <SkeletonBentoCard key={idx} className="p-4 space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <SkeletonAvatar size="xs" />
                    <SkeletonBlock className="h-3.5 w-32" rounded="md" />
                    <SkeletonBlock className="h-3 w-16" tone="subtle" rounded="md" />
                  </div>
                  <SkeletonText lines={2} variant="body" />
                </SkeletonBentoCard>
              ))}
            </div>
          </div>
        );

      case 'mahasiswa':
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1.5 p-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <SkeletonBlock className="h-8 w-24" rounded="lg" />
                <SkeletonBlock className="h-8 w-24" tone="subtle" rounded="lg" />
                <SkeletonBlock className="h-8 w-24" tone="subtle" rounded="lg" />
              </div>
              <SkeletonBlock className="h-9 w-56 max-w-full" rounded="xl" />
            </div>
            <SkeletonTable rows={6} columns={['avatar', 'text', 'badge', 'numeric', 'action']} />
          </div>
        );

      case 'berkas':
        return <FilesWorkspaceSkeleton delayMs={0} embedded />;

      case 'nilai':
        if (role === 'dosen') {
          return <PenilaianSpreadsheetSkeleton delayMs={0} />;
        }
        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {Array.from({ length: 4 }).map((_, idx) => (
                <SkeletonBentoCard key={idx} className="p-4 space-y-2">
                  <SkeletonBlock className="h-3 w-20" tone="subtle" rounded="md" />
                  <SkeletonBlock className="h-6 w-14" rounded="md" />
                </SkeletonBentoCard>
              ))}
            </div>
            <SkeletonTable rows={5} columns={['wide', 'badge', 'numeric', 'action']} />
          </div>
        );

      case 'audit':
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <SkeletonBlock className="h-9 w-56 max-w-full" rounded="xl" />
              <SkeletonBlock className="h-9 w-32" rounded="xl" />
            </div>
            <SkeletonTable rows={6} columns={['avatar', 'wide', 'badge', 'numeric']} />
          </div>
        );
    }
  })();

  if (delayMs === 0) {
    return <div className={className}>{content}</div>;
  }

  return (
    <SkeletonRegion
      label={label ?? t('states.loading.courseTab')}
      delayMs={delayMs}
      minHeightClass="min-h-[340px]"
      className={className}
    >
      {content}
    </SkeletonRegion>
  );
};

/** Course Workspace skeleton: shared course header + 7-tab strip + tab-matched body */
export const CourseWorkspaceSkeleton: React.FC<
  BasePageSkeletonProps & { tab?: CourseTab; role?: NavUserRole | null }
> = ({ tab = 'materi', role = null, label, delayMs = DEFAULT_SKELETON_DELAY_MS, className = '' }) => {
  const t = useT();
  return (
    <div className={`max-w-6xl mx-auto px-5 sm:px-8 pt-5 pb-10 ${className}`}>
      <SkeletonRegion
        label={label ?? t('courseWs.loading')}
        delayMs={delayMs}
        minHeightClass="min-h-[560px]"
        className="space-y-5"
      >
        <SkeletonBentoCard className="overflow-hidden">
          <SkeletonBlock className="h-20 w-full" rounded="none" />
          <div className="p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-2 flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <SkeletonBlock className="h-5 w-20" rounded="full" />
                  <SkeletonBlock className="h-4 w-28" tone="subtle" rounded="md" />
                </div>
                <SkeletonBlock className="h-7 w-72 max-w-full" rounded="lg" />
                <SkeletonBlock className="h-3.5 w-52 max-w-full" tone="subtle" rounded="md" />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <SkeletonBlock className="h-9 w-24" rounded="xl" />
                <SkeletonBlock className="h-9 w-28" rounded="xl" />
              </div>
            </div>
            {/* 7-tab horizontal bar */}
            <div className="flex items-center gap-2 overflow-hidden pt-2 border-t border-[var(--border-subtle)]">
              {Array.from({ length: 6 }).map((_, idx) => (
                <SkeletonBlock
                  key={idx}
                  className={`h-8 shrink-0 ${idx === 0 ? 'w-20' : 'w-24'}`}
                  tone={idx === 0 ? 'default' : 'subtle'}
                  rounded="lg"
                />
              ))}
            </div>
          </div>
        </SkeletonBentoCard>

        <CourseTabBodySkeleton tab={tab} role={role} delayMs={0} />
      </SkeletonRegion>
    </div>
  );
};

/** Tugas / Grading Queue skeleton */
export const TugasPageSkeleton: React.FC<
  BasePageSkeletonProps & { tab?: 'semua' | 'perlu_dinilai' | 'nilai' }
> = ({ tab = 'semua', label, delayMs = DEFAULT_SKELETON_DELAY_MS, className = '' }) => {
  const t = useT();
  const defaultLabel = tab === 'perlu_dinilai' ? t('tugas.loadingQueue') : t('tugas.loadingList');
  return (
    <div className={`max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-8 ${className}`}>
      <SkeletonRegion
        label={label ?? defaultLabel}
        delayMs={delayMs}
        minHeightClass="min-h-[500px]"
        className="space-y-5"
      >
        <SkeletonToolbar hasSubtitle actions={1} tabs={3} hasSearch />
        {tab === 'perlu_dinilai' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <SkeletonBentoCard className="lg:col-span-4 p-4 space-y-2.5">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[var(--border-subtle)] p-3 flex items-center gap-3"
                >
                  <SkeletonAvatar size="sm" />
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <SkeletonBlock className="h-3.5 w-32" rounded="md" />
                    <SkeletonBlock className="h-3 w-24" tone="subtle" rounded="md" />
                  </div>
                </div>
              ))}
            </SkeletonBentoCard>
            <SkeletonBentoCard className="lg:col-span-8 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <SkeletonBlock className="h-5 w-52" rounded="md" />
                <SkeletonBlock className="h-8 w-24" rounded="xl" />
              </div>
              <SkeletonBlock className="h-44 w-full" rounded="xl" />
              <SkeletonText lines={3} />
            </SkeletonBentoCard>
          </div>
        ) : (
          <SkeletonTable rows={6} columns={['wide', 'badge', 'numeric', 'action']} />
        )}
      </SkeletonRegion>
    </div>
  );
};

/** 3-Zone Penilaian Spreadsheet grid skeleton (reused in PenilaianWorkspace & Course Nilai tab) */
export const PenilaianSpreadsheetSkeleton: React.FC<BasePageSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  className = '',
}) => {
  const t = useT();
  const body = (
    <SkeletonBentoCard className={`overflow-hidden ${className}`}>
      {/* Header row */}
      <div
        aria-hidden="true"
        className="flex items-center border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/55 h-11 px-4 gap-3"
      >
        <div className="w-52 shrink-0">
          <SkeletonBlock className="h-3.5 w-24" tone="subtle" rounded="md" />
        </div>
        <div className="flex-1 grid grid-cols-5 gap-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="flex justify-center">
              <SkeletonBlock className="h-3.5 w-14" tone="subtle" rounded="md" />
            </div>
          ))}
        </div>
        <div className="w-28 shrink-0 flex justify-end pl-3 border-l border-[var(--border-subtle)]">
          <SkeletonBlock className="h-3.5 w-16" tone="subtle" rounded="md" />
        </div>
      </div>
      {/* Score rows */}
      <div className="divide-y divide-[var(--border-subtle)]">
        {Array.from({ length: 8 }).map((_, rowIdx) => (
          <div key={rowIdx} aria-hidden="true" className="flex items-center h-11 px-4 gap-3">
            <div className="w-52 shrink-0 flex items-center gap-2.5">
              <SkeletonAvatar size="xs" />
              <SkeletonBlock
                className={`h-3.5 ${rowIdx % 2 === 0 ? 'w-32' : 'w-28'}`}
                rounded="md"
              />
            </div>
            <div className="flex-1 grid grid-cols-5 gap-3">
              {Array.from({ length: 5 }).map((_, colIdx) => (
                <div key={colIdx} className="flex justify-center">
                  <SkeletonBlock className="h-6 w-12" rounded="md" />
                </div>
              ))}
            </div>
            <div className="w-28 shrink-0 flex items-center justify-end gap-2 pl-3 border-l border-[var(--border-subtle)]">
              <SkeletonBlock className="h-4 w-10" rounded="md" />
              <SkeletonBlock className="h-5 w-7" rounded="full" />
            </div>
          </div>
        ))}
      </div>
    </SkeletonBentoCard>
  );

  if (delayMs === 0) return body;

  return (
    <SkeletonRegion
      label={label ?? t('states.loading.penilaian')}
      delayMs={delayMs}
      minHeightClass="min-h-[420px]"
    >
      {body}
    </SkeletonRegion>
  );
};

/** Full Penilaian Workspace page skeleton */
export const PenilaianPageSkeleton: React.FC<
  BasePageSkeletonProps & { tab?: PenilaianRouteTab }
> = ({ label, delayMs = DEFAULT_SKELETON_DELAY_MS, className = '' }) => {
  const t = useT();
  return (
    <div className={`max-w-[1440px] mx-auto px-5 sm:px-8 pt-5 pb-8 ${className}`}>
      <SkeletonRegion
        label={label ?? t('states.loading.penilaian')}
        delayMs={delayMs}
        minHeightClass="min-h-[560px]"
        className="space-y-4"
      >
        <SkeletonToolbar hasSubtitle={false} actions={2} tabs={3} hasSearch />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <SkeletonBentoCard key={idx} className="p-4 space-y-2">
              <SkeletonBlock className="h-3 w-24" tone="subtle" rounded="md" />
              <SkeletonBlock className="h-6 w-16" rounded="md" />
            </SkeletonBentoCard>
          ))}
        </div>
        <PenilaianSpreadsheetSkeleton delayMs={0} />
      </SkeletonRegion>
    </div>
  );
};

/** Assignment Detail skeleton (Overview split or Context Matrix grid) */
export const AssignmentDetailSkeleton: React.FC<
  BasePageSkeletonProps & { tab?: 'overview' | 'context_matrix' }
> = ({ tab = 'overview', label, delayMs = DEFAULT_SKELETON_DELAY_MS, className = '' }) => {
  const t = useT();
  return (
    <div className={`max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-8 ${className}`}>
      <SkeletonRegion
        label={label ?? t('states.loading.assignment')}
        delayMs={delayMs}
        minHeightClass="min-h-[520px]"
        className="space-y-5"
      >
        <SkeletonBentoCard className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-2 flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <SkeletonBlock className="h-5 w-20" rounded="full" />
                <SkeletonBlock className="h-4 w-28" tone="subtle" rounded="md" />
              </div>
              <SkeletonBlock className="h-7 w-72 max-w-full" rounded="lg" />
            </div>
            <SkeletonBlock className="h-9 w-32 shrink-0" rounded="xl" />
          </div>
        </SkeletonBentoCard>

        {tab === 'context_matrix' ? (
          <PenilaianSpreadsheetSkeleton delayMs={0} />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <SkeletonBentoCard className="lg:col-span-7 p-5 space-y-4">
              <SkeletonBlock className="h-4 w-32" rounded="md" />
              <SkeletonText lines={4} />
              <SkeletonBlock className="h-28 w-full" rounded="xl" />
            </SkeletonBentoCard>
            <SkeletonBentoCard className="lg:col-span-5 p-5 space-y-4">
              <SkeletonBlock className="h-4 w-36" rounded="md" />
              <div className="space-y-2.5">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <SkeletonBlock key={idx} className="h-14 w-full" rounded="xl" />
                ))}
              </div>
              <SkeletonBlock className="h-10 w-full" rounded="xl" />
            </SkeletonBentoCard>
          </div>
        )}
      </SkeletonRegion>
    </div>
  );
};

/** Lesson reading + outline sidebar skeleton */
export const LessonPageSkeleton: React.FC<BasePageSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  className = '',
}) => {
  const t = useT();
  return (
    <div className={`max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-10 ${className}`}>
      <SkeletonRegion
        label={label ?? t('states.loading.lesson')}
        delayMs={delayMs}
        minHeightClass="min-h-[520px]"
        className="grid grid-cols-1 lg:grid-cols-12 gap-5"
      >
        <SkeletonBentoCard className="lg:col-span-8 p-6 space-y-5">
          <div className="space-y-2">
            <SkeletonBlock className="h-5 w-24" rounded="full" />
            <SkeletonBlock className="h-7 w-3/4" rounded="lg" />
          </div>
          <SkeletonBlock className="h-48 w-full" rounded="2xl" />
          <SkeletonText lines={5} />
          <SkeletonText lines={3} />
        </SkeletonBentoCard>
        <SkeletonBentoCard className="lg:col-span-4 p-5 space-y-3 self-start">
          <SkeletonBlock className="h-4 w-28" rounded="md" />
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, idx) => (
              <SkeletonBlock key={idx} className="h-10 w-full" rounded="xl" />
            ))}
          </div>
        </SkeletonBentoCard>
      </SkeletonRegion>
    </div>
  );
};

/** Finder-style Files workspace skeleton (desktop split & mobile stacked) */
export const FilesWorkspaceSkeleton: React.FC<
  BasePageSkeletonProps & { mobile?: boolean; embedded?: boolean }
> = ({
  mobile = false,
  embedded = false,
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  className = '',
}) => {
  const t = useT();
  const inner = mobile ? (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <SkeletonBlock className="h-9 flex-1" rounded="xl" />
        <SkeletonBlock className="h-9 w-24 shrink-0" rounded="xl" />
      </div>
      <div className="space-y-2">
        {Array.from({ length: 6 }).map((_, idx) => (
          <SkeletonBentoCard key={idx} className="p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-1 min-w-0">
              <SkeletonBlock className="h-9 w-9 shrink-0" rounded="xl" />
              <div className="space-y-1.5 flex-1 min-w-0">
                <SkeletonBlock className="h-3.5 w-40 max-w-full" rounded="md" />
                <SkeletonBlock className="h-3 w-24" tone="subtle" rounded="md" />
              </div>
            </div>
            <SkeletonBlock className="h-7 w-7 shrink-0" rounded="lg" />
          </SkeletonBentoCard>
        ))}
      </div>
    </div>
  ) : (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <SkeletonBlock className="h-9 w-48" rounded="xl" />
          <SkeletonBlock className="h-9 w-28" rounded="xl" />
        </div>
        <div className="flex items-center gap-2">
          <SkeletonBlock className="h-9 w-48" rounded="xl" />
          <SkeletonBlock className="h-9 w-28" rounded="xl" />
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <SkeletonBentoCard className="hidden lg:block lg:col-span-3 p-3.5 space-y-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <SkeletonBlock key={idx} className="h-9 w-full" tone={idx === 0 ? 'default' : 'subtle'} rounded="xl" />
          ))}
        </SkeletonBentoCard>
        <div className="lg:col-span-9">
          <SkeletonTable rows={6} columns={['wide', 'text', 'numeric', 'action']} />
        </div>
      </div>
    </div>
  );

  if (embedded) {
    if (delayMs === 0) return <div className={className}>{inner}</div>;
    return (
      <SkeletonRegion
        label={label ?? t('files.loading')}
        delayMs={delayMs}
        minHeightClass="min-h-[360px]"
        className={className}
      >
        {inner}
      </SkeletonRegion>
    );
  }

  return (
    <div className={`max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-8 ${className}`}>
      <SkeletonRegion
        label={label ?? t('files.loading')}
        delayMs={delayMs}
        minHeightClass="min-h-[480px]"
      >
        {inner}
      </SkeletonRegion>
    </div>
  );
};

/** Student Practice workspace skeleton */
export const PracticePageSkeleton: React.FC<BasePageSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  className = '',
}) => {
  const t = useT();
  return (
    <div className={`max-w-4xl mx-auto px-5 sm:px-8 pt-6 pb-10 ${className}`}>
      <SkeletonRegion
        label={label ?? t('states.loading.practice')}
        delayMs={delayMs}
        minHeightClass="min-h-[480px]"
        className="space-y-5"
      >
        <SkeletonToolbar hasSubtitle actions={1} />
        <SkeletonBentoCard className="p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <SkeletonBlock className="h-5 w-28" rounded="full" />
            <SkeletonBlock className="h-4 w-16" tone="subtle" rounded="md" />
          </div>
          <SkeletonText lines={3} variant="heading" />
          <div className="space-y-2.5 pt-2">
            {Array.from({ length: 4 }).map((_, idx) => (
              <SkeletonBlock key={idx} className="h-12 w-full" rounded="xl" />
            ))}
          </div>
          <div className="flex justify-end pt-2">
            <SkeletonBlock className="h-10 w-32" rounded="xl" />
          </div>
        </SkeletonBentoCard>
      </SkeletonRegion>
    </div>
  );
};

/** Live Class interactive session skeleton */
export const LiveClassPageSkeleton: React.FC<
  BasePageSkeletonProps & { isLecturer?: boolean }
> = ({ isLecturer = false, label, delayMs = DEFAULT_SKELETON_DELAY_MS, className = '' }) => {
  const t = useT();
  return (
    <div className={`max-w-5xl mx-auto px-5 sm:px-8 pt-5 pb-10 ${className}`}>
      <SkeletonRegion
        label={label ?? t('liveClass.loading')}
        delayMs={delayMs}
        minHeightClass="min-h-[520px]"
        className="space-y-5"
      >
        <SkeletonBentoCard className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <SkeletonBlock className="h-9 w-9" rounded="xl" />
            <div className="space-y-1.5">
              <SkeletonBlock className="h-5 w-52 max-w-full" rounded="md" />
              <SkeletonBlock className="h-3 w-36" tone="subtle" rounded="md" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-7 w-24" rounded="full" />
            <SkeletonBlock className="h-9 w-24" rounded="xl" />
          </div>
        </SkeletonBentoCard>

        <div className={`grid grid-cols-1 ${isLecturer ? 'lg:grid-cols-12' : ''} gap-5`}>
          <SkeletonBentoCard className={`${isLecturer ? 'lg:col-span-8' : ''} p-6 space-y-5`}>
            <SkeletonBlock className="h-2 w-full" rounded="full" />
            <SkeletonText lines={3} variant="heading" />
            <div className="space-y-2.5">
              {Array.from({ length: 4 }).map((_, idx) => (
                <SkeletonBlock key={idx} className="h-12 w-full" rounded="xl" />
              ))}
            </div>
          </SkeletonBentoCard>
          {isLecturer && (
            <SkeletonBentoCard className="lg:col-span-4 p-4 space-y-3">
              <SkeletonBlock className="h-4 w-32" rounded="md" />
              {Array.from({ length: 5 }).map((_, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <SkeletonAvatar size="xs" />
                    <SkeletonBlock className="h-3.5 w-24" rounded="md" />
                  </div>
                  <SkeletonBlock className="h-5 w-14" rounded="full" />
                </div>
              ))}
            </SkeletonBentoCard>
          )}
        </div>
      </SkeletonRegion>
    </div>
  );
};

/** 3-Pane Activity Builder authoring skeleton */
export const BuilderPageSkeleton: React.FC<BasePageSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  className = '',
}) => {
  const t = useT();
  return (
    <div className={`px-4 sm:px-6 pt-4 pb-8 ${className}`}>
      <SkeletonRegion
        label={label ?? t('builder.loading')}
        delayMs={delayMs}
        minHeightClass="min-h-[560px]"
        className="space-y-4"
      >
        <div className="h-13 px-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <SkeletonBlock className="h-8 w-8" rounded="xl" />
            <SkeletonBlock className="h-5 w-48" rounded="md" />
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-8 w-20" rounded="xl" />
            <SkeletonBlock className="h-8 w-24" rounded="xl" />
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[500px]">
          <SkeletonBentoCard className="hidden lg:block lg:col-span-3 p-3.5 space-y-2.5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <SkeletonBlock key={idx} className="h-12 w-full" tone={idx === 0 ? 'default' : 'subtle'} rounded="xl" />
            ))}
          </SkeletonBentoCard>
          <SkeletonBentoCard className="lg:col-span-6 p-6 space-y-4">
            <SkeletonBlock className="h-6 w-2/3" rounded="lg" />
            <SkeletonBlock className="h-32 w-full" rounded="xl" />
            <div className="space-y-2.5">
              <SkeletonBlock className="h-11 w-full" rounded="xl" />
              <SkeletonBlock className="h-11 w-full" rounded="xl" />
              <SkeletonBlock className="h-11 w-full" rounded="xl" />
            </div>
          </SkeletonBentoCard>
          <SkeletonBentoCard className="hidden lg:block lg:col-span-3 p-4 space-y-3.5">
            <SkeletonBlock className="h-4 w-28" rounded="md" />
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="space-y-1.5">
                <SkeletonBlock className="h-3 w-20" tone="subtle" rounded="md" />
                <SkeletonBlock className="h-9 w-full" rounded="xl" />
              </div>
            ))}
          </SkeletonBentoCard>
        </div>
      </SkeletonRegion>
    </div>
  );
};

/** RPS Syllabus Editor skeleton */
export const RpsEditorSkeleton: React.FC<BasePageSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  className = '',
}) => {
  const t = useT();
  return (
    <div className={`max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-10 ${className}`}>
      <SkeletonRegion
        label={label ?? t('states.loading.rps')}
        delayMs={delayMs}
        minHeightClass="min-h-[540px]"
        className="space-y-5"
      >
        <SkeletonToolbar hasSubtitle actions={2} tabs={4} />
        <SkeletonBentoCard className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="space-y-2">
                <SkeletonBlock className="h-3 w-28" tone="subtle" rounded="md" />
                <SkeletonBlock className="h-10 w-full" rounded="xl" />
              </div>
            ))}
          </div>
          <SkeletonTable rows={5} columns={['text', 'wide', 'badge', 'numeric']} />
        </SkeletonBentoCard>
      </SkeletonRegion>
    </div>
  );
};

/** Analytics & Research (Wawasan) skeleton */
export const AnalyticsPageSkeleton: React.FC<BasePageSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  className = '',
}) => {
  const t = useT();
  return (
    <div className={`max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-10 ${className}`}>
      <SkeletonRegion
        label={label ?? t('states.loading.analytics')}
        delayMs={delayMs}
        minHeightClass="min-h-[540px]"
        className="space-y-5"
      >
        <SkeletonToolbar hasSubtitle actions={1} tabs={2} />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, idx) => (
            <SkeletonBentoCard key={idx} className="p-4 space-y-2">
              <SkeletonBlock className="h-3 w-24" tone="subtle" rounded="md" />
              <SkeletonBlock className="h-7 w-16" rounded="md" />
              <SkeletonBlock className="h-2.5 w-20" tone="subtle" rounded="md" />
            </SkeletonBentoCard>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {Array.from({ length: 2 }).map((_, idx) => (
            <SkeletonBentoCard key={idx} className="p-5 space-y-4">
              <SkeletonBlock className="h-4 w-44" rounded="md" />
              <div className="h-44 flex items-end gap-2.5 pt-4">
                {['h-[45%]', 'h-[72%]', 'h-[60%]', 'h-[88%]', 'h-[52%]', 'h-[78%]', 'h-[65%]'].map(
                  (heightClass, barIdx) => (
                    <div key={barIdx} className="flex-1 flex flex-col justify-end h-full">
                      <SkeletonBlock
                        className={`w-full ${heightClass}`}
                        rounded="lg"
                        tone={barIdx % 2 === 0 ? 'default' : 'subtle'}
                      />
                    </div>
                  )
                )}
              </div>
            </SkeletonBentoCard>
          ))}
        </div>
        <SkeletonTable rows={4} columns={['wide', 'numeric', 'numeric', 'badge']} />
      </SkeletonRegion>
    </div>
  );
};

/** Notifications page skeleton */
export const NotificationsPageSkeleton: React.FC<
  BasePageSkeletonProps & { count?: number; embedded?: boolean }
> = ({ count = 5, embedded = false, label, delayMs = DEFAULT_SKELETON_DELAY_MS, className = '' }) => {
  const t = useT();
  const rows = (
    <div className="divide-y divide-[var(--border-subtle)]">
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} aria-hidden="true" className="p-4 flex items-start gap-3">
          <SkeletonBlock className="w-9 h-9 shrink-0" rounded="xl" />
          <div className="flex-1 min-w-0 space-y-2">
            <SkeletonBlock className="h-3.5 w-3/4 max-w-full" rounded="md" />
            <SkeletonBlock className="h-3 w-1/2 max-w-full" tone="subtle" rounded="md" />
          </div>
          <SkeletonBlock className="h-3 w-12 shrink-0" tone="subtle" rounded="md" />
        </div>
      ))}
    </div>
  );

  if (embedded) {
    return (
      <SkeletonRegion
        label={label ?? t('states.loading.notifications')}
        delayMs={delayMs}
        minHeightClass="min-h-[220px]"
        className={className}
      >
        {rows}
      </SkeletonRegion>
    );
  }

  return (
    <div className={`max-w-4xl mx-auto px-5 sm:px-8 pt-6 pb-8 ${className}`}>
      <SkeletonRegion
        label={label ?? t('states.loading.notifications')}
        delayMs={delayMs}
        minHeightClass="min-h-[420px]"
        className="space-y-4"
      >
        <SkeletonToolbar hasSubtitle actions={1} tabs={2} />
        <SkeletonBentoCard className="overflow-hidden">{rows}</SkeletonBentoCard>
      </SkeletonRegion>
    </div>
  );
};

/** User Settings page skeleton */
export const SettingsPageSkeleton: React.FC<BasePageSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  className = '',
}) => {
  const t = useT();
  return (
    <div className={`max-w-5xl mx-auto px-5 sm:px-8 pt-6 pb-10 ${className}`}>
      <SkeletonRegion
        label={label ?? t('states.loading.settings')}
        delayMs={delayMs}
        minHeightClass="min-h-[480px]"
        className="space-y-5"
      >
        <SkeletonToolbar hasSubtitle actions={0} />
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          <SkeletonBentoCard className="md:col-span-3 p-3 space-y-1.5 self-start">
            {Array.from({ length: 4 }).map((_, idx) => (
              <SkeletonBlock key={idx} className="h-9 w-full" tone={idx === 0 ? 'default' : 'subtle'} rounded="xl" />
            ))}
          </SkeletonBentoCard>
          <SkeletonBentoCard className="md:col-span-9 p-6 space-y-5">
            <div className="flex items-center gap-4">
              <SkeletonAvatar size="xl" />
              <div className="space-y-2 flex-1">
                <SkeletonBlock className="h-5 w-44" rounded="md" />
                <SkeletonBlock className="h-3.5 w-60 max-w-full" tone="subtle" rounded="md" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="space-y-2">
                  <SkeletonBlock className="h-3 w-24" tone="subtle" rounded="md" />
                  <SkeletonBlock className="h-10 w-full" rounded="xl" />
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <SkeletonBlock className="h-9 w-28" rounded="xl" />
            </div>
          </SkeletonBentoCard>
        </div>
      </SkeletonRegion>
    </div>
  );
};

/** Help & Support Report page skeleton */
export const HelpPageSkeleton: React.FC<BasePageSkeletonProps> = ({
  label,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
  className = '',
}) => {
  const t = useT();
  return (
    <div className={`max-w-5xl mx-auto px-5 sm:px-8 pt-6 pb-10 ${className}`}>
      <SkeletonRegion
        label={label ?? t('states.loading.help')}
        delayMs={delayMs}
        minHeightClass="min-h-[460px]"
        className="space-y-5"
      >
        <SkeletonToolbar hasSubtitle actions={0} />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <SkeletonBentoCard className="lg:col-span-6 p-5 space-y-4">
            <SkeletonBlock className="h-5 w-40" rounded="md" />
            <SkeletonBlock className="h-10 w-full" rounded="xl" />
            <SkeletonBlock className="h-28 w-full" rounded="xl" />
            <SkeletonBlock className="h-10 w-32" rounded="xl" />
          </SkeletonBentoCard>
          <SkeletonBentoCard className="lg:col-span-6 p-5 space-y-3">
            <SkeletonBlock className="h-5 w-36" rounded="md" />
            {Array.from({ length: 4 }).map((_, idx) => (
              <SkeletonBlock key={idx} className="h-14 w-full" rounded="xl" />
            ))}
          </SkeletonBentoCard>
        </div>
      </SkeletonRegion>
    </div>
  );
};
