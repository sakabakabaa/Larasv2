import React from 'react';
import {
  ChevronUp,
  Maximize2,
  Minimize2,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { ChatAttachment, ChatThreadView } from '../../data/api';
import { useMotionPreference } from '../../context/MotionContext';
import { useT } from '../../i18n';
import {
  CountBadgePop,
  IMESSAGE_MICRO_SPRING,
  IMESSAGE_WINDOW_SPRING,
} from '../motion';
import { ChatConversationBody } from './ChatConversationBody';
import {
  DockedWindowState,
  FOCUS_RING,
  ThreadDraft,
  TypingUser,
  getInitials,
} from './chatShared';

interface LinkedInChatWindowProps {
  thread: ChatThreadView;
  windowState: DockedWindowState;
  currentUserId: string;
  role: 'dosen' | 'mahasiswa';
  online: boolean;
  draft: ThreadDraft;
  typingUsers: TypingUser[];
  sending: boolean;
  sendError: unknown | null;
  sendCooldownMs: number;
  onToggleMinimize: () => void;
  onToggleExpand: () => void;
  onClose: () => void;
  onDraftChange: (next: ThreadDraft) => void;
  onTypingChange: (isTyping: boolean) => void;
  onSend: () => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onOpenLightbox: (att: ChatAttachment) => void;
  onOpenCourse: (courseId: string) => void;
  onToastError: (msg: string) => void;
}

export const LinkedInChatWindow: React.FC<LinkedInChatWindowProps> = ({
  thread,
  windowState,
  currentUserId,
  role,
  online,
  draft,
  typingUsers,
  sending,
  sendError,
  sendCooldownMs,
  onToggleMinimize,
  onToggleExpand,
  onClose,
  onDraftChange,
  onTypingChange,
  onSend,
  onToggleReaction,
  onOpenLightbox,
  onOpenCourse,
  onToastError,
}) => {
  const t = useT();
  const { reducedMotion } = useMotionPreference();
  const { minimized, expanded } = windowState;

  const targetWidth = minimized ? 248 : expanded ? 440 : 328;
  const targetHeight = minimized ? 48 : expanded ? 560 : 456;

  return (
    <motion.section
      layout={reducedMotion ? false : 'position'}
      aria-label={t('chat.window.label', { title: thread.title })}
      initial={
        reducedMotion
          ? { opacity: 0 }
          : { opacity: 0, y: 28, scale: 0.96, width: targetWidth, height: targetHeight }
      }
      animate={{
        opacity: 1,
        y: 0,
        scale: 1,
        width: targetWidth,
        height: targetHeight,
      }}
      exit={
        reducedMotion
          ? { opacity: 0 }
          : { opacity: 0, y: 24, scale: 0.96 }
      }
      transition={
        reducedMotion
          ? { duration: 0.08, ease: 'linear' }
          : {
              ...IMESSAGE_WINDOW_SPRING,
              opacity: { duration: 0.16 },
            }
      }
      style={{ transformOrigin: 'bottom center' }}
      className="pointer-events-auto max-h-[calc(100vh-5.5rem-var(--impersonation-bar-h))] bg-[var(--bg-surface)] border border-b-0 border-[var(--border-subtle)] rounded-t-xl shadow-lg flex flex-col overflow-hidden"
    >
      {/* Docked Window Header */}
      <div
        className={`px-3 ${
          minimized ? 'h-[48px]' : 'py-2'
        } bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0`}
      >
        <button
          type="button"
          onClick={onToggleMinimize}
          aria-expanded={!minimized}
          aria-label={
            minimized
              ? t('chat.window.openThread', { title: thread.title })
              : t('chat.window.minimizeThread', { title: thread.title })
          }
          className={`flex-1 min-w-0 flex items-center gap-2 text-left rounded-lg py-0.5 -ml-0.5 pl-0.5 hover:bg-[var(--bg-surface-2)]/70 transition-colors ${FOCUS_RING}`}
        >
          <span
            className={`relative w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0 ${
              thread.kind === 'guest'
                ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
            }`}
          >
            {thread.kind === 'course' ? (
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
            ) : thread.kind === 'guest' ? (
              <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              getInitials(thread.title)
            )}
            {online && (
              <span
                className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[var(--semantic-success-solid)] ring-2 ring-[var(--bg-surface)]"
                title={t('chat.presence.activeNow')}
              />
            )}
          </span>

          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="text-[12.5px] font-semibold text-[var(--text-ink)] truncate">
                {thread.title}
              </span>
              {minimized && thread.unreadCount > 0 && (
                <CountBadgePop
                  count={thread.unreadCount}
                  className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand-action)] text-[var(--on-brand)] font-mono-tabular text-[10px] font-semibold inline-flex items-center justify-center shrink-0"
                >
                  {thread.unreadCount > 9 ? '9+' : thread.unreadCount}
                </CountBadgePop>
              )}
            </span>
            {!minimized && (
              <span className="block text-[10.5px] text-[var(--text-ink-3)] truncate">
                {typingUsers.length > 0
                  ? t('chat.presence.typing')
                  : online
                  ? t('chat.presence.activeSubtitle', { subtitle: thread.subtitle })
                  : thread.subtitle}
              </span>
            )}
          </span>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          {!minimized && (
            <button
              type="button"
              onClick={onToggleExpand}
              title={expanded ? t('chat.window.shrink') : t('chat.window.expand')}
              aria-label={
                expanded
                  ? t('chat.window.shrinkThread', { title: thread.title })
                  : t('chat.window.expandThread', { title: thread.title })
              }
              className={`w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors ${FOCUS_RING}`}
            >
              {expanded ? (
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMinimize}
            title={minimized ? t('chat.window.open') : t('chat.window.minimize')}
            aria-label={
            minimized
              ? t('chat.window.openThread', { title: thread.title })
              : t('chat.window.minimizeThread', { title: thread.title })
          }
            className={`w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors ${FOCUS_RING}`}
          >
            <motion.span
              animate={{ rotate: minimized ? 0 : 180 }}
              transition={reducedMotion ? { duration: 0.08 } : IMESSAGE_MICRO_SPRING}
              className="inline-flex items-center justify-center"
            >
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            </motion.span>
          </button>
          <button
            type="button"
            onClick={onClose}
            title={t('chat.window.close')}
            aria-label={t('chat.window.closeThread', { title: thread.title })}
            className={`w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors ${FOCUS_RING}`}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Body (hidden while minimized) */}
      <AnimatePresence initial={false}>
        {!minimized && (
          <motion.div
            key="window-body"
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0.06 : 0.14 }}
            className="flex-1 min-h-0 flex flex-col"
          >
            <ChatConversationBody
              thread={thread}
              currentUserId={currentUserId}
              role={role}
              draft={draft}
              typingUsers={typingUsers}
              sending={sending}
              sendError={sendError}
              sendCooldownMs={sendCooldownMs}
              onDraftChange={onDraftChange}
              onTypingChange={onTypingChange}
              onSend={onSend}
              onToggleReaction={onToggleReaction}
              onOpenLightbox={onOpenLightbox}
              onOpenCourse={onOpenCourse}
              onToastError={onToastError}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
};
