import { CourseExam, PersonalCalendarEvent } from '../../../types/lms';
import { ApiError, ScheduleApi, ScheduleItem, paginateArray } from '../types';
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
    listPersonalEvents() {
      return store.runQuery(() => {
        store.assertAcademic();
        const ownerId = store.currentUser!.id;
        const list = (store.workspace.personalEvents ?? []).filter(
          (e) => e.ownerUserId === ownerId
        );
        return { events: list };
      });
    },
    createPersonalEvent(input, requestId) {
      return store.runMutation('schedule.createPersonalEvent', requestId, () => {
        store.assertAcademic();
        const now = new Date().toISOString();
        const ev: PersonalCalendarEvent = {
          id: `cal-${Date.now().toString(36)}`,
          ownerUserId: store.currentUser!.id,
          courseId: input.courseId ?? null,
          title: input.title,
          category: input.category,
          eventDate: input.eventDate,
          startTime: input.startTime,
          endTime: input.endTime,
          allDay: Boolean(input.allDay),
          location: input.location ?? '',
          notes: input.notes ?? '',
          completed: Boolean(input.completed),
          createdAt: now,
          updatedAt: now,
        };
        store.workspace.personalEvents = [...(store.workspace.personalEvents ?? []), ev];
        return { event: ev };
      });
    },
    updatePersonalEvent(eventId, patch, requestId) {
      return store.runMutation('schedule.updatePersonalEvent', requestId, () => {
        store.assertAcademic();
        const list = store.workspace.personalEvents ?? [];
        const existing = list.find((e) => e.id === eventId);
        if (!existing) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Calendar event not found.' });
        }
        if (existing.ownerUserId !== store.currentUser!.id) {
          throw new ApiError({ code: 'FORBIDDEN', status: 403, message: 'Forbidden.' });
        }
        Object.assign(existing, patch, { updatedAt: new Date().toISOString() });
        return { event: { ...existing } };
      });
    },
    deletePersonalEvent(eventId, requestId) {
      return store.runMutation('schedule.deletePersonalEvent', requestId, () => {
        store.assertAcademic();
        const list = store.workspace.personalEvents ?? [];
        const existing = list.find((e) => e.id === eventId);
        if (!existing) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Calendar event not found.' });
        }
        if (existing.ownerUserId !== store.currentUser!.id) {
          throw new ApiError({ code: 'FORBIDDEN', status: 403, message: 'Forbidden.' });
        }
        store.workspace.personalEvents = list.filter((e) => e.id !== eventId);
        return { deleted: true, eventId };
      });
    },
    createExam(courseId, input, requestId) {
      return store.runMutation('schedule.createExam', requestId, () => {
        store.assertDosen();
        const exam: CourseExam = {
          id: `exam-${Date.now().toString(36)}`,
          courseId,
          title: input.title,
          date: input.date,
          time: input.time,
          room: input.room,
        };
        store.workspace.exams = [...store.workspace.exams, exam];
        return { exam };
      });
    },
    updateExam(examId, patch, requestId) {
      return store.runMutation('schedule.updateExam', requestId, () => {
        store.assertDosen();
        const exam = store.workspace.exams.find((e) => e.id === examId);
        if (!exam) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Exam not found.' });
        }
        Object.assign(exam, patch);
        return { exam: { ...exam } };
      });
    },
    deleteExam(examId, requestId) {
      return store.runMutation('schedule.deleteExam', requestId, () => {
        store.assertDosen();
        const exam = store.workspace.exams.find((e) => e.id === examId);
        if (!exam) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Exam not found.' });
        }
        store.workspace.exams = store.workspace.exams.filter((e) => e.id !== examId);
        return { deleted: true, examId };
      });
    },
  };
}
