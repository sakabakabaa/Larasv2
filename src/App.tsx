/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  ClipboardCheck,
  GraduationCap,
  Home,
  Search,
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
import { CalendarView } from './components/CalendarView';
import { GlobalGradesView } from './components/GlobalGradesView';
import { CourseWorkspace } from './components/CourseWorkspace';
import { AssignmentDetailView } from './components/AssignmentDetailView';
import { LiveClassView } from './components/LiveClassView';
import { ActivityBuilderView } from './components/ActivityBuilderView';
import { GradingQueueView } from './components/GradingQueueView';
import { CourseFilesView } from './components/CourseFilesView';
import { AIStudioView } from './components/AIStudioView';
import { StudentPracticeView } from './components/StudentPracticeView';
import { AnalyticsResearchView } from './components/AnalyticsResearchView';
import {
  AuditLogsView,
  UserSettingsView,
} from './components/SettingsHelpAuditViews';
import { FloatingChatWidget } from './components/FloatingChatWidget';
import { SupportInboxView } from './components/SupportInboxView';
import { CommandPalette } from './components/CommandPalette';
import { ToastContainer } from './components/Toast';
import { DevThemePage } from './components/DevThemePage';

function getGreeting(date: Date): string {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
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

const AppShell: React.FC = () => {
  const { authUser, authLoading, role, route, navigate, setSearchOpen, pushToast } = useLMS();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);

  // Live clock for top bar
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Study Focus Timer (synced between Sidebar FOCUS pill and HomeDashboard hero card)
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
        pushToast('Focus study timer started', 'info');
      } else {
        pushToast(`Focus session paused at ${formatHMS(focusSeconds)}`, 'info');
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
          Loading LARAS...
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

  const firstName = (authUser.name || 'User').split(' ')[0];

  const mobileTabs = [
    {
      id: 'home',
      label: 'Home',
      icon: Home,
      active: route.view === 'home',
      onClick: () => navigate({ view: 'home' }),
    },
    {
      id: 'courses',
      label: 'Courses',
      icon: BookOpen,
      active: route.view === 'courses' || route.view === 'course',
      onClick: () => navigate({ view: 'courses' }),
    },
    {
      id: 'calendar',
      label: 'Calendar',
      icon: Calendar,
      active: route.view === 'calendar',
      onClick: () => navigate({ view: 'calendar' }),
    },
    role === 'dosen'
      ? {
          id: 'grading',
          label: 'Grading',
          icon: ClipboardCheck,
          active: route.view === 'grading',
          onClick: () => navigate({ view: 'grading' }),
        }
      : {
          id: 'grades',
          label: 'Grades',
          icon: GraduationCap,
          active: route.view === 'grades',
          onClick: () => navigate({ view: 'grades' }),
        },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-ink)] flex">
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        desktopCollapsed={desktopSidebarCollapsed}
        onToggleDesktop={() => setDesktopSidebarCollapsed((v) => !v)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Desktop Minimal Top Bar */}
        <header className="hidden lg:flex sticky top-0 z-30 h-16 bg-[var(--bg-canvas)]/90 backdrop-blur-md border-b border-[var(--border-subtle)]/60 px-8 items-center justify-between gap-6">
          <div className="flex items-center gap-6 min-w-0">
            <p className="text-[15px] font-semibold text-[var(--text-ink)] tracking-tight whitespace-nowrap">
              {getGreeting(now)}, {firstName}
            </p>
            <div className="flex items-center gap-4 text-[13px] text-[var(--text-ink-3)] font-medium whitespace-nowrap">
              <span className="font-mono-tabular text-[var(--text-ink-2)]">{formatLiveClock(now)}</span>
              <span>{formatFullDate(now)}</span>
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

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex items-center justify-between gap-4 w-72 px-4 py-2 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-xs text-[var(--text-ink-3)] transition-colors whitespace-nowrap shrink-0"
            >
              <span className="inline-flex items-center gap-2.5 truncate">
                <Search className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" />
                <span className="truncate">Search courses, lessons, people...</span>
              </span>
              <kbd className="font-mono-tabular text-[10px] font-medium text-[var(--text-ink-3)] bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded-md px-1.5 py-0.5 shrink-0">
                ⌘K
              </kbd>
            </button>
            <ThemeToggle variant="icon" />
          </div>
        </header>

        <main className="flex-1 min-w-0 pb-24 lg:pb-10">
          <BreadcrumbBar />
          {route.view === 'home' && (
            <HomeDashboard
              focusActive={focusActive}
              focusSeconds={focusSeconds}
              onToggleFocus={handleToggleFocus}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
            />
          )}
          {route.view === 'courses' && <CoursesDirectoryView />}
          {route.view === 'calendar' && <CalendarView />}
          {route.view === 'grades' && <GlobalGradesView />}
          {route.view === 'course' && (
            <CourseWorkspace
              courseId={route.courseId}
              activeTab={route.tab}
              openLessonId={route.openLessonId}
            />
          )}
          {route.view === 'assignment' && (
            <AssignmentDetailView
              courseId={route.courseId}
              assignmentId={route.assignmentId}
              viaToken={route.viaToken}
            />
          )}
          {route.view === 'live_class' && (
            <LiveClassView courseId={route.courseId} sessionId={route.sessionId} />
          )}
          {route.view === 'builder' && role === 'dosen' && (
            <ActivityBuilderView
              courseId={route.courseId}
              targetType={route.targetType ?? 'live_class'}
              targetId={route.targetId ?? route.sessionId ?? ''}
            />
          )}
          {route.view === 'grading' && role === 'dosen' && (
            <GradingQueueView
              initialCourseId={route.courseId}
              initialAssignmentId={route.assignmentId}
              initialSubmissionId={route.submissionId}
            />
          )}
          {route.view === 'files' && <CourseFilesView />}
          {route.view === 'ai_hub' && role === 'dosen' && <AIStudioView />}
          {route.view === 'practice' && (
            <StudentPracticeView initialCourseId={route.courseId} />
          )}
          {route.view === 'analytics' && role === 'dosen' && <AnalyticsResearchView />}
          {route.view === 'settings' && (
            <UserSettingsView activeSection={route.section} />
          )}
          {route.view === 'audit' && role === 'dosen' && <AuditLogsView />}
          {route.view === 'support' && role === 'dosen' && <SupportInboxView />}
        </main>
      </div>

      {/* Mobile Floating Bottom Pill Nav (< lg, compact <= 15% height) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-4 left-4 right-4 z-40 mx-auto max-w-md bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-subtle)] rounded-full px-2 py-1.5 shadow-[var(--pill-shadow)] flex items-center justify-around"
      >
        {mobileTabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={tab.onClick}
              aria-current={tab.active ? 'page' : undefined}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold transition-all whitespace-nowrap ${
                tab.active
                  ? 'btn-brand shadow-sm'
                  : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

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
