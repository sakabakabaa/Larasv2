import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useMotionPreference } from '../context/MotionContext';
import { useT } from '../i18n';
import { CALM_EASE } from './motion';

interface ThemeToggleProps {
  variant?: 'icon' | 'row';
  className?: string;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({
  variant = 'icon',
  className = '',
}) => {
  const { isDark, toggleTheme } = useTheme();
  const { reducedMotion } = useMotionPreference();
  const t = useT();
  const switchLabel = isDark ? t('theme.switchToLight') : t('theme.switchToDark');

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    // Keyboard activation (Enter / Space) has event.detail === 0 -> soft crossfade.
    if (event.detail === 0) {
      toggleTheme();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const origin =
      rect.width > 0 || rect.height > 0
        ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        : { x: event.clientX, y: event.clientY };
    toggleTheme({ origin });
  };

  const renderAnimatedIcon = () => {
    const iconEl = isDark ? (
      <Sun className="w-4 h-4 text-[var(--semantic-warning)]" aria-hidden="true" />
    ) : (
      <Moon className="w-4 h-4" aria-hidden="true" />
    );

    if (reducedMotion) {
      return (
        <span className="inline-flex items-center justify-center w-4 h-4 shrink-0">
          {iconEl}
        </span>
      );
    }

    return (
      <span className="inline-flex items-center justify-center w-4 h-4 shrink-0">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={isDark ? 'sun' : 'moon'}
            initial={{ opacity: 0, rotate: -90, scale: 0.6 }}
            animate={{ opacity: 1, rotate: 0, scale: 1 }}
            exit={{ opacity: 0, rotate: 90, scale: 0.6 }}
            transition={{ duration: 0.22, ease: CALM_EASE }}
            className="inline-flex items-center justify-center shrink-0"
          >
            {iconEl}
          </motion.span>
        </AnimatePresence>
      </span>
    );
  };

  if (variant === 'row') {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-label={switchLabel}
        className={`tactile-press w-full min-h-[44px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 transition-colors whitespace-nowrap ${className}`}
      >
        <span className="flex items-center gap-2.5">
          {renderAnimatedIcon()}
          <span>{isDark ? t('theme.lightMode') : t('theme.darkMode')}</span>
        </span>
        <span className="text-[11px] font-mono-tabular text-[var(--text-ink-3)]">
          {isDark ? t('theme.darkShort') : t('theme.lightShort')}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      title={switchLabel}
      aria-label={switchLabel}
      className={`tactile-press inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 transition-colors shrink-0 ${className}`}
    >
      {renderAnimatedIcon()}
    </button>
  );
};
