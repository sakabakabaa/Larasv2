import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Check, Loader2, RefreshCw } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { api } from '../../data/api';
import { useI18n } from '../../i18n';
import type { AdminAgreementReport } from '../../types/lms';

export const AdminAgreementReportSection: React.FC = () => {
  const { pushToast } = useLMS();
  const { t } = useI18n();
  const [report, setReport] = useState<AdminAgreementReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [draftThresholds, setDraftThresholds] = useState<Record<string, number>>({});
  const [savingCourseId, setSavingCourseId] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    const res = await api.gradingContextMatrix.getAdminAgreementReport();
    setLoading(false);
    if (!res.ok) {
      pushToast(res.error.message, 'error');
      return;
    }
    setReport(res.data);
    const nextDrafts: Record<string, number> = {};
    for (const c of res.data.courses) {
      nextDrafts[c.courseId] = c.defaultConfidenceThreshold;
    }
    setDraftThresholds(nextDrafts);
  }, [pushToast]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const handleSaveThreshold = async (courseId: string) => {
    const threshold = draftThresholds[courseId];
    if (typeof threshold !== 'number' || Number.isNaN(threshold)) return;
    setSavingCourseId(courseId);
    const res = await api.gradingContextMatrix.setCourseConfidenceThreshold(courseId, threshold);
    setSavingCourseId(null);
    if (!res.ok) {
      pushToast(res.error.message, 'error');
      return;
    }
    pushToast(t('contextMatrix.admin.thresholdSaved'), 'success');
    void loadReport();
  };

  return (
    <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-[var(--text-ink)] flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[var(--brand-action)]" />
            <span>{t('contextMatrix.admin.title')}</span>
          </h3>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            {t('contextMatrix.admin.subtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReport()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-1.5 text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-canvas)] disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {loading && !report ? (
        <div className="flex items-center justify-center py-8 text-xs text-[var(--text-muted)] gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
        </div>
      ) : report ? (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                {t('contextMatrix.admin.statReviews')}
              </div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-ink)]">
                {report.totals.totalReviews}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                {t('contextMatrix.admin.statAgreement')}
              </div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--semantic-success)]">
                {report.totals.exactAgreementRate}%
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                {t('contextMatrix.admin.statEdited')}
              </div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--semantic-warning)]">
                {report.totals.editedCount}
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div className="text-[11px] text-[var(--text-muted)]">
                {t('contextMatrix.admin.statDiscarded')}
              </div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-muted)]">
                {report.totals.discardedCount}
              </div>
            </div>
          </div>

          {report.courses.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-4">{t('contextMatrix.admin.empty')}</p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-surface-2)] text-[11px] text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">{t('contextMatrix.admin.colCourse')}</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">{t('contextMatrix.admin.colReviews')}</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">{t('contextMatrix.admin.colAgreement')}</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">{t('contextMatrix.admin.colAvgConf')}</th>
                    <th className="px-3.5 py-2.5 font-semibold text-right">{t('contextMatrix.admin.colThreshold')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {report.courses.map((row) => {
                    const draftVal = draftThresholds[row.courseId] ?? row.defaultConfidenceThreshold;
                    const dirty = draftVal !== row.defaultConfidenceThreshold;
                    return (
                      <tr key={row.courseId} className="hover:bg-[var(--bg-canvas)]/60">
                        <td className="px-3.5 py-2.5">
                          <div className="font-semibold text-[var(--text-ink)]">{row.courseCode}</div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate max-w-[220px]">
                            {row.courseTitle}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums text-[var(--text-ink)]">
                          {row.totalReviews}
                        </td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums font-medium text-[var(--text-ink)]">
                          {row.totalReviews > 0 ? `${row.exactAgreementRate}%` : '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-right tabular-nums text-[var(--text-muted)]">
                          {row.avgConfidenceMatched !== null ? `${row.avgConfidenceMatched}%` : '—'}
                          {' / '}
                          {row.avgConfidenceEdited !== null ? `${row.avgConfidenceEdited}%` : '—'}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center justify-end gap-2">
                            {row.recommendedThreshold !== row.defaultConfidenceThreshold && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftThresholds((prev) => ({
                                    ...prev,
                                    [row.courseId]: row.recommendedThreshold,
                                  }))
                                }
                                className="text-[11px] text-[var(--brand-action)] hover:underline whitespace-nowrap"
                              >
                                {t('contextMatrix.admin.recommended', {
                                  value: row.recommendedThreshold,
                                })}
                              </button>
                            )}
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={draftVal}
                              onChange={(e) =>
                                setDraftThresholds((prev) => ({
                                  ...prev,
                                  [row.courseId]: Math.max(
                                    0,
                                    Math.min(100, Number(e.target.value) || 0)
                                  ),
                                }))
                              }
                              className="w-16 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-1 text-right text-xs tabular-nums text-[var(--text-ink)]"
                            />
                            <button
                              type="button"
                              disabled={!dirty || savingCourseId === row.courseId}
                              onClick={() => void handleSaveThreshold(row.courseId)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[var(--brand-action)] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-95 disabled:opacity-40"
                            >
                              {savingCourseId === row.courseId ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Check className="w-3 h-3" />
                              )}
                              {t('contextMatrix.admin.saveThreshold')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
};
