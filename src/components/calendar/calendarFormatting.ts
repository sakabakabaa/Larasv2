import type { CalendarEventKind } from '../../shared/calendarLayout';
import { parseIsoDate } from '../../shared/calendarLayout';
import type { TKey } from '../../i18n';

export function getLocaleTag(lang: string): string {
  if (lang === 'id') return 'id-ID';
  if (lang === 'de') return 'de-DE';
  return 'en-US';
}

export function formatMonthYear(iso: string, lang: string): string {
  const dt = parseIsoDate(iso);
  return new Intl.DateTimeFormat(getLocaleTag(lang), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatShortMonthDay(iso: string, lang: string): string {
  const dt = parseIsoDate(iso);
  return new Intl.DateTimeFormat(getLocaleTag(lang), {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatFullDateLabel(iso: string, lang: string): string {
  const dt = parseIsoDate(iso);
  return new Intl.DateTimeFormat(getLocaleTag(lang), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatWeekdayShort(iso: string, lang: string): string {
  const dt = parseIsoDate(iso);
  return new Intl.DateTimeFormat(getLocaleTag(lang), {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatWeekRangeTitle(weekDates: string[], lang: string): string {
  if (weekDates.length === 0) return '';
  const first = parseIsoDate(weekDates[0]);
  const last = parseIsoDate(weekDates[weekDates.length - 1]);
  const locale = getLocaleTag(lang);
  if (first.getUTCMonth() === last.getUTCMonth() && first.getUTCFullYear() === last.getUTCFullYear()) {
    const month = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' }).format(first);
    return `${first.getUTCDate()}–${last.getUTCDate()} ${month} ${first.getUTCFullYear()}`;
  }
  const startStr = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(first);
  const endStr = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(last);
  return `${startStr} – ${endStr}`;
}

/** Monday-first narrow weekday labels (M, T, W, T, F, S, S / S, S, R, K, J, S, M). */
export function getWeekdayHeaders(lang: string, style: 'narrow' | 'short' = 'short'): string[] {
  const locale = getLocaleTag(lang);
  const fmt = new Intl.DateTimeFormat(locale, { weekday: style, timeZone: 'UTC' });
  // 2026-11-23 is a Monday
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2026, 10, 23 + i))));
}

export const EVENT_KIND_META: Record<
  CalendarEventKind,
  { labelKey: TKey; color: string }
> = {
  class_meeting: { labelKey: 'calendar.kind.classMeeting', color: '#3730A3' },
  live_class: { labelKey: 'calendar.kind.live', color: '#DC2626' },
  assignment: { labelKey: 'calendar.kind.assignment', color: '#D97706' },
  exam: { labelKey: 'calendar.kind.exam', color: '#7C3AED' },
  personal: { labelKey: 'calendar.kind.personal', color: '#0D9488' },
  holiday: { labelKey: 'calendar.kind.holiday', color: 'var(--semantic-danger)' },
  academic: { labelKey: 'calendar.kind.academic', color: 'var(--semantic-info)' },
};

export const ALL_EVENT_KINDS: CalendarEventKind[] = [
  'class_meeting',
  'live_class',
  'assignment',
  'exam',
  'personal',
  'holiday',
  'academic',
];
