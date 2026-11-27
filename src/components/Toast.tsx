import React from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useT } from '../i18n';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useLMS();
  const t = useT();
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-24 lg:bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2.5rem)] max-h-[calc(100vh-var(--impersonation-bar-h)-1.5rem)] pointer-events-none">
      {toasts.map((toast) => {
        const isError = toast.tone === 'error';
        const isInfo = toast.tone === 'info';
        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-center justify-between gap-3 px-4 py-3 rounded-xl border shadow-lg text-xs font-medium ${
              isError
                ? 'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)]'
                : isInfo
                ? 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-ink)]'
                : 'bg-[var(--bg-surface)] border-[var(--semantic-success)]/35 text-[var(--text-ink)]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isError ? (
                <AlertCircle className="w-4 h-4 text-[var(--semantic-danger)] shrink-0" />
              ) : isInfo ? (
                <Info className="w-4 h-4 text-[var(--semantic-info)] shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />
              )}
              <span className="break-words">{toast.message}</span>
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="opacity-70 hover:opacity-100 shrink-0"
              aria-label={t('toast.dismiss')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
