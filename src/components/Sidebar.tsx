import React from 'react';
import {
  BarChart3,
  BookOpen,
  Calendar,
  ClipboardCheck,
  FolderOpen,
  GraduationCap,
  HelpCircle,
  Home,
  Inbox,
  LogOut,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { ActiveRoute } from '../types/lms';

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ mobileOpen, onCloseMobile }) => {
  const {
    authUser,
    role,
    route,
    navigate,
    logout,
    setSearchOpen,
    getNeedsGradingQueue,
    announcements,
    supportUnreadCount,
  } = useLMS();

  const needsGradingCount = getNeedsGradingQueue().length;
  const unreadAnnouncements = announcements.filter((a) => a.unread).length;

  const isRouteActive = (view: ActiveRoute['view']) => {
    if (view === 'courses' && (route.view === 'course' || route.view === 'assignment' || route.view === 'live_class' || route.view === 'builder')) {
      return true;
    }
    return route.view === view;
  };

  const navItems: {
    view: ActiveRoute['view'];
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
  }[] =
    role === 'dosen'
      ? [
          { view: 'home', label: 'Home', icon: Home },
          { view: 'courses', label: 'Courses', icon: BookOpen },
          { view: 'calendar', label: 'Kalender', icon: Calendar },
          {
            view: 'grading',
            label: 'Penilaian',
            icon: ClipboardCheck,
            badge: needsGradingCount > 0 ? needsGradingCount : undefined,
          },
          { view: 'files', label: 'Berkas', icon: FolderOpen },
          { view: 'ai_hub', label: 'AI Studio', icon: Sparkles },
          { view: 'analytics', label: 'Analytics', icon: BarChart3 },
          {
            view: 'support',
            label: 'Support Inbox',
            icon: Inbox,
            badge: supportUnreadCount > 0 ? supportUnreadCount : undefined,
          },
        ]
      : [
          { view: 'home', label: 'Home', icon: Home },
          {
            view: 'courses',
            label: 'Courses',
            icon: BookOpen,
            badge: unreadAnnouncements > 0 ? unreadAnnouncements : undefined,
          },
          { view: 'calendar', label: 'Kalender', icon: Calendar },
          { view: 'grades', label: 'Grades', icon: GraduationCap },
          { view: 'practice', label: 'Practice & AI', icon: Sparkles },
        ];

  const handleNav = (view: ActiveRoute['view']) => {
    navigate({ view } as ActiveRoute);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-gray-200">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <button
          onClick={() => handleNav('home')}
          className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 rounded-md"
        >
          <span className="font-display text-lg font-bold tracking-tight text-gray-900">
            Alder
          </span>
          <span className="ml-2 text-xs text-gray-400 font-normal">Ganjil 2026</span>
        </button>
        <button
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 rounded-md text-gray-500 hover:text-gray-900 hover:bg-gray-100"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Quick Search */}
      <div className="px-4 pb-4">
        <button
          onClick={() => {
            setSearchOpen(true);
            onCloseMobile();
          }}
          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-sm text-gray-500 bg-[#F8F9FA] hover:bg-gray-100 border border-gray-200 rounded-lg transition-colors"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-4 h-4 text-gray-400 shrink-0" />
            <span className="truncate">Quick search</span>
          </span>
          <kbd className="font-mono-tabular text-[11px] text-gray-400 bg-white border border-gray-200 rounded px-1.5 py-0.5 shrink-0">
            ⌘K
          </kbd>
        </button>
      </div>

      {/* Primary Nav */}
      <nav aria-label="Primary navigation" className="flex-1 px-3 space-y-0.5 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = isRouteActive(item.view);
          return (
            <button
              key={item.view}
              onClick={() => handleNav(item.view)}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-indigo-50/85 text-indigo-900'
                  : 'text-gray-600 hover:bg-gray-100/70 hover:text-gray-900'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon
                  className={`w-[17px] h-[17px] shrink-0 ${
                    active ? 'text-indigo-700' : 'text-gray-400'
                  }`}
                />
                <span>{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span
                  className={`font-mono-tabular text-xs font-medium px-1.5 py-0.5 rounded-md ${
                    active ? 'bg-indigo-100 text-indigo-800' : 'bg-gray-100 text-gray-600'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        {/* Secondary utility links */}
        <div className="pt-4 mt-4 border-t border-gray-100 space-y-0.5">
          {role === 'dosen' && (
            <button
              onClick={() => handleNav('audit')}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                route.view === 'audit'
                  ? 'bg-indigo-50/85 text-indigo-900'
                  : 'text-gray-500 hover:bg-gray-100/70 hover:text-gray-900'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Audit Logs</span>
            </button>
          )}
          <button
            onClick={() => handleNav('help')}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
              route.view === 'help'
                ? 'bg-indigo-50/85 text-indigo-900'
                : 'text-gray-500 hover:bg-gray-100/70 hover:text-gray-900'
            }`}
          >
            <HelpCircle className="w-4 h-4 shrink-0" />
            <span>Help & Report</span>
          </button>
          <button
            onClick={() => handleNav('settings')}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
              route.view === 'settings'
                ? 'bg-indigo-50/85 text-indigo-900'
                : 'text-gray-500 hover:bg-gray-100/70 hover:text-gray-900'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span>Settings</span>
          </button>
        </div>
      </nav>

      {/* Account Footer */}
      <div className="p-4 border-t border-gray-200 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-indigo-50 border border-indigo-200/70 text-indigo-800 flex items-center justify-center text-xs font-semibold shrink-0">
              {authUser?.initials ?? 'AL'}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-gray-900 truncate">{authUser?.name}</p>
              <p className="text-[11px] text-gray-500 truncate font-mono-tabular">
                {role === 'dosen'
                  ? 'Dosen'
                  : `Mahasiswa · ${authUser?.nim ?? ''}`}
              </p>
            </div>
          </div>

          <button
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
            className="p-1.5 text-gray-400 hover:text-gray-800 hover:bg-gray-100 rounded-lg shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-60 shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-gray-900/30 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative w-64 max-w-[82vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}
    </>
  );
};
