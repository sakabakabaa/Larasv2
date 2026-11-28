import React, { useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarDays, Check } from 'lucide-react';
import { type CalendarDisplayEvent, parseIsoDate } from '../../shared/calendarLayout';
import type { CalendarNavDirection } from '../../shared/calendarMotionHelpers';
import { useMotionPreference } from '../../context/MotionContext';
import {
  CALENDAR_CHECK_SPRING,
  CALENDAR_SPRING,
  CALM_EASE,
  CalendarPeriodSlide,
  getStaggerDelay,
} from '../motion';
import {
  EVENT_KIND_META,
  formatMonthYear,
  formatWeekdayShort,
} from './calendarFormatting';
import { useI18n } from '../../i18n';

interface CalendarAgendaViewProps {
  periodKey: string;
  navDirection: CalendarNavDirection;
  events: CalendarDisplayEvent[];
  todayIso: string;
  selectedEventId: string | null;
  lang: string;
  allDayLabel: string;
  emptyLabel: string;
  onSelectEvent: (event: CalendarDisplayEvent) => void;
  onTogglePersonalComplete?: (event: CalendarDisplayEvent) => void;
}

export const CalendarAgendaView: React.FC<CalendarAgendaViewProps> = ({
  periodKey,
  navDirection,
  events,
  todayIso,
  selectedEventId,
  lang,
  allDayLabel,
  emptyLabel,
  onSelectEvent,
  onTogglePersonalComplete,
}) => {
  const { t } = useI18n();
  const { reducedMotion } = useMotionPreference();

  const groupedByDate = useMemo(() => {
    const map = new Map<string, CalendarDisplayEvent[]>();
    for (const ev of events) {
      const existing = map.get(ev.date);
      if (existing) existing.push(ev);
      else map.set(ev.date, [ev]);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [events]);

  return (
    <div className="flex-1 overflow-y-auto overflow-x-hidden min-h-0 bg-[var(--bg-surface)] flex flex-col">
      <CalendarPeriodSlide
        periodKey={periodKey}
        direction={navDirection}
        distance={20}
        mode="wait"
        className="flex-1 flex flex-col"
      >
        {groupedByDate.length === 0 ? (
          <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={
              reducedMotion ? { duration: 0.08 } : { duration: 0.2, ease: CALM_EASE }
            }
            className="flex-1 flex flex-col items-center justify-center p-10 text-center bg-[var(--bg-surface)]"
          >
            <div className="w-11 h-11 rounded-2xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] flex items-center justify-center mb-3 text-[var(--text-ink-3)]">
              <CalendarDays className="w-5 h-5" />
            </div>
            <p className="text-sm font-medium text-[var(--text-ink-2)]">{emptyLabel}</p>
          </motion.div>
        ) : (
          <div className="max-w-3xl w-full mx-auto px-4 sm:px-6 py-4 space-y-6">
            <AnimatePresence initial={false}>
              {groupedByDate.map(([dateIso, dayEvents], groupIdx) => {
                const isToday = dateIso === todayIso;
                const dt = parseIsoDate(dateIso);
                const dayNum = dt.getUTCDate();
                const weekday = formatWeekdayShort(dateIso, lang);
                const monthYear = formatMonthYear(dateIso, lang);

                return (
                  <motion.section
                    key={dateIso}
                    layout={reducedMotion ? false : 'position'}
                    initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                    transition={{
                      duration: reducedMotion ? 0.08 : 0.19,
                      delay: reducedMotion ? 0 : getStaggerDelay(groupIdx, 0.025, 0.14),
                      ease: CALM_EASE,
                      layout: CALENDAR_SPRING,
                    }}
                    aria-label={dateIso}
                  >
                    {/* Sticky Apple-style Date Header */}
                    <div className="sticky top-0 z-10 py-2 bg-[var(--bg-surface)]/95 backdrop-blur-xs border-b border-[var(--border-subtle)] flex items-baseline gap-3">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-8 h-8 rounded-full inline-flex items-center justify-center text-[15px] font-mono-tabular font-bold ${
                            isToday
                              ? 'bg-[var(--brand-action)] text-[var(--on-brand)] shadow-xs'
                              : 'bg-[var(--bg-surface-2)] text-[var(--text-ink)]'
                          }`}
                        >
                          {dayNum}
                        </span>
                        <span
                          className={`text-sm font-semibold ${
                            isToday ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink)]'
                          }`}
                        >
                          {weekday}
                        </span>
                      </div>
                      <span className="text-xs font-medium text-[var(--text-ink-3)]">
                        {monthYear}
                      </span>
                      <span className="ml-auto text-[11px] font-mono-tabular text-[var(--text-ink-3)]">
                        {t('calendar.eventsCount', { count: dayEvents.length })}
                      </span>
                    </div>

                    {/* Event Rows */}
                    <div className="divide-y divide-[var(--border-subtle)]/60">
                      <AnimatePresence initial={false}>
                        {dayEvents.map((ev) => {
                          const selected = ev.id === selectedEventId;
                          const kindLabel = t(EVENT_KIND_META[ev.kind].labelKey);
                          const spanLabel =
                            ev.isMultiDay &&
                            ev.daySpanIndex !== undefined &&
                            ev.daySpanTotal
                              ? t('calendar.detail.daySpan', {
                                  day: ev.daySpanIndex + 1,
                                  total: ev.daySpanTotal,
                                })
                              : undefined;
                          const blockingLabel = ev.blocksTeaching
                            ? t('calendar.detail.blocksTeachingShort')
                            : undefined;
                          const metaParts = [
                            ev.courseCode,
                            ev.location,
                            kindLabel,
                            spanLabel,
                            blockingLabel,
                          ].filter(Boolean);

                          return (
                            <motion.div
                              key={ev.id}
                              layout={reducedMotion ? false : 'position'}
                              initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 4 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98 }}
                              transition={{
                                duration: reducedMotion ? 0.08 : 0.16,
                                ease: CALM_EASE,
                                layout: CALENDAR_SPRING,
                              }}
                              className={`group flex items-stretch gap-3 py-2.5 px-2 rounded-xl transition-colors ${
                                selected
                                  ? 'bg-[var(--brand-tint)]/35'
                                  : 'hover:bg-[var(--bg-surface-2)]/65'
                              }`}
                            >
                              {/* Tabular Time Column */}
                              <button
                                type="button"
                                onClick={() => onSelectEvent(ev)}
                                className="w-24 sm:w-28 shrink-0 text-right pr-1 flex flex-col justify-center font-mono-tabular"
                              >
                                {ev.allDay ? (
                                  <span className="text-[11.5px] font-semibold text-[var(--text-ink-2)]">
                                    {allDayLabel}
                                  </span>
                                ) : (
                                  <>
                                    <span className="text-[12.5px] font-semibold text-[var(--text-ink)] leading-tight">
                                      {ev.startTimeLabel}
                                    </span>
                                    <span className="text-[11px] text-[var(--text-ink-3)] leading-tight">
                                      {ev.endTimeLabel}
                                    </span>
                                  </>
                                )}
                              </button>

                              {/* Signature 3px Inset Rounded Accent Capsule */}
                              <span
                                aria-hidden="true"
                                className="w-[3px] my-0.5 rounded-full shrink-0"
                                style={{ backgroundColor: ev.accentColor }}
                              />

                              {/* Main Content */}
                              <button
                                type="button"
                                onClick={() => onSelectEvent(ev)}
                                className="flex-1 min-w-0 text-left flex flex-col justify-center"
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {ev.kind === 'live_class' && ev.status === 'live' && (
                                    <span className="w-2 h-2 rounded-full bg-[var(--semantic-danger)] animate-pulse shrink-0" />
                                  )}
                                  <span
                                    className={`text-[13.5px] font-semibold text-[var(--text-ink)] truncate transition-opacity ${
                                      ev.completed ||
                                      (ev.kind === 'live_class' && ev.status === 'cancelled')
                                        ? 'line-through opacity-60'
                                        : ''
                                    }`}
                                  >
                                    {ev.title}
                                  </span>
                                  {ev.kind === 'live_class' && ev.status === 'cancelled' && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30 shrink-0">
                                      {t('courseLive.status.cancelled')}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[12px] text-[var(--text-ink-3)] truncate mt-0.5">
                                  {metaParts.join(' · ')}
                                </p>
                              </button>

                              {/* Quick Completion Checkbox for Personal Blocks */}
                              {ev.kind === 'personal' && onTogglePersonalComplete && (
                                <div className="flex items-center shrink-0">
                                  <motion.button
                                    type="button"
                                    whileTap={reducedMotion ? undefined : { scale: 0.86 }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onTogglePersonalComplete(ev);
                                    }}
                                    aria-label={
                                      ev.completed
                                        ? t('calendar.detail.markIncomplete')
                                        : t('calendar.detail.markComplete')
                                    }
                                    aria-pressed={Boolean(ev.completed)}
                                    className={`w-6 h-6 rounded-full border inline-flex items-center justify-center transition-colors ${
                                      ev.completed
                                        ? 'bg-[var(--semantic-success)] border-[var(--semantic-success)] text-[var(--on-brand)]'
                                        : 'border-[var(--border-strong)] text-transparent hover:border-[var(--brand-action)]'
                                    }`}
                                  >
                                    <motion.span
                                      key={ev.completed ? 'done' : 'todo'}
                                      initial={
                                        reducedMotion
                                          ? false
                                          : ev.completed
                                          ? { scale: 0.5, opacity: 0 }
                                          : { scale: 1 }
                                      }
                                      animate={{ scale: 1, opacity: 1 }}
                                      transition={CALENDAR_CHECK_SPRING}
                                      className="inline-flex items-center justify-center"
                                    >
                                      <Check className="w-3.5 h-3.5" />
                                    </motion.span>
                                  </motion.button>
                                </div>
                              )}
                            </motion.div>
                          );
                        })}
                      </AnimatePresence>
                    </div>
                  </motion.section>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </CalendarPeriodSlide>
    </div>
  );
};
