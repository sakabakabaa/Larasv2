import { and, desc, eq, inArray, isNotNull, ne } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  attendanceRecords,
  attendanceSessions,
  enrollments,
  gradebookColumns,
  gradebookEntries,
  liveAttempts,
  liveSessions,
} from '../db/schema.ts';
import type {
  ActivityElement,
  ActivityMeta,
  ActivityVersion,
  LiveAnswerOverrides,
  LiveClassSession,
  LiveStudentAttempt,
} from '../../src/types/lms.ts';
import { scoreLiveAnswers } from '../../src/shared/liveScoring.ts';
import { sanitizeActivityElementForStudent } from '../../src/shared/interactiveAssignment.ts';
import { liveAnswerIssue } from '../../src/utils/answerCompleteness.ts';
import { parseLiveStart } from '../liveClassTime.ts';
import { appendAudit } from './auditRepo.ts';

export { sanitizeActivityElementForStudent };

export function sanitizeLiveAttemptForStudent(
  attempt: LiveStudentAttempt,
  released: boolean
): LiveStudentAttempt {
  if (released) return attempt;
  const {
    score: _score,
    feedback: _feedback,
    gradedAt: _gradedAt,
    answerOverrides: _answerOverrides,
    ...rest
  } = attempt;
  return rest;
}

export function sanitizeLiveSessionForStudent(session: LiveClassSession): LiveClassSession {
  const sessionReleased = session.status === 'completed' && Boolean(session.resultsReleasedAt);
  const sanitizedAttempts: Record<string, LiveStudentAttempt> = {};
  let hasSubmittedAttempt = false;
  for (const [sid, att] of Object.entries(session.attempts)) {
    if (att.submittedAt) hasSubmittedAttempt = true;
    sanitizedAttempts[sid] = sanitizeLiveAttemptForStudent(
      att,
      sessionReleased && Boolean(att.submittedAt)
    );
  }
  const revealAnswers = sessionReleased && hasSubmittedAttempt;
  // Class ids are lecturer-only data.
  const { sectionId: _sectionId, ...visible } = session;
  return {
    ...visible,
    versions: [],
    elements: revealAnswers ? session.elements : session.elements.map(sanitizeActivityElementForStudent),
    attempts: sanitizedAttempts,
  };
}

function formatLiveSessionRow(
  s: typeof liveSessions.$inferSelect,
  attempts: Record<string, LiveStudentAttempt>,
  now: Date,
  activeSectionIds?: string[]
): LiveClassSession {
  const startsAt = parseLiveStart(s.scheduledDate, s.startTime) ?? s.createdAt;
  const isCancelled = s.status === 'cancelled';
  const rawActivities = s.activities as ActivityMeta[] | null | undefined;
  return {
    id: s.id,
    courseId: s.courseId,
    title: s.title,
    scheduledDate: s.scheduledDate,
    startTime: s.startTime,
    rpsWeek: s.rpsWeek ?? null,
    durationMinutes: s.durationMinutes ?? 60,
    joinWindowLabel: s.joinWindowLabel,
    joinUntil: s.joinUntil.toISOString(),
    endsAt: s.endsAt.toISOString(),
    serverNow: now.toISOString(),
    classWindowOpen: !isCancelled && s.status !== 'completed' && now >= startsAt && now < s.endsAt,
    joinWindowOpen:
      !isCancelled &&
      s.status === 'live' &&
      now >= new Date(startsAt.getTime() - 15 * 60_000) &&
      now <= s.joinUntil &&
      now < s.endsAt,
    status: s.status as LiveClassSession['status'],
    resultsReleasedAt: s.resultsReleasedAt ? s.resultsReleasedAt.toISOString() : null,
    sectionId: s.sectionId ?? null,
    ...(activeSectionIds !== undefined ? { activeSectionIds } : {}),
    elements: (s.elements as ActivityElement[]) ?? [],
    ...(rawActivities ? { activities: rawActivities } : {}),
    versions: (s.versions as ActivityVersion[]) ?? [],
    revision: s.updatedAt.getTime(),
    attempts,
  };
}

function normalizeTitleToken(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/**
 * Computes distinct non-null class sectionIds that had participation (attempt, manual/override score,
 * or linked present/late attendance) for each live session. Returns only opaque section IDs
 * (no student PII) so student-view gradebook calculations match the lecturer's Penilaian ledger.
 */
async function computeActiveSectionIdsForSessions(
  targetRows: ReadonlyArray<typeof liveSessions.$inferSelect>,
  allCourseSessionRows?: ReadonlyArray<typeof liveSessions.$inferSelect>
): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (targetRows.length === 0) return result;

  const db = getDb();
  const targetIds = targetRows.map((s) => s.id);
  const courseIds = [...new Set(targetRows.map((s) => s.courseId))];
  const scheduledDates = [...new Set(targetRows.map((s) => s.scheduledDate))];
  const referenceRows = allCourseSessionRows ?? targetRows;

  const sets = new Map<string, Set<string>>();
  const addSection = (sessionId: string, sectionId: string | null | undefined) => {
    if (!sectionId) return;
    let set = sets.get(sessionId);
    if (!set) {
      set = new Set<string>();
      sets.set(sessionId, set);
    }
    set.add(sectionId);
  };

  const [attemptSections, entrySections, attSessions] = await Promise.all([
    // 1. Students with any live attempt (check-in, submission, or score) in the session
    db
      .selectDistinct({
        sessionId: liveAttempts.sessionId,
        sectionId: enrollments.sectionId,
      })
      .from(liveAttempts)
      .innerJoin(liveSessions, eq(liveSessions.id, liveAttempts.sessionId))
      .innerJoin(
        enrollments,
        and(
          eq(enrollments.courseId, liveSessions.courseId),
          eq(enrollments.studentId, liveAttempts.studentId),
          eq(enrollments.status, 'active')
        )
      )
      .where(and(inArray(liveAttempts.sessionId, targetIds), isNotNull(enrollments.sectionId))),

    // 2. Students with an explicit non-excused gradebook score on the session's gradebook column
    db
      .selectDistinct({
        sessionId: gradebookColumns.sourceId,
        sectionId: enrollments.sectionId,
      })
      .from(gradebookColumns)
      .innerJoin(gradebookEntries, eq(gradebookEntries.columnId, gradebookColumns.id))
      .innerJoin(
        enrollments,
        and(
          eq(enrollments.courseId, gradebookColumns.courseId),
          eq(enrollments.studentId, gradebookEntries.studentId),
          eq(enrollments.status, 'active')
        )
      )
      .where(
        and(
          eq(gradebookColumns.sourceType, 'live_session'),
          inArray(gradebookColumns.sourceId, targetIds),
          isNotNull(gradebookEntries.score),
          ne(gradebookEntries.status, 'excused'),
          isNotNull(enrollments.sectionId)
        )
      ),

    // 3. Attendance sessions on matching dates in the same courses
    scheduledDates.length > 0
      ? db
          .select({
            id: attendanceSessions.id,
            courseId: attendanceSessions.courseId,
            title: attendanceSessions.title,
            date: attendanceSessions.date,
            sectionId: attendanceSessions.sectionId,
          })
          .from(attendanceSessions)
          .where(
            and(
              inArray(attendanceSessions.courseId, courseIds),
              inArray(attendanceSessions.date, scheduledDates)
            )
          )
      : Promise.resolve([]),
  ]);

  for (const row of attemptSections) {
    addSection(row.sessionId, row.sectionId);
  }
  for (const row of entrySections) {
    if (row.sessionId) addSection(row.sessionId, row.sectionId);
  }

  // Match attendance sessions unambiguously to live sessions (same logic as src/shared/gradebook.ts)
  if (attSessions.length > 0) {
    const sameDateCounts = new Map<string, number>();
    for (const s of referenceRows) {
      if (s.status === 'draft' || s.status === 'cancelled') continue;
      const key = `${s.courseId}:${s.scheduledDate}`;
      sameDateCounts.set(key, (sameDateCounts.get(key) ?? 0) + 1);
    }

    const attIdToLiveIds = new Map<string, string[]>();
    for (const live of targetRows) {
      const dateCount = sameDateCounts.get(`${live.courseId}:${live.scheduledDate}`) ?? 1;
      const liveTitleNorm = normalizeTitleToken(live.title);
      for (const att of attSessions) {
        if (att.courseId !== live.courseId) continue;
        const matches =
          att.id === live.id ||
          (att.date === live.scheduledDate &&
            (!live.sectionId || !att.sectionId || att.sectionId === live.sectionId) &&
            (dateCount === 1 ||
              (liveTitleNorm.length > 0 && normalizeTitleToken(att.title) === liveTitleNorm)));
        if (matches) {
          const list = attIdToLiveIds.get(att.id) ?? [];
          list.push(live.id);
          attIdToLiveIds.set(att.id, list);
        }
      }
    }

    const matchedAttIds = [...attIdToLiveIds.keys()];
    if (matchedAttIds.length > 0) {
      const attRecSections = await db
        .selectDistinct({
          attSessionId: attendanceRecords.sessionId,
          sectionId: enrollments.sectionId,
        })
        .from(attendanceRecords)
        .innerJoin(attendanceSessions, eq(attendanceSessions.id, attendanceRecords.sessionId))
        .innerJoin(
          enrollments,
          and(
            eq(enrollments.courseId, attendanceSessions.courseId),
            eq(enrollments.studentId, attendanceRecords.studentId),
            eq(enrollments.status, 'active')
          )
        )
        .where(
          and(
            inArray(attendanceRecords.sessionId, matchedAttIds),
            inArray(attendanceRecords.status, ['present', 'late']),
            isNotNull(enrollments.sectionId)
          )
        );

      for (const rec of attRecSections) {
        const liveIds = attIdToLiveIds.get(rec.attSessionId) ?? [];
        for (const liveId of liveIds) {
          addSection(liveId, rec.sectionId);
        }
      }
    }
  }

  for (const s of targetRows) {
    const secSet = sets.get(s.id);
    result.set(s.id, secSet ? [...secSet].sort() : []);
  }
  return result;
}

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
  let visibleRows = sessRows;
  if (options?.studentId) {
    // Student view: hide live classes scoped to another class.
    const own = await db
      .select({ courseId: enrollments.courseId, sectionId: enrollments.sectionId })
      .from(enrollments)
      .where(and(eq(enrollments.studentId, options.studentId), eq(enrollments.status, 'active')));
    const ownSection = new Map(own.map((e) => [e.courseId, e.sectionId]));
    visibleRows = sessRows.filter((s) => !s.sectionId || ownSection.get(s.courseId) === s.sectionId);
    if (visibleRows.length === 0) return [];
  }
  const sessIds = visibleRows.map((s) => s.id);
  const [attRows, activeSectionsBySession] = await Promise.all([
    options?.studentId
      ? db
          .select()
          .from(liveAttempts)
          .where(
            and(
              inArray(liveAttempts.sessionId, sessIds),
              eq(liveAttempts.studentId, options.studentId)
            )
          )
      : db.select().from(liveAttempts).where(inArray(liveAttempts.sessionId, sessIds)),
    computeActiveSectionIdsForSessions(visibleRows, sessRows),
  ]);

  const attBySession: Record<string, Record<string, LiveStudentAttempt>> = {};
  const now = new Date();
  for (const a of attRows) {
    if (!attBySession[a.sessionId]) attBySession[a.sessionId] = {};
    attBySession[a.sessionId][a.studentId] = mapAttempt(a);
  }

  return visibleRows.map((s) => {
    const formatted = formatLiveSessionRow(
      s,
      attBySession[s.id] ?? {},
      now,
      activeSectionsBySession.get(s.id) ?? []
    );
    return options?.studentId ? sanitizeLiveSessionForStudent(formatted) : formatted;
  });
}

export async function getLiveSessionByIdFormatted(
  sessionId: string,
  options?: { studentId?: string }
): Promise<LiveClassSession | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(liveSessions)
    .where(eq(liveSessions.id, sessionId))
    .limit(1);
  if (!row) return null;

  const [attRows, courseRows] = await Promise.all([
    options?.studentId
      ? db
          .select()
          .from(liveAttempts)
          .where(
            and(eq(liveAttempts.sessionId, sessionId), eq(liveAttempts.studentId, options.studentId))
          )
      : db.select().from(liveAttempts).where(eq(liveAttempts.sessionId, sessionId)),
    db.select().from(liveSessions).where(eq(liveSessions.courseId, row.courseId)),
  ]);

  const activeSectionsBySession = await computeActiveSectionIdsForSessions([row], courseRows);

  const attempts: Record<string, LiveStudentAttempt> = {};
  for (const a of attRows) {
    attempts[a.studentId] = mapAttempt(a);
  }

  const formatted = formatLiveSessionRow(
    row,
    attempts,
    new Date(),
    activeSectionsBySession.get(row.id) ?? []
  );
  return options?.studentId ? sanitizeLiveSessionForStudent(formatted) : formatted;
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

export async function findLiveAttemptRecord(sessionId: string, studentId: string) {
  const db = getDb();
  const [row] = await db.select().from(liveAttempts).where(and(eq(liveAttempts.sessionId, sessionId), eq(liveAttempts.studentId, studentId))).limit(1);
  return row ? mapAttempt(row) : null;
}

export function liveSessionEnded(session: { endsAt: Date }, now = new Date()): boolean {
  return now >= session.endsAt;
}

export function liveCheckInClosed(session: { joinUntil: Date; endsAt: Date; status: string; scheduledDate: string; startTime: string; createdAt: Date }, now = new Date()): boolean {
  const start = parseLiveStart(session.scheduledDate, session.startTime) ?? session.createdAt;
  return session.status !== 'live' || now < new Date(start.getTime() - 15 * 60_000) || now > session.joinUntil || liveSessionEnded(session, now);
}

export async function createLiveSessionRecord(params: {
  courseId: string;
  title: string;
  scheduledDate: string;
  startTime: string;
  rpsWeek?: number | null;
  durationMinutes?: number;
  /** Optional class (already validated to belong to the course). null = whole course. */
  sectionId?: string | null;
}): Promise<LiveClassSession> {
  const db = getDb();
  const now = new Date();
  const durationMinutes =
    typeof params.durationMinutes === 'number' && Number.isInteger(params.durationMinutes)
      ? Math.max(15, Math.min(240, params.durationMinutes))
      : 60;
  const start = parseLiveStart(params.scheduledDate, params.startTime) ?? now;
  const joinUntil = new Date((Number.isNaN(start.getTime()) ? now.getTime() : start.getTime()) + 15 * 60 * 1000);
  const endsAt = new Date((Number.isNaN(start.getTime()) ? now.getTime() : start.getTime()) + durationMinutes * 60 * 1000);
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
      rpsWeek: params.rpsWeek ?? null,
      durationMinutes,
      joinWindowLabel: `Check-in until 15 min after ${params.startTime}`,
      joinWindowOpen: true,
      joinUntil,
      endsAt,
      status: 'draft',
      sectionId: params.sectionId ?? null,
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
    rpsWeek: row.rpsWeek ?? null,
    durationMinutes: row.durationMinutes ?? 60,
    joinWindowLabel: row.joinWindowLabel,
    joinWindowOpen: row.joinWindowOpen,
    joinUntil: row.joinUntil.toISOString(),
    endsAt: row.endsAt.toISOString(),
    status: row.status as LiveClassSession['status'],
    sectionId: row.sectionId ?? null,
    elements: initialElements,
    versions: [],
    revision: row.updatedAt.getTime(),
    attempts: {},
  };
}

export async function updateLiveSessionMetaRecord(
  sessionId: string,
  patch: {
    title?: string;
    scheduledDate?: string;
    startTime?: string;
    rpsWeek?: number | null;
    durationMinutes?: number;
  }
) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(liveSessions)
    .where(eq(liveSessions.id, sessionId))
    .limit(1);
  if (!existing) return null;

  const nextDate = patch.scheduledDate ?? existing.scheduledDate;
  const nextTime = patch.startTime ?? existing.startTime;
  const nextDuration =
    patch.durationMinutes !== undefined
      ? Math.max(15, Math.min(240, patch.durationMinutes))
      : existing.durationMinutes ?? 60;
  const scheduleChanged =
    patch.scheduledDate !== undefined ||
    patch.startTime !== undefined ||
    patch.durationMinutes !== undefined;

  let scheduleUpdates: Partial<typeof liveSessions.$inferInsert> = {};
  if (scheduleChanged) {
    const start = parseLiveStart(nextDate, nextTime) ?? existing.createdAt;
    scheduleUpdates = {
      scheduledDate: nextDate,
      startTime: nextTime,
      durationMinutes: nextDuration,
      joinWindowLabel: `Check-in until 15 min after ${nextTime}`,
      joinUntil: new Date(start.getTime() + 15 * 60 * 1000),
      endsAt: new Date(start.getTime() + nextDuration * 60 * 1000),
    };
  }

  const [row] = await db
    .update(liveSessions)
    .set({
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.rpsWeek !== undefined ? { rpsWeek: patch.rpsWeek } : {}),
      ...scheduleUpdates,
      updatedAt: new Date(),
    })
    .where(eq(liveSessions.id, sessionId))
    .returning();
  return row ?? null;
}

export async function deleteLiveSessionRecord(sessionId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .delete(liveSessions)
    .where(eq(liveSessions.id, sessionId))
    .returning({ id: liveSessions.id });
  return rows.length > 0;
}

export async function updateLiveSessionElementsRecord(
  sessionId: string,
  elements: ActivityElement[],
  saveVersionLabel?: string,
  activities?: ActivityMeta[] | null
) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(liveSessions)
    .where(eq(liveSessions.id, sessionId))
    .limit(1);
  if (!existing) return null;

  const existingActivities = (existing.activities as ActivityMeta[] | null | undefined) ?? undefined;
  const nextActivities: ActivityMeta[] | null =
    activities === undefined ? (existingActivities ?? null) : activities;

  const prevVersions = (existing.versions as ActivityVersion[]) ?? [];
  const nowLabel = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const nextVersions = saveVersionLabel
    ? [
        {
          id: `ver-${Date.now()}`,
          savedAt: `Today, ${nowLabel}`,
          label: saveVersionLabel,
          elements: JSON.parse(JSON.stringify(elements)),
          ...(nextActivities ? { activities: JSON.parse(JSON.stringify(nextActivities)) } : {}),
        },
        ...prevVersions,
      ]
    : prevVersions;

  const [row] = await db
    .update(liveSessions)
    .set({ elements, activities: nextActivities, versions: nextVersions, updatedAt: new Date() })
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

  const restoredElements = JSON.parse(JSON.stringify(ver.elements));
  const restoredActivities: ActivityMeta[] | null = Array.isArray(ver.activities)
    ? JSON.parse(JSON.stringify(ver.activities))
    : null;
  const nowLabel = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const nextVersions: ActivityVersion[] = [
    {
      id: `ver-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      savedAt: `Today, ${nowLabel}`,
      label: `Restored: ${ver.label}`,
      elements: JSON.parse(JSON.stringify(restoredElements)),
      ...(restoredActivities ? { activities: JSON.parse(JSON.stringify(restoredActivities)) } : {}),
    },
    ...versions,
  ];

  const [row] = await db
    .update(liveSessions)
    .set({
      elements: restoredElements,
      activities: restoredActivities,
      versions: nextVersions,
      updatedAt: new Date(),
    })
    .where(eq(liveSessions.id, sessionId))
    .returning();
  return row;
}

export async function publishLiveSessionRecord(
  sessionId: string,
  status: LiveClassSession['status']
) {
  const db = getDb();
  const [existing] = await db.select().from(liveSessions).where(eq(liveSessions.id, sessionId)).limit(1);
  if (!existing) return null;
  const startsAt = parseLiveStart(existing.scheduledDate, existing.startTime) ?? existing.createdAt;
  const joinUntil = status === 'live' ? new Date(startsAt.getTime() + 15 * 60_000) : existing.joinUntil;
  const [row] = await db
    .update(liveSessions)
    .set({ status, joinWindowOpen: status === 'live', ...(status === 'live' ? { joinUntil } : {}), updatedAt: new Date() })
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
  // Store real ISO timestamps; the UI formats them in Asia/Jakarta and late detection parses them.
  const nowLabel = now.toISOString();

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
      revision: existing.revision,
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
      revision: 0,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  return {
    studentId,
    checkedInAt: nowLabel,
    lastSavedAt: nowLabel,
    answers: {},
    revision: 0,
  };
}

export async function saveLiveAnswerRecord(
  sessionId: string,
  studentId: string,
  answersPatch: Record<string, unknown>,
  baseRevision: number
): Promise<{ attempt: LiveStudentAttempt; conflict?: { current: Record<string, unknown>; revision: number }; final?: true }> {
  const db = getDb();
  const now = new Date();
  const nowLabel = now.toISOString();

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(liveAttempts)
      .where(and(eq(liveAttempts.sessionId, sessionId), eq(liveAttempts.studentId, studentId)))
      .for('update');

    if (existing) {
      if (existing.submittedAt) return { attempt: mapAttempt(existing), final: true };
      const current = (existing.answers as Record<string, unknown>) ?? {};
      if (existing.revision !== baseRevision) return { attempt: mapAttempt(existing), conflict: { current, revision: existing.revision } };
      const nextAnswers = { ...current, ...answersPatch };
      const [updated] = await tx
        .update(liveAttempts)
        .set({ answers: nextAnswers, revision: existing.revision + 1, lastSavedAt: nowLabel, updatedAt: now })
        .where(eq(liveAttempts.id, existing.id))
        .returning();
      return {
        attempt: {
          studentId: updated.studentId,
          checkedInAt: updated.checkedInAt,
          submittedAt: updated.submittedAt ?? undefined,
          lastSavedAt: updated.lastSavedAt,
          answers: nextAnswers,
          feedback: updated.feedback ?? undefined,
          score: updated.score ?? undefined,
          revision: updated.revision,
        },
      };
    }

    const answers = answersPatch;
    await tx.insert(liveAttempts).values({
      id: `la-${sessionId}-${studentId}`,
      sessionId,
      studentId,
      checkedInAt: nowLabel,
      lastSavedAt: nowLabel,
      answers,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    });
    return { attempt: { studentId, checkedInAt: nowLabel, lastSavedAt: nowLabel, answers, revision: 1 } };
  });
}

function mapAttempt(row: typeof liveAttempts.$inferSelect): LiveStudentAttempt {
  const rawOverrides = row.answerOverrides;
  const hasOverrides =
    rawOverrides !== null &&
    rawOverrides !== undefined &&
    typeof rawOverrides === 'object' &&
    !Array.isArray(rawOverrides) &&
    Object.keys(rawOverrides).length > 0;
  return {
    studentId: row.studentId,
    checkedInAt: row.checkedInAt,
    submittedAt: row.submittedAt ?? undefined,
    lastSavedAt: row.lastSavedAt,
    answers: (row.answers as Record<string, unknown>) ?? {},
    ...(hasOverrides ? { answerOverrides: rawOverrides as LiveAnswerOverrides } : {}),
    feedback: row.feedback ?? undefined,
    score: row.score ?? undefined,
    gradedAt: row.gradedAt ? row.gradedAt.toISOString() : undefined,
    revision: row.revision,
  };
}

export async function submitLiveAttemptRecord(
  sessionId: string,
  studentId: string
): Promise<LiveStudentAttempt | null | { issue: 'incomplete' | 'too_long' }> {
  const db = getDb();
  const now = new Date();
  // Store real ISO timestamps; the UI formats them in Asia/Jakarta and late detection parses them.
  const nowLabel = now.toISOString();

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

    // A concurrent submit that already won returns its stored result without
    // validating or scoring the same answers again.
    if (att.submittedAt) return mapAttempt(att);

    const elements = (sess.elements as ActivityElement[]) ?? [];
    const answers = (att.answers as Record<string, unknown>) ?? {};
    const issue = liveAnswerIssue(elements, answers);
    if (issue) return { issue };

    const autoScore = scoreLiveAnswers(elements, answers);

    const [updated] = await tx
      .update(liveAttempts)
      .set({
        submittedAt: nowLabel,
        lastSavedAt: nowLabel,
        score: autoScore,
        revision: att.revision + 1,
        updatedAt: now,
      })
      .where(eq(liveAttempts.id, att.id))
      .returning();

    return mapAttempt(updated);
  });
}

export async function gradeLiveAttemptRecord(
  sessionId: string,
  studentId: string,
  score: number,
  feedback: string,
  audit?: {
    actorId: string;
    actorName: string;
    actorRole?: string;
    sessionTitle: string;
    courseId: string;
    maxLivePoints: number;
  },
  options?: {
    answerOverrides?: LiveAnswerOverrides | null;
    baseRevision?: number;
  }
): Promise<
  | LiveStudentAttempt
  | null
  | { error: 'already_released' }
  | { error: 'revision_conflict'; attempt: LiveStudentAttempt }
> {
  const db = getDb();
  const now = new Date();
  return await db.transaction(async (tx) => {
    const [sess] = await tx
      .select({ id: liveSessions.id, resultsReleasedAt: liveSessions.resultsReleasedAt })
      .from(liveSessions)
      .where(eq(liveSessions.id, sessionId))
      .limit(1);
    if (!sess) return null;
    if (sess.resultsReleasedAt) {
      return { error: 'already_released' as const };
    }

    const [existing] = await tx
      .select()
      .from(liveAttempts)
      .where(and(eq(liveAttempts.sessionId, sessionId), eq(liveAttempts.studentId, studentId)))
      .for('update');
    if (!existing) return null;

    if (
      options?.baseRevision !== undefined &&
      existing.revision !== options.baseRevision
    ) {
      return { error: 'revision_conflict' as const, attempt: mapAttempt(existing) };
    }

    const nextOverrides =
      options && 'answerOverrides' in options
        ? options.answerOverrides && Object.keys(options.answerOverrides).length > 0
          ? options.answerOverrides
          : null
        : existing.answerOverrides ?? null;

    const [updated] = await tx
      .update(liveAttempts)
      .set({
        score,
        feedback,
        answerOverrides: nextOverrides,
        gradedAt: now,
        revision: existing.revision + 1,
        updatedAt: now,
      })
      .where(eq(liveAttempts.id, existing.id))
      .returning();

    if (!updated) return null;

    if (audit) {
      await appendAudit(
        {
          category: 'grades',
          actorId: audit.actorId,
          actorName: audit.actorName,
          actorRole: audit.actorRole ?? 'dosen',
          action: 'Graded Live Class Attempt',
          target: `${audit.sessionTitle} · ${studentId}`,
          targetId: `${sessionId}:${studentId}`,
          courseId: audit.courseId,
          details: `Score: ${score}/${audit.maxLivePoints}.`,
        },
        tx
      );
    }

    return mapAttempt(updated);
  });
}

export async function releaseLiveSessionResultsRecord(
  sessionId: string,
  audit?: {
    actorId: string;
    actorName: string;
    actorRole?: string;
    courseId: string;
    sessionTitle: string;
  }
): Promise<
  | null
  | { error: 'not_completed' }
  | { resultsReleasedAt: string; alreadyReleased: boolean }
> {
  const db = getDb();
  const now = new Date();
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(liveSessions)
      .where(eq(liveSessions.id, sessionId))
      .for('update');
    if (!existing) return null;
    if (existing.status !== 'completed') return { error: 'not_completed' as const };
    if (existing.resultsReleasedAt) {
      return {
        resultsReleasedAt: existing.resultsReleasedAt.toISOString(),
        alreadyReleased: true,
      };
    }

    const [updated] = await tx
      .update(liveSessions)
      .set({ resultsReleasedAt: now, updatedAt: now })
      .where(eq(liveSessions.id, sessionId))
      .returning();

    if (audit) {
      await appendAudit(
        {
          category: 'grades',
          actorId: audit.actorId,
          actorName: audit.actorName,
          actorRole: audit.actorRole ?? 'dosen',
          action: 'Released Live Class Results',
          target: audit.sessionTitle,
          targetId: sessionId,
          courseId: audit.courseId,
          details: 'Lecturer explicitly released live class results to students.',
        },
        tx
      );
    }

    return {
      resultsReleasedAt: (updated?.resultsReleasedAt ?? now).toISOString(),
      alreadyReleased: false,
    };
  });
}
