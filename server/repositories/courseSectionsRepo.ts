import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  assignments,
  attendanceSessions,
  courseSections,
  enrollments,
  liveSessions,
  users,
} from '../db/schema.ts';
import {
  SECTIONS_PER_COURSE_MAX,
  normalizeSectionName,
} from '../../src/shared/courseSections.ts';
import { formatCourseScheduleLabel } from '../../src/shared/calendarLayout.ts';
import type { ClassMeeting, HeldClassScore } from '../../src/types/lms.ts';
import { normalizeOptionalMeetingRow } from './coursesRepo.ts';
import { appendAudit } from './auditRepo.ts';
import { gradebookColumns, gradebookEntries } from '../db/schema.ts';
import { ensureClassGradebook, moveStudentsToTheirBook } from './classGradebooksRepo.ts';

/** Any drizzle executor that can select/insert/update (the db itself or a transaction). */
type Executor = Pick<ReturnType<typeof getDb>, 'select' | 'insert' | 'update' | 'delete' | 'execute'>;

export interface CourseSectionSummary {
  id: string;
  name: string;
  sortOrder: number;
  studentCount: number;
  scheduleNote: string | null;
  meeting: ClassMeeting | null;
}

export interface CourseSectionRecord {
  id: string;
  courseId: string;
  name: string;
  sortOrder: number;
  scheduleNote: string | null;
  meeting: ClassMeeting | null;
}

export type SectionWriteFailure =
  | { ok: false; code: 'invalid_name' }
  | { ok: false; code: 'duplicate' }
  | { ok: false; code: 'cap_reached' }
  | { ok: false; code: 'not_found' };

function mapSection(row: typeof courseSections.$inferSelect): CourseSectionRecord {
  return {
    id: row.id,
    courseId: row.courseId,
    name: row.name,
    sortOrder: row.sortOrder,
    scheduleNote: row.scheduleNote ?? null,
    meeting: normalizeOptionalMeetingRow(row.meeting),
  };
}

function isUniqueViolation(err: unknown): boolean {
  let cur: unknown = err;
  for (let depth = 0; cur && depth < 4; depth++) {
    const code = (cur as { code?: unknown }).code;
    if (code === '23505') return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}

export async function listSectionsWithCounts(
  courseId: string
): Promise<{ sections: CourseSectionSummary[]; unassignedCount: number }> {
  const db = getDb();
  const sectionRows = await db
    .select()
    .from(courseSections)
    .where(eq(courseSections.courseId, courseId))
    .orderBy(asc(courseSections.sortOrder), asc(courseSections.createdAt), asc(courseSections.id));

  const countRows = await db
    .select({
      sectionId: enrollments.sectionId,
      count: sql<number>`count(*)::int`,
    })
    .from(enrollments)
    .where(and(eq(enrollments.courseId, courseId), eq(enrollments.status, 'active')))
    .groupBy(enrollments.sectionId);

  const counts = new Map<string | null, number>();
  for (const r of countRows) counts.set(r.sectionId, r.count);

  return {
    sections: sectionRows.map((s) => ({
      id: s.id,
      name: s.name,
      sortOrder: s.sortOrder,
      studentCount: counts.get(s.id) ?? 0,
      scheduleNote: s.scheduleNote ?? null,
      meeting: normalizeOptionalMeetingRow(s.meeting),
    })),
    unassignedCount: counts.get(null) ?? 0,
  };
}

export async function findSectionById(sectionId: string): Promise<CourseSectionRecord | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(courseSections)
    .where(eq(courseSections.id, sectionId))
    .limit(1);
  return row ? mapSection(row) : null;
}

/** Finds a section of the course by name, case-insensitively. */
export async function findSectionByName(
  courseId: string,
  name: string,
  executor?: Executor
): Promise<CourseSectionRecord | null> {
  const db = executor ?? getDb();
  const [row] = await db
    .select()
    .from(courseSections)
    .where(
      and(
        eq(courseSections.courseId, courseId),
        sql`lower(${courseSections.name}) = ${name.trim().toLowerCase()}`
      )
    )
    .limit(1);
  return row ? mapSection(row) : null;
}

async function createSectionInTx(
  tx: Executor,
  courseId: string,
  name: string
): Promise<{ ok: true; section: CourseSectionRecord } | SectionWriteFailure> {
  // Serialize section writes per course so the cap and uniqueness checks cannot race.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'sections:' + courseId}))`);

  const existing = await tx
    .select({ id: courseSections.id, name: courseSections.name, sortOrder: courseSections.sortOrder })
    .from(courseSections)
    .where(eq(courseSections.courseId, courseId));

  if (existing.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, code: 'duplicate' };
  }
  if (existing.length >= SECTIONS_PER_COURSE_MAX) {
    return { ok: false, code: 'cap_reached' };
  }

  const now = new Date();
  const sortOrder = existing.reduce((max, s) => Math.max(max, s.sortOrder), -1) + 1;
  const id = `sec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const [row] = await tx
    .insert(courseSections)
    .values({ id, courseId, name, sortOrder, createdAt: now, updatedAt: now })
    .returning();
  return { ok: true, section: mapSection(row) };
}

export async function createSection(
  courseId: string,
  rawName: unknown
): Promise<{ ok: true; section: CourseSectionRecord } | SectionWriteFailure> {
  const name = normalizeSectionName(rawName);
  if (!name) return { ok: false, code: 'invalid_name' };
  const db = getDb();
  try {
    return await db.transaction(async (tx) => createSectionInTx(tx, courseId, name));
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, code: 'duplicate' };
    throw err;
  }
}

/**
 * Matches an existing section by name (case-insensitive) or creates it within the cap.
 * Used by roster activation rows.
 */
export async function findOrCreateSectionByName(
  courseId: string,
  rawName: unknown
): Promise<{ ok: true; section: CourseSectionRecord; created: boolean } | SectionWriteFailure> {
  const name = normalizeSectionName(rawName);
  if (!name) return { ok: false, code: 'invalid_name' };
  const existing = await findSectionByName(courseId, name);
  if (existing) return { ok: true, section: existing, created: false };
  const created = await createSection(courseId, name);
  if (created.ok) return { ok: true, section: created.section, created: true };
  if (created.code === 'duplicate') {
    // Lost a race with a concurrent create of the same name: reuse it.
    const raced = await findSectionByName(courseId, name);
    if (raced) return { ok: true, section: raced, created: false };
  }
  return created;
}

export async function renameSection(
  courseId: string,
  sectionId: string,
  rawName: unknown
): Promise<
  | { ok: true; section: CourseSectionRecord; previousName: string }
  | SectionWriteFailure
> {
  const name = normalizeSectionName(rawName);
  if (!name) return { ok: false, code: 'invalid_name' };
  const db = getDb();
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'sections:' + courseId}))`);
      const [current] = await tx
        .select()
        .from(courseSections)
        .where(and(eq(courseSections.id, sectionId), eq(courseSections.courseId, courseId)))
        .for('update');
      if (!current) return { ok: false as const, code: 'not_found' as const };

      const siblings = await tx
        .select({ id: courseSections.id, name: courseSections.name })
        .from(courseSections)
        .where(eq(courseSections.courseId, courseId));
      if (siblings.some((s) => s.id !== sectionId && s.name.toLowerCase() === name.toLowerCase())) {
        return { ok: false as const, code: 'duplicate' as const };
      }

      const [updated] = await tx
        .update(courseSections)
        .set({ name, updatedAt: new Date() })
        .where(eq(courseSections.id, sectionId))
        .returning();
      return { ok: true as const, section: mapSection(updated), previousName: current.name };
    });
  } catch (err) {
    if (isUniqueViolation(err)) return { ok: false, code: 'duplicate' };
    throw err;
  }
}

export type DeleteSectionResult =
  | { ok: true; section: CourseSectionRecord }
  | { ok: false; code: 'not_found' }
  | { ok: false; code: 'not_empty'; studentCount: number }
  | { ok: false; code: 'in_use' };

/**
 * Deletes a section only when no active student is in it and no attendance, live session or
 * task is scoped to it (deleting would silently widen those to the whole course).
 */
export async function deleteSectionIfEmpty(
  courseId: string,
  sectionId: string
): Promise<DeleteSectionResult> {
  const db = getDb();
  return await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'sections:' + courseId}))`);
    const [current] = await tx
      .select()
      .from(courseSections)
      .where(and(eq(courseSections.id, sectionId), eq(courseSections.courseId, courseId)))
      .for('update');
    if (!current) return { ok: false as const, code: 'not_found' as const };

    const [{ count: studentCount }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(enrollments)
      .where(and(eq(enrollments.sectionId, sectionId), eq(enrollments.status, 'active')));
    if (studentCount > 0) {
      return { ok: false as const, code: 'not_empty' as const, studentCount };
    }

    const [attUse] = await tx
      .select({ id: attendanceSessions.id })
      .from(attendanceSessions)
      .where(eq(attendanceSessions.sectionId, sectionId))
      .limit(1);
    const [liveUse] = await tx
      .select({ id: liveSessions.id })
      .from(liveSessions)
      .where(eq(liveSessions.sectionId, sectionId))
      .limit(1);
    const [taskUse] = await tx
      .select({ id: assignments.id })
      .from(assignments)
      .where(eq(assignments.sectionId, sectionId))
      .limit(1);
    if (attUse || liveUse || taskUse) return { ok: false as const, code: 'in_use' as const };

    // Scores of students who left stay in the class's book; never delete them along with the class.
    const [scoreUse] = await tx
      .select({ id: gradebookEntries.id })
      .from(gradebookEntries)
      .innerJoin(gradebookColumns, eq(gradebookColumns.id, gradebookEntries.columnId))
      .where(eq(gradebookColumns.sectionId, sectionId))
      .limit(1);
    if (scoreUse) return { ok: false as const, code: 'in_use' as const };
    await tx.delete(gradebookColumns).where(eq(gradebookColumns.sectionId, sectionId));

    // Dropped enrollments may still point at the section; the FK clears them (ON DELETE SET NULL).
    await tx.delete(courseSections).where(eq(courseSections.id, sectionId));
    return { ok: true as const, section: mapSection(current) };
  });
}

export type AssignStudentsResult =
  | { ok: true; updated: number; section: CourseSectionRecord | null; heldScores: HeldClassScore[] }
  | { ok: false; code: 'section_not_found' }
  | { ok: false; code: 'not_enrolled'; invalidStudentIds: string[] };

/**
 * Moves students to a section (or to Unassigned with sectionId null).
 * Every student must be actively enrolled in the course; otherwise nothing changes.
 */
export async function assignStudentsToSection(
  courseId: string,
  studentIds: string[],
  sectionId: string | null
): Promise<AssignStudentsResult> {
  const uniqueIds = Array.from(new Set(studentIds));
  const db = getDb();
  return await db.transaction(async (tx) => {
    let section: CourseSectionRecord | null = null;
    if (sectionId !== null) {
      const [row] = await tx
        .select()
        .from(courseSections)
        .where(and(eq(courseSections.id, sectionId), eq(courseSections.courseId, courseId)))
        .for('update');
      if (!row) return { ok: false as const, code: 'section_not_found' as const };
      section = mapSection(row);
    }

    const active = await tx
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(
        and(
          eq(enrollments.courseId, courseId),
          eq(enrollments.status, 'active'),
          inArray(enrollments.studentId, uniqueIds)
        )
      )
      .for('update');
    const activeIds = new Set(active.map((r) => r.studentId));
    const invalidStudentIds = uniqueIds.filter((id) => !activeIds.has(id));
    if (invalidStudentIds.length > 0) {
      return { ok: false as const, code: 'not_enrolled' as const, invalidStudentIds };
    }

    await tx
      .update(enrollments)
      .set({ sectionId, updatedAt: new Date() })
      .where(
        and(
          eq(enrollments.courseId, courseId),
          eq(enrollments.status, 'active'),
          inArray(enrollments.studentId, uniqueIds)
        )
      );
    if (sectionId) await ensureClassGradebook(tx, courseId, sectionId);
    const { held } = await moveStudentsToTheirBook(tx, courseId, uniqueIds);
    return { ok: true as const, updated: uniqueIds.length, section, heldScores: held };
  });
}

export type EnrollByNimResult =
  | {
      ok: true;
      status: 'enrolled' | 'reactivated' | 'already_enrolled';
      studentId: string;
      studentName: string;
      sectionId: string | null;
      heldScores?: HeldClassScore[];
    }
  | { ok: false; code: 'no_account' }
  | { ok: false; code: 'section_not_found' };

/**
 * Enrolls an EXISTING student account (looked up by NIM) in the course. Never creates accounts.
 * Re-adding a dropped student sets the enrollment back to active.
 */
export async function enrollStudentByNim(params: {
  courseId: string;
  nim: string;
  sectionId?: string | null;
}): Promise<EnrollByNimResult> {
  const db = getDb();
  const lowerNim = params.nim.trim().toLowerCase();
  return await db.transaction(async (tx) => {
    const [student] = await tx
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.role, 'mahasiswa'), sql`lower(${users.nim}) = ${lowerNim}`))
      .limit(1);
    if (!student) return { ok: false as const, code: 'no_account' as const };

    const wantsSection = typeof params.sectionId === 'string';
    if (wantsSection) {
      const [sec] = await tx
        .select({ id: courseSections.id })
        .from(courseSections)
        .where(
          and(eq(courseSections.id, params.sectionId!), eq(courseSections.courseId, params.courseId))
        )
        .limit(1);
      if (!sec) return { ok: false as const, code: 'section_not_found' as const };
    }

    const now = new Date();
    const [existing] = await tx
      .select()
      .from(enrollments)
      .where(and(eq(enrollments.courseId, params.courseId), eq(enrollments.studentId, student.id)))
      .for('update');

    if (!existing) {
      const sectionId = wantsSection ? params.sectionId! : null;
      await tx
        .insert(enrollments)
        .values({
          id: `enr-${params.courseId}-${student.id}`,
          courseId: params.courseId,
          studentId: student.id,
          status: 'active',
          sectionId,
          enrolledAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
      if (sectionId) await ensureClassGradebook(tx, params.courseId, sectionId);
      return {
        ok: true as const,
        status: 'enrolled' as const,
        studentId: student.id,
        studentName: student.name,
        sectionId,
      };
    }

    if (existing.status === 'active') {
      if (wantsSection && existing.sectionId !== params.sectionId) {
        await tx
          .update(enrollments)
          .set({ sectionId: params.sectionId!, updatedAt: now })
          .where(eq(enrollments.id, existing.id));
        await ensureClassGradebook(tx, params.courseId, params.sectionId!);
        const { held } = await moveStudentsToTheirBook(tx, params.courseId, [student.id]);
        return {
          ok: true as const,
          heldScores: held,
          status: 'already_enrolled' as const,
          studentId: student.id,
          studentName: student.name,
          sectionId: params.sectionId!,
        };
      }
      return {
        ok: true as const,
        status: 'already_enrolled' as const,
        studentId: student.id,
        studentName: student.name,
        sectionId: existing.sectionId,
      };
    }

    const sectionId = wantsSection ? params.sectionId! : null;
    await tx
      .update(enrollments)
      .set({ status: 'active', sectionId, enrolledAt: now, updatedAt: now })
      .where(eq(enrollments.id, existing.id));
    if (sectionId) await ensureClassGradebook(tx, params.courseId, sectionId);
    const { held } = await moveStudentsToTheirBook(tx, params.courseId, [student.id]);
    return {
      ok: true as const,
      heldScores: held,
      status: 'reactivated' as const,
      studentId: student.id,
      studentName: student.name,
      sectionId,
    };
  });
}

/** Marks an active enrollment as dropped (and clears its class). Returns false when not actively enrolled. */
export async function dropStudentFromCourse(
  courseId: string,
  studentId: string
): Promise<{ ok: true; studentName: string } | { ok: false }> {
  const db = getDb();
  return await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ id: enrollments.id, studentName: users.name })
      .from(enrollments)
      .innerJoin(users, eq(enrollments.studentId, users.id))
      .where(
        and(
          eq(enrollments.courseId, courseId),
          eq(enrollments.studentId, studentId),
          eq(enrollments.status, 'active')
        )
      )
      .for('update', { of: enrollments });
    if (!row) return { ok: false as const };
    await tx
      .update(enrollments)
      .set({ status: 'dropped', sectionId: null, updatedAt: new Date() })
      .where(eq(enrollments.id, row.id));
    return { ok: true as const, studentName: row.studentName };
  });
}

/**
 * Sets or clears (when meeting is null) the weekly schedule override for one class section.
 * Updates scheduleNote to the formatted label (or null when cleared) and writes an audit entry.
 */
export async function setSectionMeeting(
  courseId: string,
  sectionId: string,
  meeting: ClassMeeting | null,
  actor: { id: string; name: string; role: string }
): Promise<{ ok: true; section: CourseSectionRecord } | { ok: false; code: 'not_found' }> {
  const db = getDb();
  const scheduleNote = meeting ? formatCourseScheduleLabel(meeting) || null : null;
  const now = new Date();
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(courseSections)
      .where(and(eq(courseSections.id, sectionId), eq(courseSections.courseId, courseId)))
      .for('update');
    if (!existing) return { ok: false as const, code: 'not_found' as const };

    const [updated] = await tx
      .update(courseSections)
      .set({
        meeting,
        scheduleNote,
        updatedAt: now,
      })
      .where(eq(courseSections.id, sectionId))
      .returning();
    if (!updated) return { ok: false as const, code: 'not_found' as const };

    const roomPart = meeting?.room ? ` (${meeting.room})` : '';
    await appendAudit(
      {
        category: 'roster',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'Updated Class Weekly Schedule',
        target: updated.name,
        targetId: updated.id,
        courseId,
        details: meeting
          ? `Class "${updated.name}" weekly schedule set to ${scheduleNote}${roomPart}.`
          : `Class "${updated.name}" weekly schedule cleared (inherits course default).`,
      },
      tx
    );
    return { ok: true as const, section: mapSection(updated) };
  });
}

/**
 * Lecturer/admin only: studentId -> { sectionId, sectionName, meeting } for active enrollments of one course.
 * Students without a class are absent from the map (callers default to null).
 * NEVER expose this to student-facing responses.
 */
export async function listSectionAssignmentsForCourse(
  courseId: string
): Promise<Map<string, { sectionId: string; sectionName: string; meeting: ClassMeeting | null }>> {
  const db = getDb();
  const rows = await db
    .select({
      studentId: enrollments.studentId,
      sectionId: courseSections.id,
      sectionName: courseSections.name,
      meeting: courseSections.meeting,
    })
    .from(enrollments)
    .innerJoin(courseSections, eq(enrollments.sectionId, courseSections.id))
    .where(and(eq(enrollments.courseId, courseId), eq(enrollments.status, 'active')));
  const map = new Map<string, { sectionId: string; sectionName: string; meeting: ClassMeeting | null }>();
  for (const r of rows) {
    map.set(r.studentId, {
      sectionId: r.sectionId,
      sectionName: r.sectionName,
      meeting: normalizeOptionalMeetingRow(r.meeting),
    });
  }
  return map;
}

/** Lecturer/admin only: every course's studentId -> class map, keyed by courseId. */
export async function listSectionAssignmentsForCourses(
  courseIds: string[]
): Promise<
  Record<string, Record<string, { sectionId: string; sectionName: string; meeting: ClassMeeting | null }>>
> {
  if (courseIds.length === 0) return {};
  const db = getDb();
  const rows = await db
    .select({
      courseId: enrollments.courseId,
      studentId: enrollments.studentId,
      sectionId: courseSections.id,
      sectionName: courseSections.name,
      meeting: courseSections.meeting,
    })
    .from(enrollments)
    .innerJoin(courseSections, eq(enrollments.sectionId, courseSections.id))
    .where(and(inArray(enrollments.courseId, courseIds), eq(enrollments.status, 'active')));
  const out: Record<
    string,
    Record<string, { sectionId: string; sectionName: string; meeting: ClassMeeting | null }>
  > = {};
  for (const r of rows) {
    (out[r.courseId] ??= {})[r.studentId] = {
      sectionId: r.sectionId,
      sectionName: r.sectionName,
      meeting: normalizeOptionalMeetingRow(r.meeting),
    };
  }
  return out;
}

/** Returns the student's own class id in the course (internal use for scoping; never sent to students). */
export async function getActiveStudentSectionId(
  courseId: string,
  studentId: string
): Promise<string | null> {
  const db = getDb();
  const [row] = await db
    .select({ sectionId: enrollments.sectionId })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.courseId, courseId),
        eq(enrollments.studentId, studentId),
        eq(enrollments.status, 'active')
      )
    )
    .limit(1);
  return row?.sectionId ?? null;
}

/** Internal scoping helper: courseId -> the student's own sectionId (only courses where set). */
export async function listStudentSectionIdsByCourse(
  studentId: string
): Promise<Record<string, string>> {
  const db = getDb();
  const rows = await db
    .select({ courseId: enrollments.courseId, sectionId: enrollments.sectionId })
    .from(enrollments)
    .where(and(eq(enrollments.studentId, studentId), eq(enrollments.status, 'active')));
  const out: Record<string, string> = {};
  for (const r of rows) if (r.sectionId) out[r.courseId] = r.sectionId;
  return out;
}

/** Lecturer/admin only: sections per course (no counts), keyed by courseId. */
export async function listSectionsForCourses(
  courseIds: string[]
): Promise<
  Record<
    string,
    { id: string; name: string; sortOrder: number; scheduleNote: string | null; meeting: ClassMeeting | null }[]
  >
> {
  if (courseIds.length === 0) return {};
  const db = getDb();
  const rows = await db
    .select()
    .from(courseSections)
    .where(inArray(courseSections.courseId, courseIds))
    .orderBy(asc(courseSections.sortOrder), asc(courseSections.createdAt), asc(courseSections.id));
  const out: Record<
    string,
    { id: string; name: string; sortOrder: number; scheduleNote: string | null; meeting: ClassMeeting | null }[]
  > = {};
  for (const r of rows) {
    (out[r.courseId] ??= []).push({
      id: r.id,
      name: r.name,
      sortOrder: r.sortOrder,
      scheduleNote: r.scheduleNote ?? null,
      meeting: normalizeOptionalMeetingRow(r.meeting),
    });
  }
  return out;
}

/** Students (active enrollments) a section-scoped batch or bulk action covers. */
export interface SectionStudentScope {
  /** 'unassigned' or the section id. */
  sectionId: string;
  /** Section name, or null for 'unassigned'. */
  sectionName: string | null;
  studentIds: Set<string>;
}

/**
 * Resolves `sectionId` ('unassigned' or a section id of this course) to the ids of
 * students actively enrolled in that class. Throws a 400 error when the section does
 * not belong to the course.
 */
export async function resolveSectionStudentScope(
  courseId: string,
  sectionId: string
): Promise<SectionStudentScope> {
  const db = getDb();
  let sectionName: string | null = null;
  if (sectionId !== 'unassigned') {
    const section = await findSectionById(sectionId);
    if (!section || section.courseId !== courseId) {
      throw Object.assign(new Error('Class not found in this course.'), {
        status: 400,
        code: 'invalid_section',
      });
    }
    sectionName = section.name;
  }
  const rows = await db
    .select({ studentId: enrollments.studentId })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.courseId, courseId),
        eq(enrollments.status, 'active'),
        sectionId === 'unassigned'
          ? sql`${enrollments.sectionId} is null`
          : eq(enrollments.sectionId, sectionId)
      )
    );
  return { sectionId, sectionName, studentIds: new Set(rows.map((r) => r.studentId)) };
}
