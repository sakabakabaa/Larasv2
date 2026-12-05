import React from 'react';
import { Check, CheckSquare, Square, X } from 'lucide-react';
import type { ActivityElement } from '../../../types/lms';
import { splitBilingualOption } from '../../../shared/liveClassHelpers';
import { useI18n } from '../../../i18n';

interface MultiSelectElementProps {
  element: ActivityElement;
  value: unknown;
  onChange?: (val: number[]) => void;
  readOnly?: boolean;
  showCorrectness?: boolean;
  isPreview?: boolean;
}

export const MultiSelectElement: React.FC<MultiSelectElementProps> = ({
  element,
  value,
  onChange,
  readOnly = false,
  showCorrectness = false,
  isPreview = false,
}) => {
  const { t } = useI18n();
  const options = element.options ?? [];
  const selectedIndices: number[] = Array.isArray(value)
    ? value.filter((idx): idx is number => typeof idx === 'number' && Number.isInteger(idx))
    : [];
  const selectedSet = new Set(selectedIndices);
  const correctSet = new Set(element.correctOptionIndices ?? []);

  const toggleIndex = (idx: number) => {
    if (readOnly) return;
    const next = new Set(selectedSet);
    if (next.has(idx)) next.delete(idx);
    else next.add(idx);
    onChange?.(Array.from(next).sort((a, b) => a - b));
  };

  return (
    <div className="space-y-2 min-w-0">
      <p className="text-xs text-[var(--text-ink-3)]">
        {t('activity.multiSelect.hint')}
        {element.partialCredit !== false && element.points > 0
          ? ` · ${t('activity.multiSelect.partialCreditNote')}`
          : ''}
      </p>
      <div className="space-y-2">
        {options.map((opt, idx) => {
          const isSelected = selectedSet.has(idx);
          const isCorrectOption = correctSet.has(idx);
          const parts = splitBilingualOption(opt);

          let rowStyle =
            'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-canvas)]';
          let feedbackLabel: string | null = null;
          let feedbackTone: 'success' | 'danger' | 'missed' | null = null;

          if (showCorrectness) {
            if (isSelected && isCorrectOption) {
              rowStyle = 'border-[var(--status-success-border)] bg-[var(--status-success-bg)]';
              feedbackLabel = t('activity.multiSelect.correctPick');
              feedbackTone = 'success';
            } else if (isSelected && !isCorrectOption) {
              rowStyle = 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]';
              feedbackLabel = t('activity.multiSelect.wrongPick');
              feedbackTone = 'danger';
            } else if (!isSelected && isCorrectOption) {
              rowStyle = 'border-[var(--status-success-border)]/70 border-dashed bg-[var(--status-success-bg)]/40';
              feedbackLabel = t('activity.multiSelect.missedPick');
              feedbackTone = 'missed';
            }
          } else if (isSelected) {
            rowStyle = 'border-[var(--brand-action)] bg-[var(--brand-tint)]/55';
          }

          return (
            <button
              key={idx}
              type="button"
              role="checkbox"
              aria-checked={isSelected}
              disabled={readOnly}
              onClick={() => toggleIndex(idx)}
              className={`w-full flex items-start gap-3 p-3 min-h-[44px] rounded-xl border text-left transition-colors disabled:cursor-default ${rowStyle}`}
            >
              <span
                className={`mt-0.5 shrink-0 ${
                  isSelected ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'
                }`}
                aria-hidden="true"
              >
                {isSelected ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4" />}
              </span>
              <span className="font-mono-tabular text-xs font-semibold text-[var(--text-ink-3)] mt-0.5 shrink-0">
                {String.fromCharCode(65 + idx)}.
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm text-[var(--text-ink)] break-words">
                  {parts.german}
                </span>
                {parts.indonesian && (
                  <span className="block text-xs text-[var(--text-ink-3)] mt-0.5 break-words">
                    {parts.indonesian}
                  </span>
                )}
              </span>
              {feedbackLabel && (
                <span
                  className={`inline-flex items-center gap-1 text-xs font-medium shrink-0 ${
                    feedbackTone === 'danger'
                      ? 'text-[var(--status-danger-fg)]'
                      : 'text-[var(--status-success-fg)]'
                  }`}
                >
                  {feedbackTone === 'danger' ? (
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{feedbackLabel}</span>
                </span>
              )}
              {isPreview && !showCorrectness && isCorrectOption && (
                <span className="text-[11px] font-medium text-[var(--status-success-fg)] shrink-0">
                  {t('activity.keyBadge')}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};
