import { ApiError, LessonPlansApi, LessonPlanUpsertInput } from '../types';
import type { LessonPlan, LessonPlanRevision } from '../../../types/lms';
import { MockStore } from './state';

export function createMockLessonPlansApi(store: MockStore): LessonPlansApi {
  const plans = new Map<string, LessonPlan>();
  const revisions = new Map<string, LessonPlanRevision[]>();

  const keyFor = (courseId: string, sectionId: string) => `${courseId}::${sectionId}`;

  return {
    listByCourse(courseId) {
      return store.runQuery(() => ({
        plans: Array.from(plans.values())
          .filter((p) => p.courseId === courseId)
          .sort((a, b) => a.week - b.week),
      }));
    },
    getRevisions(courseId, sectionId) {
      return store.runQuery(() => {
        const key = keyFor(courseId, sectionId);
        return {
          plan: plans.get(key) ? { ...plans.get(key)! } : null,
          revisions: (revisions.get(key) ?? []).map((r) => ({ ...r })),
        };
      });
    },
    save(courseId, sectionId, input: LessonPlanUpsertInput, requestId) {
      return store.runMutation('lessonPlans.save', requestId ?? `mock-lp-${Date.now()}`, () => {
        const key = keyFor(courseId, sectionId);
        const existing = plans.get(key);
        const now = new Date().toISOString();
        const nextRev = existing ? existing.currentRevision + 1 : 1;
        const plan: LessonPlan = {
          id: existing?.id ?? `lplan-mock-${Date.now().toString(36)}`,
          courseId,
          sectionId,
          title: input.title ?? '',
          week: input.week ?? 1,
          objectives: [...(input.objectives ?? [])],
          activities: (input.activities ?? []).map((a) => ({ ...a })),
          materials: [...(input.materials ?? [])],
          durationMinutes: input.durationMinutes ?? 90,
          outcomeCodes: [...(input.outcomeCodes ?? [])],
          currentRevision: nextRev,
          updatedById: store.currentUser?.id ?? null,
          updatedByName: store.currentUser?.name ?? 'Lecturer',
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        };
        plans.set(key, plan);
        const rev: LessonPlanRevision = {
          id: `lprev-mock-${Date.now().toString(36)}-${nextRev}`,
          lessonPlanId: plan.id,
          courseId,
          sectionId,
          revisionNumber: nextRev,
          snapshot: {
            title: plan.title,
            week: plan.week,
            objectives: [...plan.objectives],
            activities: plan.activities.map((a) => ({ ...a })),
            materials: [...plan.materials],
            durationMinutes: plan.durationMinutes,
            outcomeCodes: [...plan.outcomeCodes],
          },
          changeNote: input.changeNote ?? '',
          restoredFromRevision: null,
          createdById: store.currentUser?.id ?? null,
          createdByName: store.currentUser?.name ?? 'Lecturer',
          createdAt: now,
        };
        const list = revisions.get(key) ?? [];
        revisions.set(key, [rev, ...list]);
        return { plan: { ...plan }, revision: { ...rev } };
      });
    },
    restoreRevision(courseId, sectionId, revisionId, requestId) {
      return store.runMutation('lessonPlans.restore', requestId ?? `mock-lpr-${Date.now()}`, () => {
        const key = keyFor(courseId, sectionId);
        const existing = plans.get(key);
        const list = revisions.get(key) ?? [];
        const target = list.find((r) => r.id === revisionId);
        if (!existing || !target) {
          throw new ApiError({ code: 'NOT_FOUND', message: 'Revision not found.', status: 404 });
        }
        const now = new Date().toISOString();
        const nextRev = existing.currentRevision + 1;
        const plan: LessonPlan = {
          ...existing,
          ...target.snapshot,
          currentRevision: nextRev,
          updatedById: store.currentUser?.id ?? null,
          updatedByName: store.currentUser?.name ?? 'Lecturer',
          updatedAt: now,
        };
        plans.set(key, plan);
        const rev: LessonPlanRevision = {
          id: `lprev-mock-${Date.now().toString(36)}-${nextRev}`,
          lessonPlanId: plan.id,
          courseId,
          sectionId,
          revisionNumber: nextRev,
          snapshot: { ...target.snapshot },
          changeNote: `Restored from revision #${target.revisionNumber}`,
          restoredFromRevision: target.revisionNumber,
          createdById: store.currentUser?.id ?? null,
          createdByName: store.currentUser?.name ?? 'Lecturer',
          createdAt: now,
        };
        revisions.set(key, [rev, ...list]);
        return { plan: { ...plan }, revision: { ...rev } };
      });
    },
  };
}
