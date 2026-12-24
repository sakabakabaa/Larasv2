import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronRight, Copy, Folder, FolderSearch, RotateCcw, WandSparkles, X } from 'lucide-react';
import { generateRequestId, getApi } from '../../data/api';
import type { TidyPlanResponse } from '../../data/api/types';
import { useLMS } from '../../context/LMSContext';
import { useI18n } from '../../i18n';
import { TIDY_REVIEW_FOLDER } from '../../shared/fileTidy';
import { AnimatedModal } from '../motion';

interface TidyFilesModalProps {
  open: boolean;
  courseId: string;
  onClose: () => void;
  /** Only shows the plan; the helper card is where it gets confirmed. */
  viewOnly?: boolean;
}

export const TidyFilesModal: React.FC<TidyFilesModalProps> = ({ open, courseId, onClose, viewOnly = false }) => {
  const { t, formatDateTime } = useI18n();
  const { pushToast, refreshWorkspace } = useLMS();
  const [plan, setPlan] = useState<TidyPlanResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setPlan(null);
    const res = await getApi().files.getTidyPlan(courseId);
    if (res.ok) setPlan(res.data);
    else setError(res.error.message);
  }, [courseId]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    void load();
  }, [open, load]);

  const groups = useMemo(() => {
    const byFolder = new Map<string, TidyPlanResponse['moves']>();
    for (const move of plan?.moves ?? []) {
      const key = move.path.join(' / ');
      byFolder.set(key, [...(byFolder.get(key) ?? []), move]);
    }
    return [...byFolder];
  }, [plan]);

  const renamed = plan?.moves.filter((m) => m.name !== m.from).length ?? 0;
  const empty = plan !== null && plan.moves.length === 0 && plan.duplicates.length === 0;

  const apply = async () => {
    if (!plan) return;
    setBusy(true);
    setError(null);
    const res = await getApi().files.applyTidyPlan(courseId, plan.token, generateRequestId());
    if (res.ok) {
      pushToast(t('files.tidy.done', { count: res.data.moved }), 'success');
      await refreshWorkspace();
      onClose();
    } else {
      setError(res.error.message);
      await load();
    }
    setBusy(false);
  };

  const undo = async () => {
    if (!plan?.undo) return;
    setBusy(true);
    setError(null);
    const res = await getApi().files.undoTidy(courseId, plan.undo.id, generateRequestId());
    if (res.ok) {
      pushToast(
        res.data.kept > 0
          ? t('files.tidy.undoneSome', { count: res.data.restored, kept: res.data.kept })
          : t('files.tidy.undone', { count: res.data.restored }),
        'success'
      );
      await refreshWorkspace();
    } else {
      setError(res.error.message);
    }
    await load();
    setBusy(false);
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={() => !busy && onClose()}
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden"
      ariaLabel={t('files.tidy.title')}
    >
      <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[var(--text-ink)]">{t('files.tidy.title')}</h3>
          <p className="text-xs text-[var(--text-ink-3)] mt-0.5">{t('files.tidy.note')}</p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label={t('common.close')}
          className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 overflow-y-auto flex-1 min-h-0 space-y-3 text-xs">
        {error && (
          <div role="alert" className="rounded-lg border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)] px-3 py-2 text-[var(--semantic-danger)]">
            {error}
          </div>
        )}

        {plan?.undo && !viewOnly && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[var(--text-ink-2)]">{t('files.tidy.undoUntil', { date: formatDateTime(plan.undo.expiresAt) })}</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void undo()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              {t('files.tidy.undo')}
            </button>
          </div>
        )}

        {!plan && !error && <p className="py-8 text-center text-[var(--text-ink-3)]">{t('files.tidy.loading')}</p>}
        {empty && <p className="py-8 text-center text-[var(--text-ink-3)]">{t('files.tidy.empty')}</p>}

        {plan && !empty && (
          <>
            <p className="font-medium text-[var(--text-ink-2)]">
              {t('files.tidy.summary', { files: plan.moves.length, folders: groups.length, renamed })}
            </p>
            <div className="rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden">
              {groups.map(([folder, moves]) => {
                const review = folder === TIDY_REVIEW_FOLDER;
                return (
                  <details key={folder} className="group">
                    <summary className="flex items-center gap-2 px-3 py-2.5 cursor-pointer list-none hover:bg-[var(--bg-surface-2)]">
                      <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--text-ink-3)] transition-transform group-open:rotate-90" aria-hidden="true" />
                      {review ? (
                        <FolderSearch className="w-4 h-4 shrink-0 text-[var(--semantic-warning)]" aria-hidden="true" />
                      ) : (
                        <Folder className="w-4 h-4 shrink-0 text-[var(--semantic-info)]" aria-hidden="true" />
                      )}
                      <span className="flex-1 min-w-0 break-words font-medium text-[var(--text-ink)]">{folder}</span>
                      <span className="font-mono-tabular text-[var(--text-ink-3)]">{moves.length}</span>
                    </summary>
                    <ul className="px-3 pb-3 pl-9 space-y-1 text-[var(--text-ink-2)]">
                      {moves.map((m) => (
                        <li key={m.fileId} className="flex flex-wrap items-center gap-x-1.5 break-all">
                          {m.name !== m.from && (
                            <>
                              <span className="text-[var(--text-ink-3)]">{m.from}</span>
                              <ArrowRight className="w-3 h-3 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
                            </>
                          )}
                          <span>{m.name}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                );
              })}
              {plan.duplicates.length > 0 && (
                <details className="group">
                  <summary className="flex items-center gap-2 px-3 py-2.5 cursor-pointer list-none hover:bg-[var(--bg-surface-2)]">
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[var(--text-ink-3)] transition-transform group-open:rotate-90" aria-hidden="true" />
                    <Copy className="w-4 h-4 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
                    <span className="flex-1 min-w-0 font-medium text-[var(--text-ink)]">{t('files.tidy.duplicates')}</span>
                    <span className="font-mono-tabular text-[var(--text-ink-3)]">{plan.duplicates.length}</span>
                  </summary>
                  <ul className="px-3 pb-3 pl-9 space-y-1 text-[var(--text-ink-2)] break-all">
                    {plan.duplicates.map((d) => (
                      <li key={d.fileId}>{d.name}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </>
        )}
      </div>

      <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] flex justify-end gap-2 shrink-0">
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="px-3.5 py-2 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
        >
          {t(viewOnly ? 'common.close' : 'common.cancel')}
        </button>
        {!viewOnly && <button
          type="button"
          disabled={busy || !plan || empty}
          onClick={() => void apply()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-40"
        >
          <WandSparkles className="w-3.5 h-3.5" aria-hidden="true" />
          {busy ? t('common.saving') : t('files.tidy.apply')}
        </button>}
      </div>
    </AnimatedModal>
  );
};
