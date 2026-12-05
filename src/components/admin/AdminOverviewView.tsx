import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Cpu,
  Inbox,
  Loader2,
  RefreshCw,
  Shield,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useI18n, type TranslationKey } from '../../i18n';
import { AdminOverviewDTO, ApiError, api, toApiError, unwrapResult } from '../../data/api';
import type { AdminAiTargetView, AdminOpsDigestDTO } from '../../shared/adminAi';
import { formatAgeMinutes } from '../../shared/adminCrm';
import { EmptyState, ErrorState, ForbiddenState, LogoLoader } from '../states';

const AUDIT_CATEGORY_KEYS: Record<string, TranslationKey> = {
  auth: 'audit.category.auth',
  roster: 'audit.category.roster',
  grades: 'audit.category.grades',
  ai: 'audit.category.ai',
  support: 'audit.category.support',
  live_class: 'audit.category.liveClass',
  admin: 'audit.category.admin',
  impersonation: 'audit.category.impersonation',
};

export const AdminOverviewView: React.FC = () => {
  const { authUser, role, navigate, pushToast, refreshSupportUnread, setErrors24hCount } = useLMS();
  const { t, locale, formatDateTime, formatNumber } = useI18n();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [overview, setOverview] = useState<AdminOverviewDTO | null>(null);
  const [digest, setDigest] = useState<AdminOpsDigestDTO | null>(null);
  const [digestLoading, setDigestLoading] = useState(false);

  const handleGenerateDigest = async () => {
    setDigestLoading(true);
    try {
      const result = unwrapResult(
        await api.admin.generateOpsDigest(locale === 'en' ? 'en' : 'id')
      );
      setDigest(result);
    } catch {
      pushToast(t('adminAi.digest.failed'), 'error');
    } finally {
      setDigestLoading(false);
    }
  };

  const navigateToDigestTarget = (targetView: AdminAiTargetView) => {
    if (targetView === 'galat') {
      navigate({ view: 'galat', preset: '24h' });
      return;
    }
    navigate({ view: targetView });
  };

  const loadSummary = useCallback(async () => {
    if (role !== 'admin') return;
    setLoading(true);
    setError(null);
    try {
      const data = unwrapResult(await api.admin.getOverview());
      setOverview(data);
      setErrors24hCount(data.errors24h ?? 0);
      void refreshSupportUnread();
    } catch (err) {
      setError(toApiError(err));
    } finally {
      setLoading(false);
    }
  }, [refreshSupportUnread, role, setErrors24hCount]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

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
            {t('adminOverview.eyebrow')}
          </p>
          <h1 className="text-2xl sm:text-[28px] font-bold text-[var(--text-ink)] tracking-tight mt-1">
            {t('adminOverview.welcome', { name: authUser?.name ?? t('auth.role.admin') })}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-ink-2)] mt-1">
            {t('adminOverview.subtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSummary()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          {t('adminOverview.reloadBtn')}
        </button>
      </header>

      {loading && !overview ? (
        <LogoLoader embedded label={t('adminOverview.loading')} />
      ) : error && !overview ? (
        <ErrorState error={error} contextLabel={t('adminOverview.contextLabel')} onRetry={() => void loadSummary()} />
      ) : !overview ? (
        <EmptyState
          icon={Shield}
          title={t('adminOverview.emptyTitle')}
          description={t('adminOverview.emptyDesc')}
        />
      ) : (
        <>
          {/* AI Ops Digest Card */}
          <section className="bento-card p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                      {t('adminAi.digest.title')}
                    </h2>
                    {digest && (
                      <>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                            digest.healthStatus === 'healthy'
                              ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                              : digest.healthStatus === 'critical'
                                ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                                : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                          }`}
                        >
                          {t(`adminAi.digest.health.${digest.healthStatus}`)}
                        </span>
                        <span className="text-[10px] font-mono text-[var(--text-ink-3)]">
                          {digest.source === 'ai' && digest.modelUsed
                            ? t('adminAi.digest.sourceAi', { model: digest.modelUsed })
                            : t('adminAi.digest.sourceRules')}
                        </span>
                      </>
                    )}
                  </div>
                  {!digest && (
                    <p className="text-xs text-[var(--text-ink-2)] mt-0.5">
                      {t('adminAi.digest.idleDesc')}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={digestLoading}
                onClick={() => void handleGenerateDigest()}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-[var(--brand-action)]/30 bg-[var(--brand-tint)] text-xs font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] disabled:opacity-60 transition-colors shrink-0"
              >
                {digestLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {digestLoading
                    ? t('adminAi.digest.generating')
                    : digest
                      ? t('adminAi.digest.refreshBtn')
                      : t('adminAi.digest.generateBtn')}
                </span>
              </button>
            </div>

            {digest && (
              <div className="space-y-3 pt-1">
                <div className="rounded-xl bg-[var(--bg-surface-2)]/70 border border-[var(--border-subtle)] px-3.5 py-2.5">
                  <p className="text-xs font-semibold text-[var(--text-ink)] flex items-center gap-1.5">
                    {digest.healthStatus === 'healthy' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" aria-hidden="true" />
                    ) : (
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          digest.healthStatus === 'critical'
                            ? 'text-[var(--semantic-danger)]'
                            : 'text-[var(--semantic-warning)]'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <span>{digest.headline}</span>
                  </p>
                  <p className="text-xs text-[var(--text-ink-2)] mt-1 leading-relaxed">
                    {digest.summary}
                  </p>
                </div>

                {digest.errorClusters.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                      {t('adminAi.digest.errorClustersTitle')}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {digest.errorClusters.map((cluster) => (
                        <button
                          key={cluster.route}
                          type="button"
                          onClick={() => navigate({ view: 'galat', preset: '24h' })}
                          title={cluster.sampleMessage}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--brand-action)]/40 text-[11px] text-[var(--text-ink)] transition-colors"
                        >
                          <span className="font-mono font-semibold">{cluster.route}</span>
                          <span className="px-1.5 py-0.5 rounded bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] font-mono text-[10px] font-bold">
                            {cluster.count}x
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {digest.actionItems.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                      {t('adminAi.digest.actionsTitle')}
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {digest.actionItems.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  item.severity === 'high'
                                    ? 'bg-[var(--semantic-danger)]'
                                    : item.severity === 'medium'
                                      ? 'bg-[var(--semantic-warning)]'
                                      : 'bg-[var(--text-ink-3)]'
                                }`}
                                aria-hidden="true"
                              />
                              <p className="text-xs font-semibold text-[var(--text-ink)] truncate">
                                {item.title}
                              </p>
                            </div>
                            {item.detail && (
                              <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5 line-clamp-1">
                                {item.detail}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => navigateToDigestTarget(item.targetView)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface)] text-[11px] font-semibold text-[var(--brand-text)] shrink-0"
                          >
                            <span>{t('adminAi.digest.openAction')}</span>
                            <ArrowRight className="w-3 h-3" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          <section
            aria-label={t('adminOverview.kpi.sectionAria')}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5"
          >
            <button
              type="button"
              onClick={() => navigate({ view: 'dukungan' })}
              className="bento-card p-4 text-left hover:border-[var(--brand-action)]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-ink-3)]">
                  {t('adminOverview.kpi.openTickets')}
                </span>
                <Inbox className="w-4 h-4 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
                {formatNumber(overview.openTickets)}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">
                {t('adminOverview.kpi.unreadMessages', { count: overview.unreadMessages })}
              </p>
            </button>

            <button
              type="button"
              onClick={() =>
                navigate(
                  overview.oldestWaitingTicket
                    ? { view: 'dukungan', ticketRef: overview.oldestWaitingTicket.ref }
                    : { view: 'dukungan' }
                )
              }
              className="bento-card p-4 text-left hover:border-[var(--brand-action)]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-ink-3)]">
                  {t('adminOverview.kpi.oldestWaiting')}
                </span>
                <Clock className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 text-xl font-mono font-bold text-[var(--text-ink)] tabular-nums truncate">
                {overview.oldestWaitingTicket
                  ? formatAgeMinutes(overview.oldestWaitingTicket.ageMinutes, t)
                  : t('adminOverview.kpi.none')}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">
                {overview.oldestWaitingTicket
                  ? `${overview.oldestWaitingTicket.ref} · ${overview.oldestWaitingTicket.subject}`
                  : t('adminOverview.kpi.allResponded')}
              </p>
            </button>

            <button
              type="button"
              onClick={() => navigate({ view: 'pengguna' })}
              className="bento-card p-4 text-left hover:border-[var(--brand-action)]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-ink-3)]">
                  {t('adminOverview.kpi.notActivated')}
                </span>
                <UserCheck className="w-4 h-4 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
              </div>
              <p className="mt-2 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
                {formatNumber(overview.notActivated)}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">
                {t('adminOverview.kpi.usersBreakdown', {
                  total: formatNumber(overview.usersTotal),
                  students: formatNumber(overview.studentsTotal),
                  lecturers: formatNumber(overview.lecturersTotal),
                })}
              </p>
            </button>

            <button
              type="button"
              onClick={() => navigate({ view: 'galat', preset: '24h' })}
              className="bento-card p-4 text-left hover:border-[var(--brand-action)]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-ink-3)]">
                  {t('adminOverview.kpi.errors24h')}
                </span>
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 ${
                    overview.errors24h > 0
                      ? 'text-[var(--semantic-danger)]'
                      : 'text-[var(--text-ink-3)]'
                  }`}
                  aria-hidden="true"
                />
              </div>
              <p className="mt-2 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
                {formatNumber(overview.errors24h)}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">
                {overview.errors24h > 0
                  ? t('adminOverview.kpi.errors24hHint')
                  : t('adminOverview.kpi.errors24hNone')}
              </p>
            </button>

            <button
              type="button"
              onClick={() => navigate({ view: 'galat', preset: 'ai' })}
              className="bento-card p-4 text-left hover:border-[var(--brand-action)]/40 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[var(--text-ink-3)]">
                  {t('adminOverview.kpi.failedAi')}
                </span>
                <Sparkles
                  className={`w-4 h-4 shrink-0 ${
                    overview.failedAiCalls24h > 0
                      ? 'text-[var(--semantic-warning)]'
                      : 'text-[var(--text-ink-3)]'
                  }`}
                  aria-hidden="true"
                />
              </div>
              <p className="mt-2 text-2xl font-mono font-bold text-[var(--text-ink)] tabular-nums">
                {formatNumber(overview.failedAiCalls24h)}
              </p>
              <p className="mt-1 text-[11px] text-[var(--text-ink-3)] truncate">
                {overview.failedAiCalls24h > 0
                  ? t('adminOverview.kpi.failedAiHint')
                  : t('adminOverview.kpi.failedAiNone')}
              </p>
            </button>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <section className="bento-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-[var(--brand-text)]" aria-hidden="true" />
                  {t('adminOverview.aiCard.title')}
                </h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                    overview.aiStatus.configured
                      ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                      : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                  }`}
                >
                  {overview.aiStatus.configured
                    ? t('adminOverview.aiCard.active')
                    : t('adminOverview.aiCard.inactive')}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-1">
                <p className="text-[11px] uppercase tracking-wider text-[var(--text-ink-3)] font-medium">
                  {t('adminOverview.aiCard.defaultProviderLabel')}
                </p>
                <p className="text-sm font-semibold text-[var(--text-ink)] truncate">
                  {overview.aiStatus.configured
                    ? overview.aiStatus.defaultProvider || t('adminOverview.aiCard.defaultProviderActive')
                    : t('adminOverview.aiCard.noDefaultProvider')}
                </p>
                <p className="text-[11px] text-[var(--text-ink-2)]">
                  {t('adminOverview.aiCard.deactivatedLabel')}{' '}
                  <span className="font-mono font-semibold">{formatNumber(overview.deactivated)}</span> ·{' '}
                  {t('adminOverview.aiCard.adminsLabel')}{' '}
                  <span className="font-mono font-semibold">{formatNumber(overview.adminsTotal)}</span>
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                  {t('adminOverview.quickLinks.title')}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                  {[
                    { key: 'dukungan', label: t('adminOverview.quickLinks.support'), route: { view: 'dukungan' as const }, icon: Inbox },
                    { key: 'pengguna', label: t('adminOverview.quickLinks.users'), route: { view: 'pengguna' as const }, icon: Users },
                    { key: 'ai_providers', label: t('adminOverview.quickLinks.ai'), route: { view: 'ai_providers' as const }, icon: Cpu },
                    { key: 'audit', label: t('adminOverview.quickLinks.audit'), route: { view: 'audit' as const }, icon: Shield },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => navigate(item.route)}
                        className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] flex items-center justify-between gap-2 text-xs font-medium text-[var(--text-ink)] transition-colors"
                      >
                        <span className="inline-flex items-center gap-2 truncate">
                          <Icon className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            <section className="bento-card p-5 space-y-4 lg:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                  {t('adminOverview.recentAudit.title')}
                </h2>
                <button
                  type="button"
                  onClick={() => navigate({ view: 'audit' })}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline"
                >
                  {t('adminOverview.recentAudit.viewAll')}
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              {overview.recentAudit.length === 0 ? (
                <EmptyState
                  compact
                  icon={Shield}
                  title={t('adminOverview.recentAudit.emptyTitle')}
                  description={t('adminOverview.recentAudit.emptyDesc')}
                />
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {overview.recentAudit.map((log) => {
                    const categoryKey = AUDIT_CATEGORY_KEYS[log.category];
                    return (
                      <div key={log.id} className="py-2.5 flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-xs font-semibold text-[var(--text-ink)] truncate">
                              {log.action} · {log.target}
                            </p>
                            {log.actedByAdminName && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-[10px] font-medium">
                                {t('audit.actedBy')} {log.actedByAdminName}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                            {log.actorName} — {log.details}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-2)] font-mono text-[10px] uppercase text-[var(--text-ink-2)]">
                            {categoryKey ? t(categoryKey) : log.category}
                          </span>
                          <span className="font-mono text-[10px] text-[var(--text-ink-3)]">
                            {formatDateTime(log.timestamp, {
                              day: 'numeric',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};
