import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import { AiApi } from '../types';

export function createRealAiApi(): AiApi {
  return {
    status() {
      return safeApiCall(() => rawApiRequest('/api/ai/status'));
    },
    getSettings() {
      return safeApiCall(() => rawApiRequest('/api/ai/settings'));
    },
    listProviderModels(providerId) {
      return safeApiCall(() =>
        swrCache.getOrFetch(`ai-models:${providerId}`, () =>
          rawApiRequest(`/api/ai/providers/${encodeURIComponent(providerId)}/models`)
        )
      );
    },
    saveProvider(payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>('/api/ai/providers', {
          method: 'POST',
          body: payload,
          requestId,
        });
        swrCache.invalidate('ai-models:');
        return res;
      });
    },
    updateProvider(providerId, patch, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/ai/providers/${encodeURIComponent(providerId)}`,
          { method: 'PATCH', body: patch, requestId }
        );
        swrCache.invalidate('ai-models:');
        return res;
      });
    },
    deleteProvider(providerId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/ai/providers/${encodeURIComponent(providerId)}`,
          { method: 'DELETE', requestId }
        );
        swrCache.invalidate('ai-models:');
        return res;
      });
    },
    testProvider(providerId, requestId) {
      return safeApiCall(() =>
        rawApiRequest(`/api/ai/providers/${encodeURIComponent(providerId)}/test`, {
          method: 'POST',
          requestId,
        })
      );
    },
    updateRouting(patch, requestId) {
      return safeApiCall(async () => {
        await rawApiRequest('/api/ai/routing', {
          method: 'PATCH',
          body: patch,
          requestId,
        });
        return { ok: true };
      });
    },
    lecturerAssistant(payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/ai/lecturer-assistant', {
          method: 'POST',
          body: payload,
          requestId,
        })
      );
    },
    executeLecturerAction(payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>('/api/ai/lecturer-assistant/execute-action', {
          method: 'POST',
          body: payload,
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    draftEvaluation(payload, requestId, signal) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>('/api/ai/draft-evaluation', {
          method: 'POST',
          body: payload,
          requestId,
          signal,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    fileSuggestions(payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/ai/file-suggestions', {
          method: 'POST',
          body: payload,
          requestId,
        })
      );
    },
    studentHelp(payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/ai/student-help', {
          method: 'POST',
          body: payload,
          requestId,
        })
      );
    },
    updateRecommendationStatus(recId, status, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(`/api/recommendations/${encodeURIComponent(recId)}`, {
          method: 'PATCH',
          body: { status },
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    launchAgentTask(courseId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/agent-tasks`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateAgentTaskStatus(taskId, status, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(`/api/agent-tasks/${encodeURIComponent(taskId)}`, {
          method: 'PATCH',
          body: { status },
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
  };
}
