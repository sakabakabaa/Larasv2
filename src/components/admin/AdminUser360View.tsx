import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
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
  PIPELINE_LABEL_KEYS,
  PRIORITY_LABEL_KEYS,
  getInitialsFromName,
  getPriorityBadgeClass,
  getSlaBadgeMeta,
} from '../../shared/adminCrm';
import { useI18n, type TranslationKey } from '../../i18n';
import { EmptyState, ErrorState, ForbiddenState, LogoLoader } from '../states';
import { AnimatedPopover } from '../motion';
import { BackButton } from '../ui/BackButton';
import { AdminMiniRing } from './AdminCharts';
import {
  AdminAccountActionDialog,
  AdminAccountActionType,
  StartImpersonationDialog,
} from './ImpersonationDialogs';

interface AdminUser360ViewProps {
  userId: string;
}

const ROLE_LABEL_KEYS: Record<string, TranslationKey> = {
  mahasiswa: 'auth.role.student',
  dosen: 'auth.role.lecturer',
  admin: 'auth.role.admin',
};

const ENROLMENT_STATUS_KEYS: Record<string, TranslationKey> = {
  active: 'adminUser360.enrolmentStatus.active',
  instructor: 'adminUser360.enrolmentStatus.instructor',
  completed: 'adminUser360.enrolmentStatus.completed',
  dropped: 'adminUser360.enrolmentStatus.dropped',
};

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

export const AdminUser360View: React.FC<AdminUser360ViewProps> = ({ userId }) => {
  const { authUser, role, navigate, goBack } = useLMS();
  const { t, formatDateTime, formatNumber } = useI18n();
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
        <ForbiddenState onBack={() => goBack({ view: 'beranda' })} />
      </div>
    );
  }

  const formatTimestamp = (iso: string | null | undefined, emptyLabel = '—'): string => {
    if (!iso) return emptyLabel;
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return emptyLabel;
    return formatDateTime(ms, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const formatRoleLabel = (userRole: string): string => {
    const key = ROLE_LABEL_KEYS[userRole];
    return key ? t(key) : userRole;
  };

  const targetAuthUser = data ? user360ToAuthUser(data) : null;
  const isSelf = Boolean(data && authUser && data.profile.id === authUser.id);
  const isAdminTarget = data?.profile.role === 'admin';
  const canImpersonate = Boolean(data && !isSelf && !isAdminTarget);

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-4 pb-12 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackButton fallback={{ view: 'pengguna' }} variant="icon" />

        <button
          type="button"
          onClick={() => void loadUser360()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {t('common.reload')}
        </button>
      </div>

      {loading && !data ? (
        <LogoLoader embedded label={t('adminUser360.loading')} />
      ) : error && !data ? (
        <ErrorState
          error={error}
          contextLabel={t('adminUser360.contextLabel')}
          onRetry={() => void loadUser360()}
        />
      ) : !data ? (
        <EmptyState
          icon={ShieldAlert}
          title={t('adminUser360.notFoundTitle')}
          description={t('adminUser360.notFoundDesc')}
          action={{ label: t('adminUser360.backToUsers'), onClick: () => goBack({ view: 'pengguna' }) }}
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
                    {formatRoleLabel(data.profile.role)}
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
                      ? t('adminUsers.status.deactivated')
                      : !data.profile.activated
                      ? t('adminUsers.status.pending')
                      : t('adminUsers.status.active')}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[var(--text-ink-2)] break-all">
                  {data.profile.email}
                  {data.profile.nim ? ` · ${t('impersonation.dialog.nimLabel', { nim: data.profile.nim })}` : ''}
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
                  {t('adminUsers.action.impersonate')}
                </button>
              ) : (
                <span
                  title={
                    isSelf
                      ? t('adminUser360.impersonate.selfTitle')
                      : t('adminUser360.impersonate.adminTitle')
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[11px] font-medium text-[var(--text-ink-3)]"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  {isSelf ? t('adminUser360.impersonate.selfBadge') : t('adminUser360.impersonate.adminBadge')}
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
                    <span>{t('adminUser360.accountMenu.button')}</span>
                  </button>

                  <AnimatedPopover
                    open={menuOpen}
                    placement="bottom-right"
                    role="menu"
                    ariaLabel={t('adminUser360.accountMenu.aria', { name: data.profile.name })}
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
                        <span>{t('adminUser360.accountMenu.changeEmail')}</span>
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
                        <span>{t('adminUser360.accountMenu.setPassword')}</span>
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
                        <span>{t('adminUser360.accountMenu.resetRecovery')}</span>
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
                          <span>{t('adminUser360.accountMenu.reactivate')}</span>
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
                          <span>{t('adminUser360.accountMenu.deactivate')}</span>
                        </button>
                      )}
                  </AnimatedPopover>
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
              {t('adminUser360.privacyNotice')}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* 1. Profil */}
            <section className="bento-card p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[var(--text-ink)]">{t('adminUser360.profile.heading')}</h2>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-[var(--text-ink-3)]">{t('adminUser360.profile.userId')}</dt>
                  <dd className="font-mono text-[var(--text-ink)] mt-0.5 break-all">{data.profile.id}</dd>
                </div>
                <div>
                  <dt className="text-[var(--text-ink-3)]">{t('adminUser360.profile.language')}</dt>
                  <dd className="text-[var(--text-ink)] mt-0.5 uppercase font-mono">
                    {data.profile.language}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-ink-3)]">{t('adminUser360.profile.nimIdentity')}</dt>
                  <dd className="font-mono text-[var(--text-ink)] mt-0.5">
                    {data.profile.nim ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-ink-3)]">{t('adminUser360.profile.program')}</dt>
                  <dd className="text-[var(--text-ink)] mt-0.5">
                    {data.profile.program ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-ink-3)]">{t('adminUser360.profile.createdAt')}</dt>
                  <dd className="font-mono text-[var(--text-ink)] mt-0.5">
                    {formatTimestamp(data.profile.createdAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-ink-3)]">{t('adminUser360.profile.activatedAt')}</dt>
                  <dd className="font-mono text-[var(--text-ink)] mt-0.5">
                    {formatTimestamp(data.profile.activatedAt, t('adminUsers.status.pending'))}
                  </dd>
                </div>
                {data.profile.deactivatedAt && (
                  <div className="sm:col-span-2">
                    <dt className="text-[var(--semantic-danger)]">{t('adminUser360.profile.deactivatedAt')}</dt>
                    <dd className="font-mono text-[var(--semantic-danger)] mt-0.5">
                      {formatTimestamp(data.profile.deactivatedAt)}
                    </dd>
                  </div>
                )}
              </dl>
            </section>

            {/* 2. Kesehatan akun */}
            <section className="bento-card p-5 space-y-3">
              {(() => {
                const checks = [
                  data.profile.status !== 'deactivated',
                  data.accountHealth.activated,
                  data.accountHealth.emailVerified,
                  data.accountHealth.recoveryEmailVerified,
                  !data.accountHealth.mustChangePassword,
                ];
                const healthScore = Math.round((checks.filter(Boolean).length / checks.length) * 100);
                return (
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-[var(--text-ink)]">{t('adminUser360.health.heading')}</h2>
                    <AdminMiniRing
                      pct={healthScore}
                      size={38}
                      strokeWidth={4}
                      color={healthScore >= 80 ? 'var(--semantic-success)' : healthScore >= 50 ? 'var(--semantic-warning)' : 'var(--semantic-danger)'}
                    />
                  </div>
                );
              })()}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                  <p className="text-[var(--text-ink-3)]">{t('adminUser360.health.activationStatus')}</p>
                  <p className="mt-1 font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
                    <CheckCircle2
                      className={`w-3.5 h-3.5 ${
                        data.accountHealth.activated
                          ? 'text-[var(--semantic-success)]'
                          : 'text-[var(--semantic-warning)]'
                      }`}
                      aria-hidden="true"
                    />
                    {data.accountHealth.activated
                      ? t('adminUser360.health.activated')
                      : t('adminUser360.health.awaitingActivation')}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                  <p className="text-[var(--text-ink-3)]">{t('adminUser360.health.activeSessions')}</p>
                  <p className="mt-1 font-mono text-base font-bold text-[var(--text-ink)]">
                    {formatNumber(data.accountHealth.activeSessionCount)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                  <p className="text-[var(--text-ink-3)]">{t('adminUser360.health.primaryEmail')}</p>
                  <p className="mt-1 font-semibold text-[var(--text-ink)]">
                    {data.accountHealth.emailVerified ? t('settings.verified') : t('adminUser360.health.unverified')}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                  <p className="text-[var(--text-ink-3)]">{t('adminUser360.health.recoveryEmail')}</p>
                  <p className="mt-1 font-semibold text-[var(--text-ink)]">
                    {data.accountHealth.recoveryEmailVerified ? t('settings.verified') : t('adminUser360.health.notSet')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[var(--text-ink-2)]">
                <span>
                  {t('adminUser360.health.mustChangePassword')}{' '}
                  <strong className="text-[var(--text-ink)]">
                    {data.accountHealth.mustChangePassword ? t('adminUser360.health.yes') : t('adminUser360.health.no')}
                  </strong>
                </span>
                <span className="font-mono text-[11px] text-[var(--text-ink-3)]">
                  {t('adminUser360.health.lastLogin', {
                    time: formatTimestamp(data.accountHealth.lastLoginAt, t('adminUsers.lastLogin.never')),
                  })}
                </span>
              </div>
            </section>

            {/* 3. Pendaftaran kelas */}
            <section className="bento-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                  {t('adminUser360.enrolments.heading')}
                </h2>
                <span className="text-[11px] font-mono text-[var(--text-ink-3)]">
                  {t('adminUser360.enrolments.count', { count: data.enrolments.length })}
                </span>
              </div>
              {data.enrolments.length === 0 ? (
                <EmptyState
                  compact
                  icon={BookOpen}
                  title={t('adminUser360.enrolments.emptyTitle')}
                  description={t('adminUser360.enrolments.emptyDesc')}
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {data.enrolments.map((enr) => {
                    const statusKey = ENROLMENT_STATUS_KEYS[enr.status];
                    return (
                      <div
                        key={enr.courseId}
                        className="py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[var(--text-ink)] truncate">{enr.name}</p>
                          <p className="font-mono text-[11px] text-[var(--text-ink-3)]">{enr.code}</p>
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-[11px] font-medium text-[var(--text-ink-2)] capitalize shrink-0">
                          {statusKey ? t(statusKey) : enr.status}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 4. Tiket terbuka */}
            <section className="bento-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
                  <Ticket className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                  {t('adminOverview.kpi.openTickets')}
                </h2>
                <span className="text-[11px] font-mono text-[var(--text-ink-3)]">
                  {t('adminUsers.ticketCount', { count: data.openTickets.length })}
                </span>
              </div>
              {data.openTickets.length === 0 ? (
                <EmptyState
                  compact
                  icon={Ticket}
                  title={t('adminUser360.tickets.emptyTitle')}
                  description={t('adminUser360.tickets.emptyDesc')}
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {data.openTickets.map((ticket) => {
                    const sla = getSlaBadgeMeta(ticket.slaState, undefined, t);
                    return (
                      <button
                        key={ticket.id}
                        type="button"
                        onClick={() => navigate({ view: 'dukungan', ticketRef: ticket.ref })}
                        className="w-full py-2.5 text-left flex items-start justify-between gap-3 hover:bg-[var(--bg-surface-2)]/60 rounded-lg px-2 -mx-2 transition-colors"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold text-[var(--brand-text)]">
                              {ticket.ref}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] text-[10px] font-medium text-[var(--text-ink-2)]">
                              {t(PIPELINE_LABEL_KEYS[ticket.pipelineStatus])}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${getPriorityBadgeClass(
                                ticket.priority
                              )}`}
                            >
                              {t(PRIORITY_LABEL_KEYS[ticket.priority])}
                            </span>
                          </div>
                          <p className="text-xs font-medium text-[var(--text-ink)] truncate">
                            {ticket.subject || t('adminUser360.tickets.noSubject')}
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
                  {t('adminUser360.timeline.heading')}
                </h2>
                <span className="text-[11px] font-mono text-[var(--text-ink-3)]">
                  {t('adminUser360.entryCount', { count: data.timeline.length })}
                </span>
              </div>
              {data.timeline.length === 0 ? (
                <EmptyState
                  compact
                  icon={Activity}
                  title={t('adminUser360.timeline.emptyTitle')}
                  description={t('adminUser360.timeline.emptyDesc')}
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
                              {t('audit.actedBy')} {ev.actedByAdminName}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-[var(--text-ink-3)] shrink-0">
                          {formatTimestamp(ev.timestamp)}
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
                  {t('adminUser360.errors.heading')}
                </h2>
                <span className="text-[11px] font-mono text-[var(--text-ink-3)]">
                  {t('adminUser360.entryCount', { count: data.recentErrors.length })}
                </span>
              </div>
              {data.recentErrors.length === 0 ? (
                <EmptyState
                  compact
                  icon={AlertTriangle}
                  title={t('adminUser360.errors.emptyTitle')}
                  description={t('adminUser360.errors.emptyDesc')}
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
                            {errItem.source === 'server'
                              ? t('adminErrors.source.server')
                              : t('adminErrors.source.client')}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-[var(--text-ink-3)] shrink-0">
                          {formatTimestamp(errItem.createdAt)}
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
