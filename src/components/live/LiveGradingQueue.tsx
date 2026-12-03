import { useMemo } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import { liveAttemptNeedsGrading } from '../../shared/liveClassHelpers';
import { routeToPath } from '../../shared/navigationHistory';

export function LiveGradingQueue({ courseId }: { courseId?: string }) {
  const { liveSessions, getCourseById, navigate } = useLMS();
  const t = useT();
  const queue = useMemo(() => liveSessions
    .filter((session) => !courseId || session.courseId === courseId)
    .map((session) => ({
      session,
      pending: Object.values(session.attempts).filter(liveAttemptNeedsGrading).length,
    }))
    .sort((first, second) => second.pending - first.pending), [liveSessions, courseId]);
  const pendingCount = queue.reduce((total, item) => total + item.pending, 0);

  return (
    <details className="mb-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
      <summary className="cursor-pointer px-4 py-2 text-sm font-semibold text-[var(--text-ink)]">
        {t('tugas.liveQueue')}
        <span className="ml-2 text-xs font-normal text-[var(--text-ink-3)]">
          {t('liveClass.lecturer.pendingAnswers', { count: pendingCount })}
        </span>
      </summary>
      {queue.length === 0 ? (
        <p className="px-4 py-3 text-sm text-[var(--text-ink-3)]">{t('tugas.liveQueueEmpty')}</p>
      ) : (
        <ul className="max-h-64 overflow-y-auto divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          {queue.map(({ session, pending }) => {
            const target = {
              view: 'live_class',
              courseId: session.courseId,
              sessionId: session.id,
              tab: 'work',
            } as const;
            return (
              <li key={session.id}>
                <a
                  href={routeToPath(target)}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
                    event.preventDefault();
                    navigate(target);
                  }}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 text-sm text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--brand-text)]"
                >
                  <span className="inline-flex items-center gap-2 font-medium">
                    {!courseId && (
                      <span className="text-xs text-[var(--text-ink-3)]">{getCourseById(session.courseId)?.code}</span>
                    )}
                    {session.title}
                    <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </span>
                  <span className="text-xs text-[var(--text-ink-3)]">
                    {t('liveClass.lecturer.pendingAnswers', { count: pending })}
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </details>
  );
}
