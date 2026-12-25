import {
  applyRevisionRequest,
  buildRevisionRequest,
  canRequestRevision,
  cancelRevisionRequest as cancelRevisionRequestPure,
} from '../../../shared/submissionRevisions';
import { GradeReleaseRecord } from '../../../types/lms';
import {
  buildMinimalPdfBytes,
  classifyPreviewFile,
  resolveSafeInlineMimeType,
} from '../../../shared/filePreview';
import { ApiError, GradingApi, paginateArray } from '../types';
import { getMockBinary } from './binaryStore';
import { MockStore } from './state';
import {
  checkSubmissionPublishReadiness,
  computeRubricHash,
  computeSubmissionContentHash,
  MAX_REASON_LENGTH,
  mergeDraftPreservingLecturerDecisions,
  PublishReadinessResult,
  rubricScoresEqual,
  validateAnnotationInput,
  validateNumericScore,
  validateRubricAndTotal,
  validateStringField,
} from '../../../shared/gradingRules';

function throwReadinessError(readiness: PublishReadinessResult): never {
  if (readiness.isStale || readiness.pendingFindingsCount > 0) {
    throw new ApiError({
      code: 'CONFLICT',
      status: 409,
      message: readiness.reasons[0] || 'Submission is not ready to publish.',
    });
  }
  throw new ApiError({
    code: 'VALIDATION_ERROR',
    status: 400,
    message: readiness.reasons[0] || 'Grading validation failed.',
  });
}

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
    listAssignmentSubmissions(assignmentId) {
      return store.runQuery(() => {
        if (store.isEmptyMode()) return [];
        return store.workspace.submissions.filter((s) => s.assignmentId === assignmentId);
      });
    },
    gradeSubmission(submissionId, payload, requestId) {
      return store.runMutation('grading.gradeSubmission', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        const asg = store.workspace.assignments.find((a) => a.id === sub.assignmentId);
        if (!asg) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment not found.' });

        const effectiveRubricScores =
          payload.rubricScores !== undefined ? payload.rubricScores : sub.rubricScores ?? null;
        const scoreChanged = sub.score !== payload.score;
        const rubricChanged =
          payload.rubricScores !== undefined &&
          !rubricScoresEqual(sub.rubricScores ?? null, payload.rubricScores);
        const isReleasedFeedbackOnlyEdit =
          Boolean(sub.released) && !scoreChanged && !rubricChanged;
        const requiresPublishReadiness = Boolean(payload.releaseNow || sub.released);
        const shouldCheckDraftAndPendingReadiness =
          requiresPublishReadiness && !isReleasedFeedbackOnlyEdit;

        const rubricCheck = validateRubricAndTotal({
          score: payload.score,
          rubric: asg.rubric,
          rubricScores: effectiveRubricScores,
          maxPoints: asg.points,
          requireAllCriteria: requiresPublishReadiness,
        });
        if (!rubricCheck.ok) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: rubricCheck.error || 'Invalid grade score or rubric.',
          });
        }

        if (shouldCheckDraftAndPendingReadiness) {
          const readiness = checkSubmissionPublishReadiness({
            submission: {
              ...sub,
              score: payload.score,
              rubricScores: effectiveRubricScores,
            },
            assignment: asg,
          });
          if (!readiness.ready) {
            throwReadinessError(readiness);
          }
          if (sub.aiDraft) {
            sub.aiDraft = { ...sub.aiDraft, approved: true };
          }
        }

        const nowIso = new Date().toISOString();
        const feedbackChanged = (sub.feedback ?? '') !== payload.feedback;
        sub.status = 'graded';
        sub.score = payload.score;
        if (effectiveRubricScores !== null) sub.rubricScores = effectiveRubricScores;
        sub.feedback = payload.feedback;
        sub.gradedAt = nowIso;
        if (payload.gradedByAi && !payload.releaseNow && !sub.released) {
          sub.gradedByAi = true;
        } else if (scoreChanged || feedbackChanged || rubricChanged) {
          sub.gradedByAi = false;
        }
        let releaseRecord: GradeReleaseRecord | undefined;
        if (payload.releaseNow) {
          sub.released = true;
          sub.releasedAt = nowIso;
          releaseRecord = {
            id: `rel-${Date.now().toString(36)}`,
            courseId: sub.courseId,
            assignmentTitle: asg.title,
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
        const asg = store.workspace.assignments.find((a) => a.id === sub.assignmentId);
        if (!asg) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment not found.' });

        if (sub.status !== 'graded') {
          throw new ApiError({
            code: 'CONFLICT',
            status: 409,
            message: 'Submission must be graded before releasing.',
          });
        }
        if (sub.released) {
          return { submission: sub, alreadyReleased: true };
        }

        const readiness = checkSubmissionPublishReadiness({ submission: sub, assignment: asg });
        if (!readiness.ready) {
          throwReadinessError(readiness);
        }
        if (sub.aiDraft) {
          sub.aiDraft = { ...sub.aiDraft, approved: true };
        }

        const nowIso = new Date().toISOString();
        sub.released = true;
        sub.releasedAt = nowIso;
        const releaseRecord: GradeReleaseRecord = {
          id: `rel-${Date.now().toString(36)}`,
          courseId: sub.courseId,
          assignmentTitle: asg.title,
          count: 1,
          releasedBy: store.currentUser?.name ?? 'Lecturer',
          releasedAt: nowIso,
          action: 'publish',
        };
        store.workspace.releaseHistory = [releaseRecord, ...store.workspace.releaseHistory];
        return { submission: sub, releaseRecord, alreadyReleased: false };
      });
    },
    republishSubmission(submissionId, requestId) {
      return store.runMutation('grading.republishSubmission', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        const asg = store.workspace.assignments.find((a) => a.id === sub.assignmentId);
        if (!asg) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment not found.' });

        if (sub.status !== 'graded') {
          throw new ApiError({
            code: 'CONFLICT',
            status: 409,
            message: 'Submission must be graded before republishing.',
          });
        }
        const readiness = checkSubmissionPublishReadiness({ submission: sub, assignment: asg });
        if (!readiness.ready) {
          throwReadinessError(readiness);
        }
        if (sub.aiDraft) {
          sub.aiDraft = { ...sub.aiDraft, approved: true };
        }

        const nowIso = new Date().toISOString();
        sub.released = true;
        sub.releasedAt = nowIso;
        const releaseRecord: GradeReleaseRecord = {
          id: `rel-${Date.now().toString(36)}`,
          courseId: sub.courseId,
          assignmentTitle: asg.title,
          count: 1,
          releasedBy: store.currentUser?.name ?? 'Lecturer',
          releasedAt: nowIso,
          action: 'republish',
        };
        store.workspace.releaseHistory = [releaseRecord, ...store.workspace.releaseHistory];
        return { submission: sub, releaseRecord, alreadyReleased: false };
      });
    },
    requestRevision(submissionId, payload, requestId) {
      return store.runMutation('grading.requestRevision', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        const check = canRequestRevision(sub);
        if (!check.ok) {
          throw new ApiError({
            code: 'CONFLICT',
            status: 409,
            message:
              check.reason === 'already_open'
                ? 'A revision request is already open for this submission.'
                : check.reason === 'not_released'
                  ? 'Release the grade before requesting a revision, so the student can read the feedback.'
                  : 'Grade the submission before requesting a revision.',
          });
        }
        const request = buildRevisionRequest({
          id: `rr-${Date.now().toString(36)}`,
          now: new Date().toISOString(),
          note: payload.note,
          dueAt: payload.dueAt,
          basedOnRevision: Math.max(1, sub.revisions.length),
          requestedById: store.currentUser?.id,
          requestedByName: store.currentUser?.name,
        });
        Object.assign(sub, applyRevisionRequest(sub, request));
        return { submission: sub };
      });
    },
    cancelRevisionRequest(submissionId, revisionRequestId, requestId) {
      return store.runMutation('grading.cancelRevisionRequest', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        const next = cancelRevisionRequestPure(sub, revisionRequestId);
        if (!next) {
          throw new ApiError({ code: 'CONFLICT', status: 409, message: 'There is no open revision request with that id.' });
        }
        Object.assign(sub, next);
        return { submission: sub };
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
        const releasedCountByCourse = new Map<string, number>();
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
              throwReadinessError(readiness);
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
          releasedCountByCourse.set(s.courseId, (releasedCountByCourse.get(s.courseId) ?? 0) + 1);
          results.push({ submissionId: s.id, studentId: s.studentId, status: 'released' });
        }

        let releaseRecord: GradeReleaseRecord | undefined;
        if (releasedIds.length > 0) {
          const primaryCourseId = payload.courseId ?? targets[0].courseId;
          const asg = payload.assignmentId
            ? store.workspace.assignments.find((a) => a.id === payload.assignmentId)
            : undefined;
          let courseIdx = 0;
          const createdRecords: GradeReleaseRecord[] = [];
          for (const [cid, count] of releasedCountByCourse.entries()) {
            const rec: GradeReleaseRecord = {
              id: `rel-${Date.now().toString(36)}-${courseIdx++}`,
              courseId: cid,
              assignmentTitle: asg?.title ?? 'Batch Release',
              count,
              releasedBy: store.currentUser?.name ?? 'Lecturer',
              releasedAt,
              action: 'publish',
            };
            createdRecords.push(rec);
          }
          store.workspace.releaseHistory = [
            ...createdRecords,
            ...store.workspace.releaseHistory,
          ];
          releaseRecord =
            createdRecords.find((r) => r.courseId === primaryCourseId) ?? createdRecords[0];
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
        const asg = store.workspace.assignments.find((a) => a.id === sub.assignmentId);
        if (!asg) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment not found.' });

        if (sub.status !== 'graded' || sub.score === undefined || sub.score === null) {
          throw new ApiError({
            code: 'CONFLICT',
            status: 409,
            message: 'Grade the submission before applying a score override.',
          });
        }
        const scoreCheck = validateNumericScore(payload.overrideScore, asg.points, 'Override score');
        if (!scoreCheck.ok) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: scoreCheck.error || 'Invalid override score.',
          });
        }
        const reasonCheck = validateStringField(payload.reason, 'reason', {
          required: true,
          minLen: 1,
          maxLen: MAX_REASON_LENGTH,
        });
        if (!reasonCheck.ok) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: reasonCheck.error || 'Override reason is required.',
          });
        }

        sub.overrideScore = payload.overrideScore;
        sub.overrideReason = reasonCheck.value!;
        return { submission: sub };
      });
    },
    getGradeHistory(submissionId) {
      return store.runQuery(() => ({
        history: store.auditLogs.filter((l) => l.target.includes(submissionId)),
      }));
    },
    getAttachmentDownload(submissionId, version) {
      return store.runQuery(() => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        }
        const rev =
          typeof version === 'number' && Number.isInteger(version) && version > 0
            ? sub.revisions.find((r) => r.version === version)
            : undefined;
        if (version !== undefined && !rev) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Revision not found.' });
        }
        const fileName = rev ? rev.attachmentName : sub.attachmentName;
        if (!fileName) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'No attachment found.' });
        }
        const storageKey = rev
          ? `sub:${submissionId}:v${rev.version}`
          : `sub:${submissionId}:latest`;
        const stored = getMockBinary(storageKey);
        if (stored) {
          const blob = new Blob([new Uint8Array(stored.bytes)], { type: stored.mimeType });
          return {
            signedUrl: URL.createObjectURL(blob),
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
            fileName,
          };
        }
        const fallback = rev
          ? rev.attachmentText || rev.textResponse || `Attachment: ${fileName}`
          : sub.attachmentText || sub.textResponse || `Attachment: ${fileName}`;
        return {
          inlineContent: fallback,
          fileName,
        };
      });
    },
    getAttachmentContent(submissionId, options) {
      return store.runQuery(() => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        }
        const version = options?.version;
        const rev =
          typeof version === 'number' && Number.isInteger(version) && version > 0
            ? sub.revisions.find((r) => r.version === version)
            : undefined;
        if (version !== undefined && !rev) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Revision not found.' });
        }
        const fileName = rev ? rev.attachmentName : sub.attachmentName;
        if (!fileName) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'No attachment found.' });
        }
        const storageKey = rev
          ? `sub:${submissionId}:v${rev.version}`
          : `sub:${submissionId}:latest`;
        const stored = getMockBinary(storageKey);
        if (stored) {
          const safeMime = resolveSafeInlineMimeType({
            fileName: stored.fileName,
            declaredMimeType: stored.mimeType,
            headerBytes: stored.bytes.subarray(0, 512),
          });
          if (!safeMime) {
            throw new ApiError({
              code: 'PREVIEW_UNSUPPORTED',
              status: 415,
              message: 'This file format cannot be previewed inline. Please download it instead.',
            });
          }
          return {
            blob: new Blob([new Uint8Array(stored.bytes)], { type: safeMime }),
            contentType: safeMime,
            previewSource: 'binary' as const,
          };
        }

        const fallbackText = rev
          ? rev.attachmentText || rev.textResponse || ''
          : sub.attachmentText || sub.textResponse || '';
        const kind = classifyPreviewFile(fileName);
        if (kind === 'pdf') {
          const pdfBytes = buildMinimalPdfBytes(
            fileName,
            (fallbackText || `Submitted PDF: ${fileName}`).split(/\r?\n/)
          );
          return {
            blob: new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }),
            contentType: 'application/pdf',
            previewSource: 'binary' as const,
          };
        }
        if (fallbackText) {
          return {
            blob: new Blob([fallbackText], { type: 'text/plain; charset=utf-8' }),
            contentType: 'text/plain; charset=utf-8',
            previewSource: 'extracted-text' as const,
          };
        }
        throw new ApiError({
          code: 'PREVIEW_UNSUPPORTED',
          status: 415,
          message: 'This file format cannot be previewed inline. Please download it instead.',
        });
      });
    },
    addAnnotation(submissionId, payload, requestId) {
      return store.runMutation('grading.addAnnotation', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        const validated = validateAnnotationInput({
          quote: payload.quote,
          comment: payload.comment,
          severity: payload.severity,
          requireQuoteAndComment: true,
          textResponse: sub.textResponse,
          attachmentText: sub.attachmentText,
          elementAnswers: sub.elementAnswers,
        });
        if (!validated.ok) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: validated.error,
          });
        }
        sub.annotations = [
          ...sub.annotations,
          {
            id: `ann-${Date.now().toString(36)}`,
            quote: validated.quote!,
            comment: validated.comment!,
            severity: validated.severity ?? 'minor',
            author: payload.fromAi ? 'LARAS AI' : (store.currentUser?.name ?? 'Lecturer'),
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
        const existingAnn = sub.annotations.find((a) => a.id === annotationId);
        if (!existingAnn) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Annotation not found.' });
        }
        const validated = validateAnnotationInput({
          quote: payload.quote,
          comment: payload.comment,
          severity: payload.severity,
          requireQuoteAndComment: false,
          textResponse: sub.textResponse,
          attachmentText: sub.attachmentText,
          elementAnswers: sub.elementAnswers,
        });
        if (!validated.ok) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: validated.error,
          });
        }
        sub.annotations = sub.annotations.map((a) =>
          a.id === annotationId
            ? {
                ...a,
                ...(validated.quote !== undefined ? { quote: validated.quote } : {}),
                ...(validated.comment !== undefined ? { comment: validated.comment } : {}),
                ...(validated.severity !== undefined ? { severity: validated.severity } : {}),
                author: store.currentUser?.name ?? a.author,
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
    showAiComments(submissionId, payload, requestId) {
      return store.runMutation('grading.showAiComments', requestId, () => {
        const sub = store.workspace.submissions.find((s) => s.id === submissionId);
        if (!sub) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Submission not found.' });
        const every = !payload.noteIds && !payload.findingIds && !payload.feedback;
        if (payload.feedback) sub.aiFeedbackShown = payload.show;
        sub.annotations = sub.annotations.map((a) =>
          every || payload.noteIds?.includes(a.id) ? { ...a, showToStudent: payload.show } : a
        );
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
          elementAnswers: sub.elementAnswers,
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
