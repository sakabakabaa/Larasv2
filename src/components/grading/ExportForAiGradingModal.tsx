import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileJson,
  Info,
  Loader2,
  Package,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { Assignment, StudentProfile, Submission } from '../../types/lms';
import { api } from '../../data/api';
import {
  buildAiGradingExport,
  DEFAULT_EXPORT_CHUNK_SIZE,
  MAX_EXPORT_CHUNK_SIZE,
  MIN_EXPORT_CHUNK_SIZE,
  type ExportSelectionMode,
} from '../../shared/aiGradingImport';
import { filterBySection, type SectionSelection } from '../../shared/penilaianSort';
import { downloadTextFile } from '../../utils/formatters';
import { useT } from '../../i18n';

interface ExportForAiGradingModalProps {
  open: boolean;
  assignment: Assignment;
  courseCode: string;
  submissions: Submission[];
  students: StudentProfile[];
  activeClass: SectionSelection;
  activeClassLabel?: string;
  onClose: () => void;
  onExportSuccess?: (message: string) => void;
}

export const ExportForAiGradingModal: React.FC<ExportForAiGradingModalProps> = ({
  open,
  assignment,
  courseCode,
  submissions,
  students,
  activeClass,
  activeClassLabel,
  onClose,
  onExportSuccess,
}) => {
  const t = useT();
  const titleId = useId();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const [selectionMode, setSelectionMode] = useState<ExportSelectionMode>('ungraded_only');
  const [chunkSize, setChunkSize] = useState<number>(DEFAULT_EXPORT_CHUNK_SIZE);
  const [scopeToActiveClass, setScopeToActiveClass] = useState<boolean>(false);
  const [loadingFresh, setLoadingFresh] = useState<boolean>(false);
  const [freshSubmissions, setFreshSubmissions] = useState<Submission[] | null>(null);
  const [downloadingAll, setDownloadingAll] = useState<boolean>(false);
  const [downloadedFiles, setDownloadedFiles] = useState<Set<string>>(new Set());

  // Fetch complete assignment submissions on open via GradingApi.listAssignmentSubmissions
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingFresh(true);
    setDownloadedFiles(new Set());
    api.grading
      .listAssignmentSubmissions(assignment.id)
      .then((res) => {
        if (cancelled) return;
        if (res.ok) {
          setFreshSubmissions(res.data);
        } else {
          setFreshSubmissions(null);
        }
      })
      .catch(() => {
        if (!cancelled) setFreshSubmissions(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingFresh(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, assignment.id]);

  // Reset optional class scope when class filter returns to 'all'
  useEffect(() => {
    if (activeClass === 'all') {
      setScopeToActiveClass(false);
    }
  }, [activeClass]);

  // Focus & Escape handling
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => closeBtnRef.current?.focus());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const effectiveSubmissions = useMemo(() => {
    const base =
      freshSubmissions !== null
        ? freshSubmissions
        : submissions.filter((s) => s.assignmentId === assignment.id);

    if (!scopeToActiveClass || activeClass === 'all') {
      return base;
    }

    const sectionByStudentId = new Map(
      students.map((st) => [st.id, st.sectionId ?? null])
    );
    return filterBySection(
      base.map((sub) => ({
        sub,
        sectionId: sectionByStudentId.get(sub.studentId) ?? null,
      })),
      activeClass
    ).map((entry) => entry.sub);
  }, [freshSubmissions, submissions, assignment.id, scopeToActiveClass, activeClass, students]);

  const assignmentCode = useMemo(() => {
    const cleanCourse = courseCode ? `${courseCode}-` : '';
    return `${cleanCourse}${assignment.title}`;
  }, [courseCode, assignment.title]);

  const exportResult = useMemo(
    () =>
      buildAiGradingExport({
        assignment,
        submissions: effectiveSubmissions,
        assignmentCode,
        selectionMode,
        chunkSize,
        language: 'de',
      }),
    [assignment, effectiveSubmissions, assignmentCode, selectionMode, chunkSize]
  );

  if (!open) return null;

  const { summary, chunks, combined } = exportResult;

  const triggerSingleDownload = (fileName: string, json: string) => {
    downloadTextFile(fileName, json, 'application/json;charset=utf-8');
    setDownloadedFiles((prev) => new Set([...prev, fileName]));
    onExportSuccess?.(t('aiGrading.export.downloadedSingle', { fileName }));
  };

  const handleDownloadAllParts = async () => {
    if (chunks.length === 0 || downloadingAll) return;
    setDownloadingAll(true);
    try {
      for (let i = 0; i < chunks.length; i++) {
        const part = chunks[i];
        downloadTextFile(part.fileName, part.json, 'application/json;charset=utf-8');
        setDownloadedFiles((prev) => new Set([...prev, part.fileName]));
        if (i < chunks.length - 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 180));
        }
      }
      onExportSuccess?.(
        t('aiGrading.export.downloadedAll', {
          chunks: chunks.length,
          count: summary.eligibleCount,
        })
      );
    } finally {
      setDownloadingAll(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-base font-bold text-[var(--text-ink)] flex items-center gap-2"
            >
              <FileJson className="w-4.5 h-4.5 text-[var(--brand-action)] shrink-0" aria-hidden="true" />
              <span className="truncate">{t('aiGrading.export.title')}</span>
            </h2>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5 truncate">
              {courseCode ? `${courseCode} · ` : ''}
              {assignment.title}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 inline-flex items-center justify-center rounded-xl text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Privacy Notice */}
          <div className="rounded-xl border border-[var(--semantic-success)]/30 bg-[var(--semantic-success-tint)] px-3.5 py-2.5 flex items-start gap-2.5">
            <ShieldCheck
              className="w-4 h-4 text-[var(--semantic-success)] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <p className="text-xs font-medium text-[var(--text-ink)] leading-relaxed">
              {t('aiGrading.export.privacyNote')}
            </p>
          </div>

          {/* Selection Options */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold text-[var(--text-ink)]">
              {t('aiGrading.export.whichSubmissions')}
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'ungraded_only',
                    label: t('aiGrading.export.modeUngraded'),
                    desc: t('aiGrading.export.modeUngradedDesc'),
                  },
                  {
                    id: 'include_drafts',
                    label: t('aiGrading.export.modeIncludeDrafts'),
                    desc: t('aiGrading.export.modeIncludeDraftsDesc'),
                  },
                  {
                    id: 'include_all',
                    label: t('aiGrading.export.modeIncludeAll'),
                    desc: t('aiGrading.export.modeIncludeAllDesc'),
                  },
                ] as const
              ).map((opt) => {
                const active = selectionMode === opt.id;
                return (
                  <label
                    key={opt.id}
                    className={`min-h-[44px] rounded-xl border p-3 cursor-pointer transition-colors flex items-start gap-2.5 ${
                      active
                        ? 'border-[var(--brand-action)] bg-[var(--brand-tint)]/60'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)]/60'
                    }`}
                  >
                    <input
                      type="radio"
                      name="ai-export-mode"
                      value={opt.id}
                      checked={active}
                      onChange={() => setSelectionMode(opt.id)}
                      className="mt-0.5 accent-[var(--brand-action)]"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-[var(--text-ink)]">
                        {opt.label}
                      </span>
                      <span className="block text-[11px] text-[var(--text-ink-3)] mt-0.5 leading-snug">
                        {opt.desc}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {/* Optional Class Scope Toggle */}
          {activeClass !== 'all' && (
            <label className="min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 px-3.5 py-2.5 flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={scopeToActiveClass}
                onChange={(e) => setScopeToActiveClass(e.target.checked)}
                className="w-4 h-4 accent-[var(--brand-action)] rounded"
              />
              <span className="text-xs text-[var(--text-ink)]">
                {t('aiGrading.export.limitToClass', {
                  className: activeClassLabel || activeClass,
                })}
              </span>
            </label>
          )}

          {/* Chunk Size */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="ai-export-chunk-size"
                className="text-xs font-semibold text-[var(--text-ink)]"
              >
                {t('aiGrading.export.chunkSizeLabel')}
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="ai-export-chunk-size"
                  type="number"
                  min={MIN_EXPORT_CHUNK_SIZE}
                  max={MAX_EXPORT_CHUNK_SIZE}
                  value={chunkSize}
                  onChange={(e) => {
                    const parsed = Number(e.target.value);
                    if (Number.isFinite(parsed)) {
                      setChunkSize(
                        Math.min(MAX_EXPORT_CHUNK_SIZE, Math.max(MIN_EXPORT_CHUNK_SIZE, Math.round(parsed)))
                      );
                    }
                  }}
                  className="w-16 min-h-[36px] px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-mono-tabular font-semibold text-center text-[var(--text-ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
                />
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {t('aiGrading.export.chunkRange', {
                    min: MIN_EXPORT_CHUNK_SIZE,
                    max: MAX_EXPORT_CHUNK_SIZE,
                  })}
                </span>
              </div>
            </div>
            <input
              type="range"
              min={MIN_EXPORT_CHUNK_SIZE}
              max={MAX_EXPORT_CHUNK_SIZE}
              value={chunkSize}
              onChange={(e) => setChunkSize(Number(e.target.value))}
              aria-label={t('aiGrading.export.chunkSizeLabel')}
              className="w-full accent-[var(--brand-action)] cursor-pointer"
            />
          </div>

          {/* Pre-Download Summary */}
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[var(--text-ink)]">
                {t('aiGrading.export.summaryTitle')}
              </p>
              {loadingFresh && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-ink-3)]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  {t('common.loading')}
                </span>
              )}
            </div>

            {summary.eligibleCount === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-5 text-center space-y-1">
                <Info className="w-5 h-5 mx-auto text-[var(--text-ink-3)]" aria-hidden="true" />
                <p className="text-xs font-semibold text-[var(--text-ink)]">
                  {t('aiGrading.export.emptyTitle')}
                </p>
                <p className="text-[11px] text-[var(--text-ink-3)]">
                  {t('aiGrading.export.emptyHint')}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 py-2.5">
                  <p className="text-[11px] text-[var(--text-ink-3)]">
                    {t('aiGrading.export.statEligible')}
                  </p>
                  <p className="text-lg font-bold font-mono-tabular text-[var(--text-ink)]">
                    {summary.eligibleCount}
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 py-2.5">
                  <p className="text-[11px] text-[var(--text-ink-3)]">
                    {t('aiGrading.export.statChunks')}
                  </p>
                  <p className="text-lg font-bold font-mono-tabular text-[var(--text-ink)]">
                    {summary.chunkCount}
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 py-2.5">
                  <p className="text-[11px] text-[var(--text-ink-3)]">
                    {t('aiGrading.export.statSkipped')}
                  </p>
                  <p className="text-lg font-bold font-mono-tabular text-[var(--text-ink-2)]">
                    {summary.skippedTotal}
                  </p>
                </div>
              </div>
            )}

            {/* Skipped Breakdown */}
            {summary.skippedTotal > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1 text-[11px] text-[var(--text-ink-2)]">
                {summary.skipped.empty > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                    {t('aiGrading.export.skipEmpty', { count: summary.skipped.empty })}
                  </span>
                )}
                {summary.skipped.file_only > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                    {t('aiGrading.export.skipFileOnly', { count: summary.skipped.file_only })}
                  </span>
                )}
                {summary.skipped.released > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                    {t('aiGrading.export.skipReleased', { count: summary.skipped.released })}
                  </span>
                )}
                {summary.skipped.already_graded > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                    {t('aiGrading.export.skipGraded', { count: summary.skipped.already_graded })}
                  </span>
                )}
              </div>
            )}

            {/* Per-Part Download Buttons */}
            {chunks.length > 0 && (
              <div className="pt-1 space-y-2">
                <p className="text-[11px] font-medium text-[var(--text-ink-3)]">
                  {t('aiGrading.export.partsListLabel')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {chunks.map((part) => {
                    const done = downloadedFiles.has(part.fileName);
                    return (
                      <button
                        key={part.fileName}
                        type="button"
                        title={part.fileName}
                        onClick={() => triggerSingleDownload(part.fileName, part.json)}
                        className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                          done
                            ? 'border-[var(--semantic-success)]/40 bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                        }`}
                      >
                        {done ? (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {t('aiGrading.export.partChip', {
                            index: part.index,
                            total: part.total,
                            count: part.pack.submissions.length,
                          })}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/30 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
          >
            {t('common.close')}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {combined && (
              <button
                type="button"
                onClick={() => triggerSingleDownload(combined.fileName, combined.json)}
                className="min-h-[44px] px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
              >
                <Package className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{t('aiGrading.export.downloadCombined')}</span>
              </button>
            )}
            <button
              type="button"
              disabled={chunks.length === 0 || downloadingAll}
              onClick={handleDownloadAllParts}
              className="min-h-[44px] px-4 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--brand-action)]"
            >
              {downloadingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {chunks.length > 1
                  ? t('aiGrading.export.downloadAllParts', { count: chunks.length })
                  : t('aiGrading.export.downloadSingleJson')}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
