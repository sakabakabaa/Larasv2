/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  FileText,
  FolderOpen,
  Home,
  Inbox,
  Menu,
  Search,
  Sparkles,
  Square,
  Timer,
} from 'lucide-react';
import { LMSProvider, useLMS } from './context/LMSContext';
import { ThemeProvider } from './context/ThemeContext';
import { ThemeToggle } from './components/ThemeToggle';
import { LoginPage } from './components/LoginPage';
import { AccountGuards } from './components/AccountGuards';
import { Sidebar } from './components/Sidebar';
import { BreadcrumbBar } from './components/BreadcrumbBar';
import { HomeDashboard } from './components/HomeDashboard';
import { CoursesDirectoryView } from './components/CoursesDirectoryView';
import { CourseWorkspace } from './components/CourseWorkspace';
import { AssignmentDetailView } from './components/AssignmentDetailView';
import { LiveClassView } from './components/LiveClassView';
import { ActivityBuilderView } from './components/ActivityBuilderView';
import { TugasView } from './components/TugasView';
import { CourseFilesView } from './components/CourseFilesView';
import { StudentPracticeView } from './components/StudentPracticeView';
import { AnalyticsResearchView } from './components/AnalyticsResearchView';
import {
  AuditLogsView,
  HelpReportView,
  UserSettingsView,
} from './components/SettingsHelpAuditViews';
import { FloatingChatWidget } from './components/FloatingChatWidget';
import { SupportInboxView } from './components/SupportInboxView';
import { CommandPalette } from './components/CommandPalette';
import { ToastContainer } from './components/Toast';
import { DevThemePage } from './components/DevThemePage';
import { AssistantDrawer } from './components/AssistantDrawer';
import { UserMenu } from './components/UserMenu';
import { LarasLogo } from './components/LarasLogo';
import {
  ForbiddenState,
  OfflineBanner,
  SessionExpiredBanner,
} from './components/states';
import {
  getHeaderUtilities,
  getMobileNavItems,
  PrimaryNavId,
} from './shared/navigation';

function getGreeting(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return 'Selamat pagi';
  if (hour < 17) return 'Selamat siang';
  return 'Selamat malam';
}

function formatLiveClock(date: Date): string {
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

function formatFullDate(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatHMS(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const MOBILE_ICONS: Record<PrimaryNavId, React.FC<{ className?: string }>> = {
  beranda: Home,
  kelas: BookOpen,
  tugas: FileText,
  berkas: FolderOpen,
  latihan: Sparkles,
};

const AppShell: React.FC = () => {
  const {
    authUser,
    authLoading,
    role,
    route,
    navigate,
    setSearchOpen,
    assistantOpen,
    setAssistantOpen,
    supportUnreadCount,
    pushToast,
    isOffline,
    sessionExpired,
    setSessionExpired,
    login,
    refreshWorkspace,
  } = useLMS();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthIdentifier, setReauthIdentifier] = useState('');
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthBusy, setReauthBusy] = useState(false);
  const [reauthError, setReauthError] = useState<string | null>(null);

  // Live clock for top bar
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Study Focus Timer
  const [focusActive, setFocusActive] = useState(false);
  const [focusSeconds, setFocusSeconds] = useState(0);

  useEffect(() => {
    if (!focusActive) return;
    const id = window.setInterval(() => setFocusSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [focusActive]);

  const handleToggleFocus = () => {
    setFocusActive((prev) => {
      const next = !prev;
      if (next) {
        pushToast('Timer belajar dimulai', 'info');
      } else {
        pushToast(`Sesi fokus dijeda di ${formatHMS(focusSeconds)}`, 'info');
      }
      return next;
    });
  };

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

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[var(--bg-canvas)] flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm font-medium text-[var(--text-ink-2)]">
          <span className="w-4 h-4 rounded-full border-2 border-[var(--brand-action)] border-t-transparent animate-spin" />
          Memuat LARAS...
        </div>
      </div>
    );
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

  // Strict route gate: students activated by roster must change password before reaching any route
  if (authUser.mustChangePassword) {
    return (
      <>
        <AccountGuards />
        <ToastContainer />
      </>
    );
  }

  const firstName = (authUser.name || 'Pengguna').split(' ')[0];
  const headerUtils = getHeaderUtilities(role);
  const mobileNavSpecs = getMobileNavItems(role);

  const isMobileTabActive = (id: PrimaryNavId) => {
    if (id === 'beranda') return route.view === 'beranda';
    if (id === 'kelas') {
      return route.view === 'kelas' || route.view === 'course' || route.view === 'live_class' || route.view === 'builder';
    }
    if (id === 'tugas') return route.view === 'tugas' || route.view === 'assignment';
    if (id === 'berkas') return route.view === 'berkas';
    if (id === 'latihan') return route.view === 'latihan';
    return false;
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)] flex">
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        desktopCollapsed={desktopSidebarCollapsed}
        onToggleDesktop={() => setDesktopSidebarCollapsed((v) => !v)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky Top Header (Desktop + Mobile) */}
        <header className="sticky top-0 z-30 h-16 bg-[var(--bg-canvas)]/92 backdrop-blur-md border-b border-[var(--border-subtle)]/70 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
          {/* Mobile Left: Drawer Trigger + Logo */}
          <div className="flex lg:hidden items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="w-9 h-9 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate({ view: 'beranda' })}
              aria-label="Beranda LARAS"
              className="flex items-center shrink-0"
            >
              <LarasLogo variant="icon" size="sm" />
            </button>
          </div>

          {/* Desktop Left: Greeting + Clock + Focus Timer */}
          <div className="hidden lg:flex items-center gap-4 2xl:gap-6 min-w-0">
            <p className="text-[15px] font-semibold text-[var(--text-ink)] tracking-tight whitespace-nowrap">
              {getGreeting(now)}, {firstName}
            </p>
            <div className="flex items-center gap-3 text-[13px] text-[var(--text-ink-3)] font-medium whitespace-nowrap shrink-0">
              <span className="font-mono-tabular text-[var(--text-ink-2)]">
                {formatLiveClock(now)}
              </span>
              <span className="hidden 2xl:inline">{formatFullDate(now)}</span>
            </div>
            {focusActive && (
              <button
                type="button"
                onClick={handleToggleFocus}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-xs font-semibold font-mono-tabular hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                <Timer className="w-3.5 h-3.5" />
                <span>{formatHMS(focusSeconds)}</span>
                <Square className="w-2.5 h-2.5 fill-current ml-0.5" />
              </button>
            )}
          </div>

          {/* Right Utilities: Search + Inbox (dosen) + Asisten (dosen) + Theme + User Menu */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Cari kelas, materi, atau mahasiswa"
              className="lg:hidden w-9 h-9 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] shrink-0"
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden lg:inline-flex items-center justify-between gap-3 w-56 xl:w-64 px-3.5 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-xs text-[var(--text-ink-3)] transition-colors whitespace-nowrap shrink-0"
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Search className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" />
                <span className="truncate">Cari kelas, tugas, materi...</span>
              </span>
              <kbd className="font-mono-tabular text-[10px] font-medium text-[var(--text-ink-3)] bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded-md px-1.5 py-0.5 shrink-0">
                ⌘K
              </kbd>
            </button>

            {headerUtils.showInbox && (
              <button
                type="button"
                onClick={() => navigate({ view: 'inbox' })}
                aria-label={
                  supportUnreadCount > 0
                    ? `Inbox dukungan (${supportUnreadCount} belum dibaca)`
                    : 'Inbox dukungan'
                }
                title="Inbox dukungan"
                className={`relative w-9 h-9 rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
                  route.view === 'inbox'
                    ? 'bg-[var(--brand-tint)] border-[var(--brand-action)]/40 text-[var(--brand-text)]'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)]'
                }`}
              >
                <Inbox className="w-4 h-4" />
                {supportUnreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--semantic-danger-solid)] text-[var(--on-danger-solid)] text-[10px] font-bold font-mono-tabular flex items-center justify-center leading-none">
                    {supportUnreadCount > 9 ? '9+' : supportUnreadCount}
                  </span>
                )}
              </button>
            )}

            {headerUtils.showAssistantPanel && (
              <button
                type="button"
                onClick={() => setAssistantOpen(!assistantOpen)}
                aria-expanded={assistantOpen}
                aria-label="Buka panel Asisten"
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  assistantOpen
                    ? 'bg-[var(--brand-action)] border-[var(--brand-action)] text-white'
                    : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--brand-text)] hover:border-[var(--border-strong)]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Asisten</span>
              </button>
            )}

            <ThemeToggle variant="icon" />
            <div className="hidden sm:block">
              <UserMenu />
            </div>
            <div className="sm:hidden">
              <UserMenu compact />
            </div>
          </div>
        </header>

        <main className="flex-1 min-w-0 pb-24 lg:pb-10">
          <BreadcrumbBar />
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
            <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-3">
              <OfflineBanner onRetrySync={() => void refreshWorkspace()} />
            </div>
          )}
          {route.view === 'beranda' && (
            <HomeDashboard
              focusActive={focusActive}
              focusSeconds={focusSeconds}
              onToggleFocus={handleToggleFocus}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
            />
          )}
          {route.view === 'kelas' && (
            <CoursesDirectoryView initialShowCalendar={route.showCalendar} />
          )}
          {route.view === 'course' && (
            <CourseWorkspace
              courseId={route.courseId}
              activeTab={route.tab}
              openLessonId={route.openLessonId}
              qaFocus={route.qaFocus}
            />
          )}
          {route.view === 'tugas' && (
            <TugasView
              initialTab={route.tab}
              initialCourseId={route.courseId}
              initialAssignmentId={route.assignmentId}
              initialSubmissionId={route.submissionId}
            />
          )}
          {route.view === 'assignment' && (
            <AssignmentDetailView
              courseId={route.courseId}
              assignmentId={route.assignmentId}
              viaToken={route.viaToken}
            />
          )}
          {route.view === 'berkas' && <CourseFilesView filterCourseId={route.courseId} />}
          {route.view === 'inbox' &&
            (role === 'dosen' ? (
              <SupportInboxView />
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
          {route.view === 'latihan' && (
            <StudentPracticeView initialCourseId={route.courseId} />
          )}
          {route.view === 'live_class' && (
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
          )}
          {route.view === 'builder' &&
            (role === 'dosen' ? (
              <ActivityBuilderView
                courseId={route.courseId}
                targetType={route.targetType ?? 'live_class'}
                targetId={route.targetId ?? route.sessionId ?? ''}
              />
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
          {route.view === 'settings' && (
            <UserSettingsView activeSection={route.section} />
          )}
          {route.view === 'help' && <HelpReportView />}
          {route.view === 'audit' &&
            (role === 'dosen' ? (
              <AuditLogsView />
            ) : (
              <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
                <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
              </div>
            ))}
        </main>
      </div>

      {reauthOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--scrim-strong)]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reauth-dialog-title"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!reauthIdentifier.trim() || !reauthPassword) {
                setReauthError('Masukkan email atau NIM serta kata sandi Anda.');
                return;
              }
              setReauthBusy(true);
              setReauthError(null);
              try {
                await login(reauthIdentifier.trim(), reauthPassword);
                setSessionExpired(false);
                setReauthOpen(false);
                pushToast('Sesi dipulihkan. Draf Anda siap dikirim.', 'success');
              } catch {
                setReauthError('Gagal masuk kembali. Periksa akun dan kata sandi Anda, lalu coba lagi.');
              } finally {
                setReauthBusy(false);
              }
            }}
            className="bento-card w-full max-w-md p-5 space-y-4 bg-[var(--bg-surface)]"
          >
            <div>
              <h2 id="reauth-dialog-title" className="text-base font-bold text-[var(--text-ink)]">
                Masuk kembali tanpa kehilangan draf
              </h2>
              <p className="text-xs text-[var(--text-ink-2)] mt-1">
                Pekerjaan yang sudah Anda ketik tetap tersimpan di perangkat ini.
              </p>
            </div>
            {reauthError && (
              <p role="alert" className="text-xs font-medium text-[var(--semantic-danger)] bg-[var(--semantic-danger-tint)] px-3 py-2 rounded-xl">
                {reauthError}
              </p>
            )}
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  Email atau NIM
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
                  Kata sandi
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
                Tutup
              </button>
              <button
                type="submit"
                disabled={reauthBusy}
                className="btn-brand px-4 py-2 rounded-xl text-xs font-semibold disabled:opacity-60"
              >
                {reauthBusy ? 'Memverifikasi...' : 'Masuk dan pulihkan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mobile Floating Bottom Pill Nav (< lg) */}
      <nav
        aria-label="Navigasi seluler"
        className="lg:hidden fixed bottom-4 left-3 right-3 z-40 mx-auto max-w-md bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-subtle)] rounded-full px-2 py-1.5 shadow-[var(--pill-shadow)] flex items-center justify-between gap-1"
      >
        {mobileNavSpecs.map((tab) => {
          const Icon = MOBILE_ICONS[tab.id];
          const active = isMobileTabActive(tab.id);
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => navigate(tab.route)}
              aria-current={active ? 'page' : undefined}
              className={`shrink-0 flex items-center justify-center gap-1 px-2.5 py-2 rounded-full text-[11px] font-semibold transition-all whitespace-nowrap ${
                active
                  ? 'btn-brand shadow-sm'
                  : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <AssistantDrawer />
      <FloatingChatWidget />
      <AccountGuards />
      <CommandPalette />
      <ToastContainer />
    </div>
  );
};

export default function App() {
  const isDevThemeRoute =
    typeof window !== 'undefined' &&
    window.location.pathname === '/dev/theme' &&
    (import.meta.env.DEV || new URLSearchParams(window.location.search).has('dev'));

  return (
    <ThemeProvider>
      {isDevThemeRoute ? (
        <DevThemePage />
      ) : (
        <LMSProvider>
          <AppShell />
        </LMSProvider>
      )}
    </ThemeProvider>
  );
}
