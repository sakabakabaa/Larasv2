import React from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';

export interface SessionExpiredBannerProps {
  visible?: boolean;
  hasDraft?: boolean;
  draftNote?: string;
  onSignInAgain: () => void;
  reauthenticating?: boolean;
  className?: string;
}

export const SessionExpiredBanner: React.FC<SessionExpiredBannerProps> = ({
  visible = true,
  hasDraft = true,
  draftNote,
  onSignInAgain,
  reauthenticating = false,
  className = '',
}) => {
  if (!visible) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`rounded-2xl border border-[var(--semantic-danger)]/40 bg-[var(--semantic-danger-tint)] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${className}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-9 h-9 rounded-xl bg-[var(--bg-surface)] border border-[var(--semantic-danger)]/30 text-[var(--semantic-danger)] flex items-center justify-center shrink-0">
          <KeyRound className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-semibold text-[var(--text-ink)]">
            Sesi masuk Anda sudah berakhir
          </p>
          <p className="text-xs text-[var(--text-ink-2)] mt-0.5 leading-relaxed">
            {draftNote ??
              (hasDraft
                ? 'Draf dan jawaban yang sudah Anda ketik tetap tersimpan aman di perangkat ini. Masuk kembali untuk memulihkan dan mengirim perubahan.'
                : 'Masuk kembali untuk melanjutkan aktivitas Anda tanpa kehilangan halaman ini.')}
          </p>
          {hasDraft && (
            <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--semantic-success)]">
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Draf tersimpan lokal
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onSignInAgain}
        disabled={reauthenticating}
        className="btn-brand px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold self-start sm:self-center shrink-0 disabled:opacity-60"
      >
        {reauthenticating ? 'Membuka halaman masuk...' : 'Masuk kembali'}
      </button>
    </div>
  );
};
