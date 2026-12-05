import React from 'react';
import type { ActivityElement } from '../../../types/lms';
import { useI18n } from '../../../i18n';

interface LikertPollElementProps {
  element: ActivityElement;
  value: unknown;
  onChange?: (val: number | number[]) => void;
  readOnly?: boolean;
}

export const LikertPollElement: React.FC<LikertPollElementProps> = ({
  element,
  value,
  onChange,
  readOnly = false,
}) => {
  const { t } = useI18n();
  const min = typeof element.scaleMin === 'number' && Number.isFinite(element.scaleMin) ? Math.round(element.scaleMin) : 1;
  const rawMax = typeof element.scaleMax === 'number' && Number.isFinite(element.scaleMax) ? Math.round(element.scaleMax) : 5;
  const max = Math.max(min + 1, Math.min(min + 9, rawMax));
  const steps = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const statements = (element.scaleStatements ?? []).filter((s) => s.trim().length > 0);
  const isMatrix = statements.length > 1;

  const minLabel = element.scaleMinLabel?.trim() || t('activity.likert.defaultMinLabel');
  const maxLabel = element.scaleMaxLabel?.trim() || t('activity.likert.defaultMaxLabel');

  const renderScaleButtons = (
    selectedVal: number | null,
    onSelect: (num: number) => void,
    rowLabel: string
  ) => {
    const denseScale = steps.length > 6;
    return (
    <div className="space-y-1.5">
      <div
        role="radiogroup"
        aria-label={rowLabel}
        className={
          denseScale
            ? 'grid grid-cols-5 @[480px]:[grid-template-columns:var(--likert-cols)] gap-1.5'
            : 'grid gap-1.5'
        }
        style={
          denseScale
            ? ({ '--likert-cols': `repeat(${steps.length}, minmax(0, 1fr))` } as React.CSSProperties)
            : { gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }
        }
      >
        {steps.map((num) => {
          const active = selectedVal === num;
          return (
            <button
              key={num}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={readOnly}
              onClick={() => onSelect(num)}
              className={`min-h-[44px] rounded-xl border font-mono-tabular text-sm font-semibold transition-colors disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                active
                  ? 'border-[var(--brand-action)] bg-[var(--brand-action)] text-white shadow-sm'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:border-[var(--brand-action)]/60 hover:bg-[var(--brand-tint)]/35'
              }`}
            >
              {num}
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-ink-3)]">
        <span className="truncate">{minLabel}</span>
        <span className="truncate text-right">{maxLabel}</span>
      </div>
    </div>
    );
  };

  if (isMatrix) {
    const arr: (number | null)[] = statements.map((_, idx) => {
      if (Array.isArray(value) && typeof value[idx] === 'number' && Number.isFinite(value[idx])) {
        return value[idx] as number;
      }
      return null;
    });

    const handleRowPick = (rowIdx: number, num: number) => {
      if (readOnly) return;
      const next = statements.map((_, idx) => {
        if (idx === rowIdx) return num;
        return arr[idx] ?? 0;
      });
      // Preserve sparse picks cleanly using existing values when present
      const cleanNext = statements.map((_, idx) =>
        idx === rowIdx ? num : typeof arr[idx] === 'number' ? (arr[idx] as number) : (undefined as unknown as number)
      );
      // Use array of numbers when all answered, else keep partial array
      onChange?.(cleanNext.every((v) => typeof v === 'number') ? next : cleanNext);
    };

    return (
      <div className="space-y-4 min-w-0">
        {statements.map((stmt, rowIdx) => (
          <div
            key={rowIdx}
            className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5"
          >
            <p className="text-sm font-medium text-[var(--text-ink)] break-words">
              {rowIdx + 1}. {stmt}
            </p>
            {renderScaleButtons(arr[rowIdx], (num) => handleRowPick(rowIdx, num), stmt)}
          </div>
        ))}
      </div>
    );
  }

  const singleVal =
    typeof value === 'number' && Number.isFinite(value)
      ? value
      : Array.isArray(value) && typeof value[0] === 'number'
      ? (value[0] as number)
      : null;

  return (
    <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5 min-w-0">
      {statements[0] && (
        <p className="text-sm font-medium text-[var(--text-ink)] break-words">{statements[0]}</p>
      )}
      {renderScaleButtons(
        singleVal,
        (num) => {
          if (!readOnly) onChange?.(num);
        },
        statements[0] || element.title
      )}
    </div>
  );
};
