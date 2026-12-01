import type { AcademicTerm, Course, CourseSection } from '../types/lms';
import { addDaysIso } from './calendarLayout';

export type CourseStatus = 'archived' | 'past' | 'current';

/** Grace period after term endDate or last dated weekly plan row before a course becomes 'past'. */
export const COURSE_PAST_GRACE_DAYS = 14;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE_RE.test(value.trim());
}

function getLatestPlanDate(sections: readonly CourseSection[] | undefined): string | null {
  if (!sections || sections.length === 0) return null;
  let latest: string | null = null;
  for (const row of sections) {
    if (!isIsoDate(row.date)) continue;
    const d = row.date.trim();
    if (!latest || d > latest) {
      latest = d;
    }
  }
  return latest;
}

export interface CourseStatusInput {
  course: Pick<Course, 'archivedAt' | 'sections'>;
  term?: Pick<AcademicTerm, 'endDate'> | null;
  /** ISO YYYY-MM-DD local date. Always injected so results are deterministic. */
  today: string;
}

/**
 * Derives course lifecycle status:
 * 1. Explicit lecturer archive (`archivedAt` set) -> 'archived'
 * 2. Linked term `endDate` (or latest dated weekly plan row when no term) + 14-day grace < `today` -> 'past'
 * 3. Otherwise -> 'current'
 */
export function getCourseStatus(input: CourseStatusInput): CourseStatus {
  const { course, term, today } = input;

  if (typeof course.archivedAt === 'string' && course.archivedAt.trim().length > 0) {
    return 'archived';
  }

  const endDate =
    term && isIsoDate(term.endDate)
      ? term.endDate.trim()
      : getLatestPlanDate(course.sections);

  if (!endDate) {
    return 'current';
  }

  const graceCutoff = addDaysIso(endDate, COURSE_PAST_GRACE_DAYS);
  return today > graceCutoff ? 'past' : 'current';
}
