import React, { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import type { Course } from '../../types/lms';
import type { ClassSection } from '../../data/api/types';
import { getJakartaTodayIso } from '../../shared/liveClassHelpers';
import { isValidIsoDate, normalizeTimeToHHMM } from '../../shared/calendarLayout';
import {
  evaluateLiveSessionDateWarnings,
  type LiveSessionDateWarning,
} from '../../shared/academicSchedule';
import { useI18n } from '../../i18n';
import { DateField, Select, TimeField } from '../ui/controls';

const DURATION_PRESETS = [45, 60, 90, 120] as const;

const clampDuration = (val: number) => Math.max(15, Math.min(240, Math.round(val || 60)));

interface ScheduleLiveClassFormProps {
  course: Course;
  open: boolean;
  onClose: () => void;
  classSections: readonly ClassSection[];
}

export const ScheduleLiveClassForm: React.FC<ScheduleLiveClassFormProps> = ({
  course,
  open,
  onClose,
  classSections,
}) => {
  const {
    role,
    liveSessions,
    academicTerms,
    academicCalendarEvents,
    createLiveSession,
    navigate,
  } = useLMS();
  const { t } = useI18n();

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

  const courseSessions = useMemo(
    () => liveSessions.filter((s) => s.courseId === course.id),
    [course.id, liveSessions]
  );

  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => getJakartaTodayIso(new Date()));
  const [startTime, setStartTime] = useState(defaultMeetingStart);
  const [selectedRpsWeek, setSelectedRpsWeek] = useState<number | null>(null);
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [titleAutoFilled, setTitleAutoFilled] = useState(false);
  const [newSectionId, setNewSectionId] = useState('');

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

  if (!open || role !== 'dosen') {
    return null;
  }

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
    onClose();
    setNewSectionId('');
    setTitle('');
    setTitleAutoFilled(false);
    setSelectedRpsWeek(null);
    setDurationMinutes(60);
    navigate({ view: 'builder', courseId: course.id, sessionId: created.id });
  };

  return (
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
            <Select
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
            </Select>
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
            <DateField
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full px-2 py-2 rounded-lg border border-[var(--border-strong)] text-xs font-mono bg-[var(--bg-surface)] text-[var(--text-ink)]"
            />
            <TimeField
              required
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
          <Select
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
          </Select>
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
            onClick={onClose}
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
  );
};
