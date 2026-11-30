import { CourseExam, PersonalCalendarEvent } from '../../../types/lms';
import { getHomeIsoDate } from '../../../shared/homeCountdown';
import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import { ScheduleApi, ScheduleItem, paginateArray } from '../types';
import { fetchWorkspaceCached } from './courses';

export function createRealScheduleApi(): ScheduleApi {
  return {
    getTodayIso() {
      // Real calendar date in the course time zone (Asia/Jakarta), not the seed-data constant.
      return getHomeIsoDate(new Date());
    },
    listSchedule(params) {
      return safeApiCall(async () => {
        const ws = await fetchWorkspaceCached();
        const items: ScheduleItem[] = [];
        for (const ls of ws.liveSessions ?? []) {
          if (params?.courseId && ls.courseId !== params.courseId) continue;
          items.push({
            id: ls.id,
            courseId: ls.courseId,
            kind: 'live_session',
            title: ls.title,
            date: ls.scheduledDate,
            time: ls.startTime,
          });
        }
        for (const ex of ws.exams ?? []) {
          if (params?.courseId && ex.courseId !== params.courseId) continue;
          items.push({
            id: ex.id,
            courseId: ex.courseId,
            kind: 'exam',
            title: ex.title,
            date: ex.date,
            time: ex.time,
            room: ex.room,
          });
        }
        return paginateArray(items, params);
      });
    },
    listExams(params) {
      return safeApiCall(async () => {
        const ws = await fetchWorkspaceCached();
        const exams = (ws.exams ?? []).filter(
          (ex) => !params?.courseId || ex.courseId === params.courseId
        );
        return paginateArray(exams, params);
      });
    },
    listPersonalEvents() {
      return safeApiCall(() =>
        rawApiRequest<{ events: PersonalCalendarEvent[] }>('/api/calendar/events')
      );
    },
    createPersonalEvent(input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ event: PersonalCalendarEvent }>(
          '/api/calendar/events',
          { method: 'POST', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updatePersonalEvent(eventId, patch, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ event: PersonalCalendarEvent }>(
          `/api/calendar/events/${encodeURIComponent(eventId)}`,
          { method: 'PATCH', body: patch, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    deletePersonalEvent(eventId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ deleted: boolean; eventId: string }>(
          `/api/calendar/events/${encodeURIComponent(eventId)}`,
          { method: 'DELETE', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    createExam(courseId, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ exam: CourseExam }>(
          `/api/courses/${encodeURIComponent(courseId)}/exams`,
          { method: 'POST', body: input, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    updateExam(examId, patch, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ exam: CourseExam }>(
          `/api/exams/${encodeURIComponent(examId)}`,
          { method: 'PATCH', body: patch, requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
    deleteExam(examId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ deleted: boolean; examId: string }>(
          `/api/exams/${encodeURIComponent(examId)}`,
          { method: 'DELETE', requestId }
        );
        swrCache.invalidate('workspace');
        return res;
      });
    },
  };
}
