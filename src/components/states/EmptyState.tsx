import React from 'react';
import { Inbox, LucideIcon } from 'lucide-react';

export interface EmptyStateAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}

export interface EmptyStateProps {
  title: string;
  description: string;
  icon?: LucideIcon;
  action?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  compact?: boolean;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  icon: Icon = Inbox,
  action,
  secondaryAction,
  compact = false,
  className = '',
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`bento-card flex flex-col items-center justify-center text-center border border-dashed border-[var(--border-strong)] ${
        compact ? 'px-4 py-6' : 'px-6 py-10'
      } ${className}`}
    >
      <div className="w-11 h-11 rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] flex items-center justify-center mb-3 text-[var(--text-ink-2)]">
        <Icon className="w-5 h-5" aria-hidden="true" />
      </div>
      <h3 className="text-sm sm:text-base font-semibold text-[var(--text-ink)]">
        {title}
      </h3>
      <p className="mt-1.5 text-xs sm:text-sm text-[var(--text-ink-2)] max-w-md leading-relaxed">
        {description}
      </p>
      {(action || secondaryAction) && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
          {action && (
            <button
              type="button"
              onClick={action.onClick}
              disabled={action.disabled}
              className="btn-brand px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold disabled:opacity-50"
            >
              {action.label}
            </button>
          )}
          {secondaryAction && (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              disabled={secondaryAction.disabled}
              className="px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-3)] disabled:opacity-50"
            >
              {secondaryAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
