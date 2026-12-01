import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import { PaginatedRosterResponse, RosterApi } from '../types';

export function createRealRosterApi(): RosterApi {
  return {
    listUsers() {
      return safeApiCall(() => rawApiRequest('/api/roster/users'));
    },
    listStatus(params) {
      const searchParams = new URLSearchParams({
        page: String(params.page ?? 1),
        pageSize: String(params.pageSize ?? params.limit ?? 25),
      });
      if (params.courseId?.trim()) searchParams.set('courseId', params.courseId.trim());
      if (params.cursor) searchParams.set('cursor', params.cursor);
      if (params.search?.trim()) searchParams.set('search', params.search.trim());
      const key = `roster:${searchParams.toString()}`;
      return safeApiCall(() =>
        swrCache.getOrFetch(key, () =>
          rawApiRequest<PaginatedRosterResponse>(`/api/roster/status?${searchParams.toString()}`)
        )
      );
    },
    bulkActivate(payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>('/api/roster/bulk-activate', {
          method: 'POST',
          body: payload,
          requestId,
        });
        swrCache.invalidate('roster:');
        swrCache.invalidate('workspace');
        return res;
      });
    },
    verifyStatus(payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/roster/verify-status', {
          method: 'POST',
          body: payload,
          requestId,
        })
      );
    },
    reissuePasswords(studentIds, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/roster/reissue-passwords', {
          method: 'POST',
          body: { studentIds },
          requestId,
        })
      );
    },
    reissueStudentPassword(studentId, requestId) {
      return safeApiCall(() =>
        rawApiRequest(`/api/roster/student/${encodeURIComponent(studentId)}/reissue-password`, {
          method: 'POST',
          requestId,
        })
      );
    },
    updateStudentLanguage(studentId, language, requestId) {
      return safeApiCall(async () => {
        await rawApiRequest(`/api/roster/student/${encodeURIComponent(studentId)}/language`, {
          method: 'PATCH',
          body: { language },
          requestId,
        });
        swrCache.invalidate('roster:');
        swrCache.invalidate('workspace');
        return { ok: true };
      });
    },
    issueResetLink(studentId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/roster/student/${encodeURIComponent(studentId)}/reset-link`,
          { method: 'POST', requestId }
        );
        swrCache.invalidate('roster:');
        return res;
      });
    },
    createAttendanceSession(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/attendance`,
          { method: 'POST', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateAttendanceStatus(sessionId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/attendance/${encodeURIComponent(sessionId)}/status`,
          { method: 'PATCH', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    bulkSetAttendance(courseId, changes, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/attendance/cells`,
          { method: 'PATCH', body: { changes }, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    createAttendanceBatch(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/courses/${encodeURIComponent(courseId)}/attendance/batch`,
          { method: 'POST', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
  };
}
