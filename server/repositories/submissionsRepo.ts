import { and, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { assignments, submissions } from '../db/schema.ts';
import type {
  AIDraftEvaluation,
  AIDraftFinding,
  AnnotationSeverity,
  PreviousGradeSnapshot,
  RevisionGrade,
  RevisionRequest,
  RubricCriterion,
  Submission,
  SubmissionRevision,
  SubmissionStatus,
  TextAnnotation,
} from '../../src/types/lms.ts';
import {
  computeRubricHash,
  computeSubmissionContentHash,
  computeSubmissionIsLate,
  mergeDraftPreservingLecturerDecisions,
  normalizeFindingSeverity,
  validateAnnotationInput,
} from '../../src/shared/gradingRules.ts';
import type { InteractiveScoringSummary } from '../../src/shared/interactiveAssignment.ts';
import { appendAudit } from './auditRepo.ts';
import { insertGradeReleaseRecord } from './gradesRepo.ts';
import { getActedByAdminStamp, getSubmissionAdminStampFields } from '../requestContext.ts';
import { getStudentJudgedAgainstByAssignmentIds } from './gradingContextMatrixRepo.ts';
import { aiOriginOf, feedbackForStudent, isAiNote, notesForStudent } from '../../src/shared/aiComments.ts';
import {
  applyRevisionRequest,
  buildRevisionRequest,
  canRequestRevision,
  cancelRevisionRequest as cancelRevisionRequestPure,
} from '../../src/shared/submissionRevisions.ts';

function mapStudentPreviousSnapshot(
  raw: PreviousGradeSnapshot | null
): PreviousGradeSnapshot | undefined {
  if (!raw || raw.wasReleased !== true) return undefined;
  return {
    score: raw.overrideScore ?? raw.score,
    rubricScores: raw.rubricScores,
    feedback: feedbackForStudent(raw),
    gradedAt: raw.gradedAt,
    clearedAt: raw.clearedAt,
    wasReleased: true,
  };
}

function mapStudentAnnotations(raw: TextAnnotation[] | null | undefined): TextAnnotation[] {
  if (!Array.isArray(raw)) return [];
  const shared = raw.filter((ann) => {
    const status = (ann as { status?: string }).status;
    return !status || status === 'approved' || status === 'edited';
  });
  return notesForStudent(shared);
}

/**
 * A paper scan carries the lecturer's marks, so its student may open it only once the grade of that
 * round is shared. Without a version this is about the current hand-in.
 */
export function isScanHiddenFromStudent(
  row: { submissionMode?: string | null; released?: boolean | null; revisions?: unknown },
  version?: number
): boolean {
  if (version === undefined) return row.submissionMode === 'paper_scan' && !row.released;
  const revisions = Array.isArray(row.revisions) ? (row.revisions as SubmissionRevision[]) : [];
  const rev = revisions.find((r) => r.version === version);
  if (rev?.mode !== 'paper_scan' || rev.grade?.released === true) return false;
  return rev !== revisions[revisions.length - 1] || !row.released;
}

/**
 * Students see an earlier round's grade only when that round was released, and never the
 * internal storage path of an earlier file.
 */
function sanitizeRevisionsForStudent(row: typeof submissions.$inferSelect): SubmissionRevision[] {
  if (!Array.isArray(row.revisions)) return [];
  return (row.revisions as SubmissionRevision[]).map((rev) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { attachmentStoragePath: _p, attachmentText: _t, grade, ...rest } = rev;
    if (isScanHiddenFromStudent(row, rev.version)) delete rest.attachmentName;
    if (!grade || grade.released !== true) return rest;
    return {
      ...rest,
      grade: {
        score: grade.overrideScore ?? grade.score,
        rubricScores: grade.rubricScores,
        feedback: feedbackForStudent(grade),
        annotations: mapStudentAnnotations(grade.annotations),
        gradedAt: grade.gradedAt,
        released: true,
        releasedAt: grade.releasedAt,
      },
    };
  });
}

export function mapSubmissionRow(
  row: typeof submissions.$inferSelect,
  maskForStudent = false,
  studentJudgedAgainst?: Record<string, string[]>
): Submission {
  if (!maskForStudent) {
    return {
      id: row.id,
      assignmentId: row.assignmentId,
      courseId: row.courseId,
      studentId: row.studentId,
      status: row.status as SubmissionStatus,
      submittedAt: row.submittedAt ?? undefined,
      submissionMode: (row.submissionMode as Submission['submissionMode']) ?? undefined,
      textResponse: row.textResponse ?? undefined,
      attachmentName: row.attachmentName ?? undefined,
      attachmentText: row.attachmentText ?? undefined,
      linkUrl: row.linkUrl ?? undefined,
      audioDurationSec: row.audioDurationSec ?? undefined,
      elementAnswers:
        (row.elementAnswers as Record<string, unknown> | null) ?? undefined,
      draftAnswers:
        (row.draftAnswers as Record<string, unknown> | null) ?? undefined,
      draftSavedAt: row.draftSavedAt ? row.draftSavedAt.toISOString() : undefined,
      revisions: row.revisions as SubmissionRevision[],
      revisionRequests: (row.revisionRequests as RevisionRequest[] | null) ?? [],
      extraAttempts: row.extraAttempts ?? 0,
      score: row.score ?? undefined,
      overrideScore: row.overrideScore ?? undefined,
      overrideReason: row.overrideReason ?? undefined,
      rubricScores: (row.rubricScores as Record<string, number> | null) ?? undefined,
      annotations: row.annotations as TextAnnotation[],
      feedback: row.feedback ?? undefined,
      aiFeedback: row.aiFeedback ?? undefined,
      aiFeedbackShown: row.aiFeedbackShown,
      gradedAt: row.gradedAt ?? undefined,
      released: row.released,
      releasedAt: row.releasedAt
        ? row.releasedAt.toISOString()
        : (row.releasedAtLabel ?? undefined),
      isLate: row.isLate,
      aiDraft: (row.aiDraft as AIDraftEvaluation | null) ?? undefined,
      previousGradeSnapshot:
        (row.previousGradeSnapshot as PreviousGradeSnapshot | null) ?? undefined,
      feedbackReadAt: row.feedbackReadAt ?? undefined,
      feedbackActedOn: row.feedbackActedOn,
      gradedByAi: row.gradedByAi,
    };
  }

  const isReleased = Boolean(row.released);
  const scanHidden = isScanHiddenFromStudent(row);
  return {
    id: row.id,
    assignmentId: row.assignmentId,
    courseId: row.courseId,
    studentId: row.studentId,
    status: row.status as SubmissionStatus,
    submittedAt: row.submittedAt ?? undefined,
    submissionMode: (row.submissionMode as Submission['submissionMode']) ?? undefined,
    textResponse: row.textResponse ?? undefined,
    attachmentName: scanHidden ? undefined : (row.attachmentName ?? undefined),
    attachmentText: scanHidden ? undefined : (row.attachmentText ?? undefined),
    linkUrl: row.linkUrl ?? undefined,
    audioDurationSec: row.audioDurationSec ?? undefined,
    elementAnswers:
      (row.elementAnswers as Record<string, unknown> | null) ?? undefined,
    draftAnswers:
      (row.draftAnswers as Record<string, unknown> | null) ?? undefined,
    draftSavedAt: row.draftSavedAt ? row.draftSavedAt.toISOString() : undefined,
    revisions: sanitizeRevisionsForStudent(row),
    revisionRequests: (row.revisionRequests as RevisionRequest[] | null) ?? [],
    extraAttempts: row.extraAttempts ?? 0,
    score: isReleased ? (row.overrideScore ?? row.score ?? undefined) : undefined,
    rubricScores: isReleased
      ? ((row.rubricScores as Record<string, number> | null) ?? undefined)
      : undefined,
    annotations: isReleased
      ? mapStudentAnnotations(row.annotations as TextAnnotation[])
      : [],
    feedback: isReleased ? feedbackForStudent(row) : undefined,
    gradedAt: isReleased ? (row.gradedAt ?? undefined) : undefined,
    released: isReleased,
    releasedAt: isReleased
      ? row.releasedAt
        ? row.releasedAt.toISOString()
        : (row.releasedAtLabel ?? undefined)
      : undefined,
    isLate: row.isLate,
    previousGradeSnapshot: isReleased
      ? mapStudentPreviousSnapshot(row.previousGradeSnapshot as PreviousGradeSnapshot | null)
      : undefined,
    feedbackReadAt: row.feedbackReadAt ?? undefined,
    feedbackActedOn: row.feedbackActedOn,
    ...(isReleased && studentJudgedAgainst && Object.keys(studentJudgedAgainst).length > 0
      ? { studentJudgedAgainst }
      : {}),
  };
}

export async function listSubmissionsForCourses(
  courseIds: string[],
  options?: { studentId?: string }
): Promise<Submission[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  // Archived assignments (folded into another one) and their submissions are hidden everywhere.
  const notInArchivedAssignment = sql`${submissions.assignmentId} NOT IN (SELECT id FROM assignments WHERE archived_at IS NOT NULL)`;
  const rows = options?.studentId
    ? await db
        .select()
        .from(submissions)
        .where(
          and(
            inArray(submissions.courseId, courseIds),
            eq(submissions.studentId, options.studentId),
            notInArchivedAssignment
          )
        )
    : await db
        .select()
        .from(submissions)
        .where(and(inArray(submissions.courseId, courseIds), notInArchivedAssignment));

  const mask = Boolean(options?.studentId);
  if (!mask) {
    return rows.map((r) => mapSubmissionRow(r, false));
  }
  const releasedAssignmentIds = rows.filter((r) => r.released).map((r) => r.assignmentId);
  const judgedMap =
    releasedAssignmentIds.length > 0
      ? await getStudentJudgedAgainstByAssignmentIds(releasedAssignmentIds)
      : new Map<string, Record<string, string[]>>();
  return rows.map((r) =>
    mapSubmissionRow(r, true, r.released ? judgedMap.get(r.assignmentId) : undefined)
  );
}

export async function listSubmissionsForAssignment(assignmentId: string): Promise<Submission[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(submissions)
    .where(eq(submissions.assignmentId, assignmentId));
  return rows.map((r) => mapSubmissionRow(r, false));
}

export async function findSubmissionById(submissionId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .limit(1);
  return row ?? null;
}

export async function upsertStudentSubmissionDraft(params: {
  assignmentId: string;
  courseId: string;
  studentId: string;
  draftAnswers: Record<string, unknown>;
  now?: Date;
  maskForStudent?: boolean;
}): Promise<{ submission: Submission; draftSavedAt: string }> {
  const db = getDb();
  const now = params.now ?? new Date();
  const draftSavedAtIso = now.toISOString();
  const maskForStudent = params.maskForStudent !== false;

  return await db.transaction(async (tx) => {
    const [asg] = await tx
      .select()
      .from(assignments)
      .where(eq(assignments.id, params.assignmentId))
      .limit(1);
    if (!asg) {
      throw Object.assign(new Error('Assignment not found.'), { status: 404 });
    }

    const [existing] = await tx
      .select()
      .from(submissions)
      .where(
        and(
          eq(submissions.assignmentId, params.assignmentId),
          eq(submissions.studentId, params.studentId)
        )
      )
      .for('update');

    const prevRevs = existing ? ((existing.revisions as SubmissionRevision[]) ?? []) : [];
    const attemptLimit = asg.allowedAttempts + (existing?.extraAttempts ?? 0);
    if (prevRevs.length >= attemptLimit) {
      const msg =
        asg.allowedAttempts <= 0
          ? 'Submissions are closed (0 attempts allowed).'
          : `Maximum allowed attempts (${attemptLimit}) reached for this assignment.`;
      throw Object.assign(new Error(msg), { status: 409, code: 'max_attempts_reached' });
    }

    if (existing) {
      const [updated] = await tx
        .update(submissions)
        .set({
          draftAnswers: params.draftAnswers,
          draftSavedAt: now,
          updatedAt: now,
        })
        .where(eq(submissions.id, existing.id))
        .returning();
      return {
        submission: mapSubmissionRow(updated, maskForStudent),
        draftSavedAt: draftSavedAtIso,
      };
    }

    const id = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const [created] = await tx
      .insert(submissions)
      .values({
        id,
        assignmentId: params.assignmentId,
        courseId: params.courseId,
        studentId: params.studentId,
        status: 'not_started',
        draftAnswers: params.draftAnswers,
        draftSavedAt: now,
        revisions: [],
        annotations: [],
        released: false,
        isLate: false,
        feedbackActedOn: false,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return {
      submission: mapSubmissionRow(created, maskForStudent),
      draftSavedAt: draftSavedAtIso,
    };
  });
}

export async function upsertStudentSubmission(params: {
  assignmentId: string;
  courseId: string;
  studentId: string;
  mode: 'typed' | 'file' | 'audio' | 'paper_scan';
  textResponse?: string;
  attachmentName?: string;
  attachmentStoragePath?: string;
  attachmentText?: string;
  linkUrl?: string;
  audioDurationSec?: number;
  elementAnswers?: Record<string, unknown>;
  interactiveScore?: InteractiveScoringSummary | null;
  now?: Date;
  maskForStudent?: boolean;
  actor?: { id: string; name: string; role: string };
}): Promise<Submission> {
  const db = getDb();
  const now = params.now ?? new Date();
  const submittedAt = now.toISOString();
  const maskForStudent = Boolean(params.maskForStudent);

  return await db.transaction(async (tx) => {
    const [asg] = await tx
      .select()
      .from(assignments)
      .where(eq(assignments.id, params.assignmentId))
      .limit(1);
    if (!asg) {
      throw Object.assign(new Error('Assignment not found.'), { status: 404 });
    }

    const [existing] = await tx
      .select()
      .from(submissions)
      .where(
        and(
          eq(submissions.assignmentId, params.assignmentId),
          eq(submissions.studentId, params.studentId)
        )
      )
      .for('update');

    const isLate = computeSubmissionIsLate(asg.dueDate, asg.dueTime, now);

    // Semantics: attemptsUsed >= allowedAttempts blocks any new attempt (first submit or
    // resubmit, including lecturer on-behalf submits). Therefore allowedAttempts <= 0 means
    // the assignment is closed to all new attempts in both branches.
    const prevRevs = existing ? ((existing.revisions as SubmissionRevision[]) ?? []) : [];
    const attemptLimit = asg.allowedAttempts + (existing?.extraAttempts ?? 0);
    if (prevRevs.length >= attemptLimit) {
      const msg =
        asg.allowedAttempts <= 0
          ? 'Submissions are closed (0 attempts allowed).'
          : `Maximum allowed attempts (${attemptLimit}) reached for this assignment.`;
      throw Object.assign(new Error(msg), { status: 409, code: 'max_attempts_reached' });
    }

    const autoSummary = params.interactiveScore ?? null;
    const nextStatus: SubmissionStatus =
      autoSummary?.isPurelyAutoGradable && autoSummary.scaledFinalScore !== null
        ? 'graded'
        : 'submitted';
    const nextAutoScore: number | null = autoSummary
      ? autoSummary.isPurelyAutoGradable
        ? autoSummary.scaledFinalScore
        : autoSummary.hasAutoGradable
        ? autoSummary.autoScore
        : null
      : null;
    const nextGradedAt: string | null = nextStatus === 'graded' ? submittedAt : null;

    if (existing) {
      const nextRev: SubmissionRevision = {
        version: prevRevs.length + 1,
        submittedAt,
        mode: params.mode,
        textResponse: params.textResponse,
        attachmentName: params.attachmentName,
        ...(params.attachmentStoragePath !== undefined
          ? { attachmentStoragePath: params.attachmentStoragePath }
          : {}),
        ...(params.attachmentText !== undefined ? { attachmentText: params.attachmentText } : {}),
        ...(params.linkUrl !== undefined ? { linkUrl: params.linkUrl } : {}),
        audioDurationSec: params.audioDurationSec,
        ...(params.elementAnswers !== undefined ? { elementAnswers: params.elementAnswers } : {}),
        source: 'student',
      };

      const hadPreviousGrade =
        existing.status === 'graded' ||
        existing.score !== null ||
        existing.overrideScore !== null ||
        Boolean(existing.feedback?.trim());

      const previousGradeSnapshot: PreviousGradeSnapshot | null = hadPreviousGrade
        ? {
            score: existing.score ?? undefined,
            overrideScore: existing.overrideScore ?? undefined,
            overrideReason: existing.overrideReason ?? undefined,
            rubricScores:
              (existing.rubricScores as Record<string, number> | null) ?? undefined,
            feedback: existing.feedback ?? undefined,
            aiFeedback: existing.aiFeedback ?? undefined,
            aiFeedbackShown: existing.aiFeedbackShown,
            gradedByAi: existing.gradedByAi,
            gradedAt: existing.gradedAt ?? undefined,
            clearedAt: now.toISOString(),
            wasReleased: Boolean(existing.released),
          }
        : ((existing.previousGradeSnapshot as PreviousGradeSnapshot | null) ?? null);

      const resolvedScore =
        autoSummary !== null
          ? nextAutoScore
          : hadPreviousGrade
          ? null
          : existing.score;
      const resolvedGradedAt =
        autoSummary !== null
          ? nextGradedAt
          : hadPreviousGrade
          ? null
          : existing.gradedAt;

      // Keep the round being replaced complete: its file references and its full grade
      // (including inline comments), so nothing is lost when the next revision comes in.
      const archivedPrevRevs: SubmissionRevision[] = prevRevs.map((rev, idx) => {
        if (idx !== prevRevs.length - 1) return rev;
        const archived: SubmissionRevision = { ...rev };
        if (archived.attachmentStoragePath === undefined && existing.attachmentStoragePath) {
          archived.attachmentStoragePath = existing.attachmentStoragePath;
        }
        if (archived.attachmentText === undefined && existing.attachmentText) {
          archived.attachmentText = existing.attachmentText;
        }
        if (archived.linkUrl === undefined && existing.linkUrl) archived.linkUrl = existing.linkUrl;
        if (hadPreviousGrade && !archived.grade) {
          const grade: RevisionGrade = {
            score: existing.score ?? undefined,
            overrideScore: existing.overrideScore ?? undefined,
            overrideReason: existing.overrideReason ?? undefined,
            rubricScores: (existing.rubricScores as Record<string, number> | null) ?? undefined,
            feedback: existing.feedback ?? undefined,
            aiFeedback: existing.aiFeedback ?? undefined,
            aiFeedbackShown: existing.aiFeedbackShown,
            annotations: (existing.annotations as TextAnnotation[]) ?? [],
            gradedAt: existing.gradedAt ?? undefined,
            ...(existing.gradedByAi ? { gradedByAi: true } : {}),
            released: Boolean(existing.released),
            releasedAt: existing.releasedAt
              ? existing.releasedAt.toISOString()
              : (existing.releasedAtLabel ?? undefined),
          };
          archived.grade = grade;
        }
        return archived;
      });
      const nextRevisionNumber = prevRevs.length + 1;
      const nextRevisionRequests = ((existing.revisionRequests as RevisionRequest[] | null) ?? []).map(
        (r) =>
          r.status === 'open'
            ? { ...r, status: 'fulfilled' as const, fulfilledByRevision: nextRevisionNumber }
            : r
      );

      const [updated] = await tx
        .update(submissions)
        .set({
          status: nextStatus,
          submittedAt,
          submissionMode: params.mode,
          textResponse: params.textResponse !== undefined ? params.textResponse : null,
          attachmentName: params.attachmentName !== undefined ? params.attachmentName : null,
          attachmentStoragePath:
            params.attachmentStoragePath !== undefined ? params.attachmentStoragePath : null,
          attachmentText: params.attachmentText !== undefined ? params.attachmentText : null,
          linkUrl: params.linkUrl !== undefined ? params.linkUrl : null,
          audioDurationSec:
            params.audioDurationSec !== undefined ? params.audioDurationSec : null,
          elementAnswers:
            params.elementAnswers !== undefined ? params.elementAnswers : null,
          draftAnswers: null,
          draftSavedAt: null,
          revisions: [...archivedPrevRevs, nextRev],
          revisionRequests: nextRevisionRequests,
          // G1 + H2: Resubmission clears previous score, feedback, draft annotations, and old AI draft
          score: resolvedScore,
          overrideScore: hadPreviousGrade ? null : existing.overrideScore,
          overrideReason: hadPreviousGrade ? null : existing.overrideReason,
          rubricScores: hadPreviousGrade ? null : existing.rubricScores,
          feedback: hadPreviousGrade ? null : existing.feedback,
          aiFeedback: hadPreviousGrade ? null : existing.aiFeedback,
          aiFeedbackShown: hadPreviousGrade ? false : existing.aiFeedbackShown,
          gradedAt: resolvedGradedAt,
          gradedByAi: false,
          annotations: [],
          aiDraft: null,
          feedbackReadAt: null,
          feedbackActedOn: false,
          released: false,
          releasedAt: null,
          releasedAtLabel: null,
          isLate,
          previousGradeSnapshot,
          ...getSubmissionAdminStampFields(),
          updatedAt: now,
        })
        .where(eq(submissions.id, existing.id))
        .returning();

      if (existing.released) {
        const beforeScore = existing.overrideScore ?? existing.score ?? null;
        await insertGradeReleaseRecord(tx, {
          courseId: existing.courseId,
          assignmentId: existing.assignmentId,
          assignmentTitle: asg.title,
          count: 1,
          releasedById: params.actor?.id ?? params.studentId,
          releasedBy: params.actor?.name ?? 'Student Resubmit',
          action: 'unrelease',
          details: `Unreleased grade on resubmit (${beforeScore ?? 'null'} -> null).`,
          now,
        });

        await appendAudit(
          {
            category: 'grades',
            actorId: params.actor?.id ?? params.studentId,
            actorName: params.actor?.name ?? params.studentId,
            actorRole: params.actor?.role ?? 'mahasiswa',
            action: 'Unreleased Submission Grade (Resubmit)',
            target: `${existing.studentId} · ${existing.assignmentId}`,
            targetId: existing.id,
            courseId: existing.courseId,
            details: `Before: ${JSON.stringify({
              released: true,
              score: existing.score,
              overrideScore: existing.overrideScore,
            })}. After: ${JSON.stringify({
              released: false,
              score: null,
              overrideScore: null,
            })}. Reason: resubmit.`,
          },
          tx
        );
      }

      if (getActedByAdminStamp().actedByAdminId) {
        await appendAudit(
          {
            category: 'grades',
            actorId: params.actor?.id ?? params.studentId,
            actorName: params.actor?.name ?? params.studentId,
            actorRole: params.actor?.role ?? 'mahasiswa',
            action: 'Resubmitted Assignment',
            target: `${existing.studentId} · ${existing.assignmentId}`,
            targetId: existing.id,
            courseId: existing.courseId,
            details: `Submitted revision ${prevRevs.length + 1} (${params.mode}).`,
          },
          tx
        );
      }

      return mapSubmissionRow(updated, maskForStudent);
    }

    const id = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const firstRev: SubmissionRevision = {
      version: 1,
      submittedAt,
      mode: params.mode,
      textResponse: params.textResponse,
      attachmentName: params.attachmentName,
      ...(params.attachmentStoragePath !== undefined
        ? { attachmentStoragePath: params.attachmentStoragePath }
        : {}),
      ...(params.attachmentText !== undefined ? { attachmentText: params.attachmentText } : {}),
      ...(params.linkUrl !== undefined ? { linkUrl: params.linkUrl } : {}),
      audioDurationSec: params.audioDurationSec,
      ...(params.elementAnswers !== undefined ? { elementAnswers: params.elementAnswers } : {}),
    };

    const [created] = await tx
      .insert(submissions)
      .values({
        id,
        assignmentId: params.assignmentId,
        courseId: params.courseId,
        studentId: params.studentId,
        status: nextStatus,
        submittedAt,
        submissionMode: params.mode,
        textResponse: params.textResponse ?? null,
        attachmentName: params.attachmentName ?? null,
        attachmentStoragePath: params.attachmentStoragePath ?? null,
        attachmentText: params.attachmentText ?? null,
        linkUrl: params.linkUrl ?? null,
        audioDurationSec: params.audioDurationSec ?? null,
        elementAnswers: params.elementAnswers ?? null,
        draftAnswers: null,
        draftSavedAt: null,
        revisions: [firstRev],
        score: nextAutoScore,
        gradedAt: nextGradedAt,
        annotations: [],
        released: false,
        isLate,
        feedbackActedOn: false,
        ...getSubmissionAdminStampFields(),
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (getActedByAdminStamp().actedByAdminId) {
      await appendAudit(
        {
          category: 'grades',
          actorId: params.actor?.id ?? params.studentId,
          actorName: params.actor?.name ?? params.studentId,
          actorRole: params.actor?.role ?? 'mahasiswa',
          action: 'Submitted Assignment',
          target: `${params.studentId} · ${params.assignmentId}`,
          targetId: created.id,
          courseId: params.courseId,
          details: `Submitted revision 1 (${params.mode}).`,
        },
        tx
      );
    }

    return mapSubmissionRow(created, maskForStudent);
  });
}

export async function addAnnotationToSubmission(
  submissionId: string,
  annotation: {
    quote: unknown;
    comment: unknown;
    severity?: unknown;
    author: string;
  }
): Promise<Submission | null> {
  const db = getDb();
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, submissionId))
      .for('update');
    if (!existing) return null;

    const validated = validateAnnotationInput({
      quote: annotation.quote,
      comment: annotation.comment,
      severity: annotation.severity,
      requireQuoteAndComment: true,
      textResponse: existing.textResponse,
      attachmentText: existing.attachmentText,
      elementAnswers: (existing.elementAnswers as Record<string, unknown> | null) ?? undefined,
    });
    if (!validated.ok) {
      throw Object.assign(new Error(validated.error), { status: 400 });
    }

    const list = (existing.annotations as TextAnnotation[]) ?? [];
    const now = new Date();
    const next: TextAnnotation = {
      id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      quote: validated.quote!,
      comment: validated.comment!,
      severity: validated.severity ?? 'minor',
      author: annotation.author,
      createdAt: now.toISOString(),
    };

    const [updated] = await tx
      .update(submissions)
      .set({ annotations: [...list, next], ...getSubmissionAdminStampFields(), updatedAt: now })
      .where(eq(submissions.id, submissionId))
      .returning();
    return updated ? mapSubmissionRow(updated, false) : null;
  });
}

export async function updateAnnotationOnSubmission(
  submissionId: string,
  annotationId: string,
  patch: { quote?: unknown; comment?: unknown; severity?: unknown; author?: string }
): Promise<Submission | null | 'not_found'> {
  const db = getDb();
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, submissionId))
      .for('update');
    if (!existing) return null;

    const list = (existing.annotations as TextAnnotation[]) ?? [];
    const idx = list.findIndex((a) => a.id === annotationId);
    if (idx < 0) return 'not_found';

    const validated = validateAnnotationInput({
      quote: patch.quote,
      comment: patch.comment,
      severity: patch.severity,
      requireQuoteAndComment: false,
      textResponse: existing.textResponse,
      attachmentText: existing.attachmentText,
      elementAnswers: (existing.elementAnswers as Record<string, unknown> | null) ?? undefined,
    });
    if (!validated.ok) {
      throw Object.assign(new Error(validated.error), { status: 400 });
    }

    const now = new Date();
    const updatedList = [...list];
    updatedList[idx] = {
      ...updatedList[idx],
      ...aiOriginOf(updatedList[idx]),
      ...(validated.quote !== undefined ? { quote: validated.quote } : {}),
      ...(validated.comment !== undefined ? { comment: validated.comment } : {}),
      ...(validated.severity !== undefined ? { severity: validated.severity } : {}),
      ...(patch.author ? { author: patch.author } : {}),
      updatedAt: now.toISOString(),
    };

    const [updated] = await tx
      .update(submissions)
      .set({ annotations: updatedList, ...getSubmissionAdminStampFields(), updatedAt: now })
      .where(eq(submissions.id, submissionId))
      .returning();
    return updated ? mapSubmissionRow(updated, false) : null;
  });
}

/**
 * The lecturer's explicit choice of which AI comments the student may see: single notes, AI
 * suggestions (which then become notes), the AI part of the feedback, or every AI note at once.
 */
export async function setAiCommentsShown(params: {
  submissionId: string;
  show: boolean;
  noteIds?: string[];
  findingIds?: string[];
  feedback?: boolean;
  actor: { id: string; name: string };
}): Promise<Submission | null> {
  const { show, noteIds, findingIds, feedback, actor } = params;
  const everyNote = !noteIds && !findingIds && !feedback;
  return await getDb().transaction(async (tx) => {
    const [existing] = await tx.select().from(submissions).where(eq(submissions.id, params.submissionId)).for('update');
    if (!existing) return null;
    const now = new Date();
    const notes = ((existing.annotations as TextAnnotation[]) ?? []).map((note) =>
      isAiNote(note) && (everyNote || noteIds?.includes(note.id))
        ? { ...note, ...aiOriginOf(note), author: actor.name, showToStudent: show }
        : note
    );
    const draft = existing.aiDraft as AIDraftEvaluation | null;
    const chosen = show ? (draft?.findings ?? []).filter((f) => findingIds?.includes(f.id)) : [];
    for (const f of chosen) {
      if (notes.some((note) => note.sourceFindingId === f.id)) continue;
      notes.push({
        id: `ann-${f.id}`,
        quote: f.quote,
        comment: (f.status === 'edited' && f.editedComment ? f.editedComment : f.comment).trim(),
        aiComment: f.comment,
        severity: f.severity ?? 'minor',
        author: actor.name,
        createdAt: now.toISOString(),
        sourceFindingId: f.id,
        showToStudent: true,
      });
    }
    const reviewed = new Set(chosen.map((f) => f.id));
    const [updated] = await tx
      .update(submissions)
      .set({
        annotations: notes,
        ...(feedback ? { aiFeedbackShown: show } : {}),
        ...(draft && reviewed.size > 0
          ? {
              aiDraft: {
                ...draft,
                findings: draft.findings!.map((f) =>
                  reviewed.has(f.id) && f.status !== 'edited' ? { ...f, status: 'approved' as const } : f
                ),
              },
            }
          : {}),
        ...getSubmissionAdminStampFields(),
        updatedAt: now,
      })
      .where(eq(submissions.id, existing.id))
      .returning();
    await appendAudit(
      {
        category: 'grades',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: 'dosen',
        action: show ? 'Showed AI Comments To Student' : 'Hid AI Comments From Student',
        target: `${existing.studentId} · ${existing.assignmentId}`,
        targetId: existing.id,
        courseId: existing.courseId,
        details: feedback ? 'Overall feedback.' : everyNote ? 'All notes.' : `${(noteIds?.length ?? 0) + chosen.length} note(s).`,
      },
      tx
    );
    return mapSubmissionRow(updated, false);
  });
}

export async function deleteAnnotationOnSubmission(
  submissionId: string,
  annotationId: string
): Promise<Submission | null | 'not_found'> {
  const db = getDb();
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, submissionId))
      .for('update');
    if (!existing) return null;

    const list = (existing.annotations as TextAnnotation[]) ?? [];
    if (!list.some((a) => a.id === annotationId)) return 'not_found';

    const now = new Date();
    const updatedList = list.filter((a) => a.id !== annotationId);
    const [updated] = await tx
      .update(submissions)
      .set({ annotations: updatedList, ...getSubmissionAdminStampFields(), updatedAt: now })
      .where(eq(submissions.id, submissionId))
      .returning();
    return updated ? mapSubmissionRow(updated, false) : null;
  });
}

export async function setAiDraftOnSubmission(
  submissionId: string,
  draft: AIDraftEvaluation,
  options?: {
    preserveDecisions?: boolean;
    capturedRevision?: number;
    capturedContentHash?: string;
    capturedRubricHash?: string;
  }
): Promise<{ submission: Submission; stale: boolean } | null> {
  const db = getDb();
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, submissionId))
      .for('update');
    if (!existing) return null;

    const [asg] = await tx
      .select({ rubric: assignments.rubric })
      .from(assignments)
      .where(eq(assignments.id, existing.assignmentId))
      .limit(1);

    const now = new Date();
    const currentRevision = Array.isArray(existing.revisions) ? existing.revisions.length : 0;
    const currentContentHash = computeSubmissionContentHash({
      textResponse: existing.textResponse,
      attachmentText: existing.attachmentText,
      attachmentName: existing.attachmentName,
      linkUrl: existing.linkUrl,
      elementAnswers: (existing.elementAnswers as Record<string, unknown> | null) ?? undefined,
    });
    const currentRubricHash = computeRubricHash(
      (asg?.rubric as RubricCriterion[] | undefined) ?? []
    );

    const draftRevision =
      options?.capturedRevision !== undefined ? options.capturedRevision : currentRevision;
    const contentHash = options?.capturedContentHash ?? currentContentHash;
    const rubricHash = options?.capturedRubricHash ?? currentRubricHash;
    const stale =
      draftRevision !== currentRevision ||
      contentHash !== currentContentHash ||
      rubricHash !== currentRubricHash;

    const normalizedFindings: AIDraftFinding[] | undefined = Array.isArray(draft.findings)
      ? draft.findings
          .filter(
            (f): f is AIDraftFinding =>
              Boolean(f) &&
              typeof f === 'object' &&
              typeof f.quote === 'string' &&
              typeof f.comment === 'string' &&
              f.quote.trim().length > 0 &&
              f.comment.trim().length > 0
          )
          .map((f, idx) => ({
            id: typeof f.id === 'string' && f.id.trim() ? f.id.trim() : `fnd-${Date.now().toString(36)}-${idx}`,
            criterionId: typeof f.criterionId === 'string' ? f.criterionId : null,
            quote: f.quote.trim(),
            comment: f.comment.trim(),
            severity: normalizeFindingSeverity(f.severity),
            status:
              f.status === 'approved' ||
              f.status === 'edited' ||
              f.status === 'rejected' ||
              f.status === 'pending'
                ? f.status
                : 'pending',
            editedComment: typeof f.editedComment === 'string' ? f.editedComment : undefined,
          }))
      : undefined;

    const stampedDraft: AIDraftEvaluation = {
      ...draft,
      generatedAt: now.toISOString(),
      generatedForRevision: draftRevision,
      contentHash,
      rubricHash,
      ...(normalizedFindings ? { findings: normalizedFindings } : {}),
    };

    const existingDraft = (existing.aiDraft as AIDraftEvaluation | null) ?? null;
    const finalDraft =
      options?.preserveDecisions !== false
        ? mergeDraftPreservingLecturerDecisions(existingDraft, stampedDraft, {
            textResponse: existing.textResponse,
            attachmentText: existing.attachmentText,
            elementAnswers: (existing.elementAnswers as Record<string, unknown> | null) ?? undefined,
          })
        : stampedDraft;

    const [updated] = await tx
      .update(submissions)
      .set({ aiDraft: finalDraft, ...getSubmissionAdminStampFields(), updatedAt: now })
      .where(eq(submissions.id, submissionId))
      .returning();
    return updated ? { submission: mapSubmissionRow(updated, false), stale } : null;
  });
}

/**
 * G2: Per-finding review (approve, edit, reject, bulk approve).
 * Never mutates submission score, rubricScores, feedback, or status.
 */
export async function reviewAiDraftFindingOnSubmission(params: {
  submissionId: string;
  action: 'approve' | 'edit' | 'reject' | 'approve_all';
  findingId?: string;
  editedComment?: string;
}): Promise<Submission | null | 'no_draft' | 'finding_not_found'> {
  const db = getDb();
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, params.submissionId))
      .for('update');
    if (!existing) return null;
    if (!existing.aiDraft) return 'no_draft';

    const draft = existing.aiDraft as AIDraftEvaluation;
    const findings: AIDraftFinding[] = Array.isArray(draft.findings) ? [...draft.findings] : [];

    if (params.action === 'approve_all') {
      const updatedFindings = findings.map((f) =>
        f.status === 'pending' ? { ...f, status: 'approved' as const } : f
      );
      const nextDraft: AIDraftEvaluation = {
        ...draft,
        findings: updatedFindings,
        approved: updatedFindings.every((f) => f.status !== 'pending'),
      };
      const [updated] = await tx
        .update(submissions)
        .set({ aiDraft: nextDraft, ...getSubmissionAdminStampFields(), updatedAt: new Date() })
        .where(eq(submissions.id, existing.id))
        .returning();
      return updated ? mapSubmissionRow(updated, false) : null;
    }

    const idx = findings.findIndex((f) => f.id === params.findingId);
    if (idx < 0) return 'finding_not_found';

    if (params.action === 'approve') {
      findings[idx] = { ...findings[idx], status: 'approved' };
    } else if (params.action === 'reject') {
      findings[idx] = { ...findings[idx], status: 'rejected' };
    } else if (params.action === 'edit') {
      findings[idx] = {
        ...findings[idx],
        status: 'edited',
        editedComment: (params.editedComment ?? findings[idx].comment).trim(),
      };
    }

    const hasPending = findings.some((f) => f.status === 'pending');
    const nextDraft: AIDraftEvaluation = {
      ...draft,
      findings,
      approved: !hasPending,
    };

    const [updated] = await tx
      .update(submissions)
      .set({ aiDraft: nextDraft, ...getSubmissionAdminStampFields(), updatedAt: new Date() })
      .where(eq(submissions.id, existing.id))
      .returning();
    return updated ? mapSubmissionRow(updated, false) : null;
  });
}

/**
 * G1: Records a flagged AI miss on the submission AND appends it to the assignment's
 * commonErrors insights array (deduplicated case-insensitively).
 */
export async function flagAiMissedErrorOnSubmission(
  submissionId: string,
  errorNote: string,
  actor?: { id: string; name: string; role?: string }
): Promise<{ submission: Submission; commonErrors: string[] } | null> {
  const db = getDb();
  const trimmed = errorNote.trim();

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, submissionId))
      .for('update');
    if (!existing) return null;

    const [asg] = await tx
      .select()
      .from(assignments)
      .where(eq(assignments.id, existing.assignmentId))
      .for('update');

    const now = new Date();
    const existingCommon = ((asg?.commonErrors as string[] | null) ?? []).slice();
    const alreadyExists = existingCommon.some(
      (item) => item.trim().toLowerCase() === trimmed.toLowerCase()
    );
    const nextCommonErrors = alreadyExists ? existingCommon : [...existingCommon, trimmed];

    if (asg && !alreadyExists) {
      await tx
        .update(assignments)
        .set({ commonErrors: nextCommonErrors })
        .where(eq(assignments.id, asg.id));
    }

    let resultRow = existing;
    const draft = (existing.aiDraft as AIDraftEvaluation | null) ?? null;
    if (draft) {
      const updatedDraft: AIDraftEvaluation = {
        ...draft,
        missedErrors: [...(draft.missedErrors ?? []), trimmed],
      };
      const [updated] = await tx
        .update(submissions)
        .set({ aiDraft: updatedDraft, ...getSubmissionAdminStampFields(), updatedAt: now })
        .where(eq(submissions.id, submissionId))
        .returning();
      if (!updated) return null;
      resultRow = updated;
    }

    if (actor) {
      await appendAudit(
        {
          category: 'ai',
          actorId: actor.id,
          actorName: actor.name,
          actorRole: actor.role ?? 'dosen',
          action: 'Flagged AI Grading Miss',
          target: submissionId,
          targetId: submissionId,
          courseId: existing.courseId,
          details: trimmed,
        },
        tx
      );
    }

    return {
      submission: mapSubmissionRow(resultRow, false),
      commonErrors: nextCommonErrors,
    };
  });
}

export async function markSubmissionFeedbackRead(
  submissionId: string,
  actedOn?: boolean,
  options?: { maskForStudent?: boolean; requireReleased?: boolean }
): Promise<Submission | null> {
  const db = getDb();
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, submissionId))
      .for('update');
    if (!existing) return null;

    if (options?.requireReleased && !existing.released) {
      throw Object.assign(new Error('Grade and feedback have not been released yet.'), {
        status: 409,
      });
    }

    const [updated] = await tx
      .update(submissions)
      .set({
        feedbackReadAt: existing.feedbackReadAt ?? new Date().toISOString(),
        feedbackActedOn: actedOn ? true : existing.feedbackActedOn,
        ...getSubmissionAdminStampFields(),
        updatedAt: new Date(),
      })
      .where(eq(submissions.id, submissionId))
      .returning();
    return updated ? mapSubmissionRow(updated, Boolean(options?.maskForStudent)) : null;
  });
}

export async function requestSubmissionRevision(params: {
  submissionId: string;
  note: string;
  dueAt?: string;
  actor: { id: string; name: string; role: string };
  now?: Date;
}): Promise<Submission | null> {
  const db = getDb();
  const now = params.now ?? new Date();
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, params.submissionId))
      .for('update');
    if (!existing) return null;
    const lecturerView = mapSubmissionRow(existing, false);
    const check = canRequestRevision(lecturerView);
    if (!check.ok) {
      const message =
        check.reason === 'already_open'
          ? 'A revision request is already open for this submission.'
          : check.reason === 'not_released'
            ? 'Release the grade before requesting a revision, so the student can read the feedback.'
            : 'Grade the submission before requesting a revision.';
      throw Object.assign(new Error(message), { status: 409, code: `revision_${check.reason}` });
    }
    const request = buildRevisionRequest({
      id: `rr-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      now: now.toISOString(),
      note: params.note,
      dueAt: params.dueAt,
      basedOnRevision: Math.max(1, ((existing.revisions as SubmissionRevision[]) ?? []).length),
      requestedById: params.actor.id,
      requestedByName: params.actor.name,
    });
    const next = applyRevisionRequest(lecturerView, request);
    const [updated] = await tx
      .update(submissions)
      .set({ ...next, ...getSubmissionAdminStampFields(), updatedAt: now })
      .where(eq(submissions.id, existing.id))
      .returning();
    await appendAudit(
      {
        category: 'grades',
        actorId: params.actor.id,
        actorName: params.actor.name,
        actorRole: params.actor.role,
        action: 'Requested Submission Revision',
        target: `${existing.studentId} · ${existing.assignmentId}`,
        targetId: existing.id,
        courseId: existing.courseId,
        details: `Revision ${request.basedOnRevision} -> ${request.basedOnRevision + 1}${params.dueAt ? ` by ${params.dueAt}` : ''}.`,
      },
      tx
    );
    return mapSubmissionRow(updated, false);
  });
}

export async function cancelSubmissionRevisionRequest(params: {
  submissionId: string;
  requestId: string;
  actor: { id: string; name: string; role: string };
  now?: Date;
}): Promise<Submission | null> {
  const db = getDb();
  const now = params.now ?? new Date();
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, params.submissionId))
      .for('update');
    if (!existing) return null;
    const next = cancelRevisionRequestPure(mapSubmissionRow(existing, false), params.requestId);
    if (!next) {
      throw Object.assign(new Error('There is no open revision request with that id.'), {
        status: 409,
        code: 'revision_request_not_open',
      });
    }
    const [updated] = await tx
      .update(submissions)
      .set({ ...next, ...getSubmissionAdminStampFields(), updatedAt: now })
      .where(eq(submissions.id, existing.id))
      .returning();
    await appendAudit(
      {
        category: 'grades',
        actorId: params.actor.id,
        actorName: params.actor.name,
        actorRole: params.actor.role,
        action: 'Cancelled Submission Revision Request',
        target: `${existing.studentId} · ${existing.assignmentId}`,
        targetId: existing.id,
        courseId: existing.courseId,
        details: `Request ${params.requestId} cancelled.`,
      },
      tx
    );
    return mapSubmissionRow(updated, false);
  });
}
