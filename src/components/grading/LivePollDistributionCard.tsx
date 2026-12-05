import React, { useMemo, useState } from 'react';
import { BarChart3, ChevronDown, ChevronRight } from 'lucide-react';
import type { ActivityElement, LiveClassSession } from '../../types/lms';
import { useI18n } from '../../i18n';

interface LivePollDistributionCardProps {
  session: LiveClassSession;
}

interface ScaleSummary {
  label: string;
  counts: Map<number, number>;
  total: number;
  mean: number | null;
}

function summarizeScaleValues(values: number[], min: number, max: number, label: string): ScaleSummary {
  const counts = new Map<number, number>();
  for (let v = min; v <= max; v += 1) counts.set(v, 0);
  let sum = 0;
  let total = 0;
  for (const val of values) {
    if (Number.isInteger(val) && val >= min && val <= max) {
      counts.set(val, (counts.get(val) ?? 0) + 1);
      sum += val;
      total += 1;
    }
  }
  return {
    label,
    counts,
    total,
    mean: total > 0 ? sum / total : null,
  };
}

export const LivePollDistributionCard: React.FC<LivePollDistributionCardProps> = ({
  session,
}) => {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(true);

  const pollSummaries = useMemo(() => {
    const pollElements = session.elements.filter((el) => el.type === 'likert_poll');
    if (pollElements.length === 0) return [];
    const attempts = Object.values(session.attempts);

    return pollElements.map((el: ActivityElement) => {
      const min = Math.max(0, Math.min(5, Math.round(el.scaleMin ?? 1)));
      const max = Math.max(min + 1, Math.min(10, Math.round(el.scaleMax ?? 5)));
      const statements = (el.scaleStatements ?? []).filter((s) => s.trim().length > 0);
      const scaleValues = Array.from({ length: max - min + 1 }, (_, i) => min + i);

      if (statements.length > 0) {
        const rows = statements.map((statement, idx) => {
          const vals: number[] = [];
          for (const attempt of attempts) {
            const ans = attempt.answers?.[el.id];
            if (Array.isArray(ans) && typeof ans[idx] === 'number') {
              vals.push(ans[idx] as number);
            }
          }
          return summarizeScaleValues(vals, min, max, statement);
        });
        return { element: el, min, max, scaleValues, rows };
      }

      const vals: number[] = [];
      for (const attempt of attempts) {
        const ans = attempt.answers?.[el.id];
        if (typeof ans === 'number') vals.push(ans);
      }
      return {
        element: el,
        min,
        max,
        scaleValues,
        rows: [summarizeScaleValues(vals, min, max, el.title)],
      };
    });
  }, [session.attempts, session.elements]);

  if (pollSummaries.length === 0) return null;

  return (
    <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden mb-4">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full px-4 py-2.5 bg-[var(--bg-surface-2)]/60 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-surface-2)] transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <BarChart3 className="w-4 h-4 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-[var(--text-ink)] truncate">
            {t('liveGrading.pollDistributionTitle')}
          </span>
          <span className="text-[11px] font-mono-tabular text-[var(--text-ink-3)] shrink-0">
            ({pollSummaries.length})
          </span>
        </div>
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="p-4 space-y-4 border-t border-[var(--border-subtle)]">
          {pollSummaries.map(({ element, scaleValues, rows }) => (
            <div key={element.id} className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h4 className="text-xs font-semibold text-[var(--text-ink)]">
                  {element.title}
                </h4>
                {(element.scaleMinLabel || element.scaleMaxLabel) && (
                  <span className="text-[10.5px] text-[var(--text-ink-3)]">
                    {element.scaleMinLabel} — {element.scaleMaxLabel}
                  </span>
                )}
              </div>

              <div className="space-y-3">
                {rows.map((row, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[var(--text-ink-2)] truncate">
                        {rows.length > 1 ? row.label : t('liveGrading.pollResponsesSummary', { count: row.total })}
                      </span>
                      <div className="flex items-center gap-2 font-mono-tabular text-[11px] shrink-0">
                        {rows.length > 1 && (
                          <span className="text-[var(--text-ink-3)]">
                            n={row.total}
                          </span>
                        )}
                        {row.mean !== null && (
                          <span className="font-semibold text-[var(--brand-text)]">
                            {t('liveGrading.pollAverage', { avg: row.mean.toFixed(1) })}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      {scaleValues.map((val) => {
                        const count = row.counts.get(val) ?? 0;
                        const pct = row.total > 0 ? Math.round((count / row.total) * 100) : 0;
                        return (
                          <div key={val} className="flex items-center gap-2 text-[11px] font-mono-tabular">
                            <span className="w-5 text-right font-semibold text-[var(--text-ink-2)] shrink-0">
                              {val}
                            </span>
                            <div className="flex-1 h-2 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[var(--brand-action)] transition-all"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="w-14 text-right text-[var(--text-ink-3)] shrink-0">
                              {count} ({pct}%)
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
