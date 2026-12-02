import React, { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { Assignment, Submission } from '../../types/lms';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import {
  canRequestRevision,
  getFinalGrade,
  getOpenRevisionRequest,
  listRevisionRounds,
} from '../../shared/submissionRevisions';
import { RevisionRoundCard } from './RevisionRoundCard';
import { RequestRevisionDialog } from './RequestRevisionDialog';

/** Lecturer: revision rounds of one submission, plus the request / cancel actions. */
export const RevisionPanel: React.FC<{
  submission: Submission;
  assignment: Assignment;
}> = ({ submission, assignment }) => {
  const t = useT();
  const { requestRevision, cancelRevisionRequest, students } = useLMS();
  const student = students.find((s) => s.id === submission.studentId);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const rounds = listRevisionRounds(submission, assignment);
  const final = getFinalGrade(submission);
  const open = getOpenRevisionRequest(submission);
  const check = canRequestRevision(submission);

  const send = async (note: string, dueAt?: string) => {
    setBusy(true);
    const res = await requestRevision(submission.id, { note, dueAt });
    setBusy(false);
    if (res.ok) setDialogOpen(false);
  };

  return (
    <section aria-label={t('revision.history.title')} className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
          {t('revision.history.title')}
        </h4>
        {!open && (
          <button
            type="button"
            disabled={!check.ok}
            title={!check.ok && check.reason === 'not_released' ? t('revision.request.needsRelease') : undefined}
            onClick={() => setDialogOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)] disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            {t('revision.request.button')}
          </button>
        )}
      </div>

      {!open && !check.ok && check.reason === 'not_released' && (
        <p className="text-[11px] text-[var(--text-ink-3)]">{t('revision.request.needsRelease')}</p>
      )}

      {open && (
        <div className="rounded-xl border border-[var(--semantic-warning)] bg-[var(--semantic-warning-tint)] p-3 space-y-2">
          <p className="text-xs font-semibold text-[var(--text-ink)]">{t('revision.open.title')}</p>
          <p className="text-xs text-[var(--text-ink-2)]">{t('revision.open.waiting')}</p>
          <p className="text-xs text-[var(--text-ink-2)] whitespace-pre-wrap">{open.note}</p>
          {open.dueAt && (
            <p className="text-[11px] text-[var(--text-ink-3)]">
              {t('revision.open.due', { date: new Date(open.dueAt).toLocaleDateString() })}
            </p>
          )}
          <button
            type="button"
            onClick={() => void cancelRevisionRequest(submission.id, open.id)}
            className="text-[11px] font-semibold text-[var(--semantic-danger)] hover:underline"
          >
            {t('revision.open.cancelBtn')}
          </button>
        </div>
      )}

      <div className="space-y-2">
        {rounds
          .slice()
          .reverse()
          .map((round) => (
            <RevisionRoundCard
              key={round.version}
              round={round}
              submissionId={submission.id}
              isFinal={Boolean(final) && final!.revision === round.version}
              provisional={Boolean(final?.provisional)}
              defaultOpen={round.isLatest}
            />
          ))}
      </div>

      {dialogOpen && (
        <RequestRevisionDialog
          studentName={student?.name ?? ''}
          assignmentTitle={assignment.title}
          busy={busy}
          onSubmit={send}
          onClose={() => setDialogOpen(false)}
        />
      )}
    </section>
  );
};
