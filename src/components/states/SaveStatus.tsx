import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  WifiOff,
} from 'lucide-react';
import { useT } from '../../i18n';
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
      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold ${toneClasses} ${className}`}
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
