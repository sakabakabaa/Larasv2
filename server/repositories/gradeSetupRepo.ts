/** Saves column and weight changes from the AI helper in one go, and takes them back in one go. */
import crypto from 'crypto';
import { isDeepStrictEqual } from 'node:util';
import { and, eq, inArray, max } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { courseSections, courses, gradebookColumns, gradebookEntries, users } from '../db/schema.ts';
import type { AssessmentComponent } from '../../src/types/lms.ts';
import type { GradeSetupWrites } from '../../src/shared/gradeSetup.ts';
import { claimUndo, saveUndo } from './aiUndoRepo.ts';

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];
type ColumnRow = typeof gradebookColumns.$inferSelect;
type EntryRow = typeof gradebookEntries.$inferSelect;

interface SetupUndo {
  sectionId: string | null;
  components: { before: AssessmentComponent[] | null; after: AssessmentComponent[] } | null;
  updated: Array<{ before: ColumnRow; after: ColumnRow }>;
  createdIds: string[];
  removed: { columns: ColumnRow[]; entries: EntryRow[] };
}

/** Values as they come back from JSON, so a stored row compares equal to a fresh one. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? null)) as T;
const withDates = <T extends { createdAt: Date; updatedAt: Date }>(row: T): T => ({
  ...row,
  createdAt: new Date(row.createdAt),
  updatedAt: new Date(row.updatedAt),
});

async function readComponents(tx: Tx, courseId: string, sectionId: string | null) {
  const [row] = sectionId
    ? await tx
        .select({ components: courseSections.assessmentComponents })
        .from(courseSections)
        .where(and(eq(courseSections.id, sectionId), eq(courseSections.courseId, courseId)))
        .for('update')
    : await tx.select({ components: courses.assessmentComponents }).from(courses).where(eq(courses.id, courseId)).for('update');
  if (!row) throw new Error('Class not found.');
  return (row.components as AssessmentComponent[] | null) ?? null;
}

async function writeComponents(tx: Tx, courseId: string, sectionId: string | null, components: AssessmentComponent[] | null) {
  const updatedAt = new Date();
  if (sectionId) {
    await tx.update(courseSections).set({ assessmentComponents: components, updatedAt }).where(eq(courseSections.id, sectionId));
  } else {
    await tx.update(courses).set({ assessmentComponents: components ?? [], updatedAt }).where(eq(courses.id, courseId));
  }
}

export async function applyGradeSetup(params: {
  courseId: string;
  sectionId: string | null;
  actorId: string;
  title: string;
  writes: GradeSetupWrites;
}): Promise<{ id: string; expiresAt: string }> {
  const { courseId, sectionId, writes } = params;
  return await getDb().transaction(async (tx) => {
    const before = await readComponents(tx, courseId, sectionId);
    const undo: SetupUndo = { sectionId, components: null, updated: [], createdIds: [], removed: { columns: [], entries: [] } };
    const inCourse = (id: string) => and(eq(gradebookColumns.id, id), eq(gradebookColumns.courseId, courseId), eq(gradebookColumns.locked, false));

    for (const id of writes.removeColumnIds) {
      const [column] = await tx.select().from(gradebookColumns).where(inCourse(id)).for('update');
      if (!column) throw new Error('A column was changed in the meantime. Ask again.');
      undo.removed.columns.push(column);
      undo.removed.entries.push(...(await tx.select().from(gradebookEntries).where(eq(gradebookEntries.columnId, id))));
      await tx.delete(gradebookColumns).where(eq(gradebookColumns.id, id));
    }
    for (const { id, ...patch } of writes.updateColumns) {
      const [old] = await tx
        .select()
        .from(gradebookColumns)
        .where(and(eq(gradebookColumns.id, id), eq(gradebookColumns.courseId, courseId)))
        .for('update');
      if (!old) throw new Error('A column was changed in the meantime. Ask again.');
      const [updated] = await tx
        .update(gradebookColumns)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(gradebookColumns.id, id))
        .returning();
      undo.updated.push({ before: old, after: updated });
    }
    if (writes.insertColumns.length > 0) {
      const [last] = await tx
        .select({ order: max(gradebookColumns.sortOrder) })
        .from(gradebookColumns)
        .where(eq(gradebookColumns.courseId, courseId));
      let sortOrder = last?.order ?? 0;
      for (const col of writes.insertColumns) {
        const id = `gbcol-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
        sortOrder += 10;
        await tx.insert(gradebookColumns).values({
          id, courseId, sectionId, sortOrder,
          sourceType: 'manual',
          title: col.title,
          kind: col.bonus ? 'bonus' : 'manual',
          componentCode: col.componentCode,
          weight: col.weight,
          maxPoints: col.maxPoints,
          bonusMax: col.bonus ? col.maxPoints : 0,
        });
        undo.createdIds.push(id);
      }
    }
    if (writes.components) {
      await writeComponents(tx, courseId, sectionId, writes.components);
      undo.components = { before, after: writes.components };
    }
    return await saveUndo(
      { courseId, actorId: params.actorId, kind: 'grade_setup', title: params.title, data: plain(undo) as unknown as Record<string, unknown> },
      tx
    );
  });
}

/** Everything goes back or nothing does: half a grade table would give wrong final grades. */
export async function undoGradeSetup(undoId: string, courseId: string, data: Record<string, unknown>): Promise<void> {
  const undo = data as unknown as SetupUndo;
  const changed = () => new Error('The grade table was changed after this, so it cannot be put back automatically.');
  await getDb().transaction(async (tx) => {
    if (!(await claimUndo(undoId, tx))) throw new Error('This can no longer be undone.');
    const current = await readComponents(tx, courseId, undo.sectionId);
    if (undo.components && !isDeepStrictEqual(plain(current), undo.components.after)) throw changed();

    if (undo.createdIds.length > 0) {
      const scores = await tx
        .select({ id: gradebookEntries.id })
        .from(gradebookEntries)
        .where(inArray(gradebookEntries.columnId, undo.createdIds))
        .limit(1);
      if (scores.length > 0) throw new Error('The new column already has scores, so it is kept. Delete it separately if you do not need it.');
      await tx.delete(gradebookColumns).where(inArray(gradebookColumns.id, undo.createdIds));
    }
    for (const { before, after } of undo.updated) {
      const [now] = await tx.select().from(gradebookColumns).where(eq(gradebookColumns.id, after.id)).for('update');
      const same = now && !now.locked && now.title === after.title && now.maxPoints === after.maxPoints && now.weight === after.weight;
      if (!same) throw changed();
      await tx
        .update(gradebookColumns)
        .set({ title: before.title, maxPoints: before.maxPoints, bonusMax: before.bonusMax, weight: before.weight, updatedAt: new Date() })
        .where(eq(gradebookColumns.id, after.id));
    }
    if (undo.removed.columns.length > 0) {
      await tx.insert(gradebookColumns).values(undo.removed.columns.map(withDates));
      const ids = [...new Set(undo.removed.entries.map((e) => e.studentId))];
      const known = ids.length ? await tx.select({ id: users.id }).from(users).where(inArray(users.id, ids)) : [];
      const stillThere = new Set(known.map((u) => u.id));
      const entries = undo.removed.entries.filter((e) => stillThere.has(e.studentId)).map(withDates);
      if (entries.length > 0) await tx.insert(gradebookEntries).values(entries);
    }
    if (undo.components) await writeComponents(tx, courseId, undo.sectionId, undo.components.before);
  });
}
