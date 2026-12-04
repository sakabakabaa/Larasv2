import { ApiError, type GradingContextMatrixApi } from '../types';
import type {
  AdminAgreementReport,
  AssignmentGradingRule,
  ContextMatrixPayload,
  ContextSourceItem,
  CriterionAiTrace,
  GradingContextLink,
  GradingLecturerNotes,
  GradingStandard,
  MatrixApprovalStatus,
} from '../../../types/lms';
import { BUILTIN_CEFR_STANDARDS } from '../../../shared/cefrStandards';
import {
  DEFAULT_COURSE_CONFIDENCE_THRESHOLD,
  computeCriterionBudgets,
  computeMatrixConfigHash,
  estimateTokens,
  findUnassessedRpsOutcomes,
} from '../../../shared/gradingContextMatrix';
import { MockStore } from './state';

function notFound(message: string): { ok: false; error: ApiError } {
  return {
    ok: false,
    error: new ApiError({ code: 'NOT_FOUND', status: 404, message }),
  };
}

export function createMockGradingContextMatrixApi(store: MockStore): GradingContextMatrixApi {
  const customStandardsByCourse = new Map<string, GradingStandard[]>();
  const thresholdByCourse = new Map<string, number>();
  const stateByAssignment = new Map<
    string,
    {
      status: MatrixApprovalStatus;
      links: GradingContextLink[];
      rules: AssignmentGradingRule[];
      lecturerNotes: GradingLecturerNotes;
      confidenceThresholdOverride: number | null;
      approvedAt: string | null;
      approvedByName: string | null;
      proposedAt: string | null;
      proposedByModel: string | null;
    }
  >();

  function getStandards(courseId: string): GradingStandard[] {
    return [...BUILTIN_CEFR_STANDARDS, ...(customStandardsByCourse.get(courseId) ?? [])];
  }

  function buildPayload(courseId: string, assignmentId: string): ContextMatrixPayload | null {
    const course = store.workspace.courses.find((c) => c.id === courseId);
    const asg = store.workspace.assignments.find(
      (a) => a.id === assignmentId && a.courseId === courseId
    );
    if (!course || !asg) return null;

    if (!stateByAssignment.has(assignmentId)) {
      stateByAssignment.set(assignmentId, {
        status: 'draft',
        links: [],
        rules: [],
        lecturerNotes: { modelAnswer: '', sampleResponses: [], includeCommonErrors: true },
        confidenceThresholdOverride: null,
        approvedAt: null,
        approvedByName: null,
        proposedAt: null,
        proposedByModel: null,
      });
    }
    const st = stateByAssignment.get(assignmentId)!;
    const standards = getStandards(courseId);
    const sources: ContextSourceItem[] = [];
    const sourceTextById = new Map<string, string>();

    for (const o of course.cpmkOutcomes ?? []) {
      const content = `${o.code}: ${o.description}`;
      const id = `rps:cpmk:${o.code}`;
      sourceTextById.set(id, content);
      sources.push({
        id,
        sourceType: 'rps_outcome',
        code: o.code,
        title: o.code,
        subtitle: o.description,
        categoryGroup: 'outcomes',
        contentPreview: content.slice(0, 220),
        fullTextLength: content.length,
        estimatedTokens: estimateTokens(content),
      });
    }
    for (const s of course.subCpmkOutcomes ?? []) {
      const content = `${s.code}: ${s.description}`;
      const id = `rps:sub_cpmk:${s.code}`;
      sourceTextById.set(id, content);
      sources.push({
        id,
        sourceType: 'rps_outcome',
        code: s.code,
        title: s.code,
        subtitle: s.description,
        categoryGroup: 'outcomes',
        contentPreview: content.slice(0, 220),
        fullTextLength: content.length,
        estimatedTokens: estimateTokens(content),
      });
    }
    for (const f of store.workspace.files.filter((cf) => cf.courseId === courseId && !cf.trashed)) {
      const content = f.extractedText || f.name;
      const id = `file:${f.id}`;
      sourceTextById.set(id, content);
      sources.push({
        id,
        sourceType: 'course_material',
        code: f.kind.toUpperCase(),
        title: f.name,
        subtitle: f.size,
        categoryGroup: 'materials',
        contentPreview: content.slice(0, 220),
        fullTextLength: content.length,
        estimatedTokens: estimateTokens(content),
      });
    }
    for (const std of standards) {
      const content = `${std.title}\n${std.descriptionEn}\n${std.descriptors.join('\n')}`;
      const id = `std:${std.id}`;
      sourceTextById.set(id, content);
      sources.push({
        id,
        sourceType: 'standard',
        code: std.code,
        title: std.title,
        subtitle: std.descriptionEn,
        categoryGroup: 'standards',
        contentPreview: content.slice(0, 220),
        fullTextLength: content.length,
        estimatedTokens: estimateTokens(content),
        metadata: { level: std.level, skill: std.skill, category: std.category, isBuiltin: std.isBuiltin },
      });
    }
    if (st.lecturerNotes.modelAnswer.trim()) {
      const id = 'note:model_answer';
      sourceTextById.set(id, st.lecturerNotes.modelAnswer);
      sources.push({
        id,
        sourceType: 'lecturer_note',
        code: 'MODEL',
        title: 'Model Answer',
        categoryGroup: 'notes',
        contentPreview: st.lecturerNotes.modelAnswer.slice(0, 220),
        fullTextLength: st.lecturerNotes.modelAnswer.length,
        estimatedTokens: estimateTokens(st.lecturerNotes.modelAnswer),
      });
    }

    const courseDefault = thresholdByCourse.get(courseId) ?? DEFAULT_COURSE_CONFIDENCE_THRESHOLD;
    const effectiveThreshold = st.confidenceThresholdOverride ?? courseDefault;
    const configHash = computeMatrixConfigHash({
      status: st.status,
      effectiveConfidenceThreshold: effectiveThreshold,
      lecturerNotes: st.lecturerNotes,
      links: st.links,
      rules: st.rules,
      rubric: asg.rubric,
    });

    return {
      matrix: {
        id: `gcm-mock-${assignmentId}`,
        courseId,
        assignmentId,
        status: st.status,
        confidenceThresholdOverride: st.confidenceThresholdOverride,
        effectiveConfidenceThreshold: effectiveThreshold,
        courseDefaultConfidenceThreshold: courseDefault,
        lecturerNotes: st.lecturerNotes,
        configHash,
        approvedById: st.approvedAt ? 'mock' : null,
        approvedByName: st.approvedByName,
        approvedAt: st.approvedAt,
        proposedAt: st.proposedAt,
        proposedByModel: st.proposedByModel,
        updatedAt: new Date().toISOString(),
      },
      links: st.links,
      rules: st.rules,
      sources,
      standards,
      unassessedOutcomes: findUnassessedRpsOutcomes({
        cpmkOutcomes: course.cpmkOutcomes ?? [],
        subCpmkOutcomes: course.subCpmkOutcomes ?? [],
        links: st.links,
      }),
      criterionBudgets: computeCriterionBudgets({
        rubric: asg.rubric,
        links: st.links,
        sourceById: new Map(sources.map((s) => [s.id, s])),
      }),
      rubricHash: 'mock-rubric',
      activeProvider: {
        providerId: 'gemini-builtin',
        providerName: 'Google Gemini',
        providerKind: 'gemini-builtin',
        model: 'gemini-2.5-flash',
        supportsBatchApi: true,
        supportsCaching: true,
      },
    };
  }

  return {
    async get(courseId, assignmentId) {
      const payload = buildPayload(courseId, assignmentId);
      if (!payload) return notFound('Assignment not found.');
      return { ok: true, data: payload };
    },
    async save(courseId, assignmentId, input) {
      const payload = buildPayload(courseId, assignmentId);
      if (!payload) return notFound('Assignment not found.');
      const st = stateByAssignment.get(assignmentId)!;
      if (input.links) {
        st.links = input.links.map((l, idx) => ({ ...l, id: `gcl-mock-${idx}` }));
      }
      if (input.rules) {
        st.rules = input.rules.map((r, idx) => ({
          id: r.id || `agr-mock-${idx}`,
          ruleType: r.ruleType,
          criterionId: r.criterionId ?? null,
          enabled: r.enabled,
          label: r.label,
          params: r.params,
        }));
      }
      if (input.lecturerNotes) st.lecturerNotes = input.lecturerNotes;
      if (input.confidenceThresholdOverride !== undefined) {
        st.confidenceThresholdOverride = input.confidenceThresholdOverride;
      }
      st.status = 'draft';
      return { ok: true, data: buildPayload(courseId, assignmentId)! };
    },
    async propose(courseId, assignmentId) {
      const payload = buildPayload(courseId, assignmentId);
      if (!payload) return notFound('Assignment not found.');
      const st = stateByAssignment.get(assignmentId)!;
      st.status = 'proposed';
      st.proposedAt = new Date().toISOString();
      st.proposedByModel = 'deterministic-rps';
      return {
        ok: true,
        data: {
          payload: buildPayload(courseId, assignmentId)!,
          modelUsed: 'deterministic-rps',
          rationale: 'Proposed from RPS outcomes.',
        },
      };
    },
    async approve(courseId, assignmentId, mode) {
      const payload = buildPayload(courseId, assignmentId);
      if (!payload) return notFound('Assignment not found.');
      const st = stateByAssignment.get(assignmentId)!;
      st.status = mode === 'rubric_only' ? 'approved_rubric_only' : 'approved';
      st.approvedAt = new Date().toISOString();
      st.approvedByName = 'Lecturer';
      return { ok: true, data: buildPayload(courseId, assignmentId)! };
    },
    async listStandards(courseId) {
      return { ok: true, data: { standards: getStandards(courseId) } };
    },
    async createStandard(courseId, input) {
      const lines = input.descriptorsText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const std: GradingStandard = {
        id: `gst-mock-${Date.now()}`,
        courseId,
        isBuiltin: false,
        code: input.code || input.title.slice(0, 24),
        title: input.title,
        category: 'custom',
        level: input.level,
        skill: input.skill,
        descriptionEn: lines[0] ?? input.title,
        descriptionId: lines[0] ?? input.title,
        descriptors: lines,
        createdAt: new Date().toISOString(),
      };
      const prev = customStandardsByCourse.get(courseId) ?? [];
      customStandardsByCourse.set(courseId, [...prev, std]);
      return { ok: true, data: { standard: std } };
    },
    async deleteStandard(courseId, standardId) {
      const prev = customStandardsByCourse.get(courseId) ?? [];
      customStandardsByCourse.set(
        courseId,
        prev.filter((s) => s.id !== standardId)
      );
      return { ok: true, data: { deleted: true } };
    },
    async setCourseConfidenceThreshold(courseId, threshold) {
      thresholdByCourse.set(courseId, threshold);
      return { ok: true, data: { courseId, defaultConfidenceThreshold: threshold } };
    },
    async getSubmissionTraces() {
      return { ok: true, data: { traces: [] } };
    },
    async reviewCriterionTrace(submissionId, criterionId) {
      const trace: CriterionAiTrace = {
        id: `cat-mock-${criterionId}`,
        submissionId,
        assignmentId: '',
        courseId: '',
        criterionId,
        criterionTitle: criterionId,
        chosenLevel: 'Proficient',
        derivedPoints: 0,
        finalPoints: 0,
        maxPoints: 0,
        confidence: 80,
        oneLineReason: '',
        evidence: [],
        linkedSourceLabels: [],
        appliedRules: [],
        hardFlags: [],
        routingStatus: 'ai_suggested',
        routingReasons: [],
        secondPassRun: false,
        secondPassChosenLevel: null,
        secondPassAgreed: null,
        matrixConfigHash: '',
        rubricHash: '',
        isStale: false,
        reviewStatus: 'accepted',
        createdAt: new Date().toISOString(),
      };
      return { ok: true, data: { trace, submission: null } };
    },
    async getAdminAgreementReport() {
      const report: AdminAgreementReport = {
        totals: {
          totalReviews: 0,
          acceptedCount: 0,
          editedCount: 0,
          discardedCount: 0,
          exactAgreementRate: 0,
        },
        courses: store.workspace.courses.map((c) => ({
          courseId: c.id,
          courseCode: c.code,
          courseTitle: c.title,
          defaultConfidenceThreshold:
            thresholdByCourse.get(c.id) ?? DEFAULT_COURSE_CONFIDENCE_THRESHOLD,
          totalReviews: 0,
          acceptedCount: 0,
          editedCount: 0,
          discardedCount: 0,
          exactAgreementRate: 0,
          avgConfidenceMatched: null,
          avgConfidenceEdited: null,
          recommendedThreshold: DEFAULT_COURSE_CONFIDENCE_THRESHOLD,
        })),
        recentEvents: [],
      };
      return { ok: true, data: report };
    },
    async getLecturerAgreementReport(courseId) {
      const scopedCourses = courseId
        ? store.workspace.courses.filter((c) => c.id === courseId)
        : store.workspace.courses;
      const report: AdminAgreementReport = {
        totals: {
          totalReviews: 0,
          acceptedCount: 0,
          editedCount: 0,
          discardedCount: 0,
          exactAgreementRate: 0,
        },
        courses: scopedCourses.map((c) => ({
          courseId: c.id,
          courseCode: c.code,
          courseTitle: c.title,
          defaultConfidenceThreshold:
            thresholdByCourse.get(c.id) ?? DEFAULT_COURSE_CONFIDENCE_THRESHOLD,
          totalReviews: 0,
          acceptedCount: 0,
          editedCount: 0,
          discardedCount: 0,
          exactAgreementRate: 0,
          avgConfidenceMatched: null,
          avgConfidenceEdited: null,
          recommendedThreshold: DEFAULT_COURSE_CONFIDENCE_THRESHOLD,
        })),
        recentEvents: [],
      };
      return { ok: true, data: report };
    },
  };
}
