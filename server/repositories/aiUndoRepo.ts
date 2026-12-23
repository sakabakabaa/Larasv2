/** The one-hour undo of AI helper actions: what to put back, and until when. */
import crypto from 'crypto';
import { and, eq, gt, isNull, lt } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { aiUndos } from '../db/schema.ts';

export const AI_UNDO_MINUTES = 60;

type Executor = Pick<ReturnType<typeof getDb>, 'insert' | 'update' | 'select'>;
export type AiUndoRow = typeof aiUndos.$inferSelect;

export async function saveUndo(
  params: { courseId: string; actorId: string; kind: string; title: string; data: Record<string, unknown> },
  executor: Executor = getDb(),
  minutes: number = AI_UNDO_MINUTES
): Promise<{ id: string; expiresAt: string }> {
  const [row] = await executor
    .insert(aiUndos)
    .values({
      id: `undo-${crypto.randomUUID()}`,
      ...params,
      expiresAt: new Date(Date.now() + minutes * 60_000),
    })
    .returning();
  return { id: row.id, expiresAt: row.expiresAt.toISOString() };
}

export async function findUndo(id: string): Promise<AiUndoRow | null> {
  const [row] = await getDb().select().from(aiUndos).where(eq(aiUndos.id, id)).limit(1);
  return row ?? null;
}

/** Marks an undo as used. False when it was used already or its hour is over. */
export async function claimUndo(id: string, executor: Executor = getDb()): Promise<boolean> {
  const now = new Date();
  const rows = await executor
    .update(aiUndos)
    .set({ usedAt: now })
    .where(and(eq(aiUndos.id, id), isNull(aiUndos.usedAt), gt(aiUndos.expiresAt, now)))
    .returning({ id: aiUndos.id });
  return rows.length > 0;
}

/** Forgets undos whose hour is over; from then on a deletion is final. */
export async function purgeExpiredUndos(now: Date = new Date()): Promise<void> {
  await getDb().delete(aiUndos).where(lt(aiUndos.expiresAt, now));
}
