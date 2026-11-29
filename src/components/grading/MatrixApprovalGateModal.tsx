import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { api } from '../../data/api';
import { useI18n } from '../../i18n';
import type { ContextMatrixPayload } from '../../types/lms';

interface MatrixApprovalGateModalProps {
  open: boolean;
  courseId: string;
  assignmentId: string;
  assignmentTitle: string;
  onClose: () => void;
  onApproved: (payload: ContextMatrixPayload) => void;
  onOpenFullEditor: () => void;
}

export const MatrixApprovalGateModal: React.FC<MatrixApprovalGateModalProps> = ({
  open,
  courseId,
  assignmentId,
  assignmentTitle,
  onClose,
  onApproved,
  onOpenFullEditor,
}) => {
  const { pushToast } = useLMS();
  const { t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [approvingMode, setApprovingMode] = useState<'matrix' | 'rubric_only' | null>(null);
  const [payload, setPayload] = useState<ContextMatrixPayload | null>(null);
  const [proposalMeta, setProposalMeta] = useState<{ modelUsed: string; rationale: string } | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setProposalMeta(null);

    (async () => {
      const currentRes = await api.gradingContextMatrix.get(courseId, assignmentId);
      if (cancelled) return;
      if (!currentRes.ok) {
        setError(currentRes.error.message);
        setLoading(false);
        return;
      }

      const current = currentRes.data;
      if (current.matrix.status === 'approved' || current.matrix.status === 'approved_rubric_only') {
        setPayload(current);
        setLoading(false);
        return;
      }

      // Auto-propose from RPS when not yet proposed or has no links
      if (current.matrix.status === 'draft' && current.links.length === 0) {
        const propRes = await api.gradingContextMatrix.propose(courseId, assignmentId);
        if (cancelled) return;
        if (propRes.ok) {
          setPayload(propRes.data.payload);
          setProposalMeta({
            modelUsed: propRes.data.modelUsed,
            rationale: propRes.data.rationale,
          });
        } else {
          setPayload(current);
        }
      } else {
        setPayload(current);
      }
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, courseId, assignmentId]);

  if (!open) return null;

  const handleApprove = async (mode: 'matrix' | 'rubric_only') => {
    setApprovingMode(mode);
    setError(null);
    const res = await api.gradingContextMatrix.approve(courseId, assignmentId, mode);
    setApprovingMode(null);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    pushToast(
      mode === 'rubric_only'
        ? t('contextMatrix.approvedRubricOnlyToast')
        : t('contextMatrix.approvedToast'),
      'success'
    );
    onApproved(res.data);
  };

  const sourceById = new Map((payload?.sources ?? []).map((s) => [s.id, s]));
  const groupedByCriterion = new Map<string, typeof payload extends null ? never : NonNullable<typeof payload>['links']>();
  for (const link of payload?.links ?? []) {
    const arr = groupedByCriterion.get(link.criterionId) ?? [];
    arr.push(link);
    groupedByCriterion.set(link.criterionId, arr);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="matrix-gate-title"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
          <div className="min-w-0">
            <h2
              id="matrix-gate-title"
              className="text-base font-semibold text-[var(--text-ink)] flex items-center gap-2"
            >
              <ShieldCheck className="w-5 h-5 text-[var(--brand-action)] shrink-0" />
              <span>{t('contextMatrix.gate.title')}</span>
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {assignmentTitle} · {t('contextMatrix.gate.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]"
            aria-label={t('contextMatrix.gate.cancel')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-10 gap-3 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[var(--brand-action)]" />
              <p className="text-sm text-[var(--text-ink)] font-medium">
                {t('contextMatrix.gate.autoProposing')}
              </p>
            </div>
          ) : (
            <>
              {error && (
                <div className="rounded-xl border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger)]/10 px-3.5 py-2.5 text-xs text-[var(--semantic-danger)]">
                  {error}
                </div>
              )}

              {payload && (
                <>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3.5 py-2.5 text-xs text-[var(--text-muted)]">
                    {t('contextMatrix.providerNotice', {
                      provider: payload.activeProvider.providerName,
                      model: payload.activeProvider.model,
                    })}
                  </div>

                  {payload.links.length > 0 ? (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-ink)]">
                        <Sparkles className="w-4 h-4 text-[var(--brand-action)]" />
                        <span>
                          {t('contextMatrix.gate.proposedSummary', {
                            count: payload.links.length,
                            model: proposalMeta?.modelUsed || payload.matrix.proposedByModel || 'RPS',
                          })}
                        </span>
                      </div>

                      <div className="rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                        {Object.values(payload.criterionBudgets).map((cb, idx) => {
                          const critLinks = groupedByCriterion.get(cb.criterionId) ?? [];
                          return (
                            <div key={cb.criterionId} className="px-3.5 py-2.5 flex flex-col gap-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-[var(--text-ink)]">
                                  #{idx + 1} · {cb.criterionId}
                                </span>
                                <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                  {t('contextMatrix.budget.tokens', {
                                    used: cb.estimatedTokens,
                                    limit: cb.tokenLimit,
                                  })}
                                </span>
                              </div>
                              {critLinks.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {critLinks.map((lnk) => {
                                    const src = sourceById.get(lnk.sourceId);
                                    return (
                                      <span
                                        key={lnk.id}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[11px] text-[var(--text-ink)]"
                                      >
                                        <span className="font-medium">
                                          {t(`contextMatrix.role.${lnk.role}`)}
                                        </span>
                                        <span className="text-[var(--text-muted)]">·</span>
                                        <span>{src?.title ?? lnk.sourceId}</span>
                                      </span>
                                    );
                                  })}
                                </div>
                              ) : (
                                <span className="text-[11px] text-[var(--text-muted)]">
                                  {t('contextMatrix.role.empty')}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-xs text-[var(--text-muted)]">
                      {t('contextMatrix.gate.noLinksProposed')}
                    </div>
                  )}

                  {payload.unassessedOutcomes.length > 0 && (
                    <div className="rounded-xl border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning)]/10 px-3.5 py-2.5 text-xs text-[var(--text-ink)] flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold">
                          {t('contextMatrix.unassessed.title', {
                            count: payload.unassessedOutcomes.length,
                          })}
                        </span>
                        <span className="ml-1.5 text-[var(--text-muted)]">
                          {payload.unassessedOutcomes.map((o) => o.code).join(', ')}
                        </span>
                      </div>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>

        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenFullEditor();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-canvas)] min-h-[38px]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {t('contextMatrix.gate.openFullEditor')}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-3 py-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-ink)] min-h-[38px]"
            >
              {t('contextMatrix.gate.cancel')}
            </button>
            <button
              type="button"
              disabled={loading || approvingMode !== null}
              onClick={() => handleApprove('rubric_only')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-canvas)] disabled:opacity-50 min-h-[38px]"
            >
              {approvingMode === 'rubric_only' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {t('contextMatrix.gate.approveRubricAndContinue')}
            </button>
            {payload && payload.links.length > 0 && (
              <button
                type="button"
                disabled={loading || approvingMode !== null}
                onClick={() => handleApprove('matrix')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-action)] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-50 min-h-[38px]"
              >
                {approvingMode === 'matrix' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                {t('contextMatrix.gate.approveAndContinue')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
