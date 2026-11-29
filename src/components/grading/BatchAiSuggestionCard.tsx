import React from 'react';
import {
  AlertTriangle,
  Check,
  EyeOff,
  Loader2,
  Pencil,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { Assignment, BatchAiReviewFlag, Submission } from '../../types/lms';
import { hasPendingAiSuggestion } from '../../shared/batchPreGrading';

interface BatchAiSuggestionCardProps {
  submission: Submission;
  assignment: Assignment;
  busy?: boolean;
  onAccept: () => void;
  onEdit: () => void;
  onDiscard: () => void;
}

export const BatchAiSuggestionCard: React.FC<BatchAiSuggestionCardProps> = ({
  submission,
  assignment,
  busy = false,
  onAccept,
  onEdit,
  onDiscard,
}) => {
  const { t } = useI18n();
  const draft = submission.aiDraft;

  if (!draft || !hasPendingAiSuggestion(submission)) {
    return null;
  }

  const flags: BatchAiReviewFlag[] = draft.flags ?? [];
  const confidenceLevel = draft.confidenceLevel ?? 'medium';
  const confidencePct =
    typeof draft.confidenceScore === 'number'
      ? Math.round(draft.confidenceScore * 100)
      : null;

  const confidenceColor =
    confidenceLevel === 'high' && flags.length === 0
      ? 'text-[var(--semantic-success)]'
      : confidenceLevel === 'low' || flags.length > 0
        ? 'text-[var(--semantic-warning)]'
        : 'text-[var(--text-ink-2)]';

  return (
    <section
      aria-label={t('batchPreGrade.suggestionTitle')}
      className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--brand-action)] shrink-0" />
            <h3 className="text-[13.5px] font-semibold text-[var(--text-ink)]">
              {t('batchPreGrade.suggestionTitle')}
            </h3>
            <span className="text-[11px] font-medium uppercase tracking-wide text-[var(--brand-action)]">
              {t('batchPreGrade.badgeAiSuggested')}
            </span>
          </div>
          <p className="mt-0.5 text-[11.5px] text-[var(--text-ink-3)]">
            {t('batchPreGrade.suggestionUnreleasedNote')}
          </p>
        </div>

        <div className="flex items-center gap-3 text-[12px] tabular-nums">
          <span className={`font-medium ${confidenceColor}`}>
            {t(`batchPreGrade.confidence.${confidenceLevel}`)}
            {confidencePct !== null ? ` · ${confidencePct}%` : ''}
          </span>
          {draft.modelUsed && (
            <span className="text-[11px] font-mono text-[var(--text-ink-3)] hidden sm:inline">
              {draft.modelUsed}
            </span>
          )}
        </div>
      </div>

      {/* Review flags alert strip */}
      {flags.length > 0 && (
        <div className="px-4 py-2.5 border-b border-[var(--semantic-warning)]/25 bg-[var(--semantic-warning)]/10 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px]">
          <div className="flex items-center gap-1.5 font-semibold text-[var(--semantic-warning)]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{t('batchPreGrade.badgeNeedsReview')}</span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[var(--text-ink)]">
            {flags.map((flag) => (
              <span key={flag} className="text-[11.5px] font-medium">
                • {t(`batchPreGrade.flag.${flag}`)}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Body */}
      <div className="p-4 space-y-4">
        {/* Suggested total score + rubric breakdown */}
        <div className="flex items-baseline justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
          <span className="text-[12.5px] font-medium text-[var(--text-ink-2)]">
            {t('batchPreGrade.suggestedTotal')}
          </span>
          <div className="text-[20px] font-semibold tabular-nums text-[var(--text-ink)]">
            {draft.suggestedScore ?? 0}
            <span className="text-[13px] font-normal text-[var(--text-ink-3)]">
              {' '}
              / {assignment.points}
            </span>
          </div>
        </div>

        {draft.rubricSuggestions && draft.rubricSuggestions.length > 0 && (
          <div className="space-y-2">
            <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
              {t('batchPreGrade.rubricBreakdown')}
            </div>
            <div className="divide-y divide-[var(--border-subtle)] rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]">
              {draft.rubricSuggestions.map((item) => (
                <div key={item.criterionId} className="px-3 py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[12.5px]">
                    <span className="font-medium text-[var(--text-ink)]">
                      {item.title}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-[var(--text-ink)] shrink-0">
                      {item.suggestedPoints} / {item.maxPoints}
                    </span>
                  </div>
                  {item.rationale && (
                    <p className="text-[12px] text-[var(--text-ink-2)] leading-relaxed">
                      {item.rationale}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Draft feedback for student */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
              {t('batchPreGrade.studentFeedbackLabel')}
            </span>
            {draft.courseLanguage && (
              <span className="text-[11px] font-mono uppercase text-[var(--text-ink-3)]">
                {draft.courseLanguage}
              </span>
            )}
          </div>
          <p className="text-[13px] text-[var(--text-ink)] leading-relaxed whitespace-pre-wrap rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2.5">
            {draft.summaryFeedback}
          </p>
        </div>

        {/* Private lecturer note */}
        {draft.lecturerNote && (
          <div className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 px-3 py-2.5 space-y-1">
            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--text-ink-2)]">
              <EyeOff className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" />
              <span>{t('batchPreGrade.lecturerNoteLabel')}</span>
            </div>
            <p className="text-[12.5px] text-[var(--text-ink-2)] leading-relaxed whitespace-pre-wrap">
              {draft.lecturerNote}
            </p>
          </div>
        )}

        {/* Actions (touch-friendly >= 44px on mobile) */}
        <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-2">
          <button
            type="button"
            onClick={onAccept}
            disabled={busy}
            className="min-h-[44px] sm:min-h-[36px] px-3.5 rounded-[var(--radius-sm)] bg-[var(--brand-action)] text-white text-[13px] font-medium hover:opacity-95 transition-opacity disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            <span>{t('batchPreGrade.acceptBtn')}</span>
          </button>
          <button
            type="button"
            onClick={onEdit}
            disabled={busy}
            className="min-h-[44px] sm:min-h-[36px] px-3.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[13px] font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>{t('batchPreGrade.editBtn')}</span>
          </button>
          <button
            type="button"
            onClick={onDiscard}
            disabled={busy}
            className="min-h-[44px] sm:min-h-[36px] px-3.5 sm:ml-auto rounded-[var(--radius-sm)] border border-[var(--semantic-danger)]/30 text-[13px] font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger)]/10 transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{t('batchPreGrade.discardBtn')}</span>
          </button>
        </div>
      </div>
    </section>
  );
};
