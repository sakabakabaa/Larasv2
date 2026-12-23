import crypto from 'crypto';
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  academicTerms,
  attendanceRecords,
  attendanceSessions,
  courses,
  courseSections,
  enrollments,
  submissions,
} from '../db/schema.ts';
import { isValidIsoDate } from '../../src/shared/calendarLayout.ts';

function todayIsoUtc(): string {
  return new Date().toISOString().slice(0, 10);
}
import type {
  CourseCatalogItem,
  CourseEnrollmentSettings,
  SelfEnrollMode,
} from '../../src/types/lms';
import { normalizeOptionalMeetingRow } from './coursesRepo.ts';
import { ensureClassGradebook, moveStudentsToTheirBook } from './classGradebooksRepo.ts';

const VALID_MODES = new Set<SelfEnrollMode>(['closed', 'open', 'code_required']);

/** Constant-time comparison (hashes first so the lengths always match). */
function enrollCodesMatch(expected: string, provided: string): boolean {
  const a = crypto.createHash('sha256').update(expected).digest();
  const b = crypto.createHash('sha256').update(provided).digest();
  return crypto.timingSafeEqual(a, b);
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

export async function listCourseCatalogForStudent(
  studentId: string,
  termId?: string | null
): Promise<CourseCatalogItem[]> {
  const db = getDb();
  const whereClause = termId
    ? and(ne(courses.selfEnrollMode, 'closed'), isNull(courses.archivedAt), eq(courses.termId, termId))
    : and(ne(courses.selfEnrollMode, 'closed'), isNull(courses.archivedAt));

  const rawCourses = await db.select().from(courses).where(whereClause);
  if (rawCourses.length === 0) return [];

  const linkedTermIds = Array.from(
    new Set(rawCourses.map((c) => c.termId).filter((id): id is string => Boolean(id)))
  );
  const termRows =
    linkedTermIds.length > 0
      ? await db.select().from(academicTerms).where(inArray(academicTerms.id, linkedTermIds))
      : [];
  const termById = new Map(termRows.map((t) => [t.id, t]));
  const today = todayIsoUtc();

  // Hide courses whose linked academic term has already ended
  const openCourses = rawCourses.filter((c) => {
    if (!c.termId) return true;
    const term = termById.get(c.termId);
    if (!term || !isValidIsoDate(term.endDate)) return true;
    return term.endDate >= today;
  });
  if (openCourses.length === 0) return [];

  const courseIds = openCourses.map((c) => c.id);
  const [sectionRows, activeEnrollRows] = await Promise.all([
    db.select().from(courseSections).where(inArray(courseSections.courseId, courseIds)),
    db
      .select({
        courseId: enrollments.courseId,
        studentId: enrollments.studentId,
        sectionId: enrollments.sectionId,
      })
      .from(enrollments)
      .where(and(inArray(enrollments.courseId, courseIds), eq(enrollments.status, 'active'))),
  ]);

  const countBySection = new Map<string, number>();
  const myEnrollmentByCourse = new Map<string, string | null>();

  for (const row of activeEnrollRows) {
    if (row.sectionId) {
      countBySection.set(row.sectionId, (countBySection.get(row.sectionId) ?? 0) + 1);
    }
    if (row.studentId === studentId) {
      myEnrollmentByCourse.set(row.courseId, row.sectionId ?? null);
    }
  }

  return openCourses.map((c) => {
    const linkedTerm = c.termId ? termById.get(c.termId) ?? null : null;
    const cSections = sectionRows
      .filter((s) => s.courseId === c.id)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      .map((s) => {
        const enrolledCount = countBySection.get(s.id) ?? 0;
        const capacity = s.capacity ?? null;
        const meeting = normalizeOptionalMeetingRow(s.meeting);
        return {
          id: s.id,
          name: s.name,
          enrolledCount,
          capacity,
          scheduleNote: s.scheduleNote ?? null,
          ...(meeting ? { meeting } : {}),
          isFull: capacity !== null && enrolledCount >= capacity,
        };
      });

    return {
      id: c.id,
      code: c.code,
      title: c.title,
      instructor: c.instructor,
      semester: linkedTerm?.name?.trim() || c.semester,
      termId: c.termId ?? null,
      curriculumSemester: c.curriculumSemester ?? null,
      scheduleLabel: c.scheduleLabel,
      selfEnrollMode: VALID_MODES.has(c.selfEnrollMode as SelfEnrollMode)
        ? (c.selfEnrollMode as SelfEnrollMode)
        : 'closed',
      enrollClosesAt: c.enrollClosesAt ? c.enrollClosesAt.toISOString() : null,
      studentsChooseClass: Boolean(c.studentsChooseClass),
      alreadyEnrolled: myEnrollmentByCourse.has(c.id),
      enrolledSectionId: myEnrollmentByCourse.get(c.id) ?? null,
      sections: cSections,
    };
  });
}

export type SelfEnrollOutcome =
  | { ok: true; status: 'enrolled' | 'reactivated' | 'already_enrolled'; sectionId: string | null; sectionName: string | null }
  | { ok: false; status: number; code: string; error: string };

export async function selfEnrollStudentInCourse(params: {
  studentId: string;
  courseId: string;
  sectionId?: string | null;
  enrollCode?: string | null;
}): Promise<SelfEnrollOutcome> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [course] = await tx
      .select()
      .from(courses)
      .where(eq(courses.id, params.courseId))
      .limit(1);

    if (!course) {
      return { ok: false, status: 404, code: 'course_not_found', error: 'Course not found.' };
    }
    if (course.archivedAt) {
      return {
        ok: false,
        status: 403,
        code: 'course_archived',
        error: 'This course has been archived and is closed for self-enrollment.',
      };
    }
    if (course.termId) {
      const [linkedTerm] = await tx
        .select({ endDate: academicTerms.endDate })
        .from(academicTerms)
        .where(eq(academicTerms.id, course.termId))
        .limit(1);
      if (linkedTerm && isValidIsoDate(linkedTerm.endDate) && linkedTerm.endDate < todayIsoUtc()) {
        return {
          ok: false,
          status: 403,
          code: 'term_ended',
          error: 'The academic term for this course has ended and self-enrollment is closed.',
        };
      }
    }
    if (course.selfEnrollMode === 'closed') {
      return {
        ok: false,
        status: 403,
        code: 'enrollment_closed',
        error: 'Self-enrollment is closed for this course.',
      };
    }
    if (course.enrollClosesAt && course.enrollClosesAt.getTime() < Date.now()) {
      return {
        ok: false,
        status: 403,
        code: 'enrollment_deadline_passed',
        error: 'The self-enrollment deadline for this course has passed.',
      };
    }
    if (course.selfEnrollMode === 'code_required') {
      const expected = (course.enrollCode ?? '').trim().toUpperCase();
      const provided = (params.enrollCode ?? '').trim().toUpperCase();
      if (!expected || !enrollCodesMatch(expected, provided)) {
        return {
          ok: false,
          status: 403,
          code: 'invalid_enroll_code',
          error: 'Invalid course enrollment code.',
        };
      }
    }

    const cSections = await tx
      .select()
      .from(courseSections)
      .where(eq(courseSections.courseId, course.id));

    let chosenSection: (typeof cSections)[number] | null = null;
    const requestedSectionId =
      typeof params.sectionId === 'string' && params.sectionId.trim()
        ? params.sectionId.trim()
        : null;

    // Only honor a client-supplied class section when the lecturer enabled studentsChooseClass.
    // Even when enabled, picking a class is optional (null means unassigned for lecturer placement).
    if (Boolean(course.studentsChooseClass) && requestedSectionId) {
      chosenSection = cSections.find((s) => s.id === requestedSectionId) ?? null;
      if (!chosenSection) {
        return {
          ok: false,
          status: 400,
          code: 'invalid_section',
          error: 'Selected class section does not belong to this course.',
        };
      }
    }

    const [existing] = await tx
      .select()
      .from(enrollments)
      .where(and(eq(enrollments.courseId, course.id), eq(enrollments.studentId, params.studentId)))
      .limit(1);

    // A lecturer removed this student: only a lecturer can add them back.
    if (existing && existing.status === 'dropped') {
      return {
        ok: false,
        status: 403,
        code: 'enrollment_removed',
        error: 'You were removed from this course. Ask your lecturer to add you back.',
      };
    }

    // Already enrolled and not explicitly choosing a class: never touch the class the lecturer
    // (or an earlier choice) placed them in. Without this a plain re-join cleared their section.
    if (existing && existing.status === 'active' && (!course.studentsChooseClass || !requestedSectionId)) {
      const kept = cSections.find((s) => s.id === existing.sectionId) ?? null;
      return {
        ok: true,
        status: 'already_enrolled',
        sectionId: existing.sectionId ?? null,
        sectionName: kept?.name ?? null,
      };
    }

    // Prevent students from freely switching classes once attendance or submissions exist
    if (existing && existing.status === 'active') {
      if ((existing.sectionId ?? null) === (chosenSection?.id ?? null)) {
        return {
          ok: true,
          status: 'already_enrolled',
          sectionId: existing.sectionId ?? null,
          sectionName: chosenSection?.name ?? null,
        };
      }
      const [hasSub] = await tx
        .select({ id: submissions.id })
        .from(submissions)
        .where(and(eq(submissions.courseId, course.id), eq(submissions.studentId, params.studentId)))
        .limit(1);
      const [hasAtt] = await tx
        .select({ id: attendanceRecords.id })
        .from(attendanceRecords)
        .innerJoin(attendanceSessions, eq(attendanceSessions.id, attendanceRecords.sessionId))
        .where(
          and(
            eq(attendanceRecords.studentId, params.studentId),
            eq(attendanceSessions.courseId, course.id)
          )
        )
        .limit(1);
      if (hasSub || hasAtt) {
        return {
          ok: false,
          status: 409,
          code: 'section_switch_locked',
          error: 'Class section changes require your lecturer after coursework or attendance begins.',
        };
      }
    }

    // Check section capacity inside the transaction
    if (chosenSection && chosenSection.capacity !== null) {
      // Lock the class first: two students taking the last seat together would otherwise both count it as free.
      await tx.select({ id: courseSections.id }).from(courseSections).where(eq(courseSections.id, chosenSection.id)).for('update');
      const [{ count }] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(enrollments)
        .where(
          and(
            eq(enrollments.courseId, course.id),
            eq(enrollments.sectionId, chosenSection.id),
            eq(enrollments.status, 'active')
          )
        );
      if (count >= chosenSection.capacity) {
        return {
          ok: false,
          status: 409,
          code: 'section_full',
          error: `Class ${chosenSection.name} has reached its maximum capacity.`,
        };
      }
    }

    const now = new Date();
    if (existing) {
      await tx
        .update(enrollments)
        .set({
          status: 'active',
          sectionId: chosenSection?.id ?? null,
          updatedAt: now,
        })
        .where(eq(enrollments.id, existing.id));
      if (chosenSection) await ensureClassGradebook(tx, course.id, chosenSection.id);
      await moveStudentsToTheirBook(tx, course.id, [params.studentId]);
      return {
        ok: true,
        status: existing.status === 'dropped' ? 'reactivated' : 'enrolled',
        sectionId: chosenSection?.id ?? null,
        sectionName: chosenSection?.name ?? null,
      };
    }

    // A double click sends two joins at once; the second finds the row already there.
    const [inserted] = await tx
      .insert(enrollments)
      .values({
        id: newId('enr'),
        courseId: course.id,
        studentId: params.studentId,
        status: 'active',
        sectionId: chosenSection?.id ?? null,
        enrolledAt: now,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: enrollments.id });
    if (!inserted) {
      const [current] = await tx
        .select({ sectionId: enrollments.sectionId })
        .from(enrollments)
        .where(and(eq(enrollments.courseId, course.id), eq(enrollments.studentId, params.studentId)))
        .limit(1);
      const sectionId = current?.sectionId ?? null;
      return { ok: true, status: 'already_enrolled', sectionId, sectionName: cSections.find((s) => s.id === sectionId)?.name ?? null };
    }
    if (chosenSection) await ensureClassGradebook(tx, course.id, chosenSection.id);

    return {
      ok: true,
      status: 'enrolled',
      sectionId: chosenSection?.id ?? null,
      sectionName: chosenSection?.name ?? null,
    };
  });
}

/** Client error for invalid enrollment settings; the route maps it to 400. */
export class EnrollmentSettingsError extends Error {}

export async function getCourseEnrollmentSettings(
  courseId: string
): Promise<CourseEnrollmentSettings | null> {
  const db = getDb();
  const [course] = await db
    .select({
      id: courses.id,
      selfEnrollMode: courses.selfEnrollMode,
      enrollCode: courses.enrollCode,
      enrollClosesAt: courses.enrollClosesAt,
      studentsChooseClass: courses.studentsChooseClass,
    })
    .from(courses)
    .where(eq(courses.id, courseId))
    .limit(1);

  if (!course) return null;

  const sectionRows = await db
    .select({
      id: courseSections.id,
      name: courseSections.name,
      sortOrder: courseSections.sortOrder,
      capacity: courseSections.capacity,
      scheduleNote: courseSections.scheduleNote,
      meeting: courseSections.meeting,
    })
    .from(courseSections)
    .where(eq(courseSections.courseId, courseId));

  const sections = sectionRows
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((s) => {
      const meeting = normalizeOptionalMeetingRow(s.meeting);
      return {
        id: s.id,
        name: s.name,
        capacity: s.capacity ?? null,
        scheduleNote: s.scheduleNote ?? null,
        ...(meeting ? { meeting } : {}),
      };
    });

  return {
    selfEnrollMode: VALID_MODES.has(course.selfEnrollMode as SelfEnrollMode)
      ? (course.selfEnrollMode as SelfEnrollMode)
      : 'closed',
    enrollCode: course.enrollCode ?? null,
    enrollClosesAt: course.enrollClosesAt ? course.enrollClosesAt.toISOString() : null,
    studentsChooseClass: Boolean(course.studentsChooseClass),
    sections,
  };
}

export async function updateCourseEnrollmentSettings(
  courseId: string,
  patch: {
    selfEnrollMode?: SelfEnrollMode;
    enrollCode?: string | null;
    enrollClosesAt?: string | null;
    studentsChooseClass?: unknown;
    sectionCapacities?: Array<{ sectionId: string; capacity: number | null; scheduleNote?: string | null }>;
  }
) {
  const db = getDb();
  const now = new Date();
  const courseUpdate: Partial<typeof courses.$inferInsert> = { updatedAt: now };

  if (patch.selfEnrollMode && VALID_MODES.has(patch.selfEnrollMode)) {
    courseUpdate.selfEnrollMode = patch.selfEnrollMode;
  }
  if (patch.enrollCode !== undefined) {
    courseUpdate.enrollCode = patch.enrollCode ? patch.enrollCode.trim().toUpperCase().slice(0, 24) : null;
  }
  if (patch.enrollClosesAt !== undefined) {
    if (patch.enrollClosesAt === null || patch.enrollClosesAt === '') {
      courseUpdate.enrollClosesAt = null;
    } else {
      const closes = new Date(patch.enrollClosesAt);
      if (Number.isNaN(closes.getTime())) {
        throw new EnrollmentSettingsError('enrollClosesAt must be a valid date.');
      }
      courseUpdate.enrollClosesAt = closes;
    }
  }
  if (patch.studentsChooseClass !== undefined) {
    if (typeof patch.studentsChooseClass !== 'boolean') {
      throw new EnrollmentSettingsError('studentsChooseClass must be a boolean.');
    }
    courseUpdate.studentsChooseClass = patch.studentsChooseClass;
  }

  await db.update(courses).set(courseUpdate).where(eq(courses.id, courseId));

  if (Array.isArray(patch.sectionCapacities)) {
    for (const item of patch.sectionCapacities) {
      let cap: number | null = null;
      if (item.capacity !== null && item.capacity !== undefined) {
        const n = Math.round(Number(item.capacity));
        if (!Number.isFinite(n) || n < 1 || n > 5000) {
          throw new EnrollmentSettingsError('Section capacity must be a whole number between 1 and 5000.');
        }
        cap = n;
      }
      await db
        .update(courseSections)
        .set({
          capacity: cap,
          ...(item.scheduleNote !== undefined
            ? { scheduleNote: item.scheduleNote ? item.scheduleNote.trim().slice(0, 120) : null }
            : {}),
          updatedAt: now,
        })
        .where(and(eq(courseSections.id, item.sectionId), eq(courseSections.courseId, courseId)));
    }
  }
}
