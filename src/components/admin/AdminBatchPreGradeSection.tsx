import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api, generateRequestId } from '../../data/api';
import { useI18n } from '../../i18n';
import { useLMS } from '../../context/LMSContext';
import type { BatchAiAdminOverview } from '../../types/lms';
import { Select } from '../ui/controls';

interface EditableOverride {
  key: string;
  scope: 'course' | 'lecturer';
  targetId: string;
  dailyItemLimit: number;
}

function formatUsd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0.0000';
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(3)}`;
}

function formatTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  return value.toLocaleString();
}

/** `after` is shown once this section has loaded, so it never gets pushed down. */
export const AdminBatchPreGradeSection: React.FC<{ after?: React.ReactNode }> = ({ after }) => {
  const { t } = useI18n();
  const { pushToast } = useLMS();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<BatchAiAdminOverview | null>(null);

  const [defaultCourseLimit, setDefaultCourseLimit] = useState(200);
  const [defaultLecturerLimit, setDefaultLecturerLimit] = useState(500);
  const [overrides, setOverrides] = useState<EditableOverride[]>([]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await api.batchPreGrade.getAdminOverview();
    setLoading(false);
    if (!res.ok) {
      setError(res.error.message || t('batchPreGrade.slowOrFailedHint'));
      return;
    }
    setOverview(res.data);
    setDefaultCourseLimit(res.data.limits.defaultCourseDailyLimit);
    setDefaultLecturerLimit(res.data.limits.defaultLecturerDailyLimit);
    setOverrides(
      res.data.limits.overrides.map((item, idx) => ({
        key: `${item.scope}-${item.targetId}-${idx}`,
        scope: item.scope,
        targetId: item.targetId,
        dailyItemLimit: item.dailyItemLimit,
      }))
    );
  }, [t]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleAddOverride = () => {
    const firstCourseId = overview?.courses[0]?.id ?? '';
    setOverrides((prev) => [
      ...prev,
      {
        key: `new-${Date.now()}-${prev.length}`,
        scope: 'course',
        targetId: firstCourseId,
        dailyItemLimit: defaultCourseLimit,
      },
    ]);
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    const cleanOverrides = overrides
      .filter((item) => item.targetId.trim().length > 0 && item.dailyItemLimit >= 0)
      .map((item) => ({
        scope: item.scope,
        targetId: item.targetId.trim(),
        dailyItemLimit: Math.round(item.dailyItemLimit),
      }));

    const res = await api.batchPreGrade.updateAdminLimits(
      {
        defaultCourseDailyLimit: Math.max(0, Math.round(defaultCourseLimit)),
        defaultLecturerDailyLimit: Math.max(0, Math.round(defaultLecturerLimit)),
        overrides: cleanOverrides,
      },
      generateRequestId()
    );
    setSaving(false);
    if (!res.ok) {
      setError(res.error.message || t('batchPreGrade.slowOrFailedHint'));
      return;
    }
    pushToast(t('batchPreGrade.admin.limitsSaved'), 'success');
    await loadOverview();
  };

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const itemsToday = (overview?.recentBatches ?? [])
    .filter((b) => b.startedAt?.slice(0, 10) === todayPrefix && b.status !== 'cancelled')
    .reduce((acc, b) => acc + b.totalItems, 0);

  const totalTokens = overview
    ? overview.totals.totalInputTokens + overview.totals.totalOutputTokens
    : 0;
  const displayCost = overview
    ? overview.totals.totalActualCostUsd > 0
      ? overview.totals.totalActualCostUsd
      : overview.totals.totalEstimatedCostUsd
    : 0;

  return (
    <>
    <section className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--brand-action)]" />
            <h3 className="text-[15px] font-semibold text-[var(--text-ink)]">
              {t('batchPreGrade.admin.title')}
            </h3>
          </div>
          <p className="mt-1 text-[12.5px] text-[var(--text-ink-2)]">
            {t('batchPreGrade.admin.subtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={loadOverview}
          disabled={loading}
          className="h-8 px-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[12px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors flex items-center gap-1.5 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('batchPreGrade.refreshStatus')}</span>
        </button>
      </div>

      <div className="p-5 space-y-5">
        {error && (
          <div className="rounded-[var(--radius-md)] border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger)]/10 px-3.5 py-2.5 text-[12.5px] text-[var(--semantic-danger)] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading && !overview ? (
          <div className="py-8 flex items-center justify-center gap-2 text-[13px] text-[var(--text-ink-2)]">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-action)]" />
            <span>{t('common.loading')}</span>
          </div>
        ) : overview ? (
          <>
            {/* KPI stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3">
                <div className="text-[11px] font-medium text-[var(--text-ink-3)]">
                  {t('batchPreGrade.admin.statBatches')}
                </div>
                <div className="mt-1 text-[20px] font-semibold tabular-nums text-[var(--text-ink)]">
                  {overview.totals.batchCount}
                </div>
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3">
                <div className="text-[11px] font-medium text-[var(--text-ink-3)]">
                  {t('batchPreGrade.admin.statItemsToday')}
                </div>
                <div className="mt-1 text-[20px] font-semibold tabular-nums text-[var(--text-ink)]">
                  {itemsToday}
                </div>
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3">
                <div className="text-[11px] font-medium text-[var(--text-ink-3)]">
                  {t('batchPreGrade.admin.statTokens')}
                </div>
                <div className="mt-1 text-[20px] font-semibold tabular-nums text-[var(--text-ink)]">
                  {formatTokens(totalTokens)}
                </div>
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3">
                <div className="text-[11px] font-medium text-[var(--text-ink-3)]">
                  {t('batchPreGrade.admin.statCost')}
                </div>
                <div className="mt-1 text-[20px] font-semibold tabular-nums text-[var(--text-ink)]">
                  {formatUsd(displayCost)}
                </div>
              </div>
            </div>

            {/* Daily limits configuration */}
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--text-ink-2)]">
                    {t('batchPreGrade.admin.defaultCourseLimit')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={defaultCourseLimit}
                    onChange={(e) => setDefaultCourseLimit(Number(e.target.value) || 0)}
                    className="w-full h-9 px-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[13px] tabular-nums text-[var(--text-ink)]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[12px] font-medium text-[var(--text-ink-2)]">
                    {t('batchPreGrade.admin.defaultLecturerLimit')}
                  </span>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={defaultLecturerLimit}
                    onChange={(e) => setDefaultLecturerLimit(Number(e.target.value) || 0)}
                    className="w-full h-9 px-3 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[13px] tabular-nums text-[var(--text-ink)]"
                  />
                </label>
              </div>

              {/* Per-course / per-lecturer overrides */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[var(--text-ink-2)]">
                    {t('batchPreGrade.admin.overridesHeading')}
                  </span>
                  <button
                    type="button"
                    onClick={handleAddOverride}
                    className="h-7 px-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12px] font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t('batchPreGrade.admin.addOverride')}</span>
                  </button>
                </div>

                {overrides.length > 0 && (
                  <div className="space-y-2">
                    {overrides.map((ov) => (
                      <div
                        key={ov.key}
                        className="grid grid-cols-1 sm:grid-cols-[120px_1fr_110px_36px] gap-2 items-center"
                      >
                        <Select
                          value={ov.scope}
                          onChange={(e) => {
                            const nextScope = e.target.value as 'course' | 'lecturer';
                            const fallbackTarget =
                              nextScope === 'course'
                                ? overview.courses[0]?.id ?? ''
                                : overview.lecturers[0]?.id ?? '';
                            setOverrides((prev) =>
                              prev.map((row) =>
                                row.key === ov.key
                                  ? { ...row, scope: nextScope, targetId: fallbackTarget }
                                  : row
                              )
                            );
                          }}
                          className="h-9 px-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12.5px] text-[var(--text-ink)]"
                        >
                          <option value="course">{t('batchPreGrade.admin.scopeCourse')}</option>
                          <option value="lecturer">{t('batchPreGrade.admin.scopeLecturer')}</option>
                        </Select>

                        <Select
                          value={ov.targetId}
                          onChange={(e) =>
                            setOverrides((prev) =>
                              prev.map((row) =>
                                row.key === ov.key ? { ...row, targetId: e.target.value } : row
                              )
                            )
                          }
                          className="h-9 px-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12.5px] text-[var(--text-ink)]"
                        >
                          <option value="">{t('batchPreGrade.admin.selectTarget')}</option>
                          {ov.scope === 'course'
                            ? overview.courses.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.code} — {c.title}
                                </option>
                              ))
                            : overview.lecturers.map((l) => (
                                <option key={l.id} value={l.id}>
                                  {l.name}
                                </option>
                              ))}
                        </Select>

                        <input
                          type="number"
                          min={0}
                          max={100000}
                          aria-label={t('batchPreGrade.admin.limitItems')}
                          value={ov.dailyItemLimit}
                          onChange={(e) =>
                            setOverrides((prev) =>
                              prev.map((row) =>
                                row.key === ov.key
                                  ? { ...row, dailyItemLimit: Number(e.target.value) || 0 }
                                  : row
                              )
                            )
                          }
                          className="h-9 px-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[12.5px] tabular-nums text-[var(--text-ink)]"
                        />

                        <button
                          type="button"
                          onClick={() =>
                            setOverrides((prev) => prev.filter((row) => row.key !== ov.key))
                          }
                          aria-label={t('common.delete')}
                          className="h-9 w-9 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/10 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={saving}
                  className="h-9 px-4 rounded-[var(--radius-sm)] bg-[var(--brand-action)] text-white text-[13px] font-medium hover:opacity-95 transition-opacity disabled:opacity-50 flex items-center gap-1.5"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {saving
                      ? t('batchPreGrade.admin.savingLimits')
                      : t('batchPreGrade.admin.saveLimits')}
                  </span>
                </button>
              </div>
            </div>

            {/* Recent batch jobs table */}
            <div className="space-y-2">
              <h4 className="text-[13px] font-semibold text-[var(--text-ink)]">
                {t('batchPreGrade.admin.recentHeading')}
              </h4>
              {overview.recentBatches.length === 0 ? (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-6 text-center text-[12.5px] text-[var(--text-ink-3)]">
                  {t('batchPreGrade.admin.emptyBatches')}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
                  <table className="w-full text-left border-collapse text-[12px]">
                    <thead>
                      <tr className="bg-[var(--bg-surface-2)]/70 border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] font-medium">
                        <th className="px-3 py-2">{t('batchPreGrade.admin.colAssignment')}</th>
                        <th className="px-3 py-2">{t('batchPreGrade.admin.colStartedBy')}</th>
                        <th className="px-3 py-2">{t('batchPreGrade.admin.colModel')}</th>
                        <th className="px-3 py-2 text-right">{t('batchPreGrade.admin.colItems')}</th>
                        <th className="px-3 py-2 text-right">{t('batchPreGrade.admin.colTokens')}</th>
                        <th className="px-3 py-2 text-right">{t('batchPreGrade.admin.colCost')}</th>
                        <th className="px-3 py-2">{t('batchPreGrade.admin.colStatus')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {overview.recentBatches.map((batch) => {
                        const batchTokens =
                          batch.actualInputTokens + batch.actualOutputTokens > 0
                            ? batch.actualInputTokens + batch.actualOutputTokens
                            : batch.estimatedInputTokens + batch.estimatedOutputTokens;
                        const batchCost =
                          batch.actualCostUsd > 0
                            ? batch.actualCostUsd
                            : batch.estimatedCostUsd;
                        return (
                          <tr key={batch.id} className="hover:bg-[var(--bg-surface-2)]/40">
                            <td className="px-3 py-2">
                              <div className="font-medium text-[var(--text-ink)]">
                                {batch.assignmentTitle || batch.assignmentId}
                              </div>
                              <div className="text-[11px] text-[var(--text-ink-3)]">
                                {batch.courseCode || batch.courseId}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-[var(--text-ink-2)]">
                              <div>{batch.initiatedByName}</div>
                              <div className="text-[11px] text-[var(--text-ink-3)] tabular-nums">
                                {new Date(batch.startedAt).toLocaleString()}
                              </div>
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-[var(--text-ink-2)]">
                              {batch.model}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-[var(--text-ink)]">
                              {batch.succeededCount}/{batch.totalItems}
                              {batch.failedCount > 0 ? ` (${batch.failedCount}!)` : ''}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums text-[var(--text-ink-2)]">
                              {formatTokens(batchTokens)}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums font-medium text-[var(--text-ink)]">
                              {formatUsd(batchCost)}
                            </td>
                            <td className="px-3 py-2 font-medium text-[var(--text-ink-2)]">
                              {t(`batchPreGrade.status.${batch.status}`)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </section>
    {loading && !overview ? null : after}
    </>
  );
};
