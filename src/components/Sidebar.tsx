import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Calendar,
  ChevronDown,
  ClipboardCheck,
  Cpu,
  FileText,
  FlaskConical,
  FolderOpen,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Shield,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useLMS } from '../context/LMSContext';
import { useMotionPreference } from '../context/MotionContext';
import { useT } from '../i18n';
import {
  getSidebarSections,
  SidebarItemId,
  SidebarItemSpec,
} from '../shared/navigation';
import { LarasLogo } from './LarasLogo';
import { UserMenu } from './UserMenu';
import {
  AnimatedAccordion,
  AnimatedDrawer,
  CountBadgePop,
  PANE_SPRING,
  SlidingTabIndicator,
} from './motion';

export const LECTURER_AVATAR =
  '/src/assets/images/avatar_lecturer_portrait_1795610728495.jpg';
export const STUDENT_AVATAR =
  '/src/assets/images/avatar_student_portrait_1795610729113.jpg';

const COLLAPSED_GROUPS_STORAGE_KEY = 'laras-sidebar-collapsed-groups';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
  desktopCollapsed: boolean;
  onToggleDesktop: () => void;
}

const SIDEBAR_ICONS: Record<SidebarItemId, React.FC<{ className?: string }>> = {
  beranda: LayoutDashboard,
  kelas: BookOpen,
  jadwal: Calendar,
  tugas: FileText,
  penilaian: ClipboardCheck,
  berkas: FolderOpen,
  asisten: Sparkles,
  dukungan: Inbox,
  pengguna: Users,
  academic_calendar: Calendar,
  ai_providers: Cpu,
  audit: Shield,
  galat: AlertTriangle,
  settings: Settings,
  analitik: BarChart3,
  riset: FlaskConical,
  latihan: GraduationCap,
};

function readCollapsedGroups(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_GROUPS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, boolean>;
      }
    }
  } catch {
    // localStorage may be unavailable
  }
  return {};
}

export const Sidebar: React.FC<SidebarProps> = ({
  mobileOpen,
  onCloseMobile,
  desktopCollapsed,
  onToggleDesktop,
}) => {
  const {
    role,
    route,
    courses,
    navigate,
    getNeedsGradingQueue,
    announcements,
    supportUnreadCount,
    errors24hCount,
    unseenAssignmentNotificationIds,
    assistantOpen,
    setAssistantOpen,
  } = useLMS();

  const t = useT();
  const { reducedMotion } = useMotionPreference();
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(readCollapsedGroups);

  const needsGradingCount = getNeedsGradingQueue().length;
  const unreadAnnouncements = announcements.filter((a) => a.unread).length;
  const studentAssistantEnabled = useMemo(
    () =>
      courses.some(
        (c) =>
          c.studentAILimits?.enabled &&
          (c.studentAILimits.allowedFeatures ?? ['assistant', 'practice']).includes('assistant')
      ),
    [courses]
  );

  const sections = useMemo(
    () => getSidebarSections(role, { studentAssistantEnabled }),
    [role, studentAssistantEnabled]
  );

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [groupId]: !prev[groupId] };
      try {
        window.localStorage.setItem(COLLAPSED_GROUPS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // localStorage may be unavailable
      }
      return next;
    });
  };

  const isItemActive = (id: SidebarItemId): boolean => {
    if (id === 'beranda') return route.view === 'beranda';
    if (id === 'jadwal') return route.view === 'jadwal';
    if (id === 'kelas') {
      return (
        (route.view === 'kelas' && !route.showCalendar) ||
        route.view === 'course' ||
        route.view === 'lesson' ||
        route.view === 'rps' ||
        route.view === 'live_class' ||
        route.view === 'builder'
      );
    }
    if (id === 'tugas') {
      return (
        route.view === 'tugas' ||
        route.view === 'assignment'
      );
    }
    if (id === 'penilaian') return route.view === 'penilaian';
    if (id === 'berkas') return route.view === 'berkas';
    if (id === 'asisten') return assistantOpen;
    if (id === 'dukungan') return route.view === 'dukungan';
    if (id === 'pengguna') return route.view === 'pengguna' || route.view === 'admin_user';
    if (id === 'academic_calendar') return route.view === 'academic_calendar';
    if (id === 'ai_providers') return route.view === 'ai_providers';
    if (id === 'audit') return route.view === 'audit';
    if (id === 'galat') return route.view === 'galat';
    if (id === 'settings') return route.view === 'settings';
    if (id === 'analitik') return route.view === 'wawasan' && route.tab !== 'riset';
    if (id === 'riset') return route.view === 'wawasan' && route.tab === 'riset';
    if (id === 'latihan') return route.view === 'latihan';
    return false;
  };

  const badgeFor = (badgeKey?: SidebarItemSpec['badgeKey']): number | undefined => {
    if (badgeKey === 'tugas' && role === 'dosen' && needsGradingCount > 0) {
      return needsGradingCount;
    }
    if (badgeKey === 'tugas' && role === 'mahasiswa' && unseenAssignmentNotificationIds.size > 0) {
      return unseenAssignmentNotificationIds.size;
    }
    if (badgeKey === 'dukungan' && role === 'admin' && supportUnreadCount > 0) {
      return supportUnreadCount;
    }
    if (badgeKey === 'galat' && role === 'admin' && errors24hCount > 0) {
      return errors24hCount;
    }
    if (badgeKey === 'kelas' && role === 'mahasiswa' && unreadAnnouncements > 0) {
      return unreadAnnouncements;
    }
    return undefined;
  };

  const handleNavClick = (fn: () => void) => {
    fn();
    onCloseMobile();
  };

  const renderSidebarContent = (collapsed: boolean, scope: 'desktop' | 'mobile') => (
    <div className="flex flex-1 h-full flex-col bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] select-none">
      {/* 1. LARAS Brand Header + Collapse / Expand Control */}
      <div
        className={`h-16 flex items-center px-3 shrink-0 overflow-hidden border-b border-[var(--border-subtle)]/70 ${
          collapsed ? 'justify-center' : 'justify-between'
        }`}
      >
        {collapsed ? (
          <button
            type="button"
            onClick={onToggleDesktop}
            title={t('nav.sidebar.openShortcut')}
            aria-label={t('nav.sidebar.open')}
            aria-expanded={false}
            className="group/expand inline-flex items-center justify-center w-10 h-10 rounded-xl hover:bg-[var(--bg-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] transition-colors"
          >
            <span className="inline-flex items-center justify-center group-hover/expand:hidden group-focus-visible/expand:hidden [@media(hover:none)]:hidden">
              <LarasLogo variant="icon" size="sm" />
            </span>
            <PanelLeftOpen className="hidden w-[18px] h-[18px] text-[var(--text-ink-2)] group-hover/expand:block group-focus-visible/expand:block [@media(hover:none)]:block" />
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => handleNavClick(() => navigate({ view: 'beranda' }))}
              className="flex items-center px-1 py-1 rounded-xl whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
              aria-label={t('nav.sidebar.brandHome')}
            >
              <LarasLogo variant="full" size="sm" showTagline={true} />
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onToggleDesktop}
                title={t('nav.sidebar.collapseShortcut')}
                aria-label={t('nav.sidebar.collapse')}
                aria-expanded={true}
                className="hidden lg:inline-flex w-8 h-8 items-center justify-center rounded-xl text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] transition-colors shrink-0"
              >
                <PanelLeftClose className="w-[17px] h-[17px]" />
              </button>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label={t('nav.sidebar.closeMenu')}
                className="lg:hidden w-8 h-8 inline-flex items-center justify-center rounded-xl text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </div>

      {/* 2. Grouped Navigation */}
      <nav
        aria-label={t('nav.sidebar.main')}
        className="flex-1 px-2.5 pt-3 pb-2 overflow-y-auto overflow-x-hidden"
      >
        {sections.map((section, sectionIdx) => {
          const isGroupCollapsed = Boolean(section.collapsible && collapsedGroups[section.id]);
          const showItems = collapsed || !isGroupCollapsed;

          return (
            <div key={section.id} className={sectionIdx === 0 ? '' : collapsed ? '' : 'mt-1'}>
              {sectionIdx > 0 && collapsed && (
                <div
                  className="my-2 mx-2 border-t border-[var(--border-subtle)]"
                  aria-hidden="true"
                />
              )}

              {sectionIdx > 0 && !collapsed && section.labelKey && (
                <button
                  type="button"
                  onClick={() => toggleGroup(section.id)}
                  aria-expanded={!isGroupCollapsed}
                  className="w-full flex items-center justify-between px-3 pt-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)] hover:text-[var(--text-ink-2)] transition-colors rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
                >
                  <span className="truncate">{t(section.labelKey)}</span>
                  <ChevronDown
                    className={`w-3 h-3 shrink-0 transition-transform duration-150 ${
                      isGroupCollapsed ? '-rotate-90' : ''
                    }`}
                  />
                </button>
              )}

              {sectionIdx > 0 && !collapsed && !section.labelKey && (
                <div
                  className="my-2 mx-2 border-t border-[var(--border-subtle)]"
                  aria-hidden="true"
                />
              )}

              <AnimatedAccordion open={showItems}>
                <div className="space-y-0.5">
                  {section.items.map((item) => {
                    const Icon = SIDEBAR_ICONS[item.id];
                    const active = isItemActive(item.id);
                    const badge = badgeFor(item.badgeKey);
                    const itemLabel = t(item.labelKey);

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          handleNavClick(() => {
                            if (item.action === 'open_assistant_panel') {
                              setAssistantOpen(true);
                            } else if (item.route) {
                              navigate(item.route);
                            }
                          })
                        }
                        aria-current={active && !item.action ? 'page' : undefined}
                        aria-expanded={
                          item.action === 'open_assistant_panel' ? assistantOpen : undefined
                        }
                        aria-label={itemLabel}
                        title={
                          collapsed
                            ? badge !== undefined
                              ? `${itemLabel} (${badge})`
                              : itemLabel
                            : undefined
                        }
                        className={`relative tactile-press w-full h-9 flex items-center rounded-xl text-[13.5px] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                          collapsed ? 'justify-center px-0' : 'px-3 gap-2.5'
                        } ${
                          active
                            ? 'text-[var(--brand-text)] font-semibold'
                            : 'text-[var(--text-ink-2)] font-medium hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
                        }`}
                      >
                        {active && (
                          <SlidingTabIndicator
                            layoutId={`sidebar-active-pill-${scope}`}
                            className="bg-[var(--brand-tint)] rounded-xl"
                          />
                        )}
                        <span className="relative z-10 flex items-center justify-center shrink-0">
                          <Icon
                            className={`w-[17px] h-[17px] ${
                              active ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'
                            }`}
                          />
                          {collapsed && badge !== undefined && (
                            <CountBadgePop
                              count={badge}
                              className="absolute -top-1.5 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-[var(--brand-action)] text-white text-[9px] font-semibold font-mono-tabular flex items-center justify-center leading-none"
                            >
                              {badge > 9 ? '9+' : badge}
                            </CountBadgePop>
                          )}
                        </span>
                        {!collapsed && (
                          <span className="relative z-10 flex-1 flex items-center justify-between gap-2 min-w-0">
                            <span className="truncate">{itemLabel}</span>
                            {badge !== undefined && (
                              <CountBadgePop
                                count={badge}
                                className={`px-1.5 py-0.5 rounded-full font-mono-tabular text-[10.5px] font-semibold leading-none shrink-0 ${
                                  active
                                    ? 'bg-[var(--brand-action)]/15 text-[var(--brand-text)]'
                                    : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                                }`}
                              >
                                {badge}
                              </CountBadgePop>
                            )}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </AnimatedAccordion>
            </div>
          );
        })}
      </nav>

      {/* 3. Sidebar Bottom User Block (opens upward menu) */}
      <div className="px-2.5 py-2.5 border-t border-[var(--border-subtle)] shrink-0">
        <UserMenu placement="sidebar" collapsed={collapsed} onAction={onCloseMobile} />
      </div>
    </div>
  );

  return (
    <>
      <motion.aside
        initial={false}
        animate={{ width: desktopCollapsed ? 64 : 224 }}
        transition={reducedMotion ? { duration: 0.01 } : PANE_SPRING}
        className="hidden lg:flex lg:flex-col lg:sticky lg:top-[var(--impersonation-bar-h)] lg:h-[calc(100vh-var(--impersonation-bar-h))] shrink-0 z-30"
      >
        {renderSidebarContent(desktopCollapsed, 'desktop')}
      </motion.aside>
      <AnimatedDrawer
        open={mobileOpen}
        onClose={onCloseMobile}
        side="left"
        containerClassName="lg:hidden fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex"
        panelClassName="w-[248px] max-w-[82vw] h-full shadow-2xl flex flex-col"
        ariaLabel={t('nav.sidebar.main')}
      >
        {renderSidebarContent(false, 'mobile')}
      </AnimatedDrawer>
    </>
  );
};
