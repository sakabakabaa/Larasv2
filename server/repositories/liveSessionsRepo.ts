import { and, desc, eq, inArray } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { liveAttempts, liveSessions } from '../db/schema.ts';
import type {
  ActivityElement,
  ActivityVersion,
  LiveClassSession,
  LiveStudentAttempt,
} from '../../src/types/lms.ts';

export async function listLiveSessionsForCourses(
  courseIds: string[],
  options?: { studentId?: string }
): Promise<LiveClassSession[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const sessRows = await db
    .select()
    .from(liveSessions)
    .where(inArray(liveSessions.courseId, courseIds))
    .orderBy(desc(liveSessions.createdAt));

  if (sessRows.length === 0) return [];
  const sessIds = sessRows.map((s) => s.id);
  const attRows = options?.studentId
    ? await db
        .select()
        .from(liveAttempts)
        .where(
          and(
            inArray(liveAttempts.sessionId, sessIds),
            eq(liveAttempts.studentId, options.studentId)
          )
        )
    : await db.select().from(liveAttempts).where(inArray(liveAttempts.sessionId, sessIds));

  const attBySession: Record<string, Record<string, LiveStudentAttempt>> = {};
  for (const a of attRows) {
    if (!attBySession[a.sessionId]) attBySession[a.sessionId] = {};
    attBySession[a.sessionId][a.studentId] = {
      studentId: a.studentId,
      checkedInAt: a.checkedInAt,
      submittedAt: a.submittedAt ?? undefined,
      lastSavedAt: a.lastSavedAt,
      answers: (a.answers as Record<string, unknown>) ?? {},
      feedback: a.feedback ?? undefined,
      score: a.score ?? undefined,
    };
  }

  return sessRows.map((s) => ({
    id: s.id,
    courseId: s.courseId,
    title: s.title,
    scheduledDate: s.scheduledDate,
    startTime: s.startTime,
    joinWindowLabel: s.joinWindowLabel,
    joinWindowOpen: s.joinWindowOpen,
    status: s.status as LiveClassSession['status'],
    elements: (s.elements as ActivityElement[]) ?? [],
    versions: (s.versions as ActivityVersion[]) ?? [],
    attempts: attBySession[s.id] ?? {},
  }));
}

export async function findLiveSessionById(sessionId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(liveSessions)
    .where(eq(liveSessions.id, sessionId))
    .limit(1);
  return row ?? null;
}

export async function createLiveSessionRecord(params: {
  courseId: string;
  title: string;
  scheduledDate: string;
  startTime: string;
}): Promise<LiveClassSession> {
  const db = getDb();
  const now = new Date();
  const id = `live-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const initialElements: ActivityElement[] = [
    {
      id: `el-${Date.now()}-1`,
      type: 'text',
      title: 'Welcome & Objectives',
      instruction: 'Review today’s learning targets before starting the activities.',
      instructionDe: 'Lesen Sie die heutigen Lernziele vor Beginn der Aufgaben.',
      showGerman: true,
      plannedMinutes: 2,
      points: 0,
      bodyText: 'Edit this text element by clicking directly on the canvas.',
    },
  ];

  const [row] = await db
    .insert(liveSessions)
    .values({
      id,
      courseId: params.courseId,
      title: params.title.trim() || 'New Live Session',
      scheduledDate: params.scheduledDate,
      startTime: params.startTime,
      joinWindowLabel: `Window opens 15 min before ${params.startTime}`,
      joinWindowOpen: true,
      status: 'draft',
      elements: initialElements,
      versions: [],
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return {
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    scheduledDate: row.scheduledDate,
    startTime: row.startTime,
    joinWindowLabel: row.joinWindowLabel,
    joinWindowOpen: row.joinWindowOpen,
    status: row.status as LiveClassSession['status'],
    elements: initialElements,
    versions: [],
    attempts: {},
  };
}

export async function updateLiveSessionMetaRecord(sessionId: string, patch: { title?: string }) {
  const db = getDb();
  const [row] = await db
    .update(liveSessions)
    .set({
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      updatedAt: new Date(),
    })
    .where(eq(liveSessions.id, sessionId))
    .returning();
  return row ?? null;
}

export async function updateLiveSessionElementsRecord(
  sessionId: string,
  elements: ActivityElement[],
  saveVersionLabel?: string
) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(liveSessions)
    .where(eq(liveSessions.id, sessionId))
    .limit(1);
  if (!existing) return null;

  const prevVersions = (existing.versions as ActivityVersion[]) ?? [];
  const nowLabel = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const nextVersions = saveVersionLabel
    ? [
        {
          id: `ver-${Date.now()}`,
          savedAt: `Today, ${nowLabel}`,
          label: saveVersionLabel,
          elements: JSON.parse(JSON.stringify(elements)),
        },
        ...prevVersions,
      ]
    : prevVersions;

  const [row] = await db
    .update(liveSessions)
    .set({ elements, versions: nextVersions, updatedAt: new Date() })
    .where(eq(liveSessions.id, sessionId))
    .returning();
  return row;
}

export async function restoreLiveSessionVersionRecord(sessionId: string, versionId: string) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(liveSessions)
    .where(eq(liveSessions.id, sessionId))
    .limit(1);
  if (!existing) return null;
  const versions = (existing.versions as ActivityVersion[]) ?? [];
  const ver = versions.find((v) => v.id === versionId);
  if (!ver) return null;

  const [row] = await db
    .update(liveSessions)
    .set({ elements: JSON.parse(JSON.stringify(ver.elements)), updatedAt: new Date() })
    .where(eq(liveSessions.id, sessionId))
    .returning();
  return row;
}

export async function publishLiveSessionRecord(
  sessionId: string,
  status: LiveClassSession['status']
) {
  const db = getDb();
  const [row] = await db
    .update(liveSessions)
    .set({ status, joinWindowOpen: status === 'live', updatedAt: new Date() })
    .where(eq(liveSessions.id, sessionId))
    .returning();
  return row ?? null;
}

export async function checkInLiveAttemptRecord(
  sessionId: string,
  studentId: string
): Promise<LiveStudentAttempt> {
  const db = getDb();
  const now = new Date();
  const nowLabel = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

  const [existing] = await db
    .select()
    .from(liveAttempts)
    .where(and(eq(liveAttempts.sessionId, sessionId), eq(liveAttempts.studentId, studentId)))
    .limit(1);

  if (existing) {
    return {
      studentId: existing.studentId,
      checkedInAt: existing.checkedInAt,
      submittedAt: existing.submittedAt ?? undefined,
      lastSavedAt: existing.lastSavedAt,
      answers: (existing.answers as Record<string, unknown>) ?? {},
      feedback: existing.feedback ?? undefined,
      score: existing.score ?? undefined,
    };
  }

  await db
    .insert(liveAttempts)
    .values({
      id: `la-${sessionId}-${studentId}`,
      sessionId,
      studentId,
      checkedInAt: nowLabel,
      lastSavedAt: nowLabel,
      answers: {},
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  return {
    studentId,
    checkedInAt: nowLabel,
    lastSavedAt: nowLabel,
    answers: {},
  };
}

export async function saveLiveAnswerRecord(
  sessionId: string,
  studentId: string,
  elementId: string,
  value: unknown
): Promise<LiveStudentAttempt> {
  const db = getDb();
  const now = new Date();
  const nowLabel = now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(liveAttempts)
      .where(and(eq(liveAttempts.sessionId, sessionId), eq(liveAttempts.studentId, studentId)))
      .for('update');

    if (existing) {
      const nextAnswers = { ...((existing.answers as Record<string, unknown>) ?? {}), [elementId]: value };
      const [updated] = await tx
        .update(liveAttempts)
        .set({ answers: nextAnswers, lastSavedAt: nowLabel, updatedAt: now })
        .where(eq(liveAttempts.id, existing.id))
        .returning();
      return {
        studentId: updated.studentId,
        checkedInAt: updated.checkedInAt,
        submittedAt: updated.submittedAt ?? undefined,
        lastSavedAt: updated.lastSavedAt,
        answers: nextAnswers,
        feedback: updated.feedback ?? undefined,
        score: updated.score ?? undefined,
      };
    }

    const answers = { [elementId]: value };
    await tx.insert(liveAttempts).values({
      id: `la-${sessionId}-${studentId}`,
      sessionId,
      studentId,
      checkedInAt: nowLabel,
      lastSavedAt: nowLabel,
      answers,
      createdAt: now,
      updatedAt: now,
    });
    return { studentId, checkedInAt: nowLabel, lastSavedAt: nowLabel, answers };
  });
}

export async function submitLiveAttemptRecord(
  sessionId: string,
  studentId: string
): Promise<LiveStudentAttempt | null> {
  const db = getDb();
  const now = new Date();
  const nowLabel = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

  return await db.transaction(async (tx) => {
    const [sess] = await tx
      .select()
      .from(liveSessions)
      .where(eq(liveSessions.id, sessionId))
      .limit(1);
    if (!sess) return null;

    const [att] = await tx
      .select()
      .from(liveAttempts)
      .where(and(eq(liveAttempts.sessionId, sessionId), eq(liveAttempts.studentId, studentId)))
      .for('update');
    if (!att) return null;

    const elements = (sess.elements as ActivityElement[]) ?? [];
    const answers = (att.answers as Record<string, unknown>) ?? {};

    let autoScore = 0;
    for (const el of elements) {
      const ans = answers[el.id];
      if (el.type === 'mcq' && typeof ans === 'number' && ans === el.correctOptionIndex) {
        autoScore += el.points;
      } else if (
        el.type === 'short_answer' &&
        typeof ans === 'string' &&
        el.answerKeyText &&
        ans.trim().toLowerCase() === el.answerKeyText.trim().toLowerCase()
      ) {
        autoScore += el.points;
      } else if (el.type === 'gap_fill' && Array.isArray(ans) && el.gapAnswers) {
        const allRight = el.gapAnswers.every(
          (expected, idx) =>
            String(ans[idx] ?? '')
              .trim()
              .toLowerCase() === expected.trim().toLowerCase()
        );
        if (allRight) autoScore += el.points;
      } else if (el.points > 0 && ans) {
        autoScore += Math.round(el.points * 0.85);
      }
    }

    const [updated] = await tx
      .update(liveAttempts)
      .set({
        submittedAt: nowLabel,
        lastSavedAt: nowLabel,
        score: autoScore,
        updatedAt: now,
      })
      .where(eq(liveAttempts.id, att.id))
      .returning();

    return {
      studentId: updated.studentId,
      checkedInAt: updated.checkedInAt,
      submittedAt: updated.submittedAt ?? undefined,
      lastSavedAt: updated.lastSavedAt,
      answers,
      feedback: updated.feedback ?? undefined,
      score: updated.score ?? undefined,
    };
  });
}

export async function gradeLiveAttemptRecord(
  sessionId: string,
  studentId: string,
  score: number,
  feedback: string
): Promise<LiveStudentAttempt | null> {
  const db = getDb();
  const [updated] = await db
    .update(liveAttempts)
    .set({ score, feedback, updatedAt: new Date() })
    .where(and(eq(liveAttempts.sessionId, sessionId), eq(liveAttempts.studentId, studentId)))
    .returning();

  if (!updated) return null;
  return {
    studentId: updated.studentId,
    checkedInAt: updated.checkedInAt,
    submittedAt: updated.submittedAt ?? undefined,
    lastSavedAt: updated.lastSavedAt,
    answers: (updated.answers as Record<string, unknown>) ?? {},
    feedback: updated.feedback ?? undefined,
    score: updated.score ?? undefined,
  };
}
