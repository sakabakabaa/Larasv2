import { Assignment, RevisionGrade, Submission } from '../../../types/lms';
import { ApiError, AssignmentsApi, paginateArray } from '../types';
import { MockStore } from './state';
import { computeRubricHash, computeSubmissionIsLate } from '../../../shared/gradingRules';
import {
  buildInteractiveSubmissionPlainText,
  isInteractiveAssignment,
  scoreInteractiveAssignment,
  validateElementAnswersPayload,
} from '../../../shared/interactiveAssignment';
import { effectiveAttemptLimit } from '../../../shared/submissionRevisions';
import { decodeBase64ToBytes, storeMockBinary } from './binaryStore';

export function createMockAssignmentsApi(store: MockStore): AssignmentsApi {
  return {
    list(params) {
      return store.runQuery(() => {
        const items = store.workspace.assignments.filter(
          (a) => !params?.courseId || a.courseId === params.courseId
        );
        return paginateArray(items, params);
      });
    },
    getPublicByToken(token) {
      return store.runQuery(
        () => {
          const assignment = store.workspace.assignments.find((a) => a.publicToken === token);
          if (!assignment || !assignment.published) {
            throw new ApiError({
              code: 'NOT_FOUND',
              status: 404,
              message: 'Assignment link not found.',
            });
          }
          const course =
            store.workspace.courses.find((c) => c.id === assignment.courseId) ?? null;
          return { assignment, course };
        },
        { requiresAuth: false }
      );
    },
    getParticipants(assignmentId) {
      return store.runQuery(() => {
        const assignment = store.workspace.assignments.find((a) => a.id === assignmentId);
        if (!assignment) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment not found.' });
        }
        const participants = store.workspace.students.map((student) => ({
          student,
          submission:
            store.workspace.submissions.find(
              (s) => s.assignmentId === assignmentId && s.studentId === student.id
            ) ?? null,
        }));
        return { assignment, participants };
      });
    },
    extractPaper(assignmentId, payload, requestId) {
      return store.runMutation('assignments.extractPaper', requestId, () => {
        const assignment = store.workspace.assignments.find((a) => a.id === assignmentId);
        if (!assignment) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment not found.' });
        }
        const extractedText = (payload.rawText ?? '').trim();
        if (!extractedText) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: 'Text content is required for extraction in mock mode.',
          });
        }
        const matches = store.workspace.students.filter(
          (s) =>
            (s.nim && extractedText.includes(s.nim)) ||
            extractedText.toLowerCase().includes(s.name.toLowerCase())
        );
        const candidates = matches.map((s) => ({ id: s.id, name: s.name, nim: s.nim }));
        if (matches.length === 1) {
          return {
            extractedText,
            method: 'text' as const,
            matchStatus: 'matched' as const,
            matchedStudent: candidates[0],
            candidates,
          };
        }
        if (matches.length > 1) {
          return {
            extractedText,
            method: 'text' as const,
            matchStatus: 'ambiguous' as const,
            matchedStudent: null,
            candidates,
            skippedReason: 'Multiple enrolled students matched.',
          };
        }
        return {
          extractedText,
          method: 'text' as const,
          matchStatus: 'unmatched' as const,
          matchedStudent: null,
          candidates: [],
          skippedReason: 'No enrolled student matched.',
        };
      });
    },
    create(courseId, input, requestId) {
      return store.runMutation('assignments.create', requestId, () => {
        const rubric = input.criteria.map((c, idx) => ({
          id: `rub-${idx + 1}`,
          title: c.title,
          maxPoints: c.maxPoints,
          levels: [
            { label: 'Exemplary', points: c.maxPoints, description: c.exemplary ?? 'Complete' },
            {
              label: 'Proficient',
              points: Math.round(c.maxPoints * 0.8),
              description: c.proficient ?? 'Solid',
            },
            {
              label: 'Developing',
              points: Math.round(c.maxPoints * 0.5),
              description: c.developing ?? 'Needs work',
            },
          ],
        }));
        const assignment: Assignment = {
          id: `asg-${Date.now().toString(36)}`,
          courseId,
          sectionId: input.sectionId ?? null,
          title: input.title,
          category: input.category,
          dueDate: input.dueDate,
          dueTime: input.dueTime,
          points: input.points,
          allowedAttempts: input.allowedAttempts ?? 2,
          publicToken: `tok-${Date.now().toString(36)}`,
          published: input.published ?? true,
          brief: input.brief,
          instructions: input.instructions,
          rubric,
          attachments: [],
          commonErrors: [],
          ...(input.elements ? { elements: input.elements } : {}),
          ...(input.activities ? { activities: input.activities } : {}),
          updatedAt: new Date().toISOString(),
          rubricHash: computeRubricHash(rubric),
        };
        store.workspace.assignments = [assignment, ...store.workspace.assignments];
        return { assignment };
      });
    },
    delete(assignmentId, requestId) {
      return store.runMutation('assignments.delete', requestId, () => {
        const idx = store.workspace.assignments.findIndex((a) => a.id === assignmentId);
        if (idx < 0) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment not found.' });
        }
        const hasSubmissions = store.workspace.submissions.some(
          (s) => s.assignmentId === assignmentId
        );
        if (hasSubmissions) {
          throw new ApiError({
            code: 'CONFLICT',
            status: 409,
            message: 'Cannot delete an assignment that already has student submissions.',
          });
        }
        store.workspace.assignments = store.workspace.assignments.filter((a) => a.id !== assignmentId);
        return { deleted: true, assignmentId };
      });
    },
    saveDraft(assignmentId, payload, requestId) {
      return store.runMutation('assignments.saveDraft', requestId, () => {
        const asg = store.workspace.assignments.find((a) => a.id === assignmentId);
        if (!asg) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment not found.' });
        if (!asg.published) {
          throw new ApiError({ code: 'FORBIDDEN', status: 403, message: 'This assignment is not published yet.' });
        }
        if (!isInteractiveAssignment(asg)) {
          throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: 'This assignment does not have interactive blocks.' });
        }
        const validation = validateElementAnswersPayload(asg.elements!, payload.elementAnswers, {
          requireAllRequired: false,
        });
        if (!validation.ok) {
          throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: validation.error });
        }
        const studentId = store.currentUser?.id ?? 'stu-maya';
        const now = new Date().toISOString();
        let sub = store.workspace.submissions.find(
          (s) => s.assignmentId === assignmentId && s.studentId === studentId
        );
        if (sub) {
          sub.draftAnswers = validation.answers;
          sub.draftSavedAt = now;
        } else {
          sub = {
            id: `sub-${Date.now().toString(36)}`,
            assignmentId,
            courseId: asg.courseId,
            studentId,
            status: 'not_started',
            draftAnswers: validation.answers,
            draftSavedAt: now,
            revisions: [],
            annotations: [],
            released: false,
          } satisfies Submission;
          store.workspace.submissions = [sub, ...store.workspace.submissions];
        }
        return { submission: sub, draftAnswers: validation.answers, draftSavedAt: now };
      });
    },
    submit(assignmentId, payload, requestId) {
      return store.runMutation('assignments.submit', requestId, () => {
        const asg = store.workspace.assignments.find((a) => a.id === assignmentId);
        if (!asg) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment not found.' });
        if (!asg.published && store.currentUser?.role === 'mahasiswa') {
          throw new ApiError({ code: 'FORBIDDEN', status: 403, message: 'This assignment is not published yet.' });
        }
        const studentId = payload.onBehalfOfStudentId ?? store.currentUser?.id ?? 'stu-maya';
        let sub = store.workspace.submissions.find(
          (s) => s.assignmentId === assignmentId && s.studentId === studentId
        );
        const now = new Date().toISOString();
        const isLate = computeSubmissionIsLate(asg.dueDate, asg.dueTime);
        const attemptsUsed = sub ? sub.revisions.length : 0;
        const attemptLimit = effectiveAttemptLimit(asg.allowedAttempts, sub?.extraAttempts);
        if (attemptsUsed >= attemptLimit) {
          throw new ApiError({
            code: 'CONFLICT',
            status: 409,
            message:
              asg.allowedAttempts <= 0
                ? 'Submissions are closed (0 attempts allowed).'
                : `Maximum allowed attempts (${attemptLimit}) reached.`,
          });
        }
        let validatedElementAnswers: Record<string, unknown> | undefined;
        let nextStatus: Submission['status'] = 'submitted';
        let nextScore: number | undefined;
        let nextGradedAt: string | undefined;
        if (isInteractiveAssignment(asg) && payload.mode !== 'paper_scan') {
          const validation = validateElementAnswersPayload(asg.elements!, payload.elementAnswers, {
            requireAllRequired: true,
          });
          if (!validation.ok) {
            throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: validation.error });
          }
          validatedElementAnswers = validation.answers;
          const scoring = scoreInteractiveAssignment(asg.elements!, validation.answers, asg.points);
          if (scoring.isPurelyAutoGradable && scoring.scaledFinalScore !== null) {
            nextStatus = 'graded';
            nextScore = scoring.scaledFinalScore;
            nextGradedAt = now;
          } else if (scoring.hasAutoGradable) {
            nextScore = scoring.autoScore;
          }
        }
        const resolvedTextResponse = payload.textResponse?.trim()
          ? payload.textResponse
          : isInteractiveAssignment(asg) && payload.mode !== 'paper_scan' && validatedElementAnswers
          ? buildInteractiveSubmissionPlainText(
              asg.elements,
              validatedElementAnswers,
              asg.activities
            ) || undefined
          : payload.textResponse;
        if (sub) {
          const existingSub = sub;
          const hadPreviousGrade =
            existingSub.status === 'graded' ||
            existingSub.score !== undefined ||
            existingSub.overrideScore !== undefined ||
            Boolean(existingSub.feedback?.trim()) ||
            existingSub.released;
          const hadReleasedGrade = Boolean(existingSub.released);
          const archivedRevisions = existingSub.revisions.map((rev, idx) => {
            if (idx !== existingSub.revisions.length - 1) return rev;
            const archived = { ...rev };
            if (archived.attachmentText === undefined && existingSub.attachmentText) {
              archived.attachmentText = existingSub.attachmentText;
            }
            if (archived.linkUrl === undefined && existingSub.linkUrl) {
              archived.linkUrl = existingSub.linkUrl;
            }
            if (hadPreviousGrade && !archived.grade) {
              const grade: RevisionGrade = {
                score: existingSub.score,
                overrideScore: existingSub.overrideScore,
                overrideReason: existingSub.overrideReason,
                rubricScores: existingSub.rubricScores,
                feedback: existingSub.feedback,
                annotations: existingSub.annotations ?? [],
                gradedAt: existingSub.gradedAt,
                ...(existingSub.gradedByAi ? { gradedByAi: true } : {}),
                released: Boolean(existingSub.released),
                releasedAt: existingSub.releasedAt,
              };
              archived.grade = grade;
            }
            return archived;
          });
          const nextVersion = archivedRevisions.length + 1;
          if (sub.revisionRequests?.length) {
            sub.revisionRequests = sub.revisionRequests.map((r) =>
              r.status === 'open'
                ? { ...r, status: 'fulfilled' as const, fulfilledByRevision: nextVersion }
                : r
            );
          }
          if (hadPreviousGrade) {
            sub.previousGradeSnapshot = {
              score: sub.score,
              overrideScore: sub.overrideScore,
              feedback: sub.feedback,
              rubricScores: sub.rubricScores,
              gradedAt: sub.gradedAt,
              clearedAt: now,
              wasReleased: hadReleasedGrade,
            };
            sub.score = undefined;
            sub.overrideScore = undefined;
            sub.overrideReason = undefined;
            sub.feedback = undefined;
            sub.rubricScores = undefined;
            sub.gradedAt = undefined;
            sub.released = false;
            sub.releasedAt = undefined;
          }
          if (hadReleasedGrade) {
            store.workspace.releaseHistory = [
              {
                id: `rel-${Date.now().toString(36)}`,
                courseId: asg.courseId,
                assignmentTitle: asg.title,
                count: 1,
                releasedBy: store.currentUser?.name ?? 'Student',
                releasedAt: now,
                action: 'unrelease',
                details: 'Cleared on student resubmission.',
              },
              ...store.workspace.releaseHistory,
            ];
          }
          sub.status = nextStatus;
          sub.submittedAt = now;
          sub.submissionMode = payload.mode;
          sub.textResponse = resolvedTextResponse;
          sub.attachmentName = payload.attachmentName;
          sub.attachmentText = payload.attachmentText;
          sub.linkUrl = payload.linkUrl;
          sub.audioDurationSec = payload.audioDurationSec;
          sub.elementAnswers = validatedElementAnswers;
          sub.draftAnswers = undefined;
          sub.draftSavedAt = undefined;
          if (nextScore !== undefined) sub.score = nextScore;
          if (nextGradedAt !== undefined) sub.gradedAt = nextGradedAt;
          sub.annotations = [];
          sub.aiDraft = undefined;
          sub.feedbackReadAt = undefined;
          sub.feedbackActedOn = false;
          sub.isLate = isLate;
          sub.revisions = [
            ...archivedRevisions,
            {
              version: nextVersion,
              submittedAt: now,
              mode: payload.mode,
              textResponse: resolvedTextResponse,
              attachmentName: payload.attachmentName,
              audioDurationSec: payload.audioDurationSec,
              ...(validatedElementAnswers ? { elementAnswers: validatedElementAnswers } : {}),
            },
          ];
        } else {
          sub = {
            id: `sub-${Date.now().toString(36)}`,
            assignmentId,
            courseId: asg.courseId,
            studentId,
            status: nextStatus,
            submittedAt: now,
            submissionMode: payload.mode,
            textResponse: resolvedTextResponse,
            attachmentName: payload.attachmentName,
            attachmentText: payload.attachmentText,
            linkUrl: payload.linkUrl,
            audioDurationSec: payload.audioDurationSec,
            elementAnswers: validatedElementAnswers,
            score: nextScore,
            gradedAt: nextGradedAt,
            isLate,
            revisions: [
              {
                version: 1,
                submittedAt: now,
                mode: payload.mode,
                textResponse: resolvedTextResponse,
                attachmentName: payload.attachmentName,
                audioDurationSec: payload.audioDurationSec,
                ...(validatedElementAnswers ? { elementAnswers: validatedElementAnswers } : {}),
              },
            ],
            annotations: [],
            released: false,
          } satisfies Submission;
          store.workspace.submissions = [sub, ...store.workspace.submissions];
        }
        if (payload.attachmentContentBase64 && payload.attachmentName) {
          const decoded = decodeBase64ToBytes(payload.attachmentContentBase64);
          if (decoded) {
            const entry = {
              bytes: decoded,
              mimeType: payload.attachmentMimeType || 'application/octet-stream',
              fileName: payload.attachmentName,
            };
            const latestVersion = sub.revisions[sub.revisions.length - 1]?.version ?? 1;
            storeMockBinary(`sub:${sub.id}:latest`, entry);
            storeMockBinary(`sub:${sub.id}:v${latestVersion}`, entry);
          }
        }
        return { submission: sub };
      });
    },
    sendReminder(assignmentId, studentId, requestId) {
      return store.runMutation('assignments.sendReminder', requestId, () => {
        const key = `${assignmentId}:${studentId}`;
        store.workspace.remindedKeys[key] = true;
        return { key };
      });
    },
  };
}
