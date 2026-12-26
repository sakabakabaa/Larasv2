import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Filter,
  Link2,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Ticket,
  Unlink,
  User,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useI18n } from '../../i18n';
import {
  AdminErrorsListParams,
  AdminUserDirectoryRowDTO,
  ApiError,
  ErrorEventDTO,
  ErrorEventSource,
  ErrorSummary24hDTO,
  api,
  generateRequestId,
  toApiError,
  unwrapResult,
} from '../../data/api';
import { buildCodingAgentErrorPrompt } from '../../shared/errorAgentPrompt';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingSkeleton,
  LogoLoader,
} from '../states';
import { AnimatedDrawer, ErrorShake } from '../motion';
import { DateTimeField, Select } from '../ui/controls';
import {
  AdminHorizontalBarChart,
  AdminSegmentedBar,
  AdminTimelineChart,
  type TimelineBucket,
} from './AdminCharts';

interface AdminErrorsViewProps {
  initialErrorId?: string;
  initialPreset?: '24h' | 'ai';
}

type TimeRangePreset = 'all' | '1h' | '24h' | '7d' | 'custom';
type StatusFilterMode =
  | 'all'
  | '4xx'
  | '5xx'
  | '0'
  | '400'
  | '401'
  | '403'
  | '404'
  | '429'
  | '500'
  | '502'
  | '503'
  | 'custom';

const PAGE_SIZE = 25;

function getStatusBadgeClass(status: number): string {
  if (status === 0 || status >= 500) {
    return 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border-[var(--semantic-danger)]/30';
  }
  if (status >= 400) {
    return 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30';
  }
  return 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border-[var(--border-subtle)]';
}

function getSourceBadgeClass(source: ErrorEventSource): string {
  return source === 'server'
    ? 'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)]'
    : 'bg-[var(--semantic-accent-tint)] text-[var(--semantic-accent)]';
}

function toIsoFromLocalInput(value: string): string | undefined {
  if (!value.trim()) return undefined;
  const ts = Date.parse(value);
  if (!Number.isFinite(ts)) return undefined;
  return new Date(ts).toISOString();
}

export const AdminErrorsView: React.FC<AdminErrorsViewProps> = ({
  initialErrorId,
  initialPreset,
}) => {
  const { role, navigate, pushToast, setErrors24hCount } = useLMS();
  const { t, formatDateTime, formatRelativeTime, formatNumber } = useI18n();

  const formatErrorAge = useCallback(
    (iso: string): string => {
      const parsed = Date.parse(iso);
      if (!Number.isFinite(parsed)) return '-';
      const mins = Math.max(0, Math.floor((Date.now() - parsed) / 60_000));
      if (mins < 1) return t('chat.time.justNow');
      if (mins < 60) return formatRelativeTime(-mins, 'minute', { style: 'short' });
      const hours = Math.floor(mins / 60);
      if (hours < 24) return formatRelativeTime(-hours, 'hour', { style: 'short' });
      const days = Math.floor(hours / 24);
      return formatRelativeTime(-days, 'day', { style: 'short' });
    },
    [formatRelativeTime, t]
  );

  const [sourceFilter, setSourceFilter] = useState<'all' | ErrorEventSource>('all');
  const [statusMode, setStatusMode] = useState<StatusFilterMode>('all');
  const [customStatusCode, setCustomStatusCode] = useState('');
  const [routeInput, setRouteInput] = useState(() => (initialPreset === 'ai' ? 'ai:' : ''));
  const [debouncedRoute, setDebouncedRoute] = useState(() =>
    initialPreset === 'ai' ? 'ai:' : ''
  );
  const [userIdInput, setUserIdInput] = useState('');
  const [debouncedUserId, setDebouncedUserId] = useState('');
  const [ticketRefInput, setTicketRefInput] = useState('');
  const [debouncedTicketRef, setDebouncedTicketRef] = useState('');
  const [timePreset, setTimePreset] = useState<TimeRangePreset>(() =>
    initialPreset === '24h' || initialPreset === 'ai' ? '24h' : 'all'
  );
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [firstLoadDone, setFirstLoadDone] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [errors, setErrors] = useState<ErrorEventDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<ErrorSummary24hDTO>({
    last24h: 0,
    serverLast24h: 0,
    clientLast24h: 0,
    aiFailuresLast24h: 0,
    topRoutes: [],
  });

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [selectedId, setSelectedId] = useState<string | null>(initialErrorId ?? null);
  const [detail, setDetail] = useState<ErrorEventDTO | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<ApiError | null>(null);
  const [agentPromptOpen, setAgentPromptOpen] = useState(false);
  const [agentPromptNotes, setAgentPromptNotes] = useState('');
  const [copiedAgentPrompt, setCopiedAgentPrompt] = useState(false);

  useEffect(() => {
    setAgentPromptOpen(false);
    setAgentPromptNotes('');
    setCopiedAgentPrompt(false);
  }, [detail?.id]);
  const [copiedRequestId, setCopiedRequestId] = useState(false);

  // Drawer link controls
  const [ticketLinkInput, setTicketLinkInput] = useState('');
  const [userLinkInput, setUserLinkInput] = useState('');
  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userSuggestions, setUserSuggestions] = useState<AdminUserDirectoryRowDTO[]>([]);
  const [userSearchBusy, setUserSearchBusy] = useState(false);
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => {
    if (initialPreset === 'ai') {
      setRouteInput('ai:');
      setDebouncedRoute('ai:');
      setTimePreset('24h');
      setPage(1);
    } else if (initialPreset === '24h') {
      setTimePreset('24h');
      setPage(1);
    }
  }, [initialPreset]);

  useEffect(() => {
    if (initialErrorId) {
      setSelectedId(initialErrorId);
    }
  }, [initialErrorId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedRoute(routeInput.trim());
      setDebouncedUserId(userIdInput.trim());
      setDebouncedTicketRef(ticketRefInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [routeInput, userIdInput, ticketRefInput]);

  useEffect(() => {
    const q = userSearchQuery.trim();
    if (!q || !selectedId) {
      setUserSuggestions([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(async () => {
      setUserSearchBusy(true);
      try {
        const res = unwrapResult(
          await api.admin.listUsersDirectory({ query: q, page: 1, pageSize: 6 })
        );
        if (active) setUserSuggestions(res.users);
      } catch {
        if (active) setUserSuggestions([]);
      } finally {
        if (active) setUserSearchBusy(false);
      }
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [userSearchQuery, selectedId]);

  const buildQueryParams = useCallback((): AdminErrorsListParams => {
    const params: AdminErrorsListParams = {
      page,
      pageSize: PAGE_SIZE,
    };
    if (sourceFilter !== 'all') params.source = sourceFilter;
    if (statusMode === '4xx' || statusMode === '5xx') {
      params.status = statusMode;
    } else if (statusMode === 'custom') {
      if (/^\d{1,3}$/.test(customStatusCode.trim())) {
        const code = Number.parseInt(customStatusCode.trim(), 10);
        if (code >= 0 && code <= 599) params.status = code;
      }
    } else if (statusMode !== 'all') {
      params.status = Number.parseInt(statusMode, 10);
    }
    if (debouncedRoute) params.route = debouncedRoute;
    if (debouncedUserId) params.userId = debouncedUserId;
    if (debouncedTicketRef) params.ticketRef = debouncedTicketRef;

    const nowMs = Date.now();
    if (timePreset === '1h') {
      params.from = new Date(nowMs - 3600_000).toISOString();
    } else if (timePreset === '24h') {
      params.from = new Date(nowMs - 24 * 3600_000).toISOString();
    } else if (timePreset === '7d') {
      params.from = new Date(nowMs - 7 * 24 * 3600_000).toISOString();
    } else if (timePreset === 'custom') {
      const fromIso = toIsoFromLocalInput(customFrom);
      const toIso = toIsoFromLocalInput(customTo);
      if (fromIso) params.from = fromIso;
      if (toIso) params.to = toIso;
    }

    return params;
  }, [
    customFrom,
    customStatusCode,
    customTo,
    debouncedRoute,
    debouncedTicketRef,
    debouncedUserId,
    page,
    sourceFilter,
    statusMode,
    timePreset,
  ]);

  const loadErrors = useCallback(async () => {
    if (role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const res = unwrapResult(await api.admin.errors.list(buildQueryParams()));
      setErrors(res.errors);
      setTotal(res.total);
      setSummary(res.summary);
      setErrors24hCount(res.summary.last24h ?? 0);
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setLoading(false);
      setFirstLoadDone(true);
    }
  }, [buildQueryParams, role, setErrors24hCount]);

  useEffect(() => {
    void loadErrors();
  }, [loadErrors]);

  const loadErrorDetail = useCallback(
    async (id: string) => {
      if (role !== 'admin') return;
      setDetailLoading(true);
      setDetailError(null);
      setLinkError(null);
      setCopiedRequestId(false);
      try {
        const res = unwrapResult(await api.admin.errors.get(id));
        setDetail(res.errorEvent);
        setTicketLinkInput(res.errorEvent.linkedTicketRef ?? '');
        setUserLinkInput(res.errorEvent.linkedUserId ?? '');
      } catch (err) {
        setDetailError(toApiError(err));
      } finally {
        setDetailLoading(false);
      }
    },
    [role]
  );

  useEffect(() => {
    if (selectedId) {
      setUserSearchQuery('');
      setUserSuggestions([]);
      void loadErrorDetail(selectedId);
    } else {
      setDetail(null);
      setDetailError(null);
      setLinkError(null);
    }
  }, [selectedId, loadErrorDetail]);

  const closeDrawer = () => {
    setSelectedId(null);
    if (typeof window !== 'undefined' && window.location.hash.startsWith('#/admin/galat/')) {
      window.history.replaceState(
        window.history.state,
        '',
        `${window.location.pathname}${window.location.search}`
      );
    }
  };

  const openDrawer = (id: string) => {
    setSelectedId(id);
    if (typeof window !== 'undefined') {
      const targetHash = `#/admin/galat/${encodeURIComponent(id)}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(
          window.history.state,
          '',
          `${window.location.pathname}${window.location.search}${targetHash}`
        );
      }
    }
  };

  const resetFilters = () => {
    setSourceFilter('all');
    setStatusMode('all');
    setCustomStatusCode('');
    setRouteInput('');
    setDebouncedRoute('');
    setUserIdInput('');
    setDebouncedUserId('');
    setTicketRefInput('');
    setDebouncedTicketRef('');
    setTimePreset('all');
    setCustomFrom('');
    setCustomTo('');
    setPage(1);
  };

  const hasActiveFilters =
    sourceFilter !== 'all' ||
    statusMode !== 'all' ||
    Boolean(routeInput.trim()) ||
    Boolean(userIdInput.trim()) ||
    Boolean(ticketRefInput.trim()) ||
    timePreset !== 'all';

  const handleCopyRequestId = async (requestId: string) => {
    try {
      await navigator.clipboard.writeText(requestId);
      setCopiedRequestId(true);
      pushToast(t('adminErrors.toast.requestIdCopied'), 'success');
      window.setTimeout(() => setCopiedRequestId(false), 2000);
    } catch {
      pushToast(t('adminErrors.toast.requestIdCopyFailed'), 'error');
    }
  };

  const handleCopyAgentPrompt = async () => {
    if (!detail) return;
    const promptText = buildCodingAgentErrorPrompt(detail, agentPromptNotes);
    try {
      await navigator.clipboard.writeText(promptText);
      setCopiedAgentPrompt(true);
      pushToast(t('adminErrors.agentPrompt.copiedToast'), 'success');
      window.setTimeout(() => setCopiedAgentPrompt(false), 1800);
    } catch {
      pushToast(t('adminErrors.agentPrompt.copyFailedToast'), 'error');
    }
  };

  const handleLinkTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const cleanRef = ticketLinkInput.trim();
    if (!cleanRef) {
      setLinkError(t('adminErrors.link.ticketRequired'));
      return;
    }
    setLinkBusy(true);
    setLinkError(null);
    try {
      const res = unwrapResult(
        await api.admin.errors.link(detail.id, { ticketRef: cleanRef }, generateRequestId())
      );
      setDetail(res.errorEvent);
      setErrors((prev) => prev.map((row) => (row.id === res.errorEvent.id ? res.errorEvent : row)));
      pushToast(
        t('adminErrors.toast.linkedToTicket', { ref: res.errorEvent.linkedTicketRef ?? cleanRef }),
        'success'
      );
    } catch (err) {
      setLinkError(toApiError(err).message || t('adminErrors.link.ticketFailed'));
    } finally {
      setLinkBusy(false);
    }
  };

  const handleLinkUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const cleanUid = userLinkInput.trim();
    if (!cleanUid) {
      setLinkError(t('adminErrors.link.userRequired'));
      return;
    }
    setLinkBusy(true);
    setLinkError(null);
    try {
      const res = unwrapResult(
        await api.admin.errors.link(detail.id, { userId: cleanUid }, generateRequestId())
      );
      setDetail(res.errorEvent);
      setErrors((prev) => prev.map((row) => (row.id === res.errorEvent.id ? res.errorEvent : row)));
      pushToast(t('adminErrors.toast.linkedToUser'), 'success');
    } catch (err) {
      setLinkError(toApiError(err).message || t('adminErrors.link.userFailed'));
    } finally {
      setLinkBusy(false);
    }
  };

  const handleUnlink = async () => {
    if (!detail) return;
    setLinkBusy(true);
    setLinkError(null);
    try {
      const res = unwrapResult(
        await api.admin.errors.link(detail.id, { unlink: true }, generateRequestId())
      );
      setDetail(res.errorEvent);
      setTicketLinkInput('');
      setUserLinkInput('');
      setErrors((prev) => prev.map((row) => (row.id === res.errorEvent.id ? res.errorEvent : row)));
      pushToast(t('adminErrors.toast.unlinked'), 'info');
    } catch (err) {
      setLinkError(toApiError(err).message || t('adminErrors.link.unlinkFailed'));
    } finally {
      setLinkBusy(false);
    }
  };

  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const errorTimelineBuckets = useMemo<TimelineBucket[]>(() => {
    if (errors.length === 0) return [];
    const byHour = timePreset === '1h' || timePreset === '24h';
    const map = new Map<string, { label: string; severe: number; warn: number; sortKey: number }>();

    for (const ev of errors) {
      const ts = Date.parse(ev.createdAt);
      if (!Number.isFinite(ts)) continue;
      const d = new Date(ts);
      const key = byHour
        ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}`
        : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const label = byHour
        ? `${String(d.getHours()).padStart(2, '0')}:00`
        : `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const sortKey = byHour
        ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()).getTime()
        : new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const entry = map.get(key) ?? { label, severe: 0, warn: 0, sortKey };
      const count = Math.max(1, ev.occurrences);
      if (ev.status === 0 || ev.status >= 500) entry.severe += count;
      else entry.warn += count;
      map.set(key, entry);
    }

    return Array.from(map.entries())
      .sort((a, b) => a[1].sortKey - b[1].sortKey)
      .slice(-14)
      .map(([id, item]) => ({
        id,
        label: item.label,
        value: item.severe,
        secondaryValue: item.warn,
      }));
  }, [errors, timePreset]);

  // First load: one loader for the whole page, so the timeline cannot push the filters down later.
  if (!firstLoadDone) return <LogoLoader label={t('adminErrors.loading')} />;

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-4 pb-12 space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            {t('adminErrors.eyebrow')}
          </p>
          <h1 className="text-2xl sm:text-[28px] font-bold text-[var(--text-ink)] tracking-tight mt-1 flex items-center gap-2.5">
            <AlertTriangle className="w-6 h-6 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
            <span>{t('adminErrors.title')}</span>
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-ink-2)] mt-1">
            {t('adminErrors.subtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadErrors()}
          disabled={loading}
          className="tactile-press inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)] disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {t('common.reload')}
        </button>
      </header>

      {/* Summary KPIs */}
      <section aria-label={t('adminErrors.kpi.sectionAria')} className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => {
            setSourceFilter('all');
            setTimePreset('24h');
            setPage(1);
          }}
          className={`bento-card bento-interactive p-4 text-left ${
            sourceFilter === 'all' && timePreset === '24h' && !debouncedRoute
              ? 'border-[var(--brand-action)]/50 ring-1 ring-[var(--brand-action)]/20'
              : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-ink-3)]">{t('adminErrors.kpi.last24h')}</span>
            <span className="w-7 h-7 rounded-lg bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
            {formatNumber(summary.last24h)}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">{t('adminErrors.kpi.last24hSub')}</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setSourceFilter(sourceFilter === 'server' ? 'all' : 'server');
            setTimePreset('24h');
            setPage(1);
          }}
          className={`bento-card bento-interactive p-4 text-left ${
            sourceFilter === 'server'
              ? 'border-[var(--semantic-info)]/60 ring-1 ring-[var(--semantic-info)]/20'
              : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-ink-3)]">{t('adminErrors.source.server')}</span>
            <span className="w-7 h-7 rounded-lg bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] flex items-center justify-center shrink-0">
              <Server className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
            {formatNumber(summary.serverLast24h)}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">{t('adminErrors.kpi.serverSub')}</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setSourceFilter(sourceFilter === 'client' ? 'all' : 'client');
            setTimePreset('24h');
            setPage(1);
          }}
          className={`bento-card bento-interactive p-4 text-left ${
            sourceFilter === 'client'
              ? 'border-[var(--semantic-accent)]/60 ring-1 ring-[var(--semantic-accent)]/20'
              : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-ink-3)]">{t('adminErrors.source.client')}</span>
            <span className="w-7 h-7 rounded-lg bg-[var(--semantic-accent-tint)] text-[var(--semantic-accent)] flex items-center justify-center shrink-0">
              <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
            {formatNumber(summary.clientLast24h)}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">{t('adminErrors.kpi.clientSub')}</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setSourceFilter('all');
            setRouteInput('ai:');
            setDebouncedRoute('ai:');
            setTimePreset('24h');
            setPage(1);
          }}
          className={`bento-card bento-interactive p-4 text-left ${
            debouncedRoute === 'ai:'
              ? 'border-[var(--semantic-warning)]/60 ring-1 ring-[var(--semantic-warning)]/20'
              : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-ink-3)]">{t('adminErrors.kpi.aiFailures')}</span>
            <span className="w-7 h-7 rounded-lg bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] flex items-center justify-center shrink-0">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
          </div>
          <p className="mt-2.5 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
            {formatNumber(summary.aiFailuresLast24h)}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">{t('adminErrors.kpi.aiFailuresSub')}</p>
        </button>
      </section>

      {/* Visual Telemetry: Error Volume Timeline + Top Failing Routes Bar Graph */}
      {(summary.last24h > 0 || errorTimelineBuckets.length > 0 || summary.topRoutes.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-7 bento-card p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-ink-3)] flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                <span>{t('adminErrors.kpi.last24h')}</span>
              </h2>
              <div className="flex items-center gap-3 text-[10.5px] text-[var(--text-ink-3)]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[var(--semantic-danger)]" aria-hidden="true" />
                  5xx / NET
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[var(--semantic-warning)]" aria-hidden="true" />
                  4xx
                </span>
              </div>
            </div>

            <AdminTimelineChart
              buckets={errorTimelineBuckets}
              color="var(--semantic-danger)"
              secondaryColor="var(--semantic-warning)"
              height={132}
              ariaLabel={t('adminErrors.kpi.last24h')}
              formatValue={formatNumber}
              emptyLabel={t('adminErrors.empty.title')}
            />

            <div className="pt-2 border-t border-[var(--border-subtle)]">
              <AdminSegmentedBar
                height={8}
                activeId={sourceFilter === 'all' ? null : sourceFilter}
                onSelect={(id) => {
                  setSourceFilter(sourceFilter === id ? 'all' : (id as ErrorEventSource));
                  setPage(1);
                }}
                formatValue={formatNumber}
                segments={[
                  {
                    id: 'server',
                    label: t('adminErrors.source.server'),
                    value: summary.serverLast24h,
                    color: 'var(--semantic-info)',
                  },
                  {
                    id: 'client',
                    label: t('adminErrors.source.client'),
                    value: summary.clientLast24h,
                    color: 'var(--semantic-accent)',
                  },
                ]}
              />
            </div>
          </section>

          <section className="lg:col-span-5 bento-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-ink-3)] flex items-center gap-1.5">
                <BarChart3 className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                <span>{t('adminErrors.topRoutes.title')}</span>
              </h2>
              <span className="text-[10.5px] text-[var(--text-ink-3)]">{t('adminErrors.topRoutes.hint')}</span>
            </div>

            <AdminHorizontalBarChart
              maxItems={5}
              activeId={debouncedRoute || null}
              onSelect={(route) => {
                const next = debouncedRoute === route ? '' : route;
                setRouteInput(next);
                setDebouncedRoute(next);
                setPage(1);
              }}
              formatValue={formatNumber}
              emptyLabel={t('adminErrors.empty.title')}
              items={summary.topRoutes.map((item) => ({
                id: item.route,
                label: item.route,
                value: item.count,
                color: item.route.startsWith('ai:') ? 'var(--semantic-warning)' : 'var(--brand-action)',
                monoLabel: true,
              }))}
            />
          </section>
        </div>
      )}

      {/* Filter Bar */}
      <section aria-label={t('adminErrors.filter.sectionAria')} className="bento-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-ink)]">
            <Filter className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
            {t('adminErrors.filter.heading')}
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-[var(--brand-text)] hover:underline"
            >
              {t('adminErrors.filter.reset')}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          {/* Source */}
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-ink-3)] mb-1">
              {t('adminErrors.filter.sourceLabel')}
            </label>
            <Select
              aria-label={t('adminErrors.filter.sourceAria')}
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as 'all' | ErrorEventSource);
                setPage(1);
              }}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
            >
              <option value="all">{t('adminErrors.filter.sourceAll')}</option>
              <option value="server">{t('adminErrors.source.server')}</option>
              <option value="client">{t('adminErrors.source.client')}</option>
            </Select>
          </div>

          {/* Status */}
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-ink-3)] mb-1">
              {t('adminErrors.filter.statusLabel')}
            </label>
            <div className="flex gap-1.5">
              <Select
                aria-label={t('adminErrors.filter.statusAria')}
                value={statusMode}
                onChange={(e) => {
                  setStatusMode(e.target.value as StatusFilterMode);
                  setPage(1);
                }}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
              >
                <option value="all">{t('adminErrors.filter.statusAll')}</option>
                <option value="5xx">{t('adminErrors.filter.status5xx')}</option>
                <option value="4xx">{t('adminErrors.filter.status4xx')}</option>
                <option value="500">500</option>
                <option value="502">502</option>
                <option value="503">503</option>
                <option value="400">400</option>
                <option value="401">401</option>
                <option value="403">403</option>
                <option value="404">404</option>
                <option value="429">429</option>
                <option value="0">{t('adminErrors.filter.statusNetwork')}</option>
                <option value="custom">{t('adminErrors.filter.statusCustom')}</option>
              </Select>
              {statusMode === 'custom' && (
                <input
                  type="number"
                  min={0}
                  max={599}
                  aria-label={t('adminErrors.filter.statusCustomAria')}
                  value={customStatusCode}
                  onChange={(e) => {
                    setCustomStatusCode(e.target.value);
                    setPage(1);
                  }}
                  placeholder="504"
                  className="w-20 px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-mono text-[var(--text-ink)]"
                />
              )}
            </div>
          </div>

          {/* Route */}
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-ink-3)] mb-1">
              {t('adminErrors.filter.routeLabel')}
            </label>
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label={t('adminErrors.filter.routeAria')}
                value={routeInput}
                onChange={(e) => setRouteInput(e.target.value)}
                placeholder={t('adminErrors.filter.routePlaceholder')}
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
              />
            </div>
          </div>

          {/* User ID */}
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-ink-3)] mb-1">
              {t('adminErrors.filter.userIdLabel')}
            </label>
            <input
              type="text"
              aria-label={t('adminErrors.filter.userIdAria')}
              value={userIdInput}
              onChange={(e) => setUserIdInput(e.target.value)}
              placeholder={t('adminErrors.filter.userIdPlaceholder')}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
            />
          </div>

          {/* Ticket Ref */}
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-ink-3)] mb-1">
              {t('adminErrors.filter.ticketRefLabel')}
            </label>
            <input
              type="text"
              aria-label={t('adminErrors.filter.ticketRefAria')}
              value={ticketRefInput}
              onChange={(e) => setTicketRefInput(e.target.value)}
              placeholder={t('adminErrors.filter.ticketRefPlaceholder')}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
            />
          </div>
        </div>

        {/* Time range presets + custom from/to */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-ink-3)] mr-1">
            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
            {t('adminErrors.filter.timeRangeLabel')}
          </span>
          {(
            [
              { id: 'all', label: t('adminErrors.time.all') },
              { id: '1h', label: t('adminErrors.time.1h') },
              { id: '24h', label: t('adminErrors.time.24h') },
              { id: '7d', label: t('adminErrors.time.7d') },
              { id: 'custom', label: t('adminErrors.time.custom') },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setTimePreset(opt.id);
                setPage(1);
              }}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                timePreset === opt.id
                  ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
              }`}
            >
              {opt.label}
            </button>
          ))}

          {timePreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-2 pt-1 sm:pt-0">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-ink-3)]">
                {t('adminErrors.time.from')}
                <DateTimeField
                  aria-label={t('adminErrors.time.fromAria')}
                  value={customFrom}
                  onChange={(e) => {
                    setCustomFrom(e.target.value);
                    setPage(1);
                  }}
                  className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-ink-3)]">
                {t('adminErrors.time.to')}
                <DateTimeField
                  aria-label={t('adminErrors.time.toAria')}
                  value={customTo}
                  onChange={(e) => {
                    setCustomTo(e.target.value);
                    setPage(1);
                  }}
                  className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
                />
              </label>
            </div>
          )}
        </div>
      </section>

      {/* Main List / Table */}
      {loading && errors.length === 0 ? (
        <LogoLoader embedded={hasActiveFilters} label={t('adminErrors.loading')} />
      ) : error && errors.length === 0 ? (
        <ErrorState error={error} contextLabel={t('adminErrors.contextLabel')} onRetry={() => void loadErrors()} />
      ) : errors.length === 0 ? (
        <EmptyState
          icon={AlertTriangle}
          title={hasActiveFilters ? t('adminErrors.empty.filteredTitle') : t('adminErrors.empty.title')}
          description={
            hasActiveFilters
              ? t('adminErrors.empty.filteredDesc')
              : t('adminErrors.empty.desc')
          }
          action={
            hasActiveFilters
              ? { label: t('adminErrors.filter.reset'), onClick: resetFilters }
              : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {/* Desktop Table */}
          <div className="hidden md:block bento-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 text-[11px] uppercase tracking-wider text-[var(--text-ink-3)]">
                    <th className="py-3 px-3.5 font-semibold">{t('adminErrors.col.time')}</th>
                    <th className="py-3 px-3 font-semibold">{t('adminErrors.col.source')}</th>
                    <th className="py-3 px-3 font-semibold">{t('adminErrors.col.route')}</th>
                    <th className="py-3 px-3 font-semibold">{t('adminErrors.col.status')}</th>
                    <th className="py-3 px-3 font-semibold">{t('adminErrors.col.errorCode')}</th>
                    <th className="py-3 px-3 font-semibold">{t('adminErrors.col.summary')}</th>
                    <th className="py-3 px-3 font-semibold text-right">{t('adminErrors.col.occurrences')}</th>
                    <th className="py-3 px-3 font-semibold">{t('adminErrors.col.user')}</th>
                    <th className="py-3 px-3.5 font-semibold">{t('adminErrors.col.ticket')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {errors.map((ev) => {
                    const expanded = Boolean(expandedIds[ev.id]);
                    const isLongSummary = ev.summary.length > 78;
                    const active = selectedId === ev.id;
                    return (
                      <tr
                        key={ev.id}
                        onClick={() => openDrawer(ev.id)}
                        className={`cursor-pointer transition-colors hover:bg-[var(--bg-surface-2)]/60 ${
                          active ? 'bg-[var(--brand-tint-soft)]/50' : ''
                        }`}
                      >
                        <td className="py-3 px-3.5 whitespace-nowrap align-top">
                          <div className="font-mono text-[11px] text-[var(--text-ink)]">
                            {formatErrorAge(ev.createdAt)}
                          </div>
                          <div className="text-[10px] text-[var(--text-ink-3)]">
                            {formatDateTime(ev.createdAt)}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap align-top">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${getSourceBadgeClass(
                              ev.source
                            )}`}
                          >
                            {ev.source === 'server'
                              ? t('adminErrors.source.server')
                              : t('adminErrors.source.client')}
                          </span>
                        </td>
                        <td className="py-3 px-3 align-top max-w-[190px]">
                          <p className="font-mono text-[11px] text-[var(--text-ink)] truncate" title={ev.route}>
                            {ev.route}
                          </p>
                          <p className="font-mono text-[10px] text-[var(--text-ink-3)]">{ev.method}</p>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap align-top">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded border font-mono text-[11px] font-semibold ${getStatusBadgeClass(
                              ev.status
                            )}`}
                          >
                            {ev.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap align-top">
                          <span className="font-mono text-[11px] text-[var(--text-ink-2)]">
                            {ev.errorCode ?? '—'}
                          </span>
                        </td>
                        <td className="py-3 px-3 align-top max-w-[260px]">
                          <p className={`text-[var(--text-ink)] ${expanded ? 'whitespace-pre-wrap break-words' : 'line-clamp-2'}`}>
                            {ev.summary}
                          </p>
                          {isLongSummary && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedIds((prev) => ({ ...prev, [ev.id]: !prev[ev.id] }));
                              }}
                              className="mt-1 text-[10px] font-semibold text-[var(--brand-text)] hover:underline"
                            >
                              {expanded ? t('adminErrors.summary.collapse') : t('adminErrors.summary.expand')}
                            </button>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-right align-top font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                          {formatNumber(ev.occurrences)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap align-top">
                          {ev.linkedUserId ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate({ view: 'admin_user', userId: ev.linkedUserId! });
                              }}
                              className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                            >
                              <User className="w-3 h-3" aria-hidden="true" />
                              <span>{ev.linkedUserId}</span>
                            </button>
                          ) : (
                            <span className="font-mono text-[11px] text-[var(--text-ink-3)]">
                              {ev.redactedUserId ?? '—'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3.5 whitespace-nowrap align-top">
                          {ev.linkedTicketRef ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                navigate({ view: 'dukungan', ticketRef: ev.linkedTicketRef! });
                              }}
                              className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                            >
                              <Ticket className="w-3 h-3" aria-hidden="true" />
                              <span>{ev.linkedTicketRef}</span>
                            </button>
                          ) : (
                            <span className="text-[var(--text-ink-3)]">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden space-y-2.5">
            {errors.map((ev) => {
              const expanded = Boolean(expandedIds[ev.id]);
              const isLongSummary = ev.summary.length > 90;
              return (
                <article
                  key={ev.id}
                  onClick={() => openDrawer(ev.id)}
                  className="bento-card p-3.5 space-y-2.5 cursor-pointer hover:border-[var(--brand-action)]/40 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${getSourceBadgeClass(
                          ev.source
                        )}`}
                      >
                        {ev.source === 'server'
                          ? t('adminErrors.source.server')
                          : t('adminErrors.source.client')}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${getStatusBadgeClass(
                          ev.status
                        )}`}
                      >
                        {ev.status}
                      </span>
                      {ev.errorCode && (
                        <span className="font-mono text-[10px] text-[var(--text-ink-2)] truncate">
                          {ev.errorCode}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-[var(--text-ink-3)] shrink-0">
                      {formatErrorAge(ev.createdAt)} · {formatNumber(ev.occurrences)}x
                    </span>
                  </div>

                  <p className="font-mono text-[11px] font-semibold text-[var(--text-ink)] break-all">
                    {ev.method} {ev.route}
                  </p>

                  <div>
                    <p
                      className={`text-xs text-[var(--text-ink-2)] ${
                        expanded ? 'whitespace-pre-wrap break-words' : 'line-clamp-2'
                      }`}
                    >
                      {ev.summary}
                    </p>
                    {isLongSummary && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedIds((prev) => ({ ...prev, [ev.id]: !prev[ev.id] }));
                        }}
                        className="mt-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                      >
                        {expanded ? t('adminErrors.summary.collapse') : t('adminErrors.summary.expand')}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)] text-[11px]">
                    {ev.linkedUserId ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate({ view: 'admin_user', userId: ev.linkedUserId! });
                        }}
                        className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--brand-text)]"
                      >
                        <User className="w-3 h-3" aria-hidden="true" />
                        <span>{ev.linkedUserId}</span>
                      </button>
                    ) : (
                      <span className="font-mono text-[var(--text-ink-3)]">
                        {ev.redactedUserId ?? t('adminErrors.unlinkedUser')}
                      </span>
                    )}

                    {ev.linkedTicketRef && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate({ view: 'dukungan', ticketRef: ev.linkedTicketRef! });
                        }}
                        className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--brand-text)]"
                      >
                        <Ticket className="w-3 h-3" aria-hidden="true" />
                        <span>{ev.linkedTicketRef}</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {/* Pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-[var(--text-ink-2)]">
            <span className="font-mono text-[11px] text-[var(--text-ink-3)]">
              {t('adminErrors.pagination.summary', {
                shown: formatNumber(errors.length),
                total: formatNumber(total),
                page: formatNumber(page),
                totalPages: formatNumber(totalPages),
              })}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] disabled:opacity-40 hover:bg-[var(--bg-surface-2)]"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                {t('common.previous')}
              </button>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] disabled:opacity-40 hover:bg-[var(--bg-surface-2)]"
              >
                {t('common.next')}
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detail Drawer */}
      <AnimatedDrawer
        open={Boolean(selectedId)}
        side="right"
        onClose={closeDrawer}
        ariaLabel={selectedId ? t('adminErrors.drawer.aria', { id: selectedId }) : undefined}
        panelClassName="w-full max-w-xl h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden"
      >
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[var(--brand-text)]">
                    {selectedId}
                  </span>
                  {detail && (
                    <>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${getSourceBadgeClass(
                          detail.source
                        )}`}
                      >
                        {detail.source === 'server'
                          ? t('adminErrors.source.server')
                          : t('adminErrors.source.client')}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${getStatusBadgeClass(
                          detail.status
                        )}`}
                      >
                        {detail.status}
                      </span>
                    </>
                  )}
                </div>
                <h2 className="text-base font-bold text-[var(--text-ink)] break-all">
                  {detail ? `${detail.method} ${detail.route}` : t('adminErrors.drawer.loading')}
                </h2>
              </div>

              <button
                type="button"
                onClick={closeDrawer}
                aria-label={t('adminErrors.drawer.closeAria')}
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {detailLoading && !detail ? (
                <LoadingSkeleton variant="drawer-detail" label={t('adminErrors.drawer.loading')} />
              ) : detailError && !detail ? (
                <ErrorState
                  error={detailError}
                  contextLabel={t('adminErrors.drawer.contextLabel')}
                  onRetry={() => {
                    if (selectedId) void loadErrorDetail(selectedId);
                  }}
                />
              ) : !detail ? (
                <EmptyState
                  compact
                  icon={AlertTriangle}
                  title={t('adminErrors.drawer.notFoundTitle')}
                  description={t('adminErrors.drawer.notFoundDesc')}
                />
              ) : (
                <>
                  {/* Summary & Request ID */}
                  <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-4 space-y-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                        {t('adminErrors.drawer.summaryHeading')}
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-ink)] whitespace-pre-wrap break-words leading-relaxed">
                        {detail.summary}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] text-[var(--text-ink-3)]">
                          {t('adminErrors.drawer.requestIdLabel')}
                        </p>
                        <p className="font-mono text-xs text-[var(--text-ink)] break-all">
                          {detail.requestId ?? t('adminErrors.drawer.unavailable')}
                        </p>
                      </div>
                      {detail.requestId && (
                        <button
                          type="button"
                          onClick={() => void handleCopyRequestId(detail.requestId!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
                        >
                          {copiedRequestId ? (
                            <>
                              <Check className="w-3 h-3 text-[var(--semantic-success)]" aria-hidden="true" />
                              <span>{t('common.copied')}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" aria-hidden="true" />
                              <span>{t('adminErrors.drawer.copyRequestId')}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </section>

                  {/* Metadata Grid */}
                  <section className="rounded-xl border border-[var(--border-subtle)] p-4">
                    <h3 className="font-semibold text-[var(--text-ink)] mb-3">
                      {t('adminErrors.drawer.metadataHeading')}
                    </h3>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <dt className="text-[11px] text-[var(--text-ink-3)]">
                          {t('adminErrors.drawer.recordedAt')}
                        </dt>
                        <dd className="font-mono text-[var(--text-ink)] mt-0.5">
                          {formatDateTime(detail.createdAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--text-ink-3)]">
                          {t('adminErrors.drawer.occurrencesLabel')}
                        </dt>
                        <dd className="font-mono font-semibold text-[var(--text-ink)] mt-0.5">
                          {formatNumber(detail.occurrences)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--text-ink-3)]">
                          {t('adminErrors.drawer.errorCodeLabel')}
                        </dt>
                        <dd className="font-mono text-[var(--text-ink)] mt-0.5">
                          {detail.errorCode ?? '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--text-ink-3)]">
                          {t('adminErrors.drawer.aiProviderLabel')}
                        </dt>
                        <dd className="font-mono text-[var(--text-ink)] mt-0.5">
                          {detail.aiProviderId ?? '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--text-ink-3)]">
                          {t('adminErrors.drawer.redactedUserIdLabel')}
                        </dt>
                        <dd className="font-mono text-[var(--text-ink)] mt-0.5 break-all">
                          {detail.redactedUserId ?? '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--text-ink-3)]">
                          {t('adminErrors.drawer.userRoleLabel')}
                        </dt>
                        <dd className="text-[var(--text-ink)] mt-0.5 capitalize">
                          {detail.userRole ?? '—'}
                        </dd>
                      </div>
                    </dl>
                  </section>

                  {/* Coding Agent Fix Prompt Generator */}
                  <section className="rounded-xl border border-[var(--brand-action)]/30 bg-[var(--bg-surface)] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-xs font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
                          <span>{t('adminErrors.agentPrompt.title')}</span>
                        </h3>
                        <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
                          {t('adminErrors.agentPrompt.desc')}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setAgentPromptOpen((v) => !v)}
                          className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
                        >
                          {agentPromptOpen
                            ? t('adminErrors.agentPrompt.hidePreview')
                            : t('adminErrors.agentPrompt.previewBtn')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCopyAgentPrompt()}
                          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[var(--brand-action)] text-white text-xs font-semibold hover:opacity-95"
                        >
                          {copiedAgentPrompt ? (
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>
                            {copiedAgentPrompt
                              ? t('adminErrors.agentPrompt.copiedBtn')
                              : t('adminErrors.agentPrompt.copyBtn')}
                          </span>
                        </button>
                      </div>
                    </div>

                    {agentPromptOpen && (
                      <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-[var(--text-ink-2)]">
                            {t('adminErrors.agentPrompt.notesLabel')}
                          </label>
                          <input
                            type="text"
                            value={agentPromptNotes}
                            onChange={(e) => setAgentPromptNotes(e.target.value)}
                            placeholder={t('adminErrors.agentPrompt.notesPlaceholder')}
                            className="w-full h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2.5 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                          />
                        </div>
                        <pre className="max-h-56 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-[11px] font-mono text-[var(--text-ink-2)] whitespace-pre-wrap break-words">
                          {buildCodingAgentErrorPrompt(detail, agentPromptNotes)}
                        </pre>
                      </div>
                    )}
                  </section>

                  {/* Current Links + Link/Unlink Controls */}
                  <section className="rounded-xl border border-[var(--border-subtle)] p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                        {t('adminErrors.drawer.linksHeading')}
                      </h3>
                      {(detail.linkedTicketId || detail.linkedUserId) && (
                        <button
                          type="button"
                          disabled={linkBusy}
                          onClick={() => void handleUnlink()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] disabled:opacity-50"
                        >
                          <Unlink className="w-3 h-3" aria-hidden="true" />
                          <span>{t('adminErrors.drawer.unlink')}</span>
                        </button>
                      )}
                    </div>

                    {/* Linked summaries */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-1">
                        <p className="text-[11px] text-[var(--text-ink-3)]">
                          {t('adminErrors.drawer.linkedTicketLabel')}
                        </p>
                        {detail.linkedTicketRef ? (
                          <button
                            type="button"
                            onClick={() => {
                              const ref = detail.linkedTicketRef!;
                              closeDrawer();
                              navigate({ view: 'dukungan', ticketRef: ref });
                            }}
                            className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--brand-text)] hover:underline"
                          >
                            <span>{detail.linkedTicketRef}</span>
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </button>
                        ) : (
                          <p className="text-[var(--text-ink-3)]">{t('adminErrors.drawer.notLinked')}</p>
                        )}
                      </div>

                      <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-1">
                        <p className="text-[11px] text-[var(--text-ink-3)]">
                          {t('adminErrors.drawer.linkedUserLabel')}
                        </p>
                        {detail.linkedUserId ? (
                          <button
                            type="button"
                            onClick={() => {
                              const uid = detail.linkedUserId!;
                              closeDrawer();
                              navigate({ view: 'admin_user', userId: uid });
                            }}
                            className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--brand-text)] hover:underline break-all"
                          >
                            <span>{detail.linkedUserId}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          </button>
                        ) : (
                          <p className="text-[var(--text-ink-3)]">{t('adminErrors.drawer.notLinked')}</p>
                        )}
                      </div>
                    </div>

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

                    {/* Link to ticket form */}
                    <form onSubmit={handleLinkTicket} className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[var(--text-ink-2)]">
                        {t('adminErrors.drawer.linkTicketLabel')}
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          aria-label={t('adminErrors.drawer.linkTicketAria')}
                          value={ticketLinkInput}
                          onChange={(e) => setTicketLinkInput(e.target.value)}
                          placeholder={t('adminErrors.filter.ticketRefPlaceholder')}
                          className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                        />
                        <button
                          type="submit"
                          disabled={linkBusy || !ticketLinkInput.trim()}
                          className="btn-brand px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50"
                        >
                          {linkBusy ? t('common.saving') : t('adminErrors.drawer.linkTicketLabel')}
                        </button>
                      </div>
                    </form>

                    {/* Link to user form with quick search */}
                    <form onSubmit={handleLinkUser} className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                      <label className="block text-[11px] font-medium text-[var(--text-ink-2)]">
                        {t('adminErrors.drawer.linkUserLabel')}
                      </label>
                      <input
                        type="text"
                        aria-label={t('adminErrors.drawer.searchUserAria')}
                        value={userSearchQuery}
                        onChange={(e) => setUserSearchQuery(e.target.value)}
                        placeholder={t('adminErrors.drawer.searchUserPlaceholder')}
                        className="w-full px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
                      />
                      {userSearchBusy && (
                        <p className="text-[11px] text-[var(--text-ink-3)]">
                          {t('adminErrors.drawer.searchingUsers')}
                        </p>
                      )}
                      {userSuggestions.length > 0 && (
                        <div className="rounded-lg border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] bg-[var(--bg-surface)] max-h-40 overflow-y-auto">
                          {userSuggestions.map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => {
                                setUserLinkInput(u.id);
                                setUserSearchQuery('');
                                setUserSuggestions([]);
                              }}
                              className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-surface-2)] flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-[var(--text-ink)] truncate">{u.name}</p>
                                <p className="text-[10px] text-[var(--text-ink-3)] truncate">
                                  {u.email}
                                  {u.nim ? ` · ${u.nim}` : ''}
                                </p>
                              </div>
                              <span className="font-mono text-[10px] text-[var(--brand-text)] shrink-0">
                                {u.id}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          aria-label={t('adminErrors.drawer.userIdLinkAria')}
                          value={userLinkInput}
                          onChange={(e) => setUserLinkInput(e.target.value)}
                          placeholder={t('adminErrors.drawer.userIdLinkPlaceholder')}
                          className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                        />
                        <button
                          type="submit"
                          disabled={linkBusy || !userLinkInput.trim()}
                          className="px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
                        >
                          {linkBusy ? t('common.saving') : t('adminErrors.drawer.linkUserLabel')}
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
