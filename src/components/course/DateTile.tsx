import React from 'react';
import { useI18n } from '../../i18n';
import { formatJakartaTime24 } from '../../shared/liveClassHelpers';
import { getDateTileParts, type WeekMeeting } from '../../shared/weekMeetings';

interface DateTileProps {
  dateIso: string;
  /** 'accent' is for the next class and late tasks only. */
  tone?: 'neutral' | 'accent';
}

/** Small calendar tile: weekday, day, month. */
export const DateTile: React.FC<DateTileProps> = ({ dateIso, tone = 'neutral' }) => {
  const { locale } = useI18n();
  const parts = getDateTileParts(dateIso, locale);
  if (!parts) return null;
  const accent = tone === 'accent';
  return (
    <time
      dateTime={dateIso}
      className={`w-12 shrink-0 rounded-lg py-1.5 text-center text-[11px] leading-tight font-semibold ${
        accent
          ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
          : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
      }`}
    >
      {parts.weekday}{' '}
      <span
        className={`block text-xl leading-6 font-bold tabular-nums ${
          accent ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink)]'
        }`}
      >
        {parts.day}{' '}
      </span>
      {parts.month}
    </time>
  );
};

interface MeetingTileProps {
  meeting: WeekMeeting;
  isNext: boolean;
  /** "Today", "Tomorrow" or nothing. */
  dayLabel: string | null;
}

/** One class meeting: calendar tile with the time as the largest text. */
export const MeetingTile: React.FC<MeetingTileProps> = ({ meeting, isNext, dayLabel }) => {
  const { t } = useI18n();
  const time = meeting.startTime
    ? [meeting.startTime, meeting.endTime].filter(Boolean).map((v) => formatJakartaTime24(v as string)).join('–')
    : null;
  const details = [
    meeting.sectionName ? t('sections.label', { name: meeting.sectionName }) : null,
    meeting.room,
  ].filter(Boolean);

  return (
    <li className="flex items-center gap-3 rounded-xl border border-[var(--border-subtle)] p-2 pr-3 min-w-0">
      <DateTile dateIso={meeting.dateIso} tone={isNext ? 'accent' : 'neutral'} />
      <div className="min-w-0 flex-1">
        {time ? (
          <p className="text-[17px] leading-6 font-bold tracking-tight tabular-nums text-[var(--text-ink)] whitespace-nowrap">
            {time}
          </p>
        ) : (
          <p className="text-[13px] text-[var(--text-ink-3)]">{t('weeklyOv.meeting.noTime')}</p>
        )}
        {details.length > 0 && (
          <p className="text-xs text-[var(--text-ink-3)] truncate">{details.join(' · ')}</p>
        )}
      </div>
      {dayLabel && (
        <span className="self-start rounded-md bg-[var(--brand-tint)] px-2 py-0.5 text-[11px] font-semibold text-[var(--brand-text)] whitespace-nowrap">
          {dayLabel}
        </span>
      )}
    </li>
  );
};
