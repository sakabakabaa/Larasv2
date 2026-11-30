import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  ChevronDown,
  ChevronsUpDown,
  HelpCircle,
  LogOut,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useT } from '../i18n';
import { getUserMenuItems, UserMenuItemId } from '../shared/navigation';
import { LECTURER_AVATAR, STUDENT_AVATAR } from './Sidebar';
import { AnimatedPopover } from './motion';

const MENU_ICONS: Record<UserMenuItemId, React.FC<{ className?: string }>> = {
  notifications: Bell,
  settings: Settings,
  help: HelpCircle,
  audit: ShieldCheck,
};

interface UserMenuProps {
  compact?: boolean;
  placement?: 'header' | 'sidebar';
  collapsed?: boolean;
  onAction?: () => void;
}

export const UserMenu: React.FC<UserMenuProps> = ({
  compact = false,
  placement = 'header',
  collapsed = false,
  onAction,
}) => {
  const { authUser, role, route, currentStudent, navigate, logout } = useLMS();
  const t = useT();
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
  const avatarSrc = role === 'dosen' ? LECTURER_AVATAR : role === 'mahasiswa' ? STUDENT_AVATAR : null;
  const roleLabel =
    role === 'admin'
      ? t('auth.role.admin')
      : role === 'dosen'
      ? t('auth.role.lecturer')
      : currentStudent.year || currentStudent.major.split('&')[0].trim();

  const isItemActive = (id: UserMenuItemId) => {
    if (id === 'notifications') return route.view === 'pemberitahuan';
    if (id === 'settings') return route.view === 'settings';
    if (id === 'help') return route.view === 'help';
    if (id === 'audit') return route.view === 'audit';
    return false;
  };

  const isSidebar = placement === 'sidebar';

  return (
    <div ref={containerRef} className="relative">
      {isSidebar ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={t('nav.userMenu.label')}
          title={collapsed ? `${authUser.name} (${roleLabel})` : undefined}
          className={`w-full flex items-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
            collapsed
              ? 'justify-center p-1.5 hover:bg-[var(--bg-surface-2)]'
              : 'gap-2.5 p-2 text-left hover:bg-[var(--bg-surface-2)]'
          } ${open ? 'bg-[var(--bg-surface-2)]' : ''}`}
        >
          <span className="w-8 h-8 rounded-[10px] overflow-hidden bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold text-xs flex items-center justify-center shrink-0">
            {avatarSrc && !avatarFailed ? (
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
          {!collapsed && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block text-[12.5px] font-semibold text-[var(--text-ink)] truncate leading-tight">
                  {authUser.name}
                </span>
                <span className="block text-[11px] text-[var(--text-ink-3)] font-medium truncate leading-tight mt-0.5">
                  {roleLabel}
                </span>
              </span>
              <ChevronsUpDown className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" />
            </>
          )}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={t('nav.userMenu.label')}
          className={`inline-flex items-center gap-2 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition-colors ${
            compact ? 'p-1' : 'pl-1.5 pr-3 py-1'
          }`}
        >
          <span className="w-7 h-7 rounded-full overflow-hidden bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold text-xs flex items-center justify-center shrink-0">
            {avatarSrc && !avatarFailed ? (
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
      )}

      <AnimatedPopover
        open={open}
        placement={isSidebar ? 'top-left' : 'bottom-right'}
        role="menu"
        ariaLabel={t('nav.userMenu.label')}
        className={`absolute z-50 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl py-2 ${
          isSidebar
            ? collapsed
              ? 'left-0 bottom-full mb-2 w-60'
              : 'left-0 right-0 bottom-full mb-2 min-w-[212px]'
            : 'right-0 mt-2 w-64'
        }`}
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
                    onAction?.();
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
                      {t(item.labelKey)}
                    </span>
                    <span className="block text-[11px] text-[var(--text-ink-3)] leading-tight mt-0.5">
                      {t(item.descriptionKey)}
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
                onAction?.();
                void logout();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] transition-colors"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{t('nav.userMenu.signOut')}</span>
            </button>
          </div>
      </AnimatedPopover>
    </div>
  );
};
