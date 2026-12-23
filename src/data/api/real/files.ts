import { swrCache } from '../cache';
import { rawApiRequest, rawBlobRequest, safeApiCall } from '../http';
import { FilesApi, paginateArray } from '../types';
import { fetchWorkspaceCached } from './courses';

export function createRealFilesApi(): FilesApi {
  return {
    list(params) {
      return safeApiCall(async () => {
        const ws = await fetchWorkspaceCached();
        const items = (ws.files ?? []).filter((f) => {
          if (params?.courseId && f.courseId !== params.courseId) return false;
          if (params?.folderId !== undefined && f.folderId !== params.folderId) return false;
          if (params?.trashed !== undefined && Boolean(f.trashed) !== params.trashed) return false;
          return true;
        });
        return paginateArray(items, params);
      });
    },
    upload(courseId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/files`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    getTidyPlan(courseId) {
      return safeApiCall(() => rawApiRequest<any>(`/api/courses/${encodeURIComponent(courseId)}/files/tidy`));
    },
    applyTidyPlan(courseId, token, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(`/api/courses/${encodeURIComponent(courseId)}/files/tidy`, {
          method: 'POST',
          body: { token },
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    undoTidy(courseId, undoId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(`/api/courses/${encodeURIComponent(courseId)}/files/tidy/undo`, {
          method: 'POST',
          body: { undoId },
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    getDownloadUrl(fileId) {
      return safeApiCall(() =>
        rawApiRequest(`/api/files/${encodeURIComponent(fileId)}/download-url`)
      );
    },
    getPreviewContent(fileId, signal) {
      return safeApiCall(() =>
        rawBlobRequest(`/api/files/${encodeURIComponent(fileId)}/content`, {
          signal,
          skipTelemetry: true,
        })
      );
    },
    createFolder(courseId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/folders`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    renameFolder(folderId, name, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(`/api/folders/${encodeURIComponent(folderId)}`, {
          method: 'PATCH',
          body: { name },
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    deleteFolder(folderId, requestId) {
      return safeApiCall(async () => {
        await rawApiRequest(`/api/folders/${encodeURIComponent(folderId)}`, {
          method: 'DELETE',
          requestId,
        });
        swrCache.invalidate('workspace');
        return { ok: true };
      });
    },
    patchFile(fileId, body, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(`/api/files/${encodeURIComponent(fileId)}`, {
          method: 'PATCH',
          body,
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    setBulkVisibility(courseId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/files/visibility`,
          {
            method: 'POST',
            body: payload,
            requestId,
          }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    checkUsage(courseId, payload) {
      return safeApiCall(() =>
        rawApiRequest<any>(`/api/courses/${encodeURIComponent(courseId)}/files/usage`, {
          method: 'POST',
          body: payload,
        })
      );
    },
    restoreFile(fileId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/files/${encodeURIComponent(fileId)}/restore`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    deleteFilePermanently(fileId, requestId) {
      return safeApiCall(async () => {
        await rawApiRequest(`/api/files/${encodeURIComponent(fileId)}/permanent`, {
          method: 'DELETE',
          requestId,
        });
        swrCache.invalidate('workspace');
        return { ok: true };
      });
    },
    emptyTrash(courseId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>('/api/files/empty-trash', {
          method: 'POST',
          body: { courseId },
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    listFolderSnapshots(courseId, folderId) {
      return safeApiCall(() => {
        const qs =
          folderId === undefined
            ? ''
            : `?folderId=${encodeURIComponent(folderId === null ? '__root__' : folderId)}`;
        return rawApiRequest(
          `/api/courses/${encodeURIComponent(courseId)}/folders/snapshots${qs}`
        );
      });
    },
    createFolderSnapshot(courseId, payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest(
          `/api/courses/${encodeURIComponent(courseId)}/folders/snapshots`,
          { method: 'POST', body: payload, requestId }
        )
      );
    },
    restoreFolderSnapshot(courseId, snapshotId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/folders/snapshots/${encodeURIComponent(snapshotId)}/restore`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
  };
}
