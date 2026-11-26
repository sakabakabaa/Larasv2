import { getCourseTimeZone, zonedDateTimeToUtc } from '../src/shared/gradingRules.ts';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse a local scheduled date/time using an explicit IANA zone, defaulting to Jakarta. */
export function parseLiveStart(dateText: string, timeText: string, timeZone = getCourseTimeZone()): Date | null {
  const dateMatch = DATE_RE.exec(dateText);
  if (!dateMatch) return null;
  const [, yearText, monthText, dayText] = dateMatch;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);

  let hour: number, minute: number;
  const twelveHour = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(timeText.trim());
  const twentyFourHour = /^(\d{1,2}):(\d{2})$/.exec(timeText.trim());
  if (twelveHour) {
    hour = Number(twelveHour[1]); minute = Number(twelveHour[2]);
    if (hour < 1 || hour > 12 || minute > 59) return null;
    hour = hour % 12 + (/PM/i.test(twelveHour[3]) ? 12 : 0);
  } else if (twentyFourHour) {
    hour = Number(twentyFourHour[1]); minute = Number(twentyFourHour[2]);
    if (hour > 23 || minute > 59) return null;
  } else return null;

  return zonedDateTimeToUtc(year, month, day, hour, minute, timeZone);
}
