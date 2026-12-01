import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit3,
  Highlighter,
  Loader2,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { api } from '../../data/api';
import { useI18n } from '../../i18n';
import type {
  Assignment,
  CriterionAiTrace,
  Submission,
} from '../../types/lms';
import { Select } from '../ui/controls';

interface CriterionTracesPanelProps {
  submission: Submission;
  assignment: Assignment;
  traces: CriterionAiTrace[];
  onHighlightQuote?: (quote: string) => void;
  onTraceReviewed?: (trace: CriterionAiTrace, updatedSubmission: Submission | null) => void;
}

export const CriterionTracesPanel: React.FC<CriterionTracesPanelProps> = ({
  submission,
  assignment,
  traces,
  onHighlightQuote,
  onTraceReviewed,
}) => {
  const { pushToast } = useLMS();
  const { t } = useI18n();
  const [editingCriterionId, setEditingCriterionId] = useState<string | null>(null);
  const [editLevel, setEditLevel] = useState('');
  const [editPoints, setEditPoints] = useState<number>(0);
  const [busyCriterionId, setBusyCriterionId] = useState<string | null>(null);

  if (!traces || traces.length === 0) return null;

  const hasStale = traces.some((tr) => tr.isStale);

  const handleAction = async (
    trace: CriterionAiTrace,
    action: 'accept' | 'edit' | 'discard',
    override?: { chosenLevel?: string; points?: number }
  ) => {
    setBusyCriterionId(trace.criterionId);
    const res = await api.gradingContextMatrix.reviewCriterionTrace(
      submission.id,
      trace.criterionId,
      {
        action,
        chosenLevel: override?.chosenLevel,
        points: override?.points,
      }
    );
    setBusyCriterionId(null);
    if (!res.ok) {
      pushToast(res.error.message, 'error');
      return;
    }
    setEditingCriterionId(null);
    onTraceReviewed?.(res.data.trace, res.data.submission);
  };

  const bucketBadgeStyle = (bucket: CriterionAiTrace['routingStatus']) => {
    if (bucket === 'blocked') {
      return 'border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger)]/10 text-[var(--semantic-danger)]';
    }
    if (bucket === 'needs_review') {
      return 'border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning)]/10 text-[var(--semantic-warning)]';
    }
    return 'border-[var(--semantic-success)]/35 bg-[var(--semantic-success)]/10 text-[var(--semantic-success)]';
  };

  const bucketLabel = (bucket: CriterionAiTrace['routingStatus']) => {
    if (bucket === 'blocked') return t('contextMatrix.routing.blocked');
    if (bucket === 'needs_review') return t('contextMatrix.routing.needsReview');
    return t('contextMatrix.routing.aiSuggested');
  };

  return (
    <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-ink)]">
          <Sparkles className="w-4 h-4 text-[var(--brand-action)]" />
          <span>{t('contextMatrix.traces.heading')}</span>
        </div>
        <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
          {traces.length}
        </span>
      </div>

      {hasStale && (
        <div className="flex items-start gap-2 border-b border-[var(--semantic-warning)]/30 bg-[var(--semantic-warning)]/10 px-4 py-2.5 text-xs text-[var(--text-ink)]">
          <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5" />
          <span>{t('contextMatrix.traces.staleBanner')}</span>
        </div>
      )}

      <div className="divide-y divide-[var(--border-subtle)]">
        {traces.map((trace) => {
          const criterion = assignment.rubric.find((c) => c.id === trace.criterionId);
          const isEditing = editingCriterionId === trace.criterionId;
          const isBusy = busyCriterionId === trace.criterionId;

          return (
            <div key={trace.id || trace.criterionId} className="p-4 space-y-3">
              {/* Top row: criterion, level, points, confidence, route bucket */}
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm font-semibold text-[var(--text-ink)]">
                      {trace.criterionTitle}
                    </h4>
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${bucketBadgeStyle(
                        trace.routingStatus
                      )}`}
                    >
                      {bucketLabel(trace.routingStatus)}
                    </span>
                    {trace.reviewStatus !== 'pending' && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-ink)]">
                        <CheckCircle2 className="w-3 h-3 text-[var(--semantic-success)]" />
                        {t(`contextMatrix.traces.status.${trace.reviewStatus}`)}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">{trace.oneLineReason}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <div className="text-xs font-semibold text-[var(--text-ink)]">
                      {trace.lecturerFinalLevel ?? trace.chosenLevel}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] tabular-nums">
                      {trace.lecturerFinalPoints ?? trace.finalPoints} / {trace.maxPoints} pts
                      {trace.finalPoints !== trace.derivedPoints && (
                        <span className="ml-1 text-[var(--semantic-warning)]">
                          (raw {trace.derivedPoints})
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2 py-1 text-[11px] font-semibold tabular-nums text-[var(--text-ink)]">
                    {t('contextMatrix.traces.confidence', { value: trace.confidence })}
                  </div>
                </div>
              </div>

              {/* Flags & 2nd pass */}
              {(trace.hardFlags.length > 0 || trace.secondPassRun) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {trace.hardFlags.map((flag) => (
                    <span
                      key={flag}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger)]/10 px-2 py-0.5 text-[11px] font-medium text-[var(--semantic-danger)]"
                    >
                      <ShieldAlert className="w-3 h-3" />
                      {t(`contextMatrix.traces.flag.${flag}`)}
                    </span>
                  ))}
                  {trace.secondPassRun && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                        trace.secondPassAgreed === false
                          ? 'border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning)]/10 text-[var(--semantic-warning)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)]'
                      }`}
                    >
                      {trace.secondPassAgreed === false
                        ? t('contextMatrix.traces.secondPassDisagreed', {
                            level: trace.secondPassChosenLevel ?? '',
                          })
                        : t('contextMatrix.traces.secondPassBadge')}
                    </span>
                  )}
                </div>
              )}

              {/* Verbatim evidence quotes */}
              {trace.evidence.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    {t('contextMatrix.traces.evidenceHeading')}
                  </div>
                  <div className="space-y-1.5">
                    {trace.evidence.map((ev, idx) => (
                      <div
                        key={`${trace.criterionId}-ev-${idx}`}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs italic text-[var(--text-ink)] break-words">
                            “{ev.quote}”
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                            <span>{ev.referenceLabel}</span>
                            <span>·</span>
                            <span
                              className={
                                ev.verifiedVerbatim
                                  ? 'text-[var(--semantic-success)] font-medium'
                                  : 'text-[var(--semantic-warning)] font-medium'
                              }
                            >
                              {ev.verifiedVerbatim
                                ? t('contextMatrix.traces.quoteVerified')
                                : t('contextMatrix.traces.quoteUnverified')}
                            </span>
                          </div>
                        </div>
                        {onHighlightQuote && ev.verifiedVerbatim && (
                          <button
                            type="button"
                            onClick={() => onHighlightQuote(ev.quote)}
                            className="shrink-0 inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
                          >
                            <Highlighter className="w-3 h-3 text-[var(--brand-action)]" />
                            <span>{t('contextMatrix.traces.clickToHighlight')}</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Context sources & applied deterministic rules */}
              {(trace.linkedSourceLabels.length > 0 || trace.appliedRules.length > 0) && (
                <div className="flex flex-wrap gap-3 text-[11px] text-[var(--text-muted)]">
                  {trace.linkedSourceLabels.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="font-semibold text-[var(--text-ink)]">
                        {t('contextMatrix.traces.linkedSources')}:
                      </span>
                      {trace.linkedSourceLabels.map((label, sIdx) => (
                        <span
                          key={`${label}-${sIdx}`}
                          className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-1.5 py-0.5 text-[var(--text-ink)]"
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                  )}
                  {trace.appliedRules.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="font-semibold text-[var(--text-ink)]">
                        {t('contextMatrix.traces.appliedRules')}:
                      </span>
                      {trace.appliedRules.map((rule, rIdx) => (
                        <span
                          key={`${rule.ruleId}-${rIdx}`}
                          className="rounded border border-[var(--semantic-warning)]/30 bg-[var(--semantic-warning)]/10 px-1.5 py-0.5 text-[var(--text-ink)]"
                        >
                          {rule.effect}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Inline edit or per-criterion actions */}
              {isEditing ? (
                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] p-3 flex flex-wrap items-end gap-2.5">
                  {criterion && criterion.levels.length > 0 ? (
                    <label className="flex flex-col gap-1 text-xs">
                      <span className="text-[11px] font-medium text-[var(--text-muted)]">
                        {t('contextMatrix.traces.edit')}
                      </span>
                      <Select
                        value={editLevel}
                        onChange={(e) => {
                          const nextLvl = e.target.value;
                          setEditLevel(nextLvl);
                          const matched = criterion.levels.find((l) => l.label === nextLvl);
                          if (matched) setEditPoints(matched.points);
                        }}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-ink)]"
                      >
                        {criterion.levels.map((lvl) => (
                          <option key={lvl.label} value={lvl.label}>
                            {lvl.label} ({lvl.points} pts)
                          </option>
                        ))}
                      </Select>
                    </label>
                  ) : (
                    <label className="flex flex-col gap-1 text-xs">
                      <span className="text-[11px] font-medium text-[var(--text-muted)]">
                        {t('contextMatrix.traces.edit')}
                      </span>
                      <input
                        type="text"
                        value={editLevel}
                        onChange={(e) => setEditLevel(e.target.value)}
                        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-ink)]"
                      />
                    </label>
                  )}

                  <label className="flex flex-col gap-1 text-xs w-24">
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">
                      Pts (max {trace.maxPoints})
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={trace.maxPoints}
                      value={editPoints}
                      onChange={(e) => setEditPoints(Number(e.target.value))}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs tabular-nums text-[var(--text-ink)]"
                    />
                  </label>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleAction(trace, 'edit', {
                          chosenLevel: editLevel,
                          points: editPoints,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-[var(--brand-action)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50"
                    >
                      {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      {t('contextMatrix.traces.saveEdit')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCriterionId(null)}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-muted)] hover:text-[var(--text-ink)]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleAction(trace, 'accept')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--semantic-success)]/40 bg-[var(--semantic-success)]/10 px-2.5 py-1.5 text-xs font-semibold text-[var(--semantic-success)] hover:bg-[var(--semantic-success)]/15 disabled:opacity-50"
                  >
                    {isBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    {t('contextMatrix.traces.accept')}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setEditingCriterionId(trace.criterionId);
                      setEditLevel(trace.lecturerFinalLevel ?? trace.chosenLevel);
                      setEditPoints(trace.lecturerFinalPoints ?? trace.finalPoints);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-canvas)] disabled:opacity-50"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {t('contextMatrix.traces.edit')}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleAction(trace, 'discard')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--semantic-danger)] hover:border-[var(--semantic-danger)]/40 disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {t('contextMatrix.traces.discard')}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};
