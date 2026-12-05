import type { Assignment, Course, Lesson, LiveClassSession } from '../../types/lms';
import type { ActiveRoute } from '../../shared/navigation';

export type StudioEntityCardKind = 'course' | 'assignment' | 'lesson' | 'live_session';

export interface StudioEntityCard {
  id: string;
  kind: StudioEntityCardKind;
  title: string;
  subtitle: string;
  badge?: string;
  route: ActiveRoute;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentionsPhrase(haystack: string, phrase: string): boolean {
  const clean = phrase.trim();
  if (clean.length < 3) return false;
  const re = new RegExp(`(^|[^a-z0-9])${escapeRegExp(clean)}([^a-z0-9]|$)`, 'i');
  return re.test(haystack);
}

/**
 * Finds real courses, assignments, lessons, and live sessions explicitly mentioned
 * in an AI response so the chat UI can attach compact clickable preview cards.
 */
export function extractReferencedEntityCards(params: {
  text: string;
  activeCourseId: string;
  courses: Course[];
  assignments: Assignment[];
  lessons: Lesson[];
  liveSessions: LiveClassSession[];
  excludeTitles?: string[];
  maxCards?: number;
}): StudioEntityCard[] {
  const {
    text,
    activeCourseId,
    courses,
    assignments,
    lessons,
    liveSessions,
    excludeTitles = [],
    maxCards = 4,
  } = params;

  if (!text || text.trim().length < 3) return [];

  // Strip fenced ```chart / ```svg / ``` blocks before matching mentions
  const prose = text.replace(/```[\s\S]*?```/g, ' ');
  const excludedSet = new Set(excludeTitles.map((t) => t.trim().toLowerCase()).filter(Boolean));
  const cards: StudioEntityCard[] = [];
  const seen = new Set<string>();

  const pushCard = (card: StudioEntityCard) => {
    if (cards.length >= maxCards) return;
    const key = `${card.kind}:${card.id}`;
    if (seen.has(key)) return;
    if (excludedSet.has(card.title.trim().toLowerCase())) return;
    seen.add(key);
    cards.push(card);
  };

  // 1. Mentioned courses (by code or full title)
  for (const course of courses) {
    if (cards.length >= maxCards) break;
    const matchedCode = course.code && mentionsPhrase(prose, course.code);
    const matchedTitle = course.title.length >= 4 && mentionsPhrase(prose, course.title);
    if (matchedCode || matchedTitle) {
      pushCard({
        id: course.id,
        kind: 'course',
        title: course.title,
        badge: course.code,
        subtitle: `${course.enrolledCount ?? 0} students · ${course.semester || 'Course'}`,
        route: { view: 'course', courseId: course.id, tab: 'materi' },
      });
    }
  }

  // 2. Mentioned assignments in the active course
  const courseAssignments = assignments.filter((a) => a.courseId === activeCourseId);
  for (const asg of courseAssignments) {
    if (cards.length >= maxCards) break;
    if (asg.title.length >= 4 && mentionsPhrase(prose, asg.title)) {
      pushCard({
        id: asg.id,
        kind: 'assignment',
        title: asg.title,
        badge: asg.category,
        subtitle: `${asg.points} pts · Due ${asg.dueDate}`,
        route: { view: 'assignment', courseId: asg.courseId, assignmentId: asg.id },
      });
    }
  }

  // 3. Mentioned lessons in the active course
  const courseLessons = lessons.filter((l) => l.courseId === activeCourseId);
  for (const lesson of courseLessons) {
    if (cards.length >= maxCards) break;
    if (lesson.title.length >= 4 && mentionsPhrase(prose, lesson.title)) {
      pushCard({
        id: lesson.id,
        kind: 'lesson',
        title: lesson.title,
        badge: `W${lesson.week}`,
        subtitle: `${lesson.topic || lesson.type} · ${lesson.duration}`,
        route: { view: 'lesson', courseId: lesson.courseId, lessonId: lesson.id },
      });
    }
  }

  // 4. Mentioned live sessions in the active course
  const courseLive = liveSessions.filter(
    (ls) => ls.courseId === activeCourseId && ls.status !== 'cancelled'
  );
  for (const session of courseLive) {
    if (cards.length >= maxCards) break;
    if (session.title.length >= 4 && mentionsPhrase(prose, session.title)) {
      pushCard({
        id: session.id,
        kind: 'live_session',
        title: session.title,
        badge: session.status,
        subtitle: `${session.scheduledDate} · ${session.startTime}`,
        route: { view: 'live_class', courseId: session.courseId, sessionId: session.id },
      });
    }
  }

  return cards;
}
