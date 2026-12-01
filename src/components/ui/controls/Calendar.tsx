import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useI18n } from '../../../i18n';
import {
  addDaysIso,
  addMonthsIso,
  formatIsoParts,
  isInRange,
  isValidIso,
  isoWeekday,
  monthGrid,
  parseIsoParts,
} from '../../../shared/controls/calendarMath';

export interface CalendarProps {
  value?: string;
  todayIso: string;
  min?: string;
  max?: string;
  onSelect: (iso: string) => void;
  onClear?: () => void;
  onClose?: () => void;
}

export const Calendar: React.FC<CalendarProps> = ({
  value = '',
  todayIso,
  min,
  max,
  onSelect,
  onClear,
  onClose,
}) => {
  const { locale, t } = useI18n();
  const initialFocus = isValidIso(value)
    ? value
    : isInRange(todayIso, min, max)
    ? todayIso
    : min && isValidIso(min)
    ? min
    : todayIso;

  const [focusedIso, setFocusedIso] = useState<string>(initialFocus);
  const focusedParts = parseIsoParts(focusedIso) ?? parseIsoParts(todayIso)!;
  const [viewYear, setViewYear] = useState<number>(focusedParts.year);
  const [viewMonth, setViewMonth] = useState<number>(focusedParts.month);
  const dayButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  useEffect(() => {
    const btn = dayButtonRefs.current.get(focusedIso);
    if (btn) btn.focus({ preventScroll: true });
  }, [focusedIso, viewYear, viewMonth]);

  const intlLocale = locale === 'id' ? 'id-ID' : 'en-US';

  const monthTitle = useMemo(() => {
    const d = new Date(Date.UTC(viewYear, viewMonth - 1, 1));
    return new Intl.DateTimeFormat(intlLocale, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(d);
  }, [viewYear, viewMonth, intlLocale]);

  const weekdayLabels = useMemo(() => {
    // 2026-01-05 is a Monday
    const fmt = new Intl.DateTimeFormat(intlLocale, {
      weekday: 'short',
      timeZone: 'UTC',
    });
    return Array.from({ length: 7 }, (_, i) =>
      fmt.format(new Date(Date.UTC(2026, 0, 5 + i))).replace(/\.$/, '')
    );
  }, [intlLocale]);

  const grid = useMemo(() => monthGrid(viewYear, viewMonth, 1), [viewYear, viewMonth]);

  const moveFocus = (nextIso: string) => {
    if (!isValidIso(nextIso)) return;
    const p = parseIsoParts(nextIso)!;
    setFocusedIso(nextIso);
    setViewYear(p.year);
    setViewMonth(p.month);
  };

  const shiftMonth = (delta: number) => {
    const base = formatIsoParts(viewYear, viewMonth, 1);
    const next = addMonthsIso(base, delta);
    const p = parseIsoParts(next);
    if (!p) return;
    setViewYear(p.year);
    setViewMonth(p.month);
    const nextFocus = addMonthsIso(focusedIso, delta);
    if (isValidIso(nextFocus)) setFocusedIso(nextFocus);
  };

  const handleGridKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault();
        moveFocus(addDaysIso(focusedIso, -1));
        return;
      case 'ArrowRight':
        event.preventDefault();
        moveFocus(addDaysIso(focusedIso, 1));
        return;
      case 'ArrowUp':
        event.preventDefault();
        moveFocus(addDaysIso(focusedIso, -7));
        return;
      case 'ArrowDown':
        event.preventDefault();
        moveFocus(addDaysIso(focusedIso, 7));
        return;
      case 'PageUp':
        event.preventDefault();
        moveFocus(addMonthsIso(focusedIso, event.shiftKey ? -12 : -1));
        return;
      case 'PageDown':
        event.preventDefault();
        moveFocus(addMonthsIso(focusedIso, event.shiftKey ? 12 : 1));
        return;
      case 'Home': {
        event.preventDefault();
        const wd = isoWeekday(focusedIso);
        moveFocus(addDaysIso(focusedIso, -(wd - 1)));
        return;
      }
      case 'End': {
        event.preventDefault();
        const wd = isoWeekday(focusedIso);
        moveFocus(addDaysIso(focusedIso, 7 - wd));
        return;
      }
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (isInRange(focusedIso, min, max)) {
          onSelect(focusedIso);
        }
        return;
      case 'Escape':
        event.preventDefault();
        onClose?.();
        return;
    }
  };

  const todaySelectable = isInRange(todayIso, min, max);

  return (
    <div className="ctl-cal" onKeyDown={handleGridKeyDown}>
      <div className="ctl-cal-header">
        <span className="ctl-cal-title">{monthTitle}</span>
        <div className="ctl-cal-nav">
          <button
            type="button"
            aria-label={t('controls.calendar.prevMonth')}
            onClick={() => shiftMonth(-1)}
            className="ctl-cal-nav-btn"
          >
            <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t('controls.calendar.jumpToday')}
            onClick={() => moveFocus(todayIso)}
            className="ctl-cal-nav-btn"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t('controls.calendar.nextMonth')}
            onClick={() => shiftMonth(1)}
            className="ctl-cal-nav-btn"
          >
            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div role="grid" aria-label={monthTitle} className="ctl-cal-grid">
        <div role="row" className="ctl-cal-row ctl-cal-weekdays">
          {weekdayLabels.map((lbl, idx) => (
            <div key={idx} role="columnheader" className="ctl-cal-weekday">
              {lbl}
            </div>
          ))}
        </div>

        {grid.map((week, rowIdx) => (
          <div key={rowIdx} role="row" className="ctl-cal-row">
            {week.map((iso) => {
              const p = parseIsoParts(iso)!;
              const isOutside = p.month !== viewMonth;
              const isSelected = iso === value;
              const isToday = iso === todayIso;
              const isFocused = iso === focusedIso;
              const disabled = !isInRange(iso, min, max);

              return (
                <div
                  key={iso}
                  role="gridcell"
                  aria-selected={isSelected}
                  aria-current={isToday ? 'date' : undefined}
                  aria-disabled={disabled || undefined}
                  className="ctl-cal-cell"
                >
                  <button
                    ref={(el) => {
                      if (el) dayButtonRefs.current.set(iso, el);
                      else dayButtonRefs.current.delete(iso);
                    }}
                    type="button"
                    tabIndex={isFocused ? 0 : -1}
                    disabled={disabled}
                    data-selected={isSelected ? 'true' : undefined}
                    data-today={isToday ? 'true' : undefined}
                    data-outside={isOutside ? 'true' : undefined}
                    onClick={() => {
                      if (!disabled) onSelect(iso);
                    }}
                    onFocus={() => setFocusedIso(iso)}
                    className="ctl-cal-day"
                  >
                    {p.day}
                  </button>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="ctl-cal-footer">
        <button
          type="button"
          onClick={() => onClear?.()}
          className="ctl-cal-action"
        >
          {t('controls.calendar.clear')}
        </button>
        <button
          type="button"
          disabled={!todaySelectable}
          onClick={() => {
            if (todaySelectable) onSelect(todayIso);
          }}
          className="ctl-cal-action ctl-cal-action-accent"
        >
          {t('controls.calendar.today')}
        </button>
      </div>
    </div>
  );
};
