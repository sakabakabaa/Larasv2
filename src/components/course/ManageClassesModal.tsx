import React, { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api, generateRequestId, toApiError, unwrapResult } from '../../data/api';
import type { ClassSection, CourseSectionsListing } from '../../data/api/types';
import { SECTIONS_PER_COURSE_MAX, SECTION_NAME_MAX } from '../../shared/courseSections';
import { useT } from '../../i18n';
import { AnimatedModal } from '../motion';
import { sectionErrorMessage } from './useCourseSections';

interface Props {
  open: boolean;
  onClose: () => void;
  courseId: string;
  sections: ClassSection[];
  unassignedCount: number;
  /** Called with the fresh listing after every successful change. */
  onListing: (listing: CourseSectionsListing) => void;
  pushToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const iconBtn =
  'p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] hover:text-[var(--text-ink)] disabled:opacity-40 disabled:hover:bg-transparent disabled:cursor-not-allowed';

export const ManageClassesModal: React.FC<Props> = ({
  open,
  onClose,
  courseId,
  sections,
  unassignedCount,
  onListing,
  pushToast,
}) => {
  const t = useT();
  const [newName, setNewName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setNewName('');
      setEditingId(null);
      setError(null);
    }
  }, [open]);

  const atLimit = sections.length >= SECTIONS_PER_COURSE_MAX;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(sectionErrorMessage(t, toApiError(err)));
    } finally {
      setBusy(false);
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || busy || atLimit) return;
    void run(async () => {
      const data = unwrapResult(await api.courseSections.create(courseId, newName, generateRequestId()));
      onListing(data);
      setNewName('');
      pushToast(t('sections.toast.created', { name: data.section.name }), 'success');
    });
  };

  const handleRename = (e: React.FormEvent, sectionId: string) => {
    e.preventDefault();
    if (!editName.trim() || busy) return;
    void run(async () => {
      const data = unwrapResult(
        await api.courseSections.rename(courseId, sectionId, editName, generateRequestId())
      );
      onListing(data);
      setEditingId(null);
      pushToast(t('sections.toast.renamed', { name: data.section.name }), 'success');
    });
  };

  const handleRemove = (section: ClassSection) => {
    void run(async () => {
      const data = unwrapResult(
        await api.courseSections.remove(courseId, section.id, generateRequestId())
      );
      onListing(data);
      pushToast(t('sections.toast.removed', { name: section.name }), 'success');
    });
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={onClose}
      ariaLabel={t('sections.manageTitle')}
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full max-h-[85vh] overflow-y-auto p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-[var(--text-ink)]">{t('sections.manageTitle')}</h3>
        <button type="button" aria-label={t('sections.close')} onClick={onClose} className={iconBtn}>
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {sections.length === 0 ? (
        <p className="text-sm text-[var(--text-ink-2)]">{t('sections.empty')}</p>
      ) : (
        <ul className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
          {sections.map((section) => {
            const label = t('sections.label', { name: section.name });
            const editing = editingId === section.id;
            const canRemove = section.studentCount === 0;
            return (
              <li key={section.id} className="px-3 py-2.5">
                {editing ? (
                  <form onSubmit={(e) => handleRename(e, section.id)} className="flex items-center gap-1.5">
                    <input
                      autoFocus
                      value={editName}
                      maxLength={SECTION_NAME_MAX}
                      onChange={(e) => setEditName(e.target.value)}
                      aria-label={t('sections.rename', { name: label })}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                    />
                    <button
                      type="submit"
                      disabled={busy || !editName.trim()}
                      aria-label={t('common.save')}
                      className={iconBtn}
                    >
                      <Check className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={t('common.cancel')}
                      onClick={() => setEditingId(null)}
                      className={iconBtn}
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-[var(--text-ink)] truncate">{label}</p>
                      <p className="text-xs text-[var(--text-ink-3)] tabular-nums">
                        {t('sections.studentCount', { count: section.studentCount })}
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label={t('sections.rename', { name: label })}
                      disabled={busy}
                      onClick={() => {
                        setEditingId(section.id);
                        setEditName(section.name);
                        setError(null);
                      }}
                      className={iconBtn}
                    >
                      <Pencil className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={t('sections.removeClass', { name: label })}
                      title={canRemove ? undefined : t('sections.removeBlocked')}
                      disabled={busy || !canRemove}
                      onClick={() => handleRemove(section)}
                      className={iconBtn}
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
                {!canRemove && !editing && (
                  <p className="text-[11px] text-[var(--text-ink-3)] mt-1">{t('sections.removeBlocked')}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {sections.length > 0 && (
        <p className="text-xs text-[var(--text-ink-3)] tabular-nums">
          {t('sections.unassigned')}: {unassignedCount}
        </p>
      )}

      <form onSubmit={handleAdd} className="space-y-1.5">
        <div className="flex items-center gap-2">
          <input
            value={newName}
            maxLength={SECTION_NAME_MAX}
            disabled={atLimit}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t('sections.namePlaceholder')}
            aria-label={t('sections.newName')}
            className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={busy || atLimit || !newName.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {t('sections.add')}
          </button>
        </div>
        {atLimit && (
          <p className="text-xs text-[var(--text-ink-3)]">{t('sections.limit', { max: SECTIONS_PER_COURSE_MAX })}</p>
        )}
      </form>

      {error && (
        <p role="alert" className="text-xs text-[var(--semantic-danger)]">
          {error}
        </p>
      )}
    </AnimatedModal>
  );
};
