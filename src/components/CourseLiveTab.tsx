import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Plus,
  Radio,
  Users,
  Wrench,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course } from '../types/lms';
import {
  computeLiveSessionWindow,
  formatJakartaDateShort,
  formatJakartaTime24,
  getJakartaMondayWeek,
  getJakartaTodayIso,
  isLiveResultsReleased,
  shiftIsoDate,
} from '../shared/liveClassHelpers';
import { useI18n } from '../i18n';

export const CourseLiveTab: React.FC<{ course: Course }> = ({ course }) => {
  const {
    role,
    liveSessions,
    assignments,
    students,
    currentStudent,
    createLiveSession,
    checkInLiveSession,
    navigate,
  } = useLMS();
  const { t, locale } = useI18n();
  const localeKey: 'id' | 'en' = locale === 'en' ? 'en' : 'id';

  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Real current week anchored on today's date in Asia/Jakarta (Monday start)
  const [weekAnchorIso, setWeekAnchorIso] = useState(() => getJakartaTodayIso(new Date()));
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => getJakartaTodayIso(new Date()));
  const [startTime, setStartTime] = useState('10:00');

  const week = useMemo(
    () => getJakartaMondayWeek(weekAnchorIso, localeKey, now),
    [weekAnchorIso, localeKey, now]
  );

  const courseSessions = useMemo(
    () => liveSessions.filter((s) => s.courseId === course.id),
    [course.id, liveSessions]
  );

  const courseAssignments = useMemo(
    () => assignments.filter((a) => a.courseId === course.id && (role === 'dosen' || a.published)),
    [assignments, course.id, role]
  );

  const weekItemsByDay = useMemo(() => {
    const map: Record<
      string,
      {
        sessions: typeof courseSessions;
        deadlines: typeof courseAssignments;
      }
    > = {};
    for (const day of week.days) {
      map[day.iso] = {
        sessions: courseSessions.filter((s) => s.scheduledDate === day.iso),
        deadlines: courseAssignments.filter((a) => a.dueDate === day.iso),
      };
    }
    return map;
  }, [courseAssignments, courseSessions, week.days]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const created = await createLiveSession(course.id, title, date, startTime);
    if (!created) return;
    setCreating(false);
    setTitle('');
    navigate({ view: 'builder', courseId: course.id, sessionId: created.id });
  };

  if (role === 'admin') {
    return null;
  }

  return (
    <div className="space-y-6 overflow-x-hidden">
      {/* Real Current Week Board (Monday start in Asia/Jakarta) */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[var(--text-ink)]">
              {t('courseLive.week.title')}
            </h2>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5 font-mono-tabular">
              {formatJakartaDateShort(week.mondayIso, localeKey)} –{' '}
              {formatJakartaDateShort(week.sundayIso, localeKey)}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setWeekAnchorIso((iso) => shiftIsoDate(iso, -7))}
              aria-label={t('courseLive.week.prevWeek')}
              className="p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setWeekAnchorIso(getJakartaTodayIso(new Date()))}
              className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
            >
              {t('courseLive.week.today')}
            </button>
            <button
              type="button"
              onClick={() => setWeekAnchorIso((iso) => shiftIsoDate(iso, 7))}
              aria-label={t('courseLive.week.nextWeek')}
              className="p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 7-day Monday-to-Sunday grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
          {week.days.map((day) => {
            const bucket = weekItemsByDay[day.iso];
            const hasItems = bucket.sessions.length > 0 || bucket.deadlines.length > 0;

            return (
              <div
                key={day.iso}
                className={`rounded-xl border p-3 flex flex-col gap-2 min-h-[116px] ${
                  day.isToday
                    ? 'bg-[var(--brand-tint)]/35 border-[var(--brand-action)]/45'
                    : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`text-xs font-semibold truncate ${
                      day.isToday ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink)]'
                    }`}
                  >
                    {day.label}
                  </span>
                  {day.isToday && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--brand-action)] text-white shrink-0">
                      {t('courseLive.week.todayBadge')}
                    </span>
                  )}
                </div>

                {!hasItems ? (
                  <p className="text-[11px] text-[var(--text-ink-3)] mt-auto">
                    {t('courseLive.week.emptyDay')}
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {bucket.sessions.map((sess) => {
                      const win = computeLiveSessionWindow(sess, now, localeKey);
                      const isCancelled = sess.status === 'cancelled';
                      return (
                        <button
                          key={sess.id}
                          type="button"
                          onClick={() =>
                            navigate({ view: 'live_class', courseId: course.id, sessionId: sess.id })
                          }
                          className={`w-full text-left p-2 rounded-lg bg-[var(--bg-surface)] border transition-colors space-y-0.5 ${
                            isCancelled
                              ? 'border-[var(--semantic-danger)]/35 opacity-75 hover:border-[var(--semantic-danger)]'
                              : 'border-[var(--brand-action)]/30 hover:border-[var(--brand-action)]'
                          }`}
                        >
                          <div
                            className={`flex items-center justify-between gap-1 text-[10px] font-semibold ${
                              isCancelled ? 'text-[var(--semantic-danger)]' : 'text-[var(--brand-text)]'
                            }`}
                          >
                            <span className="truncate">
                              {isCancelled
                                ? t('courseLive.status.cancelled')
                                : t('courseLive.week.liveClassTag')}
                            </span>
                            <span className="font-mono-tabular shrink-0">
                              {formatJakartaTime24(sess.startTime)}
                            </span>
                          </div>
                          <p
                            className={`text-xs font-medium text-[var(--text-ink)] line-clamp-2 leading-snug ${
                              isCancelled ? 'line-through text-[var(--text-ink-3)]' : ''
                            }`}
                          >
                            {sess.title}
                          </p>
                          <p className="text-[10px] text-[var(--text-ink-3)] truncate">
                            {isCancelled ? t('liveClass.pre.cancelledPill') : win.joinWindowLabel}
                          </p>
                        </button>
                      );
                    })}

                    {bucket.deadlines.map((asg) => (
                      <button
                        key={asg.id}
                        type="button"
                        onClick={() =>
                          navigate({
                            view: 'assignment',
                            courseId: course.id,
                            assignmentId: asg.id,
                          })
                        }
                        className="w-full text-left p-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/35 hover:border-[var(--semantic-warning)] transition-colors space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-1 text-[10px] font-semibold text-[var(--semantic-warning)]">
                          <span className="inline-flex items-center gap-1 truncate">
                            <ClipboardList className="w-3 h-3 shrink-0" />
                            <span className="truncate">{t('courseLive.week.deadlineTag')}</span>
                          </span>
                          <span className="font-mono-tabular shrink-0">
                            {formatJakartaTime24(asg.dueTime)}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-[var(--text-ink)] line-clamp-2 leading-snug">
                          {asg.title}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Live Class Sessions List + Lecturer Schedule Action */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-ink)]">{t('courseLive.title')}</h2>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
              {role === 'dosen'
                ? t('courseLive.introLecturer')
                : t('courseLive.introStudent')}
            </p>
          </div>
          {role === 'dosen' && (
            <button
              type="button"
              onClick={() => setCreating((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              {t('courseLive.schedule')}
            </button>
          )}
        </div>

        {creating && role === 'dosen' && (
          <form
            onSubmit={handleCreate}
            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
          >
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                {t('courseLive.sessionTitle')}
              </label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Woche 5 · Hörverstehen & Dialog am Bahnhof"
                className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm bg-[var(--bg-surface)] text-[var(--text-ink)]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                {t('courseLive.dateTime')}
              </label>
              <div className="flex gap-1.5">
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full px-2 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono bg-[var(--bg-surface)] text-[var(--text-ink)]"
                />
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-24 px-2 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono bg-[var(--bg-surface)] text-[var(--text-ink)]"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
              >
                {t('courseLive.openBuilder')}
              </button>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="px-3 py-2 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
              >
                {t('common.cancel')}
              </button>
            </div>
          </form>
        )}

        {courseSessions.length === 0 ? (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-10 text-center">
            <Radio className="w-7 h-7 text-[var(--text-ink-3)] mx-auto" />
            <p className="text-sm font-medium text-[var(--text-ink)] mt-2">
              {t('courseLive.emptyForCourse', { code: course.code })}
            </p>
            {role === 'dosen' && (
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="mt-3 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
              >
                {t('courseLive.scheduleFirst')}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {courseSessions.map((session) => {
              const myAttempt = session.attempts[currentStudent.id];
              const checkedInCount = Object.keys(session.attempts).length;
              const totalPoints = session.elements.reduce((acc, el) => acc + el.points, 0);
              const win = computeLiveSessionWindow(session, now, localeKey);
              const released = isLiveResultsReleased(session, myAttempt);

              return (
                <div
                  key={session.id}
                  className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                          win.displayStatus === 'live'
                            ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border-[var(--semantic-success)]/30'
                            : win.displayStatus === 'scheduled'
                            ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] border-[var(--brand-action)]/25'
                            : win.displayStatus === 'completed'
                            ? 'bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] border-[var(--border-subtle)]'
                            : win.displayStatus === 'cancelled'
                            ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border-[var(--semantic-danger)]/30'
                            : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30'
                        }`}
                      >
                        {win.displayStatus === 'live' && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-success)]" />
                        )}
                        {win.displayStatus === 'live'
                          ? t('liveClass.lecturer.statusLive')
                          : win.displayStatus === 'completed'
                          ? t('liveClass.lecturer.statusEnded')
                          : win.displayStatus === 'cancelled'
                          ? t('liveClass.lecturer.statusCancelled')
                          : t('liveClass.lecturer.statusNotStarted')}
                      </span>
                      <span className="text-xs font-mono-tabular text-[var(--text-ink-3)] inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {formatJakartaDateShort(session.scheduledDate, localeKey)} ·{' '}
                        {formatJakartaTime24(session.startTime)}
                      </span>
                      <span className="text-xs text-[var(--text-ink-3)] tabular-nums">
                        {t('courseLive.activities', {
                          count: session.elements.length,
                          points: totalPoints,
                        })}
                      </span>
                    </div>
                    <h3
                      className={`text-base font-semibold text-[var(--text-ink)] truncate ${
                        session.status === 'cancelled' ? 'line-through opacity-65' : ''
                      }`}
                    >
                      {session.title}
                    </h3>
                    <p className="text-xs text-[var(--text-ink-3)] flex flex-wrap items-center gap-3">
                      <span>
                        {session.status === 'cancelled'
                          ? t('liveClass.pre.cancelledDesc')
                          : win.joinWindowLabel}
                      </span>
                      {role === 'dosen' && (
                        <span className="inline-flex items-center gap-1 text-[var(--text-ink-2)] font-medium tabular-nums">
                          <Users className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                          {t('liveClass.lecturer.presentSummary', {
                            present: checkedInCount,
                            total: students.length,
                          })}
                        </span>
                      )}
                      {role === 'mahasiswa' && myAttempt?.submittedAt && session.status !== 'cancelled' && (
                        <span className="text-[var(--semantic-success)] font-medium tabular-nums">
                          {t('courseLive.submittedAt', {
                            time: formatJakartaTime24(myAttempt.submittedAt),
                          })}
                          {released && myAttempt.score !== undefined
                            ? ` ${t('courseLive.score', {
                                score: myAttempt.score,
                                total: totalPoints,
                              })}`
                            : ''}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {role === 'dosen' ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            navigate({ view: 'builder', courseId: course.id, sessionId: session.id })
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap shrink-0"
                        >
                          <Wrench className="w-3.5 h-3.5" />
                          {t('courseLive.editBuilder')}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            navigate({ view: 'live_class', courseId: course.id, sessionId: session.id })
                          }
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap shrink-0"
                        >
                          {t('courseLive.monitor')}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={session.status === 'draft'}
                          onClick={() => {
                            if (session.status !== 'cancelled' && !myAttempt && win.joinWindowOpen) {
                              checkInLiveSession(session.id);
                            }
                            navigate({ view: 'live_class', courseId: course.id, sessionId: session.id });
                          }}
                          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 ${
                            session.status === 'cancelled'
                              ? 'border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] hover:brightness-95'
                              : 'bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]'
                          }`}
                        >
                          {session.status === 'cancelled'
                            ? t('courseLive.status.cancelled')
                            : released
                            ? t('courseLive.viewResults')
                            : myAttempt
                            ? t('courseLive.continueActivity')
                            : win.joinWindowOpen
                            ? t('liveClass.pre.checkInAction')
                            : t('courseLive.openPreview')}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                        {session.status === 'draft' && (
                          <span className="text-[11px] text-[var(--text-ink-3)]">
                            {t('courseLive.disabledDraftReason')}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
