import React, { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Plus } from 'lucide-react';
import {
  type CalendarDisplayEvent,
  getMonthGridIso,
  isSameMonthIso,
} from '../../shared/calendarLayout';
import {
  type CalendarNavDirection,
  computeCalendarNavDirection,
} from '../../shared/calendarMotionHelpers';
import { useMotionPreference } from '../../context/MotionContext';
import {
  CALENDAR_SPRING,
  CALM_EASE,
  CalendarPeriodSlide,
  getStaggerDelay,
} from '../motion';
import { formatFullDateLabel, getWeekdayHeaders } from './calendarFormatting';

interface CalendarMonthViewProps {
  anchorIso: string;
  periodKey: string;
  navDirection: CalendarNavDirection;
  layoutPrefix?: string;
  selectedDateIso: string;
  todayIso: string;
  events: CalendarDisplayEvent[];
  blockedTitlesByDate?: Map<string, string[]>;
  selectedEventId: string | null;
  lang: string;
  emptyDayLabel: string;
  allDayLabel: string;
  moreCountLabel: (count: number) => string;
  onSelectDate: (iso: string) => void;
  onSelectEvent: (event: CalendarDisplayEvent) => void;
  onOpenDayView: (iso: string) => void;
  onCreateOnDate: (iso: string) => void;
}

export const CalendarMonthView: React.FC<CalendarMonthViewProps> = ({
  anchorIso,
  periodKey,
  navDirection,
  layoutPrefix = 'month',
  selectedDateIso,
  todayIso,
  events,
  blockedTitlesByDate,
  selectedEventId,
  lang,
  emptyDayLabel,
  allDayLabel,
  moreCountLabel,
  onSelectDate,
  onSelectEvent,
  onOpenDayView,
  onCreateOnDate,
}) => {
  const { reducedMotion } = useMotionPreference();
  const prevMobileDateRef = useRef(selectedDateIso);
  const mobileDayDirRef = useRef<CalendarNavDirection>(0);

  if (selectedDateIso !== prevMobileDateRef.current) {
    mobileDayDirRef.current = computeCalendarNavDirection(
      prevMobileDateRef.current,
      selectedDateIso
    );
  }
  useEffect(() => {
    prevMobileDateRef.current = selectedDateIso;
  }, [selectedDateIso]);

  const days = useMemo(() => getMonthGridIso(anchorIso), [anchorIso]);
  const headersShort = useMemo(() => getWeekdayHeaders(lang, 'short'), [lang]);
  const headersNarrow = useMemo(() => getWeekdayHeaders(lang, 'narrow'), [lang]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarDisplayEvent[]>();
    for (const ev of events) {
      const list = map.get(ev.date);
      if (list) list.push(ev);
      else map.set(ev.date, [ev]);
    }
    return map;
  }, [events]);

  const selectedDayEvents = eventsByDate.get(selectedDateIso) ?? [];

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[var(--bg-surface)]">
      {/* DESKTOP (md+): Full-bleed Apple Calendar 7-column month matrix */}
      <div className="hidden md:flex flex-col flex-1 min-h-0">
        <div className="grid grid-cols-7 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
          {headersShort.map((h, i) => (
            <div
              key={`${h}-${i}`}
              className="py-2 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)] text-right border-r last:border-r-0 border-[var(--border-subtle)]/50"
            >
              {h}
            </div>
          ))}
        </div>

        <div className="flex-1 relative overflow-hidden flex flex-col min-h-[540px]">
          <CalendarPeriodSlide
            periodKey={`desk-${periodKey}`}
            direction={navDirection}
            distance={28}
            mode="popLayout"
            className="flex-1 grid grid-cols-7 grid-rows-6 min-h-[540px]"
          >
            {days.map((iso) => {
              const inMonth = isSameMonthIso(iso, anchorIso);
              const isToday = iso === todayIso;
              const isSelected = iso === selectedDateIso;
              const blockingTitles = blockedTitlesByDate?.get(iso) ?? [];
              const isBlocked = blockingTitles.length > 0;
              const dayEvents = eventsByDate.get(iso) ?? [];
              const visible = dayEvents.slice(0, 3);
              const overflowCount = Math.max(0, dayEvents.length - visible.length);
              const dayNum = Number(iso.slice(8, 10));

              return (
                <div
                  key={iso}
                  title={isBlocked ? blockingTitles.join(' · ') : undefined}
                  onClick={() => onSelectDate(iso)}
                  onDoubleClick={() => onCreateOnDate(iso)}
                  className={`group relative flex flex-col border-r border-b border-[var(--border-subtle)]/65 p-1.5 min-h-[96px] transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--brand-tint)]/25'
                      : isBlocked
                      ? 'bg-[var(--semantic-danger-tint)]/55 hover:bg-[var(--semantic-danger-tint)]/75'
                      : inMonth
                      ? 'bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)]/40'
                      : 'bg-[var(--bg-surface-2)]/35 hover:bg-[var(--bg-surface-2)]/55'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <motion.button
                      type="button"
                      whileTap={reducedMotion ? undefined : { scale: 0.88 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCreateOnDate(iso);
                      }}
                      aria-label={`+ ${iso}`}
                      className="w-5 h-5 rounded-md inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                    >
                      <Plus className="w-3 h-3" />
                    </motion.button>
                    <span
                      className={`w-6 h-6 rounded-full inline-flex items-center justify-center text-[12px] font-mono-tabular transition-colors ${
                        isToday
                          ? 'bg-[var(--brand-action)] text-[var(--on-brand)] font-bold shadow-xs'
                          : isSelected
                          ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-bold'
                          : inMonth
                          ? 'text-[var(--text-ink)] font-semibold'
                          : 'text-[var(--text-ink-3)]/65 font-medium'
                      }`}
                    >
                      {dayNum}
                    </span>
                  </div>

                  <div className="space-y-0.5 flex-1 min-h-0">
                    <AnimatePresence initial={false}>
                      {visible.map((ev) => {
                        const selected = ev.id === selectedEventId;
                        const spanContinuesLeft = Boolean(ev.isMultiDay && (ev.daySpanIndex ?? 0) > 0);
                        const spanContinuesRight = Boolean(
                          ev.isMultiDay &&
                            ev.daySpanTotal &&
                            (ev.daySpanIndex ?? 0) < ev.daySpanTotal - 1
                        );
                        const radiusClass = `${spanContinuesLeft ? 'rounded-l-none' : 'rounded-l-[5px]'} ${
                          spanContinuesRight ? 'rounded-r-none' : 'rounded-r-[5px]'
                        }`;
                        return (
                          <motion.button
                            key={ev.id}
                            type="button"
                            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 3 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
                            whileTap={reducedMotion ? undefined : { scale: 0.98 }}
                            transition={
                              reducedMotion
                                ? { duration: 0.08 }
                                : { duration: 0.14, ease: CALM_EASE }
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectEvent(ev);
                            }}
                            style={{
                              backgroundColor: ev.allDay
                                ? `color-mix(in srgb, ${ev.accentColor} 15%, var(--bg-surface))`
                                : undefined,
                            }}
                            className={`w-full text-left px-1.5 py-0.5 ${radiusClass} flex items-center gap-1.5 transition-colors hover:bg-[var(--bg-surface-2)] ${
                              selected
                                ? 'ring-1 ring-[var(--brand-action)] bg-[var(--brand-tint)]/45'
                                : ''
                            }`}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: ev.accentColor }}
                            />
                            {!ev.allDay && (
                              <span className="text-[10.5px] font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                                {ev.startTimeLabel}
                              </span>
                            )}
                            <span
                              className={`text-[11px] font-medium text-[var(--text-ink)] truncate ${
                                ev.completed ||
                                (ev.kind === 'live_class' && ev.status === 'cancelled')
                                  ? 'line-through opacity-60'
                                  : ''
                              }`}
                            >
                              {ev.title}
                            </span>
                          </motion.button>
                        );
                      })}
                    </AnimatePresence>

                    {overflowCount > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenDayView(iso);
                        }}
                        className="w-full text-left px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--brand-text)] hover:underline"
                      >
                        {moreCountLabel(overflowCount)}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </CalendarPeriodSlide>
        </div>
      </div>

      {/* MOBILE (< md): Authentic iOS Split Month Grid + Selected Day Agenda */}
      <div className="flex md:hidden flex-col flex-1 min-h-0">
        <div className="px-3 pt-2 pb-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
          <div className="grid grid-cols-7 text-center mb-1">
            {headersNarrow.map((h, i) => (
              <div
                key={`m-${h}-${i}`}
                className="text-[10.5px] font-semibold uppercase text-[var(--text-ink-3)] py-1"
              >
                {h}
              </div>
            ))}
          </div>
          <div className="relative overflow-hidden">
            <CalendarPeriodSlide
              periodKey={`mob-${periodKey}`}
              direction={navDirection}
              distance={20}
              mode="popLayout"
              className="grid grid-cols-7 gap-y-1 text-center"
            >
              {days.map((iso) => {
                const inMonth = isSameMonthIso(iso, anchorIso);
                const isToday = iso === todayIso;
                const isSelected = iso === selectedDateIso;
                const blockingTitles = blockedTitlesByDate?.get(iso) ?? [];
                const isBlocked = blockingTitles.length > 0;
                const dayEvents = eventsByDate.get(iso) ?? [];
                const dayNum = Number(iso.slice(8, 10));

                return (
                  <motion.button
                    key={`m-${iso}`}
                    type="button"
                    title={isBlocked ? blockingTitles.join(' · ') : undefined}
                    whileTap={reducedMotion ? undefined : { scale: 0.9 }}
                    onClick={() => onSelectDate(iso)}
                    className="flex flex-col items-center justify-center py-0.5"
                  >
                    <span className="relative w-8 h-8 rounded-full inline-flex items-center justify-center">
                      {isSelected && !isToday && (
                        <motion.span
                          layoutId={
                            reducedMotion ? undefined : `${layoutPrefix}-mobile-selected-day`
                          }
                          transition={CALENDAR_SPRING}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-full bg-[var(--brand-tint)] ring-1 ring-[var(--brand-action)]/45"
                        />
                      )}
                      <span
                        className={`relative z-10 w-8 h-8 rounded-full inline-flex items-center justify-center text-[13px] font-mono-tabular transition-colors ${
                          isToday
                            ? 'bg-[var(--brand-action)] text-[var(--on-brand)] font-bold shadow-xs'
                            : isSelected
                            ? 'text-[var(--brand-text)] font-bold'
                            : isBlocked
                            ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] font-semibold'
                            : inMonth
                            ? 'text-[var(--text-ink)] font-medium'
                            : 'text-[var(--text-ink-3)]/50'
                        }`}
                      >
                        {dayNum}
                      </span>
                    </span>
                    <span className="flex items-center justify-center gap-0.5 h-1.5 mt-0.5">
                      {dayEvents.slice(0, 3).map((ev) => (
                        <span
                          key={`mdot-${ev.id}`}
                          className="w-1 h-1 rounded-full"
                          style={{ backgroundColor: ev.accentColor }}
                        />
                      ))}
                    </span>
                  </motion.button>
                );
              })}
            </CalendarPeriodSlide>
          </div>
        </div>

        {/* Selected Day Agenda List with smooth date cross-slide */}
        <div className="flex-1 overflow-y-auto px-4 py-3 overflow-x-hidden">
          <CalendarPeriodSlide
            periodKey={`mob-day-${selectedDateIso}`}
            direction={mobileDayDirRef.current}
            distance={14}
            mode="wait"
            className="space-y-2"
          >
            <div className="flex items-center justify-between gap-2 pb-1">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                {formatFullDateLabel(selectedDateIso, lang)}
              </h3>
              <motion.button
                type="button"
                whileTap={reducedMotion ? undefined : { scale: 0.9 }}
                onClick={() => onCreateOnDate(selectedDateIso)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)]"
              >
                <Plus className="w-3.5 h-3.5" />
              </motion.button>
            </div>

            {selectedDayEvents.length === 0 ? (
              <p className="text-xs text-[var(--text-ink-3)] py-6 text-center">
                {emptyDayLabel}
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]/70">
                {selectedDayEvents.map((ev, idx) => (
                  <motion.button
                    key={`mag-${ev.id}`}
                    type="button"
                    initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    whileTap={reducedMotion ? undefined : { scale: 0.99 }}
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
                    className="w-full py-2.5 flex items-center gap-3 text-left hover:bg-[var(--bg-surface-2)]/50 rounded-lg px-1.5 transition-colors"
                  >
                    <div className="w-12 shrink-0 text-right font-mono-tabular text-[11.5px] text-[var(--text-ink-2)]">
                      {ev.allDay ? allDayLabel : ev.startTimeLabel}
                    </div>
                    <span
                      className="w-[3px] self-stretch rounded-full shrink-0"
                      style={{ backgroundColor: ev.accentColor }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {ev.completed && (
                          <Check className="w-3.5 h-3.5 text-[var(--semantic-success)] shrink-0" />
                        )}
                        <p
                          className={`text-[13px] font-semibold text-[var(--text-ink)] truncate ${
                            ev.completed || (ev.kind === 'live_class' && ev.status === 'cancelled')
                              ? 'line-through opacity-60'
                              : ''
                          }`}
                        >
                          {ev.title}
                        </p>
                        {ev.kind === 'live_class' && ev.status === 'cancelled' && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30 shrink-0">
                            {lang === 'en' ? 'Cancelled' : 'Dibatalkan'}
                          </span>
                        )}
                      </div>
                      <p className="text-[11.5px] text-[var(--text-ink-3)] truncate mt-0.5">
                        {[ev.courseCode, ev.location].filter(Boolean).join(' · ') ||
                          (ev.allDay ? allDayLabel : `${ev.startTimeLabel}–${ev.endTimeLabel}`)}
                      </p>
                    </div>
                  </motion.button>
                ))}
              </div>
            )}
          </CalendarPeriodSlide>
        </div>
      </div>
    </div>
  );
};
