import { headingInText, planTidy } from '../../../shared/fileTidy';
import {
  CourseFile,
  CourseFileVisibility,
  CourseFolder,
  CourseFolderSnapshot,
  FileTagColor,
  StudentCourseFile,
} from '../../../types/lms';
import {
  buildMinimalPdfBytes,
  classifyPreviewFile,
  resolveSafeInlineMimeType,
} from '../../../shared/filePreview';
import {
  canStudentSeeFile,
  collectCourseFileUsageReferences,
  isValidCourseFileVisibility,
} from '../../../shared/fileVisibility';
import { ApiError, FilesApi, paginateArray } from '../types';
import { decodeBase64ToBytes, getMockBinary, storeMockBinary } from './binaryStore';
import { MockStore } from './state';

export function stripMockFileForStudent(file: CourseFile): StudentCourseFile {
  const versions = file.versions ?? [];
  return {
    id: file.id,
    courseId: file.courseId,
    folderId: file.folderId,
    name: file.name,
    kind: file.kind,
    size: file.size,
    sizeBytes: file.sizeBytes ?? 0,
    mimeType: file.mimeType ?? 'application/octet-stream',
    uploadedAt: file.uploadedAt,
    starred: Boolean(file.starred),
    versionCount: file.versionCount ?? versions.length,
    latestVersionLabel: file.latestVersionLabel ?? versions[0]?.label ?? null,
  };
}

export function getMockStudentSectionId(store: MockStore, courseId: string): string | null {
  const userId = store.currentUser?.id;
  if (!userId) return null;
  return store.workspace.studentSections?.[courseId]?.[userId]?.sectionId ?? null;
}

function canStudentAccessMockFile(store: MockStore, sectionId: string | null, file: CourseFile): boolean {
  if (canStudentSeeFile(store.currentUser, sectionId, file)) return true;
  if (file.visibility !== 'activities_only' || file.trashed || file.deletedAt) return false;
  const refs = collectCourseFileUsageReferences({
    targetFileIds: [file.id],
    lessons: store.workspace.lessons.filter((l) => l.courseId === file.courseId),
    assignments: store.workspace.assignments.filter(
      (a) => a.courseId === file.courseId && a.published
    ),
    liveSessions: store.workspace.liveSessions.filter(
      (s) =>
        s.courseId === file.courseId &&
        s.status !== 'draft' &&
        s.status !== 'cancelled' &&
        (!s.sectionId || s.sectionId === sectionId)
    ),
  });
  return refs.length > 0;
}

export function createMockFilesApi(store: MockStore): FilesApi {
  const mockSnapshots: CourseFolderSnapshot[] = [];
  let tidyUndo: { id: string; courseId: string; files: CourseFile[]; folders: CourseFolder[] } | null = null;

  const mockPlan = (courseId: string) => {
    const files = store.workspace.files.filter((f) => f.courseId === courseId);
    const plan = planTidy({
      files,
      headings: new Map(files.map((f) => [f.id, headingInText(f.extractedText ?? '')])),
      liveTitles: new Map(),
      usedIds: new Set(),
    });
    return { ...plan, token: JSON.stringify(plan) };
  };
  const mockFolder = (courseId: string, path: readonly string[]): string =>
    path.reduce<string | null>((parentId, name) => {
      const known = store.workspace.folders.find((f) => f.courseId === courseId && f.parentId === parentId && f.name === name);
      if (known) return known.id;
      const id = `fld-mock-${store.workspace.folders.length}-${Date.now().toString(36)}`;
      store.workspace.folders = [...store.workspace.folders, { id, courseId, parentId, name, createdAt: 'Just now' }];
      return id;
    }, null)!;

  const listMockFileIdsInFolder = (
    courseId: string,
    folderId: string | null,
    includeSubfolders: boolean
  ): string[] => {
    if (!includeSubfolders) {
      return store.workspace.files
        .filter((f) => f.courseId === courseId && f.folderId === folderId && !f.trashed)
        .map((f) => f.id);
    }
    if (folderId === null) {
      return store.workspace.files
        .filter((f) => f.courseId === courseId && !f.trashed)
        .map((f) => f.id);
    }
    const targetFolders = new Set<string>([folderId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const fld of store.workspace.folders) {
        if (fld.courseId === courseId && fld.parentId && targetFolders.has(fld.parentId) && !targetFolders.has(fld.id)) {
          targetFolders.add(fld.id);
          changed = true;
        }
      }
    }
    return store.workspace.files
      .filter((f) => f.courseId === courseId && !f.trashed && f.folderId && targetFolders.has(f.folderId))
      .map((f) => f.id);
  };

  return {
    list(params) {
      return store.runQuery(() => {
        const isStudent = store.currentUser?.role === 'mahasiswa';
        const items = store.workspace.files
          .filter((f) => {
            if (params?.courseId && f.courseId !== params.courseId) return false;
            if (params?.folderId !== undefined && f.folderId !== params.folderId) return false;
            if (isStudent) {
              if (f.trashed) return false;
              const sectionId = getMockStudentSectionId(store, f.courseId);
              return canStudentSeeFile(store.currentUser!, sectionId, f);
            }
            if (params?.trashed !== undefined && Boolean(f.trashed) !== params.trashed) return false;
            return true;
          })
          .map((f) => (isStudent ? stripMockFileForStudent(f) : f));
        return paginateArray(items, params);
      });
    },
    upload(courseId, payload, requestId) {
      return store.runMutation('files.upload', requestId, () => {
        const fileId = `file-${Date.now().toString(36)}`;
        let sizeBytes = 0;
        if (payload.contentBase64) {
          const decoded = decodeBase64ToBytes(payload.contentBase64);
          if (decoded) {
            sizeBytes = decoded.byteLength;
            storeMockBinary(`file:${fileId}`, {
              bytes: decoded,
              mimeType: payload.mimeType || 'application/octet-stream',
              fileName: payload.name,
            });
          }
        }
        const visibility: CourseFileVisibility = isValidCourseFileVisibility(payload.visibility)
          ? payload.visibility
          : 'lecturer_only';
        const visibleSectionIds =
          visibility === 'sections' && Array.isArray(payload.visibleSectionIds)
            ? Array.from(new Set(payload.visibleSectionIds.filter(Boolean)))
            : [];

        const file: CourseFile = {
          id: fileId,
          courseId,
          folderId: payload.folderId,
          name: payload.name,
          kind: payload.kind,
          size: payload.size,
          sizeBytes,
          mimeType: payload.mimeType || 'text/plain',
          uploadedAt: 'Just now',
          uploadedById: store.currentUser?.id ?? null,
          uploadedByName: store.currentUser?.name ?? null,
          visibility,
          visibleSectionIds,
          extractedText: payload.extractedText,
          attachedToAI: true,
          versionCount: 1,
          latestVersionLabel: 'Initial upload',
          versions: [
            {
              id: `fv-${Date.now().toString(36)}`,
              label: 'Initial upload',
              savedAt: 'Just now',
              size: payload.size,
              extractedText: payload.extractedText,
            },
          ],
        };
        store.workspace.files = [file, ...store.workspace.files];
        return { file };
      });
    },
    getTidyPlan(courseId) {
      return store.runQuery(() => ({
        ...mockPlan(courseId),
        undo:
          tidyUndo?.courseId === courseId
            ? { id: tidyUndo.id, expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString() }
            : null,
      }));
    },
    applyTidyPlan(courseId, token, requestId) {
      return store.runMutation('files.tidy', requestId, () => {
        store.assertDosen();
        const plan = mockPlan(courseId);
        if (plan.token !== token) {
          throw new ApiError({ code: 'CONFLICT', status: 409, message: 'The files changed since you opened the plan. Look at it again.' });
        }
        tidyUndo = { id: `undo-${Date.now()}`, courseId, files: store.workspace.files, folders: store.workspace.folders };
        const before = store.workspace.folders.length;
        const moves = new Map(plan.moves.map((m) => [m.fileId, { name: m.name, folderId: mockFolder(courseId, m.path) }]));
        const extra = new Set(plan.duplicates.map((d) => d.fileId));
        store.workspace.files = store.workspace.files.map((f) => ({ ...f, ...moves.get(f.id), ...(extra.has(f.id) ? { trashed: true } : {}) }));
        return { moved: moves.size, trashed: extra.size, folders: store.workspace.folders.length - before };
      });
    },
    undoTidy(courseId, undoId, requestId) {
      return store.runMutation('files.tidyUndo', requestId, () => {
        if (tidyUndo?.id !== undoId || tidyUndo.courseId !== courseId) {
          throw new ApiError({ code: 'CONFLICT', status: 409, message: 'This can no longer be undone.' });
        }
        const restored = tidyUndo.files.filter((f) => f.courseId === courseId).length;
        store.workspace.files = tidyUndo.files;
        store.workspace.folders = tidyUndo.folders;
        tidyUndo = null;
        return { restored, kept: 0 };
      });
    },
    getDownloadUrl(fileId) {
      return store.runQuery(() => {
        const file = store.workspace.files.find((f) => f.id === fileId);
        if (!file || file.trashed) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'File not found.' });
        }
        if (store.currentUser?.role === 'mahasiswa') {
          const sectionId = getMockStudentSectionId(store, file.courseId);
          if (!canStudentAccessMockFile(store, sectionId, file)) {
            throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'File not found.' });
          }
        }
        const stored = getMockBinary(`file:${fileId}`);
        if (stored) {
          const blob = new Blob([new Uint8Array(stored.bytes)], { type: stored.mimeType });
          return {
            signedUrl: URL.createObjectURL(blob),
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
            fileName: file.name,
          };
        }
        const blobUrl = `data:text/plain;charset=utf-8,${encodeURIComponent(file.extractedText || file.name)}`;
        return {
          signedUrl: blobUrl,
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          fileName: file.name,
        };
      });
    },
    getPreviewContent(fileId) {
      return store.runQuery(() => {
        const file = store.workspace.files.find((f) => f.id === fileId);
        if (!file || file.trashed) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'File not found.' });
        }
        if (store.currentUser?.role === 'mahasiswa') {
          const sectionId = getMockStudentSectionId(store, file.courseId);
          if (!canStudentAccessMockFile(store, sectionId, file)) {
            throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'File not found.' });
          }
        }
        const stored = getMockBinary(`file:${fileId}`);
        if (stored) {
          const safeMime = resolveSafeInlineMimeType({
            fileName: stored.fileName,
            declaredMimeType: stored.mimeType,
            headerBytes: stored.bytes.subarray(0, 512),
          });
          if (!safeMime) {
            throw new ApiError({
              code: 'PREVIEW_UNSUPPORTED',
              status: 415,
              message: 'This file format cannot be previewed inline. Please download it instead.',
            });
          }
          return {
            blob: new Blob([new Uint8Array(stored.bytes)], { type: safeMime }),
            contentType: safeMime,
            previewSource: 'binary' as const,
          };
        }

        const kind = classifyPreviewFile(file.name);
        if (kind === 'pdf') {
          const pdfBytes = buildMinimalPdfBytes(
            file.name,
            (file.extractedText || file.name).split(/\r?\n/)
          );
          return {
            blob: new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }),
            contentType: 'application/pdf',
            previewSource: 'binary' as const,
          };
        }
        if (file.extractedText) {
          return {
            blob: new Blob([file.extractedText], { type: 'text/plain; charset=utf-8' }),
            contentType: 'text/plain; charset=utf-8',
            previewSource: 'extracted-text' as const,
          };
        }
        throw new ApiError({
          code: 'PREVIEW_UNSUPPORTED',
          status: 415,
          message: 'This file format cannot be previewed inline. Please download it instead.',
        });
      });
    },
    createFolder(courseId, payload, requestId) {
      return store.runMutation('files.createFolder', requestId, () => {
        const folder: CourseFolder = {
          id: `fld-${Date.now().toString(36)}`,
          courseId,
          parentId: payload.parentId,
          name: payload.name,
          createdAt: 'Just now',
        };
        store.workspace.folders = [...store.workspace.folders, folder];
        return { folder };
      });
    },
    renameFolder(folderId, name, requestId) {
      return store.runMutation('files.renameFolder', requestId, () => {
        const folder = store.workspace.folders.find((f) => f.id === folderId);
        if (!folder) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Folder not found.' });
        folder.name = name;
        return { folder };
      });
    },
    deleteFolder(folderId, requestId) {
      return store.runMutation('files.deleteFolder', requestId, () => {
        const toRemove = new Set([folderId]);
        let changed = true;
        while (changed) {
          changed = false;
          for (const fld of store.workspace.folders) {
            if (fld.parentId && toRemove.has(fld.parentId) && !toRemove.has(fld.id)) {
              toRemove.add(fld.id);
              changed = true;
            }
          }
        }
        store.workspace.folders = store.workspace.folders.filter((f) => !toRemove.has(f.id));
        store.workspace.files = store.workspace.files.map((file) =>
          file.folderId && toRemove.has(file.folderId)
            ? { ...file, folderId: null, trashed: true }
            : file
        );
        return { ok: true };
      });
    },
    patchFile(fileId, body, requestId) {
      return store.runMutation('files.patchFile', requestId, () => {
        const file = store.workspace.files.find((f) => f.id === fileId);
        if (!file) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'File not found.' });
        const action = body.action as string | undefined;
        if (action === 'rename' && typeof body.name === 'string') file.name = body.name;
        else if (action === 'move') {
          const movingAcrossCourses = typeof body.courseId === 'string' && body.courseId !== file.courseId;
          file.folderId = (body.folderId as string | null) ?? null;
          if (typeof body.courseId === 'string') file.courseId = body.courseId;
          if (movingAcrossCourses && file.visibility === 'sections') {
            file.visibility = 'lecturer_only';
            file.visibleSectionIds = [];
          }
        } else if (action === 'set_visibility') {
          if (!isValidCourseFileVisibility(body.visibility)) {
            throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: 'Invalid visibility.' });
          }
          const rawSectionIds = (body.sectionIds ?? body.visibleSectionIds ?? []) as string[];
          if (body.visibility === 'sections' && (!Array.isArray(rawSectionIds) || rawSectionIds.length === 0)) {
            throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: 'Select at least one class section.' });
          }
          file.visibility = body.visibility;
          file.visibleSectionIds = body.visibility === 'sections' ? Array.from(new Set(rawSectionIds)) : [];
        } else if (action === 'toggle_star') file.starred = !file.starred;
        else if (action === 'toggle_tag' && typeof body.tag === 'string') {
          const tag = body.tag as FileTagColor;
          const tags = file.tags ?? [];
          file.tags = tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag];
        } else if (action === 'trash') {
          file.trashed = true;
          file.deletedAt = new Date().toISOString();
        } else if (action === 'toggle_ai_context') {
          file.attachedToAI = !file.attachedToAI;
        } else if (action === 'set_ai_suggestions' && typeof body.aiSuggestions === 'string') {
          file.aiSuggestions = body.aiSuggestions;
        } else if (action === 'snapshot_version') {
          const versions = file.versions ?? [];
          const newText = typeof body.newText === 'string' ? body.newText : (file.extractedText ?? '');
          file.extractedText = newText;
          file.versions = [
            {
              id: `fv-${Date.now().toString(36)}`,
              label: typeof body.label === 'string' ? body.label : 'Snapshot',
              savedAt: 'Just now',
              size: file.size,
              extractedText: newText,
            },
            ...versions,
          ];
          file.versionCount = file.versions.length;
          file.latestVersionLabel = file.versions[0]?.label ?? null;
        } else if (action === 'restore_version' && typeof body.versionId === 'string') {
          const ver = (file.versions ?? []).find((v) => v.id === body.versionId);
          if (ver) file.extractedText = ver.extractedText;
        }
        return { file: { ...file } };
      });
    },
    setBulkVisibility(courseId, payload, requestId) {
      return store.runMutation('files.setBulkVisibility', requestId ?? `mock-fvis-${Date.now()}`, () => {
        if (!isValidCourseFileVisibility(payload.visibility)) {
          throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: 'Invalid visibility.' });
        }
        const sectionIds =
          payload.visibility === 'sections'
            ? Array.from(new Set((payload.sectionIds ?? []).filter(Boolean)))
            : [];
        if (payload.visibility === 'sections' && sectionIds.length === 0) {
          throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: 'Select at least one class section.' });
        }
        const targetIds = new Set(
          Array.isArray(payload.fileIds)
            ? payload.fileIds
            : listMockFileIdsInFolder(courseId, payload.folderId ?? null, Boolean(payload.includeSubfolders))
        );
        const updated: CourseFile[] = [];
        for (const file of store.workspace.files) {
          if (file.courseId === courseId && !file.trashed && targetIds.has(file.id)) {
            file.visibility = payload.visibility;
            file.visibleSectionIds = [...sectionIds];
            updated.push({ ...file });
          }
        }
        return { files: updated, updatedCount: updated.length };
      });
    },
    checkUsage(courseId, payload) {
      return store.runQuery(() => {
        const targetIds = Array.isArray(payload.fileIds)
          ? payload.fileIds
          : listMockFileIdsInFolder(courseId, payload.folderId ?? null, Boolean(payload.includeSubfolders));
        const references = collectCourseFileUsageReferences({
          targetFileIds: targetIds,
          lessons: store.workspace.lessons.filter((l) => l.courseId === courseId),
          assignments: store.workspace.assignments.filter((a) => a.courseId === courseId),
          liveSessions: store.workspace.liveSessions.filter((s) => s.courseId === courseId),
        });
        return { references, checkedFileCount: targetIds.length };
      });
    },
    restoreFile(fileId, requestId) {
      return store.runMutation('files.restoreFile', requestId, () => {
        const file = store.workspace.files.find((f) => f.id === fileId);
        if (!file) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'File not found.' });
        file.trashed = false;
        file.deletedAt = null;
        return { file };
      });
    },
    deleteFilePermanently(fileId, requestId) {
      return store.runMutation('files.deleteFilePermanently', requestId, () => {
        const target = store.workspace.files.find((f) => f.id === fileId);
        if (!target) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'File not found.' });
        }
        if (!target.trashed) {
          throw new ApiError({
            code: 'CONFLICT',
            status: 409,
            message: 'File must be in Trash before permanent deletion.',
          });
        }
        store.workspace.files = store.workspace.files.filter((f) => f.id !== fileId);
        return { ok: true };
      });
    },
    emptyTrash(courseId, requestId) {
      return store.runMutation('files.emptyTrash', requestId, () => {
        const deletedIds = store.workspace.files
          .filter((f) => f.trashed && (!courseId || f.courseId === courseId))
          .map((f) => f.id);
        const delSet = new Set(deletedIds);
        store.workspace.files = store.workspace.files.filter((f) => !delSet.has(f.id));
        return { deletedIds };
      });
    },
    listFolderSnapshots(courseId, folderId) {
      return store.runQuery(() => ({
        snapshots: mockSnapshots
          .filter(
            (s) =>
              s.courseId === courseId &&
              (folderId === undefined || s.folderId === folderId)
          )
          .map((s) => ({ ...s, manifest: s.manifest.map((m) => ({ ...m })) })),
      }));
    },
    createFolderSnapshot(courseId, payload, requestId) {
      return store.runMutation('files.createFolderSnapshot', requestId ?? `mock-fsnap-${Date.now()}`, () => {
        const activeFiles = store.workspace.files.filter(
          (f) => f.courseId === courseId && f.folderId === payload.folderId && !f.trashed
        );
        const snap: CourseFolderSnapshot = {
          id: `fsnap-mock-${Date.now().toString(36)}`,
          courseId,
          folderId: payload.folderId,
          label: payload.label.trim(),
          fileCount: activeFiles.length,
          manifest: activeFiles.map((f) => ({
            fileId: f.id,
            name: f.name,
            kind: f.kind,
            size: f.size,
            extractedText: f.extractedText ?? '',
            versions: [...(f.versions ?? [])],
            tags: [...(f.tags ?? [])],
            starred: Boolean(f.starred),
            attachedToAI: Boolean(f.attachedToAI),
            uploadedById: f.uploadedById ?? null,
            uploadedByName: f.uploadedByName ?? null,
            visibility: f.visibility ?? 'all',
            visibleSectionIds: [...(f.visibleSectionIds ?? [])],
          })),
          createdById: store.currentUser?.id ?? null,
          createdByName: store.currentUser?.name ?? 'Lecturer',
          createdAt: new Date().toISOString(),
        };
        mockSnapshots.unshift(snap);
        return { snapshot: { ...snap } };
      });
    },
    restoreFolderSnapshot(courseId, snapshotId, requestId) {
      return store.runMutation('files.restoreFolderSnapshot', requestId ?? `mock-fsnap-rest-${Date.now()}`, () => {
        const snap = mockSnapshots.find((s) => s.id === snapshotId && s.courseId === courseId);
        if (!snap) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Snapshot not found.' });
        const manifestIds = new Set(snap.manifest.map((m) => m.fileId));
        const now = new Date().toISOString();
        let trashedNewerCount = 0;
        for (const f of store.workspace.files) {
          if (f.courseId === courseId && f.folderId === snap.folderId && !f.trashed && !manifestIds.has(f.id)) {
            f.trashed = true;
            f.deletedAt = now;
            trashedNewerCount += 1;
          }
        }
        let restoredCount = 0;
        for (const entry of snap.manifest) {
          const existing = store.workspace.files.find((f) => f.id === entry.fileId && f.courseId === courseId);
          if (existing) {
            Object.assign(existing, {
              folderId: snap.folderId,
              name: entry.name,
              kind: entry.kind,
              size: entry.size,
              extractedText: entry.extractedText,
              versions: [...entry.versions],
              tags: [...entry.tags],
              starred: entry.starred,
              attachedToAI: entry.attachedToAI,
              uploadedById: entry.uploadedById !== undefined ? entry.uploadedById : existing.uploadedById,
              uploadedByName: entry.uploadedByName !== undefined ? entry.uploadedByName : existing.uploadedByName,
              visibility: entry.visibility ?? existing.visibility ?? 'all',
              visibleSectionIds: entry.visibleSectionIds ? [...entry.visibleSectionIds] : (existing.visibleSectionIds ?? []),
              trashed: false,
              deletedAt: null,
            });
          } else {
            store.workspace.files.unshift({
              id: entry.fileId,
              courseId,
              folderId: snap.folderId,
              name: entry.name,
              kind: entry.kind,
              size: entry.size,
              uploadedAt: 'Restored',
              extractedText: entry.extractedText,
              attachedToAI: entry.attachedToAI,
              starred: entry.starred,
              tags: [...entry.tags],
              trashed: false,
              deletedAt: null,
              versions: [...entry.versions],
              uploadedById: entry.uploadedById ?? snap.createdById ?? null,
              uploadedByName: entry.uploadedByName ?? (snap.createdByName || null),
              visibility: entry.visibility ?? 'all',
              visibleSectionIds: entry.visibleSectionIds ? [...entry.visibleSectionIds] : [],
            });
          }
          restoredCount += 1;
        }
        return {
          snapshot: { ...snap },
          restoredCount,
          trashedNewerCount,
          files: store.workspace.files.filter((f) => f.courseId === courseId),
        };
      });
    },
  };
}
