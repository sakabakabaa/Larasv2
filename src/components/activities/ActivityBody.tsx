import React from 'react';
import { BookOpen, Clock } from 'lucide-react';
import type { ActivityGroup } from '../../shared/activities';
import { useI18n } from '../../i18n';

interface ActivityBodyProps {
  group: ActivityGroup;
  showRequiredPill?: boolean;
  showPlannedTime?: boolean;
  showPoints?: boolean;
  bookReference?: string;
  children: React.ReactNode;
}

/**
 * Reusable activity header + stacked element body used inside ActivityStepper.
 */
export const ActivityBody: React.FC<ActivityBodyProps> = ({
  group,
  showRequiredPill = true,
  showPlannedTime = false,
  showPoints = false,
  bookReference,
  children,
}) => {
  const { t, formatNumber } = useI18n();
  const hasMultipleElements = group.elements.length > 1;
  const distinctTitleDe =
    group.titleDe && group.titleDe.trim().toLowerCase() !== group.title.trim().toLowerCase()
      ? group.titleDe.trim()
      : null;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {(showRequiredPill ||
          (showPlannedTime && group.plannedMinutes > 0) ||
          hasMultipleElements ||
          (showPoints && group.points > 0) ||
          Boolean(bookReference)) && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {showRequiredPill && (
              <span
                className={`px-2.5 py-0.5 rounded-full font-semibold ${
                  group.required
                    ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                    : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                }`}
              >
                {t(group.required ? 'liveClass.focus.requiredPill' : 'liveClass.focus.optionalPill')}
              </span>
            )}

            {hasMultipleElements && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-ink-3)] font-medium font-mono-tabular">
                {t('liveClass.focus.elementsCount', { count: group.elements.length })}
              </span>
            )}

            {showPoints && group.points > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] font-semibold font-mono-tabular">
                {t('liveClass.focus.pointsTotal', { points: formatNumber(group.points) })}
              </span>
            )}

            {showPlannedTime && group.plannedMinutes > 0 && (
              <span className="inline-flex items-center gap-1 text-[var(--text-ink-3)] font-mono-tabular">
                <Clock className="w-3.5 h-3.5" />
                {t('liveClass.focus.plannedMinutes', { count: group.plannedMinutes })}
              </span>
            )}

            {bookReference && (
              <span className="inline-flex items-center gap-1 text-[var(--text-ink-3)] truncate max-w-full">
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {t('liveClass.focus.bookReference', { ref: bookReference })}
                </span>
              </span>
            )}
          </div>
        )}

        <div className="space-y-0.5">
          <h2 className="text-lg sm:text-xl font-bold text-[var(--text-ink)] break-words">
            {group.title}
          </h2>
          {distinctTitleDe && (
            <p className="text-xs text-[var(--text-ink-3)]">{distinctTitleDe}</p>
          )}
        </div>
      </div>

      <div className="space-y-4">{children}</div>
    </div>
  );
};
