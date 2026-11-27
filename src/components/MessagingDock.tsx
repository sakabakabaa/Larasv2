import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { ChevronUp, SquarePen } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ChatAttachment, ChatThreadView } from '../data/api';
import { useMotionPreference } from '../context/MotionContext';
import { useT } from '../i18n';
import { LinkedInChatWindow } from './chat/LinkedInChatWindow';
import {
  CountBadgePop,
  IMESSAGE_MICRO_SPRING,
  IMESSAGE_WINDOW_SPRING,
} from './motion';
import {
  DockedWindowState,
  FOCUS_RING,
  ThreadDraft,
  TypingUser,
  getInitials,
} from './chat/chatShared';

const EMPTY_DRAFT: ThreadDraft = { body: '', attachment: null };

export interface MessagingDockHandle {
  openThreadWindow: (threadId: string) => void;
  closeThreadWindow: (threadId: string) => void;
  expandDock: () => void;
  collapseDock: () => void;
  isThreadActivelyOpen: (threadId: string) => boolean;
  reset: () => void;
}

export interface MessagingDockProps {
  currentUserId: string;
  currentUserName: string;
  currentUserInitials?: string;
  role: 'dosen' | 'mahasiswa';
  wsConnected: boolean;
  otherOnlineCount: number;
  totalUnread: number;
  threads: ChatThreadView[];
  draftsByThread: Record<string, ThreadDraft>;
  typingByThread: Record<string, TypingUser[]>;
  sendingByThread: Record<string, boolean>;
  sendErrorByThread: Record<string, unknown | null>;
  sendCooldownMs: number;
  newDmOpen: boolean;
  isThreadCounterpartOnline: (thread: ChatThreadView) => boolean;
  renderThreadList: (openThreadIds: string[], collapseDock: () => void) => React.ReactNode;
  onToggleNewDm: () => void;
  onMarkThreadRead: (threadId: string) => void;
  onDraftChange: (threadId: string, next: ThreadDraft) => void;
  onTypingChange: (threadId: string, isTyping: boolean) => void;
  onSend: (threadId: string) => void;
  onToggleReaction: (threadId: string, messageId: string, emoji: string) => void;
  onOpenLightbox: (att: ChatAttachment) => void;
  onOpenCourse: (courseId: string) => void;
  onToastError: (msg: string) => void;
}

function useMaxOpenWindows(): number {
  const [isWideDesktop, setIsWideDesktop] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return true;
    }
    return window.matchMedia('(min-width: 1440px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(min-width: 1440px)');
    const sync = () => setIsWideDesktop(mql.matches);
    sync();
    mql.addEventListener('change', sync);
    return () => mql.removeEventListener('change', sync);
  }, []);

  return isWideDesktop ? 3 : 2;
}

export const MessagingDock = forwardRef<MessagingDockHandle, MessagingDockProps>(
  (
    {
      currentUserId,
      currentUserName,
      currentUserInitials,
      role,
      wsConnected,
      otherOnlineCount,
      totalUnread,
      threads,
      draftsByThread,
      typingByThread,
      sendingByThread,
      sendErrorByThread,
      sendCooldownMs,
      newDmOpen,
      isThreadCounterpartOnline,
      renderThreadList,
      onToggleNewDm,
      onMarkThreadRead,
      onDraftChange,
      onTypingChange,
      onSend,
      onToggleReaction,
      onOpenLightbox,
      onOpenCourse,
      onToastError,
    },
    ref
  ) => {
    const t = useT();
    const { reducedMotion } = useMotionPreference();
    const maxOpenWindows = useMaxOpenWindows();

    // Local state for the collapsible dock bar & active docked chat windows
    const [dockExpanded, setDockExpanded] = useState(false);
    const [openWindows, setOpenWindows] = useState<DockedWindowState[]>([]);

    const openWindowsRef = useRef<DockedWindowState[]>(openWindows);
    useEffect(() => {
      openWindowsRef.current = openWindows;
    }, [openWindows]);

    // Trim open windows automatically when viewport narrows below 1440px
    useEffect(() => {
      setOpenWindows((prev) =>
        prev.length > maxOpenWindows ? prev.slice(prev.length - maxOpenWindows) : prev
      );
    }, [maxOpenWindows]);

    const openThreadWindow = useCallback(
      (threadId: string) => {
        setOpenWindows((prev) => {
          const existing = prev.find((w) => w.threadId === threadId);
          if (existing) {
            const others = prev.filter((w) => w.threadId !== threadId);
            return [...others, { ...existing, minimized: false }];
          }
          const next = [...prev, { threadId, minimized: false, expanded: false }];
          return next.length > maxOpenWindows ? next.slice(next.length - maxOpenWindows) : next;
        });
        onMarkThreadRead(threadId);
      },
      [maxOpenWindows, onMarkThreadRead]
    );

    const closeThreadWindow = useCallback(
      (threadId: string) => {
        onTypingChange(threadId, false);
        setOpenWindows((prev) => prev.filter((w) => w.threadId !== threadId));
      },
      [onTypingChange]
    );

    const toggleMinimizeWindow = useCallback(
      (thread: ChatThreadView) => {
        setOpenWindows((prev) =>
          prev.map((w) => {
            if (w.threadId !== thread.id) return w;
            const nextMinimized = !w.minimized;
            if (!nextMinimized && thread.unreadCount > 0) {
              onMarkThreadRead(thread.id);
            }
            return { ...w, minimized: nextMinimized };
          })
        );
      },
      [onMarkThreadRead]
    );

    const toggleExpandWindow = useCallback((threadId: string) => {
      setOpenWindows((prev) =>
        prev.map((w) =>
          w.threadId === threadId ? { ...w, minimized: false, expanded: !w.expanded } : w
        )
      );
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        openThreadWindow,
        closeThreadWindow,
        expandDock: () => setDockExpanded(true),
        collapseDock: () => setDockExpanded(false),
        isThreadActivelyOpen: (threadId: string) =>
          openWindowsRef.current.some((w) => w.threadId === threadId && !w.minimized),
        reset: () => {
          setDockExpanded(false);
          setOpenWindows([]);
        },
      }),
      [openThreadWindow, closeThreadWindow]
    );

    const openThreadIds = openWindows.map((w) => w.threadId);

    return (
      <div
        className="hidden lg:flex fixed bottom-0 right-4 z-40 items-end gap-3 pointer-events-none max-w-[calc(100vw-2rem)]"
        aria-label={t('messaging.dock.label')}
      >
        {/* Active Docked Multi-Chat Windows (positioned to the left of the Pesan dock bar) */}
        <AnimatePresence initial={false}>
          {openWindows.map((win) => {
            const thread = threads.find((t) => t.id === win.threadId);
            if (!thread) return null;
            return (
              <LinkedInChatWindow
                key={win.threadId}
                thread={thread}
                windowState={win}
                currentUserId={currentUserId}
                role={role}
                online={isThreadCounterpartOnline(thread)}
                draft={draftsByThread[win.threadId] ?? EMPTY_DRAFT}
                typingUsers={typingByThread[win.threadId] ?? []}
                sending={Boolean(sendingByThread[win.threadId])}
                sendError={sendErrorByThread[win.threadId] ?? null}
                sendCooldownMs={sendCooldownMs}
                onToggleMinimize={() => toggleMinimizeWindow(thread)}
                onToggleExpand={() => toggleExpandWindow(win.threadId)}
                onClose={() => closeThreadWindow(win.threadId)}
                onDraftChange={(next) => onDraftChange(win.threadId, next)}
                onTypingChange={(isTyping) => onTypingChange(win.threadId, isTyping)}
                onSend={() => onSend(win.threadId)}
                onToggleReaction={(messageId, emoji) =>
                  onToggleReaction(win.threadId, messageId, emoji)
                }
                onOpenLightbox={onOpenLightbox}
                onOpenCourse={onOpenCourse}
                onToastError={onToastError}
              />
            );
          })}
        </AnimatePresence>

        {/* Main Collapsible LinkedIn-Style "Pesan" Dock Bar (far right anchor) */}
        <motion.aside
          aria-label={t('messaging.dock.list')}
          initial={false}
          animate={{ height: dockExpanded ? 520 : 48 }}
          transition={
            reducedMotion
              ? { duration: 0.08, ease: 'linear' }
              : IMESSAGE_WINDOW_SPRING
          }
          className="pointer-events-auto w-[288px] max-h-[calc(100vh-5.5rem-var(--impersonation-bar-h))] bg-[var(--bg-surface)] border border-b-0 border-[var(--border-subtle)] rounded-t-xl shadow-lg flex flex-col overflow-hidden"
        >
          {/* Dock Bar Header */}
          <div className="h-[48px] px-3 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDockExpanded((v) => !v)}
              aria-expanded={dockExpanded}
              aria-label={
                totalUnread > 0
                  ? dockExpanded
                    ? t('messaging.dock.collapseWithUnread', { count: totalUnread })
                    : t('messaging.dock.expandWithUnread', { count: totalUnread })
                  : dockExpanded
                    ? t('messaging.dock.collapse')
                    : t('messaging.dock.expand')
              }
              className={`flex-1 min-w-0 flex items-center gap-2.5 text-left rounded-lg py-1 -ml-1 pl-1 hover:bg-[var(--bg-surface-2)]/70 transition-colors ${FOCUS_RING}`}
            >
              <span className="relative w-8 h-8 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-xs font-semibold flex items-center justify-center shrink-0">
                {currentUserInitials || getInitials(currentUserName)}
                <span
                  className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-[var(--bg-surface)] ${
                    wsConnected
                      ? 'bg-[var(--semantic-success-solid)]'
                      : 'bg-[var(--semantic-warning-solid)]'
                  }`}
                  title={wsConnected ? t('messaging.dock.connected') : t('messaging.dock.reconnecting')}
                />
              </span>

              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="text-[13px] font-semibold text-[var(--text-ink)] tracking-tight">
                    {t('messaging.dock.title')}
                  </span>
                  {totalUnread > 0 && (
                    <CountBadgePop
                      count={totalUnread}
                      className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[var(--brand-action)] text-[var(--on-brand)] font-mono-tabular text-[10px] font-semibold inline-flex items-center justify-center shrink-0"
                    >
                      {totalUnread > 99 ? '99+' : totalUnread}
                    </CountBadgePop>
                  )}
                </span>
                {dockExpanded && (
                  <span className="block text-[10.5px] text-[var(--text-ink-3)] truncate">
                    {wsConnected
                      ? otherOnlineCount > 0
                        ? t('messaging.dock.activeCount', { count: otherOnlineCount })
                        : t('messaging.dock.syncedLive')
                      : t('messaging.dock.reconnectingEllipsis')}
                  </span>
                )}
              </span>
            </button>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setDockExpanded(true);
                  onToggleNewDm();
                }}
                title={t('messaging.dock.newMessage')}
                aria-label={t('messaging.dock.startNew')}
                className={`w-7 h-7 rounded-lg inline-flex items-center justify-center transition-colors ${
                  newDmOpen && dockExpanded
                    ? 'bg-[var(--brand-action)] text-[var(--on-brand)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                } ${FOCUS_RING}`}
              >
                <SquarePen className="w-3.5 h-3.5" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => setDockExpanded((v) => !v)}
                title={dockExpanded ? t('messaging.dock.collapseList') : t('messaging.dock.expandList')}
                aria-label={dockExpanded ? t('messaging.dock.collapseList') : t('messaging.dock.expandList')}
                className={`w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors ${FOCUS_RING}`}
              >
                <motion.span
                  animate={{ rotate: dockExpanded ? 180 : 0 }}
                  transition={reducedMotion ? { duration: 0.08 } : IMESSAGE_MICRO_SPRING}
                  className="inline-flex items-center justify-center"
                >
                  <ChevronUp className="w-4 h-4" aria-hidden="true" />
                </motion.span>
              </button>
            </div>
          </div>

          <AnimatePresence initial={false}>
            {dockExpanded && (
              <motion.div
                key="dock-thread-list"
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                transition={
                  reducedMotion
                    ? { duration: 0.08, ease: 'linear' }
                    : { duration: 0.16 }
                }
                className="flex-1 min-h-0 flex flex-col overflow-hidden"
              >
                {renderThreadList(openThreadIds, () => setDockExpanded(false))}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.aside>
      </div>
    );
  }
);

MessagingDock.displayName = 'MessagingDock';
