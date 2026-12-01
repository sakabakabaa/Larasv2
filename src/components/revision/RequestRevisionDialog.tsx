import React, { useState } from 'react';
import { Send, X } from 'lucide-react';
import { useT } from '../../i18n';
import { DateField } from '../ui/controls';

export const RequestRevisionDialog: React.FC<{
  studentName: string;
  assignmentTitle: string;
  busy: boolean;
  onSubmit: (note: string, dueAt?: string) => void;
  onClose: () => void;
}> = ({ studentName, assignmentTitle, busy, onSubmit, onClose }) => {
  const t = useT();
  const [note, setNote] = useState(() => t('revision.request.noteDefault'));
  const [due, setDue] = useState('');
  const valid = note.trim().length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="request-revision-title"
      className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-lg w-full overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-2">
          <div>
            <h3 id="request-revision-title" className="text-base font-semibold text-[var(--text-ink)]">
              {t('revision.request.title')}
            </h3>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
              {studentName} · {assignmentTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('revision.request.cancel')}
            className="p-1.5 rounded-lg hover:bg-[var(--bg-surface-2)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 space-y-4">
          <p className="text-xs text-[var(--text-ink-2)]">{t('revision.request.desc')}</p>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[var(--text-ink)]">{t('revision.request.noteLabel')}</span>
            <textarea
              rows={4}
              value={note}
              maxLength={2000}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-ink)]"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[var(--text-ink)]">{t('revision.request.dueLabel')}</span>
            <DateField
              value={due}
              onChange={(e) => setDue(e.target.value)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-ink)]"
            />
          </label>
        </div>
        <div className="px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
          >
            {t('revision.request.cancel')}
          </button>
          <button
            type="button"
            disabled={!valid || busy}
            onClick={() => onSubmit(note.trim(), due ? new Date(`${due}T23:59:00`).toISOString() : undefined)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white disabled:opacity-40"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
            {busy ? '...' : t('revision.request.submit')}
          </button>
        </div>
      </div>
    </div>
  );
};
