import type {
  Announcement,
  Assignment,
  CourseSection,
  Lesson,
  LiveClassSession,
  Submission,
  UserRole,
} from '../types/lms';
import {
  computeLiveSessionWindow,
  parseScheduledStartJakarta,
  type LiveSessionWindowInfo,
} from './liveClassHelpers';

export interface WeeklyModuleGroup {
  week: number;
  title: string;
  topic: string;
  section?: CourseSection;
  lessons: Lesson[];
  completedCount: number;
  totalCount: number;
  allCompleted: boolean;
  hasCurrentLesson: boolean;
}

export type CoursePrimaryAction =
  | { kind: 'join_live'; sessionId: string; sessionTitle: string }
  | { kind: 'monitor_live'; sessionId: string; sessionTitle: string }
  | { kind: 'continue_lesson'; lessonId: string; week: number; lessonTitle: string }
  | { kind: 'practice' }
  | { kind: 'grade_queue'; count: number }
  | { kind: 'add_lesson' };

export interface LiveStripHighlight {
  session: LiveClassSession;
  window: LiveSessionWindowInfo;
  isLiveNow: boolean;
}

export interface DueStripHighlight {
  assignment: Assignment;
  dueAtMs: number | null;
  isOverdue: boolean;
  ungradedCount: number;
}

export interface CourseActionStripData {
  liveHighlight: LiveStripHighlight | null;
  dueHighlight: DueStripHighlight | null;
  latestAnnouncement: Announcement | null;
  totalAnnouncements: number;
  hasItems: boolean;
}

/**
 * Group a course's lessons and RPS sections into ordered week buckets.
 * Preserves weeks that exist only in RPS sections so lecturers can populate them directly.
 */
export function groupLessonsByWeek(
  lessons: Lesson[],
  sections: CourseSection[]
): WeeklyModuleGroup[] {
  const sortedLessons = [...lessons].sort((a, b) => a.week - b.week);
  const firstIncompleteId = sortedLessons.find((l) => !l.completed)?.id;

  const sectionByWeek = new Map<number, CourseSection>();
  for (const sec of sections) {
    if (!sectionByWeek.has(sec.week)) {
      sectionByWeek.set(sec.week, sec);
    }
  }

  const lessonsByWeek = new Map<number, Lesson[]>();
  for (const lesson of sortedLessons) {
    const bucket = lessonsByWeek.get(lesson.week);
    if (bucket) {
      bucket.push(lesson);
    } else {
      lessonsByWeek.set(lesson.week, [lesson]);
    }
  }

  const weekNumbers = Array.from(
    new Set<number>([...sectionByWeek.keys(), ...lessonsByWeek.keys()])
  ).sort((a, b) => a - b);

  return weekNumbers.map((week) => {
    const section = sectionByWeek.get(week);
    const weekLessons = lessonsByWeek.get(week) ?? [];
    const completedCount = weekLessons.filter((l) => l.completed).length;
    const totalCount = weekLessons.length;
    const fallbackTitle = weekLessons[0]?.topic || weekLessons[0]?.title || '';

    return {
      week,
      title: section?.title?.trim() || fallbackTitle,
      topic: section?.topic?.trim() || (section?.title ? '' : ''),
      section,
      lessons: weekLessons,
      completedCount,
      totalCount,
      allCompleted: totalCount > 0 && completedCount === totalCount,
      hasCurrentLesson: Boolean(
        firstIncompleteId && weekLessons.some((l) => l.id === firstIncompleteId)
      ),
    };
  });
}

export interface GroupedCourseLiveSessions {
  byWeek: Map<number, LiveClassSession[]>;
  unlinked: LiveClassSession[];
}

/**
 * Partition a course's live sessions into those matching an existing weekly module
 * (via `session.rpsWeek`) and those not tied to any plan week (`unlinked`).
 * Sessions within each bucket are ordered chronologically by scheduledDate and startTime.
 */
export function groupLiveSessionsByWeek(
  liveSessions: LiveClassSession[],
  weeklyGroups: ReadonlyArray<Pick<WeeklyModuleGroup, 'week'>>
): GroupedCourseLiveSessions {
  const knownWeeks = new Set(weeklyGroups.map((g) => g.week));
  const byWeek = new Map<number, LiveClassSession[]>();
  const unlinked: LiveClassSession[] = [];

  const sorted = [...liveSessions].sort((a, b) => {
    const aStart = parseScheduledStartJakarta(a.scheduledDate, a.startTime)?.getTime();
    const bStart = parseScheduledStartJakarta(b.scheduledDate, b.startTime)?.getTime();
    if (aStart !== undefined && bStart !== undefined && aStart !== bStart) {
      return aStart - bStart;
    }
    return a.scheduledDate.localeCompare(b.scheduledDate) || a.startTime.localeCompare(b.startTime);
  });

  for (const session of sorted) {
    if (typeof session.rpsWeek === 'number' && knownWeeks.has(session.rpsWeek)) {
      const bucket = byWeek.get(session.rpsWeek);
      if (bucket) {
        bucket.push(session);
      } else {
        byWeek.set(session.rpsWeek, [session]);
      }
    } else {
      unlinked.push(session);
    }
  }

  return { byWeek, unlinked };
}

/**
 * Pick which weeks should start expanded: the week containing an explicitly opened lesson,
 * otherwise the current in-progress week, otherwise the first week with content.
 */
export function getDefaultExpandedWeeks(
  groups: WeeklyModuleGroup[],
  openLessonId?: string
): number[] {
  if (groups.length === 0) return [];

  if (openLessonId) {
    const match = groups.find((g) => g.lessons.some((l) => l.id === openLessonId));
    if (match) return [match.week];
  }

  const current = groups.find((g) => g.hasCurrentLesson);
  if (current) return [current.week];

  const firstWithLessons = groups.find((g) => g.lessons.length > 0);
  return [firstWithLessons ? firstWithLessons.week : groups[0].week];
}

/**
 * Resolve the single highest-priority contextual CTA for the slim Kelas header.
 */
export function resolveCoursePrimaryAction(params: {
  role: UserRole;
  lessons: Lesson[];
  liveSessions: LiveClassSession[];
  needsGradingCount: number;
  now?: Date;
  locale?: 'id' | 'en';
}): CoursePrimaryAction {
  const { role, lessons, liveSessions, needsGradingCount, now = new Date(), locale = 'id' } = params;

  const activeLive = liveSessions.find(
    (s) => computeLiveSessionWindow(s, now, locale).classWindowOpen
  );

  if (role === 'dosen') {
    if (activeLive) {
      return {
        kind: 'monitor_live',
        sessionId: activeLive.id,
        sessionTitle: activeLive.title,
      };
    }
    if (needsGradingCount > 0) {
      return {
        kind: 'grade_queue',
        count: needsGradingCount,
      };
    }
    return { kind: 'add_lesson' };
  }

  if (activeLive) {
    return {
      kind: 'join_live',
      sessionId: activeLive.id,
      sessionTitle: activeLive.title,
    };
  }

  const nextLesson = [...lessons]
    .sort((a, b) => a.week - b.week)
    .find((l) => !l.completed);

  if (nextLesson) {
    return {
      kind: 'continue_lesson',
      lessonId: nextLesson.id,
      week: nextLesson.week,
      lessonTitle: nextLesson.title,
    };
  }

  return { kind: 'practice' };
}

function parseAssignmentDueMs(assignment: Pick<Assignment, 'dueDate' | 'dueTime'>): number | null {
  const withTime = parseScheduledStartJakarta(assignment.dueDate, assignment.dueTime || '23:59');
  if (withTime) return withTime.getTime();
  const endOfDay = parseScheduledStartJakarta(assignment.dueDate, '23:59');
  return endOfDay ? endOfDay.getTime() : null;
}

/**
 * Aggregate only immediately actionable items (active/upcoming live session, nearest due/ungraded
 * assignment, and latest announcement) for the auto-hiding strip above the weekly modules list.
 */
export function buildCourseActionStrip(params: {
  role: UserRole;
  liveSessions: LiveClassSession[];
  assignments: Assignment[];
  submissions: Submission[];
  currentStudentId?: string;
  announcements: Announcement[];
  now?: Date;
  locale?: 'id' | 'en';
}): CourseActionStripData {
  const {
    role,
    liveSessions,
    assignments,
    submissions,
    currentStudentId,
    announcements,
    now = new Date(),
    locale = 'id',
  } = params;

  const nowMs = now.getTime();

  // 1. Live session highlight: live now > soonest scheduled
  const evaluatedSessions = liveSessions.map((session) => ({
    session,
    window: computeLiveSessionWindow(session, now, locale),
  }));

  const activeLive = evaluatedSessions.find((entry) => entry.window.classWindowOpen);
  let liveHighlight: LiveStripHighlight | null = null;

  if (activeLive) {
    liveHighlight = {
      session: activeLive.session,
      window: activeLive.window,
      isLiveNow: true,
    };
  } else {
    const upcoming = evaluatedSessions
      .filter((entry) => !entry.window.isCancelled && !entry.window.isCompleted && entry.window.displayStatus === 'scheduled')
      .sort((a, b) => {
        const aTime = a.window.startsAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const bTime = b.window.startsAt?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return aTime - bTime;
      });
    if (upcoming.length > 0) {
      liveHighlight = {
        session: upcoming[0].session,
        window: upcoming[0].window,
        isLiveNow: false,
      };
    }
  }

  // 2. Due-soon / needs-grading assignment highlight
  const publishedAssignments = assignments.filter((a) => a.published);
  let dueHighlight: DueStripHighlight | null = null;

  if (role === 'dosen') {
    const ungradedCounts = new Map<string, number>();
    for (const sub of submissions) {
      if (sub.status === 'submitted') {
        ungradedCounts.set(sub.assignmentId, (ungradedCounts.get(sub.assignmentId) ?? 0) + 1);
      }
    }

    const withUngraded = publishedAssignments
      .map((assignment) => {
        const dueAtMs = parseAssignmentDueMs(assignment);
        return {
          assignment,
          dueAtMs,
          isOverdue: dueAtMs !== null && dueAtMs < nowMs,
          ungradedCount: ungradedCounts.get(assignment.id) ?? 0,
        };
      })
      .filter((item) => item.ungradedCount > 0)
      .sort((a, b) => b.ungradedCount - a.ungradedCount || (a.dueAtMs ?? Number.MAX_SAFE_INTEGER) - (b.dueAtMs ?? Number.MAX_SAFE_INTEGER));

    if (withUngraded.length > 0) {
      dueHighlight = withUngraded[0];
    } else {
      const upcomingAsg = publishedAssignments
        .map((assignment) => {
          const dueAtMs = parseAssignmentDueMs(assignment);
          return {
            assignment,
            dueAtMs,
            isOverdue: dueAtMs !== null && dueAtMs < nowMs,
            ungradedCount: 0,
          };
        })
        .filter((item) => item.dueAtMs !== null && item.dueAtMs >= nowMs)
        .sort((a, b) => (a.dueAtMs ?? Number.MAX_SAFE_INTEGER) - (b.dueAtMs ?? Number.MAX_SAFE_INTEGER));
      if (upcomingAsg.length > 0) {
        dueHighlight = upcomingAsg[0];
      }
    }
  } else {
    const submissionByAsg = new Map<string, Submission>();
    for (const sub of submissions) {
      if (!currentStudentId || sub.studentId === currentStudentId) {
        submissionByAsg.set(sub.assignmentId, sub);
      }
    }

    const pendingForStudent = publishedAssignments
      .filter((assignment) => {
        const sub = submissionByAsg.get(assignment.id);
        return !sub || (sub.status !== 'submitted' && sub.status !== 'graded');
      })
      .map((assignment) => {
        const dueAtMs = parseAssignmentDueMs(assignment);
        return {
          assignment,
          dueAtMs,
          isOverdue: dueAtMs !== null && dueAtMs < nowMs,
          ungradedCount: 0,
        };
      })
      .sort((a, b) => (a.dueAtMs ?? Number.MAX_SAFE_INTEGER) - (b.dueAtMs ?? Number.MAX_SAFE_INTEGER));

    if (pendingForStudent.length > 0) {
      dueHighlight = pendingForStudent[0];
    }
  }

  // 3. Latest announcement
  const latestAnnouncement = announcements.length > 0 ? announcements[0] : null;

  return {
    liveHighlight,
    dueHighlight,
    latestAnnouncement,
    totalAnnouncements: announcements.length,
    hasItems: Boolean(liveHighlight || dueHighlight || latestAnnouncement),
  };
}

/** Average score of graded work in a course, or null when nothing is graded yet. */
export function computeClassAverage(submissions: readonly Submission[], courseId: string): number | null {
  const graded = submissions.filter(
    (s) => s.courseId === courseId && s.status === 'graded' && s.score !== undefined
  );
  if (graded.length === 0) return null;
  const sum = graded.reduce((acc, s) => acc + (s.overrideScore ?? s.score ?? 0), 0);
  return Math.min(100, Math.round(sum / graded.length));
}

export type LecturerLiveAction = 'monitor' | 'results';

/** What a lecturer can do with a live class: follow it, or see its results once it is over. */
export function resolveLecturerLiveAction(session: LiveClassSession, now: Date): LecturerLiveAction {
  return computeLiveSessionWindow(session, now).isCompleted ? 'results' : 'monitor';
}
