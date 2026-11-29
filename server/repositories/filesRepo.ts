import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { courseFiles, courseFolders, courseFolderSnapshots } from '../db/schema.ts';
import type {
  CourseFile,
  CourseFileKind,
  CourseFolder,
  CourseFolderSnapshot,
  CourseFolderSnapshotEntry,
  FileTagColor,
  FileVersion,
} from '../../src/types/lms.ts';

export interface StoredFileRecord extends CourseFile {
  storagePath?: string | null;
  sizeBytes?: number;
  mimeType?: string;
  checksumSha256?: string | null;
}

export function mapFolderRow(row: typeof courseFolders.$inferSelect): CourseFolder {
  return {
    id: row.id,
    courseId: row.courseId,
    parentId: row.parentId,
    name: row.name,
    createdAt: row.createdAtLabel,
    starred: row.starred,
  };
}

export function mapFileRow(row: typeof courseFiles.$inferSelect): StoredFileRecord {
  return {
    id: row.id,
    courseId: row.courseId,
    folderId: row.folderId,
    name: row.name,
    kind: row.kind as CourseFileKind,
    size: row.size,
    uploadedAt: row.uploadedAt,
    extractedText: row.extractedText,
    attachedToAI: row.attachedToAI,
    aiSuggestions: row.aiSuggestions ?? undefined,
    starred: row.starred,
    tags: (row.tags as FileTagColor[]) ?? [],
    trashed: row.trashed,
    deletedAt: row.deletedAt?.toISOString() ?? null,
    versions: (row.versions as FileVersion[]) ?? [],
    storagePath: row.storagePath,
    sizeBytes: row.sizeBytes,
    mimeType: row.mimeType,
    checksumSha256: row.checksumSha256,
  };
}

export async function listFoldersForCourses(courseIds: string[]): Promise<CourseFolder[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const rows = await db
    .select()
    .from(courseFolders)
    .where(inArray(courseFolders.courseId, courseIds))
    .orderBy(desc(courseFolders.createdAt));
  return rows.map(mapFolderRow);
}

export async function listFilesForCourses(
  courseIds: string[],
  options?: { includeTrashed?: boolean }
): Promise<CourseFile[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const whereClause = options?.includeTrashed
    ? inArray(courseFiles.courseId, courseIds)
    : and(inArray(courseFiles.courseId, courseIds), eq(courseFiles.trashed, false), isNull(courseFiles.deletedAt));
  const rows = await db
    .select()
    .from(courseFiles)
    .where(whereClause)
    .orderBy(desc(courseFiles.createdAt));
  return rows.map(mapFileRow);
}

export async function listCourseContextFiles(courseId: string): Promise<StoredFileRecord[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(courseFiles)
    .where(
      and(
        eq(courseFiles.courseId, courseId),
        eq(courseFiles.attachedToAI, true),
        eq(courseFiles.trashed, false),
        isNull(courseFiles.deletedAt)
      )
    )
    .orderBy(desc(courseFiles.createdAt));
  return rows.map(mapFileRow);
}

export async function findFolderById(folderId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(courseFolders)
    .where(eq(courseFolders.id, folderId))
    .limit(1);
  return row ?? null;
}

export async function findFileById(fileId: string): Promise<StoredFileRecord | null> {
  const db = getDb();
  const [row] = await db.select().from(courseFiles).where(eq(courseFiles.id, fileId)).limit(1);
  return row ? mapFileRow(row) : null;
}

export async function createFolderRecord(params: {
  courseId: string;
  parentId: string | null;
  name: string;
}): Promise<CourseFolder> {
  const db = getDb();
  const now = new Date();
  const id = `fld-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const [row] = await db
    .insert(courseFolders)
    .values({
      id,
      courseId: params.courseId,
      parentId: params.parentId,
      name: params.name.trim() || 'Untitled Folder',
      createdAtLabel: 'Just now',
      starred: false,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return mapFolderRow(row);
}

export async function renameFolderRecord(folderId: string, name: string): Promise<CourseFolder | null> {
  const db = getDb();
  const [row] = await db
    .update(courseFolders)
    .set({ name: name.trim(), updatedAt: new Date() })
    .where(eq(courseFolders.id, folderId))
    .returning();
  return row ? mapFolderRow(row) : null;
}

export async function deleteFolderRecord(folderId: string): Promise<void> {
  const db = getDb();
  await db.transaction(async (tx) => {
    const [folder] = await tx
      .select()
      .from(courseFolders)
      .where(eq(courseFolders.id, folderId))
      .limit(1);
    if (!folder) return;

    await tx
      .update(courseFiles)
      .set({ folderId: folder.parentId, updatedAt: new Date() })
      .where(eq(courseFiles.folderId, folderId));

    await tx
      .update(courseFolders)
      .set({ parentId: folder.parentId, updatedAt: new Date() })
      .where(eq(courseFolders.parentId, folderId));

    await tx.delete(courseFolders).where(eq(courseFolders.id, folderId));
  });
}

export async function createFileRecord(params: {
  id: string;
  courseId: string;
  folderId: string | null;
  name: string;
  kind: CourseFileKind;
  size: string;
  sizeBytes: number;
  mimeType: string;
  storagePath: string | null;
  checksumSha256: string | null;
  extractedText: string;
}): Promise<StoredFileRecord> {
  const db = getDb();
  const now = new Date();
  const versions: FileVersion[] = [
    {
      id: `fv-${Date.now()}`,
      label: 'v1.0 — Initial upload',
      savedAt: 'Just now',
      size: params.size,
      extractedText: params.extractedText,
    },
  ];

  const [row] = await db
    .insert(courseFiles)
    .values({
      id: params.id,
      courseId: params.courseId,
      folderId: params.folderId,
      name: params.name,
      kind: params.kind,
      size: params.size,
      sizeBytes: params.sizeBytes,
      mimeType: params.mimeType,
      storagePath: params.storagePath,
      checksumSha256: params.checksumSha256,
      uploadedAt: 'Just now',
      extractedText: params.extractedText,
      attachedToAI: true,
      starred: false,
      tags: [],
      trashed: false,
      deletedAt: null,
      versions,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return mapFileRow(row);
}

export async function updateFileRecord(
  fileId: string,
  patch: Partial<{
    name: string;
    folderId: string | null;
    courseId: string;
    starred: boolean;
    tags: FileTagColor[];
    trashed: boolean;
    deletedAt: Date | null;
    attachedToAI: boolean;
    aiSuggestions: string | null;
    extractedText: string;
    versions: FileVersion[];
  }>
): Promise<StoredFileRecord | null> {
  const db = getDb();
  const [row] = await db
    .update(courseFiles)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(courseFiles.id, fileId))
    .returning();
  return row ? mapFileRow(row) : null;
}

export async function softDeleteFileRecord(fileId: string): Promise<StoredFileRecord | null> {
  const db = getDb();
  const now = new Date();
  const [row] = await db.update(courseFiles).set({ trashed: true, deletedAt: now, updatedAt: now }).where(eq(courseFiles.id, fileId)).returning();
  return row ? mapFileRow(row) : null;
}

export async function restoreFileRecord(fileId: string): Promise<StoredFileRecord | null> {
  const db = getDb();
  const [row] = await db.update(courseFiles).set({ trashed: false, deletedAt: null, updatedAt: new Date() }).where(eq(courseFiles.id, fileId)).returning();
  return row ? mapFileRow(row) : null;
}

export async function hardDeleteTrashedFileRecord(fileId: string): Promise<StoredFileRecord | null> {
  const db = getDb();
  const [deleted] = await db
    .delete(courseFiles)
    .where(and(eq(courseFiles.id, fileId), eq(courseFiles.trashed, true)))
    .returning();
  return deleted ? mapFileRow(deleted) : null;
}

export async function emptyTrashRecords(courseIds: string[]): Promise<StoredFileRecord[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const deleted = await db
    .delete(courseFiles)
    .where(and(inArray(courseFiles.courseId, courseIds), eq(courseFiles.trashed, true)))
    .returning();
  return deleted.map(mapFileRow);
}

// ==========================================
// FOLDER SNAPSHOTS (CREATE & RESTORE)
// ==========================================
function mapSnapshotRow(
  row: typeof courseFolderSnapshots.$inferSelect
): CourseFolderSnapshot {
  return {
    id: row.id,
    courseId: row.courseId,
    folderId: row.folderId ?? null,
    label: row.label,
    fileCount: row.fileCount,
    manifest: Array.isArray(row.manifest)
      ? (row.manifest as CourseFolderSnapshotEntry[])
      : [],
    createdById: row.createdById ?? null,
    createdByName: row.createdByName ?? '',
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listFolderSnapshots(
  courseId: string,
  folderId?: string | null
): Promise<CourseFolderSnapshot[]> {
  const db = getDb();
  const whereClause =
    folderId === undefined
      ? eq(courseFolderSnapshots.courseId, courseId)
      : folderId === null
      ? and(
          eq(courseFolderSnapshots.courseId, courseId),
          isNull(courseFolderSnapshots.folderId)
        )
      : and(
          eq(courseFolderSnapshots.courseId, courseId),
          eq(courseFolderSnapshots.folderId, folderId)
        );
  const rows = await db
    .select()
    .from(courseFolderSnapshots)
    .where(whereClause)
    .orderBy(desc(courseFolderSnapshots.createdAt));
  return rows.map(mapSnapshotRow);
}

export async function createFolderSnapshot(params: {
  id?: string;
  courseId: string;
  folderId: string | null;
  label: string;
  actorId: string;
  actorName: string;
}): Promise<CourseFolderSnapshot> {
  const db = getDb();
  const whereFiles =
    params.folderId === null
      ? and(
          eq(courseFiles.courseId, params.courseId),
          isNull(courseFiles.folderId),
          eq(courseFiles.trashed, false),
          isNull(courseFiles.deletedAt)
        )
      : and(
          eq(courseFiles.courseId, params.courseId),
          eq(courseFiles.folderId, params.folderId),
          eq(courseFiles.trashed, false),
          isNull(courseFiles.deletedAt)
        );

  const currentFiles = await db
    .select()
    .from(courseFiles)
    .where(whereFiles)
    .orderBy(desc(courseFiles.createdAt));

  const manifest: CourseFolderSnapshotEntry[] = currentFiles.map((f) => ({
    fileId: f.id,
    name: f.name,
    kind: f.kind as CourseFileKind,
    size: f.size,
    sizeBytes: f.sizeBytes,
    mimeType: f.mimeType,
    storagePath: f.storagePath ?? null,
    checksumSha256: f.checksumSha256 ?? null,
    extractedText: f.extractedText,
    versions: Array.isArray(f.versions) ? (f.versions as FileVersion[]) : [],
    tags: Array.isArray(f.tags) ? (f.tags as FileTagColor[]) : [],
    starred: f.starred,
    attachedToAI: f.attachedToAI,
  }));

  const id =
    params.id && params.id.trim()
      ? params.id.trim().slice(0, 100)
      : `fsnap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  const [created] = await db
    .insert(courseFolderSnapshots)
    .values({
      id,
      courseId: params.courseId,
      folderId: params.folderId,
      label: params.label.trim().slice(0, 160),
      fileCount: manifest.length,
      manifest,
      createdById: params.actorId,
      createdByName: params.actorName,
      createdAt: new Date(),
    })
    .returning();

  return mapSnapshotRow(created);
}

/**
 * Restores all files captured in a folder snapshot to their exact snapshot state,
 * and moves any newer files added to that folder after the snapshot into Trash.
 */
export async function restoreFolderSnapshot(params: {
  courseId: string;
  snapshotId: string;
}): Promise<
  | {
      ok: true;
      snapshot: CourseFolderSnapshot;
      restoredCount: number;
      trashedNewerCount: number;
      files: CourseFile[];
    }
  | { ok: false; status: number; error: string }
> {
  const db = getDb();
  const [snapRow] = await db
    .select()
    .from(courseFolderSnapshots)
    .where(
      and(
        eq(courseFolderSnapshots.id, params.snapshotId),
        eq(courseFolderSnapshots.courseId, params.courseId)
      )
    )
    .limit(1);

  if (!snapRow) {
    return { ok: false, status: 404, error: 'Folder snapshot not found.' };
  }

  const snapshot = mapSnapshotRow(snapRow);
  const manifestIds = new Set(snapshot.manifest.map((m) => m.fileId));
  const now = new Date();
  let restoredCount = 0;
  let trashedNewerCount = 0;

  await db.transaction(async (tx) => {
    // 1. Move any currently active files in this folder that are not part of the snapshot to Trash
    const activeInFolderWhere =
      snapshot.folderId === null
        ? and(
            eq(courseFiles.courseId, params.courseId),
            isNull(courseFiles.folderId),
            eq(courseFiles.trashed, false),
            isNull(courseFiles.deletedAt)
          )
        : and(
            eq(courseFiles.courseId, params.courseId),
            eq(courseFiles.folderId, snapshot.folderId),
            eq(courseFiles.trashed, false),
            isNull(courseFiles.deletedAt)
          );

    const activeInFolder = await tx
      .select({ id: courseFiles.id })
      .from(courseFiles)
      .where(activeInFolderWhere);

    for (const active of activeInFolder) {
      if (!manifestIds.has(active.id)) {
        await tx
          .update(courseFiles)
          .set({ trashed: true, deletedAt: now, updatedAt: now })
          .where(eq(courseFiles.id, active.id));
        trashedNewerCount += 1;
      }
    }

    // 2. Restore each file in the snapshot manifest (update in place or re-insert with original ID)
    for (const entry of snapshot.manifest) {
      const [existing] = await tx
        .select()
        .from(courseFiles)
        .where(
          and(eq(courseFiles.id, entry.fileId), eq(courseFiles.courseId, params.courseId))
        )
        .limit(1);

      if (existing) {
        await tx
          .update(courseFiles)
          .set({
            folderId: snapshot.folderId,
            name: entry.name,
            kind: entry.kind,
            size: entry.size,
            sizeBytes: entry.sizeBytes ?? existing.sizeBytes,
            mimeType: entry.mimeType ?? existing.mimeType,
            storagePath: entry.storagePath !== undefined ? entry.storagePath : existing.storagePath,
            checksumSha256:
              entry.checksumSha256 !== undefined ? entry.checksumSha256 : existing.checksumSha256,
            extractedText: entry.extractedText,
            versions: entry.versions,
            tags: entry.tags,
            starred: entry.starred,
            attachedToAI: entry.attachedToAI,
            trashed: false,
            deletedAt: null,
            updatedAt: now,
          })
          .where(eq(courseFiles.id, existing.id));
      } else {
        await tx.insert(courseFiles).values({
          id: entry.fileId,
          courseId: params.courseId,
          folderId: snapshot.folderId,
          name: entry.name,
          kind: entry.kind,
          size: entry.size,
          sizeBytes: entry.sizeBytes ?? 0,
          mimeType: entry.mimeType ?? 'application/octet-stream',
          storagePath: entry.storagePath ?? null,
          checksumSha256: entry.checksumSha256 ?? null,
          uploadedAt: 'Restored',
          extractedText: entry.extractedText,
          attachedToAI: entry.attachedToAI,
          starred: entry.starred,
          tags: entry.tags,
          trashed: false,
          deletedAt: null,
          versions: entry.versions,
          createdAt: now,
          updatedAt: now,
        });
      }
      restoredCount += 1;
    }
  });

  const files = await listFilesForCourses([params.courseId], { includeTrashed: true });
  return { ok: true, snapshot, restoredCount, trashedNewerCount, files };
}
