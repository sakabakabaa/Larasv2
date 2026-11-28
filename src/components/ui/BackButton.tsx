import React from 'react';
import { ChevronLeft } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import type { LegacyRoute } from '../../types/lms';
import {
  describeRouteForBack,
  resolveBackTargetRoute,
} from '../../shared/backLabel';

export interface BackButtonProps {
  /** Fallback route used when the in-app navigation history stack is empty (e.g. deep link or refresh). */
  fallback: LegacyRoute;
  /** Visual variant: 'icon' (44x44 round header button) or 'link' (inline text link, default). */
  variant?: 'icon' | 'link';
  /** Optional explicit text override (for link text or icon accessible label). */
  label?: string;
  /** Additional Tailwind classes merged onto the button element. */
  className?: string;
  /** Optional hook invoked immediately before navigating back. */
  onBeforeBack?: () => void;
  /**
   * Optional custom click handler for local sub-view dismissal (e.g. closing an in-page
   * mirror view or modal-like sub-pane). When omitted, calls `goBack(fallback)`.
   */
  onClick?: () => void;
}

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/45 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]';

export const BackButton: React.FC<BackButtonProps> = ({
  fallback,
  variant = 'link',
  label,
  className = '',
  onBeforeBack,
  onClick,
}) => {
  const { goBack, previousRoute, getCourseById, assignments, lessons } = useLMS();
  const t = useT();

  const handleClick = () => {
    onBeforeBack?.();
    if (onClick) {
      onClick();
      return;
    }
    goBack(fallback);
  };

  const targetRoute = resolveBackTargetRoute(previousRoute, fallback);
  const targetName = describeRouteForBack(
    targetRoute,
    getCourseById,
    t,
    (assignmentId) => assignments.find((a) => a.id === assignmentId),
    (lessonId) => lessons.find((l) => l.id === lessonId)
  );
  const contextualLabel = targetName
    ? t('common.backTo', { name: targetName })
    : t('common.back');

  if (variant === 'icon') {
    const iconLabel = label ?? contextualLabel;
    return (
      <button
        type="button"
        data-back-button="icon"
        onClick={handleClick}
        aria-label={iconLabel}
        title={iconLabel}
        className={`inline-flex items-center justify-center min-w-[44px] min-h-[44px] w-11 h-11 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] hover:border-[var(--border-strong)] transition-colors shrink-0 ${FOCUS_RING} ${className}`.trim()}
      >
        <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
      </button>
    );
  }

  const linkLabel = label ?? contextualLabel;

  return (
    <button
      type="button"
      data-back-button="link"
      onClick={handleClick}
      aria-label={linkLabel}
      className={`inline-flex items-center gap-1.5 min-h-[36px] py-1 px-1.5 -ml-1.5 rounded-lg text-sm font-medium text-[var(--text-ink-2)] hover:text-[var(--brand-text)] hover:bg-[var(--bg-surface-2)]/70 transition-colors max-w-full ${FOCUS_RING} ${className}`.trim()}
    >
      <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span className="truncate">{linkLabel}</span>
    </button>
  );
};
