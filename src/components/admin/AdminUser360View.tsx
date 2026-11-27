import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  MoreHorizontal,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  UserCheck,
  UserMinus,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { AuthUser, UserRole } from '../../types/lms';
import { ApiError, User360DTO, api, toApiError, unwrapResult } from '../../data/api';
import {
  PIPELINE_LABEL_MAP,
  getInitialsFromName,
  getPriorityBadgeClass,
  getSlaBadgeMeta,
  PRIORITY_LABEL_MAP,
} from '../../shared/adminCrm';
import { EmptyState, ErrorState, ForbiddenState, LoadingSkeleton } from '../states';
import {
  AdminAccountActionDialog,
  AdminAccountActionType,
  StartImpersonationDialog,
} from './ImpersonationDialogs';

interface AdminUser360ViewProps {
  userId: string;
}

function user360ToAuthUser(data: User360DTO): AuthUser {
  const r = data.profile.role;
  const userRole: UserRole =
    r === 'admin' || r === 'dosen' || r === 'mahasiswa' ? r : 'mahasiswa';
  const lang = data.profile.language === 'en' ? 'en' : 'id';
  return {
    id: data.profile.id,
    name: data.profile.name,
    email: data.profile.email,
    role: userRole,
    initials: data.profile.initials || getInitialsFromName(data.profile.name),
    nim: data.profile.nim ?? undefined,
    major: data.profile.program ?? undefined,
    language: lang,
    mustChangePassword: data.profile.mustChangePassword,
    emailVerified: data.profile.emailVerified,
    recoveryEmailVerified: data.profile.recoveryEmailVerified,
    recoveryPromptDismissed: false,
    welcomeTourSeen: true,
    status: data.profile.status === 'deactivated' ? 'deactivated' : 'active',
    lastLoginAt: data.profile.lastLoginAt,
  };
}

function formatDateTimeId(iso: string | null | undefined, emptyLabel = '—'): string {
  if (!iso) return emptyLabel;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return emptyLabel;
  return new Date(ms).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function roleChipLabel(role: string): string {
  if (role === 'mahasiswa') return 'Mahasiswa';
  if (role === 'dosen') return 'Dosen';
  if (role === 'admin') return 'Administrator';
  return role;
}

export const AdminUser360View: React.FC<AdminUser360ViewProps> = ({ userId }) => {
  const { authUser, role, navigate } = useLMS();
  const [data, setData] = useState<User360DTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [impersonateTarget, setImpersonateTarget] = useState<AuthUser | null>(null);
  const [acctAction, setAcctAction] = useState<{
    user: AuthUser;
    action: AdminAccountActionType;
  } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const loadUser360 = useCallback(async () => {
    if (role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const res = unwrapResult(await api.admin.getUser360(userId));
      setData(res);
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setLoading(false);
    }
  }, [role, userId]);

  useEffect(() => {
    void loadUser360();
  }, [loadUser360]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  const targetAuthUser = data ? user360ToAuthUser(data) : null;
  const isSelf = Boolean(data && authUser && data.profile.id === authUser.id);
  const isAdminTarget = data?.profile.role === 'admin';
  const canImpersonate = Boolean(data && !isSelf && !isAdminTarget);

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-4 pb-12 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate({ view: 'pengguna' })}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--brand-text)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Kembali ke Direktori Pengguna
        </button>

        <button
          type="button"
          onClick={() => void loadUser360()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Muat Ulang
        </button>
      </div>

      {loading && !data ? (
        <LoadingSkeleton variant="dashboard" label="Memuat profil 360° pengguna..." />
      ) : error && !data ? (
        <ErrorState
          error={error}
          contextLabel="profil 360° pengguna"
          onRetry={() => void loadUser360()}
        />
      ) : !data ? (
        <EmptyState
          icon={ShieldAlert}
          title="Pengguna tidak ditemukan"
          description="Akun yang Anda cari tidak tersedia atau telah dihapus."
          action={{ label: 'Kembali ke Pengguna', onClick: () => navigate({ view: 'pengguna' }) }}
        />
      ) : (
        <>
          {/* Header Card */}
          <header className="bento-card p-5 sm:p-6 flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <div className="w-14 h-14 rounded-2xl bg-[var(--brand-tint)] text-[var(--brand-text)] font-bold text-lg flex items-center justify-center shrink-0">
                {data.profile.initials || getInitialsFromName(data.profile.name)}
              </div>
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl sm:text-2xl font-bold text-[var(--text-ink)] tracking-tight">
                    {data.profile.name}
                  </h1>
                  <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-ink-2)]">
                    {roleChipLabel(data.profile.role)}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                      data.profile.status === 'deactivated'
                        ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                        : !data.profile.activated
                        ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                        : 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                    }`}
                  >
                    {data.profile.status === 'deactivated'
                      ? 'Dinonaktifkan'
                      : !data.profile.activated
                      ? 'Belum aktivasi'
                      : 'Aktif'}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[var(--text-ink-2)] break-all">
                  {data.profile.email}
                  {data.profile.nim ? ` · NIM ${data.profile.nim}` : ''}
                  {data.profile.program ? ` · ${data.profile.program}` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2" ref={menuRef}>
              {canImpersonate && targetAuthUser ? (
                <button
                  type="button"
                  onClick={() => setImpersonateTarget(targetAuthUser)}
                  className="btn-brand inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold"
                >
                  <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                  Masuk sebagai
                </button>
              ) : (
                <span
                  title={
                    isSelf
                      ? 'Tidak dapat menyamar sebagai akun Anda sendiri.'
                      : 'Penyamaran akun administrator tidak diizinkan.'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[11px] font-medium text-[var(--text-ink-3)]"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  {isSelf ? 'Akun Anda sendiri' : 'Admin tidak dapat disamar'}
                </span>
              )}

              {!isAdminTarget && targetAuthUser && (
                <div className="relative">
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    onClick={() => setMenuOpen((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                  >
                    <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
                    <span>Aksi akun</span>
                  </button>

                  {menuOpen && (
                    <div
                      role="menu"
                      aria-label={`Menu aksi akun ${data.profile.name}`}
                      className="absolute right-0 top-full mt-1.5 z-40 w-56 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl py-1.5"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setAcctAction({ user: targetAuthUser, action: 'email' });
                        }}
                        className="w-full px-3.5 py-2 flex items-center gap-2 text-xs text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                      >
                        <Mail className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                        <span>Ubah email login</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setAcctAction({ user: targetAuthUser, action: 'password' });
                        }}
                        className="w-full px-3.5 py-2 flex items-center gap-2 text-xs text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                      >
                        <KeyRound className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                        <span>Atur kata sandi</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setAcctAction({ user: targetAuthUser, action: 'recovery_reset' });
                        }}
                        className="w-full px-3.5 py-2 flex items-center gap-2 text-xs text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                        <span>Reset email pemulihan</span>
                      </button>
                      <div className="my-1 border-t border-[var(--border-subtle)]" />
                      {data.profile.status === 'deactivated' ? (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            setAcctAction({ user: targetAuthUser, action: 'reactivate' });
                          }}
                          className="w-full px-3.5 py-2 flex items-center gap-2 text-xs font-medium text-[var(--semantic-success)] hover:bg-[var(--semantic-success-tint)]"
                        >
                          <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Aktifkan kembali akun</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuOpen(false);
                            setAcctAction({ user: targetAuthUser, action: 'deactivate' });
                          }}
                          className="w-full px-3.5 py-2 flex items-center gap-2 text-xs font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)]"
                        >
                          <UserMinus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Nonaktifkan akun</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </header>

          {/* Privacy Isolation Notice */}
          <div
            role="note"
            className="rounded-2xl border border-[var(--semantic-info)]/30 bg-[var(--semantic-info-tint)] px-4 py-3 flex items-start gap-3 text-xs text-[var(--text-ink)]"
          >
            <ShieldCheck className="w-4 h-4 text-[var(--semantic-info)] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              Nilai, tugas, dan konten kelas tidak ditampilkan di sini. Gunakan penyamaran untuk melihatnya (tercatat di log audit).
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 1. Profil */}
            <section className="bento-card p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[var(--text-ink)]">Profil</h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-[var(--text-ink-3)]">ID Pengguna</dt>
                  <dd className="font-mono text-[var(--text-ink)] mt-0.5 break-all">{data.profile.id}</dd>
                </div>
                <div>
                  <dt className="text-[var(--text-ink-3)]">Bahasa Antarmuka</dt>
                  <dd className="text-[var(--text-ink)] mt-0.5 uppercase font-mono">
                    {data.profile.language}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-ink-3)]">NIM / Identitas</dt>
                  <dd className="font-mono text-[var(--text-ink)] mt-0.5">
                    {data.profile.nim ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-ink-3)]">Program Studi</dt>
                  <dd className="text-[var(--text-ink)] mt-0.5">
                    {data.profile.program ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-ink-3)]">Terdaftar Pada</dt>
                  <dd className="font-mono text-[var(--text-ink)] mt-0.5">
                    {formatDateTimeId(data.profile.createdAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-ink-3)]">Diaktivasi Pada</dt>
                  <dd className="font-mono text-[var(--text-ink)] mt-0.5">
                    {formatDateTimeId(data.profile.activatedAt, 'Belum aktivasi')}
                  </dd>
                </div>
                {data.profile.deactivatedAt && (
                  <div className="sm:col-span-2">
                    <dt className="text-[var(--semantic-danger)]">Dinonaktifkan Pada</dt>
                    <dd className="font-mono text-[var(--semantic-danger)] mt-0.5">
                      {formatDateTimeId(data.profile.deactivatedAt)}
                    </dd>
                  </div>
                )}
              </dl>
            </section>

            {/* 2. Kesehatan akun */}
            <section className="bento-card p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[var(--text-ink)]">Kesehatan akun</h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                  <p className="text-[var(--text-ink-3)]">Status aktivasi</p>
                  <p className="mt-1 font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
                    <CheckCircle2
                      className={`w-3.5 h-3.5 ${
                        data.accountHealth.activated
                          ? 'text-[var(--semantic-success)]'
                          : 'text-[var(--semantic-warning)]'
                      }`}
                      aria-hidden="true"
                    />
                    {data.accountHealth.activated ? 'Sudah aktivasi' : 'Menunggu aktivasi'}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                  <p className="text-[var(--text-ink-3)]">Sesi aktif</p>
                  <p className="mt-1 font-mono text-base font-bold text-[var(--text-ink)]">
                    {data.accountHealth.activeSessionCount}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                  <p className="text-[var(--text-ink-3)]">Email utama</p>
                  <p className="mt-1 font-semibold text-[var(--text-ink)]">
                    {data.accountHealth.emailVerified ? 'Terverifikasi' : 'Belum terverifikasi'}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                  <p className="text-[var(--text-ink-3)]">Email pemulihan</p>
                  <p className="mt-1 font-semibold text-[var(--text-ink)]">
                    {data.accountHealth.recoveryEmailVerified ? 'Terverifikasi' : 'Belum diatur'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[var(--text-ink-2)]">
                <span>
                  Wajib ganti kata sandi:{' '}
                  <strong className="text-[var(--text-ink)]">
                    {data.accountHealth.mustChangePassword ? 'Ya' : 'Tidak'}
                  </strong>
                </span>
                <span className="font-mono text-[11px] text-[var(--text-ink-3)]">
                  Login terakhir: {formatDateTimeId(data.accountHealth.lastLoginAt, 'Belum pernah')}
                </span>
              </div>
            </section>

            {/* 3. Pendaftaran kelas */}
            <section className="bento-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                  Pendaftaran kelas
                </h2>
                <span className="text-[11px] font-mono text-[var(--text-ink-3)]">
                  {data.enrolments.length} kelas
                </span>
              </div>
              {data.enrolments.length === 0 ? (
                <EmptyState
                  compact
                  icon={BookOpen}
                  title="Belum terdaftar di kelas mana pun"
                  description="Tidak ada pendaftaran kelas aktif untuk akun ini."
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {data.enrolments.map((enr) => (
                    <div
                      key={enr.courseId}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-[var(--text-ink)] truncate">{enr.name}</p>
                        <p className="font-mono text-[11px] text-[var(--text-ink-3)]">{enr.code}</p>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[11px] font-medium text-[var(--text-ink-2)] capitalize shrink-0">
                        {enr.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 4. Tiket terbuka */}
            <section className="bento-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
                  <Ticket className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                  Tiket terbuka
                </h2>
                <span className="text-[11px] font-mono text-[var(--text-ink-3)]">
                  {data.openTickets.length} tiket
                </span>
              </div>
              {data.openTickets.length === 0 ? (
                <EmptyState
                  compact
                  icon={Ticket}
                  title="Tidak ada tiket dukungan terbuka"
                  description="Semua laporan pengguna ini telah selesai atau belum ada tiket."
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {data.openTickets.map((t) => {
                    const sla = getSlaBadgeMeta(t.slaState);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => navigate({ view: 'dukungan', ticketRef: t.ref })}
                        className="w-full py-2.5 text-left flex items-start justify-between gap-3 hover:bg-[var(--bg-surface-2)]/60 rounded-lg px-2 -mx-2 transition-colors"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-[var(--brand-text)]">
                              {t.ref}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] text-[10px] font-medium text-[var(--text-ink-2)]">
                              {PIPELINE_LABEL_MAP[t.pipelineStatus]}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${getPriorityBadgeClass(
                                t.priority
                              )}`}
                            >
                              {PRIORITY_LABEL_MAP[t.priority]}
                            </span>
                          </div>
                          <p className="text-xs font-medium text-[var(--text-ink)] truncate">
                            {t.subject || 'Tanpa subjek'}
                          </p>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${sla.badgeClass}`}>
                          {sla.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 5. Timeline akses & keamanan */}
            <section className="bento-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
                  <Activity className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                  Timeline akses & keamanan
                </h2>
                <span className="text-[11px] font-mono text-[var(--text-ink-3)]">
                  {data.timeline.length} entri
                </span>
              </div>
              {data.timeline.length === 0 ? (
                <EmptyState
                  compact
                  icon={Activity}
                  title="Belum ada riwayat akses atau keamanan"
                  description="Peristiwa masuk, penyamaran, dan perubahan kredensial akan muncul di sini."
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] max-h-80 overflow-y-auto pr-1">
                  {data.timeline.map((ev) => (
                    <div key={ev.id} className="py-2.5 space-y-1 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="font-semibold text-[var(--text-ink)]">{ev.action}</span>
                          {ev.actedByAdminName && (
                            <span className="px-1.5 py-0.5 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-[10px] font-medium">
                              oleh admin: {ev.actedByAdminName}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-[var(--text-ink-3)] shrink-0">
                          {formatDateTimeId(ev.timestamp)}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-ink-2)] leading-relaxed">
                        {ev.details}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 6. Galat terbaru */}
            <section className="bento-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                  Galat terbaru
                </h2>
                <span className="text-[11px] font-mono text-[var(--text-ink-3)]">
                  {data.recentErrors.length} entri
                </span>
              </div>
              {data.recentErrors.length === 0 ? (
                <EmptyState
                  compact
                  icon={AlertTriangle}
                  title="Belum ada galat tercatat"
                  description="Belum ada galat server atau klien yang terhubung dengan akun ini."
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)] max-h-80 overflow-y-auto pr-1">
                  {data.recentErrors.map((errItem) => (
                    <button
                      key={errItem.id}
                      type="button"
                      onClick={() => navigate({ view: 'galat', errorId: errItem.id })}
                      className="w-full py-2.5 text-left space-y-1 hover:bg-[var(--bg-surface-2)]/60 rounded-lg px-2 -mx-2 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold ${
                              errItem.status === 0 || errItem.status >= 500
                                ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                                : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                            }`}
                          >
                            {errItem.status}
                          </span>
                          {errItem.errorCode && (
                            <span className="font-mono text-[10px] font-semibold text-[var(--text-ink)]">
                              {errItem.errorCode}
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] text-[10px] text-[var(--text-ink-3)]">
                            {errItem.source === 'server' ? 'Server' : 'Klien'}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-[var(--text-ink-3)] shrink-0">
                          {formatDateTimeId(errItem.createdAt)}
                        </span>
                      </div>
                      <p className="font-mono text-[11px] text-[var(--brand-text)] truncate">
                        {errItem.route}
                      </p>
                      <p className="text-[11px] text-[var(--text-ink-2)] line-clamp-2">
                        {errItem.summary}
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}

      <StartImpersonationDialog
        targetUser={impersonateTarget}
        onClose={() => setImpersonateTarget(null)}
      />

      <AdminAccountActionDialog
        targetUser={acctAction?.user ?? null}
        action={acctAction?.action ?? null}
        onClose={() => setAcctAction(null)}
        onSuccess={() => void loadUser360()}
      />
    </div>
  );
};
