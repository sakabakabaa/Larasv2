import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  aiAgreementEvents,
  assignmentGradingRules,
  assignments,
  courseFiles,
  courseGradingSettings,
  courses,
  criterionAiTraces,
  gradingContextLinks,
  gradingContextMatrices,
  gradingStandards,
  submissions,
} from '../db/schema.ts';
import type {
  AdminAgreementReport,
  AdminCourseAgreementRow,
  Assignment,
  AssignmentGradingRule,
  ContextLinkRole,
  ContextMaterialScope,
  ContextMatrixPayload,
  ContextSourceItem,
  ContextSourceType,
  Course,
  CriterionAiTrace,
  CriterionAppliedRule,
  CriterionEvidenceQuote,
  CriterionTraceReviewStatus,
  GradingContextLink,
  GradingContextMatrix,
  GradingHardFlag,
  GradingLecturerNotes,
  GradingRouteBucket,
  GradingStandard,
  MatrixApprovalStatus,
} from '../../src/types/lms.ts';
import {
  BUILTIN_CEFR_STANDARDS,
  formatStandardContextText,
} from '../../src/shared/cefrStandards.ts';
import {
  DEFAULT_COURSE_CONFIDENCE_THRESHOLD,
  buildStudentJudgedAgainstMap,
  computeCriterionBudgets,
  computeMatrixConfigHash,
  estimateTokens,
  extractScopedMaterialExcerpt,
  findUnassessedRpsOutcomes,
  resolveRubricLevel,
} from '../../src/shared/gradingContextMatrix.ts';
import { computeRubricHash } from '../../src/shared/gradingRules.ts';
import { resolveAiRoute } from '../ai/routingResolver.ts';
import { getAiSettingsState } from './aiSettingsRepo.ts';
import { appendAudit } from './auditRepo.ts';
import * as coursesRepo from './coursesRepo.ts';
import * as assignmentsRepo from './assignmentsRepo.ts';
import * as submissionsRepo from './submissionsRepo.ts';

export interface MatrixActor {
  id: string;
  name: string;
  role: string;
}

const DEFAULT_LECTURER_NOTES: GradingLecturerNotes = {
  modelAnswer: '',
  sampleResponses: [],
  includeCommonErrors: true,
};

function normalizeLecturerNotes(raw: unknown): GradingLecturerNotes {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_LECTURER_NOTES, sampleResponses: [] };
  const rec = raw as Record<string, unknown>;
  const modelAnswer = typeof rec.modelAnswer === 'string' ? rec.modelAnswer : '';
  const includeCommonErrors = rec.includeCommonErrors !== false;
  const sampleResponses = Array.isArray(rec.sampleResponses)
    ? rec.sampleResponses
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s, idx) => ({
          id: typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `sample-${idx + 1}`,
          label: typeof s.label === 'string' ? s.label.trim().slice(0, 120) : `Sample ${idx + 1}`,
          levelLabel: typeof s.levelLabel === 'string' ? s.levelLabel.trim().slice(0, 80) : undefined,
          text: typeof s.text === 'string' ? s.text.slice(0, 8000) : '',
        }))
        .slice(0, 10)
    : [];
  return { modelAnswer: modelAnswer.slice(0, 12_000), sampleResponses, includeCommonErrors };
}

export async function resolveActiveGradingProvider(): Promise<
  ContextMatrixPayload['activeProvider']
> {
  const { providers, routing, defaultProviderId } = await getAiSettingsState();
  const activeProviders = providers.filter((p) => p.active !== false);
  const route = routing.gradingDraft;
  const choice = resolveAiRoute({
    featureChoice: route,
    providers: activeProviders.map((p) => ({
      id: p.id,
      model: p.model,
      isDefault: p.id === defaultProviderId,
      incompatible: p.kind === 'codex',
    })),
    deploymentDefault: { id: 'builtin-gemini', model: 'gemini-4-hydrogen' },
  });

  if ('error' in choice) {
    return {
      providerId: 'builtin-gemini',
      providerName: 'Google Gemini (Built-in)',
      providerKind: 'gemini-builtin',
      model: 'gemini-4-hydrogen',
      supportsBatchApi: true,
      supportsCaching: true,
    };
  }

  const provider = activeProviders.find((p) => p.id === choice.providerId) ?? activeProviders[0];
  const kind = (provider?.kind ?? 'gemini-builtin') as 'gemini-builtin' | 'openai-compatible' | 'codex';
  const isGemini = kind === 'gemini-builtin';
  return {
    providerId: provider?.id ?? choice.providerId,
    providerName: provider?.name ?? 'Google Gemini',
    providerKind: kind,
    model: choice.model || provider?.model || 'gemini-4-hydrogen',
    supportsBatchApi: isGemini,
    supportsCaching: isGemini,
  };
}

export async function getCourseConfidenceThreshold(courseId: string): Promise<number> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(courseGradingSettings)
    .where(eq(courseGradingSettings.courseId, courseId))
    .limit(1);
  return row ? row.defaultConfidenceThreshold : DEFAULT_COURSE_CONFIDENCE_THRESHOLD;
}

export async function setCourseConfidenceThreshold(
  courseId: string,
  threshold: number,
  actor: MatrixActor
): Promise<number> {
  const db = await getDb();
  const clean = Math.max(0, Math.min(100, Math.round(threshold)));
  const now = new Date();

  const [existing] = await db
    .select()
    .from(courseGradingSettings)
    .where(eq(courseGradingSettings.courseId, courseId))
    .limit(1);

  if (existing) {
    await db
      .update(courseGradingSettings)
      .set({
        defaultConfidenceThreshold: clean,
        updatedById: actor.id,
        updatedByName: actor.name,
        updatedAt: now,
      })
      .where(eq(courseGradingSettings.courseId, courseId));
  } else {
    await db.insert(courseGradingSettings).values({
      courseId,
      defaultConfidenceThreshold: clean,
      updatedById: actor.id,
      updatedByName: actor.name,
      createdAt: now,
      updatedAt: now,
    });
  }

  // Recompute config hashes for matrices in this course that inherit the course default
  const courseMatrices = await db
    .select()
    .from(gradingContextMatrices)
    .where(eq(gradingContextMatrices.courseId, courseId));

  for (const m of courseMatrices) {
    if (m.confidenceThresholdOverride === null) {
      await recomputeAndPersistMatrixHash(m.assignmentId);
    }
  }

  await appendAudit({
    category: 'ai',
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'Updated Course AI Confidence Threshold',
    target: courseId,
    targetId: courseId,
    courseId,
    details: `Course default AI confidence threshold set to ${clean}%.`,
  });

  return clean;
}

export async function listGradingStandardsForCourse(courseId: string): Promise<GradingStandard[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(gradingStandards)
    .where(or(eq(gradingStandards.courseId, courseId), isNull(gradingStandards.courseId)))
    .orderBy(desc(gradingStandards.createdAt));

  const custom: GradingStandard[] = rows.map((r) => ({
    id: r.id,
    courseId: r.courseId,
    isBuiltin: false,
    code: r.code,
    title: r.title,
    titleId: r.titleId ?? undefined,
    category: (r.category as 'cefr' | 'custom') || 'custom',
    level: r.level ?? undefined,
    skill: r.skill ?? undefined,
    descriptionEn: r.descriptionEn,
    descriptionId: r.descriptionId,
    descriptors: Array.isArray(r.descriptors) ? (r.descriptors as string[]) : [],
    descriptorsId: Array.isArray(r.descriptorsId) ? (r.descriptorsId as string[]) : [],
    createdByName: r.createdByName,
    createdAt: r.createdAt.toISOString(),
  }));

  return [...BUILTIN_CEFR_STANDARDS, ...custom];
}

export async function createCustomStandard(params: {
  courseId: string;
  code: string;
  title: string;
  titleId?: string;
  level?: string;
  skill?: string;
  descriptionEn: string;
  descriptionId?: string;
  descriptors: string[];
  actor: MatrixActor;
}): Promise<GradingStandard> {
  const db = await getDb();
  const id = `std-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const now = new Date();
  const cleanDescriptors = params.descriptors.map((d) => d.trim()).filter(Boolean).slice(0, 20);

  await db.insert(gradingStandards).values({
    id,
    courseId: params.courseId,
    code: params.code.trim().slice(0, 40),
    title: params.title.trim().slice(0, 140),
    titleId: params.titleId?.trim().slice(0, 140) || params.title.trim().slice(0, 140),
    category: 'custom',
    level: params.level?.trim().slice(0, 30) || null,
    skill: params.skill?.trim().slice(0, 30) || null,
    descriptionEn: params.descriptionEn.trim().slice(0, 2000),
    descriptionId: (params.descriptionId?.trim() || params.descriptionEn.trim()).slice(0, 2000),
    descriptors: cleanDescriptors,
    descriptorsId: cleanDescriptors,
    createdById: params.actor.id,
    createdByName: params.actor.name,
    createdAt: now,
    updatedAt: now,
  });

  await appendAudit({
    category: 'ai',
    actorId: params.actor.id,
    actorName: params.actor.name,
    actorRole: params.actor.role,
    action: 'Uploaded Custom Grading Standard',
    target: `${params.code.trim()} — ${params.title.trim()}`,
    targetId: id,
    courseId: params.courseId,
    details: `Custom standard with ${cleanDescriptors.length} descriptor(s) added.`,
  });

  return {
    id,
    courseId: params.courseId,
    isBuiltin: false,
    code: params.code.trim().slice(0, 40),
    title: params.title.trim().slice(0, 140),
    titleId: params.titleId?.trim().slice(0, 140) || params.title.trim().slice(0, 140),
    category: 'custom',
    level: params.level?.trim() || undefined,
    skill: params.skill?.trim() || undefined,
    descriptionEn: params.descriptionEn.trim().slice(0, 2000),
    descriptionId: (params.descriptionId?.trim() || params.descriptionEn.trim()).slice(0, 2000),
    descriptors: cleanDescriptors,
    descriptorsId: cleanDescriptors,
    createdByName: params.actor.name,
    createdAt: now.toISOString(),
  };
}

export async function deleteCustomStandard(
  courseId: string,
  standardId: string,
  actor: MatrixActor
): Promise<boolean> {
  const db = await getDb();
  const [existing] = await db
    .select()
    .from(gradingStandards)
    .where(and(eq(gradingStandards.id, standardId), eq(gradingStandards.courseId, courseId)))
    .limit(1);
  if (!existing) return false;

  await db.delete(gradingStandards).where(eq(gradingStandards.id, standardId));
  await db
    .delete(gradingContextLinks)
    .where(
      and(
        eq(gradingContextLinks.sourceType, 'standard'),
        eq(gradingContextLinks.sourceId, `std:${standardId}`)
      )
    );

  await appendAudit({
    category: 'ai',
    actorId: actor.id,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'Deleted Custom Grading Standard',
    target: existing.title,
    targetId: standardId,
    courseId,
    details: `Deleted custom grading standard ${existing.code}.`,
  });
  return true;
}

export interface SourceFullTextBundle {
  sources: ContextSourceItem[];
  fullTextById: Map<string, string>;
  labelById: Map<string, string>;
}

export async function buildCourseAssignmentSources(params: {
  course: Course;
  assignment: Assignment;
  lecturerNotes: GradingLecturerNotes;
  standards: GradingStandard[];
}): Promise<SourceFullTextBundle> {
  const db = await getDb();
  const files = await db
    .select()
    .from(courseFiles)
    .where(and(eq(courseFiles.courseId, params.course.id), eq(courseFiles.trashed, false)));

  const sources: ContextSourceItem[] = [];
  const fullTextById = new Map<string, string>();
  const labelById = new Map<string, string>();

  // 1. RPS Course Outcomes (CPMK & Sub-CPMK)
  for (const cpmk of params.course.cpmkOutcomes ?? []) {
    const id = `rps:cpmk:${cpmk.code}`;
    const fullText = [
      `${cpmk.code} (CPL ${cpmk.cplCode}): ${cpmk.description}`,
      cpmk.criteria ? `Achievement criteria: ${cpmk.criteria}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    sources.push({
      id,
      sourceType: 'rps_outcome',
      code: cpmk.code,
      title: cpmk.code,
      subtitle: cpmk.description,
      categoryGroup: 'outcomes',
      contentPreview: fullText.slice(0, 260),
      fullTextLength: fullText.length,
      estimatedTokens: estimateTokens(fullText),
      metadata: { kind: 'cpmk', cplCode: cpmk.cplCode },
    });
    fullTextById.set(id, fullText);
    labelById.set(id, cpmk.code);
  }

  for (const sub of params.course.subCpmkOutcomes ?? []) {
    const id = `rps:sub_cpmk:${sub.code}`;
    const fullText = `${sub.code} (${sub.cpmkCode}): ${sub.description}`;
    sources.push({
      id,
      sourceType: 'rps_outcome',
      code: sub.code,
      title: sub.code,
      subtitle: sub.description,
      categoryGroup: 'outcomes',
      contentPreview: fullText.slice(0, 260),
      fullTextLength: fullText.length,
      estimatedTokens: estimateTokens(fullText),
      metadata: { kind: 'sub_cpmk', cpmkCode: sub.cpmkCode },
    });
    fullTextById.set(id, fullText);
    labelById.set(id, sub.code);
  }

  // 2. Course Materials (Files)
  for (const f of files) {
    const id = `file:${f.id}`;
    const tags = Array.isArray(f.tags) ? (f.tags as string[]) : [];
    const text = (f.extractedText ?? '').trim() || `Course file: ${f.name} (${f.kind})`;
    sources.push({
      id,
      sourceType: 'course_material',
      code: f.kind.toUpperCase(),
      title: f.name,
      subtitle: tags.length > 0 ? tags.join(', ') : f.size,
      categoryGroup: 'materials',
      contentPreview: text.slice(0, 260),
      fullTextLength: text.length,
      estimatedTokens: estimateTokens(text),
      tags,
      metadata: { fileId: f.id, kind: f.kind, size: f.size },
    });
    fullTextById.set(id, text);
    labelById.set(id, f.name);
  }

  // Also include assignment reference attachments as course materials if present
  for (const att of params.assignment.attachments ?? []) {
    const id = `att:${att.id}`;
    const text = (att.content ?? '').trim() || att.name;
    sources.push({
      id,
      sourceType: 'course_material',
      code: att.type.toUpperCase(),
      title: att.name,
      subtitle: att.size,
      categoryGroup: 'materials',
      contentPreview: text.slice(0, 260),
      fullTextLength: text.length,
      estimatedTokens: estimateTokens(text),
      metadata: { attachmentId: att.id },
    });
    fullTextById.set(id, text);
    labelById.set(id, att.name);
  }

  // 3. Standards (Built-in CEFR A1-C2 × 4 skills + Lecturer-uploaded custom standards)
  for (const std of params.standards) {
    const id = `std:${std.id}`;
    const fullText = formatStandardContextText(std, 'en');
    sources.push({
      id,
      sourceType: 'standard',
      code: std.code,
      title: std.title,
      subtitle: std.descriptionEn,
      categoryGroup: 'standards',
      contentPreview: fullText.slice(0, 260),
      fullTextLength: fullText.length,
      estimatedTokens: estimateTokens(fullText),
      metadata: {
        standardId: std.id,
        isBuiltin: std.isBuiltin,
        category: std.category,
        level: std.level,
        skill: std.skill,
        titleId: std.titleId,
        descriptionId: std.descriptionId,
      },
    });
    fullTextById.set(id, fullText);
    labelById.set(id, std.code);
  }

  // 4. Lecturer Notes (Model answer, Sample responses, Common errors list)
  const modelText = params.lecturerNotes.modelAnswer.trim();
  sources.push({
    id: 'note:model_answer',
    sourceType: 'lecturer_note',
    code: 'MODEL',
    title: 'Model Answer',
    subtitle: modelText ? `${modelText.length} chars` : 'Not added yet',
    categoryGroup: 'notes',
    contentPreview: modelText.slice(0, 260),
    fullTextLength: modelText.length,
    estimatedTokens: estimateTokens(modelText),
    metadata: { noteKind: 'model_answer' },
  });
  fullTextById.set('note:model_answer', modelText);
  labelById.set('note:model_answer', 'Model Answer');

  const samplesText = params.lecturerNotes.sampleResponses
    .map(
      (s) =>
        `Sample (${s.label}${s.levelLabel ? ` — ${s.levelLabel}` : ''}):\n${s.text}`
    )
    .join('\n\n');
  sources.push({
    id: 'note:sample_responses',
    sourceType: 'lecturer_note',
    code: 'SAMPLES',
    title: 'Sample Responses',
    subtitle:
      params.lecturerNotes.sampleResponses.length > 0
        ? `${params.lecturerNotes.sampleResponses.length} sample(s)`
        : 'Not added yet',
    categoryGroup: 'notes',
    contentPreview: samplesText.slice(0, 260),
    fullTextLength: samplesText.length,
    estimatedTokens: estimateTokens(samplesText),
    metadata: {
      noteKind: 'sample_responses',
      count: params.lecturerNotes.sampleResponses.length,
    },
  });
  fullTextById.set('note:sample_responses', samplesText);
  labelById.set('note:sample_responses', 'Sample Responses');

  const commonErrors = Array.isArray(params.assignment.commonErrors)
    ? params.assignment.commonErrors
    : [];
  const commonErrorsText = commonErrors.map((e, i) => `${i + 1}. ${e}`).join('\n');
  sources.push({
    id: 'note:common_errors',
    sourceType: 'lecturer_note',
    code: 'ERRORS',
    title: 'Common Errors List',
    subtitle:
      commonErrors.length > 0 ? `${commonErrors.length} common error(s)` : 'No common errors listed',
    categoryGroup: 'notes',
    contentPreview: commonErrorsText.slice(0, 260),
    fullTextLength: commonErrorsText.length,
    estimatedTokens: estimateTokens(commonErrorsText),
    metadata: { noteKind: 'common_errors', count: commonErrors.length },
  });
  fullTextById.set('note:common_errors', commonErrorsText);
  labelById.set('note:common_errors', 'Common Errors');

  return { sources, fullTextById, labelById };
}

async function ensureMatrixRow(courseId: string, assignmentId: string) {
  const db = await getDb();
  const [existing] = await db
    .select()
    .from(gradingContextMatrices)
    .where(eq(gradingContextMatrices.assignmentId, assignmentId))
    .limit(1);
  if (existing) return existing;

  const id = `gcm-${assignmentId}`;
  const now = new Date();
  await db
    .insert(gradingContextMatrices)
    .values({
      id,
      courseId,
      assignmentId,
      status: 'draft',
      confidenceThresholdOverride: null,
      lecturerNotes: DEFAULT_LECTURER_NOTES,
      configHash: '',
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();

  const [created] = await db
    .select()
    .from(gradingContextMatrices)
    .where(eq(gradingContextMatrices.assignmentId, assignmentId))
    .limit(1);
  return created!;
}

export async function recomputeAndPersistMatrixHash(assignmentId: string): Promise<string> {
  const db = await getDb();
  const [matrixRow] = await db
    .select()
    .from(gradingContextMatrices)
    .where(eq(gradingContextMatrices.assignmentId, assignmentId))
    .limit(1);
  if (!matrixRow) return '';

  const assignment = await assignmentsRepo.findAssignmentById(assignmentId);
  if (!assignment) return matrixRow.configHash;

  const [linksRows, rulesRows, courseThreshold] = await Promise.all([
    db
      .select()
      .from(gradingContextLinks)
      .where(eq(gradingContextLinks.matrixId, matrixRow.id)),
    db
      .select()
      .from(assignmentGradingRules)
      .where(eq(assignmentGradingRules.assignmentId, assignmentId)),
    getCourseConfidenceThreshold(matrixRow.courseId),
  ]);

  const effectiveThreshold =
    matrixRow.confidenceThresholdOverride !== null
      ? matrixRow.confidenceThresholdOverride
      : courseThreshold;

  const hash = computeMatrixConfigHash({
    status: matrixRow.status,
    effectiveConfidenceThreshold: effectiveThreshold,
    lecturerNotes: normalizeLecturerNotes(matrixRow.lecturerNotes),
    links: linksRows.map((l) => ({
      criterionId: l.criterionId,
      sourceType: l.sourceType as ContextSourceType,
      sourceId: l.sourceId,
      role: l.role as ContextLinkRole,
      scope: (l.scope as ContextMaterialScope | null) ?? null,
    })),
    rules: rulesRows.map((r) => ({
      ruleType: r.ruleType as AssignmentGradingRule['ruleType'],
      criterionId: r.criterionId,
      enabled: r.enabled,
      params: (r.params as AssignmentGradingRule['params']) ?? {},
    })),
    rubric: assignment.rubric ?? [],
  });

  if (hash !== matrixRow.configHash) {
    await db
      .update(gradingContextMatrices)
      .set({ configHash: hash, updatedAt: new Date() })
      .where(eq(gradingContextMatrices.id, matrixRow.id));
  }
  return hash;
}

export async function getHydratedContextMatrix(
  courseId: string,
  assignmentId: string
): Promise<ContextMatrixPayload> {
  const db = await getDb();
  const [courseRow, assignment] = await Promise.all([
    coursesRepo.findCourseRowById(courseId),
    assignmentsRepo.findAssignmentById(assignmentId),
  ]);
  const course = courseRow ? coursesRepo.mapCourseRow(courseRow, 0) : null;

  if (!course) throw Object.assign(new Error('Course not found.'), { status: 404 });
  if (!assignment || assignment.courseId !== courseId) {
    throw Object.assign(new Error('Assignment not found in this course.'), { status: 404 });
  }

  const matrixRow = await ensureMatrixRow(courseId, assignmentId);
  const [linksRows, rulesRows, standards, courseThreshold, activeProvider] = await Promise.all([
    db
      .select()
      .from(gradingContextLinks)
      .where(eq(gradingContextLinks.matrixId, matrixRow.id)),
    db
      .select()
      .from(assignmentGradingRules)
      .where(eq(assignmentGradingRules.assignmentId, assignmentId))
      .orderBy(assignmentGradingRules.sortOrder),
    listGradingStandardsForCourse(courseId),
    getCourseConfidenceThreshold(courseId),
    resolveActiveGradingProvider(),
  ]);

  const lecturerNotes = normalizeLecturerNotes(matrixRow.lecturerNotes);
  const { sources, fullTextById } = await buildCourseAssignmentSources({
    course,
    assignment,
    lecturerNotes,
    standards,
  });

  const sourceById = new Map(sources.map((s) => [s.id, s]));

  const links: GradingContextLink[] = linksRows.map((l) => {
    const scope = (l.scope as ContextMaterialScope | null) ?? null;
    const rawText = fullTextById.get(l.sourceId) ?? '';
    const scopedText =
      l.sourceType === 'course_material'
        ? extractScopedMaterialExcerpt(rawText, scope)
        : rawText;
    return {
      id: l.id,
      matrixId: l.matrixId,
      criterionId: l.criterionId,
      sourceType: l.sourceType as ContextSourceType,
      sourceId: l.sourceId,
      role: l.role as ContextLinkRole,
      scope,
      estimatedTokens: estimateTokens(scopedText),
    };
  });

  const rules: AssignmentGradingRule[] = rulesRows.map((r) => ({
    id: r.id,
    assignmentId: r.assignmentId,
    ruleType: r.ruleType as AssignmentGradingRule['ruleType'],
    criterionId: r.criterionId,
    enabled: r.enabled,
    label: r.label,
    params: (r.params as AssignmentGradingRule['params']) ?? {},
  }));

  const effectiveConfidenceThreshold =
    matrixRow.confidenceThresholdOverride !== null
      ? matrixRow.confidenceThresholdOverride
      : courseThreshold;

  const configHash = computeMatrixConfigHash({
    status: matrixRow.status,
    effectiveConfidenceThreshold,
    lecturerNotes,
    links,
    rules,
    rubric: assignment.rubric ?? [],
  });

  if (configHash !== matrixRow.configHash) {
    await db
      .update(gradingContextMatrices)
      .set({ configHash, updatedAt: new Date() })
      .where(eq(gradingContextMatrices.id, matrixRow.id));
  }

  const criterionBudgets = computeCriterionBudgets({
    rubric: assignment.rubric ?? [],
    links,
    sourceById,
  });

  const unassessedOutcomes = findUnassessedRpsOutcomes({
    cpmkOutcomes: course.cpmkOutcomes ?? [],
    subCpmkOutcomes: course.subCpmkOutcomes ?? [],
    links,
  });

  const matrix: GradingContextMatrix = {
    id: matrixRow.id,
    courseId: matrixRow.courseId,
    assignmentId: matrixRow.assignmentId,
    status: matrixRow.status as MatrixApprovalStatus,
    confidenceThresholdOverride: matrixRow.confidenceThresholdOverride,
    effectiveConfidenceThreshold,
    courseDefaultConfidenceThreshold: courseThreshold,
    lecturerNotes,
    configHash,
    approvedById: matrixRow.approvedById,
    approvedByName: matrixRow.approvedByName,
    approvedAt: matrixRow.approvedAt ? matrixRow.approvedAt.toISOString() : null,
    proposedAt: matrixRow.proposedAt ? matrixRow.proposedAt.toISOString() : null,
    proposedByModel: matrixRow.proposedByModel,
    updatedAt: matrixRow.updatedAt.toISOString(),
  };

  return {
    matrix,
    links,
    rules,
    sources,
    standards,
    unassessedOutcomes,
    criterionBudgets,
    rubricHash: computeRubricHash(assignment.rubric ?? []),
    activeProvider,
  };
}

export async function saveContextMatrix(params: {
  courseId: string;
  assignmentId: string;
  links?: Array<{
    criterionId: string;
    sourceType: ContextSourceType;
    sourceId: string;
    role: ContextLinkRole;
    scope?: ContextMaterialScope | null;
  }>;
  rules?: Array<{
    id?: string;
    ruleType: AssignmentGradingRule['ruleType'];
    criterionId?: string | null;
    enabled: boolean;
    label: string;
    params: AssignmentGradingRule['params'];
  }>;
  lecturerNotes?: GradingLecturerNotes;
  confidenceThresholdOverride?: number | null;
  statusOverride?: MatrixApprovalStatus;
  proposedByModel?: string | null;
  actor: MatrixActor;
}): Promise<ContextMatrixPayload> {
  const db = await getDb();
  const [courseRow, assignment] = await Promise.all([
    coursesRepo.findCourseRowById(params.courseId),
    assignmentsRepo.findAssignmentById(params.assignmentId),
  ]);
  const course = courseRow ? coursesRepo.mapCourseRow(courseRow, 0) : null;
  if (!course) throw Object.assign(new Error('Course not found.'), { status: 404 });
  if (!assignment || assignment.courseId !== params.courseId) {
    throw Object.assign(new Error('Assignment not found in this course.'), { status: 404 });
  }

  const matrixRow = await ensureMatrixRow(params.courseId, params.assignmentId);
  const now = new Date();
  const validCriterionIds = new Set((assignment.rubric ?? []).map((c) => c.id));

  // Replace links if provided
  if (Array.isArray(params.links)) {
    await db
      .delete(gradingContextLinks)
      .where(eq(gradingContextLinks.matrixId, matrixRow.id));

    const seenPairs = new Set<string>();
    const toInsert = [];
    for (const item of params.links) {
      if (!validCriterionIds.has(item.criterionId)) continue;
      const pairKey = `${item.criterionId}::${item.sourceId}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      toInsert.push({
        id: `gcl-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        matrixId: matrixRow.id,
        assignmentId: params.assignmentId,
        criterionId: item.criterionId,
        sourceType: item.sourceType,
        sourceId: item.sourceId,
        role: item.role,
        scope: item.scope ?? null,
        estimatedTokens: 0,
        createdAt: now,
        updatedAt: now,
      });
    }
    if (toInsert.length > 0) {
      await db.insert(gradingContextLinks).values(toInsert);
    }
  }

  // Replace structured rules if provided
  if (Array.isArray(params.rules)) {
    await db
      .delete(assignmentGradingRules)
      .where(eq(assignmentGradingRules.assignmentId, params.assignmentId));

    const ruleRows = params.rules.slice(0, 30).map((r, idx) => ({
      id: r.id && r.id.startsWith('agr-') ? r.id : `agr-${Date.now()}-${idx}-${crypto.randomBytes(2).toString('hex')}`,
      assignmentId: params.assignmentId,
      ruleType: r.ruleType,
      criterionId: r.criterionId && validCriterionIds.has(r.criterionId) ? r.criterionId : null,
      enabled: Boolean(r.enabled),
      label: (r.label || r.ruleType).trim().slice(0, 140),
      params: r.params ?? {},
      sortOrder: idx,
      createdAt: now,
      updatedAt: now,
    }));
    if (ruleRows.length > 0) {
      await db.insert(assignmentGradingRules).values(ruleRows);
    }
  }

  const nextNotes =
    params.lecturerNotes !== undefined
      ? normalizeLecturerNotes(params.lecturerNotes)
      : normalizeLecturerNotes(matrixRow.lecturerNotes);

  const nextThreshold =
    params.confidenceThresholdOverride === undefined
      ? matrixRow.confidenceThresholdOverride
      : params.confidenceThresholdOverride === null
      ? null
      : Math.max(0, Math.min(100, Math.round(params.confidenceThresholdOverride)));

  let nextStatus = params.statusOverride ?? (matrixRow.status as MatrixApprovalStatus);
  // If lecturer had approved rubric-only and now adds linked context sources, require re-approval
  if (
    !params.statusOverride &&
    matrixRow.status === 'approved_rubric_only' &&
    Array.isArray(params.links) &&
    params.links.length > 0
  ) {
    nextStatus = 'draft';
  }

  await db
    .update(gradingContextMatrices)
    .set({
      lecturerNotes: nextNotes,
      confidenceThresholdOverride: nextThreshold,
      status: nextStatus,
      ...(params.statusOverride === 'proposed'
        ? {
            proposedAt: now,
            proposedByModel: params.proposedByModel ?? null,
          }
        : {}),
      updatedAt: now,
    })
    .where(eq(gradingContextMatrices.id, matrixRow.id));

  await recomputeAndPersistMatrixHash(params.assignmentId);

  await appendAudit({
    category: 'ai',
    actorId: params.actor.id,
    actorName: params.actor.name,
    actorRole: params.actor.role,
    action:
      params.statusOverride === 'proposed'
        ? 'Proposed Grading Context Matrix from RPS'
        : 'Updated Grading Context Matrix',
    target: assignment.title,
    targetId: params.assignmentId,
    courseId: params.courseId,
    details: `Saved context matrix (${params.links?.length ?? 'unchanged'} links, ${params.rules?.length ?? 'unchanged'} rules, status: ${nextStatus}).`,
  });

  return getHydratedContextMatrix(params.courseId, params.assignmentId);
}

export async function approveContextMatrix(params: {
  courseId: string;
  assignmentId: string;
  mode: 'matrix' | 'rubric_only';
  actor: MatrixActor;
}): Promise<ContextMatrixPayload> {
  const db = await getDb();
  const assignment = await assignmentsRepo.findAssignmentById(params.assignmentId);
  if (!assignment || assignment.courseId !== params.courseId) {
    throw Object.assign(new Error('Assignment not found in this course.'), { status: 404 });
  }

  const matrixRow = await ensureMatrixRow(params.courseId, params.assignmentId);
  const now = new Date();
  const status: MatrixApprovalStatus =
    params.mode === 'rubric_only' ? 'approved_rubric_only' : 'approved';

  await db
    .update(gradingContextMatrices)
    .set({
      status,
      approvedById: params.actor.id,
      approvedByName: params.actor.name,
      approvedAt: now,
      updatedAt: now,
    })
    .where(eq(gradingContextMatrices.id, matrixRow.id));

  await recomputeAndPersistMatrixHash(params.assignmentId);

  await appendAudit({
    category: 'ai',
    actorId: params.actor.id,
    actorName: params.actor.name,
    actorRole: params.actor.role,
    action:
      params.mode === 'rubric_only'
        ? 'Approved Rubric-Only AI Grading'
        : 'Approved Grading Context Matrix',
    target: assignment.title,
    targetId: params.assignmentId,
    courseId: params.courseId,
    details: `Matrix approval set to ${status} by ${params.actor.name}.`,
  });

  return getHydratedContextMatrix(params.courseId, params.assignmentId);
}

export async function saveCriterionTracesForSubmission(params: {
  submissionId: string;
  assignmentId: string;
  courseId: string;
  traces: Array<{
    criterionId: string;
    criterionTitle: string;
    chosenLevel: string;
    originalChosenLevel?: string;
    derivedPoints: number;
    finalPoints: number;
    maxPoints: number;
    confidence: number;
    oneLineReason: string;
    evidence: CriterionEvidenceQuote[];
    linkedSourceLabels: string[];
    appliedRules: CriterionAppliedRule[];
    hardFlags: GradingHardFlag[];
    routingStatus: GradingRouteBucket;
    routingReasons: string[];
    secondPassRun: boolean;
    secondPassChosenLevel: string | null;
    secondPassAgreed: boolean | null;
    matrixConfigHash: string;
    rubricHash: string;
    modelUsed: string | null;
    providerName: string | null;
  }>;
}): Promise<CriterionAiTrace[]> {
  const db = await getDb();
  const now = new Date();

  await db
    .delete(criterionAiTraces)
    .where(eq(criterionAiTraces.submissionId, params.submissionId));

  if (params.traces.length === 0) return [];

  const rows = params.traces.map((tr) => ({
    id: `cat-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    submissionId: params.submissionId,
    assignmentId: params.assignmentId,
    courseId: params.courseId,
    criterionId: tr.criterionId,
    criterionTitle: tr.criterionTitle,
    chosenLevel: tr.chosenLevel,
    originalChosenLevel: tr.originalChosenLevel ?? tr.chosenLevel,
    derivedPoints: tr.derivedPoints,
    finalPoints: tr.finalPoints,
    maxPoints: tr.maxPoints,
    confidence: Math.max(0, Math.min(100, Math.round(tr.confidence))),
    oneLineReason: tr.oneLineReason,
    evidence: tr.evidence,
    linkedSourceLabels: tr.linkedSourceLabels,
    appliedRules: tr.appliedRules,
    hardFlags: tr.hardFlags,
    routingStatus: tr.routingStatus,
    routingReasons: tr.routingReasons,
    secondPassRun: tr.secondPassRun,
    secondPassChosenLevel: tr.secondPassChosenLevel,
    secondPassAgreed: tr.secondPassAgreed,
    matrixConfigHash: tr.matrixConfigHash,
    rubricHash: tr.rubricHash,
    modelUsed: tr.modelUsed,
    providerName: tr.providerName,
    reviewStatus: 'pending' as const,
    lecturerFinalLevel: null,
    lecturerFinalPoints: null,
    reviewedById: null,
    reviewedByName: null,
    reviewedAt: null,
    createdAt: now,
    updatedAt: now,
  }));

  await db.insert(criterionAiTraces).values(rows);
  return listCriterionTracesForSubmission(params.submissionId);
}

export async function listCriterionTracesForSubmission(
  submissionId: string
): Promise<CriterionAiTrace[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(criterionAiTraces)
    .where(eq(criterionAiTraces.submissionId, submissionId));
  if (rows.length === 0) return [];

  const assignmentId = rows[0].assignmentId;
  const [matrixRow, assignment] = await Promise.all([
    db
      .select()
      .from(gradingContextMatrices)
      .where(eq(gradingContextMatrices.assignmentId, assignmentId))
      .limit(1)
      .then((r) => r[0] ?? null),
    assignmentsRepo.findAssignmentById(assignmentId),
  ]);

  const currentMatrixHash = matrixRow?.configHash ?? '';
  const currentRubricHash = assignment ? computeRubricHash(assignment.rubric ?? []) : '';

  return rows.map((r) => {
    const isStale = Boolean(
      (currentMatrixHash && r.matrixConfigHash && r.matrixConfigHash !== currentMatrixHash) ||
        (currentRubricHash && r.rubricHash && r.rubricHash !== currentRubricHash)
    );
    return {
      id: r.id,
      submissionId: r.submissionId,
      assignmentId: r.assignmentId,
      courseId: r.courseId,
      criterionId: r.criterionId,
      criterionTitle: r.criterionTitle,
      chosenLevel: r.chosenLevel,
      originalChosenLevel: r.originalChosenLevel ?? undefined,
      derivedPoints: r.derivedPoints,
      finalPoints: r.finalPoints,
      maxPoints: r.maxPoints,
      confidence: r.confidence,
      oneLineReason: r.oneLineReason,
      evidence: (r.evidence as CriterionEvidenceQuote[]) ?? [],
      linkedSourceLabels: (r.linkedSourceLabels as string[]) ?? [],
      appliedRules: (r.appliedRules as CriterionAppliedRule[]) ?? [],
      hardFlags: (r.hardFlags as GradingHardFlag[]) ?? [],
      routingStatus: r.routingStatus as GradingRouteBucket,
      routingReasons: (r.routingReasons as string[]) ?? [],
      secondPassRun: r.secondPassRun,
      secondPassChosenLevel: r.secondPassChosenLevel,
      secondPassAgreed: r.secondPassAgreed,
      matrixConfigHash: r.matrixConfigHash,
      rubricHash: r.rubricHash,
      isStale,
      modelUsed: r.modelUsed,
      providerName: r.providerName,
      reviewStatus: r.reviewStatus as CriterionTraceReviewStatus,
      lecturerFinalLevel: r.lecturerFinalLevel,
      lecturerFinalPoints: r.lecturerFinalPoints,
      reviewedByName: r.reviewedByName,
      reviewedAt: r.reviewedAt ? r.reviewedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    };
  });
}

export async function reviewCriterionTrace(params: {
  submissionId: string;
  criterionId: string;
  action: 'accept' | 'edit' | 'discard';
  chosenLevel?: string;
  points?: number;
  actor: MatrixActor;
}): Promise<{ trace: CriterionAiTrace; submission: ReturnType<typeof submissionsRepo.mapSubmissionRow> | null }> {
  const db = await getDb();
  const [row] = await db
    .select()
    .from(criterionAiTraces)
    .where(
      and(
        eq(criterionAiTraces.submissionId, params.submissionId),
        eq(criterionAiTraces.criterionId, params.criterionId)
      )
    )
    .limit(1);

  if (!row) {
    throw Object.assign(new Error('Criterion AI trace not found.'), { status: 404 });
  }

  const assignment = await assignmentsRepo.findAssignmentById(row.assignmentId);
  const sub = await submissionsRepo.findSubmissionById(params.submissionId);
  if (!assignment || !sub) {
    throw Object.assign(new Error('Submission or assignment not found.'), { status: 404 });
  }

  const criterion = (assignment.rubric ?? []).find((c) => c.id === params.criterionId);
  const now = new Date();

  let reviewStatus: CriterionTraceReviewStatus = 'accepted';
  let lecturerFinalLevel: string | null = row.chosenLevel;
  let lecturerFinalPoints: number | null = row.finalPoints;

  if (params.action === 'discard') {
    reviewStatus = 'discarded';
    lecturerFinalLevel = null;
    lecturerFinalPoints = null;
  } else if (params.action === 'edit') {
    reviewStatus = 'edited';
    if (criterion && params.chosenLevel?.trim()) {
      const resolved = resolveRubricLevel(criterion, params.chosenLevel.trim());
      lecturerFinalLevel = resolved.level.label;
      lecturerFinalPoints =
        typeof params.points === 'number' && Number.isFinite(params.points)
          ? Math.max(0, Math.min(criterion.maxPoints, Math.round(params.points)))
          : resolved.level.points;
    } else {
      lecturerFinalLevel = params.chosenLevel?.trim() || row.chosenLevel;
      lecturerFinalPoints =
        typeof params.points === 'number' && Number.isFinite(params.points)
          ? Math.max(0, Math.min(row.maxPoints, Math.round(params.points)))
          : row.finalPoints;
    }
    // If lecturer picked the exact same level & points as AI, treat as accepted
    if (lecturerFinalLevel === row.chosenLevel && lecturerFinalPoints === row.finalPoints) {
      reviewStatus = 'accepted';
    }
  }

  await db
    .update(criterionAiTraces)
    .set({
      reviewStatus,
      lecturerFinalLevel,
      lecturerFinalPoints,
      reviewedById: params.actor.id,
      reviewedByName: params.actor.name,
      reviewedAt: now,
      updatedAt: now,
    })
    .where(eq(criterionAiTraces.id, row.id));

  // Record immutable agreement event for threshold tuning & Admin Agreement Report
  await db.insert(aiAgreementEvents).values({
    id: `aag-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    courseId: row.courseId,
    assignmentId: row.assignmentId,
    submissionId: row.submissionId,
    criterionId: row.criterionId,
    criterionTitle: row.criterionTitle,
    aiChosenLevel: row.chosenLevel,
    lecturerFinalLevel,
    aiPoints: row.finalPoints,
    lecturerPoints: lecturerFinalPoints,
    action: reviewStatus,
    aiConfidence: row.confidence,
    matrixConfigHash: row.matrixConfigHash,
    actorId: params.actor.id,
    actorName: params.actor.name,
    createdAt: now,
  });

  // Update submission draft rubric scores (NEVER auto-releases)
  const rawRubricScores =
    sub.rubricScores && typeof sub.rubricScores === 'object'
      ? (sub.rubricScores as Record<string, number>)
      : {};
  const existingRubricScores: Record<string, number> = { ...rawRubricScores };

  if (reviewStatus === 'accepted' || reviewStatus === 'edited') {
    if (typeof lecturerFinalPoints === 'number') {
      existingRubricScores[row.criterionId] = lecturerFinalPoints;
    }
  }

  const allTraces = await listCriterionTracesForSubmission(params.submissionId);
  const nextTotal = Object.values(existingRubricScores).reduce((sum, n) => sum + (Number(n) || 0), 0);
  const rawAiDraft =
    sub.aiDraft && typeof sub.aiDraft === 'object'
      ? (sub.aiDraft as Record<string, unknown>)
      : null;
  const nextAiDraft = rawAiDraft
    ? {
        ...rawAiDraft,
        criterionTraces: allTraces,
      }
    : undefined;

  await db
    .update(submissions)
    .set({
      rubricScores: existingRubricScores,
      ...(Object.keys(existingRubricScores).length > 0
        ? { score: Math.min(assignment.points, Math.max(0, nextTotal)) }
        : {}),
      ...(nextAiDraft ? { aiDraft: nextAiDraft } : {}),
      updatedAt: now,
    })
    .where(eq(submissions.id, params.submissionId));

  await appendAudit({
    category: 'ai',
    actorId: params.actor.id,
    actorName: params.actor.name,
    actorRole: params.actor.role,
    action: `Reviewed AI Criterion (${reviewStatus})`,
    target: `${assignment.title} · ${row.criterionTitle}`,
    targetId: params.submissionId,
    courseId: row.courseId,
    details: `AI: ${row.chosenLevel} (${row.finalPoints} pts, ${row.confidence}% conf) -> Lecturer: ${lecturerFinalLevel ?? 'discarded'}.`,
  });

  const updatedTrace = allTraces.find((t) => t.criterionId === params.criterionId)!;
  const updatedRow = await submissionsRepo.findSubmissionById(params.submissionId);
  const mappedSubmission = updatedRow ? submissionsRepo.mapSubmissionRow(updatedRow, false) : null;
  return { trace: updatedTrace, submission: mappedSubmission };
}

export async function getAdminAgreementReport(options?: {
  courseIds?: string[];
}): Promise<AdminAgreementReport> {
  const scopedIds =
    options?.courseIds !== undefined
      ? Array.from(new Set(options.courseIds.filter(Boolean)))
      : null;

  if (scopedIds !== null && scopedIds.length === 0) {
    return {
      totals: {
        totalReviews: 0,
        acceptedCount: 0,
        editedCount: 0,
        discardedCount: 0,
        exactAgreementRate: 0,
      },
      courses: [],
      recentEvents: [],
    };
  }

  const db = await getDb();
  const [events, allCourses, allAssignments, settingsRows] = await Promise.all([
    scopedIds
      ? db
          .select()
          .from(aiAgreementEvents)
          .where(inArray(aiAgreementEvents.courseId, scopedIds))
          .orderBy(desc(aiAgreementEvents.createdAt))
          .limit(1000)
      : db
          .select()
          .from(aiAgreementEvents)
          .orderBy(desc(aiAgreementEvents.createdAt))
          .limit(1000),
    scopedIds
      ? db
          .select({ id: courses.id, code: courses.code, title: courses.title })
          .from(courses)
          .where(inArray(courses.id, scopedIds))
      : db.select({ id: courses.id, code: courses.code, title: courses.title }).from(courses),
    scopedIds
      ? db
          .select({ id: assignments.id, title: assignments.title })
          .from(assignments)
          .where(inArray(assignments.courseId, scopedIds))
      : db.select({ id: assignments.id, title: assignments.title }).from(assignments),
    scopedIds
      ? db
          .select()
          .from(courseGradingSettings)
          .where(inArray(courseGradingSettings.courseId, scopedIds))
      : db.select().from(courseGradingSettings),
  ]);

  const courseById = new Map(allCourses.map((c) => [c.id, c]));
  const assignmentById = new Map(allAssignments.map((a) => [a.id, a]));
  const thresholdByCourse = new Map(
    settingsRows.map((s) => [s.courseId, s.defaultConfidenceThreshold])
  );

  let totalAccepted = 0;
  let totalEdited = 0;
  let totalDiscarded = 0;

  const perCourseStats = new Map<
    string,
    {
      accepted: number;
      edited: number;
      discarded: number;
      matchedConfSum: number;
      matchedConfCount: number;
      editedConfSum: number;
      editedConfCount: number;
    }
  >();

  for (const ev of events) {
    if (!perCourseStats.has(ev.courseId)) {
      perCourseStats.set(ev.courseId, {
        accepted: 0,
        edited: 0,
        discarded: 0,
        matchedConfSum: 0,
        matchedConfCount: 0,
        editedConfSum: 0,
        editedConfCount: 0,
      });
    }
    const st = perCourseStats.get(ev.courseId)!;
    if (ev.action === 'accepted') {
      totalAccepted += 1;
      st.accepted += 1;
      st.matchedConfSum += ev.aiConfidence;
      st.matchedConfCount += 1;
    } else if (ev.action === 'edited') {
      totalEdited += 1;
      st.edited += 1;
      st.editedConfSum += ev.aiConfidence;
      st.editedConfCount += 1;
    } else {
      totalDiscarded += 1;
      st.discarded += 1;
      st.editedConfSum += ev.aiConfidence;
      st.editedConfCount += 1;
    }
  }

  const courseRows: AdminCourseAgreementRow[] = allCourses.map((c) => {
    const st = perCourseStats.get(c.id) ?? {
      accepted: 0,
      edited: 0,
      discarded: 0,
      matchedConfSum: 0,
      matchedConfCount: 0,
      editedConfSum: 0,
      editedConfCount: 0,
    };
    const totalReviews = st.accepted + st.edited + st.discarded;
    const exactAgreementRate =
      totalReviews > 0 ? Math.round((st.accepted / totalReviews) * 100) : 0;
    const avgConfidenceMatched =
      st.matchedConfCount > 0 ? Math.round(st.matchedConfSum / st.matchedConfCount) : null;
    const avgConfidenceEdited =
      st.editedConfCount > 0 ? Math.round(st.editedConfSum / st.editedConfCount) : null;
    const currentThreshold = thresholdByCourse.get(c.id) ?? DEFAULT_COURSE_CONFIDENCE_THRESHOLD;

    // Recommend raising threshold when high-confidence items are being edited; lowering gently when agreement is very high
    let recommendedThreshold = currentThreshold;
    if (totalReviews >= 5) {
      if (avgConfidenceEdited !== null && avgConfidenceEdited >= currentThreshold) {
        recommendedThreshold = Math.min(95, Math.max(currentThreshold + 5, avgConfidenceEdited + 5));
      } else if (exactAgreementRate >= 90 && avgConfidenceMatched !== null) {
        recommendedThreshold = Math.max(60, Math.min(currentThreshold, avgConfidenceMatched - 5));
      }
    }

    return {
      courseId: c.id,
      courseCode: c.code,
      courseTitle: c.title,
      defaultConfidenceThreshold: currentThreshold,
      totalReviews,
      acceptedCount: st.accepted,
      editedCount: st.edited,
      discardedCount: st.discarded,
      exactAgreementRate,
      avgConfidenceMatched,
      avgConfidenceEdited,
      recommendedThreshold,
    };
  });

  courseRows.sort((a, b) => b.totalReviews - a.totalReviews || a.courseCode.localeCompare(b.courseCode));

  const totalReviews = totalAccepted + totalEdited + totalDiscarded;
  const exactAgreementRate =
    totalReviews > 0 ? Math.round((totalAccepted / totalReviews) * 100) : 0;

  return {
    totals: {
      totalReviews,
      acceptedCount: totalAccepted,
      editedCount: totalEdited,
      discardedCount: totalDiscarded,
      exactAgreementRate,
    },
    courses: courseRows,
    recentEvents: events.slice(0, 40).map((ev) => ({
      id: ev.id,
      courseId: ev.courseId,
      courseCode: courseById.get(ev.courseId)?.code,
      assignmentId: ev.assignmentId,
      assignmentTitle: assignmentById.get(ev.assignmentId)?.title,
      criterionTitle: ev.criterionTitle,
      aiChosenLevel: ev.aiChosenLevel,
      lecturerFinalLevel: ev.lecturerFinalLevel,
      action: ev.action as CriterionTraceReviewStatus,
      aiConfidence: ev.aiConfidence,
      actorName: ev.actorName,
      createdAt: ev.createdAt.toISOString(),
    })),
  };
}

export async function getLecturerAgreementReport(
  lecturerId: string,
  courseId?: string
): Promise<AdminAgreementReport> {
  const db = await getDb();
  const ownedCourses = courseId
    ? await db
        .select({ id: courses.id })
        .from(courses)
        .where(and(eq(courses.id, courseId), eq(courses.lecturerId, lecturerId)))
    : await db
        .select({ id: courses.id })
        .from(courses)
        .where(eq(courses.lecturerId, lecturerId));

  return getAdminAgreementReport({ courseIds: ownedCourses.map((c) => c.id) });
}

/**
 * Returns student-safe per-criterion "Judged against" source label maps keyed by assignmentId.
 * Strictly strips lecturer notes, prompts, confidence, and internal metadata.
 */
export async function getStudentJudgedAgainstByAssignmentIds(
  assignmentIds: string[]
): Promise<Map<string, Record<string, string[]>>> {
  const uniqueIds = Array.from(new Set(assignmentIds.filter(Boolean)));
  const result = new Map<string, Record<string, string[]>>();
  if (uniqueIds.length === 0) return result;

  const db = await getDb();
  const [matrixRows, linkRows, asgRows, customStdRows] = await Promise.all([
    db
      .select()
      .from(gradingContextMatrices)
      .where(inArray(gradingContextMatrices.assignmentId, uniqueIds)),
    db
      .select()
      .from(gradingContextLinks)
      .where(inArray(gradingContextLinks.assignmentId, uniqueIds)),
    db
      .select()
      .from(assignments)
      .where(inArray(assignments.id, uniqueIds)),
    db.select().from(gradingStandards),
  ]);

  if (linkRows.length === 0) return result;

  const courseIds = Array.from(new Set(asgRows.map((a) => a.courseId)));
  const fileRows =
    courseIds.length > 0
      ? await db
          .select({ id: courseFiles.id, name: courseFiles.name })
          .from(courseFiles)
          .where(inArray(courseFiles.courseId, courseIds))
      : [];

  const labelById = new Map<string, string>();
  for (const std of BUILTIN_CEFR_STANDARDS) {
    labelById.set(`std:${std.id}`, std.code);
  }
  for (const std of customStdRows) {
    labelById.set(`std:${std.id}`, std.code || std.title);
  }
  for (const f of fileRows) {
    labelById.set(`file:${f.id}`, f.name);
  }

  const approvedAsgIds = new Set(
    matrixRows
      .filter((m) => m.status === 'approved')
      .map((m) => m.assignmentId)
  );

  for (const asg of asgRows) {
    if (!approvedAsgIds.has(asg.id)) continue;
    const linksForAsg = linkRows.filter((l) => l.assignmentId === asg.id);
    if (linksForAsg.length === 0) continue;

    // Add RPS codes & attachment labels on the fly
    const localLabels = new Map(labelById);
    for (const l of linksForAsg) {
      if (l.sourceType === 'rps_outcome') {
        const code = l.sourceId.replace(/^rps:(?:sub_cpmk|cpmk):/, '');
        localLabels.set(l.sourceId, code);
      }
    }
    const attachments = Array.isArray(asg.attachments) ? (asg.attachments as Assignment['attachments']) : [];
    for (const att of attachments) {
      localLabels.set(`att:${att.id}`, att.name);
    }

    const rubric = Array.isArray(asg.rubric) ? (asg.rubric as Assignment['rubric']) : [];
    const map = buildStudentJudgedAgainstMap({
      rubric,
      links: linksForAsg.map((l) => ({
        id: l.id,
        criterionId: l.criterionId,
        sourceType: l.sourceType as ContextSourceType,
        sourceId: l.sourceId,
        role: l.role as ContextLinkRole,
      })),
      sourceLabelById: localLabels,
    });
    if (Object.keys(map).length > 0) {
      result.set(asg.id, map);
    }
  }

  return result;
}
