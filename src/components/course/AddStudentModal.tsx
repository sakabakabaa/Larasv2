import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api, generateRequestId, toApiError, unwrapResult } from '../../data/api';
import type { ClassSection, EnrollStudentStatus } from '../../data/api/types';
import type { AuthUser, HeldClassScore } from '../../types/lms';
import { useT } from '../../i18n';
import { AnimatedModal } from '../motion';
import { sectionErrorMessage } from './useCourseSections';
import { Select } from '../ui/controls';

interface Props {
  open: boolean;
  onClose: () => void;
  courseId: string;
  sections: ClassSection[];
  /** Section preselected in the picker ('' = none). */
  defaultSectionId?: string;
  onAdded: (result: { status: EnrollStudentStatus; student: AuthUser | null; heldScores?: HeldClassScore[] }) => void;
}

export const AddStudentModal: React.FC<Props> = ({
  open,
  onClose,
  courseId,
  sections,
  defaultSectionId = '',
  onAdded,
}) => {
  const t = useT();
  const [nim, setNim] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setNim('');
      setSectionId(defaultSectionId);
      setError(null);
    }
  }, [open, defaultSectionId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nim.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    try {
      const data = unwrapResult(
        await api.courseSections.addStudent(
          courseId,
          { nim: clean, ...(sectionId ? { sectionId } : {}) },
          generateRequestId()
        )
      );
      onAdded(data);
      onClose();
    } catch (err) {
      setError(sectionErrorMessage(t, toApiError(err)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={onClose}
      ariaLabel={t('sections.addStudentTitle')}
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-sm w-full p-5"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-[var(--text-ink)]">{t('sections.addStudentTitle')}</h3>
          <button
            type="button"
            aria-label={t('sections.close')}
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div>
          <label htmlFor="add-student-nim" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
            {t('sections.nim')}
          </label>
          <input
            id="add-student-nim"
            autoFocus
            inputMode="numeric"
            value={nim}
            onChange={(e) => setNim(e.target.value)}
            placeholder={t('sections.nimPlaceholder')}
            className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm tabular-nums text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
          />
        </div>

        {sections.length > 0 && (
          <div>
            <label htmlFor="add-student-class" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
              {t('sections.classOptional')}
            </label>
            <Select
              id="add-student-class"
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-sm text-[var(--text-ink)]"
            >
              <option value="">{t('sections.unassigned')}</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {t('sections.label', { name: s.name })}
                </option>
              ))}
            </Select>
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs text-[var(--semantic-danger)]">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 rounded-lg text-xs text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={busy || !nim.trim()}
            className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
          >
            {t('sections.addSubmit')}
          </button>
        </div>
      </form>
    </AnimatedModal>
  );
};
