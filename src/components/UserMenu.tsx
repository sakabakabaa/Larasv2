import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  HelpCircle,
  LogOut,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { getUserMenuItems, UserMenuItemId } from '../shared/navigation';
import { LECTURER_AVATAR, STUDENT_AVATAR } from './Sidebar';

const MENU_ICONS: Record<UserMenuItemId, React.FC<{ className?: string }>> = {
  wawasan: BarChart3,
  settings: Settings,
  help: HelpCircle,
  audit: ShieldCheck,
};

export const UserMenu: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { authUser, role, route, currentStudent, navigate, logout } = useLMS();
  const [open, setOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!authUser) return null;

  const menuItems = getUserMenuItems(role);
  const avatarSrc = role === 'dosen' ? LECTURER_AVATAR : STUDENT_AVATAR;
  const roleLabel =
    role === 'dosen'
      ? 'Dosen'
      : currentStudent.year || currentStudent.major.split('&')[0].trim();

  const isItemActive = (id: UserMenuItemId) => {
    if (id === 'wawasan') return route.view === 'wawasan';
    if (id === 'settings') return route.view === 'settings';
    if (id === 'help') return route.view === 'help';
    if (id === 'audit') return route.view === 'audit';
    return false;
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Menu pengguna"
        className={`inline-flex items-center gap-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-colors ${
          compact ? 'p-1' : 'pl-1.5 pr-3 py-1'
        }`}
      >
        <span className="w-7 h-7 rounded-full overflow-hidden bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold text-xs flex items-center justify-center shrink-0">
          {!avatarFailed ? (
            <img
              src={avatarSrc}
              alt={authUser.name}
              referrerPolicy="no-referrer"
              onError={() => setAvatarFailed(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            authUser.initials
          )}
        </span>
        {!compact && (
          <>
            <span className="text-xs font-semibold text-[var(--text-ink)] max-w-[128px] truncate">
              {authUser.name}
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[var(--text-ink-3)] transition-transform ${
                open ? 'rotate-180' : ''
              }`}
            />
          </>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Menu pengguna"
          className="absolute right-0 mt-2 w-64 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl py-2 z-50"
        >
          <div className="px-4 py-2.5 border-b border-[var(--border-subtle)]">
            <p className="text-xs font-bold text-[var(--text-ink)] truncate">{authUser.name}</p>
            <p className="text-[11px] text-[var(--text-ink-3)] truncate mt-0.5">
              {roleLabel} · {authUser.email}
            </p>
          </div>

          <div className="py-1.5 px-1.5 space-y-0.5">
            {menuItems.map((item) => {
              const Icon = MENU_ICONS[item.id];
              const active = isItemActive(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    navigate(item.route);
                    setOpen(false);
                  }}
                  className={`w-full flex items-start gap-2.5 px-3 py-2 rounded-xl text-left transition-colors ${
                    active
                      ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      active ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'
                    }`}
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold leading-tight">
                      {item.label}
                    </span>
                    <span className="block text-[11px] text-[var(--text-ink-3)] leading-tight mt-0.5">
                      {item.description}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="pt-1.5 px-1.5 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                void logout();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] transition-colors"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>Keluar</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
