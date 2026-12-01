export interface IsoDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month < 1 || month > 12 || !Number.isInteger(year) || !Number.isInteger(month)) {
    return 0;
  }
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

export function parseIsoParts(iso: string): IsoDateParts | null {
  const match = ISO_DATE_RE.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const maxDay = daysInMonth(year, month);
  if (maxDay === 0 || day < 1 || day > maxDay) return null;
  return { year, month, day };
}

export function isValidIso(iso: string): boolean {
  return parseIsoParts(iso) !== null;
}

export function formatIsoParts(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Convert proleptic Gregorian date to Julian Day Number (pure integer math). */
function toJdn(year: number, month: number, day: number): number {
  const a = Math.floor((14 - month) / 12);
  const y = year + 4800 - a;
  const m = month + 12 * a - 3;
  return (
    day +
    Math.floor((153 * m + 2) / 5) +
    365 * y +
    Math.floor(y / 4) -
    Math.floor(y / 100) +
    Math.floor(y / 400) -
    32045
  );
}

/** Convert Julian Day Number back to proleptic Gregorian date parts. */
function fromJdn(jdn: number): IsoDateParts {
  const a = jdn + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor((146097 * b) / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor((1461 * d) / 4);
  const m = Math.floor((5 * e + 2) / 153);
  const day = e - Math.floor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * Math.floor(m / 10);
  const year = 100 * b + d - 4800 + Math.floor(m / 10);
  return { year, month, day };
}

/** ISO weekday: 1 = Monday ... 7 = Sunday. Returns 0 for invalid ISO. */
export function isoWeekday(iso: string): number {
  const parts = parseIsoParts(iso);
  if (!parts) return 0;
  const jdn = toJdn(parts.year, parts.month, parts.day);
  // JDN 0 was a Monday, so (jdn % 7) + 1 yields 1=Mon..7=Sun.
  return (((jdn % 7) + 7) % 7) + 1;
}

export function addDaysIso(iso: string, deltaDays: number): string {
  const parts = parseIsoParts(iso);
  if (!parts || !Number.isInteger(deltaDays)) return '';
  const next = fromJdn(toJdn(parts.year, parts.month, parts.day) + deltaDays);
  return formatIsoParts(next.year, next.month, next.day);
}

export function addMonthsIso(iso: string, deltaMonths: number): string {
  const parts = parseIsoParts(iso);
  if (!parts || !Number.isInteger(deltaMonths)) return '';
  const totalMonths = parts.year * 12 + (parts.month - 1) + deltaMonths;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = ((totalMonths % 12) + 12) % 12 + 1;
  const clampedDay = Math.min(parts.day, daysInMonth(nextYear, nextMonth));
  return formatIsoParts(nextYear, nextMonth, clampedDay);
}

export function compareIso(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function isInRange(iso: string, min?: string, max?: string): boolean {
  if (!isValidIso(iso)) return false;
  if (min && isValidIso(min) && compareIso(iso, min) < 0) return false;
  if (max && isValidIso(max) && compareIso(iso, max) > 0) return false;
  return true;
}

/**
 * Returns a 6x7 grid of ISO date strings for the given year & month (1..12).
 * weekStart: 1 for Monday (default), 7 for Sunday.
 */
export function monthGrid(
  year: number,
  month: number,
  weekStart: 1 | 7 = 1
): string[][] {
  const firstIso = formatIsoParts(year, month, 1);
  const firstWd = isoWeekday(firstIso); // 1=Mon..7=Sun
  const leadingDays =
    weekStart === 1 ? firstWd - 1 : firstWd % 7;
  const startIso = addDaysIso(firstIso, -leadingDays);

  const grid: string[][] = [];
  for (let row = 0; row < 6; row += 1) {
    const week: string[] = [];
    for (let col = 0; col < 7; col += 1) {
      week.push(addDaysIso(startIso, row * 7 + col));
    }
    grid.push(week);
  }
  return grid;
}
