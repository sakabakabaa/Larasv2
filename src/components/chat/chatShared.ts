import type { ChatAttachment, ChatMessage, ChatThreadView } from '../../data/api';
import type { TKey } from '../../i18n';
import { t } from '../../i18n/store';

export const QUICK_REACTIONS = ['👍', '❤️', '👏', '😂', '🎉', '🙏'] as const;

export const EMOJI_GROUPS: { id: string; labelKey: TKey; emojis: string[] }[] = [
  {
    id: 'umum',
    labelKey: 'chat.emoji.groupCommon',
    emojis: ['😊', '😄', '😅', '🙌', '👍', '👌', '🤝', '🙏', '❤️', '🔥', '✨', '🎉'],
  },
  {
    id: 'akademik',
    labelKey: 'chat.emoji.groupAcademic',
    emojis: ['📚', '📝', '💻', '📊', '📈', '🎓', '📌', '✅', '⏳', '📅', '💡', '🔍'],
  },
  {
    id: 'apresiasi',
    labelKey: 'chat.emoji.groupAppreciation',
    emojis: ['👏', '🌟', '🏆', '💯', '🚀', '💪', '🎯', '🫡', '😌', '🤔', '👀', '📣'],
  },
];

export const ALLOWED_FILE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
]);

export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-surface)]';

export interface TypingUser {
  userId: string;
  userName: string;
  expiresAt: number;
}

export interface ThreadDraft {
  body: string;
  attachment: ChatAttachment | null;
}

export interface ResetBannerState {
  threadId: string;
  token: string;
  studentName: string;
  studentNim: string;
  expiresInMinutes: number;
  copied: boolean;
  sentInChat: boolean;
}

export interface DockedWindowState {
  threadId: string;
  minimized: boolean;
  expanded: boolean;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getInitials(label: string): string {
  const clean = label.replace(/\(.*?\)/g, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function formatIndonesianChatTime(raw: string): string {
  if (!raw) return '';
  if (raw === 'Just now') return t('chat.time.justNow');
  return raw.replace(/^Today,\s*/i, '').replace(/^Yesterday,\s*/i, t('chat.time.yesterdayPrefix'));
}

export function isSafeImageAttachment(att?: ChatAttachment): boolean {
  if (!att) return false;
  return (
    (att.mimeType === 'image/png' ||
      att.mimeType === 'image/jpeg' ||
      att.mimeType === 'image/webp' ||
      att.mimeType === 'image/gif') &&
    att.dataUrl.startsWith(`data:${att.mimeType};base64,`)
  );
}

export function isSafeDownloadableAttachment(att?: ChatAttachment): boolean {
  if (!att) return false;
  return (
    ALLOWED_FILE_MIMES.has(att.mimeType) &&
    att.dataUrl.startsWith(`data:${att.mimeType};base64,`)
  );
}

export function mergeThreadList(
  prev: ChatThreadView[],
  incoming: ChatThreadView
): ChatThreadView[] {
  const existingIdx = prev.findIndex((t) => t.id === incoming.id);
  let next: ChatThreadView[];
  if (existingIdx === -1) {
    next = [incoming, ...prev];
  } else {
    const seen = new Set<string>();
    const dedupedMessages: ChatMessage[] = [];
    for (const m of incoming.messages) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        dedupedMessages.push(m);
      }
    }
    const merged: ChatThreadView = {
      ...incoming,
      messages: dedupedMessages,
      readReceipts: {
        ...(prev[existingIdx].readReceipts ?? {}),
        ...(incoming.readReceipts ?? {}),
      },
    };
    next = prev.map((t, i) => (i === existingIdx ? merged : t));
  }
  return next.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export function hasOtherUserReadMessage(
  thread: ChatThreadView,
  msg: ChatMessage,
  currentUserId: string
): boolean {
  const receipts = thread.readReceipts ?? {};
  const msgMs = msg.createdAtMs ?? thread.updatedAtMs;
  for (const [uid, readAtMs] of Object.entries(receipts)) {
    if (uid === currentUserId) continue;
    if (readAtMs >= msgMs) return true;
  }
  return false;
}

export function formatTypingSummary(typers: TypingUser[]): string {
  if (typers.length === 0) return '';
  if (typers.length === 1) {
    const firstName = typers[0].userName.split(/\s+/)[0] || typers[0].userName;
    return t('chat.typing.one', { name: firstName });
  }
  if (typers.length === 2) {
    const a = typers[0].userName.split(/\s+/)[0];
    const b = typers[1].userName.split(/\s+/)[0];
    return t('chat.typing.two', { first: a, second: b });
  }
  return t('chat.typing.many', { count: typers.length });
}
