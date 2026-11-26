import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { courseFiles, courseFolders } from '../db/schema.ts';
import type {
  CourseFile,
  CourseFileKind,
  CourseFolder,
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
