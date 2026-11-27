import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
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
import { useT } from '../i18n';
import {
  api,
  generateRequestId,
  unwrapResult,
  type SupportConversation,
} from '../data/api';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingSkeleton,
  OfflineBanner,
  SessionExpiredBanner,
  computeRetryDelayMs,
  formatRetryAfter,
  getErrorCopy,
} from './states';

export const SupportInboxView: React.FC = () => {
  const { authUser, role, navigate, pushToast, refreshSupportUnread } = useLMS();
  const t = useT();
  const [conversations, setConversations] = useState<SupportConversation[]>([]);
  const [maxLimit, setMaxLimit] = useState(3);
  const [selectedId, setSelectedId] = useState<string>('');
  const [replyText, setReplyText] = useState('');
  const [resetTokenBanner, setResetTokenBanner] = useState<{
    studentName: string;
    token: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<unknown | null>(null);
  const [actionError, setActionError] = useState<unknown | null>(null);
  const [rateLimitCooldownMs, setRateLimitCooldownMs] = useState(0);
  const [sendingReply, setSendingReply] = useState(false);
  const [pollFailures, setPollFailures] = useState(0);
  const [pollBackoffMs, setPollBackoffMs] = useState(0);
  const [pollCountdownMs, setPollCountdownMs] = useState(0);
  const currentUserId = useRef(authUser?.id ?? null);
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  const loadInbox = useCallback(async (showSkeleton = false) => {
    const userId = authUser?.id;
    if (!userId || role !== 'admin') return;
    if (showSkeleton) setLoading(true);
    try {
      const data = unwrapResult(await api.support.listInbox());
      if (currentUserId.current !== userId) return;
      setConversations(data.conversations);
      setMaxLimit(data.maxActiveLimit);
      setLoadError(null);
      setPollFailures(0);
      setPollBackoffMs(0);
      setPollCountdownMs(0);
      if (!selectedIdRef.current && data.conversations[0]) {
        setSelectedId(data.conversations[0].id);
        await api.support
          .inboxAction(data.conversations[0].id, 'mark_read', generateRequestId())
          .catch(() => undefined);
      }
      refreshSupportUnread();
    } catch (err) {
      if (currentUserId.current !== userId) return;
      setLoadError(err);
      const copied = getErrorCopy(err, 'kotak masuk dukungan');
      if (copied.kind === 'rate_limited') {
        const waitMs = copied.retryAfterMs ?? 5000;
        setRateLimitCooldownMs(waitMs);
      }
      setPollFailures((prev) => {
        const nextFailures = prev + 1;
        const nextDelay = computeRetryDelayMs(
          nextFailures - 1,
          copied.retryAfterMs,
          5000,
          60000
        );
        setPollBackoffMs(nextDelay);
        setPollCountdownMs(nextDelay);
        return nextFailures;
      });
    } finally {
      if (currentUserId.current === userId) setLoading(false);
    }
  }, [authUser?.id, role, refreshSupportUnread]);

  useEffect(() => {
    currentUserId.current = authUser?.id ?? null;
    setConversations([]);
    setSelectedId('');
    setResetTokenBanner(null);
    setReplyText('');
    setLoadError(null);
    setActionError(null);
    setRateLimitCooldownMs(0);
    setPollFailures(0);
    setPollBackoffMs(0);
    setPollCountdownMs(0);
    setLoading(Boolean(authUser?.id && role === 'admin'));
    if (!authUser?.id || role !== 'admin') return;
    void loadInbox(true);
  }, [authUser?.id, role, loadInbox]);

  // Polling with exponential backoff when poll fails
  useEffect(() => {
    if (!authUser?.id || role !== 'admin') return;
    const delayMs = pollFailures > 0 ? Math.max(5000, pollBackoffMs) : 15000;
    const timer = window.setTimeout(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadInbox(false);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [authUser?.id, pollFailures, pollBackoffMs, loadInbox]);

  // Countdown tick for polling backoff display
  useEffect(() => {
    if (pollCountdownMs <= 0) return;
    const id = window.setInterval(() => {
      setPollCountdownMs((prev) => Math.max(0, prev - 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [pollCountdownMs]);

  // Countdown tick for rate limit on reply/action
  useEffect(() => {
    if (rateLimitCooldownMs <= 0) return;
    const id = window.setInterval(() => {
      setRateLimitCooldownMs((prev) => Math.max(0, prev - 1000));
    }, 1000);
    return () => window.clearInterval(id);
  }, [rateLimitCooldownMs]);

  const selected = conversations.find((c) => c.id === selectedId) ?? conversations[0] ?? null;
  const activeList = conversations.filter((c) => c.status === 'active');
  const heldList = conversations.filter((c) => c.status === 'held');
  const resolvedList = conversations.filter((c) => c.status === 'resolved');

  const handleSelect = async (conv: SupportConversation) => {
    setSelectedId(conv.id);
    setActionError(null);
    try {
      unwrapResult(
        await api.support.inboxAction(conv.id, 'mark_read', generateRequestId())
      );
      void loadInbox(false);
    } catch { /* ignore */ }
  };

  const applyActionFailure = (err: unknown, context: string) => {
    setActionError(err);
    const copy = getErrorCopy(err, context);
    if (copy.kind === 'rate_limited') {
      setRateLimitCooldownMs(copy.retryAfterMs ?? 5000);
    }
    pushToast(copy.description, 'error');
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !replyText.trim() || sendingReply || rateLimitCooldownMs > 0) return;
    setSendingReply(true);
    setActionError(null);
    try {
      unwrapResult(
        await api.support.inboxReply(selected.id, replyText.trim(), generateRequestId())
      );
      setReplyText('');
      void loadInbox(false);
      pushToast(t('support.inbox.replySent'), 'success');
    } catch (err) {
      applyActionFailure(err, t('support.ctx.reply'));
    } finally {
      setSendingReply(false);
    }
  };

  const handleAction = async (action: 'resolve' | 'claim' | 'release' | 'verify') => {
    if (!selected || rateLimitCooldownMs > 0) return;
    setActionError(null);
    try {
      unwrapResult(
        await api.support.inboxAction(selected.id, action, generateRequestId())
      );
      void loadInbox(false);
      pushToast(
        action === 'resolve'
          ? t('support.inbox.resolvedToast')
          : action === 'verify'
          ? t('support.inbox.verifiedToast')
          : action === 'claim'
          ? t('support.inbox.claimedToast')
          : t('support.inbox.returnedToast'),
        'success'
      );
    } catch (err) {
      applyActionFailure(err, t('support.ctx.status'));
    }
  };

  const handleIssueReset = async () => {
    if (!selected || rateLimitCooldownMs > 0) return;
    setActionError(null);
    try {
      const data = unwrapResult(
        await api.support.inboxResetLink(selected.id, generateRequestId())
      );
      setResetTokenBanner(data);
      pushToast(t('support.inbox.resetIssuedFor', { name: data.studentName }), 'success');
    } catch (err) {
      applyActionFailure(err, t('support.ctx.resetLink'));
    }
  };

  const loadErrorCopy = loadError ? getErrorCopy(loadError, t('support.inbox.contextLabel')) : null;
  const actionErrorCopy = actionError ? getErrorCopy(actionError, t('support.ctx.action')) : null;

  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            {t('support.inbox.eyebrow', { active: activeList.length, max: maxLimit })}
          </p>
          <h1 className="text-2xl font-semibold text-[var(--text-ink)] tracking-tight mt-1">
            {t('support.inbox.title')}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadInbox(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {t('common.reload')}
        </button>
      </header>

      <OfflineBanner
        visible={
          (typeof navigator !== 'undefined' && !navigator.onLine) ||
          loadErrorCopy?.kind === 'offline' ||
          actionErrorCopy?.kind === 'offline'
        }
        onRetrySync={() => void loadInbox(false)}
      />

      {pollFailures > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 rounded-xl border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)]/60 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-start gap-2 text-[var(--semantic-warning)]">
            <Clock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                {t('support.inbox.pollDelayed', { attempt: pollFailures })}
              </p>
              <p className="text-[var(--text-ink-2)] mt-0.5">
                {pollCountdownMs > 0
                  ? t('support.inbox.retryingIn', { duration: formatRetryAfter(pollCountdownMs, t) })
                  : t('support.inbox.reconnecting')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadInbox(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/40 text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            {t('support.inbox.retryNow')}
          </button>
        </div>
      )}

      {resetTokenBanner && (
        <div className="p-4 rounded-xl bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <p className="font-semibold text-[var(--semantic-success)]">
              {t('support.inbox.resetIssuedFor', { name: resetTokenBanner.studentName })}
            </p>
            <p className="font-mono text-[var(--semantic-success)] mt-0.5 break-all">
              {`${window.location.origin}/?reset=${resetTokenBanner.token}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const link = `${window.location.origin}/?reset=${resetTokenBanner.token}`;
              navigator.clipboard?.writeText(link);
              setReplyText(t('support.inbox.resetReplyText', { link }));
              pushToast(t('support.inbox.linkCopied'), 'success');
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--semantic-success)]/30 text-[var(--semantic-success)] font-medium"
          >
            <Copy className="w-3.5 h-3.5" />
            {t('support.inbox.insertReply')}
          </button>
        </div>
      )}

      {loading ? (
        <LoadingSkeleton variant="chat" label={t('support.inbox.loading')} />
      ) : loadError && conversations.length === 0 ? (
        loadErrorCopy?.kind === 'expired' ? (
          <SessionExpiredBanner
            hasDraft={Boolean(replyText.trim())}
            onSignInAgain={() => {
              window.location.reload();
            }}
          />
        ) : (
          <ErrorState
            error={loadError}
            contextLabel={t('support.inbox.contextLabel')}
            onRetry={() => loadInbox(true)}
          />
        )
      ) : conversations.length === 0 ? (
        <EmptyState
          icon={LifeBuoy}
          title={t('support.inbox.emptyTitle')}
          description={t('support.inbox.emptyDescription')}
          action={{
            label: t('support.inbox.reloadInbox'),
            onClick: () => void loadInbox(true),
          }}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Rail: Active, Held Queue, Resolved */}
          <aside className="lg:col-span-4 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden divide-y divide-[var(--border-subtle)]">
            {(
              [
                ['support.inbox.sectionActive', activeList],
                ['support.inbox.sectionHeld', heldList],
                ['support.inbox.sectionResolved', resolvedList],
              ] as const
            ).map(([label, list]) => (
              <div key={label}>
                <div className="px-4 py-2 bg-[var(--bg-surface-2)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)] flex items-center justify-between">
                  <span>{t(label)}</span>
                  <span className="font-mono">{list.length}</span>
                </div>
                {list.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-[var(--text-ink-3)]">{t('support.inbox.noConversations')}</p>
                ) : (
                  list.map((conv) => (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => void handleSelect(conv)}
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
                <p className="text-sm font-medium text-[var(--text-ink)] mt-2">{t('support.inbox.selectConversation')}</p>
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
                      {t('support.inbox.assigned')} {selected.assignedLecturerName ?? t('support.inbox.unassigned')}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selected.verifiedBy ? <button
                      type="button"
                      onClick={handleIssueReset}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                      {t('support.inbox.issueReset')}
                    </button> : <button
                      type="button"
                      onClick={() => handleAction('verify')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                      {t('support.inbox.verifyGuest')}
                    </button>}
                    {selected.status === 'held' && (
                      <button
                        type="button"
                        onClick={() => handleAction('claim')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        {t('support.inbox.claim')}
                      </button>
                    )}
                    {selected.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => handleAction('release')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        {t('support.inbox.returnToHeld')}
                      </button>
                    )}
                    {selected.status !== 'resolved' && (
                      <button
                        type="button"
                        onClick={() => handleAction('resolve')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {t('support.inbox.resolve')}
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

                {(actionErrorCopy || rateLimitCooldownMs > 0) && (
                  <div
                    role="alert"
                    aria-live="assertive"
                    className="mx-4 mb-2 p-3 rounded-lg border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)]/70 flex items-start gap-2 text-xs"
                  >
                    <AlertTriangle className="w-4 h-4 text-[var(--semantic-danger)] shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[var(--semantic-danger)]">
                        {actionErrorCopy?.title ?? t('support.inbox.rateLimitTitle')}
                      </p>
                      <p className="text-[var(--text-ink-2)] mt-0.5">
                        {rateLimitCooldownMs > 0
                          ? t('support.inbox.rateLimitedDesc', { duration: formatRetryAfter(rateLimitCooldownMs, t) })
                          : actionErrorCopy?.description}
                      </p>
                    </div>
                  </div>
                )}

                <form onSubmit={handleReply} className="p-4 border-t border-[var(--border-subtle)] flex gap-2">
                  <input
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={t('support.inbox.replyPlaceholder')}
                    className="flex-1 px-3.5 py-2 rounded-lg border border-[var(--border-strong)] text-sm"
                  />
                  <button
                    type="submit"
                    disabled={!replyText.trim() || sendingReply || rateLimitCooldownMs > 0}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    {sendingReply
                      ? t('common.sending')
                      : rateLimitCooldownMs > 0
                      ? t('support.inbox.waitDuration', { duration: formatRetryAfter(rateLimitCooldownMs, t) })
                      : t('support.inbox.sendReply')}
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
