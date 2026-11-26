import React, { useState } from 'react';
import {
  BookOpen,
  FileText,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sparkles,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { getPrimaryNavItems, PrimaryNavId } from '../shared/navigation';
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

const NAV_ICONS: Record<PrimaryNavId, React.FC<{ className?: string }>> = {
  beranda: LayoutDashboard,
  kelas: BookOpen,
  tugas: FileText,
  berkas: FolderOpen,
  latihan: Sparkles,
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
    currentStudent,
    navigate,
    logout,
    getNeedsGradingQueue,
    announcements,
  } = useLMS();

  const [avatarFailed, setAvatarFailed] = useState(false);

  const needsGradingCount = getNeedsGradingQueue().length;
  const unreadAnnouncements = announcements.filter((a) => a.unread).length;

  const navSpecs = getPrimaryNavItems(role);

  const isNavActive = (id: PrimaryNavId) => {
    if (id === 'beranda') return route.view === 'beranda';
    if (id === 'kelas') {
      return route.view === 'kelas' || route.view === 'course' || route.view === 'live_class' || route.view === 'builder';
    }
    if (id === 'tugas') return route.view === 'tugas' || route.view === 'assignment';
    if (id === 'berkas') return route.view === 'berkas';
    if (id === 'latihan') return route.view === 'latihan';
    return false;
  };

  const badgeFor = (id: PrimaryNavId): number | undefined => {
    if (id === 'tugas' && role === 'dosen' && needsGradingCount > 0) {
      return needsGradingCount;
    }
    if (id === 'kelas' && role === 'mahasiswa' && unreadAnnouncements > 0) {
      return unreadAnnouncements;
    }
    return undefined;
  };

  const avatarSrc = role === 'dosen' ? LECTURER_AVATAR : STUDENT_AVATAR;
  const compactSubtitle =
    role === 'dosen'
      ? 'Dosen'
      : currentStudent.year || currentStudent.major.split('&')[0].trim();

  const handleNavClick = (fn: () => void) => {
    fn();
    onCloseMobile();
  };

  const renderSidebarContent = (collapsed: boolean) => (
    <div className="flex flex-1 h-full flex-col bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] select-none">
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
            title="Perluas sidebar LARAS (⌘\)"
            aria-label="Perluas sidebar navigasi"
            aria-expanded={false}
            className="inline-flex items-center justify-center w-10 h-10 rounded-xl hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <LarasLogo variant="icon" size="sm" />
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => handleNavClick(() => navigate({ view: 'beranda' }))}
              className="flex items-center px-1 py-1 rounded-xl whitespace-nowrap shrink-0"
              aria-label="Beranda LARAS Academic Workspace"
            >
              <LarasLogo variant="full" size="sm" showTagline={true} />
            </button>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onToggleDesktop}
                title="Ciutkan sidebar (⌘\)"
                aria-label="Ciutkan sidebar navigasi"
                aria-expanded={true}
                className="hidden lg:inline-flex w-8 h-8 items-center justify-center rounded-xl text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0"
              >
                <PanelLeftClose className="w-[17px] h-[17px]" />
              </button>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Tutup menu navigasi"
                className="lg:hidden w-8 h-8 inline-flex items-center justify-center rounded-xl text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </>
        )}
      </div>

      {/* 2. Simplified Primary Navigation (4 items per role) */}
      <nav
        aria-label="Navigasi utama"
        className="flex-1 px-2.5 pt-3 pb-2 overflow-y-auto overflow-x-hidden"
      >
        {collapsed && (
          <div className="mb-2 flex justify-center">
            <button
              type="button"
              onClick={onToggleDesktop}
              title="Perluas sidebar (⌘\)"
              aria-label="Perluas sidebar navigasi"
              className="hidden lg:inline-flex w-8 h-8 items-center justify-center rounded-xl text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
            >
              <PanelLeftOpen className="w-[16px] h-[16px]" />
            </button>
          </div>
        )}

        <div className="space-y-1">
          {navSpecs.map((item) => {
            const Icon = NAV_ICONS[item.id];
            const active = isNavActive(item.id);
            const badge = badgeFor(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(() => navigate(item.route))}
                aria-current={active ? 'page' : undefined}
                aria-label={item.label}
                title={
                  collapsed
                    ? badge !== undefined
                      ? `${item.label} (${badge})`
                      : item.label
                    : undefined
                }
                className={`w-full h-10 flex items-center rounded-xl text-[13.5px] transition-colors whitespace-nowrap ${
                  collapsed ? 'justify-center px-0' : 'px-3 gap-2.5'
                } ${
                  active
                    ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold'
                    : 'text-[var(--text-ink-2)] font-medium hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
                }`}
              >
                <span className="relative flex items-center justify-center shrink-0">
                  <Icon
                    className={`w-[17px] h-[17px] ${
                      active ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'
                    }`}
                  />
                  {collapsed && badge !== undefined && (
                    <span className="absolute -top-1.5 -right-2 min-w-[14px] h-[14px] px-1 rounded-full bg-[var(--brand-action)] text-white text-[9px] font-semibold font-mono-tabular flex items-center justify-center leading-none">
                      {badge > 9 ? '9+' : badge}
                    </span>
                  )}
                </span>
                {!collapsed && (
                  <span className="flex-1 flex items-center justify-between gap-2 min-w-0">
                    <span className="truncate">{item.label}</span>
                    {badge !== undefined && (
                      <span
                        className={`font-mono-tabular text-[11px] font-semibold shrink-0 ${
                          active ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* 3. Mobile Drawer Footer Strip (Desktop uses Header UserMenu) */}
      <div className="lg:hidden px-2.5 py-2.5 border-t border-[var(--border-subtle)] shrink-0 space-y-2">
        <ThemeToggle variant="row" />
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleNavClick(() => navigate({ view: 'settings' }))}
            title="Pengaturan akun"
            className="flex-1 min-w-0 flex items-center gap-2 p-1 rounded-xl text-left hover:bg-[var(--bg-surface-2)]"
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

          <button
            type="button"
            onClick={() => handleNavClick(() => navigate({ view: 'settings' }))}
            title="Pengaturan"
            aria-label="Pengaturan"
            className="w-7 h-7 flex items-center justify-center rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]"
          >
            <Settings className="w-[15px] h-[15px]" />
          </button>
          <button
            type="button"
            onClick={logout}
            title="Keluar"
            aria-label="Keluar"
            className="w-7 h-7 flex items-center justify-center rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--semantic-danger-tint)] hover:text-[var(--semantic-danger)]"
          >
            <LogOut className="w-[15px] h-[15px]" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:flex lg:flex-col shrink-0 min-h-screen overflow-hidden transition-[width] duration-200 ease-out ${
          desktopCollapsed ? 'w-16' : 'w-[220px]'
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
          <div className="relative w-[248px] max-w-[82vw] h-full z-10 shadow-2xl flex flex-col">
            {renderSidebarContent(false)}
          </div>
        </div>
      )}
    </>
  );
};
