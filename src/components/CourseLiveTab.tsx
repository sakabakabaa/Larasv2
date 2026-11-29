import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  Plus,
  Radio,
  Users,
  Wrench,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course, LiveClassSession } from '../types/lms';
import {
  computeLiveSessionWindow,
  formatJakartaDateShort,
  formatJakartaTime24,
  getJakartaMondayWeek,
  getJakartaTodayIso,
  isLiveResultsReleased,
  shiftIsoDate,
} from '../shared/liveClassHelpers';
import { isValidIsoDate, normalizeTimeToHHMM } from '../shared/calendarLayout';
import {
  evaluateLiveSessionDateWarnings,
  getBlockingEventsOnDate,
  type LiveSessionDateWarning,
} from '../shared/academicSchedule';
import { useI18n } from '../i18n';
import { sectionNameOf, useCourseSections } from './course/useCourseSections';
import { useStudentClasses } from './course/useStudentClasses';
import { studentsInSection } from '../shared/liveSessionAudience';

const DURATION_PRESETS = [45, 60, 90, 120] as const;

export const CourseLiveTab: React.FC<{ course: Course }> = ({ course }) => {
  const {
    role,
    liveSessions,
    assignments,
    students,
    currentStudent,
    academicTerms,
    academicCalendarEvents,
    createLiveSession,
    updateLiveSessionMeta,
    checkInLiveSession,
    navigate,
  } = useLMS();
  const { t, locale } = useI18n();
  const { sections: classSections } = useCourseSections(course.id, role === 'dosen');
  const studentClasses = useStudentClasses(course.id, role === 'dosen');
  const [newSectionId, setNewSectionId] = useState('');
  const localeKey: 'id' | 'en' = locale === 'en' ? 'en' : 'id';

  const defaultMeetingStart = useMemo(
    () => normalizeTimeToHHMM(course.meeting?.startTime ?? '', '10:00'),
    [course.meeting?.startTime]
  );

  const courseTerm = useMemo(
    () => (course.termId ? academicTerms.find((item) => item.id === course.termId) ?? null : null),
    [academicTerms, course.termId]
  );

  const sortedSections = useMemo(
    () => [...course.sections].sort((a, b) => a.week - b.week),
    [course.sections]
  );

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
  const [startTime, setStartTime] = useState(defaultMeetingStart);
  const [selectedRpsWeek, setSelectedRpsWeek] = useState<number | null>(null);
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [titleAutoFilled, setTitleAutoFilled] = useState(false);

  // Inline schedule editor for existing sessions (dosen)
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editStartTime, setEditStartTime] = useState('10:00');
  const [editRpsWeek, setEditRpsWeek] = useState<number | null>(null);
  const [editDurationMinutes, setEditDurationMinutes] = useState<number>(60);
  const [savingEdit, setSavingEdit] = useState(false);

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

  const createWarnings = useMemo(
    () =>
      evaluateLiveSessionDateWarnings({
        dateIso: date,
        courseTerm,
        events: academicCalendarEvents,
        existingSessions: courseSessions,
      }),
    [date, courseTerm, academicCalendarEvents, courseSessions]
  );

  const editWarnings = useMemo(
    () =>
      editingSessionId
        ? evaluateLiveSessionDateWarnings({
            dateIso: editDate,
            courseTerm,
            events: academicCalendarEvents,
            existingSessions: courseSessions,
            excludeSessionId: editingSessionId,
          })
        : [],
    [editingSessionId, editDate, courseTerm, academicCalendarEvents, courseSessions]
  );

  const renderWarningText = (w: LiveSessionDateWarning): string => {
    if (w.kind === 'blocked_day') {
      return t('courseLive.warn.blockedDay', { titles: w.titles.join(', ') });
    }
    if (w.kind === 'outside_term') {
      return t('courseLive.warn.outsideTerm', {
        term: w.termName,
        start: w.startDate,
        end: w.endDate,
      });
    }
    return t('courseLive.warn.sameDayConflict', { title: w.sessionTitle });
  };

  const clampDuration = (val: number) => Math.max(15, Math.min(240, Math.round(val || 60)));

  const handleSelectRpsWeekForCreate = (raw: string) => {
    if (!raw) {
      setSelectedRpsWeek(null);
      return;
    }
    const wk = Number(raw);
    const sec = sortedSections.find((s) => s.week === wk);
    if (!sec) return;
    setSelectedRpsWeek(sec.week);
    if (sec.date && isValidIsoDate(sec.date)) {
      setDate(sec.date);
    }
    setStartTime(defaultMeetingStart);
    if (!title.trim() || titleAutoFilled) {
      const suggested = sec.title
        ? `${t('rps.weekShort', { week: sec.week })} · ${sec.title}`
        : t('rps.weekShort', { week: sec.week });
      setTitle(suggested);
      setTitleAutoFilled(true);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !isValidIsoDate(date)) return;
    const created = await createLiveSession(course.id, title, date, startTime, {
      rpsWeek: selectedRpsWeek,
      durationMinutes: clampDuration(durationMinutes),
      sectionId: classSections.length > 0 && newSectionId ? newSectionId : null,
    });
    if (!created) return;
    setCreating(false);
    setNewSectionId('');
    setTitle('');
    setTitleAutoFilled(false);
    setSelectedRpsWeek(null);
    setDurationMinutes(60);
    navigate({ view: 'builder', courseId: course.id, sessionId: created.id });
  };

  const startEditSession = (session: LiveClassSession) => {
    setEditingSessionId(session.id);
    setEditTitle(session.title);
    setEditDate(session.scheduledDate);
    setEditStartTime(normalizeTimeToHHMM(session.startTime, defaultMeetingStart));
    setEditRpsWeek(session.rpsWeek ?? null);
    setEditDurationMinutes(session.durationMinutes ?? 60);
  };

  const handleSelectRpsWeekForEdit = (raw: string) => {
    if (!raw) {
      setEditRpsWeek(null);
      return;
    }
    const wk = Number(raw);
    const sec = sortedSections.find((s) => s.week === wk);
    if (!sec) return;
    setEditRpsWeek(sec.week);
    if (sec.date && isValidIsoDate(sec.date)) {
      setEditDate(sec.date);
    }
    setEditStartTime(defaultMeetingStart);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSessionId || !editTitle.trim() || !isValidIsoDate(editDate) || savingEdit) return;
    setSavingEdit(true);
    try {
      const ok = await updateLiveSessionMeta(editingSessionId, {
        title: editTitle.trim(),
        scheduledDate: editDate,
        startTime: editStartTime,
        rpsWeek: editRpsWeek,
        durationMinutes: clampDuration(editDurationMinutes),
      });
      if (ok) {
        setEditingSessionId(null);
      }
    } finally {
      setSavingEdit(false);
    }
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
            const blockingEvents = getBlockingEventsOnDate(
              day.iso,
              academicCalendarEvents,
              courseTerm?.id ?? null
            );
            const isBlockedDay = blockingEvents.length > 0;
            const hasItems = bucket.sessions.length > 0 || bucket.deadlines.length > 0;

            return (
              <div
                key={day.iso}
                title={isBlockedDay ? blockingEvents.map((e) => e.title).join(' · ') : undefined}
                className={`rounded-xl border p-3 flex flex-col gap-2 min-h-[116px] ${
                  day.isToday
                    ? 'bg-[var(--brand-tint)]/35 border-[var(--brand-action)]/45'
                    : isBlockedDay
                    ? 'bg-[var(--semantic-danger-tint)]/55 border-[var(--semantic-danger)]/30'
                    : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`text-xs font-semibold truncate ${
                      day.isToday
                        ? 'text-[var(--brand-text)]'
                        : isBlockedDay
                        ? 'text-[var(--semantic-danger)]'
                        : 'text-[var(--text-ink)]'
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

                {isBlockedDay && (
                  <p className="text-[10.5px] font-medium text-[var(--semantic-danger)] line-clamp-2 leading-snug">
                    {blockingEvents.map((e) => e.title).join(' · ')}
                  </p>
                )}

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
            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              {sortedSections.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                    {t('courseLive.fromRpsWeek')}
                  </label>
                  <select
                    value={selectedRpsWeek ?? ''}
                    onChange={(e) => handleSelectRpsWeekForCreate(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[var(--border-strong)] text-xs bg-[var(--bg-surface)] text-[var(--text-ink)]"
                  >
                    <option value="">{t('courseLive.fromRpsWeekManual')}</option>
                    {sortedSections.map((sec) => (
                      <option key={sec.id} value={sec.week}>
                        {t('rps.weekShort', { week: sec.week })}
                        {sec.title ? ` · ${sec.title}` : ''}
                        {sec.date ? ` (${sec.date})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className={sortedSections.length > 0 ? 'sm:col-span-1 lg:col-span-2' : 'sm:col-span-2'}>
                <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                  {t('courseLive.sessionTitle')}
                </label>
                <input
                  required
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    setTitleAutoFilled(false);
                  }}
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
                    required
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-2 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono bg-[var(--bg-surface)] text-[var(--text-ink)]"
                  />
                  <input
                    required
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-24 px-2 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono bg-[var(--bg-surface)] text-[var(--text-ink)]"
                  />
                </div>
              </div>
            </div>

            {classSections.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="live-create-class"
                  className="text-xs font-medium text-[var(--text-ink-2)]"
                >
                  {t('sections.audience')}
                </label>
                <select
                  id="live-create-class"
                  value={newSectionId}
                  onChange={(e) => setNewSectionId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                >
                  <option value="">{t('sections.wholeCourse')}</option>
                  {classSections.map((sec) => (
                    <option key={sec.id} value={sec.id}>
                      {t('sections.label', { name: sec.name })}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-[var(--text-ink-2)] mr-1">
                  {t('courseLive.duration')}
                </span>
                {DURATION_PRESETS.map((preset) => {
                  const active = durationMinutes === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setDurationMinutes(preset)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-mono-tabular font-semibold border transition-colors ${
                        active
                          ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] border-[var(--brand-action)]'
                          : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]'
                      }`}
                    >
                      {t('courseLive.durationMinutesShort', { minutes: preset })}
                    </button>
                  );
                })}
                <div className="inline-flex items-center gap-1 ml-1">
                  <input
                    type="number"
                    min={15}
                    max={240}
                    step={5}
                    aria-label={t('courseLive.durationCustomAria')}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-16 px-2 py-1 rounded-lg border border-[var(--border-strong)] text-xs font-mono-tabular bg-[var(--bg-surface)] text-[var(--text-ink)]"
                  />
                  <span className="text-[11px] text-[var(--text-ink-3)]">
                    {t('courseLive.minutesUnit')}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setCreating(false)}
                  className="px-3 py-2 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
                >
                  {t('courseLive.openBuilder')}
                </button>
              </div>
            </div>

            {createWarnings.length > 0 && (
              <div className="rounded-lg border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)] px-3 py-2 space-y-1">
                {createWarnings.map((w, idx) => (
                  <p
                    key={`${w.kind}-${idx}`}
                    className="text-xs text-[var(--semantic-warning)] flex items-start gap-1.5"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{renderWarningText(w)}</span>
                  </p>
                ))}
              </div>
            )}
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

              const isEditingThis = editingSessionId === session.id;
              const sessionDuration = session.durationMinutes ?? 60;

              return (
                <div
                  key={session.id}
                  className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5 space-y-4"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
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
                      {typeof session.rpsWeek === 'number' && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold font-mono-tabular bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] border border-[var(--semantic-info)]/25">
                          {t('courseLive.rpsWeekBadge', { week: session.rpsWeek })}
                        </span>
                      )}
                      {role === 'dosen' && sectionNameOf(classSections, session.sectionId) && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]">
                          {t('sections.label', { name: sectionNameOf(classSections, session.sectionId) ?? '' })}
                        </span>
                      )}
                      <span className="text-xs font-mono-tabular text-[var(--text-ink-3)] inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5" />
                        {formatJakartaDateShort(session.scheduledDate, localeKey)} ·{' '}
                        {formatJakartaTime24(session.startTime)}
                      </span>
                      <span className="text-xs font-mono-tabular text-[var(--text-ink-3)] inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {t('courseLive.durationMinutesShort', { minutes: sessionDuration })}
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
                            total: studentsInSection(students, session.sectionId, studentClasses).length,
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
                            isEditingThis ? setEditingSessionId(null) : startEditSession(session)
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap shrink-0"
                        >
                          <CalendarClock className="w-3.5 h-3.5" />
                          {t('courseLive.editSchedule')}
                        </button>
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

                  {role === 'dosen' && isEditingThis && (
                    <form
                      onSubmit={handleSaveEdit}
                      className="pt-3 border-t border-[var(--border-subtle)] space-y-3"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                        {sortedSections.length > 0 && (
                          <div>
                            <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                              {t('courseLive.fromRpsWeek')}
                            </label>
                            <select
                              value={editRpsWeek ?? ''}
                              onChange={(e) => handleSelectRpsWeekForEdit(e.target.value)}
                              className="w-full px-2.5 py-2 rounded-lg border border-[var(--border-strong)] text-xs bg-[var(--bg-surface)] text-[var(--text-ink)]"
                            >
                              <option value="">{t('courseLive.fromRpsWeekManual')}</option>
                              {sortedSections.map((sec) => (
                                <option key={sec.id} value={sec.week}>
                                  {t('rps.weekShort', { week: sec.week })}
                                  {sec.title ? ` · ${sec.title}` : ''}
                                  {sec.date ? ` (${sec.date})` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                        <div className={sortedSections.length > 0 ? 'sm:col-span-1 lg:col-span-2' : 'sm:col-span-2'}>
                          <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                            {t('courseLive.sessionTitle')}
                          </label>
                          <input
                            required
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] text-sm bg-[var(--bg-surface)] text-[var(--text-ink)]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
                            {t('courseLive.dateTime')}
                          </label>
                          <div className="flex gap-1.5">
                            <input
                              required
                              type="date"
                              value={editDate}
                              onChange={(e) => setEditDate(e.target.value)}
                              className="w-full px-2 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono bg-[var(--bg-surface)] text-[var(--text-ink)]"
                            />
                            <input
                              required
                              type="time"
                              value={editStartTime}
                              onChange={(e) => setEditStartTime(e.target.value)}
                              className="w-24 px-2 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono bg-[var(--bg-surface)] text-[var(--text-ink)]"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-medium text-[var(--text-ink-2)] mr-1">
                            {t('courseLive.duration')}
                          </span>
                          {DURATION_PRESETS.map((preset) => {
                            const active = editDurationMinutes === preset;
                            return (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => setEditDurationMinutes(preset)}
                                className={`px-2.5 py-1 rounded-lg text-xs font-mono-tabular font-semibold border transition-colors ${
                                  active
                                    ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] border-[var(--brand-action)]'
                                    : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]'
                                }`}
                              >
                                {t('courseLive.durationMinutesShort', { minutes: preset })}
                              </button>
                            );
                          })}
                          <div className="inline-flex items-center gap-1 ml-1">
                            <input
                              type="number"
                              min={15}
                              max={240}
                              step={5}
                              aria-label={t('courseLive.durationCustomAria')}
                              value={editDurationMinutes}
                              onChange={(e) => setEditDurationMinutes(Number(e.target.value))}
                              className="w-16 px-2 py-1 rounded-lg border border-[var(--border-strong)] text-xs font-mono-tabular bg-[var(--bg-surface)] text-[var(--text-ink)]"
                            />
                            <span className="text-[11px] text-[var(--text-ink-3)]">
                              {t('courseLive.minutesUnit')}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 ml-auto">
                          <button
                            type="button"
                            onClick={() => setEditingSessionId(null)}
                            className="px-3 py-1.5 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
                          >
                            {t('common.cancel')}
                          </button>
                          <button
                            type="submit"
                            disabled={savingEdit}
                            className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
                          >
                            {t('calendar.modal.save')}
                          </button>
                        </div>
                      </div>

                      {editWarnings.length > 0 && (
                        <div className="rounded-lg border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)] px-3 py-2 space-y-1">
                          {editWarnings.map((w, idx) => (
                            <p
                              key={`edit-${w.kind}-${idx}`}
                              className="text-xs text-[var(--semantic-warning)] flex items-start gap-1.5"
                            >
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                              <span>{renderWarningText(w)}</span>
                            </p>
                          ))}
                        </div>
                      )}
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
