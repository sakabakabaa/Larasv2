import { rawApiRequest, safeApiCall } from '../http';
import type { GradingContextMatrixApi } from '../types';
import type {
  AdminAgreementReport,
  ContextMatrixPayload,
  CriterionAiTrace,
  GradingStandard,
  Submission,
} from '../../../types/lms';

export function createRealGradingContextMatrixApi(): GradingContextMatrixApi {
  return {
    get(courseId, assignmentId) {
      return safeApiCall(async () =>
        rawApiRequest<ContextMatrixPayload>(
          `/api/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignmentId)}/context-matrix`
        )
      );
    },
    save(courseId, assignmentId, payload, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<ContextMatrixPayload>(
          `/api/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignmentId)}/context-matrix`,
          { method: 'PUT', body: payload, requestId }
        )
      );
    },
    propose(courseId, assignmentId, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ payload: ContextMatrixPayload; modelUsed: string; rationale: string }>(
          `/api/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignmentId)}/context-matrix/propose`,
          { method: 'POST', body: {}, requestId }
        )
      );
    },
    approve(courseId, assignmentId, mode, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<ContextMatrixPayload>(
          `/api/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(assignmentId)}/context-matrix/approve`,
          { method: 'POST', body: { mode }, requestId }
        )
      );
    },
    listStandards(courseId) {
      return safeApiCall(async () =>
        rawApiRequest<{ standards: GradingStandard[] }>(
          `/api/courses/${encodeURIComponent(courseId)}/grading-standards`
        )
      );
    },
    createStandard(courseId, payload, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ standard: GradingStandard }>(
          `/api/courses/${encodeURIComponent(courseId)}/grading-standards`,
          { method: 'POST', body: payload, requestId }
        )
      );
    },
    deleteStandard(courseId, standardId, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ deleted: boolean }>(
          `/api/courses/${encodeURIComponent(courseId)}/grading-standards/${encodeURIComponent(standardId)}`,
          { method: 'DELETE', requestId }
        )
      );
    },
    setCourseConfidenceThreshold(courseId, threshold, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ courseId: string; defaultConfidenceThreshold: number }>(
          `/api/courses/${encodeURIComponent(courseId)}/grading-confidence-threshold`,
          { method: 'PUT', body: { threshold }, requestId }
        )
      );
    },
    getSubmissionTraces(submissionId) {
      return safeApiCall(async () =>
        rawApiRequest<{ traces: CriterionAiTrace[] }>(
          `/api/submissions/${encodeURIComponent(submissionId)}/criterion-traces`
        )
      );
    },
    reviewCriterionTrace(submissionId, criterionId, payload, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ trace: CriterionAiTrace; submission: Submission | null }>(
          `/api/submissions/${encodeURIComponent(submissionId)}/criterion-traces/${encodeURIComponent(criterionId)}/review`,
          { method: 'POST', body: payload, requestId }
        )
      );
    },
    getAdminAgreementReport() {
      return safeApiCall(async () =>
        rawApiRequest<AdminAgreementReport>('/api/admin/grading-agreement')
      );
    },
    getLecturerAgreementReport(courseId) {
      const url = courseId
        ? `/api/courses/${encodeURIComponent(courseId)}/grading-agreement`
        : '/api/analytics/grading-agreement';
      return safeApiCall(async () => rawApiRequest<AdminAgreementReport>(url));
    },
  };
}
