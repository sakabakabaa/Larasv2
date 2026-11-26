import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Check,
  Clock,
  Copy,
  Download,
  FileText,
  KeyRound,
  Maximize2,
  MessageCircle,
  Minimize2,
  Paperclip,
  Plus,
  Search,
  Send,
  ShieldAlert,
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
  formatRetryAfterIndonesian,
  getErrorCopy,
} from './states';

export type { ChatThreadKind, ChatAttachment, ChatMessage, ChatThreadView };

interface ResetBannerState {
  threadId: string;
  token: string;
  studentName: string;
  studentNim: string;
  expiresInMinutes: number;
  copied: boolean;
  sentInChat: boolean;
}

const ALLOWED_FILE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
]);

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getInitials(label: string): string {
  const clean = label.replace(/\(.*?\)/g, '').trim();
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'CH';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function isSafeImageAttachment(att?: ChatAttachment): boolean {
  if (!att) return false;
  return (
    (att.mimeType === 'image/png' ||
      att.mimeType === 'image/jpeg' ||
      att.mimeType === 'image/webp' ||
      att.mimeType === 'image/gif') &&
    att.dataUrl.startsWith(`data:${att.mimeType};base64,`)
  );
}

function isSafeDownloadableAttachment(att?: ChatAttachment): boolean {
  if (!att) return false;
  return ALLOWED_FILE_MIMES.has(att.mimeType) && att.dataUrl.startsWith(`data:${att.mimeType};base64,`);
}

function mergeThreadList(prev: ChatThreadView[], incoming: ChatThreadView): ChatThreadView[] {
  const existingIdx = prev.findIndex((t) => t.id === incoming.id);
  let next: ChatThreadView[];
  if (existingIdx === -1) {
    next = [incoming, ...prev];
  } else {
    // Deduplicate messages idempotently by id
    const seen = new Set<string>();
    const dedupedMessages: ChatMessage[] = [];
    for (const m of incoming.messages) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        dedupedMessages.push(m);
      }
    }
    const merged: ChatThreadView = { ...incoming, messages: dedupedMessages };
    next = prev.map((t, i) => (i === existingIdx ? merged : t));
  }
  return next.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export const FloatingChatWidget: React.FC = () => {
  const {
    authUser,
    role,
    navigate,
    pushToast,
    chatOpen,
    setChatOpen,
    openChatThreadId,
    setOpenChatThreadId,
    supportUnreadCount,
  } = useLMS();

  const [threads, setThreads] = useState<ChatThreadView[]>([]);
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<string[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(false);
  const [threadsError, setThreadsError] = useState<unknown | null>(null);

  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [filterTab, setFilterTab] = useState<'all' | 'course' | 'dm' | 'guest'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [newDmOpen, setNewDmOpen] = useState(false);

  const [draftBody, setDraftBody] = useState('');
  const [pendingAttachment, setPendingAttachment] = useState<ChatAttachment | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<unknown | null>(null);
  const [sendCooldownMs, setSendCooldownMs] = useState(0);
  const [issuingReset, setIssuingReset] = useState(false);
  const [resetBanner, setResetBanner] = useState<ResetBannerState | null>(null);
  const [lightboxImage, setLightboxImage] = useState<ChatAttachment | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatOpenRef = useRef(chatOpen);
  const activeThreadIdRef = useRef(activeThreadId);

  useEffect(() => {
    chatOpenRef.current = chatOpen;
  }, [chatOpen]);

  useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
  }, [activeThreadId]);

  useEffect(() => {
    if (sendCooldownMs <= 0) return;
    const id = window.setInterval(() => {
      setSendCooldownMs((prev) => Math.max(0, prev - 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [sendCooldownMs]);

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

  const markThreadRead = useCallback(async (threadId: string) => {
    setThreads((prev) =>
      prev.map((t) => (t.id === threadId && t.unreadCount > 0 ? { ...t, unreadCount: 0 } : t))
    );
    try {
      unwrapResult(await api.support.markChatRead(threadId, generateRequestId()));
    } catch {
      // ignore network blips
    }
  }, []);

  // Honor external openChat(threadId) requests
  useEffect(() => {
    if (openChatThreadId) {
      setActiveThreadId(openChatThreadId);
      markThreadRead(openChatThreadId);
      setOpenChatThreadId(null);
    }
  }, [openChatThreadId, markThreadRead, setOpenChatThreadId]);

  // Initial load
  useEffect(() => {
    if (authUser) {
      fetchThreads();
    } else {
      setThreads([]);
      setContacts([]);
      setOnlineUserIds([]);
      setActiveThreadId(null);
      setThreadsError(null);
      setSendError(null);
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

    const connect = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/chat`;

      try {
        ws = new WebSocket(wsUrl);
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
        fetchThreads();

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
            const isViewingThisThread =
              chatOpenRef.current && activeThreadIdRef.current === incomingThread.id;

            const normalizedThread: ChatThreadView = isViewingThisThread
              ? { ...incomingThread, unreadCount: 0 }
              : incomingThread;

            setThreads((prev) => mergeThreadList(prev, normalizedThread));

            if (isViewingThisThread && incomingMsg.senderId !== authUser.id) {
              markThreadRead(incomingThread.id);
            } else if (!chatOpenRef.current && incomingMsg.senderId !== authUser.id) {
              const snippet =
                incomingMsg.body ||
                (incomingMsg.attachment ? `Sent ${incomingMsg.attachment.name}` : 'New message');
              const preview = snippet.length > 56 ? `${snippet.slice(0, 56)}…` : snippet;
              pushToast(`${incomingMsg.senderName}: ${preview}`, 'info');
            }
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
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
    };
  }, [authUser, fetchThreads, markThreadRead, pushToast]);

  // Select first thread automatically when entering expanded 2-pane mode with none selected
  useEffect(() => {
    if (chatOpen && expanded && !activeThreadId && threads.length > 0) {
      setActiveThreadId(threads[0].id);
      if (threads[0].unreadCount > 0) {
        markThreadRead(threads[0].id);
      }
    }
  }, [chatOpen, expanded, activeThreadId, threads, markThreadRead]);

  // Scroll to bottom when active thread messages update
  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId]
  );

  useEffect(() => {
    if (chatOpen && activeThread) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [chatOpen, activeThread?.id, activeThread?.messages.length]);

  // Clear stale reset banner when switching threads
  useEffect(() => {
    if (resetBanner && resetBanner.threadId !== activeThreadId) {
      setResetBanner(null);
    }
  }, [activeThreadId, resetBanner]);

  const totalUnread = useMemo(
    () => threads.reduce((sum, t) => sum + (t.unreadCount || 0), 0),
    [threads]
  );

  const guestUnread = useMemo(
    () => supportUnreadCount,
    [supportUnreadCount]
  );

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return threads.filter((t) => {
      if (filterTab !== 'all' && t.kind !== filterTab) return false;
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

  const handleSelectThread = (thread: ChatThreadView) => {
    setActiveThreadId(thread.id);
    setNewDmOpen(false);
    if (thread.unreadCount > 0) {
      markThreadRead(thread.id);
    }
  };

  const handleStartDm = async (contact: ChatContact) => {
    try {
      const data = unwrapResult(
        await api.support.startDm(contact.id, generateRequestId())
      );
      setThreads((prev) => mergeThreadList(prev, data.thread));
      setActiveThreadId(data.thread.id);
      setNewDmOpen(false);
      setFilterTab('all');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to start direct message.', 'error');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const mime = file.type.toLowerCase();
    if (!ALLOWED_FILE_MIMES.has(mime)) {
      pushToast('Supported files: PNG, JPG, WebP, GIF, PDF, TXT, or CSV.', 'error');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      pushToast('File exceeds the 5 MB attachment limit.', 'error');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      setPendingAttachment({
        name: file.name,
        mimeType: mime,
        sizeLabel: formatFileSize(file.size),
        dataUrl: reader.result,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeThread || sending || sendCooldownMs > 0) return;
    const text = draftBody.trim();
    if (!text && !pendingAttachment) return;

    setSending(true);
    setSendError(null);
    try {
      const data = unwrapResult(
        await api.support.sendChatMessage(
          activeThread.id,
          {
            body: text,
            attachment: pendingAttachment ?? undefined,
          },
          generateRequestId()
        )
      );
      setThreads((prev) => mergeThreadList(prev, { ...data.thread, unreadCount: 0 }));
      setDraftBody('');
      setPendingAttachment(null);
    } catch (err) {
      setSendError(err);
      const copy = getErrorCopy(err, 'mengirim pesan');
      if (copy.kind === 'rate_limited') {
        setSendCooldownMs(copy.retryAfterMs ?? 5000);
      }
      pushToast(copy.description, 'error');
    } finally {
      setSending(false);
    }
  };

  const handleIssueResetLink = async (postInChat = false) => {
    if (!activeThread || role !== 'dosen' || issuingReset) return;
    setIssuingReset(true);
    try {
      const data = unwrapResult(
        await api.support.sendChatResetLink(activeThread.id, postInChat, generateRequestId())
      );
      setThreads((prev) => mergeThreadList(prev, { ...data.thread, unreadCount: 0 }));
      setResetBanner({
        threadId: activeThread.id,
        token: data.token,
        studentName: data.studentName,
        studentNim: data.studentNim,
        expiresInMinutes: data.expiresInMinutes,
        copied: false,
        sentInChat: postInChat,
      });
      pushToast(
        postInChat
          ? `Reset link sent to ${data.studentName}`
          : `30-min reset link generated for ${data.studentName}`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to issue reset link.', 'error');
    } finally {
      setIssuingReset(false);
    }
  };

  const handleCopyResetLink = async () => {
    if (!resetBanner) return;
    const url = `${window.location.origin}/?reset=${encodeURIComponent(resetBanner.token)}`;
    try {
      await navigator.clipboard.writeText(url);
      setResetBanner((prev) => (prev ? { ...prev, copied: true } : prev));
      pushToast('Reset link copied to clipboard', 'success');
    } catch {
      pushToast('Copy failed. Select the token manually.', 'info');
    }
  };

  const handleSendResetInChat = async () => {
    if (!activeThread || !resetBanner || resetBanner.sentInChat) return;
    try {
      const url = `${window.location.origin}/?reset=${encodeURIComponent(resetBanner.token)}`;
      const data = unwrapResult(
        await api.support.sendChatMessage(
          activeThread.id,
          {
            body: `Here is your one-time 30-minute password reset link for NIM ${resetBanner.studentNim}: ${url} (Token: ${resetBanner.token})`,
          },
          generateRequestId()
        )
      );
      setThreads((prev) => mergeThreadList(prev, { ...data.thread, unreadCount: 0 }));
      setResetBanner((prev) => (prev ? { ...prev, sentInChat: true } : prev));
      pushToast('Reset link shared in chat', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not send reset link.', 'error');
    }
  };

  if (!authUser) return null;

  const otherOnlineCount = onlineUserIds.filter((id) => id !== authUser.id).length;

  const renderThreadListPane = () => (
    <div
      className={`flex flex-col h-full bg-[var(--bg-surface)] ${
        expanded ? 'w-[258px] shrink-0 border-r border-[var(--border-subtle)]' : 'w-full'
      }`}
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-[14px] font-semibold text-[var(--text-ink)] tracking-tight">Live Chat</h2>
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                wsConnected ? 'bg-[var(--semantic-success-solid)]' : 'bg-[var(--semantic-warning-solid)]'
              }`}
              title={wsConnected ? 'Connected live' : 'Reconnecting'}
            />
          </div>
          <p className="text-[11px] text-[var(--text-ink-3)] font-medium">
            {wsConnected
              ? otherOnlineCount > 0
                ? `${otherOnlineCount} active now`
                : 'Synced in real time'
              : 'Reconnecting…'}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setNewDmOpen((v) => !v)}
            title={role === 'dosen' ? 'New message to student' : 'Message a lecturer'}
            aria-label="Start new direct message"
            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
              newDmOpen
                ? 'bg-[var(--brand-action)] text-white'
                : 'text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)]'
            }`}
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? 'Compact view' : 'Expand 2-pane view'}
            aria-label={expanded ? 'Compact chat view' : 'Expand chat view'}
            className="hidden sm:inline-flex w-7 h-7 rounded-lg items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)] transition-colors"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          {!expanded && (
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              aria-label="Close live chat"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* New Direct Message Contact Picker */}
      {newDmOpen && (
        <div className="p-3 bg-[var(--bg-surface-2)]/90 border-b border-[var(--border-subtle)] space-y-2 shrink-0">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-[var(--text-ink-2)]">
              {role === 'dosen' ? 'Message a student' : 'Message a lecturer'}
            </span>
            <button
              type="button"
              onClick={() => setNewDmOpen(false)}
              className="text-[11px] text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
            >
              Cancel
            </button>
          </div>
          <div className="max-h-36 overflow-y-auto space-y-1">
            {contacts.map((c) => {
              const isOnline = onlineUserIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleStartDm(c)}
                  className="w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--brand-tint)]/70 border border-[var(--border-subtle)] text-left transition-colors"
                >
                  <span className="relative w-7 h-7 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-semibold flex items-center justify-center shrink-0">
                    {c.initials}
                    {isOnline && (
                      <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-[var(--semantic-success-solid)] ring-2 ring-[var(--bg-surface)]" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs font-medium text-[var(--text-ink)] truncate">
                      {c.name}
                    </span>
                    <span className="block text-[10.5px] text-[var(--text-ink-3)] truncate">
                      {c.nim ? `NIM ${c.nim}` : 'Faculty Lecturer'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Search & Filter Tabs */}
      <div className="px-3 pt-2.5 pb-2 space-y-2 border-b border-[var(--border-subtle)] shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chats, courses, NIM…"
            className="w-full pl-8 pr-3 py-1.5 text-xs bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded-lg text-[var(--text-ink-2)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:bg-[var(--bg-surface)] focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
          />
        </div>

        <div className="flex items-center gap-1">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'course', label: 'Courses' },
              { id: 'dm', label: 'Direct' },
              ...(role === 'dosen' ? [{ id: 'guest' as const, label: 'Support' }] : []),
            ] as const
          ).map((tab) => {
            const active = filterTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => tab.id === 'guest' ? navigate({ view: 'inbox' }) : setFilterTab(tab.id)}
                className={`flex-1 py-1 px-2 rounded-lg text-[11px] font-medium transition-colors flex items-center justify-center gap-1 whitespace-nowrap ${
                  active
                    ? 'bg-[var(--control-dark)] dark:bg-[var(--bg-surface-3)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)]'
                    : 'text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                <span>{tab.label}</span>
                {tab.id === 'guest' && guestUnread > 0 && (
                  <span
                    className={`font-mono-tabular text-[10px] font-semibold ${
                      active ? 'text-[var(--semantic-warning)]' : 'text-[var(--semantic-danger)]'
                    }`}
                  >
                    {guestUnread}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Thread Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)]">
        {loadingThreads && threads.length === 0 ? (
          <div className="p-3">
            <LoadingSkeleton variant="list" count={3} label="Memuat percakapan..." />
          </div>
        ) : threadsError && threads.length === 0 ? (
          <div className="p-3">
            <ErrorState
              compact
              error={threadsError}
              contextLabel="daftar percakapan"
              onRetry={fetchThreads}
            />
          </div>
        ) : filteredThreads.length === 0 ? (
          <div className="p-3">
            <EmptyState
              compact
              icon={MessageCircle}
              title={searchQuery ? 'Tidak ada percakapan cocok' : 'Belum ada percakapan'}
              description={
                searchQuery
                  ? 'Coba kata kunci atau filter lain.'
                  : 'Mulai pesan langsung dengan dosen atau mahasiswa.'
              }
              action={{
                label: 'Mulai Pesan Baru',
                onClick: () => setNewDmOpen(true),
              }}
            />
          </div>
        ) : (
          filteredThreads.map((thread) => {
            const selected = activeThreadId === thread.id;
            const lastMsg = thread.messages[thread.messages.length - 1];
            const previewText = lastMsg
              ? lastMsg.body ||
                (lastMsg.attachment ? `Attachment: ${lastMsg.attachment.name}` : '')
              : 'No messages yet. Say hello.';
            const online = isThreadCounterpartOnline(thread);

            return (
              <button
                key={thread.id}
                type="button"
                onClick={() => handleSelectThread(thread)}
                className={`w-full px-3.5 py-2.5 flex items-start gap-2.5 text-left transition-colors ${
                  selected ? 'bg-[var(--brand-tint-soft)]' : 'hover:bg-[var(--bg-surface-2)]'
                }`}
              >
                <span
                  className={`relative w-9 h-9 rounded-xl flex items-center justify-center text-xs font-semibold shrink-0 mt-0.5 ${
                    thread.kind === 'course'
                      ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      : thread.kind === 'guest'
                      ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                      : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                  }`}
                >
                  {thread.kind === 'course' ? (
                    <Users className="w-4 h-4" />
                  ) : thread.kind === 'guest' ? (
                    <ShieldAlert className="w-4 h-4" />
                  ) : (
                    getInitials(thread.title)
                  )}
                  {online && (
                    <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[var(--semantic-success-solid)] ring-2 ring-[var(--bg-surface)]" />
                  )}
                </span>

                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[12.5px] truncate ${
                        thread.unreadCount > 0
                          ? 'font-semibold text-[var(--text-ink)]'
                          : 'font-medium text-[var(--text-ink-2)]'
                      }`}
                    >
                      {thread.title}
                    </span>
                    <span className="text-[10px] text-[var(--text-ink-3)] font-mono-tabular shrink-0">
                      {thread.updatedAt.replace('Today, ', '')}
                    </span>
                  </span>
                  <span className="flex items-center justify-between gap-2 mt-0.5">
                    <span
                      className={`text-[11.5px] truncate ${
                        thread.unreadCount > 0 ? 'text-[var(--text-ink-2)] font-medium' : 'text-[var(--text-ink-3)]'
                      }`}
                    >
                      {previewText}
                    </span>
                    {thread.unreadCount > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--brand-action)] text-white font-mono-tabular text-[10px] font-semibold flex items-center justify-center shrink-0">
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
    </div>
  );

  const renderConversationPane = () => {
    if (!activeThread) {
      return (
        <div className="flex-1 flex flex-col bg-[var(--bg-canvas)]">
          <div className="px-4 py-3 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-end">
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              aria-label="Close live chat"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
            <MessageCircle className="w-7 h-7 text-[var(--border-strong)]" />
            <p className="text-sm font-medium text-[var(--text-ink-2)]">Select a conversation</p>
            <p className="text-xs text-[var(--text-ink-3)] max-w-[240px]">
              Choose a course group chat or direct message on the left to chat live.
            </p>
          </div>
        </div>
      );
    }

    const counterpartOnline = isThreadCounterpartOnline(activeThread);
    const showLecturerActions = role === 'dosen' && activeThread.kind === 'dm';

    return (
      <div className="flex-1 min-w-0 flex flex-col h-full bg-[var(--bg-canvas)]">
        {/* Conversation Header */}
        <div className="px-3.5 py-2.5 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {!expanded && (
              <button
                type="button"
                onClick={() => setActiveThreadId(null)}
                aria-label="Back to conversations"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)] shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-[13px] font-semibold text-[var(--text-ink)] truncate">
                  {activeThread.title}
                </p>
                {counterpartOnline && (
                  <span
                    className="w-2 h-2 rounded-full bg-[var(--semantic-success-solid)] shrink-0"
                    title="Online now"
                  />
                )}
              </div>
              <p className="text-[11px] text-[var(--text-ink-3)] truncate">{activeThread.subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {!expanded && (
              <button
                type="button"
                onClick={() => setExpanded(true)}
                title="Expand 2-pane view"
                aria-label="Expand chat view"
                className="hidden sm:inline-flex w-7 h-7 rounded-lg items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)]"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setChatOpen(false)}
              aria-label="Close live chat"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Lecturer Quick Actions Bar */}
        {showLecturerActions && (
          <div className="px-3.5 py-2 bg-[var(--bg-surface)]/95 border-b border-[var(--border-subtle)] flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={issuingReset}
              onClick={() => handleIssueResetLink(false)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] font-medium text-[var(--brand-text)] bg-[var(--brand-tint-soft)] hover:bg-[var(--brand-tint)]/80 disabled:opacity-50 transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 shrink-0" />
              <span>{issuingReset ? 'Generating…' : 'Issue Reset Link'}</span>
            </button>
            {activeThread.courseId && (
              <button
                type="button"
                onClick={() => {
                  navigate({
                    view: 'course',
                    courseId: activeThread.courseId!,
                    tab: 'ringkasan',
                  });
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11.5px] font-medium text-[var(--text-ink-2)] bg-[var(--bg-surface-3)] hover:bg-[var(--border-strong)]/80 transition-colors"
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0 text-[var(--text-ink-3)]" />
                <span>Open Course</span>
              </button>
            )}
          </div>
        )}

        {/* Issued One-Time Reset Link Banner */}
        {resetBanner && resetBanner.threadId === activeThread.id && (
          <div className="mx-3 mt-2.5 p-2.5 rounded-xl bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30/90 space-y-2 shrink-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11.5px] font-semibold text-[var(--semantic-success)]">
                  30-min reset link ready for {resetBanner.studentName}
                </p>
                <p className="text-[10.5px] font-mono-tabular text-[var(--semantic-success)] truncate mt-0.5">
                  Token: {resetBanner.token}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetBanner(null)}
                aria-label="Dismiss reset link"
                className="text-[var(--semantic-success)]/70 hover:text-[var(--semantic-success)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyResetLink}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--semantic-success)]/30 text-[11px] font-medium text-[var(--semantic-success)] hover:bg-[var(--semantic-success-tint)]/50"
              >
                {resetBanner.copied ? (
                  <Check className="w-3 h-3 text-[var(--semantic-success)]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{resetBanner.copied ? 'Copied' : 'Copy Link'}</span>
              </button>
              <button
                type="button"
                disabled={resetBanner.sentInChat}
                onClick={handleSendResetInChat}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--semantic-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 text-[var(--on-success-solid)] text-[11px] font-medium"
              >
                <Send className="w-3 h-3" />
                <span>{resetBanner.sentInChat ? 'Sent in Chat' : 'Send in Chat'}</span>
              </button>
            </div>
          </div>
        )}

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
          {activeThread.messages.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <p className="text-xs font-medium text-[var(--text-ink-2)]">Start the conversation</p>
              <p className="text-[11px] text-[var(--text-ink-3)]">
                Messages sync instantaneously across lecturer and student sessions.
              </p>
            </div>
          ) : (
            activeThread.messages.map((msg) => {
              const isOwn = msg.senderId === authUser.id;
              const imgAtt = isSafeImageAttachment(msg.attachment) ? msg.attachment : undefined;
              const docAtt =
                !imgAtt && isSafeDownloadableAttachment(msg.attachment)
                  ? msg.attachment
                  : undefined;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-1.5 mb-1 px-1">
                    {!isOwn && (
                      <span className="text-[11px] font-semibold text-[var(--text-ink-2)]">
                        {msg.senderName}
                      </span>
                    )}
                    {!isOwn && msg.senderRole === 'dosen' && (
                      <span className="text-[10px] font-medium text-[var(--brand-text)]">Lecturer</span>
                    )}
                    {!isOwn && msg.senderRole === 'guest' && (
                      <span className="text-[10px] font-medium text-[var(--semantic-warning)]">Login Help</span>
                    )}
                    <span className="text-[10px] text-[var(--text-ink-3)] font-mono-tabular">
                      {msg.createdAt.replace('Today, ', '')}
                    </span>
                  </div>

                  <div
                    className={`max-w-[84%] rounded-2xl px-3.5 py-2 text-[12.5px] leading-relaxed space-y-2 ${
                      isOwn
                        ? 'bg-[var(--brand-action)] text-white rounded-br-md'
                        : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] rounded-bl-md shadow-[0_1px_2px_rgba(15,23,42,0.03)]'
                    }`}
                  >
                    {msg.body && <p className="whitespace-pre-wrap break-words">{msg.body}</p>}

                    {imgAtt && (
                      <div className="space-y-1">
                        <button
                          type="button"
                          onClick={() => setLightboxImage(imgAtt)}
                          className="block rounded-xl overflow-hidden border border-black/10 focus:outline-none focus:ring-2 focus:ring-white/60"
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
                            className="inline-flex items-center gap-1 underline shrink-0"
                          >
                            <Download className="w-3 h-3" />
                            <span>Save</span>
                          </a>
                        </div>
                      </div>
                    )}

                    {docAtt && (
                      <a
                        href={docAtt.dataUrl}
                        download={docAtt.name}
                        className={`flex items-center gap-2.5 px-2.5 py-2 rounded-xl border transition-colors ${
                          isOwn
                            ? 'bg-white/15 border-white/25 text-white hover:bg-white/20'
                            : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]'
                        }`}
                      >
                        <FileText className="w-4 h-4 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[11.5px] font-medium truncate">
                            {docAtt.name}
                          </span>
                          <span className="block text-[10px] opacity-75">{docAtt.sizeLabel}</span>
                        </span>
                        <Download className="w-3.5 h-3.5 shrink-0 opacity-80" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Pending Attachment Preview */}
        {pendingAttachment && (
          <div className="px-3.5 py-2 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              {isSafeImageAttachment(pendingAttachment) ? (
                <img
                  src={pendingAttachment.dataUrl}
                  alt={pendingAttachment.name}
                  className="w-8 h-8 rounded-lg object-cover border border-[var(--border-subtle)] shrink-0"
                />
              ) : (
                <span className="w-8 h-8 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </span>
              )}
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--text-ink-2)] truncate">
                  {pendingAttachment.name}
                </p>
                <p className="text-[10.5px] text-[var(--text-ink-3)]">{pendingAttachment.sizeLabel}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPendingAttachment(null)}
              aria-label="Remove attachment"
              className="p-1 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {(sendError || sendCooldownMs > 0) && (() => {
          const errCopy = getErrorCopy(sendError, 'mengirim pesan');
          return (
            <div
              role="alert"
              aria-live="assertive"
              className="mx-3 mb-2 p-2.5 rounded-xl border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)]/75 text-[11px] flex items-start gap-2 shrink-0"
            >
              {sendCooldownMs > 0 ? (
                <Clock className="w-3.5 h-3.5 text-[var(--semantic-warning)] shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 text-[var(--semantic-danger)] shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[var(--semantic-danger)]">{errCopy.title}</p>
                <p className="text-[var(--text-ink-2)] mt-0.5">
                  {sendCooldownMs > 0
                    ? `Tunggu ${formatRetryAfterIndonesian(sendCooldownMs)} sebelum mengirim pesan lagi. Pesan Anda tetap tersimpan.`
                    : errCopy.description}
                </p>
              </div>
            </div>
          );
        })()}

        {/* Composer */}
        <form
          onSubmit={handleSendMessage}
          className="px-3 py-2.5 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] flex items-end gap-2 shrink-0"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.txt,.csv"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Attach image or file (max 5 MB)"
            aria-label="Attach image or file"
            className="w-8 h-8 rounded-xl flex items-center justify-center text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)] transition-colors shrink-0"
          >
            <Paperclip className="w-4 h-4" />
          </button>

          <textarea
            rows={1}
            value={draftBody}
            onChange={(e) => setDraftBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSendMessage();
              }
            }}
            placeholder={
              activeThread.kind === 'course'
                ? `Message ${activeThread.courseCode ?? 'course'}…`
                : 'Write a live message…'
            }
            className="flex-1 resize-none max-h-24 px-3 py-2 text-xs bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded-xl text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:bg-[var(--bg-surface)] focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)]"
          />

          <button
            type="submit"
            disabled={sending || sendCooldownMs > 0 || (!draftBody.trim() && !pendingAttachment)}
            aria-label="Send message"
            className="h-8 px-2.5 rounded-xl bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] disabled:opacity-45 text-white flex items-center justify-center gap-1 text-[11px] font-semibold transition-colors shrink-0"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            {sendCooldownMs > 0 && <span>{formatRetryAfterIndonesian(sendCooldownMs)}</span>}
          </button>
        </form>
      </div>
    );
  };

  return (
    <>
      {chatOpen && (
        <div className="fixed inset-0 z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setChatOpen(false)}>
          <section
            role="dialog"
            aria-label="LARAS Live Chat"
            onClick={(e) => e.stopPropagation()}
            className={`bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-[0_22px_54px_rgba(15,23,42,0.18)] overflow-hidden flex transition-[width,height] duration-200 ${
              expanded
                ? 'w-[760px] max-w-[calc(100vw-2rem)] h-[600px] max-h-[calc(100vh-4rem)]'
                : 'w-[420px] max-w-[calc(100vw-2rem)] h-[560px] max-h-[calc(100vh-4rem)]'
            }`}
          >
            {expanded ? (
              <>
                {renderThreadListPane()}
                {renderConversationPane()}
              </>
            ) : activeThread ? (
              renderConversationPane()
            ) : (
              renderThreadListPane()
            )}
          </section>
        </div>
      )}

      {/* Image Attachment Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-[var(--scrim-strong)] backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <div
            className="relative max-w-3xl max-h-[88vh] bg-[var(--bg-surface)] rounded-2xl overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-4">
              <span className="text-xs font-medium text-[var(--text-ink-2)] truncate">
                {lightboxImage.name}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={lightboxImage.dataUrl}
                  download={lightboxImage.name}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-text)] hover:underline"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="Close image preview"
                  className="p-1 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-3 bg-[var(--control-dark)] dark:bg-[var(--bg-surface-3)] dark:border dark:border-[var(--border-strong)] flex items-center justify-center overflow-auto">
              <img
                src={lightboxImage.dataUrl}
                alt={lightboxImage.name}
                className="max-h-[75vh] max-w-full object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};
