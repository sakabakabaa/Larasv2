import React from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';

export interface OfflineBannerProps {
  visible?: boolean;
  queuedCount?: number;
  retrying?: boolean;
  onRetrySync?: () => void;
  message?: string;
  className?: string;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({
  visible = true,
  queuedCount = 0,
  retrying = false,
  onRetrySync,
  message,
  className = '',
}) => {
  if (!visible) return null;

  const summary =
    message ??
    (queuedCount > 0
      ? `Anda sedang offline. ${queuedCount} perubahan tersimpan di perangkat dan menunggu dikirim.`
      : 'Anda sedang offline. Pekerjaan yang sudah diketik tetap tersimpan di perangkat ini.');

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-2xl border border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning-tint)] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 ${className}`}
    >
      <div className="flex items-start sm:items-center gap-2.5 min-w-0">
        <div className="w-8 h-8 rounded-xl bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/30 text-[var(--semantic-warning)] flex items-center justify-center shrink-0">
          <WifiOff className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-semibold text-[var(--text-ink)]">
            Koneksi terputus
            {queuedCount > 0 && (
              <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-surface)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30 tabular-nums">
                {queuedCount} menunggu
              </span>
            )}
          </p>
          <p className="text-xs text-[var(--text-ink-2)] leading-snug mt-0.5">
            {summary}
          </p>
        </div>
      </div>

      {onRetrySync && (
        <button
          type="button"
          onClick={onRetrySync}
          disabled={retrying}
          className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[var(--bg-surface)] text-[var(--text-ink)] border border-[var(--border-strong)] hover:bg-[var(--bg-surface-2)] inline-flex items-center gap-1.5 self-start sm:self-center shrink-0 disabled:opacity-60"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {retrying ? 'Mengirim ulang...' : 'Coba kirim sekarang'}
        </button>
      )}
    </div>
  );
};
