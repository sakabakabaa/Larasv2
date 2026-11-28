import React from 'react';

export interface ActivityStepDotItem {
  id: string;
  title: string;
  done?: boolean;
}

interface ActivityStepDotsProps {
  steps: ActivityStepDotItem[];
  activeIndex: number;
  onSelect: (index: number) => void;
  navAriaLabel: string;
  getDotAriaLabel: (index: number, title: string) => string;
}

/**
 * Tappable progress step dots used by both Live Class activities and multi-step Lessons.
 */
export const ActivityStepDots: React.FC<ActivityStepDotsProps> = ({
  steps,
  activeIndex,
  onSelect,
  navAriaLabel,
  getDotAriaLabel,
}) => {
  if (steps.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="navigation" aria-label={navAriaLabel}>
      {steps.map((step, idx) => {
        const isCurrent = idx === activeIndex;
        const done = Boolean(step.done);

        return (
          <button
            key={step.id}
            type="button"
            onClick={() => onSelect(idx)}
            title={`${idx + 1}. ${step.title}`}
            aria-label={getDotAriaLabel(idx + 1, step.title)}
            aria-current={isCurrent ? 'step' : undefined}
            className={`h-2.5 rounded-full transition-all ${
              isCurrent
                ? 'w-6 bg-[var(--brand-action)] ring-2 ring-[var(--brand-action)]/30'
                : done
                ? 'w-2.5 bg-[var(--semantic-success)]'
                : 'w-2.5 bg-[var(--border-strong)] hover:bg-[var(--text-ink-3)]'
            }`}
          />
        );
      })}
    </div>
  );
};
