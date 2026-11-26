import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Download,
  MessageCircle,
  Search,
  ShieldAlert,
  SquarePen,
  Users,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import {
  api,
  generateRequestId,
  getMemoryToken,
  isMockActive,
  unwrapResult,
  type ChatAttachment,
  type ChatContact,
  type ChatMessage,
  type ChatThreadKind,
  type ChatThreadView,
} from '../data/api';
import {
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  getErrorCopy,
} from './states';
import { ChatConversationBody } from './chat/ChatConversationBody';
import { MessagingDock, type MessagingDockHandle } from './MessagingDock';
import {
  FOCUS_RING,
  ResetBannerState,
  ThreadDraft,
  TypingUser,
  formatIndonesianChatTime,
  formatTypingSummary,
  getInitials,
  mergeThreadList,
} from './chat/chatShared';

export type { ChatThreadKind, ChatAttachment, ChatMessage, ChatThreadView };

type FilterTab = 'fokus' | 'belum_dibaca' | 'mata_kuliah';

const EMPTY_DRAFT: ThreadDraft = { body: '', attachment: null };

function useIsDesktopLg(): boolean {
  const [isDesktop, setIsDesktop] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return true;
    }
    return window.matchMedia('(min-width: 1024px)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const lgMql = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(lgMql.matches);
    sync();
    lgMql.addEventListener('change', sync);
    return () => lgMql.removeEventListener('change', sync);
  }, []);

  return isDesktop;
}

export const FloatingChatWidget: React.FC = () => {
  const {
    authUser,
    role,
    navigate,
    pushToast,
    chatOpen,
    setChatOpen,
    setChatUnreadCount,
    openChatThreadId,
    setOpenChatThreadId,
    supportUnreadCount,
  } = useLMS();

  const isDesktop = useIsDesktopLg();

  const [threads, setThreads] = useState<ChatThreadView[]>([]);
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(false);
  const [threadsError, setThreadsError] = useState<unknown | null>(null);

  // Mobile full-screen drill-down active thread
  const [mobileThreadId, setMobileThreadId] = useState<string | null>(null);

  // List filters & new DM picker
  const [filterTab, setFilterTab] = useState<FilterTab>('fokus');
  const [searchQuery, setSearchQuery] = useState('');
  const [newDmOpen, setNewDmOpen] = useState(false);
  const [contactSearch, setContactSearch] = useState('');

  // Per-thread drafts, typing indicators, and sending/error states
  const [draftsByThread, setDraftsByThread] = useState<Record<string, ThreadDraft>>({});
  const [typingByThread, setTypingByThread] = useState<Record<string, TypingUser[]>>({});
  const [sendingByThread, setSendingByThread] = useState<Record<string, boolean>>({});
  const [sendErrorByThread, setSendErrorByThread] = useState<Record<string, unknown | null>>({});
  const [sendCooldownMs, setSendCooldownMs] = useState(0);
  const [issuingResetThreadId, setIssuingResetThreadId] = useState<string | null>(null);
  const [resetBanner, setResetBanner] = useState<ResetBannerState | null>(null);
  const [lightboxImage, setLightboxImage] = useState<ChatAttachment | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const dockRef = useRef<MessagingDockHandle | null>(null);
  const lastTypingSentRef = useRef<Record<string, number>>({});
  const mobileThreadIdRef = useRef<string | null>(mobileThreadId);
  const chatOpenRef = useRef<boolean>(chatOpen);
  const isDesktopRef = useRef<boolean>(isDesktop);

  useEffect(() => {
    mobileThreadIdRef.current = mobileThreadId;
  }, [mobileThreadId]);

  useEffect(() => {
    chatOpenRef.current = chatOpen;
  }, [chatOpen]);

  useEffect(() => {
    isDesktopRef.current = isDesktop;
  }, [isDesktop]);

  // Cooldown timer for rate-limited sends
  useEffect(() => {
    if (sendCooldownMs <= 0) return;
    const id = window.setInterval(() => {
      setSendCooldownMs((prev) => Math.max(0, prev - 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [sendCooldownMs]);

  // Auto-expire typing indicators older than 3.5 seconds
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = Date.now();
      setTypingByThread((prev) => {
        let changed = false;
        const next: Record<string, TypingUser[]> = {};
        for (const [tid, list] of Object.entries(prev)) {
          const active = list.filter((u) => u.expiresAt > now);
          if (active.length !== list.length) changed = true;
          if (active.length > 0) next[tid] = active;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const fetchThreads = useCallback(async () => {
    if (!authUser) return;
    setLoadingThreads(true);
    try {
      const data = unwrapResult(await api.support.listChatThreads());
      setThreads(data.threads);
      setContacts(data.contacts);
      setOnlineUserIds(data.onlineUserIds);
      setThreadsError(null);
    } catch (err) {
      setThreadsError(err);
    } finally {
      setLoadingThreads(false);
    }
  }, [authUser]);

  const markThreadRead = useCallback(
    async (threadId: string) => {
      const optimisticMs = Date.now();
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                unreadCount: 0,
                readReceipts: authUser
                  ? { ...(t.readReceipts ?? {}), [authUser.id]: optimisticMs }
                  : t.readReceipts,
              }
            : t
        )
      );
      try {
        const res = unwrapResult(await api.support.markChatRead(threadId, generateRequestId()));
        if (res.lastReadAtMs && authUser) {
          setThreads((prev) =>
            prev.map((t) =>
              t.id === threadId
                ? {
                    ...t,
                    readReceipts: {
                      ...(t.readReceipts ?? {}),
                      [authUser.id]: res.lastReadAtMs!,
                    },
                  }
                : t
            )
          );
        }
      } catch {
        // ignore transient read-sync errors
      }
    },
    [authUser]
  );

  // Honor external openChat(threadId?) calls from LMSContext (Dashboard quick action, Mobile header, etc.)
  useEffect(() => {
    if (!chatOpen && !openChatThreadId) return;

    if (isDesktop) {
      if (openChatThreadId) {
        dockRef.current?.openThreadWindow(openChatThreadId);
        setOpenChatThreadId(null);
      } else if (chatOpen) {
        dockRef.current?.expandDock();
      }
      // Reset context chatOpen flag on desktop once applied to dock/window state
      if (chatOpen) {
        setChatOpen(false);
      }
    } else {
      if (openChatThreadId) {
        setMobileThreadId(openChatThreadId);
        void markThreadRead(openChatThreadId);
        setOpenChatThreadId(null);
      }
    }
  }, [
    chatOpen,
    openChatThreadId,
    isDesktop,
    markThreadRead,
    setOpenChatThreadId,
    setChatOpen,
  ]);

  // Initial load & logout reset
  useEffect(() => {
    if (authUser) {
      void fetchThreads();
    } else {
      setThreads([]);
      setContacts([]);
      setOnlineUserIds([]);
      dockRef.current?.reset();
      setMobileThreadId(null);
      setTypingByThread({});
      setDraftsByThread({});
      setThreadsError(null);
      setSendErrorByThread({});
      setSendCooldownMs(0);
    }
  }, [authUser, fetchThreads]);

  // Real-time WebSocket connection with exponential backoff + re-hydration
  useEffect(() => {
    if (!authUser || isMockActive()) return;

    let cancelled = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let backoffMs = 1000;

    const isActivelyViewingThread = (threadId: string) => {
      if (isDesktopRef.current) {
        return dockRef.current?.isThreadActivelyOpen(threadId) ?? false;
      }
      return chatOpenRef.current && mobileThreadIdRef.current === threadId;
    };

    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/chat`;

      try {
        ws = new WebSocket(wsUrl);
        wsRef.current = ws;
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        if (cancelled || !ws) return;
        backoffMs = 1000;
        const token = getMemoryToken();
        if (token) {
          ws.send(JSON.stringify({ type: 'auth', token }));
        }
        setWsConnected(true);
        void fetchThreads();

        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 30000);
      };

      ws.onmessage = (event) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(String(event.data)) as {
            type?: string;
            onlineUserIds?: string[];
            threadId?: string;
            userId?: string;
            userName?: string;
            isTyping?: boolean;
            lastReadAtMs?: number;
            messageId?: string;
            reactions?: Record<string, string[]>;
            message?: ChatMessage;
            thread?: ChatThreadView;
          };

          if (payload.type === 'chat:ready' || payload.type === 'chat:presence') {
            if (Array.isArray(payload.onlineUserIds)) {
              setOnlineUserIds(payload.onlineUserIds);
            }
            if (payload.type === 'chat:ready') {
              setWsConnected(true);
            }
          } else if (payload.type === 'chat:thread' && payload.thread) {
            setThreads((prev) => mergeThreadList(prev, payload.thread!));
          } else if (payload.type === 'chat:message' && payload.thread && payload.message) {
            const incomingThread = payload.thread;
            const incomingMsg = payload.message;
            const viewingNow = isActivelyViewingThread(incomingThread.id);

            // Clear typing indicator for the sender immediately
            setTypingByThread((prev) => {
              const existing = prev[incomingThread.id];
              if (!existing) return prev;
              const filtered = existing.filter((u) => u.userId !== incomingMsg.senderId);
              if (filtered.length === existing.length) return prev;
              const next = { ...prev };
              if (filtered.length > 0) next[incomingThread.id] = filtered;
              else delete next[incomingThread.id];
              return next;
            });

            const normalizedThread: ChatThreadView = viewingNow
              ? { ...incomingThread, unreadCount: 0 }
              : incomingThread;

            setThreads((prev) => mergeThreadList(prev, normalizedThread));

            if (viewingNow && incomingMsg.senderId !== authUser.id) {
              void markThreadRead(incomingThread.id);
            } else if (!viewingNow && incomingMsg.senderId !== authUser.id) {
              const snippet =
                incomingMsg.body ||
                (incomingMsg.attachment ? `Mengirim ${incomingMsg.attachment.name}` : 'Pesan baru');
              const preview = snippet.length > 56 ? `${snippet.slice(0, 56)}…` : snippet;
              pushToast(`${incomingMsg.senderName}: ${preview}`, 'info');
            }
          } else if (
            payload.type === 'chat:read' &&
            payload.threadId &&
            payload.userId &&
            typeof payload.lastReadAtMs === 'number'
          ) {
            const { threadId, userId, lastReadAtMs } = payload;
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      unreadCount: userId === authUser.id ? 0 : t.unreadCount,
                      readReceipts: {
                        ...(t.readReceipts ?? {}),
                        [userId]: Math.max(t.readReceipts?.[userId] ?? 0, lastReadAtMs),
                      },
                    }
                  : t
              )
            );
          } else if (
            payload.type === 'chat:reaction' &&
            payload.threadId &&
            payload.messageId &&
            payload.reactions
          ) {
            const { threadId, messageId, reactions } = payload;
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === messageId ? { ...m, reactions } : m
                      ),
                    }
                  : t
              )
            );
          } else if (
            payload.type === 'chat:typing' &&
            payload.threadId &&
            payload.userId &&
            payload.userId !== authUser.id
          ) {
            const { threadId, userId, userName, isTyping } = payload;
            setTypingByThread((prev) => {
              const current = prev[threadId] ?? [];
              const withoutUser = current.filter((u) => u.userId !== userId);
              if (isTyping) {
                return {
                  ...prev,
                  [threadId]: [
                    ...withoutUser,
                    {
                      userId,
                      userName: userName || 'Seseorang',
                      expiresAt: Date.now() + 3500,
                    },
                  ],
                };
              }
              if (withoutUser.length === 0) {
                const next = { ...prev };
                delete next[threadId];
                return next;
              }
              return { ...prev, [threadId]: withoutUser };
            });
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (wsRef.current === ws) wsRef.current = null;
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!cancelled) {
          scheduleReconnect();
        }
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    const scheduleReconnect = () => {
      if (cancelled) return;
      reconnectTimer = window.setTimeout(() => {
        backoffMs = Math.min(backoffMs * 2, 10000);
        connect();
      }, backoffMs);
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      if (ws) ws.close();
      wsRef.current = null;
    };
  }, [authUser, fetchThreads, markThreadRead, pushToast]);

  // Sync unread count to LMSContext for mobile header badge
  const totalUnread = useMemo(
    () => threads.reduce((sum, t) => sum + (t.unreadCount || 0), 0),
    [threads]
  );

  useEffect(() => {
    setChatUnreadCount(totalUnread);
  }, [totalUnread, setChatUnreadCount]);

  useEffect(() => {
    return () => setChatUnreadCount(0);
  }, [setChatUnreadCount]);

  const unreadThreadsCount = useMemo(
    () => threads.filter((t) => t.unreadCount > 0).length,
    [threads]
  );

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads.filter((t) => {
      if (filterTab === 'belum_dibaca' && t.unreadCount <= 0) return false;
      if (filterTab === 'mata_kuliah' && t.kind !== 'course') return false;
      if (!q) return true;
      const lastMsg = t.messages[t.messages.length - 1]?.body ?? '';
      return (
        t.title.toLowerCase().includes(q) ||
        t.subtitle.toLowerCase().includes(q) ||
        (t.studentNim ?? '').toLowerCase().includes(q) ||
        lastMsg.toLowerCase().includes(q)
      );
    });
  }, [threads, filterTab, searchQuery]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.nim ?? '').toLowerCase().includes(q) ||
        (c.major ?? '').toLowerCase().includes(q)
    );
  }, [contacts, contactSearch]);

  const isThreadCounterpartOnline = useCallback(
    (thread: ChatThreadView): boolean => {
      if (!authUser) return false;
      if (thread.kind === 'course') {
        return onlineUserIds.some((id) => id !== authUser.id);
      }
      if (thread.kind === 'dm') {
        const otherIds = thread.participantIds.filter((id) => id !== authUser.id);
        return otherIds.some((id) => onlineUserIds.includes(id));
      }
      return false;
    },
    [authUser, onlineUserIds]
  );

  const emitTyping = useCallback((threadId: string, isTyping: boolean) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const now = Date.now();
    if (isTyping) {
      const last = lastTypingSentRef.current[threadId] ?? 0;
      if (now - last < 1500) return;
      lastTypingSentRef.current[threadId] = now;
    } else {
      delete lastTypingSentRef.current[threadId];
    }
    try {
      ws.send(JSON.stringify({ type: 'typing', threadId, isTyping }));
    } catch {
      // ignore transient socket errors
    }
  }, []);

  const handleSelectThread = (thread: ChatThreadView) => {
    setNewDmOpen(false);
    setContactSearch('');
    if (isDesktop) {
      dockRef.current?.openThreadWindow(thread.id);
    } else {
      setMobileThreadId(thread.id);
      if (thread.unreadCount > 0) {
        void markThreadRead(thread.id);
      }
    }
  };

  const handleStartDm = async (contact: ChatContact) => {
    try {
      const data = unwrapResult(await api.support.startDm(contact.id, generateRequestId()));
      setThreads((prev) => mergeThreadList(prev, data.thread));
      setNewDmOpen(false);
      setContactSearch('');
      setFilterTab('fokus');
      if (isDesktop) {
        dockRef.current?.openThreadWindow(data.thread.id);
      } else {
        setMobileThreadId(data.thread.id);
      }
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Tidak dapat memulai pesan langsung.',
        'error'
      );
    }
  };

  const handleSendMessage = async (threadId: string) => {
    const draft = draftsByThread[threadId] ?? EMPTY_DRAFT;
    if (sendingByThread[threadId] || sendCooldownMs > 0) return;
    const text = draft.body.trim();
    if (!text && !draft.attachment) return;

    setSendingByThread((prev) => ({ ...prev, [threadId]: true }));
    setSendErrorByThread((prev) => ({ ...prev, [threadId]: null }));
    try {
      const data = unwrapResult(
        await api.support.sendChatMessage(
          threadId,
          {
            body: text,
            attachment: draft.attachment ?? undefined,
          },
          generateRequestId()
        )
      );
      setThreads((prev) => mergeThreadList(prev, { ...data.thread, unreadCount: 0 }));
      setDraftsByThread((prev) => ({ ...prev, [threadId]: EMPTY_DRAFT }));
    } catch (err) {
      setSendErrorByThread((prev) => ({ ...prev, [threadId]: err }));
      const copy = getErrorCopy(err, 'mengirim pesan');
      if (copy.kind === 'rate_limited') {
        setSendCooldownMs(copy.retryAfterMs ?? 5000);
      }
      pushToast(copy.description, 'error');
    } finally {
      setSendingByThread((prev) => ({ ...prev, [threadId]: false }));
    }
  };

  const handleToggleReaction = async (threadId: string, messageId: string, emoji: string) => {
    if (!authUser) return;
    const targetThread = threads.find((t) => t.id === threadId);
    const targetMsg = targetThread?.messages.find((m) => m.id === messageId);
    if (!targetMsg) return;

    const previousReactions = targetMsg.reactions ?? {};
    const existingUsers = previousReactions[emoji] ?? [];
    const nextUsers = existingUsers.includes(authUser.id)
      ? existingUsers.filter((id) => id !== authUser.id)
      : [...existingUsers, authUser.id];
    const optimisticReactions: Record<string, string[]> = { ...previousReactions };
    if (nextUsers.length > 0) optimisticReactions[emoji] = nextUsers;
    else delete optimisticReactions[emoji];

    // Optimistic update
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              messages: t.messages.map((m) =>
                m.id === messageId ? { ...m, reactions: optimisticReactions } : m
              ),
            }
          : t
      )
    );

    try {
      const res = unwrapResult(
        await api.support.toggleChatReaction(threadId, messageId, emoji, generateRequestId())
      );
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === res.messageId ? { ...m, reactions: res.reactions } : m
                ),
              }
            : t
        )
      );
    } catch (err) {
      // Rollback on failure
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === messageId ? { ...m, reactions: previousReactions } : m
                ),
              }
            : t
        )
      );
      pushToast(
        err instanceof Error ? err.message : 'Gagal memperbarui reaksi pesan.',
        'error'
      );
    }
  };

  const handleIssueResetLink = async (threadId: string) => {
    if (role !== 'dosen' || issuingResetThreadId) return;
    setIssuingResetThreadId(threadId);
    try {
      const data = unwrapResult(
        await api.support.sendChatResetLink(threadId, false, generateRequestId())
      );
      setThreads((prev) => mergeThreadList(prev, { ...data.thread, unreadCount: 0 }));
      setResetBanner({
        threadId,
        token: data.token,
        studentName: data.studentName,
        studentNim: data.studentNim,
        expiresInMinutes: data.expiresInMinutes,
        copied: false,
        sentInChat: false,
      });
      pushToast(`Tautan reset 30 menit dibuat untuk ${data.studentName}`, 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Tidak dapat membuat tautan reset kata sandi.',
        'error'
      );
    } finally {
      setIssuingResetThreadId(null);
    }
  };

  const handleCopyResetLink = async () => {
    if (!resetBanner) return;
    const url = `${window.location.origin}/?reset=${encodeURIComponent(resetBanner.token)}`;
    try {
      await navigator.clipboard.writeText(url);
      setResetBanner((prev) => (prev ? { ...prev, copied: true } : prev));
      pushToast('Tautan reset disalin ke papan klip', 'success');
    } catch {
      pushToast('Gagal menyalin otomatis. Salin token secara manual.', 'info');
    }
  };

  const handleSendResetInChat = async (threadId: string) => {
    if (!resetBanner || resetBanner.threadId !== threadId || resetBanner.sentInChat) return;
    try {
      const url = `${window.location.origin}/?reset=${encodeURIComponent(resetBanner.token)}`;
      const data = unwrapResult(
        await api.support.sendChatMessage(
          threadId,
          {
            body: `Berikut tautan reset kata sandi sekali pakai (berlaku ${resetBanner.expiresInMinutes} menit) untuk NIM ${resetBanner.studentNim}: ${url} (Token: ${resetBanner.token})`,
          },
          generateRequestId()
        )
      );
      setThreads((prev) => mergeThreadList(prev, { ...data.thread, unreadCount: 0 }));
      setResetBanner((prev) => (prev ? { ...prev, sentInChat: true } : prev));
      pushToast('Tautan reset dikirim ke percakapan', 'success');
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : 'Gagal mengirim tautan reset ke obrolan.',
        'error'
      );
    }
  };

  if (!authUser) return null;

  const otherOnlineCount = onlineUserIds.filter((id) => id !== authUser.id).length;
  const mobileActiveThread = mobileThreadId
    ? threads.find((t) => t.id === mobileThreadId) ?? null
    : null;

  const renderThreadListContent = (
    mobileMode: boolean,
    openThreadIds: string[] = [],
    onCollapseDock?: () => void
  ) => (
    <>
      {/* New Direct Message Picker */}
      {newDmOpen && (
        <div className="p-3 bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-ink)]">
              {role === 'dosen' ? 'Kirim pesan ke mahasiswa' : 'Kirim pesan ke dosen'}
            </span>
            <button
              type="button"
              onClick={() => {
                setNewDmOpen(false);
                setContactSearch('');
              }}
              className={`text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)] px-2 py-1 rounded-lg ${FOCUS_RING}`}
            >
              Batal
            </button>
          </div>

          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder={role === 'dosen' ? 'Cari nama atau NIM…' : 'Cari nama dosen…'}
              aria-label="Cari kontak pesan baru"
              className={`w-full pl-8 pr-3 ${
                mobileMode ? 'min-h-[44px] text-sm' : 'py-1.5 text-xs'
              } bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] ${FOCUS_RING}`}
            />
          </div>

          <div className={`${mobileMode ? 'max-h-56' : 'max-h-40'} overflow-y-auto space-y-1`}>
            {filteredContacts.length === 0 ? (
              <p className="text-xs text-[var(--text-ink-3)] py-3 text-center">
                Kontak tidak ditemukan.
              </p>
            ) : (
              filteredContacts.map((c) => {
                const isOnline = onlineUserIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void handleStartDm(c)}
                    className={`w-full flex items-center gap-2.5 px-2.5 ${
                      mobileMode ? 'min-h-[48px] py-2' : 'py-1.5'
                    } rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--brand-tint-soft)] border border-[var(--border-subtle)] text-left transition-colors ${FOCUS_RING}`}
                  >
                    <span className="relative w-8 h-8 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-xs font-semibold flex items-center justify-center shrink-0">
                      {c.initials}
                      {isOnline && (
                        <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[var(--semantic-success-solid)] ring-2 ring-[var(--bg-surface)]" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-[var(--text-ink)] truncate">
                        {c.name}
                      </span>
                      <span className="block text-[11px] text-[var(--text-ink-3)] truncate">
                        {c.nim ? `NIM ${c.nim}` : 'Dosen Pengampu'}
                      </span>
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Search & LinkedIn-style Filter Tabs (Fokus | Belum dibaca | Mata Kuliah) */}
      <div className="px-3 pt-2.5 pb-2 space-y-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
        <div className="relative">
          <Search
            className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari pesan…"
            aria-label="Cari pesan"
            className={`w-full pl-8 pr-3 ${
              mobileMode ? 'min-h-[44px] text-sm' : 'h-8 text-xs'
            } bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded-lg text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:bg-[var(--bg-surface)] ${FOCUS_RING}`}
          />
        </div>

        <div
          role="tablist"
          aria-label="Filter percakapan"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          {(
            [
              { id: 'fokus', label: 'Fokus' },
              {
                id: 'belum_dibaca',
                label: 'Belum dibaca',
                count: unreadThreadsCount,
              },
              { id: 'mata_kuliah', label: 'Mata Kuliah' },
            ] as const
          ).map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilterTab(tab.id)}
                className={`${
                  mobileMode ? 'min-h-[38px] px-3 text-xs' : 'py-1 px-2 text-[11px]'
                } rounded-lg font-medium transition-colors inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold'
                    : 'text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
                } ${FOCUS_RING}`}
              >
                <span>{tab.label}</span>
                {'count' in tab && tab.count > 0 && (
                  <span className="font-mono-tabular text-[10px] font-semibold">
                    ({tab.count})
                  </span>
                )}
              </button>
            );
          })}

          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => {
                if (!mobileMode) onCollapseDock?.();
                else setChatOpen(false);
                navigate({ view: 'inbox' });
              }}
              className={`${
                mobileMode ? 'min-h-[38px] px-3 text-xs' : 'py-1 px-2 text-[11px]'
              } rounded-lg font-medium text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)] transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${FOCUS_RING}`}
            >
              <span>Bantuan</span>
              {supportUnreadCount > 0 && (
                <span className="font-mono-tabular text-[10px] font-semibold text-[var(--semantic-danger)]">
                  {supportUnreadCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Thread Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)] bg-[var(--bg-surface)]">
        {loadingThreads && threads.length === 0 ? (
          <div className="p-3">
            <LoadingSkeleton variant="list" count={4} label="Memuat percakapan…" />
          </div>
        ) : threadsError && threads.length === 0 ? (
          <div className="p-3">
            <ErrorState
              compact
              error={threadsError}
              contextLabel="daftar pesan"
              onRetry={() => void fetchThreads()}
            />
          </div>
        ) : filteredThreads.length === 0 ? (
          <div className="p-4">
            <EmptyState
              compact
              icon={MessageCircle}
              title={
                searchQuery
                  ? 'Tidak ada pesan cocok'
                  : filterTab === 'belum_dibaca'
                  ? 'Semua pesan sudah dibaca'
                  : 'Belum ada percakapan'
              }
              description={
                searchQuery
                  ? 'Coba kata kunci atau tab filter lainnya.'
                  : filterTab === 'belum_dibaca'
                  ? 'Tidak ada pesan baru yang menunggu balasan.'
                  : 'Mulai percakapan baru dengan dosen atau mahasiswa.'
              }
              action={
                filterTab === 'belum_dibaca'
                  ? {
                      label: 'Lihat Semua',
                      onClick: () => setFilterTab('fokus'),
                    }
                  : {
                      label: 'Pesan Baru',
                      onClick: () => setNewDmOpen(true),
                    }
              }
            />
          </div>
        ) : (
          filteredThreads.map((thread) => {
            const isOpenInDesktop = openThreadIds.includes(thread.id);
            const lastMsg = thread.messages[thread.messages.length - 1];
            const typers = typingByThread[thread.id] ?? [];
            const previewText =
              typers.length > 0
                ? formatTypingSummary(typers)
                : lastMsg
                ? `${lastMsg.senderId === authUser.id ? 'Anda: ' : ''}${
                    lastMsg.body ||
                    (lastMsg.attachment ? `Lampiran: ${lastMsg.attachment.name}` : '')
                  }`
                : 'Belum ada pesan. Mulai menyapa.';
            const online = isThreadCounterpartOnline(thread);

            return (
              <button
                key={thread.id}
                type="button"
                onClick={() => handleSelectThread(thread)}
                className={`w-full px-3.5 ${
                  mobileMode ? 'min-h-[68px] py-3' : 'py-2.5'
                } flex items-start gap-3 text-left transition-colors ${
                  isOpenInDesktop && !mobileMode
                    ? 'bg-[var(--brand-tint-soft)]'
                    : 'hover:bg-[var(--bg-surface-2)]'
                } ${FOCUS_RING}`}
              >
                <span
                  className={`relative ${
                    mobileMode ? 'w-11 h-11 text-sm' : 'w-10 h-10 text-xs'
                  } rounded-full flex items-center justify-center font-semibold shrink-0 ${
                    thread.kind === 'guest'
                      ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                      : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                  }`}
                >
                  {thread.kind === 'course' ? (
                    <Users className="w-4 h-4" aria-hidden="true" />
                  ) : thread.kind === 'guest' ? (
                    <ShieldAlert className="w-4 h-4" aria-hidden="true" />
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
                  <span className="flex items-center justify-between gap-2">
                    <span
                      className={`${
                        mobileMode ? 'text-sm' : 'text-[12.5px]'
                      } truncate ${
                        thread.unreadCount > 0
                          ? 'font-semibold text-[var(--text-ink)]'
                          : 'font-medium text-[var(--text-ink)]'
                      }`}
                    >
                      {thread.title}
                    </span>
                    <span className="text-[10.5px] text-[var(--text-ink-3)] font-mono-tabular shrink-0">
                      {formatIndonesianChatTime(thread.updatedAt)}
                    </span>
                  </span>

                  <span className="flex items-center justify-between gap-2 mt-0.5">
                    <span
                      className={`${
                        mobileMode ? 'text-xs' : 'text-[11.5px]'
                      } truncate ${
                        typers.length > 0
                          ? 'text-[var(--brand-text)] font-medium'
                          : thread.unreadCount > 0
                          ? 'text-[var(--text-ink-2)] font-medium'
                          : 'text-[var(--text-ink-3)]'
                      }`}
                    >
                      {previewText}
                    </span>
                    {thread.unreadCount > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[var(--brand-action)] text-[var(--on-brand)] font-mono-tabular text-[10px] font-semibold inline-flex items-center justify-center shrink-0">
                        {thread.unreadCount > 9 ? '9+' : thread.unreadCount}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </>
  );

  return (
    <>
      {/* =====================================================================
          DESKTOP: LINKEDIN-STYLE BOTTOM-RIGHT MULTI-WINDOW MESSAGING DOCK
          ===================================================================== */}
      <MessagingDock
        ref={dockRef}
        currentUserId={authUser.id}
        currentUserName={authUser.name}
        currentUserInitials={authUser.initials}
        role={role}
        wsConnected={wsConnected}
        otherOnlineCount={otherOnlineCount}
        totalUnread={totalUnread}
        threads={threads}
        draftsByThread={draftsByThread}
        typingByThread={typingByThread}
        sendingByThread={sendingByThread}
        sendErrorByThread={sendErrorByThread}
        sendCooldownMs={sendCooldownMs}
        issuingResetThreadId={issuingResetThreadId}
        resetBanner={resetBanner}
        newDmOpen={newDmOpen}
        isThreadCounterpartOnline={isThreadCounterpartOnline}
        renderThreadList={(openThreadIds, collapseDock) =>
          renderThreadListContent(false, openThreadIds, collapseDock)
        }
        onToggleNewDm={() => setNewDmOpen((v) => !v)}
        onMarkThreadRead={(threadId) => void markThreadRead(threadId)}
        onDraftChange={(threadId, next) =>
          setDraftsByThread((prev) => ({ ...prev, [threadId]: next }))
        }
        onTypingChange={(threadId, isTyping) => emitTyping(threadId, isTyping)}
        onSend={(threadId) => void handleSendMessage(threadId)}
        onToggleReaction={(threadId, messageId, emoji) =>
          void handleToggleReaction(threadId, messageId, emoji)
        }
        onOpenLightbox={(att) => setLightboxImage(att)}
        onIssueResetLink={(threadId) => void handleIssueResetLink(threadId)}
        onCopyResetLink={() => void handleCopyResetLink()}
        onSendResetInChat={(threadId) => void handleSendResetInChat(threadId)}
        onDismissResetBanner={() => setResetBanner(null)}
        onOpenCourse={(courseId) => navigate({ view: 'course', courseId, tab: 'ringkasan' })}
        onToastError={(msg) => pushToast(msg, 'error')}
      />

      {/* =====================================================================
          MOBILE (<1024px): FULL-SCREEN DRILL-DOWN MESSAGING
          Triggered by the existing mobile header chat icon
          ===================================================================== */}
      {!isDesktop && chatOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pesan"
          className="lg:hidden fixed inset-0 z-50 bg-[var(--bg-surface)] flex flex-col"
        >
          {mobileActiveThread ? (
            <>
              {/* Mobile Screen 2 Header: Conversation */}
              <div className="h-[56px] px-2 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => {
                      emitTyping(mobileActiveThread.id, false);
                      setMobileThreadId(null);
                    }}
                    aria-label="Kembali ke daftar pesan"
                    className={`min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0 ${FOCUS_RING}`}
                  >
                    <ArrowLeft className="w-5 h-5" aria-hidden="true" />
                  </button>

                  <span className="relative w-9 h-9 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-xs font-semibold flex items-center justify-center shrink-0">
                    {mobileActiveThread.kind === 'course' ? (
                      <Users className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      getInitials(mobileActiveThread.title)
                    )}
                    {isThreadCounterpartOnline(mobileActiveThread) && (
                      <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[var(--semantic-success-solid)] ring-2 ring-[var(--bg-surface)]" />
                    )}
                  </span>

                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[var(--text-ink)] truncate">
                      {mobileActiveThread.title}
                    </p>
                    <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                      {(typingByThread[mobileActiveThread.id] ?? []).length > 0
                        ? formatTypingSummary(typingByThread[mobileActiveThread.id] ?? [])
                        : isThreadCounterpartOnline(mobileActiveThread)
                        ? `Aktif sekarang · ${mobileActiveThread.subtitle}`
                        : mobileActiveThread.subtitle}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    emitTyping(mobileActiveThread.id, false);
                    setMobileThreadId(null);
                    setChatOpen(false);
                  }}
                  aria-label="Tutup pesan"
                  className={`min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0 ${FOCUS_RING}`}
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
              </div>

              <ChatConversationBody
                thread={mobileActiveThread}
                currentUserId={authUser.id}
                role={role}
                mobile
                draft={draftsByThread[mobileActiveThread.id] ?? EMPTY_DRAFT}
                typingUsers={typingByThread[mobileActiveThread.id] ?? []}
                sending={Boolean(sendingByThread[mobileActiveThread.id])}
                sendError={sendErrorByThread[mobileActiveThread.id] ?? null}
                sendCooldownMs={sendCooldownMs}
                issuingReset={issuingResetThreadId === mobileActiveThread.id}
                resetBanner={resetBanner}
                onDraftChange={(next) =>
                  setDraftsByThread((prev) => ({ ...prev, [mobileActiveThread.id]: next }))
                }
                onTypingChange={(isTyping) => emitTyping(mobileActiveThread.id, isTyping)}
                onSend={() => void handleSendMessage(mobileActiveThread.id)}
                onToggleReaction={(messageId, emoji) =>
                  void handleToggleReaction(mobileActiveThread.id, messageId, emoji)
                }
                onOpenLightbox={(att) => setLightboxImage(att)}
                onIssueResetLink={() => void handleIssueResetLink(mobileActiveThread.id)}
                onCopyResetLink={() => void handleCopyResetLink()}
                onSendResetInChat={() => void handleSendResetInChat(mobileActiveThread.id)}
                onDismissResetBanner={() => setResetBanner(null)}
                onOpenCourse={(courseId) => {
                  setMobileThreadId(null);
                  setChatOpen(false);
                  navigate({ view: 'course', courseId, tab: 'ringkasan' });
                }}
                onToastError={(msg) => pushToast(msg, 'error')}
              />
            </>
          ) : (
            <>
              {/* Mobile Screen 1 Header: Thread List */}
              <div className="h-[56px] px-3 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <h2 className="text-base font-bold text-[var(--text-ink)] tracking-tight">
                    Pesan
                  </h2>
                  {totalUnread > 0 && (
                    <span className="min-w-[20px] h-[20px] px-1.5 rounded-full bg-[var(--brand-action)] text-[var(--on-brand)] font-mono-tabular text-[11px] font-semibold inline-flex items-center justify-center">
                      {totalUnread > 99 ? '99+' : totalUnread}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setNewDmOpen((v) => !v)}
                    aria-label="Mulai pesan baru"
                    className={`min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center transition-colors ${
                      newDmOpen
                        ? 'bg-[var(--brand-action)] text-[var(--on-brand)]'
                        : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                    } ${FOCUS_RING}`}
                  >
                    <SquarePen className="w-5 h-5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setChatOpen(false)}
                    aria-label="Tutup pesan"
                    className={`min-w-[44px] min-h-[44px] rounded-xl inline-flex items-center justify-center text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] ${FOCUS_RING}`}
                  >
                    <X className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {renderThreadListContent(true)}
            </>
          )}
        </div>
      )}

      {/* Full-Screen Image Lightbox */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Pratinjau ${lightboxImage.name}`}
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-[70] bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-3xl max-h-[88vh] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden shadow-2xl flex flex-col"
          >
            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-[var(--text-ink)] truncate">
                {lightboxImage.name}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={lightboxImage.dataUrl}
                  download={lightboxImage.name}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] text-xs font-medium text-[var(--text-ink)] ${FOCUS_RING}`}
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Unduh</span>
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="Tutup pratinjau gambar"
                  className={`min-w-[36px] min-h-[36px] rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] ${FOCUS_RING}`}
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="p-3 bg-[var(--bg-canvas)] flex items-center justify-center overflow-auto">
              <img
                src={lightboxImage.dataUrl}
                alt={lightboxImage.name}
                className="max-h-[74vh] max-w-full object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
