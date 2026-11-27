import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, GitMerge, X } from 'lucide-react';
import { useT } from '../../i18n';
import {
  ConflictChoice,
  ConflictField,
  partitionConflictFields,
  resolveMergedConflictValues,
} from './stateHelpers';

export interface ConflictDialogProps {
  open: boolean;
  title?: string;
  description?: string;
  fields: ConflictField[];
  onCancel: () => void;
  onMergeAndSave: (resolved: Record<string, string>) => void | Promise<void>;
  saving?: boolean;
}

export const ConflictDialog: React.FC<ConflictDialogProps> = ({
  open,
  title,
  description,
  fields,
  onCancel,
  onMergeAndSave,
  saving = false,
}) => {
  const t = useT();
  const resolvedTitle = title ?? t('states.conflict.title');
  const resolvedDescription = description ?? t('states.conflict.description');

  const { conflicting, autoMergeable } = useMemo(
    () => partitionConflictFields(fields),
    [fields]
  );

  const [choices, setChoices] = useState<Record<string, ConflictChoice>>({});

  useEffect(() => {
    if (!open) return;
    const initial: Record<string, ConflictChoice> = {};
    for (const f of conflicting) {
      initial[f.id] = 'yours';
    }
    setChoices(initial);
  }, [open, conflicting]);

  if (!open) return null;

  const handleAutoMergeAll = (prefer: ConflictChoice) => {
    const next: Record<string, ConflictChoice> = {};
    for (const f of conflicting) {
      next[f.id] = prefer;
    }
    setChoices(next);
  };

  const handleSubmit = () => {
    const merged = resolveMergedConflictValues(fields, choices);
    void onMergeAndSave(merged);
  };

  return (
    <div
      className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex items-center justify-center p-4 bg-[var(--scrim-strong)]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-dialog-title"
    >
      <div className="bento-card w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden bg-[var(--bg-surface)]">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/35 text-[var(--semantic-warning)] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="conflict-dialog-title"
                className="text-base font-semibold text-[var(--text-ink)]"
              >
                {resolvedTitle}
              </h2>
              <p className="text-xs text-[var(--text-ink-2)] mt-0.5 leading-relaxed">
                {resolvedDescription}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('states.conflict.closeAria')}
            className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {autoMergeable.length > 0 && (
            <div className="rounded-xl border border-[var(--semantic-success)]/30 bg-[var(--semantic-success-tint)] px-3.5 py-2.5 flex items-center gap-2 text-xs text-[var(--text-ink)]">
              <GitMerge
                className="w-4 h-4 text-[var(--semantic-success)] shrink-0"
                aria-hidden="true"
              />
              <span>
                {t('states.conflict.autoMergeable', { count: autoMergeable.length })}
              </span>
            </div>
          )}

          {conflicting.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[var(--text-ink-2)] font-medium">
                {t('states.conflict.quickChoiceLabel')}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAutoMergeAll('yours')}
                  className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] font-medium"
                >
                  {t('states.conflict.pickAllYours')}
                </button>
                <button
                  type="button"
                  onClick={() => handleAutoMergeAll('theirs')}
                  className="px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] font-medium"
                >
                  {t('states.conflict.pickAllTheirs')}
                </button>
              </div>
            </div>
          )}

          {conflicting.length === 0 ? (
            <p className="text-sm text-[var(--text-ink-2)]">
              {t('states.conflict.noManualConflicts')}
            </p>
          ) : (
            <div className="space-y-3">
              {conflicting.map((field) => {
                const picked = choices[field.id] ?? 'yours';
                return (
                  <div
                    key={field.id}
                    className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 p-3.5 space-y-2.5"
                  >
                    <p className="text-xs font-semibold text-[var(--text-ink)]">
                      {field.label}
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setChoices((prev) => ({ ...prev, [field.id]: 'yours' }))
                        }
                        aria-pressed={picked === 'yours'}
                        className={`text-left rounded-xl border p-3 transition-colors ${
                          picked === 'yours'
                            ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[11px] font-semibold text-[var(--brand-text)]">
                            {t('states.conflict.yourVersion')}
                          </span>
                          {picked === 'yours' && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)]">
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              {t('common.selected')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--text-ink)] whitespace-pre-wrap break-words">
                          {field.yours || t('common.emptyValue')}
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setChoices((prev) => ({ ...prev, [field.id]: 'theirs' }))
                        }
                        aria-pressed={picked === 'theirs'}
                        className={`text-left rounded-xl border p-3 transition-colors ${
                          picked === 'theirs'
                            ? 'border-[var(--semantic-info)] bg-[var(--semantic-info-tint)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[11px] font-semibold text-[var(--semantic-info)]">
                            {t('states.conflict.serverVersion')}
                          </span>
                          {picked === 'theirs' && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--semantic-info)]">
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              {t('common.selected')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[var(--text-ink)] whitespace-pre-wrap break-words">
                          {field.theirs || t('common.emptyValue')}
                        </p>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-end gap-2.5 bg-[var(--bg-surface)]">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={saving}
            className="btn-brand px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60"
          >
            <GitMerge className="w-4 h-4" aria-hidden="true" />
            {saving ? t('common.saving') : t('states.conflict.mergeAndSave')}
          </button>
        </div>
      </div>
    </div>
  );
};
