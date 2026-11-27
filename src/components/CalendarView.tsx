import React, { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, Clock, Radio } from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { api } from '../data/api';
import { ForbiddenState } from './states';
import { useI18n } from '../i18n';

interface CalItem {
  id: string;
  date: string;
  time: string;
  title: string;
  courseCode: string;
  accentColor: string;
  kind: 'live_class' | 'assignment' | 'exam';
  onClick: () => void;
}

export const CalendarView: React.FC<{
  embedded?: boolean;
  filterCourseId?: string;
}> = ({ embedded = false, filterCourseId }) => {
  const { role, courses, assignments, exams, liveSessions, navigate } = useLMS();
  const { t, formatDate } = useI18n();
  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [courseFilter, setCourseFilter] = useState<string>(filterCourseId ?? 'all');
  const effectiveCourseFilter = filterCourseId ?? courseFilter;

  const items = useMemo<CalItem[]>(() => {
    const out: CalItem[] = [];
    const courseMap = new Map(courses.map((c) => [c.id, c]));

    for (const ls of liveSessions) {
      const c = courseMap.get(ls.courseId);
      if (!c) continue;
      if (effectiveCourseFilter !== 'all' && c.id !== effectiveCourseFilter) continue;
      out.push({
        id: ls.id,
        date: ls.scheduledDate,
        time: ls.startTime,
        title: t('calendar.liveClassItem', { title: ls.title }),
        courseCode: c.code,
        accentColor: c.accentColor,
        kind: 'live_class',
        onClick: () => navigate({ view: 'live_class', courseId: c.id, sessionId: ls.id }),
      });
    }

    for (const asg of assignments) {
      const c = courseMap.get(asg.courseId);
      if (!c) continue;
      if (effectiveCourseFilter !== 'all' && c.id !== effectiveCourseFilter) continue;
      out.push({
        id: asg.id,
        date: asg.dueDate,
        time: asg.dueTime,
        title: t('calendar.deadlineItem', { title: asg.title }),
        courseCode: c.code,
        accentColor: c.accentColor,
        kind: 'assignment',
        onClick: () => navigate({ view: 'assignment', courseId: c.id, assignmentId: asg.id }),
      });
    }

    for (const ex of exams) {
      const c = courseMap.get(ex.courseId);
      if (!c) continue;
      if (effectiveCourseFilter !== 'all' && c.id !== effectiveCourseFilter) continue;
      out.push({
        id: ex.id,
        date: ex.date,
        time: ex.time,
        title: t('calendar.examItem', { title: ex.title, room: ex.room }),
        courseCode: c.code,
        accentColor: c.accentColor,
        kind: 'exam',
        onClick: () => navigate({ view: 'course', courseId: c.id, tab: 'ringkasan' }),
      });
    }

    return out.sort((a, b) => a.date.localeCompare(b.date));
  }, [courses, assignments, exams, liveSessions, effectiveCourseFilter, navigate, t]);

  const weekDays = [
    '2026-10-12',
    '2026-10-13',
    '2026-10-14',
    '2026-10-15',
    '2026-10-16',
    '2026-10-17',
    '2026-10-18',
  ].map((iso) => ({
    iso,
    label: formatDate(`${iso}T00:00:00`, { weekday: 'short', day: 'numeric', month: 'short' }),
  }));

  if (role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  return (
    <div className={embedded ? 'space-y-4' : 'max-w-6xl mx-auto px-5 sm:px-8 py-8 space-y-6'}>
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          {!embedded && (
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
              {t('calendar.eyebrow')}
            </p>
          )}
          <h2 className={`${embedded ? 'text-base font-semibold' : 'text-2xl font-semibold mt-1'} tracking-tight text-[var(--text-ink)]`}>
            {t('calendar.heading')}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!filterCourseId && (
            <select
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)]"
            >
              <option value="all">{t('calendar.allCourses')}</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code}
                </option>
              ))}
            </select>
          )}

          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`px-3 py-1 rounded-md font-medium ${
                viewMode === 'week' ? 'bg-[var(--brand-action)] text-white' : 'text-[var(--text-ink-2)]'
              }`}
            >
              {t('calendar.thisWeek')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`px-3 py-1 rounded-md font-medium ${
                viewMode === 'month' ? 'bg-[var(--brand-action)] text-white' : 'text-[var(--text-ink-2)]'
              }`}
            >
              {t('calendar.allUpcoming')}
            </button>
          </div>
        </div>
      </header>

      {viewMode === 'week' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {weekDays.map((day) => {
            const dayItems = items.filter((it) => it.date === day.iso);
            const isToday = day.iso === api.schedule.getTodayIso();
            return (
              <div
                key={day.iso}
                className={`bg-[var(--bg-surface)] rounded-xl border p-4 space-y-3 ${
                  isToday ? 'border-[var(--brand-action)]/40 ring-1 ring-[var(--brand-action)]/25' : 'border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <p className={`text-xs font-semibold ${isToday ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-2)]'}`}>
                    {day.label}
                  </p>
                  <span className="text-[11px] font-mono text-[var(--text-ink-3)] tabular-nums">
                    {dayItems.length}
                  </span>
                </div>

                {dayItems.length === 0 ? (
                  <p className="text-xs text-[var(--text-ink-3)] py-2">{t('calendar.empty')}</p>
                ) : (
                  <div className="space-y-2">
                    {dayItems.map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={it.onClick}
                        className="w-full text-left p-2.5 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] transition-colors space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono font-medium text-[var(--text-ink-2)]">
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: it.accentColor }}
                            />
                            {it.courseCode}
                          </span>
                          {it.kind === 'live_class' && (
                            <Radio className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                          )}
                        </div>
                        <p className="text-xs font-medium text-[var(--text-ink)] line-clamp-2">{it.title}</p>
                        <p className="text-[11px] text-[var(--text-ink-3)] font-mono tabular-nums flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          {it.time}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl divide-y divide-[var(--border-subtle)] overflow-hidden">
          {items.map((it) => (
            <button
              key={it.id}
              type="button"
              onClick={it.onClick}
              className="w-full text-left px-5 py-3.5 hover:bg-[var(--bg-surface-2)] transition-colors flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3 min-w-0">
                <CalendarIcon className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text-ink)] truncate">{it.title}</p>
                  <p className="text-xs text-[var(--text-ink-3)] font-mono tabular-nums mt-0.5">
                    {it.courseCode} · {it.date} · {it.time}
                  </p>
                </div>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium whitespace-nowrap ${
                  it.kind === 'live_class'
                    ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30/80'
                    : it.kind === 'exam'
                    ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30/80'
                    : 'bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]'
                }`}
              >
                {it.kind === 'live_class'
                  ? t('calendar.kind.live')
                  : it.kind === 'exam'
                  ? t('calendar.kind.exam')
                  : t('calendar.kind.assignment')}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
