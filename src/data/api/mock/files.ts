import { CourseFile, CourseFolder, CourseFolderSnapshot, FileTagColor } from '../../../types/lms';
import {
  buildMinimalPdfBytes,
  classifyPreviewFile,
  resolveSafeInlineMimeType,
} from '../../../shared/filePreview';
import { ApiError, FilesApi, paginateArray } from '../types';
import { decodeBase64ToBytes, getMockBinary, storeMockBinary } from './binaryStore';
import { MockStore } from './state';

export function createMockFilesApi(store: MockStore): FilesApi {
  const mockSnapshots: CourseFolderSnapshot[] = [];
  return {
    list(params) {
      return store.runQuery(() => {
        const items = store.workspace.files.filter((f) => {
          if (params?.courseId && f.courseId !== params.courseId) return false;
          if (params?.folderId !== undefined && f.folderId !== params.folderId) return false;
          if (params?.trashed !== undefined && Boolean(f.trashed) !== params.trashed) return false;
          return true;
        });
        return paginateArray(items, params);
      });
    },
    upload(courseId, payload, requestId) {
      return store.runMutation('files.upload', requestId, () => {
        const fileId = `file-${Date.now().toString(36)}`;
        if (payload.contentBase64) {
          const decoded = decodeBase64ToBytes(payload.contentBase64);
          if (decoded) {
            storeMockBinary(`file:${fileId}`, {
              bytes: decoded,
              mimeType: payload.mimeType || 'application/octet-stream',
              fileName: payload.name,
            });
          }
        }
        const file: CourseFile = {
          id: fileId,
          courseId,
          folderId: payload.folderId,
          name: payload.name,
          kind: payload.kind,
          size: payload.size,
          uploadedAt: 'Just now',
          extractedText: payload.extractedText,
          attachedToAI: false,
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
    getDownloadUrl(fileId) {
      return store.runQuery(() => {
        const file = store.workspace.files.find((f) => f.id === fileId);
        if (!file) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'File not found.' });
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
          file.folderId = (body.folderId as string | null) ?? null;
          if (typeof body.courseId === 'string') file.courseId = body.courseId;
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
          const newText = typeof body.newText === 'string' ? body.newText : file.extractedText;
          file.extractedText = newText;
          file.versions = [
            {
              id: `fv-${Date.now().toString(36)}`,
              label: typeof body.label === 'string' ? body.label : 'Snapshot',
              savedAt: 'Just now',
              size: file.size,
              extractedText: newText,
            },
            ...file.versions,
          ];
        } else if (action === 'restore_version' && typeof body.versionId === 'string') {
          const ver = file.versions.find((v) => v.id === body.versionId);
          if (ver) file.extractedText = ver.extractedText;
        }
        return { file };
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
            extractedText: f.extractedText,
            versions: [...f.versions],
            tags: [...(f.tags ?? [])],
            starred: Boolean(f.starred),
            attachedToAI: f.attachedToAI,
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
