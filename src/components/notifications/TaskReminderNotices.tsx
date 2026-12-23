import React from 'react';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import { NotificationRow } from './NotificationRow';

/** Reminders from the lecturer the student has not opened yet, shown on the home page. */
export const TaskReminderNotices: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { notifications, markNotificationsSeen, navigate } = useLMS();
  const t = useT();
  const items = notifications.filter((n) => n.kind === 'task_reminder' && !n.seenAt);
  if (items.length === 0) return null;

  return (
    <div className={className}>
      <div
        role="list"
        aria-label={t('notifications.reminders.aria')}
        className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)] overflow-hidden"
      >
        {items.map((item) => (
          <NotificationRow
            key={item.id}
            item={item}
            onSelect={() => {
              void markNotificationsSeen([item.id]);
              navigate(item.route);
            }}
          />
        ))}
      </div>
    </div>
  );
};
