import { and, count, desc, eq, gt, ilike, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  assignments,
  auditLogs,
  courseSections,
  courses,
  enrollments,
  guestSupportThreads,
  sessions,
  submissions,
  users,
} from '../db/schema.ts';
import * as aiSettingsRepo from './aiSettingsRepo.ts';
import * as errorEventsRepo from './errorEventsRepo.ts';
import * as guestSupportRepo from './guestSupportRepo.ts';
import { computeSlaState, PipelineStatus, SlaState, TicketPriority, TicketSource } from '../support/contracts.ts';

export type LastLoginFilter = 'never' | '7d' | '30d' | 'older';
export type DirectoryRoleFilter = 'admin' | 'dosen' | 'mahasiswa';
export type DirectoryStatusFilter = 'active' | 'deactivated';

const NON_CONTENT_AUDIT_CATEGORIES = ['auth', 'roster', 'support', 'admin', 'impersonation'] as const;

export interface AdminOverviewDTO {
  openTickets: number;
  oldestWaitingTicket: {
    ref: string;
    ageMinutes: number;
    subject: string;
  } | null;
  unreadMessages: number;
  usersTotal: number;
  studentsTotal: number;
  lecturersTotal: number;
  adminsTotal: number;
  notActivated: number;
  deactivated: number;
  aiStatus: {
    configured: boolean;
    defaultProvider?: string;
  };
  errors24h: number;
  failedAiCalls24h: number;
  recentAudit: Array<{
    id: string;
    category: string;
    actorId: string | null;
    actorName: string;
    actorRole: string;
    action: string;
    target: string;
    targetId: string | null;
    details: string;
    actedByAdminId: string | null;
    actedByAdminName: string | null;
    timestamp: string;
  }>;
}

export interface AdminUserDirectoryRowDTO {
  id: string;
  name: string;
  email: string;
  role: string;
  nim: string | null;
  program: string | null;
  status: string;
  emailVerified: boolean;
  lastLoginAt: string | null;
  courseCodes: string[];
  openTicketCount: number;
  activated: boolean;
  avatarUrl?: string | null;
}

export interface User360DTO {
  profile: {
    id: string;
    name: string;
    email: string;
    initials: string;
    avatarUrl?: string | null;
    role: string;
    nim: string | null;
    program: string | null;
    language: string;
    status: string;
    createdAt: string;
    lastLoginAt: string | null;
    emailVerified: boolean;
    recoveryEmailVerified: boolean;
    mustChangePassword: boolean;
    activated: boolean;
    activatedBy: string | null;
    activatedAt: string | null;
    deactivatedBy: string | null;
    deactivatedAt: string | null;
  };
  enrolments: Array<{
    courseId: string;
    code: string;
    name: string;
    status: string;
  }>;
  accountHealth: {
    status: string;
    activated: boolean;
    mustChangePassword: boolean;
    emailVerified: boolean;
    recoveryEmailVerified: boolean;
    activeSessionCount: number;
    lastLoginAt: string | null;
  };
  openTickets: Array<{
    id: string;
    ref: string;
    source: TicketSource;
    pipelineStatus: PipelineStatus;
    priority: TicketPriority;
    category: string | null;
    subject: string | null;
    slaDueAt: string | null;
    slaState: SlaState;
    createdAt: string;
    updatedAt: string;
  }>;
  timeline: Array<{
    id: string;
    category: string;
    actorId: string | null;
    actorName: string;
    actorRole: string;
    action: string;
    target: string;
    targetId: string | null;
    details: string;
    actedByAdminId: string | null;
    actedByAdminName: string | null;
    timestamp: string;
  }>;
  recentErrors: errorEventsRepo.UserRecentErrorDTO[];
}

export async function getAdminOverview(adminId: string): Promise<AdminOverviewDTO> {
  const db = getDb();
  const now = new Date();

  const [
    supportSummary,
    waitingTickets,
    allUserRows,
    aiStatus,
    recentAuditRows,
    errorSummary,
  ] = await Promise.all([
    guestSupportRepo.getAdminSupportSummary(adminId),
    db
      .select()
      .from(guestSupportThreads)
      .where(inArray(guestSupportThreads.pipelineStatus, ['baru', 'ditangani']))
      .orderBy(guestSupportThreads.createdAt)
      .limit(1),
    db
      .select({
        id: users.id,
        role: users.role,
        status: users.status,
        passwordHash: users.passwordHash,
        mustChangePassword: users.mustChangePassword,
      })
      .from(users),
    aiSettingsRepo.getRedactedAiStatus(),
    db
      .select()
      .from(auditLogs)
      .where(inArray(auditLogs.category, [...NON_CONTENT_AUDIT_CATEGORIES]))
      .orderBy(desc(auditLogs.createdAt))
      .limit(12),
    errorEventsRepo.getErrorSummary24h(now),
  ]);

  let oldestRow = waitingTickets[0] ?? null;
  if (!oldestRow && supportSummary.openTickets > 0) {
    const [fallbackRow] = await db
      .select()
      .from(guestSupportThreads)
      .where(sql`${guestSupportThreads.pipelineStatus} <> 'selesai'`)
      .orderBy(guestSupportThreads.createdAt)
      .limit(1);
    oldestRow = fallbackRow ?? null;
  }

  let usersTotal = 0;
  let studentsTotal = 0;
  let lecturersTotal = 0;
  let adminsTotal = 0;
  let notActivated = 0;
  let deactivated = 0;

  for (const u of allUserRows) {
    usersTotal += 1;
    if (u.role === 'mahasiswa') studentsTotal += 1;
    else if (u.role === 'dosen') lecturersTotal += 1;
    else if (u.role === 'admin') adminsTotal += 1;

    if (u.status === 'deactivated') {
      deactivated += 1;
    } else if (!u.passwordHash || u.mustChangePassword) {
      notActivated += 1;
    }
  }

  return {
    openTickets: supportSummary.openTickets,
    oldestWaitingTicket: oldestRow
      ? {
          ref: oldestRow.ref,
          ageMinutes: Math.max(0, Math.floor((now.getTime() - oldestRow.createdAt.getTime()) / 60_000)),
          subject:
            oldestRow.subject ||
            (oldestRow.source === 'guest' ? 'Permintaan Bantuan Tamu' : 'Tiket Dukungan'),
        }
      : null,
    unreadMessages: supportSummary.unreadMessages,
    usersTotal,
    studentsTotal,
    lecturersTotal,
    adminsTotal,
    notActivated,
    deactivated,
    aiStatus: {
      configured: aiStatus.configured,
      ...(aiStatus.defaultProviderName ? { defaultProvider: aiStatus.defaultProviderName } : {}),
    },
    errors24h: errorSummary.last24h,
    failedAiCalls24h: errorSummary.aiFailuresLast24h,
    recentAudit: recentAuditRows.map((r) => ({
      id: r.id,
      category: r.category,
      actorId: r.actorId ?? null,
      actorName: r.actorName,
      actorRole: r.actorRole,
      action: r.action,
      target: r.target,
      targetId: r.targetId ?? null,
      details: r.details,
      actedByAdminId: r.actedByAdminId ?? null,
      actedByAdminName: r.actedByAdminName ?? null,
      timestamp: r.createdAt.toISOString(),
    })),
  };
}

export async function listAdminUsersDirectory(filters: {
  query?: string;
  role?: DirectoryRoleFilter;
  status?: DirectoryStatusFilter;
  courseId?: string;
  lastLogin?: LastLoginFilter;
  page?: number;
  pageSize?: number;
}): Promise<{
  users: AdminUserDirectoryRowDTO[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const db = getDb();
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 25)));
  const now = new Date();

  const conditions = [];

  if (filters.role) {
    conditions.push(eq(users.role, filters.role));
  }
  if (filters.status) {
    conditions.push(eq(users.status, filters.status));
  }
  if (filters.lastLogin) {
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    if (filters.lastLogin === 'never') {
      conditions.push(isNull(users.lastLoginAt));
    } else if (filters.lastLogin === '7d') {
      conditions.push(gt(users.lastLoginAt, sevenDaysAgo));
    } else if (filters.lastLogin === '30d') {
      conditions.push(gt(users.lastLoginAt, thirtyDaysAgo));
    } else if (filters.lastLogin === 'older') {
      conditions.push(and(sql`${users.lastLoginAt} IS NOT NULL`, lt(users.lastLoginAt, thirtyDaysAgo))!);
    }
  }

  const cleanQuery = filters.query?.trim();
  if (cleanQuery) {
    const pattern = `%${cleanQuery}%`;
    conditions.push(
      or(
        ilike(users.name, pattern),
        ilike(users.email, pattern),
        ilike(users.nim, pattern),
        ilike(users.major, pattern)
      )!
    );
  }

  if (filters.courseId) {
    const [courseEnrollments, targetCourse] = await Promise.all([
      db
        .select({ studentId: enrollments.studentId })
        .from(enrollments)
        .where(
          and(
            eq(enrollments.courseId, filters.courseId),
            eq(enrollments.status, 'active')
          )
        ),
      db
        .select({ lecturerId: courses.lecturerId })
        .from(courses)
        .where(eq(courses.id, filters.courseId))
        .limit(1),
    ]);
    const memberIds = new Set(courseEnrollments.map((e) => e.studentId));
    if (targetCourse[0]?.lecturerId) {
      memberIds.add(targetCourse[0].lecturerId);
    }
    if (memberIds.size === 0) {
      return { users: [], total: 0, page, pageSize };
    }
    conditions.push(inArray(users.id, Array.from(memberIds)));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [totalRow] = await db
    .select({ value: count() })
    .from(users)
    .where(whereClause);
  const total = Number(totalRow?.value ?? 0);

  const userRows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      avatarUrl: users.avatarUrl,
      role: users.role,
      nim: users.nim,
      major: users.major,
      status: users.status,
      emailVerified: users.emailVerified,
      lastLoginAt: users.lastLoginAt,
      passwordHash: users.passwordHash,
      mustChangePassword: users.mustChangePassword,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(whereClause)
    .orderBy(users.name, users.id)
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  if (userRows.length === 0) {
    return { users: [], total, page, pageSize };
  }

  const userIds = userRows.map((u) => u.id);

  const [enrollmentCourseRows, ownedCourseRows, openTicketRows] = await Promise.all([
    db
      .select({
        userId: enrollments.studentId,
        code: courses.code,
      })
      .from(enrollments)
      .innerJoin(courses, eq(enrollments.courseId, courses.id))
      .where(
        and(
          inArray(enrollments.studentId, userIds),
          eq(enrollments.status, 'active')
        )
      ),
    db
      .select({
        userId: courses.lecturerId,
        code: courses.code,
      })
      .from(courses)
      .where(inArray(courses.lecturerId, userIds)),
    db
      .select({
        linkedUserId: guestSupportThreads.linkedUserId,
        total: count(),
      })
      .from(guestSupportThreads)
      .where(
        and(
          inArray(guestSupportThreads.linkedUserId, userIds),
          sql`${guestSupportThreads.pipelineStatus} <> 'selesai'`
        )
      )
      .groupBy(guestSupportThreads.linkedUserId),
  ]);

  const codesByUser = new Map<string, Set<string>>();
  for (const row of [...enrollmentCourseRows, ...ownedCourseRows]) {
    let set = codesByUser.get(row.userId);
    if (!set) {
      set = new Set();
      codesByUser.set(row.userId, set);
    }
    set.add(row.code);
  }

  const ticketCountByUser = new Map<string, number>();
  for (const row of openTicketRows) {
    if (row.linkedUserId) {
      ticketCountByUser.set(row.linkedUserId, Number(row.total));
    }
  }

  return {
    users: userRows.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      nim: u.nim ?? null,
      program: u.major ?? null,
      status: u.status,
      emailVerified: Boolean(u.emailVerified),
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      courseCodes: Array.from(codesByUser.get(u.id) ?? []).sort(),
      openTicketCount: ticketCountByUser.get(u.id) ?? 0,
      activated: Boolean(u.passwordHash) && !u.mustChangePassword,
      avatarUrl: u.avatarUrl ?? null,
    })),
    total,
    page,
    pageSize,
  };
}

export async function getUser360(userId: string): Promise<User360DTO | null> {
  const db = getDb();
  const [userRow] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      initials: users.initials,
      avatarUrl: users.avatarUrl,
      role: users.role,
      nim: users.nim,
      major: users.major,
      language: users.language,
      status: users.status,
      createdAt: users.createdAt,
      lastLoginAt: users.lastLoginAt,
      emailVerified: users.emailVerified,
      recoveryEmailVerified: users.recoveryEmailVerified,
      mustChangePassword: users.mustChangePassword,
      passwordHash: users.passwordHash,
      activatedBy: users.activatedBy,
      activatedAt: users.activatedAt,
      deactivatedBy: users.deactivatedBy,
      deactivatedAt: users.deactivatedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!userRow) return null;

  const now = new Date();
  const [
    enrolledRows,
    ownedCourseRows,
    activeSessionsRow,
    openTicketRows,
    timelineRows,
    recentErrors,
  ] = await Promise.all([
    db
      .select({
        courseId: courses.id,
        code: courses.code,
        name: courses.title,
        status: enrollments.status,
      })
      .from(enrollments)
      .innerJoin(courses, eq(enrollments.courseId, courses.id))
      .where(eq(enrollments.studentId, userId)),
    userRow.role === 'dosen'
      ? db
          .select({
            courseId: courses.id,
            code: courses.code,
            name: courses.title,
          })
          .from(courses)
          .where(eq(courses.lecturerId, userId))
      : Promise.resolve([]),
    db
      .select({ value: count() })
      .from(sessions)
      .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, now))),
    db
      .select({
        id: guestSupportThreads.id,
        ref: guestSupportThreads.ref,
        source: guestSupportThreads.source,
        pipelineStatus: guestSupportThreads.pipelineStatus,
        priority: guestSupportThreads.priority,
        category: guestSupportThreads.category,
        subject: guestSupportThreads.subject,
        slaDueAt: guestSupportThreads.slaDueAt,
        createdAt: guestSupportThreads.createdAt,
        updatedAt: guestSupportThreads.updatedAt,
      })
      .from(guestSupportThreads)
      .where(
        and(
          eq(guestSupportThreads.linkedUserId, userId),
          sql`${guestSupportThreads.pipelineStatus} <> 'selesai'`
        )
      )
      .orderBy(desc(guestSupportThreads.createdAt)),
    db
      .select()
      .from(auditLogs)
      .where(
        and(
          inArray(auditLogs.category, [...NON_CONTENT_AUDIT_CATEGORIES]),
          or(
            eq(auditLogs.actorId, userId),
            eq(auditLogs.targetId, userId),
            eq(auditLogs.actedByAdminId, userId)
          )
        )
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(50),
    errorEventsRepo.listRecentErrorsForUser(userId, 10),
  ]);

  const enrolmentsMap = new Map<string, { courseId: string; code: string; name: string; status: string }>();
  for (const row of enrolledRows) {
    enrolmentsMap.set(row.courseId, {
      courseId: row.courseId,
      code: row.code,
      name: row.name,
      status: row.status,
    });
  }
  for (const row of ownedCourseRows) {
    if (!enrolmentsMap.has(row.courseId)) {
      enrolmentsMap.set(row.courseId, {
        courseId: row.courseId,
        code: row.code,
        name: row.name,
        status: 'instructor',
      });
    }
  }

  const activated = Boolean(userRow.passwordHash) && !userRow.mustChangePassword;

  return {
    profile: {
      id: userRow.id,
      name: userRow.name,
      email: userRow.email,
      initials: userRow.initials,
      avatarUrl: userRow.avatarUrl ?? null,
      role: userRow.role,
      nim: userRow.nim ?? null,
      program: userRow.major ?? null,
      language: userRow.language,
      status: userRow.status,
      createdAt: userRow.createdAt.toISOString(),
      lastLoginAt: userRow.lastLoginAt ? userRow.lastLoginAt.toISOString() : null,
      emailVerified: Boolean(userRow.emailVerified),
      recoveryEmailVerified: Boolean(userRow.recoveryEmailVerified),
      mustChangePassword: Boolean(userRow.mustChangePassword),
      activated,
      activatedBy: userRow.activatedBy ?? null,
      activatedAt: userRow.activatedAt ? userRow.activatedAt.toISOString() : null,
      deactivatedBy: userRow.deactivatedBy ?? null,
      deactivatedAt: userRow.deactivatedAt ? userRow.deactivatedAt.toISOString() : null,
    },
    enrolments: Array.from(enrolmentsMap.values()),
    accountHealth: {
      status: userRow.status,
      activated,
      mustChangePassword: Boolean(userRow.mustChangePassword),
      emailVerified: Boolean(userRow.emailVerified),
      recoveryEmailVerified: Boolean(userRow.recoveryEmailVerified),
      activeSessionCount: Number(activeSessionsRow[0]?.value ?? 0),
      lastLoginAt: userRow.lastLoginAt ? userRow.lastLoginAt.toISOString() : null,
    },
    openTickets: openTicketRows.map((t) => ({
      id: t.id,
      ref: t.ref,
      source: (t.source === 'in_app' ? 'in_app' : 'guest') as TicketSource,
      pipelineStatus: t.pipelineStatus as PipelineStatus,
      priority: (t.priority ?? 'normal') as TicketPriority,
      category: t.category ?? null,
      subject: t.subject ?? null,
      slaDueAt: t.slaDueAt ? t.slaDueAt.toISOString() : null,
      slaState: computeSlaState(t.slaDueAt, t.pipelineStatus, now),
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    })),
    timeline: timelineRows.map((r) => ({
      id: r.id,
      category: r.category,
      actorId: r.actorId ?? null,
      actorName: r.actorName,
      actorRole: r.actorRole,
      action: r.action,
      target: r.target,
      targetId: r.targetId ?? null,
      details: r.details,
      actedByAdminId: r.actedByAdminId ?? null,
      actedByAdminName: r.actedByAdminName ?? null,
      timestamp: r.createdAt.toISOString(),
    })),
    recentErrors,
  };
}

export interface AdminCourseRowDTO {
  id: string;
  code: string;
  title: string;
  semester: string;
  termId: string | null;
  curriculumSemester: number | null;
  lecturer: { id: string; name: string; email: string };
  studentCount: number;
  sections: Array<{ id: string; name: string; studentCount: number }>;
  unassignedStudentCount: number;
  enrollment: { mode: string; closesAt: string | null; codeSet: boolean };
  assignmentCount: number;
  toGradeCount: number;
  lastActivityAt: string | null;
  archivedAt: string | null;
  createdAt: string;
}

/**
 * Oversight list of every course. Numbers only: no grades, no submission content, no enrollment
 * code value. Admins reach a course's data by impersonating its lecturer.
 */
export async function listAdminCourses(): Promise<AdminCourseRowDTO[]> {
  const db = getDb();
  const [courseRows, sectionRows, enrollmentRows, assignmentRows, toGradeRows, lastSubmissionRows] = await Promise.all([
    db
      .select({
        id: courses.id,
        code: courses.code,
        title: courses.title,
        semester: courses.semester,
        termId: courses.termId,
        curriculumSemester: courses.curriculumSemester,
        lecturerId: courses.lecturerId,
        lecturerName: users.name,
        lecturerEmail: users.email,
        selfEnrollMode: courses.selfEnrollMode,
        enrollCode: courses.enrollCode,
        enrollClosesAt: courses.enrollClosesAt,
        archivedAt: courses.archivedAt,
        createdAt: courses.createdAt,
        updatedAt: courses.updatedAt,
      })
      .from(courses)
      .innerJoin(users, eq(courses.lecturerId, users.id))
      .orderBy(courses.code),
    db.select({ id: courseSections.id, courseId: courseSections.courseId, name: courseSections.name, sortOrder: courseSections.sortOrder }).from(courseSections),
    db
      .select({ courseId: enrollments.courseId, sectionId: enrollments.sectionId, n: count() })
      .from(enrollments)
      .where(eq(enrollments.status, 'active'))
      .groupBy(enrollments.courseId, enrollments.sectionId),
    db
      .select({ courseId: assignments.courseId, n: count(), lastAt: sql<Date | null>`max(${assignments.updatedAt})` })
      .from(assignments)
      .groupBy(assignments.courseId),
    db
      .select({ courseId: submissions.courseId, n: count() })
      .from(submissions)
      .where(and(eq(submissions.status, 'submitted'), isNull(submissions.gradedAt)))
      .groupBy(submissions.courseId),
    db
      .select({ courseId: submissions.courseId, lastAt: sql<Date | null>`max(${submissions.updatedAt})` })
      .from(submissions)
      .groupBy(submissions.courseId),
  ]);

  const toIso = (value: Date | string | null | undefined): string | null => {
    if (!value) return null;
    const d = value instanceof Date ? value : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  };

  return courseRows.map((c) => {
    const secs = sectionRows.filter((s) => s.courseId === c.id).sort((a, b) => a.sortOrder - b.sortOrder);
    const enr = enrollmentRows.filter((e) => e.courseId === c.id);
    const studentCount = enr.reduce((sum, e) => sum + Number(e.n), 0);
    const sections = secs.map((s) => ({
      id: s.id,
      name: s.name,
      studentCount: enr.filter((e) => e.sectionId === s.id).reduce((sum, e) => sum + Number(e.n), 0),
    }));
    const unassigned = enr.filter((e) => !e.sectionId || !secs.some((s) => s.id === e.sectionId)).reduce((sum, e) => sum + Number(e.n), 0);
    const assignment = assignmentRows.find((a) => a.courseId === c.id);
    const lastSubmission = lastSubmissionRows.find((s) => s.courseId === c.id);
    const stamps = [c.updatedAt, assignment?.lastAt, lastSubmission?.lastAt]
      .map((v) => (v ? new Date(v as Date | string).getTime() : 0))
      .filter((n) => n > 0);
    return {
      id: c.id,
      code: c.code,
      title: c.title,
      semester: c.semester,
      termId: c.termId ?? null,
      curriculumSemester: c.curriculumSemester ?? null,
      lecturer: { id: c.lecturerId, name: c.lecturerName, email: c.lecturerEmail },
      studentCount,
      sections,
      unassignedStudentCount: unassigned,
      enrollment: { mode: c.selfEnrollMode, closesAt: toIso(c.enrollClosesAt), codeSet: Boolean(c.enrollCode) },
      assignmentCount: Number(assignment?.n ?? 0),
      toGradeCount: Number(toGradeRows.find((s) => s.courseId === c.id)?.n ?? 0),
      lastActivityAt: stamps.length ? new Date(Math.max(...stamps)).toISOString() : null,
      archivedAt: toIso(c.archivedAt),
      createdAt: toIso(c.createdAt) ?? new Date(0).toISOString(),
    };
  });
}
