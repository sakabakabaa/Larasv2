import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { getDb } from '../db/client.ts';
import { guestSupportMessages, guestSupportReads, guestSupportThreads, supportEvents } from '../db/schema.ts';
import { hashGuestToken, safeHashEqual } from '../support/crypto.ts';

export type GuestStatus = 'open' | 'held' | 'resolved';
export async function findThreadByRef(ref: string) {
  const [row] = await getDb().select().from(guestSupportThreads).where(eq(guestSupportThreads.ref, ref)).limit(1);
  return row ?? null;
}
export async function authenticateThread(ref: string, token: string) {
  const row = await findThreadByRef(ref);
  if (!row || !safeHashEqual(row.tokenHash, hashGuestToken(token))) return null;
  return row;
}
export async function createThread(params: { ref: string; token: string; nimHash: string; studentId: string | null; status: GuestStatus }) {
  const now = new Date();
  const [row] = await getDb().insert(guestSupportThreads).values({ id: `gst-${randomUUID()}`, ref: params.ref, tokenHash: hashGuestToken(params.token), nimHash: params.nimHash, studentId: params.studentId, status: params.status, createdAt: now, updatedAt: now }).returning();
  return row;
}
export async function countOpenThreads(nimHash: string) {
  return getDb().select().from(guestSupportThreads).where(and(eq(guestSupportThreads.nimHash, nimHash), inArray(guestSupportThreads.status, ['open', 'held'])));
}
export async function findReusableOpenThread(nimHash: string) {
  const [row] = await getDb().select().from(guestSupportThreads).where(and(eq(guestSupportThreads.nimHash, nimHash), eq(guestSupportThreads.status, 'open'))).orderBy(desc(guestSupportThreads.updatedAt)).limit(1);
  return row ?? null;
}
export async function rotateToken(threadId: string, token: string) {
  const [row] = await getDb().update(guestSupportThreads).set({ tokenHash: hashGuestToken(token), updatedAt: new Date() }).where(eq(guestSupportThreads.id, threadId)).returning();
  return row;
}
export async function logUnknown(nimHash: string) {
  const now = new Date();
  await getDb().insert(supportEvents).values({ id: `se-${randomUUID()}`, kind: 'chat_unknown_nim', nimHash, createdAt: now, updatedAt: now });
}
export async function appendMessage(threadId: string, params: { senderId?: string | null; senderName: string; senderRole: 'guest' | 'lecturer'; body: string }) {
  const now = new Date();
  const [message] = await getDb().insert(guestSupportMessages).values({ id: `gsm-${randomUUID()}`, threadId, senderId: params.senderId ?? null, senderName: params.senderName, senderRole: params.senderRole, body: params.body, createdAtLabel: `Today, ${now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}`, createdAt: now, updatedAt: now }).returning();
  await getDb().update(guestSupportThreads).set({ updatedAt: now }).where(eq(guestSupportThreads.id, threadId));
  return message;
}
export async function listMessages(threadId: string) {
  return getDb().select().from(guestSupportMessages).where(eq(guestSupportMessages.threadId, threadId)).orderBy(asc(guestSupportMessages.createdAt));
}
export async function markRead(threadId: string, lecturerId: string, when = new Date()) {
  const db = getDb();
  await db.insert(guestSupportReads).values({ id: `gsr-${threadId}-${lecturerId}`, threadId, lecturerId, lastReadAt: when, createdAt: when, updatedAt: when }).onConflictDoUpdate({ target: [guestSupportReads.threadId, guestSupportReads.lecturerId], set: { lastReadAt: when, updatedAt: when } });
}
export async function listLecturerThreads(studentIds: string[]) {
  if (!studentIds.length) return [];
  return getDb().select().from(guestSupportThreads).where(inArray(guestSupportThreads.studentId, studentIds)).orderBy(desc(guestSupportThreads.updatedAt));
}
export async function getReadAt(threadId: string, lecturerId: string) {
  const [row] = await getDb().select().from(guestSupportReads).where(and(eq(guestSupportReads.threadId, threadId), eq(guestSupportReads.lecturerId, lecturerId))).limit(1);
  return row?.lastReadAt ?? new Date(0);
}
export async function updateStatus(threadId: string, status: GuestStatus, verifiedBy?: string) {
  const [row] = await getDb().update(guestSupportThreads).set({ status, ...(verifiedBy ? { verifiedBy } : {}), updatedAt: new Date() }).where(eq(guestSupportThreads.id, threadId)).returning();
  return row;
}
