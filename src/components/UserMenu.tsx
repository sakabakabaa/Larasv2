import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  HelpCircle,
  LogOut,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useT } from '../i18n';
import { getUserMenuItems, UserMenuItemId } from '../shared/navigation';
import { AnimatedPopover } from './motion';
import { UserAvatar } from './profile/UserAvatar';

const MENU_ICONS: Record<UserMenuItemId, React.FC<{ className?: string }>> = {
  notifications: Bell,
  settings: Settings,
  help: HelpCircle,
  audit: ShieldCheck,
};

interface UserMenuProps {
  onAction?: () => void;
}

export const UserMenu: React.FC<UserMenuProps> = ({ onAction }) => {
  const { authUser, role, route, currentStudent, navigate, logout, openAvatarEditor } = useLMS();
  const t = useT();
  const [open, setOpen] = useState(false);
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

  const handleOpenPhotoEditor = () => {
    setOpen(false);
    onAction?.();
    openAvatarEditor();
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`${t('nav.userMenu.label')}: ${authUser.name}`}
        title={`${authUser.name} (${roleLabel})`}
        className={`relative inline-flex items-center justify-center w-9 h-9 rounded-full p-0.5 bg-[var(--bg-surface)] border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)] ${
          open
            ? 'border-[var(--brand-action)] ring-2 ring-[var(--brand-action)]/20'
            : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
        }`}
      >
        <UserAvatar
          name={authUser.name}
          initials={authUser.initials}
          avatarUrl={authUser.avatarUrl}
          size="sm"
          className="w-full h-full"
        />
      </button>

      <AnimatedPopover
        open={open}
        placement="bottom-right"
        role="menu"
        ariaLabel={t('nav.userMenu.label')}
        className="absolute right-0 mt-2 z-50 w-72 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl py-2"
      >
        <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] flex items-center gap-3">
          <button
            type="button"
            role="menuitem"
            onClick={handleOpenPhotoEditor}
            aria-label={t('profileAvatar.changePhoto')}
            title={t('profileAvatar.changePhoto')}
            className="group relative rounded-full shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
          >
            <UserAvatar
              name={authUser.name}
              initials={authUser.initials}
              avatarUrl={authUser.avatarUrl}
              size="lg"
              className="border border-[var(--border-subtle)]"
            />
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full bg-black/50 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"
            >
              <Camera className="w-4 h-4" />
            </span>
          </button>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[var(--text-ink)] truncate">{authUser.name}</p>
            <p className="text-[11px] text-[var(--text-ink-3)] truncate mt-0.5">
              {roleLabel} · {authUser.email}
            </p>
            <button
              type="button"
              role="menuitem"
              onClick={handleOpenPhotoEditor}
              className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline focus-visible:outline-none focus-visible:underline"
            >
              <Camera className="w-3 h-3" />
              <span>{t('profileAvatar.changePhoto')}</span>
            </button>
          </div>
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
