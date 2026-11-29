import crypto from 'crypto';
import { and, desc, eq } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { lessonPlanRevisions, lessonPlans } from '../db/schema.ts';
import type {
  LessonPlan,
  LessonPlanActivity,
  LessonPlanRevision,
  LessonPlanSnapshot,
} from '../../src/types/lms';

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

function sanitizeStringList(value: unknown, maxItems = 40, maxLen = 500): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (trimmed) result.push(trimmed);
    if (result.length >= maxItems) break;
  }
  return result;
}

function sanitizeActivities(value: unknown): LessonPlanActivity[] {
  if (!Array.isArray(value)) return [];
  const result: LessonPlanActivity[] = [];
  for (let i = 0; i < value.length && result.length < 30; i += 1) {
    const raw = value[i] as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') continue;
    const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 240) : '';
    if (!title) continue;
    const rawMin = Number(raw.minutes);
    const minutes = Number.isFinite(rawMin) ? Math.max(0, Math.min(600, Math.round(rawMin))) : 15;
    const id =
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim().slice(0, 64)
        : `act-${i + 1}`;
    const notes = typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim().slice(0, 500) : undefined;
    result.push({ id, title, minutes, ...(notes ? { notes } : {}) });
  }
  return result;
}

function normalizeSnapshot(input: Partial<LessonPlanSnapshot>, fallbackWeek = 1): LessonPlanSnapshot {
  const rawWeek = Number(input.week);
  const week = Number.isFinite(rawWeek) ? Math.max(1, Math.min(32, Math.round(rawWeek))) : fallbackWeek;
  const rawDur = Number(input.durationMinutes);
  const durationMinutes = Number.isFinite(rawDur)
    ? Math.max(0, Math.min(1440, Math.round(rawDur)))
    : 90;
  return {
    title: typeof input.title === 'string' ? input.title.trim().slice(0, 200) : '',
    week,
    objectives: sanitizeStringList(input.objectives, 25, 400),
    activities: sanitizeActivities(input.activities),
    materials: sanitizeStringList(input.materials, 30, 300),
    durationMinutes,
    outcomeCodes: Array.from(new Set(sanitizeStringList(input.outcomeCodes, 30, 40))),
  };
}

function toLessonPlanDto(row: typeof lessonPlans.$inferSelect): LessonPlan {
  const snapshot = normalizeSnapshot(
    {
      title: row.title,
      week: row.week,
      objectives: row.objectives as string[],
      activities: row.activities as LessonPlanActivity[],
      materials: row.materials as string[],
      durationMinutes: row.durationMinutes,
      outcomeCodes: row.outcomeCodes as string[],
    },
    row.week
  );
  return {
    id: row.id,
    courseId: row.courseId,
    sectionId: row.sectionId,
    ...snapshot,
    currentRevision: row.currentRevision,
    updatedById: row.updatedById ?? null,
    updatedByName: row.updatedByName ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toRevisionDto(row: typeof lessonPlanRevisions.$inferSelect): LessonPlanRevision {
  const rawSnap = (row.snapshot ?? {}) as Partial<LessonPlanSnapshot>;
  return {
    id: row.id,
    lessonPlanId: row.lessonPlanId,
    courseId: row.courseId,
    sectionId: row.sectionId,
    revisionNumber: row.revisionNumber,
    snapshot: normalizeSnapshot(rawSnap),
    changeNote: row.changeNote ?? '',
    restoredFromRevision: row.restoredFromRevision ?? null,
    createdById: row.createdById ?? null,
    createdByName: row.createdByName ?? '',
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listLessonPlansByCourse(courseId: string): Promise<LessonPlan[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(lessonPlans)
    .where(eq(lessonPlans.courseId, courseId))
    .orderBy(lessonPlans.week, lessonPlans.sectionId);
  return rows.map(toLessonPlanDto);
}

export async function getLessonPlanBySection(
  courseId: string,
  sectionId: string
): Promise<LessonPlan | null> {
  const db = getDb();
  const rows = await db
    .select()
    .from(lessonPlans)
    .where(and(eq(lessonPlans.courseId, courseId), eq(lessonPlans.sectionId, sectionId)))
    .limit(1);
  return rows[0] ? toLessonPlanDto(rows[0]) : null;
}

export async function listLessonPlanRevisions(
  courseId: string,
  sectionId: string
): Promise<{ plan: LessonPlan | null; revisions: LessonPlanRevision[] }> {
  const db = getDb();
  const planRows = await db
    .select()
    .from(lessonPlans)
    .where(and(eq(lessonPlans.courseId, courseId), eq(lessonPlans.sectionId, sectionId)))
    .limit(1);
  if (!planRows[0]) {
    return { plan: null, revisions: [] };
  }
  const revRows = await db
    .select()
    .from(lessonPlanRevisions)
    .where(eq(lessonPlanRevisions.lessonPlanId, planRows[0].id))
    .orderBy(desc(lessonPlanRevisions.revisionNumber));
  return {
    plan: toLessonPlanDto(planRows[0]),
    revisions: revRows.map(toRevisionDto),
  };
}

export async function upsertLessonPlan(params: {
  id?: string;
  courseId: string;
  sectionId: string;
  snapshot: Partial<LessonPlanSnapshot>;
  changeNote?: string;
  actorId: string | null;
  actorName: string;
}): Promise<{ plan: LessonPlan; revision: LessonPlanRevision }> {
  const db = getDb();
  const normalized = normalizeSnapshot(params.snapshot);
  const changeNote = (params.changeNote ?? '').trim().slice(0, 300);

  return db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(lessonPlans)
      .where(
        and(eq(lessonPlans.courseId, params.courseId), eq(lessonPlans.sectionId, params.sectionId))
      )
      .limit(1);

    const now = new Date();
    let planRow: typeof lessonPlans.$inferSelect;
    let nextRevision: number;

    if (existingRows[0]) {
      nextRevision = existingRows[0].currentRevision + 1;
      const [updated] = await tx
        .update(lessonPlans)
        .set({
          week: normalized.week,
          title: normalized.title,
          objectives: normalized.objectives,
          activities: normalized.activities,
          materials: normalized.materials,
          durationMinutes: normalized.durationMinutes,
          outcomeCodes: normalized.outcomeCodes,
          currentRevision: nextRevision,
          updatedById: params.actorId,
          updatedByName: params.actorName,
          updatedAt: now,
        })
        .where(eq(lessonPlans.id, existingRows[0].id))
        .returning();
      planRow = updated;
    } else {
      nextRevision = 1;
      const planId =
        params.id && params.id.trim() ? params.id.trim().slice(0, 100) : newId('lplan');
      const [inserted] = await tx
        .insert(lessonPlans)
        .values({
          id: planId,
          courseId: params.courseId,
          sectionId: params.sectionId,
          week: normalized.week,
          title: normalized.title,
          objectives: normalized.objectives,
          activities: normalized.activities,
          materials: normalized.materials,
          durationMinutes: normalized.durationMinutes,
          outcomeCodes: normalized.outcomeCodes,
          currentRevision: nextRevision,
          updatedById: params.actorId,
          updatedByName: params.actorName,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      planRow = inserted;
    }

    const [revRow] = await tx
      .insert(lessonPlanRevisions)
      .values({
        id: newId('lprev'),
        lessonPlanId: planRow.id,
        courseId: params.courseId,
        sectionId: params.sectionId,
        revisionNumber: nextRevision,
        snapshot: normalized,
        changeNote,
        restoredFromRevision: null,
        createdById: params.actorId,
        createdByName: params.actorName,
        createdAt: now,
      })
      .returning();

    return {
      plan: toLessonPlanDto(planRow),
      revision: toRevisionDto(revRow),
    };
  });
}

export async function restoreLessonPlanRevision(params: {
  courseId: string;
  sectionId: string;
  revisionId: string;
  actorId: string | null;
  actorName: string;
}): Promise<{ plan: LessonPlan; revision: LessonPlanRevision } | null> {
  const db = getDb();

  return db.transaction(async (tx) => {
    const planRows = await tx
      .select()
      .from(lessonPlans)
      .where(
        and(eq(lessonPlans.courseId, params.courseId), eq(lessonPlans.sectionId, params.sectionId))
      )
      .limit(1);
    const planRow = planRows[0];
    if (!planRow) return null;

    const targetRows = await tx
      .select()
      .from(lessonPlanRevisions)
      .where(
        and(
          eq(lessonPlanRevisions.id, params.revisionId),
          eq(lessonPlanRevisions.lessonPlanId, planRow.id)
        )
      )
      .limit(1);
    const targetRev = targetRows[0];
    if (!targetRev) return null;

    const restoredSnap = normalizeSnapshot(
      (targetRev.snapshot ?? {}) as Partial<LessonPlanSnapshot>,
      planRow.week
    );
    const nextRevision = planRow.currentRevision + 1;
    const now = new Date();

    const [updatedPlan] = await tx
      .update(lessonPlans)
      .set({
        week: restoredSnap.week,
        title: restoredSnap.title,
        objectives: restoredSnap.objectives,
        activities: restoredSnap.activities,
        materials: restoredSnap.materials,
        durationMinutes: restoredSnap.durationMinutes,
        outcomeCodes: restoredSnap.outcomeCodes,
        currentRevision: nextRevision,
        updatedById: params.actorId,
        updatedByName: params.actorName,
        updatedAt: now,
      })
      .where(eq(lessonPlans.id, planRow.id))
      .returning();

    const [newRev] = await tx
      .insert(lessonPlanRevisions)
      .values({
        id: newId('lprev'),
        lessonPlanId: planRow.id,
        courseId: params.courseId,
        sectionId: params.sectionId,
        revisionNumber: nextRevision,
        snapshot: restoredSnap,
        changeNote: `Restored from revision #${targetRev.revisionNumber}`,
        restoredFromRevision: targetRev.revisionNumber,
        createdById: params.actorId,
        createdByName: params.actorName,
        createdAt: now,
      })
      .returning();

    return {
      plan: toLessonPlanDto(updatedPlan),
      revision: toRevisionDto(newRev),
    };
  });
}
