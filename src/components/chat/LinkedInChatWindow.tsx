import React from 'react';
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import type { ChatAttachment, ChatThreadView } from '../../data/api';
import { ChatConversationBody } from './ChatConversationBody';
import {
  DockedWindowState,
  FOCUS_RING,
  ResetBannerState,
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
  issuingReset: boolean;
  resetBanner: ResetBannerState | null;
  onToggleMinimize: () => void;
  onToggleExpand: () => void;
  onClose: () => void;
  onDraftChange: (next: ThreadDraft) => void;
  onTypingChange: (isTyping: boolean) => void;
  onSend: () => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onOpenLightbox: (att: ChatAttachment) => void;
  onIssueResetLink: () => void;
  onCopyResetLink: () => void;
  onSendResetInChat: () => void;
  onDismissResetBanner: () => void;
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
  issuingReset,
  resetBanner,
  onToggleMinimize,
  onToggleExpand,
  onClose,
  onDraftChange,
  onTypingChange,
  onSend,
  onToggleReaction,
  onOpenLightbox,
  onIssueResetLink,
  onCopyResetLink,
  onSendResetInChat,
  onDismissResetBanner,
  onOpenCourse,
  onToastError,
}) => {
  const { minimized, expanded } = windowState;

  const sizeClasses = minimized
    ? 'w-[248px] h-[48px]'
    : expanded
    ? 'w-[440px] h-[560px] max-h-[calc(100vh-5.5rem)]'
    : 'w-[328px] h-[456px] max-h-[calc(100vh-5.5rem)]';

  return (
    <section
      aria-label={`Percakapan dengan ${thread.title}`}
      className={`pointer-events-auto ${sizeClasses} bg-[var(--bg-surface)] border border-b-0 border-[var(--border-subtle)] rounded-t-xl shadow-lg flex flex-col overflow-hidden transition-[opacity,transform] duration-150`}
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
          aria-label={minimized ? `Buka obrolan ${thread.title}` : `Minimalkan obrolan ${thread.title}`}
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
                title="Aktif sekarang"
              />
            )}
          </span>

          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1.5 min-w-0">
              <span className="text-[12.5px] font-semibold text-[var(--text-ink)] truncate">
                {thread.title}
              </span>
              {minimized && thread.unreadCount > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand-action)] text-[var(--on-brand)] font-mono-tabular text-[10px] font-semibold inline-flex items-center justify-center shrink-0">
                  {thread.unreadCount > 9 ? '9+' : thread.unreadCount}
                </span>
              )}
            </span>
            {!minimized && (
              <span className="block text-[10.5px] text-[var(--text-ink-3)] truncate">
                {typingUsers.length > 0
                  ? 'Sedang mengetik…'
                  : online
                  ? `Aktif · ${thread.subtitle}`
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
              title={expanded ? 'Perkecil jendela' : 'Perluas jendela'}
              aria-label={expanded ? `Perkecil obrolan ${thread.title}` : `Perluas obrolan ${thread.title}`}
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
            title={minimized ? 'Buka jendela' : 'Minimalkan jendela'}
            aria-label={minimized ? `Buka obrolan ${thread.title}` : `Minimalkan obrolan ${thread.title}`}
            className={`w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors ${FOCUS_RING}`}
          >
            {minimized ? (
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Tutup obrolan"
            aria-label={`Tutup obrolan ${thread.title}`}
            className={`w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors ${FOCUS_RING}`}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Body (hidden while minimized) */}
      {!minimized && (
        <ChatConversationBody
          thread={thread}
          currentUserId={currentUserId}
          role={role}
          draft={draft}
          typingUsers={typingUsers}
          sending={sending}
          sendError={sendError}
          sendCooldownMs={sendCooldownMs}
          issuingReset={issuingReset}
          resetBanner={resetBanner}
          onDraftChange={onDraftChange}
          onTypingChange={onTypingChange}
          onSend={onSend}
          onToggleReaction={onToggleReaction}
          onOpenLightbox={onOpenLightbox}
          onIssueResetLink={onIssueResetLink}
          onCopyResetLink={onCopyResetLink}
          onSendResetInChat={onSendResetInChat}
          onDismissResetBanner={onDismissResetBanner}
          onOpenCourse={onOpenCourse}
          onToastError={onToastError}
        />
      )}
    </section>
  );
};
