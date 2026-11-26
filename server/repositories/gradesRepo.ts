import { and, desc, eq, inArray } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { assignments, gradeReleases, submissions } from '../db/schema.ts';
import type { AIDraftEvaluation, GradeReleaseRecord, Submission } from '../../src/types/lms.ts';
import { mapSubmissionRow } from './submissionsRepo.ts';

export function isAiDraftStale(
  draft: AIDraftEvaluation,
  submissionRevisionCount: number,
  rubricUpdatedAt: Date,
  now = new Date()
): boolean {
  const generatedMs = Date.parse(String(draft.generatedAt ?? ''));
  const rubricMs = rubricUpdatedAt.getTime();
  const nowMs = now.getTime();
  if (!Number.isFinite(generatedMs) || !Number.isFinite(rubricMs) || !Number.isFinite(nowMs)) {
    return true;
  }
  if (typeof draft.generatedForRevision !== 'number' || !Number.isFinite(draft.generatedForRevision)) {
    return true;
  }
  return (
    draft.generatedForRevision !== submissionRevisionCount ||
    generatedMs < rubricMs ||
    generatedMs > nowMs
  );
}

export async function listGradeReleasesForCourses(
  courseIds: string[]
): Promise<GradeReleaseRecord[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const rows = await db
    .select()
    .from(gradeReleases)
    .where(inArray(gradeReleases.courseId, courseIds))
    .orderBy(desc(gradeReleases.releasedAt));

  return rows.map((r) => ({
    id: r.id,
    courseId: r.courseId,
    assignmentTitle: r.assignmentTitle,
    count: r.count,
    releasedBy: r.releasedBy,
    releasedAt: r.releasedAtLabel,
  }));
}

export async function gradeSubmissionRecord(params: {
  submissionId: string;
  score: number;
  rubricScores: Record<string, number>;
  feedback: string;
  releaseNow: boolean;
  releasedById: string;
  releasedByName: string;
}): Promise<{ submission: Submission; releaseRecord?: GradeReleaseRecord } | null> {
  const db = getDb();
  const now = new Date();
  const nowLabel = `Today, ${now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  })}`;

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, params.submissionId))
      .for('update');
    if (!existing) return null;

    const existingDraft = existing.aiDraft as AIDraftEvaluation | null;
    if (params.releaseNow && existingDraft) {
      const [assignment] = await tx.select({ updatedAt: assignments.updatedAt }).from(assignments).where(eq(assignments.id, existing.assignmentId)).limit(1);
      if (assignment && isAiDraftStale(existingDraft, ((existing.revisions as unknown[]) ?? []).length, assignment.updatedAt, now)) {
        throw Object.assign(new Error('AI draft is stale because the submission or rubric changed. Regenerate it before releasing.'), { status: 409 });
      }
    }
    const nextDraft = existingDraft ? { ...existingDraft, approved: true } : null;

    const shouldRelease = params.releaseNow || existing.released;
    const newlyReleased = params.releaseNow && !existing.released;

    const [updated] = await tx
      .update(submissions)
      .set({
        status: 'graded',
        score: params.score,
        rubricScores: params.rubricScores,
        feedback: params.feedback,
        gradedAt: nowLabel,
        released: shouldRelease,
        releasedAt: newlyReleased ? now : existing.releasedAt,
        releasedAtLabel: newlyReleased ? nowLabel : existing.releasedAtLabel,
        aiDraft: nextDraft,
        updatedAt: now,
      })
      .where(eq(submissions.id, existing.id))
      .returning();

    let releaseRecord: GradeReleaseRecord | undefined;
    if (newlyReleased) {
      const [asg] = await tx
        .select({ title: assignments.title })
        .from(assignments)
        .where(eq(assignments.id, existing.assignmentId))
        .limit(1);

      const relId = `rel-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
      const title = asg?.title ?? 'Assignment';
      await tx.insert(gradeReleases).values({
        id: relId,
        courseId: existing.courseId,
        assignmentId: existing.assignmentId,
        assignmentTitle: title,
        count: 1,
        releasedById: params.releasedById,
        releasedBy: params.releasedByName,
        releasedAtLabel: nowLabel,
        releasedAt: now,
        createdAt: now,
        updatedAt: now,
      });
      releaseRecord = {
        id: relId,
        courseId: existing.courseId,
        assignmentTitle: title,
        count: 1,
        releasedBy: params.releasedByName,
        releasedAt: nowLabel,
      };
    }

    return {
      submission: mapSubmissionRow(updated, false),
      releaseRecord,
    };
  });
}

export async function overrideSubmissionGradeRecord(params: {
  submissionId: string;
  overrideScore: number;
  reason: string;
}): Promise<Submission | null> {
  const db = getDb();
  const [updated] = await db
    .update(submissions)
    .set({
      overrideScore: params.overrideScore,
      overrideReason: params.reason,
      updatedAt: new Date(),
    })
    .where(eq(submissions.id, params.submissionId))
    .returning();
  return updated ? mapSubmissionRow(updated, false) : null;
}

/**
 * Transactionally releases a single graded submission using SELECT ... FOR UPDATE
 * so concurrent release calls never double-release or create duplicate history rows.
 */
export async function releaseSingleSubmissionAtomic(params: {
  submissionId: string;
  releasedById: string;
  releasedByName: string;
}): Promise<{
  submission: Submission;
  releaseRecord?: GradeReleaseRecord;
  alreadyReleased: boolean;
} | null> {
  const db = getDb();
  const now = new Date();
  const nowLabel = `Today, ${now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  })}`;

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(submissions)
      .where(eq(submissions.id, params.submissionId))
      .for('update');
    if (!existing) return null;

    if (existing.released) {
      return {
        submission: mapSubmissionRow(existing, false),
        alreadyReleased: true,
      };
    }

    const existingDraft = existing.aiDraft as AIDraftEvaluation | null;
    if (existingDraft) {
      const [asgMeta] = await tx
        .select({ updatedAt: assignments.updatedAt })
        .from(assignments)
        .where(eq(assignments.id, existing.assignmentId))
        .limit(1);
      if (
        asgMeta &&
        isAiDraftStale(
          existingDraft,
          ((existing.revisions as unknown[]) ?? []).length,
          asgMeta.updatedAt,
          now
        )
      ) {
        throw Object.assign(
          new Error(
            'AI draft is stale because the submission or rubric changed. Regenerate it before releasing.'
          ),
          { status: 409 }
        );
      }
    }

    const [updated] = await tx
      .update(submissions)
      .set({
        released: true,
        releasedAt: now,
        releasedAtLabel: nowLabel,
        updatedAt: now,
      })
      .where(eq(submissions.id, existing.id))
      .returning();

    const [asg] = await tx
      .select({ title: assignments.title })
      .from(assignments)
      .where(eq(assignments.id, existing.assignmentId))
      .limit(1);

    const relId = `rel-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const title = asg?.title ?? 'Assignment';

    await tx.insert(gradeReleases).values({
      id: relId,
      courseId: existing.courseId,
      assignmentId: existing.assignmentId,
      assignmentTitle: title,
      count: 1,
      releasedById: params.releasedById,
      releasedBy: params.releasedByName,
      releasedAtLabel: nowLabel,
      releasedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    return {
      submission: mapSubmissionRow(updated, false),
      releaseRecord: {
        id: relId,
        courseId: existing.courseId,
        assignmentTitle: title,
        count: 1,
        releasedBy: params.releasedByName,
        releasedAt: nowLabel,
      },
      alreadyReleased: false,
    };
  });
}

/**
 * Transactionally batch-releases all graded, unreleased submissions within the lecturer's owned courses
 * using SELECT ... FOR UPDATE to prevent race conditions across concurrent release actions.
 */
export async function releaseBatchGradesAtomic(params: {
  allowedCourseIds: string[];
  courseId?: string;
  assignmentId?: string;
  releasedById: string;
  releasedByName: string;
}): Promise<{
  count: number;
  submissions: Submission[];
  releaseRecord?: GradeReleaseRecord;
}> {
  if (params.allowedCourseIds.length === 0) {
    return { count: 0, submissions: [] };
  }

  const db = getDb();
  const now = new Date();
  const nowLabel = `Today, ${now.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  })}`;

  return await db.transaction(async (tx) => {
    const conditions = [
      inArray(submissions.courseId, params.allowedCourseIds),
      eq(submissions.status, 'graded'),
      eq(submissions.released, false),
    ];
    if (params.courseId) conditions.push(eq(submissions.courseId, params.courseId));
    if (params.assignmentId) conditions.push(eq(submissions.assignmentId, params.assignmentId));

    const targets = await tx
      .select()
      .from(submissions)
      .where(and(...conditions))
      .for('update');

    if (targets.length === 0) {
      return { count: 0, submissions: [] };
    }

    const targetsWithDraft = targets.filter((t) => Boolean(t.aiDraft));
    if (targetsWithDraft.length > 0) {
      const assignmentIds = Array.from(new Set(targetsWithDraft.map((t) => t.assignmentId)));
      const asgRows = await tx
        .select({ id: assignments.id, updatedAt: assignments.updatedAt })
        .from(assignments)
        .where(inArray(assignments.id, assignmentIds));
      const updatedAtByAssignment = new Map(asgRows.map((a) => [a.id, a.updatedAt]));
      for (const target of targetsWithDraft) {
        const draft = target.aiDraft as AIDraftEvaluation;
        const rubricUpdatedAt = updatedAtByAssignment.get(target.assignmentId);
        if (
          rubricUpdatedAt &&
          isAiDraftStale(
            draft,
            ((target.revisions as unknown[]) ?? []).length,
            rubricUpdatedAt,
            now
          )
        ) {
          throw Object.assign(
            new Error(
              'One or more submissions have a stale AI draft because the submission or rubric changed. Regenerate stale drafts before batch releasing.'
            ),
            { status: 409 }
          );
        }
      }
    }

    const targetIds = targets.map((t) => t.id);
    const updatedRows = await tx
      .update(submissions)
      .set({
        released: true,
        releasedAt: now,
        releasedAtLabel: nowLabel,
        updatedAt: now,
      })
      .where(inArray(submissions.id, targetIds))
      .returning();

    let title = 'Batch Grade Release';
    if (params.assignmentId) {
      const [asg] = await tx
        .select({ title: assignments.title })
        .from(assignments)
        .where(eq(assignments.id, params.assignmentId))
        .limit(1);
      if (asg) title = asg.title;
    }

    const primaryCourseId = params.courseId ?? targets[0].courseId;
    const relId = `rel-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

    await tx.insert(gradeReleases).values({
      id: relId,
      courseId: primaryCourseId,
      assignmentId: params.assignmentId ?? null,
      assignmentTitle: title,
      count: updatedRows.length,
      releasedById: params.releasedById,
      releasedBy: params.releasedByName,
      releasedAtLabel: nowLabel,
      releasedAt: now,
      createdAt: now,
      updatedAt: now,
    });

    return {
      count: updatedRows.length,
      submissions: updatedRows.map((r) => mapSubmissionRow(r, false)),
      releaseRecord: {
        id: relId,
        courseId: primaryCourseId,
        assignmentTitle: title,
        count: updatedRows.length,
        releasedBy: params.releasedByName,
        releasedAt: nowLabel,
      },
    };
  });
}
