import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Calendar,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  FileText,
  FolderOpen,
  GraduationCap,
  LifeBuoy,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { LarasLogo } from './LarasLogo';
import { ThemeToggle } from './ThemeToggle';

export const LECTURER_AVATAR =
  '/src/assets/images/avatar_lecturer_portrait_1795610728495.jpg';
export const STUDENT_AVATAR =
  '/src/assets/images/avatar_student_portrait_1795610729113.jpg';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  desktopCollapsed: boolean;
  onToggleDesktop: () => void;
}

type NavItem = {
  id: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  badge?: number;
  urgentBadge?: boolean;
  active: boolean;
  onClick: () => void;
};

export const Sidebar: React.FC<SidebarProps> = ({
  mobileOpen,
  onCloseMobile,
  desktopCollapsed,
  onToggleDesktop,
}) => {
  const {
    authUser,
    role,
    route,
    courses,
    currentStudent,
    navigate,
    logout,
    getNeedsGradingQueue,
    announcements,
    supportUnreadCount,
  } = useLMS();

  const [avatarFailed, setAvatarFailed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const needsGradingCount = getNeedsGradingQueue().length;
  const unreadAnnouncements = announcements.filter((a) => a.unread).length;
  const primaryCourseId = courses[0]?.id ?? 'data-101';

  const coreNavItems: NavItem[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
      active: route.view === 'home',
      onClick: () => navigate({ view: 'home' }),
    },
    {
      id: 'courses',
      label: 'Courses',
      icon: BookOpen,
      badge: role === 'mahasiswa' && unreadAnnouncements > 0 ? unreadAnnouncements : undefined,
      active:
        route.view === 'courses' ||
        (route.view === 'course' && route.tab !== 'assignments' && route.tab !== 'qa'),
      onClick: () => navigate({ view: 'courses' }),
    },
    {
      id: 'calendar',
      label: 'Calendar',
      icon: Calendar,
      active: route.view === 'calendar',
      onClick: () => navigate({ view: 'calendar' }),
    },
    {
      id: 'assignments',
      label: 'Assignments',
      icon: FileText,
      active:
        route.view === 'assignment' ||
        (route.view === 'course' && route.tab === 'assignments'),
      onClick: () =>
        navigate({ view: 'course', courseId: primaryCourseId, tab: 'assignments' }),
    },
    role === 'dosen'
      ? {
          id: 'grading',
          label: 'Grading',
          icon: ClipboardCheck,
          badge: needsGradingCount > 0 ? needsGradingCount : undefined,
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

  const moreNavItems: NavItem[] = [
    {
      id: 'files',
      label: 'Files',
      icon: FolderOpen,
      active: route.view === 'files',
      onClick: () => navigate({ view: 'files' }),
    },
    {
      id: 'questions',
      label: 'Questions',
      icon: MessageCircle,
      active: route.view === 'course' && route.tab === 'qa',
      onClick: () => navigate({ view: 'course', courseId: primaryCourseId, tab: 'qa' }),
    },
    {
      id: 'ai',
      label: 'AI Helper',
      icon: Sparkles,
      active: route.view === 'practice' || route.view === 'ai_hub',
      onClick: () => navigate({ view: role === 'dosen' ? 'ai_hub' : 'practice' }),
    },
    ...(role === 'dosen'
      ? [
          {
            id: 'support',
            label: 'Support Inbox',
            icon: LifeBuoy,
            badge: supportUnreadCount > 0 ? supportUnreadCount : undefined,
            active: route.view === 'support',
            onClick: () => navigate({ view: 'support' }),
          },
          {
            id: 'analytics',
            label: 'Analytics',
            icon: BarChart3,
            active: route.view === 'analytics',
            onClick: () => navigate({ view: 'analytics' }),
          },
          {
            id: 'audit',
            label: 'Activity Log',
            icon: ShieldCheck,
            active: route.view === 'audit',
            onClick: () => navigate({ view: 'audit' }),
          },
        ]
      : []),
  ];

  const hasActiveMoreItem = moreNavItems.some((item) => item.active);
  const moreBadgeTotal = moreNavItems.reduce((sum, item) => sum + (item.badge ?? 0), 0);

  // Auto-expand the More group whenever user lands on a secondary route
  useEffect(() => {
    if (hasActiveMoreItem) {
      setMoreOpen(true);
    }
  }, [hasActiveMoreItem]);

  const avatarSrc = role === 'dosen' ? LECTURER_AVATAR : STUDENT_AVATAR;
  const compactSubtitle =
    role === 'dosen'
      ? 'Lecturer'
      : currentStudent.year || currentStudent.major.split('&')[0].trim();

  const handleNavClick = (fn: () => void) => {
    fn();
    onCloseMobile();
  };

  const renderNavButton = (item: NavItem, collapsed: boolean) => {
    const Icon = item.icon;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleNavClick(item.onClick)}
        aria-current={item.active ? 'page' : undefined}
        aria-label={item.label}
        title={
          collapsed
            ? item.badge !== undefined
              ? `${item.label} (${item.badge})`
              : item.label
            : undefined
        }
        className={`w-full h-9 flex items-center rounded-xl text-[13px] transition-colors whitespace-nowrap ${
          collapsed ? 'justify-center px-0' : 'px-2.5 gap-2.5'
        } ${
          item.active
            ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold'
            : 'text-[var(--text-ink-2)] font-medium hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
        }`}
      >
        <span className="relative flex items-center justify-center shrink-0">
          <Icon
            className={`w-[17px] h-[17px] ${
              item.active ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'
            }`}
          />
          {collapsed && item.badge !== undefined && (
            <span
              className={`absolute -top-1.5 -right-2 min-w-[14px] h-[14px] px-1 rounded-full text-white text-[9px] font-semibold font-mono-tabular flex items-center justify-center leading-none ${
                item.urgentBadge ? 'bg-[var(--semantic-danger)]' : 'bg-[var(--brand-action)]'
              }`}
            >
              {item.badge > 9 ? '9+' : item.badge}
            </span>
          )}
        </span>
        {!collapsed && (
          <span className="flex-1 flex items-center justify-between gap-2 min-w-0">
            <span className="truncate">{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={`font-mono-tabular text-[11px] font-semibold shrink-0 ${
                  item.urgentBadge
                    ? 'text-[var(--semantic-danger)]'
                    : item.active
                    ? 'text-[var(--brand-text)]'
                    : 'text-[var(--text-ink-3)]'
                }`}
              >
                {item.badge}
              </span>
            )}
          </span>
        )}
      </button>
    );
  };

  const renderSidebarContent = (collapsed: boolean) => (
    <div className="flex h-full flex-col bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] select-none">
      {/* 1. LARAS Brand Header + Collapse Toggle */}
      <div
        className={`h-16 flex items-center px-3 shrink-0 border-b border-[var(--border-subtle)]/70 ${
          collapsed ? 'justify-center' : 'justify-between'
        }`}
      >
        {collapsed ? (
          <button
            type="button"
            onClick={onToggleDesktop}
            title="Expand LARAS sidebar (⌘\)"
            aria-label="Expand navigation sidebar"
            aria-expanded={false}
            className="inline-flex items-center justify-center w-10 h-10 rounded-xl hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <LarasLogo variant="icon" size="sm" />
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => handleNavClick(() => navigate({ view: 'home' }))}
              className="flex items-center px-1 py-1 rounded-xl whitespace-nowrap shrink-0"
              aria-label="LARAS Academic Workspace Home"
            >
              <LarasLogo variant="full" size="sm" showTagline={true} />
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onToggleDesktop}
                title="Collapse sidebar (⌘\)"
                aria-label="Collapse navigation sidebar"
                aria-expanded={true}
                className="hidden lg:inline-flex w-8 h-8 items-center justify-center rounded-xl text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0"
              >
                <PanelLeftClose className="w-[17px] h-[17px]" />
              </button>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className="lg:hidden w-8 h-8 inline-flex items-center justify-center rounded-xl text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </div>

      {/* 2. Core 5 Links + Collapsible More Group */}
      <nav
        aria-label="Primary navigation"
        className="flex-1 px-2.5 pt-2.5 pb-2 overflow-y-auto overflow-x-hidden"
      >
        {collapsed && (
          <div className="mb-2 flex justify-center">
            <button
              type="button"
              onClick={onToggleDesktop}
              title="Expand sidebar (⌘\)"
              aria-label="Expand navigation sidebar"
              className="hidden lg:inline-flex w-8 h-8 items-center justify-center rounded-xl text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
            >
              <PanelLeftOpen className="w-[16px] h-[16px]" />
            </button>
          </div>
        )}

        <div className="space-y-0.5">
          {coreNavItems.map((item) => renderNavButton(item, collapsed))}
        </div>

        {/* Hairline separator & Collapsible More toggle */}
        <div className="mt-2.5 pt-2.5 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            aria-controls="sidebar-more-nav"
            title={collapsed ? (moreOpen ? 'Hide more tools' : 'More tools') : undefined}
            className={`w-full h-8 flex items-center rounded-xl text-[12px] font-medium transition-colors whitespace-nowrap ${
              collapsed ? 'justify-center px-0' : 'justify-between px-2.5'
            } ${
              hasActiveMoreItem && !moreOpen
                ? 'text-[var(--brand-text)] bg-[var(--brand-tint-soft)]'
                : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
            }`}
          >
            {collapsed ? (
              <span className="relative flex items-center justify-center">
                {moreOpen ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <MoreHorizontal className="w-4 h-4" />
                )}
                {!moreOpen && moreBadgeTotal > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-[var(--semantic-danger)] text-white text-[9px] font-semibold font-mono-tabular flex items-center justify-center leading-none">
                    {moreBadgeTotal > 9 ? '9+' : moreBadgeTotal}
                  </span>
                )}
              </span>
            ) : (
              <>
                <span className="flex items-center gap-2 min-w-0">
                  <span className="truncate">More</span>
                  {!moreOpen && moreBadgeTotal > 0 && (
                    <span className="font-mono-tabular text-[11px] font-semibold text-[var(--semantic-danger)]">
                      {moreBadgeTotal}
                    </span>
                  )}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-180 ${
                    moreOpen ? 'rotate-180' : ''
                  }`}
                />
              </>
            )}
          </button>

          {moreOpen && (
            <div id="sidebar-more-nav" className="mt-0.5 space-y-0.5">
              {moreNavItems.map((item) => renderNavButton(item, collapsed))}
            </div>
          )}
        </div>
      </nav>

      {/* 3. Theme Toggle + Compact Footer Profile Strip */}
      <div className="px-2.5 py-2.5 border-t border-[var(--border-subtle)] shrink-0 space-y-2">
        {collapsed ? (
          <div className="flex flex-col items-center gap-1.5">
            <ThemeToggle variant="icon" />
            <button
              type="button"
              onClick={() => handleNavClick(() => navigate({ view: 'settings' }))}
              title={`${authUser?.name ?? 'Account'} · Settings`}
              aria-label="Account settings"
              className={`w-9 h-9 rounded-xl overflow-hidden bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold text-xs flex items-center justify-center transition-all ${
                route.view === 'settings'
                  ? 'ring-2 ring-[var(--brand-action)] ring-offset-1 ring-offset-[var(--bg-surface)]'
                  : 'hover:opacity-90'
              }`}
            >
              {!avatarFailed ? (
                <img
                  src={avatarSrc}
                  alt={authUser?.name ?? 'User avatar'}
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                authUser?.initials ?? 'LR'
              )}
            </button>
            <button
              type="button"
              onClick={logout}
              title="Sign Out"
              aria-label="Sign Out"
              className="w-9 h-8 flex items-center justify-center rounded-xl text-[var(--text-ink-3)] hover:bg-[var(--semantic-danger-tint)] hover:text-[var(--semantic-danger)] transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <>
            <div className="lg:hidden">
              <ThemeToggle variant="row" />
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleNavClick(() => navigate({ view: 'settings' }))}
                title="Account settings"
                className={`flex-1 min-w-0 flex items-center gap-2 p-1 rounded-xl text-left transition-colors ${
                  route.view === 'settings'
                    ? 'bg-[var(--brand-tint-soft)]'
                    : 'hover:bg-[var(--bg-surface-2)]'
                }`}
              >
                <span className="w-8 h-8 rounded-[10px] overflow-hidden bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold text-xs flex items-center justify-center shrink-0">
                  {!avatarFailed ? (
                    <img
                      src={avatarSrc}
                      alt={authUser?.name ?? 'User profile'}
                      referrerPolicy="no-referrer"
                      onError={() => setAvatarFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    authUser?.initials ?? 'LR'
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12.5px] font-semibold text-[var(--text-ink)] truncate leading-tight">
                    {authUser?.name}
                  </span>
                  <span className="block text-[11px] text-[var(--text-ink-3)] font-medium truncate leading-tight mt-0.5">
                    {compactSubtitle}
                  </span>
                </span>
              </button>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleNavClick(() => navigate({ view: 'settings' }))}
                  title="Settings"
                  aria-label="Settings"
                  className={`w-7 h-7 flex items-center justify-center rounded-lg transition-colors ${
                    route.view === 'settings'
                      ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      : 'text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <Settings className="w-[15px] h-[15px]" />
                </button>
                <button
                  type="button"
                  onClick={logout}
                  title="Sign Out"
                  aria-label="Sign Out"
                  className="w-7 h-7 flex items-center justify-center rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--semantic-danger-tint)] hover:text-[var(--semantic-danger)] transition-colors"
                >
                  <LogOut className="w-[15px] h-[15px]" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 h-screen sticky top-0 overflow-hidden transition-[width] duration-200 ease-out ${
          desktopCollapsed ? 'w-16' : 'w-[228px]'
        }`}
      >
        {renderSidebarContent(desktopCollapsed)}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative w-[248px] max-w-[82vw] h-full z-10 shadow-2xl">
            {renderSidebarContent(false)}
          </div>
        </div>
      )}
    </>
  );
};
