import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Inbox,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Unlink,
  UserCheck,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import {
  AdminSupportSummaryDTO,
  AdminTicketDetailDTO,
  AdminTicketSummaryDTO,
  AdminUserDirectoryRowDTO,
  ApiError,
  PipelineStatus,
  TicketPriority,
  TicketSource,
  api,
  generateRequestId,
  toApiError,
  unwrapResult,
} from '../../data/api';
import type { TicketCopilotProposalDTO } from '../../shared/adminTicketCopilot';
import {
  PIPELINE_COLUMNS,
  PIPELINE_LABEL_KEYS,
  PRIORITY_LABEL_KEYS,
  SOURCE_LABEL_KEYS,
  formatSlaRemaining,
  formatTicketAgeSince,
  getInitialsFromName,
  getPriorityBadgeClass,
  getSlaBadgeMeta,
  groupTicketsByPipeline,
} from '../../shared/adminCrm';
import { useI18n, type TranslationKey } from '../../i18n';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingSkeleton,
  LogoLoader,
} from '../states';
import { AnimatedDrawer, ErrorShake } from '../motion';
import { Select } from '../ui/controls';
import { AdminMiniRing, AdminSegmentedBar } from './AdminCharts';

interface AdminSupportBoardViewProps {
  initialTicketRef?: string;
}

const SENDER_ROLE_LABEL_KEYS: Record<string, TranslationKey> = {
  admin: 'adminUsers.role.adminShort',
  dosen: 'auth.role.lecturer',
  lecturer: 'auth.role.lecturer',
  mahasiswa: 'auth.role.student',
  guest: 'adminCrm.source.guest',
};

export const AdminSupportBoardView: React.FC<AdminSupportBoardViewProps> = ({
  initialTicketRef,
}) => {
  const { role, navigate, pushToast, refreshSupportUnread } = useLMS();
  const { t, locale, formatDateTime, formatNumber } = useI18n();

  const [tickets, setTickets] = useState<AdminTicketSummaryDTO[]>([]);
  const [countsByStatus, setCountsByStatus] = useState<Record<PipelineStatus, number>>({
    baru: 0,
    ditangani: 0,
    menunggu_pengguna: 0,
    selesai: 0,
  });
  const [summary, setSummary] = useState<AdminSupportSummaryDTO | null>(null);
  const [admins, setAdmins] = useState<AdminUserDirectoryRowDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  // Filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | TicketSource>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [mobileColumn, setMobileColumn] = useState<PipelineStatus>('baru');
  const [draggedRef, setDraggedRef] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<PipelineStatus | null>(null);

  // Drawer state
  const [selectedRef, setSelectedRef] = useState<string | null>(initialTicketRef ?? null);
  const [detail, setDetail] = useState<AdminTicketDetailDTO | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<ApiError | null>(null);
  const [patching, setPatching] = useState(false);

  // Reply & internal notes
  const [replyBody, setReplyBody] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);
  const [noteBody, setNoteBody] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);

  // Link user form
  const [linkMode, setLinkMode] = useState<'nim' | 'email' | 'userId'>('nim');
  const [linkValue, setLinkValue] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  // Guest reset link
  const [guestActionBusy, setGuestActionBusy] = useState(false);
  const [issuedResetUrl, setIssuedResetUrl] = useState<string | null>(null);
  const [copiedReset, setCopiedReset] = useState(false);

  // AI Ticket Copilot
  const [copilot, setCopilot] = useState<TicketCopilotProposalDTO | null>(null);
  const [copilotDraft, setCopilotDraft] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotExecuting, setCopilotExecuting] = useState(false);

  useEffect(() => {
    setCopilot(null);
    setCopilotDraft('');
  }, [selectedRef]);

  useEffect(() => {
    if (initialTicketRef) {
      setSelectedRef(initialTicketRef);
    }
  }, [initialTicketRef]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    if (role !== 'admin') return;
    let active = true;
    void api.admin
      .listUsersDirectory({ role: 'admin', pageSize: 100 })
      .then((res) => {
        if (!active) return;
        setAdmins(unwrapResult(res).users);
      })
      .catch(() => {
        // Ignore non-fatal admin lookup error
      });
    return () => {
      active = false;
    };
  }, [role]);

  const loadBoard = useCallback(async () => {
    if (role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const [listRes, summaryRes] = await Promise.all([
        api.admin.listTickets({
          query: debouncedQuery || undefined,
          source: sourceFilter === 'all' ? undefined : sourceFilter,
          assignee: assigneeFilter === 'all' ? undefined : assigneeFilter,
          page: 1,
          pageSize: 100,
        }),
        api.admin.getSupportSummary(),
      ]);
      const listData = unwrapResult(listRes);
      const sumData = unwrapResult(summaryRes);
      setTickets(listData.tickets);
      setCountsByStatus(listData.countsByStatus);
      setSummary(sumData);
      void refreshSupportUnread();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setLoading(false);
    }
  }, [assigneeFilter, debouncedQuery, refreshSupportUnread, role, sourceFilter]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  const loadTicketDetail = useCallback(
    async (ref: string) => {
      setDetailLoading(true);
      setDetailError(null);
      setLinkError(null);
      setIssuedResetUrl(null);
      setCopiedReset(false);
      try {
        const res = unwrapResult(await api.admin.getTicketDetail(ref));
        setDetail(res.ticket);
      } catch (err) {
        setDetailError(toApiError(err));
        setDetail(null);
      } finally {
        setDetailLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (selectedRef) {
      void loadTicketDetail(selectedRef);
    } else {
      setDetail(null);
      setDetailError(null);
    }
  }, [loadTicketDetail, selectedRef]);

  useEffect(() => {
    if (!selectedRef) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedRef(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedRef]);

  const grouped = useMemo(() => groupTicketsByPipeline(tickets), [tickets]);

  const handlePipelineChange = async (ref: string, nextStatus: PipelineStatus) => {
    const existing = tickets.find((ticket) => ticket.ref === ref);
    if (existing && existing.pipelineStatus === nextStatus) return;
    setPatching(true);
    try {
      const res = unwrapResult(
        await api.admin.updateTicket(ref, { pipelineStatus: nextStatus }, generateRequestId())
      );
      if (detail?.ref === ref) setDetail(res.ticket);
      pushToast(
        t('adminSupport.toast.moved', { ref, status: t(PIPELINE_LABEL_KEYS[nextStatus]) }),
        'success'
      );
      await loadBoard();
    } catch (err) {
      pushToast(toApiError(err).message || t('adminSupport.error.updateStatusFailed'), 'error');
    } finally {
      setPatching(false);
    }
  };

  const handlePatchTicket = async (
    patch: { pipelineStatus?: PipelineStatus; priority?: TicketPriority; assigneeId?: string | null }
  ) => {
    if (!detail) return;
    setPatching(true);
    try {
      const res = unwrapResult(
        await api.admin.updateTicket(detail.ref, patch, generateRequestId())
      );
      setDetail(res.ticket);
      pushToast(t('adminSupport.toast.updated'), 'success');
      await loadBoard();
    } catch (err) {
      pushToast(toApiError(err).message || t('adminSupport.error.updateFailed'), 'error');
    } finally {
      setPatching(false);
    }
  };

  const handleRunCopilot = async () => {
    if (!detail) return;
    setCopilotLoading(true);
    try {
      const result = unwrapResult(
        await api.admin.runTicketCopilot(detail.ref, locale === 'en' ? 'en' : 'id')
      );
      setCopilot(result);
      setCopilotDraft(result.draftReply);
    } catch {
      pushToast(t('adminSupport.copilot.failedToast'), 'error');
    } finally {
      setCopilotLoading(false);
    }
  };

  const handleExecuteCopilot = async () => {
    if (!detail || !copilot || !copilot.proposedAction.canExecuteDirectly) return;
    if (copilot.proposedAction.kind === 'escalate_manual') return;
    const cleanDraft = copilotDraft.trim();
    if (!cleanDraft) return;
    setCopilotExecuting(true);
    try {
      const res = unwrapResult(
        await api.admin.executeTicketCopilot(
          detail.ref,
          {
            actionKind: copilot.proposedAction.kind,
            replyBody: cleanDraft,
          },
          generateRequestId()
        )
      );
      setDetail(res.ticket);
      setCopilot(null);
      setCopilotDraft('');
      await loadBoard();
      void refreshSupportUnread();
      pushToast(
        res.actionExecuted === 'send_password_reset_token' && res.maskedTargetEmail
          ? t('adminSupport.copilot.resetSentToast', { email: res.maskedTargetEmail })
          : t('adminSupport.copilot.repliedToast'),
        'success'
      );
    } catch (err) {
      const apiErr = toApiError(err);
      pushToast(apiErr.message || t('adminSupport.copilot.failedToast'), 'error');
    } finally {
      setCopilotExecuting(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !replyBody.trim()) return;
    setReplyBusy(true);
    try {
      const res = unwrapResult(
        await api.admin.replyToTicket(detail.ref, replyBody.trim(), generateRequestId())
      );
      setDetail(res.ticket);
      setReplyBody('');
      pushToast(t('adminSupport.toast.replySent'), 'success');
      await loadBoard();
    } catch (err) {
      pushToast(toApiError(err).message || t('adminSupport.error.replyFailed'), 'error');
    } finally {
      setReplyBusy(false);
    }
  };

  const handleAddInternalNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !noteBody.trim()) return;
    setNoteBusy(true);
    try {
      const res = unwrapResult(
        await api.admin.addTicketInternalNote(detail.ref, noteBody.trim(), generateRequestId())
      );
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              internalNotes: [...prev.internalNotes, res.note],
              noteCount: prev.noteCount + 1,
            }
          : prev
      );
      setNoteBody('');
      pushToast(t('adminSupport.toast.noteSaved'), 'success');
      await loadBoard();
    } catch (err) {
      pushToast(toApiError(err).message || t('adminSupport.error.noteFailed'), 'error');
    } finally {
      setNoteBusy(false);
    }
  };

  const handleLinkUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !linkValue.trim()) return;
    setLinkBusy(true);
    setLinkError(null);
    try {
      const clean = linkValue.trim();
      const input =
        linkMode === 'email'
          ? { email: clean }
          : linkMode === 'userId'
          ? { userId: clean }
          : { nim: clean };
      const res = unwrapResult(
        await api.admin.linkTicketUser(detail.ref, input, generateRequestId())
      );
      setDetail(res.ticket);
      setLinkValue('');
      pushToast(t('adminSupport.toast.userLinked'), 'success');
      await loadBoard();
    } catch (err) {
      const apiErr = toApiError(err);
      if (apiErr.code === 'AMBIGUOUS_USER_MATCH' || apiErr.status === 409) {
        setLinkError(t('adminSupport.error.linkAmbiguous'));
      } else if (apiErr.code === 'NOT_FOUND' || apiErr.status === 404) {
        setLinkError(t('adminSupport.error.linkNotFound'));
      } else {
        setLinkError(apiErr.message || t('adminSupport.error.linkFailed'));
      }
    } finally {
      setLinkBusy(false);
    }
  };

  const handleUnlinkUser = async () => {
    if (!detail) return;
    setLinkBusy(true);
    setLinkError(null);
    try {
      const res = unwrapResult(
        await api.admin.linkTicketUser(detail.ref, { unlink: true }, generateRequestId())
      );
      setDetail(res.ticket);
      pushToast(t('adminSupport.toast.userUnlinked'), 'info');
      await loadBoard();
    } catch (err) {
      setLinkError(toApiError(err).message || t('adminSupport.error.unlinkFailed'));
    } finally {
      setLinkBusy(false);
    }
  };

  const handleVerifyGuest = async () => {
    if (!detail) return;
    setGuestActionBusy(true);
    try {
      unwrapResult(await api.support.inboxAction(detail.ref, 'verify', generateRequestId()));
      pushToast(t('adminSupport.toast.guestVerified'), 'success');
      await loadTicketDetail(detail.ref);
    } catch (err) {
      pushToast(toApiError(err).message || t('adminSupport.error.verifyGuestFailed'), 'error');
    } finally {
      setGuestActionBusy(false);
    }
  };

  const handleIssueGuestResetLink = async () => {
    if (!detail) return;
    setGuestActionBusy(true);
    try {
      if (detail.source === 'guest') {
        try {
          const res = unwrapResult(
            await api.support.inboxResetLink(detail.ref, generateRequestId())
          );
          const url = `${window.location.origin}/?reset=${encodeURIComponent(res.token)}`;
          setIssuedResetUrl(url);
          pushToast(t('adminSupport.toast.resetLinkIssued', { name: res.studentName }), 'success');
          return;
        } catch (guestErr) {
          const apiErr = toApiError(guestErr);
          if (!detail.linkedUser || detail.linkedUser.role !== 'mahasiswa') {
            throw apiErr;
          }
        }
      }
      if (detail.linkedUser?.role === 'mahasiswa') {
        const res = unwrapResult(
          await api.roster.issueResetLink(detail.linkedUser.id, generateRequestId())
        );
        const url = `${window.location.origin}/?reset=${encodeURIComponent(res.token)}`;
        setIssuedResetUrl(url);
        pushToast(t('adminSupport.toast.resetLinkIssued', { name: res.studentName }), 'success');
      }
    } catch (err) {
      pushToast(
        toApiError(err).message || t('adminSupport.error.resetRequiresVerifyLink'),
        'error'
      );
    } finally {
      setGuestActionBusy(false);
    }
  };

  const handleCopyResetUrl = async () => {
    if (!issuedResetUrl) return;
    try {
      await navigator.clipboard.writeText(issuedResetUrl);
      setCopiedReset(true);
      window.setTimeout(() => setCopiedReset(false), 2000);
    } catch {
      pushToast(t('adminSupport.toast.copyManual'), 'info');
    }
  };

  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  // First load: one loader for the whole page, so the summary cannot push the filters down later.
  if (summary === null && !error) return <LogoLoader label={t('adminSupport.loading')} />;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-12 space-y-5">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            {t('adminSupport.eyebrow')}
          </p>
          <h1 className="text-2xl font-bold text-[var(--text-ink)] tracking-tight mt-1 flex items-center gap-2">
            <Inbox className="w-6 h-6 text-[var(--brand-text)]" aria-hidden="true" />
            {t('nav.item.dukungan')}
          </h1>
          <p className="text-xs text-[var(--text-ink-2)] mt-1">
            {t('adminSupport.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {summary && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
              <span className="px-2.5 py-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)]">
                {t('adminSupport.summary.open')}{' '}
                <strong className="font-mono text-[var(--text-ink)]">
                  {formatNumber(summary.openTickets)}
                </strong>
              </span>
              {summary.breachedSlaCount > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]">
                  {t('adminSupport.summary.breached')}{' '}
                  <strong className="font-mono">{formatNumber(summary.breachedSlaCount)}</strong>
                </span>
              )}
              {summary.warningSlaCount > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                  {t('adminSupport.summary.warning')}{' '}
                  <strong className="font-mono">{formatNumber(summary.warningSlaCount)}</strong>
                </span>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={() => void loadBoard()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            {t('common.reload')}
          </button>
        </div>
      </header>

      {/* Visual Support Telemetry Strip: Pipeline Distribution + SLA Health Gauge */}
      {(summary || tickets.length > 0) && (() => {
        const openCount = summary?.openTickets ?? (grouped.baru.length + grouped.ditangani.length + grouped.menunggu_pengguna.length);
        const breached = summary?.breachedSlaCount ?? 0;
        const warning = summary?.warningSlaCount ?? 0;
        const onTrack = Math.max(0, openCount - breached - warning);
        const slaHealthPct = openCount > 0 ? Math.round(((openCount - breached) / openCount) * 100) : 100;
        return (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <section className="lg:col-span-8 bento-card p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
                  {t('adminSupport.drawer.pipelineLabel')}
                </h2>
                <span className="font-mono text-[11px] font-semibold text-[var(--text-ink-2)] tabular-nums">
                  {formatNumber(tickets.length)}
                </span>
              </div>
              <AdminSegmentedBar
                height={10}
                formatValue={formatNumber}
                onSelect={(id) => setMobileColumn(id as PipelineStatus)}
                segments={[
                  { id: 'baru', label: t(PIPELINE_LABEL_KEYS.baru), value: grouped.baru.length, color: 'var(--brand-action)' },
                  { id: 'ditangani', label: t(PIPELINE_LABEL_KEYS.ditangani), value: grouped.ditangani.length, color: 'var(--semantic-info)' },
                  { id: 'menunggu_pengguna', label: t(PIPELINE_LABEL_KEYS.menunggu_pengguna), value: grouped.menunggu_pengguna.length, color: 'var(--semantic-warning)' },
                  { id: 'selesai', label: t(PIPELINE_LABEL_KEYS.selesai), value: grouped.selesai.length, color: 'var(--semantic-success)' },
                ]}
              />
            </section>

            <section className="lg:col-span-4 bento-card p-4 sm:p-5 flex items-center justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-ink-3)]">SLA</p>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 text-[var(--semantic-success)] font-medium">
                    <span className="w-2 h-2 rounded-full bg-[var(--semantic-success)]" aria-hidden="true" />
                    <strong className="font-mono">{formatNumber(onTrack)}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[var(--semantic-warning)] font-medium">
                    <span className="w-2 h-2 rounded-full bg-[var(--semantic-warning)]" aria-hidden="true" />
                    {t('adminSupport.summary.warning')} <strong className="font-mono">{formatNumber(warning)}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 text-[var(--semantic-danger)] font-medium">
                    <span className="w-2 h-2 rounded-full bg-[var(--semantic-danger)]" aria-hidden="true" />
                    {t('adminSupport.summary.breached')} <strong className="font-mono">{formatNumber(breached)}</strong>
                  </span>
                </div>
              </div>
              <AdminMiniRing
                pct={slaHealthPct}
                size={52}
                strokeWidth={5}
                color={breached > 0 ? 'var(--semantic-danger)' : warning > 0 ? 'var(--semantic-warning)' : 'var(--semantic-success)'}
              />
            </section>
          </div>
        );
      })()}

      {/* Filters Bar */}
      <section
        aria-label={t('adminSupport.filter.sectionAria')}
        className="bento-card p-3.5 flex flex-wrap items-center gap-2.5"
      >
        <div className="relative flex-1 min-w-[200px]">
          <Search
            className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label={t('adminSupport.filter.searchAria')}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t('adminSupport.filter.searchPlaceholder')}
            className="w-full pl-8 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
          />
        </div>

        <Select
          aria-label={t('adminSupport.filter.sourceAria')}
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as 'all' | TicketSource)}
          className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
        >
          <option value="all">{t('adminSupport.filter.sourceAll')}</option>
          <option value="guest">{t('adminCrm.source.guest')}</option>
          <option value="in_app">{t('adminCrm.source.inApp')}</option>
        </Select>

        <Select
          aria-label={t('adminSupport.filter.assigneeAria')}
          value={assigneeFilter}
          onChange={(e) => setAssigneeFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
        >
          <option value="all">{t('adminSupport.filter.assigneeAll')}</option>
          <option value="unassigned">{t('adminSupport.unassigned')}</option>
          {admins.map((adm) => (
            <option key={adm.id} value={adm.id}>
              {adm.name}
            </option>
          ))}
        </Select>

        {(searchInput || sourceFilter !== 'all' || assigneeFilter !== 'all') && (
          <button
            type="button"
            onClick={() => {
              setSearchInput('');
              setSourceFilter('all');
              setAssigneeFilter('all');
            }}
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            {t('adminUsers.filter.reset')}
          </button>
        )}
      </section>

      {/* Board Area */}
      {loading && tickets.length === 0 ? (
        <LogoLoader
          embedded={Boolean(searchInput || sourceFilter !== 'all' || assigneeFilter !== 'all')}
          label={t('adminSupport.loading')}
        />
      ) : error && tickets.length === 0 ? (
        <ErrorState error={error} contextLabel={t('adminSupport.contextLabel')} onRetry={() => void loadBoard()} />
      ) : (
        <>
          {/* Mobile Column Switcher */}
          <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {PIPELINE_COLUMNS.map((col) => {
              const count = grouped[col.id].length;
              const active = mobileColumn === col.id;
              return (
                <button
                  key={col.id}
                  type="button"
                  onClick={() => setMobileColumn(col.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap border transition-colors ${
                    active
                      ? 'bg-[var(--brand-action)] text-[var(--on-brand)] border-[var(--brand-action)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] border-[var(--border-subtle)]'
                  }`}
                >
                  {t(col.labelKey)} ({formatNumber(count)})
                </button>
              );
            })}
          </div>

          {/* 4-Column Kanban Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 items-start">
            {PIPELINE_COLUMNS.map((col) => {
              const colTickets = grouped[col.id];
              const colLabel = t(col.labelKey);
              const isHiddenMobile = mobileColumn !== col.id;
              const isDropTarget = dragOverCol === col.id;

              return (
                <section
                  key={col.id}
                  aria-label={t('adminSupport.column.aria', { label: colLabel })}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (dragOverCol !== col.id) setDragOverCol(col.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverCol === col.id) setDragOverCol(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOverCol(null);
                    const ref = e.dataTransfer.getData('text/plain') || draggedRef;
                    setDraggedRef(null);
                    if (ref) {
                      void handlePipelineChange(ref, col.id);
                    }
                  }}
                  className={`${
                    isHiddenMobile ? 'hidden lg:flex' : 'flex'
                  } flex-col rounded-2xl border bg-[var(--bg-surface)] min-h-[280px] transition-colors ${
                    isDropTarget
                      ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)]/50'
                      : 'border-[var(--border-subtle)]'
                  }`}
                >
                  <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-ink-2)]">
                      {colLabel}
                    </h2>
                    <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] font-mono text-[11px] font-semibold text-[var(--text-ink-2)]">
                      {formatNumber(colTickets.length)}
                      {countsByStatus[col.id] !== colTickets.length && !debouncedQuery && sourceFilter === 'all' && assigneeFilter === 'all'
                        ? ''
                        : ''}
                    </span>
                  </div>

                  <div className="p-3 space-y-2.5 flex-1">
                    {colTickets.length === 0 ? (
                      <div className="py-8 px-3 text-center">
                        <p className="text-xs text-[var(--text-ink-3)]">
                          {t('adminSupport.column.empty', { stage: colLabel.toLowerCase() })}
                        </p>
                      </div>
                    ) : (
                      colTickets.map((ticket) => {
                        const sla = getSlaBadgeMeta(ticket.slaState, undefined, t);
                        const activeCard = selectedRef === ticket.ref;
                        return (
                          <article
                            key={ticket.id}
                            draggable
                            onDragStart={(e) => {
                              setDraggedRef(ticket.ref);
                              e.dataTransfer.setData('text/plain', ticket.ref);
                            }}
                            onDragEnd={() => {
                              setDraggedRef(null);
                              setDragOverCol(null);
                            }}
                            onClick={() => setSelectedRef(ticket.ref)}
                            className={`rounded-xl border p-3.5 cursor-pointer transition-all space-y-2.5 bg-[var(--bg-surface-2)]/50 hover:bg-[var(--bg-surface-2)] ${
                              activeCard
                                ? 'border-[var(--brand-action)] ring-2 ring-[var(--brand-action)]/20'
                                : 'border-[var(--border-subtle)]'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <span className="font-mono text-[11px] font-bold text-[var(--brand-text)]">
                                  {ticket.ref}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                                    ticket.source === 'guest'
                                      ? 'bg-[var(--semantic-accent-tint)] text-[var(--semantic-accent)]'
                                      : 'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)]'
                                  }`}
                                >
                                  {t(SOURCE_LABEL_KEYS[ticket.source])}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${getPriorityBadgeClass(
                                    ticket.priority
                                  )}`}
                                >
                                  {t(PRIORITY_LABEL_KEYS[ticket.priority])}
                                </span>
                              </div>
                              {ticket.unreadCount > 0 && (
                                <span
                                  title={t('adminOverview.kpi.unreadMessages', { count: ticket.unreadCount })}
                                  className="px-1.5 py-0.5 rounded-full bg-[var(--brand-action)] text-[var(--on-brand)] font-mono text-[10px] font-bold shrink-0"
                                >
                                  {formatNumber(ticket.unreadCount)}
                                </span>
                              )}
                            </div>

                            <p className="text-xs font-semibold text-[var(--text-ink)] line-clamp-2 leading-snug">
                              {ticket.subject || t('adminSupport.card.noSubject')}
                            </p>

                            {ticket.lastMessagePreview && (
                              <p className="text-[11px] text-[var(--text-ink-3)] line-clamp-2">
                                {ticket.lastMessagePreview}
                              </p>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                              <span className="text-[var(--text-ink-2)] truncate max-w-[150px]">
                                {ticket.linkedUser ? ticket.linkedUser.name : t('adminSupport.card.unlinkedGuest')}
                              </span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${sla.badgeClass}`}>
                                {sla.label}
                              </span>
                            </div>

                            <div
                              className="pt-2 border-t border-[var(--border-subtle)] flex flex-col gap-2 text-[10px] text-[var(--text-ink-3)]"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex items-center justify-between gap-2 min-w-0">
                                {ticket.assignee ? (
                                  <span className="inline-flex items-center gap-1 min-w-0 truncate">
                                    <span className="w-4 h-4 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] font-bold text-[9px] inline-flex items-center justify-center shrink-0">
                                      {getInitialsFromName(ticket.assignee.name)}
                                    </span>
                                    <span className="truncate">{ticket.assignee.name}</span>
                                  </span>
                                ) : (
                                  <span className="truncate">{t('adminSupport.unassigned')}</span>
                                )}
                                <span className="shrink-0 whitespace-nowrap">
                                  {formatTicketAgeSince(ticket.createdAt, undefined, t)}
                                </span>
                              </div>

                              <Select
                                aria-label={t('adminSupport.card.changeStatusAria', { ref: ticket.ref })}
                                value={ticket.pipelineStatus}
                                disabled={patching}
                                onChange={(e) =>
                                  void handlePipelineChange(
                                    ticket.ref,
                                    e.target.value as PipelineStatus
                                  )
                                }
                                className="w-full px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-ink-2)]"
                              >
                                {PIPELINE_COLUMNS.map((opt) => (
                                  <option key={opt.id} value={opt.id}>
                                    {t(opt.labelKey)}
                                  </option>
                                ))}
                              </Select>
                            </div>
                          </article>
                        );
                      })
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}

      {/* Side Drawer for Selected Ticket */}
      <AnimatedDrawer
        open={Boolean(selectedRef)}
        side="right"
        onClose={() => setSelectedRef(null)}
        ariaLabel={selectedRef ? t('adminSupport.drawer.aria', { ref: selectedRef }) : undefined}
        panelClassName="w-full max-w-xl h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden"
      >
            {/* Drawer Header */}
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[var(--brand-text)]">
                    {selectedRef}
                  </span>
                  {detail && (() => {
                    const detailSla = getSlaBadgeMeta(detail.slaState, undefined, t);
                    return (
                      <>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            detail.source === 'guest'
                              ? 'bg-[var(--semantic-accent-tint)] text-[var(--semantic-accent)]'
                              : 'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)]'
                          }`}
                        >
                          {t(SOURCE_LABEL_KEYS[detail.source])}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${detailSla.badgeClass}`}
                        >
                          {detailSla.label}
                        </span>
                      </>
                    );
                  })()}
                </div>
                <h2 className="text-base font-bold text-[var(--text-ink)] truncate">
                  {detail?.subject ?? t('adminSupport.drawer.loading')}
                </h2>
                {detail && (
                  <p className="text-[11px] text-[var(--text-ink-3)] flex items-center gap-1.5">
                    <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>
                      {formatSlaRemaining(detail.slaDueAt, detail.pipelineStatus, undefined, t)}
                    </span>
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSelectedRef(null)}
                aria-label={t('adminSupport.drawer.closeAria')}
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {detailLoading && !detail ? (
                <LoadingSkeleton variant="drawer-detail" label={t('adminSupport.drawer.loading')} />
              ) : detailError && !detail ? (
                <ErrorState
                  error={detailError}
                  contextLabel={t('adminSupport.drawer.contextLabel')}
                  onRetry={() => {
                    if (selectedRef) void loadTicketDetail(selectedRef);
                  }}
                />
              ) : !detail ? (
                <EmptyState
                  compact
                  icon={Inbox}
                  title={t('adminSupport.drawer.notFoundTitle')}
                  description={t('adminSupport.drawer.notFoundDesc')}
                />
              ) : (
                <>
                  {/* Pipeline, Priority, Assignee Controls */}
                  <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-[var(--bg-surface-2)]/70 border border-[var(--border-subtle)] text-xs">
                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-ink-3)] mb-1">
                        {t('adminSupport.drawer.pipelineLabel')}
                      </label>
                      <Select
                        aria-label={t('adminSupport.drawer.pipelineLabel')}
                        disabled={patching}
                        value={detail.pipelineStatus}
                        onChange={(e) =>
                          void handlePatchTicket({
                            pipelineStatus: e.target.value as PipelineStatus,
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                      >
                        {PIPELINE_COLUMNS.map((c) => (
                          <option key={c.id} value={c.id}>
                            {t(c.labelKey)}
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-ink-3)] mb-1">
                        {t('adminSupport.drawer.priorityLabel')}
                      </label>
                      <Select
                        aria-label={t('adminSupport.drawer.priorityAria')}
                        disabled={patching}
                        value={detail.priority}
                        onChange={(e) =>
                          void handlePatchTicket({
                            priority: e.target.value as TicketPriority,
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                      >
                        {(['low', 'normal', 'high', 'urgent'] as TicketPriority[]).map((p) => (
                          <option key={p} value={p}>
                            {t(PRIORITY_LABEL_KEYS[p])}
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-[var(--text-ink-3)] mb-1">
                        {t('adminSupport.drawer.assigneeLabel')}
                      </label>
                      <Select
                        aria-label={t('adminSupport.drawer.assigneeAria')}
                        disabled={patching}
                        value={detail.assigneeId ?? ''}
                        onChange={(e) =>
                          void handlePatchTicket({
                            assigneeId: e.target.value ? e.target.value : null,
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                      >
                        <option value="">{t('adminSupport.unassigned')}</option>
                        {admins.map((adm) => (
                          <option key={adm.id} value={adm.id}>
                            {adm.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </section>

                  {/* Linked Account & Linker */}
                  <section className="rounded-xl border border-[var(--border-subtle)] p-4 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                        {t('adminSupport.linker.heading')}
                      </h3>
                      {detail.linkedUser && (
                        <button
                          type="button"
                          disabled={linkBusy}
                          onClick={() => void handleUnlinkUser()}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)]"
                        >
                          <Unlink className="w-3 h-3" aria-hidden="true" />
                          {t('adminErrors.drawer.unlink')}
                        </button>
                      )}
                    </div>

                    {detail.linkedUser ? (
                      <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-[var(--text-ink)]">
                            {detail.linkedUser.name}
                          </p>
                          <p className="text-[11px] text-[var(--text-ink-3)]">
                            {detail.linkedUser.email}
                            {detail.linkedUser.nim
                              ? ` · ${t('impersonation.dialog.nimLabel', { nim: detail.linkedUser.nim })}`
                              : ''}
                            {detail.linkedUser.program ? ` · ${detail.linkedUser.program}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const uid = detail.linkedUser!.id;
                            setSelectedRef(null);
                            navigate({ view: 'admin_user', userId: uid });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-semibold text-[var(--brand-text)] hover:border-[var(--brand-action)]"
                        >
                          <span>{t('adminSupport.linker.profile360')}</span>
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={handleLinkUser} className="space-y-2.5">
                        <p className="text-[11px] text-[var(--text-ink-3)]">
                          {t('adminSupport.linker.emptyHint')}
                        </p>
                        {linkError && (
                          <ErrorShake triggerKey={linkError}>
                            <div
                              role="alert"
                              className="flex items-start gap-2 px-3 py-2 rounded-lg bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] text-[11px] font-medium"
                            >
                              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                              <span>{linkError}</span>
                            </div>
                          </ErrorShake>
                        )}
                        <div className="flex flex-wrap gap-2">
                          <Select
                            aria-label={t('adminSupport.linker.modeAria')}
                            value={linkMode}
                            onChange={(e) =>
                              setLinkMode(e.target.value as 'nim' | 'email' | 'userId')
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)]"
                          >
                            <option value="nim">NIM</option>
                            <option value="email">{t('adminSupport.linker.modeEmail')}</option>
                            <option value="userId">{t('adminUser360.profile.userId')}</option>
                          </Select>
                          <input
                            type="text"
                            value={linkValue}
                            onChange={(e) => setLinkValue(e.target.value)}
                            placeholder={
                              linkMode === 'email'
                                ? t('adminSupport.linker.emailPlaceholder')
                                : linkMode === 'userId'
                                ? t('adminSupport.linker.userIdPlaceholder')
                                : t('adminSupport.linker.nimPlaceholder')
                            }
                            className="flex-1 min-w-[140px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                          />
                          <button
                            type="submit"
                            disabled={linkBusy || !linkValue.trim()}
                            className="btn-brand px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50"
                          >
                            {linkBusy ? t('adminSupport.linker.linking') : t('adminSupport.linker.linkBtn')}
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Guest verification & reset link */}
                    {(detail.source === 'guest' || detail.linkedUser?.role === 'mahasiswa') && (
                      <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          {detail.source === 'guest' && (
                            <button
                              type="button"
                              disabled={guestActionBusy || Boolean(detail.verifiedBy)}
                              onClick={() => void handleVerifyGuest()}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                                detail.verifiedBy
                                  ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/30 text-[var(--semantic-success)]'
                                  : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-ink)] hover:border-[var(--brand-action)]'
                              }`}
                            >
                              {detail.verifiedBy ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{t('adminSupport.guest.verified')}</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                                  <span>{t('adminSupport.guest.verifyBtn')}</span>
                                </>
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={guestActionBusy}
                            onClick={() => void handleIssueGuestResetLink()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:border-[var(--brand-action)] disabled:opacity-50"
                          >
                            <KeyRound className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                            <span>{t('adminSupport.guest.issueResetBtn')}</span>
                          </button>
                        </div>

                        {issuedResetUrl && (
                          <div className="p-2.5 rounded-lg bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/30 flex items-center justify-between gap-2">
                            <p className="font-mono text-[11px] text-[var(--text-ink)] truncate">
                              {issuedResetUrl}
                            </p>
                            <button
                              type="button"
                              onClick={() => void handleCopyResetUrl()}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[var(--bg-surface)] text-[11px] font-semibold text-[var(--text-ink)] shrink-0"
                            >
                              {copiedReset ? (
                                <>
                                  <Check className="w-3 h-3 text-[var(--semantic-success)]" aria-hidden="true" />
                                  <span>{t('common.copied')}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" aria-hidden="true" />
                                  <span>{t('common.copy')}</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </section>

                  {/* Linked Error Events */}
                  {detail.linkedErrors && detail.linkedErrors.length > 0 && (
                    <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-[var(--semantic-warning)]" aria-hidden="true" />
                          {t('adminSupport.linkedErrors.heading', {
                            count: formatNumber(detail.linkedErrors.length),
                          })}
                        </h3>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRef(null);
                            navigate({ view: 'galat' });
                          }}
                          className="text-[11px] font-medium text-[var(--brand-text)] hover:underline"
                        >
                          {t('adminSupport.linkedErrors.viewAll')}
                        </button>
                      </div>
                      <ul className="space-y-1.5">
                        {detail.linkedErrors.map((err) => {
                          const is5xx = err.status >= 500 || err.status === 0;
                          return (
                            <li key={err.id}>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedRef(null);
                                  navigate({ view: 'galat', errorId: err.id });
                                }}
                                className="w-full text-left px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] hover:border-[var(--brand-action)] transition-colors flex items-center justify-between gap-2"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold shrink-0 ${
                                      is5xx
                                        ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                                        : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                                    }`}
                                  >
                                    {err.status === 0 ? 'NET' : err.status}
                                  </span>
                                  <span className="font-mono text-[11px] text-[var(--text-ink)] truncate">
                                    {err.route}
                                  </span>
                                </div>
                                <span className="font-mono text-[10px] text-[var(--text-ink-3)] shrink-0">
                                  {formatTicketAgeSince(err.createdAt, undefined, t)}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  )}

                  {/* AI Ticket Copilot */}
                  <section className="rounded-xl border border-[var(--brand-action)]/30 bg-[var(--bg-surface)] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-7 h-7 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="text-xs font-semibold text-[var(--text-ink)]">
                              {t('adminSupport.copilot.title')}
                            </h3>
                            {copilot && (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                  copilot.tier === 'routine'
                                    ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                                    : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                                }`}
                              >
                                {copilot.tier === 'routine'
                                  ? t('adminSupport.copilot.tierRoutine')
                                  : t('adminSupport.copilot.tierEscalate')}
                              </span>
                            )}
                            {copilot && (
                              <span className="text-[10px] font-mono text-[var(--text-ink-3)]">
                                {copilot.source === 'ai' && copilot.modelUsed
                                  ? t('adminAi.digest.sourceAi', { model: copilot.modelUsed })
                                  : t('adminAi.digest.sourceRules')}
                              </span>
                            )}
                          </div>
                          {!copilot && (
                            <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
                              {t('adminSupport.copilot.idleDesc')}
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={copilotLoading || copilotExecuting}
                        onClick={() => void handleRunCopilot()}
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--brand-action)]/30 bg-[var(--brand-tint)] text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] disabled:opacity-50 shrink-0"
                      >
                        {copilotLoading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {copilotLoading
                            ? t('adminSupport.copilot.analyzing')
                            : copilot
                              ? t('adminSupport.copilot.reanalyzeBtn')
                              : t('adminSupport.copilot.analyzeBtn')}
                        </span>
                      </button>
                    </div>

                    {copilot && (
                      <div className="space-y-2.5 pt-1 border-t border-[var(--border-subtle)]">
                        <p className="text-xs text-[var(--text-ink)] leading-relaxed">
                          {copilot.summary}
                        </p>

                        <div
                          className={`rounded-lg border px-3 py-2 text-xs ${
                            copilot.proposedAction.canExecuteDirectly
                              ? 'border-[var(--semantic-success)]/30 bg-[var(--semantic-success-tint)]/60 text-[var(--text-ink)]'
                              : 'border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)]/60 text-[var(--text-ink)]'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 font-semibold">
                            {copilot.proposedAction.kind === 'send_password_reset_token' ? (
                              <KeyRound className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" aria-hidden="true" />
                            ) : copilot.proposedAction.canExecuteDirectly ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" aria-hidden="true" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 text-[var(--semantic-warning)] shrink-0" aria-hidden="true" />
                            )}
                            <span>
                              {t('adminSupport.copilot.proposedAction')}: {copilot.proposedAction.label}
                            </span>
                          </div>
                          {copilot.proposedAction.blockedReason && (
                            <p className="text-[11px] text-[var(--text-ink-2)] mt-1">
                              {copilot.proposedAction.blockedReason}
                            </p>
                          )}
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-[var(--text-ink-2)]">
                            {t('adminSupport.copilot.draftLabel')}
                          </label>
                          <textarea
                            rows={3}
                            value={copilotDraft}
                            onChange={(e) => setCopilotDraft(e.target.value)}
                            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {copilot.proposedAction.canExecuteDirectly && (
                            <button
                              type="button"
                              disabled={copilotExecuting || !copilotDraft.trim()}
                              onClick={() => void handleExecuteCopilot()}
                              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--brand-action)] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-50"
                            >
                              {copilotExecuting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              ) : (
                                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              <span>
                                {copilotExecuting
                                  ? t('adminSupport.copilot.running')
                                  : t('adminSupport.copilot.runAndSendBtn')}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={copilotExecuting || !copilotDraft.trim()}
                            onClick={() => {
                              setReplyBody(copilotDraft);
                              setCopilot(null);
                            }}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface)] disabled:opacity-50"
                          >
                            {t('adminSupport.copilot.useDraftBtn')}
                          </button>
                          <button
                            type="button"
                            disabled={copilotExecuting}
                            onClick={() => setCopilot(null)}
                            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)] ml-auto"
                          >
                            {t('adminSupport.copilot.dismissBtn')}
                          </button>
                        </div>
                      </div>
                    )}
                  </section>

                  {/* Conversation Messages */}
                  <section className="space-y-2.5">
                    <h3 className="text-xs font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
                      <MessageSquare className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                      {t('adminSupport.conversation.heading', {
                        count: formatNumber(detail.messages.length),
                      })}
                    </h3>
                    <div className="space-y-2.5">
                      {detail.messages.map((m) => {
                        const isStaff = m.senderRole === 'admin' || m.senderRole === 'lecturer';
                        const senderRoleKey = SENDER_ROLE_LABEL_KEYS[m.senderRole];
                        return (
                          <div
                            key={m.id}
                            className={`rounded-xl p-3 text-xs space-y-1 border ${
                              isStaff
                                ? 'bg-[var(--brand-tint-soft)] border-[var(--brand-action)]/25'
                                : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 font-semibold text-[var(--text-ink)]">
                                <span>{m.senderName}</span>
                                <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[10px] font-medium text-[var(--text-ink-3)] capitalize">
                                  {senderRoleKey ? t(senderRoleKey) : m.senderRole}
                                </span>
                                {m.actedByAdminName && (
                                  <span className="px-1.5 py-0.5 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-[10px] font-medium">
                                    {t('audit.actedBy')} {m.actedByAdminName}
                                  </span>
                                )}
                              </div>
                              <span className="font-mono text-[10px] text-[var(--text-ink-3)]">
                                {formatDateTime(m.createdAt, {
                                  day: 'numeric',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                            <p className="text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
                              {m.body}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    <form onSubmit={handleSendReply} className="space-y-2 pt-1">
                      <textarea
                        rows={3}
                        value={replyBody}
                        onChange={(e) => setReplyBody(e.target.value)}
                        placeholder={t('adminSupport.conversation.replyPlaceholder')}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                      />
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={replyBusy || !replyBody.trim()}
                          className="btn-brand inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{replyBusy ? t('common.sending') : t('adminSupport.conversation.sendReply')}</span>
                        </button>
                      </div>
                    </form>
                  </section>

                  {/* Internal Notes */}
                  <section className="rounded-xl border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)]/35 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold text-[var(--text-ink)] flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-[var(--semantic-warning)]" aria-hidden="true" />
                        {t('adminSupport.notes.heading')}
                      </h3>
                      <span className="font-mono text-[10px] text-[var(--text-ink-3)]">
                        {t('adminSupport.notes.count', { count: detail.internalNotes.length })}
                      </span>
                    </div>

                    {detail.internalNotes.length === 0 ? (
                      <p className="text-[11px] text-[var(--text-ink-3)]">
                        {t('adminSupport.notes.empty')}
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {detail.internalNotes.map((note) => (
                          <div
                            key={note.id}
                            className="p-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-semibold text-[var(--text-ink)] flex items-center gap-1">
                                <ShieldCheck
                                  className="w-3 h-3 text-[var(--semantic-warning)]"
                                  aria-hidden="true"
                                />
                                {note.authorName}
                              </span>
                              <span className="font-mono text-[10px] text-[var(--text-ink-3)]">
                                {formatDateTime(note.createdAt, {
                                  day: 'numeric',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                            <p className="text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
                              {note.body}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    <form onSubmit={handleAddInternalNote} className="space-y-2">
                      <textarea
                        rows={2}
                        value={noteBody}
                        onChange={(e) => setNoteBody(e.target.value)}
                        placeholder={t('adminSupport.notes.placeholder')}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--semantic-warning)]"
                      />
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={noteBusy || !noteBody.trim()}
                          className="px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
                        >
                          {noteBusy ? t('common.saving') : t('adminSupport.notes.saveBtn')}
                        </button>
                      </div>
                    </form>
                  </section>
                </>
              )}
            </div>
      </AnimatedDrawer>
    </div>
  );
};
