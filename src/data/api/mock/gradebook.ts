import {
  ApiError,
  GradebookApi,
  paginateArray,
} from '../types';
import type {
  GradebookChangeSet,
  GradebookChangeSetItem,
  GradebookColumn,
  GradebookEntry,
  GradebookEvent,
} from '../../../types/lms';
import {
  ATTENDANCE_SOURCE_ID,
  buildCourseGradebook,
  formatGradebookCsv,
  inferRpsComponentCode,
} from '../../../shared/gradebook';
import { MockStore } from './state';

export function createMockGradebookApi(store: MockStore): GradebookApi {
  const mockChangeSets: GradebookChangeSet[] = [];
  const mockEvents: GradebookEvent[] = [];
  const mockOverrides = new Map<string, Map<string, { courseId: string; studentId: string; score: number; note: string; updatedAt: string; updatedBy?: string }>>();

  const pushEvent = (courseId: string, eventType: string, summary: string, changeSetId: string | null = null) => {
    mockEvents.unshift({
      id: `gbevt-mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      courseId,
      changeSetId,
      eventType,
      actorId: store.currentUser?.id ?? null,
      actorName: store.currentUser?.name ?? 'Lecturer',
      actorRole: store.currentUser?.role ?? 'dosen',
      summary,
      metadata: {},
      createdAt: new Date().toISOString(),
    });
  };

  const ensureArrays = () => {
    if (!store.workspace.gradebookColumns) store.workspace.gradebookColumns = [];
    if (!store.workspace.gradebookEntries) store.workspace.gradebookEntries = [];
    return {
      columns: store.workspace.gradebookColumns,
      entries: store.workspace.gradebookEntries,
    };
  };

  return {
    listCourseSummaries() {
      return store.runQuery(() => {
        if (store.isEmptyMode()) return { summaries: [] };
        const { columns, entries } = ensureArrays();
        const summaries = store.workspace.courses.map((course) => {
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
          const ungradedCount = ledger.rows.filter((r) => r.finalPercentage === null).length;
          return {
            courseId: course.id,
            code: course.code,
            title: course.title,
            semester: course.semester,
            studentCount: ledger.rows.length,
            ungradedCount,
            unreleasedCount: ledger.totalUnreleasedCount,
            averagePct: ledger.classAveragePct,
          };
        });
        return { summaries };
      });
    },
    listFinalOverrides(courseId) {
      return store.runQuery(() => {
        const courseMap = mockOverrides.get(courseId);
        return { overrides: courseMap ? Array.from(courseMap.values()) : [] };
      });
    },
    setFinalGradeOverride(courseId, studentId, payload, requestId) {
      return store.runMutation('gradebook.setFinalOverride', requestId ?? `mock-gb-ovr-${Date.now()}`, () => {
        const score = Number(payload.score);
        if (!Number.isFinite(score) || score < 0 || score > 100) {
          throw new ApiError({ code: 'VALIDATION_ERROR', message: 'Nilai override harus antara 0 sampai 100.', status: 400 });
        }
        let courseMap = mockOverrides.get(courseId);
        if (!courseMap) {
          courseMap = new Map();
          mockOverrides.set(courseId, courseMap);
        }
        const record = {
          courseId,
          studentId,
          score: Math.round(score * 10) / 10,
          note: (payload.note ?? '').trim(),
          updatedAt: new Date().toISOString(),
          updatedBy: store.currentUser?.name ?? 'Dosen',
        };
        courseMap.set(studentId, record);
        pushEvent(courseId, 'override.set', `Override nilai akhir ${record.score} untuk mahasiswa.`);
        return { override: { ...record } };
      });
    },
    clearFinalGradeOverride(courseId, studentId, requestId) {
      return store.runMutation('gradebook.clearFinalOverride', requestId ?? `mock-gb-ovr-del-${Date.now()}`, () => {
        const courseMap = mockOverrides.get(courseId);
        const deleted = courseMap ? courseMap.delete(studentId) : false;
        if (deleted) {
          pushEvent(courseId, 'override.cleared', 'Override nilai akhir dihapus.');
        }
        return { deleted, studentId };
      });
    },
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
            ...(payload.kind !== undefined ? { kind: payload.kind } : {}),
            componentCode: payload.componentCode,
            maxPoints: payload.maxPoints,
            ...(payload.weight !== undefined ? { weight: payload.weight } : {}),
            ...(payload.bonusMax !== undefined ? { bonusMax: payload.bonusMax } : {}),
            ...(payload.attendanceCredit !== undefined ? { attendanceCredit: payload.attendanceCredit } : {}),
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
          kind: payload.kind,
          title: payload.title,
          componentCode: payload.componentCode,
          maxPoints: payload.maxPoints,
          weight: payload.weight ?? null,
          bonusMax: payload.bonusMax ?? null,
          attendanceCredit: payload.attendanceCredit ?? null,
          sortOrder: payload.sortOrder ?? columns.length * 10 + 10,
          published: payload.published ?? false,
          locked: payload.locked ?? false,
          includeInTotal: payload.includeInTotal ?? true,
          dueDate: payload.dueDate ?? null,
          createdAt: now,
          updatedAt: now,
        };
        columns.push(col);
        pushEvent(courseId, 'column.created', `Configured column "${col.title}".`);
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
          ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
          ...(patch.componentCode !== undefined ? { componentCode: patch.componentCode } : {}),
          ...(patch.maxPoints !== undefined ? { maxPoints: patch.maxPoints } : {}),
          ...(patch.weight !== undefined ? { weight: patch.weight } : {}),
          ...(patch.bonusMax !== undefined ? { bonusMax: patch.bonusMax } : {}),
          ...(patch.attendanceCredit !== undefined ? { attendanceCredit: patch.attendanceCredit } : {}),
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
    syncComponentsAndRps(courseId, payload, requestId) {
      return store.runMutation(
        'gradebook.syncComponentsAndRps',
        requestId ?? `mock-gb-compsync-${Date.now()}`,
        () => {
          const { columns } = ensureArrays();
          const course = store.workspace.courses.find((c) => c.id === courseId);
          if (!course) {
            throw new ApiError({ code: 'NOT_FOUND', message: 'Course not found.', status: 404 });
          }
          const totalWeight =
            Math.round(
              payload.assessmentComponents.reduce((sum, c) => sum + Number(c.weight ?? 0), 0) * 10
            ) / 10;
          if (totalWeight > 100.001) {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              message: `Total bobot komponen utama (${totalWeight}%) tidak boleh melebihi 100%.`,
              status: 400,
            });
          }
          const now = new Date().toISOString();
          for (const item of payload.columns) {
            const sourceId =
              item.sourceType === 'attendance'
                ? ATTENDANCE_SOURCE_ID
                : item.sourceType === 'manual'
                ? null
                : item.sourceId ?? null;
            const existing = item.persistedId
              ? columns.find((c) => c.id === item.persistedId && c.courseId === courseId)
              : item.sourceType !== 'manual' && sourceId
              ? columns.find(
                  (c) =>
                    c.courseId === courseId &&
                    c.sourceType === item.sourceType &&
                    c.sourceId === sourceId
                )
              : undefined;

            if (existing) {
              Object.assign(existing, {
                title: item.title,
                kind: item.kind,
                componentCode: item.componentCode,
                weight: item.weight,
                maxPoints: item.maxPoints,
                ...(item.bonusMax !== undefined ? { bonusMax: item.bonusMax } : {}),
                sortOrder: item.sortOrder,
                ...(item.includeInTotal !== undefined ? { includeInTotal: item.includeInTotal } : {}),
                updatedAt: now,
              });
            } else {
              columns.push({
                id: `gbcol-mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
                courseId,
                sourceType: item.sourceType,
                sourceId,
                kind: item.kind,
                title: item.title,
                componentCode: item.componentCode,
                maxPoints: item.maxPoints,
                weight: item.weight,
                bonusMax: item.bonusMax ?? 0,
                attendanceCredit: 0,
                sortOrder: item.sortOrder,
                published: item.published ?? false,
                locked: item.locked ?? false,
                includeInTotal: item.includeInTotal ?? true,
                dueDate: item.dueDate ?? null,
                createdAt: now,
                updatedAt: now,
              });
            }
          }

          course.assessmentComponents = payload.assessmentComponents.map((c) => ({ ...c }));
          pushEvent(courseId, 'components.synced', 'Komponen penilaian dan bobot RPS diperbarui.');
          return {
            columns: columns.filter((c) => c.courseId === courseId).map((c) => ({ ...c })),
            assessmentComponents: course.assessmentComponents.map((c) => ({ ...c })),
          };
        }
      );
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
          students: store.workspace.students.map((s) => {
            const sectionId = store.studentSectionByCourse.get(`${courseId}:${s.id}`) ?? null;
            return {
              ...s,
              sectionId,
              sectionName: sectionId
                ? (store.courseSections.get(courseId)?.find((x) => x.id === sectionId)?.name ?? null)
                : null,
            };
          }),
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
          section: options.sectionId ?? 'all',
        });
        return {
          csv,
          filename: `nilai-${course.code.toLowerCase()}-${options.scope}.csv`,
        };
      });
    },
    listChangeSets(courseId) {
      return store.runQuery(() => ({
        changeSets: mockChangeSets
          .filter((cs) => cs.courseId === courseId)
          .map((cs) => ({ ...cs, items: cs.items.map((i) => ({ ...i })) })),
      }));
    },
    createChangeSet(courseId, payload, requestId) {
      return store.runMutation('gradebook.createChangeSet', requestId ?? `mock-gb-cs-${Date.now()}`, () => {
        const { columns, entries } = ensureArrays();
        const now = new Date().toISOString();
        const items: GradebookChangeSetItem[] = payload.items.map((it) => {
          const prev = entries.find((e) => e.columnId === it.columnId && e.studentId === it.studentId);
          const col = columns.find((c) => c.id === it.columnId);
          const stu = store.workspace.students.find((s) => s.id === it.studentId);
          return {
            columnId: it.columnId,
            columnTitle: col?.title,
            studentId: it.studentId,
            studentName: stu?.name,
            before: prev
              ? { existed: true, score: prev.score, status: prev.status, note: prev.note ?? null }
              : { existed: false, score: null, status: 'normal', note: null },
            after: { score: it.status === 'excused' ? null : it.score, status: it.status, note: it.note ?? null },
          };
        });
        const cs: GradebookChangeSet = {
          id: `gbcs-mock-${Date.now().toString(36)}`,
          courseId,
          title: payload.title,
          reason: payload.reason ?? '',
          status: payload.submitForApproval === false ? 'draft' : 'pending_approval',
          items,
          createdById: store.currentUser?.id ?? null,
          createdByName: store.currentUser?.name ?? 'Lecturer',
          reviewedById: null,
          reviewedByName: null,
          reviewedAt: null,
          appliedAt: null,
          revertedAt: null,
          createdAt: now,
          updatedAt: now,
        };
        mockChangeSets.unshift(cs);
        pushEvent(courseId, 'change_set.submitted', `Staged "${cs.title}" (${items.length} change(s)).`, cs.id);
        return { changeSet: { ...cs } };
      });
    },
    submitChangeSet(courseId, changeSetId, requestId) {
      return store.runMutation('gradebook.submitChangeSet', requestId ?? `mock-gb-sub-${Date.now()}`, () => {
        const cs = mockChangeSets.find((c) => c.id === changeSetId && c.courseId === courseId);
        if (!cs) throw new ApiError({ code: 'NOT_FOUND', message: 'Change set not found.', status: 404 });
        cs.status = 'pending_approval';
        cs.updatedAt = new Date().toISOString();
        pushEvent(courseId, 'change_set.submitted', `Submitted "${cs.title}" for approval.`, cs.id);
        return { changeSet: { ...cs } };
      });
    },
    approveChangeSet(courseId, changeSetId, requestId) {
      return store.runMutation('gradebook.approveChangeSet', requestId ?? `mock-gb-app-${Date.now()}`, () => {
        const { entries } = ensureArrays();
        const cs = mockChangeSets.find((c) => c.id === changeSetId && c.courseId === courseId);
        if (!cs) throw new ApiError({ code: 'NOT_FOUND', message: 'Change set not found.', status: 404 });
        const now = new Date().toISOString();
        for (const item of cs.items) {
          const existing = entries.find((e) => e.columnId === item.columnId && e.studentId === item.studentId);
          if (existing) {
            existing.score = item.after.status === 'excused' ? null : item.after.score;
            existing.status = item.after.status;
            existing.note = item.after.note;
            existing.updatedAt = now;
          } else {
            entries.push({
              id: `gbent-mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
              courseId,
              columnId: item.columnId,
              studentId: item.studentId,
              score: item.after.status === 'excused' ? null : item.after.score,
              status: item.after.status,
              note: item.after.note,
              updatedAt: now,
            });
          }
        }
        cs.status = 'applied';
        cs.reviewedById = store.currentUser?.id ?? null;
        cs.reviewedByName = store.currentUser?.name ?? 'Lecturer';
        cs.reviewedAt = now;
        cs.appliedAt = now;
        cs.updatedAt = now;
        pushEvent(courseId, 'change_set.approved_and_applied', `Approved and applied "${cs.title}".`, cs.id);
        return {
          changeSet: { ...cs },
          entries: entries.filter((e) => e.courseId === courseId).map((e) => ({ ...e })),
        };
      });
    },
    rejectChangeSet(courseId, changeSetId, _reason, requestId) {
      return store.runMutation('gradebook.rejectChangeSet', requestId ?? `mock-gb-rej-${Date.now()}`, () => {
        const cs = mockChangeSets.find((c) => c.id === changeSetId && c.courseId === courseId);
        if (!cs) throw new ApiError({ code: 'NOT_FOUND', message: 'Change set not found.', status: 404 });
        const now = new Date().toISOString();
        cs.status = 'rejected';
        cs.reviewedById = store.currentUser?.id ?? null;
        cs.reviewedByName = store.currentUser?.name ?? 'Lecturer';
        cs.reviewedAt = now;
        cs.updatedAt = now;
        pushEvent(courseId, 'change_set.rejected', `Rejected "${cs.title}".`, cs.id);
        return { changeSet: { ...cs } };
      });
    },
    revertChangeSet(courseId, changeSetId, requestId) {
      return store.runMutation('gradebook.revertChangeSet', requestId ?? `mock-gb-rev-${Date.now()}`, () => {
        const { entries } = ensureArrays();
        const cs = mockChangeSets.find((c) => c.id === changeSetId && c.courseId === courseId);
        if (!cs) throw new ApiError({ code: 'NOT_FOUND', message: 'Change set not found.', status: 404 });
        const now = new Date().toISOString();
        for (const item of cs.items) {
          const idx = entries.findIndex((e) => e.columnId === item.columnId && e.studentId === item.studentId);
          if (!item.before.existed) {
            if (idx !== -1) entries.splice(idx, 1);
          } else if (idx !== -1) {
            entries[idx].score = item.before.score;
            entries[idx].status = item.before.status;
            entries[idx].note = item.before.note;
            entries[idx].updatedAt = now;
          } else {
            entries.push({
              id: `gbent-mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
              courseId,
              columnId: item.columnId,
              studentId: item.studentId,
              score: item.before.score,
              status: item.before.status,
              note: item.before.note,
              updatedAt: now,
            });
          }
        }
        cs.status = 'reverted';
        cs.revertedAt = now;
        cs.updatedAt = now;
        pushEvent(courseId, 'change_set.reverted', `Reverted "${cs.title}".`, cs.id);
        return {
          changeSet: { ...cs },
          entries: entries.filter((e) => e.courseId === courseId).map((e) => ({ ...e })),
        };
      });
    },
    listEvents(courseId, limit = 100) {
      return store.runQuery(() => ({
        events: mockEvents.filter((e) => e.courseId === courseId).slice(0, limit),
      }));
    },
  };
}
