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
import { EmptyState, ErrorState, ForbiddenState, LoadingSkeleton } from '../states';
import { StartImpersonationDialog } from './ImpersonationDialogs';
import { RosterManagerPanel } from './RosterManagerPanel';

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

function roleLabel(role: string): string {
  if (role === 'mahasiswa') return 'Mahasiswa';
  if (role === 'dosen') return 'Dosen';
  if (role === 'admin') return 'Admin';
  return role;
}

function formatLastLogin(iso: string | null): string {
  if (!iso) return 'Belum pernah';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Belum pernah';
  return new Date(ms).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AdminUsersView: React.FC = () => {
  const { role, navigate } = useLMS();
  const [tab, setTab] = useState<'directory' | 'roster'>('directory');
  const [filters, dispatch] = useReducer(adminUsersFilterReducer, INITIAL_ADMIN_USERS_FILTERS);
  const [searchInput, setSearchInput] = useState('');
  const [courseInput, setCourseInput] = useState('');

  const [users, setUsers] = useState<AdminUserDirectoryRowDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [impersonateTarget, setImpersonateTarget] = useState<AuthUser | null>(null);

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
            Manajemen Akun & Roster
          </p>
          <h1 className="text-2xl font-bold text-[var(--text-ink)] tracking-tight mt-1 flex items-center gap-2">
            <Users className="w-6 h-6 text-[var(--brand-text)]" aria-hidden="true" />
            Pengguna
          </h1>
          <p className="text-xs text-[var(--text-ink-2)] mt-1">
            Direktori akun lintas peran, profil 360° pengguna, aktivasi massal NIM, dan dukungan penyamaran.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Sub-halaman Pengguna"
          className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'directory'}
            onClick={() => setTab('directory')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'directory'
                ? 'bg-[var(--brand-action)] text-[var(--on-brand)]'
                : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            Direktori
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'roster'}
            onClick={() => setTab('roster')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'roster'
                ? 'bg-[var(--brand-action)] text-[var(--on-brand)]'
                : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            Aktivasi & Roster NIM
          </button>
        </div>
      </header>

      {tab === 'roster' ? (
        <RosterManagerPanel onChanged={() => void loadDirectory()} />
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl overflow-hidden">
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
                  aria-label="Cari pengguna"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Cari nama, email, atau NIM..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                />
              </div>

              <select
                aria-label="Filter peran"
                value={filters.role}
                onChange={(e) =>
                  dispatch({ type: 'setRole', role: e.target.value as '' | DirectoryRoleFilter })
                }
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
              >
                <option value="">Semua peran</option>
                <option value="mahasiswa">Mahasiswa</option>
                <option value="dosen">Dosen</option>
                <option value="admin">Admin</option>
              </select>

              <select
                aria-label="Filter status akun"
                value={filters.status}
                onChange={(e) =>
                  dispatch({ type: 'setStatus', status: e.target.value as '' | DirectoryStatusFilter })
                }
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
              >
                <option value="">Semua status</option>
                <option value="active">Aktif</option>
                <option value="pending">Belum aktivasi</option>
                <option value="deactivated">Dinonaktifkan</option>
              </select>

              <input
                type="text"
                aria-label="Filter ID kelas"
                value={courseInput}
                onChange={(e) => setCourseInput(e.target.value)}
                placeholder="ID kelas (mis. data-101)"
                className="w-40 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
              />

              <select
                aria-label="Filter login terakhir"
                value={filters.lastLogin}
                onChange={(e) =>
                  dispatch({
                    type: 'setLastLogin',
                    lastLogin: e.target.value as '' | LastLoginFilter,
                  })
                }
                className="px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
              >
                <option value="">Semua login</option>
                <option value="never">Belum pernah login</option>
                <option value="7d">7 hari terakhir</option>
                <option value="30d">30 hari terakhir</option>
                <option value="older">&gt; 30 hari lalu</option>
              </select>

              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setCourseInput('');
                    dispatch({ type: 'reset' });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                  Atur ulang
                </button>
              )}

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
                Muat ulang
              </button>
            </div>
          </div>

          {/* Content */}
          {loading && users.length === 0 ? (
            <div className="p-4">
              <LoadingSkeleton variant="list" count={6} label="Memuat direktori pengguna..." />
            </div>
          ) : error && users.length === 0 ? (
            <div className="p-4">
              <ErrorState
                error={error}
                contextLabel="direktori pengguna"
                onRetry={() => void loadDirectory()}
              />
            </div>
          ) : users.length === 0 ? (
            <div className="p-6">
              <EmptyState
                compact
                icon={ShieldCheck}
                title="Tidak ada pengguna ditemukan"
                description="Sesuaikan kata kunci pencarian atau filter untuk melihat akun lain."
              />
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[780px]">
                  <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                    <tr>
                      <th className="py-3 px-4 font-medium">Nama & Email</th>
                      <th className="py-3 px-4 font-medium">Peran</th>
                      <th className="py-3 px-4 font-medium">NIM / Program</th>
                      <th className="py-3 px-4 font-medium">Status</th>
                      <th className="py-3 px-4 font-medium">Login Terakhir</th>
                      <th className="py-3 px-4 font-medium text-center">Tiket</th>
                      <th className="py-3 px-4 font-medium text-right">Aksi</th>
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
                            {roleLabel(u.role)}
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
                            {u.status === 'deactivated'
                              ? 'Dinonaktifkan'
                              : !u.activated
                              ? 'Belum aktivasi'
                              : 'Aktif'}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-[var(--text-ink-3)] whitespace-nowrap">
                          {formatLastLogin(u.lastLoginAt)}
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          {u.openTicketCount > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] font-mono text-[11px] font-semibold">
                              <Ticket className="w-3 h-3" aria-hidden="true" />
                              {u.openTicketCount}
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
                                <span>Masuk sebagai</span>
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
                        {u.status === 'deactivated'
                          ? 'Dinonaktifkan'
                          : !u.activated
                          ? 'Belum aktivasi'
                          : 'Aktif'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-ink-2)]">
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] font-medium">
                        {roleLabel(u.role)}
                      </span>
                      {u.nim && <span className="font-mono">NIM {u.nim}</span>}
                      {u.program && <span>· {u.program}</span>}
                      {u.openTicketCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] font-mono font-semibold">
                          <Ticket className="w-3 h-3" aria-hidden="true" />
                          {u.openTicketCount} tiket
                        </span>
                      )}
                    </div>

                    <div
                      className="flex items-center justify-between gap-2 pt-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="font-mono text-[11px] text-[var(--text-ink-3)]">
                        Login: {formatLastLogin(u.lastLoginAt)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {u.role !== 'admin' && (
                          <button
                            type="button"
                            onClick={() => setImpersonateTarget(directoryRowToAuthUser(u))}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)]"
                          >
                            <LogIn className="w-3.5 h-3.5 text-[var(--brand-text)]" aria-hidden="true" />
                            <span>Masuk sebagai</span>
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
                  Menampilkan <span className="font-mono font-semibold">{startIdx}</span>–
                  <span className="font-mono font-semibold">{endIdx}</span> dari{' '}
                  <span className="font-mono font-semibold">{total}</span> pengguna
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5">
                    <span className="text-[var(--text-ink-3)]">Per halaman:</span>
                    <select
                      aria-label="Jumlah baris per halaman"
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
                    </select>
                  </label>

                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      disabled={filters.page <= 1 || loading}
                      onClick={() => dispatch({ type: 'setPage', page: filters.page - 1 })}
                      aria-label="Halaman sebelumnya"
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
                      aria-label="Halaman berikutnya"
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
      )}

      <StartImpersonationDialog
        targetUser={impersonateTarget}
        onClose={() => setImpersonateTarget(null)}
      />
    </div>
  );
};
