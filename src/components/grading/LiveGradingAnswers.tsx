import { useMemo } from 'react';
import { useT } from '../../i18n';
import { buildLiveAnswerCards, type LiveAnswerActivity, type LiveAnswerCard, type LiveAnswerValue, type LiveAnswerVerdict } from '../../shared/liveAnswerCards';
import type { LiveClassSession, LiveStudentAttempt } from '../../types/lms';
import { StatusPill } from '../workspace';

const VERDICT = {
  correct: { label: 'gradingStudio.live.correct', tone: 'success' },
  wrong: { label: 'gradingStudio.live.wrong', tone: 'danger' },
  manual: { label: 'tugas.group.needsGrading', tone: 'warning' },
  unanswered: { label: 'gradingStudio.live.unanswered', tone: 'neutral' },
} as const satisfies Record<LiveAnswerVerdict, { label: string; tone: string }>;

function ResponseValue({ value }: { value: LiveAnswerValue }) {
  if (typeof value === 'string') return <p className="whitespace-pre-wrap break-words">{value}</p>;
  return (
    <ol className="list-decimal space-y-0.5 pl-5">
      {value.map((entry, index) => <li key={index} className="whitespace-pre-wrap break-words">{entry ?? '—'}</li>)}
    </ol>
  );
}

function AnswerCard({ card }: { card: LiveAnswerCard }) {
  const t = useT();
  const verdict = VERDICT[card.verdict];
  const title = card.title || t('gradingStudio.live.question');
  const prompt = card.prompt === card.title ? '' : card.prompt;
  const points = card.earned === null
    ? t('gradingStudio.live.pointsPossible', { possible: card.possible })
    : `${card.earned}/${card.possible}`;

  if (card.verdict === 'unanswered') return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-surface-2)] px-3 py-2 text-xs text-[var(--text-ink-3)]">
      <span className="truncate" title={card.title || card.prompt}>{card.number}. {card.title || card.prompt || title}</span>
      <span className="shrink-0">{t(verdict.label)} · {points}</span>
    </div>
  );

  return (
    <article className="min-w-0 space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2.5 text-sm">
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <h4 className="min-w-0 break-words font-semibold text-[var(--text-ink)]">{card.number}. {title}</h4>
        <div className="flex shrink-0 items-center gap-2">
          <StatusPill tone={verdict.tone}>{t(verdict.label)}</StatusPill>
          <span className="text-xs tabular-nums text-[var(--text-ink-2)]">{points}</span>
        </div>
      </header>
      {prompt.length > 160 ? (
        <details className="group text-xs text-[var(--text-ink-2)]">
          <summary className="cursor-pointer break-words">
            <span className="group-open:hidden">{prompt.slice(0, 160).trimEnd()}… </span>
            <span className="font-medium text-[var(--brand-text)] group-open:hidden">{t('gradingStudio.live.showQuestion')}</span>
            <span className="hidden font-medium text-[var(--brand-text)] group-open:inline">{t('gradingStudio.live.hideQuestion')}</span>
          </summary>
          <p className="mt-1 whitespace-pre-wrap break-words">{prompt}</p>
        </details>
      ) : prompt && <p className="whitespace-pre-wrap break-words text-xs text-[var(--text-ink-2)]">{prompt}</p>}
      <dl className="space-y-1.5">
        {card.answer !== null && <div>
          <dt className="text-xs font-medium text-[var(--text-ink-2)]">{t('gradingStudio.live.studentAnswer')}</dt>
          <dd className="text-[var(--text-ink)]"><ResponseValue value={card.answer} /></dd>
        </div>}
        {card.expected !== null && <div>
          <dt className="text-xs font-medium text-[var(--text-ink-2)]">{t(card.earned === null ? 'gradingStudio.live.modelAnswer' : 'gradingStudio.live.expectedAnswer')}</dt>
          <dd className="text-[var(--text-ink-2)]"><ResponseValue value={card.expected} /></dd>
        </div>}
      </dl>
    </article>
  );
}

function AnswerActivity({ activity, showHeading }: { activity: LiveAnswerActivity; showHeading: boolean }) {
  const t = useT();
  return (
    <section className="space-y-2">
      {(showHeading || activity.auto.count > 0) && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          {showHeading && <h3 className="min-w-0 truncate text-xs font-semibold text-[var(--text-ink)]" title={activity.title}>{activity.title}</h3>}
          {activity.auto.count > 0 && <span className="text-xs tabular-nums text-[var(--text-ink-2)]">
            {t('gradingStudio.live.autoPoints', { earned: activity.auto.earned, possible: activity.auto.possible })}
          </span>}
        </div>
      )}
      {activity.cards.map((card) => <AnswerCard key={card.id} card={card} />)}
    </section>
  );
}

export function LiveGradingAnswers({ session, attempt }: { session: LiveClassSession; attempt: LiveStudentAttempt }) {
  const t = useT();
  const { manualActivities, autoActivities, autoSummary, showActivityHeadings } = useMemo(
    () => buildLiveAnswerCards(session.elements, session.activities, attempt.answers),
    [session.elements, session.activities, attempt.answers],
  );
  if (!manualActivities.length && !autoActivities.length) {
    return <p className="rounded-xl border border-[var(--border-subtle)] p-4 text-sm text-[var(--text-ink-2)]">{t('gradingStudio.live.noAnswers')}</p>;
  }
  return (
    <div className="space-y-4">
      {manualActivities.map((activity) => <AnswerActivity key={activity.id} activity={activity} showHeading={showActivityHeadings} />)}
      {autoActivities.length > 0 && (
        <details key={`${session.id}:${attempt.studentId}`} className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <summary className="cursor-pointer rounded-xl px-3 py-2.5 text-xs font-semibold text-[var(--text-ink)]">
            {t(autoSummary.percent === null ? 'gradingStudio.live.autoSummaryNoPoints' : 'gradingStudio.live.autoSummary', {
              count: autoSummary.count,
              percent: autoSummary.percent ?? 0,
              attention: autoSummary.needsAttention,
            })}
          </summary>
          <div className="space-y-4 border-t border-[var(--border-subtle)] px-3 py-3">
            {autoActivities.map((activity) => <AnswerActivity key={activity.id} activity={activity} showHeading={showActivityHeadings} />)}
          </div>
        </details>
      )}
    </div>
  );
}
