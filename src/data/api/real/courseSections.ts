import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import type {
  CourseSectionsApi,
  CourseSectionsListing,
  CourseSectionsMutation,
  EnrollStudentStatus,
} from '../types';
import type { AuthUser, HeldClassScore } from '../../../types/lms';

const base = (courseId: string) => `/api/courses/${encodeURIComponent(courseId)}`;

export function createRealCourseSectionsApi(): CourseSectionsApi {
  return {
    list(courseId) {
      return safeApiCall(() => rawApiRequest<CourseSectionsListing>(`${base(courseId)}/sections`));
    },
    create(courseId, name, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<CourseSectionsMutation>(`${base(courseId)}/sections`, {
          method: 'POST',
          body: { name },
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    rename(courseId, sectionId, name, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<CourseSectionsMutation>(
          `${base(courseId)}/sections/${encodeURIComponent(sectionId)}`,
          { method: 'PATCH', body: { name }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    setMeeting(courseId, sectionId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<CourseSectionsMutation>(
          `${base(courseId)}/sections/${encodeURIComponent(sectionId)}/meeting`,
          { method: 'PATCH', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    remove(courseId, sectionId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<CourseSectionsListing & { ok: boolean }>(
          `${base(courseId)}/sections/${encodeURIComponent(sectionId)}`,
          { method: 'DELETE', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    assignStudents(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<
          CourseSectionsListing & { updated: number; sectionId: string | null; heldScores?: HeldClassScore[] }
        >(`${base(courseId)}/students/section`, { method: 'PUT', body: input, requestId });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    moveClassScores(courseId, studentIds, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ moved: number; heldScores: HeldClassScore[] }>(
          `${base(courseId)}/gradebook/move-class-scores`,
          { method: 'POST', body: { studentIds }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    addStudent(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ status: EnrollStudentStatus; student: AuthUser | null; heldScores?: HeldClassScore[] }>(
          `${base(courseId)}/students`,
          { method: 'POST', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    removeStudent(courseId, studentId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ ok: boolean; studentId: string; status: 'dropped' }>(
          `${base(courseId)}/students/${encodeURIComponent(studentId)}`,
          { method: 'DELETE', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
  };
}
