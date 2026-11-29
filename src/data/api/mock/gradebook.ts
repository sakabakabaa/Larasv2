import {
  ApiError,
  GradebookApi,
  paginateArray,
} from '../types';
import type { GradebookColumn, GradebookEntry } from '../../../types/lms';
import {
  ATTENDANCE_SOURCE_ID,
  buildCourseGradebook,
  formatGradebookCsv,
  inferRpsComponentCode,
} from '../../../shared/gradebook';
import { MockStore } from './state';

export function createMockGradebookApi(store: MockStore): GradebookApi {
  const ensureArrays = () => {
    if (!store.workspace.gradebookColumns) store.workspace.gradebookColumns = [];
    if (!store.workspace.gradebookEntries) store.workspace.gradebookEntries = [];
    return {
      columns: store.workspace.gradebookColumns,
      entries: store.workspace.gradebookEntries,
    };
  };

  return {
    listReleaseHistory(params) {
      return store.runQuery(() => {
        const items = store.workspace.releaseHistory.filter(
          (r) => !params?.courseId || r.courseId === params.courseId
        );
        return paginateArray(items, params);
      });
    },
    createOrUpsertColumn(courseId, payload, requestId) {
      return store.runMutation('gradebook.upsertColumn', requestId ?? `mock-gb-col-${Date.now()}`, () => {
        const { columns } = ensureArrays();
        const sourceId =
          payload.sourceType === 'attendance'
            ? ATTENDANCE_SOURCE_ID
            : payload.sourceType === 'manual'
            ? null
            : payload.sourceId ?? null;
        const existing =
          payload.sourceType !== 'manual' && sourceId
            ? columns.find(
                (c) =>
                  c.courseId === courseId &&
                  c.sourceType === payload.sourceType &&
                  c.sourceId === sourceId
              )
            : undefined;
        const now = new Date().toISOString();
        if (existing) {
          Object.assign(existing, {
            title: payload.title,
            componentCode: payload.componentCode,
            maxPoints: payload.maxPoints,
            ...(payload.sortOrder !== undefined ? { sortOrder: payload.sortOrder } : {}),
            ...(payload.published !== undefined ? { published: payload.published } : {}),
            ...(payload.locked !== undefined ? { locked: payload.locked } : {}),
            ...(payload.includeInTotal !== undefined ? { includeInTotal: payload.includeInTotal } : {}),
            ...(payload.dueDate !== undefined ? { dueDate: payload.dueDate } : {}),
            updatedAt: now,
          });
          return { column: { ...existing } };
        }
        const col: GradebookColumn = {
          id: `gbcol-mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          courseId,
          sourceType: payload.sourceType,
          sourceId,
          title: payload.title,
          componentCode: payload.componentCode,
          maxPoints: payload.maxPoints,
          sortOrder: payload.sortOrder ?? columns.length * 10 + 10,
          published: payload.published ?? false,
          locked: payload.locked ?? false,
          includeInTotal: payload.includeInTotal ?? true,
          dueDate: payload.dueDate ?? null,
          createdAt: now,
          updatedAt: now,
        };
        columns.push(col);
        return { column: { ...col } };
      });
    },
    updateColumn(courseId, columnId, patch, requestId) {
      return store.runMutation('gradebook.updateColumn', requestId ?? `mock-gb-upd-${Date.now()}`, () => {
        const { columns } = ensureArrays();
        const col = columns.find((c) => c.id === columnId && c.courseId === courseId);
        if (!col) {
          throw new ApiError({ code: 'NOT_FOUND', message: 'Gradebook column not found.', status: 404 });
        }
        const prevPublished = col.published;
        Object.assign(col, {
          ...(patch.title !== undefined ? { title: patch.title } : {}),
          ...(patch.componentCode !== undefined ? { componentCode: patch.componentCode } : {}),
          ...(patch.maxPoints !== undefined ? { maxPoints: patch.maxPoints } : {}),
          ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
          ...(patch.published !== undefined ? { published: patch.published } : {}),
          ...(patch.locked !== undefined ? { locked: patch.locked } : {}),
          ...(patch.includeInTotal !== undefined ? { includeInTotal: patch.includeInTotal } : {}),
          ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
          updatedAt: new Date().toISOString(),
        });
        let releaseCount = 0;
        if (patch.published !== undefined && patch.published !== prevPublished) {
          if (col.sourceType === 'assignment' && col.sourceId) {
            store.workspace.submissions.forEach((s) => {
              if (s.courseId === courseId && s.assignmentId === col.sourceId && s.status === 'graded') {
                s.released = patch.published!;
                releaseCount += 1;
              }
            });
          }
          store.workspace.releaseHistory.unshift({
            id: `rel-mock-${Date.now()}`,
            courseId,
            assignmentTitle: col.title,
            count: releaseCount,
            releasedBy: store.currentUser?.name ?? 'Lecturer',
            releasedAt: new Date().toISOString(),
            action: patch.published ? 'publish' : 'unrelease',
          });
        }
        return { column: { ...col }, releaseCount };
      });
    },
    deleteColumn(courseId, columnId, requestId) {
      return store.runMutation('gradebook.deleteColumn', requestId ?? `mock-gb-del-${Date.now()}`, () => {
        const { columns, entries } = ensureArrays();
        const idx = columns.findIndex((c) => c.id === columnId && c.courseId === courseId);
        if (idx === -1) {
          throw new ApiError({ code: 'NOT_FOUND', message: 'Gradebook column not found.', status: 404 });
        }
        if (columns[idx].sourceType !== 'manual') {
          throw new ApiError({ code: 'VALIDATION_ERROR', message: 'Only manual columns can be deleted.', status: 400 });
        }
        columns.splice(idx, 1);
        for (let i = entries.length - 1; i >= 0; i -= 1) {
          if (entries[i].columnId === columnId) entries.splice(i, 1);
        }
        return { deleted: true, columnId };
      });
    },
    upsertEntry(courseId, columnId, studentId, payload, requestId) {
      return store.runMutation('gradebook.upsertEntry', requestId ?? `mock-gb-ent-${Date.now()}`, () => {
        const { columns, entries } = ensureArrays();
        const col = columns.find((c) => c.id === columnId && c.courseId === courseId);
        if (!col) {
          throw new ApiError({ code: 'NOT_FOUND', message: 'Gradebook column not found.', status: 404 });
        }
        if (col.locked) {
          throw new ApiError({ code: 'CONFLICT', message: 'Column is locked.', status: 409 });
        }
        const now = new Date().toISOString();
        const existing = entries.find((e) => e.columnId === columnId && e.studentId === studentId);
        if (existing) {
          existing.score = payload.status === 'excused' ? null : payload.score;
          existing.status = payload.status;
          if (payload.note !== undefined) existing.note = payload.note;
          existing.updatedAt = now;
          return { entry: { ...existing } };
        }
        const created: GradebookEntry = {
          id: `gbent-mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          courseId,
          columnId,
          studentId,
          score: payload.status === 'excused' ? null : payload.score,
          status: payload.status,
          note: payload.note ?? null,
          updatedById: store.currentUser?.id ?? null,
          updatedByName: store.currentUser?.name ?? null,
          updatedAt: now,
        };
        entries.push(created);
        return { entry: { ...created } };
      });
    },
    bulkColumnAction(courseId, columnId, action, requestId) {
      return store.runMutation('gradebook.bulkAction', requestId ?? `mock-gb-bulk-${Date.now()}`, () => {
        const { columns, entries } = ensureArrays();
        const col = columns.find((c) => c.id === columnId && c.courseId === courseId);
        if (!col) {
          throw new ApiError({ code: 'NOT_FOUND', message: 'Gradebook column not found.', status: 404 });
        }
        if (col.locked) {
          throw new ApiError({ code: 'CONFLICT', message: 'Column is locked.', status: 409 });
        }
        let affectedCount = 0;
        const now = new Date().toISOString();
        for (const stu of store.workspace.students) {
          const existing = entries.find((e) => e.columnId === columnId && e.studentId === stu.id);
          if (action === 'set_missing_zero') {
            if (existing?.status === 'excused' || (existing && existing.score !== null)) continue;
            if (existing) {
              existing.score = 0;
              existing.status = 'missing';
              existing.updatedAt = now;
            } else {
              entries.push({
                id: `gbent-mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                courseId,
                columnId,
                studentId: stu.id,
                score: 0,
                status: 'missing',
                note: null,
                updatedAt: now,
              });
            }
            affectedCount += 1;
          } else if (action === 'clear_zeros') {
            if (existing && (existing.score === 0 || existing.status === 'missing')) {
              existing.score = null;
              existing.status = 'normal';
              existing.updatedAt = now;
              affectedCount += 1;
            }
          } else if (action === 'excuse_missing') {
            if (existing?.status === 'excused' || (existing && existing.score !== null && existing.status === 'normal')) {
              continue;
            }
            if (existing) {
              existing.score = null;
              existing.status = 'excused';
              existing.updatedAt = now;
            } else {
              entries.push({
                id: `gbent-mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                courseId,
                columnId,
                studentId: stu.id,
                score: null,
                status: 'excused',
                note: null,
                updatedAt: now,
              });
            }
            affectedCount += 1;
          }
        }
        return {
          affectedCount,
          entries: entries.filter((e) => e.columnId === columnId).map((e) => ({ ...e })),
        };
      });
    },
    syncRpsWeights(courseId, requestId) {
      return store.runMutation('gradebook.syncRps', requestId ?? `mock-gb-sync-${Date.now()}`, () => {
        const { columns } = ensureArrays();
        const course = store.workspace.courses.find((c) => c.id === courseId);
        if (!course) {
          throw new ApiError({ code: 'NOT_FOUND', message: 'Course not found.', status: 404 });
        }
        const weighted = (course.assessmentComponents ?? []).filter(
          (c) => typeof c.weight === 'number' && c.weight > 0
        );
        let syncedCount = 0;
        for (const col of columns.filter((c) => c.courseId === courseId)) {
          if (!col.componentCode) {
            const inferred = inferRpsComponentCode(weighted, col.sourceType, col.title);
            if (inferred) {
              col.componentCode = inferred;
              syncedCount += 1;
            }
          }
        }
        return {
          columns: columns.filter((c) => c.courseId === courseId).map((c) => ({ ...c })),
          syncedCount,
        };
      });
    },
    exportCsv(courseId, options) {
      return store.runQuery(() => {
        const { columns, entries } = ensureArrays();
        const course = store.workspace.courses.find((c) => c.id === courseId);
        if (!course) {
          throw new ApiError({ code: 'NOT_FOUND', message: 'Course not found.', status: 404 });
        }
        const ledger = buildCourseGradebook({
          course,
          students: store.workspace.students,
          assignments: store.workspace.assignments,
          submissions: store.workspace.submissions,
          liveSessions: store.workspace.liveSessions,
          attendance: store.workspace.attendance,
          persistedColumns: columns,
          persistedEntries: entries,
          viewerRole: 'dosen',
        });
        const csv = formatGradebookCsv(ledger, {
          scope: options.scope,
          delimiter: options.delimiter ?? ',',
          includeBom: true,
        });
        return {
          csv,
          filename: `nilai-${course.code.toLowerCase()}-${options.scope}.csv`,
        };
      });
    },
  };
}
