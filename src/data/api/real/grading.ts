import { swrCache } from '../cache';
import { rawApiRequest, rawBlobRequest, safeApiCall } from '../http';
import { GradingApi, paginateArray } from '../types';
import { fetchWorkspaceCached } from './courses';

export function createRealGradingApi(): GradingApi {
  return {
    listQueue(params) {
      return safeApiCall(async () => {
        const ws = await fetchWorkspaceCached();
        const queue = (ws.submissions ?? []).filter((s) => {
          if (s.status !== 'submitted' && !(s.status === 'graded' && !s.released)) return false;
          if (params?.courseId && s.courseId !== params.courseId) return false;
          if (params?.assignmentId && s.assignmentId !== params.assignmentId) return false;
          return true;
        });
        return paginateArray(queue, params);
      });
    },
    listAssignmentSubmissions(assignmentId) {
      return safeApiCall(async () => {
        const ws = await fetchWorkspaceCached();
        return (ws.submissions ?? []).filter((s) => s.assignmentId === assignmentId);
      });
    },
    gradeSubmission(submissionId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/grade`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    releaseSubmission(submissionId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/release`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    republishSubmission(submissionId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/republish`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    unreleaseSubmission(submissionId, reason, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/unrelease`,
          { method: 'POST', body: { reason }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    requestRevision(submissionId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/request-revision`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    cancelRevisionRequest(submissionId, revisionRequestId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/revision-requests/${encodeURIComponent(revisionRequestId)}/cancel`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    releaseBatch(payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>('/api/grades/release-batch', {
          method: 'POST',
          body: payload,
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    overrideGrade(submissionId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/override`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    getGradeHistory(submissionId) {
      return safeApiCall(() =>
        rawApiRequest(`/api/submissions/${encodeURIComponent(submissionId)}/grade-history`)
      );
    },
    getAttachmentDownload(submissionId, version) {
      return safeApiCall(() => {
        const qs =
          typeof version === 'number' && Number.isInteger(version) && version > 0
            ? `?version=${version}`
            : '';
        return rawApiRequest(
          `/api/submissions/${encodeURIComponent(submissionId)}/attachment-download${qs}`
        );
      });
    },
    getAttachmentContent(submissionId, options) {
      return safeApiCall(() => {
        const qs =
          typeof options?.version === 'number' &&
          Number.isInteger(options.version) &&
          options.version > 0
            ? `?version=${options.version}`
            : '';
        return rawBlobRequest(
          `/api/submissions/${encodeURIComponent(submissionId)}/attachment-content${qs}`,
          { signal: options?.signal, skipTelemetry: true }
        );
      });
    },
    addAnnotation(submissionId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/annotations`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateAnnotation(submissionId, annotationId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/annotations/${encodeURIComponent(annotationId)}`,
          { method: 'PATCH', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    deleteAnnotation(submissionId, annotationId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/annotations/${encodeURIComponent(annotationId)}`,
          { method: 'DELETE', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    showAiComments(submissionId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/ai-comments-shown`,
          { method: 'POST', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    setAiDraft(submissionId, draft, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/ai-draft`,
          { method: 'POST', body: { draft }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    reviewAiDraft(submissionId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/ai-draft/review`,
          { method: 'PATCH', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    flagAiMissedError(submissionId, errorNote, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/ai-missed-error`,
          { method: 'POST', body: { errorNote }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    markFeedbackRead(submissionId, actedOn, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/submissions/${encodeURIComponent(submissionId)}/feedback-read`,
          { method: 'POST', body: { actedOn }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
  };
}
