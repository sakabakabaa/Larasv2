import { formatIsoParts, isValidIso, parseIsoParts } from './calendarMath.ts';

const MONTH_ALIASES: Record<string, number> = {
  jan: 1, january: 1, januari: 1,
  feb: 2, february: 2, februari: 2,
  mar: 3, march: 3, maret: 3,
  apr: 4, april: 4,
  may: 5, mei: 5,
  jun: 6, june: 6, juni: 6,
  jul: 7, july: 7, juli: 7,
  aug: 8, august: 8, agu: 8, agt: 8, agustus: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, okt: 10, oktober: 10,
  nov: 11, november: 11,
  dec: 12, december: 12, des: 12, desember: 12,
};

function isIndonesian(locale: string): boolean {
  return locale.toLowerCase().startsWith('id');
}

/**
 * Formats an ISO date string (YYYY-MM-DD) for display using UTC so time zones
 * never shift the day.
 * - id: "01 Des 2026"
 * - en: "Dec 1, 2026"
 */
export function formatDisplayDate(iso: string, locale: string): string {
  const parts = parseIsoParts(iso);
  if (!parts) return '';
  const utcDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  if (isIndonesian(locale)) {
    const monthName = new Intl.DateTimeFormat('id-ID', {
      month: 'short',
      timeZone: 'UTC',
    })
      .format(utcDate)
      .replace(/\.$/, '');
    const dayStr = String(parts.day).padStart(2, '0');
    return `${dayStr} ${monthName} ${parts.year}`;
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
}

/**
 * Parses a user-typed date into an ISO string (YYYY-MM-DD), or null if invalid.
 * Accepted formats:
 * - ISO: YYYY-MM-DD
 * - Numeric slash/dash:
 *   - Indonesian (id): day-first (d/m/yyyy, dd-mm-yyyy)
 *   - English (en): month-first (m/d/yyyy, mm-dd-yyyy)
 * - Named month: "01 Des 2026", "1 Dec 2026", "Dec 1, 2026"
 */
export function parseTypedDate(text: string, locale: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // 1. ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return isValidIso(trimmed) ? trimmed : null;
  }

  // 2. Numeric d/m/yyyy or m/d/yyyy (slash or dash)
  const numMatch = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(trimmed);
  if (numMatch) {
    const first = Number(numMatch[1]);
    const second = Number(numMatch[2]);
    const year = Number(numMatch[3]);
    const month = isIndonesian(locale) ? second : first;
    const day = isIndonesian(locale) ? first : second;
    const iso = formatIsoParts(year, month, day);
    return isValidIso(iso) ? iso : null;
  }

  // 3. Day Month Year (e.g. "01 Des 2026", "1 Dec 2026")
  const dmyMatch = /^(\d{1,2})\s+([A-Za-z]+)\.?\s*,?\s*(\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = MONTH_ALIASES[dmyMatch[2].toLowerCase()];
    const year = Number(dmyMatch[3]);
    if (!month) return null;
    const iso = formatIsoParts(year, month, day);
    return isValidIso(iso) ? iso : null;
  }

  // 4. Month Day, Year (e.g. "Dec 1, 2026")
  const mdyMatch = /^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(trimmed);
  if (mdyMatch) {
    const month = MONTH_ALIASES[mdyMatch[1].toLowerCase()];
    const day = Number(mdyMatch[2]);
    const year = Number(mdyMatch[3]);
    if (!month) return null;
    const iso = formatIsoParts(year, month, day);
    return isValidIso(iso) ? iso : null;
  }

  return null;
}

const TIME_24_RE = /^(\d{2}):(\d{2})$/;

export function isValidTime(hhmm: string): boolean {
  const match = TIME_24_RE.exec(hhmm);
  if (!match) return false;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

export function formatTime(hhmm: string, hour12: boolean): string {
  if (!isValidTime(hhmm)) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  if (!hour12) return `${hStr}:${mStr}`;
  const period = h >= 12 ? 'PM' : 'AM';
  const displayHour = h % 12 === 0 ? 12 : h % 12;
  return `${displayHour}:${mStr} ${period}`;
}

export function parseTypedTime(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const match = /^(\d{1,2})(?::(\d{1,2}))?\s*(am|pm)?$/i.exec(trimmed);
  if (!match) return null;

  let hour = Number(match[1]);
  const minute = match[2] !== undefined ? Number(match[2]) : 0;
  const meridiem = match[3]?.toLowerCase();

  if (minute < 0 || minute > 59) return null;

  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === 'am') {
      hour = hour === 12 ? 0 : hour;
    } else {
      hour = hour === 12 ? 12 : hour + 12;
    }
  } else if (hour < 0 || hour > 23) {
    return null;
  }

  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
