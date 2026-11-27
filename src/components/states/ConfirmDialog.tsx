import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { useT } from '../../i18n';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  itemName: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  itemName,
  description,
  confirmLabel,
  cancelLabel,
  destructive = true,
  busy = false,
  onCancel,
  onConfirm,
}) => {
  const t = useT();
  if (!open) return null;

  const resolvedConfirmLabel = confirmLabel ?? t('common.continue');
  const resolvedCancelLabel = cancelLabel ?? t('common.cancel');

  return (
    <div
      className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex items-center justify-center p-4 bg-[var(--scrim-strong)]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="bento-card w-full max-w-md p-5 space-y-4 bg-[var(--bg-surface)]">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              destructive
                ? 'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)]'
                : 'bg-[var(--semantic-warning-tint)] border-[var(--semantic-warning)]/35 text-[var(--semantic-warning)]'
            }`}
          >
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2
              id="confirm-dialog-title"
              className="text-sm sm:text-base font-semibold text-[var(--text-ink)]"
            >
              {title}
            </h2>
            <p className="mt-1 text-xs font-semibold text-[var(--text-ink)] bg-[var(--bg-surface-2)] px-2.5 py-1 rounded-lg inline-block max-w-full truncate">
              {itemName}
            </p>
            <p className="mt-2 text-xs sm:text-sm text-[var(--text-ink-2)] leading-relaxed">
              {description}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
          >
            {resolvedCancelLabel}
          </button>
          <button
            type="button"
            onClick={() => void onConfirm()}
            disabled={busy}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold disabled:opacity-60 ${
              destructive ? 'btn-danger-outline' : 'btn-brand'
            }`}
          >
            {busy ? t('common.processing') : resolvedConfirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
