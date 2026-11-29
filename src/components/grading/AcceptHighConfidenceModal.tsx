import React from 'react';
import { CheckCheck, Loader2, ShieldCheck, X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { AnimatedModal } from '../motion';

interface AcceptHighConfidenceModalProps {
  open: boolean;
  qualifyingCount: number;
  excludedCount: number;
  /** Text for the class this action covers. Shown only when set. */
  scopeLabel?: string | null;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export const AcceptHighConfidenceModal: React.FC<AcceptHighConfidenceModalProps> = ({
  open,
  qualifyingCount,
  excludedCount,
  scopeLabel = null,
  busy = false,
  onConfirm,
  onClose,
}) => {
  const { t } = useI18n();

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={busy ? undefined : onClose}
      panelClassName="w-full max-w-md mx-3 sm:mx-4 rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-lg)] overflow-hidden"
    >
      <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 min-w-0">
          <CheckCheck className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />
          <h2 className="text-[15px] font-semibold text-[var(--text-ink)]">
            {t('batchPreGrade.acceptHighConfTitle')}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label={t('common.close')}
          className="p-2 -mr-1.5 rounded-[var(--radius-sm)] text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors disabled:opacity-50"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-5 py-4 space-y-3">
        <p className="text-[13px] text-[var(--text-ink-2)] leading-relaxed">
          {t('batchPreGrade.acceptHighConfBody', {
            qualifying: qualifyingCount,
            excluded: excludedCount,
          })}
        </p>

        {scopeLabel && (
          <p className="text-[13px] font-medium text-[var(--text-ink)]">
            {t('batchPreGrade.scopeLine', { label: scopeLabel })}
          </p>
        )}

        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 px-3.5 py-2.5 text-[12px] text-[var(--text-ink-2)] flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-[var(--semantic-success)] shrink-0 mt-0.5" />
          <span>{t('batchPreGrade.suggestionUnreleasedNote')}</span>
        </div>
      </div>

      <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="min-h-[44px] sm:min-h-[36px] px-4 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[13px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors disabled:opacity-50"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy || qualifyingCount <= 0}
          className="min-h-[44px] sm:min-h-[36px] px-4 rounded-[var(--radius-sm)] bg-[var(--brand-action)] text-white text-[13px] font-medium hover:opacity-95 transition-opacity disabled:opacity-45 flex items-center justify-center gap-2"
        >
          {busy ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <CheckCheck className="w-3.5 h-3.5" />
          )}
          <span>
            {t('batchPreGrade.acceptHighConfConfirm', { count: qualifyingCount })}
          </span>
        </button>
      </div>
    </AnimatedModal>
  );
};
