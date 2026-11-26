import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  FileText,
  KeyRound,
  Paperclip,
  Send,
  Smile,
  X,
} from 'lucide-react';
import type { ChatAttachment, ChatThreadView } from '../../data/api';
import { formatRetryAfterIndonesian, getErrorCopy } from '../states';
import {
  ALLOWED_FILE_MIMES,
  EMOJI_GROUPS,
  FOCUS_RING,
  MAX_FILE_BYTES,
  QUICK_REACTIONS,
  ResetBannerState,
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
  issuingReset: boolean;
  resetBanner: ResetBannerState | null;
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
  issuingReset,
  resetBanner,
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
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [emojiGroupId, setEmojiGroupId] = useState(EMOJI_GROUPS[0].id);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const emojiContainerRef = useRef<HTMLDivElement | null>(null);
  const typingStopTimerRef = useRef<number | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [thread.id, thread.messages.length, typingUsers.length]);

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
      onToastError('Format didukung: PNG, JPG, WebP, GIF, PDF, TXT, atau CSV.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      onToastError('Ukuran lampiran melebihi batas maksimum 5 MB.');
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
    onSend();
  };

  const showLecturerActions = role === 'dosen' && thread.kind === 'dm';
  const lastOwnMsgId = [...thread.messages]
    .reverse()
    .find((m) => m.senderId === currentUserId)?.id;

  const activeEmojiGroup =
    EMOJI_GROUPS.find((g) => g.id === emojiGroupId) ?? EMOJI_GROUPS[0];

  const iconBtnSize = mobile ? 'min-w-[44px] min-h-[44px]' : 'w-8 h-8';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--bg-canvas)]">
      {/* Lecturer Quick Actions Bar */}
      {showLecturerActions && (
        <div className="px-3 py-2 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={issuingReset}
            onClick={onIssueResetLink}
            className={`inline-flex items-center gap-1.5 px-2.5 ${
              mobile ? 'min-h-[38px]' : 'py-1'
            } rounded-lg text-[11.5px] font-medium text-[var(--brand-text)] bg-[var(--brand-tint-soft)] hover:bg-[var(--brand-tint)] disabled:opacity-50 transition-colors whitespace-nowrap ${FOCUS_RING}`}
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{issuingReset ? 'Membuat tautan…' : 'Kirim Tautan Reset'}</span>
          </button>
          {thread.courseId && (
            <button
              type="button"
              onClick={() => onOpenCourse(thread.courseId!)}
              className={`inline-flex items-center gap-1.5 px-2.5 ${
                mobile ? 'min-h-[38px]' : 'py-1'
              } rounded-lg text-[11.5px] font-medium text-[var(--text-ink-2)] bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] transition-colors whitespace-nowrap ${FOCUS_RING}`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
              <span>Buka Kelas</span>
            </button>
          )}
        </div>
      )}

      {/* Issued One-Time Reset Link Banner */}
      {resetBanner && resetBanner.threadId === thread.id && (
        <div className="mx-3 mt-2.5 p-2.5 rounded-xl bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 space-y-2 shrink-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11.5px] font-semibold text-[var(--semantic-success)]">
                Tautan reset {resetBanner.expiresInMinutes} menit siap untuk {resetBanner.studentName}
              </p>
              <p className="text-[10.5px] font-mono-tabular text-[var(--semantic-success)] truncate mt-0.5">
                Token: {resetBanner.token}
              </p>
            </div>
            <button
              type="button"
              onClick={onDismissResetBanner}
              aria-label="Tutup pemberitahuan tautan reset"
              className={`p-1 rounded-lg text-[var(--semantic-success)]/80 hover:text-[var(--semantic-success)] ${FOCUS_RING}`}
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onCopyResetLink}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--semantic-success)]/30 text-[11px] font-medium text-[var(--semantic-success)] hover:bg-[var(--semantic-success-tint)]/50 ${FOCUS_RING}`}
            >
              {resetBanner.copied ? (
                <Check className="w-3 h-3 text-[var(--semantic-success)]" aria-hidden="true" />
              ) : (
                <Copy className="w-3 h-3" aria-hidden="true" />
              )}
              <span>{resetBanner.copied ? 'Disalin' : 'Salin Tautan'}</span>
            </button>
            <button
              type="button"
              disabled={resetBanner.sentInChat}
              onClick={onSendResetInChat}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--semantic-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 text-[var(--on-success-solid)] text-[11px] font-medium ${FOCUS_RING}`}
            >
              <Send className="w-3 h-3" aria-hidden="true" />
              <span>{resetBanner.sentInChat ? 'Terkirim di Chat' : 'Kirim ke Chat'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Messages Stream */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
        {thread.messages.length === 0 ? (
          <div className="py-10 text-center space-y-1">
            <p className="text-xs font-semibold text-[var(--text-ink-2)]">Mulai percakapan</p>
            <p className="text-[11px] text-[var(--text-ink-3)] max-w-[240px] mx-auto">
              Pesan tersinkronisasi secara real-time antara dosen dan mahasiswa.
            </p>
          </div>
        ) : (
          thread.messages.map((msg) => {
            const isOwn = msg.senderId === currentUserId;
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
              <div
                key={msg.id}
                className={`group flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
              >
                {/* Quiet Unboxed Sender + Timestamp Header */}
                <div className="flex items-center gap-1.5 mb-1 px-1 text-[10.5px] text-[var(--text-ink-3)]">
                  {!isOwn && (
                    <span className="font-semibold text-[var(--text-ink-2)]">
                      {msg.senderName}
                    </span>
                  )}
                  {!isOwn && msg.senderRole === 'dosen' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[var(--brand-text)]">Dosen</span>
                    </>
                  )}
                  {!isOwn && msg.senderRole === 'guest' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[var(--semantic-warning)]">Tamu</span>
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
                            <span>Simpan</span>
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
                    aria-label="Beri reaksi pada pesan"
                    title="Beri reaksi"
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
                {reactionPickerVisible && (
                  <div
                    role="toolbar"
                    aria-label="Pilih reaksi cepat"
                    className="mt-1 inline-flex items-center gap-0.5 px-1.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-sm"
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
                          aria-label={`Reaksi ${emoji}`}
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
                )}

                {/* Existing Reaction Counts */}
                {reactionEntries.length > 0 && (
                  <div className="mt-1 flex flex-wrap items-center gap-1 px-0.5">
                    {reactionEntries.map(([emoji, users]) => {
                      const reactedByMe = users.includes(currentUserId);
                      return (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => onToggleReaction(msg.id, emoji)}
                          aria-label={`Reaksi ${emoji}, ${users.length} orang`}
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
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Read Receipt on Own Messages */}
                {isOwn && (
                  <div className="mt-0.5 px-1 flex items-center gap-1 text-[10px] text-[var(--text-ink-3)]">
                    {isReadByOther ? (
                      <>
                        <CheckCheck
                          className="w-3.5 h-3.5 text-[var(--brand-text)]"
                          aria-hidden="true"
                        />
                        {isLastOwn && (
                          <span className="font-medium text-[var(--brand-text)]">Dibaca</span>
                        )}
                      </>
                    ) : (
                      <>
                        <Check className="w-3 h-3 text-[var(--text-ink-3)]" aria-hidden="true" />
                        {isLastOwn && <span>Terkirim</span>}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* Real-Time Typing Indicator */}
        {typingUsers.length > 0 && (
          <div
            aria-live="polite"
            className="flex items-center gap-2 px-2 py-1 text-[11.5px] text-[var(--text-ink-3)]"
          >
            <span className="inline-flex items-center gap-0.5" aria-hidden="true">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-ink-3)] animate-bounce motion-reduce:animate-none [animation-delay:0ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-ink-3)] animate-bounce motion-reduce:animate-none [animation-delay:150ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-ink-3)] animate-bounce motion-reduce:animate-none [animation-delay:300ms]" />
            </span>
            <span className="truncate">{formatTypingSummary(typingUsers)}</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Pending Attachment Preview */}
      {draft.attachment && (
        <div className="px-3 py-2 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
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
            aria-label="Hapus lampiran"
            className={`w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0 ${FOCUS_RING}`}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Send Rate-Limit / Error Banner */}
      {(sendCooldownMs > 0 || Boolean(sendError)) && (
        <div
          role="alert"
          className="px-3 py-1.5 bg-[var(--semantic-warning-tint)] border-t border-[var(--semantic-warning)]/25 flex items-center justify-between gap-2 text-[11px] text-[var(--semantic-warning)] shrink-0"
        >
          <span className="flex items-center gap-1.5 min-w-0 truncate">
            {sendCooldownMs > 0 ? (
              <>
                <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Terlalu cepat. Coba lagi dalam {formatRetryAfterIndonesian(sendCooldownMs)}.
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{getErrorCopy(sendError, 'mengirim pesan').description}</span>
              </>
            )}
          </span>
        </div>
      )}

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
          title="Lampirkan berkas atau gambar (maks 5 MB)"
          aria-label="Lampirkan berkas atau gambar"
          className={`${iconBtnSize} rounded-xl inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0 ${FOCUS_RING}`}
        >
          <Paperclip className="w-4 h-4" aria-hidden="true" />
        </button>

        {/* Emoji Picker Trigger + Popover */}
        <div ref={emojiContainerRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setEmojiPickerOpen((v) => !v)}
            title="Pilih emoji"
            aria-label="Pilih emoji"
            aria-expanded={emojiPickerOpen}
            className={`${iconBtnSize} rounded-xl inline-flex items-center justify-center transition-colors ${
              emojiPickerOpen
                ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
            } ${FOCUS_RING}`}
          >
            <Smile className="w-4 h-4" aria-hidden="true" />
          </button>

          {emojiPickerOpen && (
            <div
              role="dialog"
              aria-label="Pemilih emoji"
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
                      {group.label}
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
                    aria-label={`Sisipkan emoji ${emoji}`}
                    className={`${
                      mobile ? 'h-10 text-lg' : 'h-8 text-base'
                    } rounded-lg inline-flex items-center justify-center hover:bg-[var(--bg-surface-2)] active:scale-95 transition-transform ${FOCUS_RING}`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <input
          ref={inputRef}
          type="text"
          value={draft.body}
          onChange={(e) => handleInputChange(e.target.value)}
          placeholder="Ketik pesan…"
          aria-label="Ketik pesan"
          className={`flex-1 min-w-0 ${
            mobile ? 'min-h-[44px] text-sm' : 'h-9 text-[12.5px]'
          } px-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:bg-[var(--bg-surface)] ${FOCUS_RING}`}
        />

        <button
          type="submit"
          disabled={sending || sendCooldownMs > 0 || (!draft.body.trim() && !draft.attachment)}
          aria-label="Kirim pesan"
          className={`${
            mobile ? 'min-w-[44px] min-h-[44px]' : 'w-9 h-9'
          } rounded-xl btn-brand inline-flex items-center justify-center disabled:opacity-40 transition-colors shrink-0 ${FOCUS_RING}`}
        >
          <Send className="w-4 h-4" aria-hidden="true" />
        </button>
      </form>
    </div>
  );
};
