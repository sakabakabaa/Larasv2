import { Fragment, useMemo } from 'react';
import { groupElementsIntoRows } from '../../data/builderCatalog';
import { useT } from '../../i18n';
import { groupIntoActivities } from '../../shared/activities';
import type { LiveClassSession, LiveStudentAttempt } from '../../types/lms';
import { ActivityElementRenderer } from '../ActivityElementRenderer';

export function LiveActivityAnswers({ session, attempt, showSubtitles = true, showPlannedTime = true }: {
  session: LiveClassSession;
  attempt?: LiveStudentAttempt;
  showSubtitles?: boolean;
  showPlannedTime?: boolean;
}) {
  const t = useT();
  const groups = useMemo(
    () => groupIntoActivities(session.elements, session.activities, { legacy: 'per-element' }),
    [session.elements, session.activities],
  );

  if (groups.length === 0) return (
    <p className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center text-sm text-[var(--text-ink-3)]">
      {t('liveClass.lecturer.activitiesEmpty')}
    </p>
  );

  return (
    <div className="space-y-5">
      {groups.map((group) => {
        const rows = groupElementsIntoRows(group.elements).map((row) => (
          <div key={row.id} className={row.isTwoCol
            ? 'grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch'
            : 'grid grid-cols-1 gap-4'}>
            {row.items.map(({ element }) => (
              <ActivityElementRenderer
                key={element.id}
                element={element}
                index={session.elements.findIndex((candidate) => candidate.id === element.id)}
                value={attempt?.answers[element.id]}
                readOnly
                showResults={session.status === 'completed'}
                activityShowIndonesianSubtitle={showSubtitles}
                showPlannedTime={showPlannedTime}
              />
            ))}
          </div>
        ));
        if (group.elements.length <= 1) return <Fragment key={group.id}>{rows}</Fragment>;
        return (
          <section key={group.id} className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-4">
            <h3 className="text-sm font-semibold text-[var(--text-ink)]">
              <span className="font-mono-tabular text-[var(--text-ink-3)] mr-2">
                {String(group.index + 1).padStart(2, '0')}
              </span>
              {group.title}
            </h3>
            <div className="space-y-4">{rows}</div>
          </section>
        );
      })}
    </div>
  );
}
