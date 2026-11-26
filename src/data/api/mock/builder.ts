import { mergeDraftElements } from '../../../shared/publishIssues';
import { ActivityElement, ActivityVersion } from '../../../types/lms';
import { ApiError, BuilderApi } from '../types';
import { MockStore } from './state';

export function createMockBuilderApi(store: MockStore): BuilderApi {
  return {
    updateLiveSessionElements(sessionId, payload, requestId) {
      return store.runMutation('builder.updateLiveSessionElements', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        const currentRevision = sess.revision ?? 0;
        if (payload.baseRevision !== undefined && payload.baseRevision !== currentRevision) {
          const baseElements = Array.isArray(payload.baseElements) ? payload.baseElements : [];
          const merge = mergeDraftElements(
            baseElements as (ActivityElement & { id: string })[],
            (sess.elements ?? []) as (ActivityElement & { id: string })[],
            payload.elements as (ActivityElement & { id: string })[]
          );
          throw new ApiError({
            code: 'CONFLICT',
            status: 409,
            message: 'Session elements modified elsewhere.',
            payload: {
              serverVersion: { revision: currentRevision, elements: sess.elements ?? [] },
              clientVersion: { revision: payload.baseRevision, elements: payload.elements },
              merged: merge.conflicts.length ? null : merge.elements,
              conflicts: merge.conflicts,
            },
          });
        }
        sess.elements = payload.elements;
        sess.revision = currentRevision + 1;
        if (payload.saveVersionLabel) {
          const ver: ActivityVersion = {
            id: `ver-${Date.now().toString(36)}`,
            savedAt: 'Just now',
            label: payload.saveVersionLabel,
            elements: JSON.parse(JSON.stringify(payload.elements)),
          };
          sess.versions = [ver, ...sess.versions];
        }
        return { sessionId, elements: sess.elements, versions: sess.versions, revision: sess.revision };
      });
    },
    restoreLiveSessionVersion(sessionId, versionId, requestId) {
      return store.runMutation('builder.restoreLiveSessionVersion', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        const ver = sess?.versions.find((v) => v.id === versionId);
        if (!sess || !ver) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Version not found.' });
        sess.elements = JSON.parse(JSON.stringify(ver.elements));
        sess.revision = (sess.revision ?? 0) + 1;
        return { sessionId, elements: sess.elements, versions: sess.versions, revision: sess.revision };
      });
    },
    updateLessonElements(lessonId, payload, requestId) {
      return store.runMutation('builder.updateLessonElements', requestId, () => {
        const les = store.workspace.lessons.find((l) => l.id === lessonId);
        if (!les) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Lesson not found.' });
        les.elements = payload.elements;
        if (payload.meta?.title !== undefined) les.title = payload.meta.title;
        if (payload.meta?.topic !== undefined) les.topic = payload.meta.topic;
        if (payload.meta?.duration !== undefined) les.duration = payload.meta.duration;
        if (payload.meta?.week !== undefined) les.week = payload.meta.week;
        if (payload.meta?.saveVersionLabel) {
          const ver: ActivityVersion = {
            id: `ver-${Date.now().toString(36)}`,
            savedAt: 'Just now',
            label: payload.meta.saveVersionLabel,
            elements: JSON.parse(JSON.stringify(payload.elements)),
          };
          les.versions = [ver, ...(les.versions ?? [])];
        }
        return {
          lessonId,
          title: les.title,
          topic: les.topic,
          duration: les.duration,
          week: les.week,
          summary: les.summary,
          elements: les.elements,
          versions: les.versions,
        };
      });
    },
    restoreLessonVersion(lessonId, versionId, requestId) {
      return store.runMutation('builder.restoreLessonVersion', requestId, () => {
        const les = store.workspace.lessons.find((l) => l.id === lessonId);
        const ver = les?.versions?.find((v) => v.id === versionId);
        if (!les || !ver) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Lesson version not found.' });
        const restored = JSON.parse(JSON.stringify(ver.elements)) as typeof ver.elements;
        les.elements = restored;
        return { lessonId, elements: restored };
      });
    },
    updateAssignmentElements(assignmentId, payload, requestId) {
      return store.runMutation('builder.updateAssignmentElements', requestId, () => {
        const asg = store.workspace.assignments.find((a) => a.id === assignmentId);
        if (!asg) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment not found.' });
        asg.elements = payload.elements;
        if (payload.meta?.title !== undefined) asg.title = payload.meta.title;
        if (payload.meta?.dueDate !== undefined) asg.dueDate = payload.meta.dueDate;
        if (payload.meta?.dueTime !== undefined) asg.dueTime = payload.meta.dueTime;
        if (payload.meta?.points !== undefined) asg.points = payload.meta.points;
        if (payload.meta?.saveVersionLabel) {
          const ver: ActivityVersion = {
            id: `ver-${Date.now().toString(36)}`,
            savedAt: 'Just now',
            label: payload.meta.saveVersionLabel,
            elements: JSON.parse(JSON.stringify(payload.elements)),
          };
          asg.versions = [ver, ...(asg.versions ?? [])];
        }
        return { assignment: asg };
      });
    },
    restoreAssignmentVersion(assignmentId, versionId, requestId) {
      return store.runMutation('builder.restoreAssignmentVersion', requestId, () => {
        const asg = store.workspace.assignments.find((a) => a.id === assignmentId);
        const ver = asg?.versions?.find((v) => v.id === versionId);
        if (!asg || !ver) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment version not found.' });
        asg.elements = JSON.parse(JSON.stringify(ver.elements));
        return { assignment: asg };
      });
    },
    importDocument(payload, requestId) {
      return store.runMutation('builder.importDocument', requestId, () => {
        const raw = payload.text?.trim() || 'Imported section\nImported content block.';
        const lines = raw.split(/\n+/).map((l) => l.trim()).filter(Boolean);
        return {
          elements: lines.map((line, i) => ({
            type: 'text',
            title: i === 0 ? 'Imported Section' : `Block ${i + 1}`,
            bodyText: line,
            points: 0,
          })),
        };
      });
    },
  };
}
