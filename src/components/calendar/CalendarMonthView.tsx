import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarRange, Check, ChevronDown, ChevronUp, Eye, EyeOff, Plus } from 'lucide-react';
import {
  type AllDayEventSpan,
  type CalendarDisplayEvent,
  getMonthGridIso,
  isSameMonthIso,
  layoutAllDayEventSpans,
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

const MAX_MONTH_WEEK_LANES = 3;
const LONG_PERIOD_DAY_THRESHOLD = 14;

function isLongBackgroundPeriod(ev: CalendarDisplayEvent): boolean {
  return (
    ev.allDay &&
    ev.kind === 'academic' &&
    !ev.blocksTeaching &&
    ev.category !== 'exam_period' &&
    (ev.daySpanTotal ?? 1) > LONG_PERIOD_DAY_THRESHOLD
  );
}

interface MonthTimedPlacement {
  col: number;
  lane: number;
  event: CalendarDisplayEvent;
}

interface MonthWeekLayout {
  weekDates: string[];
  visibleAllDaySpans: AllDayEventSpan[];
  visibleTimedItems: MonthTimedPlacement[];
  overflowByCol: number[];
}

function isMonthEventSelected(
  ev: CalendarDisplayEvent,
  selectedEventId: string | null
): boolean {
  if (!selectedEventId) return false;
  if (ev.id === selectedEventId) return true;
  if (ev.isMultiDay && ev.sourceId) {
    const prefix = ev.kind === 'holiday' ? `academic:${ev.sourceId}:` : `${ev.kind}:${ev.sourceId}:`;
    return selectedEventId.startsWith(prefix);
  }
  return false;
}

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
  const [hoveredIso, setHoveredIso] = useState<string | null>(null);
  const [showLongPeriodsInGrid, setShowLongPeriodsInGrid] = useState(false);
  const [longPeriodsExpanded, setLongPeriodsExpanded] = useState(false);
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

  // Unique >14-day non-blocking administrative periods active in this month grid
  const longPeriodItems = useMemo(() => {
    const daySet = new Set(days);
    const bySource = new Map<string, CalendarDisplayEvent>();
    for (const ev of events) {
      if (!daySet.has(ev.date)) continue;
      if (!isLongBackgroundPeriod(ev)) continue;
      if (!bySource.has(ev.sourceId)) {
        bySource.set(ev.sourceId, ev);
      }
    }
    return Array.from(bySource.values()).sort((a, b) => {
      const aStart = a.academicEvent?.startDate ?? a.date;
      const bStart = b.academicEvent?.startDate ?? b.date;
      if (aStart !== bStart) return aStart.localeCompare(bStart);
      return a.title.localeCompare(b.title);
    });
  }, [days, events]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarDisplayEvent[]>();
    for (const ev of events) {
      const list = map.get(ev.date);
      if (list) list.push(ev);
      else map.set(ev.date, [ev]);
    }
    return map;
  }, [events]);

  const weekLayouts = useMemo<MonthWeekLayout[]>(() => {
    const rows: MonthWeekLayout[] = [];
    for (let w = 0; w < days.length; w += 7) {
      const weekDates = days.slice(w, w + 7);
      const weekAllDay: CalendarDisplayEvent[] = [];
      const timedByCol: CalendarDisplayEvent[][] = Array.from({ length: 7 }, () => []);

      for (let col = 0; col < weekDates.length; col += 1) {
        const dayEvs = eventsByDate.get(weekDates[col]) ?? [];
        for (const ev of dayEvs) {
          if (!showLongPeriodsInGrid && isLongBackgroundPeriod(ev)) continue;
          if (ev.allDay) weekAllDay.push(ev);
          else timedByCol[col].push(ev);
        }
      }

      const { spans } = layoutAllDayEventSpans(weekDates, weekAllDay);
      const visibleAllDaySpans = spans.filter((s) => s.lane < MAX_MONTH_WEEK_LANES);
      const occupiedLanesByCol: Array<Set<number>> = Array.from({ length: 7 }, () => new Set());
      const overflowByCol = [0, 0, 0, 0, 0, 0, 0];

      for (const span of spans) {
        const endCol = span.startCol + span.spanCols - 1;
        if (span.lane < MAX_MONTH_WEEK_LANES) {
          for (let c = span.startCol; c <= endCol; c += 1) {
            occupiedLanesByCol[c].add(span.lane);
          }
        } else {
          for (let c = span.startCol; c <= endCol; c += 1) {
            overflowByCol[c] += 1;
          }
        }
      }

      const visibleTimedItems: MonthTimedPlacement[] = [];
      for (let col = 0; col < 7; col += 1) {
        const timed = timedByCol[col];
        if (timed.length === 0) continue;
        const occupied = occupiedLanesByCol[col];
        const freeLanes: number[] = [];
        for (let lane = 0; lane < MAX_MONTH_WEEK_LANES; lane += 1) {
          if (!occupied.has(lane)) freeLanes.push(lane);
        }
        let placed = 0;
        for (const ev of timed) {
          if (placed < freeLanes.length) {
            visibleTimedItems.push({ col, lane: freeLanes[placed], event: ev });
            placed += 1;
          } else {
            overflowByCol[col] += 1;
          }
        }
      }

      rows.push({ weekDates, visibleAllDaySpans, visibleTimedItems, overflowByCol });
    }
    return rows;
  }, [days, eventsByDate, showLongPeriodsInGrid]);

  const selectedDayEvents = eventsByDate.get(selectedDateIso) ?? [];

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[var(--bg-surface)]">
      {/* DESKTOP (md+): Full-bleed 7-column month matrix with horizontal week-spanning bars */}
      <div className="hidden md:flex flex-col flex-1 min-h-0">
        {longPeriodItems.length > 0 && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/45 px-3 py-1.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setLongPeriodsExpanded((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors"
              >
                <CalendarRange className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                <span>
                  {lang === 'en'
                    ? `Ongoing long periods (${longPeriodItems.length})`
                    : `Periode panjang berlangsung (${longPeriodItems.length})`}
                </span>
                {longPeriodsExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowLongPeriodsInGrid((v) => !v)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-semibold text-[var(--brand-text)] hover:bg-[var(--brand-tint)]/50 transition-colors"
              >
                {showLongPeriodsInGrid ? (
                  <>
                    <EyeOff className="w-3 h-3" aria-hidden="true" />
                    <span>{lang === 'en' ? 'Hide from grid' : 'Sembunyikan di kalender'}</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3 h-3" aria-hidden="true" />
                    <span>{lang === 'en' ? 'Show in grid' : 'Tampilkan di kalender'}</span>
                  </>
                )}
              </button>
            </div>

            {longPeriodsExpanded && (
              <div className="mt-1.5 flex flex-wrap gap-1.5 pb-0.5">
                {longPeriodItems.map((ev) => {
                  const selected = isMonthEventSelected(ev, selectedEventId);
                  const startDate = ev.academicEvent?.startDate ?? ev.date;
                  const endDate = ev.academicEvent?.endDate;
                  return (
                    <button
                      key={`long-${ev.sourceId}`}
                      type="button"
                      onClick={() => onSelectEvent(ev)}
                      title={ev.title}
                      style={{
                        backgroundColor: `color-mix(in srgb, ${ev.accentColor} 12%, var(--bg-surface))`,
                        borderColor: `color-mix(in srgb, ${ev.accentColor} 28%, transparent)`,
                      }}
                      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] text-[var(--text-ink)] max-w-[320px] hover:brightness-97 transition-[filter] ${
                        selected ? 'ring-1 ring-[var(--brand-action)]' : ''
                      }`}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: ev.accentColor }}
                      />
                      <span className="font-medium truncate">{ev.title}</span>
                      <span className="text-[10px] font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                        {endDate ? `${startDate.slice(5)}–${endDate.slice(5)}` : startDate.slice(5)}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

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
            className="flex-1 grid grid-rows-6 min-h-[540px]"
          >
            {weekLayouts.map((week, weekIdx) => (
              <div
                key={`week-${week.weekDates[0] ?? weekIdx}`}
                onMouseLeave={() => setHoveredIso(null)}
                className="relative flex flex-col border-b last:border-b-0 border-[var(--border-subtle)]/65 min-h-[104px]"
              >
                {/* Background 7-column day cells */}
                <div className="absolute inset-0 grid grid-cols-7">
                  {week.weekDates.map((iso) => {
                    const inMonth = isSameMonthIso(iso, anchorIso);
                    const isSelected = iso === selectedDateIso;
                    const blockingTitles = blockedTitlesByDate?.get(iso) ?? [];
                    const isBlocked = blockingTitles.length > 0;

                    return (
                      <div
                        key={`bg-${iso}`}
                        title={isBlocked ? blockingTitles.join(' · ') : undefined}
                        onMouseEnter={() => setHoveredIso(iso)}
                        onClick={() => onSelectDate(iso)}
                        onDoubleClick={() => onCreateOnDate(iso)}
                        className={`border-r last:border-r-0 border-[var(--border-subtle)]/65 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[var(--brand-tint)]/25'
                            : isBlocked
                            ? 'bg-[var(--semantic-danger-tint)]/55 hover:bg-[var(--semantic-danger-tint)]/75'
                            : inMonth
                            ? 'bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)]/40'
                            : 'bg-[var(--bg-surface-2)]/35 hover:bg-[var(--bg-surface-2)]/55'
                        }`}
                      />
                    );
                  })}
                </div>

                {/* Foreground day numbers + spanning event bars + overflow links */}
                <div className="relative z-10 flex flex-col flex-1 min-h-0 pointer-events-none pb-1">
                  {/* Day number header row */}
                  <div className="grid grid-cols-7 shrink-0">
                    {week.weekDates.map((iso) => {
                      const inMonth = isSameMonthIso(iso, anchorIso);
                      const isToday = iso === todayIso;
                      const isSelected = iso === selectedDateIso;
                      const isHovered = hoveredIso === iso;
                      const dayNum = Number(iso.slice(8, 10));

                      return (
                        <div
                          key={`hdr-${iso}`}
                          className="flex items-center justify-between px-1.5 pt-1 pb-0.5"
                        >
                          <motion.button
                            type="button"
                            whileTap={reducedMotion ? undefined : { scale: 0.88 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onCreateOnDate(iso);
                            }}
                            aria-label={`+ ${iso}`}
                            className={`pointer-events-auto w-5 h-5 rounded-md inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] transition-opacity ${
                              isHovered
                                ? 'opacity-100'
                                : 'opacity-0 focus-visible:opacity-100'
                            }`}
                          >
                            <Plus className="w-3 h-3" />
                          </motion.button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectDate(iso);
                            }}
                            className={`pointer-events-auto w-6 h-6 rounded-full inline-flex items-center justify-center text-[12px] font-mono-tabular transition-colors ${
                              isToday
                                ? 'bg-[var(--brand-action)] text-[var(--on-brand)] font-bold shadow-xs'
                                : isSelected
                                ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] font-bold'
                                : inMonth
                                ? 'text-[var(--text-ink)] font-semibold hover:bg-[var(--bg-surface-2)]'
                                : 'text-[var(--text-ink-3)]/65 font-medium hover:bg-[var(--bg-surface-2)]'
                            }`}
                          >
                            {dayNum}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Continuous spanning all-day bars + single-day timed items */}
                  <div
                    className="grid grid-cols-7 gap-y-[3px] flex-1 min-h-0 content-start"
                    style={{
                      gridTemplateRows: `repeat(${MAX_MONTH_WEEK_LANES}, 21px)`,
                    }}
                  >
                    <AnimatePresence initial={false}>
                      {week.visibleAllDaySpans.map((span) => {
                        const ev = span.event;
                        const selected = isMonthEventSelected(ev, selectedEventId);
                        const leftEdgeClass = span.continuesLeft
                          ? 'rounded-l-none ml-0 border-l-0'
                          : 'rounded-l-[5px] ml-1';
                        const rightEdgeClass = span.continuesRight
                          ? 'rounded-r-none mr-0 border-r-0'
                          : 'rounded-r-[5px] mr-1';

                        return (
                          <motion.button
                            key={span.id}
                            type="button"
                            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 2 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98 }}
                            whileTap={reducedMotion ? undefined : { scale: 0.99 }}
                            transition={
                              reducedMotion
                                ? { duration: 0.08 }
                                : { duration: 0.14, ease: CALM_EASE }
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectEvent(ev);
                            }}
                            title={ev.title}
                            style={{
                              gridColumn: `${span.startCol + 1} / span ${span.spanCols}`,
                              gridRow: span.lane + 1,
                              backgroundColor: `color-mix(in srgb, ${ev.accentColor} 14%, var(--bg-surface))`,
                              borderColor: `color-mix(in srgb, ${ev.accentColor} 30%, transparent)`,
                            }}
                            className={`pointer-events-auto h-[21px] text-left px-1.5 ${leftEdgeClass} ${rightEdgeClass} border flex items-center gap-1.5 min-w-0 transition-[filter,box-shadow] hover:brightness-97 ${
                              selected
                                ? 'ring-1 ring-[var(--brand-action)] brightness-97'
                                : ''
                            }`}
                          >
                            {!span.continuesLeft && (
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: ev.accentColor }}
                              />
                            )}
                            <span
                              className={`text-[11px] font-medium text-[var(--text-ink)] truncate leading-none ${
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

                      {week.visibleTimedItems.map(({ col, lane, event: ev }) => {
                        const selected = isMonthEventSelected(ev, selectedEventId);
                        return (
                          <motion.button
                            key={ev.id}
                            type="button"
                            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 2 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98 }}
                            whileTap={reducedMotion ? undefined : { scale: 0.99 }}
                            transition={
                              reducedMotion
                                ? { duration: 0.08 }
                                : { duration: 0.14, ease: CALM_EASE }
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectEvent(ev);
                            }}
                            title={`${ev.startTimeLabel} ${ev.title}`}
                            style={{
                              gridColumn: `${col + 1} / span 1`,
                              gridRow: lane + 1,
                            }}
                            className={`pointer-events-auto h-[21px] mx-1 text-left px-1.5 rounded-[5px] flex items-center gap-1.5 min-w-0 transition-colors hover:bg-[var(--bg-surface-2)] ${
                              selected
                                ? 'ring-1 ring-[var(--brand-action)] bg-[var(--brand-tint)]/45'
                                : ''
                            }`}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full shrink-0"
                              style={{ backgroundColor: ev.accentColor }}
                            />
                            <span className="text-[10.5px] font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                              {ev.startTimeLabel}
                            </span>
                            <span
                              className={`text-[11px] font-medium text-[var(--text-ink)] truncate leading-none ${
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
                  </div>

                  {/* Per-day overflow row (+N lainnya) */}
                  <div className="grid grid-cols-7 shrink-0 min-h-[16px] mt-0.5">
                    {week.weekDates.map((iso, col) => {
                      const overflowCount = week.overflowByCol[col];
                      if (overflowCount <= 0) {
                        return <div key={`ov-empty-${iso}`} />;
                      }
                      return (
                        <div key={`ov-${iso}`} className="px-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenDayView(iso);
                            }}
                            className="pointer-events-auto text-left text-[10.5px] font-semibold text-[var(--brand-text)] hover:underline leading-tight"
                          >
                            {moreCountLabel(overflowCount)}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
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
