import React from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { ActivityStepDots, type ActivityStepDotItem } from './ActivityStepDots';

interface ActivityStepperProps {
  steps: ActivityStepDotItem[];
  activeIndex: number;
  onSelectStep: (index: number) => void;
  counterLabel: string;
  navAriaLabel: string;
  getDotAriaLabel: (index: number, title: string) => string;
  headerRight?: React.ReactNode;
  /** Optional banners or alerts rendered between the progress strip and the activity card. */
  aboveCard?: React.ReactNode;
  children: React.ReactNode;
  footerLeft?: React.ReactNode;
  prevLabel: string;
  /** Render the previous button as an icon-only button on compact viewports when true. */
  compactPrev?: boolean;
  nextLabel: string;
  lastLabel?: string;
  nextDisabled?: boolean;
  hideNextOnLast?: boolean;
  onPrev: () => void;
  onNext: () => void;
  footerHint?: React.ReactNode;
  cardClassName?: string;
}

/**
 * Shared presentational stepper chrome (progress strip + step dots + card + Back/Next footer)
 * used by LiveClassView and multi-step Lessons in CourseOverviewTab.
 */
export const ActivityStepper: React.FC<ActivityStepperProps> = ({
  steps,
  activeIndex,
  onSelectStep,
  counterLabel,
  navAriaLabel,
  getDotAriaLabel,
  headerRight,
  aboveCard,
  children,
  footerLeft,
  prevLabel,
  compactPrev = false,
  nextLabel,
  lastLabel,
  nextDisabled = false,
  hideNextOnLast = false,
  onPrev,
  onNext,
  footerHint,
  cardClassName = 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-6 space-y-5',
}) => {
  const isFirst = activeIndex <= 0;
  const isLast = activeIndex >= steps.length - 1;
  const showNextButton = !(isLast && hideNextOnLast);

  return (
    <div className="space-y-4">
      {/* Progress Strip: Counter + Right slot + Tappable Step Dots */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs sm:text-sm font-semibold text-[var(--text-ink)] font-mono-tabular">
            {counterLabel}
          </span>
          {headerRight}
        </div>

        <ActivityStepDots
          steps={steps}
          activeIndex={activeIndex}
          onSelect={onSelectStep}
          navAriaLabel={navAriaLabel}
          getDotAriaLabel={getDotAriaLabel}
        />
      </div>

      {aboveCard}

      {/* Active step card + footer */}
      <article className={cardClassName}>
        {children}

        <div className="pt-3 border-t border-[var(--border-subtle)] space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 shrink-0">{footerLeft}</div>

            <div className="flex items-center gap-2 shrink-0">
              {!isFirst && (
                <button
                  type="button"
                  onClick={onPrev}
                  aria-label={prevLabel}
                  className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs sm:text-sm font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap ${
                    compactPrev ? 'px-2.5' : 'px-3.5'
                  }`}
                >
                  <ArrowLeft className="w-4 h-4" />
                  {!compactPrev && <span>{prevLabel}</span>}
                </button>
              )}

              {showNextButton && (
                <button
                  type="button"
                  disabled={nextDisabled}
                  onClick={onNext}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <span>{isLast && lastLabel ? lastLabel : nextLabel}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          {footerHint}
        </div>
      </article>
    </div>
  );
};
