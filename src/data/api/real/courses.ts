import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import { CoursesApi, WorkspacePayload, paginateArray } from '../types';

export async function fetchWorkspaceCached(forceFresh = false): Promise<WorkspacePayload> {
  if (forceFresh) {
    swrCache.invalidate('workspace');
  }
  return swrCache.getOrFetch('workspace', () => rawApiRequest<WorkspacePayload>('/api/workspace'));
}

export function createRealCoursesApi(): CoursesApi {
  return {
    getWorkspace() {
      return safeApiCall(() => fetchWorkspaceCached(true));
    },
    list(params) {
      return safeApiCall(async () => {
        const ws = await fetchWorkspaceCached();
        return paginateArray(ws.courses ?? [], params);
      });
    },
    create(input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ course: Awaited<ReturnType<CoursesApi['create']>> extends { ok: true; data: infer D } ? D extends { course: infer C } ? C : never : never }>('/api/courses', {
          method: 'POST',
          body: input,
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateRps(courseId, sections, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ courseId: string; sections: typeof sections }>(
          `/api/courses/${encodeURIComponent(courseId)}/rps`,
          { method: 'PATCH', body: { sections }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    diffRps(courseId, sections, requestId) {
      return safeApiCall(() =>
        rawApiRequest(`/api/courses/${encodeURIComponent(courseId)}/rps/diff`, {
          method: 'POST',
          body: { sections },
          requestId,
        })
      );
    },
    resolveRpsDiff(courseId, proposed, decisions, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ courseId: string; sections: typeof proposed }>(
          `/api/courses/${encodeURIComponent(courseId)}/rps/diff/resolve`,
          { method: 'POST', body: { proposed, decisions }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    saveRpsPlan(courseId, plan, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ courseId: string; plan: typeof plan }>(
          `/api/courses/${encodeURIComponent(courseId)}/rps/plan`,
          { method: 'PUT', body: plan, requestId }
        );
        swrCache.invalidate('workspace');
        swrCache.invalidate(`rps-coverage:${courseId}`);
        return res;
      });
    },
    setCourseTerm(courseId, termId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/term`,
          { method: 'PATCH', body: { termId }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    setCourseCurriculumSemester(courseId, curriculumSemester, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/term`,
          { method: 'PATCH', body: { curriculumSemester }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    setEmptyCellMode(courseId, mode, requestId, sectionId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/empty-cell-mode`,
          { method: 'PATCH', body: { mode, sectionId }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    setCourseArchived(courseId, archived, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/archive`,
          { method: 'PATCH', body: { archived }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    setCourseMeeting(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/meeting`,
          { method: 'PATCH', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    uploadThumbnail(courseId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/thumbnail`,
          { method: 'PUT', body: payload, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    removeThumbnail(courseId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/thumbnail`,
          { method: 'DELETE', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    getRpsCoverage(courseId) {
      return safeApiCall(() =>
        swrCache.getOrFetch(`rps-coverage:${courseId}`, () =>
          rawApiRequest(`/api/courses/${encodeURIComponent(courseId)}/rps/coverage`)
        )
      );
    },
    updateAiLimits(courseId, limits, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ courseId: string; limits: typeof limits }>(
          `/api/courses/${encodeURIComponent(courseId)}/ai-limits`,
          { method: 'PATCH', body: { limits }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    postAnnouncement(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/announcements`,
          { method: 'POST', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    markAnnouncementsRead(courseId, requestId) {
      return safeApiCall(async () => {
        await rawApiRequest(`/api/courses/${encodeURIComponent(courseId)}/announcements/read`, {
          method: 'POST',
          requestId,
        });
        swrCache.invalidate('workspace');
        return { ok: true };
      });
    },
    addQuestion(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/qa`,
          { method: 'POST', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    addReply(questionId, body, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/qa/${encodeURIComponent(questionId)}/replies`,
          { method: 'POST', body: { body }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    toggleVerifyReply(questionId, replyId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/qa/${encodeURIComponent(questionId)}/replies/${encodeURIComponent(replyId)}/verify`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    addLesson(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/lessons`,
          { method: 'POST', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    toggleLessonComplete(lessonId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/lessons/${encodeURIComponent(lessonId)}/toggle-complete`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateLessonPlanMeta(lessonId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{
          lesson: {
            id: string;
            objectives: string[];
            lecturerNotes: string;
            outcomeCodes: string[];
          };
        }>(`/api/lessons/${encodeURIComponent(lessonId)}/plan-meta`, {
          method: 'PATCH',
          body: input,
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    listStudents(courseId) {
      return safeApiCall(() =>
        swrCache.getOrFetch(`course-students:${courseId}`, () =>
          rawApiRequest(`/api/courses/${encodeURIComponent(courseId)}/students`)
        )
      );
    },
    listCatalog(termId) {
      const qs = termId ? `?termId=${encodeURIComponent(termId)}` : '';
      return safeApiCall(() => rawApiRequest(`/api/courses/catalog${qs}`));
    },
    selfEnroll(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{
          ok: true;
          status: 'enrolled' | 'already_enrolled';
          sectionId: string | null;
          sectionName: string | null;
        }>(`/api/courses/${encodeURIComponent(courseId)}/self-enroll`, {
          method: 'POST',
          body: input,
          requestId,
        });
        swrCache.invalidate('workspace');
        return res;
      });
    },
    getEnrollmentSettings(courseId) {
      return safeApiCall(() =>
        rawApiRequest(
          `/api/courses/${encodeURIComponent(courseId)}/enrollment-settings`
        )
      );
    },
    updateEnrollmentSettings(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ ok: true }>(
          `/api/courses/${encodeURIComponent(courseId)}/enrollment-settings`,
          {
            method: 'PATCH',
            body: input,
            requestId,
          }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
  };
}
