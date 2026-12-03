import type { LiveClassSession, LiveStudentAttempt, StudentProfile, StudentSectionAssignment, WorkspaceCourseSection } from '../types/lms';
import { filterAndSortParticipants, type AssignmentParticipantRow, type GradingQueueFilter, type GradingQueueSort } from './gradingRules';
import { liveAttemptNeedsGrading } from './liveClassHelpers';
import type { LiveAttemptTarget } from './navigation';
import { filterBySection, sortParticipants, type SectionSelection } from './penilaianSort';

export type StudioQueueKind = 'all' | 'submission' | 'live_attempt';
export type LiveGradingStatus = 'needs_grading' | 'draft' | 'published';

export interface LiveGradingItem {
  kind: 'live_attempt';
  id: string;
  session: LiveClassSession;
  attempt: LiveStudentAttempt;
  studentName: string;
  nim?: string;
  sectionId: string | null;
  sectionName?: string;
  courseLabel?: string;
  status: LiveGradingStatus;
}

export type StudioQueueItem = LiveGradingItem | {
  kind: 'submission';
  id: string;
  row: AssignmentParticipantRow;
};

export function liveGradingItemId({ sessionId, studentId }: LiveAttemptTarget): string {
  return `live:${JSON.stringify([sessionId, studentId])}`;
}

export function liveGradingStatus(attempt: LiveStudentAttempt, session: LiveClassSession): LiveGradingStatus {
  if (liveAttemptNeedsGrading(attempt)) return 'needs_grading';
  return session.resultsReleasedAt ? 'published' : 'draft';
}

export function buildLiveGradingItems({
  sessions, students, courses, courseId, studentSections, courseSections,
}: {
  sessions: readonly LiveClassSession[];
  students: readonly Pick<StudentProfile, 'id' | 'name' | 'nim'>[];
  courses: readonly { id: string; code: string; title: string }[];
  courseId?: string;
  studentSections: Record<string, Record<string, StudentSectionAssignment>>;
  courseSections: Record<string, WorkspaceCourseSection[]>;
}): LiveGradingItem[] {
  const studentById = new Map(students.map((student) => [student.id, student]));
  const courseById = new Map(courses.map((course) => [course.id, course]));
  return sessions.flatMap((session) => {
    if (courseId && session.courseId !== courseId) return [];
    const course = courseById.get(session.courseId);
    return Object.values(session.attempts).flatMap((attempt): LiveGradingItem[] => {
      if (!attempt.submittedAt) return [];
      const student = studentById.get(attempt.studentId);
      const section = studentSections[session.courseId]?.[attempt.studentId];
      const sectionId = session.sectionId ?? section?.sectionId ?? null;
      return [{
        kind: 'live_attempt',
        id: liveGradingItemId({ sessionId: session.id, studentId: attempt.studentId }),
        session,
        attempt,
        studentName: student?.name ?? attempt.studentId,
        nim: student?.nim,
        sectionId,
        sectionName: (section?.sectionId === sectionId ? section.sectionName : undefined)
          ?? courseSections[session.courseId]?.find((entry) => entry.id === sectionId)?.name,
        courseLabel: course ? [course.code, course.title].filter(Boolean).join(' · ') : undefined,
        status: liveGradingStatus(attempt, session),
      }];
    });
  });
}

export function buildStudioQueue(
  assignmentRows: AssignmentParticipantRow[],
  liveItems: readonly LiveGradingItem[],
  options: {
    kind: StudioQueueKind;
    filter: GradingQueueFilter;
    search: string;
    sort: GradingQueueSort;
    section: SectionSelection;
    importedIds?: ReadonlySet<string> | null;
  },
): StudioQueueItem[] {
  const sort = options.sort === 'name' ? 'name-asc' : options.sort === 'grade' ? 'score-desc' : options.sort;
  const submissions = options.kind === 'live_attempt' ? [] : filterAndSortParticipants(assignmentRows, options)
    .filter(({ submission }) => !options.importedIds || (submission && options.importedIds.has(submission.id)))
    .map((row) => ({
      item: { kind: 'submission', id: `submission:${row.student.id}`, row } as const,
      name: row.student.name,
      nim: row.student.nim,
      score: row.effectiveScore,
      submittedAt: row.submittedTimestamp || null,
    }));
  const query = options.search.trim().toLowerCase();
  const live = options.kind === 'submission' || options.importedIds ? [] : filterBySection(liveItems, options.section)
    .filter((item) => {
      if (query && ![item.studentName, item.nim, item.session.title, item.session.scheduledDate, item.courseLabel, item.sectionName]
        .some((value) => value?.toLowerCase().includes(query))) return false;
      switch (options.filter) {
        case 'all': return true;
        case 'needs_grading': return item.status === 'needs_grading';
        case 'graded': return item.status !== 'needs_grading';
        case 'published': return item.status === 'published';
        case 'draft': return item.status === 'draft';
        case 'ready_to_approve': return item.status === 'draft' && item.session.status === 'completed';
        default: return false;
      }
    })
    .map((item) => ({ item, name: item.studentName, nim: item.nim, score: item.attempt.score ?? null, submittedAt: item.attempt.submittedAt ?? null }));
  return sortParticipants<{ item: StudioQueueItem; name: string; nim?: string; score: number | null; submittedAt: string | number | null }>(
    [...submissions, ...live], sort,
  ).map(({ item }) => item);
}
