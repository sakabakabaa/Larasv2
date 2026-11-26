import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  ApiError,
  RevertCredentialConsumeResponse,
  RevertCredentialPreviewResponse,
  api,
  generateRequestId,
  toApiError,
  unwrapResult,
} from '../data/api';
import {
  formatRevertChangeKindLabel,
  mapImpersonationErrorMessage,
  validateRevertTokenFormatClient,
} from '../shared/impersonation';
import { LarasLogo } from './LarasLogo';
import { LoginWorldMapBackground } from './LoginWorldMapBackground';
import { ThemeToggle } from './ThemeToggle';

interface RevertCredentialPageProps {
  token: string;
  onDone: () => void;
}

export const RevertCredentialPage: React.FC<RevertCredentialPageProps> = ({ token, onDone }) => {
  const [loading, setLoading] = useState(true);
  const [preview, setPreview] = useState<RevertCredentialPreviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [outcome, setOutcome] = useState<RevertCredentialConsumeResponse | null>(null);

  const loadPreview = useCallback(async () => {
    setLoading(true);
    setError(null);
    setErrorCode(null);
    if (!validateRevertTokenFormatClient(token)) {
      setError(mapImpersonationErrorMessage('INVALID_REVERT_TOKEN'));
      setErrorCode('INVALID_REVERT_TOKEN');
      setLoading(false);
      return;
    }
    try {
      const data = unwrapResult(
        await api.auth.revertCredentialPreview(token, generateRequestId())
      );
      setPreview(data);
    } catch (err) {
      const apiErr: ApiError = toApiError(err);
      setErrorCode(apiErr.code);
      setError(mapImpersonationErrorMessage(apiErr));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const handleConfirmRevert = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = unwrapResult(
        await api.auth.revertCredentialConsume(token, generateRequestId())
      );
      setOutcome(res);
    } catch (err) {
      const apiErr: ApiError = toApiError(err);
      setErrorCode(apiErr.code);
      setError(mapImpersonationErrorMessage(apiErr));
    } finally {
      setSubmitting(false);
    }
  };

  const formatDateTime = (iso: string) => {
    const parsed = Date.parse(iso);
    if (Number.isNaN(parsed)) return iso;
    return new Date(parsed).toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="relative min-h-screen ios-login-canvas text-[var(--text-ink)] flex flex-col justify-between overflow-hidden selection:bg-[var(--brand-tint)] selection:text-[var(--brand-text)]">
      <LoginWorldMapBackground />

      <header
        data-map-keep
        className="relative z-10 w-full max-w-5xl mx-auto px-5 sm:px-8 pt-5 pb-2 flex items-center justify-between gap-4"
      >
        <LarasLogo variant="full" size="sm" showTagline={false} />
        <div className="flex items-center gap-2 shrink-0">
          <ThemeToggle variant="icon" className="rounded-full min-w-[40px] min-h-[40px]" />
        </div>
      </header>

      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-5 py-8 sm:py-12">
        <div data-map-keep className="w-full max-w-[460px] space-y-4">
          <section
            aria-labelledby="revert-sheet-title"
            className="ios-sheet rounded-[28px] p-7 sm:p-9 space-y-6"
          >
            <div className="flex flex-col items-center text-center space-y-3">
              <div className="w-14 h-14 rounded-[18px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--tile-shadow)] flex items-center justify-center">
                {outcome ? (
                  <ShieldCheck className="w-7 h-7 text-[var(--semantic-success)]" aria-hidden="true" />
                ) : error ? (
                  <ShieldAlert className="w-7 h-7 text-[var(--semantic-danger)]" aria-hidden="true" />
                ) : (
                  <RotateCcw className="w-7 h-7 text-[var(--brand-text)]" aria-hidden="true" />
                )}
              </div>
              <div className="space-y-1.5">
                <h1
                  id="revert-sheet-title"
                  className="text-[22px] leading-tight font-bold tracking-[-0.02em] text-[var(--text-ink)]"
                >
                  {outcome
                    ? 'Perubahan Akun Dipulihkan'
                    : 'Pulihkan Perubahan Kredensial'}
                </h1>
                <p className="text-[13px] text-[var(--text-ink-2)] leading-relaxed max-w-[36ch] mx-auto">
                  {outcome
                    ? 'Akun Anda telah dikembalikan ke kondisi sebelum perubahan administrator.'
                    : 'Gunakan halaman ini jika Anda tidak mengenali atau tidak menyetujui perubahan kredensial yang dilakukan administrator.'}
                </p>
              </div>
            </div>

            {loading ? (
              <div className="py-6 flex flex-col items-center justify-center gap-2.5 text-xs text-[var(--text-ink-2)]">
                <Loader2 className="w-5 h-5 animate-spin text-[var(--brand-text)]" aria-hidden="true" />
                <span>Memeriksa tautan pemulihan…</span>
              </div>
            ) : outcome ? (
              <div className="space-y-4">
                <div
                  role="status"
                  className="p-4 rounded-2xl bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 space-y-2 text-xs text-[var(--text-ink)]"
                >
                  <p className="font-semibold text-[var(--semantic-success)] flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Pemulihan berhasil dijalankan</span>
                  </p>
                  <ul className="space-y-1 text-[var(--text-ink-2)] leading-relaxed list-disc pl-4">
                    <li>
                      Jenis perubahan: <strong>{formatRevertChangeKindLabel(outcome.changeKind)}</strong>
                    </li>
                    <li>
                      Email pemulihan akun: <span className="font-mono">{outcome.maskedEmail}</span>
                    </li>
                    <li>
                      Seluruh sesi aktif ({outcome.sessionsRevoked} sesi) dan sesi penyamaran yang berjalan telah dicabut demi keamanan.
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={onDone}
                  className="w-full min-h-[46px] py-2.5 px-5 btn-brand text-sm font-semibold rounded-full inline-flex items-center justify-center gap-2 transition-all"
                >
                  <span>Masuk ke LARAS</span>
                </button>
              </div>
            ) : error ? (
              <div className="space-y-4">
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 rounded-2xl text-[13px] text-[var(--semantic-danger)] leading-snug"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="font-semibold">{error}</p>
                    {errorCode && (
                      <p className="text-[11px] font-mono opacity-80">Kode: {errorCode}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={onDone}
                    className="flex-1 min-h-[44px] py-2.5 px-4 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] inline-flex items-center justify-center gap-1.5"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Kembali ke LARAS</span>
                  </button>
                  {errorCode !== 'INVALID_REVERT_TOKEN' &&
                    errorCode !== 'REVERT_TOKEN_USED' &&
                    errorCode !== 'REVERT_TOKEN_EXPIRED' &&
                    errorCode !== 'REVERT_TOKEN_INVALID' && (
                      <button
                        type="button"
                        onClick={() => void loadPreview()}
                        className="flex-1 min-h-[44px] py-2.5 px-4 rounded-full btn-brand text-xs font-semibold"
                      >
                        Coba Lagi
                      </button>
                    )}
                </div>
              </div>
            ) : preview ? (
              <div className="space-y-5">
                <div className="p-4 rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-ink-3)]">Perubahan</span>
                    <span className="font-semibold text-[var(--text-ink)]">
                      {formatRevertChangeKindLabel(preview.changeKind)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-ink-3)]">Akun terkait</span>
                    <span className="font-mono text-[var(--text-ink)]">{preview.maskedEmail}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-ink-3)]">Waktu perubahan</span>
                    <span className="text-[var(--text-ink-2)]">
                      {formatDateTime(preview.createdAt)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[var(--text-ink-3)]">Batas pemulihan</span>
                    <span className="text-[var(--text-ink-2)]">
                      {formatDateTime(preview.expiresAt)}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-[var(--text-ink-2)] leading-relaxed bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/25 rounded-xl p-3">
                  Mengonfirmasi pemulihan akan mengembalikan kredensial sebelumnya, mengeluarkan semua sesi aktif pada akun ini, dan menghentikan akses penyamaran yang sedang berjalan.
                </p>

                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleConfirmRevert()}
                    className="w-full min-h-[46px] py-2.5 px-5 bg-[var(--semantic-danger-solid)] hover:bg-[var(--semantic-danger-solid-hover)] text-[var(--on-danger-solid)] disabled:opacity-50 text-sm font-semibold rounded-full inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                    <span>
                      {submitting ? 'Memulihkan…' : 'Pulihkan Perubahan Sekarang'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={onDone}
                    className="w-full py-2 text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                  >
                    Batalkan dan kembali
                  </button>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      </main>

      <footer
        data-map-keep
        className="relative z-10 w-full max-w-5xl mx-auto px-5 sm:px-8 pb-5 pt-2 text-center text-[11px] text-[var(--text-ink-3)]"
      >
        LARAS · Pemulihan Keamanan Akun
      </footer>
    </div>
  );
};
