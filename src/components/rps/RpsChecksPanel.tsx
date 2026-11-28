import React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { RpsIssue, RpsIssueSeverity, PlanCoverage } from '../../shared/rpsPlan';

interface RpsChecksPanelProps {
  issues: RpsIssue[];
  coverage: PlanCoverage;
  onGo: (issue: RpsIssue) => void;
}

const SEVERITY_STYLE: Record<RpsIssueSeverity, { icon: React.ReactNode; text: string }> = {
  error: { icon: <XCircle className="w-4 h-4" aria-hidden="true" />, text: 'text-[var(--semantic-danger)]' },
  warning: { icon: <AlertTriangle className="w-4 h-4" aria-hidden="true" />, text: 'text-[var(--semantic-warning)]' },
  info: { icon: <Info className="w-4 h-4" aria-hidden="true" />, text: 'text-[var(--text-ink-3)]' },
};

export const RpsChecksPanel: React.FC<RpsChecksPanelProps> = ({ issues, coverage, onGo }) => {
  const { t } = useI18n();
  const { summary } = coverage;
  const stats: { label: string; value: string }[] = [
    { label: t('rps.checks.statWeeks'), value: `${summary.weeksLinked}/${summary.weeksTotal}` },
    { label: t('rps.checks.statCpmk'), value: `${summary.cpmkAssessed}/${summary.cpmkTotal}` },
    { label: t('rps.checks.statSub'), value: `${summary.subAssessed}/${summary.subTotal}` },
  ];

  return (
    <div data-rps-checks="" className="p-4 space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-xl bg-[var(--bg-surface-2)] px-3 py-2">
            <p className="text-sm font-semibold font-mono-tabular text-[var(--text-ink)]">{stat.value}</p>
            <p className="text-[10.5px] text-[var(--text-ink-3)] leading-tight">{stat.label}</p>
          </div>
        ))}
      </div>

      {issues.length === 0 ? (
        <p className="flex items-center gap-2 text-xs text-[var(--semantic-success)]">
          <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
          {t('rps.checks.allGood')}
        </p>
      ) : (
        <ul className="space-y-2">
          {issues.map((issue, index) => {
            const style = SEVERITY_STYLE[issue.severity];
            return (
              <li
                key={`${issue.kind}-${issue.targetId ?? ''}-${index}`}
                data-rps-issue={issue.kind}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 flex items-start gap-2.5"
              >
                <span className={`mt-0.5 shrink-0 ${style.text}`}>{style.icon}</span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs text-[var(--text-ink)] leading-snug">
                    {t(`rps.issue.${issue.kind}` as 'rps.issue.subCpmkMissing', issue.params)}
                  </p>
                  <button
                    type="button"
                    onClick={() => onGo(issue)}
                    className="text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
                  >
                    {t('rps.checks.goTo')}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
