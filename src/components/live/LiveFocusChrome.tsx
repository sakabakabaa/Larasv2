import React from 'react';
import { Clock, ListChecks, Wifi, WifiOff } from 'lucide-react';
import { useI18n } from '../../i18n';

/**
 * Presentational pieces of the student live-class "focus" layout. They are used by the real
 * student view AND by the Builder preview, so the preview cannot drift from what students see.
 */

interface LiveFocusHeaderProps {
  /** Back button (or nothing in the Builder preview). */
  leading?: React.ReactNode;
  kicker: string;
  title: string;
  actions?: React.ReactNode;
}

export const LiveFocusHeader: React.FC<LiveFocusHeaderProps> = ({ leading, kicker, title, actions }) => (
  <header className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl px-3 @[520px]:px-4 py-3 flex items-center justify-between gap-2 min-w-0">
    <div className="flex items-center gap-2 min-w-0">
      {leading}
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-[var(--text-ink-3)] truncate">{kicker}</p>
        <h1 className="text-sm font-semibold text-[var(--text-ink)] truncate">{title}</h1>
      </div>
    </div>
    <div className="flex items-center gap-1.5 @[520px]:gap-2 shrink-0">{actions}</div>
  </header>
);

export const LiveSaveChip: React.FC<{ label: string; offline?: boolean }> = ({ label, offline = false }) => (
  <span
    className={`hidden @[520px]:inline-flex items-center gap-1.5 text-xs font-mono-tabular px-2.5 py-1 rounded-lg border ${
      offline
        ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30'
        : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] border-[var(--border-subtle)]'
    }`}
  >
    {label}
  </span>
);

interface LiveConnectionButtonProps {
  offline: boolean;
  onClick?: () => void;
  disabled?: boolean;
}

export const LiveConnectionButton: React.FC<LiveConnectionButtonProps> = ({ offline, onClick, disabled }) => {
  const { t } = useI18n();
  const label = offline ? t('liveClass.connection.offlineActive') : t('liveClass.connection.connected');
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
      className={`p-2 rounded-lg border transition-colors ${
        offline
          ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/35'
          : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]'
      }`}
    >
      {offline ? (
        <WifiOff className="w-3.5 h-3.5" />
      ) : (
        <Wifi className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
      )}
    </button>
  );
};

export const LiveActivitiesButton: React.FC<{ onClick: () => void }> = ({ onClick }) => {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink)] whitespace-nowrap"
    >
      <ListChecks className="w-3.5 h-3.5 text-[var(--brand-text)]" />
      <span>{t('liveClass.focus.activitiesBtn')}</span>
    </button>
  );
};

export const LiveTimePill: React.FC<{ label: string; closingSoon?: boolean }> = ({ label, closingSoon = false }) => (
  <span
    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono-tabular font-semibold border whitespace-nowrap ${
      closingSoon
        ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border-[var(--semantic-danger)]/40'
        : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] border-[var(--border-subtle)]'
    }`}
  >
    <Clock className="w-3.5 h-3.5" />
    {label}
  </span>
);
