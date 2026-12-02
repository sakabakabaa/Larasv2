import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Table as TableIcon,
} from 'lucide-react';
import type {
  ResolvedGradebookColumn,
  ResolvedStudentRow,
} from '../../shared/gradebook';
import {
  computePenilaianAnalytics,
  PASS_LINE_PCT,
  type FinalGradeOverrideRecord,
} from '../../shared/penilaianWorkspace';
import { useT } from '../../i18n';

export interface PenilaianAnalitikTabProps {
  rows: readonly ResolvedStudentRow[];
  columns: readonly ResolvedGradebookColumn[];
  overridesByStudentId: ReadonlyMap<string, FinalGradeOverrideRecord>;
  onSelectStudent: (row: ResolvedStudentRow) => void;
}

export const PenilaianAnalitikTab: React.FC<PenilaianAnalitikTabProps> = ({
  rows,
  columns,
  overridesByStudentId,
  onSelectStudent,
}) => {
  const t = useT();
  const [gradeAsTable, setGradeAsTable] = useState(false);
  const [histAsTable, setHistAsTable] = useState(false);

  const analytics = useMemo(
    () => computePenilaianAnalytics(rows, columns, overridesByStudentId, PASS_LINE_PCT),
    [rows, columns, overridesByStudentId]
  );

  const maxGradeCount = Math.max(1, ...analytics.gradeDistribution.map((b) => b.count));
  const maxHistCount = Math.max(1, ...analytics.histogram.map((b) => b.count));

  return (
    <div className="space-y-5">
      {/* 3 Analytics-Only Summary Cards (non-duplicate of workspace KPI strip) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <span className="text-xs text-[var(--text-ink-3)] block">
            {t('penilaian.analitik.completionRate')}
          </span>
          <p className="text-2xl font-bold font-mono tabular-nums text-[var(--brand-text)] mt-1">
            {analytics.kpis.completionRatePct}%
          </p>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <span className="text-xs text-[var(--text-ink-3)] block">
            {t('penilaian.analitik.passRate', { threshold: PASS_LINE_PCT })}
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <p className="text-2xl font-bold font-mono tabular-nums text-[var(--semantic-success)]">
              {analytics.scoredCount > 0
                ? `${Math.round((analytics.passCount / analytics.scoredCount) * 100)}%`
                : '-'}
            </p>
            <span className="text-xs font-mono tabular-nums text-[var(--text-ink-3)]">
              {analytics.passCount}/{analytics.scoredCount}
            </span>
          </div>
        </div>
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
          <span className="text-xs text-[var(--text-ink-3)] block">
            {t('penilaian.analitik.needsAttentionTitle')}
          </span>
          <p
            className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
              analytics.needsAttention.length > 0
                ? 'text-[var(--semantic-warning)]'
                : 'text-[var(--text-ink)]'
            }`}
          >
            {analytics.needsAttention.length}
          </p>
        </div>
      </div>

      {/* Charts: Grade Distribution + Final Score Histogram */}
      <div className="grid lg:grid-cols-2 gap-4">
        {/* Grade Distribution */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                {t('penilaian.analitik.gradeDistTitle')}
              </h3>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                {t('penilaian.analitik.gradeDistSummary', {
                  scored: analytics.scoredCount,
                  total: rows.length,
                  pass: analytics.passCount,
                  fail: analytics.failCount,
                  threshold: PASS_LINE_PCT,
                })}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGradeAsTable((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] shrink-0"
            >
              {gradeAsTable ? (
                <>
                  <BarChart3 className="w-3.5 h-3.5" />
                  {t('penilaian.analitik.toggleChart')}
                </>
              ) : (
                <>
                  <TableIcon className="w-3.5 h-3.5" />
                  {t('penilaian.analitik.toggleTable')}
                </>
              )}
            </button>
          </div>

          {gradeAsTable ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-ink-3)]">
                    <th className="py-2 text-left font-medium">{t('penilaian.analitik.colBucket')}</th>
                    <th className="py-2 text-right font-medium">{t('penilaian.analitik.colStudents')}</th>
                    <th className="py-2 text-right font-medium">{t('penilaian.analitik.colShare')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {analytics.gradeDistribution.map((bucket) => (
                    <tr key={bucket.letter}>
                      <td className="py-1.5 font-semibold text-[var(--text-ink)]">
                        {bucket.letter}{' '}
                        <span className="font-normal text-[var(--text-ink-3)]">
                          (&gt;= {bucket.minPct}%)
                        </span>
                      </td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-[var(--text-ink)]">
                        {bucket.count}
                      </td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-[var(--text-ink-3)]">
                        {bucket.pctOfScored}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-2 pt-1" role="img" aria-label={t('penilaian.analitik.gradeDistTitle')}>
              {analytics.gradeDistribution.map((bucket) => {
                const widthPct = Math.round((bucket.count / maxGradeCount) * 100);
                const isPassing = bucket.minPct >= PASS_LINE_PCT;
                return (
                  <div key={bucket.letter} className="grid grid-cols-[42px_1fr_64px] items-center gap-2.5 text-xs">
                    <span className="font-semibold font-mono text-[var(--text-ink)]">
                      {bucket.letter}
                    </span>
                    <div className="h-5 rounded-md bg-[var(--bg-surface-2)] overflow-hidden relative">
                      <div
                        className={`h-full rounded-md transition-all ${
                          isPassing ? 'bg-[var(--brand-action)]' : 'bg-[var(--semantic-danger)]/80'
                        }`}
                        style={{ width: bucket.count > 0 ? `${Math.max(4, widthPct)}%` : '0%' }}
                      />
                    </div>
                    <span className="text-right font-mono tabular-nums text-[var(--text-ink-2)]">
                      {bucket.count} ({bucket.pctOfScored}%)
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Final Score Histogram */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                {t('penilaian.analitik.histogramTitle')}
              </h3>
              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                {t('penilaian.analitik.histogramSummary')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setHistAsTable((v) => !v)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] shrink-0"
            >
              {histAsTable ? (
                <>
                  <BarChart3 className="w-3.5 h-3.5" />
                  {t('penilaian.analitik.toggleChart')}
                </>
              ) : (
                <>
                  <TableIcon className="w-3.5 h-3.5" />
                  {t('penilaian.analitik.toggleTable')}
                </>
              )}
            </button>
          </div>

          {histAsTable ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-ink-3)]">
                    <th className="py-2 text-left font-medium">{t('penilaian.analitik.colBucket')}</th>
                    <th className="py-2 text-right font-medium">{t('penilaian.analitik.colStudents')}</th>
                    <th className="py-2 text-right font-medium">{t('penilaian.analitik.colShare')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {analytics.histogram.map((bucket) => (
                    <tr key={bucket.id}>
                      <td className="py-1.5 font-mono text-[var(--text-ink)]">{bucket.label}</td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-[var(--text-ink)]">
                        {bucket.count}
                      </td>
                      <td className="py-1.5 text-right font-mono tabular-nums text-[var(--text-ink-3)]">
                        {bucket.pctOfScored}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div
              className="grid grid-cols-7 gap-2 items-end h-52 pt-4"
              role="img"
              aria-label={t('penilaian.analitik.histogramTitle')}
            >
              {analytics.histogram.map((bucket) => {
                const heightPct = Math.round((bucket.count / maxHistCount) * 100);
                const belowPass = bucket.max < PASS_LINE_PCT;
                return (
                  <div key={bucket.id} className="flex flex-col items-center gap-1.5 h-full justify-end">
                    <span className="text-[11px] font-mono tabular-nums text-[var(--text-ink-2)]">
                      {bucket.count}
                    </span>
                    <div className="w-full flex-1 flex items-end">
                      <div
                        className={`w-full rounded-t-md transition-all ${
                          belowPass
                            ? 'bg-[var(--semantic-warning)]/85'
                            : 'bg-[var(--brand-action)]'
                        }`}
                        style={{
                          height: bucket.count > 0 ? `${Math.max(8, heightPct)}%` : '2px',
                          opacity: bucket.count > 0 ? 1 : 0.25,
                        }}
                      />
                    </div>
                    <span className="text-[10.5px] font-mono tabular-nums text-[var(--text-ink-3)] whitespace-nowrap">
                      {bucket.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Needs Attention List */}
      <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-ink)] flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)]" />
              {t('penilaian.analitik.needsAttentionTitle')}
              <span className="px-2 py-0.5 rounded-full bg-[var(--bg-surface-2)] text-xs font-mono tabular-nums text-[var(--text-ink-2)]">
                {analytics.needsAttention.length}
              </span>
            </h3>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
              {t('penilaian.analitik.needsAttentionSubtitle', { threshold: PASS_LINE_PCT })}
            </p>
          </div>
        </div>

        {analytics.needsAttention.length === 0 ? (
          <div className="p-6 text-center flex flex-col items-center gap-2">
            <CheckCircle2 className="w-6 h-6 text-[var(--semantic-success)]" />
            <p className="text-xs text-[var(--text-ink-2)]">
              {t('penilaian.analitik.needsAttentionEmpty', { threshold: PASS_LINE_PCT })}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {analytics.needsAttention.map((item) => (
              <div
                key={item.row.student.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[var(--bg-surface-2)]/60 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text-ink)] truncate">
                    {item.row.student.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-[var(--text-ink-3)]">
                    <span className="font-mono tabular-nums">
                      {item.row.student.nim?.trim() || t('penilaian.grid.nimMissing')}
                    </span>
                    {item.belowPassLine && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] text-[11px] font-medium">
                        {t('penilaian.analitik.reasonBelowPass', { threshold: PASS_LINE_PCT })}
                      </span>
                    )}
                    {item.missingComponentsCount > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-[11px] font-medium">
                        {t('penilaian.analitik.reasonMissing', {
                          count: item.missingComponentsCount,
                        })}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right font-mono tabular-nums">
                    <span className="text-sm font-bold text-[var(--text-ink)]">
                      {item.effective.finalPercentage !== null
                        ? item.effective.finalPercentage.toFixed(1)
                        : '-'}
                    </span>
                    {item.effective.letterGrade && (
                      <span className="ml-1.5 text-xs font-semibold text-[var(--text-ink-3)]">
                        ({item.effective.letterGrade})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectStudent(item.row)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-medium text-[var(--text-ink)] hover:border-[var(--brand-action)] hover:text-[var(--brand-text)]"
                  >
                    {t('penilaian.analitik.openDetail')}
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
