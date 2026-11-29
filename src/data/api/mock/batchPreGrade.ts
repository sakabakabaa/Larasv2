import { ApiError, type BatchPreGradeApi } from '../types';
import type {
  BatchAiAdminOverview,
  BatchAiJob,
  BatchAiLimitsConfig,
  BatchAiPreview,
  BatchAiSkipReason,
} from '../../../types/lms';
import {
  DEFAULT_BATCH_MODEL,
  DEFAULT_COURSE_DAILY_LIMIT,
  DEFAULT_LECTURER_DAILY_LIMIT,
  classifySubmissionEligibility,
  detectCourseLanguage,
  estimateBatchTokensAndCost,
  isHighConfidenceSuggestion,
} from '../../../shared/batchPreGrading';
import { MockStore } from './state';

function notFound(message: string): { ok: false; error: ApiError } {
  return {
    ok: false,
    error: new ApiError({ code: 'NOT_FOUND', status: 404, message }),
  };
}

export function createMockBatchPreGradeApi(store: MockStore): BatchPreGradeApi {
  const batches: BatchAiJob[] = [];
  let limitsConfig: BatchAiLimitsConfig = {
    defaultCourseDailyLimit: DEFAULT_COURSE_DAILY_LIMIT,
    defaultLecturerDailyLimit: DEFAULT_LECTURER_DAILY_LIMIT,
    overrides: [],
  };

  /** Predicate for students in the chosen class ('unassigned', a class id, or all when omitted). */
  const scopeFilter = (courseId: string, sectionId?: string | null) => (studentId: string) => {
    if (!sectionId) return true;
    const own = store.studentSectionByCourse.get(`${courseId}:${studentId}`) ?? null;
    return sectionId === 'unassigned' ? own === null : own === sectionId;
  };

  return {
    async preview(courseId, assignmentId, sectionId) {
      const course = store.workspace.courses.find((c) => c.id === courseId);
      const asg = store.workspace.assignments.find(
        (a) => a.id === assignmentId && a.courseId === courseId
      );
      if (!course || !asg) {
        return notFound('Assignment not found.');
      }
      const inScope = scopeFilter(courseId, sectionId);
      const subs = store.workspace.submissions.filter(
        (s) => s.assignmentId === assignmentId && inScope(s.studentId)
      );
      const sectionName = sectionId
        ? sectionId === 'unassigned'
          ? null
          : (store.courseSections.get(courseId)?.find((x) => x.id === sectionId)?.name ?? null)
        : undefined;
      const eligibleTexts: string[] = [];
      const skipBreakdown: Partial<Record<BatchAiSkipReason, number>> = {};
      let skippedCount = 0;
      for (const s of subs) {
        const res = classifySubmissionEligibility(asg, s);
        if (res.eligible) eligibleTexts.push(res.text);
        else {
          skippedCount += 1;
          skipBreakdown[res.reason] = (skipBreakdown[res.reason] ?? 0) + 1;
        }
      }
      const est = estimateBatchTokensAndCost({
        assignment: asg,
        eligibleTexts,
        model: DEFAULT_BATCH_MODEL,
      });
      const activeBatch =
        batches.find(
          (b) => b.assignmentId === assignmentId && (b.status === 'queued' || b.status === 'running')
        ) ?? null;

      const data: BatchAiPreview = {
        courseId,
        assignmentId,
        assignmentTitle: asg.title,
        courseCode: course.code,
        courseLanguage: detectCourseLanguage(course, asg),
        model: DEFAULT_BATCH_MODEL,
        eligibleCount: eligibleTexts.length,
        skippedCount,
        skipBreakdown,
        estimatedInputTokens: est.estimatedInputTokens,
        estimatedOutputTokens: est.estimatedOutputTokens,
        estimatedCostUsd: est.estimatedCostUsd,
        quota: {
          courseDailyLimit: limitsConfig.defaultCourseDailyLimit,
          courseUsedToday: 0,
          courseRemaining: limitsConfig.defaultCourseDailyLimit,
          lecturerDailyLimit: limitsConfig.defaultLecturerDailyLimit,
          lecturerUsedToday: 0,
          lecturerRemaining: limitsConfig.defaultLecturerDailyLimit,
          wouldExceedCourseLimit: false,
          wouldExceedLecturerLimit: false,
          blocked: false,
        },
        activeBatch,
        geminiConfigured: true,
        ...(sectionId ? { sectionId, sectionName } : {}),
      };
      return { ok: true, data };
    },
    async start(courseId, assignmentId) {
      const existing = batches.find(
        (b) => b.assignmentId === assignmentId && (b.status === 'queued' || b.status === 'running')
      );
      if (existing) {
        return { ok: true, data: { batch: existing, deduplicated: true } };
      }
      const job: BatchAiJob = {
        id: `aib-mock-${Date.now()}`,
        courseId,
        assignmentId,
        initiatedById: 'mock',
        initiatedByName: 'Lecturer',
        initiatorRole: 'dosen',
        model: DEFAULT_BATCH_MODEL,
        providerBatchName: `batches/mock-${Date.now()}`,
        status: 'queued',
        courseLanguage: 'id',
        totalItems: 0,
        eligibleCount: 0,
        skippedCount: 0,
        succeededCount: 0,
        failedCount: 0,
        flaggedCount: 0,
        skipBreakdown: {},
        estimatedInputTokens: 0,
        estimatedOutputTokens: 0,
        actualInputTokens: 0,
        actualOutputTokens: 0,
        estimatedCostUsd: 0,
        actualCostUsd: 0,
        errorMessage: null,
        parentBatchId: null,
        startedAt: new Date().toISOString(),
        completedAt: null,
        cancelledAt: null,
        items: [],
      };
      batches.unshift(job);
      return { ok: true, data: { batch: job, deduplicated: false } };
    },
    async listForAssignment(_courseId, assignmentId) {
      return { ok: true, data: { batches: batches.filter((b) => b.assignmentId === assignmentId) } };
    },
    async listAll() {
      return { ok: true, data: { batches: [...batches] } };
    },
    async getBatch(batchId) {
      const found = batches.find((b) => b.id === batchId);
      if (!found) {
        return notFound('Batch not found.');
      }
      return { ok: true, data: { batch: found } };
    },
    async cancelBatch(batchId) {
      const found = batches.find((b) => b.id === batchId);
      if (!found) {
        return notFound('Batch not found.');
      }
      found.status = 'cancelled';
      found.cancelledAt = new Date().toISOString();
      return { ok: true, data: { batch: found } };
    },
    async retryFailed(batchId) {
      const found = batches.find((b) => b.id === batchId);
      if (!found) {
        return notFound('Batch not found.');
      }
      return { ok: true, data: { batch: found, deduplicated: false } };
    },
    async acceptSuggestion(submissionId) {
      const sub = store.workspace.submissions.find((s) => s.id === submissionId);
      if (!sub || !sub.aiDraft) {
        return notFound('No AI suggestion found.');
      }
      sub.status = 'graded';
      sub.score = sub.aiDraft.suggestedScore;
      sub.feedback = sub.aiDraft.summaryFeedback;
      sub.released = false;
      sub.aiDraft = { ...sub.aiDraft, approved: true, reviewStatus: 'accepted' };
      return { ok: true, data: { submission: sub } };
    },
    async discardSuggestion(submissionId) {
      const sub = store.workspace.submissions.find((s) => s.id === submissionId);
      if (!sub) {
        return notFound('Submission not found.');
      }
      if (sub.aiDraft) {
        sub.aiDraft = { ...sub.aiDraft, approved: false, reviewStatus: 'discarded' };
      }
      return { ok: true, data: { submission: sub } };
    },
    async acceptAllHighConfidence(courseId, assignmentId, _requestId, sectionId) {
      const updated = [];
      let skippedCount = 0;
      const inScope = scopeFilter(courseId, sectionId);
      for (const sub of store.workspace.submissions.filter(
        (s) => s.assignmentId === assignmentId && inScope(s.studentId)
      )) {
        if (sub.status !== 'graded' && isHighConfidenceSuggestion(sub.aiDraft)) {
          sub.status = 'graded';
          sub.score = sub.aiDraft!.suggestedScore;
          sub.feedback = sub.aiDraft!.summaryFeedback;
          sub.released = false;
          sub.aiDraft = { ...sub.aiDraft!, approved: true, reviewStatus: 'accepted' };
          updated.push(sub);
        } else if (sub.aiDraft && sub.aiDraft.reviewStatus === 'pending') {
          skippedCount += 1;
        }
      }
      return {
        ok: true,
        data: { acceptedCount: updated.length, skippedCount, updatedSubmissions: updated },
      };
    },
    async getAdminOverview() {
      const overview: BatchAiAdminOverview = {
        limits: limitsConfig,
        totals: {
          batchCount: batches.length,
          totalItemsProcessed: batches.reduce((s, b) => s + b.totalItems, 0),
          totalInputTokens: batches.reduce((s, b) => s + b.actualInputTokens, 0),
          totalOutputTokens: batches.reduce((s, b) => s + b.actualOutputTokens, 0),
          totalEstimatedCostUsd: batches.reduce((s, b) => s + b.estimatedCostUsd, 0),
          totalActualCostUsd: batches.reduce((s, b) => s + b.actualCostUsd, 0),
        },
        recentBatches: [...batches],
        courses: store.workspace.courses.map((c) => ({ id: c.id, code: c.code, title: c.title })),
        lecturers: [],
      };
      return { ok: true, data: overview };
    },
    async updateAdminLimits(payload) {
      limitsConfig = {
        defaultCourseDailyLimit: payload.defaultCourseDailyLimit,
        defaultLecturerDailyLimit: payload.defaultLecturerDailyLimit,
        overrides: payload.overrides.map((ov, i) => ({
          id: `mock-ov-${i}`,
          scope: ov.scope,
          targetId: ov.targetId,
          targetLabel: ov.targetId,
          dailyItemLimit: ov.dailyItemLimit,
          updatedAt: new Date().toISOString(),
        })),
      };
      return { ok: true, data: { limits: limitsConfig } };
    },
  };
}
