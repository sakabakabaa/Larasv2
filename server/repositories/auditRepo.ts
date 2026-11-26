import { desc, eq } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { auditLogs } from '../db/schema.ts';

export async function listAuditLogsForTarget(targetId: string): Promise<AuditLogEntry[]> {
  const db = getDb();
  const rows = await db.select().from(auditLogs).where(eq(auditLogs.targetId, targetId)).orderBy(desc(auditLogs.createdAt));
  return rows.map((row) => ({ id: row.id, category: row.category as AuditCategory, actorId: row.actorId, actorName: row.actorName, actorRole: row.actorRole, action: row.action, target: row.target, targetId: row.targetId, details: row.details, timestamp: row.createdAt.toISOString() }));
}

export type AuditCategory = 'auth' | 'roster' | 'grades' | 'ai' | 'support' | 'live_class';

export interface AuditLogEntry {
  id: string;
  category: AuditCategory;
  actorId?: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  target: string;
  targetId?: string | null;
  details: string;
  timestamp: string;
}

export async function appendAudit(input: {
  category: AuditCategory;
  actorId?: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  target: string;
  targetId?: string | null;
  details: string;
}): Promise<AuditLogEntry> {
  const db = getDb();
  const id = `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const now = new Date();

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
      details: input.details,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return {
    id: row.id,
    category: row.category as AuditCategory,
    actorId: row.actorId,
    actorName: row.actorName,
    actorRole: row.actorRole,
    action: row.action,
    target: row.target,
    targetId: row.targetId,
    details: row.details,
    timestamp: row.createdAt.toISOString(),
  };
}

export async function listAuditLogs(limit = 250): Promise<AuditLogEntry[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(auditLogs)
    .orderBy(desc(auditLogs.createdAt))
    .limit(limit);

  return rows.map((row) => ({
    id: row.id,
    category: row.category as AuditCategory,
    actorId: row.actorId,
    actorName: row.actorName,
    actorRole: row.actorRole,
    action: row.action,
    target: row.target,
    targetId: row.targetId,
    details: row.details,
    timestamp: row.createdAt.toISOString(),
  }));
}
