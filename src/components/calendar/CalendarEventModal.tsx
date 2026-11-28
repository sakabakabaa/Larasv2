import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, X } from 'lucide-react';
import {
  addMinutesToTime,
  type CalendarDisplayEvent,
  parseTimeToMinutes,
} from '../../shared/calendarLayout';
import { evaluateLiveSessionDateWarnings } from '../../shared/academicSchedule';
import type { Course, PersonalEventCategory, UserRole } from '../../types/lms';
import { useMotionPreference } from '../../context/MotionContext';
import {
  AnimatedAccordion,
  AnimatedModal,
  ErrorShake,
  SlidingTabIndicator,
} from '../motion';
import { useLMS } from '../../context/LMSContext';
import { useI18n } from '../../i18n';

const DURATION_PRESETS = [45, 60, 90, 120] as const;

type ModalEventMode = 'personal' | 'live_class' | 'exam';

interface CalendarEventModalProps {
  open: boolean;
  role: UserRole;
  courses: Course[];
  defaultCourseId?: string;
  initialDateIso: string;
  initialStartTime?: string;
  editingEvent?: CalendarDisplayEvent | null;
  onClose: () => void;
  onSaved?: (dateIso: string) => void;
}

export const CalendarEventModal: React.FC<CalendarEventModalProps> = ({
  open,
  role,
  courses,
  defaultCourseId,
  initialDateIso,
  initialStartTime,
  editingEvent,
  onClose,
  onSaved,
}) => {
  const { t } = useI18n();
  const { reducedMotion } = useMotionPreference();
  const {
    liveSessions,
    academicTerms,
    academicCalendarEvents,
    createPersonalEvent,
    updatePersonalEvent,
    createLiveSession,
    updateLiveSessionMeta,
    createCourseExam,
    updateCourseExam,
    pushToast,
  } = useLMS();

  const isEditing = Boolean(editingEvent);
  const canScheduleAcademic = role === 'dosen';

  const [mode, setMode] = useState<ModalEventMode>('personal');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<PersonalEventCategory>('study');
  const [courseId, setCourseId] = useState<string>('');
  const [date, setDate] = useState(initialDateIso);
  const [allDay, setAllDay] = useState(false);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorTick, setErrorTick] = useState(0);
  const [saving, setSaving] = useState(false);

  const liveWarnings = useMemo(() => {
    if (mode !== 'live_class' || !courseId) return [];
    const targetCourse = courses.find((c) => c.id === courseId);
    const courseTerm = targetCourse?.termId
      ? academicTerms.find((item) => item.id === targetCourse.termId) ?? null
      : null;
    return evaluateLiveSessionDateWarnings({
      dateIso: date,
      courseTerm,
      events: academicCalendarEvents,
      existingSessions: liveSessions.filter((s) => s.courseId === courseId),
      excludeSessionId:
        isEditing && editingEvent?.kind === 'live_class' ? editingEvent.sourceId : undefined,
    });
  }, [
    mode,
    courseId,
    courses,
    academicTerms,
    academicCalendarEvents,
    liveSessions,
    date,
    isEditing,
    editingEvent,
  ]);

  // Sync form state whenever modal opens or target event changes
  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setSaving(false);

    if (editingEvent) {
      if (editingEvent.kind === 'live_class') {
        setMode('live_class');
        setTitle(editingEvent.title);
        setCourseId(editingEvent.courseId ?? courses[0]?.id ?? '');
        setDate(editingEvent.date);
        setAllDay(false);
        setStartTime(editingEvent.startTimeLabel || '10:00');
        setEndTime(editingEvent.endTimeLabel || '11:00');
        setDurationMinutes(editingEvent.liveSession?.durationMinutes ?? 60);
        setLocation(editingEvent.location ?? '');
        setNotes('');
        return;
      }
      if (editingEvent.kind === 'exam') {
        setMode('exam');
        setTitle(editingEvent.title);
        setCourseId(editingEvent.courseId ?? courses[0]?.id ?? '');
        setDate(editingEvent.date);
        setAllDay(false);
        setStartTime(editingEvent.startTimeLabel || '09:00');
        setEndTime(editingEvent.endTimeLabel || '10:30');
        setLocation(editingEvent.location ?? '');
        setNotes('');
        return;
      }
      // Personal event edit
      setMode('personal');
      setTitle(editingEvent.title);
      setCategory(
        (editingEvent.personalEvent?.category ?? 'study') as PersonalEventCategory
      );
      setCourseId(editingEvent.courseId ?? '');
      setDate(editingEvent.date);
      setAllDay(editingEvent.allDay);
      setStartTime(editingEvent.allDay ? '09:00' : editingEvent.startTimeLabel || '09:00');
      setEndTime(editingEvent.allDay ? '10:00' : editingEvent.endTimeLabel || '10:00');
      setLocation(editingEvent.location ?? '');
      setNotes(editingEvent.notes ?? '');
      return;
    }

    // Creating a new event
    const start = initialStartTime || '09:00';
    setMode('personal');
    setTitle('');
    setCategory('study');
    setCourseId(defaultCourseId ?? '');
    setDate(initialDateIso);
    setAllDay(false);
    setStartTime(start);
    setEndTime(addMinutesToTime(start, 60));
    setDurationMinutes(60);
    setLocation('');
    setNotes('');
  }, [open, editingEvent, initialDateIso, initialStartTime, defaultCourseId, courses]);

  // When switching to live_class or exam while creating, pre-select first course if none picked
  const handleSelectMode = (nextMode: ModalEventMode) => {
    setMode(nextMode);
    setErrorMsg(null);
    if ((nextMode === 'live_class' || nextMode === 'exam') && !courseId && courses.length > 0) {
      setCourseId(defaultCourseId || courses[0].id);
    }
  };

  const triggerError = (msg: string) => {
    setErrorMsg(msg);
    setErrorTick((n) => n + 1);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      triggerError(t('calendar.modal.errTitle'));
      return;
    }

    if ((mode === 'live_class' || mode === 'exam') && !courseId) {
      triggerError(t('calendar.modal.errCourse'));
      return;
    }

    if (mode === 'exam' && !location.trim()) {
      triggerError(t('calendar.modal.errRoom'));
      return;
    }

    if (mode === 'personal' && !allDay) {
      const sMin = parseTimeToMinutes(startTime);
      const eMin = parseTimeToMinutes(endTime);
      if (sMin === null || eMin === null || eMin <= sMin) {
        triggerError(t('calendar.modal.errTimeOrder'));
        return;
      }
    }

    setErrorMsg(null);
    setSaving(true);
    try {
      if (mode === 'personal') {
        const payload = {
          title: trimmedTitle,
          category,
          eventDate: date,
          startTime: allDay ? '00:00' : startTime,
          endTime: allDay ? '23:59' : endTime,
          allDay,
          courseId: courseId || null,
          location: location.trim(),
          notes: notes.trim(),
        };
        if (isEditing && editingEvent) {
          const updated = await updatePersonalEvent(editingEvent.sourceId, payload);
          if (updated) {
            pushToast(t('calendar.toast.eventUpdated'), 'success');
            onSaved?.(date);
            onClose();
          }
        } else {
          const created = await createPersonalEvent(payload);
          if (created) {
            onSaved?.(date);
            onClose();
          }
        }
        return;
      }

      if (mode === 'live_class') {
        const clampedDuration = Math.max(15, Math.min(240, Math.round(durationMinutes || 60)));
        if (isEditing && editingEvent) {
          const ok = await updateLiveSessionMeta(editingEvent.sourceId, {
            title: trimmedTitle,
            scheduledDate: date,
            startTime,
            durationMinutes: clampedDuration,
          });
          if (ok) {
            pushToast(t('calendar.toast.liveUpdated'), 'success');
            onSaved?.(date);
            onClose();
          }
        } else {
          const created = await createLiveSession(courseId, trimmedTitle, date, startTime, {
            durationMinutes: clampedDuration,
          });
          if (created) {
            onSaved?.(date);
            onClose();
          }
        }
        return;
      }

      if (mode === 'exam') {
        const examInput = {
          title: trimmedTitle,
          date,
          time: startTime,
          room: location.trim(),
        };
        if (isEditing && editingEvent) {
          const updated = await updateCourseExam(editingEvent.sourceId, examInput);
          if (updated) {
            onSaved?.(date);
            onClose();
          }
        } else {
          const created = await createCourseExam(courseId, examInput);
          if (created) {
            onSaved?.(date);
            onClose();
          }
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const titlePlaceholder =
    mode === 'live_class'
      ? t('calendar.modal.livePlaceholder')
      : mode === 'exam'
      ? t('calendar.modal.examPlaceholder')
      : t('calendar.modal.titlePlaceholder');

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={() => !saving && onClose()}
      ariaLabelledBy="calendar-event-modal-title"
      panelClassName="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
    >
      <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
        <h2
          id="calendar-event-modal-title"
          className="text-[15px] font-bold tracking-tight text-[var(--text-ink)]"
        >
          {isEditing ? t('calendar.modal.editTitle') : t('calendar.modal.createTitle')}
        </h2>
        <motion.button
          type="button"
          whileTap={reducedMotion ? undefined : { scale: 0.9 }}
          onClick={onClose}
          disabled={saving}
          aria-label={t('calendar.modal.cancel')}
          className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
        >
          <X className="w-4 h-4" />
        </motion.button>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-3.5 max-h-[80vh] overflow-y-auto">
        {/* Mode Switcher (Lecturers creating a new item) */}
        {!isEditing && canScheduleAcademic && (
          <div className="p-1 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] grid grid-cols-3 gap-1">
            {(
              [
                { id: 'personal', label: t('calendar.modal.tabPersonal') },
                { id: 'live_class', label: t('calendar.modal.tabLive') },
                { id: 'exam', label: t('calendar.modal.tabExam') },
              ] as const
            ).map((tab) => {
              const active = mode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectMode(tab.id)}
                  className={`relative py-1.5 px-2 rounded-lg text-[11.5px] font-semibold whitespace-nowrap transition-colors ${
                    active ? 'text-[var(--text-ink)]' : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink-2)]'
                  }`}
                >
                  {active && (
                    <SlidingTabIndicator
                      layoutId="calendar-modal-mode"
                      className="rounded-lg bg-[var(--bg-surface)] shadow-xs border border-[var(--border-subtle)]"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Title */}
        <div>
          <label
            htmlFor="cal-ev-title"
            className="block text-[11.5px] font-semibold text-[var(--text-ink-2)] mb-1"
          >
            {t('calendar.modal.titleLabel')}
          </label>
          <input
            id="cal-ev-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={titlePlaceholder}
            maxLength={160}
            autoFocus
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
          />
        </div>

        {/* Personal Category Picker (Smooth Accordion) */}
        <AnimatedAccordion open={mode === 'personal'}>
          <div>
            <span className="block text-[11.5px] font-semibold text-[var(--text-ink-2)] mb-1">
              {t('calendar.modal.categoryLabel')}
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'study', label: t('calendar.modal.catStudy'), color: '#0D9488' },
                  { id: 'reminder', label: t('calendar.modal.catReminder'), color: '#D97706' },
                  { id: 'meeting', label: t('calendar.modal.catMeeting'), color: '#6366F1' },
                ] as const
              ).map((cat) => {
                const active = category === cat.id;
                return (
                  <motion.button
                    key={cat.id}
                    type="button"
                    whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                    onClick={() => setCategory(cat.id)}
                    className={`px-2.5 py-1.5 rounded-xl border text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                      active
                        ? 'border-[var(--brand-action)] bg-[var(--brand-tint)]/55 text-[var(--text-ink)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span className="truncate">{cat.label}</span>
                  </motion.button>
                );
              })}
            </div>
          </div>
        </AnimatedAccordion>

        {/* Course Selector */}
        {!(isEditing && (mode === 'live_class' || mode === 'exam')) && (
          <div>
            <label
              htmlFor="cal-ev-course"
              className="block text-[11.5px] font-semibold text-[var(--text-ink-2)] mb-1"
            >
              {t('calendar.modal.courseLabel')}
            </label>
            <select
              id="cal-ev-course"
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 text-[13px] text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            >
              {mode === 'personal' && (
                <option value="">{t('calendar.modal.noCourse')}</option>
              )}
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Date & All-Day Toggle */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div>
            <label
              htmlFor="cal-ev-date"
              className="block text-[11.5px] font-semibold text-[var(--text-ink-2)] mb-1"
            >
              {t('calendar.modal.dateLabel')}
            </label>
            <input
              id="cal-ev-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 text-[13px] font-mono-tabular text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            />
          </div>

          {mode === 'personal' ? (
            <label className="flex items-center gap-2 py-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allDay}
                onChange={(e) => setAllDay(e.target.checked)}
                className="w-4 h-4 rounded accent-[var(--brand-action)]"
              />
              <span className="text-[12.5px] font-medium text-[var(--text-ink)]">
                {t('calendar.modal.allDayLabel')}
              </span>
            </label>
          ) : (
            <div>
              <label
                htmlFor="cal-ev-time"
                className="block text-[11.5px] font-semibold text-[var(--text-ink-2)] mb-1"
              >
                {t('calendar.modal.timeLabel')}
              </label>
              <input
                id="cal-ev-time"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 text-[13px] font-mono-tabular text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
            </div>
          )}
        </div>

        {/* Start & End Time for Personal Timed Events (Smooth Accordion) */}
        <AnimatedAccordion open={mode === 'personal' && !allDay}>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="cal-ev-start"
                className="block text-[11.5px] font-semibold text-[var(--text-ink-2)] mb-1"
              >
                {t('calendar.modal.startLabel')}
              </label>
              <input
                id="cal-ev-start"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 text-[13px] font-mono-tabular text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
            </div>
            <div>
              <label
                htmlFor="cal-ev-end"
                className="block text-[11.5px] font-semibold text-[var(--text-ink-2)] mb-1"
              >
                {t('calendar.modal.endLabel')}
              </label>
              <input
                id="cal-ev-end"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 text-[13px] font-mono-tabular text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
              />
            </div>
          </div>
        </AnimatedAccordion>

        {/* Live Class Duration & Non-Blocking Academic Calendar Warnings */}
        <AnimatedAccordion open={mode === 'live_class'}>
          <div className="space-y-2.5">
            <div>
              <span className="block text-[11.5px] font-semibold text-[var(--text-ink-2)] mb-1">
                {t('courseLive.duration')}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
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
                          : 'bg-[var(--bg-surface-2)]/50 text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]'
                      }`}
                    >
                      {t('courseLive.durationMinutesShort', { minutes: preset })}
                    </button>
                  );
                })}
                <div className="inline-flex items-center gap-1 ml-0.5">
                  <input
                    type="number"
                    min={15}
                    max={240}
                    step={5}
                    aria-label={t('courseLive.durationCustomAria')}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-16 px-2 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 text-xs font-mono-tabular text-[var(--text-ink)]"
                  />
                  <span className="text-[11px] text-[var(--text-ink-3)]">
                    {t('courseLive.minutesUnit')}
                  </span>
                </div>
              </div>
            </div>

            {liveWarnings.length > 0 && (
              <div className="rounded-xl border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)] px-3 py-2 space-y-1">
                {liveWarnings.map((w, idx) => (
                  <p
                    key={`cal-warn-${w.kind}-${idx}`}
                    className="text-xs text-[var(--semantic-warning)] flex items-start gap-1.5"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      {w.kind === 'blocked_day'
                        ? t('courseLive.warn.blockedDay', { titles: w.titles.join(', ') })
                        : w.kind === 'outside_term'
                        ? t('courseLive.warn.outsideTerm', {
                            term: w.termName,
                            start: w.startDate,
                            end: w.endDate,
                          })
                        : t('courseLive.warn.sameDayConflict', { title: w.sessionTitle })}
                    </span>
                  </p>
                ))}
              </div>
            )}
          </div>
        </AnimatedAccordion>

        {/* Room / Location (Personal & Exam) */}
        <AnimatedAccordion open={mode === 'personal' || mode === 'exam'}>
          <div>
            <label
              htmlFor="cal-ev-location"
              className="block text-[11.5px] font-semibold text-[var(--text-ink-2)] mb-1"
            >
              {t('calendar.modal.locationLabel')}
            </label>
            <input
              id="cal-ev-location"
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={t('calendar.modal.locationPlaceholder')}
              maxLength={120}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
            />
          </div>
        </AnimatedAccordion>

        {/* Notes (Personal only) */}
        <AnimatedAccordion open={mode === 'personal'}>
          <div>
            <label
              htmlFor="cal-ev-notes"
              className="block text-[11.5px] font-semibold text-[var(--text-ink-2)] mb-1"
            >
              {t('calendar.modal.notesLabel')}
            </label>
            <textarea
              id="cal-ev-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('calendar.modal.notesPlaceholder')}
              maxLength={2000}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 text-[13px] text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)] resize-none"
            />
          </div>
        </AnimatedAccordion>

        {/* Inline Validation Error */}
        <AnimatedAccordion open={Boolean(errorMsg)}>
          {errorMsg && (
            <ErrorShake triggerKey={errorTick}>
              <p className="text-xs font-medium text-[var(--semantic-danger)] bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 rounded-xl px-3 py-2">
                {errorMsg}
              </p>
            </ErrorShake>
          )}
        </AnimatedAccordion>

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <motion.button
            type="button"
            whileTap={reducedMotion ? undefined : { scale: 0.97 }}
            disabled={saving}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] text-xs font-semibold hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            {t('calendar.modal.cancel')}
          </motion.button>
          <motion.button
            type="submit"
            whileTap={reducedMotion ? undefined : { scale: 0.97 }}
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-[var(--brand-action)] text-[var(--on-brand)] text-xs font-semibold hover:brightness-105 transition-all disabled:opacity-50"
          >
            {saving ? t('calendar.modal.saving') : t('calendar.modal.save')}
          </motion.button>
        </div>
      </form>
    </AnimatedModal>
  );
};
