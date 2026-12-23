import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { chatMessages, chatThreadReads, chatThreads, courses, enrollments } from '../db/schema.ts';
import { getActedByAdminStamp } from '../requestContext.ts';
import { appendAudit } from './auditRepo.ts';
import { listAllUsers, listUsersByRole, ServerUser, ServerUserRole } from './usersRepo.ts';

export type ChatThreadKind = 'course' | 'dm' | 'guest';

export interface ChatAttachment {
  name: string;
  mimeType: string;
  sizeLabel: string;
  dataUrl: string;
}

export const ALLOWED_REACTION_EMOJIS = ['👍', '❤️', '👏', '😂', '🎉', '🙏'] as const;
const ALLOWED_REACTION_SET = new Set<string>(ALLOWED_REACTION_EMOJIS);

export interface ChatMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  senderRole: ServerUserRole | 'guest';
  body: string;
  attachment?: ChatAttachment;
  reactions: Record<string, string[]>;
  createdAt: string;
  createdAtMs: number;
}

export interface ChatThread {
  id: string;
  kind: ChatThreadKind;
  title: string;
  subtitle?: string;
  courseId?: string;
  courseCode?: string;
  studentId?: string;
  studentNim?: string;
  participantIds: string[];
  updatedAt: string;
  updatedAtMs: number;
  messages: ChatMessage[];
  unreadByUser: Record<string, number>;
  readReceipts: Record<string, number>;
  unreadByGuest: number;
}

const ALLOWED_ATTACHMENT_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
]);

const MAX_ATTACHMENT_DATAURL_LEN = 7_000_000; // ~5 MB binary file in base64

export function formatChatTimeNow(): string {
  const t = new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `Today, ${t}`;
}

export function validateChatAttachment(raw: unknown): ChatAttachment | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const candidate = raw as Partial<ChatAttachment>;
  const name = String(candidate.name ?? '').trim().slice(0, 120);
  const mimeType = String(candidate.mimeType ?? '').trim().toLowerCase();
  const sizeLabel = String(candidate.sizeLabel ?? '').trim().slice(0, 24);
  const dataUrl = String(candidate.dataUrl ?? '');

  if (!name || !ALLOWED_ATTACHMENT_MIMES.has(mimeType)) {
    throw new Error('Unsupported attachment type. Use PNG, JPG, WebP, GIF, PDF, TXT, or CSV.');
  }
  if (dataUrl.length > MAX_ATTACHMENT_DATAURL_LEN) {
    throw new Error('Attachment exceeds the 5 MB size limit.');
  }
  const expectedPrefix = `data:${mimeType};base64,`;
  if (!dataUrl.startsWith(expectedPrefix)) {
    throw new Error('Invalid attachment payload.');
  }

  return {
    name,
    mimeType,
    sizeLabel: sizeLabel || 'File',
    dataUrl,
  };
}

/**
 * Who may see a thread, as a set of user ids.
 * - course: the course's lecturer and its actively enrolled students (nobody else).
 * - dm: the participants only.
 * - guest: nobody here; guest support is served by guestSupportRepo and the admin board.
 */
export async function resolveThreadAudience(
  thread: Pick<ChatThread, 'kind' | 'courseId' | 'studentId' | 'participantIds'>
): Promise<ReadonlySet<string>> {
  if (thread.kind === 'course') {
    if (!thread.courseId) return new Set();
    const db = getDb();
    const [course] = await db
      .select({ lecturerId: courses.lecturerId })
      .from(courses)
      .where(eq(courses.id, thread.courseId))
      .limit(1);
    if (!course) return new Set();
    const rows = await db
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(and(eq(enrollments.courseId, thread.courseId), eq(enrollments.status, 'active')));
    return new Set([course.lecturerId, ...rows.map((r) => r.studentId)]);
  }
  if (thread.kind === 'dm') {
    return new Set([...(thread.participantIds ?? []), ...(thread.studentId ? [thread.studentId] : [])]);
  }
  return new Set();
}

/**
 * People this user may start a chat with: lecturers of the student's active courses, or students in
 * the lecturer's own courses, plus anyone they already share a direct conversation with.
 */
export async function listChatContactIds(user: Pick<ServerUser, 'id' | 'role'>): Promise<ReadonlySet<string>> {
  if (user.role !== 'dosen' && user.role !== 'mahasiswa') return new Set();
  const db = getDb();
  const [related, dmRows] = await Promise.all([
    db
      .select({ lecturerId: courses.lecturerId, studentId: enrollments.studentId })
      .from(enrollments)
      .innerJoin(courses, eq(courses.id, enrollments.courseId))
      .where(
        and(
          eq(enrollments.status, 'active'),
          user.role === 'dosen' ? eq(courses.lecturerId, user.id) : eq(enrollments.studentId, user.id)
        )
      ),
    db
      .select({ participantIds: chatThreads.participantIds, studentId: chatThreads.studentId })
      .from(chatThreads)
      .where(
        and(
          eq(chatThreads.kind, 'dm'),
          or(
            eq(chatThreads.studentId, user.id),
            sql`${chatThreads.participantIds} @> ${JSON.stringify([user.id])}::jsonb`
          )
        )
      ),
  ]);
  const ids = new Set(related.map((r) => (user.role === 'dosen' ? r.studentId : r.lecturerId)));
  for (const row of dmRows) {
    for (const id of (row.participantIds as string[] | null) ?? []) ids.add(id);
    if (row.studentId) ids.add(row.studentId);
  }
  ids.delete(user.id);
  return ids;
}

export function isInThreadAudience(user: ServerUser, audience: ReadonlySet<string>): boolean {
  if (user.role !== 'dosen' && user.role !== 'mahasiswa') return false;
  return audience.has(user.id);
}

export async function canUserAccessThread(user: ServerUser, thread: ChatThread): Promise<boolean> {
  if (user.role !== 'dosen' && user.role !== 'mahasiswa') return false;
  return isInThreadAudience(user, await resolveThreadAudience(thread));
}

export function serializeThreadForUser(
  thread: ChatThread,
  user: ServerUser,
  usersById?: Map<string, ServerUser>
) {
  let displayTitle = thread.title;
  let displaySubtitle = thread.subtitle ?? '';

  if (thread.kind === 'dm' && user.role === 'mahasiswa') {
    const otherLecturer = thread.participantIds
      .map((id) => usersById?.get(id))
      .find((u) => u && u.role === 'dosen');
    displayTitle = otherLecturer?.name ?? 'Dr. Elena Rostova';
    displaySubtitle = 'Lecturer · Direct Message';
  }

  return {
    id: thread.id,
    kind: thread.kind,
    title: displayTitle,
    subtitle: displaySubtitle,
    courseId: thread.courseId,
    courseCode: thread.courseCode,
    studentId: thread.studentId,
    studentNim: thread.studentNim,
    participantIds: thread.participantIds,
    updatedAt: thread.updatedAt,
    updatedAtMs: thread.updatedAtMs,
    messages: thread.messages,
    unreadCount: thread.unreadByUser[user.id] ?? 0,
    readReceipts: thread.readReceipts,
  };
}

function sanitizeReactionsMap(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string[]> = {};
  for (const [emoji, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!ALLOWED_REACTION_SET.has(emoji) || !Array.isArray(list)) continue;
    const uniqueUsers = Array.from(new Set(list.filter((id): id is string => typeof id === 'string' && id.length > 0)));
    if (uniqueUsers.length > 0) {
      result[emoji] = uniqueUsers;
    }
  }
  return result;
}

async function hydrateThreads(rows: (typeof chatThreads.$inferSelect)[]): Promise<ChatThread[]> {
  if (rows.length === 0) return [];
  const db = getDb();
  const threadIds = rows.map((r) => r.id);

  const [msgRows, readRows] = await Promise.all([
    db
      .select()
      .from(chatMessages)
      .where(inArray(chatMessages.threadId, threadIds))
      .orderBy(asc(chatMessages.createdAt)),
    db.select().from(chatThreadReads).where(inArray(chatThreadReads.threadId, threadIds)),
  ]);

  const msgsByThread: Record<string, ChatMessage[]> = {};
  for (const m of msgRows) {
    if (!msgsByThread[m.threadId]) msgsByThread[m.threadId] = [];
    msgsByThread[m.threadId].push({
      id: m.id,
      threadId: m.threadId,
      senderId: m.senderId,
      senderName: m.senderName,
      senderRole: m.senderRole as ChatMessage['senderRole'],
      body: m.body,
      attachment: (m.attachment as ChatAttachment | null) ?? undefined,
      reactions: sanitizeReactionsMap(m.reactions),
      createdAt: m.createdAtLabel,
      createdAtMs: m.createdAt instanceof Date ? m.createdAt.getTime() : Date.now(),
    });
  }

  const readsByThread: Record<string, Record<string, number>> = {};
  const receiptsByThread: Record<string, Record<string, number>> = {};
  for (const r of readRows) {
    if (!readsByThread[r.threadId]) readsByThread[r.threadId] = {};
    if (!receiptsByThread[r.threadId]) receiptsByThread[r.threadId] = {};
    readsByThread[r.threadId][r.userId] = r.unreadCount;
    const persistedReadMs = typeof r.lastReadAtMs === 'number' ? r.lastReadAtMs : Number(r.lastReadAtMs ?? 0);
    if (persistedReadMs > 0) {
      receiptsByThread[r.threadId][r.userId] = persistedReadMs;
    } else if (r.unreadCount === 0 && r.updatedAt instanceof Date) {
      receiptsByThread[r.threadId][r.userId] = r.updatedAt.getTime();
    }
  }

  return rows.map((t) => ({
    id: t.id,
    kind: t.kind as ChatThreadKind,
    title: t.title,
    subtitle: t.subtitle ?? undefined,
    courseId: t.courseId ?? undefined,
    courseCode: t.courseCode ?? undefined,
    studentId: t.studentId ?? undefined,
    studentNim: t.studentNim ?? undefined,
    participantIds: (t.participantIds as string[]) ?? [],
    updatedAt: t.updatedAtLabel,
    updatedAtMs: t.updatedAtMs,
    messages: msgsByThread[t.id] ?? [],
    unreadByUser: readsByThread[t.id] ?? {},
    readReceipts: receiptsByThread[t.id] ?? {},
    unreadByGuest: t.unreadByGuest,
  }));
}

export async function listAccessibleThreadsForUser(user: ServerUser): Promise<ChatThread[]> {
  if (user.role !== 'dosen' && user.role !== 'mahasiswa') return [];
  const db = getDb();
  // Same rule as resolveThreadAudience, applied in SQL so other people's messages are never loaded.
  const taught = db.select({ id: courses.id }).from(courses).where(eq(courses.lecturerId, user.id));
  const joined = db
    .select({ id: enrollments.courseId })
    .from(enrollments)
    .where(and(eq(enrollments.studentId, user.id), eq(enrollments.status, 'active')));
  const rows = await db
    .select()
    .from(chatThreads)
    .where(
      or(
        and(eq(chatThreads.kind, 'course'), or(inArray(chatThreads.courseId, taught), inArray(chatThreads.courseId, joined))),
        and(
          eq(chatThreads.kind, 'dm'),
          or(eq(chatThreads.studentId, user.id), sql`${chatThreads.participantIds} @> ${JSON.stringify([user.id])}::jsonb`)
        )
      )
    )
    .orderBy(desc(chatThreads.updatedAtMs));
  return hydrateThreads(rows);
}

export async function findChatThreadById(threadId: string): Promise<ChatThread | null> {
  const db = getDb();
  const [row] = await db.select().from(chatThreads).where(eq(chatThreads.id, threadId)).limit(1);
  if (!row) return null;
  const [hydrated] = await hydrateThreads([row]);
  return hydrated ?? null;
}

export async function findGuestThreadByStudentId(studentId: string): Promise<ChatThread | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(chatThreads)
    .where(and(eq(chatThreads.kind, 'guest'), eq(chatThreads.studentId, studentId)))
    .limit(1);
  if (!row) return null;
  const [hydrated] = await hydrateThreads([row]);
  return hydrated ?? null;
}

export async function getOrCreateDmThread(
  requester: ServerUser,
  target: ServerUser,
  courseId?: string,
  courseCode?: string
): Promise<{ thread: ChatThread; created: boolean }> {
  const student = requester.role === 'mahasiswa' ? requester : target;
  const lecturer = requester.role === 'dosen' ? requester : target;

  const db = getDb();
  const dmRows = await db
    .select()
    .from(chatThreads)
    .where(and(eq(chatThreads.kind, 'dm'), eq(chatThreads.studentId, student.id)));

  const existingRow = dmRows.find((r) =>
    ((r.participantIds as string[]) ?? []).includes(lecturer.id)
  );
  if (existingRow) {
    const [hydrated] = await hydrateThreads([existingRow]);
    return { thread: hydrated, created: false };
  }

  const now = new Date();
  const nowMs = now.getTime();
  const id = `chat-dm-${student.id}-${lecturer.id}`;
  const label = formatChatTimeNow();

  await db
    .insert(chatThreads)
    .values({
      id,
      kind: 'dm',
      title: student.name,
      subtitle: `NIM ${student.nim ?? 'Student'}${courseCode ? ` · ${courseCode}` : ''}`,
      courseId: courseId ?? null,
      courseCode: courseCode ?? null,
      studentId: student.id,
      studentNim: student.nim ?? null,
      participantIds: [lecturer.id, student.id],
      updatedAtLabel: label,
      updatedAtMs: nowMs,
      unreadByGuest: 0,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  const thread = (await findChatThreadById(id))!;
  return { thread, created: true };
}

export async function getOrCreateGuestThread(
  student: ServerUser
): Promise<{ thread: ChatThread; created: boolean }> {
  const existing = await findGuestThreadByStudentId(student.id);
  if (existing) return { thread: existing, created: false };

  const lecturers = await listUsersByRole('dosen');
  const lecturerIds = lecturers.map((l) => l.id);

  const db = getDb();
  const now = new Date();
  const id = `chat-guest-${student.id}`;

  await db
    .insert(chatThreads)
    .values({
      id,
      kind: 'guest',
      title: `${student.name} (Login Help)`,
      subtitle: `Guest · NIM ${student.nim ?? ''}`,
      courseId: null,
      studentId: student.id,
      studentNim: student.nim ?? null,
      participantIds: [...lecturerIds, student.id],
      updatedAtLabel: formatChatTimeNow(),
      updatedAtMs: now.getTime(),
      unreadByGuest: 0,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  const thread = (await findChatThreadById(id))!;
  return { thread, created: true };
}

export async function appendChatMessage(
  thread: ChatThread,
  params: {
    senderId: string;
    senderName: string;
    senderRole: ServerUserRole | 'guest';
    body: string;
    attachment?: ChatAttachment;
  }
): Promise<{ message: ChatMessage; thread: ChatThread }> {
  const db = getDb();
  const now = new Date();
  const nowLabel = formatChatTimeNow();
  const msgId = `cm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const allUsers = await listAllUsers();
  const audience = await resolveThreadAudience(thread);
  const adminStamp = getActedByAdminStamp();

  await db.transaction(async (tx) => {
    await tx.insert(chatMessages).values({
      id: msgId,
      threadId: thread.id,
      senderId: params.senderId,
      senderName: params.senderName,
      senderRole: params.senderRole,
      body: params.body,
      attachment: params.attachment ?? null,
      createdAtLabel: nowLabel,
      actedByAdminId: adminStamp.actedByAdminId,
      actedByAdminName: adminStamp.actedByAdminName,
      createdAt: now,
      updatedAt: now,
    });

    if (adminStamp.actedByAdminId) {
      await appendAudit(
        {
          category: 'support',
          actorId: params.senderId,
          actorName: params.senderName,
          actorRole: params.senderRole,
          action: 'Sent Chat Message',
          target: thread.title,
          targetId: msgId,
          courseId: thread.courseId ?? null,
          details: `Sent message in chat thread ${thread.id}.`,
        },
        tx
      );
    }

    await tx
      .update(chatThreads)
      .set({
        updatedAtLabel: nowLabel,
        updatedAtMs: now.getTime(),
        unreadByGuest:
          thread.kind === 'guest' && params.senderRole === 'dosen'
            ? thread.unreadByGuest + 1
            : thread.unreadByGuest,
        updatedAt: now,
      })
      .where(eq(chatThreads.id, thread.id));

    for (const u of allUsers) {
      if (!isInThreadAudience(u, audience)) continue;
      if (u.id === params.senderId) {
        await tx
          .insert(chatThreadReads)
          .values({
            id: `ctr-${thread.id}-${u.id}`,
            threadId: thread.id,
            userId: u.id,
            unreadCount: 0,
            lastReadAtMs: now.getTime(),
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [chatThreadReads.threadId, chatThreadReads.userId],
            set: { unreadCount: 0, lastReadAtMs: now.getTime(), updatedAt: now },
          });
      } else {
        const nextCount = (thread.unreadByUser[u.id] ?? 0) + 1;
        await tx
          .insert(chatThreadReads)
          .values({
            id: `ctr-${thread.id}-${u.id}`,
            threadId: thread.id,
            userId: u.id,
            unreadCount: nextCount,
            lastReadAtMs: thread.readReceipts[u.id] ?? 0,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [chatThreadReads.threadId, chatThreadReads.userId],
            set: { unreadCount: nextCount, updatedAt: now },
          });
      }
    }
  });

  const refreshed = (await findChatThreadById(thread.id))!;
  const message: ChatMessage = {
    id: msgId,
    threadId: thread.id,
    senderId: params.senderId,
    senderName: params.senderName,
    senderRole: params.senderRole,
    body: params.body,
    attachment: params.attachment,
    reactions: {},
    createdAt: nowLabel,
    createdAtMs: now.getTime(),
  };

  return { message, thread: refreshed };
}

export async function markChatThreadReadForUser(
  threadId: string,
  userId: string
): Promise<number> {
  const db = getDb();
  const now = new Date();
  const lastReadAtMs = now.getTime();
  await db
    .insert(chatThreadReads)
    .values({
      id: `ctr-${threadId}-${userId}`,
      threadId,
      userId,
      unreadCount: 0,
      lastReadAtMs,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [chatThreadReads.threadId, chatThreadReads.userId],
      set: { unreadCount: 0, lastReadAtMs, updatedAt: now },
    });
  return lastReadAtMs;
}

export async function toggleMessageReaction(
  threadId: string,
  messageId: string,
  userId: string,
  emoji: string
): Promise<{ messageId: string; reactions: Record<string, string[]> } | null> {
  if (!ALLOWED_REACTION_SET.has(emoji)) {
    throw new Error('Emoji reaksi tidak didukung.');
  }
  const db = getDb();
  const [msg] = await db
    .select()
    .from(chatMessages)
    .where(and(eq(chatMessages.id, messageId), eq(chatMessages.threadId, threadId)))
    .limit(1);
  if (!msg) return null;

  const current = sanitizeReactionsMap(msg.reactions);
  const existingUsers = current[emoji] ?? [];
  const nextUsers = existingUsers.includes(userId)
    ? existingUsers.filter((id) => id !== userId)
    : [...existingUsers, userId];

  const nextReactions: Record<string, string[]> = { ...current };
  if (nextUsers.length > 0) {
    nextReactions[emoji] = nextUsers;
  } else {
    delete nextReactions[emoji];
  }

  await db
    .update(chatMessages)
    .set({ reactions: nextReactions, updatedAt: new Date() })
    .where(and(eq(chatMessages.id, messageId), eq(chatMessages.threadId, threadId)));

  return { messageId, reactions: nextReactions };
}

export async function markGuestThreadRead(studentId: string): Promise<void> {
  const db = getDb();
  await db
    .update(chatThreads)
    .set({ unreadByGuest: 0, updatedAt: new Date() })
    .where(and(eq(chatThreads.kind, 'guest'), eq(chatThreads.studentId, studentId)));
}

export async function createCourseChatThread(params: {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  participantIds: string[];
}): Promise<ChatThread> {
  const db = getDb();
  const now = new Date();
  const id = `chat-course-${params.courseId}`;
  await db
    .insert(chatThreads)
    .values({
      id,
      kind: 'course',
      title: `${params.courseCode} · ${params.courseTitle}`,
      subtitle: 'Course Group Chat',
      courseId: params.courseId,
      courseCode: params.courseCode,
      participantIds: params.participantIds,
      updatedAtLabel: formatChatTimeNow(),
      updatedAtMs: now.getTime(),
      unreadByGuest: 0,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
  return (await findChatThreadById(id))!;
}
