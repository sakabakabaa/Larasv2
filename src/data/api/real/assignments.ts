import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import { AssignmentsApi, paginateArray } from '../types';
import { fetchWorkspaceCached } from './courses';

export function createRealAssignmentsApi(): AssignmentsApi {
  return {
    list(params) {
      return safeApiCall(async () => {
        const ws = await fetchWorkspaceCached();
        const items = (ws.assignments ?? []).filter(
          (a) => !params?.courseId || a.courseId === params.courseId
        );
        return paginateArray(items, params);
      });
    },
    getPublicByToken(token) {
      return safeApiCall(() =>
        rawApiRequest(`/api/public/assignments/${encodeURIComponent(token)}`)
      );
    },
    getParticipants(assignmentId) {
      return safeApiCall(() =>
        rawApiRequest(`/api/assignments/${encodeURIComponent(assignmentId)}/participants`)
      );
    },
    extractPaper(assignmentId, payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest(`/api/assignments/${encodeURIComponent(assignmentId)}/paper-extract`, {
          method: 'POST',
          body: payload,
          requestId,
        })
      );
    },
    create(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/assignments`,
          { method: 'POST', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    delete(assignmentId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ deleted: boolean; assignmentId: string }>(
          `/api/assignments/${encodeURIComponent(assignmentId)}`,
          { method: 'DELETE', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    saveDraft(assignmentId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/assignments/${encodeURIComponent(assignmentId)}/draft`,
          { method: 'PUT', body: payload, requestId }
        );
        return res;
      });
    },
    submit(assignmentId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/assignments/${encodeURIComponent(assignmentId)}/submit`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    sendReminder(assignmentId, studentId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/assignments/${encodeURIComponent(assignmentId)}/remind`,
          { method: 'POST', body: { studentId }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
  };
}
