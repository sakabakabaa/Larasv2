import { TODAY_ISO } from '../../seedData';
import { safeApiCall } from '../http';
import { ScheduleApi, ScheduleItem, paginateArray } from '../types';
import { fetchWorkspaceCached } from './courses';

export function createRealScheduleApi(): ScheduleApi {
  return {
    getTodayIso() {
      return TODAY_ISO;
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
  };
}
