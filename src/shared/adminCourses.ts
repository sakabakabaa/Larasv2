import type { AdminCourseRowDTO } from '../data/api/types';

export type AdminCourseFlag = 'noStudents' | 'inactive' | 'openPastClose' | 'unassignedStudents';
export type AdminCourseFilter = 'active' | 'attention' | 'openEnrollment' | 'archived' | 'all';
export type AdminCourseSort = 'code' | 'students' | 'toGrade' | 'activity';

const DAY_MS = 24 * 60 * 60 * 1000;
export const INACTIVE_AFTER_DAYS = 30;

export function courseFlags(course: AdminCourseRowDTO, now: number = Date.now()): AdminCourseFlag[] {
  const flags: AdminCourseFlag[] = [];
  // An archived course is finished on purpose, so nothing about it needs attention.
  if (course.archivedAt) return flags;
  if (course.studentCount === 0) flags.push('noStudents');
  const lastMs = course.lastActivityAt ? Date.parse(course.lastActivityAt) : NaN;
  if (course.studentCount > 0 && (Number.isNaN(lastMs) || now - lastMs > INACTIVE_AFTER_DAYS * DAY_MS)) {
    flags.push('inactive');
  }
  const closesMs = course.enrollment.closesAt ? Date.parse(course.enrollment.closesAt) : NaN;
  if (course.enrollment.mode !== 'closed' && !Number.isNaN(closesMs) && closesMs < now) flags.push('openPastClose');
  if (course.sections.length > 0 && course.unassignedStudentCount > 0) flags.push('unassignedStudents');
  return flags;
}

/** Whole days since an ISO time, or null when there is none. Never negative. */
export function daysSince(iso: string | null, now: number = Date.now()): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.floor((now - ms) / DAY_MS));
}

export function filterAndSortCourses(
  rows: ReadonlyArray<AdminCourseRowDTO>,
  options: {
    query: string;
    filter: AdminCourseFilter;
    sort: AdminCourseSort;
    termId?: string;
    now?: number;
  }
): AdminCourseRowDTO[] {
  const now = options.now ?? Date.now();
  const q = options.query.trim().toLowerCase();
  const termFilter = options.termId && options.termId !== 'all' ? options.termId : null;
  const out = rows.filter((c) => {
    if (termFilter) {
      if (termFilter === 'unlinked') {
        if (c.termId) return false;
      } else if (c.termId !== termFilter) {
        return false;
      }
    }
    if (q) {
      const haystack = [c.code, c.title, c.lecturer.name, c.lecturer.email, c.semester, ...c.sections.map((s) => s.name)]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    if (options.filter === 'archived') return Boolean(c.archivedAt);
    if (options.filter === 'all') return true;
    if (c.archivedAt) return false;
    if (options.filter === 'attention') return courseFlags(c, now).length > 0;
    if (options.filter === 'openEnrollment') return c.enrollment.mode !== 'closed';
    return true;
  });
  const byCode = (a: AdminCourseRowDTO, b: AdminCourseRowDTO) => a.code.localeCompare(b.code, undefined, { numeric: true });
  const lastMs = (c: AdminCourseRowDTO) => (c.lastActivityAt ? Date.parse(c.lastActivityAt) : 0);
  return out.sort((a, b) => {
    switch (options.sort) {
      case 'students':
        return b.studentCount - a.studentCount || byCode(a, b);
      case 'toGrade':
        return b.toGradeCount - a.toGradeCount || byCode(a, b);
      case 'activity':
        return lastMs(b) - lastMs(a) || byCode(a, b);
      default:
        return byCode(a, b);
    }
  });
}
