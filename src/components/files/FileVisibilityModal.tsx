import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  FileText,
  Globe,
  Lock,
  Radio,
  Users,
  X,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import type { CourseFile, CourseFileVisibility, WorkspaceCourseSection } from '../../types/lms';
import type { FileUsageReference } from '../../shared/fileVisibility';
import { useT } from '../../i18n';
import { AnimatedModal } from '../motion';

export type FileVisibilityTarget =
  | { mode: 'single'; file: CourseFile }
  | { mode: 'bulk'; courseId: string; fileIds: string[] }
  | { mode: 'folder'; courseId: string; folderId: string | null; folderName: string };

interface FileVisibilityModalProps {
  target: FileVisibilityTarget | null;
  onClose: () => void;
  onApplied?: () => void;
}

export const FileVisibilityModal: React.FC<FileVisibilityModalProps> = ({
  target,
  onClose,
  onApplied,
}) => {
  const {
    courseSectionsByCourse: courseSections,
    setFileVisibility,
    setBulkFilesVisibility,
    checkFilesUsage,
  } = useLMS();
  const t = useT();

  const courseId =
    target?.mode === 'single'
      ? target.file.courseId
      : target?.courseId ?? '';
  const sections: WorkspaceCourseSection[] = courseId ? (courseSections[courseId] ?? []) : [];

  const [visibility, setVisibility] = useState<CourseFileVisibility>('lecturer_only');
  const [selectedSectionIds, setSelectedSectionIds] = useState<string[]>([]);
  const [includeSubfolders, setIncludeSubfolders] = useState(false);
  const [step, setStep] = useState<'select' | 'warning'>('select');
  const [usageRefs, setUsageRefs] = useState<FileUsageReference[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!target) return;
    setStep('select');
    setUsageRefs([]);
    setSubmitting(false);
    setIncludeSubfolders(false);
    if (target.mode === 'single') {
      const initialVis: CourseFileVisibility = target.file.visibility ?? 'all';
      setVisibility(initialVis);
      setSelectedSectionIds(
        initialVis === 'sections' ? [...(target.file.visibleSectionIds ?? [])] : []
      );
    } else {
      setVisibility('lecturer_only');
      setSelectedSectionIds([]);
    }
  }, [target]);

  const toggleSection = (sectionId: string) => {
    setSelectedSectionIds((prev) =>
      prev.includes(sectionId) ? prev.filter((id) => id !== sectionId) : [...prev, sectionId]
    );
  };

  const canSave =
    visibility !== 'sections' || (sections.length > 0 && selectedSectionIds.length > 0);

  const performApply = async () => {
    if (!target) return;
    setSubmitting(true);
    try {
      const sectionIds = visibility === 'sections' ? selectedSectionIds : [];
      if (target.mode === 'single') {
        const ok = await setFileVisibility(target.file.id, visibility, sectionIds);
        if (ok) {
          onApplied?.();
          onClose();
        }
      } else if (target.mode === 'bulk') {
        const count = await setBulkFilesVisibility(target.courseId, {
          fileIds: target.fileIds,
          visibility,
          sectionIds,
        });
        if (count > 0) {
          onApplied?.();
          onClose();
        }
      } else {
        await setBulkFilesVisibility(target.courseId, {
          folderId: target.folderId,
          includeSubfolders,
          visibility,
          sectionIds,
        });
        onApplied?.();
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrimarySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target || !canSave || submitting) return;

    // Non-blocking in-use check when restricting visibility in a way that blocks activities
    if ((visibility === 'lecturer_only' || visibility === 'sections') && step === 'select') {
      setSubmitting(true);
      try {
        const payload =
          target.mode === 'single'
            ? { fileIds: [target.file.id] }
            : target.mode === 'bulk'
            ? { fileIds: target.fileIds }
            : { folderId: target.folderId, includeSubfolders };
        const refs = await checkFilesUsage(courseId, payload);
        if (refs.length > 0) {
          setUsageRefs(refs);
          setStep('warning');
          setSubmitting(false);
          return;
        }
      } catch {
        // Non-blocking: fall through to apply if usage check fails
      } finally {
        setSubmitting(false);
      }
    }

    await performApply();
  };

  const title =
    target?.mode === 'folder'
      ? t('files.visibility.folderTitle')
      : target?.mode === 'bulk'
      ? t('files.visibility.bulkTitle', { count: target.fileIds.length })
      : t('files.visibility.dialogTitle');

  const subtitle =
    target?.mode === 'single'
      ? target.file.name
      : target?.mode === 'folder'
      ? target.folderName
      : target?.mode === 'bulk'
      ? t('files.visibility.bulkSubtitle', { count: target.fileIds.length })
      : '';

  const options: Array<{
    id: CourseFileVisibility;
    label: string;
    helper: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'all',
      label: t('files.visibility.optionAll'),
      helper: t('files.visibility.helperAll'),
      icon: <Globe className="w-4 h-4 text-[var(--text-ink-2)] shrink-0" />,
    },
    {
      id: 'sections',
      label: t('files.visibility.optionSections'),
      helper: t('files.visibility.helperSections'),
      icon: <Users className="w-4 h-4 text-[var(--brand-text)] shrink-0" />,
    },
    {
      id: 'activities_only',
      label: t('files.visibility.optionActivitiesOnly'),
      helper: t('files.visibility.helperActivitiesOnly'),
      icon: <BookOpen className="w-4 h-4 text-[var(--semantic-info)] shrink-0" />,
    },
    {
      id: 'lecturer_only',
      label: t('files.visibility.optionLecturerOnly'),
      helper: t('files.visibility.helperLecturerOnly'),
      icon: <Lock className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" />,
    },
  ];

  return (
    <AnimatedModal
      open={Boolean(target)}
      onBackdropClick={() => !submitting && onClose()}
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-md w-full overflow-hidden"
      ariaLabel={title}
    >
      {target && (
        <>
          <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[var(--text-ink)]">{title}</h3>
              {subtitle && (
                <p className="text-xs text-[var(--text-ink-3)] mt-0.5 truncate">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              aria-label={t('common.close')}
              className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)] disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {step === 'select' ? (
            <form onSubmit={handlePrimarySubmit} className="p-5 space-y-4">
              {target.mode === 'folder' && (
                <div className="p-3 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] space-y-2">
                  <p className="text-xs font-medium text-[var(--text-ink)]">
                    {t('files.visibility.folderScopeNotice')}
                  </p>
                  <label className="inline-flex items-center gap-2 text-xs text-[var(--text-ink-2)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeSubfolders}
                      onChange={(e) => setIncludeSubfolders(e.target.checked)}
                      className="rounded border-[var(--border-strong)] text-[var(--brand-action)] focus:ring-[var(--brand-action)]"
                    />
                    <span>{t('files.visibility.includeSubfolders')}</span>
                  </label>
                </div>
              )}

              <div role="radiogroup" aria-label={title} className="space-y-2">
                {options.map((opt) => {
                  const active = visibility === opt.id;
                  return (
                    <div
                      key={opt.id}
                      className={`rounded-xl border transition-colors ${
                        active
                          ? 'border-[var(--brand-action)] bg-[var(--brand-tint-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)]/70'
                      }`}
                    >
                      <label className="flex items-start gap-3 p-3 cursor-pointer">
                        <input
                          type="radio"
                          name="file-visibility"
                          value={opt.id}
                          checked={active}
                          onChange={() => setVisibility(opt.id)}
                          className="mt-0.5 text-[var(--brand-action)] focus:ring-[var(--brand-action)]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {opt.icon}
                            <span className="text-xs font-semibold text-[var(--text-ink)]">
                              {opt.label}
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5 leading-relaxed">
                            {opt.helper}
                          </p>
                        </div>
                      </label>

                      {opt.id === 'sections' && active && (
                        <div className="px-3 pb-3 pl-9">
                          {sections.length === 0 ? (
                            <p className="text-[11px] text-[var(--semantic-warning)]">
                              {t('files.visibility.noSectionsInCourse')}
                            </p>
                          ) : (
                            <div className="flex flex-wrap gap-1.5">
                              {sections.map((sec) => {
                                const picked = selectedSectionIds.includes(sec.id);
                                return (
                                  <button
                                    key={sec.id}
                                    type="button"
                                    onClick={() => toggleSection(sec.id)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                                      picked
                                        ? 'bg-[var(--brand-action)] border-[var(--brand-action)] text-white'
                                        : 'bg-[var(--bg-surface)] border-[var(--border-strong)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                                    }`}
                                  >
                                    {picked && <Check className="w-3 h-3" />}
                                    <span>{sec.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={!canSave || submitting}
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-40"
                >
                  {submitting ? t('common.saving') : t('files.visibility.apply')}
                </button>
              </div>
            </form>
          ) : (
            <div className="p-5 space-y-4">
              <div className="p-3.5 rounded-xl bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5" />
                <div className="space-y-1 min-w-0">
                  <p className="text-xs font-semibold text-[var(--text-ink)]">
                    {t('files.usageWarning.title')}
                  </p>
                  <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
                    {t('files.usageWarning.message', { count: usageRefs.length })}
                  </p>
                </div>
              </div>

              <div className="max-h-48 overflow-y-auto space-y-1.5 pr-0.5">
                {usageRefs.map((ref) => {
                  const RefIcon =
                    ref.kind === 'lesson'
                      ? BookOpen
                      : ref.kind === 'assignment'
                      ? FileText
                      : Radio;
                  const kindLabel =
                    ref.kind === 'lesson'
                      ? t('files.usageWarning.kindLesson')
                      : ref.kind === 'assignment'
                      ? t('files.usageWarning.kindAssignment')
                      : t('files.usageWarning.kindLiveSession');
                  return (
                    <div
                      key={`${ref.kind}:${ref.id}`}
                      className="px-3 py-2 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <RefIcon className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" />
                        <span className="font-medium text-[var(--text-ink)] truncate">
                          {ref.title}
                        </span>
                      </span>
                      <span className="text-[11px] text-[var(--text-ink-3)] shrink-0">
                        {kindLabel}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setStep('select')}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]"
                >
                  {t('common.back')}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void performApply()}
                  className="px-4 py-2 rounded-lg text-xs font-medium bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-40"
                >
                  {submitting ? t('common.saving') : t('files.usageWarning.confirmApply')}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </AnimatedModal>
  );
};
