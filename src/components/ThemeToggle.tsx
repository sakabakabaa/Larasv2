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

  const renderAnimatedIcon = () => (
    <AnimatePresence mode="wait" initial={false}>
      <motion.span
        key={isDark ? 'sun' : 'moon'}
        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, rotate: -35, scale: 0.78 }}
        animate={{ opacity: 1, rotate: 0, scale: 1 }}
        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, rotate: 35, scale: 0.78 }}
        transition={reducedMotion ? { duration: 0.08 } : { duration: 0.16, ease: CALM_EASE }}
        className="inline-flex items-center justify-center shrink-0"
      >
        {isDark ? (
          <Sun className="w-4 h-4 text-[var(--semantic-warning)]" />
        ) : (
          <Moon className="w-4 h-4" />
        )}
      </motion.span>
    </AnimatePresence>
  );

  if (variant === 'row') {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={switchLabel}
        className={`tactile-press w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-colors whitespace-nowrap ${className}`}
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
      onClick={toggleTheme}
      title={switchLabel}
      aria-label={switchLabel}
      className={`tactile-press inline-flex items-center justify-center w-9 h-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0 ${className}`}
    >
      {renderAnimatedIcon()}
    </button>
  );
};
