import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  BookOpen,
  Calendar as CalendarIcon,
  CalendarOff,
  Check,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  MapPin,
  Plus,
  Radio,
  Tag,
  Trash2,
} from 'lucide-react';
import type { CalendarDisplayEvent } from '../../shared/calendarLayout';
import type { AcademicCalendarEventCategory } from '../../types/lms';
import type { ActiveRoute } from '../../shared/navigation';
import type { UserRole } from '../../types/lms';
import { useMotionPreference } from '../../context/MotionContext';
import {
  AnimatedAccordion,
  CALENDAR_CHECK_SPRING,
  CALM_EASE,
  getStaggerDelay,
} from '../motion';
import { PanelHeader, WorkspacePanel } from '../workspace';
import { EVENT_KIND_META, formatFullDateLabel } from './calendarFormatting';
import { useI18n } from '../../i18n';

function getSafeHttpUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

const ACADEMIC_CATEGORY_KEY: Record<AcademicCalendarEventCategory, string> = {
  national_holiday: 'academicCalendar.category.national_holiday',
  collective_leave: 'academicCalendar.category.collective_leave',
  term_marker: 'academicCalendar.category.term_marker',
  exam_period: 'academicCalendar.category.exam_period',
  registration: 'academicCalendar.category.registration',
  graduation: 'academicCalendar.category.graduation',
  other: 'academicCalendar.category.other',
};

interface CalendarInspectorProps {
  event: CalendarDisplayEvent | null;
  selectedDateIso: string;
  dayEvents: CalendarDisplayEvent[];
  role: UserRole;
  lang: string;
  onClose: () => void;
  onSelectEvent: (event: CalendarDisplayEvent) => void;
  onNavigate: (route: ActiveRoute) => void;
  onCreateOnDate: (dateIso: string) => void;
  onEditEvent: (event: CalendarDisplayEvent) => void;
  onTogglePersonalComplete: (event: CalendarDisplayEvent) => Promise<void>;
  onDeleteEvent: (event: CalendarDisplayEvent) => Promise<void>;
}

export const CalendarInspector: React.FC<CalendarInspectorProps> = ({
  event,
  selectedDateIso,
  dayEvents,
  role,
  lang,
  onClose,
  onSelectEvent,
  onNavigate,
  onCreateOnDate,
  onEditEvent,
  onTogglePersonalComplete,
  onDeleteEvent,
}) => {
  const { t } = useI18n();
  const { reducedMotion } = useMotionPreference();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  // Reset confirmation whenever inspected event changes
  useEffect(() => {
    setConfirmingDelete(false);
    setBusy(false);
  }, [event?.id]);

  const panelKey = event ? `ev-${event.id}` : `day-${selectedDateIso}`;

  const handleToggleComplete = async () => {
    if (!event || busy) return;
    setBusy(true);
    try {
      await onTogglePersonalComplete(event);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!event || busy) return;
    setBusy(true);
    try {
      await onDeleteEvent(event);
      setConfirmingDelete(false);
    } finally {
      setBusy(false);
    }
  };

  const renderDaySummary = () => (
    <WorkspacePanel>
      <PanelHeader
        eyebrow={t('calendar.daySummary')}
        title={formatFullDateLabel(selectedDateIso, lang)}
        onClose={onClose}
        closeLabel={t('calendar.toggleInspector')}
      />

      <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-mono-tabular text-[var(--text-ink-3)]">
            {t('calendar.eventsCount', { count: dayEvents.length })}
          </span>
          <motion.button
            type="button"
            whileTap={reducedMotion ? undefined : { scale: 0.95 }}
            onClick={() => onCreateOnDate(selectedDateIso)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('calendar.newEvent')}
          </motion.button>
        </div>

        {dayEvents.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <p className="text-xs font-medium text-[var(--text-ink-2)]">
              {t('calendar.emptyDay')}
            </p>
            <p className="text-[11.5px] text-[var(--text-ink-3)] leading-relaxed">
              {t('calendar.noSelectionHint')}
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {dayEvents.map((ev, idx) => (
              <motion.button
                key={ev.id}
                type="button"
                initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                whileTap={reducedMotion ? undefined : { scale: 0.985 }}
                transition={
                  reducedMotion
                    ? { duration: 0.08 }
                    : {
                        duration: 0.16,
                        delay: getStaggerDelay(idx, 0.022, 0.12),
                        ease: CALM_EASE,
                      }
                }
                onClick={() => onSelectEvent(ev)}
                className="w-full text-left p-2.5 rounded-xl border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]/70 transition-colors flex items-stretch gap-2.5"
              >
                <span
                  className="w-[3px] rounded-full shrink-0"
                  style={{ backgroundColor: ev.accentColor }}
                />
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-[12.5px] font-semibold text-[var(--text-ink)] truncate ${
                      ev.completed ? 'line-through opacity-60' : ''
                    }`}
                  >
                    {ev.title}
                  </p>
                  <p className="text-[11px] font-mono-tabular text-[var(--text-ink-3)] truncate mt-0.5">
                    {ev.allDay
                      ? t('calendar.allDay')
                      : `${ev.startTimeLabel}–${ev.endTimeLabel}`}
                    {ev.courseCode ? ` · ${ev.courseCode}` : ''}
                  </p>
                </div>
              </motion.button>
            ))}
          </div>
        )}
      </div>
    </WorkspacePanel>
  );

  const renderEventDetail = (ev: CalendarDisplayEvent) => {
    const kindLabel = t(EVENT_KIND_META[ev.kind].labelKey);
    const canEdit =
      ev.kind === 'personal' ||
      (role === 'dosen' && (ev.kind === 'exam' || ev.kind === 'live_class'));
    const canDelete = canEdit;

    return (
      <WorkspacePanel>
        <PanelHeader
          leading={
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: ev.accentColor }}
            />
          }
          title={
            <span className="inline-flex items-center gap-2 uppercase tracking-wider text-[11.5px] font-semibold text-[var(--text-ink-2)]">
              <span className="truncate">{kindLabel}</span>
              {ev.kind === 'live_class' && ev.status === 'live' && (
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-danger)] animate-pulse shrink-0" />
              )}
              {ev.kind === 'live_class' && ev.status === 'cancelled' && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30 shrink-0 normal-case tracking-normal">
                  {t('courseLive.status.cancelled')}
                </span>
              )}
            </span>
          }
          onClose={onClose}
          closeLabel={t('calendar.toggleInspector')}
        />

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {/* Title Block */}
          <div className="flex items-start gap-2.5">
            <span
              className="w-[3.5px] self-stretch rounded-full shrink-0 mt-0.5"
              style={{ backgroundColor: ev.accentColor }}
            />
            <div className="min-w-0 flex-1">
              <h2
                className={`text-[16px] font-bold tracking-tight text-[var(--text-ink)] leading-snug transition-opacity ${
                  ev.completed || (ev.kind === 'live_class' && ev.status === 'cancelled')
                    ? 'line-through opacity-65'
                    : ''
                }`}
              >
                {ev.title}
              </h2>
              <AnimatedAccordion open={Boolean(ev.completed)}>
                <p className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--semantic-success)] mt-1">
                  <motion.span
                    key={ev.completed ? 'checked' : 'unchecked'}
                    initial={reducedMotion ? false : { scale: 0.5, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={CALENDAR_CHECK_SPRING}
                    className="inline-flex"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </motion.span>
                  {t('calendar.detail.completed')}
                </p>
              </AnimatedAccordion>
            </div>
          </div>

          {/* Structured Details List */}
          <div className="space-y-2.5 text-[12.5px] border-t border-[var(--border-subtle)]/75 pt-3.5">
            <div className="flex items-start gap-2.5">
              <CalendarIcon className="w-4 h-4 text-[var(--text-ink-3)] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="font-medium text-[var(--text-ink)]">
                  {ev.academicEvent?.endDate &&
                  ev.academicEvent.endDate !== ev.academicEvent.startDate
                    ? `${formatFullDateLabel(ev.academicEvent.startDate, lang)} – ${formatFullDateLabel(
                        ev.academicEvent.endDate,
                        lang
                      )}`
                    : formatFullDateLabel(ev.date, lang)}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-[var(--text-ink-3)] shrink-0 mt-0.5" />
              <p className="font-mono-tabular font-medium text-[var(--text-ink)]">
                {ev.allDay
                  ? ev.kind === 'assignment'
                    ? `${t('calendar.allDay')} · ${ev.startTimeLabel}`
                    : t('calendar.allDay')
                  : `${ev.startTimeLabel} – ${ev.endTimeLabel}`}
              </p>
            </div>

            {(ev.courseCode || ev.courseTitle) && (
              <div className="flex items-start gap-2.5">
                <BookOpen className="w-4 h-4 text-[var(--text-ink-3)] shrink-0 mt-0.5" />
                <p className="text-[var(--text-ink)]">
                  {[ev.courseCode, ev.courseTitle].filter(Boolean).join(' · ')}
                </p>
              </div>
            )}

            {ev.location && (
              <div className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[var(--text-ink-3)] shrink-0 mt-0.5" />
                <p className="text-[var(--text-ink)]">{ev.location}</p>
              </div>
            )}

            {ev.kind === 'assignment' && typeof ev.points === 'number' && (
              <div className="flex items-start gap-2.5">
                <FileText className="w-4 h-4 text-[var(--text-ink-3)] shrink-0 mt-0.5" />
                <p className="font-mono-tabular text-[var(--text-ink)]">
                  {[ev.category, t('calendar.detail.points', { points: ev.points })]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
            )}

            {ev.kind === 'live_class' && ev.status && (
              <div className="flex items-start gap-2.5">
                <Radio className="w-4 h-4 text-[var(--text-ink-3)] shrink-0 mt-0.5" />
                <p
                  className={
                    ev.status === 'cancelled'
                      ? 'text-[var(--semantic-danger)] font-medium'
                      : 'text-[var(--text-ink)]'
                  }
                >
                  {t('calendar.detail.status')} ·{' '}
                  {ev.status === 'cancelled'
                    ? t('courseLive.status.cancelled')
                    : ev.status === 'completed'
                    ? t('courseLive.status.completed')
                    : ev.status === 'scheduled'
                    ? t('courseLive.status.scheduled')
                    : ev.status === 'draft'
                    ? t('courseLive.status.draft')
                    : ev.status === 'live'
                    ? t('liveClass.lecturer.statusLive')
                    : ev.status}
                </p>
              </div>
            )}

            {ev.academicEvent && (
              <>
                <div className="flex items-start gap-2.5">
                  <Tag className="w-4 h-4 text-[var(--text-ink-3)] shrink-0 mt-0.5" />
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-[var(--text-ink)]">
                      {t(ACADEMIC_CATEGORY_KEY[ev.academicEvent.category] as Parameters<typeof t>[0])}
                    </span>
                    {ev.academicEvent.examKind && (
                      <span className="px-1.5 py-0.5 rounded text-[10.5px] font-semibold uppercase bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] border border-[var(--semantic-info)]/25">
                        {ev.academicEvent.examKind.toUpperCase()}
                      </span>
                    )}
                  </div>
                </div>

                {ev.academicEvent.blocksTeaching && (
                  <div className="flex items-start gap-2.5">
                    <CalendarOff className="w-4 h-4 text-[var(--semantic-danger)] shrink-0 mt-0.5" />
                    <p className="text-[var(--semantic-danger)] font-medium">
                      {t('calendar.detail.blocksTeaching')}
                    </p>
                  </div>
                )}

                {(() => {
                  const safeUrl = getSafeHttpUrl(ev.academicEvent.sourceUrl);
                  if (!ev.academicEvent.sourceLabel && !safeUrl) return null;
                  return (
                    <div className="flex items-start gap-2.5">
                      <ExternalLink className="w-4 h-4 text-[var(--text-ink-3)] shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)] mb-0.5">
                          {t('calendar.detail.source')}
                        </p>
                        {safeUrl ? (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[var(--brand-text)] hover:underline font-medium break-words"
                          >
                            {ev.academicEvent.sourceLabel || safeUrl}
                          </a>
                        ) : (
                          <p className="text-[var(--text-ink-2)]">{ev.academicEvent.sourceLabel}</p>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </>
            )}

            {ev.notes && (
              <div className="pt-2 border-t border-[var(--border-subtle)]/75">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)] mb-1">
                  {t('calendar.detail.notes')}
                </p>
                <p className="text-[12.5px] text-[var(--text-ink-2)] whitespace-pre-wrap leading-relaxed">
                  {ev.notes}
                </p>
              </div>
            )}
          </div>

          {/* Contextual Navigation Actions */}
          <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]/75">
            {ev.kind === 'live_class' && ev.courseId && (
              <>
                <motion.button
                  type="button"
                  whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                  onClick={() =>
                    onNavigate({
                      view: 'live_class',
                      courseId: ev.courseId!,
                      sessionId: ev.sourceId,
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--brand-action)] text-[var(--on-brand)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:brightness-105 transition-all"
                >
                  {t('calendar.detail.openLiveClass')}
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </motion.button>
                {role === 'dosen' && (
                  <motion.button
                    type="button"
                    whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                    onClick={() =>
                      onNavigate({
                        view: 'builder',
                        courseId: ev.courseId!,
                        targetType: 'live_class',
                        targetId: ev.sourceId,
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--bg-surface-3)] transition-colors"
                  >
                    {t('calendar.detail.openBuilder')}
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </motion.button>
                )}
              </>
            )}

            {ev.kind === 'assignment' && ev.courseId && (
              <>
                <motion.button
                  type="button"
                  whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                  onClick={() =>
                    onNavigate({
                      view: 'assignment',
                      courseId: ev.courseId!,
                      assignmentId: ev.sourceId,
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-[var(--brand-action)] text-[var(--on-brand)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:brightness-105 transition-all"
                >
                  {t('calendar.detail.openAssignment')}
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </motion.button>
                {role === 'dosen' && (
                  <motion.button
                    type="button"
                    whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                    onClick={() =>
                      onNavigate({
                        view: 'tugas',
                        tab: 'perlu_dinilai',
                        courseId: ev.courseId!,
                        assignmentId: ev.sourceId,
                      })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--bg-surface-3)] transition-colors"
                  >
                    {t('calendar.detail.openGrading')}
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </motion.button>
                )}
              </>
            )}

            {(ev.kind === 'class_meeting' ||
              ev.kind === 'exam' ||
              (ev.kind === 'personal' && ev.courseId)) &&
              ev.courseId && (
                <motion.button
                  type="button"
                  whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                  onClick={() =>
                    onNavigate({
                      view: 'course',
                      courseId: ev.courseId!,
                      tab: 'materi',
                    })
                  }
                  className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--bg-surface-3)] transition-colors"
                >
                  {t('calendar.detail.openCourse')}
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </motion.button>
              )}

            {(ev.kind === 'holiday' || ev.kind === 'academic') && role === 'admin' && (
              <motion.button
                type="button"
                whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                onClick={() => onNavigate({ view: 'academic_calendar' })}
                className="w-full px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--bg-surface-3)] transition-colors"
              >
                {t('calendar.detail.manageAcademicCalendar')}
                <ArrowUpRight className="w-3.5 h-3.5" />
              </motion.button>
            )}
          </div>

          {/* Mutation Actions (Complete / Edit / Smooth 2-step Delete) */}
          {(ev.kind === 'personal' || canEdit) && (
            <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]/75">
              {ev.kind === 'personal' && (
                <motion.button
                  type="button"
                  whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                  disabled={busy}
                  onClick={handleToggleComplete}
                  className={`w-full px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
                    ev.completed
                      ? 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]'
                      : 'border-[var(--semantic-success)]/35 bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] hover:brightness-97'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  {ev.completed
                    ? t('calendar.detail.markIncomplete')
                    : t('calendar.detail.markComplete')}
                </motion.button>
              )}

              {canEdit && (
                <div className="flex items-center gap-2">
                  <motion.button
                    type="button"
                    whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                    disabled={busy}
                    onClick={() => onEditEvent(ev)}
                    className="flex-1 px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--bg-surface-2)] transition-colors disabled:opacity-50"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {t('calendar.detail.edit')}
                  </motion.button>
                  {canDelete && !confirmingDelete && (
                    <motion.button
                      type="button"
                      whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                      disabled={busy}
                      onClick={() => setConfirmingDelete(true)}
                      className="px-3 py-2 rounded-xl border border-[var(--semantic-danger)]/30 text-[var(--semantic-danger)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--semantic-danger-tint)] transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {t('calendar.detail.delete')}
                    </motion.button>
                  )}
                </div>
              )}

              <AnimatedAccordion open={confirmingDelete}>
                <div className="p-3 rounded-xl border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)] space-y-2.5">
                  <p className="text-xs font-medium text-[var(--text-ink)]">
                    {t('calendar.detail.confirmDelete')}
                  </p>
                  <div className="flex items-center gap-2">
                    <motion.button
                      type="button"
                      whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                      disabled={busy}
                      onClick={handleConfirmDelete}
                      className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--semantic-danger)] text-[var(--on-brand)] text-xs font-semibold hover:brightness-105 transition-all disabled:opacity-50"
                    >
                      {t('calendar.detail.delete')}
                    </motion.button>
                    <motion.button
                      type="button"
                      whileTap={reducedMotion ? undefined : { scale: 0.97 }}
                      disabled={busy}
                      onClick={() => setConfirmingDelete(false)}
                      className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] text-xs font-semibold hover:bg-[var(--bg-surface-2)] transition-colors"
                    >
                      {t('calendar.modal.cancel')}
                    </motion.button>
                  </div>
                </div>
              </AnimatedAccordion>
            </div>
          )}
        </div>
      </WorkspacePanel>
    );
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={panelKey}
        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
        transition={
          reducedMotion
            ? { duration: 0.08, ease: 'linear' }
            : { duration: 0.16, ease: CALM_EASE }
        }
        className="h-full"
      >
        {event ? renderEventDetail(event) : renderDaySummary()}
      </motion.div>
    </AnimatePresence>
  );
};
