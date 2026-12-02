import React from 'react';
import { useT } from '../../i18n';
import type { AssignmentParticipantRow } from '../../shared/gradingRules';
import { hasPendingAiSuggestion } from '../../shared/batchPreGrading';
import { getOpenRevisionRequest } from '../../shared/submissionRevisions';

type RowState = 'notSubmitted' | 'published' | 'draft' | 'aiDraft' | 'aiSuggested' | 'needsReview' | 'needsGrading';

/** One dot color per state; the text beside it always names the state. */
const DOT_CLASS: Record<RowState, string> = {
  notSubmitted: '',
  published: 'bg-[var(--semantic-success)]',
  draft: 'bg-[var(--text-ink-3)]',
  aiDraft: 'bg-[var(--brand-action)]',
  aiSuggested: 'bg-[var(--brand-action)]',
  needsReview: 'bg-[var(--semantic-warning)]',
  needsGrading: 'bg-[var(--semantic-warning)]',
};

interface ParticipantRailRowProps {
  row: AssignmentParticipantRow;
  selected: boolean;
  /** Show the muted class name after the status (All view of a course with classes). */
  showClass: boolean;
  /** Front-end-only local marker indicating this draft came from an AI JSON import. */
  isAiImported?: boolean;
  onSelect: () => void;
}

/**
 * Calm participant row: name first, a quiet status line under it (one dot plus
 * text, optional class), and a right-aligned tabular score.
 */
export const ParticipantRailRow: React.FC<ParticipantRailRowProps> = ({
  row,
  selected,
  showClass,
  isAiImported = false,
  onSelect,
}) => {
  const t = useT();
  const sub = row.submission;
  const isMissing = !sub || sub.status === 'not_started' || sub.status === 'missing';
  const hasBatchSuggestion = Boolean(sub && hasPendingAiSuggestion(sub));
  const hasBatchFlags = Boolean(hasBatchSuggestion && (sub?.aiDraft?.flags?.length ?? 0) > 0);
  const stale = Boolean(row.readiness?.isStale);
  const pendingAiCount = row.readiness?.pendingFindingsCount ?? 0;

  let state: RowState;
  if (isMissing) state = 'notSubmitted';
  else if (sub.released) state = 'published';
  else if (sub.status === 'graded') state = sub.gradedByAi ? 'aiDraft' : 'draft';
  else if (hasBatchSuggestion) state = hasBatchFlags ? 'needsReview' : 'aiSuggested';
  else state = 'needsGrading';

  const stateText: Record<RowState, string> = {
    notSubmitted: t('gradingQueue.filter.notSubmitted'),
    published: t('gradingInspector.status.published'),
    draft: t('gradingInspector.status.draft'),
    aiDraft: t('gradingInspector.status.aiDraft'),
    aiSuggested: t('batchPreGrade.badgeAiSuggested'),
    needsReview: t('batchPreGrade.badgeNeedsReview'),
    needsGrading: t('tugas.group.needsGrading'),
  };

  // Rare extras are folded into the status line as plain text, not extra badges.
  const extras: string[] = [];
  if (state === 'published' && sub?.gradedByAi) extras.push(t('markedScript.source.ai'));
  if (row.isLate) extras.push(t('gradingQueue.filter.late'));
  if (sub && getOpenRevisionRequest(sub)) extras.push(t('revision.queue.requested'));
  else if (sub && sub.revisions.length > 1 && state === 'needsGrading') {
    extras.push(t('revision.queue.received'));
  }
  if (!isMissing && stale) extras.push(t('gradingQueue.staleDraftTitle'));
  else if (!isMissing && pendingAiCount > 0) {
    extras.push(t('gradingInspector.pendingAi', { count: pendingAiCount }));
  }
  if (showClass) {
    extras.push(
      row.student.sectionName
        ? t('sections.label', { name: row.student.sectionName })
        : t('sections.unassigned')
    );
  }

  const aiScore =
    state === 'aiSuggested' || state === 'needsReview'
      ? sub?.aiDraft?.suggestedScore
      : undefined;

  let scoreNode: React.ReactNode = null;
  if (isMissing) {
    scoreNode = <span className="text-[var(--text-ink-3)]/60">{'–'}</span>;
  } else if (state === 'published' || state === 'draft' || state === 'aiDraft') {
    scoreNode = <span className="text-[var(--text-ink)]">{row.effectiveScore}</span>;
  } else if (typeof aiScore === 'number') {
    scoreNode = (
      <span title={t('batchPreGrade.badgeAiSuggested')} className="text-[var(--brand-text)]">
        ~{aiScore}
      </span>
    );
  }

  const fullStatus = [stateText[state], ...extras].join(', ');

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? 'true' : undefined}
      title={fullStatus}
      className={`w-full text-left px-2.5 py-2 rounded-xl transition-colors flex items-center gap-2 ${
        selected
          ? 'bg-[var(--bg-surface)] shadow-2xs ring-1 ring-[var(--border-strong)]/60'
          : 'hover:bg-[var(--bg-surface)]/65'
      }`}
    >
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <p
            className={`text-xs truncate ${
              selected
                ? 'font-semibold text-[var(--text-ink)]'
                : isMissing
                ? 'font-medium text-[var(--text-ink-3)]'
                : 'font-medium text-[var(--text-ink)]'
            }`}
          >
            {row.student.name}
          </p>
          {isAiImported && !isMissing && (
            <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/20">
              {t('aiGrading.queue.importedTag')}
            </span>
          )}
        </div>
        <p className="mt-0.5 flex items-center gap-1.5 min-w-0 text-[10.5px] text-[var(--text-ink-3)]">
          {DOT_CLASS[state] && (
            <span
              aria-hidden="true"
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_CLASS[state]}`}
            />
          )}
          <span className="truncate">
            {stateText[state]}
            {extras.length > 0 && (
              <span className="text-[var(--text-ink-3)]/80">{` · ${extras.join(' · ')}`}</span>
            )}
          </span>
        </p>
      </div>

      {scoreNode && (
        <span className="shrink-0 text-[12px] font-semibold font-mono-tabular tabular-nums">
          {scoreNode}
        </span>
      )}
    </button>
  );
};
