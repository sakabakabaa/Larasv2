/** Takes back a confirmed AI helper action within its hour. */
import * as auditRepo from '../repositories/auditRepo.ts';
import { claimUndo, type AiUndoRow } from '../repositories/aiUndoRepo.ts';
import { revertGradebookChangeSet } from '../repositories/gradebookRepo.ts';
import { undoGradeSetup } from '../repositories/gradeSetupRepo.ts';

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
    details: `Undid an AI helper action (${undo.kind})${skipped.length ? `; ${skipped.length} newer score(s) kept` : ''}.`,
  });
  return { ok: true, skipped };
}
