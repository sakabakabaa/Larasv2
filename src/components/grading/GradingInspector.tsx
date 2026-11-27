import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronDown,
  History,
  ListChecks,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { Assignment, Submission } from '../../types/lms';
import {
  MAX_FEEDBACK_LENGTH,
  PublishReadinessResult,
  ScoreValidationResult,
  buildFeedbackFromApprovedFindings,
  countDraftFindings,
  describeGradingMessage,
} from '../../shared/gradingRules';
import { percentToLetter } from '../../utils/formatters';
import { useT } from '../../i18n';
import { AiDraftReviewPanel } from './AiDraftReviewPanel';
import { GradeHistoryPanel } from './GradeHistoryPanel';
import {
  AnimatedAccordion,
  AnimatedProgressBar,
  CountBadgePop,
  SlidingTabIndicator,
} from '../motion';

export type GradingInspectorTab = 'grade' | 'ai_draft' | 'history';

/** Translates a shared grading message by its code; unknown messages render unchanged. */
export function useGradingMessage(): (message: string) => string {
  const t = useT();
  return useCallback(
    (message: string) => {
      const match = describeGradingMessage(message);
      return match ? t(`grading.issue.${match.code}`, match.params) : message;
    },
    [t]
  );
}

export interface GradingInspectorProps {
  assignment: Assignment;
  submission: Submission;
  activeTab: GradingInspectorTab;
  onTabChange: (tab: GradingInspectorTab) => void;
  onCloseMobileOrRail?: () => void;

  rubricScores: Record<string, number>;
  score: number;
  feedback: string;
  isDirty: boolean;
  onSelectRubricLevel: (criterionId: string, pts: number | undefined) => void;
  onScoreChange: (nextScore: number) => void;
  onFeedbackChange: (nextFeedback: string) => void;
  onMergeAiFeedback: (aiText: string) => void;
  feedbackFocusSignal: number;

  draftScoreValidation: ScoreValidationResult;
  publishScoreValidation: ScoreValidationResult;
  missingCriteriaCount: number;
  readiness: PublishReadinessResult | null;
  releasedDraftBlocked: boolean;
  publishDisabledReason?: string;

  overrideScore: number;
  overrideReason: string;
  onOverrideScoreChange: (val: number) => void;
  onOverrideReasonChange: (val: string) => void;
  onSaveOverride: (e: React.FormEvent) => void;

  aiBusy: boolean;
  reviewBusy: boolean;
  savingDraft: boolean;
  publishing: boolean;
  unreleaseBusy: boolean;
  autoAdvance: boolean;
  onGenerateAiDraft: () => void;
  onReviewAiFinding: (payload: {
    action: 'approve' | 'edit' | 'reject' | 'approve_all';
    findingId?: string;
    editedComment?: string;
  }) => Promise<void>;
  onFlagMissedError: (note: string) => Promise<void>;
  onSaveDraft: () => void;
  onRequestPublish: (mode: 'publish' | 'republish') => void;
  onUnrelease: () => void;

  activeMarkId: string | null;
  onSelectMark: (markId: string | null) => void;
  historyRefreshKey: number;
}

export const GradingInspector: React.FC<GradingInspectorProps> = ({
  assignment,
  submission,
  activeTab,
  onTabChange,
  onCloseMobileOrRail,
  rubricScores,
  score,
  feedback,
  isDirty,
  onSelectRubricLevel,
  onScoreChange,
  onFeedbackChange,
  onMergeAiFeedback,
  feedbackFocusSignal,
  draftScoreValidation,
  publishScoreValidation,
  missingCriteriaCount,
  readiness,
  releasedDraftBlocked,
  publishDisabledReason,
  overrideScore,
  overrideReason,
  onOverrideScoreChange,
  onOverrideReasonChange,
  onSaveOverride,
  aiBusy,
  reviewBusy,
  savingDraft,
  publishing,
  unreleaseBusy,
  onGenerateAiDraft,
  onReviewAiFinding,
  onFlagMissedError,
  onSaveDraft,
  onRequestPublish,
  onUnrelease,
  activeMarkId,
  onSelectMark,
  historyRefreshKey,
}) => {
  const t = useT();
  const localizeMessage = useGradingMessage();
  // Compact by default so all rubric rows + feedback fit calmly without scrolling
  const [expandedCriteria, setExpandedCriteria] = useState<Set<string>>(() => new Set());
  const [moreOpen, setMoreOpen] = useState(false);
  const feedbackRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setExpandedCriteria(new Set());
    setMoreOpen(false);
  }, [submission.id, assignment.id]);

  useEffect(() => {
    if (!feedbackFocusSignal) return;
    onTabChange('grade');
    window.setTimeout(() => feedbackRef.current?.focus(), 30);
  }, [feedbackFocusSignal, onTabChange]);

  const toggleCriterion = (id: string) => {
    setExpandedCriteria((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const draftCounts = countDraftFindings(submission.aiDraft);
  const pendingFindings = draftCounts.pending;
  const aiFeedbackText = submission.aiDraft
    ? buildFeedbackFromApprovedFindings(submission.aiDraft)
    : '';

  const effectiveDisplayScore = submission.overrideScore ?? score;
  const scorePct =
    assignment.points > 0
      ? Math.round((Math.max(0, effectiveDisplayScore) / assignment.points) * 100)
      : 0;
  const letter = percentToLetter(scorePct);
  const canPublish = Boolean(readiness?.ready && publishScoreValidation.ok && !publishing);

  const statusDot = submission.released
    ? { color: 'bg-[var(--semantic-success)]', label: t('gradingInspector.status.published') }
    : isDirty
    ? { color: 'bg-[var(--semantic-warning)]', label: t('gradingInspector.status.unsaved') }
    : submission.status === 'graded'
    ? { color: 'bg-[var(--brand-action)]', label: t('gradingInspector.status.draft') }
    : { color: 'bg-[var(--text-ink-3)]', label: t('gradingInspector.status.new') };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[var(--bg-surface)]">
      {/* Quiet Inspector Top Tabs */}
      <div className="px-3.5 py-2.5 border-b border-[var(--border-subtle)] flex items-center gap-2 shrink-0">
        <div
          role="tablist"
          aria-label={t('gradingInspector.tabsAria')}
          className="flex-1 grid grid-cols-3 gap-0.5 p-0.5 rounded-xl bg-[var(--bg-surface-2)]"
        >
          {(
            [
              { id: 'grade', labelKey: 'gradingInspector.tab.grade', icon: ListChecks },
              { id: 'ai_draft', labelKey: 'gradingInspector.tab.ai', icon: Sparkles },
              { id: 'history', labelKey: 'gradingInspector.tab.history', icon: History },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(tab.id)}
                className={`relative inline-flex items-center justify-center gap-1.5 py-1.5 rounded-[9px] text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'text-[var(--text-ink)]'
                    : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                }`}
              >
                {active && (
                  <SlidingTabIndicator
                    layoutId="grading-inspector-tab"
                    className="bg-[var(--bg-surface)] rounded-[9px] shadow-2xs"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{t(tab.labelKey)}</span>
                  {tab.id === 'ai_draft' && pendingFindings > 0 && (
                    <CountBadgePop
                      count={pendingFindings}
                      className="w-4 h-4 rounded-full bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] font-mono text-[9.5px] flex items-center justify-center tabular-nums"
                    >
                      {pendingFindings}
                    </CountBadgePop>
                  )}
                </span>
              </button>
            );
          })}
        </div>

        {onCloseMobileOrRail && (
          <button
            type="button"
            onClick={onCloseMobileOrRail}
            title={t('gradingInspector.hidePanel')}
            aria-label={t('gradingInspector.hidePanel')}
            className="w-7 h-7 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center justify-center shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-5 text-xs">
        {activeTab === 'grade' && (
          <>
            {/* Clean Score Row (Single source of truth — editable, focused with G) */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-1.5">
                <input
                  id="grading-final-score-input"
                  type="number"
                  aria-label={t('gradingInspector.scoreAria')}
                  min={0}
                  max={assignment.points}
                  value={score}
                  onChange={(e) => onScoreChange(Number(e.target.value) || 0)}
                  className="w-14 px-1 py-0.5 -ml-1 rounded-xl bg-transparent hover:bg-[var(--bg-surface-2)] focus:bg-[var(--bg-surface-2)] font-mono text-3xl font-bold text-right text-[var(--text-ink)] tabular-nums tracking-tight focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/30"
                />
                <span className="text-sm font-mono text-[var(--text-ink-3)] tabular-nums">
                  / {assignment.points}
                </span>
                <span className="ml-1 px-2 py-0.5 rounded-lg bg-[var(--bg-surface-2)] font-mono text-xs font-bold text-[var(--text-ink-2)]">
                  {letter}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span
                  title={statusDot.label}
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-ink-3)]"
                >
                  <span className={`w-2 h-2 rounded-full ${statusDot.color}`} />
                  {statusDot.label}
                </span>
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={onGenerateAiDraft}
                  title={submission.aiDraft ? t('gradingInspector.regenerateAi') : t('gradingInspector.generateAi')}
                  aria-label={submission.aiDraft ? t('gradingInspector.regenerateAi') : t('gradingInspector.generateAi')}
                  className="w-8 h-8 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--brand-text)] hover:border-[var(--brand-action)]/30 hover:bg-[var(--brand-tint-soft)] disabled:opacity-45 flex items-center justify-center transition-colors"
                >
                  {aiBusy ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            {submission.overrideScore !== undefined && (
              <div className="flex items-center justify-between text-[11px] px-3 py-2 rounded-xl bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                <span className="font-medium">
                  {t('gradingInspector.overrideLabel')} <strong className="font-mono">{submission.overrideScore}</strong>
                </span>
                <span className="truncate ml-2 opacity-85">{submission.overrideReason}</span>
              </div>
            )}

            {/* Minimal Pending AI Strip (only when pending findings exist) */}
            {pendingFindings > 0 && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={() => onTabChange('ai_draft')}
                  className="text-[11.5px] font-medium text-[var(--semantic-warning)] hover:underline text-left"
                >
                  {t('gradingInspector.pendingAi', { count: pendingFindings })}
                </button>
                <button
                  type="button"
                  disabled={reviewBusy}
                  onClick={() => void onReviewAiFinding({ action: 'approve_all' })}
                  title={t('gradingInspector.approveAllTitle')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-[var(--semantic-success)] hover:bg-[var(--semantic-success-tint)] disabled:opacity-45"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  {t('gradingInspector.approveAll')}
                </button>
              </div>
            )}

            {/* Compact Rubric List */}
            {assignment.rubric.length > 0 && (
              <section className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[var(--text-ink-3)] uppercase tracking-wider">
                    {t('gradingInspector.rubric')}
                  </span>
                  <span className="text-[11px] font-mono text-[var(--text-ink-3)] tabular-nums">
                    {assignment.rubric.length - missingCriteriaCount}/{assignment.rubric.length}
                  </span>
                </div>

                {!draftScoreValidation.ok && (
                  <p className="text-[11px] text-[var(--semantic-danger)]">
                    {draftScoreValidation.error ? localizeMessage(draftScoreValidation.error) : null}
                  </p>
                )}

                <div className="divide-y divide-[var(--border-subtle)]/70 rounded-xl border border-[var(--border-subtle)] overflow-hidden">
                  {assignment.rubric.map((crit) => {
                    const isOpen = expandedCriteria.has(crit.id);
                    const val = rubricScores[crit.id];
                    const fillPct =
                      val !== undefined && crit.maxPoints > 0
                        ? Math.min(100, Math.max(0, Math.round((val / crit.maxPoints) * 100)))
                        : 0;

                    return (
                      <div key={crit.id} className="bg-[var(--bg-surface)]">
                        <div className="px-3 py-2.5 flex items-center gap-2 hover:bg-[var(--bg-surface-2)]/50 transition-colors">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => toggleCriterion(crit.id)}
                            className="flex-1 min-w-0 text-left space-y-1.5"
                          >
                            <div className="flex items-center gap-1.5 min-w-0">
                              {val === undefined && (
                                <span
                                  aria-hidden="true"
                                  className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-warning)] shrink-0"
                                />
                              )}
                              <span className="text-[12px] font-medium text-[var(--text-ink)] truncate">
                                {crit.title}
                              </span>
                            </div>
                            <AnimatedProgressBar
                              percent={fillPct}
                              className="h-1 rounded-full bg-[var(--bg-surface-3)] overflow-hidden"
                              barClassName="bg-[var(--brand-action)]"
                            />
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <input
                              type="number"
                              aria-label={t('gradingInspector.criterionScoreAria', { title: crit.title })}
                              min={0}
                              max={crit.maxPoints}
                              placeholder="—"
                              value={val !== undefined ? val : ''}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                if (raw === '') {
                                  onSelectRubricLevel(crit.id, undefined);
                                  return;
                                }
                                const parsed = Number(raw);
                                if (Number.isFinite(parsed)) {
                                  onSelectRubricLevel(crit.id, parsed);
                                }
                              }}
                              className="w-11 px-1.5 py-0.5 rounded-lg border border-transparent hover:border-[var(--border-subtle)] focus:border-[var(--border-strong)] bg-[var(--bg-surface-2)]/70 focus:bg-[var(--bg-surface)] font-mono text-xs font-semibold text-right text-[var(--text-ink)] tabular-nums"
                            />
                            <span className="font-mono text-[10.5px] text-[var(--text-ink-3)] tabular-nums w-7">
                              /{crit.maxPoints}
                            </span>
                            <button
                              type="button"
                              aria-label={t('gradingInspector.criterionDetailAria', { title: crit.title })}
                              onClick={() => toggleCriterion(crit.id)}
                              className="p-0.5 text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                            >
                              <ChevronDown
                                className={`w-3.5 h-3.5 transition-transform ${
                                  isOpen ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                          </div>
                        </div>

                        <AnimatedAccordion open={isOpen}>
                          <div className="px-3 pb-3 pt-1 bg-[var(--bg-surface-2)]/40 border-t border-[var(--border-subtle)]/60 space-y-1">
                            {crit.levels.map((lvl) => {
                              const active = val === lvl.points;
                              return (
                                <button
                                  key={lvl.label}
                                  type="button"
                                  onClick={() => onSelectRubricLevel(crit.id, lvl.points)}
                                  className={`w-full px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                                    active
                                      ? 'bg-[var(--brand-tint-soft)] text-[var(--text-ink)] ring-1 ring-[var(--brand-action)]/35'
                                      : 'hover:bg-[var(--bg-surface)] text-[var(--text-ink-2)]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-semibold flex items-center gap-1">
                                      {active && (
                                        <Check className="w-3 h-3 text-[var(--brand-text)]" />
                                      )}
                                      {lvl.label}
                                    </span>
                                    <span className="font-mono text-[11px] font-semibold text-[var(--text-ink-3)] tabular-nums">
                                      {lvl.points}
                                    </span>
                                  </div>
                                  <p className="text-[10.5px] text-[var(--text-ink-3)] mt-0.5 leading-snug">
                                    {lvl.description}
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                        </AnimatedAccordion>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Clean Feedback Field */}
            <section className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="grading-feedback-textarea"
                  className="text-[11px] font-semibold text-[var(--text-ink-3)] uppercase tracking-wider"
                >
                  {t('gradingInspector.feedback')}
                </label>
                {aiFeedbackText && (
                  <button
                    type="button"
                    onClick={() => onMergeAiFeedback(aiFeedbackText)}
                    title={t('gradingInspector.insertAiTitle')}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--brand-text)] hover:underline"
                  >
                    <Sparkles className="w-3 h-3" />
                    {t('gradingInspector.insertAi')}
                  </button>
                )}
              </div>
              <textarea
                id="grading-feedback-textarea"
                ref={feedbackRef}
                rows={4}
                maxLength={MAX_FEEDBACK_LENGTH}
                value={feedback}
                onChange={(e) => onFeedbackChange(e.target.value)}
                placeholder={t('gradingInspector.feedbackPlaceholder')}
                className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 focus:bg-[var(--bg-surface)] focus:border-[var(--border-strong)] text-xs text-[var(--text-ink)] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/25 resize-y"
              />
            </section>

            {/* Quiet Disclosure for Secondary Actions (Override & Unrelease) */}
            <div className="pt-1">
              <button
                type="button"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink-2)]"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>{t('gradingInspector.advanced')}</span>
                <ChevronDown
                  className={`w-3 h-3 transition-transform ${moreOpen ? 'rotate-180' : ''}`}
                />
              </button>

              <AnimatedAccordion open={moreOpen}>
                <div className="mt-2.5 p-3 rounded-xl bg-[var(--bg-surface-2)]/60 border border-[var(--border-subtle)] space-y-3">
                  <form onSubmit={onSaveOverride} className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-[var(--text-ink-2)]">
                        {t('gradingInspector.overrideScore')}
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={assignment.points}
                        value={overrideScore}
                        onChange={(e) => onOverrideScoreChange(Number(e.target.value) || 0)}
                        className="w-16 px-2 py-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-mono text-xs text-right tabular-nums"
                      />
                    </div>
                    <input
                      required
                      value={overrideReason}
                      onChange={(e) => onOverrideReasonChange(e.target.value)}
                      placeholder={t('gradingInspector.overrideReasonPlaceholder')}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                    />
                    <button
                      type="submit"
                      className="w-full py-1.5 rounded-lg text-[11px] font-semibold border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
                    >
                      {t('gradingInspector.applyOverride')}
                    </button>
                  </form>

                  {submission.released && (
                    <div className="pt-2.5 border-t border-[var(--border-subtle)]">
                      <button
                        type="button"
                        disabled={unreleaseBusy || publishing}
                        onClick={onUnrelease}
                        className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-semibold text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] disabled:opacity-45 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        {unreleaseBusy ? t('gradingInspector.withdrawing') : t('gradingInspector.withdrawGrade')}
                      </button>
                    </div>
                  )}
                </div>
              </AnimatedAccordion>
            </div>
          </>
        )}

        {activeTab === 'ai_draft' && (
          <AiDraftReviewPanel
            submission={submission}
            assignment={assignment}
            aiBusy={aiBusy}
            reviewBusy={reviewBusy}
            activeFindingId={activeMarkId}
            onSelectFinding={onSelectMark}
            onGenerateDraft={onGenerateAiDraft}
            onReviewFinding={onReviewAiFinding}
            onApplyApprovedFeedback={onMergeAiFeedback}
            onFlagMissedError={onFlagMissedError}
          />
        )}

        {activeTab === 'history' && (
          <GradeHistoryPanel submissionId={submission.id} refreshKey={historyRefreshKey} />
        )}
      </div>

      {/* Serene Sticky Footer (2 crisp buttons + quiet single-line lock hint if needed) */}
      <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 space-y-2">
        {publishDisabledReason && (
          <p
            title={localizeMessage(publishDisabledReason)}
            className="flex items-center gap-1.5 text-[11px] text-[var(--text-ink-3)] truncate"
          >
            <Lock className="w-3 h-3 text-[var(--semantic-warning)] shrink-0" aria-hidden="true" />
            <span className="truncate">{localizeMessage(publishDisabledReason)}</span>
          </p>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={
              savingDraft || publishing || !draftScoreValidation.ok || releasedDraftBlocked
            }
            title={t('gradingInspector.saveDraftTitle')}
            onClick={onSaveDraft}
            className="tactile-press inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)] disabled:opacity-40 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            {savingDraft ? '...' : t('gradingInspector.save')}
          </button>

          <button
            type="button"
            disabled={!canPublish}
            onClick={() => onRequestPublish(submission.released ? 'republish' : 'publish')}
            className={`tactile-press flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors disabled:opacity-40 whitespace-nowrap ${
              submission.released
                ? 'bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white'
                : 'bg-[var(--semantic-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] text-[var(--on-success-solid)]'
            }`}
          >
            {canPublish ? (
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {publishing
              ? '...'
              : submission.released
              ? t('gradingInspector.republish')
              : t('gradingInspector.publish')}
          </button>
        </div>
      </div>
    </div>
  );
};
