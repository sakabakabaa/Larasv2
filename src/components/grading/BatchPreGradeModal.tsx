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
import { api, generateRequestId, type Result } from '../../data/api';
import { useI18n } from '../../i18n';
import { useLMS } from '../../context/LMSContext';
import type { BatchAiJob, BatchAiPreview, BatchAiSkipReason } from '../../types/lms';
import { AnimatedModal } from '../motion';

interface BatchPreGradeModalProps {
  open: boolean;
  courseId: string;
  assignmentId: string;
  assignmentTitle: string;
  /** Limits the run to one class: 'unassigned' or a class id. null or omitted covers the whole assignment. */
  sectionId?: string | null;
  /** Text for the class this run covers. Shown only when set. */
  scopeLabel?: string | null;
  /** Copy mode: 'assignment' (default) or 'live' (uses written-answers & configured-provider wording). */
  mode?: 'assignment' | 'live';
  /** Optional override for live class batch AI preview instead of assignment batch pre-grade. */
  previewFn?: () => Promise<Result<BatchAiPreview>>;
  /** Optional override for live class batch AI start instead of assignment batch pre-grade. */
  startFn?: (requestId: string) => Promise<Result<{ batch: BatchAiJob; deduplicated: boolean }>>;
  onClose: () => void;
  onStarted: (batch: BatchAiJob, deduplicated: boolean) => void;
}

const SKIP_REASON_ORDER: BatchAiSkipReason[] = [
  'closed_list',
  'closed_list_no_key',
  'no_key',
  'too_short',
  'already_has_ai_suggestion',
  'already_annotated',
  'already_graded',
  'not_submitted',
  'audio_submission',
  'paper_scan',
  'interactive_assignment',
  'no_text_content',
];

function formatCostUsd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '$0.0000';
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(3)}`;
}

function formatCompactTokens(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '0';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value));
}

export const BatchPreGradeModal: React.FC<BatchPreGradeModalProps> = ({
  open,
  courseId,
  assignmentId,
  assignmentTitle,
  sectionId = null,
  scopeLabel = null,
  mode = 'assignment',
  previewFn,
  startFn,
  onClose,
  onStarted,
}) => {
  const { t } = useI18n();
  const { pushToast, navigate } = useLMS();
  const isLive = mode === 'live';
  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<BatchAiPreview | null>(null);
  const [proposingMatrix, setProposingMatrix] = useState(false);
  const [approvingMatrix, setApprovingMatrix] = useState<'matrix' | 'rubric_only' | null>(null);
  const [proposedLinkCount, setProposedLinkCount] = useState<number | null>(null);

  const loadPreview = async () => {
    setLoading(true);
    setError(null);
    const res = previewFn
      ? await previewFn()
      : await api.batchPreGrade.preview(courseId, assignmentId, sectionId);
    setLoading(false);
    if (res.ok) {
      setPreview(res.data);
      if (!previewFn && res.data.matrixApproved === false && res.data.matrixStatus === 'draft') {
        setProposingMatrix(true);
        const propRes = await api.gradingContextMatrix.propose(courseId, assignmentId);
        setProposingMatrix(false);
        if (propRes.ok) {
          setProposedLinkCount(propRes.data.payload.links.length);
        }
      }
    } else {
      setError(res.error.message || t('batchPreGrade.slowOrFailedHint'));
    }
  };

  useEffect(() => {
    if (!open || !courseId || !assignmentId) return;
    setPreview(null);
    setProposedLinkCount(null);
    void loadPreview();
  }, [open, courseId, assignmentId, sectionId]);

  const handleApproveMatrixInline = async (mode: 'matrix' | 'rubric_only') => {
    setApprovingMatrix(mode);
    setError(null);
    const res = await api.gradingContextMatrix.approve(courseId, assignmentId, mode);
    setApprovingMatrix(null);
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
    await loadPreview();
  };

  const handleConfirm = async () => {
    if (!preview || starting) return;
    setStarting(true);
    setError(null);
    const reqId = generateRequestId();
    const res = startFn
      ? await startFn(reqId)
      : await api.batchPreGrade.start(courseId, assignmentId, reqId, sectionId);
    setStarting(false);
    if (!res.ok) {
      setError(res.error.message || t('batchPreGrade.slowOrFailedHint'));
      return;
    }
    const { batch, deduplicated } = res.data;
    if (deduplicated) {
      pushToast(t('batchPreGrade.toast.deduplicated'), 'info');
    } else {
      pushToast(
        t(isLive ? 'liveGrading.bulkAi.toastStarted' : 'batchPreGrade.toast.started', {
          count: batch.totalItems,
        }),
        'success'
      );
    }
    onStarted(batch, deduplicated);
    onClose();
  };

  const skipEntries = preview
    ? SKIP_REASON_ORDER.map((reason) => ({
        reason,
        count: preview.skipBreakdown[reason] ?? 0,
      })).filter((item) => item.count > 0)
    : [];

  const minRemaining = preview
    ? Math.min(preview.quota.courseRemaining, preview.quota.lecturerRemaining)
    : 0;

  const maxItemsPerRun = preview?.maxItemsPerRun;
  const capExceeded = Boolean(
    preview &&
      (preview.capExceeded ||
        (typeof maxItemsPerRun === 'number' && preview.eligibleCount > maxItemsPerRun))
  );

  const canStart = Boolean(
    preview &&
      !loading &&
      !starting &&
      preview.geminiConfigured &&
      preview.matrixApproved !== false &&
      preview.eligibleCount > 0 &&
      !capExceeded &&
      !preview.quota.blocked &&
      !preview.activeBatch
  );

  const coursePct = preview
    ? Math.min(
        100,
        Math.round(
          ((preview.quota.courseUsedToday + preview.eligibleCount) /
            Math.max(1, preview.quota.courseDailyLimit)) *
            100
        )
      )
    : 0;
  const lecturerPct = preview
    ? Math.min(
        100,
        Math.round(
          ((preview.quota.lecturerUsedToday + preview.eligibleCount) /
            Math.max(1, preview.quota.lecturerDailyLimit)) *
            100
        )
      )
    : 0;

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={starting ? undefined : onClose}
      panelClassName="w-full max-w-xl mx-3 sm:mx-4 rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-lg)] overflow-hidden"
    >
      <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[var(--border-subtle)]">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--brand-action)] shrink-0" />
            <h2 className="text-[15px] font-semibold text-[var(--text-ink)] truncate">
              {t(isLive ? 'liveGrading.bulkAi.modalTitle' : 'batchPreGrade.modalTitle')}
            </h2>
          </div>
          <p className="mt-1 text-[12px] text-[var(--text-ink-2)] leading-relaxed">
            {assignmentTitle}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={starting}
          aria-label={t('common.close')}
          className="p-2 -mr-1.5 rounded-[var(--radius-sm)] text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors disabled:opacity-50"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-5 py-4 max-h-[75vh] overflow-y-auto space-y-4">
        <p className="text-[12.5px] text-[var(--text-ink-2)] leading-relaxed">
          {t(isLive ? 'liveGrading.bulkAi.modalSubtitle' : 'batchPreGrade.modalSubtitle')}
        </p>

        {scopeLabel && (
          <p className="text-[12.5px] font-medium text-[var(--text-ink)]">
            {t('batchPreGrade.scopeLine', { label: scopeLabel })}
          </p>
        )}

        {loading && (
          <div className="flex items-center gap-2.5 py-8 justify-center text-[13px] text-[var(--text-ink-2)]">
            <Loader2 className="w-4 h-4 animate-spin text-[var(--brand-action)]" />
            <span>
              {t(isLive ? 'liveGrading.bulkAi.loadingPreview' : 'batchPreGrade.loadingPreview')}
            </span>
          </div>
        )}

        {error && !loading && (
          <div className="rounded-[var(--radius-md)] border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger)]/8 px-3.5 py-3 text-[12.5px] text-[var(--semantic-danger)] flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {preview && !loading && (
          <>
            {/* 3 KPI tiles */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 px-3.5 py-3">
                <div className="text-[11px] font-medium text-[var(--text-ink-3)]">
                  {t('batchPreGrade.includedLabel')}
                </div>
                <div className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--text-ink)]">
                  {preview.eligibleCount}
                </div>
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 px-3.5 py-3">
                <div className="text-[11px] font-medium text-[var(--text-ink-3)]">
                  {t('batchPreGrade.skippedLabel')}
                </div>
                <div className="mt-1 text-[22px] font-semibold tabular-nums text-[var(--text-ink)]">
                  {preview.skippedCount}
                </div>
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 px-3.5 py-3">
                <div className="text-[11px] font-medium text-[var(--text-ink-3)]">
                  {t('batchPreGrade.estimatedCostLabel')}
                </div>
                <div className="mt-1 text-[20px] font-semibold tabular-nums text-[var(--text-ink)]">
                  {formatCostUsd(preview.estimatedCostUsd)}
                </div>
                <div className="mt-0.5 text-[11px] tabular-nums text-[var(--text-ink-3)]">
                  {t('batchPreGrade.estimatedTokens', {
                    input: formatCompactTokens(preview.estimatedInputTokens),
                    output: formatCompactTokens(preview.estimatedOutputTokens),
                  })}
                </div>
              </div>
            </div>

            <div className="text-[12px] text-[var(--text-ink-2)] flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                {isLive && preview.providerName
                  ? t('liveGrading.bulkAi.providerAndLang', {
                      provider: preview.providerName,
                      model: preview.model,
                      language:
                        preview.courseLanguage === 'id'
                          ? t('batchPreGrade.langIndonesian')
                          : t('batchPreGrade.langEnglish'),
                    })
                  : t('batchPreGrade.modelAndLang', {
                      model: preview.model,
                      language:
                        preview.courseLanguage === 'id'
                          ? t('batchPreGrade.langIndonesian')
                          : t('batchPreGrade.langEnglish'),
                    })}
              </span>
              {typeof maxItemsPerRun === 'number' && (
                <>
                  <span className="text-[var(--text-ink-3)]">·</span>
                  <span className="tabular-nums text-[var(--text-ink-3)]">
                    {t('batchPreGrade.capPerRunHint', { max: maxItemsPerRun })}
                  </span>
                </>
              )}
            </div>

            {/* Skipped breakdown */}
            {skipEntries.length > 0 && (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3">
                <div className="text-[11.5px] font-semibold text-[var(--text-ink-2)] mb-2">
                  {t(
                    isLive
                      ? 'liveGrading.bulkAi.skippedReasonsHeading'
                      : 'batchPreGrade.skippedReasonsHeading'
                  )}
                </div>
                <ul className="space-y-1.5">
                  {skipEntries.map(({ reason, count }) => (
                    <li
                      key={reason}
                      className="flex items-center justify-between text-[12px] text-[var(--text-ink-2)]"
                    >
                      <span>{t(`batchPreGrade.skipReason.${reason}`)}</span>
                      <span className="font-mono tabular-nums font-medium text-[var(--text-ink)]">
                        {count}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Quota gauges */}
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-3 space-y-2.5">
              <div className="text-[11.5px] font-semibold text-[var(--text-ink-2)]">
                {t('batchPreGrade.quotaHeading')}
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[var(--text-ink-2)]">
                    {t('batchPreGrade.quotaCourse', {
                      used: preview.quota.courseUsedToday,
                      limit: preview.quota.courseDailyLimit,
                    })}
                  </span>
                  <span className="tabular-nums text-[11px] text-[var(--text-ink-3)]">
                    {preview.quota.courseRemaining}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      preview.quota.wouldExceedCourseLimit
                        ? 'bg-[var(--semantic-danger)]'
                        : 'bg-[var(--brand-action)]'
                    }`}
                    style={{ width: `${coursePct}%` }}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[var(--text-ink-2)]">
                    {t('batchPreGrade.quotaLecturer', {
                      used: preview.quota.lecturerUsedToday,
                      limit: preview.quota.lecturerDailyLimit,
                    })}
                  </span>
                  <span className="tabular-nums text-[11px] text-[var(--text-ink-3)]">
                    {preview.quota.lecturerRemaining}
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      preview.quota.wouldExceedLecturerLimit
                        ? 'bg-[var(--semantic-danger)]'
                        : 'bg-[var(--brand-action)]'
                    }`}
                    style={{ width: `${lecturerPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Blocking / info notices */}
            {preview.activeBatch && (
              <div className="rounded-[var(--radius-md)] border border-[var(--semantic-info)]/30 bg-[var(--semantic-info)]/10 px-3.5 py-2.5 text-[12px] text-[var(--text-ink)] flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[var(--semantic-info)] shrink-0 mt-0.5" />
                <span>
                  {t(
                    isLive
                      ? 'liveGrading.bulkAi.activeBatchNotice'
                      : 'batchPreGrade.activeBatchNotice',
                    {
                      status: t(`batchPreGrade.status.${preview.activeBatch.status}`),
                    }
                  )}
                </span>
              </div>
            )}

            {!preview.geminiConfigured && (
              <div className="rounded-[var(--radius-md)] border border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning)]/10 px-3.5 py-2.5 text-[12px] text-[var(--text-ink)] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5" />
                <span>
                  {t(
                    isLive
                      ? 'liveGrading.bulkAi.providerMissingNotice'
                      : 'batchPreGrade.geminiMissingNotice'
                  )}
                </span>
              </div>
            )}

            {capExceeded && typeof maxItemsPerRun === 'number' && (
              <div className="rounded-[var(--radius-md)] border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger)]/10 px-3.5 py-2.5 text-[12px] text-[var(--semantic-danger)] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {t('batchPreGrade.capExceededNotice', {
                    count: preview.eligibleCount,
                    max: maxItemsPerRun,
                  })}
                </span>
              </div>
            )}

            {preview.quota.blocked && (
              <div className="rounded-[var(--radius-md)] border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger)]/10 px-3.5 py-2.5 text-[12px] text-[var(--semantic-danger)] flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {t('batchPreGrade.quotaExceeded', { remaining: minRemaining })}
                </span>
              </div>
            )}

            {!preview.activeBatch && preview.eligibleCount === 0 && (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3.5 py-2.5 text-[12px] text-[var(--text-ink-2)]">
                {t(
                  isLive
                    ? 'liveGrading.bulkAi.noEligibleNotice'
                    : 'batchPreGrade.noEligibleNotice'
                )}
              </div>
            )}

            {/* Grading Context Matrix inline approval gate */}
            {preview.matrixApproved === false && (
              <div className="rounded-[var(--radius-md)] border border-[var(--brand-action)]/40 bg-[var(--brand-action)]/8 px-3.5 py-3 space-y-2.5">
                <div className="flex items-start gap-2 text-[12px] text-[var(--text-ink)]">
                  <ShieldCheck className="w-4 h-4 text-[var(--brand-action)] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="font-semibold">{t('contextMatrix.gate.title')}</div>
                    <p className="text-[11.5px] text-[var(--text-ink-2)]">
                      {proposingMatrix
                        ? t('contextMatrix.gate.autoProposing')
                        : proposedLinkCount && proposedLinkCount > 0
                          ? t('contextMatrix.gate.proposedSummary', {
                              count: proposedLinkCount,
                              model: 'RPS',
                            })
                          : t('contextMatrix.gate.subtitle')}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={proposingMatrix || approvingMatrix !== null}
                    onClick={() => void handleApproveMatrixInline('matrix')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-action)] px-3 py-1.5 text-[11.5px] font-semibold text-white hover:opacity-95 disabled:opacity-50"
                  >
                    {approvingMatrix === 'matrix' && <Loader2 className="w-3 h-3 animate-spin" />}
                    {t('contextMatrix.approveMatrix')}
                  </button>
                  <button
                    type="button"
                    disabled={proposingMatrix || approvingMatrix !== null}
                    onClick={() => void handleApproveMatrixInline('rubric_only')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
                  >
                    {approvingMatrix === 'rubric_only' && <Loader2 className="w-3 h-3 animate-spin" />}
                    {t('contextMatrix.approveRubricOnly')}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate({
                        view: 'assignment',
                        courseId,
                        assignmentId,
                        tab: 'context_matrix',
                      });
                    }}
                    className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--brand-action)] hover:underline ml-auto"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {t('contextMatrix.gate.openFullEditor')}
                  </button>
                </div>
              </div>
            )}

            {/* Configured AI provider privacy notice */}
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 px-3.5 py-2.5 text-[11.5px] text-[var(--text-ink-2)] leading-relaxed flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-[var(--text-ink-3)] shrink-0 mt-0.5" />
              <span>
                {isLive
                  ? preview.providerName
                    ? t('liveGrading.bulkAi.privacyNoticeWithProvider', {
                        provider: preview.providerName,
                        model: preview.model,
                      })
                    : t('liveGrading.bulkAi.privacyNotice')
                  : preview.providerName
                  ? t('contextMatrix.providerNotice', {
                      provider: preview.providerName,
                      model: preview.model,
                    })
                  : t('batchPreGrade.privacyNotice')}
              </span>
            </div>
          </>
        )}
      </div>

      <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40">
        <button
          type="button"
          onClick={onClose}
          disabled={starting}
          className="min-h-[44px] sm:min-h-[36px] px-4 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[13px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors disabled:opacity-50"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={handleConfirm}
          disabled={!canStart}
          className="min-h-[44px] sm:min-h-[36px] px-4 rounded-[var(--radius-sm)] bg-[var(--brand-action)] text-white text-[13px] font-medium hover:opacity-95 transition-opacity disabled:opacity-45 flex items-center justify-center gap-2"
        >
          {starting ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t('batchPreGrade.starting')}</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {t('batchPreGrade.confirmStart', {
                  count: preview?.eligibleCount ?? 0,
                })}
              </span>
            </>
          )}
        </button>
      </div>
    </AnimatedModal>
  );
};
