import { rawApiRequest, safeApiCall } from '../http';
import type { BatchPreGradeApi } from '../types';
import type {
  BatchAiAdminOverview,
  BatchAiJob,
  BatchAiLimitsConfig,
  BatchAiPreview,
  Submission,
} from '../../../types/lms';

export function createRealBatchPreGradeApi(): BatchPreGradeApi {
  return {
    preview(courseId, assignmentId, sectionId) {
      return safeApiCall(async () =>
        rawApiRequest<BatchAiPreview>(
          `/api/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignmentId)}/batch-pregrade/preview`,
          { method: 'POST', body: sectionId ? { sectionId } : {} }
        )
      );
    },
    start(courseId, assignmentId, requestId, sectionId) {
      return safeApiCall(async () =>
        rawApiRequest<{ batch: BatchAiJob; deduplicated: boolean }>(
          `/api/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignmentId)}/batch-pregrade`,
          { method: 'POST', body: { idempotencyKey: requestId, ...(sectionId ? { sectionId } : {}) }, requestId }
        )
      );
    },
    listForAssignment(courseId, assignmentId) {
      return safeApiCall(async () =>
        rawApiRequest<{ batches: BatchAiJob[] }>(
          `/api/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignmentId)}/batch-pregrade/batches`
        )
      );
    },
    listAll() {
      return safeApiCall(async () =>
        rawApiRequest<{ batches: BatchAiJob[] }>('/api/batch-pregrade/batches')
      );
    },
    getBatch(batchId) {
      return safeApiCall(async () =>
        rawApiRequest<{ batch: BatchAiJob }>(
          `/api/batch-pregrade/batches/${encodeURIComponent(batchId)}`
        )
      );
    },
    cancelBatch(batchId, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ batch: BatchAiJob }>(
          `/api/batch-pregrade/batches/${encodeURIComponent(batchId)}/cancel`,
          { method: 'POST', body: {}, requestId }
        )
      );
    },
    retryFailed(batchId, payload, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ batch: BatchAiJob; deduplicated: boolean }>(
          `/api/batch-pregrade/batches/${encodeURIComponent(batchId)}/retry`,
          { method: 'POST', body: { ...payload, idempotencyKey: requestId }, requestId }
        )
      );
    },
    acceptSuggestion(submissionId, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ submission: Submission }>(
          `/api/submissions/${encodeURIComponent(submissionId)}/ai-suggestion/accept`,
          { method: 'POST', body: {}, requestId }
        )
      );
    },
    discardSuggestion(submissionId, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ submission: Submission }>(
          `/api/submissions/${encodeURIComponent(submissionId)}/ai-suggestion/discard`,
          { method: 'POST', body: {}, requestId }
        )
      );
    },
    acceptAllHighConfidence(courseId, assignmentId, requestId, sectionId) {
      return safeApiCall(async () =>
        rawApiRequest<{
          acceptedCount: number;
          skippedCount: number;
          updatedSubmissions: Submission[];
        }>(
          `/api/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignmentId)}/ai-suggestions/accept-high-confidence`,
          { method: 'POST', body: sectionId ? { sectionId } : {}, requestId }
        )
      );
    },
    getAdminOverview() {
      return safeApiCall(async () =>
        rawApiRequest<BatchAiAdminOverview>('/api/admin/batch-pregrade/overview')
      );
    },
    updateAdminLimits(payload, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ limits: BatchAiLimitsConfig }>('/api/admin/batch-pregrade/limits', {
          method: 'PUT',
          body: payload,
          requestId,
        })
      );
    },
  };
}
