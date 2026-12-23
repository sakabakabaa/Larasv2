import { mergeDraftElements, validateBuilderText } from '../../../shared/publishIssues';
import {
  normalizeActivitiesMeta,
  normalizeElementActivityIds,
  validateActivities,
} from '../../../shared/activities';
import { computeRubricHash } from '../../../shared/gradingRules';
import { ActivityElement, ActivityMeta, ActivityVersion } from '../../../types/lms';
import { ApiError, BuilderApi } from '../types';
import { decodeBase64ToBytes, storeMockBinary } from './binaryStore';
import { MockStore } from './state';

export function createMockBuilderApi(store: MockStore): BuilderApi {
  return {
    updateLiveSessionElements(sessionId, payload, requestId) {
      return store.runMutation('builder.updateLiveSessionElements', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        if (!sess) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Live session not found.' });
        const textError = validateBuilderText(payload.elements);
        if (textError) throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: textError });
        const incomingActivities = payload.activities;
        const effectiveActivities =
          incomingActivities !== undefined ? incomingActivities : (sess.activities ?? undefined);
        const actCheck = validateActivities(payload.elements, effectiveActivities);
        if (!actCheck.ok) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: actCheck.error ?? 'Invalid activities.',
          });
        }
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
              serverVersion: {
                revision: currentRevision,
                elements: sess.elements ?? [],
                ...(sess.activities ? { activities: sess.activities } : {}),
              },
              clientVersion: { revision: payload.baseRevision, elements: payload.elements },
              merged: merge.conflicts.length ? null : merge.elements,
              conflicts: merge.conflicts,
            },
          });
        }
        const normalizedElements = normalizeElementActivityIds(payload.elements);
        const nextActivities: ActivityMeta[] | undefined =
          incomingActivities === undefined
            ? sess.activities
            : incomingActivities === null
              ? undefined
              : normalizeActivitiesMeta(incomingActivities);
        sess.elements = normalizedElements;
        sess.activities = nextActivities;
        sess.revision = currentRevision + 1;
        if (payload.saveVersionLabel) {
          const ver: ActivityVersion = {
            id: `ver-${Date.now().toString(36)}`,
            savedAt: 'Just now',
            label: payload.saveVersionLabel,
            elements: JSON.parse(JSON.stringify(normalizedElements)),
            ...(nextActivities ? { activities: JSON.parse(JSON.stringify(nextActivities)) } : {}),
          };
          sess.versions = [ver, ...sess.versions];
        }
        return {
          sessionId,
          elements: sess.elements,
          ...(sess.activities ? { activities: sess.activities } : {}),
          versions: sess.versions,
          revision: sess.revision,
        };
      });
    },
    restoreLiveSessionVersion(sessionId, versionId, requestId) {
      return store.runMutation('builder.restoreLiveSessionVersion', requestId, () => {
        const sess = store.workspace.liveSessions.find((s) => s.id === sessionId);
        const ver = sess?.versions.find((v) => v.id === versionId);
        if (!sess || !ver) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Version not found.' });
        sess.elements = JSON.parse(JSON.stringify(ver.elements));
        sess.activities = Array.isArray(ver.activities)
          ? JSON.parse(JSON.stringify(ver.activities))
          : undefined;
        sess.revision = (sess.revision ?? 0) + 1;
        return {
          sessionId,
          elements: sess.elements,
          ...(sess.activities ? { activities: sess.activities } : {}),
          versions: sess.versions,
          revision: sess.revision,
        };
      });
    },
    updateLessonElements(lessonId, payload, requestId) {
      return store.runMutation('builder.updateLessonElements', requestId, () => {
        const les = store.workspace.lessons.find((l) => l.id === lessonId);
        if (!les) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Lesson not found.' });
        const textError = validateBuilderText(payload.elements);
        if (textError) throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: textError });
        const incomingActivities =
          payload.activities !== undefined ? payload.activities : payload.meta?.activities;
        const effectiveActivities =
          incomingActivities !== undefined ? incomingActivities : (les.activities ?? undefined);
        const actCheck = validateActivities(payload.elements, effectiveActivities);
        if (!actCheck.ok) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: actCheck.error ?? 'Invalid activities.',
          });
        }
        const normalizedElements = normalizeElementActivityIds(payload.elements);
        const nextActivities: ActivityMeta[] | undefined =
          incomingActivities === undefined
            ? les.activities
            : incomingActivities === null
              ? undefined
              : normalizeActivitiesMeta(incomingActivities);
        les.elements = normalizedElements;
        les.activities = nextActivities;
        if (payload.meta?.title !== undefined) les.title = payload.meta.title;
        if (payload.meta?.topic !== undefined) les.topic = payload.meta.topic;
        if (payload.meta?.duration !== undefined) les.duration = payload.meta.duration;
        if (payload.meta?.week !== undefined) les.week = payload.meta.week;
        if (payload.meta?.saveVersionLabel) {
          const ver: ActivityVersion = {
            id: `ver-${Date.now().toString(36)}`,
            savedAt: 'Just now',
            label: payload.meta.saveVersionLabel,
            elements: JSON.parse(JSON.stringify(normalizedElements)),
            ...(nextActivities ? { activities: JSON.parse(JSON.stringify(nextActivities)) } : {}),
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
          ...(les.activities ? { activities: les.activities } : {}),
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
        const restoredActivities = Array.isArray(ver.activities)
          ? (JSON.parse(JSON.stringify(ver.activities)) as ActivityMeta[])
          : undefined;
        les.elements = restored;
        les.activities = restoredActivities;
        return {
          lessonId,
          elements: restored,
          ...(restoredActivities ? { activities: restoredActivities } : {}),
        };
      });
    },
    updateAssignmentElements(assignmentId, payload, requestId) {
      return store.runMutation('builder.updateAssignmentElements', requestId, () => {
        const asg = store.workspace.assignments.find((a) => a.id === assignmentId);
        if (!asg) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Assignment not found.' });
        const textError = validateBuilderText(payload.elements);
        if (textError) throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: textError });
        const incomingActivities =
          payload.activities !== undefined ? payload.activities : payload.meta?.activities;
        const effectiveActivities =
          incomingActivities !== undefined ? incomingActivities : (asg.activities ?? undefined);
        const actCheck = validateActivities(payload.elements, effectiveActivities);
        if (!actCheck.ok) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: actCheck.error ?? 'Invalid activities.',
          });
        }
        const normalizedElements = normalizeElementActivityIds(payload.elements);
        const nextActivities: ActivityMeta[] | undefined =
          incomingActivities === undefined
            ? asg.activities
            : incomingActivities === null
              ? undefined
              : normalizeActivitiesMeta(incomingActivities);
        asg.elements = normalizedElements;
        asg.activities = nextActivities;
        if (payload.meta?.sectionId !== undefined) asg.sectionId = payload.meta.sectionId;
        if (payload.meta?.title !== undefined) asg.title = payload.meta.title;
        if (payload.meta?.category !== undefined) asg.category = payload.meta.category;
        if (payload.meta?.dueDate !== undefined) asg.dueDate = payload.meta.dueDate;
        if (payload.meta?.dueTime !== undefined) asg.dueTime = payload.meta.dueTime;
        if (payload.meta?.points !== undefined) asg.points = payload.meta.points;
        if (payload.meta?.allowedAttempts !== undefined) asg.allowedAttempts = payload.meta.allowedAttempts;
        if (payload.meta?.brief !== undefined) asg.brief = payload.meta.brief;
        if (payload.meta?.instructions !== undefined) asg.instructions = payload.meta.instructions;
        if (payload.meta?.rubric !== undefined) {
          asg.rubric = payload.meta.rubric;
          asg.rubricHash = computeRubricHash(payload.meta.rubric);
        }
        if (payload.meta?.published !== undefined) asg.published = payload.meta.published;
        asg.updatedAt = new Date().toISOString();
        if (payload.meta?.saveVersionLabel) {
          const ver: ActivityVersion = {
            id: `ver-${Date.now().toString(36)}`,
            savedAt: 'Just now',
            label: payload.meta.saveVersionLabel,
            elements: JSON.parse(JSON.stringify(normalizedElements)),
            ...(nextActivities ? { activities: JSON.parse(JSON.stringify(nextActivities)) } : {}),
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
        asg.activities = Array.isArray(ver.activities)
          ? (JSON.parse(JSON.stringify(ver.activities)) as ActivityMeta[])
          : undefined;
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
    uploadActivityMedia(courseId, payload, requestId) {
      return store.runMutation('builder.uploadActivityMedia', requestId, () => {
        const bytes = decodeBase64ToBytes(payload.contentBase64);
        if (!bytes || bytes.byteLength === 0) {
          throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: 'Uploaded file is empty.' });
        }
        if (bytes.byteLength > 15 * 1024 * 1024) {
          throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: 'File exceeds the 15 MB upload limit.' });
        }
        const hex = `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 14)}`.padEnd(20, '0').slice(0, 24);
        const mediaId = `am_${hex}`;
        const safeName = (payload.fileName || 'upload.bin').slice(0, 160);
        const cleanMime = (payload.mimeType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
        storeMockBinary(`activity-media:${mediaId}`, {
          bytes,
          mimeType: cleanMime,
          fileName: safeName,
        });
        return {
          media: {
            mediaId,
            courseId,
            fileName: safeName,
            mimeType: cleanMime,
            sizeBytes: bytes.byteLength,
            kind: payload.kind,
            ...(typeof payload.durationSec === 'number' ? { durationSec: Math.round(payload.durationSec) } : {}),
          },
        };
      });
    },
  };
}
