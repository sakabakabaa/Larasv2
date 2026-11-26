import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { auditLogs } from '../db/schema.ts';
import { getActedByAdminStamp } from '../requestContext.ts';

export type AuditCategory =
  | 'auth'
  | 'roster'
  | 'grades'
  | 'ai'
  | 'support'
  | 'live_class'
  | 'admin'
  | 'impersonation';

export interface AuditLogEntry {
  id: string;
  category: AuditCategory;
  actorId?: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  target: string;
  targetId?: string | null;
  courseId?: string | null;
  details: string;
  actedByAdminId?: string | null;
  actedByAdminName?: string | null;
  timestamp: string;
}

function mapAuditRow(row: typeof auditLogs.$inferSelect): AuditLogEntry {
  return {
    id: row.id,
    category: row.category as AuditCategory,
    actorId: row.actorId,
    actorName: row.actorName,
    actorRole: row.actorRole,
    action: row.action,
    target: row.target,
    targetId: row.targetId,
    courseId: row.courseId,
    details: row.details,
    actedByAdminId: row.actedByAdminId ?? null,
    actedByAdminName: row.actedByAdminName ?? null,
    timestamp: row.createdAt.toISOString(),
  };
}

export async function listAuditLogsForTarget(targetId: string): Promise<AuditLogEntry[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.targetId, targetId))
    .orderBy(desc(auditLogs.createdAt));
  return rows.map(mapAuditRow);
}

export async function appendAudit(
  input: {
    category: AuditCategory;
    actorId?: string | null;
    actorName: string;
    actorRole: string;
    action: string;
    target: string;
    targetId?: string | null;
    courseId?: string | null;
    details: string;
    actedByAdminId?: string | null;
    actedByAdminName?: string | null;
  },
  executor?: Pick<ReturnType<typeof getDb>, 'insert'>
): Promise<AuditLogEntry> {
  const db = executor ?? getDb();
  const id = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date();
  const adminStamp = getActedByAdminStamp({
    actedByAdminId: input.actedByAdminId,
    actedByAdminName: input.actedByAdminName,
  });

  const [row] = await db
    .insert(auditLogs)
    .values({
      id,
      category: input.category,
      actorId: input.actorId ?? null,
      actorName: input.actorName,
      actorRole: input.actorRole,
      action: input.action,
      target: input.target,
      targetId: input.targetId ?? null,
      courseId: input.courseId ?? null,
      details: input.details,
      actedByAdminId: adminStamp.actedByAdminId,
      actedByAdminName: adminStamp.actedByAdminName,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return mapAuditRow(row);
}

export async function listAuditLogs(limit = 250): Promise<AuditLogEntry[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(auditLogs)
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);

  return rows.map(mapAuditRow);
}

/**
 * G9: Returns audit logs strictly scoped to the lecturer's owned courses,
 * plus unscoped personal events where the lecturer is the actor (e.g. own login/logout).
 * Never exposes another lecturer's courses or audit records.
 */
export async function listAuditLogsForLecturer(
  lecturerId: string,
  ownedCourseIds: string[],
  limit = 250
): Promise<AuditLogEntry[]> {
  const db = getDb();
  const selfUnscoped = and(isNull(auditLogs.courseId), eq(auditLogs.actorId, lecturerId));
  const whereClause =
    ownedCourseIds.length > 0
      ? or(inArray(auditLogs.courseId, ownedCourseIds), selfUnscoped)
      : selfUnscoped;

  const rows = await db
    .select()
    .from(auditLogs)
    .where(whereClause)
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);

  return rows.map(mapAuditRow);
}

export async function listAuditLogsForCourse(
  courseId: string,
  limit = 250
): Promise<AuditLogEntry[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.courseId, courseId), sql`${auditLogs.actorRole} <> 'admin'`))
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);

  return rows.map(mapAuditRow);
}
