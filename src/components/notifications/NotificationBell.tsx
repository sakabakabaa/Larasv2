import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, CheckCheck, RefreshCw, WifiOff, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useLMS } from '../../context/LMSContext';
import { useMotionPreference } from '../../context/MotionContext';
import { useT } from '../../i18n';
import type { GradeNotification } from '../../shared/notifications';
import { CALM_EASE, CountBadgePop } from '../motion';
import { LoadingSkeleton } from '../states';
import { NotificationRow } from './NotificationRow';

const POPOVER_LIMIT = 8;

export const NotificationBell: React.FC = () => {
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
  const { reducedMotion } = useMotionPreference();

  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const rowRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const prevUnreadRef = useRef<number>(unreadNotificationCount);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  // Announce unread count changes politely to screen readers
  useEffect(() => {
    if (role !== 'mahasiswa') return;
    if (prevUnreadRef.current !== unreadNotificationCount) {
      prevUnreadRef.current = unreadNotificationCount;
      setLiveAnnouncement(
        unreadNotificationCount > 0
          ? t('notifications.bell.ariaUnread', { count: unreadNotificationCount })
          : t('notifications.bell.ariaNone')
      );
    }
  }, [role, unreadNotificationCount, t]);

  // Close on outside click or Escape, returning focus to bell button
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!containerRef.current?.contains(target) && !popoverRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  // Students only: lecturers and admins never see this bell
  if (role !== 'mahasiswa') return null;

  const visibleItems = notifications.slice(0, POPOVER_LIMIT);
  const badgeLabel = unreadNotificationCount > 9 ? '9+' : String(unreadNotificationCount);

  const handleSelectItem = (item: GradeNotification) => {
    setOpen(false);
    if (!item.seenAt && !item.unavailable) {
      void markNotificationsSeen([item.id]);
    }
    navigate(item.route);
  };

  const focusRowAt = (idx: number) => {
    const clickable = rowRefs.current.filter((el): el is HTMLButtonElement => Boolean(el));
    if (clickable.length === 0) return;
    const bounded = Math.max(0, Math.min(clickable.length - 1, idx));
    clickable[bounded]?.focus();
  };

  const handleRowKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    clickableIndex: number
  ) => {
    const clickable = rowRefs.current.filter((el): el is HTMLButtonElement => Boolean(el));
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusRowAt((clickableIndex + 1) % clickable.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusRowAt((clickableIndex - 1 + clickable.length) % clickable.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusRowAt(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      focusRowAt(clickable.length - 1);
    }
  };

  const bellAriaLabel =
    unreadNotificationCount > 0
      ? t('notifications.bell.ariaUnread', { count: unreadNotificationCount })
      : t('notifications.bell.ariaNone');

  rowRefs.current = [];
  let clickableCounter = 0;

  // The blurred header would trap a fixed sheet inside itself, so on phones it goes on the page body.
  const asSheet = !window.matchMedia('(min-width: 640px)').matches;
  const popover = (
    <AnimatePresence>
      {open && (
        <React.Fragment key="notifications-popover-layer">
          {/* Mobile backdrop for bottom-sheet presentation (< 640px) */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: reducedMotion ? 0.08 : 0.15 } }}
            exit={{ opacity: 0, transition: { duration: reducedMotion ? 0.08 : 0.11 } }}
            className="sm:hidden fixed inset-0 z-40 bg-black/40 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={() => {
              setOpen(false);
              triggerRef.current?.focus();
            }}
          />

          <motion.div
            ref={popoverRef}
            id="student-notifications-popover"
            role="dialog"
            aria-label={t('notifications.title')}
            initial={{
              opacity: 0,
              scale: reducedMotion ? 1 : 0.96,
              y: reducedMotion ? 0 : -5,
            }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              transition: reducedMotion
                ? { duration: 0.08 }
                : { duration: 0.15, ease: CALM_EASE },
            }}
            exit={{
              opacity: 0,
              scale: reducedMotion ? 1 : 0.97,
              y: reducedMotion ? 0 : -3,
              transition: reducedMotion
                ? { duration: 0.08 }
                : { duration: 0.11, ease: CALM_EASE },
            }}
            style={{ transformOrigin: 'top right' }}
            className="fixed inset-x-0 bottom-0 z-50 sm:absolute sm:inset-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[376px] max-h-[82vh] sm:max-h-[480px] flex flex-col bg-[var(--bg-surface)] border-t sm:border border-[var(--border-subtle)] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
          >
          {/* Header */}
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-sm font-bold text-[var(--text-ink)] truncate">
                {t('notifications.title')}
              </h2>
              {unreadNotificationCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono-tabular font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)]">
                  {badgeLabel}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
              aria-label={t('notifications.close')}
              className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Offline notice */}
          {notificationsOfflineCached && (
            <div className="px-4 py-2 bg-[var(--semantic-warning-tint)] border-b border-[var(--border-subtle)] flex items-center gap-2 text-[11.5px] font-medium text-[var(--semantic-warning)] shrink-0">
              <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('notifications.offlineNotice')}</span>
            </div>
          )}

          {/* List body */}
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-[var(--border-subtle)]">
            {notificationsLoading && notifications.length === 0 ? (
              <div className="p-4">
                <LoadingSkeleton
                  variant="notifications"
                  count={3}
                  label={t('states.loading.notifications')}
                />
              </div>
            ) : notificationsError ? (
              <div className="p-6 text-center space-y-2.5">
                <p className="text-xs font-medium text-[var(--text-ink-2)]">
                  {notificationsError}
                </p>
                <button
                  type="button"
                  onClick={() => void refreshNotifications()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('notifications.retry')}
                </button>
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <div className="w-10 h-10 rounded-xl bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] flex items-center justify-center mx-auto mb-2.5">
                  <Bell className="w-4 h-4" aria-hidden="true" />
                </div>
                <p className="text-xs font-medium text-[var(--text-ink-3)]">
                  {t('notifications.empty')}
                </p>
              </div>
            ) : (
              <div role="list" aria-label={t('notifications.listAria')}>
                {visibleItems.map((item) => {
                  const rowIdx = item.unavailable ? -1 : clickableCounter++;
                  return (
                    <NotificationRow
                      key={item.id}
                      item={item}
                      compact
                      onSelect={handleSelectItem}
                      buttonRef={
                        item.unavailable
                          ? undefined
                          : (el) => {
                              rowRefs.current[rowIdx] = el;
                            }
                      }
                      onKeyDown={
                        item.unavailable
                          ? undefined
                          : (e) => handleRowKeyDown(e, rowIdx)
                      }
                    />
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-3.5 pt-2.5 pb-[calc(10px+var(--safe-bottom))] sm:pb-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              disabled={unreadNotificationCount === 0}
              onClick={() => void markAllNotificationsSeen()}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface)] disabled:opacity-45 disabled:pointer-events-none transition-colors"
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('notifications.markAllRead')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate({ view: 'pemberitahuan' });
              }}
              className="inline-flex items-center min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] transition-colors"
            >
              {t('notifications.viewAll')}
            </button>
          </div>
          </motion.div>
        </React.Fragment>
      )}
    </AnimatePresence>
  );

  return (
    <div ref={containerRef} className="relative">
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </span>

      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? 'student-notifications-popover' : undefined}
        aria-label={bellAriaLabel}
        title={bellAriaLabel}
        className={`relative inline-flex items-center justify-center w-[34px] h-[34px] rounded-full border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)] ${
          open
            ? 'border-[var(--brand-action)]/45 bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface-2)]'
        }`}
      >
        <Bell className="w-4 h-4" aria-hidden="true" />
        {unreadNotificationCount > 0 && (
          <CountBadgePop
            count={unreadNotificationCount}
            className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand-action)] text-[var(--on-brand)] text-[10px] font-bold font-mono-tabular leading-none inline-flex items-center justify-center shadow-xs"
          >
            <span aria-hidden="true">{badgeLabel}</span>
          </CountBadgePop>
        )}
      </button>

      {asSheet ? createPortal(popover, document.body) : popover}
    </div>
  );
};
