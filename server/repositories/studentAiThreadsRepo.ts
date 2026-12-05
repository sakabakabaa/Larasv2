import crypto from 'crypto';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { studentAiMessages, studentAiThreads } from '../db/schema.ts';
import type { AISourceRef } from '../../src/data/api/types.ts';
import {
  deriveStudentThreadTitle,
  normalizeStudentStudioMode,
  type StudentPracticeArtifact,
  type StudentStudioMode,
  type StudentStudioThreadDetail,
  type StudentStudioThreadSummary,
  type StudentStudioTurn,
} from '../../src/shared/studentStudio.ts';

function toIso(d: Date | string | null | undefined): string {
  if (!d) return new Date().toISOString();
  if (typeof d === 'string') return d;
  return d.toISOString();
}

function mapMessageRow(row: typeof studentAiMessages.$inferSelect): StudentStudioTurn {
  return {
    id: row.id,
    threadId: row.threadId,
    role: row.role === 'ai' ? 'ai' : 'student',
    mode: normalizeStudentStudioMode(row.mode),
    text: row.text,
    createdAt: toIso(row.createdAt),
    ...(row.modelUsed ? { modelUsed: row.modelUsed } : {}),
    sources: Array.isArray(row.sources) ? (row.sources as AISourceRef[]) : [],
    toolsUsed: Array.isArray(row.toolsUsed) ? (row.toolsUsed as string[]) : [],
    practiceArtifacts: Array.isArray(row.practiceArtifacts)
      ? (row.practiceArtifacts as StudentPracticeArtifact[])
      : [],
    socraticGuardActive: Boolean(row.socraticGuardActive),
  };
}

export async function listStudentAiThreads(
  studentId: string,
  courseId?: string
): Promise<StudentStudioThreadSummary[]> {
  const db = getDb();
  const whereClause = courseId
    ? and(eq(studentAiThreads.studentId, studentId), eq(studentAiThreads.courseId, courseId))
    : eq(studentAiThreads.studentId, studentId);

  const rows = await db
    .select()
    .from(studentAiThreads)
    .where(whereClause)
    .orderBy(desc(studentAiThreads.updatedAt))
    .limit(60);

  if (rows.length === 0) return [];

  const threadIds = rows.map((r) => r.id);
  const counts = await db
    .select({
      threadId: studentAiMessages.threadId,
      count: sql<number>`count(*)::int`,
    })
    .from(studentAiMessages)
    .where(inArray(studentAiMessages.threadId, threadIds))
    .groupBy(studentAiMessages.threadId);

  const countMap = new Map(counts.map((c) => [c.threadId, Number(c.count ?? 0)]));

  return rows.map((row) => ({
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    mode: normalizeStudentStudioMode(row.mode),
    messageCount: countMap.get(row.id) ?? 0,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  }));
}

export async function getStudentAiThreadDetail(
  threadId: string,
  studentId: string
): Promise<StudentStudioThreadDetail | null> {
  const db = getDb();
  const [thread] = await db
    .select()
    .from(studentAiThreads)
    .where(and(eq(studentAiThreads.id, threadId), eq(studentAiThreads.studentId, studentId)))
    .limit(1);

  if (!thread) return null;

  const messageRows = await db
    .select()
    .from(studentAiMessages)
    .where(eq(studentAiMessages.threadId, thread.id))
    .orderBy(asc(studentAiMessages.createdAt));

  return {
    id: thread.id,
    courseId: thread.courseId,
    title: thread.title,
    mode: normalizeStudentStudioMode(thread.mode),
    messageCount: messageRows.length,
    createdAt: toIso(thread.createdAt),
    updatedAt: toIso(thread.updatedAt),
    messages: messageRows.map(mapMessageRow),
  };
}

export async function createStudentAiThread(params: {
  studentId: string;
  courseId: string;
  title?: string;
  mode?: StudentStudioMode;
}): Promise<StudentStudioThreadDetail> {
  const db = getDb();
  const id = `sth-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const cleanTitle = (params.title ?? '').trim().slice(0, 120) || 'New study session';
  const mode = normalizeStudentStudioMode(params.mode);
  const now = new Date();

  await db.insert(studentAiThreads).values({
    id,
    studentId: params.studentId,
    courseId: params.courseId,
    title: cleanTitle,
    mode,
    createdAt: now,
    updatedAt: now,
  });

  return {
    id,
    courseId: params.courseId,
    title: cleanTitle,
    mode,
    messageCount: 0,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    messages: [],
  };
}

export async function updateStudentAiThreadMeta(
  threadId: string,
  studentId: string,
  patch: { title?: string; mode?: StudentStudioMode }
): Promise<StudentStudioThreadSummary | null> {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(studentAiThreads)
    .where(and(eq(studentAiThreads.id, threadId), eq(studentAiThreads.studentId, studentId)))
    .limit(1);

  if (!existing) return null;

  const nextTitle =
    patch.title !== undefined && patch.title.trim()
      ? patch.title.trim().slice(0, 120)
      : existing.title;
  const nextMode =
    patch.mode !== undefined
      ? normalizeStudentStudioMode(patch.mode)
      : normalizeStudentStudioMode(existing.mode);
  const now = new Date();

  await db
    .update(studentAiThreads)
    .set({
      title: nextTitle,
      mode: nextMode,
      updatedAt: now,
    })
    .where(eq(studentAiThreads.id, threadId));

  const [countRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(studentAiMessages)
    .where(eq(studentAiMessages.threadId, threadId));

  return {
    id: existing.id,
    courseId: existing.courseId,
    title: nextTitle,
    mode: nextMode,
    messageCount: Number(countRow?.count ?? 0),
    createdAt: toIso(existing.createdAt),
    updatedAt: now.toISOString(),
  };
}

export async function deleteStudentAiThread(
  threadId: string,
  studentId: string
): Promise<boolean> {
  const db = getDb();
  const [existing] = await db
    .select({ id: studentAiThreads.id })
    .from(studentAiThreads)
    .where(and(eq(studentAiThreads.id, threadId), eq(studentAiThreads.studentId, studentId)))
    .limit(1);

  if (!existing) return false;
  await db.delete(studentAiThreads).where(eq(studentAiThreads.id, threadId));
  return true;
}

export async function appendStudentAiMessage(params: {
  threadId: string;
  studentId: string;
  role: 'student' | 'ai';
  mode: StudentStudioMode;
  text: string;
  modelUsed?: string;
  sources?: AISourceRef[];
  toolsUsed?: string[];
  practiceArtifacts?: StudentPracticeArtifact[];
  socraticGuardActive?: boolean;
}): Promise<{ message: StudentStudioTurn; updatedTitle?: string }> {
  const db = getDb();
  const id = `stm-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const now = new Date();
  const mode = normalizeStudentStudioMode(params.mode);

  const [thread] = await db
    .select()
    .from(studentAiThreads)
    .where(
      and(eq(studentAiThreads.id, params.threadId), eq(studentAiThreads.studentId, params.studentId))
    )
    .limit(1);

  if (!thread) {
    throw new Error('Study thread not found.');
  }

  await db.insert(studentAiMessages).values({
    id,
    threadId: params.threadId,
    role: params.role,
    mode,
    text: params.text,
    modelUsed: params.modelUsed ?? null,
    sources: params.sources ?? [],
    toolsUsed: params.toolsUsed ?? [],
    practiceArtifacts: params.practiceArtifacts ?? [],
    socraticGuardActive: Boolean(params.socraticGuardActive),
    createdAt: now,
  });

  // Auto-title on the first student message if thread still has a generic default title
  let updatedTitle: string | undefined;
  const isDefaultTitle =
    thread.title === 'New study session' ||
    thread.title === 'Sesi Belajar Baru' ||
    thread.title.trim().length === 0;

  if (params.role === 'student' && isDefaultTitle) {
    updatedTitle = deriveStudentThreadTitle(params.text, thread.title);
  }

  await db
    .update(studentAiThreads)
    .set({
      ...(updatedTitle ? { title: updatedTitle } : {}),
      mode,
      updatedAt: now,
    })
    .where(eq(studentAiThreads.id, params.threadId));

  return {
    message: {
      id,
      threadId: params.threadId,
      role: params.role,
      mode,
      text: params.text,
      createdAt: now.toISOString(),
      ...(params.modelUsed ? { modelUsed: params.modelUsed } : {}),
      sources: params.sources ?? [],
      toolsUsed: params.toolsUsed ?? [],
      practiceArtifacts: params.practiceArtifacts ?? [],
      socraticGuardActive: Boolean(params.socraticGuardActive),
    },
    ...(updatedTitle ? { updatedTitle } : {}),
  };
}
