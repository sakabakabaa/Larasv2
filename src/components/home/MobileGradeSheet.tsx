import React, { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { Minus, Plus, X } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { generateRequestId, type ApiError } from '../../data/api';
import type { Result } from '../../data/api/types';
import { useI18n } from '../../i18n';
import {
  checkSubmissionPublishReadiness,
  describeGradingMessage,
  MAX_FEEDBACK_LENGTH,
} from '../../shared/gradingRules';
import {
  getQuickGradeEligibility,
  sortQuickGradeQueue,
  type QuickGradeEligibility,
} from '../../shared/mobileHome';
import type { Assignment, Submission } from '../../types/lms';
import { AiCommentHint } from '../grading/AiCommentHint';
import { aiPartOfFeedback } from '../../shared/aiComments';

/** Responses longer than this get a hint to finish reading on desktop. */
const LONG_RESPONSE_CHARS = 1500;

type Notice = 'published' | 'saved' | null;

/** Raw text of each score input, so the lecturer can type, clear and step freely. */
type ScoreInputs = Record<string, string>;

function parseScore(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function stepScore(raw: string | undefined, delta: number, max: number): string {
  const current = parseScore(raw) ?? 0;
  const next = Math.min(max, Math.max(0, Math.trunc(current) + delta));
  return String(next);
}

function isWholeInRange(value: number | null, max: number): boolean {
  return value !== null && Number.isInteger(value) && value >= 0 && value <= max;
}

interface StepperProps {
  label: string;
  value: string;
  max: number;
  decreaseLabel: string;
  increaseLabel: string;
  onChange: (value: string) => void;
}

const Stepper: React.FC<StepperProps> = ({
  label,
  value,
  max,
  decreaseLabel,
  increaseLabel,
  onChange,
}) => (
  <div className="flex items-center gap-2">
    <button
      type="button"
      aria-label={decreaseLabel}
      onClick={() => onChange(stepScore(value, -1, max))}
      className="min-h-[44px] min-w-[44px] rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-ink)] flex items-center justify-center active:scale-[0.97]"
    >
      <Minus className="h-4 w-4" aria-hidden="true" />
    </button>
    <input
      type="number"
      inputMode="numeric"
      min={0}
      max={max}
      step={1}
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="min-h-[44px] w-16 rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-center text-base font-semibold font-mono-tabular text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
    />
    <button
      type="button"
      aria-label={increaseLabel}
      onClick={() => onChange(stepScore(value, 1, max))}
      className="min-h-[44px] min-w-[44px] rounded-[14px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-ink)] flex items-center justify-center active:scale-[0.97]"
    >
      <Plus className="h-4 w-4" aria-hidden="true" />
    </button>
  </div>
);

interface GradeItemProps {
  submission: Submission;
  assignment: Assignment;
  eligibility: QuickGradeEligibility;
  studentName: string;
  courseCode: string;
  notice: Notice;
  onGrade: (
    score: number,
    rubricScores: Record<string, number>,
    feedback: string,
    releaseNow: boolean
  ) => Promise<Result<void>>;
  onAdvance: (notice: Exclude<Notice, null>) => void;
  onSkip: () => void;
}

/**
 * One submission. Renders a scroll region and a sticky footer as direct children
 * of the sheet's flex column, so the action bar stays visible with the keyboard open.
 * Remounted per submission (keyed by id), so form state resets on advance.
 */
const GradeItem: React.FC<GradeItemProps> = ({
  submission,
  assignment,
  eligibility,
  studentName,
  courseCode,
  notice,
  onGrade,
  onAdvance,
  onSkip,
}) => {
  const { t, formatDateTime } = useI18n();
  const rubric = Array.isArray(assignment.rubric) ? assignment.rubric : [];
  const hasRubric = rubric.length > 0;
  const suggestedScore = submission.aiDraft?.suggestedScore;

  const responseText = submission.textResponse || submission.attachmentText || '';
  const [showAll, setShowAll] = useState(false);

  // Saved score wins over the AI suggestion, so a half-finished draft is not blanked.
  const [singleScore, setSingleScore] = useState<string>(() => {
    const initial = submission.score ?? suggestedScore;
    return initial === undefined || initial === null ? '' : String(initial);
  });
  const [criterionScores, setCriterionScores] = useState<ScoreInputs>(() => {
    const init: ScoreInputs = {};
    for (const criterion of rubric) {
      const existing = submission.rubricScores?.[criterion.id];
      if (typeof existing === 'number' && Number.isFinite(existing)) {
        init[criterion.id] = String(existing);
      }
    }
    return init;
  });
  const [feedback, setFeedback] = useState<string>(
    () => submission.feedback || submission.aiDraft?.summaryFeedback || ''
  );
  const [busy, setBusy] = useState<'publish' | 'save' | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  // Score entries: one per criterion, or the single overall score.
  const entries = hasRubric
    ? rubric.map((c) => ({ raw: criterionScores[c.id], max: c.maxPoints }))
    : [{ raw: singleScore, max: assignment.points }];
  const parsedEntries = entries.map((e) => parseScore(e.raw));
  const scoreComplete = parsedEntries.every((v) => v !== null);
  const entriesValid = entries.every((e, i) => isWholeInRange(parsedEntries[i], e.max));
  const canSave = scoreComplete && entriesValid && busy === null;

  const total: number | null = hasRubric
    ? parsedEntries.reduce<number>((sum, v) => sum + (v ?? 0), 0)
    : parsedEntries[0];

  const rubricPayload: Record<string, number> = {};
  if (hasRubric) {
    rubric.forEach((c, i) => {
      const v = parsedEntries[i];
      if (v !== null) rubricPayload[c.id] = v;
    });
  }

  // Publish gate: the intended score and rubric go into a copy, as GradingQueueView does.
  const readiness = eligibility.eligible
    ? checkSubmissionPublishReadiness({
        submission: { ...submission, score: total, rubricScores: rubricPayload },
        assignment: {
          points: assignment.points,
          rubric,
          updatedAt: assignment.updatedAt,
          rubricHash: assignment.rubricHash,
        },
      })
    : null;
  const canPublish = canSave && readiness !== null && readiness.ready;

  let blockedLine: string | null = null;
  if (readiness && !readiness.ready) {
    const first = readiness.reasons[0];
    const match = first ? describeGradingMessage(first) : null;
    blockedLine = match
      ? t(`grading.issue.${match.code}`, match.params)
      : first ?? t('mobileHome.quickGrade.publishBlocked');
  }

  const submit = async (releaseNow: boolean) => {
    if (busy || total === null) return;
    setBusy(releaseNow ? 'publish' : 'save');
    setError(null);
    const result = await onGrade(total, rubricPayload, feedback, releaseNow);
    setBusy(null);
    if (result.ok) {
      onAdvance(releaseNow ? 'published' : 'saved');
    } else {
      setError(result.error);
    }
  };

  const submittedText = submission.submittedAt
    ? t('mobileHome.quickGrade.submittedAt', {
        time: formatDateTime(submission.submittedAt, {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }),
      })
    : null;

  const reasonText = eligibility.reason
    ? t(`mobileHome.quickGrade.notEligible.${eligibility.reason}`)
    : null;

  return (
    <>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-4 space-y-4">
        {/* Who and what */}
        <section className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-[var(--text-ink)] tracking-tight">{studentName}</h3>
            {submission.isLate && (
              <span className="rounded-full bg-[var(--semantic-warning-tint)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--semantic-warning)]">
                {t('mobileHome.quickGrade.late')}
              </span>
            )}
          </div>
          <p className="text-xs font-medium text-[var(--text-ink-3)]">
            {assignment.title} · <span className="font-mono-tabular">{courseCode}</span>
          </p>
          {submittedText && <p className="text-xs text-[var(--text-ink-3)]">{submittedText}</p>}
        </section>

        {/* Response, read only */}
        <section className="space-y-2">
          <h4 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
            {t('mobileHome.quickGrade.response')}
          </h4>
          <div className="rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3 space-y-2">
            {responseText ? (
              <p
                className={`text-sm leading-relaxed whitespace-pre-wrap break-words text-[var(--text-ink)] ${
                  showAll ? '' : 'line-clamp-8'
                }`}
              >
                {responseText}
              </p>
            ) : (
              <p className="text-sm text-[var(--text-ink-3)]">{t('mobileHome.quickGrade.noResponse')}</p>
            )}
            {responseText.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                className="min-h-[44px] px-1 text-xs font-semibold text-[var(--brand-text)]"
              >
                {showAll ? t('mobileHome.quickGrade.showLess') : t('mobileHome.quickGrade.showAll')}
              </button>
            )}
          </div>
          {responseText.length > LONG_RESPONSE_CHARS && (
            <p className="text-xs text-[var(--text-ink-3)]">{t('mobileHome.quickGrade.longResponse')}</p>
          )}
        </section>

        {!eligibility.eligible ? (
          <p className="rounded-[16px] bg-[var(--bg-surface-2)] px-3 py-3 text-sm text-[var(--text-ink-2)]">
            {reasonText}
          </p>
        ) : (
          <>
            {/* Score */}
            <section className="rounded-[20px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-3">
              <h4 className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
                {t('mobileHome.quickGrade.score')}
              </h4>
              {hasRubric ? (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {rubric.map((criterion) => (
                    <div
                      key={criterion.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <span className="min-w-0 flex-1 text-sm font-medium text-[var(--text-ink)]">
                        {criterion.title}{' '}
                        <span className="font-mono-tabular text-[var(--text-ink-3)]">
                          / {criterion.maxPoints}
                        </span>
                      </span>
                      <Stepper
                        label={`${criterion.title}: ${t('mobileHome.quickGrade.score')}`}
                        value={criterionScores[criterion.id] ?? ''}
                        max={criterion.maxPoints}
                        decreaseLabel={t('mobileHome.quickGrade.decreaseScore')}
                        increaseLabel={t('mobileHome.quickGrade.increaseScore')}
                        onChange={(value) => {
                          setError(null);
                          setCriterionScores((prev) => ({ ...prev, [criterion.id]: value }));
                        }}
                      />
                    </div>
                  ))}
                  <p className="pt-2.5 text-sm font-semibold font-mono-tabular text-[var(--text-ink)]">
                    {t('mobileHome.quickGrade.total', {
                      score: scoreComplete && total !== null ? total : '—',
                      points: assignment.points,
                    })}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <Stepper
                      label={t('mobileHome.quickGrade.score')}
                      value={singleScore}
                      max={assignment.points}
                      decreaseLabel={t('mobileHome.quickGrade.decreaseScore')}
                      increaseLabel={t('mobileHome.quickGrade.increaseScore')}
                      onChange={(value) => {
                        setError(null);
                        setSingleScore(value);
                      }}
                    />
                    <span className="font-mono-tabular text-sm text-[var(--text-ink-3)]">
                      / {assignment.points}
                    </span>
                  </div>
                  {suggestedScore !== undefined && (
                    <p className="text-xs font-medium text-[var(--text-ink-3)]">
                      {t('mobileHome.quickGrade.aiSuggested', { score: suggestedScore })}
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Feedback */}
            <section className="space-y-2">
              <label
                htmlFor={`quick-grade-feedback-${submission.id}`}
                className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]"
              >
                {t('mobileHome.quickGrade.feedback')}
              </label>
              <textarea
                id={`quick-grade-feedback-${submission.id}`}
                value={feedback}
                maxLength={MAX_FEEDBACK_LENGTH}
                rows={4}
                onChange={(e) => {
                  setError(null);
                  setFeedback(e.target.value);
                }}
                className="w-full min-h-[112px] rounded-[16px] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 text-base text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
              />
              <AiCommentHint
                aiText={aiPartOfFeedback(feedback, submission, [submission.aiDraft])}
                submission={submission}
                feedback={feedback}
              />
            </section>
          </>
        )}
      </div>

      {/* Sticky action bar: last child of the sheet's flex column. */}
      <footer className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 pt-2.5 pb-[env(safe-area-inset-bottom)]">
        <div className="space-y-2 pb-2.5">
          {error ? (
            <p role="alert" className="text-xs font-medium text-[var(--semantic-danger)]">
              {error.message}
            </p>
          ) : eligibility.eligible && blockedLine ? (
            <p className="line-clamp-2 text-xs font-medium text-[var(--text-ink-3)]">{blockedLine}</p>
          ) : notice ? (
            <p aria-live="polite" className="text-xs font-medium text-[var(--semantic-success)]">
              {notice === 'published' ? t('mobileHome.quickGrade.published') : t('mobileHome.quickGrade.saved')}
            </p>
          ) : null}

          {eligibility.eligible ? (
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!canSave || busy !== null}
                onClick={() => submit(false)}
                className="flex-1 min-h-[44px] rounded-[16px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-semibold leading-tight text-[var(--text-ink)] disabled:opacity-50"
              >
                {t('mobileHome.quickGrade.saveLater')}
              </button>
              <button
                type="button"
                disabled={!canPublish || busy !== null}
                onClick={() => submit(true)}
                className="flex-[1.4] min-h-[44px] rounded-[16px] bg-[var(--brand-action)] px-3 py-1.5 text-sm font-semibold leading-tight text-white shadow-[0_6px_16px_rgba(37,99,235,0.28)] disabled:opacity-50 disabled:shadow-none"
              >
                {t('mobileHome.quickGrade.publishNext')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSkip}
              className="w-full min-h-[44px] rounded-[16px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-5 text-sm font-semibold text-[var(--text-ink)]"
            >
              {t('common.next')}
            </button>
          )}
        </div>
      </footer>
    </>
  );
};

export const MobileGradeSheet: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { t } = useI18n();
  const titleId = useId();
  const { getNeedsGradingQueue, assignments, courses, students, gradeSubmission, navigate } = useLMS();

  const assignmentById = new Map(assignments.map((a) => [a.id, a]));
  const courseById = new Map(courses.map((c) => [c.id, c]));
  const studentById = new Map(students.map((s) => [s.id, s]));

  // Snapshot of the queue at open time, so items do not reorder while grading.
  const [queueIds] = useState<string[]>(() => {
    const items = getNeedsGradingQueue().flatMap((submission) => {
      const assignment = assignments.find((a) => a.id === submission.assignmentId);
      if (!assignment) return [];
      const eligibility = getQuickGradeEligibility({ submission, assignment });
      return [
        {
          id: submission.id,
          eligible: eligibility.eligible,
          submittedAt: submission.submittedAt ?? null,
        },
      ];
    });
    return sortQuickGradeQueue(items).map((item) => item.id);
  });

  const [position, setPosition] = useState(0);
  // Items the lecturer has moved past in this session (published, saved or skipped).
  const [handled, setHandled] = useState(0);
  const [notice, setNotice] = useState<Notice>(null);

  const liveById = new Map(getNeedsGradingQueue().map((s) => [s.id, s]));
  const isLive = (id: string) => {
    const submission = liveById.get(id);
    return !!submission && assignmentById.has(submission.assignmentId);
  };

  // Skip items graded or removed elsewhere while the sheet was open.
  let index = position;
  while (index < queueIds.length && !isLive(queueIds[index])) index += 1;

  const done = index >= queueIds.length;
  // M = handled this session + still to do (live items from the current one onward).
  // N = handled + 1 (the current item). Progress bar and header both use these.
  const remaining = done ? 0 : queueIds.slice(index).filter(isLive).length;
  const total = handled + remaining;
  const current = done ? undefined : liveById.get(queueIds[index]);
  const currentAssignment = current ? assignmentById.get(current.assignmentId) : undefined;
  const currentEligibility =
    current && currentAssignment
      ? getQuickGradeEligibility({ submission: current, assignment: currentAssignment })
      : undefined;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const advance = (kind: Exclude<Notice, null>) => {
    setNotice(kind);
    setPosition(index + 1);
    setHandled((count) => count + 1);
  };

  const skip = () => {
    setNotice(null);
    setPosition(index + 1);
    setHandled((count) => count + 1);
  };

  const openFullGrader = () => {
    if (!current) return;
    navigate({
      view: 'tugas',
      tab: 'perlu_dinilai',
      courseId: current.courseId,
      assignmentId: current.assignmentId,
      submissionId: current.id,
    });
    onClose();
  };

  const body = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="lg:hidden fixed inset-0 z-[60] flex flex-col bg-[var(--bg-canvas)]"
    >
      <header className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 pt-[max(12px,env(safe-area-inset-top))] pb-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id={titleId} className="min-w-0 text-sm font-bold text-[var(--text-ink)]">
            {t('mobileHome.quickGrade.title')}
            {total > 0 && !done && (
              <span className="ml-2 font-mono-tabular font-semibold text-[var(--text-ink-3)]">
                {t('mobileHome.quickGrade.progress', { current: handled + 1, total })}
              </span>
            )}
          </h2>
          <div className="flex shrink-0 items-center gap-1">
            {current && (
              <button
                type="button"
                onClick={openFullGrader}
                className="min-h-[44px] whitespace-nowrap px-2 text-xs font-semibold text-[var(--brand-text)]"
              >
                {t('mobileHome.openFullGrader')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="min-h-[44px] min-w-[44px] -mr-2 rounded-full text-[var(--text-ink-2)] flex items-center justify-center"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-3)]">
          <div
            className="h-full rounded-full bg-[var(--brand-action)] transition-[width] duration-300"
            style={{ width: `${total === 0 ? 100 : Math.round((handled / total) * 100)}%` }}
          />
        </div>
      </header>

      {done || !current || !currentAssignment || !currentEligibility ? (
        <>
          <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 flex flex-col items-center justify-center text-center">
            <p className="text-lg font-bold text-[var(--text-ink)] tracking-tight">
              {t('mobileHome.quickGrade.allDone')}
            </p>
            {notice && (
              <p aria-live="polite" className="mt-2 text-sm text-[var(--text-ink-3)]">
                {notice === 'published' ? t('mobileHome.quickGrade.published') : t('mobileHome.quickGrade.saved')}
              </p>
            )}
          </div>
          <footer className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 pt-3 pb-[env(safe-area-inset-bottom)]">
            <div className="pb-3">
              <button
                type="button"
                onClick={onClose}
                className="w-full min-h-[44px] rounded-[16px] bg-[var(--brand-action)] px-5 text-sm font-semibold text-white"
              >
                {t('common.close')}
              </button>
            </div>
          </footer>
        </>
      ) : (
        <GradeItem
          key={current.id}
          submission={current}
          assignment={currentAssignment}
          eligibility={currentEligibility}
          studentName={studentById.get(current.studentId)?.name ?? ''}
          courseCode={courseById.get(current.courseId)?.code ?? ''}
          notice={notice}
          onGrade={(score, rubricScores, feedback, releaseNow) =>
            gradeSubmission(current.id, score, rubricScores, feedback, releaseNow, generateRequestId())
          }
          onAdvance={advance}
          onSkip={skip}
        />
      )}
    </div>
  );

  return createPortal(body, document.body);
};
