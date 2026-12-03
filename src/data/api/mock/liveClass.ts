import { LiveClassSession, LiveStudentAttempt } from '../../../types/lms';
import { ApiError, LiveClassApi, paginateArray } from '../types';
import { MockStore } from './state';

export function createMockLiveClassApi(store: MockStore): LiveClassApi {
  return {
    list(params) {
      return store.runQuery(() => {
        const sessions = store.workspace.liveSessions.filter(
          (s) => !params?.courseId || s.courseId === params.courseId
        );
        return paginateArray(sessions, params);
      });
    },
    get(sessionId) {
      return store.runQuery(() => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        const attendance =
          store.workspace.attendance.find(
            (a) => a.courseId === sess.courseId && a.date === sess.scheduledDate
          ) ?? null;
        return { session: sess, attendance };
      });
    },
    create(courseId, input, requestId) {
      return store.runMutation('liveClass.create', requestId, () => {
        const session: LiveClassSession = {
          id: `live-${Date.now().toString(36)}`,
          courseId,
          title: input.title,
          scheduledDate: input.scheduledDate,
          startTime: input.startTime,
          rpsWeek: input.rpsWeek ?? null,
          durationMinutes: input.durationMinutes ?? 60,
          joinWindowLabel: 'Open 15 min before start',
          joinWindowOpen: false,
          status: 'draft',
          resultsReleasedAt: null,
          sectionId: input.sectionId ?? null,
          elements: [],
          versions: [],
          attempts: {},
        };
        store.workspace.liveSessions = [session, ...store.workspace.liveSessions];
        return { session };
      });
    },
    updateMeta(sessionId, patch, requestId) {
      return store.runMutation('liveClass.updateMeta', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        if (patch.title !== undefined) sess.title = patch.title;
        if (patch.scheduledDate !== undefined) sess.scheduledDate = patch.scheduledDate;
        if (patch.startTime !== undefined) sess.startTime = patch.startTime;
        if (patch.rpsWeek !== undefined) sess.rpsWeek = patch.rpsWeek;
        if (patch.durationMinutes !== undefined) sess.durationMinutes = patch.durationMinutes;
        return {
          sessionId,
          title: sess.title,
          scheduledDate: sess.scheduledDate,
          startTime: sess.startTime,
          rpsWeek: sess.rpsWeek ?? null,
          durationMinutes: sess.durationMinutes ?? 60,
        };
      });
    },
    delete(sessionId, requestId) {
      return store.runMutation('liveClass.delete', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        store.workspace.liveSessions = store.workspace.liveSessions.filter((s) => s.id !== sessionId);
        return { deleted: true, sessionId };
      });
    },
    publish(sessionId, status, requestId) {
      return store.runMutation('liveClass.publish', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        sess.status = status;
        sess.joinWindowOpen = status === 'live';
        return {
          sessionId,
          status: sess.status,
          joinWindowOpen: sess.joinWindowOpen,
          resultsReleasedAt: sess.resultsReleasedAt ?? null,
        };
      });
    },
    releaseResults(sessionId, requestId) {
      return store.runMutation('liveClass.releaseResults', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        if (sess.status !== 'completed') {
          throw new ApiError({ code: 'CONFLICT', status: 409, message: 'End the live class before releasing results.' });
        }
        const alreadyReleased = Boolean(sess.resultsReleasedAt);
        const ts = sess.resultsReleasedAt ?? new Date().toISOString();
        sess.resultsReleasedAt = ts;
        return { sessionId, resultsReleasedAt: ts, alreadyReleased };
      });
    },
    setAttendance(sessionId, payload, requestId) {
      return store.runMutation('liveClass.setAttendance', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        let att = store.workspace.attendance.find(
          (a) => a.courseId === sess.courseId && a.date === sess.scheduledDate
        );
        if (!att) {
          att = {
            id: `att-${Date.now()}`,
            courseId: sess.courseId,
            title: sess.title,
            date: sess.scheduledDate,
            records: {},
          };
          store.workspace.attendance = [...store.workspace.attendance, att];
        }
        const ids = payload.studentIds ?? (payload.studentId ? [payload.studentId] : []);
        for (const id of ids) {
          att.records[id] = payload.status;
        }
        return { sessionId, attendance: att };
      });
    },
    checkIn(sessionId, requestId) {
      return store.runMutation('liveClass.checkIn', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        const studentId = store.currentUser?.id ?? 'stu-maya';
        const attempt: LiveStudentAttempt = sess.attempts[studentId] ?? {
          studentId,
          checkedInAt: new Date().toISOString(),
          lastSavedAt: new Date().toISOString(),
          answers: {},
          revision: 0,
        };
        sess.attempts[studentId] = attempt;
        return { sessionId, attempt };
      });
    },
    saveAnswer(sessionId, payload, requestId) {
      const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
      const studentId = store.currentUser?.id ?? 'stu-maya';
      const existing = sess?.attempts[studentId];
      return store.runMutation(
        'liveClass.saveAnswer',
        requestId,
        () => {
          if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
          const current = sess.attempts[studentId] ?? {
            studentId,
            checkedInAt: new Date().toISOString(),
            lastSavedAt: new Date().toISOString(),
            answers: {},
            revision: 0,
          };
          const currentRev = current.revision ?? 0;
          if (payload.baseRevision !== currentRev) {
            throw new ApiError({
              code: 'CONFLICT',
              status: 409,
              message: 'Answer revision conflict.',
              payload: {
                currentAnswers: current.answers,
                submittedAnswers: payload.answers,
                currentRevision: currentRev,
              },
            });
          }
          const updated: LiveStudentAttempt = {
            ...current,
            answers: payload.answers,
            lastSavedAt: new Date().toISOString(),
            revision: currentRev + 1,
          };
          sess.attempts[studentId] = updated;
          return { sessionId, attempt: updated };
        },
        {
          conflictPayload: {
            currentAnswers: existing?.answers ?? {},
            submittedAnswers: payload.answers,
            currentRevision: (existing?.revision ?? 0) + 1,
          },
        }
      );
    },
    submit(sessionId, requestId) {
      return store.runMutation('liveClass.submit', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        const studentId = store.currentUser?.id ?? 'stu-maya';
        const attempt = sess.attempts[studentId] ?? {
          studentId,
          checkedInAt: new Date().toISOString(),
          lastSavedAt: new Date().toISOString(),
          answers: {},
          revision: 0,
        };
        attempt.submittedAt = new Date().toISOString();
        sess.attempts[studentId] = attempt;
        return { sessionId, attempt };
      });
    },
    gradeAttempt(sessionId, payload, requestId) {
      return store.runMutation('liveClass.gradeAttempt', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        if (sess.resultsReleasedAt) {
          throw new ApiError({
            code: 'CONFLICT',
            status: 409,
            message: 'Results for this live session have already been released and grading is locked.',
          });
        }
        const attempt = sess.attempts[payload.studentId];
        if (!attempt) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Attempt not found.' });
        if (payload.baseRevision !== undefined && (attempt.revision ?? 0) !== payload.baseRevision) {
          throw new ApiError({
            code: 'CONFLICT',
            status: 409,
            message: 'This attempt was updated elsewhere. Refresh and try again.',
          });
        }
        attempt.score = Math.round(payload.score);
        attempt.feedback = payload.feedback;
        if ('answerOverrides' in payload) {
          const next = payload.answerOverrides;
          attempt.answerOverrides = next && Object.keys(next).length > 0 ? { ...next } : undefined;
        }
        attempt.gradedAt = new Date().toISOString();
        attempt.revision = (attempt.revision ?? 0) + 1;
        return { sessionId, attempt: { ...attempt } };
      });
    },
    viewAs(_sessionId, _studentId, requestId) {
      return store.runMutation('liveClass.viewAs', requestId, () => ({ ok: true }));
    },
  };
}
