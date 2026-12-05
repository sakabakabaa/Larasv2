import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useI18n, type TranslationKey } from '../../i18n';
import {
  api,
  generateRequestId,
  unwrapResult,
  type AdminAiLecturerRow,
  type AdminAiUsageAnalytics,
  type AiQuotaWarningStatus,
  type AiUsageRange,
} from '../../data/api';
import {
  AI_QUOTA_BOUNDS,
  formatCompactTokens,
  validateLecturerOverrideInput,
  validateQuotaDefaultsInput,
} from '../../shared/aiUsageQuotas';
import { Select } from '../ui/controls';

interface AdminAiUsageSectionProps {
  geminiConfiguredFallback?: boolean;
}

const RANGE_OPTIONS: Array<{ id: AiUsageRange; labelKey: TranslationKey }> = [
  { id: 'today', labelKey: 'adminAiUsage.range.today' },
  { id: '7d', labelKey: 'adminAiUsage.range.7d' },
  { id: '30d', labelKey: 'adminAiUsage.range.30d' },
  { id: 'month', labelKey: 'adminAiUsage.range.month' },
];

const FEATURE_LABEL_KEYS: Readonly<Record<string, TranslationKey>> = {
  lecturerAssistant: 'adminAiUsage.feature.lecturerAssistant',
  gradingDraft: 'adminAiUsage.feature.gradingDraft',
  rpsAndActivity: 'adminAiUsage.feature.rpsAndActivity',
  practiceAndQuiz: 'adminAiUsage.feature.practiceAndQuiz',
  studentAssistant: 'adminAiUsage.feature.studentAssistant',
};

function statusTextClass(status: AiQuotaWarningStatus): string {
  if (status === 'exceeded') return 'text-[var(--semantic-danger)] font-medium';
  if (status === 'approaching') return 'text-[var(--semantic-warning)] font-medium';
  return 'text-[var(--text-ink-3)]';
}

function statusBarClass(status: AiQuotaWarningStatus): string {
  if (status === 'exceeded') return 'bg-[var(--semantic-danger)]';
  if (status === 'approaching') return 'bg-[var(--semantic-warning)]';
  return 'bg-[var(--brand-action)]';
}

type StatusFilter = 'all' | AiQuotaWarningStatus;
type LecturerSort = 'tokens' | 'generations' | 'name';

export const AdminAiUsageSection: React.FC<AdminAiUsageSectionProps> = ({
  geminiConfiguredFallback = true,
}) => {
  const { pushToast } = useLMS();
  const { t, formatDate, formatNumber } = useI18n();

  const [range, setRange] = useState<AiUsageRange>('month');
  const [data, setData] = useState<AdminAiUsageAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [chartMetric, setChartMetric] = useState<'tokens' | 'requests'>('tokens');
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);

  // Lecturer table filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortBy, setSortBy] = useState<LecturerSort>('tokens');

  // Default quota form
  const [defaultTokenLimit, setDefaultTokenLimit] = useState('250000');
  const [defaultGenLimit, setDefaultGenLimit] = useState('60');
  const [defaultWarnPct, setDefaultWarnPct] = useState('80');
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [defaultsError, setDefaultsError] = useState<string | null>(null);

  // Per-lecturer override modal
  const [overrideTarget, setOverrideTarget] = useState<AdminAiLecturerRow | null>(null);
  const [overrideTokens, setOverrideTokens] = useState('');
  const [overrideGens, setOverrideGens] = useState('');
  const [overrideNote, setOverrideNote] = useState('');
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [savingOverride, setSavingOverride] = useState(false);

  const loadAnalytics = useCallback(
    async (targetRange: AiUsageRange) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = unwrapResult(await api.ai.getAdminUsage(targetRange));
        setData(res);
        setDefaultTokenLimit(String(res.quotaDefaults.monthlyTokenLimit));
        setDefaultGenLimit(String(res.quotaDefaults.monthlyGenerationLimit));
        setDefaultWarnPct(String(res.quotaDefaults.warningThresholdPct));
        setHoveredDayIdx(null);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : t('adminAiUsage.loadError'));
      } finally {
        setLoading(false);
      }
    },
    [t]
  );

  useEffect(() => {
    void loadAnalytics(range);
  }, [range, loadAnalytics]);

  // Close override modal on Escape
  useEffect(() => {
    if (!overrideTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingOverride) setOverrideTarget(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overrideTarget, savingOverride]);

  const formatShortDay = useCallback(
    (isoDay: string) => {
      const d = new Date(`${isoDay}T00:00:00Z`);
      if (Number.isNaN(d.getTime())) return isoDay;
      return formatDate(d, { day: 'numeric', month: 'short', timeZone: 'UTC' });
    },
    [formatDate]
  );

  const monthLabel = useMemo(() => {
    if (!data?.monthKey) return '';
    const d = new Date(`${data.monthKey}-01T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return data.monthKey;
    return formatDate(d, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  }, [data?.monthKey, formatDate]);

  const defaultsDirty = useMemo(() => {
    if (!data) return false;
    return (
      defaultTokenLimit !== String(data.quotaDefaults.monthlyTokenLimit) ||
      defaultGenLimit !== String(data.quotaDefaults.monthlyGenerationLimit) ||
      defaultWarnPct !== String(data.quotaDefaults.warningThresholdPct)
    );
  }, [data, defaultTokenLimit, defaultGenLimit, defaultWarnPct]);

  const handleSaveDefaults = async (e: React.FormEvent) => {
    e.preventDefault();
    setDefaultsError(null);
    const check = validateQuotaDefaultsInput({
      monthlyTokenLimit: Number(defaultTokenLimit),
      monthlyGenerationLimit: Number(defaultGenLimit),
      warningThresholdPct: Number(defaultWarnPct),
    });
    if (!check.ok) {
      setDefaultsError(check.error);
      return;
    }
    setSavingDefaults(true);
    try {
      unwrapResult(await api.ai.updateQuotaDefaults(check.value, generateRequestId()));
      pushToast(t('adminAiUsage.defaults.savedToast'), 'success');
      await loadAnalytics(range);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('adminAiUsage.defaults.saveFailed');
      setDefaultsError(msg);
      pushToast(msg, 'error');
    } finally {
      setSavingDefaults(false);
    }
  };

  const openOverrideModal = (row: AdminAiLecturerRow) => {
    setOverrideTarget(row);
    setOverrideTokens(row.overrideTokenLimit !== null ? String(row.overrideTokenLimit) : '');
    setOverrideGens(
      row.overrideGenerationLimit !== null ? String(row.overrideGenerationLimit) : ''
    );
    setOverrideNote(row.overrideNote ?? '');
    setOverrideError(null);
  };

  const handleSaveOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideTarget) return;
    setOverrideError(null);
    const check = validateLecturerOverrideInput({
      monthlyTokenLimit: overrideTokens.trim() === '' ? null : Number(overrideTokens),
      monthlyGenerationLimit: overrideGens.trim() === '' ? null : Number(overrideGens),
      note: overrideNote,
    });
    if (!check.ok) {
      setOverrideError(check.error);
      return;
    }
    setSavingOverride(true);
    try {
      unwrapResult(
        await api.ai.setLecturerQuotaOverride(
          overrideTarget.lecturerId,
          check.value,
          generateRequestId()
        )
      );
      pushToast(
        t('adminAiUsage.override.savedToast', { name: overrideTarget.name }),
        'success'
      );
      setOverrideTarget(null);
      await loadAnalytics(range);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('adminAiUsage.override.saveFailed');
      setOverrideError(msg);
    } finally {
      setSavingOverride(false);
    }
  };

  const handleResetOverride = async () => {
    if (!overrideTarget) return;
    setSavingOverride(true);
    setOverrideError(null);
    try {
      unwrapResult(
        await api.ai.resetLecturerQuotaOverride(
          overrideTarget.lecturerId,
          generateRequestId()
        )
      );
      pushToast(
        t('adminAiUsage.override.resetToast', { name: overrideTarget.name }),
        'success'
      );
      setOverrideTarget(null);
      await loadAnalytics(range);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('adminAiUsage.override.saveFailed');
      setOverrideError(msg);
    } finally {
      setSavingOverride(false);
    }
  };

  const filteredLecturers = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    const list = data.lecturers.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false;
      if (q) {
        return (
          row.name.toLowerCase().includes(q) ||
          row.email.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'generations') {
        return b.monthlyGenerations - a.monthlyGenerations || b.monthlyTokens - a.monthlyTokens;
      }
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name);
      }
      return b.monthlyTokens - a.monthlyTokens || b.rangeTokens - a.rangeTokens;
    });
  }, [data, searchQuery, statusFilter, sortBy]);

  // SVG Chart computations
  const series = data?.dailySeries ?? [];
  const maxChartVal = useMemo(() => {
    let max = 0;
    for (const pt of series) {
      const v = chartMetric === 'tokens' ? pt.tokens : pt.requests;
      if (v > max) max = v;
    }
    return max;
  }, [series, chartMetric]);

  const activePoint =
    hoveredDayIdx !== null && series[hoveredDayIdx]
      ? series[hoveredDayIdx]
      : series.length > 0
        ? series[series.length - 1]
        : null;

  const geminiActive = data?.geminiConfigured ?? geminiConfiguredFallback;

  const statusLabel = (s: AiQuotaWarningStatus) => {
    if (s === 'exceeded') return t('adminAiUsage.lecturers.statusExceeded');
    if (s === 'approaching') return t('adminAiUsage.lecturers.statusApproaching');
    return t('adminAiUsage.lecturers.statusNormal');
  };

  const featureLabel = (key: string) => {
    const lk = FEATURE_LABEL_KEYS[key];
    return lk ? t(lk) : key;
  };

  return (
    <div className="space-y-5">
      {/* Header + Segmented Range Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--text-ink)]">
            {t('adminAiUsage.heading')}
          </h2>
          <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
            {t('adminAiUsage.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div
            className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
            role="group"
            aria-label={t('adminAiUsage.heading')}
          >
            {RANGE_OPTIONS.map((opt) => {
              const active = range === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRange(opt.id)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                      : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {t(opt.labelKey)}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void loadAnalytics(range)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{t('adminAiUsage.refresh')}</span>
          </button>
        </div>
      </div>

      {errorMsg && !data && (
        <div className="p-4 rounded-xl bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 flex items-center justify-between gap-3 text-xs text-[var(--semantic-danger)]">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadAnalytics(range)}
            className="underline font-medium whitespace-nowrap shrink-0"
          >
            {t('aiStudio.usage.retry')}
          </button>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-ink-3)]">{t('adminAiUsage.kpi.tokens')}</p>
          {loading && !data ? (
            <div className="h-7 w-24 mt-1.5 rounded bg-[var(--bg-surface-2)]" />
          ) : (
            <p
              className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1"
              title={formatNumber(data?.totals.tokens ?? 0)}
            >
              {formatCompactTokens(data?.totals.tokens ?? 0)}
            </p>
          )}
          <p className="text-[11px] text-[var(--text-ink-3)] mt-1 font-mono tabular-nums">
            {data?.totals.tokenDeltaPct !== null && data?.totals.tokenDeltaPct !== undefined
              ? t('adminAiUsage.kpi.vsPrev', {
                  delta: `${data.totals.tokenDeltaPct >= 0 ? '+' : ''}${data.totals.tokenDeltaPct}%`,
                })
              : formatNumber(data?.totals.tokens ?? 0)}
          </p>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-ink-3)]">{t('adminAiUsage.kpi.requests')}</p>
          {loading && !data ? (
            <div className="h-7 w-20 mt-1.5 rounded bg-[var(--bg-surface-2)]" />
          ) : (
            <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
              {formatNumber(data?.totals.requests ?? 0)}
            </p>
          )}
          <p className="text-[11px] text-[var(--text-ink-3)] mt-1 font-mono tabular-nums">
            {t('adminAiUsage.kpi.generationsSub', {
              count: formatNumber(data?.totals.generations ?? 0),
            })}
          </p>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-ink-3)]">{t('adminAiUsage.kpi.lecturers')}</p>
          {loading && !data ? (
            <div className="h-7 w-16 mt-1.5 rounded bg-[var(--bg-surface-2)]" />
          ) : (
            <p className="text-2xl font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
              {formatNumber(data?.totals.activeLecturers ?? 0)}
              <span className="text-sm font-normal text-[var(--text-ink-3)]">
                {' '}
                / {formatNumber(data?.lecturers.length ?? 0)}
              </span>
            </p>
          )}
          <p
            className={`text-[11px] mt-1 ${
              (data?.totals.overLimitLecturers ?? 0) > 0
                ? 'text-[var(--semantic-danger)]'
                : (data?.totals.nearLimitLecturers ?? 0) > 0
                  ? 'text-[var(--semantic-warning)]'
                  : 'text-[var(--text-ink-3)]'
            }`}
          >
            {(data?.totals.nearLimitLecturers ?? 0) > 0 ||
            (data?.totals.overLimitLecturers ?? 0) > 0
              ? t('adminAiUsage.kpi.quotaAlerts', {
                  near: formatNumber(data?.totals.nearLimitLecturers ?? 0),
                  over: formatNumber(data?.totals.overLimitLecturers ?? 0),
                })
              : t('adminAiUsage.kpi.allNominal')}
          </p>
        </div>

        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4">
          <p className="text-xs text-[var(--text-ink-3)]">{t('adminAiUsage.kpi.providers')}</p>
          <p className="text-sm font-semibold text-[var(--text-ink)] mt-1.5 flex items-center gap-1.5">
            <CheckCircle2
              className={`w-4 h-4 shrink-0 ${
                geminiActive
                  ? 'text-[var(--semantic-success)]'
                  : 'text-[var(--semantic-warning)]'
              }`}
              aria-hidden="true"
            />
            <span className="truncate">
              {geminiActive
                ? t('aiSettings.builtin.active')
                : t('aiSettings.builtin.notConfigured')}
            </span>
          </p>
          <p className="text-[11px] text-[var(--text-ink-3)] mt-1.5 font-mono tabular-nums">
            {t('adminAiUsage.kpi.providersCount', {
              count: formatNumber(data?.activeProviderCount ?? (geminiActive ? 1 : 0)),
            })}
          </p>
        </div>
      </div>

      {/* Two-Column Analytics Split: Daily Trend Chart + Feature Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Daily Trend Chart */}
        <section className="lg:col-span-7 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                {t('adminAiUsage.chart.title')}
              </h3>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5 font-mono tabular-nums">
                {data
                  ? t('adminAiUsage.chart.subtitle', {
                      start: formatShortDay(data.startDay),
                      end: formatShortDay(data.endDay),
                    })
                  : '—'}
              </p>
            </div>

            <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] shrink-0">
              <button
                type="button"
                onClick={() => setChartMetric('tokens')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  chartMetric === 'tokens'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                }`}
              >
                {t('adminAiUsage.chart.metricTokens')}
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('requests')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  chartMetric === 'requests'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                    : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                }`}
              >
                {t('adminAiUsage.chart.metricRequests')}
              </button>
            </div>
          </div>

          {maxChartVal === 0 ? (
            <div className="flex-1 min-h-[168px] flex items-center justify-center text-xs text-[var(--text-ink-3)]">
              {t('adminAiUsage.chart.empty')}
            </div>
          ) : (
            <div className="space-y-2">
              <div className="w-full overflow-hidden">
                <svg
                  viewBox="0 0 560 176"
                  className="w-full h-[176px] block select-none"
                  role="img"
                  aria-label={t('adminAiUsage.chart.title')}
                >
                  {/* Horizontal gridlines + Y-axis labels */}
                  {[0, 0.5, 1].map((frac) => {
                    const y = 144 - frac * 124;
                    const tickVal = Math.round(maxChartVal * frac);
                    return (
                      <g key={frac}>
                        <line
                          x1={46}
                          y1={y}
                          x2={552}
                          y2={y}
                          stroke="var(--border-subtle)"
                          strokeWidth="1"
                          strokeDasharray={frac === 0 ? undefined : '3 3'}
                        />
                        <text
                          x={40}
                          y={y + 3}
                          textAnchor="end"
                          fill="var(--text-ink-3)"
                          fontSize="10"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {chartMetric === 'tokens'
                            ? formatCompactTokens(tickVal)
                            : formatNumber(tickVal)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Bars */}
                  {series.map((pt, idx) => {
                    const plotWidth = 502;
                    const slotW = plotWidth / Math.max(1, series.length);
                    const barW = Math.max(4, Math.min(28, slotW * 0.64));
                    const cx = 48 + slotW * idx + slotW / 2;
                    const val = chartMetric === 'tokens' ? pt.tokens : pt.requests;
                    const barH = val > 0 ? Math.max(3, (val / maxChartVal) * 124) : 0;
                    const y = 144 - barH;
                    const isActive =
                      hoveredDayIdx === idx ||
                      (hoveredDayIdx === null && idx === series.length - 1);

                    const tickStride =
                      series.length <= 8 ? 1 : series.length <= 16 ? 3 : 5;
                    const showTick =
                      idx === 0 || idx === series.length - 1 || idx % tickStride === 0;

                    return (
                      <g
                        key={pt.day}
                        tabIndex={0}
                        onMouseEnter={() => setHoveredDayIdx(idx)}
                        onFocus={() => setHoveredDayIdx(idx)}
                        onMouseLeave={() => setHoveredDayIdx(null)}
                        className="cursor-pointer focus:outline-none"
                      >
                        <rect
                          x={48 + slotW * idx}
                          y={16}
                          width={slotW}
                          height={130}
                          fill="transparent"
                        />
                        {barH > 0 && (
                          <rect
                            x={cx - barW / 2}
                            y={y}
                            width={barW}
                            height={barH}
                            rx={Math.min(3, barW / 2)}
                            fill="var(--brand-action)"
                            opacity={isActive ? 1 : 0.45}
                          />
                        )}
                        {showTick && (
                          <text
                            x={cx}
                            y={164}
                            textAnchor="middle"
                            fill="var(--text-ink-3)"
                            fontSize="10"
                            fontFamily="JetBrains Mono, monospace"
                          >
                            {pt.day.slice(5)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Quiet live hover readout line */}
              {activePoint && (
                <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--text-ink)]">
                    {formatShortDay(activePoint.day)}
                  </span>
                  <div className="flex items-center gap-2 font-mono tabular-nums text-[var(--text-ink-2)]">
                    <span>
                      {t('adminAiUsage.chart.tooltipTokens', {
                        tokens: formatNumber(activePoint.tokens),
                      })}
                    </span>
                    <span aria-hidden="true" className="text-[var(--text-ink-3)]">
                      ·
                    </span>
                    <span className="text-[var(--text-ink-3)]">
                      {t('adminAiUsage.chart.tooltipRequests', {
                        requests: formatNumber(activePoint.requests),
                        generations: formatNumber(activePoint.generations),
                      })}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Feature Breakdown */}
        <section className="lg:col-span-5 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-ink)]">
              {t('adminAiUsage.features.title')}
            </h3>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
              {t('adminAiUsage.features.subtitle')}
            </p>
          </div>

          {!data || data.byFeature.length === 0 ? (
            <div className="flex-1 min-h-[168px] flex items-center justify-center text-xs text-[var(--text-ink-3)]">
              {t('adminAiUsage.features.empty')}
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-center space-y-3.5">
              {data.byFeature.map((item) => {
                const scale = Math.min(1, Math.max(0.02, item.sharePct / 100));
                return (
                  <div key={item.feature} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--text-ink)] truncate">
                        {featureLabel(item.feature)}
                      </span>
                      <span className="font-mono tabular-nums text-[var(--text-ink-2)] whitespace-nowrap shrink-0">
                        {formatCompactTokens(item.tokens)}
                        <span className="text-[var(--text-ink-3)]">
                          {' '}
                          · {item.sharePct}% ·{' '}
                          {t('adminAiUsage.features.requestsShort', {
                            count: formatNumber(item.requests),
                          })}
                        </span>
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                      <div
                        className="h-full w-full origin-left rounded-full bg-[var(--brand-action)] transition-transform duration-200"
                        style={{ transform: `scaleX(${scale})` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Institutional Default Monthly Limits */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-ink)]">
            {t('adminAiUsage.defaults.title')}
          </h3>
          <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
            {t('adminAiUsage.defaults.subtitle')}
          </p>
        </div>

        <form
          onSubmit={handleSaveDefaults}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end"
        >
          <div>
            <label
              htmlFor="quota-default-tokens"
              className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
            >
              {t('adminAiUsage.defaults.tokenLimitLabel')}
            </label>
            <input
              id="quota-default-tokens"
              type="number"
              min={AI_QUOTA_BOUNDS.minTokens}
              max={AI_QUOTA_BOUNDS.maxTokens}
              step={1000}
              required
              value={defaultTokenLimit}
              onChange={(e) => setDefaultTokenLimit(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono tabular-nums text-xs text-[var(--text-ink)]"
            />
          </div>

          <div>
            <label
              htmlFor="quota-default-gens"
              className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
            >
              {t('adminAiUsage.defaults.genLimitLabel')}
            </label>
            <input
              id="quota-default-gens"
              type="number"
              min={AI_QUOTA_BOUNDS.minGenerations}
              max={AI_QUOTA_BOUNDS.maxGenerations}
              step={1}
              required
              value={defaultGenLimit}
              onChange={(e) => setDefaultGenLimit(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono tabular-nums text-xs text-[var(--text-ink)]"
            />
          </div>

          <div>
            <label
              htmlFor="quota-default-warn"
              className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
            >
              {t('adminAiUsage.defaults.warningPctLabel')}
            </label>
            <input
              id="quota-default-warn"
              type="number"
              min={AI_QUOTA_BOUNDS.minWarningPct}
              max={AI_QUOTA_BOUNDS.maxWarningPct}
              step={1}
              required
              value={defaultWarnPct}
              onChange={(e) => setDefaultWarnPct(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono tabular-nums text-xs text-[var(--text-ink)]"
            />
          </div>

          <div>
            <button
              type="submit"
              disabled={savingDefaults || !defaultsDirty}
              className="w-full px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
            >
              {savingDefaults
                ? t('adminAiUsage.defaults.saving')
                : t('adminAiUsage.defaults.saveBtn')}
            </button>
          </div>
        </form>

        {defaultsError && (
          <p className="text-xs text-[var(--semantic-danger)] flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{defaultsError}</span>
          </p>
        )}
      </section>

      {/* Per-Lecturer Monthly Usage & Allowances Table */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-[var(--border-subtle)] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                {t('adminAiUsage.lecturers.title')}
              </h3>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                {data
                  ? t('adminAiUsage.lecturers.subtitle', {
                      month: monthLabel,
                      resetsAt: formatShortDay(data.resetsAt),
                    })
                  : '—'}
              </p>
            </div>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-sm">
              <Search
                className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('adminAiUsage.lecturers.searchPlaceholder')}
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)]"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                {(
                  [
                    { id: 'all', labelKey: 'adminAiUsage.lecturers.filterAll' },
                    { id: 'normal', labelKey: 'adminAiUsage.lecturers.filterNormal' },
                    { id: 'approaching', labelKey: 'adminAiUsage.lecturers.filterApproaching' },
                    { id: 'exceeded', labelKey: 'adminAiUsage.lecturers.filterExceeded' },
                  ] as Array<{ id: StatusFilter; labelKey: TranslationKey }>
                ).map((item) => {
                  const active = statusFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setStatusFilter(item.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] shadow-xs'
                          : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                      }`}
                    >
                      {t(item.labelKey)}
                    </button>
                  );
                })}
              </div>

              <Select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as LecturerSort)}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
              >
                <option value="tokens">{t('adminAiUsage.lecturers.sortTokens')}</option>
                <option value="generations">{t('adminAiUsage.lecturers.sortGenerations')}</option>
                <option value="name">{t('adminAiUsage.lecturers.sortName')}</option>
              </Select>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          {loading && !data ? (
            <div className="p-5 space-y-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-10 w-full rounded bg-[var(--bg-surface-2)]" />
              ))}
            </div>
          ) : !data || data.lecturers.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-ink-3)]">
              {t('adminAiUsage.lecturers.emptyNone')}
            </div>
          ) : filteredLecturers.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-xs text-[var(--text-ink-3)]">
                {t('adminAiUsage.lecturers.emptyFilter')}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                }}
                className="text-xs font-medium text-[var(--brand-text)] hover:underline"
              >
                {t('adminAiUsage.lecturers.clearFilters')}
              </button>
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-ink-3)] bg-[var(--bg-surface-2)]/40">
                  <th className="py-2.5 pl-5 pr-3">{t('adminAiUsage.lecturers.colLecturer')}</th>
                  <th className="py-2.5 px-3">{t('adminAiUsage.lecturers.colMonthlyTokens')}</th>
                  <th className="py-2.5 px-3">{t('adminAiUsage.lecturers.colMonthlyGens')}</th>
                  <th className="py-2.5 px-3 text-right">
                    {t('adminAiUsage.lecturers.colRangeUsage')}
                  </th>
                  <th className="py-2.5 px-3">{t('adminAiUsage.lecturers.colTopFeature')}</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">
                    {t('adminAiUsage.lecturers.colActions')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
                {filteredLecturers.map((row) => {
                  const tokenScale = Math.min(
                    1,
                    Math.max(0, row.monthlyTokens / Math.max(1, row.tokenLimit))
                  );
                  const genScale = Math.min(
                    1,
                    Math.max(0, row.monthlyGenerations / Math.max(1, row.generationLimit))
                  );
                  const tokenStatus: AiQuotaWarningStatus =
                    row.monthlyTokens >= row.tokenLimit
                      ? 'exceeded'
                      : row.tokenPct >= data.quotaDefaults.warningThresholdPct
                        ? 'approaching'
                        : 'normal';
                  const genStatus: AiQuotaWarningStatus =
                    row.monthlyGenerations >= row.generationLimit
                      ? 'exceeded'
                      : row.generationPct >= data.quotaDefaults.warningThresholdPct
                        ? 'approaching'
                        : 'normal';

                  return (
                    <tr
                      key={row.lecturerId}
                      className="hover:bg-[var(--bg-surface-2)]/40 transition-colors"
                    >
                      <td className="py-3 pl-5 pr-3 min-w-[180px]">
                        <div className="font-medium text-[var(--text-ink)] flex items-baseline gap-1.5">
                          <span className="truncate">{row.name}</span>
                          {row.hasCustomOverride && (
                            <span className="text-[11px] font-normal text-[var(--brand-text)] whitespace-nowrap shrink-0">
                              · {t('adminAiUsage.lecturers.customTag')}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                          {row.email}
                        </p>
                      </td>

                      <td className="py-3 px-3 min-w-[165px]">
                        <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums text-[11px]">
                          <span className="text-[var(--text-ink)]">
                            {formatCompactTokens(row.monthlyTokens)} /{' '}
                            {formatCompactTokens(row.tokenLimit)}
                          </span>
                          <span className={statusTextClass(tokenStatus)}>
                            {row.tokenPct}%
                          </span>
                        </div>
                        <div className="mt-1 h-1 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                          <div
                            className={`h-full w-full origin-left rounded-full ${statusBarClass(
                              tokenStatus
                            )}`}
                            style={{ transform: `scaleX(${tokenScale})` }}
                          />
                        </div>
                        <p className={`mt-1 text-[10px] ${statusTextClass(row.status)}`}>
                          {statusLabel(row.status)}
                        </p>
                      </td>

                      <td className="py-3 px-3 min-w-[130px]">
                        <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums text-[11px]">
                          <span className="text-[var(--text-ink)]">
                            {formatNumber(row.monthlyGenerations)} /{' '}
                            {formatNumber(row.generationLimit)}
                          </span>
                          <span className={statusTextClass(genStatus)}>{row.generationPct}%</span>
                        </div>
                        <div className="mt-1 h-1 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                          <div
                            className={`h-full w-full origin-left rounded-full ${statusBarClass(
                              genStatus
                            )}`}
                            style={{ transform: `scaleX(${genScale})` }}
                          />
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <p className="text-[var(--text-ink)]">
                          {formatCompactTokens(row.rangeTokens)}
                        </p>
                        <p className="text-[11px] text-[var(--text-ink-3)]">
                          {t('adminAiUsage.features.requestsShort', {
                            count: formatNumber(row.rangeRequests),
                          })}
                        </p>
                      </td>

                      <td className="py-3 px-3 text-[var(--text-ink-2)] whitespace-nowrap">
                        {row.topFeature ? featureLabel(row.topFeature) : '—'}
                      </td>

                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openOverrideModal(row)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap"
                        >
                          <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                          <span>
                            {row.hasCustomOverride
                              ? t('adminAiUsage.lecturers.editLimitBtn')
                              : t('adminAiUsage.lecturers.setLimitBtn')}
                          </span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Per-Lecturer Custom Allowance Modal */}
      {overrideTarget && data && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[var(--scrim)] backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="override-quota-title"
          onClick={() => {
            if (!savingOverride) setOverrideTarget(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
              <div>
                <h3
                  id="override-quota-title"
                  className="text-sm font-semibold text-[var(--text-ink)]"
                >
                  {t('adminAiUsage.override.title')}
                </h3>
                <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                  {t('adminAiUsage.override.subtitle', {
                    name: overrideTarget.name,
                    email: overrideTarget.email,
                  })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOverrideTarget(null)}
                disabled={savingOverride}
                aria-label={t('adminAiUsage.override.cancelBtn')}
                className="p-1 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveOverride} className="p-5 space-y-4">
              <div>
                <label
                  htmlFor="override-tokens-input"
                  className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
                >
                  {t('adminAiUsage.override.tokenLabel')}
                </label>
                <input
                  id="override-tokens-input"
                  type="number"
                  min={AI_QUOTA_BOUNDS.minTokens}
                  max={AI_QUOTA_BOUNDS.maxTokens}
                  step={1000}
                  value={overrideTokens}
                  onChange={(e) => setOverrideTokens(e.target.value)}
                  placeholder={t('adminAiUsage.override.tokenPlaceholder', {
                    limit: formatNumber(data.quotaDefaults.monthlyTokenLimit),
                  })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono tabular-nums text-xs text-[var(--text-ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="override-gens-input"
                  className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
                >
                  {t('adminAiUsage.override.genLabel')}
                </label>
                <input
                  id="override-gens-input"
                  type="number"
                  min={AI_QUOTA_BOUNDS.minGenerations}
                  max={AI_QUOTA_BOUNDS.maxGenerations}
                  step={1}
                  value={overrideGens}
                  onChange={(e) => setOverrideGens(e.target.value)}
                  placeholder={t('adminAiUsage.override.genPlaceholder', {
                    limit: formatNumber(data.quotaDefaults.monthlyGenerationLimit),
                  })}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-mono tabular-nums text-xs text-[var(--text-ink)]"
                />
              </div>

              <div>
                <label
                  htmlFor="override-note-input"
                  className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
                >
                  {t('adminAiUsage.override.noteLabel')}
                </label>
                <input
                  id="override-note-input"
                  type="text"
                  maxLength={240}
                  value={overrideNote}
                  onChange={(e) => setOverrideNote(e.target.value)}
                  placeholder={t('adminAiUsage.override.notePlaceholder')}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-xs text-[var(--text-ink)]"
                />
              </div>

              {overrideError && (
                <div className="p-2.5 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 text-xs text-[var(--semantic-danger)] flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{overrideError}</span>
                </div>
              )}

              <div className="pt-2 flex items-center justify-between gap-2">
                <div>
                  {overrideTarget.hasCustomOverride && (
                    <button
                      type="button"
                      onClick={() => void handleResetOverride()}
                      disabled={savingOverride}
                      className="text-xs font-medium text-[var(--semantic-danger)] hover:underline disabled:opacity-50"
                    >
                      {t('adminAiUsage.override.resetBtn')}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setOverrideTarget(null)}
                    disabled={savingOverride}
                    className="px-3.5 py-2 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
                  >
                    {t('adminAiUsage.override.cancelBtn')}
                  </button>
                  <button
                    type="submit"
                    disabled={savingOverride}
                    className="px-4 py-2 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
                  >
                    {t('adminAiUsage.override.saveBtn')}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
