import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  attendanceRecords,
  attendanceSessions,
  courses,
  enrollments,
  sessions,
  users,
} from '../db/schema.ts';
import type { AttendanceCellChange, AttendanceSession, AttendanceStatus } from '../../src/types/lms.ts';
import { hashPassword } from '../security.ts';
import {
  ROSTER_MAX_BATCH_SIZE,
  RosterActivationState,
  RosterLanguage,
  RosterRowInput,
  RosterRowResult,
  classifyActivationState,
  decodeContinuationCursor,
  encodeContinuationCursor,
  generateOneTimePassword,
  validateRosterRow,
} from '../rosterLogic.ts';
import { appendAudit } from './auditRepo.ts';
import { findOrCreateSectionByName } from './courseSectionsRepo.ts';
import { mapUserRow, sanitizeUser, ServerUser } from './usersRepo.ts';

export async function listEnrolledCourseIds(studentId: string): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({ courseId: enrollments.courseId })
    .from(enrollments)
    .where(and(eq(enrollments.studentId, studentId), eq(enrollments.status, 'active')));
  return rows.map((r) => r.courseId);
}

export async function isStudentEnrolledInCourse(
  studentId: string,
  courseId: string
): Promise<boolean> {
  const db = getDb();
  const [row] = await db
    .select({ id: enrollments.id })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.courseId, courseId),
        eq(enrollments.studentId, studentId),
        eq(enrollments.status, 'active')
      )
    )
    .limit(1);
  return Boolean(row);
}

/**
 * Verifies whether a student is actively enrolled in at least one course owned by the lecturer.
 */
export async function isStudentEnrolledWithLecturer(
  studentId: string,
  lecturerId: string
): Promise<boolean> {
  const db = getDb();
  const [row] = await db
    .select({ id: enrollments.id })
    .from(enrollments)
    .innerJoin(courses, eq(enrollments.courseId, courses.id))
    .where(
      and(
        eq(enrollments.studentId, studentId),
        eq(enrollments.status, 'active'),
        eq(courses.lecturerId, lecturerId)
      )
    )
    .limit(1);
  return Boolean(row);
}

export async function countActiveEnrollmentsByCourse(
  courseIds: string[]
): Promise<Record<string, number>> {
  if (courseIds.length === 0) return {};
  const db = getDb();
  const rows = await db
    .select({
      courseId: enrollments.courseId,
      count: sql<number>`count(*)::int`,
    })
    .from(enrollments)
    .where(and(inArray(enrollments.courseId, courseIds), eq(enrollments.status, 'active')))
    .groupBy(enrollments.courseId);

  const map: Record<string, number> = {};
  for (const r of rows) map[r.courseId] = r.count;
  return map;
}

export async function listStudentsForCourses(courseIds: string[]): Promise<ServerUser[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const rows = await db
    .selectDistinct({ user: users })
    .from(enrollments)
    .innerJoin(users, eq(enrollments.studentId, users.id))
    .where(and(inArray(enrollments.courseId, courseIds), eq(enrollments.status, 'active')));
  return rows.map((r) => mapUserRow(r.user));
}

/**
 * Transactionally activates a student account by unique NIM using a per-NIM advisory lock + SELECT ... FOR UPDATE
 * so two lecturers activating the same NIM simultaneously can NEVER create duplicates.
 *
 * Password rules:
 * - Newly created students receive a cryptographically random one-time password (hashed with scrypt; NEVER stored in plaintext).
 * - Existing students keep their current passwordHash & mustChangePassword completely untouched (re-running never changes password).
 * - Every newly created account writes a per-student activation audit record (actor, student, time — NEVER the password).
 */
export async function activateStudentByNimAtomic(params: {
  nim: string;
  name: string;
  email?: string;
  major?: string;
  language?: RosterLanguage;
  lecturer?: ServerUser;
  actor?: ServerUser;
  courseId?: string;
  courseIds?: string[];
  /** Class to put the student in for `courseId` (caller already validated it belongs to that course). */
  sectionId?: string | null;
}): Promise<{
  user: ServerUser;
  created: boolean;
  status: 'created' | 'already_active';
  oneTimePassword?: string;
}> {
  const actor = params.actor ?? params.lecturer;
  if (!actor) {
    throw new Error('Activation actor is required.');
  }
  const db = getDb();
  const cleanNim = params.nim.trim();
  const lowerNim = cleanNim.toLowerCase();
  const cleanName = params.name.trim();
  const cleanEmail = (params.email?.trim() || `${lowerNim}@laraslernen.com`).toLowerCase();
  const lang: RosterLanguage =
    params.language === 'en' || params.language === 'de' ? params.language : 'id';

  const parts = cleanName.split(/\s+/);
  const initials = (
    (parts[0]?.[0] ?? 'S') + (parts[1]?.[0] ?? parts[0]?.[1] ?? '')
  ).toUpperCase();

  return await db.transaction(async (tx) => {
    // Serialize concurrent activations for the exact same NIM across parallel connections/lecturers
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'nim:' + lowerNim}))`);

    const [existing] = await tx
      .select()
      .from(users)
      .where(sql`lower(${users.nim}) = ${lowerNim}`)
      .for('update');

    const now = new Date();
    let targetRow: typeof users.$inferSelect;
    let created = false;
    let oneTimePassword: string | undefined;

    if (existing) {
      // NEVER touch existing passwordHash or mustChangePassword on re-run
      targetRow = existing;
    } else {
      // Guard email collision if email already belongs to another user
      const [emailConflict] = await tx
        .select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.email}) = ${cleanEmail}`)
        .limit(1);

      const finalEmail = emailConflict
        ? `${lowerNim}.${Date.now().toString(36).slice(-4)}@laraslernen.com`
        : cleanEmail;

      const generatedOtp = generateOneTimePassword(12);
      const hashedOtp = hashPassword(generatedOtp);
      const newId = `stu-${lowerNim}`;

      const [inserted] = await tx
        .insert(users)
        .values({
          id: newId,
          role: 'mahasiswa',
          name: cleanName,
          email: finalEmail,
          nim: cleanNim,
          major: params.major?.trim() || 'General Studies',
          year: 'Semester 1',
          initials,
          language: lang,
          passwordHash: hashedOtp,
          passwordHashAlgo: 'scrypt',
          mustChangePassword: true,
          emailVerified: false,
          recoveryEmailVerified: false,
          recoveryPromptDismissed: false,
          welcomeTourSeen: false,
          activatedBy: actor.name,
          activatedAt: now,
          practiceSessionsCount: 0,
          feedbackUptakeRate: 100,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning();

      if (inserted) {
        targetRow = inserted;
        created = true;
        oneTimePassword = generatedOtp;

        // Per-student activation audit row (actor, student, time — NEVER includes oneTimePassword)
        await appendAudit(
          {
            category: 'roster',
            actorId: actor.id,
            actorName: actor.name,
            actorRole: actor.role === 'admin' ? 'admin' : 'dosen',
            action: 'Activated Student Account',
            target: `${inserted.name} (${inserted.nim})`,
            targetId: inserted.id,
            details: params.courseId
              ? `Activated student by NIM and enrolled in course ${params.courseId}.`
              : params.courseIds && params.courseIds.length > 0
              ? `Activated student by NIM and enrolled in ${params.courseIds.length} course(s).`
              : 'Activated student by NIM.',
          },
          tx
        );
      } else {
        const [raced] = await tx
          .select()
          .from(users)
          .where(sql`lower(${users.nim}) = ${lowerNim}`)
          .limit(1);
        if (!raced) throw new Error('Concurrent NIM activation failed.');
        targetRow = raced;
      }
    }

    // Enroll student in explicit courseId(s), or all courses owned by lecturer (only for dosen actors)
    const targetCourseIds =
      params.courseIds && params.courseIds.length > 0
        ? params.courseIds
        : params.courseId
        ? [params.courseId]
        : actor.role === 'dosen'
        ? (
            await tx
              .select({ id: courses.id })
              .from(courses)
              .where(eq(courses.lecturerId, actor.id))
          ).map((c) => c.id)
        : [];

    if (targetCourseIds.length > 0) {
      await tx
        .insert(enrollments)
        .values(
          targetCourseIds.map((cid) => ({
            id: `enr-${cid}-${targetRow.id}`,
            courseId: cid,
            studentId: targetRow.id,
            status: 'active' as const,
            enrolledAt: now,
            createdAt: now,
            updatedAt: now,
          }))
        )
        .onConflictDoNothing();

      if (params.sectionId && params.courseId && targetCourseIds.includes(params.courseId)) {
        await tx
          .update(enrollments)
          .set({ sectionId: params.sectionId, updatedAt: now })
          .where(
            and(
              eq(enrollments.courseId, params.courseId),
              eq(enrollments.studentId, targetRow.id),
              eq(enrollments.status, 'active')
            )
          );
      }
    }

    return {
      user: mapUserRow(targetRow),
      created,
      status: created ? 'created' : 'already_active',
      oneTimePassword,
    };
  });
}

export interface RosterBatchResult {
  results: RosterRowResult[];
  summary: {
    total: number;
    created: number;
    alreadyActive: number;
    invalid: number;
    failed: number;
  };
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  activated: ReturnType<typeof sanitizeUser>[];
  failed: {
    rowIndex: number;
    nim: string;
    name: string;
    email?: string;
    language: RosterLanguage;
    status: 'invalid' | 'failed';
    reason: string;
  }[];
}

/**
 * Processes a roster activation batch of at most 200 rows.
 * Returns per-row statuses (`created`, `already_active`, `invalid`, `failed`) plus continuation cursor.
 * `injectRowFailure` is for deterministic unit tests only (never exposed over HTTP).
 */
export async function processRosterActivationBatch(params: {
  rows: RosterRowInput[];
  lecturer?: ServerUser;
  actor?: ServerUser;
  courseId?: string;
  courseIds?: string[];
  cursor?: string | null;
  totalRows?: number;
  injectRowFailure?: (rowIndex: number, nim: string) => Error | null;
}): Promise<RosterBatchResult> {
  if (params.rows.length > ROSTER_MAX_BATCH_SIZE) {
    throw new Error(`Batch size exceeds maximum of ${ROSTER_MAX_BATCH_SIZE} rows.`);
  }

  const startOffset = decodeContinuationCursor(params.cursor);
  const singleCourseId =
    params.courseId &&
    (!params.courseIds ||
      params.courseIds.length === 0 ||
      (params.courseIds.length === 1 && params.courseIds[0] === params.courseId))
      ? params.courseId
      : null;
  const results: RosterRowResult[] = [];
  const activated: ReturnType<typeof sanitizeUser>[] = [];
  const failed: RosterBatchResult['failed'] = [];

  let createdCount = 0;
  let alreadyActiveCount = 0;
  let invalidCount = 0;
  let failedCount = 0;

  for (let idx = 0; idx < params.rows.length; idx++) {
    const rawRow = params.rows[idx];
    const fallbackRowIndex = startOffset + idx + 1;
    const validated = validateRosterRow(rawRow, fallbackRowIndex);

    if (!validated.ok) {
      invalidCount++;
      results.push({
        rowIndex: validated.rowIndex,
        nim: validated.nim,
        name: validated.name,
        language: validated.language,
        status: 'invalid',
        reason: validated.reason,
      });
      failed.push({
        rowIndex: validated.rowIndex,
        nim: validated.nim,
        name: validated.name,
        email: rawRow.email?.trim() || undefined,
        language: validated.language,
        status: 'invalid',
        reason: validated.reason,
      });
      continue;
    }

    const clean = validated.value;

    // Optional per-row class name: only honored when exactly one course is targeted.
    let rowSectionId: string | null = null;
    let rowSectionName: string | undefined;
    const rawSection = (rawRow as { section?: unknown }).section;
    if (singleCourseId && rawSection !== undefined && rawSection !== null) {
      const trimmedSection = typeof rawSection === 'string' ? rawSection.trim() : rawSection;
      if (trimmedSection !== '') {
        let sectionReason: string | null = null;
        try {
          const resolved = await findOrCreateSectionByName(singleCourseId, rawSection);
          if (resolved.ok) {
            rowSectionId = resolved.section.id;
            rowSectionName = resolved.section.name;
          } else if (resolved.code === 'cap_reached') {
            sectionReason = 'Too many classes in this course (maximum reached).';
          } else {
            sectionReason =
              'Invalid class name. Use 1-24 letters, digits, spaces, dashes or underscores.';
          }
        } catch {
          sectionReason = 'Could not resolve the class name — safe to retry.';
        }
        if (sectionReason) {
          invalidCount++;
          results.push({
            rowIndex: clean.rowIndex,
            nim: clean.nim,
            name: clean.name,
            email: clean.email,
            language: clean.language,
            status: 'invalid',
            reason: sectionReason,
          });
          failed.push({
            rowIndex: clean.rowIndex,
            nim: clean.nim,
            name: clean.name,
            email: clean.email,
            language: clean.language,
            status: 'invalid',
            reason: sectionReason,
          });
          continue;
        }
      }
    }

    try {
      if (params.injectRowFailure) {
        const injected = params.injectRowFailure(clean.rowIndex, clean.nim);
        if (injected) throw injected;
      }

      const outcome = await activateStudentByNimAtomic({
        nim: clean.nim,
        name: clean.name,
        email: clean.email,
        major: clean.major,
        language: clean.language,
        lecturer: params.lecturer,
        actor: params.actor,
        courseId: params.courseId,
        courseIds: params.courseIds,
        sectionId: rowSectionId,
      });

      if (outcome.status === 'created') {
        createdCount++;
      } else {
        alreadyActiveCount++;
      }

      const activationState = classifyActivationState(outcome.user.mustChangePassword);
      activated.push(sanitizeUser(outcome.user));
      results.push({
        rowIndex: clean.rowIndex,
        nim: outcome.user.nim ?? clean.nim,
        name: outcome.user.name,
        email: outcome.user.email,
        language: outcome.user.language,
        status: outcome.status,
        studentId: outcome.user.id,
        activationState,
        // Shown ONCE on creation; undefined for already_active rows
        oneTimePassword: outcome.oneTimePassword,
        ...(rowSectionName ? { sectionName: rowSectionName } : {}),
      });
    } catch (err) {
      failedCount++;
      const reason =
        err instanceof Error && err.message
          ? 'Transient activation error — safe to verify and retry.'
          : 'Unexpected activation error.';
      results.push({
        rowIndex: clean.rowIndex,
        nim: clean.nim,
        name: clean.name,
        email: clean.email,
        language: clean.language,
        status: 'failed',
        reason,
      });
      failed.push({
        rowIndex: clean.rowIndex,
        nim: clean.nim,
        name: clean.name,
        email: clean.email,
        language: clean.language,
        status: 'failed',
        reason,
      });
    }
  }

  const nextOffset = startOffset + params.rows.length;
  const declaredTotal =
    typeof params.totalRows === 'number' && Number.isFinite(params.totalRows)
      ? Math.max(nextOffset, Math.floor(params.totalRows))
      : nextOffset;
  const hasMore = nextOffset < declaredTotal;

  return {
    results,
    summary: {
      total: params.rows.length,
      created: createdCount,
      alreadyActive: alreadyActiveCount,
      invalid: invalidCount,
      failed: failedCount,
    },
    cursor: params.cursor ?? null,
    nextCursor: hasMore ? encodeContinuationCursor(nextOffset) : null,
    hasMore,
    activated,
    failed,
  };
}

export interface VerifiedRosterNimStatus {
  nim: string;
  state: 'not_created' | RosterActivationState;
  studentId?: string;
  name?: string;
  email?: string;
  enrolledInScope: boolean;
  canRetryCreate: boolean;
  canReissuePassword: boolean;
}

/**
 * Verifies uncertain (e.g. timed-out) NIMs against PostgreSQL before retrying or reissuing passwords.
 */
export async function verifyRosterNimsStatus(params: {
  nims: string[];
  lecturerId?: string;
  courseId?: string;
}): Promise<VerifiedRosterNimStatus[]> {
  const db = getDb();
  const cleaned = params.nims
    .slice(0, ROSTER_MAX_BATCH_SIZE)
    .map((n) => n.trim())
    .filter(Boolean);
  if (cleaned.length === 0) return [];

  const lowerList = Array.from(new Set(cleaned.map((n) => n.toLowerCase())));

  const existingUsers = await db
    .select()
    .from(users)
    .where(inArray(sql`lower(${users.nim})`, lowerList));

  const userByLowerNim = new Map<string, typeof users.$inferSelect>();
  for (const u of existingUsers) {
    if (u.nim) userByLowerNim.set(u.nim.toLowerCase(), u);
  }

  const isGlobalScope = !params.courseId && !params.lecturerId;
  const scopedCourseIds = params.courseId
    ? [params.courseId]
    : params.lecturerId
    ? (
        await db
          .select({ id: courses.id })
          .from(courses)
          .where(eq(courses.lecturerId, params.lecturerId))
      ).map((c) => c.id)
    : [];

  const enrolledStudentIds = new Set<string>();
  if (!isGlobalScope && scopedCourseIds.length > 0 && existingUsers.length > 0) {
    const enrRows = await db
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(
        and(
          inArray(enrollments.courseId, scopedCourseIds),
          inArray(
            enrollments.studentId,
            existingUsers.map((u) => u.id)
          ),
          eq(enrollments.status, 'active')
        )
      );
    for (const r of enrRows) enrolledStudentIds.add(r.studentId);
  }

  return cleaned.map((nim) => {
    const match = userByLowerNim.get(nim.toLowerCase());
    if (!match) {
      return {
        nim,
        state: 'not_created',
        enrolledInScope: false,
        canRetryCreate: true,
        canReissuePassword: false,
      };
    }

    const activationState = classifyActivationState(match.mustChangePassword);
    const enrolledInScope = isGlobalScope ? match.role === 'mahasiswa' : enrolledStudentIds.has(match.id);
    return {
      nim: match.nim ?? nim,
      state: activationState,
      studentId: match.id,
      name: match.name,
      email: match.email,
      enrolledInScope,
      canRetryCreate: false,
      // Stranded one-time password can ONLY be reissued while student hasn't changed their initial password yet
      canReissuePassword: enrolledInScope && match.mustChangePassword,
    };
  });
}

/**
 * Recovers a stranded one-time password (e.g., account was created on server but response timed out/was lost).
 * Only allowed when:
 *  1) actor is admin OR student is actively enrolled in one of the lecturer's courses;
 *  2) student.mustChangePassword === true (student has NOT changed their initial password yet).
 * Revokes any sessions for the student and writes an audit row WITHOUT the password.
 */
export async function reissueStrandedOneTimePassword(params: {
  studentId: string;
  lecturer?: ServerUser;
  actor?: ServerUser;
}): Promise<
  | { ok: true; student: ServerUser; oneTimePassword: string }
  | { ok: false; status: 403 | 404 | 409; error: string }
> {
  const actor = params.actor ?? params.lecturer;
  if (!actor) {
    throw new Error('Reissue actor is required.');
  }
  const enrolled =
    actor.role === 'admin'
      ? true
      : await isStudentEnrolledWithLecturer(params.studentId, actor.id);
  const db = getDb();

  return await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'reissue:' + params.studentId}))`);

    const [student] = await tx
      .select()
      .from(users)
      .where(eq(users.id, params.studentId))
      .for('update');

    if (!student || student.role !== 'mahasiswa') {
      return { ok: false as const, status: 404 as const, error: 'Student not found.' };
    }

    if (!enrolled) {
      return {
        ok: false as const,
        status: 403 as const,
        error: 'You can only reissue one-time passwords for students enrolled in your courses.',
      };
    }

    if (!student.mustChangePassword) {
      return {
        ok: false as const,
        status: 409 as const,
        error:
          'This student has already set a personal password. Issue a 30-minute reset link instead.',
      };
    }

    const now = new Date();
    const newOtp = generateOneTimePassword(12);
    const newHash = hashPassword(newOtp);

    const [updated] = await tx
      .update(users)
      .set({
        passwordHash: newHash,
        passwordHashAlgo: 'scrypt',
        mustChangePassword: true,
        updatedAt: now,
      })
      .where(eq(users.id, student.id))
      .returning();

    // Revoke any existing sessions for safety
    await tx.delete(sessions).where(eq(sessions.userId, student.id));

    // Audit without plaintext password
    await appendAudit(
      {
        category: 'roster',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role === 'admin' ? 'admin' : 'dosen',
        action: 'Reissued Stranded One-Time Password',
        target: `${student.name} (${student.nim ?? student.id})`,
        targetId: student.id,
        details: 'Reissued one-time activation password before student first login.',
      },
      tx
    );

    return {
      ok: true as const,
      student: mapUserRow(updated),
      oneTimePassword: newOtp,
    };
  });
}

export interface RosterStatusListItem {
  id: string;
  nim: string;
  name: string;
  email: string;
  major: string;
  year: string;
  initials: string;
  avatarUrl?: string | null;
  language: RosterLanguage;
  mustChangePassword: boolean;
  activationState: RosterActivationState;
  activatedBy: string | null;
  activatedAt: string | null;
  practiceSessionsCount: number;
  feedbackUptakeRate: number;
}

export interface PaginatedRosterStatus {
  items: RosterStatusListItem[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    hasPrev: boolean;
    hasNext: boolean;
  };
}

/**
 * Paginated roster status list scoped to a course, a lecturer's courses, or global student directory (admin).
 */
export async function listRosterStatusPaginated(params: {
  lecturerId?: string;
  courseId?: string;
  page?: number;
  pageSize?: number;
  search?: string;
}): Promise<PaginatedRosterStatus> {
  const db = getDb();
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 25)));
  const searchClean = (params.search ?? '').trim().toLowerCase();

  let baseCond;
  if (params.courseId || params.lecturerId) {
    const targetCourseIds = params.courseId
      ? [params.courseId]
      : (
          await db
            .select({ id: courses.id })
            .from(courses)
            .where(eq(courses.lecturerId, params.lecturerId!))
        ).map((c) => c.id);

    if (targetCourseIds.length === 0) {
      return {
        items: [],
        pagination: {
          page,
          pageSize,
          total: 0,
          totalPages: 1,
          hasPrev: false,
          hasNext: false,
        },
      };
    }

    const enrolledRows = await db
      .selectDistinct({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(
        and(inArray(enrollments.courseId, targetCourseIds), eq(enrollments.status, 'active'))
      );

    const studentIds = enrolledRows.map((r) => r.studentId);
    if (studentIds.length === 0) {
      return {
        items: [],
        pagination: {
          page,
          pageSize,
          total: 0,
          totalPages: 1,
          hasPrev: false,
          hasNext: false,
        },
      };
    }

    baseCond = and(inArray(users.id, studentIds), eq(users.role, 'mahasiswa'));
  } else {
    baseCond = eq(users.role, 'mahasiswa');
  }

  const whereClause = searchClean
    ? and(
        baseCond,
        sql`(lower(coalesce(${users.nim}, '')) LIKE ${'%' + searchClean + '%'}
             OR lower(${users.name}) LIKE ${'%' + searchClean + '%'}
             OR lower(${users.email}) LIKE ${'%' + searchClean + '%'})`
      )
    : baseCond;

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(users)
    .where(whereClause);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;

  const rows = await db
    .select()
    .from(users)
    .where(whereClause)
    .orderBy(asc(users.nim), asc(users.id))
    .limit(pageSize)
    .offset(offset);

  return {
    items: rows.map((row) => ({
      id: row.id,
      nim: row.nim ?? '',
      name: row.name,
      email: row.email,
      major: row.major ?? 'General Studies',
      year: row.year ?? 'Semester 1',
      initials: row.initials,
      avatarUrl: row.avatarUrl ?? null,
      language: (row.language as RosterLanguage) || 'id',
      mustChangePassword: row.mustChangePassword,
      activationState: classifyActivationState(row.mustChangePassword),
      activatedBy: row.activatedBy ?? null,
      activatedAt: row.activatedAt ? row.activatedAt.toISOString() : null,
      practiceSessionsCount: row.practiceSessionsCount,
      feedbackUptakeRate: row.feedbackUptakeRate,
    })),
    pagination: {
      page: safePage,
      pageSize,
      total,
      totalPages,
      hasPrev: safePage > 1,
      hasNext: safePage < totalPages,
    },
  };
}

// ==========================================
// Attendance Sessions & Records
// ==========================================
type AttendanceStatusValue = AttendanceStatus;
const ATTENDANCE_STATUSES: readonly AttendanceStatusValue[] = ['present', 'late', 'absent', 'excused'];
export const ATTENDANCE_NOTE_MAX = 200;

/** Client error for a bulk attendance request; the route maps it to 400. */
export class AttendanceChangeError extends Error {}

function groupAttendanceRecords(
  recRows: { sessionId: string; studentId: string; status: string; note: string | null }[]
) {
  const records: Record<string, Record<string, AttendanceStatusValue>> = {};
  const notes: Record<string, Record<string, string>> = {};
  for (const r of recRows) {
    (records[r.sessionId] ??= {})[r.studentId] = r.status as AttendanceStatusValue;
    if (r.note) (notes[r.sessionId] ??= {})[r.studentId] = r.note;
  }
  return { records, notes };
}

function attendanceSessionPayload(
  sess: { id: string; courseId: string; title: string; date: string; sectionId: string | null },
  grouped: ReturnType<typeof groupAttendanceRecords>
): AttendanceSession {
  const notes = grouped.notes[sess.id];
  return {
    id: sess.id,
    courseId: sess.courseId,
    title: sess.title,
    date: sess.date,
    sectionId: sess.sectionId ?? null,
    records: grouped.records[sess.id] ?? {},
    ...(notes ? { notes } : {}),
  };
}

async function loadAttendanceSessionsByIds(sessionIds: string[]): Promise<AttendanceSession[]> {
  if (sessionIds.length === 0) return [];
  const db = getDb();
  const sessRows = await db
    .select()
    .from(attendanceSessions)
    .where(inArray(attendanceSessions.id, sessionIds));
  const recRows = await db
    .select()
    .from(attendanceRecords)
    .where(inArray(attendanceRecords.sessionId, sessionIds));
  const grouped = groupAttendanceRecords(recRows);
  const byId = new Map(sessRows.map((s) => [s.id, attendanceSessionPayload(s, grouped)]));
  return sessionIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
}

export async function listAttendanceForCourses(
  courseIds: string[],
  options?: { forStudentId?: string }
) {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const sessRows = await db
    .select()
    .from(attendanceSessions)
    .where(inArray(attendanceSessions.courseId, courseIds));

  if (sessRows.length === 0) return [];
  const sessIds = sessRows.map((s) => s.id);
  const recRows = await db
    .select()
    .from(attendanceRecords)
    .where(inArray(attendanceRecords.sessionId, sessIds));

  const grouped = groupAttendanceRecords(recRows);

  if (options?.forStudentId) {
    // Student view: never expose class ids or other students' notes; hide sessions scoped to another class.
    const own = await db
      .select({ courseId: enrollments.courseId, sectionId: enrollments.sectionId })
      .from(enrollments)
      .where(and(eq(enrollments.studentId, options.forStudentId), eq(enrollments.status, 'active')));
    const ownSection = new Map(own.map((e) => [e.courseId, e.sectionId]));
    return sessRows
      .filter((s) => !s.sectionId || ownSection.get(s.courseId) === s.sectionId)
      .map((s) => ({
        id: s.id,
        courseId: s.courseId,
        title: s.title,
        date: s.date,
        records: grouped.records[s.id] ?? {},
      }));
  }

  return sessRows.map((s) => attendanceSessionPayload(s, grouped));
}

export async function findAttendanceSessionById(sessionId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(attendanceSessions)
    .where(eq(attendanceSessions.id, sessionId))
    .limit(1);
  return row ?? null;
}

export async function createAttendanceSessionRecord(params: {
  courseId: string;
  title: string;
  date: string;
  /** Optional class; only students actively enrolled in that class get records. null = whole course. */
  sectionId?: string | null;
  /** 'present' (default) marks every enrolled student present; 'none' creates the session with no records. */
  prefill?: 'present' | 'none';
}) {
  const db = getDb();
  const now = new Date();
  const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const sectionId = params.sectionId ?? null;
  const prefill = params.prefill ?? 'present';

  return await db.transaction(async (tx) => {
    await tx.insert(attendanceSessions).values({
      id,
      courseId: params.courseId,
      title: params.title,
      date: params.date,
      sectionId,
      createdAt: now,
      updatedAt: now,
    });

    const records: Record<string, AttendanceStatusValue> = {};
    if (prefill === 'present') {
      const enrolled = await tx
        .select({ studentId: enrollments.studentId })
        .from(enrollments)
        .where(
          and(
            eq(enrollments.courseId, params.courseId),
            eq(enrollments.status, 'active'),
            sectionId ? eq(enrollments.sectionId, sectionId) : undefined
          )
        );

      if (enrolled.length > 0) {
        await tx.insert(attendanceRecords).values(
          enrolled.map((e) => {
            records[e.studentId] = 'present';
            return {
              id: `ar-${id}-${e.studentId}`,
              sessionId: id,
              studentId: e.studentId,
              status: 'present' as const,
              createdAt: now,
              updatedAt: now,
            };
          })
        );
      }
    }

    return {
      id,
      courseId: params.courseId,
      title: params.title,
      date: params.date,
      sectionId,
      records,
    };
  });
}

/**
 * Creates several sessions of one class in a single transaction. A session whose
 * (course, date, section-or-null) already exists, or that repeats a date earlier in
 * the same batch, is skipped and reported instead of duplicated.
 */
export async function createAttendanceSessionsBatch(params: {
  courseId: string;
  sectionId?: string | null;
  sessions: { title: string; date: string }[];
  prefill: 'present' | 'none';
}): Promise<{ sessions: AttendanceSession[]; skipped: { title: string; date: string }[] }> {
  const db = getDb();
  const now = new Date();
  const sectionId = params.sectionId ?? null;

  return await db.transaction(async (tx) => {
    const dates = [...new Set(params.sessions.map((s) => s.date))];
    const existing = await tx
      .select({ date: attendanceSessions.date })
      .from(attendanceSessions)
      .where(
        and(
          eq(attendanceSessions.courseId, params.courseId),
          inArray(attendanceSessions.date, dates),
          sectionId ? eq(attendanceSessions.sectionId, sectionId) : isNull(attendanceSessions.sectionId)
        )
      );
    const taken = new Set(existing.map((r) => r.date));

    const enrolled =
      params.prefill === 'present'
        ? await tx
            .select({ studentId: enrollments.studentId })
            .from(enrollments)
            .where(
              and(
                eq(enrollments.courseId, params.courseId),
                eq(enrollments.status, 'active'),
                sectionId ? eq(enrollments.sectionId, sectionId) : undefined
              )
            )
        : [];

    const sessions: AttendanceSession[] = [];
    const skipped: { title: string; date: string }[] = [];
    for (const item of params.sessions) {
      if (taken.has(item.date)) {
        skipped.push({ title: item.title, date: item.date });
        continue;
      }
      taken.add(item.date);
      const id = `att-${randomUUID()}`;
      await tx.insert(attendanceSessions).values({
        id,
        courseId: params.courseId,
        title: item.title,
        date: item.date,
        sectionId,
        createdAt: now,
        updatedAt: now,
      });

      const records: Record<string, AttendanceStatusValue> = {};
      if (enrolled.length > 0) {
        await tx.insert(attendanceRecords).values(
          enrolled.map((e) => {
            records[e.studentId] = 'present';
            return {
              id: `ar-${id}-${e.studentId}`,
              sessionId: id,
              studentId: e.studentId,
              status: 'present' as const,
              createdAt: now,
              updatedAt: now,
            };
          })
        );
      }
      sessions.push({
        id,
        courseId: params.courseId,
        title: item.title,
        date: item.date,
        sectionId,
        records,
      });
    }
    return { sessions, skipped };
  });
}

/**
 * Applies lecturer cell edits to one class's attendance in a single transaction.
 * Rejects the whole request if any session is outside the class or any student is not
 * actively enrolled in the course (and in the session's section, when it has one).
 * Returns the affected sessions with their records and notes after commit.
 */
export async function applyAttendanceChanges(
  courseId: string,
  changes: AttendanceCellChange[],
  actor: { id: string; name: string; role: string }
): Promise<AttendanceSession[]> {
  if (changes.length === 0) return [];
  const db = getDb();
  const now = new Date();
  const sessionIds = [...new Set(changes.map((c) => c.sessionId))];

  // Validate every change before opening the transaction.
  const normalized = changes.map((change) => {
    if (change.status !== null && !ATTENDANCE_STATUSES.includes(change.status)) {
      throw new AttendanceChangeError(`Invalid attendance status for student ${change.studentId}.`);
    }
    // undefined = leave the stored note alone; '' = clear it; otherwise the trimmed text.
    let note: string | null | undefined;
    if (typeof change.note === 'string') {
      const trimmed = change.note.trim();
      if (trimmed.length > ATTENDANCE_NOTE_MAX) {
        throw new AttendanceChangeError(`Notes must be ${ATTENDANCE_NOTE_MAX} characters or fewer.`);
      }
      note = trimmed === '' ? null : trimmed;
    }
    return { ...change, note };
  });

  await db.transaction(async (tx) => {
    // Every query here runs on tx: the global db would wait on this transaction (PGlite is single connection).
    const sessRows = await tx
      .select({
        id: attendanceSessions.id,
        courseId: attendanceSessions.courseId,
        sectionId: attendanceSessions.sectionId,
      })
      .from(attendanceSessions)
      .where(inArray(attendanceSessions.id, sessionIds));
    const sessionById = new Map(sessRows.map((s) => [s.id, s]));
    for (const id of sessionIds) {
      const sess = sessionById.get(id);
      if (!sess || sess.courseId !== courseId) {
        throw new AttendanceChangeError(`Attendance session ${id} does not belong to this class.`);
      }
    }

    const enrolledRows = await tx
      .select({ studentId: enrollments.studentId, sectionId: enrollments.sectionId })
      .from(enrollments)
      .where(and(eq(enrollments.courseId, courseId), eq(enrollments.status, 'active')));
    const sectionsByStudent = new Map<string, Set<string | null>>();
    for (const row of enrolledRows) {
      const set = sectionsByStudent.get(row.studentId) ?? new Set<string | null>();
      set.add(row.sectionId ?? null);
      sectionsByStudent.set(row.studentId, set);
    }
    for (const change of normalized) {
      const sess = sessionById.get(change.sessionId)!;
      const sections = sectionsByStudent.get(change.studentId);
      const allowed = sections !== undefined && (!sess.sectionId || sections.has(sess.sectionId));
      if (!allowed) {
        throw new AttendanceChangeError(
          `Student ${change.studentId} is not actively enrolled in this session's class (session ${change.sessionId}).`
        );
      }
    }

    for (const change of normalized) {
      if (change.status === null) {
        await tx
          .delete(attendanceRecords)
          .where(
            and(
              eq(attendanceRecords.sessionId, change.sessionId),
              eq(attendanceRecords.studentId, change.studentId)
            )
          );
        continue;
      }
      await tx
        .insert(attendanceRecords)
        .values({
          id: `ar-${change.sessionId}-${change.studentId}`,
          sessionId: change.sessionId,
          studentId: change.studentId,
          status: change.status,
          note: change.note ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [attendanceRecords.sessionId, attendanceRecords.studentId],
          set: {
            status: change.status,
            updatedAt: now,
            ...(change.note !== undefined ? { note: change.note } : {}),
          },
        });
    }

    const cellCount = normalized.length;
    const sessionCount = sessionIds.length;
    await appendAudit(
      {
        category: 'grades',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'Updated Attendance',
        target: courseId,
        targetId: courseId,
        courseId,
        details: `${cellCount} ${cellCount === 1 ? 'cell' : 'cells'} changed in ${sessionCount} ${sessionCount === 1 ? 'session' : 'sessions'}`,
      },
      tx
    );
  });

  return loadAttendanceSessionsByIds(sessionIds);
}

export async function upsertAttendanceStatus(
  sessionId: string,
  studentId: string,
  status: 'present' | 'late' | 'absent' | 'excused'
) {
  const db = getDb();
  const now = new Date();
  await db
    .insert(attendanceRecords)
    .values({
      id: `ar-${sessionId}-${studentId}`,
      sessionId,
      studentId,
      status,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [attendanceRecords.sessionId, attendanceRecords.studentId],
      set: { status, updatedAt: now },
    });
}

export async function listActiveEnrolledStudentIdsForCourse(
  courseId: string,
  sectionId?: string | null
): Promise<string[]> {
  const db = getDb();
  const rows = await db
    .select({ studentId: enrollments.studentId })
    .from(enrollments)
    .where(
      and(
        eq(enrollments.courseId, courseId),
        eq(enrollments.status, 'active'),
        sectionId ? eq(enrollments.sectionId, sectionId) : undefined
      )
    );
  return rows.map((r) => r.studentId);
}

export async function findAttendanceSessionForCourseDate(
  courseId: string,
  date: string,
  sectionId: string | null = null
) {
  const db = getDb();
  const [sess] = await db
    .select()
    .from(attendanceSessions)
    .where(
      and(
        eq(attendanceSessions.courseId, courseId),
        eq(attendanceSessions.date, date),
        sectionId ? eq(attendanceSessions.sectionId, sectionId) : isNull(attendanceSessions.sectionId)
      )
    )
    .orderBy(asc(attendanceSessions.createdAt))
    .limit(1);
  if (!sess) return null;

  const recRows = await db
    .select()
    .from(attendanceRecords)
    .where(eq(attendanceRecords.sessionId, sess.id));

  const grouped = groupAttendanceRecords(recRows.map((r) => ({ ...r, sessionId: sess.id })));
  return attendanceSessionPayload(
    { id: sess.id, courseId: sess.courseId, title: sess.title, date: sess.date, sectionId: sess.sectionId ?? null },
    grouped
  );
}

export async function upsertLiveSessionAttendance(params: {
  courseId: string;
  title: string;
  date: string;
  studentIds: string[];
  status: 'present' | 'late' | 'absent' | 'excused';
  overwriteExisting?: boolean;
  /** Class of the live session; null/undefined = whole-course attendance session. */
  sectionId?: string | null;
}) {
  const db = getDb();
  const now = new Date();
  const uniqueStudentIds = Array.from(new Set(params.studentIds.filter(Boolean)));
  const overwrite = params.overwriteExisting !== false;
  const sectionId = params.sectionId ?? null;

  return await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`att:${params.courseId}:${params.date}:${sectionId ?? ''}`}))`
    );

    let [sess] = await tx
      .select()
      .from(attendanceSessions)
      .where(
        and(
          eq(attendanceSessions.courseId, params.courseId),
          eq(attendanceSessions.date, params.date),
          sectionId ? eq(attendanceSessions.sectionId, sectionId) : isNull(attendanceSessions.sectionId)
        )
      )
      .orderBy(asc(attendanceSessions.createdAt))
      .limit(1);

    if (!sess) {
      const id = `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const [inserted] = await tx
        .insert(attendanceSessions)
        .values({
          id,
          courseId: params.courseId,
          title: params.title,
          date: params.date,
          sectionId,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      sess = inserted;
    }

    for (const studentId of uniqueStudentIds) {
      const insertQuery = tx.insert(attendanceRecords).values({
        id: `ar-${sess.id}-${studentId}`,
        sessionId: sess.id,
        studentId,
        status: params.status,
        createdAt: now,
        updatedAt: now,
      });

      if (overwrite) {
        await insertQuery.onConflictDoUpdate({
          target: [attendanceRecords.sessionId, attendanceRecords.studentId],
          set: { status: params.status, updatedAt: now },
        });
      } else {
        await insertQuery.onConflictDoNothing({
          target: [attendanceRecords.sessionId, attendanceRecords.studentId],
        });
      }
    }

    const recRows = await tx
      .select()
      .from(attendanceRecords)
      .where(eq(attendanceRecords.sessionId, sess.id));

    const records: Record<string, 'present' | 'late' | 'absent' | 'excused'> = {};
    for (const r of recRows) {
      records[r.studentId] = r.status as 'present' | 'late' | 'absent' | 'excused';
    }

    return {
      id: sess.id,
      courseId: sess.courseId,
      title: sess.title,
      date: sess.date,
      records,
    };
  });
}
