import React from 'react';
import { BellRing, FileCheck2, GraduationCap, Radio } from 'lucide-react';
import {
  formatRelativeNotificationTime,
  type GradeNotification,
} from '../../shared/notifications';
import { useI18n, useT } from '../../i18n';

interface NotificationRowProps {
  item: GradeNotification;
  compact?: boolean;
  onSelect: (item: GradeNotification) => void;
  buttonRef?: (el: HTMLButtonElement | null) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
}

export const NotificationRow: React.FC<NotificationRowProps> = ({
  item,
  compact = false,
  onSelect,
  buttonRef,
  onKeyDown,
}) => {
  const t = useT();
  const { locale } = useI18n();
  const notifLocale = locale === 'en' ? 'en' : 'id';

  const isUnread = !item.seenAt && !item.unavailable;
  const relTime = formatRelativeNotificationTime(item.releasedAt, notifLocale);

  const headline = (() => {
    if (item.kind === 'task_reminder') {
      return t('notifications.row.taskReminder', { title: item.title });
    }
    if (item.kind === 'live_results_released') {
      return t(
        item.isUpdated
          ? 'notifications.row.updatedLiveResults'
          : 'notifications.row.newLiveResults',
        { title: item.title }
      );
    }
    if (item.kind === 'gradebook_published') {
      return t(
        item.isUpdated
          ? 'notifications.row.updatedGradebook'
          : 'notifications.row.newGradebook',
        { title: item.title }
      );
    }
    return t(
      item.isUpdated ? 'notifications.row.updatedGrade' : 'notifications.row.newGrade',
      { title: item.title }
    );
  })();

  const Icon =
    item.kind === 'live_results_released'
      ? Radio
      : item.kind === 'gradebook_published'
      ? GraduationCap
      : item.kind === 'task_reminder'
      ? BellRing
      : FileCheck2;

  const iconToneClass = item.unavailable
    ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)]'
    : item.kind === 'live_results_released'
    ? 'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)]'
    : item.kind === 'gradebook_published'
    ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
    : item.kind === 'task_reminder'
    ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
    : 'bg-[var(--brand-tint)] text-[var(--brand-text)]';

  const content = (
    <>
      <span
        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${iconToneClass}`}
        aria-hidden="true"
      >
        <Icon className="w-4 h-4" />
      </span>

      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span
            title={headline}
            className={`text-[13px] leading-snug line-clamp-2 ${
              item.unavailable
                ? 'text-[var(--text-ink-3)] line-through font-medium'
                : isUnread
                ? 'font-semibold text-[var(--text-ink)]'
                : 'font-medium text-[var(--text-ink-2)]'
            }`}
          >
            {headline}
          </span>
          {isUnread && (
            <span className="inline-flex items-center gap-1 shrink-0 pt-0.5">
              <span
                className="w-2 h-2 rounded-full bg-[var(--brand-action)]"
                aria-hidden="true"
              />
              {!compact && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] leading-none">
                  {t('notifications.badge.new')}
                </span>
              )}
            </span>
          )}
        </span>

        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-ink-3)]">
          <span className="font-semibold text-[var(--text-ink-2)]">{item.courseCode}</span>
          {relTime && (
            <>
              <span aria-hidden="true">·</span>
              <span>{relTime}</span>
            </>
          )}
          {item.unavailable && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[var(--text-ink-3)]">
                {t('notifications.unavailable')}
              </span>
            </>
          )}
        </span>
      </span>
    </>
  );

  if (item.unavailable) {
    return (
      <div
        role="listitem"
        aria-disabled="true"
        className={`w-full min-h-[52px] flex items-start gap-3 text-left opacity-70 cursor-not-allowed ${
          compact ? 'px-3.5 py-2.5' : 'px-4 py-3.5'
        }`}
      >
        {content}
      </div>
    );
  }

  const ariaLabel = isUnread
    ? `${t('notifications.badge.new')}, ${headline}, ${item.courseCode}${relTime ? `, ${relTime}` : ''}`
    : `${headline}, ${item.courseCode}${relTime ? `, ${relTime}` : ''}`;

  return (
    <button
      ref={buttonRef}
      type="button"
      role="listitem"
      onClick={() => onSelect(item)}
      onKeyDown={onKeyDown}
      aria-label={ariaLabel}
      className={`w-full min-h-[52px] flex items-start gap-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)] ${
        compact ? 'px-3.5 py-2.5' : 'px-4 py-3.5'
      } ${
        isUnread
          ? 'bg-[var(--brand-tint-soft)]/70 hover:bg-[var(--brand-tint-soft)]'
          : 'hover:bg-[var(--bg-surface-2)]'
      }`}
    >
      {content}
    </button>
  );
};
