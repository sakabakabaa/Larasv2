import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  LifeBuoy,
  RefreshCw,
  Send,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { apiRequest } from '../utils/apiClient';

interface SupportMessage {
  id: string;
  sender: 'guest' | 'lecturer';
  senderName: string;
  body: string;
  createdAt: string;
}

interface SupportConversation {
  id: string;
  nim: string;
  studentId: string;
  studentName: string;
  status: 'active' | 'held' | 'resolved';
  assignedLecturerId: string | null;
  assignedLecturerName: string | null;
  unreadByLecturer: number;
  unreadByGuest: number;
  verifiedBy?: string | null;
  updatedAt: string;
  messages: SupportMessage[];
}

export const SupportInboxView: React.FC = () => {
  const { authUser, pushToast, refreshSupportUnread } = useLMS();
  const [conversations, setConversations] = useState<SupportConversation[]>([]);
  const [maxLimit, setMaxLimit] = useState(3);
  const [selectedId, setSelectedId] = useState<string>('');
  const [replyText, setReplyText] = useState('');
  const [resetTokenBanner, setResetTokenBanner] = useState<{
    studentName: string;
    token: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const currentUserId = useRef(authUser?.id ?? null);

  const loadInbox = async () => {
    const userId = authUser?.id;
    if (!userId) return;
    try {
      const data = await apiRequest<{
        conversations: SupportConversation[];
        maxActiveLimit: number;
      }>('/api/support/inbox');
      if (currentUserId.current !== userId) return;
      setConversations(data.conversations);
      setMaxLimit(data.maxActiveLimit);
      if (!selectedId && data.conversations[0]) {
        setSelectedId(data.conversations[0].id);
        await apiRequest(`/api/support/inbox/${encodeURIComponent(data.conversations[0].id)}/action`, {
          method: 'POST', body: { action: 'mark_read' },
        }).catch(() => {});
      }
      refreshSupportUnread();
    } catch (err) {
      if (currentUserId.current !== userId) return;
      pushToast(err instanceof Error ? err.message : 'Failed to load support inbox.', 'error');
    } finally {
      if (currentUserId.current === userId) setLoading(false);
    }
  };

  useEffect(() => {
    currentUserId.current = authUser?.id ?? null;
    setConversations([]);
    setSelectedId('');
    setResetTokenBanner(null);
    setReplyText('');
    setLoading(Boolean(authUser?.id));
    if (!authUser?.id) return;
    loadInbox();
  }, [authUser?.id]);

  const selected = conversations.find((c) => c.id === selectedId) ?? conversations[0] ?? null;
  const activeList = conversations.filter((c) => c.status === 'active');
  const heldList = conversations.filter((c) => c.status === 'held');
  const resolvedList = conversations.filter((c) => c.status === 'resolved');

  const handleSelect = async (conv: SupportConversation) => {
    setSelectedId(conv.id);
    try {
      await apiRequest(`/api/support/inbox/${encodeURIComponent(conv.id)}/action`, {
        method: 'POST',
        body: { action: 'mark_read' },
      });
      loadInbox();
    } catch { /* ignore */ }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !replyText.trim()) return;
    try {
      await apiRequest(`/api/support/inbox/${encodeURIComponent(selected.id)}/reply`, {
        method: 'POST',
        body: { body: replyText.trim() },
      });
      setReplyText('');
      loadInbox();
      pushToast('Reply sent to student', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Reply failed.', 'error');
    }
  };

  const handleAction = async (action: 'resolve' | 'claim' | 'release' | 'verify') => {
    if (!selected) return;
    try {
      await apiRequest(`/api/support/inbox/${encodeURIComponent(selected.id)}/action`, {
        method: 'POST',
        body: { action },
      });
      loadInbox();
      pushToast(
        action === 'resolve'
          ? 'Conversation marked resolved'
          : action === 'verify'
          ? 'Guest verified for this conversation'
          : action === 'claim'
          ? 'Claimed conversation from held queue'
          : 'Returned conversation to the held queue',
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  };

  const handleIssueReset = async () => {
    if (!selected) return;
    try {
      const data = await apiRequest<{ token: string; studentName: string }>(
        `/api/support/inbox/${encodeURIComponent(selected.id)}/reset-link`,
        { method: 'POST' }
      );
      setResetTokenBanner(data);
      pushToast(`Issued one-time reset link for ${data.studentName}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not issue reset link.', 'error');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            Verified Student Support · Active Cap {activeList.length}/{maxLimit}
          </p>
          <h1 className="text-2xl font-semibold text-[var(--text-ink)] tracking-tight mt-1">
            Support Inbox
          </h1>
        </div>
        <button
          type="button"
          onClick={loadInbox}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </header>

      {resetTokenBanner && (
        <div className="p-4 rounded-xl bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <p className="font-semibold text-[var(--semantic-success)]">
              One-Time Reset Link Issued for {resetTokenBanner.studentName}
            </p>
            <p className="font-mono text-[var(--semantic-success)] mt-0.5">
              {`${window.location.origin}/?reset=${resetTokenBanner.token}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const link = `${window.location.origin}/?reset=${resetTokenBanner.token}`;
              navigator.clipboard?.writeText(link);
              setReplyText(`Here is your one-time password reset link (valid 30 min): ${link}`);
              pushToast('Copied link & pasted into reply draft', 'success');
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--semantic-success)]/30 text-[var(--semantic-success)] font-medium"
          >
            <Copy className="w-3.5 h-3.5" />
            Insert in Reply
          </button>
        </div>
      )}

      {loading ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-10 text-center text-xs text-[var(--text-ink-3)]">
          Loading support inbox...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Rail: Active, Held Queue, Resolved */}
          <aside className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)]">
            {(
              [
                ['Active Chats', activeList],
                ['Held Queue (Waiting)', heldList],
                ['Resolved', resolvedList],
              ] as const
            ).map(([label, list]) => (
              <div key={label}>
                <div className="px-4 py-2 bg-[var(--bg-surface-2)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)] flex items-center justify-between">
                  <span>{label}</span>
                  <span className="font-mono">{list.length}</span>
                </div>
                {list.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-[var(--text-ink-3)]">None</p>
                ) : (
                  list.map((conv) => (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => handleSelect(conv)}
                      className={`w-full text-left px-4 py-3 border-t border-[var(--border-subtle)] transition-colors ${
                        selected?.id === conv.id ? 'bg-[var(--brand-tint-soft)]' : 'hover:bg-[var(--bg-surface-2)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-[var(--text-ink)] truncate">
                          {conv.studentName}
                        </p>
                        {conv.unreadByLecturer > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-[var(--brand-action)] text-white">
                            {conv.unreadByLecturer}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-ink-3)] mt-0.5 flex items-center justify-between">
                        <span className="font-mono">NIM {conv.nim}</span>
                        <span>{conv.updatedAt}</span>
                      </p>
                    </button>
                  ))
                )}
              </div>
            ))}
          </aside>

          {/* Right Thread */}
          <section className="lg:col-span-8 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden flex flex-col min-h-[460px]">
            {!selected ? (
              <div className="flex-1 flex flex-col items-center justify-center p-10 text-center">
                <LifeBuoy className="w-7 h-7 text-[var(--text-ink-3)]" />
                <p className="text-sm font-medium text-[var(--text-ink)] mt-2">Select a verified student conversation</p>
              </div>
            ) : (
              <>
                <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-semibold text-[var(--text-ink)]">
                        {selected.studentName} (NIM {selected.nim})
                      </h2>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          selected.status === 'active'
                            ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                            : selected.status === 'held'
                            ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                            : 'bg-[var(--bg-surface-3)] text-[var(--text-ink-2)]'
                        }`}
                      >
                        {selected.status}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                      Assigned: {selected.assignedLecturerName ?? 'Unassigned (Held Queue)'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selected.verifiedBy ? <button
                      type="button"
                      onClick={handleIssueReset}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                      Issue Reset Link
                    </button> : <button
                      type="button"
                      onClick={() => handleAction('verify')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                      Verify Guest
                    </button>}
                    {selected.status === 'held' && (
                      <button
                        type="button"
                        onClick={() => handleAction('claim')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        Claim
                      </button>
                    )}
                    {selected.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => handleAction('release')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        Return to Held Queue
                      </button>
                    )}
                    {selected.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => handleAction('resolve')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Resolve
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex-1 p-5 space-y-3 overflow-y-auto max-h-[45vh]">
                  {selected.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-3.5 rounded-xl text-xs sm:text-sm max-w-[85%] ${
                        m.sender === 'lecturer'
                          ? 'ml-auto bg-[var(--brand-tint)] border border-[var(--brand-action)]/25 text-[var(--text-ink)]'
                          : 'bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-ink-2)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 text-[11px] text-[var(--text-ink-3)] mb-1">
                        <span className="font-semibold text-[var(--text-ink-2)]">{m.senderName}</span>
                        <span>{m.createdAt}</span>
                      </div>
                      <p className="whitespace-pre-wrap">{m.body}</p>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleReply} className="p-4 border-t border-[var(--border-subtle)] flex gap-2">
                  <input
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Reply to student..."
                    className="flex-1 px-3.5 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
                  />
                  <button
                    type="submit"
                    disabled={!replyText.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Reply
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
