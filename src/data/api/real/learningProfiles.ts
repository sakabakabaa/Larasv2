import { rawApiRequest, safeApiCall } from '../http';
import type { LearningProfilesApi, StudentLearningProfileInput } from '../types';
import type { StudentLearningProfile } from '../../../types/lms';

export function createRealLearningProfilesApi(): LearningProfilesApi {
  return {
    getMine() {
      return safeApiCall(async () =>
        rawApiRequest<{ profile: StudentLearningProfile }>('/api/me/learning-profile')
      );
    },
    updateMine(input: StudentLearningProfileInput, requestId) {
      return safeApiCall(async () =>
        rawApiRequest<{ profile: StudentLearningProfile }>('/api/me/learning-profile', {
          method: 'PUT',
          body: input,
          requestId,
        })
      );
    },
    listCourseSharingStatuses(courseId) {
      return safeApiCall(async () =>
        rawApiRequest<{ sharedByStudentId: Record<string, boolean> }>(
          `/api/courses/${encodeURIComponent(courseId)}/learning-profiles`
        )
      );
    },
    getStudentProfileForCourse(courseId, studentId) {
      return safeApiCall(async () =>
        rawApiRequest<{ shared: boolean; profile: StudentLearningProfile | null }>(
          `/api/courses/${encodeURIComponent(courseId)}/students/${encodeURIComponent(studentId)}/learning-profile`
        )
      );
    },
  };
}
