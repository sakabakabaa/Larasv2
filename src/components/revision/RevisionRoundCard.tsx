import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Eye, FileText } from 'lucide-react';
import type { AnnotationSeverity } from '../../types/lms';
import { segmentTextWithAnnotations, type RoundView } from '../../shared/submissionRevisions';
import { isAiAnnotationAuthor } from '../../shared/markedScript';
import { useFilePreview } from '../../context/FilePreviewContext';
import { useT } from '../../i18n';

const SEVERITY_CLASS: Record<AnnotationSeverity | 'none', string> = {
  major: 'bg-[var(--semantic-danger-tint)] border-b-2 border-[var(--semantic-danger)]',
  minor: 'bg-[var(--semantic-warning-tint)] border-b-2 border-[var(--semantic-warning)]',
  positive: 'bg-[var(--semantic-success-tint)] border-b-2 border-[var(--semantic-success)]',
  none: '',
};

/** One revision round: its grade, feedback and its text with the inline comments in place. */
export const RevisionRoundCard: React.FC<{
  round: RoundView;
  submissionId?: string;
  isFinal: boolean;
  provisional: boolean;
  defaultOpen?: boolean;
  /** Student view: hide the score until that round was released (the server already filters). */
  showScore?: boolean;
}> = ({ round, submissionId, isFinal, provisional, defaultOpen = false, showScore = true }) => {
  const t = useT();
  const { openPreview } = useFilePreview();
  const [open, setOpen] = useState(defaultOpen);
  const segments = segmentTextWithAnnotations(round.text, round.annotations);
  const date = round.submittedAt ? new Date(round.submittedAt).toLocaleDateString() : '';
  const isAiRound = Boolean(
    round.gradedByAi ||
      (round.annotations.length > 0 && round.annotations.every((a) => isAiAnnotationAuthor(a.author)))
  );

  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 px-3 py-2.5 text-left"
      >
        {open ? (
          <ChevronDown className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
        ) : (
          <ChevronRight className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
        )}
        <span className="text-xs font-semibold text-[var(--text-ink)]">
          {t('revision.round.label', { n: round.version })}
        </span>
        <span className="text-[11px] text-[var(--text-ink-3)] tabular-nums">{date}</span>
        {isFinal && (
          <span className="px-1.5 py-0.5 rounded-md bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] text-[10px] font-semibold">
            {provisional ? t('revision.round.provisional') : t('revision.round.final')}
          </span>
        )}
        {showScore && round.graded && isAiRound && (
          <span className="px-1.5 py-0.5 rounded-md bg-[var(--brand-tint)] text-[var(--brand-text)] text-[10px] font-semibold">
            {t('markedScript.source.ai')}
          </span>
        )}
        <span className="ml-auto text-sm font-bold tabular-nums text-[var(--text-ink)]">
          {showScore && round.graded && round.score !== undefined ? (
            round.score
          ) : (
            <span className="text-[11px] font-medium text-[var(--text-ink-3)]">
              {t('revision.history.notGraded')}
            </span>
          )}
        </span>
      </button>

      {open && (
        <div className="px-3 pb-3 space-y-3 border-t border-[var(--border-subtle)] pt-3">
          {round.source === 'migrated_tk' || round.source === 'migrated_tk_only' ? (
            <p className="text-[11px] text-[var(--text-ink-3)]">{t('revision.history.migratedTk')}</p>
          ) : null}
          {round.attachmentName && submissionId && (
            <button
              type="button"
              onClick={() =>
                openPreview({
                  kind: 'submission',
                  submissionId,
                  version: round.isLatest ? undefined : round.version,
                  fileName: round.attachmentName!,
                  subtitle: `${t('revision.round.label', { n: round.version })}${date ? ` · ${date}` : ''}`,
                  fallbackText: round.text,
                })
              }
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] hover:bg-[var(--bg-surface-3)] flex items-center justify-between gap-2 text-xs text-[var(--text-ink)] transition-colors"
            >
              <span className="inline-flex items-center gap-2 min-w-0">
                <FileText className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
                <span className="truncate font-medium">{round.attachmentName}</span>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--brand-text)] shrink-0">
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                {t('preview.action.preview')}
              </span>
            </button>
          )}
          <p className="text-sm leading-6 text-[var(--text-ink)] whitespace-pre-wrap break-words">
            {segments.map((seg, i) =>
              seg.annotation ? (
                <mark
                  key={i}
                  title={seg.annotation.comment}
                  className={`rounded-sm px-0.5 text-[var(--text-ink)] ${SEVERITY_CLASS[seg.annotation.severity ?? 'minor']}`}
                >
                  {seg.text}
                </mark>
              ) : (
                <React.Fragment key={i}>{seg.text}</React.Fragment>
              )
            )}
          </p>
          {round.feedback ? (
            <div className="space-y-1">
              <p className="text-[11px] font-semibold text-[var(--text-ink-3)]">
                {t(isAiRound ? 'assignmentDetail.aiFeedback' : 'assignmentDetail.lecturerFeedback')}
              </p>
              <p className="text-xs text-[var(--text-ink-2)] whitespace-pre-wrap">{round.feedback}</p>
            </div>
          ) : null}
          {round.annotations.some((a) => a.comment) && (
            <ul className="space-y-1.5">
              {round.annotations.filter((a) => a.comment).map((a) => (
                <li key={a.id} className="text-xs text-[var(--text-ink-2)]">
                  <span className="font-mono text-[11px] text-[var(--text-ink-3)]">“{a.quote}”</span>
                  {a.author && (
                    <span className="ml-1.5 text-[10.5px] text-[var(--text-ink-3)]">
                      · {isAiAnnotationAuthor(a.author) ? t('markedScript.source.ai') : a.author}
                    </span>
                  )}
                  <br />
                  {a.comment}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
