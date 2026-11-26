import { ScheduleApi, ScheduleItem, paginateArray } from '../types';
import { MockStore } from './state';

export function createMockScheduleApi(store: MockStore): ScheduleApi {
  return {
    getTodayIso() {
      return store.todayIso;
    },
    listSchedule(params) {
      return store.runQuery(() => {
        const items: ScheduleItem[] = [];
        for (const ls of store.workspace.liveSessions) {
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
        for (const ex of store.workspace.exams) {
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
      return store.runQuery(() => {
        const exams = store.workspace.exams.filter(
          (ex) => !params?.courseId || ex.courseId === params.courseId
        );
        return paginateArray(exams, params);
      });
    },
  };
}
