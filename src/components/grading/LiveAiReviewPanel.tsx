import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCheck,
  Edit3,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  ActivityElement,
  ActivityMeta,
  AIDraftEvaluation,
  AIDraftFinding,
  AnnotationSeverity,
  BatchAiConfidenceLevel,
  BatchAiReviewFlag,
  LiveStudentAttempt,
} from '../../types/lms';
import {
  buildLiveAttemptAiSummaryFeedback,
  computeLiveCombinedSuggestedScore,
  getElementMaxPointsForAi,
  isUsableLiveElementAiDraft,
  isWrittenLiveElement,
  summarizeLiveAttemptAi,
} from '../../shared/liveAiGrading';
import { useT, type TKey } from '../../i18n';

export interface LiveAiReviewPanelProps {
  elements: ActivityElement[];
  activities?: ActivityMeta[];
  attempt: LiveStudentAttempt;
  readOnly: boolean;
  aiBusyElementId: string | null;
  reviewBusy: boolean;
  activeMarkId: string | null;
  onSelectMark: (markId: string | null) => void;
  onGenerateAll: () => Promise<void>;
  onGenerateElement: (elementId: string) => Promise<void>;
  onReviewFinding: (payload: {
    elementId: string;
    action: 'approve' | 'edit' | 'reject' | 'approve_all';
    findingId?: string;
    editedComment?: string;
  }) => Promise<void>;
  onApproveAllAcrossElements: () => Promise<void>;
  onInsertSummaryFeedback: (text: string) => void;
}

const SEVERITY_LABEL_KEY: Record<AnnotationSeverity, TKey> = {
  major: 'aiReview.severity.major',
  minor: 'aiReview.severity.minor',
  positive: 'aiReview.severity.positive',
};

const CONFIDENCE_LABEL_KEY: Record<BatchAiConfidenceLevel, TKey> = {
  high: 'batchPreGrade.confidence.high',
  medium: 'batchPreGrade.confidence.medium',
  low: 'batchPreGrade.confidence.low',
};

const FLAG_LABEL_KEY: Record<BatchAiReviewFlag, TKey> = {
  short_answer: 'batchPreGrade.flag.short_answer',
  off_topic: 'batchPreGrade.flag.off_topic',
  prompt_injection: 'batchPreGrade.flag.prompt_injection',
  low_confidence: 'batchPreGrade.flag.low_confidence',
};

function severityBadgeClass(severity: AnnotationSeverity): string {
  if (severity === 'major') {
    return 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30';
  }
  if (severity === 'positive') {
    return 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30';
  }
  return 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30';
}

function confidenceBadgeClass(level: BatchAiConfidenceLevel): string {
  if (level === 'high') {
    return 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30';
  }
  if (level === 'low') {
    return 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30';
  }
  return 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30';
}

function statusBadge(status: AIDraftFinding['status']): { labelKey: TKey; cls: string } {
  switch (status) {
    case 'approved':
      return {
        labelKey: 'aiReview.status.approved',
        cls: 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30',
      };
    case 'edited':
      return {
        labelKey: 'aiReview.status.edited',
        cls: 'bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/25',
      };
    case 'rejected':
      return {
        labelKey: 'aiReview.status.rejected',
        cls: 'bg-[var(--bg-surface-3)] text-[var(--text-ink-3)] border border-[var(--border-subtle)]',
      };
    default:
      return {
        labelKey: 'aiReview.status.pending',
        cls: 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30',
      };
  }
}

export const LiveAiReviewPanel: React.FC<LiveAiReviewPanelProps> = ({
  elements,
  activities,
  attempt,
  readOnly,
  aiBusyElementId,
  reviewBusy,
  activeMarkId,
  onSelectMark,
  onGenerateAll,
  onGenerateElement,
  onReviewFinding,
  onApproveAllAcrossElements,
  onInsertSummaryFeedback,
}) => {
  const t = useT();
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');

  const writtenElements = useMemo(
    () => elements.filter(isWrittenLiveElement),
    [elements]
  );
  const summary = useMemo(
    () => summarizeLiveAttemptAi(attempt, elements),
    [attempt, elements]
  );
  const combinedHint = useMemo(
    () => computeLiveCombinedSuggestedScore(elements, activities, attempt),
    [elements, activities, attempt]
  );
  const summaryFeedbackText = useMemo(
    () => buildLiveAttemptAiSummaryFeedback(elements, attempt),
    [elements, attempt]
  );

  const draftedItems = useMemo(() => {
    const draftMap = attempt.aiDraft ?? {};
    return writtenElements
      .map((el, idx) => ({
        element: el,
        number: idx + 1,
        maxPoints: getElementMaxPointsForAi(el, elements),
        draft: draftMap[el.id] as AIDraftEvaluation | undefined,
      }))
      .filter((entry): entry is { element: ActivityElement; number: number; maxPoints: number; draft: AIDraftEvaluation } =>
        isUsableLiveElementAiDraft(entry.draft)
      );
  }, [writtenElements, attempt.aiDraft, elements]);

  const anyAiBusy = Boolean(aiBusyElementId);
  const allBusy = aiBusyElementId === '__all__';

  if (writtenElements.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 p-4 text-center space-y-1.5">
        <p className="text-xs font-semibold text-[var(--text-ink)]">
          {t('liveGrading.ai.noWrittenTitle')}
        </p>
        <p className="text-[11.5px] text-[var(--text-ink-3)] leading-relaxed">
          {t('liveGrading.ai.noWrittenDesc')}
        </p>
      </div>
    );
  }

  if (!summary.hasAnyAiDraft) {
    const noEligibleWritten = summary.eligibleWrittenElementIds.length === 0;
    return (
      <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-2)]/60 p-4 text-center space-y-3">
        <div className="w-9 h-9 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] mx-auto flex items-center justify-center">
          <Sparkles className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h3 className="text-xs font-bold text-[var(--text-ink)]">
            {t('liveGrading.ai.emptyTitle')}
          </h3>
          <p className="text-[11.5px] text-[var(--text-ink-2)] leading-relaxed">
            {t('liveGrading.ai.emptyHint')}
          </p>
        </div>
        {!readOnly && (
          <button
            type="button"
            disabled={anyAiBusy || noEligibleWritten}
            onClick={() => void onGenerateAll()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-45 transition-colors"
          >
            {allBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {allBusy
              ? t('aiReview.generating')
              : noEligibleWritten
              ? t('liveGrading.ai.noWrittenAnswerYet')
              : t('liveGrading.ai.runAllBtn')}
          </button>
        )}
      </div>
    );
  }

  const startEdit = (elementId: string, finding: AIDraftFinding) => {
    setEditingKey(`${elementId}:${finding.id}`);
    setEditValue(finding.editedComment ?? finding.comment);
  };

  const commitEdit = async (elementId: string, findingId: string) => {
    const clean = editValue.trim();
    if (!clean) return;
    await onReviewFinding({
      elementId,
      action: 'edit',
      findingId,
      editedComment: clean,
    });
    setEditingKey(null);
    setEditValue('');
  };

  const showQuestionHeadings = writtenElements.length > 1;

  return (
    <div className="space-y-3.5">
      {/* Compact Header Summary Card */}
      <div className="rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Sparkles className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
            <h3 className="text-xs font-bold text-[var(--text-ink)] truncate">
              {t('liveGrading.ai.heading')}
            </h3>
            {summary.confidenceLevel && (
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${confidenceBadgeClass(
                  summary.confidenceLevel
                )}`}
              >
                {t(CONFIDENCE_LABEL_KEY[summary.confidenceLevel])}
              </span>
            )}
          </div>
          {!readOnly && summary.eligibleWrittenElementIds.length > 0 && (
            <button
              type="button"
              disabled={anyAiBusy}
              onClick={() => void onGenerateAll()}
              title={t('liveGrading.ai.runAllBtn')}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3 h-3 ${allBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
              {allBusy ? t('aiReview.busy') : t('liveGrading.ai.redoAll')}
            </button>
          )}
        </div>

        <p className="text-[11px] text-[var(--text-ink-3)] leading-snug">
          {t('liveGrading.ai.privateNotice')}
        </p>

        {combinedHint.combinedScore100 !== null && (
          <div className="flex items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <span className="text-[var(--text-ink-2)]">{t('liveGrading.ai.suggestedTotalLabel')}</span>
            <span className="font-mono font-bold tabular-nums text-[var(--brand-text)]">
              {combinedHint.combinedScore100} / 100
            </span>
          </div>
        )}

        {/* Counters */}
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1.5 border-t border-[var(--border-subtle)] text-[11px] tabular-nums">
          <span className="text-[var(--text-ink-2)]">
            {t('aiReview.count.total')}{' '}
            <strong className="text-[var(--text-ink)]">{summary.totalFindings}</strong>
          </span>
          <span className="text-[var(--semantic-warning)]">
            {t('aiReview.count.pending')} <strong>{summary.pendingFindings}</strong>
          </span>
          <span className="text-[var(--semantic-success)]">
            {t('aiReview.count.approved')} <strong>{summary.approvedFindings}</strong>
          </span>
          {summary.editedFindings > 0 && (
            <span className="text-[var(--brand-text)]">
              {t('aiReview.count.edited')} <strong>{summary.editedFindings}</strong>
            </span>
          )}
          {summary.rejectedFindings > 0 && (
            <span className="text-[var(--text-ink-3)]">
              {t('aiReview.count.rejected')} <strong>{summary.rejectedFindings}</strong>
            </span>
          )}
        </div>

        {/* Quick Actions */}
        {!readOnly && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {summary.pendingFindings > 0 && (
              <button
                type="button"
                disabled={reviewBusy || anyAiBusy}
                onClick={() => void onApproveAllAcrossElements()}
                className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] disabled:opacity-50 whitespace-nowrap"
              >
                <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                {t('aiReview.approveAll', { count: summary.pendingFindings })}
              </button>
            )}
            <button
              type="button"
              disabled={!summaryFeedbackText}
              onClick={() => onInsertSummaryFeedback(summaryFeedbackText)}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-[var(--brand-action)]/35 bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] disabled:opacity-45 whitespace-nowrap"
            >
              {t('aiReview.useFeedback')}
            </button>
          </div>
        )}
      </div>

      {/* Review Flags Banner */}
      {summary.flags.length > 0 && (
        <div
          role="alert"
          className="p-3 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/35 space-y-1.5 text-[11.5px]"
        >
          <div className="flex items-center gap-1.5 font-semibold text-[var(--semantic-warning)]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{t('liveGrading.ai.flagsHeading')}</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {summary.flags.map((flag) => (
              <span
                key={flag}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/35 text-[10.5px] font-medium text-[var(--text-ink)]"
              >
                {flag === 'prompt_injection' && (
                  <ShieldAlert className="w-3 h-3 text-[var(--semantic-danger)] shrink-0" />
                )}
                {t(FLAG_LABEL_KEY[flag])}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Per-Question Findings & Insights */}
      {draftedItems.map(({ element, number, maxPoints, draft }) => {
        const elementAnnotations = attempt.annotations?.[element.id] ?? [];
        const promotedByFindingId = new Map<string, string>();
        for (const ann of elementAnnotations) {
          if (ann.sourceFindingId) {
            promotedByFindingId.set(ann.sourceFindingId, ann.id);
          }
        }
        const findings = draft.findings ?? [];
        const isElementBusy = aiBusyElementId === element.id || allBusy;

        return (
          <div key={element.id} className="space-y-2">
            {showQuestionHeadings && (
              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11.5px] font-semibold text-[var(--text-ink)] truncate">
                  {number}. {element.title || t('gradingStudio.live.question')}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {typeof draft.suggestedScore === 'number' && (
                    <span className="px-1.5 py-0.5 rounded-md bg-[var(--brand-tint)] text-[var(--brand-text)] font-mono text-[10.5px] font-semibold tabular-nums">
                      {draft.suggestedScore}/{maxPoints}
                    </span>
                  )}
                  {!readOnly && (
                    <button
                      type="button"
                      disabled={anyAiBusy}
                      onClick={() => void onGenerateElement(element.id)}
                      title={t('aiReview.regenerate')}
                      className="p-1 rounded-md text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${isElementBusy ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                  )}
                </div>
              </div>
            )}

            {findings.length === 0 ? (
              <p className="text-[11.5px] text-[var(--text-ink-3)] px-1">
                {t('aiReview.noFindings')}
              </p>
            ) : (
              <div className="space-y-2">
                {findings.map((finding) => {
                  const st = statusBadge(finding.status);
                  const editRowKey = `${element.id}:${finding.id}`;
                  const isEditing = editingKey === editRowKey;
                  const resolvedMarkId = promotedByFindingId.get(finding.id) ?? finding.id;
                  const isSelected = activeMarkId === resolvedMarkId || activeMarkId === finding.id;
                  const displayedText =
                    finding.status === 'edited' && finding.editedComment
                      ? finding.editedComment
                      : finding.comment;

                  return (
                    <div
                      key={finding.id}
                      onClick={() => {
                        if (!isEditing) {
                          onSelectMark(isSelected ? null : resolvedMarkId);
                        }
                      }}
                      className={`p-3 rounded-xl border text-xs space-y-2 transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)]/70 ring-1 ring-[var(--brand-action)]/30'
                          : finding.status === 'rejected'
                          ? 'bg-[var(--bg-surface-2)]/60 border-[var(--border-subtle)] opacity-70'
                          : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${severityBadgeClass(
                              finding.severity
                            )}`}
                          >
                            {t(SEVERITY_LABEL_KEY[finding.severity])}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-medium ${st.cls}`}
                          >
                            {t(st.labelKey)}
                          </span>
                        </div>

                        {!readOnly && !isEditing && (
                          <div
                            className="flex items-center gap-0.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={reviewBusy}
                              onClick={() =>
                                void onReviewFinding({
                                  elementId: element.id,
                                  action: 'approve',
                                  findingId: finding.id,
                                })
                              }
                              title={t('aiReview.approveFinding')}
                              aria-label={t('aiReview.approveFinding')}
                              className={`p-1 rounded-md border transition-colors ${
                                finding.status === 'approved'
                                  ? 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]/40 text-[var(--semantic-success)]'
                                  : 'border-transparent text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--semantic-success)]'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={reviewBusy}
                              onClick={() => startEdit(element.id, finding)}
                              title={t('aiReview.editFinding')}
                              aria-label={t('aiReview.editFinding')}
                              className="p-1 rounded-md text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]"
                            >
                              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={reviewBusy}
                              onClick={() =>
                                void onReviewFinding({
                                  elementId: element.id,
                                  action: 'reject',
                                  findingId: finding.id,
                                })
                              }
                              title={t('aiReview.rejectFinding')}
                              aria-label={t('aiReview.rejectFinding')}
                              className={`p-1 rounded-md border transition-colors ${
                                finding.status === 'rejected'
                                  ? 'bg-[var(--semantic-danger-tint)] border-[var(--semantic-danger)]/40 text-[var(--semantic-danger)]'
                                  : 'border-transparent text-[var(--text-ink-3)] hover:bg-[var(--semantic-danger-tint)] hover:text-[var(--semantic-danger)]'
                              }`}
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        )}
                      </div>

                      {finding.quote && (
                        <p className="font-mono text-[10.5px] text-[var(--brand-text)] bg-[var(--brand-tint-soft)] px-2 py-1 rounded-lg border border-[var(--brand-action)]/15 line-clamp-2">
                          &ldquo;{finding.quote}&rdquo;
                        </p>
                      )}

                      {!readOnly && isEditing ? (
                        <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
                          <textarea
                            rows={2}
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingKey(null)}
                              className="px-2 py-1 rounded-md text-[11px] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
                            >
                              {t('common.cancel')}
                            </button>
                            <button
                              type="button"
                              disabled={reviewBusy || !editValue.trim()}
                              onClick={() => void commitEdit(element.id, finding.id)}
                              className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
                            >
                              {t('common.save')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p
                          className={`text-[11.5px] leading-relaxed ${
                            finding.status === 'rejected'
                              ? 'line-through text-[var(--text-ink-3)]'
                              : 'text-[var(--text-ink-2)]'
                          }`}
                        >
                          {displayedText}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Strengths & Improvements */}
            {(draft.strengths.length > 0 || draft.improvements.length > 0) && (
              <div className="space-y-2 text-[11.5px]">
                {draft.strengths.length > 0 && (
                  <div className="p-3 rounded-xl bg-[var(--semantic-success-tint)] border border-[var(--semantic-success)]/25">
                    <p className="font-semibold text-[var(--semantic-success)]">
                      {t('aiReview.strengths')}
                    </p>
                    <ul className="mt-1 list-disc list-inside text-[var(--text-ink-2)] space-y-0.5">
                      {draft.strengths.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {draft.improvements.length > 0 && (
                  <div className="p-3 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/25">
                    <p className="font-semibold text-[var(--semantic-warning)]">
                      {t('aiReview.improvements')}
                    </p>
                    <ul className="mt-1 list-disc list-inside text-[var(--text-ink-2)] space-y-0.5">
                      {draft.improvements.map((s, i) => (
                        <li key={i}>{s}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Private Lecturer Note */}
            {draft.lecturerNote && (
              <div className="p-2.5 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-ink-2)] space-y-0.5">
                <p className="font-semibold text-[var(--text-ink)]">
                  {t('liveGrading.ai.lecturerNoteLabel')}
                </p>
                <p className="leading-relaxed">{draft.lecturerNote}</p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
