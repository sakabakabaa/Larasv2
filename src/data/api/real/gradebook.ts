import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import {
  GradebookApi,
  GradebookColumnPatchInput,
  GradebookColumnUpsertInput,
  GradebookEntryUpsertInput,
  paginateArray,
} from '../types';
import type {
  GradebookBulkAction,
  GradebookColumn,
  GradebookCsvScope,
  GradebookEntry,
} from '../../../types/lms';
import { fetchWorkspaceCached } from './courses';

export function createRealGradebookApi(): GradebookApi {
  return {
    listReleaseHistory(params) {
      return safeApiCall(async () => {
        const ws = await fetchWorkspaceCached();
        const items = (ws.releaseHistory ?? []).filter(
          (r) => !params?.courseId || r.courseId === params.courseId
        );
        return paginateArray(items, params);
      });
    },
    createOrUpsertColumn(courseId, payload: GradebookColumnUpsertInput, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ column: GradebookColumn }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/columns`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateColumn(courseId, columnId, patch: GradebookColumnPatchInput, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ column: GradebookColumn; releaseCount: number }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/columns/${encodeURIComponent(columnId)}`,
          { method: 'PATCH', body: patch, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    deleteColumn(courseId, columnId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ deleted: boolean; columnId: string }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/columns/${encodeURIComponent(columnId)}`,
          { method: 'DELETE', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    upsertEntry(courseId, columnId, studentId, payload: GradebookEntryUpsertInput, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ entry: GradebookEntry }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/columns/${encodeURIComponent(columnId)}/entries/${encodeURIComponent(studentId)}`,
          { method: 'PUT', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    bulkColumnAction(courseId, columnId, action: GradebookBulkAction, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ affectedCount: number; entries: GradebookEntry[] }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/columns/${encodeURIComponent(columnId)}/bulk`,
          { method: 'POST', body: { action }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    syncRpsWeights(courseId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ columns: GradebookColumn[]; syncedCount: number }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/sync-rps`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    exportCsv(courseId, options: { scope: GradebookCsvScope; delimiter?: ',' | ';' }) {
      return safeApiCall(async () => {
        const delim = options.delimiter === ';' ? 'semicolon' : 'comma';
        const url = `/api/courses/${encodeURIComponent(courseId)}/gradebook/export?scope=${encodeURIComponent(options.scope)}&delimiter=${delim}`;
        const res = await fetch(url, { credentials: 'include' });
        if (!res.ok) {
          throw new Error('Failed to export gradebook CSV.');
        }
        const csv = await res.text();
        const disp = res.headers.get('content-disposition') ?? '';
        const match = /filename="([^"]+)"/.exec(disp);
        const filename = match ? match[1] : `nilai-${courseId}-${options.scope}.csv`;
        return { csv, filename };
      });
    },
  };
}
