import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, RotateCw } from 'lucide-react';
import { useI18n, type TranslationKey } from '../../i18n';
import type { LecturerMonthlyUsageSummary } from '../../data/api';
import {
  formatCompactTokens,
  type AiQuotaWarningStatus,
} from '../../shared/aiUsageQuotas';

interface StudioUsageMetricsCardProps {
  usage: LecturerMonthlyUsageSummary | null;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}

const FEATURE_LABEL_KEYS: Readonly<Record<string, TranslationKey>> = {
  lecturerAssistant: 'adminAiUsage.feature.lecturerAssistant',
  gradingDraft: 'adminAiUsage.feature.gradingDraft',
  rpsAndActivity: 'adminAiUsage.feature.rpsAndActivity',
  practiceAndQuiz: 'adminAiUsage.feature.practiceAndQuiz',
  studentAssistant: 'adminAiUsage.feature.studentAssistant',
};

function barFillClass(status: AiQuotaWarningStatus): string {
  if (status === 'exceeded') return 'bg-[var(--semantic-danger)]';
  if (status === 'approaching') return 'bg-[var(--semantic-warning)]';
  return 'bg-[var(--brand-action)]';
}

function ratioTextClass(status: AiQuotaWarningStatus): string {
  if (status === 'exceeded') return 'text-[var(--semantic-danger)] font-semibold';
  if (status === 'approaching') return 'text-[var(--semantic-warning)] font-semibold';
  return 'text-[var(--text-ink-2)]';
}

export const StudioUsageMetricsCard: React.FC<StudioUsageMetricsCardProps> = ({
  usage,
  loading,
  error,
  onRetry,
}) => {
  const { t, formatDate, formatNumber } = useI18n();
  const [expanded, setExpanded] = useState(false);

  const monthLabel = useMemo(() => {
    if (!usage?.monthKey) return '';
    const date = new Date(`${usage.monthKey}-01T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return usage.monthKey;
    return formatDate(date, { month: 'short', year: 'numeric', timeZone: 'UTC' });
  }, [usage?.monthKey, formatDate]);

  const resetLabel = useMemo(() => {
    if (!usage?.resetsAt) return '';
    const date = new Date(`${usage.resetsAt}T00:00:00Z`);
    if (Number.isNaN(date.getTime())) return usage.resetsAt;
    return formatDate(date, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  }, [usage?.resetsAt, formatDate]);

  if (loading && !usage) {
    return (
      <div
        className="px-3.5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0"
        aria-busy="true"
      >
        {/* Same line heights as the loaded card, so the panel above it does not move */}
        <div className="flex items-center justify-between text-[11px]">
          <span className="w-24 rounded bg-[var(--bg-surface-2)]">&nbsp;</span>
          <span className="w-12 rounded bg-[var(--bg-surface-2)]">&nbsp;</span>
        </div>
        <div className="mt-2.5 space-y-2">
          {[0, 1].map((row) => (
            <div key={row} className="space-y-1">
              <div className="flex items-baseline text-[11px]">
                <span className="w-full rounded bg-[var(--bg-surface-2)]">&nbsp;</span>
                <span className="font-mono">&nbsp;</span>
              </div>
              <div className="h-1 w-full rounded-full bg-[var(--bg-surface-2)]" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error && !usage) {
    return (
      <div className="px-3.5 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0 flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--text-ink-3)] truncate">
          {t('aiStudio.usage.loadError')}
        </span>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--brand-text)] hover:underline whitespace-nowrap shrink-0"
        >
          <RotateCw className="w-3 h-3" aria-hidden="true" />
          <span>{t('aiStudio.usage.retry')}</span>
        </button>
      </div>
    );
  }

  if (!usage) return null;

  const tokenScale = Math.min(1, Math.max(0, usage.tokensUsed / Math.max(1, usage.tokenLimit)));
  const genScale = Math.min(
    1,
    Math.max(0, usage.generationsUsed / Math.max(1, usage.generationLimit))
  );

  return (
    <section
      aria-label={t('aiStudio.usage.title')}
      className="px-3.5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0"
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        aria-label={t('aiStudio.usage.expandAria')}
        className="w-full flex items-center justify-between gap-2 text-left group focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] rounded"
      >
        <span className="text-[11px] font-semibold text-[var(--text-ink)] truncate">
          {t('aiStudio.usage.title')}
        </span>
        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-ink-3)] whitespace-nowrap shrink-0">
          <span>{monthLabel}</span>
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-[var(--text-ink-3)] group-hover:text-[var(--text-ink)]" aria-hidden="true" />
          ) : (
            <ChevronUp className="w-3.5 h-3.5 text-[var(--text-ink-3)] group-hover:text-[var(--text-ink)]" aria-hidden="true" />
          )}
        </span>
      </button>

      <div className="mt-2.5 space-y-2">
        {/* Monthly AI Tokens Progress */}
        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="text-[var(--text-ink-3)] truncate">
              {t('aiStudio.usage.tokensLabel')}
            </span>
            <span
              className={`font-mono tabular-nums whitespace-nowrap shrink-0 ${ratioTextClass(
                usage.tokenStatus
              )}`}
            >
              {formatCompactTokens(usage.tokensUsed)} / {formatCompactTokens(usage.tokenLimit)}
            </span>
          </div>
          <div
            className="h-1 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden"
            role="progressbar"
            aria-label={t('aiStudio.usage.tokensLabel')}
            aria-valuenow={usage.tokensUsed}
            aria-valuemin={0}
            aria-valuemax={usage.tokenLimit}
          >
            <div
              className={`h-full w-full origin-left rounded-full transition-transform duration-200 ${barFillClass(
                usage.tokenStatus
              )}`}
              style={{ transform: `scaleX(${tokenScale})` }}
            />
          </div>
        </div>

        {/* Monthly Activity Generations Progress */}
        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-2 text-[11px]">
            <span className="text-[var(--text-ink-3)] truncate">
              {t('aiStudio.usage.generationsLabel')}
            </span>
            <span
              className={`font-mono tabular-nums whitespace-nowrap shrink-0 ${ratioTextClass(
                usage.generationStatus
              )}`}
            >
              {formatNumber(usage.generationsUsed)} / {formatNumber(usage.generationLimit)}
            </span>
          </div>
          <div
            className="h-1 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden"
            role="progressbar"
            aria-label={t('aiStudio.usage.generationsLabel')}
            aria-valuenow={usage.generationsUsed}
            aria-valuemin={0}
            aria-valuemax={usage.generationLimit}
          >
            <div
              className={`h-full w-full origin-left rounded-full transition-transform duration-200 ${barFillClass(
                usage.generationStatus
              )}`}
              style={{ transform: `scaleX(${genScale})` }}
            />
          </div>
        </div>
      </div>

      {/* Explicit non-blocking soft warning cue (never color-only) */}
      {usage.status !== 'normal' && (
        <p
          className={`mt-2 flex items-start gap-1.5 text-[11px] leading-snug ${
            usage.status === 'exceeded'
              ? 'text-[var(--semantic-danger)]'
              : 'text-[var(--semantic-warning)]'
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>
            {usage.status === 'exceeded'
              ? t('aiStudio.usage.statusExceeded')
              : t('aiStudio.usage.statusApproaching')}
          </span>
        </p>
      )}

      {/* Expandable breakdown details */}
      {expanded && (
        <div className="mt-2.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[var(--text-ink-3)]">
            <span className="font-mono tabular-nums">
              {t('aiStudio.usage.requestsThisMonth', {
                count: formatNumber(usage.requestsThisMonth),
              })}
            </span>
            <span aria-hidden="true">·</span>
            <span>{t('aiStudio.usage.resetsOn', { date: resetLabel })}</span>
          </div>

          {usage.hasCustomOverride && (
            <p className="text-[11px] text-[var(--brand-text)]">
              {t('aiStudio.usage.customLimitNote')}
              {usage.overrideNote ? ` · ${usage.overrideNote}` : ''}
            </p>
          )}

          {usage.byFeature.length > 0 ? (
            <div className="space-y-1">
              <p className="text-[11px] font-medium text-[var(--text-ink-2)]">
                {t('aiStudio.usage.byFeatureHeading')}
              </p>
              {usage.byFeature.slice(0, 4).map((item) => {
                const labelKey = FEATURE_LABEL_KEYS[item.feature];
                return (
                  <div
                    key={item.feature}
                    className="flex items-baseline justify-between gap-2 text-[11px]"
                  >
                    <span className="text-[var(--text-ink-3)] truncate">
                      {labelKey ? t(labelKey) : item.feature}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--text-ink-2)] whitespace-nowrap shrink-0">
                      {formatCompactTokens(item.tokens)}
                      {item.sharePct > 0 ? ` · ${item.sharePct}%` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-[11px] text-[var(--text-ink-3)]">
              {t('aiStudio.usage.noActivityYet')}
            </p>
          )}
        </div>
      )}
    </section>
  );
};
