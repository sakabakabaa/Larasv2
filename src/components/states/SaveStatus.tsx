import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { useMotionPreference } from '../../context/MotionContext';
import { useT } from '../../i18n';
import { CALM_EASE } from '../motion';
import { getSaveStatusCopy, SaveStatusKind } from './stateHelpers';

export interface SaveStatusProps {
  status: SaveStatusKind;
  pendingCount?: number;
  lastSavedAt?: string | null;
  onRetry?: () => void;
  className?: string;
}

export const SaveStatus: React.FC<SaveStatusProps> = ({
  status,
  pendingCount = 0,
  lastSavedAt,
  onRetry,
  className = '',
}) => {
  const t = useT();
  const { reducedMotion } = useMotionPreference();
  const copy = getSaveStatusCopy(status, pendingCount, t);

  const toneClasses =
    copy.tone === 'success'
      ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border-[var(--semantic-success)]/30'
      : copy.tone === 'info'
      ? 'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] border-[var(--semantic-info)]/30'
      : copy.tone === 'danger'
      ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border-[var(--semantic-danger)]/35'
      : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/35';

  const Icon =
    status === 'saving'
      ? RefreshCw
      : status === 'offline'
      ? WifiOff
      : status === 'error'
      ? AlertTriangle
      : status === 'unsaved'
      ? Clock
      : CheckCircle2;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={copy.ariaLabel}
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors ${toneClasses} ${className}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={status}
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -3 }}
          transition={reducedMotion ? { duration: 0.08 } : { duration: 0.14, ease: CALM_EASE }}
          className="inline-flex items-center gap-2"
        >
          <Icon
            className={`w-3.5 h-3.5 shrink-0 ${status === 'saving' ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{copy.label}</span>
          {status === 'saved' && lastSavedAt && (
            <span className="text-[11px] font-normal opacity-80 hidden sm:inline">
              {lastSavedAt}
            </span>
          )}
        </motion.span>
      </AnimatePresence>
      {copy.showRetry && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="ml-1 underline underline-offset-2 font-semibold hover:opacity-80"
        >
          {t('common.retry')}
        </button>
      )}
    </div>
  );
};
