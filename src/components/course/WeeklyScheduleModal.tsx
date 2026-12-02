import React, { useEffect, useId, useMemo, useState } from 'react';
import { CalendarClock, RotateCcw, X } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import type { Course } from '../../types/lms';
import type { ClassSection, CourseSectionsListing } from '../../data/api/types';
import { useT, type TKey } from '../../i18n';
import { AnimatedModal } from '../motion';
import {
  COURSE_CREDITS_MAX,
  COURSE_CREDITS_MIN,
  COURSE_MEETING_ROOM_MAX,
  formatCourseScheduleLabel,
  formatMinutesToHHMM,
  hasConfiguredMeeting,
  normalizeMeetingDaysOfWeek,
  parseTimeToMinutes,
} from '../../shared/calendarLayout';

interface WeeklyScheduleModalProps {
  course: Course;
  open: boolean;
  onClose: () => void;
  classSections?: ReadonlyArray<ClassSection>;
  onSectionsUpdated?: (listing: CourseSectionsListing) => void;
}

const ISO_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;

const DAY_SHORT_KEYS: Record<number, TKey> = {
  1: 'weeklySchedule.day.1',
  2: 'weeklySchedule.day.2',
  3: 'weeklySchedule.day.3',
  4: 'weeklySchedule.day.4',
  5: 'weeklySchedule.day.5',
  6: 'weeklySchedule.day.6',
  7: 'weeklySchedule.day.7',
};

const DAY_FULL_KEYS: Record<number, TKey> = {
  1: 'weeklySchedule.dayFull.1',
  2: 'weeklySchedule.dayFull.2',
  3: 'weeklySchedule.dayFull.3',
  4: 'weeklySchedule.dayFull.4',
  5: 'weeklySchedule.dayFull.5',
  6: 'weeklySchedule.dayFull.6',
  7: 'weeklySchedule.dayFull.7',
};

interface FieldErrors {
  days?: string;
  time?: string;
  room?: string;
  credits?: string;
}

const INPUT_CLASS =
  'w-full min-w-0 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 focus:border-[var(--brand-action)] disabled:opacity-60';

function parseCreditsField(raw: string): { ok: true; value: number | null } | { ok: false } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) return { ok: false };
  const n = Number(trimmed);
  if (!Number.isInteger(n) || n < COURSE_CREDITS_MIN || n > COURSE_CREDITS_MAX) {
    return { ok: false };
  }
  return { ok: true, value: n };
}

export const WeeklyScheduleModal: React.FC<WeeklyScheduleModalProps> = ({
  course,
  open,
  onClose,
  classSections,
  onSectionsUpdated,
}) => {
  const { role, courseSectionsByCourse, setCourseMeeting, setSectionMeeting, pushToast } = useLMS();
  const t = useT();

  const classSelectId = useId();
  const startId = useId();
  const endId = useId();
  const roomId = useId();
  const creditsId = useId();

  const sections = useMemo(() => {
    const source =
      classSections && classSections.length > 0
        ? classSections
        : courseSectionsByCourse[course.id] ?? [];
    return [...source].sort((a, b) => a.sortOrder - b.sortOrder);
  }, [classSections, courseSectionsByCourse, course.id]);

  const [selectedSectionId, setSelectedSectionId] = useState<string>('');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([]);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:30');
  const [room, setRoom] = useState('');
  const [credits, setCredits] = useState('');
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const busy = saving || clearing;

  // Reset scope to course default whenever modal opens or course changes
  useEffect(() => {
    if (open) {
      setSelectedSectionId('');
    }
  }, [open, course.id]);

  // If the selected class disappears, fall back to course default
  useEffect(() => {
    if (selectedSectionId && !sections.some((s) => s.id === selectedSectionId)) {
      setSelectedSectionId('');
    }
  }, [sections, selectedSectionId]);

  const selectedSection = useMemo(
    () => (selectedSectionId ? sections.find((s) => s.id === selectedSectionId) ?? null : null),
    [sections, selectedSectionId]
  );
  const isClassScope = selectedSection !== null;
  const hasSectionOverride = Boolean(selectedSection && hasConfiguredMeeting(selectedSection.meeting));
  const hasCourseDefault = hasConfiguredMeeting(course.meeting);

  useEffect(() => {
    if (!open) return;
    const sourceMeeting =
      selectedSection && hasConfiguredMeeting(selectedSection.meeting)
        ? selectedSection.meeting
        : course.meeting;
    const initialDays = normalizeMeetingDaysOfWeek(sourceMeeting?.daysOfWeek);
    const parsedStart =
      typeof sourceMeeting?.startTime === 'string'
        ? parseTimeToMinutes(sourceMeeting.startTime)
        : null;
    const parsedEnd =
      typeof sourceMeeting?.endTime === 'string'
        ? parseTimeToMinutes(sourceMeeting.endTime)
        : null;
    setDaysOfWeek(initialDays);
    setStartTime(parsedStart !== null ? formatMinutesToHHMM(parsedStart) : '09:00');
    setEndTime(
      parsedEnd !== null && (parsedStart === null || parsedEnd > parsedStart)
        ? formatMinutesToHHMM(parsedEnd)
        : parsedStart !== null
        ? formatMinutesToHHMM(Math.min(23 * 60 + 59, parsedStart + 90))
        : '10:30'
    );
    setRoom(typeof sourceMeeting?.room === 'string' ? sourceMeeting.room : '');
    setCredits(
      typeof course.courseDetails?.credits === 'number' &&
        Number.isFinite(course.courseDetails.credits)
        ? String(course.courseDetails.credits)
        : ''
    );
    setFieldErrors({});
    setSubmitError(null);
  }, [open, course.id, course.meeting, course.courseDetails?.credits, selectedSection]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  const localizedDayNames = useMemo<Record<number, string>>(
    () => ({
      1: t('weeklySchedule.day.1'),
      2: t('weeklySchedule.day.2'),
      3: t('weeklySchedule.day.3'),
      4: t('weeklySchedule.day.4'),
      5: t('weeklySchedule.day.5'),
      6: t('weeklySchedule.day.6'),
      7: t('weeklySchedule.day.7'),
    }),
    [t]
  );

  const previewLine = useMemo(() => {
    if (daysOfWeek.length === 0) return null;
    const startMin = parseTimeToMinutes(startTime);
    const endMin = parseTimeToMinutes(endTime);
    if (startMin === null || endMin === null || endMin <= startMin) return null;
    const base = formatCourseScheduleLabel(
      {
        daysOfWeek,
        startTime: formatMinutesToHHMM(startMin),
        endTime: formatMinutesToHHMM(endMin),
        room: room.trim(),
      },
      localizedDayNames
    );
    if (!base) return null;
    const parts = [selectedSection ? `${selectedSection.name}: ${base}` : base];
    const trimmedRoom = room.trim();
    if (trimmedRoom) parts.push(trimmedRoom);
    if (!selectedSection) {
      const parsedCredits = parseCreditsField(credits);
      if (parsedCredits.ok && parsedCredits.value !== null) {
        parts.push(t('weeklySchedule.creditsUnit', { count: parsedCredits.value }));
      }
    }
    return parts.join(' · ');
  }, [daysOfWeek, startTime, endTime, room, credits, selectedSection, localizedDayNames, t]);

  if (role !== 'dosen') return null;

  const toggleDay = (day: number) => {
    if (busy) return;
    setDaysOfWeek((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
    setFieldErrors((prev) => (prev.days ? { ...prev, days: undefined } : prev));
    setSubmitError(null);
  };

  const validateForm = (): { ok: true; creditsValue: number | null } | { ok: false } => {
    const nextErrors: FieldErrors = {};
    if (daysOfWeek.length === 0) {
      nextErrors.days = t('weeklySchedule.error.daysRequired');
    }
    const startMin = parseTimeToMinutes(startTime);
    const endMin = parseTimeToMinutes(endTime);
    if (startMin === null || endMin === null) {
      nextErrors.time = t('weeklySchedule.error.timeRequired');
    } else if (endMin <= startMin) {
      nextErrors.time = t('weeklySchedule.error.endAfterStart');
    }
    if (room.trim().length > COURSE_MEETING_ROOM_MAX) {
      nextErrors.room = t('weeklySchedule.error.roomTooLong');
    }
    let creditsValue: number | null = null;
    if (!isClassScope) {
      const parsedCredits = parseCreditsField(credits);
      if (!parsedCredits.ok) {
        nextErrors.credits = t('weeklySchedule.error.creditsInvalid');
      } else {
        creditsValue = parsedCredits.value;
      }
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return { ok: false };
    }
    return { ok: true, creditsValue };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setSubmitError(null);
    const check = validateForm();
    if (!check.ok) return;

    setSaving(true);
    try {
      if (selectedSection) {
        const result = await setSectionMeeting(course.id, selectedSection.id, {
          daysOfWeek,
          startTime,
          endTime,
          room: room.trim(),
        });
        if (result.ok) {
          onSectionsUpdated?.({
            sections: result.data.sections,
            unassignedCount: result.data.unassignedCount,
          });
          pushToast(t('weeklySchedule.toast.sectionSaved', { name: selectedSection.name }), 'success');
          onClose();
        } else {
          const msg = result.error.message || t('weeklySchedule.toast.failed');
          setSubmitError(msg);
          pushToast(msg, 'error');
        }
      } else {
        const result = await setCourseMeeting(course.id, {
          daysOfWeek,
          startTime,
          endTime,
          room: room.trim(),
          credits: check.creditsValue,
        });
        if (result.ok) {
          pushToast(t('weeklySchedule.toast.saved'), 'success');
          onClose();
        } else {
          const msg = result.error.message || t('weeklySchedule.toast.failed');
          setSubmitError(msg);
          pushToast(msg, 'error');
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const handleUseCourseDefault = async () => {
    if (busy || !selectedSection || !hasSectionOverride) return;
    setSubmitError(null);
    setClearing(true);
    try {
      const result = await setSectionMeeting(course.id, selectedSection.id, { meeting: null });
      if (result.ok) {
        onSectionsUpdated?.({
          sections: result.data.sections,
          unassignedCount: result.data.unassignedCount,
        });
        pushToast(t('weeklySchedule.toast.sectionCleared', { name: selectedSection.name }), 'success');
      } else {
        const msg = result.error.message || t('weeklySchedule.toast.failed');
        setSubmitError(msg);
        pushToast(msg, 'error');
      }
    } finally {
      setClearing(false);
    }
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={() => {
        if (!busy) onClose();
      }}
      ariaLabel={t('weeklySchedule.modalTitle')}
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] rounded-[24px] border border-[var(--border-subtle)] shadow-2xl max-w-lg w-full max-h-[90vh] flex flex-col overflow-hidden"
    >
      <div className="px-4 sm:px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
            <CalendarClock className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-[var(--text-ink)] tracking-tight truncate">
              {t('weeklySchedule.modalTitle')}
            </h2>
            <p className="text-xs text-[var(--text-ink-3)] truncate">
              {course.code} · {course.title}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label={t('common.close')}
          className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] flex items-center justify-center text-[var(--text-ink-3)] shrink-0 disabled:opacity-40"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="flex flex-col min-h-0 flex-1">
        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto">
          {sections.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <label
                  htmlFor={classSelectId}
                  className="block text-xs font-semibold text-[var(--text-ink-2)]"
                >
                  {t('weeklySchedule.classLabel')}
                </label>
                {isClassScope && (
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      hasSectionOverride
                        ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                        : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)]'
                    }`}
                  >
                    {hasSectionOverride
                      ? t('weeklySchedule.customBadge')
                      : t('weeklySchedule.inheritingBadge')}
                  </span>
                )}
              </div>
              <select
                id={classSelectId}
                value={selectedSectionId}
                disabled={busy}
                onChange={(e) => setSelectedSectionId(e.target.value)}
                className={INPUT_CLASS}
              >
                <option value="">{t('weeklySchedule.scopeDefault')}</option>
                {sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.name}
                  </option>
                ))}
              </select>
              {isClassScope && !hasSectionOverride && (
                <p className="text-xs text-[var(--text-ink-3)] leading-relaxed">
                  {hasCourseDefault
                    ? t('weeklySchedule.inheritingHint')
                    : t('weeklySchedule.inheritingEmptyHint')}
                </p>
              )}
            </div>
          )}

          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-[var(--text-ink-2)]">
              {t('weeklySchedule.daysLabel')}
            </legend>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
              {ISO_WEEKDAYS.map((day) => {
                const selected = daysOfWeek.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={busy}
                    aria-pressed={selected}
                    aria-label={t(DAY_FULL_KEYS[day])}
                    onClick={() => toggleDay(day)}
                    className={`min-h-[36px] px-2 py-1.5 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-60 ${
                      selected
                        ? 'bg-[var(--brand-action)] text-white border-[var(--brand-action)]'
                        : 'bg-[var(--bg-canvas)] text-[var(--text-ink-2)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {t(DAY_SHORT_KEYS[day])}
                  </button>
                );
              })}
            </div>
            {fieldErrors.days && (
              <p role="alert" className="text-xs text-[var(--semantic-danger)]">
                {fieldErrors.days}
              </p>
            )}
          </fieldset>

          <div className="space-y-1.5">
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <div className="min-w-0 space-y-1">
                <label htmlFor={startId} className="block text-xs font-semibold text-[var(--text-ink-2)]">
                  {t('weeklySchedule.startTimeLabel')}
                </label>
                <input
                  id={startId}
                  type="time"
                  value={startTime}
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.time)}
                  onChange={(e) => {
                    setStartTime(e.target.value);
                    setFieldErrors((prev) => (prev.time ? { ...prev, time: undefined } : prev));
                    setSubmitError(null);
                  }}
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <label htmlFor={endId} className="block text-xs font-semibold text-[var(--text-ink-2)]">
                  {t('weeklySchedule.endTimeLabel')}
                </label>
                <input
                  id={endId}
                  type="time"
                  value={endTime}
                  disabled={busy}
                  aria-invalid={Boolean(fieldErrors.time)}
                  onChange={(e) => {
                    setEndTime(e.target.value);
                    setFieldErrors((prev) => (prev.time ? { ...prev, time: undefined } : prev));
                    setSubmitError(null);
                  }}
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
              </div>
            </div>
            {fieldErrors.time && (
              <p role="alert" className="text-xs text-[var(--semantic-danger)]">
                {fieldErrors.time}
              </p>
            )}
          </div>

          <div className={isClassScope ? 'space-y-1' : 'grid grid-cols-1 sm:grid-cols-3 gap-3'}>
            <div className={isClassScope ? 'min-w-0 space-y-1' : 'sm:col-span-2 min-w-0 space-y-1'}>
              <label htmlFor={roomId} className="block text-xs font-semibold text-[var(--text-ink-2)]">
                {t('weeklySchedule.roomLabel')}
              </label>
              <input
                id={roomId}
                type="text"
                maxLength={COURSE_MEETING_ROOM_MAX}
                value={room}
                disabled={busy}
                placeholder={t('weeklySchedule.roomPlaceholder')}
                aria-invalid={Boolean(fieldErrors.room)}
                onChange={(e) => {
                  setRoom(e.target.value);
                  setFieldErrors((prev) => (prev.room ? { ...prev, room: undefined } : prev));
                  setSubmitError(null);
                }}
                className={INPUT_CLASS}
              />
              {fieldErrors.room && (
                <p role="alert" className="text-xs text-[var(--semantic-danger)]">
                  {fieldErrors.room}
                </p>
              )}
            </div>

            {!isClassScope && (
              <div className="min-w-0 space-y-1">
                <label htmlFor={creditsId} className="block text-xs font-semibold text-[var(--text-ink-2)]">
                  {t('weeklySchedule.creditsLabel')}
                </label>
                <input
                  id={creditsId}
                  type="number"
                  min={COURSE_CREDITS_MIN}
                  max={COURSE_CREDITS_MAX}
                  step={1}
                  inputMode="numeric"
                  value={credits}
                  disabled={busy}
                  placeholder={t('weeklySchedule.creditsPlaceholder')}
                  aria-invalid={Boolean(fieldErrors.credits)}
                  onChange={(e) => {
                    setCredits(e.target.value);
                    setFieldErrors((prev) => (prev.credits ? { ...prev, credits: undefined } : prev));
                    setSubmitError(null);
                  }}
                  className={`${INPUT_CLASS} font-mono-tabular`}
                />
                <p className="text-[11px] text-[var(--text-ink-3)]">{t('weeklySchedule.creditsHint')}</p>
                {fieldErrors.credits && (
                  <p role="alert" className="text-xs text-[var(--semantic-danger)]">
                    {fieldErrors.credits}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2.5 space-y-0.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
              {t('weeklySchedule.previewLabel')}
            </p>
            {previewLine ? (
              <p className="text-xs sm:text-sm font-medium text-[var(--text-ink)] font-mono-tabular break-words">
                {previewLine}
              </p>
            ) : (
              <p className="text-xs text-[var(--text-ink-3)]">{t('weeklySchedule.previewEmpty')}</p>
            )}
          </div>

          {submitError && (
            <div
              role="alert"
              className="rounded-xl border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] px-3.5 py-2.5 text-xs text-[var(--semantic-danger)]"
            >
              {submitError}
            </div>
          )}
        </div>

        <div className="px-4 sm:px-6 py-3.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 bg-[var(--bg-surface)]">
          {isClassScope && hasSectionOverride && (
            <button
              type="button"
              disabled={busy}
              onClick={handleUseCourseDefault}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{clearing ? t('weeklySchedule.clearing') : t('weeklySchedule.useCourseDefault')}</span>
            </button>
          )}
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors disabled:opacity-50"
            >
              {t('weeklySchedule.cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white transition-colors disabled:opacity-60"
            >
              {saving ? t('weeklySchedule.saving') : t('weeklySchedule.save')}
            </button>
          </div>
        </div>
      </form>
    </AnimatedModal>
  );
};
