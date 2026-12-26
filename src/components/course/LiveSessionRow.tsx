import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CalendarClock,
  Clock,
  Radio,
  Trash2,
  Users,
  Wrench,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import type { Course, LiveClassSession } from '../../types/lms';
import type { ClassSection } from '../../data/api/types';
import type { StudentSectionMap } from '../../shared/gradebookClassView';
import {
  computeLiveSessionWindow,
  formatJakartaDateShort,
  formatJakartaTime24,
  isLiveResultsReleased,
} from '../../shared/liveClassHelpers';
import { isValidIsoDate, normalizeTimeToHHMM } from '../../shared/calendarLayout';
import {
  evaluateLiveSessionDateWarnings,
  type LiveSessionDateWarning,
} from '../../shared/academicSchedule';
import { resolveLecturerLiveAction } from '../../shared/courseWorkspaceHelpers';
import { studentsInSection } from '../../shared/liveSessionAudience';
import { sectionNameOf } from './useCourseSections';
import { useI18n } from '../../i18n';
import { DateField, Select, TimeField } from '../ui/controls';
import { ConfirmDialog } from '../states';

const DURATION_PRESETS = [45, 60, 90, 120] as const;

const clampDuration = (val: number) => Math.max(15, Math.min(240, Math.round(val || 60)));

interface LiveSessionRowProps {
  course: Course;
  session: LiveClassSession;
  allCourseSessions: LiveClassSession[];
  now: Date;
  classSections: readonly ClassSection[];
  studentClasses: StudentSectionMap;
  showRpsWeekBadge?: boolean;
}

export const LiveSessionRow: React.FC<LiveSessionRowProps> = ({
  course,
  session,
  allCourseSessions,
  now,
  classSections,
  studentClasses,
  showRpsWeekBadge = false,
}) => {
  const {
    role,
    students,
    currentStudent,
    academicTerms,
    academicCalendarEvents,
    updateLiveSessionMeta,
    deleteLiveSession,
    checkInLiveSession,
    navigate,
  } = useLMS();
  const { t, locale } = useI18n();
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

  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(session.title);
  const [editDate, setEditDate] = useState(session.scheduledDate);
  const [editStartTime, setEditStartTime] = useState(() =>
    normalizeTimeToHHMM(session.startTime, defaultMeetingStart)
  );
  const [editRpsWeek, setEditRpsWeek] = useState<number | null>(session.rpsWeek ?? null);
  const [editDurationMinutes, setEditDurationMinutes] = useState<number>(
    session.durationMinutes ?? 60
  );
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingSession, setDeletingSession] = useState(false);

  const editWarnings = useMemo(
    () =>
      editing
        ? evaluateLiveSessionDateWarnings({
            dateIso: editDate,
            courseTerm,
            events: academicCalendarEvents,
            existingSessions: allCourseSessions,
            excludeSessionId: session.id,
          })
        : [],
    [editing, editDate, courseTerm, academicCalendarEvents, allCourseSessions, session.id]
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

  const toggleEdit = () => {
    if (editing) {
      setEditing(false);
      return;
    }
    setEditTitle(session.title);
    setEditDate(session.scheduledDate);
    setEditStartTime(normalizeTimeToHHMM(session.startTime, defaultMeetingStart));
    setEditRpsWeek(session.rpsWeek ?? null);
    setEditDurationMinutes(session.durationMinutes ?? 60);
    setEditing(true);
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
    if (!editTitle.trim() || !isValidIsoDate(editDate) || savingEdit) return;
    setSavingEdit(true);
    try {
      const ok = await updateLiveSessionMeta(session.id, {
        title: editTitle.trim(),
        scheduledDate: editDate,
        startTime: editStartTime,
        rpsWeek: editRpsWeek,
        durationMinutes: clampDuration(editDurationMinutes),
      });
      if (ok) {
        setEditing(false);
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const myAttempt = session.attempts[currentStudent.id];
  const checkedInCount = Object.keys(session.attempts).length;
  const totalPoints = session.elements.reduce((acc, el) => acc + el.points, 0);
  const win = computeLiveSessionWindow(session, now, localeKey);
  const released = isLiveResultsReleased(session, myAttempt);
  const showResults = resolveLecturerLiveAction(session, now) === 'results';
  const sessionDuration = session.durationMinutes ?? 60;
  const sectionBadgeName =
    role === 'dosen' ? sectionNameOf(classSections, session.sectionId) : null;

  return (
    <div className="px-4 py-3 space-y-3 bg-[var(--bg-surface)]">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span
            className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
              win.displayStatus === 'live'
                ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                : win.displayStatus === 'cancelled'
                ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" aria-hidden="true" />
          </span>

          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${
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
              {showRpsWeekBadge && typeof session.rpsWeek === 'number' && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold font-mono-tabular bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] border border-[var(--semantic-info)]/25">
                  {t('courseLive.rpsWeekBadge', { week: session.rpsWeek })}
                </span>
              )}
              {sectionBadgeName && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]">
                  {t('sections.label', { name: sectionBadgeName })}
                </span>
              )}
              <span className="text-xs font-mono-tabular text-[var(--text-ink-3)] inline-flex items-center gap-1">
                <Calendar className="w-3 h-3" aria-hidden="true" />
                {formatJakartaDateShort(session.scheduledDate, localeKey)} ·{' '}
                {formatJakartaTime24(session.startTime)}
              </span>
              <span className="text-xs font-mono-tabular text-[var(--text-ink-3)] inline-flex items-center gap-1">
                <Clock className="w-3 h-3" aria-hidden="true" />
                {t('courseLive.durationMinutesShort', { minutes: sessionDuration })}
              </span>
              <span className="text-xs text-[var(--text-ink-3)] tabular-nums">
                {t('courseLive.activities', {
                  count: session.elements.length,
                  points: totalPoints,
                })}
              </span>
            </div>

            <p
              className={`text-sm font-semibold text-[var(--text-ink)] truncate ${
                session.status === 'cancelled' ? 'line-through opacity-65' : ''
              }`}
            >
              {session.title}
            </p>

            <p className="text-xs text-[var(--text-ink-3)] flex flex-wrap items-center gap-3">
              <span>
                {session.status === 'cancelled'
                  ? t('liveClass.pre.cancelledDesc')
                  : win.joinWindowLabel}
              </span>
              {role === 'dosen' && (
                <span className="inline-flex items-center gap-1 text-[var(--text-ink-2)] font-medium tabular-nums">
                  <Users className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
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
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 pl-10 md:pl-0">
          {role === 'dosen' ? (
            <>
              <button
                type="button"
                onClick={toggleEdit}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap shrink-0"
              >
                <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                {t('courseLive.editSchedule')}
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate({ view: 'builder', courseId: course.id, sessionId: session.id })
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap shrink-0"
              >
                <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
                {t('courseLive.editBuilder')}
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate({ view: 'live_class', courseId: course.id, sessionId: session.id })
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                  showResults
                    ? 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                    : 'bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]'
                }`}
              >
                {t(showResults ? 'courseLive.viewResults' : 'courseLive.monitor')}
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                aria-label={`${t('common.delete')} ${session.title}`}
                title={t('common.delete')}
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:border-[var(--semantic-danger)]/40 hover:bg-[var(--semantic-danger-tint)] transition-colors shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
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
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 ${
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
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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

      {role === 'dosen' && editing && (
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
                <Select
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
                </Select>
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
                <DateField
                  required
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="w-full px-2 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono bg-[var(--bg-surface)] text-[var(--text-ink)]"
                />
                <TimeField
                  required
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
                onClick={() => setEditing(false)}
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

      <ConfirmDialog
        open={confirmDeleteOpen}
        destructive
        busy={deletingSession}
        title="Hapus sesi kelas live?"
        itemName={session.title}
        description={
          checkedInCount > 0
            ? `Sesi ini sudah diikuti ${checkedInCount} mahasiswa. Menghapus sesi akan menghapus seluruh jawaban dan nilai sesi ini secara permanen.`
            : 'Sesi kelas live dan seluruh aktivitas di dalamnya akan dihapus secara permanen.'
        }
        confirmLabel={t('common.delete')}
        onCancel={() => !deletingSession && setConfirmDeleteOpen(false)}
        onConfirm={async () => {
          if (deletingSession) return;
          setDeletingSession(true);
          try {
            const ok = await deleteLiveSession(session.id);
            if (ok) setConfirmDeleteOpen(false);
          } finally {
            setDeletingSession(false);
          }
        }}
      />
    </div>
  );
};
