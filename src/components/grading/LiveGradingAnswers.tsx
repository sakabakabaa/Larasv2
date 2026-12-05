import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Info,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { useT, type TKey } from '../../i18n';
import type {
  ClosedTokenLineVerdict,
  LiveAnswerActivity,
  LiveAnswerCard,
  LiveAnswerCardsResult,
  LiveAnswerValue,
} from '../../shared/liveAnswerCards';
import type {
  AIDraftEvaluation,
  AnnotationSeverity,
  BatchAiConfidenceLevel,
  BatchAiReviewFlag,
  LiveAnswerOverride,
  LiveAttemptAiDraftMap,
  LiveAttemptAnnotations,
  TextAnnotation,
} from '../../types/lms';
import {
  buildLiveElementScriptMarks,
  isUsableLiveElementAiDraft,
  type LiveAnswerAiEligibility,
} from '../../shared/liveAiGrading';
import { countDraftFindings } from '../../shared/gradingRules';
import { StatusPill } from '../workspace';
import { MarkedAnswerScript } from './MarkedAnswerScript';
import { StudentMediaPreview } from './StudentMediaPreview';

function formatValueInline(value: LiveAnswerValue | null): string {
  if (value === null) return '';
  if (typeof value === 'string') return value;
  return value.map((item) => item ?? '—').join(' · ');
}

function normalizeForDupCheck(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function ResponseBlock({ value }: { value: LiveAnswerValue }) {
  if (typeof value === 'string') {
    return (
      <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-[var(--text-ink)]">
        {value}
      </p>
    );
  }
  return (
    <ol className="list-decimal space-y-1 pl-5 text-[13.5px] leading-relaxed text-[var(--text-ink)]">
      {value.map((entry, idx) => (
        <li key={idx} className="whitespace-pre-wrap break-words">
          {entry ?? '—'}
        </li>
      ))}
    </ol>
  );
}

/**
 * Full-width prompt block clamped cleanly to 3 lines with a "Selengkapnya" / "Sembunyikan" toggle.
 * Always sits on its own full-width row beneath the item header—never squeezed beside chips.
 */
const ClampedPrompt: React.FC<{
  text: string;
  className?: string;
  /** Optional leading node (e.g. item number) rendered inline before the clamped text. */
  prefix?: React.ReactNode;
  /** `title` renders the item title in semibold ink instead of the muted prompt style. */
  variant?: 'prompt' | 'title';
}> = ({ text, className = '', prefix, variant = 'prompt' }) => {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const textRef = useRef<HTMLParagraphElement | null>(null);

  useEffect(() => {
    setExpanded(false);
  }, [text]);

  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    if (expanded) return;
    const check = () => {
      setOverflows(el.scrollHeight > el.clientHeight + 2);
    };
    check();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(check);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, [text, expanded]);

  if (!text.trim()) return null;

  const isTitle = variant === 'title';

  return (
    <div
      className={`w-full leading-relaxed ${
        isTitle ? 'text-[12.5px] font-semibold text-[var(--text-ink)]' : 'text-xs text-[var(--text-ink-2)]'
      } ${className}`}
    >
      <p
        ref={textRef}
        className={`whitespace-pre-wrap break-words ${expanded ? '' : 'line-clamp-3'}`}
      >
        {prefix}
        {text}
      </p>
      {(overflows || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 text-[11px] font-semibold text-[var(--brand-text)] hover:underline"
        >
          {expanded ? t('liveGrading.promptShowLess') : t('liveGrading.promptShowMore')}
        </button>
      )}
    </div>
  );
};

const ClosedListVerdictLines: React.FC<{
  lines: ClosedTokenLineVerdict[];
  compact?: boolean;
}> = ({ lines, compact = false }) => {
  const t = useT();
  return (
    <ul
      className={
        compact
          ? 'grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11.5px]'
          : 'space-y-1 text-[12px]'
      }
    >
      {lines.map((line) => (
        <li
          key={line.index}
          className={`flex items-baseline gap-1.5 rounded-lg px-2 py-1 border ${
            line.correct
              ? 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
              : 'border-[var(--semantic-danger)]/25 bg-[var(--semantic-danger-tint)]/25'
          }`}
        >
          <span
            className={`font-mono text-[10.5px] font-bold shrink-0 ${
              line.correct
                ? 'text-[var(--semantic-success)]'
                : line.student === null
                ? 'text-[var(--text-ink-3)]'
                : 'text-[var(--semantic-danger)]'
            }`}
          >
            {line.correct ? '✓' : line.student === null ? '–' : '✕'}
          </span>
          <span className="font-mono text-[10.5px] text-[var(--text-ink-3)] shrink-0">
            {line.index}.
          </span>
          {line.label && (
            <span className="text-[var(--text-ink-2)] break-words">
              {line.label}
              <span className="text-[var(--text-ink-3)] mx-1">/</span>
            </span>
          )}
          <span
            className={
              line.student !== null
                ? 'font-semibold text-[var(--text-ink)] break-words'
                : 'italic text-[var(--text-ink-3)]'
            }
          >
            {line.student ?? t('liveGrading.emptyAnswer')}
          </span>
          {!line.correct && (
            <span className="text-[11px] text-[var(--text-ink-3)] break-words">
              ({t('liveGrading.acceptedKey', { key: line.expected })})
            </span>
          )}
        </li>
      ))}
    </ul>
  );
};

interface OverrideButtonsProps {
  card: LiveAnswerCard;
  readOnly: boolean;
  onToggleOverride: (elementId: string, next: LiveAnswerOverride | null) => void;
}

const OverrideButtons: React.FC<OverrideButtonsProps> = ({
  card,
  readOnly,
  onToggleOverride,
}) => {
  const t = useT();
  if (readOnly) {
    return card.override ? (
      <span className="inline-flex items-center rounded-md bg-[var(--brand-tint)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--brand-text)]">
        {t('liveGrading.overrideBadge')}
      </span>
    ) : null;
  }

  const isCorrectOverride = card.override === 'correct';
  const isWrongOverride = card.override === 'wrong';

  return (
    <div className="inline-flex items-center gap-1 shrink-0">
      {card.override && (
        <span className="inline-flex items-center rounded-md bg-[var(--brand-tint)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--brand-text)] mr-0.5">
          {t('liveGrading.overrideBadge')}
        </span>
      )}
      <button
        type="button"
        aria-pressed={isCorrectOverride}
        onClick={() => onToggleOverride(card.id, isCorrectOverride ? null : 'correct')}
        title={isCorrectOverride ? t('liveGrading.clearOverride') : t('liveGrading.markCorrect')}
        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
          isCorrectOverride
            ? 'border-[var(--semantic-success)] bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:border-[var(--semantic-success)]/50 hover:text-[var(--semantic-success)]'
        }`}
      >
        <Check className="w-3 h-3" aria-hidden="true" />
        {t('liveGrading.overrideCorrect')}
      </button>
      <button
        type="button"
        aria-pressed={isWrongOverride}
        onClick={() => onToggleOverride(card.id, isWrongOverride ? null : 'wrong')}
        title={isWrongOverride ? t('liveGrading.clearOverride') : t('liveGrading.markWrong')}
        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
          isWrongOverride
            ? 'border-[var(--semantic-danger)] bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:border-[var(--semantic-danger)]/50 hover:text-[var(--semantic-danger)]'
        }`}
      >
        <X className="w-3 h-3" aria-hidden="true" />
        {t('liveGrading.overrideWrong')}
      </button>
    </div>
  );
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

function valueToPlainText(value: LiveAnswerValue | null): string {
  if (value === null) return '';
  if (typeof value === 'string') return value;
  return value.filter((v): v is string => Boolean(v && v.trim())).join('\n\n');
}

interface ClosedListNoKeyCardProps {
  card: LiveAnswerCard;
}

const ClosedListNoKeyCard: React.FC<ClosedListNoKeyCardProps> = ({ card }) => {
  const t = useT();
  const title = card.title || t('gradingStudio.live.question');
  const prompt = card.prompt && card.prompt !== card.title ? card.prompt : '';
  const rows = card.unkeyedClosedListRows ?? [];

  return (
    <article className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="px-4 py-3 space-y-2">
        <header className="space-y-1.5">
          <div className="flex flex-col items-start gap-1.5">
            <h4 className="min-w-0 text-[13px] font-semibold text-[var(--text-ink)] break-words">
              <span className="font-mono text-[var(--text-ink-3)] mr-1">{card.number}.</span>
              {title}
            </h4>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <StatusPill tone="neutral">{t('liveGrading.closedListNoKeyBadge')}</StatusPill>
            </div>
          </div>
          {prompt && <ClampedPrompt text={prompt} />}
        </header>

        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] overflow-hidden">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/65 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                <th className="py-1.5 px-3">{t('liveGrading.closedListItemCol')}</th>
                <th className="py-1.5 px-3 w-[38%]">{t('liveGrading.closedListAnswerCol')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]/60">
              {rows.map((row, idx) => (
                <tr key={`${row.index}-${idx}`}>
                  <td className="py-1.5 px-3 text-[var(--text-ink-2)] align-top break-words">
                    <span className="font-mono text-[11px] text-[var(--text-ink-3)] mr-1.5">
                      {row.index}.
                    </span>
                    <span>{row.item || '—'}</span>
                  </td>
                  <td className="py-1.5 px-3 font-semibold text-[var(--text-ink)] align-top break-words">
                    {row.answer}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </article>
  );
};

interface ManualAnswerCardProps {
  card: LiveAnswerCard;
  courseId?: string;
  readOnly: boolean;
  /** True when the attempt already has a stored score (renders informational view without manual-review warning chips). */
  historicalMode?: boolean;
  annotations?: TextAnnotation[];
  aiDraft?: AIDraftEvaluation;
  aiEligibility?: LiveAnswerAiEligibility;
  activeMarkId: string | null;
  onSelectMark?: (markId: string | null) => void;
  onAddAnnotation?: (
    elementId: string,
    quote: string,
    comment: string,
    severity: AnnotationSeverity
  ) => Promise<void>;
  onUpdateAnnotation?: (
    elementId: string,
    annotationId: string,
    payload: { quote?: string; comment?: string; severity?: AnnotationSeverity }
  ) => Promise<void>;
  onDeleteAnnotation?: (elementId: string, annotationId: string) => Promise<void>;
  onReviewAiFinding?: (
    elementId: string,
    payload: {
      action: 'approve' | 'edit' | 'reject';
      findingId: string;
      editedComment?: string;
    }
  ) => Promise<void>;
  onGenerateElementAi?: (elementId: string) => Promise<void>;
  aiBusy?: boolean;
  anyAiBusy?: boolean;
  reviewBusy?: boolean;
  onFocusFeedback?: () => void;
}

const ManualAnswerCard: React.FC<ManualAnswerCardProps> = ({
  card,
  courseId,
  readOnly,
  historicalMode = false,
  annotations,
  aiDraft,
  aiEligibility,
  activeMarkId,
  onSelectMark,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onReviewAiFinding,
  onGenerateElementAi,
  aiBusy = false,
  anyAiBusy = false,
  reviewBusy = false,
  onFocusFeedback,
}) => {
  const t = useT();
  const [rubricOpen, setRubricOpen] = useState(true);

  const title = card.title || t('gradingStudio.live.question');
  const prompt = card.prompt && card.prompt !== card.title ? card.prompt : '';
  const hasGuidance = Boolean(card.modelAnswer || card.rubric);
  const answerText = useMemo(() => valueToPlainText(card.answer), [card.answer]);
  const hasAnswerText = answerText.trim().length > 0;
  const isNoKey = card.manualReason === 'no_key';

  const usableDraft = isUsableLiveElementAiDraft(aiDraft) ? aiDraft : undefined;
  const marks = useMemo(
    () => buildLiveElementScriptMarks(annotations, usableDraft),
    [annotations, usableDraft]
  );
  const findingCounts = useMemo(
    () => (usableDraft ? countDraftFindings(usableDraft) : null),
    [usableDraft]
  );

  const canUseMarkedScript = Boolean(
    hasAnswerText &&
      onSelectMark &&
      onAddAnnotation &&
      onUpdateAnnotation &&
      onDeleteAnnotation &&
      onReviewAiFinding
  );

  const showAiButton =
    !readOnly && !isNoKey && !card.mediaRef && hasAnswerText && Boolean(onGenerateElementAi);
  const aiBlockedReason =
    aiEligibility && !aiEligibility.eligible ? aiEligibility.reason : null;
  const aiButtonDisabled = anyAiBusy || Boolean(aiBlockedReason);
  const aiDisabledTitle = aiBlockedReason
    ? t(`batchPreGrade.skipReason.${aiBlockedReason}` as TKey)
    : undefined;

  return (
    <article className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="px-4 py-3 space-y-2.5">
        {/* Stacked header: Row 1 = full-width item title; Row 2 = compact chips; Row 3 = full-width clamped prompt */}
        <header className="space-y-1.5">
          <div className="flex flex-col items-start gap-1.5">
            <h4 className="min-w-0 text-[13px] font-semibold text-[var(--text-ink)] break-words">
              <span className="font-mono text-[var(--text-ink-3)] mr-1">{card.number}.</span>
              {title}
            </h4>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {showAiButton && (
                <button
                  type="button"
                  disabled={aiButtonDisabled}
                  title={aiDisabledTitle}
                  onClick={() => void onGenerateElementAi!(card.id)}
                  className={
                    historicalMode
                      ? 'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-[var(--text-ink-2)] hover:text-[var(--brand-text)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45 transition-colors whitespace-nowrap'
                      : 'inline-flex items-center gap-1 rounded-lg border border-[var(--brand-action)]/35 bg-[var(--brand-tint)] px-2.5 py-1 text-[11px] font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] disabled:opacity-45 transition-colors whitespace-nowrap'
                  }
                >
                  {aiBusy ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : usableDraft ? (
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                  )}
                  {aiBusy
                    ? t('aiReview.busy')
                    : usableDraft
                    ? t('liveGrading.ai.redoQuestion')
                    : t('liveGrading.ai.runQuestion')}
                </button>
              )}
              {isNoKey && (
                <StatusPill tone="neutral">{t('liveGrading.noKeyBadge')}</StatusPill>
              )}
              {(!historicalMode || card.answer === null) && (
                <StatusPill tone={card.answer === null ? 'neutral' : 'warning'}>
                  {card.answer === null
                    ? t('gradingStudio.live.unanswered')
                    : t('liveGrading.statusManual')}
                </StatusPill>
              )}
              {card.possible > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-[var(--text-ink-3)]">
                  {t('gradingStudio.live.pointsPossible', { possible: card.possible })}
                </span>
              )}
            </div>
          </div>

          {prompt && <ClampedPrompt text={prompt} />}
        </header>

        {/* Compact AI draft metadata bar for this written question */}
        {usableDraft && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/65 px-3 py-1.5 text-[11px]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--brand-text)]">
                <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                {t('liveGrading.ai.heading')}
              </span>
              {usableDraft.confidenceLevel && (
                <span className="text-[var(--text-ink-2)]">
                  · {t(CONFIDENCE_LABEL_KEY[usableDraft.confidenceLevel])}
                </span>
              )}
              {typeof usableDraft.suggestedScore === 'number' && (
                <span className="font-mono font-semibold tabular-nums text-[var(--text-ink)]">
                  · {usableDraft.suggestedScore}
                  {card.possible > 0 ? `/${card.possible}` : ''}
                </span>
              )}
              {findingCounts && findingCounts.pending > 0 && (
                <span className="text-[var(--semantic-warning)] font-medium tabular-nums">
                  · {t('liveGrading.ai.pendingCountShort', { count: findingCounts.pending })}
                </span>
              )}
            </div>
            {usableDraft.flags && usableDraft.flags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {usableDraft.flags.map((flag) => (
                  <span
                    key={flag}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] font-medium text-[10px]"
                  >
                    <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                    {t(FLAG_LABEL_KEY[flag])}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {card.mediaRef ? (
          <StudentMediaPreview courseId={courseId} media={card.mediaRef} />
        ) : (
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] overflow-hidden">
            {hasAnswerText ? (
              canUseMarkedScript ? (
                <MarkedAnswerScript
                  embedded
                  readOnly={readOnly}
                  text={answerText}
                  marks={marks}
                  activeMarkId={activeMarkId}
                  onSelectMark={onSelectMark!}
                  onAddAnnotation={(quote, comment, severity) =>
                    onAddAnnotation!(card.id, quote, comment, severity)
                  }
                  onUpdateAnnotation={(annotationId, payload) =>
                    onUpdateAnnotation!(card.id, annotationId, payload)
                  }
                  onDeleteAnnotation={(annotationId) =>
                    onDeleteAnnotation!(card.id, annotationId)
                  }
                  onReviewAiFinding={(payload) => onReviewAiFinding!(card.id, payload)}
                  onFocusFeedback={onFocusFeedback}
                  reviewBusy={reviewBusy}
                  label={title}
                />
              ) : (
                <div className="px-3.5 py-2.5">
                  <ResponseBlock value={card.answer!} />
                </div>
              )
            ) : (
              <p className="px-3.5 py-2.5 text-xs italic text-[var(--text-ink-3)]">
                {t('liveGrading.emptyAnswer')}
              </p>
            )}
          </div>
        )}

        {hasGuidance && (
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/65">
            <button
              type="button"
              onClick={() => setRubricOpen((v) => !v)}
              aria-expanded={rubricOpen}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)]"
            >
              <span className="inline-flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                {t('liveGrading.modelAndRubric')}
              </span>
              {rubricOpen ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
              )}
            </button>
            {rubricOpen && (
              <div className="px-3 pb-2.5 pt-0.5 space-y-1.5 border-t border-[var(--border-subtle)]/70 text-xs text-[var(--text-ink-2)]">
                {card.modelAnswer && (
                  <p className="whitespace-pre-wrap break-words leading-relaxed">
                    <span className="font-semibold text-[var(--text-ink)]">
                      {t('gradingStudio.live.modelAnswer')}:{' '}
                    </span>
                    {card.modelAnswer}
                  </p>
                )}
                {card.rubric && (
                  <p className="whitespace-pre-wrap break-words leading-relaxed">
                    <span className="font-semibold text-[var(--text-ink)]">
                      {t('liveGrading.rubricLabel')}:{' '}
                    </span>
                    {card.rubric}
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
};

interface KeyedCompactRowProps {
  card: LiveAnswerCard;
  readOnly: boolean;
  onToggleOverride: (elementId: string, next: LiveAnswerOverride | null) => void;
}

const KeyedCompactRow: React.FC<KeyedCompactRowProps> = ({
  card,
  readOnly,
  onToggleOverride,
}) => {
  const t = useT();
  const studentInline = formatValueInline(card.answer);
  const expectedInline = formatValueInline(card.expected);
  const sameAsExpected =
    Boolean(studentInline && expectedInline) &&
    normalizeForDupCheck(studentInline) === normalizeForDupCheck(expectedInline);
  const showExpected =
    Boolean(expectedInline) && (card.verdict !== 'correct' || !sameAsExpected);

  const title = card.title || t('gradingStudio.live.question');
  const prompt = card.prompt && card.prompt !== card.title ? card.prompt : '';
  const hasMultiClosedLines = Boolean(card.closedListLines && card.closedListLines.length > 1);

  const verdictIcon =
    card.verdict === 'correct' ? (
      <span
        className="w-5 h-5 rounded-full bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] inline-flex items-center justify-center shrink-0"
        title={t('gradingStudio.live.correct')}
      >
        <Check className="w-3 h-3" aria-hidden="true" />
      </span>
    ) : card.verdict === 'wrong' ? (
      <span
        className="w-5 h-5 rounded-full bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] inline-flex items-center justify-center shrink-0"
        title={t('gradingStudio.live.wrong')}
      >
        <X className="w-3 h-3" aria-hidden="true" />
      </span>
    ) : (
      <span
        className="w-5 h-5 rounded-full bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] inline-flex items-center justify-center shrink-0 text-[10px] font-bold"
        title={t('gradingStudio.live.unanswered')}
      >
        –
      </span>
    );

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs space-y-2">
      {/* Row 1: verdict icon + number + item title, full width (clamped) */}
      <div className="flex items-start gap-2 min-w-0">
        {verdictIcon}
        <ClampedPrompt
          variant="title"
          text={title}
          prefix={
            <span className="font-mono font-normal text-[var(--text-ink-3)] mr-1">
              {card.number}.
            </span>
          }
          className="min-w-0 flex-1"
        />
      </div>

      {/* Row 2: points + override actions on their own line */}
      <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1.5 pl-7">
        <span className="font-mono text-[11px] tabular-nums text-[var(--text-ink-3)]">
          {card.earned ?? 0}/{card.possible}
        </span>
        <OverrideButtons
          card={card}
          readOnly={readOnly}
          onToggleOverride={onToggleOverride}
        />
      </div>

      {/* Row 3: full-width clamped prompt */}
      {prompt && <ClampedPrompt text={prompt} className="pl-7" />}

      {/* Row 4: labelled student answer & accepted key */}
      {hasMultiClosedLines ? (
        <div className="pl-7">
          <ClosedListVerdictLines lines={card.closedListLines!} />
        </div>
      ) : (
        <div className="pl-7 space-y-0.5 text-[12.5px]">
          <p className="break-words">
            <span className="text-[11px] text-[var(--text-ink-3)] mr-1.5">
              {t('liveGrading.studentAnswerLabel')}:
            </span>
            <span
              className={
                studentInline
                  ? 'font-semibold text-[var(--text-ink)]'
                  : 'italic text-[var(--text-ink-3)]'
              }
            >
              {studentInline || t('liveGrading.emptyAnswer')}
            </span>
          </p>
          {showExpected && (
            <p className="text-[11.5px] text-[var(--text-ink-3)] break-words">
              {t('liveGrading.acceptedKey', { key: expectedInline })}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

interface KeyedOneLineRowProps {
  card: LiveAnswerCard;
  readOnly: boolean;
  onToggleOverride: (elementId: string, next: LiveAnswerOverride | null) => void;
}

const KeyedOneLineRow: React.FC<KeyedOneLineRowProps> = ({
  card,
  readOnly,
  onToggleOverride,
}) => {
  const t = useT();
  const studentInline = formatValueInline(card.answer);
  const expectedInline = formatValueInline(card.expected);
  const sameAsExpected =
    Boolean(studentInline && expectedInline) &&
    normalizeForDupCheck(studentInline) === normalizeForDupCheck(expectedInline);
  const showExpected =
    Boolean(expectedInline) && card.verdict !== 'correct' && !sameAsExpected;

  const title = card.title || t('gradingStudio.live.question');
  const prompt = card.prompt && card.prompt !== card.title ? card.prompt : '';
  const hasMultiClosedLines = Boolean(card.closedListLines && card.closedListLines.length > 1);

  return (
    <div className="px-3 py-2 text-xs hover:bg-[var(--bg-surface-2)]/50 transition-colors space-y-1.5">
      {/* Row 1: verdict icon + number + item title, full width (clamped) */}
      <div className="flex items-start gap-2 min-w-0">
        <span
          className={`mt-0.5 w-4 h-4 rounded-full inline-flex items-center justify-center shrink-0 text-[10px] font-bold ${
            card.verdict === 'correct'
              ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
              : card.verdict === 'wrong'
              ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
              : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)]'
          }`}
        >
          {card.verdict === 'correct' ? '✓' : card.verdict === 'wrong' ? '✕' : '–'}
        </span>
        <ClampedPrompt
          variant="title"
          text={title}
          prefix={
            <span className="font-mono font-normal text-[var(--text-ink-3)] mr-1">
              {card.number}.
            </span>
          }
          className="min-w-0 flex-1"
        />
      </div>

      {/* Row 2: points + override actions on their own line */}
      <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1.5 pl-6">
        <span className="font-mono text-[11px] tabular-nums text-[var(--text-ink-3)]">
          {card.earned ?? 0}/{card.possible}
        </span>
        <OverrideButtons
          card={card}
          readOnly={readOnly}
          onToggleOverride={onToggleOverride}
        />
      </div>

      {/* Row 3: full-width clamped prompt */}
      {prompt && <ClampedPrompt text={prompt} className="pl-6" />}

      {/* Row 4: labelled student answer & accepted key, or closed-list lines */}
      {hasMultiClosedLines ? (
        <div className="pl-6">
          <ClosedListVerdictLines lines={card.closedListLines!} compact />
        </div>
      ) : (
        <div className="pl-6 space-y-0.5 text-[12px]">
          <p className="break-words">
            <span className="text-[11px] text-[var(--text-ink-3)] mr-1.5">
              {t('liveGrading.studentAnswerLabel')}:
            </span>
            <span
              className={
                studentInline
                  ? 'font-medium text-[var(--text-ink)]'
                  : 'italic text-[var(--text-ink-3)]'
              }
            >
              {studentInline || t('liveGrading.emptyAnswer')}
            </span>
          </p>
          {showExpected && (
            <p className="text-[11px] text-[var(--text-ink-3)] break-words">
              {t('liveGrading.acceptedKey', { key: expectedInline })}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

interface CollapsedFullyKeyedActivityProps {
  activity: LiveAnswerActivity;
  readOnly: boolean;
  onToggleOverride: (elementId: string, next: LiveAnswerOverride | null) => void;
}

const CollapsedFullyKeyedActivity: React.FC<CollapsedFullyKeyedActivityProps> = ({
  activity,
  readOnly,
  onToggleOverride,
}) => {
  const t = useT();
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-[var(--bg-surface-2)]/50 transition-colors"
      >
        <div className="min-w-0 flex items-center gap-2">
          {expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" />
          )}
          <span className="text-xs font-semibold text-[var(--text-ink)] truncate">
            {activity.title}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0 text-[11px] tabular-nums text-[var(--text-ink-2)]">
          <StatusPill tone="success">{t('liveGrading.allKeyedCorrect')}</StatusPill>
          <span className="font-mono">
            {activity.auto.earned}/{activity.auto.possible}
          </span>
        </div>
      </button>
      {expanded && (
        <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]/60">
          {activity.keyedCards.map((card) => (
            <KeyedOneLineRow
              key={card.id}
              card={card}
              readOnly={readOnly}
              onToggleOverride={onToggleOverride}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export interface LiveGradingAnswersProps {
  resetKey: string;
  courseId?: string;
  cardsResult: LiveAnswerCardsResult;
  readOnly: boolean;
  /** True when the attempt already has a stored score (manual/written items collapse by default as informational). */
  hasStoredScore?: boolean;
  onToggleOverride: (elementId: string, next: LiveAnswerOverride | null) => void;
  annotations?: LiveAttemptAnnotations;
  aiDraft?: LiveAttemptAiDraftMap;
  aiEligibilityByElementId?: Record<string, LiveAnswerAiEligibility>;
  activeMarkId?: string | null;
  onSelectMark?: (markId: string | null) => void;
  onAddAnnotation?: (
    elementId: string,
    quote: string,
    comment: string,
    severity: AnnotationSeverity
  ) => Promise<void>;
  onUpdateAnnotation?: (
    elementId: string,
    annotationId: string,
    payload: { quote?: string; comment?: string; severity?: AnnotationSeverity }
  ) => Promise<void>;
  onDeleteAnnotation?: (elementId: string, annotationId: string) => Promise<void>;
  onReviewAiFinding?: (
    elementId: string,
    payload: {
      action: 'approve' | 'edit' | 'reject';
      findingId: string;
      editedComment?: string;
    }
  ) => Promise<void>;
  onGenerateElementAi?: (elementId: string) => Promise<void>;
  aiBusyElementId?: string | null;
  reviewBusy?: boolean;
  onFocusFeedback?: () => void;
}

export const LiveGradingAnswers: React.FC<LiveGradingAnswersProps> = ({
  resetKey,
  courseId,
  cardsResult,
  readOnly,
  hasStoredScore = false,
  onToggleOverride,
  annotations,
  aiDraft,
  aiEligibilityByElementId,
  activeMarkId = null,
  onSelectMark,
  onAddAnnotation,
  onUpdateAnnotation,
  onDeleteAnnotation,
  onReviewAiFinding,
  onGenerateElementAi,
  aiBusyElementId = null,
  reviewBusy = false,
  onFocusFeedback,
}) => {
  const t = useT();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [writtenOpen, setWrittenOpen] = useState(false);

  // Reset collapsed sections whenever the selected student changes
  useEffect(() => {
    setDetailsOpen(false);
    setWrittenOpen(false);
  }, [resetKey]);

  if (cardsResult.unmappedAnswers) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 flex items-start gap-3">
        <div className="w-8 h-8 rounded-lg bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] flex items-center justify-center shrink-0">
          <Info className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-[var(--text-ink)]">
            {t('liveGrading.unmappedTitle')}
          </h3>
          <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
            {t('liveGrading.unmappedDescription')}
          </p>
        </div>
      </div>
    );
  }

  if (cardsResult.noRealAnswers) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 flex items-start gap-3">
        <div className="w-8 h-8 rounded-lg bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] flex items-center justify-center shrink-0">
          <Info className="w-4 h-4" aria-hidden="true" />
        </div>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-ink)]">
              {t('liveGrading.noAnswersTitle')}
            </h3>
            {cardsResult.onlyReadConfirmations && (
              <StatusPill tone="neutral">
                {t('liveGrading.onlyReadConfirmationsBadge')}
              </StatusPill>
            )}
          </div>
          <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
            {cardsResult.onlyReadConfirmations
              ? t('liveGrading.onlyReadConfirmationsDescription')
              : t('liveGrading.noRealAnswersDescription')}
          </p>
        </div>
      </div>
    );
  }

  if (cardsResult.allCards.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 text-sm text-[var(--text-ink-2)]">
        {t('gradingStudio.live.noAnswers')}
      </div>
    );
  }

  const {
    autoSummary,
    showActivityHeadings,
    activities,
    manualCards,
    closedListNoKeyCards,
    keyedCards,
  } = cardsResult;

  // Keep wrong/unanswered keyed items visible, plus any keyed item originally wrong/unanswered that was overridden in this review
  const isAttentionKeyed = (card: LiveAnswerCard) =>
    card.verdict !== 'correct' || (card.override !== null && card.autoVerdict !== 'correct');

  const attentionActivities = activities
    .map((act) => ({
      activity: act,
      attentionKeyed: act.keyedCards.filter(isAttentionKeyed),
    }))
    .filter((entry) => entry.attentionKeyed.length > 0);

  const fullyCorrectKeyedActivities = showActivityHeadings
    ? activities.filter(
        (act) => act.isFullyKeyed && act.keyedCards.every((card) => !isAttentionKeyed(card))
      )
    : [];

  const reviewManualCards = manualCards.filter(
    (card) => card.manualReason !== 'closed_list_no_key'
  );
  const reviewManualActivities = activities
    .map((act) => ({
      activity: act,
      cards: act.manualCards.filter((card) => card.manualReason !== 'closed_list_no_key'),
    }))
    .filter((entry) => entry.cards.length > 0);
  const closedListNoKeyActivities = activities
    .map((act) => ({
      activity: act,
      cards: act.manualCards.filter((card) => card.manualReason === 'closed_list_no_key'),
    }))
    .filter((entry) => entry.cards.length > 0);

  const totalWrongOrEmpty = autoSummary.wrongCount + autoSummary.unansweredCount;

  const renderManualCard = (card: LiveAnswerCard, historicalMode: boolean) =>
    card.manualReason === 'closed_list_no_key' && card.unkeyedClosedListRows ? (
      <ClosedListNoKeyCard key={card.id} card={card} />
    ) : (
      <ManualAnswerCard
        key={card.id}
        card={card}
        courseId={courseId}
        readOnly={readOnly}
        historicalMode={historicalMode}
        annotations={annotations?.[card.id]}
        aiDraft={aiDraft?.[card.id]}
        aiEligibility={aiEligibilityByElementId?.[card.id]}
        activeMarkId={activeMarkId}
        onSelectMark={onSelectMark}
        onAddAnnotation={onAddAnnotation}
        onUpdateAnnotation={onUpdateAnnotation}
        onDeleteAnnotation={onDeleteAnnotation}
        onReviewAiFinding={onReviewAiFinding}
        onGenerateElementAi={onGenerateElementAi}
        aiBusy={aiBusyElementId === card.id || aiBusyElementId === '__all__'}
        anyAiBusy={Boolean(aiBusyElementId)}
        reviewBusy={reviewBusy}
        onFocusFeedback={onFocusFeedback}
      />
    );

  return (
    <div className="space-y-4">
      {/* Auto-graded summary line with collapsed "Lihat rincian" */}
      {autoSummary.count > 0 && (
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[var(--bg-surface-2)]/60">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-ink-2)]">
              <span className="font-semibold text-[var(--text-ink)]">
                {t('liveGrading.autoSummaryHeading')}
              </span>
              <span className="text-[var(--text-ink-3)]">·</span>
              <span className="tabular-nums">
                {t('liveGrading.autoSummaryLine', {
                  activities: autoSummary.activityCount,
                  earned: autoSummary.earned,
                  possible: autoSummary.possible,
                  wrong: totalWrongOrEmpty,
                })}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDetailsOpen((v) => !v)}
              aria-expanded={detailsOpen}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--brand-text)] hover:bg-[var(--bg-surface-2)] transition-colors"
            >
              {detailsOpen ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('liveGrading.hideDetails')}
                </>
              ) : (
                <>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('liveGrading.viewDetails', { count: keyedCards.length })}
                </>
              )}
            </button>
          </div>

          {detailsOpen && (
            <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]/60">
              {keyedCards.map((card) => (
                <KeyedOneLineRow
                  key={card.id}
                  card={card}
                  readOnly={readOnly}
                  onToggleOverride={onToggleOverride}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* 1. Manual / written answers */}
      {manualCards.length > 0 &&
        (hasStoredScore ? (
          /* Graded attempt: informational disclosure collapsed by default (no "Needs manual review" to-do) */
          <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[var(--bg-surface-2)]/60">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-ink)]">
                <span>
                  {t('liveGrading.writtenAnswersCollapsed', { count: manualCards.length })}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setWrittenOpen((v) => !v)}
                aria-expanded={writtenOpen}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--brand-text)] hover:bg-[var(--bg-surface-2)] transition-colors"
              >
                {writtenOpen ? (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('liveGrading.hideDetails')}
                  </>
                ) : (
                  <>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    {t('liveGrading.viewDetails', { count: manualCards.length })}
                  </>
                )}
              </button>
            </div>

            {writtenOpen && (
              <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 p-3.5 space-y-3">
                {reviewManualActivities.map(({ activity, cards }) => (
                  <div key={activity.id} className="space-y-2.5">
                    {showActivityHeadings && (
                      <h4 className="text-xs font-semibold text-[var(--text-ink)]">
                        {activity.title}
                      </h4>
                    )}
                    {cards.map((card) => renderManualCard(card, true))}
                  </div>
                ))}
                {closedListNoKeyActivities.map(({ activity, cards }) => (
                  <div key={`cl-${activity.id}`} className="space-y-2.5">
                    {showActivityHeadings && (
                      <h4 className="text-xs font-semibold text-[var(--text-ink)]">
                        {activity.title}
                      </h4>
                    )}
                    {cards.map((card) => renderManualCard(card, true))}
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : (
          <>
            {reviewManualCards.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                    {t('liveGrading.sectionManual')} ({reviewManualCards.length})
                  </h3>
                </div>
                {reviewManualActivities.map(({ activity, cards }) => (
                  <div key={activity.id} className="space-y-2.5">
                    {showActivityHeadings && (
                      <h4 className="text-xs font-semibold text-[var(--text-ink)]">
                        {activity.title}
                      </h4>
                    )}
                    {cards.map((card) => renderManualCard(card, false))}
                  </div>
                ))}
              </section>
            )}

            {/* Separate compact section below real essays for unkeyed closed lists */}
            {closedListNoKeyCards.length > 0 && (
              <section className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                    {t('liveGrading.sectionClosedListNoKey')} ({closedListNoKeyCards.length})
                  </h3>
                </div>
                {closedListNoKeyActivities.map(({ activity, cards }) => (
                  <div key={`cl-${activity.id}`} className="space-y-2">
                    {showActivityHeadings && (
                      <h4 className="text-xs font-semibold text-[var(--text-ink)]">
                        {activity.title}
                      </h4>
                    )}
                    {cards.map((card) => (
                      <ClosedListNoKeyCard key={card.id} card={card} />
                    ))}
                  </div>
                ))}
              </section>
            )}
          </>
        ))}

      {/* 2. Wrong / empty keyed answers */}
      {attentionActivities.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 text-[var(--semantic-danger)]" aria-hidden="true" />
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
              {t('liveGrading.sectionKeyedAttention')}
            </h3>
          </div>
          {attentionActivities.map(({ activity, attentionKeyed }) => (
            <div key={activity.id} className="space-y-2">
              {showActivityHeadings && (
                <div className="flex items-center justify-between gap-2">
                  <h4 className="min-w-0 text-xs font-semibold text-[var(--text-ink)] truncate">
                    <span className="mr-1.5 text-[10.5px] font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
                      {t('liveGrading.activityLabel')}
                    </span>
                    {activity.title}
                  </h4>
                  <span className="shrink-0 text-[11px] font-mono tabular-nums text-[var(--text-ink-3)]">
                    {t('liveGrading.activityPoints', {
                      earned: activity.auto.earned,
                      possible: activity.auto.possible,
                    })}
                  </span>
                </div>
              )}
              <div className="space-y-1.5">
                {attentionKeyed.map((card) => (
                  <KeyedCompactRow
                    key={card.id}
                    card={card}
                    readOnly={readOnly}
                    onToggleOverride={onToggleOverride}
                  />
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* 3. Fully-keyed activities with all correct answers (collapsed single summary line each) */}
      {fullyCorrectKeyedActivities.length > 0 && (
        <section className="space-y-2">
          {fullyCorrectKeyedActivities.map((activity) => (
            <CollapsedFullyKeyedActivity
              key={activity.id}
              activity={activity}
              readOnly={readOnly}
              onToggleOverride={onToggleOverride}
            />
          ))}
        </section>
      )}

      {/* Calm confirmation if all items are keyed & all correct and single-activity */}
      {manualCards.length === 0 &&
        attentionActivities.length === 0 &&
        fullyCorrectKeyedActivities.length === 0 &&
        autoSummary.count > 0 && (
          <div className="rounded-xl border border-[var(--semantic-success)]/30 bg-[var(--semantic-success-tint)]/40 px-4 py-3 text-xs text-[var(--text-ink)] flex items-center gap-2">
            <Check className="w-4 h-4 text-[var(--semantic-success)] shrink-0" aria-hidden="true" />
            <span>{t('liveGrading.allAutoCorrectNote')}</span>
          </div>
        )}
    </div>
  );
};
