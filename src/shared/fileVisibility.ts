import type { CourseFileVisibility } from '../types/lms';

export type { CourseFileVisibility };

export const COURSE_FILE_VISIBILITIES: readonly CourseFileVisibility[] = [
  'all',
  'sections',
  'activities_only',
  'lecturer_only',
] as const;

export function isValidCourseFileVisibility(value: unknown): value is CourseFileVisibility {
  return (
    value === 'all' ||
    value === 'sections' ||
    value === 'activities_only' ||
    value === 'lecturer_only'
  );
}

export interface FileVisibilityCheckInput {
  trashed?: boolean | null;
  deletedAt?: string | Date | null;
  visibility?: CourseFileVisibility | string | null;
  visibleSectionIds?: readonly string[] | null;
}

/**
 * Single authoritative predicate controlling whether a student may see a course file
 * in the Berkas library, Home "New Materials", or Student AI context.
 *
 * Rules:
 * - Trashed / soft-deleted files are never visible to students.
 * - 'all' (default for legacy rows): every enrolled student in the course.
 * - 'sections': only students actively assigned to one of `visibleSectionIds`.
 *   Students with no section assignment (`sectionId == null`) only see 'all' files.
 * - 'activities_only': hidden from Berkas, Home, and Student AI; downloadable/viewable
 *   only when referenced by a student-accessible lesson, published assignment, or live session.
 * - 'lecturer_only' (or any unrecognized value): never visible to students.
 */
export function canStudentSeeFile(
  student: { id: string } | null | undefined,
  sectionId: string | null | undefined,
  file: FileVisibilityCheckInput | null | undefined
): boolean {
  if (!student?.id || !file) return false;
  if (file.trashed || file.deletedAt) return false;

  const visibility = file.visibility ?? 'all';
  if (visibility === 'all') return true;
  if (visibility === 'lecturer_only' || visibility === 'activities_only') return false;
  if (visibility === 'sections') {
    if (!sectionId) return false;
    const allowed = Array.isArray(file.visibleSectionIds) ? file.visibleSectionIds : [];
    return allowed.includes(sectionId);
  }
  return false;
}

/** Folder names can reveal lecturer-only material: students get only folders that lead to a file they can see. */
export function foldersLeadingToFiles<T extends { id: string; parentId: string | null }>(
  folders: readonly T[],
  visibleFiles: readonly { folderId?: string | null }[]
): T[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const keep = new Set<string>();
  for (const file of visibleFiles) {
    let id = file.folderId ?? null;
    while (id && !keep.has(id)) {
      keep.add(id);
      id = byId.get(id)?.parentId ?? null;
    }
  }
  return folders.filter((f) => keep.has(f.id));
}

export interface FileUsageReference {
  kind: 'lesson' | 'assignment' | 'live_session';
  id: string;
  title: string;
  fileIds: string[];
}

const API_FILE_URL_REGEX = /\/api\/files\/([^/?#"'`\s]+)/gi;

function extractFileIdsFromString(text: string, targetSet: ReadonlySet<string>, out: Set<string>): void {
  if (!text) return;
  if (targetSet.has(text)) {
    out.add(text);
    return;
  }
  API_FILE_URL_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = API_FILE_URL_REGEX.exec(text)) !== null) {
    const rawId = match[1];
    try {
      const decoded = decodeURIComponent(rawId);
      if (targetSet.has(decoded)) out.add(decoded);
    } catch {
      if (targetSet.has(rawId)) out.add(rawId);
    }
  }
}

/**
 * Scans an arbitrary nested JSON structure (lesson content/blocks/activities,
 * assignment attachments/activities, live session elements) for references to
 * any file ID in `targetFileIds` (either exact fileId fields or `/api/files/<id>` URLs).
 */
export function findReferencedFileIdsInValue(
  value: unknown,
  targetFileIds: ReadonlySet<string>,
  maxDepth = 10
): Set<string> {
  const found = new Set<string>();
  if (targetFileIds.size === 0 || value == null) return found;

  const visit = (node: unknown, depth: number) => {
    if (node == null || depth > maxDepth || found.size === targetFileIds.size) return;
    if (typeof node === 'string') {
      extractFileIdsFromString(node, targetFileIds, found);
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) visit(item, depth + 1);
      return;
    }
    if (typeof node === 'object') {
      for (const val of Object.values(node as Record<string, unknown>)) {
        visit(val, depth + 1);
      }
    }
  };

  visit(value, 0);
  return found;
}

export interface FileUsageActivityRow {
  id: string;
  title: string;
}

export function collectCourseFileUsageReferences(params: {
  fileIds?: readonly string[];
  targetFileIds?: readonly string[];
  lessons: readonly FileUsageActivityRow[];
  assignments: readonly FileUsageActivityRow[];
  liveSessions: readonly FileUsageActivityRow[];
}): FileUsageReference[] {
  const rawIds = params.targetFileIds ?? params.fileIds ?? [];
  const targetSet = new Set(rawIds.filter(Boolean));
  if (targetSet.size === 0) return [];

  const refs: FileUsageReference[] = [];
  const seen = new Set<string>();

  const checkBucket = (
    kind: FileUsageReference['kind'],
    rows: readonly FileUsageActivityRow[]
  ) => {
    for (const row of rows) {
      const restValues = Object.entries(row as unknown as Record<string, unknown>)
        .filter(([k]) => k !== 'id')
        .map(([, v]) => v);
      const matched = findReferencedFileIdsInValue(restValues, targetSet);
      if (matched.size > 0) {
        const key = `${kind}:${row.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          refs.push({
            kind,
            id: row.id,
            title: row.title,
            fileIds: Array.from(matched),
          });
        }
      }
    }
  };

  checkBucket('lesson', params.lessons);
  checkBucket('assignment', params.assignments);
  checkBucket('live_session', params.liveSessions);

  return refs;
}
