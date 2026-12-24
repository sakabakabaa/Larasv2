/** AI helper tool that sorts the files of a course into folders, with the same plan and undo as "Tidy files" on the File page. */
import type { AgentToolDeclaration } from '../aiService.ts';
import * as auditRepo from '../repositories/auditRepo.ts';
import { applyTidyPlan, buildTidyPlan } from '../repositories/fileTidyRepo.ts';
import { TIDY_REVIEW_FOLDER } from '../../src/shared/fileTidy.ts';
import type { ExecutedLecturerActionResult, LecturerActionProposal, TidyFilesActionPayload } from '../../src/shared/lecturerAssistant.ts';

export const TIDY_TOOLS: AgentToolDeclaration[] = [
  {
    name: 'propose_tidy_files',
    description:
      'Prepare sorting all loose files of this course into chapter folders with clear names. Fixed rules decide where each file goes; you cannot change the plan. Files already in a folder stay there. For a single file use propose_change_file.',
    parameters: { type: 'object', properties: {} },
  },
];

/** Runs this tool. Returns null when it is another one. */
export async function runTidyTool(
  toolName: string,
  ctx: { courseId: string; propose: (proposal: Omit<LecturerActionProposal, 'id' | 'courseId'>) => string }
): Promise<Record<string, unknown> | null> {
  if (toolName !== 'propose_tidy_files') return null;
  const plan = await buildTidyPlan(ctx.courseId);
  if (plan.moves.length === 0 && plan.duplicates.length === 0) throw new Error('Every file is in a folder already. There is nothing to tidy.');
  const folders = new Map<string, number>();
  for (const m of plan.moves) folders.set(m.path[0], (folders.get(m.path[0]) ?? 0) + 1);
  const payload: TidyFilesActionPayload = {
    token: plan.token,
    files: plan.moves.length,
    renamed: plan.moves.filter((m) => m.name !== m.from).length,
    copies: plan.duplicates.length,
    folders: [...folders].map(([name, count]) => ({ name, count })),
  };
  const proposalId = ctx.propose({ actionType: 'tidy_files', summary: `Tidy ${payload.files} files`, payload });
  return {
    status: 'proposed', proposalId, files: payload.files, renamed: payload.renamed, exactCopiesToTrash: payload.copies, folders: payload.folders,
    unclear: folders.get(TIDY_REVIEW_FOLDER) ?? 0,
    message: 'The card is shown, with a button to see every file. Nothing has moved yet. It can be undone for 7 days.',
  };
}

export async function executeTidyFiles(
  lecturer: { id: string; name: string },
  courseId: string,
  raw: Record<string, unknown>
): Promise<ExecutedLecturerActionResult> {
  if (typeof raw.token !== 'string') throw new Error('Invalid plan.');
  const done = await applyTidyPlan({ courseId, actorId: lecturer.id, token: raw.token });
  if (!done) throw new Error('Nothing was moved. The files are different since this card was made. Ask the helper again.');
  await auditRepo.appendAudit({
    category: 'ai',
    actorId: lecturer.id,
    actorName: lecturer.name,
    actorRole: 'dosen',
    courseId,
    action: 'AI Action: Tidied Files',
    target: `${done.moved} files`,
    targetId: courseId,
    details: `Confirmed AI proposal: ${done.moved} file(s) into folders, ${done.folders} new; ${done.trashed} exact copies moved to the trash.`,
  });
  return { ok: true, actionType: 'tidy_files', courseId, createdId: courseId, title: `${done.moved} files`, count: done.moved, entityKind: 'file', undo: done.undo };
}
