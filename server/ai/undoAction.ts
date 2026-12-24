/** Takes back a confirmed AI helper action within its hour. */
import * as auditRepo from '../repositories/auditRepo.ts';
import { claimUndo, type AiUndoRow } from '../repositories/aiUndoRepo.ts';
import { revertGradebookChangeSet } from '../repositories/gradebookRepo.ts';
import { undoCourseItemChange, undoCourseItemRemoval } from '../repositories/courseItemRepo.ts';
import { undoTidy } from '../repositories/fileTidyRepo.ts';
import { undoGradeSetup } from '../repositories/gradeSetupRepo.ts';
import { undoGrades, undoSharing, type GradeUndoItem, type SharingUndo } from '../repositories/gradingUndoRepo.ts';
import { undoAnswer, undoEnrollments, undoReminders, type EnrollmentUndo } from '../repositories/peopleUndoRepo.ts';
import { cancelSubmissionRevisionRequest } from '../repositories/submissionsRepo.ts';

export async function undoLecturerAction(
  lecturer: { id: string; name: string },
  undo: AiUndoRow
): Promise<{ ok: true; skipped: string[] }> {
  if (undo.usedAt || undo.expiresAt.getTime() <= Date.now()) throw new Error('This can no longer be undone.');
  const data = undo.data as Record<string, unknown>;
  let skipped: string[] = [];

  if (undo.kind === 'scores') {
    const result = await revertGradebookChangeSet({
      courseId: undo.courseId,
      changeSetId: String(data.changeSetId),
      actorId: lecturer.id,
      actorName: lecturer.name,
      actorRole: 'dosen',
    });
    if (!result.ok) throw new Error(result.error);
    await claimUndo(undo.id);
    skipped = result.skipped;
  } else if (undo.kind === 'grade_setup') {
    await undoGradeSetup(undo.id, undo.courseId, data);
  } else if (undo.kind === 'course_item') {
    await undoCourseItemChange(undo.id, data);
  } else if (undo.kind === 'course_item_removed') {
    await undoCourseItemRemoval(undo.id, data);
  } else if (undo.kind === 'enrollments') {
    skipped = await undoEnrollments(undo.id, data as unknown as EnrollmentUndo);
  } else if (undo.kind === 'answer') {
    await undoAnswer(undo.id, String(data.replyId));
  } else if (undo.kind === 'reminders') {
    await undoReminders(undo.id, data.ids as string[]);
  } else if (undo.kind === 'files_tidy') {
    skipped = (await undoTidy({ courseId: undo.courseId, actorId: lecturer.id, undoId: undo.id })).keptNames;
  } else if (undo.kind === 'grades') {
    skipped = await undoGrades(undo.id, data.items as GradeUndoItem[]);
  } else if (undo.kind === 'sharing') {
    skipped = await undoSharing(undo.id, data as unknown as SharingUndo, lecturer);
  } else if (undo.kind === 'revisions') {
    if (!(await claimUndo(undo.id))) throw new Error('This can no longer be undone.');
    for (const item of data.items as Array<{ submissionId: string; requestId: string; name: string }>) {
      try {
        await cancelSubmissionRevisionRequest({
          submissionId: item.submissionId,
          requestId: item.requestId,
          actor: { ...lecturer, role: 'dosen' },
        });
      } catch {
        // The student already handed in again; that work stays.
        skipped.push(item.name);
      }
    }
  } else {
    throw new Error('This can no longer be undone.');
  }

  await auditRepo.appendAudit({
    category: 'ai',
    actorId: lecturer.id,
    actorName: lecturer.name,
    actorRole: 'dosen',
    courseId: undo.courseId,
    action: 'AI Action: Undone',
    target: undo.title,
    targetId: undo.id,
    details: `Undid an AI helper action (${undo.kind})${skipped.length ? `; ${skipped.length} item(s) changed later and kept` : ''}.`,
  });
  return { ok: true, skipped };
}
