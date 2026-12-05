import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  RotateCcw,
  Shuffle,
} from 'lucide-react';
import type { ActivityElement } from '../../../types/lms';
import { useI18n } from '../../../i18n';

interface FlashcardsElementProps {
  element: ActivityElement;
}

export const FlashcardsElement: React.FC<FlashcardsElementProps> = ({ element }) => {
  const { t } = useI18n();
  const baseCards = useMemo(
    () => (element.flashcards ?? []).filter((c) => c.front.trim() || c.back.trim()),
    [element.flashcards]
  );

  const [order, setOrder] = useState<number[]>(() => baseCards.map((_, i) => i));
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [masteredIds, setMasteredIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setOrder(baseCards.map((_, i) => i));
    setIndex(0);
    setFlipped(false);
    setShowHint(false);
    setMasteredIds(new Set());
  }, [element.id, baseCards.length]);

  if (baseCards.length === 0) {
    return (
      <div className="p-4 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs text-[var(--text-ink-3)] text-center">
        {t('activity.flashcards.empty')}
      </div>
    );
  }

  const safeIdx = Math.min(index, Math.max(0, order.length - 1));
  const currentCard = baseCards[order[safeIdx] ?? 0] ?? baseCards[0];
  const isMastered = masteredIds.has(currentCard.id);
  const masteredCount = baseCards.filter((c) => masteredIds.has(c.id)).length;
  const progressPct = Math.round((masteredCount / baseCards.length) * 100);

  const goTo = (nextIdx: number) => {
    const clamped = (nextIdx + order.length) % order.length;
    setIndex(clamped);
    setFlipped(false);
    setShowHint(false);
  };

  const handleShuffle = () => {
    const next = [...order];
    for (let i = next.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [next[i], next[j]] = [next[j], next[i]];
    }
    setOrder(next);
    setIndex(0);
    setFlipped(false);
    setShowHint(false);
  };

  const handleReset = () => {
    setOrder(baseCards.map((_, i) => i));
    setIndex(0);
    setFlipped(false);
    setShowHint(false);
    setMasteredIds(new Set());
  };

  const toggleMastered = (markMastered: boolean) => {
    setMasteredIds((prev) => {
      const next = new Set(prev);
      if (markMastered) next.add(currentCard.id);
      else next.delete(currentCard.id);
      return next;
    });
    if (safeIdx < order.length - 1) {
      goTo(safeIdx + 1);
    } else {
      setFlipped(false);
    }
  };

  const handleCardKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      setFlipped((f) => !f);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      goTo(safeIdx + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goTo(safeIdx - 1);
    }
  };

  return (
    <div className="space-y-3 min-w-0">
      {/* Progress & toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-ink-3)]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-mono-tabular font-medium text-[var(--text-ink-2)]">
            {t('activity.flashcards.cardCounter', { current: safeIdx + 1, total: baseCards.length })}
          </span>
          <span className="font-mono-tabular">
            {t('activity.flashcards.masteredCounter', { mastered: masteredCount, total: baseCards.length })}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleShuffle}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-3)] text-xs font-medium text-[var(--text-ink-2)] transition-colors"
          >
            <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('activity.flashcards.shuffle')}</span>
          </button>
          {masteredCount > 0 && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-3)] text-xs font-medium text-[var(--text-ink-2)] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('activity.flashcards.reset')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Mastery progress bar */}
      <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
        <div
          className="h-full rounded-full bg-[var(--brand-action)] transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Interactive flip card */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => setFlipped((f) => !f)}
        onKeyDown={handleCardKeyDown}
        aria-pressed={flipped}
        aria-label={t(flipped ? 'activity.flashcards.showFront' : 'activity.flashcards.flipCard')}
        className={`relative min-h-[176px] p-5 sm:p-6 rounded-xl border transition-colors cursor-pointer select-none flex flex-col justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
          flipped
            ? 'bg-[var(--brand-tint)]/35 border-[var(--brand-action)]/45'
            : 'bg-[var(--bg-canvas)] border-[var(--border-strong)] hover:border-[var(--brand-action)]/50'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
          <span>{t(flipped ? 'activity.flashcards.backLabel' : 'activity.flashcards.frontLabel')}</span>
          {isMastered && (
            <span className="inline-flex items-center gap-1 text-[var(--status-success-fg)] normal-case font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              {t('activity.flashcards.mastered')}
            </span>
          )}
        </div>

        <div className="py-2 text-center space-y-2">
          <p className="text-base sm:text-lg font-medium text-[var(--text-ink)] leading-relaxed whitespace-pre-line break-words">
            {flipped ? currentCard.back : currentCard.front}
          </p>
          {!flipped && currentCard.hint?.trim() && (
            <div onClick={(e) => e.stopPropagation()}>
              {showHint ? (
                <p className="text-xs text-[var(--text-ink-2)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg px-3 py-1.5 inline-block max-w-full break-words">
                  {currentCard.hint}
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowHint(true)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-text)] hover:underline"
                >
                  <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('activity.flashcards.showHint')}
                </button>
              )}
            </div>
          )}
        </div>

        <p className="text-[11px] text-center text-[var(--text-ink-3)]">
          {t('activity.flashcards.tapToFlip')}
        </p>
      </div>

      {/* Navigation & self-rating controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => goTo(safeIdx - 1)}
            disabled={baseCards.length <= 1}
            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-canvas)] text-[var(--text-ink-2)] disabled:opacity-40"
            aria-label={t('activity.flashcards.prev')}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => goTo(safeIdx + 1)}
            disabled={baseCards.length <= 1}
            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-canvas)] text-[var(--text-ink-2)] disabled:opacity-40"
            aria-label={t('activity.flashcards.next')}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => toggleMastered(false)}
            className={`px-3 py-2 min-h-[40px] rounded-lg border text-xs font-medium transition-colors ${
              !isMastered
                ? 'border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
            }`}
          >
            {t('activity.flashcards.reviewAgain')}
          </button>
          <button
            type="button"
            onClick={() => toggleMastered(true)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-lg border text-xs font-medium transition-colors ${
              isMastered
                ? 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-fg)]'
                : 'border-[var(--brand-action)] bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            {t('activity.flashcards.markMastered')}
          </button>
        </div>
      </div>
    </div>
  );
};
