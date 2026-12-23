import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  assignments,
  courseFiles,
  courseFolders,
  courseFolderSnapshots,
  lessons,
  liveSessions,
} from '../db/schema.ts';
import type {
  CourseFile,
  CourseFileKind,
  CourseFileVisibility,
  CourseFolder,
  CourseFolderSnapshot,
  CourseFolderSnapshotEntry,
  FileTagColor,
  FileVersion,
  StudentCourseFile,
} from '../../src/types/lms.ts';
import {
  collectCourseFileUsageReferences,
  isValidCourseFileVisibility,
  type FileUsageReference,
} from '../../src/shared/fileVisibility.ts';

export interface StoredFileRecord extends CourseFile {
  storagePath?: string | null;
  sizeBytes: number;
  mimeType: string;
  checksumSha256?: string | null;
  extractedText: string;
  attachedToAI: boolean;
  versions: FileVersion[];
  uploadedById: string | null;
  uploadedByName: string | null;
  visibility: CourseFileVisibility;
  visibleSectionIds: string[];
  versionCount: number;
  latestVersionLabel: string | null;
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

function normalizeVisibility(raw: unknown): CourseFileVisibility {
  return isValidCourseFileVisibility(raw) ? raw : 'all';
}

function normalizeSectionIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(
      raw
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim())
    )
  );
}

export function mapFileRow(row: typeof courseFiles.$inferSelect): StoredFileRecord {
  const versions = Array.isArray(row.versions) ? (row.versions as FileVersion[]) : [];
  const visibility = normalizeVisibility(row.visibility);
  const visibleSectionIds = visibility === 'sections' ? normalizeSectionIds(row.visibleSectionIds) : [];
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
    versions,
    versionCount: versions.length,
    latestVersionLabel: versions[0]?.label ?? null,
    storagePath: row.storagePath,
    sizeBytes: row.sizeBytes,
    mimeType: row.mimeType,
    checksumSha256: row.checksumSha256,
    uploadedById: row.uploadedById ?? null,
    uploadedByName: row.uploadedByName ?? null,
    visibility,
    visibleSectionIds,
  };
}

/**
 * Strips lecturer-only and storage-internal fields before sending course files
 * to a student (role === 'mahasiswa').
 */
export function mapFileForStudent(
  file: StoredFileRecord | typeof courseFiles.$inferSelect
): StudentCourseFile {
  const versions = Array.isArray(file.versions) ? (file.versions as FileVersion[]) : [];
  return {
    id: file.id,
    courseId: file.courseId,
    folderId: file.folderId,
    name: file.name,
    kind: file.kind as CourseFileKind,
    size: file.size,
    sizeBytes: typeof file.sizeBytes === 'number' ? file.sizeBytes : 0,
    mimeType: typeof file.mimeType === 'string' ? file.mimeType : 'application/octet-stream',
    uploadedAt: file.uploadedAt,
    starred: Boolean(file.starred),
    versionCount: versions.length,
    latestVersionLabel: versions[0]?.label ?? null,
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
): Promise<StoredFileRecord[]> {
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

export async function listFileIdsInFolder(
  courseId: string,
  folderId: string | null,
  includeSubfolders: boolean
): Promise<string[]> {
  const db = getDb();
  if (!includeSubfolders) {
    const whereClause =
      folderId === null
        ? and(
            eq(courseFiles.courseId, courseId),
            isNull(courseFiles.folderId),
            eq(courseFiles.trashed, false),
            isNull(courseFiles.deletedAt)
          )
        : and(
            eq(courseFiles.courseId, courseId),
            eq(courseFiles.folderId, folderId),
            eq(courseFiles.trashed, false),
            isNull(courseFiles.deletedAt)
          );
    const rows = await db
      .select({ id: courseFiles.id })
      .from(courseFiles)
      .where(whereClause);
    return rows.map((r) => r.id);
  }

  // Include all active files when targeting course root recursively
  if (folderId === null) {
    const rows = await db
      .select({ id: courseFiles.id })
      .from(courseFiles)
      .where(
        and(
          eq(courseFiles.courseId, courseId),
          eq(courseFiles.trashed, false),
          isNull(courseFiles.deletedAt)
        )
      );
    return rows.map((r) => r.id);
  }

  // BFS over folders in the course to gather descendant folder IDs
  const allFolders = await db
    .select({ id: courseFolders.id, parentId: courseFolders.parentId })
    .from(courseFolders)
    .where(eq(courseFolders.courseId, courseId));

  const targetFolderIds = new Set<string>([folderId]);
  const queue: string[] = [folderId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const f of allFolders) {
      if (f.parentId === current && !targetFolderIds.has(f.id)) {
        targetFolderIds.add(f.id);
        queue.push(f.id);
      }
    }
  }

  const rows = await db
    .select({ id: courseFiles.id })
    .from(courseFiles)
    .where(
      and(
        eq(courseFiles.courseId, courseId),
        inArray(courseFiles.folderId, Array.from(targetFolderIds)),
        eq(courseFiles.trashed, false),
        isNull(courseFiles.deletedAt)
      )
    );
  return rows.map((r) => r.id);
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
      .where(and(eq(courseFiles.folderId, folderId), eq(courseFiles.courseId, folder.courseId)));

    await tx
      .update(courseFolders)
      .set({ parentId: folder.parentId, updatedAt: new Date() })
      .where(and(eq(courseFolders.parentId, folderId), eq(courseFolders.courseId, folder.courseId)));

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
  uploadedById?: string | null;
  uploadedByName?: string | null;
  visibility?: CourseFileVisibility;
  visibleSectionIds?: string[];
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

  const visibility: CourseFileVisibility = params.visibility ?? 'lecturer_only';
  const visibleSectionIds =
    visibility === 'sections' ? normalizeSectionIds(params.visibleSectionIds) : [];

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
      uploadedById: params.uploadedById ?? null,
      uploadedByName: params.uploadedByName ?? null,
      visibility,
      visibleSectionIds,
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
    visibility: CourseFileVisibility;
    visibleSectionIds: string[];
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

export async function updateFilesVisibility(
  courseId: string,
  fileIds: string[],
  visibility: CourseFileVisibility,
  visibleSectionIds: string[]
): Promise<StoredFileRecord[]> {
  if (fileIds.length === 0) return [];
  const db = getDb();
  const normalizedIds = visibility === 'sections' ? normalizeSectionIds(visibleSectionIds) : [];
  const rows = await db
    .update(courseFiles)
    .set({
      visibility,
      visibleSectionIds: normalizedIds,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(courseFiles.courseId, courseId),
        inArray(courseFiles.id, fileIds),
        eq(courseFiles.trashed, false),
        isNull(courseFiles.deletedAt)
      )
    )
    .returning();
  return rows.map(mapFileRow);
}

export async function findCourseFileUsageReferences(
  courseId: string,
  fileIds: string[]
): Promise<FileUsageReference[]> {
  if (fileIds.length === 0) return [];
  const db = getDb();
  const [lessonRows, assignmentRows, liveSessionRows] = await Promise.all([
    db
      .select({
        id: lessons.id,
        title: lessons.title,
        contentBlocks: lessons.contentBlocks,
        attachments: lessons.attachments,
        elements: lessons.elements,
        activities: lessons.activities,
      })
      .from(lessons)
      .where(eq(lessons.courseId, courseId)),
    db
      .select({
        id: assignments.id,
        title: assignments.title,
        brief: assignments.brief,
        instructions: assignments.instructions,
        attachments: assignments.attachments,
        elements: assignments.elements,
        activities: assignments.activities,
      })
      .from(assignments)
      .where(and(eq(assignments.courseId, courseId), isNull(assignments.archivedAt))),
    db
      .select({
        id: liveSessions.id,
        title: liveSessions.title,
        elements: liveSessions.elements,
        activities: liveSessions.activities,
      })
      .from(liveSessions)
      .where(eq(liveSessions.courseId, courseId)),
  ]);

  return collectCourseFileUsageReferences({
    targetFileIds: fileIds,
    lessons: lessonRows,
    assignments: assignmentRows,
    liveSessions: liveSessionRows,
  });
}

/**
 * Checks whether a single file is referenced by at least one activity that an enrolled
 * student in `studentSectionId` can actually access (any lesson in the course, any
 * published non-archived assignment for the whole course or their section, or any non-draft/non-cancelled live session for
 * the whole course or the student's section).
 */
export async function isFileReferencedInStudentAccessibleActivity(
  courseId: string,
  fileId: string,
  studentSectionId: string | null
): Promise<boolean> {
  if (!fileId) return false;
  const db = getDb();
  const [lessonRows, assignmentRows, liveSessionRows] = await Promise.all([
    db
      .select({
        id: lessons.id,
        title: lessons.title,
        contentBlocks: lessons.contentBlocks,
        slides: lessons.slides,
        attachments: lessons.attachments,
        elements: lessons.elements,
        activities: lessons.activities,
      })
      .from(lessons)
      .where(eq(lessons.courseId, courseId)),
    db
      .select({
        id: assignments.id,
        title: assignments.title,
        brief: assignments.brief,
        instructions: assignments.instructions,
        attachments: assignments.attachments,
        elements: assignments.elements,
        activities: assignments.activities,
      })
      .from(assignments)
      .where(
        and(
          eq(assignments.courseId, courseId),
          eq(assignments.published, true),
          isNull(assignments.archivedAt),
          studentSectionId
            ? or(isNull(assignments.sectionId), eq(assignments.sectionId, studentSectionId))
            : isNull(assignments.sectionId)
        )
      ),
    db
      .select({
        id: liveSessions.id,
        title: liveSessions.title,
        status: liveSessions.status,
        sectionId: liveSessions.sectionId,
        elements: liveSessions.elements,
        activities: liveSessions.activities,
      })
      .from(liveSessions)
      .where(eq(liveSessions.courseId, courseId)),
  ]);

  const accessibleLiveSessions = liveSessionRows.filter(
    (s) =>
      s.status !== 'draft' &&
      s.status !== 'cancelled' &&
      (!s.sectionId || s.sectionId === studentSectionId)
  );

  const refs = collectCourseFileUsageReferences({
    targetFileIds: [fileId],
    lessons: lessonRows,
    assignments: assignmentRows,
    liveSessions: accessibleLiveSessions,
  });
  return refs.length > 0;
}

export async function softDeleteFileRecord(fileId: string): Promise<StoredFileRecord | null> {
  const db = getDb();
  const now = new Date();
  const [row] = await db
    .update(courseFiles)
    .set({ trashed: true, deletedAt: now, updatedAt: now })
    .where(eq(courseFiles.id, fileId))
    .returning();
  return row ? mapFileRow(row) : null;
}

export async function restoreFileRecord(fileId: string): Promise<StoredFileRecord | null> {
  const db = getDb();
  const [row] = await db
    .update(courseFiles)
    .set({ trashed: false, deletedAt: null, updatedAt: new Date() })
    .where(eq(courseFiles.id, fileId))
    .returning();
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
    uploadedById: f.uploadedById ?? null,
    uploadedByName: f.uploadedByName ?? null,
    visibility: normalizeVisibility(f.visibility),
    visibleSectionIds: normalizeSectionIds(f.visibleSectionIds),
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
      files: StoredFileRecord[];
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

      const restoredVisibility = normalizeVisibility(entry.visibility ?? existing?.visibility ?? 'all');
      const restoredVisibleSectionIds =
        restoredVisibility === 'sections'
          ? normalizeSectionIds(entry.visibleSectionIds ?? existing?.visibleSectionIds ?? [])
          : [];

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
            uploadedById:
              entry.uploadedById !== undefined ? entry.uploadedById : existing.uploadedById,
            uploadedByName:
              entry.uploadedByName !== undefined ? entry.uploadedByName : existing.uploadedByName,
            visibility: restoredVisibility,
            visibleSectionIds: restoredVisibleSectionIds,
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
          uploadedById: entry.uploadedById ?? snapshot.createdById ?? null,
          uploadedByName: entry.uploadedByName ?? (snapshot.createdByName || null),
          visibility: restoredVisibility,
          visibleSectionIds: restoredVisibleSectionIds,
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

