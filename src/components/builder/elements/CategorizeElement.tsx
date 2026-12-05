import React, { useMemo, useState } from 'react';
import { Check, Layers, X } from 'lucide-react';
import type { ActivityElement } from '../../../types/lms';
import { useI18n } from '../../../i18n';

interface CategorizeElementProps {
  element: ActivityElement;
  value: unknown;
  onChange?: (val: Record<string, string>) => void;
  readOnly?: boolean;
  showCorrectness?: boolean;
  isPreview?: boolean;
}

export const CategorizeElement: React.FC<CategorizeElementProps> = ({
  element,
  value,
  onChange,
  readOnly = false,
  showCorrectness = false,
  isPreview = false,
}) => {
  const { t } = useI18n();
  const categories = element.categories ?? [];
  const items = element.categorizeItems ?? [];
  const assignments: Record<string, string> = useMemo(() => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value as Record<string, string>;
  }, [value]);

  const [activeItemId, setActiveItemId] = useState<string | null>(null);

  if (categories.length === 0 || items.length === 0) {
    return (
      <div className="p-4 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs text-[var(--text-ink-3)] text-center">
        {t('activity.categorize.empty')}
      </div>
    );
  }

  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const unassignedItems = items.filter((it) => !assignments[it.id] || !categoryById.has(assignments[it.id]));

  const assignItem = (itemId: string, categoryId: string) => {
    if (readOnly) return;
    const next = { ...assignments };
    if (!categoryId) {
      delete next[itemId];
    } else {
      next[itemId] = categoryId;
    }
    onChange?.(next);
    if (activeItemId === itemId) setActiveItemId(null);
  };

  return (
    <div className="space-y-4 min-w-0">
      {/* Unassigned items bank */}
      {unassignedItems.length > 0 && (
        <div className="p-3.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-ink-2)]">
              {t('activity.categorize.bankLabel', { count: unassignedItems.length })}
            </span>
            {!readOnly && (
              <span className="text-[11px] text-[var(--text-ink-3)]">
                {t('activity.categorize.tapInstruction')}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {unassignedItems.map((item) => {
              const isSelected = activeItemId === item.id;
              return (
                <div
                  key={item.id}
                  draggable={!readOnly}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', item.id);
                    setActiveItemId(item.id);
                  }}
                  className={`inline-flex flex-wrap sm:flex-nowrap items-center gap-2 max-w-full rounded-lg border px-3 py-2 min-h-[44px] text-sm transition-colors ${
                    isSelected
                      ? 'border-[var(--brand-action)] bg-[var(--brand-tint)] text-[var(--text-ink)] ring-2 ring-[var(--brand-action)]/25'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:border-[var(--brand-action)]/60'
                  }`}
                >
                  <button
                    type="button"
                    disabled={readOnly}
                    onClick={() => setActiveItemId(isSelected ? null : item.id)}
                    className="text-left break-words min-w-0 disabled:cursor-default"
                  >
                    {item.text}
                  </button>
                  {!readOnly && (
                    <select
                      aria-label={t('activity.categorize.chooseCategoryFor', { item: item.text })}
                      value=""
                      onChange={(e) => {
                        if (e.target.value) assignItem(item.id, e.target.value);
                      }}
                      className="text-base sm:text-xs bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded px-2 py-1 min-h-[34px] text-[var(--text-ink-2)] max-w-full sm:max-w-[130px]"
                    >
                      <option value="">{t('activity.categorize.assignShort')}</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Category buckets grid */}
      <div
        className={`grid gap-3 ${
          categories.length === 2
            ? 'grid-cols-1 @[460px]:grid-cols-2'
            : 'grid-cols-1 @[540px]:grid-cols-2 @[780px]:grid-cols-3'
        }`}
      >
        {categories.map((cat) => {
          const placed = items.filter((it) => assignments[it.id] === cat.id);
          const canDropHere = Boolean(activeItemId && !readOnly);

          return (
            <div
              key={cat.id}
              onDragOver={(e) => {
                if (!readOnly) e.preventDefault();
              }}
              onDrop={(e) => {
                if (readOnly) return;
                e.preventDefault();
                const droppedId = e.dataTransfer.getData('text/plain') || activeItemId;
                if (droppedId) assignItem(droppedId, cat.id);
              }}
              className={`rounded-xl border p-3.5 space-y-2.5 min-w-0 transition-colors ${
                canDropHere
                  ? 'border-[var(--brand-action)] bg-[var(--brand-tint)]/25'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
                <div className="flex items-center gap-2 min-w-0">
                  <Layers className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
                  <span className="text-sm font-semibold text-[var(--text-ink)] break-words">
                    {cat.label}
                  </span>
                </div>
                {canDropHere && (
                  <button
                    type="button"
                    onClick={() => activeItemId && assignItem(activeItemId, cat.id)}
                    className="px-2.5 py-1 min-h-[32px] rounded-md bg-[var(--brand-action)] text-white text-xs font-medium shrink-0"
                  >
                    {t('activity.categorize.placeHere')}
                  </button>
                )}
              </div>

              {placed.length === 0 ? (
                <p className="text-xs text-[var(--text-ink-3)] py-2">
                  {t('activity.categorize.emptyBucket')}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {placed.map((item) => {
                    const isCorrect = Boolean(item.categoryId && item.categoryId === cat.id);
                    const expectedCat = item.categoryId ? categoryById.get(item.categoryId)?.label : null;
                    let cardClass = 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]';
                    if (showCorrectness && item.categoryId) {
                      cardClass = isCorrect
                        ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)]'
                        : 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]';
                    }

                    return (
                      <div
                        key={item.id}
                        className={`flex items-start justify-between gap-2 px-3 py-2 rounded-lg border text-sm ${cardClass}`}
                      >
                        <div className="min-w-0 flex-1">
                          <span className="block text-[var(--text-ink)] break-words">{item.text}</span>
                          {showCorrectness && item.categoryId && !isCorrect && expectedCat && (
                            <span className="block text-xs text-[var(--status-danger-fg)] mt-0.5">
                              {t('activity.categorize.shouldBe', { category: expectedCat })}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {showCorrectness && item.categoryId && (
                            isCorrect ? (
                              <Check className="w-4 h-4 text-[var(--status-success-fg)]" aria-hidden="true" />
                            ) : (
                              <X className="w-4 h-4 text-[var(--status-danger-fg)]" aria-hidden="true" />
                            )
                          )}
                          {!readOnly && (
                            <button
                              type="button"
                              onClick={() => assignItem(item.id, '')}
                              aria-label={t('activity.categorize.removeItem', { item: item.text })}
                              className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg hover:bg-[var(--bg-surface-3)] text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {isPreview && !showCorrectness && (
                <div className="pt-1 border-t border-dashed border-[var(--border-subtle)] text-[11px] text-[var(--text-ink-3)]">
                  {t('activity.categorize.previewKeyCount', {
                    count: items.filter((it) => it.categoryId === cat.id).length,
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
