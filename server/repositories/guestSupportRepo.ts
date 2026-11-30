import { and, asc, count, desc, eq, gt, ilike, inArray, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { getDb } from '../db/client.ts';
import {
  guestSupportMessages,
  guestSupportReads,
  guestSupportThreads,
  supportEvents,
  supportInternalNotes,
  users,
} from '../db/schema.ts';
import { getActedByAdminStamp } from '../requestContext.ts';
import { hashGuestToken, safeHashEqual } from '../support/crypto.ts';
import * as errorEventsRepo from './errorEventsRepo.ts';
import {
  computeSlaState,
  guestVisibleStatus,
  PipelineStatus,
  SlaState,
  SUPPORT_SLA_HOURS,
  TicketPriority,
  TicketSource,
} from '../support/contracts.ts';

export type GuestStatus = 'open' | 'held' | 'resolved';

export interface LinkedUserSummary {
  id: string;
  name: string;
  email: string;
  role: string;
  nim: string | null;
  program: string | null;
}

export interface AssigneeSummary {
  id: string;
  name: string;
  email: string;
}

export interface AdminTicketMessageDTO {
  id: string;
  senderId: string | null;
  senderName: string;
  senderRole: string;
  body: string;
  createdAtLabel: string;
  createdAt: string;
  actedByAdminId: string | null;
  actedByAdminName: string | null;
}

export interface InternalNoteDTO {
  id: string;
  ticketId: string;
  authorId: string | null;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface AdminTicketSummaryDTO {
  id: string;
  ref: string;
  source: TicketSource;
  status: GuestStatus;
  pipelineStatus: PipelineStatus;
  priority: TicketPriority;
  category: string | null;
  subject: string | null;
  assigneeId: string | null;
  assignee: AssigneeSummary | null;
  linkedUserId: string | null;
  linkedUser: LinkedUserSummary | null;
  linkedByAdminId: string | null;
  slaDueAt: string | null;
  slaState: SlaState;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  unreadCount: number;
  messageCount: number;
  noteCount: number;
  lastMessagePreview: string | null;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminTicketDetailDTO extends AdminTicketSummaryDTO {
  verifiedBy: string | null;
  messages: AdminTicketMessageDTO[];
  internalNotes: InternalNoteDTO[];
  linkedErrors?: errorEventsRepo.TicketLinkedErrorDTO[];
}

export interface ReporterMessageDTO {
  id: string;
  sender: 'user' | 'support';
  senderName: string;
  body: string;
  createdAt: string;
}

export interface ReporterTicketDTO {
  id: string;
  ref: string;
  source: 'in_app';
  status: 'open' | 'resolved';
  pipelineStatus: PipelineStatus;
  category: string | null;
  subject: string | null;
  createdAt: string;
  updatedAt: string;
  messages?: ReporterMessageDTO[];
}

function defaultSlaDueAt(from: Date): Date {
  return new Date(from.getTime() + SUPPORT_SLA_HOURS * 60 * 60 * 1000);
}

export function isStaffSenderRole(role: string): boolean {
  return role === 'lecturer' || role === 'admin';
}

export async function findThreadByRef(ref: string) {
  const [row] = await getDb()
    .select()
    .from(guestSupportThreads)
    .where(eq(guestSupportThreads.ref, ref))
    .limit(1);
  return row ?? null;
}

export async function authenticateThread(ref: string, token: string) {
  const row = await findThreadByRef(ref);
  if (!row || !row.tokenHash || !safeHashEqual(row.tokenHash, hashGuestToken(token))) {
    return null;
  }
  return row;
}

export async function createThread(params: {
  ref: string;
  token: string;
  nimHash: string;
  ipHash: string;
  studentId: string | null;
  status: GuestStatus;
  category?: string | null;
  subject?: string | null;
}) {
  const now = new Date();
  const [row] = await getDb()
    .insert(guestSupportThreads)
    .values({
      id: `gst-${randomUUID()}`,
      ref: params.ref,
      tokenHash: hashGuestToken(params.token),
      nimHash: params.nimHash,
      ipHash: params.ipHash,
      studentId: params.studentId,
      linkedUserId: params.studentId,
      source: 'guest',
      status: params.status,
      pipelineStatus: params.status === 'resolved' ? 'selesai' : 'baru',
      category: params.category ?? null,
      subject: params.subject ?? null,
      priority: 'normal',
      slaDueAt: defaultSlaDueAt(now),
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return row;
}

export async function createInAppTicket(params: {
  authorId: string;
  authorName: string;
  authorRole: 'dosen' | 'mahasiswa';
  category: string;
  subject: string;
  body: string;
}): Promise<ReporterTicketDTO> {
  const db = getDb();
  const now = new Date();
  const threadId = `gst-${randomUUID()}`;
  const ref = `sup-${randomUUID()}`;
  const slaDueAt = defaultSlaDueAt(now);

  const thread = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(guestSupportThreads)
      .values({
        id: threadId,
        ref,
        tokenHash: null,
        nimHash: null,
        ipHash: null,
        studentId: params.authorRole === 'mahasiswa' ? params.authorId : null,
        linkedUserId: params.authorId,
        source: 'in_app',
        status: 'open',
        pipelineStatus: 'baru',
        category: params.category,
        subject: params.subject,
        priority: 'normal',
        slaDueAt,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const adminStamp = getActedByAdminStamp();
    await tx.insert(guestSupportMessages).values({
      id: `gsm-${randomUUID()}`,
      threadId: inserted.id,
      senderId: params.authorId,
      senderName: params.authorName,
      senderRole: params.authorRole,
      body: params.body,
      createdAtLabel: `Today, ${now.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })}`,
      actedByAdminId: adminStamp.actedByAdminId,
      actedByAdminName: adminStamp.actedByAdminName,
      createdAt: now,
      updatedAt: now,
    });

    return inserted;
  });

  const messages = await listMessages(thread.id);
  return toReporterTicket(thread, messages);
}

export async function countOpenThreads(nimHash: string) {
  return getDb()
    .select()
    .from(guestSupportThreads)
    .where(
      and(
        eq(guestSupportThreads.nimHash, nimHash),
        inArray(guestSupportThreads.status, ['open', 'held'])
      )
    );
}

export async function countRecentIpThreads(ipHash: string, since: Date) {
  const [row] = await getDb()
    .select({ value: count() })
    .from(guestSupportThreads)
    .where(
      and(
        eq(guestSupportThreads.ipHash, ipHash),
        inArray(guestSupportThreads.status, ['open', 'held']),
        gt(guestSupportThreads.createdAt, since)
      )
    );
  return Number(row?.value ?? 0);
}

export async function logUnknown(nimHash: string) {
  const now = new Date();
  await getDb().insert(supportEvents).values({
    id: `se-${randomUUID()}`,
    kind: 'chat_unknown_nim',
    nimHash,
    createdAt: now,
    updatedAt: now,
  });
}

export async function appendMessage(
  threadId: string,
  params: {
    senderId?: string | null;
    senderName: string;
    senderRole: 'guest' | 'lecturer' | 'dosen' | 'mahasiswa' | 'admin';
    body: string;
  }
) {
  const db = getDb();
  const now = new Date();
  const adminStamp = getActedByAdminStamp();
  const [message] = await db
    .insert(guestSupportMessages)
    .values({
      id: `gsm-${randomUUID()}`,
      threadId,
      senderId: params.senderId ?? null,
      senderName: params.senderName,
      senderRole: params.senderRole,
      body: params.body,
      createdAtLabel: `Today, ${now.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })}`,
      actedByAdminId: adminStamp.actedByAdminId,
      actedByAdminName: adminStamp.actedByAdminName,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  if (isStaffSenderRole(params.senderRole)) {
    await db
      .update(guestSupportThreads)
      .set({
        firstResponseAt: sql`COALESCE(${guestSupportThreads.firstResponseAt}, ${now})`,
        pipelineStatus: sql`CASE WHEN ${guestSupportThreads.pipelineStatus} IN ('baru', 'ditangani') THEN 'menunggu_pengguna' ELSE ${guestSupportThreads.pipelineStatus} END`,
        updatedAt: now,
      })
      .where(eq(guestSupportThreads.id, threadId));
  } else {
    await db
      .update(guestSupportThreads)
      .set({
        pipelineStatus: sql`CASE WHEN ${guestSupportThreads.pipelineStatus} = 'menunggu_pengguna' THEN 'ditangani' ELSE ${guestSupportThreads.pipelineStatus} END`,
        updatedAt: now,
      })
      .where(eq(guestSupportThreads.id, threadId));
  }

  return message;
}

export async function listMessages(threadId: string) {
  return getDb()
    .select()
    .from(guestSupportMessages)
    .where(eq(guestSupportMessages.threadId, threadId))
    .orderBy(asc(guestSupportMessages.createdAt));
}

export async function markRead(threadId: string, lecturerId: string, when = new Date()) {
  const db = getDb();
  await db
    .insert(guestSupportReads)
    .values({
      id: `gsr-${threadId}-${lecturerId}`,
      threadId,
      lecturerId,
      lastReadAt: when,
      createdAt: when,
      updatedAt: when,
    })
    .onConflictDoUpdate({
      target: [guestSupportReads.threadId, guestSupportReads.lecturerId],
      set: { lastReadAt: when, updatedAt: when },
    });
}

export async function listLecturerThreads(studentIds: string[]) {
  if (!studentIds.length) return [];
  return getDb()
    .select()
    .from(guestSupportThreads)
    .where(inArray(guestSupportThreads.studentId, studentIds))
    .orderBy(desc(guestSupportThreads.updatedAt));
}

export async function listAllThreads() {
  return getDb()
    .select()
    .from(guestSupportThreads)
    .orderBy(desc(guestSupportThreads.updatedAt));
}

export async function getReadAt(threadId: string, lecturerId: string) {
  const [row] = await getDb()
    .select()
    .from(guestSupportReads)
    .where(
      and(
        eq(guestSupportReads.threadId, threadId),
        eq(guestSupportReads.lecturerId, lecturerId)
      )
    )
    .limit(1);
  return row?.lastReadAt ?? new Date(0);
}

export async function updateStatus(threadId: string, status: GuestStatus, verifiedBy?: string) {
  const db = getDb();
  const now = new Date();
  const [existing] = await db
    .select()
    .from(guestSupportThreads)
    .where(eq(guestSupportThreads.id, threadId))
    .limit(1);
  if (!existing) return null;

  let nextPipeline = existing.pipelineStatus as PipelineStatus;
  let nextResolvedAt = existing.resolvedAt;
  if (status === 'resolved') {
    nextPipeline = 'selesai';
    nextResolvedAt = existing.resolvedAt ?? now;
  } else if (status === 'held') {
    if (nextPipeline === 'baru' || nextPipeline === 'selesai') {
      nextPipeline = 'ditangani';
    }
    nextResolvedAt = null;
  } else if (status === 'open') {
    if (nextPipeline === 'selesai') {
      nextPipeline = 'ditangani';
    }
    nextResolvedAt = null;
  }

  const [row] = await db
    .update(guestSupportThreads)
    .set({
      status,
      pipelineStatus: nextPipeline,
      resolvedAt: nextResolvedAt,
      ...(verifiedBy ? { verifiedBy } : {}),
      updatedAt: now,
    })
    .where(eq(guestSupportThreads.id, threadId))
    .returning();
  return row;
}

function mapUserSummary(row: typeof users.$inferSelect): LinkedUserSummary {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    nim: row.nim ?? null,
    program: row.major ?? null,
  };
}

function mapAssigneeSummary(row: typeof users.$inferSelect): AssigneeSummary {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
  };
}

async function hydrateAdminTicketSummaries(
  threads: Array<typeof guestSupportThreads.$inferSelect>,
  adminId?: string
): Promise<AdminTicketSummaryDTO[]> {
  if (threads.length === 0) return [];
  const db = getDb();
  const threadIds = threads.map((t) => t.id);

  const userIds = Array.from(
    new Set(
      threads
        .flatMap((t) => [t.assigneeId, t.linkedUserId ?? t.studentId])
        .filter((v): v is string => Boolean(v))
    )
  );

  const [userRows, msgRows, noteCountRows, readRows] = await Promise.all([
    userIds.length > 0
      ? db.select().from(users).where(inArray(users.id, userIds))
      : Promise.resolve([]),
    db
      .select()
      .from(guestSupportMessages)
      .where(inArray(guestSupportMessages.threadId, threadIds))
      .orderBy(asc(guestSupportMessages.createdAt)),
    db
      .select({
        ticketId: supportInternalNotes.ticketId,
        total: count(),
      })
      .from(supportInternalNotes)
      .where(inArray(supportInternalNotes.ticketId, threadIds))
      .groupBy(supportInternalNotes.ticketId),
    adminId
      ? db
          .select()
          .from(guestSupportReads)
          .where(
            and(
              inArray(guestSupportReads.threadId, threadIds),
              eq(guestSupportReads.lecturerId, adminId)
            )
          )
      : Promise.resolve([]),
  ]);

  const userMap = new Map(userRows.map((u) => [u.id, u]));
  const noteCountMap = new Map(noteCountRows.map((r) => [r.ticketId, Number(r.total)]));
  const readAtMap = new Map(readRows.map((r) => [r.threadId, r.lastReadAt]));

  const msgByThread = new Map<string, Array<typeof guestSupportMessages.$inferSelect>>();
  for (const m of msgRows) {
    const arr = msgByThread.get(m.threadId);
    if (arr) arr.push(m);
    else msgByThread.set(m.threadId, [m]);
  }

  const now = new Date();
  return threads.map((t) => {
    const msgs = msgByThread.get(t.id) ?? [];
    const lastMsg = msgs.length > 0 ? msgs[msgs.length - 1] : null;
    const readAt = readAtMap.get(t.id) ?? new Date(0);
    const unreadCount = msgs.filter(
      (m) => !isStaffSenderRole(m.senderRole) && m.createdAt > readAt
    ).length;

    const assigneeRow = t.assigneeId ? userMap.get(t.assigneeId) : undefined;
    const linkedId = t.linkedUserId ?? null;
    const linkedRow = linkedId ? userMap.get(linkedId) : undefined;

    return {
      id: t.id,
      ref: t.ref,
      source: (t.source === 'in_app' ? 'in_app' : 'guest') as TicketSource,
      status: t.status as GuestStatus,
      pipelineStatus: t.pipelineStatus as PipelineStatus,
      priority: (t.priority ?? 'normal') as TicketPriority,
      category: t.category ?? null,
      subject: t.subject ?? null,
      assigneeId: t.assigneeId ?? null,
      assignee: assigneeRow ? mapAssigneeSummary(assigneeRow) : null,
      linkedUserId: linkedId,
      linkedUser: linkedRow ? mapUserSummary(linkedRow) : null,
      linkedByAdminId: t.linkedByAdminId ?? null,
      slaDueAt: t.slaDueAt ? t.slaDueAt.toISOString() : null,
      slaState: computeSlaState(t.slaDueAt, t.pipelineStatus, now),
      firstResponseAt: t.firstResponseAt ? t.firstResponseAt.toISOString() : null,
      resolvedAt: t.resolvedAt ? t.resolvedAt.toISOString() : null,
      unreadCount,
      messageCount: msgs.length,
      noteCount: noteCountMap.get(t.id) ?? 0,
      lastMessagePreview: lastMsg ? lastMsg.body.slice(0, 140) : null,
      lastMessageAt: lastMsg ? lastMsg.createdAt.toISOString() : null,
      createdAt: t.createdAt.toISOString(),
      updatedAt: t.updatedAt.toISOString(),
    };
  });
}

export async function listAdminTickets(filters: {
  status?: PipelineStatus;
  assignee?: string;
  source?: TicketSource;
  query?: string;
  page?: number;
  pageSize?: number;
  adminId?: string;
}): Promise<{
  tickets: AdminTicketSummaryDTO[];
  total: number;
  page: number;
  pageSize: number;
  countsByStatus: Record<PipelineStatus, number>;
}> {
  const db = getDb();
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 25)));

  const baseConditions = [];
  if (filters.source) {
    baseConditions.push(eq(guestSupportThreads.source, filters.source));
  }
  if (filters.assignee) {
    if (filters.assignee === 'unassigned') {
      baseConditions.push(sql`${guestSupportThreads.assigneeId} IS NULL`);
    } else {
      baseConditions.push(eq(guestSupportThreads.assigneeId, filters.assignee));
    }
  }

  let matchingQueryUserIds: string[] | null = null;
  const cleanQuery = filters.query?.trim();
  if (cleanQuery) {
    const pattern = `%${cleanQuery}%`;
    const matchedUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(
        or(
          ilike(users.name, pattern),
          ilike(users.email, pattern),
          ilike(users.nim, pattern)
        )
      );
    matchingQueryUserIds = matchedUsers.map((u) => u.id);
    const queryOr = [
      ilike(guestSupportThreads.ref, pattern),
      ilike(guestSupportThreads.subject, pattern),
      ilike(guestSupportThreads.category, pattern),
    ];
    if (matchingQueryUserIds.length > 0) {
      queryOr.push(inArray(guestSupportThreads.linkedUserId, matchingQueryUserIds));
    }
    baseConditions.push(or(...queryOr)!);
  }

  const baseWhere = baseConditions.length > 0 ? and(...baseConditions) : undefined;
  const countRows = await db
    .select({
      pipelineStatus: guestSupportThreads.pipelineStatus,
      total: count(),
    })
    .from(guestSupportThreads)
    .where(baseWhere)
    .groupBy(guestSupportThreads.pipelineStatus);

  const countsByStatus: Record<PipelineStatus, number> = {
    baru: 0,
    ditangani: 0,
    menunggu_pengguna: 0,
    selesai: 0,
  };
  for (const r of countRows) {
    if (r.pipelineStatus in countsByStatus) {
      countsByStatus[r.pipelineStatus as PipelineStatus] = Number(r.total);
    }
  }

  const listConditions = [...baseConditions];
  if (filters.status) {
    listConditions.push(eq(guestSupportThreads.pipelineStatus, filters.status));
  }
  const listWhere = listConditions.length > 0 ? and(...listConditions) : undefined;

  const [totalRow] = await db
    .select({ value: count() })
    .from(guestSupportThreads)
    .where(listWhere);
  const total = Number(totalRow?.value ?? 0);

  const threadRows = await db
    .select()
    .from(guestSupportThreads)
    .where(listWhere)
    .orderBy(desc(guestSupportThreads.updatedAt), desc(guestSupportThreads.createdAt))
    .limit(pageSize)
    .offset((page - 1) * pageSize);

  const tickets = await hydrateAdminTicketSummaries(threadRows, filters.adminId);
  return { tickets, total, page, pageSize, countsByStatus };
}

export async function getAdminTicketDetail(
  ref: string,
  adminId?: string
): Promise<AdminTicketDetailDTO | null> {
  const thread = await findThreadByRef(ref);
  if (!thread) return null;
  const db = getDb();

  const [summaries, msgRows, noteRows, linkedErrors] = await Promise.all([
    hydrateAdminTicketSummaries([thread], adminId),
    listMessages(thread.id),
    db
      .select()
      .from(supportInternalNotes)
      .where(eq(supportInternalNotes.ticketId, thread.id))
      .orderBy(asc(supportInternalNotes.createdAt)),
    errorEventsRepo.listLinkedErrorsForTicket(thread.id, 20),
  ]);

  const summary = summaries[0];
  return {
    ...summary,
    verifiedBy: thread.verifiedBy ?? null,
    messages: msgRows.map((m) => ({
      id: m.id,
      senderId: m.senderId ?? null,
      senderName: m.senderName,
      senderRole: m.senderRole,
      body: m.body,
      createdAtLabel: m.createdAtLabel,
      createdAt: m.createdAt.toISOString(),
      actedByAdminId: m.actedByAdminId ?? null,
      actedByAdminName: m.actedByAdminName ?? null,
    })),
    internalNotes: noteRows.map((n) => ({
      id: n.id,
      ticketId: n.ticketId,
      authorId: n.authorId ?? null,
      authorName: n.authorName,
      body: n.body,
      createdAt: n.createdAt.toISOString(),
    })),
    linkedErrors,
  };
}

export async function updateTicketPipeline(
  ref: string,
  patch: {
    pipelineStatus?: PipelineStatus;
    assigneeId?: string | null;
    category?: string | null;
    subject?: string | null;
    priority?: TicketPriority;
  },
  adminId?: string
): Promise<AdminTicketDetailDTO | null> {
  const db = getDb();
  const existing = await findThreadByRef(ref);
  if (!existing) return null;

  const now = new Date();
  const updateSet: Partial<typeof guestSupportThreads.$inferInsert> = {
    updatedAt: now,
  };

  if (patch.pipelineStatus !== undefined) {
    updateSet.pipelineStatus = patch.pipelineStatus;
    if (patch.pipelineStatus === 'selesai') {
      updateSet.status = 'resolved';
      updateSet.resolvedAt = existing.resolvedAt ?? now;
    } else {
      if (existing.status === 'resolved') {
        updateSet.status = 'open';
      }
      updateSet.resolvedAt = null;
    }
  }
  if (patch.assigneeId !== undefined) {
    updateSet.assigneeId = patch.assigneeId;
  }
  if (patch.category !== undefined) {
    updateSet.category = patch.category;
  }
  if (patch.subject !== undefined) {
    updateSet.subject = patch.subject;
  }
  if (patch.priority !== undefined) {
    updateSet.priority = patch.priority;
  }

  await db
    .update(guestSupportThreads)
    .set(updateSet)
    .where(eq(guestSupportThreads.id, existing.id));

  return getAdminTicketDetail(ref, adminId);
}

export async function addInternalNote(
  ticketId: string,
  params: {
    authorId: string;
    authorName: string;
    body: string;
  }
): Promise<InternalNoteDTO> {
  const db = getDb();
  const now = new Date();
  const [note] = await db
    .insert(supportInternalNotes)
    .values({
      id: `sin-${randomUUID()}`,
      ticketId,
      authorId: params.authorId,
      authorName: params.authorName,
      body: params.body,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  await db
    .update(guestSupportThreads)
    .set({ updatedAt: now })
    .where(eq(guestSupportThreads.id, ticketId));

  return {
    id: note.id,
    ticketId: note.ticketId,
    authorId: note.authorId ?? null,
    authorName: note.authorName,
    body: note.body,
    createdAt: note.createdAt.toISOString(),
  };
}

export async function linkTicketUser(
  ref: string,
  userId: string | null,
  adminId: string
): Promise<AdminTicketDetailDTO | null> {
  const db = getDb();
  const existing = await findThreadByRef(ref);
  if (!existing) return null;

  const now = new Date();
  await db
    .update(guestSupportThreads)
    .set({
      linkedUserId: userId,
      linkedByAdminId: userId ? adminId : null,
      ...(userId && existing.source === 'guest' ? { studentId: userId } : userId === null && existing.source === 'guest' ? { studentId: null } : {}),
      updatedAt: now,
    })
    .where(eq(guestSupportThreads.id, existing.id));

  return getAdminTicketDetail(ref, adminId);
}

function toReporterTicket(
  thread: typeof guestSupportThreads.$inferSelect,
  messages?: Array<typeof guestSupportMessages.$inferSelect>
): ReporterTicketDTO {
  return {
    id: thread.id,
    ref: thread.ref,
    source: 'in_app',
    status: guestVisibleStatus(
      thread.status as GuestStatus,
      thread.pipelineStatus as PipelineStatus
    ),
    pipelineStatus: thread.pipelineStatus as PipelineStatus,
    category: thread.category ?? null,
    subject: thread.subject ?? null,
    createdAt: thread.createdAt.toISOString(),
    updatedAt: thread.updatedAt.toISOString(),
    ...(messages
      ? {
          messages: messages.map((m) => ({
            id: m.id,
            sender: isStaffSenderRole(m.senderRole) ? 'support' : 'user',
            senderName: isStaffSenderRole(m.senderRole) ? m.senderName : m.senderName,
            body: m.body,
            createdAt: m.createdAt.toISOString(),
          })),
        }
      : {}),
  };
}

export async function listMyTickets(userId: string): Promise<ReporterTicketDTO[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(guestSupportThreads)
    .where(
      and(
        eq(guestSupportThreads.source, 'in_app'),
        eq(guestSupportThreads.linkedUserId, userId)
      )
    )
    .orderBy(desc(guestSupportThreads.updatedAt));
  return rows.map((r) => toReporterTicket(r));
}

export async function getMyTicketDetail(
  ref: string,
  userId: string
): Promise<{ status: 'ok'; ticket: ReporterTicketDTO } | { status: 'not_found' | 'forbidden' }> {
  const thread = await findThreadByRef(ref);
  if (!thread) return { status: 'not_found' };
  if (thread.source !== 'in_app' || thread.linkedUserId !== userId) {
    return { status: 'forbidden' };
  }
  const messages = await listMessages(thread.id);
  return { status: 'ok', ticket: toReporterTicket(thread, messages) };
}

export async function getAdminSupportSummary(adminId: string): Promise<{
  openTickets: number;
  unreadMessages: number;
  countsByStatus: Record<PipelineStatus, number>;
  breachedSlaCount: number;
  warningSlaCount: number;
}> {
  const db = getDb();
  const threads = await db.select().from(guestSupportThreads);
  const now = new Date();

  const countsByStatus: Record<PipelineStatus, number> = {
    baru: 0,
    ditangani: 0,
    menunggu_pengguna: 0,
    selesai: 0,
  };
  let openTickets = 0;
  let breachedSlaCount = 0;
  let warningSlaCount = 0;

  for (const t of threads) {
    const ps = t.pipelineStatus as PipelineStatus;
    if (ps in countsByStatus) countsByStatus[ps] += 1;
    if (ps !== 'selesai') {
      openTickets += 1;
      const sla = computeSlaState(t.slaDueAt, ps, now);
      if (sla === 'breached') breachedSlaCount += 1;
      else if (sla === 'warning') warningSlaCount += 1;
    }
  }

  const openThreadIds = threads.filter((t) => t.pipelineStatus !== 'selesai').map((t) => t.id);
  let unreadMessages = 0;
  if (openThreadIds.length > 0) {
    const [msgs, reads] = await Promise.all([
      db
        .select()
        .from(guestSupportMessages)
        .where(inArray(guestSupportMessages.threadId, openThreadIds)),
      db
        .select()
        .from(guestSupportReads)
        .where(
          and(
            inArray(guestSupportReads.threadId, openThreadIds),
            eq(guestSupportReads.lecturerId, adminId)
          )
        ),
    ]);
    const readMap = new Map(reads.map((r) => [r.threadId, r.lastReadAt]));
    for (const m of msgs) {
      if (!isStaffSenderRole(m.senderRole)) {
        const readAt = readMap.get(m.threadId) ?? new Date(0);
        if (m.createdAt > readAt) unreadMessages += 1;
      }
    }
  }

  return {
    openTickets,
    unreadMessages,
    countsByStatus,
    breachedSlaCount,
    warningSlaCount,
  };
}
