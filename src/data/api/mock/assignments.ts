import { Assignment, Submission } from '../../../types/lms';
import { ApiError, AssignmentsApi, paginateArray } from '../types';
import { MockStore } from './state';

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
          if (!assignment) {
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
    create(courseId, input, requestId) {
      return store.runMutation('assignments.create', requestId, () => {
        const assignment: Assignment = {
          id: `asg-${Date.now().toString(36)}`,
          courseId,
          title: input.title,
          category: input.category,
          dueDate: input.dueDate,
          dueTime: input.dueTime,
          points: input.points,
          allowedAttempts: input.allowedAttempts ?? 1,
          publicToken: `tok-${Date.now().toString(36)}`,
          published: true,
          brief: input.brief,
          instructions: input.instructions,
          rubric: input.criteria.map((c, idx) => ({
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
          })),
          attachments: [],
          commonErrors: [],
        };
        store.workspace.assignments = [assignment, ...store.workspace.assignments];
        return { assignment };
      });
    },
    submit(assignmentId, payload, requestId) {
      return store.runMutation('assignments.submit', requestId, () => {
        const asg = store.workspace.assignments.find((a) => a.id === assignmentId);
        if (!asg) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment not found.' });
        const studentId = payload.onBehalfOfStudentId ?? store.currentUser?.id ?? 'stu-maya';
        let sub = store.workspace.submissions.find(
          (s) => s.assignmentId === assignmentId && s.studentId === studentId
        );
        const now = 'Just now';
        if (sub) {
          sub.status = 'submitted';
          sub.submittedAt = now;
          sub.submissionMode = payload.mode;
          sub.textResponse = payload.textResponse;
          sub.attachmentName = payload.attachmentName;
          sub.audioDurationSec = payload.audioDurationSec;
          sub.revisions = [
            ...sub.revisions,
            {
              version: sub.revisions.length + 1,
              submittedAt: now,
              mode: payload.mode,
              textResponse: payload.textResponse,
              attachmentName: payload.attachmentName,
              audioDurationSec: payload.audioDurationSec,
            },
          ];
        } else {
          sub = {
            id: `sub-${Date.now().toString(36)}`,
            assignmentId,
            courseId: asg.courseId,
            studentId,
            status: 'submitted',
            submittedAt: now,
            submissionMode: payload.mode,
            textResponse: payload.textResponse,
            attachmentName: payload.attachmentName,
            audioDurationSec: payload.audioDurationSec,
            revisions: [
              {
                version: 1,
                submittedAt: now,
                mode: payload.mode,
                textResponse: payload.textResponse,
                attachmentName: payload.attachmentName,
                audioDurationSec: payload.audioDurationSec,
              },
            ],
            annotations: [],
            released: false,
          } satisfies Submission;
          store.workspace.submissions = [sub, ...store.workspace.submissions];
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
