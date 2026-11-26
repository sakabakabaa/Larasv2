import { GradeReleaseRecord } from '../../../types/lms';
import { ApiError, GradingApi, paginateArray } from '../types';
import { MockStore } from './state';

export function createMockGradingApi(store: MockStore): GradingApi {
  return {
    listQueue(params) {
      return store.runQuery(() => {
        if (store.isEmptyMode()) {
          return paginateArray([], params);
        }
        const queue = store.workspace.submissions.filter((s) => {
          if (s.status !== 'submitted' && !(s.status === 'graded' && !s.released)) return false;
          if (params?.courseId && s.courseId !== params.courseId) return false;
          if (params?.assignmentId && s.assignmentId !== params.assignmentId) return false;
          return true;
        });
        return paginateArray(queue, params);
      });
    },
    gradeSubmission(submissionId, payload, requestId) {
      return store.runMutation('grading.gradeSubmission', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        sub.status = 'graded';
        sub.score = payload.score;
        sub.rubricScores = payload.rubricScores;
        sub.feedback = payload.feedback;
        sub.gradedAt = 'Just now';
        let releaseRecord: GradeReleaseRecord | undefined;
        if (payload.releaseNow) {
          sub.released = true;
          sub.releasedAt = 'Just now';
          const asg = store.workspace.assignments.find((a) => a.id === sub.assignmentId);
          releaseRecord = {
            id: `rel-${Date.now().toString(36)}`,
            courseId: sub.courseId,
            assignmentTitle: asg?.title ?? 'Assignment',
            count: 1,
            releasedBy: store.currentUser?.name ?? 'Lecturer',
            releasedAt: 'Just now',
          };
          store.workspace.releaseHistory = [releaseRecord, ...store.workspace.releaseHistory];
        }
        return { submission: sub, releaseRecord };
      });
    },
    releaseSubmission(submissionId, requestId) {
      return store.runMutation('grading.releaseSubmission', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        const alreadyReleased = Boolean(sub.released);
        sub.released = true;
        sub.releasedAt = sub.releasedAt ?? 'Just now';
        let releaseRecord: GradeReleaseRecord | undefined;
        if (!alreadyReleased) {
          const asg = store.workspace.assignments.find((a) => a.id === sub.assignmentId);
          releaseRecord = {
            id: `rel-${Date.now().toString(36)}`,
            courseId: sub.courseId,
            assignmentTitle: asg?.title ?? 'Assignment',
            count: 1,
            releasedBy: store.currentUser?.name ?? 'Lecturer',
            releasedAt: 'Just now',
          };
          store.workspace.releaseHistory = [releaseRecord, ...store.workspace.releaseHistory];
        }
        return { submission: sub, releaseRecord, alreadyReleased };
      });
    },
    releaseBatch(payload, requestId) {
      return store.runMutation('grading.releaseBatch', requestId, () => {
        const targets = store.workspace.submissions.filter((s) => {
          if (s.status !== 'graded' || s.released) return false;
          if (payload.courseId && s.courseId !== payload.courseId) return false;
          if (payload.assignmentId && s.assignmentId !== payload.assignmentId) return false;
          return true;
        });
        const releasedAt = 'Just now';
        const releasedIds = targets.map((s) => s.id);
        for (const s of targets) {
          s.released = true;
          s.releasedAt = releasedAt;
        }
        let releaseRecord: GradeReleaseRecord | undefined;
        if (targets.length > 0) {
          const courseId = payload.courseId ?? targets[0].courseId;
          const asg = payload.assignmentId
            ? store.workspace.assignments.find((a) => a.id === payload.assignmentId)
            : undefined;
          releaseRecord = {
            id: `rel-${Date.now().toString(36)}`,
            courseId,
            assignmentTitle: asg?.title ?? 'Batch Release',
            count: targets.length,
            releasedBy: store.currentUser?.name ?? 'Lecturer',
            releasedAt,
          };
          store.workspace.releaseHistory = [releaseRecord, ...store.workspace.releaseHistory];
        }
        return { count: targets.length, releasedIds, releasedAt, releaseRecord };
      });
    },
    overrideGrade(submissionId, payload, requestId) {
      return store.runMutation('grading.overrideGrade', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        sub.overrideScore = payload.overrideScore;
        sub.overrideReason = payload.reason;
        return { submission: sub };
      });
    },
    addAnnotation(submissionId, payload, requestId) {
      return store.runMutation('grading.addAnnotation', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        sub.annotations = [
          ...sub.annotations,
          {
            id: `ann-${Date.now().toString(36)}`,
            quote: payload.quote,
            comment: payload.comment,
            author: store.currentUser?.name ?? 'Lecturer',
            createdAt: 'Just now',
          },
        ];
        return { submission: sub };
      });
    },
    setAiDraft(submissionId, draft, requestId) {
      return store.runMutation('grading.setAiDraft', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        sub.aiDraft = draft;
        return { submission: sub };
      });
    },
    flagAiMissedError(submissionId, errorNote, requestId) {
      return store.runMutation('grading.flagAiMissedError', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        if (sub.aiDraft) {
          sub.aiDraft = {
            ...sub.aiDraft,
            missedErrors: [...sub.aiDraft.missedErrors, errorNote],
          };
        }
        return { submission: sub };
      });
    },
    markFeedbackRead(submissionId, actedOn, requestId) {
      return store.runMutation('grading.markFeedbackRead', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        sub.feedbackReadAt = sub.feedbackReadAt ?? 'Just now';
        if (actedOn !== undefined) sub.feedbackActedOn = actedOn;
        return { submission: sub };
      });
    },
  };
}
