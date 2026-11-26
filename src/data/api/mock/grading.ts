import { GradeReleaseRecord } from '../../../types/lms';
import { ApiError, GradingApi, paginateArray } from '../types';
import { MockStore } from './state';
import {
  checkSubmissionPublishReadiness,
  computeRubricHash,
  computeSubmissionContentHash,
  mergeDraftPreservingLecturerDecisions,
} from '../../../shared/gradingRules';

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
        const nowIso = new Date().toISOString();
        sub.status = 'graded';
        sub.score = payload.score;
        if (payload.rubricScores !== undefined) sub.rubricScores = payload.rubricScores;
        sub.feedback = payload.feedback;
        sub.gradedAt = nowIso;
        let releaseRecord: GradeReleaseRecord | undefined;
        if (payload.releaseNow) {
          sub.released = true;
          sub.releasedAt = nowIso;
          const asg = store.workspace.assignments.find((a) => a.id === sub.assignmentId);
          releaseRecord = {
            id: `rel-${Date.now().toString(36)}`,
            courseId: sub.courseId,
            assignmentTitle: asg?.title ?? 'Assignment',
            count: 1,
            releasedBy: store.currentUser?.name ?? 'Lecturer',
            releasedAt: nowIso,
            action: 'publish',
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
        const nowIso = new Date().toISOString();
        const alreadyReleased = Boolean(sub.released);
        sub.released = true;
        sub.releasedAt = sub.releasedAt ?? nowIso;
        let releaseRecord: GradeReleaseRecord | undefined;
        if (!alreadyReleased) {
          const asg = store.workspace.assignments.find((a) => a.id === sub.assignmentId);
          releaseRecord = {
            id: `rel-${Date.now().toString(36)}`,
            courseId: sub.courseId,
            assignmentTitle: asg?.title ?? 'Assignment',
            count: 1,
            releasedBy: store.currentUser?.name ?? 'Lecturer',
            releasedAt: nowIso,
            action: 'publish',
          };
          store.workspace.releaseHistory = [releaseRecord, ...store.workspace.releaseHistory];
        }
        return { submission: sub, releaseRecord, alreadyReleased };
      });
    },
    republishSubmission(submissionId, requestId) {
      return store.runMutation('grading.republishSubmission', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        const nowIso = new Date().toISOString();
        sub.released = true;
        sub.releasedAt = nowIso;
        const asg = store.workspace.assignments.find((a) => a.id === sub.assignmentId);
        const releaseRecord: GradeReleaseRecord = {
          id: `rel-${Date.now().toString(36)}`,
          courseId: sub.courseId,
          assignmentTitle: asg?.title ?? 'Assignment',
          count: 1,
          releasedBy: store.currentUser?.name ?? 'Lecturer',
          releasedAt: nowIso,
          action: 'republish',
        };
        store.workspace.releaseHistory = [releaseRecord, ...store.workspace.releaseHistory];
        return { submission: sub, releaseRecord, alreadyReleased: false };
      });
    },
    unreleaseSubmission(submissionId, reason, requestId) {
      return store.runMutation('grading.unreleaseSubmission', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        const alreadyUnreleased = !sub.released;
        sub.released = false;
        sub.releasedAt = undefined;
        const nowIso = new Date().toISOString();
        let releaseRecord: GradeReleaseRecord | undefined;
        if (!alreadyUnreleased) {
          const asg = store.workspace.assignments.find((a) => a.id === sub.assignmentId);
          releaseRecord = {
            id: `rel-${Date.now().toString(36)}`,
            courseId: sub.courseId,
            assignmentTitle: asg?.title ?? 'Assignment',
            count: 1,
            releasedBy: store.currentUser?.name ?? 'Lecturer',
            releasedAt: nowIso,
            action: 'unrelease',
            details: reason,
          };
          store.workspace.releaseHistory = [releaseRecord, ...store.workspace.releaseHistory];
        }
        return { submission: sub, releaseRecord, alreadyUnreleased };
      });
    },
    releaseBatch(payload, requestId) {
      return store.runMutation('grading.releaseBatch', requestId, () => {
        const targets = store.workspace.submissions
          .filter((s) => {
            if (s.status !== 'graded' || s.released) return false;
            if (payload.courseId && s.courseId !== payload.courseId) return false;
            if (payload.assignmentId && s.assignmentId !== payload.assignmentId) return false;
            if (payload.submissionIds && !payload.submissionIds.includes(s.id)) return false;
            return true;
          })
          .slice(0, 300);
        const releasedAt = new Date().toISOString();
        const releasedIds: string[] = [];
        const results: Array<{
          submissionId: string;
          studentId: string;
          status: 'released' | 'skipped' | 'failed';
          reason?: string;
        }> = [];
        let skippedCount = 0;

        for (const s of targets) {
          const asg = store.workspace.assignments.find((a) => a.id === s.assignmentId);
          if (!asg) continue;
          const readiness = checkSubmissionPublishReadiness({
            submission: s,
            assignment: asg,
            approvePendingFindings: payload.approvePendingFindings,
          });
          if (!readiness.ready) {
            if (!payload.continueOnError) {
              throw new ApiError({
                code: 'CONFLICT',
                status: 409,
                message: readiness.reasons[0] || 'Not ready to publish.',
              });
            }
            skippedCount++;
            results.push({
              submissionId: s.id,
              studentId: s.studentId,
              status: 'skipped',
              reason: readiness.reasons[0],
            });
            continue;
          }
          if (payload.approvePendingFindings && s.aiDraft?.findings) {
            s.aiDraft = {
              ...s.aiDraft,
              findings: s.aiDraft.findings.map((f) =>
                f.status === 'pending' ? { ...f, status: 'approved' } : f
              ),
              approved: true,
            };
          }
          s.released = true;
          s.releasedAt = releasedAt;
          releasedIds.push(s.id);
          results.push({ submissionId: s.id, studentId: s.studentId, status: 'released' });
        }

        let releaseRecord: GradeReleaseRecord | undefined;
        if (releasedIds.length > 0) {
          const courseId = payload.courseId ?? targets[0].courseId;
          const asg = payload.assignmentId
            ? store.workspace.assignments.find((a) => a.id === payload.assignmentId)
            : undefined;
          releaseRecord = {
            id: `rel-${Date.now().toString(36)}`,
            courseId,
            assignmentTitle: asg?.title ?? 'Batch Release',
            count: releasedIds.length,
            releasedBy: store.currentUser?.name ?? 'Lecturer',
            releasedAt,
            action: 'publish',
          };
          store.workspace.releaseHistory = [releaseRecord, ...store.workspace.releaseHistory];
        }
        return {
          count: releasedIds.length,
          releasedIds,
          releasedAt,
          skippedCount,
          failedCount: 0,
          capped: false,
          results,
          releaseRecord,
        };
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
    getGradeHistory(submissionId) {
      return store.runQuery(() => ({
        history: store.auditLogs.filter((l) => l.target.includes(submissionId)),
      }));
    },
    getAttachmentDownload(submissionId) {
      return store.runQuery(() => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub || !sub.attachmentName) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'No attachment found.' });
        }
        return {
          inlineContent: sub.attachmentText || sub.textResponse || `Attachment: ${sub.attachmentName}`,
          fileName: sub.attachmentName,
        };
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
            severity: payload.severity ?? 'minor',
            author: store.currentUser?.name ?? 'Lecturer',
            createdAt: new Date().toISOString(),
          },
        ];
        return { submission: sub };
      });
    },
    updateAnnotation(submissionId, annotationId, payload, requestId) {
      return store.runMutation('grading.updateAnnotation', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        sub.annotations = sub.annotations.map((a) =>
          a.id === annotationId
            ? {
                ...a,
                ...(payload.quote !== undefined ? { quote: payload.quote } : {}),
                ...(payload.comment !== undefined ? { comment: payload.comment } : {}),
                ...(payload.severity !== undefined ? { severity: payload.severity } : {}),
                updatedAt: new Date().toISOString(),
              }
            : a
        );
        return { submission: sub };
      });
    },
    deleteAnnotation(submissionId, annotationId, requestId) {
      return store.runMutation('grading.deleteAnnotation', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        sub.annotations = sub.annotations.filter((a) => a.id !== annotationId);
        return { submission: sub };
      });
    },
    setAiDraft(submissionId, draft, requestId) {
      return store.runMutation('grading.setAiDraft', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        const asg = store.workspace.assignments.find((a) => a.id === sub.assignmentId);
        const stamped = {
          ...draft,
          generatedAt: new Date().toISOString(),
          generatedForRevision: sub.revisions.length,
          contentHash: computeSubmissionContentHash(sub),
          rubricHash: computeRubricHash(asg?.rubric ?? []),
        };
        sub.aiDraft = mergeDraftPreservingLecturerDecisions(sub.aiDraft, stamped, {
          textResponse: sub.textResponse,
          attachmentText: sub.attachmentText,
        });
        return { submission: sub };
      });
    },
    reviewAiDraft(submissionId, payload, requestId) {
      return store.runMutation('grading.reviewAiDraft', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub || !sub.aiDraft) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'AI draft not found.' });
        }
        const findings = [...(sub.aiDraft.findings ?? [])];
        if (payload.action === 'approve_all') {
          sub.aiDraft = {
            ...sub.aiDraft,
            findings: findings.map((f) =>
              f.status === 'pending' ? { ...f, status: 'approved' } : f
            ),
            approved: true,
          };
        } else {
          const updated = findings.map((f) => {
            if (f.id !== payload.findingId) return f;
            if (payload.action === 'approve') return { ...f, status: 'approved' as const };
            if (payload.action === 'reject') return { ...f, status: 'rejected' as const };
            return {
              ...f,
              status: 'edited' as const,
              editedComment: payload.editedComment ?? f.comment,
            };
          });
          sub.aiDraft = {
            ...sub.aiDraft,
            findings: updated,
            approved: updated.every((f) => f.status !== 'pending'),
          };
        }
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
        const asg = store.workspace.assignments.find((a) => a.id === sub.assignmentId);
        const existingErrors = asg?.commonErrors ?? [];
        if (asg && !existingErrors.some((e) => e.toLowerCase() === errorNote.toLowerCase())) {
          asg.commonErrors = [...existingErrors, errorNote];
        }
        return { submission: sub, commonErrors: asg?.commonErrors ?? [] };
      });
    },
    markFeedbackRead(submissionId, actedOn, requestId) {
      return store.runMutation('grading.markFeedbackRead', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        sub.feedbackReadAt = sub.feedbackReadAt ?? new Date().toISOString();
        if (actedOn !== undefined) sub.feedbackActedOn = actedOn;
        return { submission: sub };
      });
    },
  };
}
