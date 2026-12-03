import { X } from 'lucide-react';
import { useI18n, useT } from '../../i18n';
import { MAX_FEEDBACK_LENGTH } from '../../shared/gradingRules';
import type { LiveGradingItem, LiveGradingStatus } from '../../shared/gradingStudioQueue';
import { formatJakartaDateShort } from '../../shared/liveClassHelpers';
import { LiveActivityAnswers } from '../live/LiveActivityAnswers';
import { StatusPill, WorkspacePanel } from '../workspace';

export interface LiveGradeDraft {
  score: string;
  feedback: string;
}

const STATUS_LABEL = {
  needs_grading: 'tugas.group.needsGrading',
  draft: 'gradingInspector.status.draft',
  published: 'gradingInspector.status.published',
} as const;

const STATUS_TONE = {
  needs_grading: 'warning',
  draft: 'neutral',
  published: 'success',
} as const satisfies Record<LiveGradingStatus, 'warning' | 'neutral' | 'success'>;

function useLiveAttemptMeta(item: LiveGradingItem) {
  const { t, locale } = useI18n();
  return [
    item.courseLabel,
    item.sectionName ? t('sections.label', { name: item.sectionName }) : t('sections.unassigned'),
    formatJakartaDateShort(item.session.scheduledDate, locale === 'en' ? 'en' : 'id'),
  ].filter(Boolean).join(' · ');
}

export function LiveAttemptQueueRow({ item, selected, onSelect }: {
  item: LiveGradingItem;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useT();
  const meta = useLiveAttemptMeta(item);
  return (
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      onClick={onSelect}
      className={`w-full flex items-start justify-between gap-2 rounded-xl border px-2.5 py-2 text-left ${selected
        ? 'border-[var(--brand-action)]/35 bg-[var(--brand-tint)]'
        : 'border-transparent hover:bg-[var(--bg-surface-2)]'}`}
    >
      <span className="min-w-0 space-y-0.5">
        <span className="block truncate text-xs font-semibold text-[var(--text-ink)]">{item.studentName}</span>
        <span className="block truncate text-[11px] text-[var(--text-ink-2)]" title={item.session.title}>
          {t('tugas.liveQueue')} · {item.session.title}
        </span>
        <span className="block truncate text-[10.5px] text-[var(--text-ink-3)]" title={meta}>{meta}</span>
        <StatusPill tone={STATUS_TONE[item.status]} dot>{t(STATUS_LABEL[item.status])}</StatusPill>
      </span>
      <span className="shrink-0 font-mono text-xs text-[var(--text-ink-2)]">{item.attempt.score ?? '–'}</span>
    </button>
  );
}

export function LiveAttemptAnswersPane({ item }: { item: LiveGradingItem }) {
  const t = useT();
  const meta = useLiveAttemptMeta(item);
  return (
    <section className="w-full max-w-[780px] mx-auto px-3 sm:px-7 py-4 sm:py-6 space-y-4">
      <header className="space-y-1">
        <p className="text-xs text-[var(--text-ink-2)]">{t('tugas.liveQueue')} · {meta}</p>
        <h2 className="text-lg font-semibold text-[var(--text-ink)]">{item.session.title}</h2>
        <p className="text-sm text-[var(--text-ink-2)]">{[item.studentName, item.nim].filter(Boolean).join(' · ')}</p>
      </header>
      <LiveActivityAnswers session={item.session} attempt={item.attempt} />
    </section>
  );
}

export function LiveAttemptInspector({ item, draft, maxPoints, scoreError, dirty, busy, onChange, onSave, onRelease, onClose }: {
  item: LiveGradingItem;
  draft: LiveGradeDraft;
  maxPoints: number;
  scoreError?: string;
  dirty: boolean;
  busy: boolean;
  onChange: (draft: LiveGradeDraft) => void;
  onSave: () => void;
  onRelease: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const released = Boolean(item.session.resultsReleasedAt);
  return (
    <WorkspacePanel>
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-4 py-3 shrink-0">
        <h2 className="text-sm font-semibold text-[var(--text-ink)]">{t('gradingQueue.inspector')}</h2>
        <button type="button" onClick={onClose} aria-label={t('workspace.closePanel')} className="p-2 rounded-lg hover:bg-[var(--bg-surface-2)]">
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <form onSubmit={(event) => { event.preventDefault(); onSave(); }} className="p-4 space-y-4 overflow-y-auto">
        <StatusPill tone={STATUS_TONE[item.status]} dot>{t(STATUS_LABEL[item.status])}</StatusPill>
        <label className="block space-y-1 text-sm font-medium text-[var(--text-ink)]">
          <span>{t('gradingInspector.scoreAria')} / {maxPoints}</span>
          <input
            id="grading-final-score-input"
            type="number"
            min={0}
            max={maxPoints}
            step={1}
            required
            aria-invalid={Boolean(scoreError)}
            aria-describedby={scoreError ? 'live-grading-score-error' : undefined}
            disabled={busy}
            value={draft.score}
            onChange={(event) => onChange({ ...draft, score: event.target.value })}
            className="block w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono"
          />
        </label>
        {scoreError && <p id="live-grading-score-error" className="text-xs text-[var(--semantic-danger)]">{scoreError}</p>}
        <label className="block space-y-1 text-sm font-medium text-[var(--text-ink)]">
          <span>{t('gradingInspector.feedback')}</span>
          <textarea
            rows={5}
            maxLength={MAX_FEEDBACK_LENGTH}
            value={draft.feedback}
            disabled={busy}
            onChange={(event) => onChange({ ...draft, feedback: event.target.value })}
            placeholder={t('gradingInspector.feedbackPlaceholder')}
            className="block w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
          />
        </label>
        <div className="space-y-2">
          <button type="submit" disabled={busy || !dirty || !draft.score.trim() || Boolean(scoreError)} className="w-full rounded-xl bg-[var(--brand-action)] px-3 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {t(released ? 'gradingInspector.save' : 'gradingStudio.live.saveDraft')}
          </button>
          {!released && item.session.status === 'completed' && (
            <button type="button" disabled={busy || dirty} onClick={onRelease} className="w-full rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-sm font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50">
              {t('gradingStudio.live.releaseSession')}
            </button>
          )}
          {!released && item.session.status !== 'completed' && item.session.status !== 'cancelled' && (
            <p className="text-xs text-[var(--text-ink-3)]">{t('liveClass.lecturer.releaseDisabledNotEnded')}</p>
          )}
        </div>
      </form>
    </WorkspacePanel>
  );
}
