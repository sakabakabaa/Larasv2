import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import {
  GradebookApi,
  GradebookChangeSetCreateInput,
  GradebookColumnPatchInput,
  GradebookColumnUpsertInput,
  GradebookEntryUpsertInput,
  paginateArray,
} from '../types';
import type {
  GradebookBulkAction,
  GradebookChangeSet,
  GradebookColumn,
  GradebookCsvScope,
  GradebookEntry,
  GradebookEvent,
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
    exportCsv(
      courseId,
      options: { scope: GradebookCsvScope; delimiter?: ',' | ';'; sectionId?: string }
    ) {
      return safeApiCall(async () => {
        const delim = options.delimiter === ';' ? 'semicolon' : 'comma';
        const url = `/api/courses/${encodeURIComponent(courseId)}/gradebook/export?scope=${encodeURIComponent(options.scope)}&delimiter=${delim}${
          options.sectionId && options.sectionId !== 'all'
            ? `&section=${encodeURIComponent(options.sectionId)}`
            : ''
        }`;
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
    listChangeSets(courseId) {
      return safeApiCall(() =>
        rawApiRequest<{ changeSets: GradebookChangeSet[] }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/change-sets`
        )
      );
    },
    createChangeSet(courseId, payload: GradebookChangeSetCreateInput, requestId) {
      return safeApiCall(() =>
        rawApiRequest<{ changeSet: GradebookChangeSet }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/change-sets`,
          { method: 'POST', body: payload, requestId }
        )
      );
    },
    submitChangeSet(courseId, changeSetId, requestId) {
      return safeApiCall(() =>
        rawApiRequest<{ changeSet: GradebookChangeSet }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/change-sets/${encodeURIComponent(changeSetId)}/submit`,
          { method: 'POST', requestId }
        )
      );
    },
    approveChangeSet(courseId, changeSetId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{
          changeSet: GradebookChangeSet;
          entries: GradebookEntry[];
        }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/change-sets/${encodeURIComponent(changeSetId)}/approve`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    rejectChangeSet(courseId, changeSetId, reason, requestId) {
      return safeApiCall(() =>
        rawApiRequest<{ changeSet: GradebookChangeSet }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/change-sets/${encodeURIComponent(changeSetId)}/reject`,
          { method: 'POST', body: reason ? { reason } : {}, requestId }
        )
      );
    },
    revertChangeSet(courseId, changeSetId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{
          changeSet: GradebookChangeSet;
          entries: GradebookEntry[];
        }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/change-sets/${encodeURIComponent(changeSetId)}/revert`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    listEvents(courseId, limit = 100) {
      return safeApiCall(() =>
        rawApiRequest<{ events: GradebookEvent[] }>(
          `/api/courses/${encodeURIComponent(courseId)}/gradebook/events?limit=${encodeURIComponent(String(limit))}`
        )
      );
    },
  };
}
