import { LiveClassSession, LiveStudentAttempt } from '../../../types/lms';
import {
  LIVE_BATCH_AI_MAX_ITEMS,
  collectEligibleLiveWorkUnits,
  evaluateLiveAnswerAiEligibility,
  isWrittenLiveElement,
} from '../../../shared/liveAiGrading';
import { estimateCostUsd, estimateTokensFromText } from '../../../shared/batchPreGrading';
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
    addAnnotation(sessionId, studentId, payload, requestId) {
      return store.runMutation('liveClass.addAnnotation', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        if (sess.resultsReleasedAt) {
          throw new ApiError({ code: 'CONFLICT', status: 409, message: 'Session results already released.' });
        }
        const attempt = sess.attempts[studentId];
        if (!attempt) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Attempt not found.' });
        const list = [...(attempt.annotations?.[payload.elementId] ?? [])];
        list.push({
          id: `lann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          quote: payload.quote,
          comment: payload.comment,
          severity: payload.severity,
          author: store.currentUser?.name ?? 'Lecturer',
          createdAt: new Date().toISOString(),
        });
        attempt.annotations = { ...(attempt.annotations ?? {}), [payload.elementId]: list };
        attempt.revision = (attempt.revision ?? 0) + 1;
        return { sessionId, attempt: { ...attempt } };
      });
    },
    updateAnnotation(sessionId, studentId, annotationId, payload, requestId) {
      return store.runMutation('liveClass.updateAnnotation', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        if (sess.resultsReleasedAt) {
          throw new ApiError({ code: 'CONFLICT', status: 409, message: 'Session results already released.' });
        }
        const attempt = sess.attempts[studentId];
        if (!attempt) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Attempt not found.' });
        const list = [...(attempt.annotations?.[payload.elementId] ?? [])];
        const idx = list.findIndex((a) => a.id === annotationId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Annotation not found.' });
        list[idx] = {
          ...list[idx],
          ...(payload.quote !== undefined ? { quote: payload.quote } : {}),
          ...(payload.comment !== undefined ? { comment: payload.comment } : {}),
          ...(payload.severity !== undefined ? { severity: payload.severity } : {}),
          updatedAt: new Date().toISOString(),
        };
        attempt.annotations = { ...(attempt.annotations ?? {}), [payload.elementId]: list };
        attempt.revision = (attempt.revision ?? 0) + 1;
        return { sessionId, attempt: { ...attempt } };
      });
    },
    deleteAnnotation(sessionId, studentId, annotationId, payload, requestId) {
      return store.runMutation('liveClass.deleteAnnotation', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        if (sess.resultsReleasedAt) {
          throw new ApiError({ code: 'CONFLICT', status: 409, message: 'Session results already released.' });
        }
        const attempt = sess.attempts[studentId];
        if (!attempt) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Attempt not found.' });
        const list = (attempt.annotations?.[payload.elementId] ?? []).filter((a) => a.id !== annotationId);
        const nextMap = { ...(attempt.annotations ?? {}) };
        if (list.length > 0) nextMap[payload.elementId] = list;
        else delete nextMap[payload.elementId];
        attempt.annotations = Object.keys(nextMap).length > 0 ? nextMap : undefined;
        attempt.revision = (attempt.revision ?? 0) + 1;
        return { sessionId, attempt: { ...attempt } };
      });
    },
    generateAiDraft(sessionId, studentId, payload, requestId) {
      return store.runMutation('liveClass.generateAiDraft', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        const attempt = sess.attempts[studentId];
        if (!attempt) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Attempt not found.' });
        const writtenEls = sess.elements.filter(isWrittenLiveElement);
        const requestedIds = payload.elementId
          ? [payload.elementId]
          : payload.elementIds ?? writtenEls.map((e) => e.id);
        const isExplicitTarget = Boolean(payload.elementId || (payload.elementIds && payload.elementIds.length > 0));
        const nextDrafts = { ...(attempt.aiDraft ?? {}) };
        const generatedElementIds: string[] = [];
        for (const elId of requestedIds) {
          const el = writtenEls.find((e) => e.id === elId);
          if (!el) continue;
          const check = evaluateLiveAnswerAiEligibility(el, attempt, sess.elements, {
            allowExistingDraft: isExplicitTarget,
          });
          if (!check.eligible) continue;
          const text = check.studentText;
          const quote = text.slice(0, Math.min(40, text.length));
          nextDrafts[elId] = {
            generatedAt: new Date().toISOString(),
            generatedForRevision: attempt.revision ?? 0,
            suggestedScore: 80,
            summaryFeedback: 'Jawaban sudah cukup jelas dan relevan dengan instruksi.',
            strengths: ['Struktur kalimat mudah dipahami.'],
            improvements: ['Perkuat detail pendukung pada bagian akhir.'],
            annotations: [{ quote, comment: 'Bagian pembuka sudah tepat.' }],
            findings: [
              {
                id: `lf-${Date.now().toString(36)}-${elId}`,
                quote,
                comment: 'Bagian pembuka sudah tepat.',
                severity: 'positive',
                status: 'pending',
              },
            ],
            approved: false,
            missedErrors: [],
            source: 'single_ai',
            confidenceScore: 0.86,
            confidenceLevel: 'high',
            flags: [],
            reviewStatus: 'pending',
          };
          generatedElementIds.push(elId);
        }
        attempt.aiDraft = nextDrafts;
        attempt.revision = (attempt.revision ?? 0) + 1;
        return { sessionId, attempt: { ...attempt }, generatedElementIds };
      });
    },
    reviewAiFinding(sessionId, studentId, payload, requestId) {
      return store.runMutation('liveClass.reviewAiFinding', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        const attempt = sess.attempts[studentId];
        if (!attempt?.aiDraft) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'No AI draft.' });
        const elIds = payload.elementId ? [payload.elementId] : Object.keys(attempt.aiDraft);
        const nextAnns = { ...(attempt.annotations ?? {}) };
        for (const elId of elIds) {
          const draft = attempt.aiDraft[elId];
          if (!draft?.findings) continue;
          const list = [...(nextAnns[elId] ?? [])];
          draft.findings = draft.findings.map((f) => {
            if (payload.action === 'approve_all') {
              if (f.status !== 'pending') return f;
              if (!list.some((a) => a.sourceFindingId === f.id)) {
                list.push({
                  id: `lann-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
                  quote: f.quote,
                  comment: f.editedComment ?? f.comment,
                  severity: f.severity,
                  author: store.currentUser?.name ?? 'Lecturer',
                  createdAt: new Date().toISOString(),
                  sourceFindingId: f.id,
                });
              }
              return { ...f, status: 'approved' as const };
            }
            if (f.id !== payload.findingId) return f;
            if (payload.action === 'reject') {
              const filteredIdx = list.findIndex((a) => a.sourceFindingId === f.id);
              if (filteredIdx >= 0) list.splice(filteredIdx, 1);
              return { ...f, status: 'rejected' as const };
            }
            const nextComment = payload.action === 'edit' ? (payload.editedComment ?? f.comment) : f.comment;
            const existingIdx = list.findIndex((a) => a.sourceFindingId === f.id);
            const promoted = {
              id: existingIdx >= 0 ? list[existingIdx].id : `lann-${Date.now().toString(36)}`,
              quote: f.quote,
              comment: nextComment,
              severity: f.severity,
              author: store.currentUser?.name ?? 'Lecturer',
              createdAt: new Date().toISOString(),
              sourceFindingId: f.id,
            };
            if (existingIdx >= 0) list[existingIdx] = promoted;
            else list.push(promoted);
            return {
              ...f,
              status: payload.action === 'edit' ? ('edited' as const) : ('approved' as const),
              ...(payload.action === 'edit' ? { editedComment: nextComment } : {}),
            };
          });
          if (list.length > 0) nextAnns[elId] = list;
          else delete nextAnns[elId];
          draft.approved = draft.findings.every((f) => f.status !== 'pending');
          draft.reviewStatus = draft.approved ? 'accepted' : 'pending';
        }
        attempt.annotations = Object.keys(nextAnns).length > 0 ? nextAnns : undefined;
        attempt.revision = (attempt.revision ?? 0) + 1;
        return { sessionId, attempt: { ...attempt } };
      });
    },
    previewBatchAi(sessionId) {
      return store.runQuery(() => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        const { units, skippedCount, skipBreakdown } = collectEligibleLiveWorkUnits({
          elements: sess.elements,
          attempts: sess.attempts,
          scopedStudentIds: null,
        });
        let estimatedInputTokens = 0;
        let estimatedOutputTokens = 0;
        for (const u of units) {
          estimatedInputTokens += 280 + estimateTokensFromText(u.studentText);
          estimatedOutputTokens += 340;
        }
        const model = 'gemini-4-hydrogen';
        const estimatedCostUsd = estimateCostUsd(estimatedInputTokens, estimatedOutputTokens, model);
        return {
          courseId: sess.courseId,
          assignmentId: sess.id,
          liveSessionId: sess.id,
          assignmentTitle: sess.title,
          courseCode: '',
          courseLanguage: 'id' as const,
          model,
          eligibleCount: units.length,
          skippedCount,
          skipBreakdown,
          estimatedInputTokens,
          estimatedOutputTokens,
          estimatedCostUsd,
          quota: {
            courseDailyLimit: 200,
            courseUsedToday: 0,
            courseRemaining: 200,
            lecturerDailyLimit: 500,
            lecturerUsedToday: 0,
            lecturerRemaining: 500,
            wouldExceedCourseLimit: false,
            wouldExceedLecturerLimit: false,
            blocked: false,
          },
          activeBatch: null,
          geminiConfigured: true,
          matrixApproved: true,
          maxItemsPerRun: LIVE_BATCH_AI_MAX_ITEMS,
          capExceeded: units.length > LIVE_BATCH_AI_MAX_ITEMS,
        };
      });
    },
    startBatchAi(sessionId, requestId) {
      return store.runMutation('liveClass.startBatchAi', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        const { units, skippedCount, skipBreakdown } = collectEligibleLiveWorkUnits({
          elements: sess.elements,
          attempts: sess.attempts,
          scopedStudentIds: null,
        });
        if (units.length > LIVE_BATCH_AI_MAX_ITEMS) {
          throw new ApiError({
            code: 'BAD_REQUEST',
            status: 400,
            message: `Bulk AI is capped at ${LIVE_BATCH_AI_MAX_ITEMS} written answers per run.`,
          });
        }
        return {
          batch: {
            id: `laib-${Date.now().toString(36)}`,
            courseId: sess.courseId,
            assignmentId: sess.id,
            liveSessionId: sess.id,
            assignmentTitle: sess.title,
            initiatedByName: store.currentUser?.name ?? 'Lecturer',
            initiatorRole: 'dosen',
            model: 'gemini-4-hydrogen',
            status: 'completed' as const,
            courseLanguage: 'id' as const,
            totalItems: units.length,
            eligibleCount: units.length,
            skippedCount,
            succeededCount: units.length,
            failedCount: 0,
            flaggedCount: 0,
            skipBreakdown,
            estimatedInputTokens: 0,
            estimatedOutputTokens: 0,
            actualInputTokens: 0,
            actualOutputTokens: 0,
            estimatedCostUsd: 0,
            actualCostUsd: 0,
            startedAt: new Date().toISOString(),
            completedAt: new Date().toISOString(),
          },
          deduplicated: false,
        };
      });
    },
    listBatches() {
      return store.runQuery(() => ({ batches: [] }));
    },
    getBatch(batchId) {
      return store.runQuery(() => {
        throw new ApiError({ code: 'NOT_FOUND', status: 404, message: `Batch ${batchId} not found.` });
      });
    },
    cancelBatch(batchId, requestId) {
      return store.runMutation('liveClass.cancelBatch', requestId, () => {
        throw new ApiError({ code: 'NOT_FOUND', status: 404, message: `Batch ${batchId} not found.` });
      });
    },
    retryBatch(batchId, _itemIds, requestId) {
      return store.runMutation('liveClass.retryBatch', requestId, () => {
        throw new ApiError({ code: 'NOT_FOUND', status: 404, message: `Batch ${batchId} not found.` });
      });
    },
    acceptHighConfidence(sessionId, requestId) {
      return store.runMutation('liveClass.acceptHighConfidence', requestId, () => ({
        sessionId,
        acceptedCount: 0,
        attempts: [],
      }));
    },
    viewAs(_sessionId, _studentId, requestId) {
      return store.runMutation('liveClass.viewAs', requestId, () => ({ ok: true }));
    },
  };
}
