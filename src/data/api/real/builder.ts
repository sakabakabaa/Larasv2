import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import { BuilderApi } from '../types';

export function createRealBuilderApi(): BuilderApi {
  return {
    updateLiveSessionElements(sessionId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/elements`,
          { method: 'PATCH', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    restoreLiveSessionVersion(sessionId, versionId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/restore-version`,
          { method: 'POST', body: { versionId }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateLessonElements(lessonId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/lessons/${encodeURIComponent(lessonId)}/elements`,
          { method: 'PATCH', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    restoreLessonVersion(lessonId, versionId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/lessons/${encodeURIComponent(lessonId)}/restore-version`,
          { method: 'POST', body: { versionId }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateAssignmentElements(assignmentId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/assignments/${encodeURIComponent(assignmentId)}/elements`,
          { method: 'PATCH', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    restoreAssignmentVersion(assignmentId, versionId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/assignments/${encodeURIComponent(assignmentId)}/restore-version`,
          { method: 'POST', body: { versionId }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    importDocument(payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/builder/import-document', {
          method: 'POST',
          body: payload,
          requestId,
        })
      );
    },
    uploadActivityMedia(courseId, payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest(`/api/courses/${encodeURIComponent(courseId)}/activity-media`, {
          method: 'POST',
          body: payload,
          requestId,
        })
      );
    },
  };
}
