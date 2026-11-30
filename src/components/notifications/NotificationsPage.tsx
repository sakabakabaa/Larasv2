import React, { useMemo, useState } from 'react';
import { Bell, CheckCheck, RefreshCw, Settings, WifiOff } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import {
  groupNotificationsByDay,
  type GradeNotification,
  type NotificationDayGroupKey,
} from '../../shared/notifications';
import { ForbiddenState } from '../states';
import { NotificationRow } from './NotificationRow';

const PAGE_SIZE = 20;

const GROUP_LABEL_KEY: Record<NotificationDayGroupKey, 'notifications.group.today' | 'notifications.group.yesterday' | 'notifications.group.older'> = {
  today: 'notifications.group.today',
  yesterday: 'notifications.group.yesterday',
  older: 'notifications.group.older',
};

export const NotificationsPage: React.FC = () => {
  const {
    role,
    notifications,
    notificationsLoading,
    notificationsError,
    notificationsOfflineCached,
    unreadNotificationCount,
    refreshNotifications,
    markNotificationsSeen,
    markAllNotificationsSeen,
    navigate,
  } = useLMS();
  const t = useT();

  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const filteredItems = useMemo(() => {
    if (filter === 'unread') {
      return notifications.filter((n) => !n.seenAt && !n.unavailable);
    }
    return notifications;
  }, [notifications, filter]);

  const pagedItems = useMemo(
    () => filteredItems.slice(0, visibleLimit),
    [filteredItems, visibleLimit]
  );

  const groups = useMemo(() => groupNotificationsByDay(pagedItems), [pagedItems]);
  const remainingCount = Math.max(0, filteredItems.length - pagedItems.length);

  if (role !== 'mahasiswa') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  const handleSelectItem = (item: GradeNotification) => {
    if (!item.seenAt && !item.unavailable) {
      void markNotificationsSeen([item.id]);
    }
    navigate(item.route);
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-ink)] tracking-tight">
            {t('notifications.title')}
          </h1>
          <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
            {t('notifications.pageSubtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={unreadNotificationCount === 0}
            onClick={() => void markAllNotificationsSeen()}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45 disabled:pointer-events-none transition-colors"
          >
            <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('notifications.markAllRead')}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate({ view: 'settings', section: 'notifications' })}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--brand-text)] hover:border-[var(--brand-action)]/40 transition-colors"
          >
            <Settings className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('notifications.openSettings')}</span>
          </button>
        </div>
      </div>

      {/* Filter Chips */}
      <div className="flex items-center gap-2" role="tablist" aria-label={t('notifications.filterAria')}>
        <button
          type="button"
          role="tab"
          aria-selected={filter === 'all'}
          onClick={() => {
            setFilter('all');
            setVisibleLimit(PAGE_SIZE);
          }}
          className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold transition-colors ${
            filter === 'all'
              ? 'bg-[var(--brand-action)] text-[var(--on-brand)]'
              : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
          }`}
        >
          {t('notifications.filter.all')} ({notifications.length})
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={filter === 'unread'}
          onClick={() => {
            setFilter('unread');
            setVisibleLimit(PAGE_SIZE);
          }}
          className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold transition-colors ${
            filter === 'unread'
              ? 'bg-[var(--brand-action)] text-[var(--on-brand)]'
              : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
          }`}
        >
          {t('notifications.filter.unread')} ({unreadNotificationCount})
        </button>
      </div>

      {/* Offline cache notice */}
      {notificationsOfflineCached && (
        <div className="rounded-xl px-4 py-3 bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/25 flex items-center justify-between gap-3 text-xs text-[var(--semantic-warning)]">
          <span className="inline-flex items-center gap-2 font-medium">
            <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            {t('notifications.offlineNotice')}
          </span>
          <button
            type="button"
            onClick={() => void refreshNotifications()}
            className="font-semibold underline shrink-0"
          >
            {t('notifications.retry')}
          </button>
        </div>
      )}

      {/* Main content */}
      {notificationsLoading && notifications.length === 0 ? (
        <div className="bento-card p-5 space-y-4" aria-busy="true">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="flex items-start gap-3 animate-pulse">
              <div className="w-9 h-9 rounded-xl bg-[var(--bg-surface-2)] shrink-0" />
              <div className="flex-1 space-y-2 pt-1">
                <div className="h-3.5 w-3/4 rounded bg-[var(--bg-surface-2)]" />
                <div className="h-2.5 w-1/3 rounded bg-[var(--bg-surface-2)]" />
              </div>
            </div>
          ))}
        </div>
      ) : notificationsError ? (
        <div className="bento-card p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-[var(--text-ink)]">
            {notificationsError}
          </p>
          <button
            type="button"
            onClick={() => void refreshNotifications()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] text-[var(--on-brand)] hover:bg-[var(--brand-action-hover)] transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            {t('notifications.retry')}
          </button>
        </div>
      ) : groups.length === 0 ? (
        <div className="bento-card p-10 text-center space-y-2">
          <div className="w-11 h-11 rounded-2xl bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] flex items-center justify-center mx-auto">
            <Bell className="w-5 h-5" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-[var(--text-ink)]">
            {filter === 'unread'
              ? t('notifications.emptyUnread')
              : t('notifications.empty')}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <section
              key={group.key}
              aria-label={t(GROUP_LABEL_KEY[group.key])}
              className="bento-card p-0 overflow-hidden"
            >
              <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/65 flex items-center justify-between">
                <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
                  {t(GROUP_LABEL_KEY[group.key])}
                </h2>
                <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-ink-3)]">
                  {group.items.length}
                </span>
              </div>
              <div role="list" className="divide-y divide-[var(--border-subtle)]">
                {group.items.map((item) => (
                  <NotificationRow
                    key={item.id}
                    item={item}
                    onSelect={handleSelectItem}
                  />
                ))}
              </div>
            </section>
          ))}

          {remainingCount > 0 && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setVisibleLimit((v) => v + PAGE_SIZE)}
                className="min-h-[40px] px-5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--bg-surface-2)] transition-colors"
              >
                {t('notifications.loadMore', {
                  count: Math.min(remainingCount, PAGE_SIZE),
                  remaining: remainingCount,
                })}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
