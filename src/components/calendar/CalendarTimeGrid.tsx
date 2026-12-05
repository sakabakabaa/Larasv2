import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import {
  type CalendarDisplayEvent,
  formatMinutesToHHMM,
  layoutAllDayEventSpans,
  layoutOverlappingEvents,
} from '../../shared/calendarLayout';
import type { CalendarNavDirection } from '../../shared/calendarMotionHelpers';
import { useMotionPreference } from '../../context/MotionContext';
import {
  AnimatedAccordion,
  CALENDAR_SPRING,
  CALM_EASE,
  CalendarPeriodSlide,
  getStaggerDelay,
} from '../motion';
import { formatWeekdayShort } from './calendarFormatting';

const START_HOUR = 6;
const END_HOUR = 22; // exclusive end at 22:00 (16 hours total)
const HOURS = Array.from({ length: END_HOUR - START_HOUR }, (_, i) => START_HOUR + i);
const HOUR_HEIGHT = 60; // 1px per minute for crisp Apple Calendar proportions
const MAX_VISIBLE_ALL_DAY_LANES = 3;

interface CalendarTimeGridProps {
  dates: string[];
  periodKey: string;
  navDirection: CalendarNavDirection;
  layoutPrefix?: string;
  todayIso: string;
  selectedDateIso: string;
  events: CalendarDisplayEvent[];
  blockedTitlesByDate?: Map<string, string[]>;
  selectedEventId: string | null;
  lang: string;
  allDayLabel: string;
  onSelectEvent: (event: CalendarDisplayEvent) => void;
  onSelectDate: (iso: string) => void;
  onCreateAtSlot: (dateIso: string, startTimeHHMM: string) => void;
}

export const CalendarTimeGrid: React.FC<CalendarTimeGridProps> = ({
  dates,
  periodKey,
  navDirection,
  layoutPrefix = 'timegrid',
  todayIso,
  selectedDateIso,
  events,
  blockedTitlesByDate,
  selectedEventId,
  lang,
  allDayLabel,
  onSelectEvent,
  onSelectDate,
  onCreateAtSlot,
}) => {
  const { reducedMotion } = useMotionPreference();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // The hourly grid scrolls vertically and may show a classic scrollbar that narrows its columns.
  // Measure it so the day headers above keep exactly the same column width (0 with overlay scrollbars).
  const [scrollbarWidth, setScrollbarWidth] = useState(0);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setScrollbarWidth(Math.max(0, el.offsetWidth - el.clientWidth));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const [nowMinutes, setNowMinutes] = useState<number>(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  // Auto-scroll to 07:30 on first mount for immediate workday visibility
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = Math.max(0, (8 - START_HOUR) * HOUR_HEIGHT - 24);
  }, []);

  // Update live current-time line every minute
  useEffect(() => {
    const id = window.setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const [allDayExpanded, setAllDayExpanded] = useState(false);
  useEffect(() => {
    setAllDayExpanded(false);
  }, [periodKey]);

  const eventsByDate = useMemo(() => {
    const allDayList: CalendarDisplayEvent[] = [];
    const timedMap = new Map<string, CalendarDisplayEvent[]>();
    const dateSet = new Set(dates);
    for (const d of dates) {
      timedMap.set(d, []);
    }
    for (const ev of events) {
      if (!dateSet.has(ev.date)) continue;
      if (ev.allDay) {
        allDayList.push(ev);
      } else {
        timedMap.get(ev.date)!.push(ev);
      }
    }
    return { allDayList, timedMap };
  }, [dates, events]);

  const allDayLayout = useMemo(
    () => layoutAllDayEventSpans(dates, eventsByDate.allDayList),
    [dates, eventsByDate.allDayList]
  );

  const hasAnyAllDay = allDayLayout.spans.length > 0;
  const hiddenAllDayCount = Math.max(0, allDayLayout.laneCount - MAX_VISIBLE_ALL_DAY_LANES);
  const visibleAllDaySpans = useMemo(
    () =>
      allDayExpanded
        ? allDayLayout.spans
        : allDayLayout.spans.filter((s) => s.lane < MAX_VISIBLE_ALL_DAY_LANES),
    [allDayExpanded, allDayLayout.spans]
  );
  const visibleAllDayLaneCount = allDayExpanded
    ? allDayLayout.laneCount
    : Math.min(allDayLayout.laneCount, MAX_VISIBLE_ALL_DAY_LANES);

  const isSingleDay = dates.length === 1;
  const totalHeight = HOURS.length * HOUR_HEIGHT;
  const minVisibleMinutes = START_HOUR * 60;
  const maxVisibleMinutes = END_HOUR * 60;

  const showNowLine =
    nowMinutes >= minVisibleMinutes &&
    nowMinutes <= maxVisibleMinutes &&
    dates.includes(todayIso);
  const nowLineTop = ((nowMinutes - minVisibleMinutes) / 60) * HOUR_HEIGHT;

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[var(--bg-surface)]">
      {/* Sticky Day Column Headers */}
      <div className="flex border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0" style={{ paddingRight: scrollbarWidth }}>
        <div className="w-14 sm:w-16 shrink-0 border-r border-[var(--border-subtle)]/70" />
        <div className="flex-1 relative overflow-hidden">
          <CalendarPeriodSlide
            periodKey={`hdr-${periodKey}`}
            direction={navDirection}
            distance={22}
            mode="popLayout"
            className="grid"
          >
            <div
              className="grid"
              style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}
            >
              {dates.map((iso) => {
                const isToday = iso === todayIso;
                const isSelected = iso === selectedDateIso;
                const blockingTitles = blockedTitlesByDate?.get(iso) ?? [];
                const isBlocked = blockingTitles.length > 0;
                const dayNum = Number(iso.slice(8, 10));
                const weekday = formatWeekdayShort(iso, lang);

                return (
                  <motion.button
                    key={iso}
                    type="button"
                    title={isBlocked ? blockingTitles.join(' · ') : undefined}
                    whileTap={reducedMotion ? undefined : { scale: 0.96 }}
                    onClick={() => onSelectDate(iso)}
                    className={`py-2.5 px-1.5 flex flex-col items-center justify-center gap-0.5 border-r last:border-r-0 border-[var(--border-subtle)]/60 transition-colors hover:bg-[var(--bg-surface-2)]/60 ${
                      isBlocked
                        ? 'bg-[var(--semantic-danger-tint)]/50'
                        : isSelected && !isSingleDay
                        ? 'bg-[var(--bg-surface-2)]/40'
                        : ''
                    }`}
                  >
                    <span
                      className={`text-[10.5px] font-semibold uppercase tracking-wider ${
                        isToday
                          ? 'text-[var(--brand-text)]'
                          : isBlocked
                          ? 'text-[var(--semantic-danger)]'
                          : 'text-[var(--text-ink-3)]'
                      }`}
                    >
                      {weekday}
                    </span>
                    <span className="relative w-8 h-8 rounded-full inline-flex items-center justify-center">
                      {isSelected && !isToday && (
                        <motion.span
                          layoutId={
                            reducedMotion ? undefined : `${layoutPrefix}-header-selected-day`
                          }
                          transition={CALENDAR_SPRING}
                          aria-hidden="true"
                          className="absolute inset-0 rounded-full bg-[var(--bg-surface-3)]"
                        />
                      )}
                      <span
                        className={`relative z-10 w-8 h-8 rounded-full inline-flex items-center justify-center text-[15px] font-mono-tabular transition-colors ${
                          isToday
                            ? 'bg-[var(--brand-action)] text-[var(--on-brand)] font-bold shadow-xs'
                            : isSelected
                            ? 'text-[var(--text-ink)] font-bold'
                            : 'text-[var(--text-ink)] font-semibold'
                        }`}
                      >
                        {dayNum}
                      </span>
                    </span>
                  </motion.button>
                );
              })}
            </div>
          </CalendarPeriodSlide>
        </div>
      </div>

      {/* Smoothly Collapsible Sticky All-Day & Assignment Deadlines Tray (Spanning Bars + 3-Row Cap) */}
      <AnimatedAccordion
        open={hasAnyAllDay}
        className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40"
      >
        <div className="flex" style={{ paddingRight: scrollbarWidth }}>
          <div className="w-14 sm:w-16 shrink-0 border-r border-[var(--border-subtle)]/70 px-1.5 py-1.5 flex flex-col items-end justify-between gap-1">
            <span className="text-[10px] font-medium text-[var(--text-ink-3)] leading-tight text-right">
              {allDayLabel}
            </span>
            {hiddenAllDayCount > 0 && (
              <button
                type="button"
                onClick={() => setAllDayExpanded((v) => !v)}
                className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[var(--brand-text)] hover:underline whitespace-nowrap"
              >
                {allDayExpanded ? (
                  <>
                    <ChevronUp className="w-3 h-3" />
                    <span>{lang === 'en' ? 'Less' : 'Ringkas'}</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3 h-3" />
                    <span>+{hiddenAllDayCount}</span>
                  </>
                )}
              </button>
            )}
          </div>
          <div className="flex-1 relative py-1">
            {/* Subtle background day column dividers */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 grid"
              style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}
            >
              {dates.map((iso) => (
                <div
                  key={`allday-bg-${iso}`}
                  className="border-r last:border-r-0 border-[var(--border-subtle)]/60"
                />
              ))}
            </div>

            {/* Spanning horizontal bars packed into compact lanes */}
            <div
              className="relative grid gap-y-1 px-1"
              style={{
                gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${Math.max(1, visibleAllDayLaneCount)}, minmax(24px, auto))`,
              }}
            >
              <AnimatePresence initial={false}>
                {visibleAllDaySpans.map((span) => {
                  const ev = span.event;
                  const selected = ev.id === selectedEventId;
                  const radiusClass = `${span.continuesLeft ? 'rounded-l-none' : 'rounded-l-md'} ${
                    span.continuesRight ? 'rounded-r-none' : 'rounded-r-md'
                  }`;
                  return (
                    <motion.button
                      key={span.id}
                      type="button"
                      initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: -2 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
                      whileTap={reducedMotion ? undefined : { scale: 0.99 }}
                      transition={
                        reducedMotion
                          ? { duration: 0.08 }
                          : { duration: 0.14, ease: CALM_EASE }
                      }
                      onClick={() => onSelectEvent(ev)}
                      title={ev.title}
                      style={{
                        gridColumn: `${span.startCol + 1} / span ${span.spanCols}`,
                        gridRow: span.lane + 1,
                        backgroundColor: `color-mix(in srgb, ${ev.accentColor} 14%, var(--bg-surface))`,
                        borderColor: `color-mix(in srgb, ${ev.accentColor} 32%, transparent)`,
                      }}
                      className={`mx-0.5 text-left px-2 py-0.5 ${radiusClass} border flex items-center gap-1.5 min-w-0 transition-[filter,box-shadow] hover:brightness-97 ${
                        selected
                          ? 'ring-2 ring-[var(--brand-action)] ring-offset-1 ring-offset-[var(--bg-surface)]'
                          : ''
                      }`}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: ev.accentColor }}
                      />
                      <span
                        className={`text-[11px] font-semibold text-[var(--text-ink)] truncate ${
                          ev.completed ? 'line-through opacity-60' : ''
                        }`}
                      >
                        {ev.title}
                      </span>
                    </motion.button>
                  );
                })}
              </AnimatePresence>
            </div>

            {hiddenAllDayCount > 0 && !allDayExpanded && (
              <div className="relative px-1.5 pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => setAllDayExpanded(true)}
                  className="text-[10.5px] font-semibold text-[var(--brand-text)] hover:underline"
                >
                  {lang === 'en'
                    ? `+${hiddenAllDayCount} more row${hiddenAllDayCount > 1 ? 's' : ''}`
                    : `+${hiddenAllDayCount} baris lainnya`}
                </button>
              </div>
            )}
          </div>
        </div>
      </AnimatedAccordion>

      {/* Scrollable Hourly Grid */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto min-h-0 relative">
        <div className="flex" style={{ height: `${totalHeight}px` }}>
          {/* Fixed Hour Labels Rail */}
          <div className="w-14 sm:w-16 shrink-0 border-r border-[var(--border-subtle)]/70 relative select-none bg-[var(--bg-surface)]">
            {HOURS.map((hour, idx) => (
              <div
                key={hour}
                style={{ top: `${idx * HOUR_HEIGHT}px`, height: `${HOUR_HEIGHT}px` }}
                className="absolute left-0 right-0 pr-2 flex items-start justify-end"
              >
                <span className="-mt-2 text-[10.5px] font-mono-tabular font-medium text-[var(--text-ink-3)]">
                  {idx === 0 ? '' : `${String(hour).padStart(2, '0')}:00`}
                </span>
              </div>
            ))}
          </div>

          {/* Directionally Sliding Day Columns */}
          <div className="flex-1 relative overflow-hidden">
            <CalendarPeriodSlide
              periodKey={`cols-${periodKey}`}
              direction={navDirection}
              distance={26}
              mode="popLayout"
              className="h-full w-full"
            >
              <div
                className="grid relative h-full"
                style={{ gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))` }}
              >
                {dates.map((iso, dayIdx) => {
                  const isToday = iso === todayIso;
                  const blockingTitles = blockedTitlesByDate?.get(iso) ?? [];
                  const isBlocked = blockingTitles.length > 0;
                  const positioned = layoutOverlappingEvents(eventsByDate.timedMap.get(iso) ?? []);

                  return (
                    <div
                      key={`col-${iso}`}
                      title={isBlocked ? blockingTitles.join(' · ') : undefined}
                      className={`relative border-r last:border-r-0 border-[var(--border-subtle)]/60 ${
                        isBlocked
                          ? 'bg-[var(--semantic-danger-tint)]/28'
                          : isToday
                          ? 'bg-[var(--brand-tint)]/18'
                          : ''
                      }`}
                    >
                      {/* Interactive Hour Slots */}
                      {HOURS.map((hour, idx) => (
                        <div
                          key={`${iso}-h-${hour}`}
                          onClick={() =>
                            onCreateAtSlot(iso, `${String(hour).padStart(2, '0')}:00`)
                          }
                          role="button"
                          tabIndex={-1}
                          aria-label={`${iso} ${String(hour).padStart(2, '0')}:00`}
                          style={{ top: `${idx * HOUR_HEIGHT}px`, height: `${HOUR_HEIGHT}px` }}
                          className="absolute left-0 right-0 border-b border-[var(--border-subtle)]/65 hover:bg-[var(--brand-tint)]/20 transition-colors cursor-pointer group"
                        >
                          <div className="absolute left-0 right-0 top-1/2 border-t border-dashed border-[var(--border-subtle)]/35 pointer-events-none" />
                        </div>
                      ))}

                      {/* Live Current-Time Hairline */}
                      {showNowLine && isToday && (
                        <motion.div
                          initial={reducedMotion ? false : { opacity: 0 }}
                          animate={{ opacity: 1, top: `${nowLineTop}px` }}
                          transition={
                            reducedMotion
                              ? { duration: 0.08 }
                              : { duration: 0.35, ease: CALM_EASE }
                          }
                          className="absolute left-0 right-0 z-20 pointer-events-none flex items-center"
                        >
                          <motion.span
                            animate={
                              reducedMotion
                                ? undefined
                                : { scale: [1, 1.25, 1], opacity: [1, 0.8, 1] }
                            }
                            transition={
                              reducedMotion
                                ? undefined
                                : { duration: 2.6, repeat: Infinity, ease: 'easeInOut' }
                            }
                            className="w-2 h-2 -ml-1 rounded-full bg-[var(--semantic-danger)] shadow-xs shrink-0"
                          />
                          <span className="flex-1 h-[1.5px] bg-[var(--semantic-danger)]" />
                        </motion.div>
                      )}

                      {/* Timed Event Blocks */}
                      <AnimatePresence initial={false}>
                        {positioned.map(({ event, colIndex, colCount }, evIdx) => {
                          const clampedStart = Math.max(
                            minVisibleMinutes,
                            Math.min(maxVisibleMinutes - 15, event.startMinutes)
                          );
                          const clampedEnd = Math.max(
                            clampedStart + 28,
                            Math.min(maxVisibleMinutes, event.endMinutes)
                          );
                          const topPx = ((clampedStart - minVisibleMinutes) / 60) * HOUR_HEIGHT;
                          const heightPx = Math.max(
                            28,
                            ((clampedEnd - clampedStart) / 60) * HOUR_HEIGHT - 2
                          );
                          const widthPct = 100 / colCount;
                          const leftPct = colIndex * widthPct;
                          const selected = event.id === selectedEventId;
                          const compact = heightPx < 46;

                          return (
                            <motion.button
                              key={event.id}
                              type="button"
                              initial={
                                reducedMotion
                                  ? { opacity: 0 }
                                  : { opacity: 0, scale: 0.96, y: 4 }
                              }
                              animate={{ opacity: 1, scale: 1, y: 0 }}
                              exit={
                                reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95 }
                              }
                              whileHover={reducedMotion ? undefined : { y: -1 }}
                              whileTap={reducedMotion ? undefined : { scale: 0.985 }}
                              transition={
                                reducedMotion
                                  ? { duration: 0.08 }
                                  : {
                                      duration: 0.18,
                                      delay: getStaggerDelay(dayIdx + evIdx, 0.014, 0.09),
                                      ease: CALM_EASE,
                                    }
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectEvent(event);
                              }}
                              style={{
                                top: `${topPx + 1}px`,
                                height: `${heightPx}px`,
                                left: `calc(${leftPct}% + 2px)`,
                                width: `calc(${widthPct}% - 4px)`,
                                backgroundColor: `color-mix(in srgb, ${event.accentColor} 13%, var(--bg-surface))`,
                                borderColor: `color-mix(in srgb, ${event.accentColor} 28%, transparent)`,
                              }}
                              className={`absolute z-10 rounded-lg border text-left overflow-hidden px-2 py-1 pl-2.5 transition-[left,width,top,height,filter,box-shadow] duration-200 ease-out hover:brightness-97 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                                selected
                                  ? 'ring-2 ring-[var(--brand-action)] shadow-sm z-20'
                                  : ''
                              }`}
                            >
                              {/* Signature iOS Calendar inset rounded color bar */}
                              <span
                                aria-hidden="true"
                                style={{ backgroundColor: event.accentColor }}
                                className="absolute left-1 top-1 bottom-1 w-[2.5px] rounded-full"
                              />

                              {compact ? (
                                <div className="flex items-center gap-1 min-w-0 leading-tight">
                                  <span className="text-[10.5px] font-mono-tabular font-semibold text-[var(--text-ink-2)] shrink-0">
                                    {formatMinutesToHHMM(event.startMinutes)}
                                  </span>
                                  <span
                                    className={`text-[11px] font-semibold text-[var(--text-ink)] truncate ${
                                      event.completed ||
                                      (event.kind === 'live_class' && event.status === 'cancelled')
                                        ? 'line-through opacity-60'
                                        : ''
                                    }`}
                                  >
                                    {event.title}
                                  </span>
                                </div>
                              ) : (
                                <div className="flex flex-col h-full min-w-0">
                                  <div className="flex items-center gap-1 min-w-0">
                                    {event.kind === 'live_class' && event.status === 'live' && (
                                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-danger)] animate-pulse shrink-0" />
                                    )}
                                    {event.completed && (
                                      <Check className="w-3 h-3 text-[var(--semantic-success)] shrink-0" />
                                    )}
                                    <span
                                      className={`text-[11.5px] font-semibold text-[var(--text-ink)] truncate leading-snug ${
                                        event.completed ||
                                        (event.kind === 'live_class' && event.status === 'cancelled')
                                          ? 'line-through opacity-60'
                                          : ''
                                      }`}
                                    >
                                      {event.title}
                                    </span>
                                  </div>
                                  <span className="text-[10.5px] font-mono-tabular text-[var(--text-ink-2)] truncate leading-tight mt-0.5">
                                    {event.startTimeLabel}–{event.endTimeLabel}
                                    {event.kind === 'live_class' && event.status === 'cancelled'
                                      ? ` · ${lang === 'en' ? 'Cancelled' : 'Dibatalkan'}`
                                      : event.location
                                      ? ` · ${event.location}`
                                      : ''}
                                  </span>
                                </div>
                              )}
                            </motion.button>
                          );
                        })}
                      </AnimatePresence>
                    </div>
                  );
                })}
              </div>
            </CalendarPeriodSlide>
          </div>
        </div>
      </div>
    </div>
  );
};
