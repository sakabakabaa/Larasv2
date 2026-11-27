import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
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
import { formatTicketAgeSince } from '../../shared/adminCrm';
import { EmptyState, ErrorState, ForbiddenState, LoadingSkeleton } from '../states';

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

function formatDateTimeId(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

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
    const t = window.setTimeout(() => {
      setDebouncedRoute(routeInput.trim());
      setDebouncedUserId(userIdInput.trim());
      setDebouncedTicketRef(ticketRefInput.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [routeInput, userIdInput, ticketRefInput]);

  useEffect(() => {
    const q = userSearchQuery.trim();
    if (!q || !selectedId) {
      setUserSuggestions([]);
      return;
    }
    let active = true;
    const t = window.setTimeout(async () => {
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
      window.clearTimeout(t);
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
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
    }
  };

  const openDrawer = (id: string) => {
    setSelectedId(id);
    if (typeof window !== 'undefined') {
      const targetHash = `#/admin/galat/${encodeURIComponent(id)}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(
          {},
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
      pushToast('Request ID disalin', 'success');
      window.setTimeout(() => setCopiedRequestId(false), 2000);
    } catch {
      pushToast('Gagal menyalin Request ID', 'error');
    }
  };

  const handleLinkTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const cleanRef = ticketLinkInput.trim();
    if (!cleanRef) {
      setLinkError('Masukkan referensi tiket (misalnya TIK-102).');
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
      pushToast(`Galat ditautkan ke tiket ${res.errorEvent.linkedTicketRef ?? cleanRef}`, 'success');
    } catch (err) {
      setLinkError(toApiError(err).message || 'Gagal menautkan galat ke tiket.');
    } finally {
      setLinkBusy(false);
    }
  };

  const handleLinkUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    const cleanUid = userLinkInput.trim();
    if (!cleanUid) {
      setLinkError('Masukkan atau pilih ID pengguna terlebih dahulu.');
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
      pushToast('Galat ditautkan ke akun pengguna', 'success');
    } catch (err) {
      setLinkError(toApiError(err).message || 'Gagal menautkan galat ke pengguna.');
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
      pushToast('Tautan tiket dan pengguna dilepaskan', 'info');
    } catch (err) {
      setLinkError(toApiError(err).message || 'Gagal melepas tautan.');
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

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-4 pb-12 space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            Sistem · Telemetri & Pemantauan
          </p>
          <h1 className="text-2xl sm:text-[28px] font-bold text-[var(--text-ink)] tracking-tight mt-1">
            Galat & Telemetri
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-ink-2)] mt-1">
            Log galat server, klien, dan kegagalan penyedia AI teragregasi (tanpa data pribadi sensitif).
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadErrors()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Muat ulang
        </button>
      </header>

      {/* Summary KPIs */}
      <section aria-label="Ringkasan galat 24 jam" className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => {
            setSourceFilter('all');
            setTimePreset('24h');
            setPage(1);
          }}
          className="bento-card p-4 text-left hover:border-[var(--brand-action)]/40 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-ink-3)]">24 jam</span>
            <AlertTriangle className="w-4 h-4 text-[var(--semantic-danger)] shrink-0" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
            {summary.last24h}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">Total kejadian tercatat</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setSourceFilter('server');
            setTimePreset('24h');
            setPage(1);
          }}
          className="bento-card p-4 text-left hover:border-[var(--brand-action)]/40 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-ink-3)]">Server</span>
            <Server className="w-4 h-4 text-[var(--semantic-info)] shrink-0" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
            {summary.serverLast24h}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">API & layanan backend</p>
        </button>

        <button
          type="button"
          onClick={() => {
            setSourceFilter('client');
            setTimePreset('24h');
            setPage(1);
          }}
          className="bento-card p-4 text-left hover:border-[var(--brand-action)]/40 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-ink-3)]">Klien</span>
            <AlertCircle className="w-4 h-4 text-[var(--semantic-accent)] shrink-0" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
            {summary.clientLast24h}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">Browser, React, & jaringan</p>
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
          className="bento-card p-4 text-left hover:border-[var(--brand-action)]/40 transition-colors"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-[var(--text-ink-3)]">Gagal AI</span>
            <Sparkles className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" aria-hidden="true" />
          </div>
          <p className="mt-2 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
            {summary.aiFailuresLast24h}
          </p>
          <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">Penyedia & model AI</p>
        </button>
      </section>

      {/* Top Routes (24h) */}
      {summary.topRoutes.length > 0 && (
        <section className="bento-card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
              Rute galat terbanyak (24 jam)
            </h2>
            <span className="text-[11px] text-[var(--text-ink-3)]">Klik rute untuk memfilter</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {summary.topRoutes.map((item) => {
              const active = debouncedRoute === item.route;
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => {
                    setRouteInput(item.route);
                    setDebouncedRoute(item.route);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs transition-colors ${
                    active
                      ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)] text-[var(--brand-text)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:border-[var(--brand-action)]/50'
                  }`}
                >
                  <span className="font-mono truncate max-w-[210px]">{item.route}</span>
                  <span className="px-1.5 py-0.5 rounded-full bg-[var(--bg-surface)] font-mono text-[10px] font-semibold text-[var(--text-ink-2)]">
                    {item.count}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Filter Bar */}
      <section aria-label="Filter galat" className="bento-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-ink)]">
            <Filter className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
            Filter log galat
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-[var(--brand-text)] hover:underline"
            >
              Atur ulang filter
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          {/* Source */}
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-ink-3)] mb-1">
              Sumber
            </label>
            <select
              aria-label="Filter sumber galat"
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as 'all' | ErrorEventSource);
                setPage(1);
              }}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
            >
              <option value="all">Semua sumber</option>
              <option value="server">Server</option>
              <option value="client">Klien</option>
            </select>
          </div>

          {/* Status */}
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-ink-3)] mb-1">
              Status HTTP
            </label>
            <div className="flex gap-1.5">
              <select
                aria-label="Filter status galat"
                value={statusMode}
                onChange={(e) => {
                  setStatusMode(e.target.value as StatusFilterMode);
                  setPage(1);
                }}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
              >
                <option value="all">Semua status</option>
                <option value="5xx">5xx (Server)</option>
                <option value="4xx">4xx (Klien)</option>
                <option value="500">500</option>
                <option value="502">502</option>
                <option value="503">503</option>
                <option value="400">400</option>
                <option value="401">401</option>
                <option value="403">403</option>
                <option value="404">404</option>
                <option value="429">429</option>
                <option value="0">0 (Jaringan/JS)</option>
                <option value="custom">Kode khusus...</option>
              </select>
              {statusMode === 'custom' && (
                <input
                  type="number"
                  min={0}
                  max={599}
                  aria-label="Kode status HTTP khusus"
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
              Rute / Endpoint
            </label>
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="Filter rute galat"
                value={routeInput}
                onChange={(e) => setRouteInput(e.target.value)}
                placeholder="/api/... atau ai:"
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
              />
            </div>
          </div>

          {/* User ID */}
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-ink-3)] mb-1">
              ID Pengguna
            </label>
            <input
              type="text"
              aria-label="Filter ID pengguna"
              value={userIdInput}
              onChange={(e) => setUserIdInput(e.target.value)}
              placeholder="Contoh: lec-elena"
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
            />
          </div>

          {/* Ticket Ref */}
          <div>
            <label className="block text-[11px] font-medium text-[var(--text-ink-3)] mb-1">
              Referensi Tiket
            </label>
            <input
              type="text"
              aria-label="Filter referensi tiket"
              value={ticketRefInput}
              onChange={(e) => setTicketRefInput(e.target.value)}
              placeholder="Contoh: TIK-102"
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
            />
          </div>
        </div>

        {/* Time range presets + custom from/to */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-ink-3)] mr-1">
            <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
            Rentang waktu:
          </span>
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: '1h', label: '1 jam' },
              { id: '24h', label: '24 jam' },
              { id: '7d', label: '7 hari' },
              { id: 'custom', label: 'Kustom' },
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
                Dari
                <input
                  type="datetime-local"
                  aria-label="Waktu mulai"
                  value={customFrom}
                  onChange={(e) => {
                    setCustomFrom(e.target.value);
                    setPage(1);
                  }}
                  className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-ink-3)]">
                Sampai
                <input
                  type="datetime-local"
                  aria-label="Waktu akhir"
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
        <LoadingSkeleton variant="list" count={6} label="Memuat log galat..." />
      ) : error && errors.length === 0 ? (
        <ErrorState error={error} contextLabel="log galat" onRetry={() => void loadErrors()} />
      ) : errors.length === 0 ? (
        <EmptyState
          icon={AlertTriangle}
          title={hasActiveFilters ? 'Tidak ada galat yang cocok' : 'Belum ada galat tercatat'}
          description={
            hasActiveFilters
              ? 'Coba ubah filter sumber, status, rute, atau rentang waktu.'
              : 'Kejadian galat server dan klien yang terekam akan tampil di sini.'
          }
          action={
            hasActiveFilters
              ? { label: 'Atur ulang filter', onClick: resetFilters }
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
                    <th className="py-3 px-3.5 font-semibold">Waktu</th>
                    <th className="py-3 px-3 font-semibold">Sumber</th>
                    <th className="py-3 px-3 font-semibold">Rute</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-3 font-semibold">Kode Galat</th>
                    <th className="py-3 px-3 font-semibold">Ringkasan</th>
                    <th className="py-3 px-3 font-semibold text-right">Kejadian</th>
                    <th className="py-3 px-3 font-semibold">Pengguna</th>
                    <th className="py-3 px-3.5 font-semibold">Tiket</th>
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
                            {formatTicketAgeSince(ev.createdAt)}
                          </div>
                          <div className="text-[10px] text-[var(--text-ink-3)]">
                            {formatDateTimeId(ev.createdAt)}
                          </div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap align-top">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold ${getSourceBadgeClass(
                              ev.source
                            )}`}
                          >
                            {ev.source === 'server' ? 'Server' : 'Klien'}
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
                              {expanded ? 'Ringkas' : 'Lihat selengkapnya'}
                            </button>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-right align-top font-mono font-semibold text-[var(--text-ink)] tabular-nums">
                          {ev.occurrences}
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
                        {ev.source === 'server' ? 'Server' : 'Klien'}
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
                      {formatTicketAgeSince(ev.createdAt)} · {ev.occurrences}x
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
                        {expanded ? 'Ringkas' : 'Lihat selengkapnya'}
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
                        {ev.redactedUserId ?? 'Pengguna tidak tertaut'}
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
              Menampilkan {errors.length} dari {total} log galat · Halaman {page} dari {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] disabled:opacity-40 hover:bg-[var(--bg-surface-2)]"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Sebelumnya
              </button>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] disabled:opacity-40 hover:bg-[var(--bg-surface-2)]"
              >
                Berikutnya
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detail Drawer */}
      {selectedId && (
        <div
          className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex justify-end bg-[var(--scrim)]"
          role="dialog"
          aria-modal="true"
          aria-label={`Detail galat ${selectedId}`}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) closeDrawer();
          }}
        >
          <div className="w-full max-w-xl h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col overflow-hidden">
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
                        {detail.source === 'server' ? 'Server' : 'Klien'}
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
                  {detail ? `${detail.method} ${detail.route}` : 'Memuat detail galat...'}
                </h2>
              </div>

              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Tutup panel detail galat"
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              {detailLoading && !detail ? (
                <LoadingSkeleton variant="list" count={4} label="Memuat detail galat..." />
              ) : detailError && !detail ? (
                <ErrorState
                  error={detailError}
                  contextLabel="detail galat"
                  onRetry={() => void loadErrorDetail(selectedId)}
                />
              ) : !detail ? (
                <EmptyState
                  compact
                  icon={AlertTriangle}
                  title="Log galat tidak ditemukan"
                  description="Kejadian galat ini mungkin telah kedaluwarsa atau dihapus."
                />
              ) : (
                <>
                  {/* Summary & Request ID */}
                  <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 p-4 space-y-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                        Ringkasan galat
                      </p>
                      <p className="mt-1 text-xs text-[var(--text-ink)] whitespace-pre-wrap break-words leading-relaxed">
                        {detail.summary}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] text-[var(--text-ink-3)]">Request ID</p>
                        <p className="font-mono text-xs text-[var(--text-ink)] break-all">
                          {detail.requestId ?? 'Tidak tersedia'}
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
                              <span>Tersalin</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" aria-hidden="true" />
                              <span>Salin Request ID</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </section>

                  {/* Metadata Grid */}
                  <section className="rounded-xl border border-[var(--border-subtle)] p-4">
                    <h3 className="font-semibold text-[var(--text-ink)] mb-3">Metadata kejadian</h3>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <dt className="text-[11px] text-[var(--text-ink-3)]">Waktu tercatat</dt>
                        <dd className="font-mono text-[var(--text-ink)] mt-0.5">
                          {formatDateTimeId(detail.createdAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--text-ink-3)]">Jumlah kejadian</dt>
                        <dd className="font-mono font-semibold text-[var(--text-ink)] mt-0.5">
                          {detail.occurrences}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--text-ink-3)]">Kode galat</dt>
                        <dd className="font-mono text-[var(--text-ink)] mt-0.5">
                          {detail.errorCode ?? '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--text-ink-3)]">Penyedia AI</dt>
                        <dd className="font-mono text-[var(--text-ink)] mt-0.5">
                          {detail.aiProviderId ?? '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--text-ink-3)]">ID Pengguna (tersamar)</dt>
                        <dd className="font-mono text-[var(--text-ink)] mt-0.5 break-all">
                          {detail.redactedUserId ?? '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] text-[var(--text-ink-3)]">Peran pengguna</dt>
                        <dd className="text-[var(--text-ink)] mt-0.5 capitalize">
                          {detail.userRole ?? '—'}
                        </dd>
                      </div>
                    </dl>
                  </section>

                  {/* Current Links + Link/Unlink Controls */}
                  <section className="rounded-xl border border-[var(--border-subtle)] p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
                        <Link2 className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                        Tautan Tiket & Pengguna
                      </h3>
                      {(detail.linkedTicketId || detail.linkedUserId) && (
                        <button
                          type="button"
                          disabled={linkBusy}
                          onClick={() => void handleUnlink()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] disabled:opacity-50"
                        >
                          <Unlink className="w-3 h-3" aria-hidden="true" />
                          <span>Lepas tautan</span>
                        </button>
                      )}
                    </div>

                    {/* Linked summaries */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-1">
                        <p className="text-[11px] text-[var(--text-ink-3)]">Tiket dukungan tertaut</p>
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
                          <p className="text-[var(--text-ink-3)]">Belum tertaut</p>
                        )}
                      </div>

                      <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-1">
                        <p className="text-[11px] text-[var(--text-ink-3)]">Pengguna tertaut</p>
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
                          <p className="text-[var(--text-ink-3)]">Belum tertaut</p>
                        )}
                      </div>
                    </div>

                    {linkError && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 px-3 py-2 rounded-lg bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] text-[11px] font-medium"
                      >
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{linkError}</span>
                      </div>
                    )}

                    {/* Link to ticket form */}
                    <form onSubmit={handleLinkTicket} className="space-y-1.5">
                      <label className="block text-[11px] font-medium text-[var(--text-ink-2)]">
                        Tautkan ke tiket
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          aria-label="Referensi tiket untuk ditautkan"
                          value={ticketLinkInput}
                          onChange={(e) => setTicketLinkInput(e.target.value)}
                          placeholder="Contoh: TIK-102"
                          className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                        />
                        <button
                          type="submit"
                          disabled={linkBusy || !ticketLinkInput.trim()}
                          className="btn-brand px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50"
                        >
                          {linkBusy ? 'Menyimpan...' : 'Tautkan ke tiket'}
                        </button>
                      </div>
                    </form>

                    {/* Link to user form with quick search */}
                    <form onSubmit={handleLinkUser} className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
                      <label className="block text-[11px] font-medium text-[var(--text-ink-2)]">
                        Tautkan ke pengguna
                      </label>
                      <input
                        type="text"
                        aria-label="Cari pengguna untuk ditautkan"
                        value={userSearchQuery}
                        onChange={(e) => setUserSearchQuery(e.target.value)}
                        placeholder="Cari nama, email, atau NIM pengguna..."
                        className="w-full px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)]"
                      />
                      {userSearchBusy && (
                        <p className="text-[11px] text-[var(--text-ink-3)]">Mencari pengguna...</p>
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
                          aria-label="ID pengguna untuk ditautkan"
                          value={userLinkInput}
                          onChange={(e) => setUserLinkInput(e.target.value)}
                          placeholder="ID pengguna (misalnya stu-maya)"
                          className="flex-1 min-w-[160px] px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                        />
                        <button
                          type="submit"
                          disabled={linkBusy || !userLinkInput.trim()}
                          className="px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
                        >
                          {linkBusy ? 'Menyimpan...' : 'Tautkan ke pengguna'}
                        </button>
                      </div>
                    </form>
                  </section>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
