/** Sorts the files in a course root into folders, after the lecturer approved the plan, and can take it back. */
import crypto from 'crypto';
import { and, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { aiUndos, assignments, courseFiles, courseFolders, courses, lessons, liveSessions } from '../db/schema.ts';
import { readDocxHeading } from '../docxHeading.ts';
import { readPrivateFileObject } from '../storageService.ts';
import { findReferencedFileIdsInValue } from '../../src/shared/fileVisibility.ts';
import { isNetzwerkFile, needsHeading, placeFile, planTidy, type SheetHeading, type TidyPlan } from '../../src/shared/fileTidy.ts';
import { claimUndo, saveUndo } from './aiUndoRepo.ts';

const UNDO_KIND = 'files_tidy';
const UNDO_MINUTES = 7 * 24 * 60;
const MAX_READ_BYTES = 5 * 1024 * 1024;
const READS_AT_ONCE = 8;

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];
interface UndoData {
  moved: { id: string; from: string; name: string; folderId: string }[];
  trashed: string[];
  folders: string[];
}
export class TidyError extends Error {}

/** Files never change under the same checksum, so each sheet is read from storage once. */
const headingCache = new Map<string, SheetHeading | null>();

async function readHeadings(files: (typeof courseFiles.$inferSelect)[]): Promise<Map<string, SheetHeading | null>> {
  const found = new Map<string, SheetHeading | null>();
  const queue = files.filter((f) => f.folderId === null && f.storagePath && f.sizeBytes <= MAX_READ_BYTES && needsHeading(f.name));
  const next = async (): Promise<void> => {
    for (let f = queue.pop(); f; f = queue.pop()) {
      const key = f.checksumSha256;
      let heading = key ? headingCache.get(key) : undefined;
      if (heading === undefined) {
        const bytes = await readPrivateFileObject(f.storagePath!);
        // An unreadable file goes to the review folder; it is not remembered, so the next plan tries again.
        heading = bytes ? readDocxHeading(bytes) : null;
        if (key && bytes) {
          if (headingCache.size >= 5000) headingCache.clear();
          headingCache.set(key, heading);
        }
      }
      found.set(f.id, heading);
    }
  };
  await Promise.all(Array.from({ length: READS_AT_ONCE }, next));
  return found;
}

export async function buildTidyPlan(courseId: string): Promise<TidyPlan & { token: string }> {
  const db = getDb();
  const [files, lessonRows, assignmentRows, liveRows] = await Promise.all([
    db.select().from(courseFiles).where(and(eq(courseFiles.courseId, courseId), eq(courseFiles.trashed, false))),
    db.select().from(lessons).where(eq(lessons.courseId, courseId)),
    db.select().from(assignments).where(eq(assignments.courseId, courseId)),
    db.select().from(liveSessions).where(eq(liveSessions.courseId, courseId)),
  ]);
  const ids = new Set(files.map((f) => f.id));
  const usedIds = new Set<string>();
  const liveTitles = new Map<string, string[]>();
  for (const row of [...lessonRows, ...assignmentRows]) for (const id of findReferencedFileIdsInValue(row, ids, 20)) usedIds.add(id);
  for (const row of liveRows) {
    for (const id of findReferencedFileIdsInValue(row, ids, 20)) {
      usedIds.add(id);
      liveTitles.set(id, [...(liveTitles.get(id) ?? []), row.title]);
    }
  }
  const plan = planTidy({
    files: files.map((f) => ({ ...f, checksum: f.checksumSha256 })),
    headings: await readHeadings(files),
    liveTitles,
    usedIds,
  });
  return { ...plan, token: crypto.createHash('sha256').update(JSON.stringify(plan)).digest('hex') };
}

/** Serialises everything that creates folders in one course, so two requests cannot make the same folder twice. */
const lockCourse = (tx: Tx, courseId: string) =>
  tx.select({ id: courses.id }).from(courses).where(eq(courses.id, courseId)).for('update');

async function folderFinder(tx: Tx, courseId: string) {
  const key = (parentId: string | null, name: string) => `${parentId ?? ''}/${name.toLowerCase()}`;
  const known = new Map(
    (await tx.select().from(courseFolders).where(eq(courseFolders.courseId, courseId))).map((f) => [key(f.parentId, f.name), f.id])
  );
  const created: string[] = [];
  const find = async (path: readonly string[]): Promise<string> => {
    let parentId: string | null = null;
    for (const name of path) {
      let id: string | undefined = known.get(key(parentId, name));
      if (!id) {
        id = `fld-${crypto.randomUUID()}`;
        await tx.insert(courseFolders).values({ id, courseId, parentId, name, createdAtLabel: 'Just now' });
        known.set(key(parentId, name), id);
        created.push(id);
      }
      parentId = id;
    }
    return parentId!;
  };
  return { find, created };
}

export async function applyTidyPlan(params: { courseId: string; actorId: string; token: string }) {
  const { courseId, actorId, token } = params;
  const plan = await buildTidyPlan(courseId);
  if (plan.token !== token) return null;
  if (plan.moves.length === 0 && plan.duplicates.length === 0) throw new TidyError('There is nothing to tidy.');
  return await getDb().transaction(async (tx) => {
    await lockCourse(tx, courseId);
    const folders = await folderFinder(tx, courseId);
    const data: UndoData = { moved: [], trashed: plan.duplicates.map((d) => d.fileId), folders: folders.created };
    const now = new Date();
    const inRoot = and(eq(courseFiles.courseId, courseId), isNull(courseFiles.folderId), eq(courseFiles.trashed, false));
    for (const move of plan.moves) {
      const folderId = await folders.find(move.path);
      const rows = await tx
        .update(courseFiles)
        .set({ folderId, name: move.name, updatedAt: now })
        .where(and(eq(courseFiles.id, move.fileId), eq(courseFiles.name, move.from), inRoot))
        .returning({ id: courseFiles.id });
      if (rows.length !== 1) throw new TidyError('A file was changed just now. Open the plan again.');
      data.moved.push({ id: move.fileId, from: move.from, name: move.name, folderId });
    }
    if (data.trashed.length > 0) {
      const rows = await tx
        .update(courseFiles)
        .set({ trashed: true, deletedAt: now, updatedAt: now })
        .where(and(inArray(courseFiles.id, data.trashed), inRoot))
        .returning({ id: courseFiles.id });
      if (rows.length !== data.trashed.length) throw new TidyError('A file was changed just now. Open the plan again.');
    }
    const undo = await saveUndo(
      { courseId, actorId, kind: UNDO_KIND, title: 'Tidy files', data: { ...data } },
      tx,
      UNDO_MINUTES
    );
    return { moved: data.moved.length, trashed: data.trashed.length, folders: data.folders.length, undo };
  });
}

export async function findTidyUndo(courseId: string, actorId: string): Promise<{ id: string; expiresAt: string } | null> {
  const [row] = await getDb()
    .select()
    .from(aiUndos)
    .where(
      and(
        eq(aiUndos.courseId, courseId), eq(aiUndos.actorId, actorId), eq(aiUndos.kind, UNDO_KIND),
        isNull(aiUndos.usedAt), gt(aiUndos.expiresAt, new Date())
      )
    )
    .orderBy(desc(aiUndos.createdAt))
    .limit(1);
  return row ? { id: row.id, expiresAt: row.expiresAt.toISOString() } : null;
}

/** Puts files back that are still where the tidy left them; anything the lecturer changed since stays. */
export async function undoTidy(params: { courseId: string; actorId: string; undoId: string }): Promise<{ restored: number; kept: number; keptNames: string[] }> {
  const { courseId, actorId, undoId } = params;
  return await getDb().transaction(async (tx) => {
    await lockCourse(tx, courseId);
    const [row] = await tx
      .select()
      .from(aiUndos)
      .where(and(eq(aiUndos.id, undoId), eq(aiUndos.courseId, courseId), eq(aiUndos.actorId, actorId), eq(aiUndos.kind, UNDO_KIND)));
    if (!row || !(await claimUndo(undoId, tx))) throw new TidyError('This can no longer be undone.');
    const data = row.data as UndoData;
    const now = new Date();
    let restored = 0;
    const keptNames: string[] = [];
    for (const m of data.moved) {
      const rows = await tx
        .update(courseFiles)
        .set({ folderId: null, name: m.from, updatedAt: now })
        .where(
          and(eq(courseFiles.id, m.id), eq(courseFiles.courseId, courseId), eq(courseFiles.folderId, m.folderId), eq(courseFiles.name, m.name))
        )
        .returning({ id: courseFiles.id });
      restored += rows.length;
      if (rows.length === 0) keptNames.push(m.name);
    }
    if (data.trashed.length > 0) {
      const rows = await tx
        .update(courseFiles)
        .set({ trashed: false, deletedAt: null, updatedAt: now })
        .where(and(inArray(courseFiles.id, data.trashed), eq(courseFiles.courseId, courseId), eq(courseFiles.trashed, true)))
        .returning({ id: courseFiles.id });
      restored += rows.length;
    }
    // Folders were made parents first; only the empty ones go.
    for (const id of [...data.folders].reverse()) {
      const [file] = await tx.select({ id: courseFiles.id }).from(courseFiles).where(eq(courseFiles.folderId, id)).limit(1);
      const [child] = await tx.select({ id: courseFolders.id }).from(courseFolders).where(eq(courseFolders.parentId, id)).limit(1);
      if (!file && !child) await tx.delete(courseFolders).where(and(eq(courseFolders.id, id), eq(courseFolders.courseId, courseId)));
    }
    return { restored, kept: data.moved.length + data.trashed.length - restored, keptNames };
  });
}

/** Where a new upload belongs. Null keeps it in the course root. */
export async function placeNewUpload(
  courseId: string,
  name: string,
  bytes: Buffer
): Promise<{ folderId: string; name: string; path: string[] } | null> {
  const heading = needsHeading(name) && bytes.byteLength <= MAX_READ_BYTES ? readDocxHeading(bytes) : null;
  return await getDb().transaction(async (tx) => {
    await lockCourse(tx, courseId);
    const names = await tx
      .select({ name: courseFiles.name, folderId: courseFiles.folderId })
      .from(courseFiles)
      .where(and(eq(courseFiles.courseId, courseId), eq(courseFiles.trashed, false)));
    const place = placeFile({ name, heading }, isNetzwerkFile(name) || names.some((f) => isNetzwerkFile(f.name)));
    if (!place) return null;
    const folderId = await (await folderFinder(tx, courseId)).find(place.path);
    let finalName = place.name;
    if (finalName !== name) {
      const taken = new Set(names.filter((f) => f.folderId === folderId).map((f) => f.name));
      for (let i = 2; taken.has(finalName); i++) finalName = place.name.replace(/(\.[^.]+)?$/, ` (${i})$1`);
    }
    return { folderId, name: finalName, path: place.path };
  });
}
