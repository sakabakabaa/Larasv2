import React from 'react';
import { useT } from '../../../i18n';
import {
  DEFAULT_SKELETON_DELAY_MS,
  type RouteSkeletonSpec,
} from '../../../shared/skeletonRouting';
import {
  AdminAiProvidersSkeleton,
  AdminAuditSkeleton,
  AdminCalendarSkeleton,
  AdminCoursesSkeleton,
  AdminErrorsSkeleton,
  AdminOverviewSkeleton,
  AdminSupportSkeleton,
  AdminUser360Skeleton,
  AdminUsersSkeleton,
} from './AdminSkeletons';
import {
  AnalyticsPageSkeleton,
  AssignmentDetailSkeleton,
  AuthPageSkeleton,
  BuilderPageSkeleton,
  CalendarPageSkeleton,
  CoursesDirectorySkeletonView,
  CourseWorkspaceSkeleton,
  FilesWorkspaceSkeleton,
  HelpPageSkeleton,
  HomeDashboardSkeleton,
  LessonPageSkeleton,
  LiveClassPageSkeleton,
  NotificationsPageSkeleton,
  PenilaianPageSkeleton,
  PracticePageSkeleton,
  RpsEditorSkeleton,
  SettingsPageSkeleton,
  TugasPageSkeleton,
} from './PageSkeletons';
import { SkeletonAvatar, SkeletonBlock } from './primitives';
import { useDelayedLoading } from './useDelayedLoading';

export interface RouteSkeletonProps {
  spec: RouteSkeletonSpec;
  delayMs?: number;
}

/**
 * Renders the exact page skeleton corresponding to a RouteSkeletonSpec.
 */
export const RouteSkeleton: React.FC<RouteSkeletonProps> = ({
  spec,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
}) => {
  const t = useT();
  const label = t(spec.labelKey);

  switch (spec.kind) {
    case 'auth':
      return <AuthPageSkeleton label={label} delayMs={delayMs} />;
    case 'home-lecturer':
      return <HomeDashboardSkeleton variant="lecturer" label={label} delayMs={delayMs} />;
    case 'home-student':
      return <HomeDashboardSkeleton variant="student" label={label} delayMs={delayMs} />;
    case 'courses-directory':
      return (
        <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-6 pb-8">
          <CoursesDirectorySkeletonView
            tiles={spec.roleHint === 'dosen' ? 3 : 4}
            includeHeader
            label={label}
            delayMs={delayMs}
          />
        </div>
      );
    case 'calendar':
      return <CalendarPageSkeleton label={label} delayMs={delayMs} />;
    case 'course-workspace':
      return (
        <CourseWorkspaceSkeleton
          tab={spec.courseTab ?? 'materi'}
          role={spec.roleHint}
          label={label}
          delayMs={delayMs}
        />
      );
    case 'tugas':
      return (
        <TugasPageSkeleton
          tab={spec.tugasTab ?? 'semua'}
          label={label}
          delayMs={delayMs}
        />
      );
    case 'penilaian':
      return (
        <PenilaianPageSkeleton
          tab={spec.penilaianTab ?? 'nilai'}
          label={label}
          delayMs={delayMs}
        />
      );
    case 'assignment':
      return (
        <AssignmentDetailSkeleton
          tab={spec.assignmentTab ?? 'overview'}
          label={label}
          delayMs={delayMs}
        />
      );
    case 'lesson':
      return <LessonPageSkeleton label={label} delayMs={delayMs} />;
    case 'files':
      return <FilesWorkspaceSkeleton label={label} delayMs={delayMs} />;
    case 'practice':
      return <PracticePageSkeleton label={label} delayMs={delayMs} />;
    case 'live-class':
      return (
        <LiveClassPageSkeleton
          isLecturer={spec.roleHint === 'dosen'}
          label={label}
          delayMs={delayMs}
        />
      );
    case 'builder':
      return <BuilderPageSkeleton label={label} delayMs={delayMs} />;
    case 'rps':
      return <RpsEditorSkeleton label={label} delayMs={delayMs} />;
    case 'analytics':
      return <AnalyticsPageSkeleton label={label} delayMs={delayMs} />;
    case 'notifications':
      return <NotificationsPageSkeleton label={label} delayMs={delayMs} />;
    case 'settings':
      return <SettingsPageSkeleton label={label} delayMs={delayMs} />;
    case 'help':
      return <HelpPageSkeleton label={label} delayMs={delayMs} />;
    case 'admin-overview':
      return <AdminOverviewSkeleton label={label} delayMs={delayMs} />;
    case 'admin-support':
      return <AdminSupportSkeleton label={label} delayMs={delayMs} />;
    case 'admin-users':
      return <AdminUsersSkeleton label={label} delayMs={delayMs} />;
    case 'admin-user-360':
      return <AdminUser360Skeleton label={label} delayMs={delayMs} />;
    case 'admin-calendar':
      return <AdminCalendarSkeleton label={label} delayMs={delayMs} />;
    case 'admin-courses':
      return <AdminCoursesSkeleton label={label} delayMs={delayMs} />;
    case 'admin-ai':
      return <AdminAiProvidersSkeleton label={label} delayMs={delayMs} />;
    case 'admin-errors':
      return <AdminErrorsSkeleton label={label} delayMs={delayMs} />;
    case 'admin-audit':
      return <AdminAuditSkeleton label={label} delayMs={delayMs} />;
  }
};

export interface AppShellSkeletonProps {
  spec: RouteSkeletonSpec;
  desktopCollapsed?: boolean;
  delayMs?: number;
}

/**
 * Full-viewport cold-boot skeleton matching LARAS Sidebar (224px / 64px),
 * Sticky Header (64px), Mobile Bottom Tab Bar (<1024px), and route-matched body.
 * Respects the 150ms anti-flash delay before painting shimmer blocks.
 */
export const AppShellSkeleton: React.FC<AppShellSkeletonProps> = ({
  spec,
  desktopCollapsed = false,
  delayMs = DEFAULT_SKELETON_DELAY_MS,
}) => {
  const t = useT();
  const visible = useDelayedLoading(true, delayMs);
  const statusLabel = t(spec.labelKey);

  if (spec.chrome === 'auth') {
    return <AuthPageSkeleton label={statusLabel} delayMs={delayMs} />;
  }

  if (!visible) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        aria-label={statusLabel}
        className="min-h-screen w-full bg-[var(--bg-canvas)]"
      >
        <span className="sr-only">{statusLabel}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={statusLabel}
      className="relative isolate min-h-screen w-full max-w-full bg-[var(--bg-canvas)] text-[var(--text-ink)] flex pt-[var(--impersonation-bar-h)]"
    >
      <span className="sr-only">{statusLabel}</span>

      {/* Desktop Sidebar Skeleton (exact 224px / 64px geometry) */}
      <aside
        aria-hidden="true"
        className={`hidden lg:flex lg:flex-col lg:sticky lg:top-[var(--impersonation-bar-h)] lg:h-[calc(100vh-var(--impersonation-bar-h))] shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] ${
          desktopCollapsed ? 'w-16' : 'w-56'
        }`}
      >
        {/* Brand header (h-16) */}
        <div
          className={`h-16 flex items-center border-b border-[var(--border-subtle)]/70 ${
            desktopCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <SkeletonBlock className="w-8 h-8" rounded="xl" />
            {!desktopCollapsed && <SkeletonBlock className="h-4 w-20" rounded="md" />}
          </div>
          {!desktopCollapsed && <SkeletonBlock className="w-7 h-7" tone="subtle" rounded="lg" />}
        </div>

        {/* Grouped nav items */}
        <div className="flex-1 overflow-hidden p-3 space-y-5">
          <div className="space-y-1.5">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className={`h-9 flex items-center rounded-xl ${
                  desktopCollapsed ? 'justify-center px-0' : 'px-3 gap-2.5'
                }`}
              >
                <SkeletonBlock className="w-4 h-4 shrink-0" rounded="md" />
                {!desktopCollapsed && (
                  <SkeletonBlock
                    className={`h-3.5 ${idx === 0 ? 'w-24' : idx === 1 ? 'w-28' : 'w-20'}`}
                    tone={idx === 0 ? 'default' : 'subtle'}
                    rounded="md"
                  />
                )}
              </div>
            ))}
          </div>

          <div className="border-t border-[var(--border-subtle)] pt-3 space-y-1.5">
            {!desktopCollapsed && (
              <SkeletonBlock className="h-2.5 w-16 mx-3 mb-2" tone="subtle" rounded="md" />
            )}
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className={`h-9 flex items-center rounded-xl ${
                  desktopCollapsed ? 'justify-center px-0' : 'px-3 gap-2.5'
                }`}
              >
                <SkeletonBlock className="w-4 h-4 shrink-0" tone="subtle" rounded="md" />
                {!desktopCollapsed && (
                  <SkeletonBlock className="h-3.5 w-24" tone="subtle" rounded="md" />
                )}
              </div>
            ))}
          </div>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 min-w-0 max-w-full flex flex-col">
        {/* Sticky Top Header (exact h-16) */}
        <header
          aria-hidden="true"
          className="sticky top-[var(--impersonation-bar-h)] z-30 h-16 bg-[var(--bg-canvas)]/92 backdrop-blur-md border-b border-[var(--border-subtle)]/70 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3"
        >
          {/* Mobile left menu + brand icon */}
          <div className="flex lg:hidden items-center gap-2.5">
            <SkeletonBlock className="w-9 h-9" rounded="xl" />
            <SkeletonBlock className="w-8 h-8" rounded="xl" />
          </div>

          <div className="hidden lg:block" />

          {/* Right utilities: search + icon buttons + avatar */}
          <div className="flex items-center gap-2 shrink-0">
            <SkeletonBlock className="lg:hidden w-9 h-9" rounded="xl" />
            <SkeletonBlock className="hidden lg:block h-9 w-56 xl:w-64" rounded="xl" />
            <SkeletonBlock className="w-9 h-9" rounded="xl" />
            <SkeletonBlock className="w-9 h-9" rounded="xl" />
            <SkeletonAvatar size="sm" />
          </div>
        </header>

        {/* Route-matched Page Body */}
        <main className="flex-1 min-w-0 max-w-full pb-24 lg:pb-10">
          <RouteSkeleton spec={spec} delayMs={0} />
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (<1024px) */}
      <nav
        aria-hidden="true"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-[var(--bg-surface)]/95 backdrop-blur-md border-t border-[var(--border-subtle)] px-3 flex items-center justify-around"
      >
        {Array.from({ length: 4 }).map((_, idx) => (
          <div key={idx} className="flex flex-col items-center gap-1.5">
            <SkeletonBlock className="w-5 h-5" tone={idx === 0 ? 'default' : 'subtle'} rounded="md" />
            <SkeletonBlock className="h-2.5 w-10" tone="subtle" rounded="md" />
          </div>
        ))}
      </nav>
    </div>
  );
};
