import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCheck,
  Clock,
  Download,
  FileText,
  Paperclip,
  Send,
  Smile,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import type { ChatAttachment, ChatThreadView } from '../../data/api';
import { useMotionPreference } from '../../context/MotionContext';
import { useT } from '../../i18n';
import { formatRetryAfter, getErrorCopy } from '../states';
import {
  AnimatedAccordion,
  AnimatedPopover,
  ChatBubbleMotion,
  ChatDeliveryStatus,
  ChatJumpToLatestPill,
  ChatTypingWave,
  ErrorShake,
  IMESSAGE_MICRO_SPRING,
} from '../motion';
import {
  computeUnseenDelta,
  isNearScrollBottom,
  shouldAnimateAppendedMessage,
} from '../../shared/chatMotionHelpers';
import {
  ALLOWED_FILE_MIMES,
  EMOJI_GROUPS,
  FOCUS_RING,
  MAX_FILE_BYTES,
  QUICK_REACTIONS,
  ThreadDraft,
  TypingUser,
  formatFileSize,
  formatIndonesianChatTime,
  formatTypingSummary,
  hasOtherUserReadMessage,
  isSafeDownloadableAttachment,
  isSafeImageAttachment,
} from './chatShared';

interface ChatConversationBodyProps {
  thread: ChatThreadView;
  currentUserId: string;
  role: 'dosen' | 'mahasiswa';
  mobile?: boolean;
  draft: ThreadDraft;
  typingUsers: TypingUser[];
  sending: boolean;
  sendError: unknown | null;
  sendCooldownMs: number;
  onDraftChange: (next: ThreadDraft) => void;
  onTypingChange: (isTyping: boolean) => void;
  onSend: () => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onOpenLightbox: (att: ChatAttachment) => void;
  onOpenCourse: (courseId: string) => void;
  onToastError: (msg: string) => void;
}

export const ChatConversationBody: React.FC<ChatConversationBodyProps> = ({
  thread,
  currentUserId,
  role,
  mobile = false,
  draft,
  typingUsers,
  sending,
  sendError,
  sendCooldownMs,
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
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [emojiGroupId, setEmojiGroupId] = useState(EMOJI_GROUPS[0].id);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [unseenCount, setUnseenCount] = useState(0);
  const [sendPulse, setSendPulse] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const emojiContainerRef = useRef<HTMLDivElement | null>(null);
  const typingStopTimerRef = useRef<number | null>(null);

  // History hydration guard: messages present when thread opens do not replay pop-in
  const hydratedThreadIdRef = useRef<string>(thread.id);
  const hydratedIdsRef = useRef<Set<string>>(new Set(thread.messages.map((m) => m.id)));
  const prevMsgCountRef = useRef<number>(thread.messages.length);
  const isAtBottomRef = useRef<boolean>(true);

  if (hydratedThreadIdRef.current !== thread.id) {
    hydratedThreadIdRef.current = thread.id;
    hydratedIdsRef.current = new Set(thread.messages.map((m) => m.id));
    prevMsgCountRef.current = thread.messages.length;
  }

  const scrollToBottom = useCallback(
    (behavior: ScrollBehavior = 'smooth') => {
      const effectiveBehavior: ScrollBehavior = reducedMotion ? 'auto' : behavior;
      messagesEndRef.current?.scrollIntoView({ behavior: effectiveBehavior, block: 'end' });
      isAtBottomRef.current = true;
      setIsAtBottom(true);
      setUnseenCount(0);
    },
    [reducedMotion]
  );

  const handleStreamScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const nearBottom = isNearScrollBottom({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    });
    isAtBottomRef.current = nearBottom;
    setIsAtBottom(nearBottom);
    if (nearBottom) {
      setUnseenCount(0);
    }
  }, []);

  // Snap to bottom on initial thread open or thread switch
  useEffect(() => {
    isAtBottomRef.current = true;
    setIsAtBottom(true);
    setUnseenCount(0);
    messagesEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [thread.id]);

  // Smart scroll pinning when new messages or typing indicators arrive
  useEffect(() => {
    const prevCount = prevMsgCountRef.current;
    const nextCount = thread.messages.length;
    prevMsgCountRef.current = nextCount;

    const latestMsg = nextCount > 0 ? thread.messages[nextCount - 1] : null;
    const isOwnLatest = Boolean(latestMsg && latestMsg.senderId === currentUserId);

    if (nextCount > prevCount) {
      if (isAtBottomRef.current || isOwnLatest) {
        scrollToBottom('smooth');
      } else {
        const delta = computeUnseenDelta(prevCount, nextCount, false, false);
        if (delta > 0) {
          setUnseenCount((prev) => prev + delta);
        }
      }
    } else if (typingUsers.length > 0 && isAtBottomRef.current) {
      scrollToBottom('smooth');
    }
  }, [thread.messages, typingUsers.length, currentUserId, scrollToBottom]);

  useEffect(() => {
    if (!emojiPickerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (emojiContainerRef.current && !emojiContainerRef.current.contains(e.target as Node)) {
        setEmojiPickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEmojiPickerOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [emojiPickerOpen]);

  useEffect(() => {
    return () => {
      if (typingStopTimerRef.current !== null) {
        window.clearTimeout(typingStopTimerRef.current);
      }
    };
  }, []);

  const handleInputChange = (value: string) => {
    onDraftChange({ ...draft, body: value });
    if (value.trim().length > 0) {
      onTypingChange(true);
      if (typingStopTimerRef.current !== null) {
        window.clearTimeout(typingStopTimerRef.current);
      }
      typingStopTimerRef.current = window.setTimeout(() => {
        onTypingChange(false);
      }, 2400);
    } else {
      onTypingChange(false);
    }
  };

  const handleInsertEmoji = (emoji: string) => {
    const input = inputRef.current;
    const current = draft.body;
    if (input && typeof input.selectionStart === 'number' && typeof input.selectionEnd === 'number') {
      const start = input.selectionStart;
      const end = input.selectionEnd;
      const nextBody = current.slice(0, start) + emoji + current.slice(end);
      onDraftChange({ ...draft, body: nextBody });
      window.requestAnimationFrame(() => {
        input.focus();
        const pos = start + emoji.length;
        input.setSelectionRange(pos, pos);
      });
    } else {
      onDraftChange({ ...draft, body: `${current}${emoji}` });
      inputRef.current?.focus();
    }
    setEmojiPickerOpen(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const mime = file.type.toLowerCase();
    if (!ALLOWED_FILE_MIMES.has(mime)) {
      onToastError(t('chat.file.unsupported'));
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      onToastError(t('chat.file.tooLarge'));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      onDraftChange({
        ...draft,
        attachment: {
          name: file.name,
          mimeType: mime,
          sizeLabel: formatFileSize(file.size),
          dataUrl: reader.result,
        },
      });
    };
    reader.readAsDataURL(file);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (typingStopTimerRef.current !== null) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    onTypingChange(false);
    setSendPulse((n) => n + 1);
    onSend();
  };

  const showLecturerActions = role === 'dosen' && thread.kind === 'dm' && Boolean(thread.courseId);
  const lastOwnMsgId = [...thread.messages]
    .reverse()
    .find((m) => m.senderId === currentUserId)?.id;

  const activeEmojiGroup =
    EMOJI_GROUPS.find((g) => g.id === emojiGroupId) ?? EMOJI_GROUPS[0];

  const iconBtnSize = mobile ? 'min-w-[44px] min-h-[44px]' : 'w-8 h-8';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg-canvas)]">
      {/* Lecturer Quick Actions Bar */}
      {showLecturerActions && thread.courseId && (
        <div className="px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenCourse(thread.courseId!)}
            className={`inline-flex items-center gap-1.5 px-2.5 ${
              mobile ? 'min-h-[38px]' : 'py-1'
            } rounded-lg text-[11.5px] font-medium text-[var(--text-ink-2)] bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] transition-colors whitespace-nowrap ${FOCUS_RING}`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
            <span>{t('chat.openClass')}</span>
          </button>
        </div>
      )}

      {/* Messages Stream + Floating Jump-to-Latest Pill */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <div
          ref={scrollContainerRef}
          onScroll={handleStreamScroll}
          className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3"
        >
        {thread.messages.length === 0 ? (
          <div className="py-10 text-center space-y-1">
            <p className="text-xs font-semibold text-[var(--text-ink-2)]">{t('chat.empty.title')}</p>
            <p className="text-[11px] text-[var(--text-ink-3)] max-w-[240px] mx-auto">
              {t('chat.empty.body')}
            </p>
          </div>
        ) : (
          thread.messages.map((msg) => {
            const isOwn = msg.senderId === currentUserId;
            const animateIn = shouldAnimateAppendedMessage(msg.id, hydratedIdsRef.current);
            const imgAtt = isSafeImageAttachment(msg.attachment) ? msg.attachment : undefined;
            const docAtt =
              !imgAtt && isSafeDownloadableAttachment(msg.attachment)
                ? msg.attachment
                : undefined;
            const reactionEntries = Object.entries(msg.reactions ?? {}).filter(
              ([, users]) => Array.isArray(users) && users.length > 0
            );
            const isReadByOther = isOwn && hasOtherUserReadMessage(thread, msg, currentUserId);
            const isLastOwn = isOwn && msg.id === lastOwnMsgId;
            const reactionPickerVisible = activeReactionMsgId === msg.id;

            return (
              <ChatBubbleMotion
                key={msg.id}
                origin={isOwn ? 'own' : 'incoming'}
                animateOnMount={animateIn}
                className={`group flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
              >
                {/* Quiet Unboxed Sender + Timestamp Header */}
                <div className="flex items-center gap-1.5 mb-1 px-1 text-[10.5px] text-[var(--text-ink-3)]">
                  {!isOwn && (
                    <span className="font-semibold text-[var(--text-ink-2)]">
                      {msg.senderName}
                    </span>
                  )}
                  {!isOwn && msg.senderRole === 'admin' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[var(--brand-text)]">{t('chat.sender.admin')}</span>
                    </>
                  )}
                  {!isOwn && msg.senderRole === 'dosen' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[var(--brand-text)]">{t('chat.sender.lecturer')}</span>
                    </>
                  )}
                  {!isOwn && msg.senderRole === 'guest' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[var(--semantic-warning)]">{t('chat.sender.guest')}</span>
                    </>
                  )}
                  <span className="font-mono-tabular">
                    {formatIndonesianChatTime(msg.createdAt)}
                  </span>
                </div>

                {/* Bubble + Inline Quick-Reaction Trigger */}
                <div
                  className={`relative flex items-center gap-1.5 max-w-[88%] ${
                    isOwn ? 'flex-row-reverse' : 'flex-row'
                  }`}
                >
                  <div
                    onClick={() => {
                      if (mobile) {
                        setActiveReactionMsgId((prev) => (prev === msg.id ? null : msg.id));
                      }
                    }}
                    className={`rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed space-y-2 ${
                      isOwn
                        ? 'bg-[var(--brand-action)] text-[var(--on-brand)] rounded-br-sm'
                        : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink)] rounded-bl-sm'
                    }`}
                  >
                    {msg.body && <p className="whitespace-pre-wrap break-words">{msg.body}</p>}

                    {imgAtt && (
                      <div className="space-y-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenLightbox(imgAtt);
                          }}
                          className={`block rounded-xl overflow-hidden border border-[var(--border-subtle)] ${FOCUS_RING}`}
                        >
                          <img
                            src={imgAtt.dataUrl}
                            alt={imgAtt.name}
                            className="max-h-44 max-w-full object-cover"
                          />
                        </button>
                        <div className="flex items-center justify-between gap-2 text-[10.5px] opacity-85">
                          <span className="truncate">{imgAtt.name}</span>
                          <a
                            href={imgAtt.dataUrl}
                            download={imgAtt.name}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 underline shrink-0"
                          >
                            <Download className="w-3 h-3" aria-hidden="true" />
                            <span>{t('chat.saveImage')}</span>
                          </a>
                        </div>
                      </div>
                    )}

                    {docAtt && (
                      <a
                        href={docAtt.dataUrl}
                        download={docAtt.name}
                        onClick={(e) => e.stopPropagation()}
                        className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl border transition-colors ${
                          isOwn
                            ? 'bg-[var(--on-brand)]/15 border-[var(--on-brand)]/25 text-[var(--on-brand)] hover:bg-[var(--on-brand)]/20'
                            : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]'
                        }`}
                      >
                        <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[11.5px] font-medium truncate">
                            {docAtt.name}
                          </span>
                          <span className="block text-[10px] font-mono-tabular opacity-75">
                            {docAtt.sizeLabel}
                          </span>
                        </span>
                        <Download className="w-3.5 h-3.5 shrink-0 opacity-80" aria-hidden="true" />
                      </a>
                    )}
                  </div>

                  {/* Quick Reaction Trigger (Desktop hover/focus or Mobile tap) */}
                  <button
                    type="button"
                    onClick={() =>
                      setActiveReactionMsgId((prev) => (prev === msg.id ? null : msg.id))
                    }
                    aria-label={t('chat.react.aria')}
                    title={t('chat.react.title')}
                    className={`shrink-0 ${
                      mobile ? 'w-9 h-9' : 'w-7 h-7'
                    } rounded-full inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-opacity ${
                      reactionPickerVisible
                        ? 'opacity-100 bg-[var(--bg-surface-2)] text-[var(--text-ink)]'
                        : mobile
                        ? 'opacity-65'
                        : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
                    } ${FOCUS_RING}`}
                  >
                    <Smile className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>

                {/* Inline Quick Reactions Bar */}
                <AnimatedPopover
                  open={reactionPickerVisible}
                  placement={isOwn ? 'bottom-right' : 'bottom-left'}
                  className="mt-1 inline-flex"
                >
                  <div
                    role="toolbar"
                    aria-label={t('chat.react.quickToolbar')}
                    className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm"
                  >
                    {QUICK_REACTIONS.map((emoji) => {
                      const reacted = (msg.reactions?.[emoji] ?? []).includes(currentUserId);
                      return (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            onToggleReaction(msg.id, emoji);
                            setActiveReactionMsgId(null);
                          }}
                          aria-label={t('chat.react.emoji', { emoji })}
                          aria-pressed={reacted}
                          className={`${
                            mobile ? 'w-9 h-9 text-base' : 'w-7 h-7 text-sm'
                          } rounded-full inline-flex items-center justify-center transition-transform hover:scale-110 active:scale-95 ${
                            reacted
                              ? 'bg-[var(--brand-tint)]'
                              : 'hover:bg-[var(--bg-surface-2)]'
                          } ${FOCUS_RING}`}
                        >
                          {emoji}
                        </button>
                      );
                    })}
                  </div>
                </AnimatedPopover>

                {/* Existing Reaction Counts */}
                {reactionEntries.length > 0 && (
                  <div className="mt-1 flex flex-wrap items-center gap-1 px-0.5">
                    {reactionEntries.map(([emoji, users]) => {
                      const reactedByMe = users.includes(currentUserId);
                      return (
                        <motion.button
                          key={emoji}
                          type="button"
                          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.72 }}
                          animate={{ opacity: 1, scale: 1 }}
                          whileTap={reducedMotion ? undefined : { scale: 0.9 }}
                          transition={reducedMotion ? { duration: 0.08 } : IMESSAGE_MICRO_SPRING}
                          onClick={() => onToggleReaction(msg.id, emoji)}
                          aria-label={t('chat.react.emojiCount', { emoji, count: users.length })}
                          aria-pressed={reactedByMe}
                          className={`inline-flex items-center gap-1 px-2 ${
                            mobile ? 'min-h-[30px]' : 'py-0.5'
                          } rounded-full border text-[11px] transition-colors ${
                            reactedByMe
                              ? 'bg-[var(--brand-tint-soft)] border-[var(--brand-action)]/40 text-[var(--brand-text)] font-semibold'
                              : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                          } ${FOCUS_RING}`}
                        >
                          <span>{emoji}</span>
                          <span className="font-mono-tabular text-[10.5px]">{users.length}</span>
                        </motion.button>
                      );
                    })}
                  </div>
                )}

                {/* Read Receipt on Own Messages */}
                {isOwn && (
                  <ChatDeliveryStatus
                    statusKey={`${isReadByOther ? 'read' : 'sent'}-${isLastOwn ? 'last' : 'older'}`}
                    className="mt-0.5 px-1 flex items-center gap-1 text-[10px] text-[var(--text-ink-3)]"
                  >
                    {isReadByOther ? (
                      <>
                        <CheckCheck
                          className="w-3.5 h-3.5 text-[var(--brand-text)]"
                          aria-hidden="true"
                        />
                        {isLastOwn && (
                          <span className="font-medium text-[var(--brand-text)]">{t('chat.receipt.read')}</span>
                        )}
                      </>
                    ) : (
                      <>
                        <Check className="w-3 h-3 text-[var(--text-ink-3)]" aria-hidden="true" />
                        {isLastOwn && <span>{t('chat.receipt.sent')}</span>}
                      </>
                    )}
                  </ChatDeliveryStatus>
                )}
              </ChatBubbleMotion>
            );
          })
        )}

        {/* Real-Time iMessage Typing Indicator Wave */}
        <ChatTypingWave
          open={typingUsers.length > 0}
          label={typingUsers.length > 0 ? formatTypingSummary(typingUsers) : undefined}
          className="px-0.5 pt-0.5"
        />

        <div ref={messagesEndRef} />
        </div>

        {/* Floating Jump-to-Latest Pill */}
        <ChatJumpToLatestPill
          visible={!isAtBottom && thread.messages.length > 0}
          unseenCount={unseenCount}
          label={t('chat.jumpToLatest')}
          unseenLabel={t('chat.jumpToLatestCount', { count: unseenCount })}
          onClick={() => scrollToBottom('smooth')}
        />
      </div>

      {/* Pending Attachment Preview */}
      <AnimatedAccordion open={Boolean(draft.attachment)} className="shrink-0">
        {draft.attachment && (
          <div className="px-3 py-2 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {isSafeImageAttachment(draft.attachment) ? (
                <img
                  src={draft.attachment.dataUrl}
                  alt={draft.attachment.name}
                  className="w-9 h-9 rounded-lg object-cover border border-[var(--border-subtle)] shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4 text-[var(--text-ink-2)]" aria-hidden="true" />
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--text-ink)] truncate">
                  {draft.attachment.name}
                </p>
                <p className="text-[10.5px] font-mono-tabular text-[var(--text-ink-3)]">
                  {draft.attachment.sizeLabel}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onDraftChange({ ...draft, attachment: null })}
              aria-label={t('chat.attachment.remove')}
              className={`w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0 ${FOCUS_RING}`}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </AnimatedAccordion>

      {/* Send Rate-Limit / Error Banner */}
      <AnimatedAccordion open={sendCooldownMs > 0 || Boolean(sendError)} className="shrink-0">
        {(sendCooldownMs > 0 || Boolean(sendError)) && (
          <ErrorShake triggerKey={sendError ? String(sendError) : sendCooldownMs > 0 ? 'cooldown' : null}>
            <div
              role="alert"
              className="px-3 py-1.5 bg-[var(--semantic-warning-tint)] border-t border-[var(--semantic-warning)]/25 flex items-center justify-between gap-2 text-[11px] text-[var(--semantic-warning)]"
            >
              <span className="flex items-center gap-1.5 min-w-0 truncate">
                {sendCooldownMs > 0 ? (
                  <>
                    <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {t('chat.rateLimited', { duration: formatRetryAfter(sendCooldownMs, t) })}
                    </span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{getErrorCopy(sendError, t('chat.sendContext')).description}</span>
                  </>
                )}
              </span>
            </div>
          </ErrorShake>
        )}
      </AnimatedAccordion>

      {/* Composer */}
      <form
        onSubmit={handleFormSubmit}
        className={`relative px-2.5 ${
          mobile ? 'py-2.5 pb-safe' : 'py-2'
        } bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] flex items-center gap-1.5 shrink-0`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,text/plain,text/csv"
          onChange={handleFileChange}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          title={t('chat.attach.labelMax')}
          aria-label={t('chat.attach.label')}
          className={`${iconBtnSize} rounded-xl inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0 ${FOCUS_RING}`}
        >
          <Paperclip className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* Emoji Picker Trigger + Popover */}
        <div ref={emojiContainerRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setEmojiPickerOpen((v) => !v)}
            title={t('chat.emoji.pick')}
            aria-label={t('chat.emoji.pick')}
            aria-expanded={emojiPickerOpen}
            className={`${iconBtnSize} rounded-xl inline-flex items-center justify-center transition-colors ${
              emojiPickerOpen
                ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
            } ${FOCUS_RING}`}
          >
            <Smile className="w-4 h-4" aria-hidden="true" />
          </button>

          <AnimatedPopover
            open={emojiPickerOpen}
            placement="top-left"
            role="dialog"
            ariaLabel={t('chat.emoji.pickerLabel')}
            className={`absolute bottom-full mb-2 left-0 z-50 ${
              mobile ? 'w-[272px]' : 'w-[252px]'
            } rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl overflow-hidden`}
          >
            <div className="px-2 pt-2 pb-1.5 border-b border-[var(--border-subtle)] flex items-center gap-1">
              {EMOJI_GROUPS.map((group) => {
                const active = group.id === activeEmojiGroup.id;
                return (
                  <button
                    key={group.id}
                    type="button"
                    onClick={() => setEmojiGroupId(group.id)}
                    className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                        : 'text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
                    } ${FOCUS_RING}`}
                  >
                    {t(group.labelKey)}
                  </button>
                );
              })}
            </div>
            <div className="p-2 grid grid-cols-6 gap-1">
              {activeEmojiGroup.emojis.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => handleInsertEmoji(emoji)}
                  aria-label={t('chat.emoji.insert', { emoji })}
                  className={`${
                    mobile ? 'h-10 text-lg' : 'h-8 text-base'
                  } rounded-lg inline-flex items-center justify-center hover:bg-[var(--bg-surface-2)] active:scale-95 transition-transform ${FOCUS_RING}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </AnimatedPopover>
        </div>

        <input
          ref={inputRef}
          type="text"
          value={draft.body}
          onChange={(e) => handleInputChange(e.target.value)}
          placeholder={t('chat.input.placeholder')}
          aria-label={t('chat.input.label')}
          className={`flex-1 min-w-0 ${
            mobile ? 'min-h-[44px] text-sm' : 'h-9 text-[12.5px]'
          } px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:bg-[var(--bg-surface)] ${FOCUS_RING}`}
        />

        <motion.button
          type="submit"
          whileTap={reducedMotion ? undefined : { scale: 0.9 }}
          transition={IMESSAGE_MICRO_SPRING}
          disabled={sending || sendCooldownMs > 0 || (!draft.body.trim() && !draft.attachment)}
          aria-label={t('chat.send')}
          className={`${
            mobile ? 'min-w-[44px] min-h-[44px]' : 'w-9 h-9'
          } rounded-xl btn-brand inline-flex items-center justify-center disabled:opacity-40 transition-colors shrink-0 ${FOCUS_RING}`}
        >
          <motion.span
            key={sendPulse}
            initial={sendPulse > 0 && !reducedMotion ? { y: 3, scale: 0.85 } : false}
            animate={{ y: 0, scale: 1 }}
            transition={IMESSAGE_MICRO_SPRING}
            className="inline-flex items-center justify-center"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
          </motion.span>
        </motion.button>
      </form>
    </div>
  );
};
