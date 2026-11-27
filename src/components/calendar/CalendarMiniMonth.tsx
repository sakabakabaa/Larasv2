import React, { useEffect, useMemo, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  addMonthsIso,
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
  CalendarHeadingFlip,
  CalendarPeriodSlide,
} from '../motion';
import { formatMonthYear, getWeekdayHeaders } from './calendarFormatting';

interface CalendarMiniMonthProps {
  monthAnchorIso: string;
  selectedDateIso: string;
  todayIso: string;
  eventDotsByDate: Map<string, string[]>;
  lang: string;
  layoutPrefix?: string;
  onSelectDate: (iso: string) => void;
  onChangeMonth: (nextMonthIso: string) => void;
  prevLabel: string;
  nextLabel: string;
}

export const CalendarMiniMonth: React.FC<CalendarMiniMonthProps> = ({
  monthAnchorIso,
  selectedDateIso,
  todayIso,
  eventDotsByDate,
  lang,
  layoutPrefix = 'mini',
  onSelectDate,
  onChangeMonth,
  prevLabel,
  nextLabel,
}) => {
  const { reducedMotion } = useMotionPreference();
  const prevMonthKeyRef = useRef<string>(monthAnchorIso.slice(0, 7));
  const dirRef = useRef<CalendarNavDirection>(0);

  const monthKey = monthAnchorIso.slice(0, 7);
  if (monthKey !== prevMonthKeyRef.current) {
    dirRef.current = computeCalendarNavDirection(prevMonthKeyRef.current, monthKey);
  }
  useEffect(() => {
    prevMonthKeyRef.current = monthKey;
  }, [monthKey]);

  const days = useMemo(() => getMonthGridIso(monthAnchorIso), [monthAnchorIso]);
  const headers = useMemo(() => getWeekdayHeaders(lang, 'narrow'), [lang]);
  const title = useMemo(() => formatMonthYear(monthAnchorIso, lang), [monthAnchorIso, lang]);

  return (
    <div className="select-none">
      <div className="flex items-center justify-between mb-2.5 px-0.5">
        <div className="overflow-hidden min-w-0">
          <CalendarHeadingFlip
            headingKey={`${monthKey}-${lang}`}
            direction={dirRef.current}
            className="block truncate text-[13px] font-semibold tracking-tight text-[var(--text-ink)]"
          >
            {title}
          </CalendarHeadingFlip>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <motion.button
            type="button"
            whileTap={reducedMotion ? undefined : { scale: 0.9 }}
            onClick={() => onChangeMonth(addMonthsIso(monthAnchorIso, -1))}
            aria-label={prevLabel}
            className="w-6 h-6 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </motion.button>
          <motion.button
            type="button"
            whileTap={reducedMotion ? undefined : { scale: 0.9 }}
            onClick={() => onChangeMonth(addMonthsIso(monthAnchorIso, 1))}
            aria-label={nextLabel}
            className="w-6 h-6 rounded-lg inline-flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </motion.button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-y-0.5 text-center mb-1">
        {headers.map((h, idx) => (
          <div
            key={`${h}-${idx}`}
            className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)] py-0.5"
          >
            {h}
          </div>
        ))}
      </div>

      <div className="relative overflow-hidden">
        <CalendarPeriodSlide
          periodKey={monthKey}
          direction={dirRef.current}
          distance={16}
          mode="popLayout"
          className="grid grid-cols-7 gap-y-0.5 text-center"
        >
          {days.map((iso) => {
            const inMonth = isSameMonthIso(iso, monthAnchorIso);
            const isToday = iso === todayIso;
            const isSelected = iso === selectedDateIso;
            const dots = eventDotsByDate.get(iso) ?? [];
            const dayNum = Number(iso.slice(8, 10));

            return (
              <motion.button
                key={iso}
                type="button"
                whileTap={reducedMotion ? undefined : { scale: 0.9 }}
                onClick={() => onSelectDate(iso)}
                aria-current={isToday ? 'date' : undefined}
                aria-pressed={isSelected}
                className="group relative flex flex-col items-center justify-center py-0.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
              >
                <span className="relative w-7 h-7 rounded-full inline-flex items-center justify-center">
                  {isSelected && !isToday && (
                    <motion.span
                      layoutId={reducedMotion ? undefined : `${layoutPrefix}-selected-day`}
                      transition={CALENDAR_SPRING}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full bg-[var(--brand-tint)] ring-1 ring-[var(--brand-action)]/45"
                    />
                  )}
                  <span
                    className={`relative z-10 w-7 h-7 rounded-full inline-flex items-center justify-center text-[11.5px] font-mono-tabular transition-colors ${
                      isToday
                        ? 'bg-[var(--brand-action)] text-[var(--on-brand)] font-bold shadow-xs'
                        : isSelected
                        ? 'text-[var(--brand-text)] font-bold'
                        : inMonth
                        ? 'text-[var(--text-ink)] font-medium group-hover:bg-[var(--bg-surface-2)]'
                        : 'text-[var(--text-ink-3)]/55 group-hover:bg-[var(--bg-surface-2)]'
                    }`}
                  >
                    {dayNum}
                  </span>
                </span>
                <span className="flex items-center justify-center gap-0.5 h-1.5 mt-0.5">
                  <AnimatePresence initial={false}>
                    {dots.slice(0, 3).map((color, i) => (
                      <motion.span
                        key={`${iso}-${color}-${i}`}
                        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.4 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.4 }}
                        transition={reducedMotion ? { duration: 0.06 } : CALENDAR_SPRING}
                        className="w-1 h-1 rounded-full"
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </AnimatePresence>
                </span>
              </motion.button>
            );
          })}
        </CalendarPeriodSlide>
      </div>
    </div>
  );
};
