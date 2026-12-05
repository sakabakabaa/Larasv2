import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  Contrast,
  HelpCircle,
  Languages,
  LogOut,
  Monitor,
  MonitorSmartphone,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useLMS } from '../context/LMSContext';
import { useMotionPreference } from '../context/MotionContext';
import { useTheme, type ThemeMode } from '../context/ThemeContext';
import { useI18n, type LocaleCode } from '../i18n';
import type { ActiveRoute, SettingsSection } from '../shared/navigation';
import { AnimatedPopover, CALM_EASE } from './motion';

interface UserMenuProps {
  onAction?: () => void;
}

const LocaleFlag: React.FC<{ code: string }> = ({ code }) => {
  if (code === 'id') {
    return (
      <svg
        viewBox="0 0 24 24"
        className="w-5 h-5 rounded-full shrink-0 ring-1 ring-black/10 dark:ring-white/15"
        aria-hidden="true"
      >
        <clipPath id="laras-flag-id">
          <circle cx="12" cy="12" r="12" />
        </clipPath>
        <g clipPath="url(#laras-flag-id)">
          <rect x="0" y="0" width="24" height="12" fill="#DC2626" />
          <rect x="0" y="12" width="24" height="12" fill="#FFFFFF" />
        </g>
      </svg>
    );
  }

  if (code === 'de') {
    return (
      <svg
        viewBox="0 0 24 24"
        className="w-5 h-5 rounded-full shrink-0 ring-1 ring-black/10 dark:ring-white/15"
        aria-hidden="true"
      >
        <clipPath id="laras-flag-de">
          <circle cx="12" cy="12" r="12" />
        </clipPath>
        <g clipPath="url(#laras-flag-de)">
          <rect x="0" y="0" width="24" height="8" fill="#111827" />
          <rect x="0" y="8" width="24" height="8" fill="#DD0000" />
          <rect x="0" y="16" width="24" height="8" fill="#FFCE00" />
        </g>
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 24 24"
      className="w-5 h-5 rounded-full shrink-0 ring-1 ring-black/10 dark:ring-white/15"
      aria-hidden="true"
    >
      <clipPath id="laras-flag-en">
        <circle cx="12" cy="12" r="12" />
      </clipPath>
      <g clipPath="url(#laras-flag-en)">
        <rect x="0" y="0" width="24" height="24" fill="#1D4ED8" />
        <path d="M0 0 L24 24 M24 0 L0 24" stroke="#FFFFFF" strokeWidth="4" />
        <path d="M0 0 L24 24 M24 0 L0 24" stroke="#DC2626" strokeWidth="1.6" />
        <path d="M12 0 V24 M0 12 H24" stroke="#FFFFFF" strokeWidth="6" />
        <path d="M12 0 V24 M0 12 H24" stroke="#DC2626" strokeWidth="3.2" />
      </g>
    </svg>
  );
};

export const UserMenu: React.FC<UserMenuProps> = ({ onAction }) => {
  const { authUser, role, route, navigate, logout } = useLMS();
  const { reducedMotion } = useMotionPreference();
  const { theme, setTheme } = useTheme();
  const { locale, setLocale, supportedLocales, t } = useI18n();
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState<'main' | 'language'>('main');
  const [langQuery, setLangQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const langInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setPanel('main');
      setLangQuery('');
      return;
    }
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (panel === 'language') {
          e.preventDefault();
          setPanel('main');
          setLangQuery('');
        } else {
          setOpen(false);
        }
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, panel]);

  useEffect(() => {
    if (open && panel === 'language') {
      const id = window.setTimeout(() => {
        langInputRef.current?.focus();
      }, 40);
      return () => window.clearTimeout(id);
    }
  }, [open, panel]);

  const filteredLocales = useMemo(() => {
    const q = langQuery.trim().toLowerCase();
    if (!q) return supportedLocales;
    return supportedLocales.filter(
      (entry) =>
        entry.nativeName.toLowerCase().includes(q) ||
        entry.englishName.toLowerCase().includes(q) ||
        entry.code.toLowerCase().includes(q)
    );
  }, [langQuery, supportedLocales]);

  if (!authUser) return null;

  const currentLocaleDef =
    supportedLocales.find((entry) => entry.code === locale) ?? supportedLocales[0];

  const accountItems: Array<{
    id: SettingsSection;
    label: string;
    icon: React.FC<{ className?: string }>;
    route: ActiveRoute;
  }> = [
    {
      id: 'profile',
      label: t('nav.userMenu.accountInfo'),
      icon: User,
      route: { view: 'settings', section: 'profile' },
    },
    {
      id: 'security',
      label: t('nav.userMenu.security'),
      icon: ShieldCheck,
      route: { view: 'settings', section: 'security' },
    },
    {
      id: 'sessions',
      label: t('nav.userMenu.accountActivity'),
      icon: MonitorSmartphone,
      route: { view: 'settings', section: 'sessions' },
    },
    ...(role === 'mahasiswa'
      ? [
          {
            id: 'notifications' as const,
            label: t('nav.userMenu.notificationSettings'),
            icon: Bell,
            route: { view: 'settings' as const, section: 'notifications' as const },
          },
        ]
      : []),
  ];

  const isSectionActive = (section: SettingsSection) =>
    route.view === 'settings' && (route.section ?? 'profile') === section;

  const handleNavigate = (target: ActiveRoute) => {
    navigate(target);
    setOpen(false);
    onAction?.();
  };

  const handleSelectTheme = (
    next: ThemeMode,
    event: React.MouseEvent<HTMLButtonElement>
  ) => {
    if (event.detail === 0) {
      setTheme(next);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const origin =
      rect.width > 0 || rect.height > 0
        ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        : { x: event.clientX, y: event.clientY };
    setTheme(next, { origin });
  };

  const themeOptions: Array<{
    mode: ThemeMode;
    label: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { mode: 'light', label: t('nav.userMenu.themeLight'), icon: Sun },
    { mode: 'dark', label: t('nav.userMenu.themeDark'), icon: Moon },
    { mode: 'system', label: t('nav.userMenu.themeSystem'), icon: Monitor },
  ];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`${t('nav.userMenu.label')}: ${authUser.name}`}
        title={authUser.name}
        className={`relative inline-flex items-center justify-center w-[34px] h-[34px] rounded-full border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)] ${
          open
            ? 'border-[var(--brand-action)]/45 bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-2)]'
        }`}
      >
        <User className="w-4 h-4" aria-hidden="true" />
      </button>

      <AnimatedPopover
        open={open}
        placement="bottom-right"
        role="menu"
        ariaLabel={t('nav.userMenu.label')}
        className="absolute right-0 mt-2 z-50 w-72 sm:w-80 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl overflow-hidden"
      >
        <AnimatePresence mode="wait" initial={false}>
        {panel === 'main' ? (
          <motion.div
            key="main"
            initial={{ opacity: 0, x: reducedMotion ? 0 : -10 }}
            animate={{
              opacity: 1,
              x: 0,
              transition: reducedMotion ? { duration: 0.08 } : { duration: 0.14, ease: CALM_EASE },
            }}
            exit={{
              opacity: 0,
              x: reducedMotion ? 0 : -10,
              transition: reducedMotion ? { duration: 0.08 } : { duration: 0.09, ease: CALM_EASE },
            }}
          >
            {/* Identity Header */}
            <div className="px-4 pt-4 pb-3">
              <p className="text-sm font-semibold text-[var(--text-ink)] truncate leading-snug">
                {authUser.name}
              </p>
              <p className="text-xs text-[var(--text-ink-3)] truncate mt-0.5">
                {authUser.email}
              </p>
            </div>

            {/* Account Shortcuts */}
            <div className="px-2 pb-2 space-y-0.5">
              {accountItems.map((item) => {
                const Icon = item.icon;
                const active = isSectionActive(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    onClick={() => handleNavigate(item.route)}
                    className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] transition-colors text-left ${
                      active
                        ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink)] font-medium'
                        : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Preferences: Language & Theme */}
            <div className="border-t border-[var(--border-subtle)] px-2 py-2 space-y-0.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => setPanel('language')}
                className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-[13px] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)] transition-colors text-left"
              >
                <span className="inline-flex items-center gap-3 min-w-0">
                  <Languages className="w-4 h-4 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
                  <span className="truncate">{t('nav.userMenu.language')}</span>
                </span>
                <span className="text-xs text-[var(--text-ink-3)] shrink-0">
                  {currentLocaleDef?.nativeName ?? locale.toUpperCase()}
                </span>
              </button>

              <div className="flex items-center justify-between gap-3 px-3 py-1.5 rounded-xl text-[13px] text-[var(--text-ink-2)]">
                <span className="inline-flex items-center gap-3 min-w-0">
                  <Contrast className="w-4 h-4 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
                  <span className="truncate">{t('nav.userMenu.theme')}</span>
                </span>
                <div
                  role="group"
                  aria-label={t('nav.userMenu.theme')}
                  className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] shrink-0"
                >
                  {themeOptions.map((opt) => {
                    const Icon = opt.icon;
                    const active = theme === opt.mode;
                    return (
                      <button
                        key={opt.mode}
                        type="button"
                        aria-label={opt.label}
                        aria-pressed={active}
                        title={opt.label}
                        onClick={(e) => handleSelectTheme(opt.mode, e)}
                        className={`w-7 h-7 rounded-full inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                          active
                            ? 'bg-[var(--text-ink)] text-[var(--bg-surface)] shadow-xs'
                            : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Support / Help */}
            {role !== 'admin' && (
              <div className="border-t border-[var(--border-subtle)] px-2 py-2">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleNavigate({ view: 'help' })}
                  className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] transition-colors text-left ${
                    route.view === 'help'
                      ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink)] font-medium'
                      : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <HelpCircle className="w-4 h-4 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
                  <span className="truncate">{t('nav.userMenu.help')}</span>
                </button>
              </div>
            )}

            {/* Sign out */}
            <div className="border-t border-[var(--border-subtle)] px-2 py-2">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onAction?.();
                  void logout();
                }}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-xl text-[13px] font-medium text-[var(--text-ink-2)] hover:bg-[var(--semantic-danger-tint)] hover:text-[var(--semantic-danger)] transition-colors text-left"
              >
                <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('nav.userMenu.signOut')}</span>
              </button>
            </div>
          </motion.div>
        ) : (
          /* Language Sub-Panel */
          <motion.div
            key="language"
            initial={{ opacity: 0, x: reducedMotion ? 0 : 10 }}
            animate={{
              opacity: 1,
              x: 0,
              transition: reducedMotion ? { duration: 0.08 } : { duration: 0.14, ease: CALM_EASE },
            }}
            exit={{
              opacity: 0,
              x: reducedMotion ? 0 : 10,
              transition: reducedMotion ? { duration: 0.08 } : { duration: 0.09, ease: CALM_EASE },
            }}
            className="p-3.5 space-y-3"
          >
            <div className="flex items-start gap-2">
              <button
                type="button"
                onClick={() => {
                  setPanel('main');
                  setLangQuery('');
                }}
                aria-label={t('nav.userMenu.backToMenu')}
                className="mt-0.5 w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
              >
                <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--text-ink)] leading-snug">
                  {t('nav.userMenu.selectLanguageTitle')}
                </p>
                <p className="text-xs text-[var(--text-ink-3)] mt-0.5 leading-relaxed">
                  {t('nav.userMenu.selectLanguageSubtitle')}
                </p>
              </div>
            </div>

            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={langInputRef}
                type="search"
                value={langQuery}
                onChange={(e) => setLangQuery(e.target.value)}
                placeholder={t('nav.userMenu.searchLanguagePlaceholder')}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
            </div>

            <div className="space-y-1 max-h-64 overflow-y-auto">
              {filteredLocales.length === 0 ? (
                <p className="px-3 py-4 text-center text-xs text-[var(--text-ink-3)]">
                  {t('nav.userMenu.noLanguageMatch')}
                </p>
              ) : (
                filteredLocales.map((entry) => {
                  const active = entry.code === locale;
                  return (
                    <button
                      key={entry.code}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        setLocale(entry.code as LocaleCode);
                        setPanel('main');
                        setLangQuery('');
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left transition-colors ${
                        active
                          ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink)]'
                          : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]/70 hover:text-[var(--text-ink)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <LocaleFlag code={entry.code} />
                        <span className="truncate text-[13px]">
                          <span className="font-semibold text-[var(--text-ink)]">
                            {entry.nativeName}
                          </span>{' '}
                          <span className="text-[var(--text-ink-3)]">{entry.englishName}</span>
                        </span>
                      </span>
                      {active && (
                        <Check className="w-3.5 h-3.5 text-[var(--text-ink)] shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
        </AnimatePresence>
      </AnimatedPopover>
    </div>
  );
};
