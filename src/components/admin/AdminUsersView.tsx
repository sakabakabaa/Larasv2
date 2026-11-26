import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, ShieldCheck, Users } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { AuthUser } from '../../types/lms';
import { ApiError, api, toApiError, unwrapResult } from '../../data/api';
import { EmptyState, ErrorState, ForbiddenState, LoadingSkeleton } from '../states';
import { RosterManagerPanel } from './RosterManagerPanel';

export const AdminUsersView: React.FC = () => {
  const { role, navigate } = useLMS();
  const [tab, setTab] = useState<'roster' | 'directory'>('roster');
  const [students, setStudents] = useState<AuthUser[]>([]);
  const [lecturers, setLecturers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'mahasiswa' | 'dosen'>('all');

  const loadDirectory = useCallback(async () => {
    if (role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const data = unwrapResult(await api.roster.listUsers());
      setStudents(data.students);
      setLecturers(data.lecturers);
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setLoading(false);
    }
  }, [role]);

  useEffect(() => {
    if (tab === 'directory') {
      void loadDirectory();
    }
  }, [loadDirectory, tab]);

  const combinedUsers = useMemo(() => {
    const all = [
      ...(roleFilter === 'dosen' ? [] : students),
      ...(roleFilter === 'mahasiswa' ? [] : lecturers),
    ];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.nim?.toLowerCase().includes(q) ?? false)
    );
  }, [lecturers, query, roleFilter, students]);

  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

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
            Aktivasi massal via NIM, penerbitan ulang OTP pra-login, tautan reset kata sandi, dan direktori akun mahasiswa serta dosen.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
          <button
            type="button"
            onClick={() => setTab('roster')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'roster'
                ? 'bg-[var(--brand-action)] text-white'
                : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            Aktivasi & Roster NIM
          </button>
          <button
            type="button"
            onClick={() => setTab('directory')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              tab === 'directory'
                ? 'bg-[var(--brand-action)] text-white'
                : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
            }`}
          >
            Direktori Mahasiswa & Dosen
          </button>
        </div>
      </header>

      {tab === 'roster' ? (
        <RosterManagerPanel onChanged={() => void loadDirectory()} />
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-48 max-w-xs">
              <Search className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari nama, email, atau NIM..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Filter peran pengguna"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | 'mahasiswa' | 'dosen')}
                className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
              >
                <option value="all">Semua ({students.length + lecturers.length})</option>
                <option value="mahasiswa">Mahasiswa ({students.length})</option>
                <option value="dosen">Dosen ({lecturers.length})</option>
              </select>
              <button
                type="button"
                onClick={() => void loadDirectory()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Muat Ulang
              </button>
            </div>
          </div>

          {loading && combinedUsers.length === 0 ? (
            <div className="p-4">
              <LoadingSkeleton variant="list" count={5} label="Memuat direktori pengguna..." />
            </div>
          ) : error && combinedUsers.length === 0 ? (
            <div className="p-4">
              <ErrorState error={error} contextLabel="direktori pengguna" onRetry={loadDirectory} />
            </div>
          ) : combinedUsers.length === 0 ? (
            <div className="p-4">
              <EmptyState
                compact
                icon={ShieldCheck}
                title="Tidak ada pengguna ditemukan"
                description="Sesuaikan kata kunci pencarian atau filter peran."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Nama & Email</th>
                    <th className="py-3 px-4 font-medium">Peran</th>
                    <th className="py-3 px-4 font-medium">NIM / Program</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium">Login Terakhir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {combinedUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-[var(--bg-surface-2)]/70">
                      <td className="py-3 px-4">
                        <p className="font-medium text-[var(--text-ink)]">{u.name}</p>
                        <p className="text-[var(--text-ink-3)]">{u.email}</p>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[11px] font-medium capitalize text-[var(--text-ink-2)]">
                          {u.role}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-[var(--text-ink-2)]">
                        {u.nim ? <span className="font-mono">{u.nim}</span> : '-'}
                        {u.major ? ` · ${u.major}` : ''}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                            u.status === 'deactivated'
                              ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                              : u.mustChangePassword
                              ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                              : 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                          }`}
                        >
                          {u.status === 'deactivated'
                            ? 'Dinonaktifkan'
                            : u.mustChangePassword
                            ? 'Menunggu Login Pertama'
                            : 'Aktif'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[var(--text-ink-3)] whitespace-nowrap">
                        {u.lastLoginAt
                          ? new Date(u.lastLoginAt).toLocaleString('id-ID', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'Belum pernah'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
