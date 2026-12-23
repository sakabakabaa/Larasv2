/**
 * One grade book per class. A class gets its own columns the moment it has students; scores follow
 * a student who changes class where the columns are the same work (task, live session, attendance).
 */
import crypto from 'crypto';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  courseSections,
  enrollments,
  gradebookColumns,
  gradebookEntries,
  liveAttempts,
  liveSessions,
  users,
} from '../db/schema.ts';
import type {
  AssessmentComponent,
  ClassGradebook,
  GradebookEntryStatus,
  HeldClassScore,
} from '../../src/types/lms.ts';
import { appendAudit } from './auditRepo.ts';

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];
type ColumnRow = typeof gradebookColumns.$inferSelect;

const newColumnId = () => `gbcol-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;

/** Settings of every class that has its own grade book, for these courses. */
export async function listClassGradebooks(courseIds: string[]): Promise<ClassGradebook[]> {
  if (courseIds.length === 0) return [];
  const rows = await getDb()
    .select()
    .from(courseSections)
    .where(and(inArray(courseSections.courseId, courseIds), eq(courseSections.gradebookReady, true)))
    .orderBy(asc(courseSections.sortOrder), asc(courseSections.createdAt), asc(courseSections.id));
  return rows.map((r) => ({
    courseId: r.courseId,
    sectionId: r.id,
    assessmentComponents: (r.assessmentComponents as AssessmentComponent[] | null) ?? null,
    emptyCellMode: r.emptyCellMode ?? null,
  }));
}

/** Copies a column into another class's book. The caller decides what carries over beyond the setup. */
function copyColumn(col: ColumnRow, sectionId: string | null, keepState: boolean): typeof gradebookColumns.$inferInsert {
  const now = new Date();
  return {
    ...col,
    id: newColumnId(),
    sectionId,
    originId: col.originId ?? col.id,
    published: keepState && col.published,
    locked: keepState && col.locked,
    createdAt: now,
    updatedAt: now,
  };
}

/** True when a live session belongs to this class: set explicitly, or by who took part. */
async function liveSessionFitsClass(tx: Tx, sessionId: string, sectionId: string): Promise<boolean> {
  const [session] = await tx
    .select({ sectionId: liveSessions.sectionId })
    .from(liveSessions)
    .where(eq(liveSessions.id, sessionId))
    .limit(1);
  if (!session) return false;
  if (session.sectionId) return session.sectionId === sectionId;
  const classes = await tx
    .selectDistinct({ sectionId: enrollments.sectionId })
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
    .where(eq(liveAttempts.sessionId, sessionId));
  const known = classes.map((c) => c.sectionId).filter(Boolean);
  return known.length === 0 || known.includes(sectionId);
}

/**
 * Gives a class its own columns if it has none yet. They start as a copy of the shared book, or of
 * the first class that already has one (setup only: no scores, not published, not locked).
 */
export async function ensureClassGradebook(tx: Tx, courseId: string, sectionId: string): Promise<void> {
  const [section] = await tx
    .select()
    .from(courseSections)
    .where(and(eq(courseSections.id, sectionId), eq(courseSections.courseId, courseId)))
    .for('update');
  if (!section || section.gradebookReady) return;

  const [sibling] = await tx
    .select()
    .from(courseSections)
    .where(and(eq(courseSections.courseId, courseId), eq(courseSections.gradebookReady, true)))
    .orderBy(asc(courseSections.sortOrder), asc(courseSections.createdAt), asc(courseSections.id))
    .limit(1);
  const [unassigned] = await tx
    .select({ id: enrollments.id })
    .from(enrollments)
    .where(and(eq(enrollments.courseId, courseId), eq(enrollments.status, 'active'), isNull(enrollments.sectionId)))
    .limit(1);
  const fromSibling = Boolean(sibling) && !unassigned;

  const source = await tx
    .select()
    .from(gradebookColumns)
    .where(
      and(
        eq(gradebookColumns.courseId, courseId),
        fromSibling ? eq(gradebookColumns.sectionId, sibling.id) : isNull(gradebookColumns.sectionId)
      )
    );
  const copies: (typeof gradebookColumns.$inferInsert)[] = [];
  for (const col of source) {
    if (col.sourceType === 'live_session' && !(await liveSessionFitsClass(tx, col.sourceId ?? '', sectionId))) continue;
    copies.push(copyColumn(col, sectionId, !fromSibling));
  }
  if (copies.length > 0) await tx.insert(gradebookColumns).values(copies);
  await tx
    .update(courseSections)
    .set({
      gradebookReady: true,
      ...(fromSibling
        ? { assessmentComponents: sibling.assessmentComponents, emptyCellMode: sibling.emptyCellMode }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(courseSections.id, sectionId));
}

/**
 * After a class change, moves each student's scores into their current class's book. Task, live
 * session and attendance scores always follow. A manual score (UTS, UAS) from another class stays
 * where it is and is returned in `held`, unless `includeManual` says the lecturer wants it moved.
 */
export async function moveStudentsToTheirBook(
  tx: Tx,
  courseId: string,
  studentIds: string[],
  options: { includeManual?: boolean } = {}
): Promise<{ moved: number; held: HeldClassScore[] }> {
  const held: HeldClassScore[] = [];
  let moved = 0;
  if (studentIds.length === 0) return { moved, held };

  const students = await tx
    .select({
      studentId: enrollments.studentId,
      name: users.name,
      sectionId: courseSections.id,
      ready: courseSections.gradebookReady,
    })
    .from(enrollments)
    .innerJoin(users, eq(users.id, enrollments.studentId))
    .leftJoin(courseSections, eq(courseSections.id, enrollments.sectionId))
    .where(
      and(
        eq(enrollments.courseId, courseId),
        eq(enrollments.status, 'active'),
        inArray(enrollments.studentId, studentIds)
      )
    );
  const bookOf = new Map(students.map((s) => [s.studentId, { name: s.name, book: s.ready ? s.sectionId : null }]));

  const columns = await tx.select().from(gradebookColumns).where(eq(gradebookColumns.courseId, courseId));
  const columnById = new Map(columns.map((c) => [c.id, c]));
  const entries = await tx
    .select()
    .from(gradebookEntries)
    .where(and(eq(gradebookEntries.courseId, courseId), inArray(gradebookEntries.studentId, studentIds)))
    .orderBy(asc(gradebookEntries.updatedAt));
  const entryAt = new Map(entries.map((e) => [`${e.columnId}:${e.studentId}`, e]));

  for (const entry of entries) {
    const student = bookOf.get(entry.studentId);
    const from = columnById.get(entry.columnId);
    if (!student || !from || from.sectionId === student.book) continue;

    const inBook = columns.filter((c) => c.sectionId === student.book && c.sourceType === from.sourceType);
    let target =
      from.sourceType === 'manual'
        ? inBook.find((c) => (c.originId ?? c.id) === (from.originId ?? from.id))
        : inBook.find((c) => c.sourceId === from.sourceId);

    if (from.sourceType === 'manual' && from.sectionId !== null && !(options.includeManual && target)) {
      if (entry.score !== null || entry.status !== 'normal') {
        held.push({
          studentId: entry.studentId,
          studentName: student.name,
          title: from.title,
          score: entry.score,
          status: entry.status as GradebookEntryStatus,
          canMove: Boolean(target),
        });
      }
      continue;
    }
    if (!target) {
      // A live session the new class did not hold has no place in its book; the score stays put.
      if (from.sourceType === 'live_session') continue;
      const [created] = await tx
        .insert(gradebookColumns)
        .values(copyColumn(from, student.book, false))
        .returning();
      columns.push(created);
      columnById.set(created.id, created);
      target = created;
    }

    const existing = entryAt.get(`${target.id}:${entry.studentId}`);
    if (existing) {
      // Both books hold a score for the same work: the most recent one wins.
      if (existing.updatedAt > entry.updatedAt) continue;
      await tx.delete(gradebookEntries).where(eq(gradebookEntries.id, existing.id));
    }
    // A different maximum in the new class keeps the same percentage.
    const factor = target.maxPoints / from.maxPoints;
    await tx
      .update(gradebookEntries)
      .set({
        columnId: target.id,
        ...(entry.score !== null && factor !== 1
          ? { score: Math.round(entry.score * factor * 100) / 100 }
          : {}),
      })
      .where(eq(gradebookEntries.id, entry.id));
    entryAt.delete(`${entry.columnId}:${entry.studentId}`);
    entryAt.set(`${target.id}:${entry.studentId}`, { ...entry, columnId: target.id });
    moved += 1;
  }
  return { moved, held };
}

/** Moves the manual scores the lecturer chose to bring along after a class change. */
export async function moveHeldScores(courseId: string, studentIds: string[]) {
  return await getDb().transaction((tx) =>
    moveStudentsToTheirBook(tx, courseId, studentIds, { includeManual: true })
  );
}

/**
 * Opens the books a course still misses, and moves existing scores into them: every class with
 * students (they can lack a book after a bulk import), plus the named class even if it is empty.
 */
export async function openClassGradebooks(courseId: string, sectionId: string | null): Promise<void> {
  await getDb().transaction(async (tx) => {
    if (sectionId) {
      const [named] = await tx
        .select({ ready: courseSections.gradebookReady })
        .from(courseSections)
        .where(eq(courseSections.id, sectionId));
      if (named?.ready) return;
    }
    const rows = await tx
      .selectDistinct({ sectionId: courseSections.id })
      .from(courseSections)
      .innerJoin(enrollments, and(eq(enrollments.sectionId, courseSections.id), eq(enrollments.status, 'active')))
      .where(and(eq(courseSections.courseId, courseId), eq(courseSections.gradebookReady, false)));
    for (const row of rows) await ensureClassGradebook(tx, courseId, row.sectionId);
    if (sectionId) await ensureClassGradebook(tx, courseId, sectionId);
    if (rows.length === 0) return;
    const active = await tx
      .select({ studentId: enrollments.studentId })
      .from(enrollments)
      .where(and(eq(enrollments.courseId, courseId), eq(enrollments.status, 'active')));
    await moveStudentsToTheirBook(tx, courseId, active.map((a) => a.studentId));
  });
}

/** Active students whose grades live in this book (null = students without a class). */
export async function listBookStudentIds(
  executor: Pick<Tx, 'select'>,
  courseId: string,
  sectionId: string | null
): Promise<string[]> {
  const rows = await executor
    .select({ studentId: enrollments.studentId })
    .from(enrollments)
    .leftJoin(courseSections, eq(courseSections.id, enrollments.sectionId))
    .where(
      and(
        eq(enrollments.courseId, courseId),
        eq(enrollments.status, 'active'),
        sectionId
          ? eq(enrollments.sectionId, sectionId)
          : sql`(${enrollments.sectionId} IS NULL OR ${courseSections.gradebookReady} = false)`
      )
    );
  return rows.map((r) => r.studentId);
}

/** Changes one class's empty-score rule and records it. */
export async function setClassEmptyCellMode(
  courseId: string,
  sectionId: string,
  mode: 'skip' | 'zero',
  actor: { id: string; name: string; role: string }
): Promise<boolean> {
  return await getDb().transaction(async (tx) => {
    const [updated] = await tx
      .update(courseSections)
      .set({ emptyCellMode: mode, updatedAt: new Date() })
      .where(and(eq(courseSections.id, sectionId), eq(courseSections.courseId, courseId)))
      .returning({ name: courseSections.name });
    if (!updated) return false;
    await appendAudit(
      {
        category: 'grades',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'Updated Empty Cell Mode',
        target: updated.name,
        targetId: sectionId,
        courseId,
        details: `Empty score cells now ${mode === 'zero' ? 'count as 0' : 'are ignored'} in final grades of this class.`,
      },
      tx
    );
    return true;
  });
}

/** Drops a class's own weights so it follows the RPS again. */
export async function clearClassWeights(courseId: string, sectionId: string): Promise<void> {
  await getDb()
    .update(courseSections)
    .set({ assessmentComponents: null, updatedAt: new Date() })
    .where(and(eq(courseSections.id, sectionId), eq(courseSections.courseId, courseId)));
}
