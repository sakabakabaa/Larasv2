const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse a local scheduled date/time using an explicit IANA zone, defaulting to Jakarta. */
export function parseLiveStart(dateText: string, timeText: string, timeZone = process.env.LIVE_CLASS_TZ || 'Asia/Jakarta'): Date | null {
  const dateMatch = DATE_RE.exec(dateText);
  if (!dateMatch) return null;
  const [, yearText, monthText, dayText] = dateMatch;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;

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

  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute);
  let candidate = desiredUtc;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    for (let i = 0; i < 3; i++) {
      const parts = Object.fromEntries(formatter.formatToParts(new Date(candidate)).map((part) => [part.type, part.value]));
      const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
      const delta = desiredUtc - represented;
      candidate += delta;
      if (!delta) break;
    }
  } catch { return null; }
  return new Date(candidate);
}
