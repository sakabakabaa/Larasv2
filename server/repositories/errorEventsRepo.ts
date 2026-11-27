import { randomUUID } from 'node:crypto';
import {
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { errorEvents, guestSupportThreads } from '../db/schema.ts';

export type ErrorEventSource = 'server' | 'client';

export const ERROR_RETENTION_DAYS = 30;
export const ERROR_RETENTION_CHECK_INTERVAL_MS = 60 * 60 * 1000;
export const ERROR_DEDUP_WINDOW_MS = 10 * 1000;

export interface ErrorEventDTO {
  id: string;
  source: ErrorEventSource;
  route: string;
  method: string;
  status: number;
  requestId: string | null;
  errorCode: string | null;
  summary: string;
  occurrences: number;
  redactedUserId: string | null;
  userRole: string | null;
  linkedUserId: string | null;
  linkedTicketId: string | null;
  linkedTicketRef: string | null;
  aiProviderId: string | null;
  createdAt: string;
}

export interface ErrorSummary24hDTO {
  last24h: number;
  serverLast24h: number;
  clientLast24h: number;
  aiFailuresLast24h: number;
  topRoutes: Array<{ route: string; count: number }>;
}

export interface UserRecentErrorDTO {
  id: string;
  createdAt: string;
  route: string;
  status: number;
  errorCode: string | null;
  summary: string;
  source: ErrorEventSource;
}

export interface TicketLinkedErrorDTO {
  id: string;
  createdAt: string;
  route: string;
  status: number;
}

export interface RecordErrorEventInput {
  source: ErrorEventSource;
  route: string;
  method: string;
  status: number;
  requestId?: string | null;
  errorCode?: string | null;
  summary: string;
  redactedUserId?: string | null;
  userRole?: string | null;
  linkedUserId?: string | null;
  linkedTicketId?: string | null;
  aiProviderId?: string | null;
  now?: Date;
}

function mapErrorEventRow(
  row: typeof errorEvents.$inferSelect,
  ticketRefMap?: Map<string, string>
): ErrorEventDTO {
  return {
    id: row.id,
    source: row.source === 'client' ? 'client' : 'server',
    route: row.route,
    method: row.method,
    status: row.status,
    requestId: row.requestId ?? null,
    errorCode: row.errorCode ?? null,
    summary: row.summary,
    occurrences: row.occurrences,
    redactedUserId: row.redactedUserId ?? null,
    userRole: row.userRole ?? null,
    linkedUserId: row.linkedUserId ?? null,
    linkedTicketId: row.linkedTicketId ?? null,
    linkedTicketRef: row.linkedTicketId ? ticketRefMap?.get(row.linkedTicketId) ?? null : null,
    aiProviderId: row.aiProviderId ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function recordErrorEvent(input: RecordErrorEventInput): Promise<{ id: string; deduplicated: boolean }> {
  const db = getDb();
  const now = input.now ?? new Date();
  const dedupSince = new Date(now.getTime() - ERROR_DEDUP_WINDOW_MS);

  const errorCodeCond = input.errorCode
    ? eq(errorEvents.errorCode, input.errorCode)
    : isNull(errorEvents.errorCode);

  const [existing] = await db
    .select({ id: errorEvents.id })
    .from(errorEvents)
    .where(
      and(
        eq(errorEvents.route, input.route),
        eq(errorEvents.status, input.status),
        errorCodeCond,
        eq(errorEvents.summary, input.summary),
        gte(errorEvents.createdAt, dedupSince)
      )
    )
    .orderBy(desc(errorEvents.createdAt))
    .limit(1);

  if (existing) {
    await db
      .update(errorEvents)
      .set({
        occurrences: sql`${errorEvents.occurrences} + 1`,
      })
      .where(eq(errorEvents.id, existing.id));
    return { id: existing.id, deduplicated: true };
  }

  const id = `err-${randomUUID()}`;
  await db.insert(errorEvents).values({
    id,
    source: input.source,
    route: input.route,
    method: input.method,
    status: input.status,
    requestId: input.requestId ?? null,
    errorCode: input.errorCode ?? null,
    summary: input.summary,
    occurrences: 1,
    redactedUserId: input.redactedUserId ?? null,
    userRole: input.userRole ?? null,
    linkedUserId: input.linkedUserId ?? null,
    linkedTicketId: input.linkedTicketId ?? null,
    aiProviderId: input.aiProviderId ?? null,
    createdAt: now,
  });

  return { id, deduplicated: false };
}

export async function getErrorSummary24h(now: Date = new Date()): Promise<ErrorSummary24hDTO> {
  const db = getDb();
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [aggRows, topRouteRows] = await Promise.all([
    db
      .select({
        last24h: sql<number>`COALESCE(SUM(${errorEvents.occurrences}), 0)::int`,
        serverLast24h: sql<number>`COALESCE(SUM(CASE WHEN ${errorEvents.source} = 'server' THEN ${errorEvents.occurrences} ELSE 0 END), 0)::int`,
        clientLast24h: sql<number>`COALESCE(SUM(CASE WHEN ${errorEvents.source} = 'client' THEN ${errorEvents.occurrences} ELSE 0 END), 0)::int`,
        aiFailuresLast24h: sql<number>`COALESCE(SUM(CASE WHEN (${errorEvents.route} LIKE 'ai:%' OR ${errorEvents.aiProviderId} IS NOT NULL OR ${errorEvents.errorCode} IN ('AI_PROVIDER_FAILURE', 'AI_TIMEOUT', 'AI_INVALID_OUTPUT')) THEN ${errorEvents.occurrences} ELSE 0 END), 0)::int`,
      })
      .from(errorEvents)
      .where(gte(errorEvents.createdAt, since)),
    db
      .select({
        route: errorEvents.route,
        count: sql<number>`COALESCE(SUM(${errorEvents.occurrences}), 0)::int`,
      })
      .from(errorEvents)
      .where(gte(errorEvents.createdAt, since))
      .groupBy(errorEvents.route)
      .orderBy(desc(sql`COALESCE(SUM(${errorEvents.occurrences}), 0)`), errorEvents.route)
      .limit(5),
  ]);

  const agg = aggRows[0];
  return {
    last24h: Number(agg?.last24h ?? 0),
    serverLast24h: Number(agg?.serverLast24h ?? 0),
    clientLast24h: Number(agg?.clientLast24h ?? 0),
    aiFailuresLast24h: Number(agg?.aiFailuresLast24h ?? 0),
    topRoutes: topRouteRows.map((r) => ({
      route: r.route,
      count: Number(r.count ?? 0),
    })),
  };
}

export async function listAdminErrors(filters: {
  source?: ErrorEventSource;
  status?: number | '4xx' | '5xx';
  route?: string;
  userId?: string;
  ticketRef?: string;
  from?: Date;
  to?: Date;
  page?: number;
  pageSize?: number;
}): Promise<{
  errors: ErrorEventDTO[];
  total: number;
  page: number;
  pageSize: number;
  summary: ErrorSummary24hDTO;
}> {
  const db = getDb();
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 25)));

  const summaryPromise = getErrorSummary24h();

  const conditions = [];
  if (filters.source) {
    conditions.push(eq(errorEvents.source, filters.source));
  }
  if (filters.status !== undefined) {
    if (filters.status === '5xx') {
      conditions.push(and(gte(errorEvents.status, 500), lt(errorEvents.status, 600))!);
    } else if (filters.status === '4xx') {
      conditions.push(and(gte(errorEvents.status, 400), lt(errorEvents.status, 500))!);
    } else {
      conditions.push(eq(errorEvents.status, filters.status));
    }
  }
  if (filters.route) {
    conditions.push(ilike(errorEvents.route, `%${filters.route}%`));
  }
  if (filters.userId) {
    conditions.push(eq(errorEvents.linkedUserId, filters.userId));
  }
  if (filters.from) {
    conditions.push(gte(errorEvents.createdAt, filters.from));
  }
  if (filters.to) {
    conditions.push(lte(errorEvents.createdAt, filters.to));
  }
  if (filters.ticketRef) {
    const [ticket] = await db
      .select({ id: guestSupportThreads.id })
      .from(guestSupportThreads)
      .where(eq(guestSupportThreads.ref, filters.ticketRef))
      .limit(1);
    if (!ticket) {
      return {
        errors: [],
        total: 0,
        page,
        pageSize,
        summary: await summaryPromise,
      };
    }
    conditions.push(eq(errorEvents.linkedTicketId, ticket.id));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [totalRow, rows, summary] = await Promise.all([
    db.select({ value: count() }).from(errorEvents).where(whereClause),
    db
      .select()
      .from(errorEvents)
      .where(whereClause)
      .orderBy(desc(errorEvents.createdAt), desc(errorEvents.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    summaryPromise,
  ]);

  const total = Number(totalRow[0]?.value ?? 0);
  const ticketIds = Array.from(
    new Set(rows.map((r) => r.linkedTicketId).filter((id): id is string => Boolean(id)))
  );
  const ticketRefMap = new Map<string, string>();
  if (ticketIds.length > 0) {
    const ticketRows = await db
      .select({ id: guestSupportThreads.id, ref: guestSupportThreads.ref })
      .from(guestSupportThreads)
      .where(inArray(guestSupportThreads.id, ticketIds));
    for (const tr of ticketRows) {
      ticketRefMap.set(tr.id, tr.ref);
    }
  }

  return {
    errors: rows.map((r) => mapErrorEventRow(r, ticketRefMap)),
    total,
    page,
    pageSize,
    summary,
  };
}

export async function getAdminErrorById(id: string): Promise<ErrorEventDTO | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(errorEvents)
    .where(eq(errorEvents.id, id))
    .limit(1);
  if (!row) return null;

  const ticketRefMap = new Map<string, string>();
  if (row.linkedTicketId) {
    const [ticket] = await db
      .select({ id: guestSupportThreads.id, ref: guestSupportThreads.ref })
      .from(guestSupportThreads)
      .where(eq(guestSupportThreads.id, row.linkedTicketId))
      .limit(1);
    if (ticket) {
      ticketRefMap.set(ticket.id, ticket.ref);
    }
  }

  return mapErrorEventRow(row, ticketRefMap);
}

export async function updateErrorEventLinks(
  id: string,
  patch: {
    linkedTicketId?: string | null;
    linkedUserId?: string | null;
    redactedUserId?: string | null;
    userRole?: string | null;
  }
): Promise<ErrorEventDTO | null> {
  const db = getDb();
  const updateSet: Partial<typeof errorEvents.$inferInsert> = {};
  if (patch.linkedTicketId !== undefined) {
    updateSet.linkedTicketId = patch.linkedTicketId;
  }
  if (patch.linkedUserId !== undefined) {
    updateSet.linkedUserId = patch.linkedUserId;
  }
  if (patch.redactedUserId !== undefined) {
    updateSet.redactedUserId = patch.redactedUserId;
  }
  if (patch.userRole !== undefined) {
    updateSet.userRole = patch.userRole;
  }

  const [updated] = await db
    .update(errorEvents)
    .set(updateSet)
    .where(eq(errorEvents.id, id))
    .returning();
  if (!updated) return null;

  return getAdminErrorById(updated.id);
}

export async function listRecentErrorsForUser(
  userId: string,
  limit = 10
): Promise<UserRecentErrorDTO[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: errorEvents.id,
      createdAt: errorEvents.createdAt,
      route: errorEvents.route,
      status: errorEvents.status,
      errorCode: errorEvents.errorCode,
      summary: errorEvents.summary,
      source: errorEvents.source,
    })
    .from(errorEvents)
    .where(eq(errorEvents.linkedUserId, userId))
    .orderBy(desc(errorEvents.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    route: r.route,
    status: r.status,
    errorCode: r.errorCode ?? null,
    summary: r.summary,
    source: r.source === 'client' ? 'client' : 'server',
  }));
}

export async function listLinkedErrorsForTicket(
  ticketId: string,
  limit = 20
): Promise<TicketLinkedErrorDTO[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: errorEvents.id,
      createdAt: errorEvents.createdAt,
      route: errorEvents.route,
      status: errorEvents.status,
    })
    .from(errorEvents)
    .where(eq(errorEvents.linkedTicketId, ticketId))
    .orderBy(desc(errorEvents.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    route: r.route,
    status: r.status,
  }));
}

export async function cleanupOldErrorEvents(now: Date = new Date()): Promise<number> {
  const db = getDb();
  const cutoff = new Date(now.getTime() - ERROR_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const deleted = await db
    .delete(errorEvents)
    .where(lt(errorEvents.createdAt, cutoff))
    .returning({ id: errorEvents.id });
  return deleted.length;
}

let lastCleanupAtMs = 0;

export function runOpportunisticErrorRetention(now: Date = new Date()): void {
  const nowMs = now.getTime();
  if (nowMs - lastCleanupAtMs < ERROR_RETENTION_CHECK_INTERVAL_MS) {
    return;
  }
  lastCleanupAtMs = nowMs;
  void cleanupOldErrorEvents(now).catch(() => {
    console.error('Error event retention cleanup failed.');
  });
}

export function resetRetentionTimerForTest(): void {
  lastCleanupAtMs = 0;
}
