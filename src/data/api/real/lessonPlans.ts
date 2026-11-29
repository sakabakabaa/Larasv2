import { rawApiRequest, safeApiCall } from '../http';
import type { LessonPlansApi, LessonPlanUpsertInput } from '../types';
import type { LessonPlan, LessonPlanRevision } from '../../../types/lms';

export function createRealLessonPlansApi(): LessonPlansApi {
  return {
    listByCourse(courseId) {
      return safeApiCall(async () =>
        rawApiRequest<{ plans: LessonPlan[] }>(
          `/api/courses/${encodeURIComponent(courseId)}/lesson-plans`
        )
      );
    },
    getRevisions(courseId, sectionId) {
      return safeApiCall(async () =>
        rawApiRequest<{ plan: LessonPlan | null; revisions: LessonPlanRevision[] }>(
          `/api/courses/${encodeURIComponent(courseId)}/lesson-plans/${encodeURIComponent(sectionId)}/revisions`
        )
      );
    },
    save(courseId, sectionId, input: LessonPlanUpsertInput, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ plan: LessonPlan; revision: LessonPlanRevision }>(
          `/api/courses/${encodeURIComponent(courseId)}/lesson-plans/${encodeURIComponent(sectionId)}`,
          { method: 'PUT', body: input, requestId }
        )
      );
    },
    restoreRevision(courseId, sectionId, revisionId, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ plan: LessonPlan; revision: LessonPlanRevision }>(
          `/api/courses/${encodeURIComponent(courseId)}/lesson-plans/${encodeURIComponent(sectionId)}/revisions/${encodeURIComponent(revisionId)}/restore`,
          { method: 'POST', requestId }
        )
      );
    },
  };
}
