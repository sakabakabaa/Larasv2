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
    addAnnotation(sessionId, studentId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/attempts/${encodeURIComponent(studentId)}/annotations`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateAnnotation(sessionId, studentId, annotationId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/attempts/${encodeURIComponent(studentId)}/annotations/${encodeURIComponent(annotationId)}`,
          { method: 'PATCH', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    deleteAnnotation(sessionId, studentId, annotationId, payload, requestId) {
      return safeApiCall(async () => {
        const qs = new URLSearchParams({ elementId: payload.elementId });
        if (payload.baseRevision !== undefined) {
          qs.set('baseRevision', String(payload.baseRevision));
        }
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/attempts/${encodeURIComponent(studentId)}/annotations/${encodeURIComponent(annotationId)}?${qs.toString()}`,
          { method: 'DELETE', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    generateAiDraft(sessionId, studentId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/attempts/${encodeURIComponent(studentId)}/ai-draft`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    reviewAiFinding(sessionId, studentId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/attempts/${encodeURIComponent(studentId)}/ai-draft/review`,
          { method: 'PATCH', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    previewBatchAi(sessionId, sectionId) {
      return safeApiCall(() => {
        const qs = sectionId ? `?sectionId=${encodeURIComponent(sectionId)}` : '';
        return rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/batch-ai/preview${qs}`,
          { method: 'GET' }
        );
      });
    },
    startBatchAi(sessionId, requestId, sectionId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/batch-ai`,
          {
            method: 'POST',
            body: {
              idempotencyKey: requestId,
              ...(sectionId ? { sectionId } : {}),
            },
            requestId,
          }
        );
        return res;
      });
    },
    listBatches(sessionId) {
      return safeApiCall(() =>
        rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/batch-ai/batches`,
          { method: 'GET' }
        )
      );
    },
    getBatch(batchId) {
      return safeApiCall(() =>
        rawApiRequest<any>(
          `/api/live-sessions/batch-ai/batches/${encodeURIComponent(batchId)}`,
          { method: 'GET' }
        )
      );
    },
    cancelBatch(batchId, requestId) {
      return safeApiCall(() =>
        rawApiRequest<any>(
          `/api/live-sessions/batch-ai/batches/${encodeURIComponent(batchId)}/cancel`,
          { method: 'POST', requestId }
        )
      );
    },
    retryBatch(batchId, itemIds, requestId) {
      return safeApiCall(() =>
        rawApiRequest<any>(
          `/api/live-sessions/batch-ai/batches/${encodeURIComponent(batchId)}/retry`,
          { method: 'POST', body: itemIds ? { itemIds } : {}, requestId }
        )
      );
    },
    acceptHighConfidence(sessionId, requestId, sectionId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/ai-suggestions/accept-high-confidence`,
          {
            method: 'POST',
            body: sectionId ? { sectionId } : {},
            requestId,
          }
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
