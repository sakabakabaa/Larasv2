import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { AnnotationSeverity, Assignment, RubricCriterion, Submission } from '../../types/lms';
import { segmentTextWithAnnotations } from '../../shared/submissionRevisions';
import { useI18n } from '../../i18n';
import { AnimatedAccordion } from '../motion';
import { FilePreviewBody, type FilePreviewTarget } from '../preview/FilePreviewBody';

const MARK_CLASS: Record<AnnotationSeverity, string> = {
  major: 'bg-[color-mix(in_srgb,var(--semantic-danger)_22%,transparent)] border-[var(--semantic-danger)]',
  minor: 'bg-amber-300/50 border-amber-500',
  positive: 'bg-[var(--semantic-success-tint)] border-[var(--semantic-success)]',
};
const MARK_LABEL = {
  major: 'aiReview.severity.major',
  minor: 'aiReview.severity.minor',
  positive: 'aiReview.severity.positive',
} as const;

/** Rubric titles often carry a long explanation behind the name. */
const shortTitle = (title: string) => title.split(/[:(]/)[0].trim() || title;

/** Level points are the top of a level's range, so 23 of 25 belongs to the 25-point level. */
function levelReached(criterion: RubricCriterion, earned: number) {
  const levels = [...criterion.levels].sort((a, b) => a.points - b.points);
  return levels.find((level) => level.points >= earned) ?? levels[levels.length - 1];
}

const CARD = 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden';

const Criterion: React.FC<{ criterion: RubricCriterion; earned: number; judgedAgainst?: string[] }> = ({
  criterion,
  earned,
  judgedAgainst,
}) => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const level = levelReached(criterion, earned);
  const percent = criterion.maxPoints > 0 ? Math.min(100, (earned / criterion.maxPoints) * 100) : 0;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        title={criterion.title}
        onClick={() => setOpen((v) => !v)}
        className="w-full text-left group"
      >
        <span className="flex justify-between gap-3 text-[13px] text-[var(--text-ink)]">
          <span className="group-hover:text-[var(--brand-text)]">{shortTitle(criterion.title)}</span>
          <span className="font-medium tabular-nums whitespace-nowrap">
            {earned} <span className="font-normal text-[var(--text-ink-3)]">/ {criterion.maxPoints}</span>
          </span>
        </span>
        <span className="block h-1 mt-2 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
          <span className="block h-full rounded-full bg-[var(--text-ink)]" style={{ width: `${percent}%` }} />
        </span>
      </button>
      <AnimatedAccordion open={open}>
        <div className="pt-2.5 space-y-1 text-[13px] leading-relaxed text-[var(--text-ink-2)]">
          {level?.description && <p>{level.description.replace(/^\s*\d+\s*[-–]\s*\d+\s*:\s*/, '')}</p>}
          {judgedAgainst && judgedAgainst.length > 0 && (
            <p className="text-xs text-[var(--text-ink-3)]">
              {t('contextMatrix.student.judgedAgainst')}: {judgedAgainst.join(', ')}
            </p>
          )}
        </div>
      </AnimatedAccordion>
    </div>
  );
};

/** One collapsible line under the result. */
const Row: React.FC<{
  title: string;
  hint?: string;
  defaultOpen?: boolean;
  /** Goes straight to another screen instead of opening here. */
  onClick?: () => void;
  children?: React.ReactNode;
}> = ({ title, hint, defaultOpen = false, onClick, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  const Icon = onClick ? ChevronRight : ChevronDown;
  return (
    <div>
      <button
        type="button"
        aria-expanded={onClick ? undefined : open}
        onClick={onClick ?? (() => setOpen((v) => !v))}
        className="w-full px-5 py-4 flex items-center gap-3 text-left hover:bg-[var(--bg-surface-2)]/60 transition-colors"
      >
        <span className="flex-1 text-sm font-medium text-[var(--text-ink)]">{title}</span>
        {hint && <span className="text-[13px] text-[var(--text-ink-3)]">{hint}</span>}
        <Icon
          className={`w-4 h-4 shrink-0 text-[var(--text-ink-3)] transition-transform ${!onClick && open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {!onClick && (
        <AnimatedAccordion open={open}>
          <div className="px-5 pb-5 pt-1">{children}</div>
        </AnimatedAccordion>
      )}
    </div>
  );
};

/** The student's own text with the lecturer's marks, and the short notes that belong to them. */
const MarkedAnswer: React.FC<{ text: string; submission: Submission }> = ({ text, submission }) => {
  const { t } = useI18n();
  const [active, setActive] = useState<string | null>(null);
  const segments = segmentTextWithAnnotations(text, submission.annotations);
  const inText = segments.flatMap((seg) => (seg.annotation ? [seg.annotation] : []));
  // Marks are numbered in reading order; a mark without a note needs no number.
  const notes = [...inText, ...submission.annotations.filter((ann) => !inText.includes(ann))].filter((ann) =>
    ann.comment.trim()
  );
  const numberOf = (id: string) => notes.findIndex((ann) => ann.id === id) + 1;

  return (
    <>
      <div className="text-base leading-[1.95] text-[var(--text-ink)] whitespace-pre-wrap break-words">
        {segments.map((seg, idx) => {
          const mark = seg.annotation;
          if (!mark) {
            // Transcripts of scans carry "=== B. TEXT ===" lines between the parts.
            return seg.text.split(/^[ \t]*===[ \t]*(.+?)[ \t]*===[ \t]*\n?/m).map((part, i) =>
              i % 2 === 1 ? (
                <span key={`${idx}-${i}`} className="block text-xs font-medium text-[var(--text-ink-3)]">
                  {part}
                </span>
              ) : (
                <React.Fragment key={`${idx}-${i}`}>{part}</React.Fragment>
              )
            );
          }
          const number = numberOf(mark.id);
          const severity = mark.severity ?? 'minor';
          const className = `rounded-sm px-0.5 border-b-2 text-[var(--text-ink)] ${MARK_CLASS[severity]}`;
          if (!number) {
            return (
              <mark key={idx} title={t(MARK_LABEL[severity])} className={className}>
                {seg.text}
              </mark>
            );
          }
          return (
            <mark
              key={idx}
              role="button"
              tabIndex={0}
              aria-pressed={active === mark.id}
              title={t(MARK_LABEL[severity])}
              onClick={() => setActive(active === mark.id ? null : mark.id)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return;
                e.preventDefault();
                setActive(active === mark.id ? null : mark.id);
              }}
              className={`${className} cursor-pointer ${active === mark.id ? 'outline-2 outline-[var(--text-ink)]' : ''}`}
            >
              {seg.text}
              <sup className="ml-0.5 text-[10px] font-semibold leading-none">{number}</sup>
            </mark>
          );
        })}
      </div>
      {notes.length > 0 && (
        <ol className="mt-4 pt-3.5 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-x-3.5 gap-y-1 text-[13px]">
          {notes.map((note, idx) => (
            <li
              key={note.id}
              className={`flex items-start gap-2.5 px-1.5 py-1 rounded-md ${active === note.id ? 'bg-[var(--bg-surface-3)]' : ''}`}
            >
              <span
                className={`min-w-5 h-5 px-1 rounded text-[11px] font-semibold flex items-center justify-center text-[var(--text-ink)] shrink-0 ${MARK_CLASS[note.severity ?? 'minor']}`}
              >
                {idx + 1}
              </span>
              <span className="min-w-0 break-words text-[var(--text-ink-2)]">
                {!inText.includes(note) && note.quote && (
                  <span className="text-[var(--text-ink)]">&ldquo;{note.quote}&rdquo; </span>
                )}
                {note.comment}
              </span>
            </li>
          ))}
        </ol>
      )}
    </>
  );
};

export interface GradedTaskViewProps {
  assignment: Assignment;
  submission: Submission;
  courseCode: string;
  score: number;
  /** The student's answer as plain text; marks are placed in it. */
  answerText: string;
  lecturerName?: string;
  /** Celebration for a perfect score. */
  celebration?: React.ReactNode;
  banner?: React.ReactNode;
  /** Question blocks with their results, for tasks answered on screen. */
  questions?: React.ReactNode;
  brief?: React.ReactNode;
  history?: React.ReactNode;
  attemptsLeft: number;
  /** Starts a new try in the task's own question blocks. */
  onImprove?: () => void;
  /** Form for a new try, for tasks without question blocks. */
  improveForm?: React.ReactNode;
  improveOpen?: boolean;
}

/** What a student sees once a grade is out: score, own work with marks, lecturer's words, criteria. */
export const GradedTaskView: React.FC<GradedTaskViewProps> = ({
  assignment,
  submission,
  courseCode,
  score,
  answerText,
  lecturerName,
  celebration,
  banner,
  questions,
  brief,
  history,
  attemptsLeft,
  onImprove,
  improveForm,
  improveOpen,
}) => {
  const { t, locale } = useI18n();
  const { id: submissionId, attachmentName, annotations } = submission;
  const hasMarks = annotations.length > 0;
  // The text behind a scan is only a transcript: without marks the paper itself says it all.
  const showText =
    Boolean(answerText.trim()) &&
    (hasMarks || (!questions && !(attachmentName && submission.submissionMode === 'paper_scan')));
  const [view, setView] = useState<'text' | 'file'>('text');
  const showFile = Boolean(attachmentName) && (!showText || view === 'file');

  const fileTarget = useMemo<FilePreviewTarget | null>(
    () =>
      attachmentName
        ? { kind: 'submission', submissionId, fileName: attachmentName, fallbackText: answerText }
        : null,
    [attachmentName, submissionId, answerText]
  );

  const scored = assignment.rubric.filter((crit) => submission.rubricScores?.[crit.id] !== undefined);
  const feedback = submission.feedback?.trim();
  const hasAnswer = showText || Boolean(attachmentName);
  const hasAside = Boolean(feedback) || scored.length > 0;
  const submittedAt = submission.submittedAt ? new Date(submission.submittedAt) : null;
  const handedIn =
    submittedAt && !Number.isNaN(submittedAt.getTime())
      ? submittedAt.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
      : null;

  return (
    <div className="space-y-5">
      {celebration}
      <header className="flex items-end justify-between gap-5">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-[22px] leading-snug font-semibold tracking-tight text-[var(--text-ink)] break-words">
            {assignment.title}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-ink-3)]">
            {courseCode}
            {handedIn && ` · ${t('gradedTask.handedIn', { date: handedIn })}`}
          </p>
        </div>
        <p className="flex items-baseline gap-2 whitespace-nowrap tabular-nums shrink-0">
          <span className="text-[42px] sm:text-[52px] leading-none font-semibold tracking-tighter text-[var(--text-ink)]">
            {score}
          </span>
          <span className="text-lg text-[var(--text-ink-3)]">/ {assignment.points}</span>
        </p>
      </header>

      {banner}

      {(hasAnswer || hasAside) && (
        <section
          aria-label={t('gradedTask.result')}
          className={`${CARD} ${hasAnswer && hasAside ? 'grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_260px]' : ''}`}
        >
          {hasAnswer && (
            <div className="p-4 sm:px-6 sm:py-5 min-w-0">
              <div className="flex items-center justify-between gap-3 mb-3.5">
                <h2 className="text-sm font-semibold text-[var(--text-ink)]">
                  {t(showText ? 'gradedTask.yourAnswer' : 'gradedTask.yourPaper')}
                </h2>
                {showText && attachmentName && (
                  <div className="flex p-0.5 rounded-lg bg-[var(--bg-surface-3)]">
                    {(['text', 'file'] as const).map((tab) => (
                      <button
                        key={tab}
                        type="button"
                        aria-pressed={view === tab}
                        onClick={() => setView(tab)}
                        className={`px-2.5 py-1 rounded-md text-[13px] whitespace-nowrap ${
                          view === tab
                            ? 'bg-[var(--bg-surface)] font-medium text-[var(--text-ink)]'
                            : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                        }`}
                      >
                        {t(
                          tab === 'file'
                            ? 'gradedTask.yourPaper'
                            : hasMarks
                            ? 'gradedTask.withMarks'
                            : 'gradedTask.yourText'
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {showFile && fileTarget ? (
                <FilePreviewBody target={fileTarget} compact keyboardEnabled={false} />
              ) : (
                <MarkedAnswer text={answerText} submission={submission} />
              )}
            </div>
          )}
          {hasAside && (
            <aside
              className={`p-4 sm:p-5 space-y-4 ${
                hasAnswer ? 'border-t md:border-t-0 md:border-l border-[var(--border-subtle)]' : ''
              }`}
            >
              {feedback && (
                <div className={scored.length > 0 ? 'pb-4 border-b border-[var(--border-subtle)]' : ''}>
                  <p className="text-[15px] font-medium leading-relaxed text-[var(--text-ink)] whitespace-pre-line break-words">
                    {feedback}
                  </p>
                  {lecturerName && <p className="mt-1 text-[13px] text-[var(--text-ink-3)]">{lecturerName}</p>}
                </div>
              )}
              {scored.map((crit) => (
                <Criterion
                  key={crit.id}
                  criterion={crit}
                  earned={submission.rubricScores![crit.id]}
                  judgedAgainst={submission.studentJudgedAgainst?.[crit.id]}
                />
              ))}
            </aside>
          )}
        </section>
      )}

      {questions}

      {(attemptsLeft > 0 || brief || history) && (
        <section className={`${CARD} divide-y divide-[var(--border-subtle)]`}>
          {attemptsLeft > 0 && (
            <Row
              title={t('gradedTask.improve')}
              hint={t(attemptsLeft === 1 ? 'gradedTask.triesLeft_one' : 'gradedTask.triesLeft_other', {
                count: attemptsLeft,
              })}
              onClick={onImprove}
              defaultOpen={improveOpen}
            >
              {improveForm}
            </Row>
          )}
          {brief && <Row title={t('gradedTask.theTask')}>{brief}</Row>}
          {history && <Row title={t('gradedTask.earlierTries')}>{history}</Row>}
        </section>
      )}
    </div>
  );
};
