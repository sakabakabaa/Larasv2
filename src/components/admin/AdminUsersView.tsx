import React, { useCallback, useEffect, useReducer, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  LogIn,
  RefreshCw,
  Search,
  ShieldCheck,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useI18n, type TranslationKey } from '../../i18n';
import { AuthUser, UserRole } from '../../types/lms';
import {
  AdminUserDirectoryRowDTO,
  ApiError,
  DirectoryRoleFilter,
  DirectoryStatusFilter,
  LastLoginFilter,
  api,
  toApiError,
  unwrapResult,
} from '../../data/api';
import {
  INITIAL_ADMIN_USERS_FILTERS,
  adminUsersFilterReducer,
  getInitialsFromName,
} from '../../shared/adminCrm';
import { EmptyState, ErrorState, ForbiddenState, LogoLoader } from '../states';
import { StartImpersonationDialog } from './ImpersonationDialogs';
import { RosterManagerPanel } from './RosterManagerPanel';
import { SlidingTabIndicator } from '../motion';
import { FilterButton, FilterOptionList, FilterSection, Select } from '../ui/controls';
import { AdminSegmentedBar } from './AdminCharts';

const ROLE_LABEL_KEYS: Readonly<Record<string, TranslationKey>> = {
  mahasiswa: 'auth.role.student',
  dosen: 'auth.role.lecturer',
  admin: 'adminUsers.role.adminShort',
};

function directoryRowToAuthUser(row: AdminUserDirectoryRowDTO): AuthUser {
  const userRole: UserRole =
    row.role === 'admin' || row.role === 'dosen' || row.role === 'mahasiswa'
      ? row.role
      : 'mahasiswa';
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: userRole,
    initials: getInitialsFromName(row.name),
    nim: row.nim ?? undefined,
    major: row.program ?? undefined,
    language: 'id',
    mustChangePassword: !row.activated,
    emailVerified: row.emailVerified,
    recoveryPromptDismissed: false,
    welcomeTourSeen: true,
    status: row.status === 'deactivated' ? 'deactivated' : 'active',
    lastLoginAt: row.lastLoginAt,
  };
}

interface AdminUsersViewProps {
  initialTab?: 'directory' | 'roster';
}

export const AdminUsersView: React.FC<AdminUsersViewProps> = ({ initialTab = 'directory' }) => {
  const { role, navigate } = useLMS();
  const { t, formatDateTime, formatNumber } = useI18n();
  const [tab, setTab] = useState<'directory' | 'roster'>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const handleTabChange = (next: 'directory' | 'roster') => {
    setTab(next);
    navigate({ view: 'pengguna', tab: next }, { replace: true });
  };
  const [filters, dispatch] = useReducer(adminUsersFilterReducer, INITIAL_ADMIN_USERS_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [courseInput, setCourseInput] = useState('');

  const [users, setUsers] = useState<AdminUserDirectoryRowDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [firstLoadDone, setFirstLoadDone] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [impersonateTarget, setImpersonateTarget] = useState<AuthUser | null>(null);

  const getRoleLabel = useCallback(
    (userRole: string): string => {
      const key = ROLE_LABEL_KEYS[userRole];
      return key ? t(key) : userRole;
    },
    [t]
  );

  const getAccountStatusLabel = useCallback(
    (u: AdminUserDirectoryRowDTO): string => {
      if (u.status === 'deactivated') return t('adminUsers.status.deactivated');
      if (!u.activated) return t('adminUsers.status.pending');
      return t('adminUsers.status.active');
    },
    [t]
  );

  const formatLastLogin = useCallback(
    (iso: string | null): string => {
      if (!iso) return t('adminUsers.lastLogin.never');
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms)) return t('adminUsers.lastLogin.never');
      return formatDateTime(ms, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    },
    [formatDateTime, t]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      dispatch({ type: 'setQuery', query: searchInput });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      dispatch({ type: 'setCourseId', courseId: courseInput });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [courseInput]);

  const loadDirectory = useCallback(async () => {
    if (role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const data = unwrapResult(
        await api.admin.listUsersDirectory({
          query: filters.query || undefined,
          role: filters.role || undefined,
          status: filters.status || undefined,
          courseId: filters.courseId || undefined,
          lastLogin: filters.lastLogin || undefined,
          page: filters.page,
          pageSize: filters.pageSize,
        })
      );
      setUsers(data.users);
      setTotal(data.total);
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setLoading(false);
      setFirstLoadDone(true);
    }
  }, [filters, role]);

  useEffect(() => {
    if (tab === 'directory') {
      void loadDirectory();
    }
  }, [loadDirectory, tab]);

  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));
  const startIdx = total === 0 ? 0 : (filters.page - 1) * filters.pageSize + 1;
  const endIdx = Math.min(total, filters.page * filters.pageSize);
  const hasActiveFilter =
    Boolean(searchInput.trim()) ||
    Boolean(filters.role) ||
    Boolean(filters.status) ||
    Boolean(courseInput.trim()) ||
    Boolean(filters.lastLogin);

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-4 pb-12 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
            {t('adminUsers.eyebrow')}
          </p>
          <h1 className="text-2xl font-bold text-[var(--text-ink)] tracking-tight mt-1 flex items-center gap-2">
            <Users className="w-6 h-6 text-[var(--brand-text)]" aria-hidden="true" />
            {t('nav.item.pengguna')}
          </h1>
          <p className="text-xs text-[var(--text-ink-2)] mt-1">
            {t('adminUsers.subtitle')}
          </p>
        </div>

        <div
          role="tablist"
          aria-label={t('adminUsers.tabs.aria')}
          className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'directory'}
            onClick={() => handleTabChange('directory')}
            className={`relative px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'directory'
                ? 'text-[var(--on-brand)]'
                : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            {tab === 'directory' && (
              <SlidingTabIndicator
                layoutId="admin-users-tab"
                className="rounded-lg bg-[var(--brand-action)]"
              />
            )}
            <span className="relative z-10">{t('adminUsers.tabs.directory')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'roster'}
            onClick={() => handleTabChange('roster')}
            className={`relative px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'roster'
                ? 'text-[var(--on-brand)]'
                : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            {tab === 'roster' && (
              <SlidingTabIndicator
                layoutId="admin-users-tab"
                className="rounded-lg bg-[var(--brand-action)]"
              />
            )}
            <span className="relative z-10">{t('adminUsers.tabs.roster')}</span>
          </button>
        </div>
      </header>

      {tab === 'roster' ? (
        <RosterManagerPanel onChanged={() => void loadDirectory()} />
      ) : !firstLoadDone ? (
        <LogoLoader label={t('adminUsers.loading')} />
      ) : (
        <div className="space-y-4">
          {/* Stays in place when a search finds nobody, so the search box does not move */}
          {!(error && users.length === 0) && (() => {
            const activeCount = users.filter((u) => u.status !== 'deactivated' && u.activated).length;
            const pendingCount = users.filter((u) => u.status !== 'deactivated' && !u.activated).length;
            const deactivatedCount = users.filter((u) => u.status === 'deactivated').length;
            const studentCount = users.filter((u) => u.role === 'mahasiswa').length;
            const lecturerCount = users.filter((u) => u.role === 'dosen').length;
            const adminCount = users.filter((u) => u.role === 'admin').length;
            return (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <section className="bento-card p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
                      {t('adminUsers.col.role')}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-[var(--text-ink-2)] tabular-nums">
                      {formatNumber(total)}
                    </span>
                  </div>
                  <AdminSegmentedBar
                    height={8}
                    activeId={filters.role || null}
                    formatValue={formatNumber}
                    onSelect={(id) =>
                      dispatch({
                        type: 'setRole',
                        role: filters.role === id ? '' : (id as DirectoryRoleFilter),
                      })
                    }
                    segments={[
                      { id: 'mahasiswa', label: t('auth.role.student'), value: studentCount, color: 'var(--brand-action)' },
                      { id: 'dosen', label: t('auth.role.lecturer'), value: lecturerCount, color: 'var(--semantic-info)' },
                      { id: 'admin', label: t('adminUsers.role.adminShort'), value: adminCount, color: 'var(--semantic-accent)' },
                    ]}
                  />
                </section>

                <section className="bento-card p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
                      {t('adminUsers.col.status')}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-ink-3)] tabular-nums">
                      {formatNumber(startIdx)}–{formatNumber(endIdx)}
                    </span>
                  </div>
                  <AdminSegmentedBar
                    height={8}
                    activeId={filters.status || null}
                    formatValue={formatNumber}
                    onSelect={(id) =>
                      dispatch({
                        type: 'setStatus',
                        status: filters.status === id ? '' : (id as DirectoryStatusFilter),
                      })
                    }
                    segments={[
                      { id: 'active', label: t('adminUsers.status.active'), value: activeCount, color: 'var(--semantic-success)' },
                      { id: 'pending', label: t('adminUsers.status.pending'), value: pendingCount, color: 'var(--semantic-warning)' },
                      { id: 'deactivated', label: t('adminUsers.status.deactivated'), value: deactivatedCount, color: 'var(--semantic-danger)' },
                    ]}
                  />
                </section>
              </div>
            );
          })()}

        <div className="bento-card overflow-hidden">
          {/* Filter Bar */}
          <div className="p-4 border-b border-[var(--border-subtle)] space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search
                  className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  aria-label={t('adminUsers.filter.searchAria')}
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder={t('adminUsers.filter.searchPlaceholder')}
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                />
              </div>

              <FilterButton
                label={t('files.filter.button')}
                headerTitle={t('files.filter.button')}
                activeCount={
                  (filters.role ? 1 : 0) +
                  (filters.status ? 1 : 0) +
                  (courseInput.trim() ? 1 : 0) +
                  (filters.lastLogin ? 1 : 0)
                }
                resetLabel={t('adminUsers.filter.reset')}
                onReset={() => {
                  setSearchInput('');
                  setCourseInput('');
                  dispatch({ type: 'reset' });
                }}
                panelClassName="w-[310px] p-3.5"
              >
                <FilterSection label={t('adminUsers.filter.roleAria')}>
                  <FilterOptionList
                    value={filters.role}
                    onChange={(val) =>
                      dispatch({ type: 'setRole', role: val as '' | DirectoryRoleFilter })
                    }
                    options={[
                      { value: '', label: t('adminUsers.filter.roleAll') },
                      { value: 'mahasiswa', label: t('auth.role.student') },
                      { value: 'dosen', label: t('auth.role.lecturer') },
                      { value: 'admin', label: t('adminUsers.role.adminShort') },
                    ]}
                  />
                </FilterSection>

                <FilterSection label={t('adminUsers.filter.statusAria')}>
                  <FilterOptionList
                    value={filters.status}
                    onChange={(val) =>
                      dispatch({ type: 'setStatus', status: val as '' | DirectoryStatusFilter })
                    }
                    options={[
                      { value: '', label: t('adminUsers.filter.statusAll') },
                      { value: 'active', label: t('adminUsers.status.active') },
                      { value: 'pending', label: t('adminUsers.status.pending') },
                      { value: 'deactivated', label: t('adminUsers.status.deactivated') },
                    ]}
                  />
                </FilterSection>

                <FilterSection label={t('adminUsers.filter.courseIdAria')}>
                  <input
                    type="text"
                    aria-label={t('adminUsers.filter.courseIdAria')}
                    value={courseInput}
                    onChange={(e) => setCourseInput(e.target.value)}
                    placeholder={t('adminUsers.filter.courseIdPlaceholder')}
                    className="w-full h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
                  />
                </FilterSection>

                <FilterSection label={t('adminUsers.filter.lastLoginAria')}>
                  <FilterOptionList
                    value={filters.lastLogin}
                    onChange={(val) =>
                      dispatch({ type: 'setLastLogin', lastLogin: val as '' | LastLoginFilter })
                    }
                    options={[
                      { value: '', label: t('adminUsers.filter.lastLoginAll') },
                      { value: 'never', label: t('adminUsers.filter.lastLoginNever') },
                      { value: '7d', label: t('adminUsers.filter.lastLogin7d') },
                      { value: '30d', label: t('adminUsers.filter.lastLogin30d') },
                      { value: 'older', label: t('adminUsers.filter.lastLoginOlder') },
                    ]}
                  />
                </FilterSection>
              </FilterButton>

              <button
                type="button"
                onClick={() => void loadDirectory()}
                disabled={loading}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {t('common.reload')}
              </button>
            </div>
          </div>

          {/* Content */}
          {loading && users.length === 0 ? (
            <div className="p-4">
              <LogoLoader embedded={hasActiveFilter} label={t('adminUsers.loading')} />
            </div>
          ) : error && users.length === 0 ? (
            <div className="p-4">
              <ErrorState
                error={error}
                contextLabel={t('adminUsers.contextLabel')}
                onRetry={() => void loadDirectory()}
              />
            </div>
          ) : users.length === 0 ? (
            <div className="p-6">
              <EmptyState
                compact
                icon={ShieldCheck}
                title={t('adminUsers.emptyTitle')}
                description={t('adminUsers.emptyDesc')}
              />
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[780px]">
                  <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="py-3 px-4 font-medium">{t('adminUsers.col.nameEmail')}</th>
                      <th className="py-3 px-4 font-medium">{t('adminUsers.col.role')}</th>
                      <th className="py-3 px-4 font-medium">{t('adminUsers.col.nimProgram')}</th>
                      <th className="py-3 px-4 font-medium">{t('adminUsers.col.status')}</th>
                      <th className="py-3 px-4 font-medium">{t('adminUsers.col.lastLogin')}</th>
                      <th className="py-3 px-4 font-medium text-center">{t('adminUsers.col.tickets')}</th>
                      <th className="py-3 px-4 font-medium text-right">{t('rosterManager.col.actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {users.map((u) => (
                      <tr
                        key={u.id}
                        onClick={() => navigate({ view: 'admin_user', userId: u.id })}
                        className="hover:bg-[var(--bg-surface-2)]/70 cursor-pointer transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-8 h-8 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold text-[11px] flex items-center justify-center shrink-0">
                              {getInitialsFromName(u.name)}
                            </span>
                            <div className="min-w-0">
                              <p className="font-semibold text-[var(--text-ink)] truncate">
                                {u.name}
                              </p>
                              <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                                {u.email}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-ink-2)]">
                            {getRoleLabel(u.role)}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-[var(--text-ink-2)]">
                            {u.nim ? <span className="font-mono">{u.nim}</span> : '—'}
                            {u.program ? ` · ${u.program}` : ''}
                          </div>
                          {u.courseCodes.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {u.courseCodes.slice(0, 3).map((code) => (
                                <span
                                  key={code}
                                  className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] font-mono text-[10px] text-[var(--text-ink-3)]"
                                >
                                  {code}
                                </span>
                              ))}
                              {u.courseCodes.length > 3 && (
                                <span className="text-[10px] text-[var(--text-ink-3)]">
                                  +{u.courseCodes.length - 3}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              u.status === 'deactivated'
                                ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                                : !u.activated
                                ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                                : 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                            }`}
                          >
                            {getAccountStatusLabel(u)}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-[var(--text-ink-3)] whitespace-nowrap">
                          {formatLastLogin(u.lastLoginAt)}
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          {u.openTicketCount > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] font-mono text-[11px] font-semibold">
                              <Ticket className="w-3 h-3" aria-hidden="true" />
                              {formatNumber(u.openTicketCount)}
                            </span>
                          ) : (
                            <span className="text-[var(--text-ink-3)]">0</span>
                          )}
                        </td>
                        <td
                          className="py-3 px-4 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {u.role !== 'admin' && (
                              <button
                                type="button"
                                onClick={() => setImpersonateTarget(directoryRowToAuthUser(u))}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:border-[var(--brand-action)] hover:text-[var(--brand-text)] transition-colors"
                              >
                                <LogIn
                                  className="w-3.5 h-3.5 text-[var(--brand-text)]"
                                  aria-hidden="true"
                                />
                                <span>{t('adminUsers.action.impersonate')}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => navigate({ view: 'admin_user', userId: u.id })}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)]"
                            >
                              360°
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-[var(--border-subtle)]">
                {users.map((u) => (
                  <div
                    key={u.id}
                    onClick={() => navigate({ view: 'admin_user', userId: u.id })}
                    className="p-4 space-y-2.5 hover:bg-[var(--bg-surface-2)]/60 cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold text-xs flex items-center justify-center shrink-0">
                          {getInitialsFromName(u.name)}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[var(--text-ink)] truncate">
                            {u.name}
                          </p>
                          <p className="text-xs text-[var(--text-ink-3)] truncate">{u.email}</p>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                          u.status === 'deactivated'
                            ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                            : !u.activated
                            ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                            : 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                        }`}
                      >
                        {getAccountStatusLabel(u)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-ink-2)]">
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] font-medium">
                        {getRoleLabel(u.role)}
                      </span>
                      {u.nim && (
                        <span className="font-mono">
                          {t('impersonation.dialog.nimLabel', { nim: u.nim })}
                        </span>
                      )}
                      {u.program && <span>· {u.program}</span>}
                      {u.openTicketCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] font-mono font-semibold">
                          <Ticket className="w-3 h-3" aria-hidden="true" />
                          {t('adminUsers.ticketCount', { count: u.openTicketCount })}
                        </span>
                      )}
                    </div>

                    <div
                      className="flex items-center justify-between gap-2 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="font-mono text-[11px] text-[var(--text-ink-3)]">
                        {t('adminUsers.mobile.loginPrefix')} {formatLastLogin(u.lastLoginAt)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {u.role !== 'admin' && (
                          <button
                            type="button"
                            onClick={() => setImpersonateTarget(directoryRowToAuthUser(u))}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
                          >
                            <LogIn className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                            <span>{t('adminUsers.action.impersonate')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination Footer */}
              <div className="px-4 py-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--text-ink-2)]">
                <p>
                  {t('adminUsers.pagination.showingPrefix')}{' '}
                  <span className="font-mono font-semibold">{formatNumber(startIdx)}</span>–
                  <span className="font-mono font-semibold">{formatNumber(endIdx)}</span>{' '}
                  {t('adminUsers.pagination.of')}{' '}
                  <span className="font-mono font-semibold">{formatNumber(total)}</span>{' '}
                  {t('adminUsers.pagination.users', { count: total })}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5">
                    <span className="text-[var(--text-ink-3)]">{t('adminUsers.pagination.perPage')}</span>
                    <Select
                      aria-label={t('adminUsers.pagination.perPageAria')}
                      value={filters.pageSize}
                      onChange={(e) =>
                        dispatch({ type: 'setPageSize', pageSize: Number(e.target.value) })
                      }
                      className="px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs"
                    >
                      {[10, 25, 50, 100].map((size) => (
                        <option key={size} value={size}>
                          {size}
                        </option>
                      ))}
                    </Select>
                  </label>

                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={filters.page <= 1 || loading}
                      onClick={() => dispatch({ type: 'setPage', page: filters.page - 1 })}
                      aria-label={t('rosterManager.pagination.prevAria')}
                      className="p-1.5 rounded-lg border border-[var(--border-subtle)] disabled:opacity-40 hover:bg-[var(--bg-surface-2)]"
                    >
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <span className="px-2 font-mono text-[11px]">
                      {filters.page} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={filters.page >= totalPages || loading}
                      onClick={() => dispatch({ type: 'setPage', page: filters.page + 1 })}
                      aria-label={t('rosterManager.pagination.nextAria')}
                      className="p-1.5 rounded-lg border border-[var(--border-subtle)] disabled:opacity-40 hover:bg-[var(--bg-surface-2)]"
                    >
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
        </div>
      )}

      <StartImpersonationDialog
        targetUser={impersonateTarget}
        onClose={() => setImpersonateTarget(null)}
      />
    </div>
  );
};
