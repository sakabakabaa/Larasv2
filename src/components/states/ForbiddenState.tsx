import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useT } from '../../i18n';

export interface ForbiddenStateProps {
  title?: string;
  description?: string;
  actionLabel?: string;
  onBack?: () => void;
  className?: string;
}

export const ForbiddenState: React.FC<ForbiddenStateProps> = ({
  title,
  description,
  actionLabel,
  onBack,
  className = '',
}) => {
  const t = useT();
  const resolvedTitle = title ?? t('states.forbidden.title');
  const resolvedDescription = description ?? t('states.forbidden.description');
  const resolvedActionLabel = actionLabel ?? t('common.backToHome');

  return (
    <div
      role="alert"
      aria-live="polite"
      className={`bento-card p-6 sm:p-8 flex flex-col items-center text-center border border-[var(--semantic-warning)]/35 bg-[var(--bg-surface)] ${className}`}
    >
      <div className="w-12 h-12 rounded-2xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 text-[var(--semantic-warning)] flex items-center justify-center mb-3.5">
        <ShieldAlert className="w-6 h-6" aria-hidden="true" />
      </div>
      <h2 className="text-base sm:text-lg font-semibold text-[var(--text-ink)]">
        {resolvedTitle}
      </h2>
      <p className="mt-1.5 text-xs sm:text-sm text-[var(--text-ink-2)] max-w-md leading-relaxed">
        {resolvedDescription}
      </p>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="mt-4 btn-brand px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold"
        >
          {resolvedActionLabel}
        </button>
      )}
    </div>
  );
};
