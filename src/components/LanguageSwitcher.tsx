import React from 'react';
import { Globe } from 'lucide-react';
import { useI18n, type LocaleCode } from '../i18n';
import { Select } from './ui/controls';
import { SlidingTabIndicator } from './motion';

export interface LanguageSwitcherProps {
  variant?: 'compact' | 'full';
  className?: string;
  id?: string;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({
  variant = 'compact',
  className = '',
  id,
}) => {
  const { locale, setLocale, supportedLocales, t, isLoading } = useI18n();

  if (variant === 'full') {
    // Segmented toggle group when 2–4 locales; accessible select when larger.
    if (supportedLocales.length <= 4) {
      return (
        <div
          id={id}
          role="group"
          aria-label={t('language.switcher.label')}
          className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] ${className}`}
        >
          {supportedLocales.map((entry) => {
            const active = entry.code === locale;
            return (
              <button
                key={entry.code}
                type="button"
                aria-pressed={active}
                disabled={isLoading}
                onClick={() => setLocale(entry.code as LocaleCode)}
                className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60 ${
                  active
                    ? 'text-[var(--text-ink)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                {active && (
                  <SlidingTabIndicator
                    layoutId={id ? `lang-pill-${id}` : 'lang-pill-default'}
                    className="rounded-lg bg-[var(--bg-surface)] shadow-xs border border-[var(--border-subtle)]"
                  />
                )}
                <span className="relative z-10" lang={entry.code}>
                  {entry.nativeName}
                </span>
              </button>
            );
          })}
        </div>
      );
    }

    return (
      <div className={`relative inline-flex items-center ${className}`}>
        <Globe
          className="w-4 h-4 text-[var(--text-ink-3)] absolute left-3 pointer-events-none"
          aria-hidden="true"
        />
        <Select
          id={id}
          value={locale}
          disabled={isLoading}
          onChange={(e) => setLocale(e.target.value as LocaleCode)}
          aria-label={t('language.switcher.label')}
          title={t('language.switcher.title')}
          className="appearance-none pl-9 pr-2 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:border-[var(--border-strong)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)] disabled:opacity-60 transition-colors"
        >
          {supportedLocales.map((entry) => (
            <option key={entry.code} value={entry.code} lang={entry.code}>
              {entry.nativeName}
            </option>
          ))}
        </Select>
      </div>
    );
  }

  // Compact variant for top utility bars (e.g. LoginPage header next to ThemeToggle)
  return (
    <div
      className={`relative inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] focus-within:ring-2 focus-within:ring-[var(--brand-action)]/40 focus-within:border-[var(--brand-action)] transition-colors ${className}`}
    >
      <Globe
        className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 pointer-events-none shrink-0"
        aria-hidden="true"
      />
      <Select
        id={id}
        value={locale}
        disabled={isLoading}
        onChange={(e) => setLocale(e.target.value as LocaleCode)}
        aria-label={t('language.switcher.label')}
        title={t('language.switcher.title')}
        className="appearance-none border-transparent bg-transparent shadow-none rounded-full hover:bg-transparent focus-visible:shadow-none pl-8 pr-2 py-2 min-h-[40px] text-xs font-semibold text-current cursor-pointer focus:outline-none disabled:opacity-60"
      >
        {supportedLocales.map((entry) => (
          <option
            key={entry.code}
            value={entry.code}
            lang={entry.code}
            className="bg-[var(--bg-surface)] text-[var(--text-ink)]"
          >
            {entry.nativeName}
          </option>
        ))}
      </Select>
    </div>
  );
};
