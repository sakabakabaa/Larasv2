import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { submissions } from '../db/schema.ts';
import type {
  AIDraftEvaluation,
  Submission,
  SubmissionRevision,
  SubmissionStatus,
  TextAnnotation,
} from '../../src/types/lms.ts';

export function mapSubmissionRow(
  row: typeof submissions.$inferSelect,
  maskUnreleasedForStudent = false
): Submission {
  const hideGrades = maskUnreleasedForStudent && !row.released;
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
    audioDurationSec: row.audioDurationSec ?? undefined,
    revisions: row.revisions as SubmissionRevision[],
    score: hideGrades ? undefined : (row.score ?? undefined),
    overrideScore: hideGrades ? undefined : (row.overrideScore ?? undefined),
    overrideReason: hideGrades ? undefined : (row.overrideReason ?? undefined),
    rubricScores: hideGrades
      ? undefined
      : ((row.rubricScores as Record<string, number> | null) ?? undefined),
    annotations: hideGrades ? [] : (row.annotations as TextAnnotation[]),
    feedback: hideGrades ? undefined : (row.feedback ?? undefined),
    gradedAt: hideGrades ? undefined : (row.gradedAt ?? undefined),
    released: row.released,
    releasedAt: row.releasedAtLabel ?? (row.releasedAt ? row.releasedAt.toISOString() : undefined),
    isLate: row.isLate,
    aiDraft: hideGrades
      ? undefined
      : ((row.aiDraft as AIDraftEvaluation | null) ?? undefined),
    feedbackReadAt: row.feedbackReadAt ?? undefined,
    feedbackActedOn: row.feedbackActedOn,
  };
}

export async function listSubmissionsForCourses(
  courseIds: string[],
  options?: { studentId?: string }
): Promise<Submission[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const rows = options?.studentId
    ? await db
        .select()
        .from(submissions)
        .where(
          and(
            inArray(submissions.courseId, courseIds),
            eq(submissions.studentId, options.studentId)
          )
        )
    : await db.select().from(submissions).where(inArray(submissions.courseId, courseIds));

  const mask = Boolean(options?.studentId);
  return rows.map((r) => mapSubmissionRow(r, mask));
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

export async function upsertStudentSubmission(params: {
  assignmentId: string;
  courseId: string;
  studentId: string;
  mode: 'typed' | 'file' | 'audio' | 'paper_scan';
  textResponse?: string;
  attachmentName?: string;
  attachmentStoragePath?: string;
  audioDurationSec?: number;
}): Promise<Submission> {
  const db = getDb();
  const now = new Date();
  const submittedAt = `Today, ${now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  })}`;

  return await db.transaction(async (tx) => {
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

    if (existing) {
      const prevRevs = (existing.revisions as SubmissionRevision[]) ?? [];
      const nextRev: SubmissionRevision = {
        version: prevRevs.length + 1,
        submittedAt,
        mode: params.mode,
        textResponse: params.textResponse,
        attachmentName: params.attachmentName,
        audioDurationSec: params.audioDurationSec,
      };
      const [updated] = await tx
        .update(submissions)
        .set({
          status: 'submitted',
          submittedAt,
          submissionMode: params.mode,
          textResponse: params.textResponse ?? existing.textResponse,
          attachmentName: params.attachmentName ?? existing.attachmentName,
          attachmentStoragePath:
            params.attachmentStoragePath ?? existing.attachmentStoragePath,
          audioDurationSec: params.audioDurationSec ?? existing.audioDurationSec,
          revisions: [...prevRevs, nextRev],
          released: false,
          updatedAt: now,
        })
        .where(eq(submissions.id, existing.id))
        .returning();
      return mapSubmissionRow(updated, false);
    }

    const id = `sub-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const firstRev: SubmissionRevision = {
      version: 1,
      submittedAt,
      mode: params.mode,
      textResponse: params.textResponse,
      attachmentName: params.attachmentName,
      audioDurationSec: params.audioDurationSec,
    };

    const [created] = await tx
      .insert(submissions)
      .values({
        id,
        assignmentId: params.assignmentId,
        courseId: params.courseId,
        studentId: params.studentId,
        status: 'submitted',
        submittedAt,
        submissionMode: params.mode,
        textResponse: params.textResponse ?? null,
        attachmentName: params.attachmentName ?? null,
        attachmentStoragePath: params.attachmentStoragePath ?? null,
        audioDurationSec: params.audioDurationSec ?? null,
        revisions: [firstRev],
        annotations: [],
        released: false,
        isLate: false,
        feedbackActedOn: false,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return mapSubmissionRow(created, false);
  });
}

export async function addAnnotationToSubmission(
  submissionId: string,
  annotation: { quote: string; comment: string; author: string }
): Promise<Submission | null> {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .limit(1);
  if (!existing) return null;

  const list = (existing.annotations as TextAnnotation[]) ?? [];
  const next: TextAnnotation = {
    id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    quote: annotation.quote,
    comment: annotation.comment,
    author: annotation.author,
    createdAt: 'Just now',
  };

  const [updated] = await db
    .update(submissions)
    .set({ annotations: [...list, next], updatedAt: new Date() })
    .where(eq(submissions.id, submissionId))
    .returning();
  return updated ? mapSubmissionRow(updated, false) : null;
}

export async function setAiDraftOnSubmission(
  submissionId: string,
  draft: AIDraftEvaluation
): Promise<Submission | null> {
  const db = getDb();
  const [updated] = await db
    .update(submissions)
    .set({ aiDraft: draft, updatedAt: new Date() })
    .where(eq(submissions.id, submissionId))
    .returning();
  return updated ? mapSubmissionRow(updated, false) : null;
}

export async function flagAiMissedErrorOnSubmission(
  submissionId: string,
  errorNote: string
): Promise<Submission | null> {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .limit(1);
  if (!existing || !existing.aiDraft) return null;

  const draft = existing.aiDraft as AIDraftEvaluation;
  const updatedDraft: AIDraftEvaluation = {
    ...draft,
    missedErrors: [...(draft.missedErrors ?? []), errorNote],
  };

  const [updated] = await db
    .update(submissions)
    .set({ aiDraft: updatedDraft, updatedAt: new Date() })
    .where(eq(submissions.id, submissionId))
    .returning();
  return updated ? mapSubmissionRow(updated, false) : null;
}

export async function markSubmissionFeedbackRead(
  submissionId: string,
  actedOn?: boolean
): Promise<Submission | null> {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .limit(1);
  if (!existing) return null;

  const [updated] = await db
    .update(submissions)
    .set({
      feedbackReadAt: existing.feedbackReadAt ?? 'Just now',
      feedbackActedOn: actedOn ? true : existing.feedbackActedOn,
      updatedAt: new Date(),
    })
    .where(eq(submissions.id, submissionId))
    .returning();
  return updated ? mapSubmissionRow(updated, false) : null;
}
