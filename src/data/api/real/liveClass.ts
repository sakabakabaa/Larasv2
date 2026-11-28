import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import { LiveClassApi, paginateArray } from '../types';
import { fetchWorkspaceCached } from './courses';

export function createRealLiveClassApi(): LiveClassApi {
  return {
    list(params) {
      return safeApiCall(async () => {
        const ws = await fetchWorkspaceCached();
        const sessions = (ws.liveSessions ?? []).filter(
          (s) => !params?.courseId || s.courseId === params.courseId
        );
        return paginateArray(sessions, params);
      });
    },
    get(sessionId) {
      return safeApiCall(() =>
        rawApiRequest<any>(`/api/live-sessions/${encodeURIComponent(sessionId)}`, {
          method: 'GET',
        })
      );
    },
    create(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/live-sessions`,
          { method: 'POST', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateMeta(sessionId, patch, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/meta`,
          { method: 'PATCH', body: patch, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    delete(sessionId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ deleted: boolean; sessionId: string }>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}`,
          { method: 'DELETE', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    publish(sessionId, status, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/publish`,
          { method: 'POST', body: { status }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    releaseResults(sessionId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/release-results`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    setAttendance(sessionId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/attendance`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    checkIn(sessionId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/check-in`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    saveAnswer(sessionId, payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest(`/api/live-sessions/${encodeURIComponent(sessionId)}/answer`, {
          method: 'POST',
          body: { answers: payload.answers, baseRevision: payload.baseRevision, requestId },
          requestId,
        })
      );
    },
    submit(sessionId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/submit`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    gradeAttempt(sessionId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/grade`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    viewAs(sessionId, studentId, requestId) {
      return safeApiCall(async () => {
        await rawApiRequest(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/view-as/${encodeURIComponent(studentId)}`,
          { method: 'POST', requestId }
        );
        return { ok: true };
      });
    },
  };
}
