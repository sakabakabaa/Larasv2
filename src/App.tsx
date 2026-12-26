/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { lazy, Suspense, useEffect, useState } from 'react';
import {
  BookOpen,
  FileText,
  FolderOpen,
  Home,
  Inbox,
  Menu,
  MessageCircle,
  Search,
  Shield,
  Sparkles,
  Users,
} from 'lucide-react';
import { LMSProvider, useLMS } from './context/LMSContext';
import { FilePreviewProvider } from './context/FilePreviewContext';
import { MotionProvider } from './context/MotionContext';
import { ThemeProvider } from './context/ThemeContext';
import { I18nProvider, useI18n } from './i18n';
import {
  AnimatedModal,
  CountBadgePop,
  ErrorShake,
  PageTransition,
  SlidingTabIndicator,
} from './components/motion';
import { lazyView } from './components/lazyView';
import { StudentPracticeView } from './components/StudentPracticeViewLazy';
import { LoginPage } from './components/LoginPage';
import {
  LEGAL_NAV_EVENT,
  LegalNoticePage,
  getLegalNoticeFromPath,
  openLegalNotice,
  takeAddressBeforeNotice,
  type LegalNoticeKind,
} from './components/LegalNoticePage';
import { AccountGuards } from './components/AccountGuards';
import { Sidebar } from './components/Sidebar';
import { BreadcrumbBar } from './components/BreadcrumbBar';
import { HomeDashboard } from './components/HomeDashboard';
import { DesktopOnlyGate } from './components/workspace/DesktopOnlyGate';
import { NotificationBell } from './components/notifications/NotificationBell';
import { FloatingChatWidget } from './components/FloatingChatWidget';
import { CommandPalette } from './components/CommandPalette';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastContainer } from './components/Toast';
import { AssistantDrawer } from './components/AssistantDrawer';
import { UserMenu } from './components/UserMenu';
import { ProfilePictureEditorModal } from './components/profile/ProfilePictureEditorModal';
import { LarasLogo } from './components/LarasLogo';
import { ImpersonationBar } from './components/ImpersonationBar';
import { RevertCredentialPage } from './components/RevertCredentialPage';
import {
  GlobalStepUpDialog,
  GlobalUpgradeImpersonationDialog,
} from './components/admin/ImpersonationDialogs';
import {
  ForbiddenState,
  LogoLoader,
  OfflineBanner,
  SessionExpiredBanner,
} from './components/states';
import {
  extractRevertTokenFromSearch,
  stripQueryParamFromUrl,
} from './shared/impersonation';
import {
  getHeaderUtilities,
  getMobileNavItems,
  PrimaryNavId,
} from './shared/navigation';

import { AppBackdrop } from './components/AppBackdrop';
import { HorizonGlobeBackground } from './components/HorizonGlobeBackground';
import { PwaInstallPrompt } from './components/pwa/PwaInstallPrompt';
import { PwaUpdateBanner } from './components/pwa/PwaUpdateBanner';

const DevThemePage = lazy(() =>
  import('./components/DevThemePage').then((m) => ({ default: m.DevThemePage }))
);
const ControlsLab = lazy(() =>
  import('./components/ui/controls/ControlsLab').then((m) => ({ default: m.ControlsLab }))
);

// Each screen is its own download, fetched on first use or while the browser is idle (see useViewPreload).
const CoursesDirectoryView = lazyView(() =>
  import('./components/CoursesDirectoryView').then((m) => m.CoursesDirectoryView)
);
const CalendarView = lazyView(() =>
  import('./components/CalendarView').then((m) => m.CalendarView)
);
const CourseWorkspace = lazyView(() =>
  import('./components/CourseWorkspace').then((m) => m.CourseWorkspace)
);
const AssignmentDetailView = lazyView(() =>
  import('./components/AssignmentDetailView').then((m) => m.AssignmentDetailView)
);
const LiveClassView = lazyView(() =>
  import('./components/LiveClassView').then((m) => m.LiveClassView)
);
const LiveClassGradingView = lazyView(() =>
  import('./components/grading/LiveClassGradingView').then((m) => m.LiveClassGradingView)
);
const ActivityBuilderView = lazyView(() =>
  import('./components/ActivityBuilderView').then((m) => m.ActivityBuilderView)
);
const RpsEditorView = lazyView(() =>
  import('./components/rps/RpsEditorView').then((m) => m.RpsEditorView)
);
const LessonView = lazyView(() =>
  import('./components/LessonView').then((m) => m.LessonView)
);
const TugasView = lazyView(() =>
  import('./components/TugasView').then((m) => m.TugasView)
);
const PenilaianWorkspace = lazyView(() =>
  import('./components/penilaian').then((m) => m.PenilaianWorkspace)
);
const AdminCoursesView = lazyView(() =>
  import('./components/admin/AdminCoursesView').then((m) => m.AdminCoursesView)
);
const CourseFilesView = lazyView(() =>
  import('./components/CourseFilesView').then((m) => m.CourseFilesView)
);
const AIStudioView = lazyView(() =>
  import('./components/AIStudioView').then((m) => m.AIStudioView)
);
const AnalyticsResearchView = lazyView(() =>
  import('./components/AnalyticsResearchView').then((m) => m.AnalyticsResearchView)
);
const NotificationsPage = lazyView(() =>
  import('./components/notifications/NotificationsPage').then((m) => m.NotificationsPage)
);
const AdminOverviewView = lazyView(() =>
  import('./components/admin/AdminOverviewView').then((m) => m.AdminOverviewView)
);
const AdminSupportView = lazyView(() =>
  import('./components/admin/AdminSupportView').then((m) => m.AdminSupportView)
);
const AdminUsersView = lazyView(() =>
  import('./components/admin/AdminUsersView').then((m) => m.AdminUsersView)
);
const AdminUser360View = lazyView(() =>
  import('./components/admin/AdminUser360View').then((m) => m.AdminUser360View)
);
const AdminAiProvidersView = lazyView(() =>
  import('./components/admin/AdminAiProvidersView').then((m) => m.AdminAiProvidersView)
);
const AdminAcademicCalendarView = lazyView(() =>
  import('./components/admin/AdminAcademicCalendarView').then((m) => m.AdminAcademicCalendarView)
);
const AdminAuditView = lazyView(() =>
  import('./components/admin/AdminAuditView').then((m) => m.AdminAuditView)
);
const AdminErrorsView = lazyView(() =>
  import('./components/admin/AdminErrorsView').then((m) => m.AdminErrorsView)
);
const HelpReportView = lazyView(() =>
  import('./components/SettingsHelpAuditViews').then((m) => m.HelpReportView)
);
const UserSettingsView = lazyView(() =>
  import('./components/SettingsHelpAuditViews').then((m) => m.UserSettingsView)
);

const SHARED_VIEWS = [NotificationsPage, UserSettingsView, HelpReportView];
const COURSE_VIEWS = [
  CourseWorkspace,
  AssignmentDetailView,
  LiveClassView,
  LessonView,
  TugasView,
  CoursesDirectoryView,
  CalendarView,
  CourseFilesView,
];
const VIEWS_TO_PRELOAD: Record<string, { preload: () => Promise<void> }[]> = {
  mahasiswa: [...COURSE_VIEWS, StudentPracticeView, ...SHARED_VIEWS],
  dosen: [
    ...COURSE_VIEWS,
    PenilaianWorkspace,
    LiveClassGradingView,
    ActivityBuilderView,
    RpsEditorView,
    AIStudioView,
    AnalyticsResearchView,
    ...SHARED_VIEWS,
  ],
  admin: [
    AdminOverviewView,
    AdminUsersView,
    AdminUser360View,
    AdminSupportView,
    AdminCoursesView,
    AdminAcademicCalendarView,
    AdminAiProvidersView,
    AdminAuditView,
    AdminErrorsView,
    ...SHARED_VIEWS,
  ],
};

/**
 * Downloads the role's other screens one by one once the page is quiet, so moving
 * around stays instant and screens still open when the connection drops.
 */
function useViewPreload(role: string | null): void {
  useEffect(() => {
    const views = role ? VIEWS_TO_PRELOAD[role] : undefined;
    if (!views) return;
    let cancelled = false;
    let timer = 0;
    const next = (index: number) => {
      if (cancelled || index >= views.length) return;
      const run = () => {
        if (cancelled) return;
        // A failed background download is not an error: the screen retries when opened.
        void views[index].preload().catch(() => {}).then(() => next(index + 1));
      };
      if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 5000 });
      else timer = globalThis.setTimeout(run, 300) as unknown as number;
    };
    timer = window.setTimeout(() => next(0), 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [role]);
}

const MOBILE_ICONS: Record<PrimaryNavId, React.FC<{ className?: string }>> = {
  beranda: Home,
  kelas: BookOpen,
  tugas: FileText,
  berkas: FolderOpen,
  latihan: Sparkles,
  dukungan: Inbox,
  pengguna: Users,
  audit: Shield,
};

/** Shared timing so the header, the dock and the dock highlight all move on the same curve. */
const DOCK_EASE: [number, number, number, number] = [0.32, 0.72, 0, 1];
const DOCK_DURATION_S = 0.42;
const DOCK_MOTION_CLASS = 'duration-[420ms] ease-[cubic-bezier(0.32,0.72,0,1)]';

const AppShell: React.FC = () => {
  const {
    authUser,
    authLoading,
    role,
    route,
    navigate,
    setSearchOpen,
    chatOpen,
    chatUnreadCount,
    openChat,
    pushToast,
    isOffline,
    courses,
    workspaceLoading,
    workspaceError,
    workspaceOfflineCachedAt,
    sessionExpired,
    setSessionExpired,
    login,
    refreshSession,
    refreshWorkspace,
  } = useLMS();
  const { t, locale } = useI18n();
  useViewPreload(authUser && !authUser.mustChangePassword ? role : null);
  const [legalNoticeKind, setLegalNoticeKind] = useState<LegalNoticeKind | null>(() => {
    if (typeof window === 'undefined') return null;
    return getLegalNoticeFromPath(window.location.pathname);
  });
  const [revertCredentialToken, setRevertCredentialToken] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return extractRevertTokenFromSearch(window.location.search);
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [mobileChromeHidden, setMobileChromeHidden] = useState(false);
  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthIdentifier, setReauthIdentifier] = useState('');
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthBusy, setReauthBusy] = useState(false);
  const [reauthError, setReauthError] = useState<string | null>(null);

  // Threads-style synchronized auto-hide for mobile header + floating bottom pill
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let lastY = window.scrollY;
    let ticking = false;

    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        const y = window.scrollY;
        const delta = y - lastY;
        const nearBottom =
          window.innerHeight + y >= document.documentElement.scrollHeight - 24;
        if (y <= 48 || nearBottom) {
          setMobileChromeHidden(false);
        } else if (delta > 12) {
          setMobileChromeHidden(true);
        } else if (delta < -10) {
          setMobileChromeHidden(false);
        }
        lastY = y;
        ticking = false;
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Always reveal mobile header & bottom pill on route changes
  useEffect(() => {
    setMobileChromeHidden(false);
  }, [route.view]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (extractRevertTokenFromSearch(window.location.search)) {
      const cleanedUrl = stripQueryParamFromUrl(
        {
          pathname: window.location.pathname,
          search: window.location.search,
          hash: window.location.hash,
        },
        'revertCredential'
      );
      window.history.replaceState(window.history.state, '', cleanedUrl);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        setDesktopSidebarCollapsed((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncLegalFromLocation = () => {
      setLegalNoticeKind(getLegalNoticeFromPath(window.location.pathname));
    };
    const onLegalEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ kind?: LegalNoticeKind | null }>).detail;
      if (detail && 'kind' in detail) {
        setLegalNoticeKind(detail.kind ?? null);
      } else {
        syncLegalFromLocation();
      }
    };
    window.addEventListener('popstate', syncLegalFromLocation);
    window.addEventListener(LEGAL_NAV_EVENT, onLegalEvent);
    return () => {
      window.removeEventListener('popstate', syncLegalFromLocation);
      window.removeEventListener(LEGAL_NAV_EVENT, onLegalEvent);
    };
  }, []);

  // Dev-only ControlsLab preview route (/ui-lab)
  if (
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    window.location.pathname.replace(/\/+$/, '') === '/ui-lab'
  ) {
    return (
      <>
        <Suspense fallback={null}>
          <ControlsLab
            onClose={() => {
              window.history.pushState(window.history.state, '', '/');
              window.location.reload();
            }}
          />
        </Suspense>
        <ToastContainer />
      </>
    );
  }

  // Public Privacy & Cookie Notice routes (accessible signed in or signed out)
  if (legalNoticeKind) {
    return (
      <>
        <LegalNoticePage
          kind={legalNoticeKind}
          onSwitch={(next) => openLegalNotice(next)}
          onClose={() => {
            setLegalNoticeKind(null);
            if (typeof window !== 'undefined' && getLegalNoticeFromPath(window.location.pathname)) {
              window.history.pushState(window.history.state, '', takeAddressBeforeNotice());
            }
          }}
        />
        <ToastContainer />
      </>
    );
  }

  // Public 24h credential revert landing (accessible signed in or signed out)
  if (revertCredentialToken) {
    return (
      <>
        <RevertCredentialPage
          token={revertCredentialToken}
          onDone={() => {
            setRevertCredentialToken(null);
            void refreshSession();
          }}
        />
        <ToastContainer />
      </>
    );
  }

  if (
    authLoading ||
    (authUser && !authUser.mustChangePassword && workspaceLoading && courses.length === 0 && !workspaceError)
  ) {
    return <LogoLoader fullScreen label={t('states.loading.appShell')} />;
  }

  // Unauthenticated (Guest) routing
  if (!authUser) {
    return (
      <>
        {route.view === 'assignment' && route.viaToken ? (
          <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)]">
            <AssignmentDetailView
              courseId={route.courseId}
              assignmentId={route.assignmentId}
              viaToken
            />
          </div>
        ) : (
          <LoginPage initialResetToken={route.view === 'login' ? route.resetToken : undefined} />
        )}
        <ToastContainer />
      </>
    );
  }

  // Strict route gate: students/users requiring password change before reaching any route
  if (authUser.mustChangePassword) {
    return (
      <>
        <ImpersonationBar />
        <AccountGuards />
        <GlobalStepUpDialog />
        <GlobalUpgradeImpersonationDialog />
        <ToastContainer />
      </>
    );
  }

  const headerUtils = getHeaderUtilities(role);
  const mobileNavSpecs = getMobileNavItems(role);

  const isMobileTabActive = (id: PrimaryNavId) => {
    if (id === 'beranda') return route.view === 'beranda';
    if (id === 'kelas') {
      return route.view === 'kelas' || route.view === 'course' || route.view === 'lesson' || route.view === 'rps' || route.view === 'live_class' || route.view === 'live_grading' || route.view === 'builder';
    }
    if (id === 'tugas') return route.view === 'tugas' || route.view === 'assignment';
    if (id === 'berkas') return route.view === 'berkas';
    if (id === 'latihan') return route.view === 'latihan';
    if (id === 'dukungan') return route.view === 'dukungan';
    if (id === 'pengguna') return route.view === 'pengguna' || route.view === 'admin_user';
    if (id === 'audit') return route.view === 'audit';
    return false;
  };

  return (
    <>
      <ImpersonationBar />
      <div className="relative isolate min-h-screen w-full max-w-full bg-[var(--bg-canvas)] text-[var(--text-ink)] flex pt-[var(--impersonation-bar-h)]">
        {route.view === 'beranda' && <AppBackdrop />}
        <Sidebar
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          desktopCollapsed={desktopSidebarCollapsed}
          onToggleDesktop={() => setDesktopSidebarCollapsed((v) => !v)}
        />

        <div className="relative isolate flex-1 min-w-0 max-w-full flex flex-col">
          {(route.view === 'kelas' || route.view === 'tugas') && role !== 'admin' && (
            <HorizonGlobeBackground />
          )}
          {/* Sticky Top Header (Desktop: centered search + right notifications/profile; Mobile: auto-hiding Threads/YouTube bar with safe-area support) */}
          <header
            className={`sticky top-[var(--impersonation-bar-h)] z-30 min-h-[calc(var(--app-header-h)+var(--safe-top))] lg:min-h-0 lg:h-[var(--app-header-h)] pt-[var(--safe-top)] lg:pt-0 bg-[var(--bg-canvas)]/92 backdrop-blur-xl border-b border-[var(--border-subtle)]/70 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 lg:grid lg:grid-cols-[1fr_auto_1fr] transition-transform ${DOCK_MOTION_CLASS} motion-reduce:transition-none ${
              mobileChromeHidden ? '-translate-y-full lg:translate-y-0' : 'translate-y-0'
            }`}
          >
          {/* Mobile Left: Drawer Trigger + Logo */}
          <div className="flex lg:hidden items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={t('nav.mobile.openMenu')}
              className="w-8 h-8 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate({ view: 'beranda' })}
              aria-label={t('nav.header.homeLaras')}
              className="flex items-center shrink-0"
            >
              <LarasLogo variant="icon" size="sm" />
            </button>
          </div>

          {/* Desktop Left Track (balances centered search bar) */}
          <div className="hidden lg:block" aria-hidden="true" />

          {/* Desktop Center: Global Command Search */}
          <div className="hidden lg:flex items-center justify-center">
            {headerUtils.showSearch && (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex items-center justify-between gap-3 w-72 xl:w-80 h-[34px] px-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-xs text-[var(--text-ink-3)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <Search className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" />
                  <span className="truncate">
                    {role === 'admin'
                      ? t('nav.header.searchHintAdmin')
                      : t('nav.header.searchHint')}
                  </span>
                </span>
                <kbd className="font-mono-tabular text-[10px] font-medium text-[var(--text-ink-3)] bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded px-1.5 py-0.5 shrink-0">
                  ⌘K
                </kbd>
              </button>
            )}
          </div>

          {/* Right Utilities: Mobile Search + Mobile Chat + Notifications + Profile */}
          <div className="flex items-center justify-end gap-2 shrink-0">
            {headerUtils.showSearch && (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label={
                  role === 'admin'
                    ? t('nav.header.searchAdmin')
                    : t('nav.header.searchCourses')
                }
                className="lg:hidden w-[34px] h-[34px] rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] shrink-0"
              >
                <Search className="w-4 h-4" />
              </button>
            )}

            {role !== 'admin' && (
              <button
                type="button"
                onClick={() => openChat()}
                aria-label={
                  chatUnreadCount > 0
                    ? t('nav.header.openChatUnread', { count: chatUnreadCount })
                    : t('nav.header.openChat')
                }
                aria-expanded={chatOpen}
                aria-haspopup="dialog"
                title={
                  chatUnreadCount > 0
                    ? t('nav.header.openChatUnread', { count: chatUnreadCount })
                    : t('nav.header.openChat')
                }
                className={`lg:hidden relative inline-flex items-center justify-center w-[34px] h-[34px] rounded-full border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)] ${
                  chatOpen
                    ? 'border-[var(--brand-action)]/45 bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                }`}
              >
                <MessageCircle className="w-4 h-4" aria-hidden="true" />
                {chatUnreadCount > 0 && (
                  <CountBadgePop
                    count={chatUnreadCount}
                    className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand-action)] text-[var(--on-brand)] text-[10px] font-bold font-mono-tabular leading-none inline-flex items-center justify-center shadow-xs"
                  >
                    <span aria-hidden="true">
                      {chatUnreadCount > 99 ? '99+' : chatUnreadCount}
                    </span>
                  </CountBadgePop>
                )}
              </button>
            )}

            {role === 'mahasiswa' && <NotificationBell />}

            <UserMenu />
          </div>
        </header>

        <main data-app-main className={`relative z-10 flex-1 min-w-0 max-w-full ${route.view === 'jadwal' || route.view === 'asisten' ? 'pb-[var(--mobile-dock-h)] lg:pb-0 flex flex-col' : 'pb-[calc(var(--mobile-dock-h)+20px)] lg:pb-10'}`}>
          {route.view !== 'asisten' && <BreadcrumbBar />}
          {sessionExpired && route.view !== 'live_class' && (
            <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-3">
              <SessionExpiredBanner
                hasDraft
                onSignInAgain={() => {
                  setReauthIdentifier(authUser.email || authUser.nim || '');
                  setReauthPassword('');
                  setReauthError(null);
                  setReauthOpen(true);
                }}
              />
            </div>
          )}
          {isOffline && route.view !== 'live_class' && route.view !== 'builder' && (
            <div className="max-w-6xl mx-auto px-4 sm:px-8 pt-3">
              <OfflineBanner
                visible={isOffline}
                retrying={workspaceLoading}
                onRetrySync={() => void refreshWorkspace()}
                message={
                  workspaceOfflineCachedAt
                    ? (() => {
                        const timeStr = new Date(workspaceOfflineCachedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                        if (locale === 'id') return `Menampilkan salinan tersimpan (hanya baca) dari pukul ${timeStr}.`;
                        if (locale === 'de') return `Gespeicherte schreibgeschützte Daten von ${timeStr} werden angezeigt.`;
                        return `Showing saved read-only data from ${timeStr}.`;
                      })()
                    : undefined
                }
              />
            </div>
          )}
          <PageTransition
            className="min-w-0 max-w-full"
            routeKey={`${route.view}:${'courseId' in route ? route.courseId ?? '' : ''}:${'assignmentId' in route ? route.assignmentId ?? '' : ''}:${'sessionId' in route ? route.sessionId ?? '' : ''}:${'userId' in route ? route.userId ?? '' : ''}`}
          >
          {route.view === 'beranda' &&
            (role === 'admin' ? (
              <AdminOverviewView />
            ) : (
              <HomeDashboard
                onOpenMobileMenu={() => setMobileMenuOpen(true)}
              />
            ))}
          {route.view === 'kelas' &&
            (role === 'admin' ? (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ) : (
              <CoursesDirectoryView />
            ))}
          {route.view === 'jadwal' &&
            (role === 'admin' ? (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ) : (
              <CalendarView filterCourseId={route.courseId} />
            ))}
          {route.view === 'course' &&
            (role === 'admin' ? (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ) : (
              <CourseWorkspace
                courseId={route.courseId}
                activeTab={route.tab}
                sectionId={route.sectionId}
                qaFocus={route.qaFocus}
                rosterSubTab={route.rosterSubTab}
              />
            ))}
          {route.view === 'tugas' &&
            (role === 'admin' ? (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ) : (
              <TugasView
                initialTab={route.tab}
                initialCourseId={route.courseId}
                initialAssignmentId={route.assignmentId}
                initialSubmissionId={route.submissionId}
                initialAction={route.action}
                returnTo={route.returnTo}
              />
            ))}
          {route.view === 'penilaian' &&
            (role === 'dosen' ? (
              <DesktopOnlyGate
                name={t('workspace.desktopOnly.namePenilaian')}
                backFallback={{ view: 'beranda' }}
              >
                <PenilaianWorkspace
                  initialCourseId={route.courseId}
                  initialSectionId={route.sectionId}
                  initialTab={route.tab}
                  initialExpanded={route.expanded}
                />
              </DesktopOnlyGate>
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'assignment' &&
            (role === 'admin' ? (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ) : (
              <AssignmentDetailView
                courseId={route.courseId}
                assignmentId={route.assignmentId}
                viaToken={route.viaToken}
                initialTab={route.tab}
              />
            ))}
          {route.view === 'lesson' &&
            (role === 'admin' ? (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ) : (
              <LessonView courseId={route.courseId} lessonId={route.lessonId} />
            ))}
          {route.view === 'berkas' &&
            (role === 'admin' ? (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ) : (
              <CourseFilesView filterCourseId={route.courseId} />
            ))}
          {route.view === 'dukungan' &&
            (role === 'admin' ? (
              <AdminSupportView initialTicketRef={route.ticketRef} />
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'pengguna' &&
            (role === 'admin' ? (
              <AdminUsersView initialTab={route.tab} />
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'admin_user' &&
            (role === 'admin' ? (
              <AdminUser360View userId={route.userId} />
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'academic_calendar' &&
            (role === 'admin' ? (
              <AdminAcademicCalendarView initialTab={route.tab} />
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'admin_courses' &&
            (role === 'admin' ? (
              <AdminCoursesView />
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'ai_providers' &&
            (role === 'admin' ? (
              <AdminAiProvidersView />
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'galat' &&
            (role === 'admin' ? (
              <AdminErrorsView
                initialErrorId={route.errorId}
                initialPreset={route.preset}
              />
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'latihan' &&
            (role === 'admin' ? (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ) : (
              <StudentPracticeView initialCourseId={route.courseId} />
            ))}
          {route.view === 'live_class' &&
            (role === 'admin' ? (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ) : (
              <LiveClassView
                courseId={route.courseId}
                sessionId={route.sessionId}
                onRequestReauth={() => {
                  setReauthIdentifier(authUser.email || authUser.nim || '');
                  setReauthPassword('');
                  setReauthError(null);
                  setReauthOpen(true);
                }}
              />
            ))}
          {route.view === 'live_grading' &&
            (role === 'dosen' || role === 'admin' ? (
              <div className="w-full max-w-[1640px] mx-auto px-3 sm:px-6 pt-3 pb-4">
                <LiveClassGradingView
                  courseId={route.courseId}
                  sessionId={route.sessionId}
                  initialStudentId={route.studentId}
                  returnTo={route.returnTo}
                />
              </div>
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'builder' &&
            (role === 'dosen' ? (
              <DesktopOnlyGate
                name={t('workspace.desktopOnly.nameBuilder')}
                backFallback={{ view: 'course', courseId: route.courseId, tab: 'materi' }}
              >
                <ActivityBuilderView
                  courseId={route.courseId}
                  targetType={route.targetType ?? 'live_class'}
                  targetId={route.targetId ?? route.sessionId ?? ''}
                />
              </DesktopOnlyGate>
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'rps' &&
            (role === 'dosen' ? (
              <DesktopOnlyGate
                name={t('workspace.desktopOnly.nameRps')}
                backFallback={{ view: 'course', courseId: route.courseId, tab: 'materi' }}
              >
                <RpsEditorView courseId={route.courseId} />
              </DesktopOnlyGate>
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'asisten' &&
            (role === 'dosen' ? (
              <AIStudioView initialCourseId={route.courseId} />
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'wawasan' &&
            (role === 'dosen' ? (
              <AnalyticsResearchView initialTab={route.tab} />
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'pemberitahuan' && <NotificationsPage />}
          {route.view === 'settings' && (
            <UserSettingsView activeSection={route.section} />
          )}
          {route.view === 'help' && <HelpReportView />}
          {route.view === 'audit' &&
            (role === 'admin' ? (
              <AdminAuditView />
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          </PageTransition>
        </main>
      </div>

        <ProfilePictureEditorModal />

        <AnimatedModal
          open={reauthOpen}
          onBackdropClick={() => setReauthOpen(false)}
          ariaLabelledBy="reauth-dialog-title"
          panelClassName="bento-card w-full max-w-md p-5 bg-[var(--bg-surface)]"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!reauthIdentifier.trim() || !reauthPassword) {
                setReauthError(t('app.reauth.missingFields'));
                return;
              }
              setReauthBusy(true);
              setReauthError(null);
              try {
                await login(reauthIdentifier.trim(), reauthPassword);
                setSessionExpired(false);
                setReauthOpen(false);
                pushToast(t('app.reauth.restored'), 'success');
              } catch {
                setReauthError(t('app.reauth.failed'));
              } finally {
                setReauthBusy(false);
              }
            }}
            className="space-y-4"
          >
            <div>
              <h2 id="reauth-dialog-title" className="text-base font-bold text-[var(--text-ink)]">
                {t('app.reauth.title')}
              </h2>
              <p className="text-xs text-[var(--text-ink-2)] mt-1">
                {t('app.reauth.description')}
              </p>
            </div>
            {reauthError && (
              <ErrorShake triggerKey={reauthError}>
                <p role="alert" className="text-xs font-medium text-[var(--semantic-danger)] bg-[var(--semantic-danger-tint)] px-3 py-2 rounded-xl">
                  {reauthError}
                </p>
              </ErrorShake>
            )}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  {t('auth.login.identifierLabel')}
                </label>
                <input
                  type="text"
                  value={reauthIdentifier}
                  onChange={(e) => setReauthIdentifier(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  {t('auth.login.passwordLabel')}
                </label>
                <input
                  type="password"
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm text-[var(--text-ink)]"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setReauthOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
              >
                {t('common.close')}
              </button>
              <button
                type="submit"
                disabled={reauthBusy}
                className="btn-brand px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-60"
              >
                {reauthBusy ? t('app.reauth.submitting') : t('app.reauth.submit')}
              </button>
            </div>
          </form>
        </AnimatedModal>

        {/* Mobile Floating Icon-Only Pill Dock (< lg, pure Threads minimal + auto-hide on scroll) */}
        <div className="lg:hidden fixed inset-x-0 bottom-[calc(12px+var(--safe-bottom))] z-40 px-4 flex justify-center pointer-events-none">
          <nav
            aria-label={t('nav.mobile.label')}
            aria-hidden={mobileChromeHidden}
            className={`w-full max-w-[300px] h-[56px] px-1.5 rounded-full bg-[var(--bg-surface)]/88 backdrop-blur-xl border border-[var(--border-subtle)]/90 shadow-[0_12px_32px_rgba(15,23,42,0.14)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.45)] flex items-center justify-around gap-1 transition-[transform,opacity] ${DOCK_MOTION_CLASS} motion-reduce:transition-opacity ${
              mobileChromeHidden
                ? 'translate-y-[calc(100%+28px+var(--safe-bottom))] opacity-0 pointer-events-none motion-reduce:translate-y-0'
                : 'translate-y-0 opacity-100 pointer-events-auto'
            }`}
          >
            {mobileNavSpecs.map((tab) => {
              const Icon = MOBILE_ICONS[tab.id];
              const active = isMobileTabActive(tab.id);
              return (
                <button
                  key={tab.id}
                  type="button"
                  tabIndex={mobileChromeHidden ? -1 : 0}
                  onClick={() => {
                    if (active && typeof window !== 'undefined') {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    } else {
                      navigate(tab.route);
                    }
                  }}
                  aria-current={active ? 'page' : undefined}
                  aria-label={t(tab.labelKey)}
                  title={t(tab.labelKey)}
                  className={`relative tactile-press flex-1 min-w-0 h-[44px] rounded-full flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                    active
                      ? 'text-[var(--brand-text)]'
                      : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {active && (
                    <SlidingTabIndicator
                      layoutId="mobile-bottom-nav-indicator"
                      transition={{ type: 'tween', duration: DOCK_DURATION_S, ease: DOCK_EASE }}
                      className="inset-0 rounded-full bg-[var(--brand-tint)]"
                    />
                  )}
                  <Icon
                    className={`relative z-10 w-[22px] h-[22px] shrink-0 transition-transform ${
                      active ? 'scale-105' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </nav>
        </div>

        <PwaInstallPrompt />
        <PwaUpdateBanner />
        <AssistantDrawer />
        <FloatingChatWidget />
        <AccountGuards />
        <CommandPalette />
        <GlobalStepUpDialog />
        <GlobalUpgradeImpersonationDialog />
        <ToastContainer />
      </div>
    </>
  );
};

export default function App() {
  const isDevThemeRoute =
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    window.location.pathname.replace(/\/+$/, '') === '/dev/theme';

  return (
    <MotionProvider>
      <ThemeProvider>
        <I18nProvider>
          {isDevThemeRoute ? (
            <Suspense fallback={null}>
              <DevThemePage />
            </Suspense>
          ) : (
            <LMSProvider>
              <FilePreviewProvider>
                <ErrorBoundary>
                  <AppShell />
                </ErrorBoundary>
              </FilePreviewProvider>
            </LMSProvider>
          )}
        </I18nProvider>
      </ThemeProvider>
    </MotionProvider>
  );
}
