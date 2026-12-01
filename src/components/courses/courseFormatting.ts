import type { TranslateFn } from '../../i18n';
import type {
  AttendanceSummaryResult,
  CourseClassBreakdown,
  GradingSummaryResult,
  NextClassResult,
} from '../../shared/courseOverview';
import { parseIsoDate } from '../../shared/calendarLayout';

export function formatShortDateWithWeekday(
  isoDate: string,
  locale: 'id' | 'en'
): string {
  try {
    return new Intl.DateTimeFormat(locale === 'id' ? 'id-ID' : 'en-US', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(parseIsoDate(isoDate));
  } catch {
    return isoDate;
  }
}

export function formatShortDate(isoDate: string, locale: 'id' | 'en'): string {
  try {
    return new Intl.DateTimeFormat(locale === 'id' ? 'id-ID' : 'en-US', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(parseIsoDate(isoDate));
  } catch {
    return isoDate;
  }
}

export function formatNextClassLine(
  next: NextClassResult | null,
  locale: 'id' | 'en',
  t: TranslateFn
): { primary: string; secondary: string | null } {
  if (!next) {
    return { primary: t('coursesDir.nextClass.none'), secondary: null };
  }

  const datePart = next.isToday
    ? `${t('coursesDir.nextClass.today')}, ${formatShortDate(next.date, locale)}`
    : formatShortDateWithWeekday(next.date, locale);

  const details: string[] = [];
  if (next.startTime && next.endTime) {
    details.push(`${next.startTime}-${next.endTime}`);
  } else if (next.startTime) {
    details.push(next.startTime);
  }
  if (next.room) {
    details.push(next.room);
  }

  return {
    primary: datePart,
    secondary: details.length > 0 ? details.join(' · ') : null,
  };
}

export function formatClassBreakdownLine(
  breakdown: CourseClassBreakdown,
  t: TranslateFn
): string {
  if (!breakdown.hasClasses) {
    return t('coursesDir.studentTotal', { count: breakdown.totalStudents });
  }
  const summary = breakdown.classes
    .map((cls) => `${cls.name} ${cls.count}`)
    .join(' · ');
  const base = t('coursesDir.classPrefix', { summary });
  if (breakdown.unassignedCount > 0) {
    return `${base} · ${t('coursesDir.unassignedCount', { count: breakdown.unassignedCount })}`;
  }
  return base;
}

export function formatGradingSummaryText(
  grading: GradingSummaryResult,
  t: TranslateFn
): string {
  if (grading.waitingToGradeCount > 0 && grading.draftUnreleasedCount > 0) {
    return t('coursesDir.grading.toGradeAndDrafts', {
      toGrade: grading.waitingToGradeCount,
      drafts: grading.draftUnreleasedCount,
    });
  }
  if (grading.waitingToGradeCount > 0) {
    return t('coursesDir.grading.toGrade', { count: grading.waitingToGradeCount });
  }
  if (grading.draftUnreleasedCount > 0) {
    if (grading.releasedSubmissionCount === 0) {
      return t('coursesDir.grading.draftsNoneReleased', {
        count: grading.draftUnreleasedCount,
      });
    }
    return t('coursesDir.grading.draftsUnreleased', {
      count: grading.draftUnreleasedCount,
    });
  }
  if (grading.unpublishedColumnsWithScoresCount > 0) {
    return t('coursesDir.grading.unpublishedColumns', {
      count: grading.unpublishedColumnsWithScoresCount,
    });
  }
  return t('coursesDir.grading.nothingWaiting');
}

export function formatAttendanceSummaryText(
  att: AttendanceSummaryResult,
  t: TranslateFn
): string {
  if (att.hasClasses) {
    if (att.pastMeetingsCount > 0) {
      const summary = att.perClass
        .map((c) => `${c.sectionName} ${c.recordedPastCount}/${c.pastMeetingsCount}`)
        .join(' · ');
      return t('coursesDir.attendance.perClassSummary', { summary });
    }
    if (att.totalRecordedSessions > 0) {
      const summary = att.perClass
        .map((c) => `${c.sectionName} ${c.totalRecordedSessions}`)
        .join(' · ');
      return t('coursesDir.attendance.perClassSummary', { summary });
    }
    return t('coursesDir.attendance.noPastMeetings');
  }

  if (att.pastMeetingsCount > 0) {
    return t('coursesDir.attendance.recordedOf', {
      recorded: att.recordedPastCount,
      total: att.pastMeetingsCount,
    });
  }
  if (att.totalRecordedSessions > 0) {
    return t('coursesDir.attendance.recordedOnly', {
      count: att.totalRecordedSessions,
    });
  }
  return t('coursesDir.attendance.noPastMeetings');
}
