import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { BatchAiJob, BatchAiJobStatus } from '../../types/lms';

interface BatchPreGradeStatusBarProps {
  batch: BatchAiJob;
  busy?: boolean;
  onRefresh: () => void;
  onCancel: (batchId: string) => void;
  onRetry: (batchId: string, itemIds?: string[]) => void;
}

function isBatchActive(status: BatchAiJobStatus): boolean {
  return status === 'queued' || status === 'running';
}

export const BatchPreGradeStatusBar: React.FC<BatchPreGradeStatusBarProps> = ({
  batch,
  busy = false,
  onRefresh,
  onCancel,
  onRetry,
}) => {
  const { t } = useI18n();
  const [showFailed, setShowFailed] = useState(false);

  const active = isBatchActive(batch.status);
  const doneCount = Math.min(batch.totalItems, batch.succeededCount + batch.failedCount);
  const progressPct =
    batch.totalItems > 0 ? Math.round((doneCount / batch.totalItems) * 100) : 0;

  const failedItems = (batch.items ?? []).filter((item) => item.status === 'failed');
  const failedCount = Math.max(batch.failedCount, failedItems.length);

  const statusToneClass =
    batch.status === 'completed'
      ? 'text-[var(--semantic-success)]'
      : batch.status === 'failed'
        ? 'text-[var(--semantic-danger)]'
        : batch.status === 'partly_failed'
          ? 'text-[var(--semantic-warning)]'
          : batch.status === 'cancelled'
            ? 'text-[var(--text-ink-3)]'
            : 'text-[var(--brand-action)]';

  const failedPart =
    failedCount > 0 ? t('batchPreGrade.statusFailedPart', { count: failedCount }) : '';
  const flaggedPart =
    batch.flaggedCount > 0
      ? t('batchPreGrade.statusFlaggedPart', { count: batch.flaggedCount })
      : '';

  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {active ? (
            <Loader2 className={`w-4 h-4 animate-spin shrink-0 ${statusToneClass}`} />
          ) : batch.status === 'completed' ? (
            <CheckCircle2 className={`w-4 h-4 shrink-0 ${statusToneClass}`} />
          ) : batch.status === 'cancelled' ? (
            <XCircle className={`w-4 h-4 shrink-0 ${statusToneClass}`} />
          ) : (
            <AlertTriangle className={`w-4 h-4 shrink-0 ${statusToneClass}`} />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px]">
              <span className={`font-semibold ${statusToneClass}`}>
                {t(`batchPreGrade.status.${batch.status}`)}
              </span>
              <span className="text-[var(--text-ink-2)] tabular-nums">
                {t('batchPreGrade.statusSummary', {
                  done: doneCount,
                  total: batch.totalItems,
                  succeeded: batch.succeededCount,
                  failedPart,
                  flaggedPart,
                })}
              </span>
              <span className="text-[11px] font-mono text-[var(--text-ink-3)]">
                {batch.model}
              </span>
            </div>
            {active && (
              <p className="text-[11.5px] text-[var(--text-ink-3)] mt-0.5">
                {t('batchPreGrade.backgroundHint')}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {active && (
            <>
              <button
                type="button"
                onClick={onRefresh}
                disabled={busy}
                className="min-h-[36px] sm:min-h-[30px] px-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[12px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{t('batchPreGrade.refreshStatus')}</span>
              </button>
              <button
                type="button"
                onClick={() => onCancel(batch.id)}
                disabled={busy}
                className="min-h-[36px] sm:min-h-[30px] px-2.5 rounded-[var(--radius-sm)] border border-[var(--semantic-danger)]/35 text-[12px] font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/10 transition-colors disabled:opacity-50"
              >
                {busy ? t('batchPreGrade.cancelling') : t('batchPreGrade.cancelBtn')}
              </button>
            </>
          )}

          {!active && failedCount > 0 && (
            <>
              <button
                type="button"
                onClick={() => onRetry(batch.id)}
                disabled={busy}
                className="min-h-[36px] sm:min-h-[30px] px-2.5 rounded-[var(--radius-sm)] bg-[var(--brand-action)] text-white text-[12px] font-medium hover:opacity-95 transition-opacity flex items-center gap-1.5 disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>
                  {busy
                    ? t('batchPreGrade.retrying')
                    : t('batchPreGrade.retryAllBtn', { count: failedCount })}
                </span>
              </button>
              {failedItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowFailed((prev) => !prev)}
                  className="min-h-[36px] sm:min-h-[30px] px-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[12px] font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors flex items-center gap-1"
                >
                  <span>
                    {showFailed
                      ? t('batchPreGrade.hideFailedItems')
                      : t('batchPreGrade.showFailedItems', { count: failedItems.length })}
                  </span>
                  {showFailed ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
        <div
          className={`h-full transition-all duration-300 ${
            batch.status === 'failed'
              ? 'bg-[var(--semantic-danger)]'
              : batch.status === 'partly_failed'
                ? 'bg-[var(--semantic-warning)]'
                : batch.status === 'completed'
                  ? 'bg-[var(--semantic-success)]'
                  : 'bg-[var(--brand-action)]'
          }`}
          style={{ width: `${active ? Math.max(8, progressPct) : progressPct}%` }}
        />
      </div>

      {/* Error details */}
      {(batch.status === 'failed' || batch.status === 'partly_failed') && (
        <div className="text-[12px] text-[var(--text-ink-2)] flex items-start gap-2 pt-0.5">
          <Sparkles className="w-3.5 h-3.5 text-[var(--semantic-warning)] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <span>{t('batchPreGrade.slowOrFailedHint')}</span>
            {batch.errorMessage && (
              <span className="ml-1.5 text-[var(--semantic-danger)]">
                ({batch.errorMessage})
              </span>
            )}
          </div>
        </div>
      )}

      {/* Expandable failed items list */}
      {showFailed && failedItems.length > 0 && (
        <div className="pt-1 border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
          {failedItems.map((item) => (
            <div
              key={item.id}
              className="py-2 flex items-center justify-between gap-2 text-[12px]"
            >
              <div className="min-w-0">
                <div className="font-medium text-[var(--text-ink)] truncate">
                  {item.studentName || item.anonymousRef}
                </div>
                {item.errorMessage && (
                  <div className="text-[11.5px] text-[var(--semantic-danger)] truncate">
                    {item.errorMessage}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onRetry(batch.id, [item.id])}
                disabled={busy}
                className="min-h-[34px] sm:min-h-[28px] px-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[11.5px] font-medium text-[var(--text-ink)] hover:bg-[var(--bg-canvas)] transition-colors shrink-0 disabled:opacity-50"
              >
                {t('batchPreGrade.retryItemBtn')}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
