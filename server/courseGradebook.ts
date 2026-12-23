/** One class's grade book, read from the database: shared by the Grades routes and the AI helper. */
import * as assignmentsRepo from './repositories/assignmentsRepo.ts';
import * as classGradebooksRepo from './repositories/classGradebooksRepo.ts';
import * as coursesRepo from './repositories/coursesRepo.ts';
import * as courseSectionsRepo from './repositories/courseSectionsRepo.ts';
import * as enrollmentsRepo from './repositories/enrollmentsRepo.ts';
import * as gradebookRepo from './repositories/gradebookRepo.ts';
import * as liveSessionsRepo from './repositories/liveSessionsRepo.ts';
import * as submissionsRepo from './repositories/submissionsRepo.ts';
import { buildCourseGradebook, courseForClass } from '../src/shared/gradebook.ts';

/**
 * Reads which class's grade book a request is about. null = students without a class. A course
 * whose classes have their own books must always say which one, so nothing lands in the wrong class.
 */
export async function resolveGradebookClass(
  courseId: string,
  raw: unknown
): Promise<{ ok: true; sectionId: string | null } | { ok: false; status: number; error: string }> {
  if (raw === undefined || raw === '') {
    await classGradebooksRepo.openClassGradebooks(courseId, null);
    const books = await classGradebooksRepo.listClassGradebooks([courseId]);
    return books.length > 0
      ? { ok: false, status: 400, error: 'Choose a class: each class has its own grade book.' }
      : { ok: true, sectionId: null };
  }
  if (raw === null || raw === 'unassigned') return { ok: true, sectionId: null };
  const section =
    typeof raw === 'string' && raw.length <= 128 ? await courseSectionsRepo.findSectionById(raw.trim()) : null;
  if (!section || section.courseId !== courseId) {
    return { ok: false, status: 400, error: 'Class not found in this course.' };
  }
  await classGradebooksRepo.openClassGradebooks(courseId, section.id);
  return { ok: true, sectionId: section.id };
}

/** One class's grade book as the lecturer sees it, calculated from the database. */
export async function buildAuthoritativeCourseGradebook(
  courseId: string,
  bookSectionId: string | null
) {
  const coursesList = await coursesRepo.listCoursesByIds([courseId]);
  if (!coursesList[0]) return null;
  const classGradebooks = await classGradebooksRepo.listClassGradebooks([courseId]);

  const [
    assignments,
    submissions,
    liveSessions,
    attendance,
    persistedColumns,
    enrolledUsers,
  ] = await Promise.all([
    assignmentsRepo.listAssignmentsForCourses([courseId], {
      includeLecturerInsights: true,
      publishedOnly: false,
    }),
    submissionsRepo.listSubmissionsForCourses([courseId]),
    liveSessionsRepo.listLiveSessionsForCourses([courseId]),
    enrollmentsRepo.listAttendanceForCourses([courseId]),
    gradebookRepo.listGradebookColumnsForCourses([courseId]),
    enrollmentsRepo.listStudentsForCourses([courseId]),
  ]);
  const gradebookSections = await courseSectionsRepo.listSectionAssignmentsForCourse(courseId);

  const persistedEntries = await gradebookRepo.listGradebookEntriesForCourses([courseId]);

  const students = enrolledUsers
    .filter((u) => u.role === 'mahasiswa')
    .map((u) => ({
      id: u.id,
      name: u.name,
      nim: u.nim ?? '',
      email: u.email,
      major: u.major ?? 'General Studies',
      year: u.year ?? 'Semester 1',
      initials: u.initials,
      avatarUrl: u.avatarUrl ?? null,
      language: u.language,
      mustChangePassword: u.mustChangePassword,
      activatedBy: u.activatedBy,
      activatedAt: u.activatedAt,
      practiceSessionsCount: u.practiceSessionsCount,
      feedbackUptakeRate: u.feedbackUptakeRate,
      sectionId: gradebookSections.get(u.id)?.sectionId ?? null,
      sectionName: gradebookSections.get(u.id)?.sectionName ?? null,
    }));

  const course = courseForClass(coursesList[0], classGradebooks, bookSectionId);
  const ledger = buildCourseGradebook({
    course,
    classGradebooks,
    bookSectionId,
    students,
    assignments,
    submissions,
    liveSessions,
    attendance,
    persistedColumns,
    persistedEntries,
    viewerRole: 'dosen',
  });

  return { course, ledger, persistedColumns, persistedEntries, students, assignments, submissions, liveSessions, attendance };
}
