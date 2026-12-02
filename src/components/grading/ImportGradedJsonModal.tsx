import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  FileJson,
  FileWarning,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Upload,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AnnotationSeverity,
  Assignment,
  StudentProfile,
  Submission,
} from '../../types/lms';
import { api, generateRequestId } from '../../data/api';
import {
  addAiImportedSubmissionIds,
  buildFinalFeedback,
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_RESULTS,
  parseGradingImport,
  validateResult,
  type ImportRowStatus,
  type RawImportedResult,
  type ValidatedImportAnnotation,
  type ValidatedImportResult,
} from '../../shared/aiGradingImport';
import { useI18n, useT } from '../../i18n';
import { Select } from '../ui/controls';

interface ImportGradedJsonModalProps {
  open: boolean;
  assignment: Assignment;
  courseCode: string;
  submissions: Submission[];
  students: StudentProfile[];
  onClose: () => void;
  onSubmissionUpdated: (submission: Submission) => void;
  onImportedIdsRecorded: (ids: string[]) => void;
  onOpenQueueFiltered: (submissionIds: string[]) => void;
}

interface LoadedSourceFile {
  id: string;
  name: string;
  size: number;
  raw: string;
}

interface SourceParseIssue {
  sourceName: string;
  code: string;
  message: string;
  line?: number;
  column?: number;
  foundAssignmentId?: string;
}

interface PreviewRow {
  rowKey: string;
  studentName: string;
  studentNim?: string;
  result: ValidatedImportResult;
}

interface FailedApplyItem {
  submissionId: string;
  studentName: string;
  message: string;
  row: PreviewRow;
}

interface ApplySummary {
  saved: number;
  skipped: number;
  failed: number;
  annotationsAdded: number;
  repairedQuotes: number;
  unmatchedQuotes: number;
  cancelled: boolean;
  savedIds: string[];
  failures: FailedApplyItem[];
}

type ModalStep = 'input' | 'preview' | 'applying' | 'result';
type PreviewFilter = 'needs_review' | 'error' | 'all';
type PreviewSort = 'needs_review' | 'name_asc' | 'score_asc' | 'score_desc';

const VIRTUAL_THRESHOLD = 60;
const VIRTUAL_ROW_HEIGHT = 56;
const VIRTUAL_OVERSCAN = 8;
const APPLY_CONCURRENCY = 3;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function severityHighlightClass(severity: AnnotationSeverity): string {
  if (severity === 'major') {
    return 'bg-[var(--semantic-danger-tint)] text-[var(--text-ink)] border-b-2 border-[var(--semantic-danger)]';
  }
  if (severity === 'positive') {
    return 'bg-[var(--semantic-success-tint)] text-[var(--text-ink)] border-b-2 border-[var(--semantic-success)]';
  }
  return 'bg-[var(--semantic-warning-tint)] text-[var(--text-ink)] border-b-2 border-[var(--semantic-warning)]';
}

interface HighlightSegment {
  text: string;
  annotation?: ValidatedImportAnnotation;
}

function buildHighlightedTextSegments(
  text: string,
  annotations: ValidatedImportAnnotation[]
): HighlightSegment[] {
  if (!text) return [];
  const spans = annotations
    .filter(
      (a) =>
        (a.status === 'ok' || a.status === 'repaired') &&
        a.start >= 0 &&
        a.end > a.start &&
        a.end <= text.length
    )
    .sort((a, b) => a.start - b.start || b.end - a.end);

  if (spans.length === 0) return [{ text }];

  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const ann of spans) {
    if (ann.start < cursor) continue; // skip overlapping span cleanly
    if (ann.start > cursor) {
      segments.push({ text: text.slice(cursor, ann.start) });
    }
    segments.push({ text: text.slice(ann.start, ann.end), annotation: ann });
    cursor = ann.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor) });
  }
  return segments;
}

export const ImportGradedJsonModal: React.FC<ImportGradedJsonModalProps> = ({
  open,
  assignment,
  courseCode,
  submissions,
  students,
  onClose,
  onSubmissionUpdated,
  onImportedIdsRecorded,
  onOpenQueueFiltered,
}) => {
  const t = useT();
  const { locale: rawLocale } = useI18n();
  const locale: 'id' | 'en' = rawLocale === 'en' ? 'en' : 'id';

  const titleId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Persistent dialog state (preserved until explicitly closed or reset)
  const [step, setStep] = useState<ModalStep>('input');
  const [loadedFiles, setLoadedFiles] = useState<LoadedSourceFile[]>([]);
  const [pastedText, setPastedText] = useState<string>('');
  const [fileSizeErrors, setFileSizeErrors] = useState<string[]>([]);
  const [dragActive, setDragActive] = useState<boolean>(false);

  // Preview controls
  const [filterTab, setFilterTab] = useState<PreviewFilter>('all');
  const [sortBy, setSortBy] = useState<PreviewSort>('needs_review');
  const [skipExistingGraded, setSkipExistingGraded] = useState<boolean>(true);
  const [appendUnmatchedToFeedback, setAppendUnmatchedToFeedback] = useState<boolean>(true);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [scrollTop, setScrollTop] = useState<number>(0);
  const [viewportHeight, setViewportHeight] = useState<number>(420);

  // Online/offline tracking
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Applying & result state
  const [applyProgress, setApplyProgress] = useState<{
    completed: number;
    total: number;
    saved: number;
    failed: number;
    annotationsAdded: number;
    cancelling: boolean;
  }>({
    completed: 0,
    total: 0,
    saved: 0,
    failed: 0,
    annotationsAdded: 0,
    cancelling: false,
  });
  const [applySummary, setApplySummary] = useState<ApplySummary | null>(null);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Reset only when switching to a different assignment
  const prevAssignmentIdRef = useRef(assignment.id);
  useEffect(() => {
    if (prevAssignmentIdRef.current !== assignment.id) {
      prevAssignmentIdRef.current = assignment.id;
      setStep('input');
      setLoadedFiles([]);
      setPastedText('');
      setFileSizeErrors([]);
      setSelectedRowKey(null);
      setConfirmOpen(false);
      setApplySummary(null);
    }
  }, [assignment.id]);

  // Escape handling (never silently close mid-apply)
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => closeBtnRef.current?.focus());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (confirmOpen) {
          setConfirmOpen(false);
        } else if (step !== 'applying') {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, confirmOpen, step, onClose]);

  const submissionById = useMemo(() => {
    const map = new Map<string, Submission>();
    for (const sub of submissions) {
      if (sub.assignmentId === assignment.id) {
        map.set(sub.id, sub);
      }
    }
    return map;
  }, [submissions, assignment.id]);

  const studentById = useMemo(
    () => new Map(students.map((st) => [st.id, st])),
    [students]
  );

  // Parse all uploaded files + pasted text
  const parsedAggregate = useMemo(() => {
    const sources: Array<{ name: string; raw: string }> = [
      ...loadedFiles.map((f) => ({ name: f.name, raw: f.raw })),
    ];
    if (pastedText.trim()) {
      sources.push({ name: t('aiGrading.import.pastedSourceName'), raw: pastedText });
    }

    const issues: SourceParseIssue[] = [];
    const mergedResults: RawImportedResult[] = [];
    let strippedFence = false;
    let strippedProse = false;
    let duplicateInInputCount = 0;
    const indexBySubmissionId = new Map<string, number>();

    for (const src of sources) {
      const outcome = parseGradingImport(src.raw, assignment.id);
      if (!outcome.ok) {
        issues.push({
          sourceName: src.name,
          code: outcome.code,
          message: outcome.message,
          line: outcome.line,
          column: outcome.column,
          foundAssignmentId: outcome.foundAssignmentId,
        });
        continue;
      }
      if (outcome.strippedFence) strippedFence = true;
      if (outcome.strippedProse) strippedProse = true;

      for (const item of outcome.results) {
        if (item.submissionId && indexBySubmissionId.has(item.submissionId)) {
          // Keep latest occurrence if lecturer uploaded overlapping chunks
          const existingIdx = indexBySubmissionId.get(item.submissionId)!;
          mergedResults[existingIdx] = item;
          duplicateInInputCount++;
        } else {
          if (item.submissionId) {
            indexBySubmissionId.set(item.submissionId, mergedResults.length);
          }
          mergedResults.push(item);
        }
      }
    }

    let exceededTotalCap = false;
    if (mergedResults.length > MAX_IMPORT_RESULTS) {
      exceededTotalCap = true;
      issues.push({
        sourceName: t('aiGrading.import.combinedSourceName'),
        code: 'too_many_results',
        message: t('aiGrading.import.errorTooManyResults', {
          count: mergedResults.length,
          max: MAX_IMPORT_RESULTS,
        }),
      });
    }

    return {
      hasAnySource: sources.length > 0,
      issues,
      results: exceededTotalCap ? [] : mergedResults,
      strippedFence,
      strippedProse,
      duplicateInInputCount,
      exceededTotalCap,
    };
  }, [loadedFiles, pastedText, assignment.id, t]);

  // Validate every parsed result against current assignment & submissions
  const previewRows: PreviewRow[] = useMemo(() => {
    return parsedAggregate.results.map((rawRes, idx) => {
      const sub = rawRes.submissionId
        ? submissionById.get(rawRes.submissionId) ?? null
        : null;
      const validated = validateResult(rawRes, sub, assignment.rubric ?? [], {
        maxPoints: assignment.points,
        skipExistingGraded,
      });
      const student = sub ? studentById.get(sub.studentId) : undefined;
      return {
        rowKey: `${rawRes.submissionId || 'unknown'}-${idx}`,
        studentName:
          student?.name ||
          (rawRes.submissionId
            ? t('aiGrading.import.unknownStudentWithId', { id: rawRes.submissionId })
            : t('aiGrading.import.unknownStudent')),
        studentNim: student?.nim,
        result: validated,
      };
    });
  }, [parsedAggregate.results, submissionById, studentById, assignment.rubric, assignment.points, skipExistingGraded, t]);

  // Aggregate counts across preview rows
  const previewCounts = useMemo(() => {
    let toSaveGrades = 0;
    let toAddAnnotations = 0;
    let needsReview = 0;
    let errors = 0;
    let skippedReleased = 0;
    let skippedGraded = 0;
    let overwriteDraft = 0;
    let newlyGraded = 0;
    let repairedTotal = 0;
    let unmatchedTotal = 0;

    for (const row of previewRows) {
      const r = row.result;
      if (r.needsReview) needsReview++;
      if (r.status === 'error') errors++;
      else if (r.status === 'skipped_released') skippedReleased++;
      else if (r.status === 'skipped_graded') skippedGraded++;
      else {
        if (r.status === 'new') newlyGraded++;
        if (r.status === 'overwrite_draft') overwriteDraft++;
        toSaveGrades++;
        repairedTotal += r.annotationCounts.repaired;
        unmatchedTotal += r.annotationCounts.unmatched;
        const addableAnns = r.annotations.filter(
          (a) => (a.status === 'ok' || a.status === 'repaired') && !a.isDuplicate && Boolean(a.quote)
        );
        toAddAnnotations += addableAnns.length;
      }
    }

    return {
      total: previewRows.length,
      toSaveGrades,
      toAddAnnotations,
      needsReview,
      errors,
      skippedReleased,
      skippedGraded,
      overwriteDraft,
      newlyGraded,
      repairedTotal,
      unmatchedTotal,
    };
  }, [previewRows]);

  // Filtered & sorted rows for the preview table
  const visibleRows = useMemo(() => {
    const filtered = previewRows.filter((row) => {
      if (filterTab === 'needs_review') return row.result.needsReview;
      if (filterTab === 'error') return row.result.status === 'error';
      return true;
    });

    const sorted = [...filtered].sort((a, b) => {
      if (sortBy === 'needs_review') {
        const aRank = a.result.status === 'error' ? 0 : a.result.needsReview ? 1 : 2;
        const bRank = b.result.status === 'error' ? 0 : b.result.needsReview ? 1 : 2;
        if (aRank !== bRank) return aRank - bRank;
        return a.studentName.localeCompare(b.studentName);
      }
      if (sortBy === 'score_asc') {
        return (a.result.effectiveScore ?? -1) - (b.result.effectiveScore ?? -1);
      }
      if (sortBy === 'score_desc') {
        return (b.result.effectiveScore ?? -1) - (a.result.effectiveScore ?? -1);
      }
      return a.studentName.localeCompare(b.studentName);
    });
    return sorted;
  }, [previewRows, filterTab, sortBy]);

  // Keep selected row valid
  const selectedRow = useMemo(() => {
    if (!selectedRowKey) return visibleRows[0] ?? null;
    return (
      visibleRows.find((r) => r.rowKey === selectedRowKey) ??
      previewRows.find((r) => r.rowKey === selectedRowKey) ??
      visibleRows[0] ??
      null
    );
  }, [selectedRowKey, visibleRows, previewRows]);

  // Measure virtual table container height
  useEffect(() => {
    if (step !== 'preview' || !tableScrollRef.current) return;
    const el = tableScrollRef.current;
    const update = () => setViewportHeight(el.clientHeight || 420);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [step, visibleRows.length]);

  const handleFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      const nextErrors: string[] = [];
      const newlyLoaded: LoadedSourceFile[] = [];

      for (const file of files) {
        if (file.size > MAX_IMPORT_FILE_BYTES) {
          nextErrors.push(
            t('aiGrading.import.errorFileTooLarge', {
              name: file.name,
              maxMb: 5,
            })
          );
          continue;
        }
        try {
          const text = await file.text();
          newlyLoaded.push({
            id: `${file.name}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`,
            name: file.name,
            size: file.size,
            raw: text,
          });
        } catch {
          nextErrors.push(t('aiGrading.import.errorFileRead', { name: file.name }));
        }
      }

      setFileSizeErrors(nextErrors);
      if (newlyLoaded.length > 0) {
        setLoadedFiles((prev) => [...prev, ...newlyLoaded]);
      }
    },
    [t]
  );

  const removeLoadedFile = (id: string) => {
    setLoadedFiles((prev) => prev.filter((f) => f.id !== id));
  };

  // Run Apply (or Retry failed subset) with concurrency 3 and AbortController
  const executeApplyRows = useCallback(
    async (rowsToApply: PreviewRow[], skippedCount: number) => {
      if (rowsToApply.length === 0) return;

      const controller = new AbortController();
      abortRef.current = controller;

      setConfirmOpen(false);
      setStep('applying');
      setApplyProgress({
        completed: 0,
        total: rowsToApply.length,
        saved: 0,
        failed: 0,
        annotationsAdded: 0,
        cancelling: false,
      });

      let completed = 0;
      let saved = 0;
      let failed = 0;
      let annotationsAdded = 0;
      let repairedQuotes = 0;
      let unmatchedQuotes = 0;
      const savedIds: string[] = [];
      const failures: FailedApplyItem[] = [];

      let nextIndex = 0;

      const worker = async () => {
        while (true) {
          if (controller.signal.aborted) break;
          const myIndex = nextIndex++;
          if (myIndex >= rowsToApply.length) break;

          const row = rowsToApply[myIndex];
          const res = row.result;
          const submissionId = res.submissionId;

          try {
            const unmatchedComments = res.annotations
              .filter((a) => a.status === 'unmatched')
              .map((a) => a.comment);

            const finalFeedback = buildFinalFeedback(
              res.feedback,
              unmatchedComments,
              appendUnmatchedToFeedback,
              locale
            );

            // ALWAYS pass releaseNow: false - imported grades are strictly drafts
            const gradeRes = await api.grading.gradeSubmission(
              submissionId,
              {
                score: res.effectiveScore ?? 0,
                rubricScores:
                  Object.keys(res.rubricScores).length > 0 ? res.rubricScores : undefined,
                feedback: finalFeedback,
                releaseNow: false,
                gradedByAi: true,
              },
              generateRequestId()
            );

            if (!gradeRes.ok) {
              throw new Error(gradeRes.error.message || t('aiGrading.import.applyGradeFailed'));
            }

            let latestSub = gradeRes.data.submission;
            onSubmissionUpdated(latestSub);

            // Add each valid/repaired non-duplicate inline annotation sequentially for this submission
            const validAnns = res.annotations.filter(
              (a) =>
                (a.status === 'ok' || a.status === 'repaired') &&
                !a.isDuplicate &&
                Boolean(a.quote)
            );

            const annotationErrors: string[] = [];
            for (const ann of validAnns) {
              const annRes = await api.grading.addAnnotation(
                submissionId,
                {
                  quote: ann.quote!,
                  comment: ann.comment,
                  severity: ann.severity,
                  fromAi: true,
                },
                generateRequestId()
              );
              if (annRes.ok) {
                latestSub = annRes.data.submission;
                onSubmissionUpdated(latestSub);
                annotationsAdded++;
                if (ann.status === 'repaired') repairedQuotes++;
              } else {
                annotationErrors.push(annRes.error.message);
              }
            }

            unmatchedQuotes += res.annotationCounts.unmatched;

            if (annotationErrors.length > 0) {
              // Grade saved, but one or more annotations rejected by server
              saved++;
              savedIds.push(submissionId);
              failures.push({
                submissionId,
                studentName: row.studentName,
                message: annotationErrors.join(' '),
                row,
              });
              failed++;
            } else {
              saved++;
              savedIds.push(submissionId);
            }
          } catch (err) {
            failed++;
            failures.push({
              submissionId,
              studentName: row.studentName,
              message:
                err instanceof Error
                  ? err.message
                  : t('aiGrading.import.applyGradeFailed'),
              row,
            });
          } finally {
            completed++;
            setApplyProgress({
              completed,
              total: rowsToApply.length,
              saved,
              failed,
              annotationsAdded,
              cancelling: controller.signal.aborted,
            });
          }
        }
      };

      const poolSize = Math.min(APPLY_CONCURRENCY, rowsToApply.length);
      await Promise.all(Array.from({ length: poolSize }, () => worker()));

      if (savedIds.length > 0) {
        addAiImportedSubmissionIds(assignment.id, savedIds);
        onImportedIdsRecorded(savedIds);
      }

      const wasCancelled = controller.signal.aborted;
      const unattempted = Math.max(0, rowsToApply.length - completed);

      setApplySummary({
        saved,
        skipped: skippedCount + unattempted,
        failed,
        annotationsAdded,
        repairedQuotes,
        unmatchedQuotes,
        cancelled: wasCancelled,
        savedIds,
        failures,
      });
      setStep('result');
      abortRef.current = null;
    },
    [
      appendUnmatchedToFeedback,
      locale,
      assignment.id,
      onSubmissionUpdated,
      onImportedIdsRecorded,
      t,
    ]
  );

  const handleConfirmApply = () => {
    const actionable = previewRows.filter(
      (row) => row.result.status === 'new' || row.result.status === 'overwrite_draft'
    );
    const skipped = previewRows.length - actionable.length;
    void executeApplyRows(actionable, skipped);
  };

  const handleCancelApplying = () => {
    if (abortRef.current && !abortRef.current.signal.aborted) {
      abortRef.current.abort();
      setApplyProgress((prev) => ({ ...prev, cancelling: true }));
    }
  };

  const handleRetryFailed = () => {
    if (!applySummary || applySummary.failures.length === 0) return;
    const retryRows = applySummary.failures.map((f) => f.row);
    void executeApplyRows(retryRows, 0);
  };

  if (!open) return null;

  const rubricCols = assignment.rubric ?? [];
  const useVirtual = visibleRows.length > VIRTUAL_THRESHOLD;
  const startIndex = useVirtual
    ? Math.max(0, Math.floor(scrollTop / VIRTUAL_ROW_HEIGHT) - VIRTUAL_OVERSCAN)
    : 0;
  const endIndex = useVirtual
    ? Math.min(
        visibleRows.length,
        Math.ceil((scrollTop + viewportHeight) / VIRTUAL_ROW_HEIGHT) + VIRTUAL_OVERSCAN
      )
    : visibleRows.length;
  const renderedRows = visibleRows.slice(startIndex, endIndex);
  const topPad = useVirtual ? startIndex * VIRTUAL_ROW_HEIGHT : 0;
  const bottomPad = useVirtual ? (visibleRows.length - endIndex) * VIRTUAL_ROW_HEIGHT : 0;

  const renderStatusBadge = (status: ImportRowStatus) => {
    if (status === 'new') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border border-[var(--semantic-success)]/30">
          <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{t('aiGrading.import.status.new')}</span>
        </span>
      );
    }
    if (status === 'overwrite_draft') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/30">
          <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{t('aiGrading.import.status.overwriteDraft')}</span>
        </span>
      );
    }
    if (status === 'skipped_released') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border border-[var(--border-subtle)]">
          <ShieldAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{t('aiGrading.import.status.skippedReleased')}</span>
        </span>
      );
    }
    if (status === 'skipped_graded') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]">
          <Info className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{t('aiGrading.import.status.skippedGraded')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/30">
        <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>{t('aiGrading.import.status.error')}</span>
      </span>
    );
  };

  const selectedSubText = selectedRow?.result.submission
    ? selectedRow.result.submission.textResponse ||
      selectedRow.result.submission.attachmentText ||
      ''
    : '';
  const selectedSegments = selectedRow
    ? buildHighlightedTextSegments(selectedSubText, selectedRow.result.annotations)
    : [];
  const selectedFeedbackPreview = selectedRow
    ? buildFinalFeedback(
        selectedRow.result.feedback,
        selectedRow.result.annotations
          .filter((a) => a.status === 'unmatched')
          .map((a) => a.comment),
        appendUnmatchedToFeedback,
        locale
      )
    : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && step !== 'applying' && !confirmOpen) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-[1160px] h-[90vh] max-h-[860px] flex flex-col rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-base font-bold text-[var(--text-ink)] flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4 text-[var(--brand-action)] shrink-0" aria-hidden="true" />
              <span className="truncate">{t('aiGrading.import.title')}</span>
            </h2>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5 truncate">
              {courseCode ? `${courseCode} · ` : ''}
              {assignment.title}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {step === 'preview' && (
              <button
                type="button"
                onClick={() => setStep('input')}
                className="min-h-[40px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
              >
                {t('aiGrading.import.backToInput')}
              </button>
            )}
            <button
              ref={closeBtnRef}
              type="button"
              disabled={step === 'applying'}
              onClick={onClose}
              aria-label={t('common.close')}
              className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center rounded-xl text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Offline Banner */}
        {!isOnline && (
          <div
            role="alert"
            className="px-5 py-2.5 bg-[var(--semantic-warning-tint)] border-b border-[var(--semantic-warning)]/30 flex items-center gap-2 text-xs text-[var(--text-ink)] shrink-0"
          >
            <WifiOff className="w-4 h-4 text-[var(--semantic-warning)] shrink-0" aria-hidden="true" />
            <span>{t('aiGrading.import.offlineNotice')}</span>
          </div>
        )}

        {/* STEP 1: INPUT */}
        {step === 'input' && (
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {/* Draft-only reassurance */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 px-3.5 py-2.5 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-[var(--brand-action)] shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
                {t('aiGrading.import.draftOnlyIntro')}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Drag & Drop / Multi-file Picker */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-[var(--text-ink)]">
                  {t('aiGrading.import.uploadSectionTitle')}
                </p>
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    if (e.dataTransfer.files?.length) {
                      void handleFilesSelected(e.dataTransfer.files);
                    }
                  }}
                  className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
                    dragActive
                      ? 'border-[var(--brand-action)] bg-[var(--brand-tint)]/50'
                      : 'border-[var(--border-strong)] bg-[var(--bg-surface-2)]/30 hover:bg-[var(--bg-surface-2)]/60'
                  }`}
                >
                  <Upload className="w-6 h-6 mx-auto text-[var(--text-ink-3)] mb-2" aria-hidden="true" />
                  <p className="text-xs font-semibold text-[var(--text-ink)]">
                    {t('aiGrading.import.dropPrompt')}
                  </p>
                  <p className="text-[11px] text-[var(--text-ink-3)] mt-1">
                    {t('aiGrading.import.dropLimits', { maxMb: 5, maxResults: MAX_IMPORT_RESULTS })}
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json,text/plain"
                    multiple
                    onChange={(e) => {
                      if (e.target.files?.length) {
                        void handleFilesSelected(e.target.files);
                        e.target.value = '';
                      }
                    }}
                    className="sr-only"
                    aria-label={t('aiGrading.import.chooseFilesBtn')}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-3 min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
                  >
                    {t('aiGrading.import.chooseFilesBtn')}
                  </button>
                </div>

                {/* Loaded Files List */}
                {loadedFiles.length > 0 && (
                  <ul className="space-y-1.5" aria-label={t('aiGrading.import.loadedFilesAria')}>
                    {loadedFiles.map((file) => (
                      <li
                        key={file.id}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileJson className="w-4 h-4 text-[var(--brand-action)] shrink-0" aria-hidden="true" />
                          <span className="text-xs font-medium text-[var(--text-ink)] truncate">
                            {file.name}
                          </span>
                          <span className="text-[11px] font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                            {formatBytes(file.size)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeLoadedFile(file.id)}
                          aria-label={t('aiGrading.import.removeFile', { name: file.name })}
                          className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-[var(--text-ink-3)] hover:text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Paste Box */}
              <div className="space-y-2 flex flex-col">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="ai-import-paste-box"
                    className="text-xs font-semibold text-[var(--text-ink)] inline-flex items-center gap-1.5"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                    <span>{t('aiGrading.import.pasteLabel')}</span>
                  </label>
                  {pastedText.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPastedText('')}
                      className="text-[11px] font-semibold text-[var(--text-ink-3)] hover:text-[var(--text-ink)] px-2 py-1 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
                    >
                      {t('aiGrading.import.clearPaste')}
                    </button>
                  )}
                </div>
                <textarea
                  id="ai-import-paste-box"
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  rows={10}
                  placeholder={t('aiGrading.import.pastePlaceholder')}
                  className="flex-1 min-h-[210px] w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/30 p-3 text-xs font-mono text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] resize-y"
                />
              </div>
            </div>

            {/* Code-Fence Stripped Notice */}
            {(parsedAggregate.strippedFence || parsedAggregate.strippedProse) && (
              <div
                role="status"
                className="rounded-xl border border-[var(--semantic-info)]/30 bg-[var(--semantic-info-tint)] px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[var(--text-ink)]"
              >
                <Info className="w-4 h-4 text-[var(--semantic-info)] shrink-0 mt-0.5" aria-hidden="true" />
                <span>{t('aiGrading.import.fenceStrippedNotice')}</span>
              </div>
            )}

            {/* File Size & Parse Issues */}
            {(fileSizeErrors.length > 0 || parsedAggregate.issues.length > 0) && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)] p-3.5 space-y-1.5"
              >
                <p className="text-xs font-semibold text-[var(--semantic-danger)] flex items-center gap-1.5">
                  <FileWarning className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t('aiGrading.import.parseErrorHeading')}</span>
                </p>
                <ul className="space-y-1 text-xs text-[var(--text-ink)] list-disc pl-5">
                  {fileSizeErrors.map((err, i) => (
                    <li key={`sz-${i}`}>{err}</li>
                  ))}
                  {parsedAggregate.issues.map((issue, i) => (
                    <li key={`iss-${i}`}>
                      <span className="font-semibold">{issue.sourceName}: </span>
                      {issue.code === 'wrong_assignment'
                        ? t('aiGrading.import.errorWrongAssignment', {
                            found: issue.foundAssignmentId ?? '',
                            expected: assignment.id,
                          })
                        : issue.code === 'invalid_json' && issue.line
                        ? t('aiGrading.import.errorInvalidJsonLine', {
                            line: issue.line,
                            column: issue.column ?? 1,
                            detail: issue.message,
                          })
                        : issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Quick Ready Banner */}
            {parsedAggregate.results.length > 0 && (
              <div className="rounded-xl border border-[var(--semantic-success)]/30 bg-[var(--semantic-success-tint)] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-[var(--text-ink)]">
                  <span className="font-semibold">
                    {t('aiGrading.import.parsedReadyCount', {
                      count: parsedAggregate.results.length,
                    })}
                  </span>
                  {previewCounts.errors > 0 && (
                    <span className="ml-2 text-[var(--semantic-danger)] font-medium">
                      {t('aiGrading.import.parsedPartialErrors', {
                        count: previewCounts.errors,
                      })}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* STEP 2: PREVIEW TABLE + SIDE INSPECTOR */}
        {step === 'preview' && (
          <div className="flex-1 min-h-0 flex flex-col">
            {/* Options + Filter Bar */}
            <div className="px-5 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/30 space-y-2.5 shrink-0">
              {/* Apply Options */}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                <label className="inline-flex items-center gap-2 text-[var(--text-ink-3)] cursor-not-allowed">
                  <input
                    type="checkbox"
                    checked
                    disabled
                    className="w-4 h-4 accent-[var(--brand-action)] rounded"
                  />
                  <span>{t('aiGrading.import.optSkipReleased')}</span>
                </label>

                <label className="inline-flex items-center gap-2 text-[var(--text-ink)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={skipExistingGraded}
                    onChange={(e) => setSkipExistingGraded(e.target.checked)}
                    className="w-4 h-4 accent-[var(--brand-action)] rounded"
                  />
                  <span>{t('aiGrading.import.optSkipExistingGraded')}</span>
                </label>

                <label className="inline-flex items-center gap-2 text-[var(--text-ink)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={appendUnmatchedToFeedback}
                    onChange={(e) => setAppendUnmatchedToFeedback(e.target.checked)}
                    className="w-4 h-4 accent-[var(--brand-action)] rounded"
                  />
                  <span>{t('aiGrading.import.optAppendUnmatched')}</span>
                </label>
              </div>

              {/* Filters & Sort */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label={t('aiGrading.import.filterAria')}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {(
                    [
                      {
                        id: 'needs_review' as const,
                        label: t('aiGrading.import.filterNeedsReview'),
                        count: previewCounts.needsReview,
                      },
                      {
                        id: 'error' as const,
                        label: t('aiGrading.import.filterErrors'),
                        count: previewCounts.errors,
                      },
                      {
                        id: 'all' as const,
                        label: t('aiGrading.import.filterAll'),
                        count: previewCounts.total,
                      },
                    ]
                  ).map((tab) => {
                    const active = filterTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setFilterTab(tab.id);
                          setScrollTop(0);
                          if (tableScrollRef.current) tableScrollRef.current.scrollTop = 0;
                        }}
                        className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                          active
                            ? 'bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/30'
                            : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)]'
                        }`}
                      >
                        {tab.label}{' '}
                        <span className="font-mono-tabular opacity-80">({tab.count})</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <label
                    htmlFor="ai-import-sort"
                    className="text-[11px] font-medium text-[var(--text-ink-3)]"
                  >
                    {t('aiGrading.import.sortLabel')}
                  </label>
                  <Select
                    id="ai-import-sort"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as PreviewSort)}
                    className="min-h-[36px] px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
                  >
                    <option value="needs_review">{t('aiGrading.import.sortNeedsReview')}</option>
                    <option value="name_asc">{t('aiGrading.import.sortNameAsc')}</option>
                    <option value="score_asc">{t('aiGrading.import.sortScoreAsc')}</option>
                    <option value="score_desc">{t('aiGrading.import.sortScoreDesc')}</option>
                  </Select>
                </div>
              </div>
            </div>

            {/* Split Workspace: Preview Table (left) + Side Inspector (right) */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
              {/* Preview Table */}
              <div
                ref={tableScrollRef}
                onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
                className="lg:col-span-7 xl:col-span-8 min-h-0 overflow-auto border-b lg:border-b-0 lg:border-r border-[var(--border-subtle)]"
              >
                {visibleRows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[var(--text-ink-3)]">
                    {t('aiGrading.import.noRowsInFilter')}
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-ink-3)]">
                      <tr>
                        <th className="py-2.5 px-3">{t('aiGrading.import.colStudent')}</th>
                        <th className="py-2.5 px-2.5 whitespace-nowrap">
                          {t('aiGrading.import.colScore')}
                        </th>
                        {rubricCols.map((c, idx) => (
                          <th
                            key={c.id}
                            title={`${c.title} (max ${c.maxPoints})`}
                            className="py-2.5 px-2 text-center whitespace-nowrap hidden xl:table-cell"
                          >
                            K{idx + 1}
                          </th>
                        ))}
                        <th className="py-2.5 px-2.5 whitespace-nowrap">
                          {t('aiGrading.import.colAnnotations')}
                        </th>
                        <th className="py-2.5 px-2.5 whitespace-nowrap">
                          {t('aiGrading.import.colConfidence')}
                        </th>
                        <th className="py-2.5 px-3 whitespace-nowrap">
                          {t('aiGrading.import.colStatus')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {topPad > 0 && (
                        <tr aria-hidden="true" style={{ height: topPad }}>
                          <td colSpan={5 + rubricCols.length} />
                        </tr>
                      )}
                      {renderedRows.map((row) => {
                        const r = row.result;
                        const isSelected = selectedRow?.rowKey === row.rowKey;
                        return (
                          <tr
                            key={row.rowKey}
                            tabIndex={0}
                            aria-selected={isSelected}
                            onClick={() => setSelectedRowKey(row.rowKey)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedRowKey(row.rowKey);
                              }
                            }}
                            style={useVirtual ? { height: VIRTUAL_ROW_HEIGHT } : undefined}
                            className={`border-b border-[var(--border-subtle)]/70 cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)] ${
                              isSelected
                                ? 'bg-[var(--brand-tint)]/55'
                                : 'hover:bg-[var(--bg-surface-2)]/60'
                            }`}
                          >
                            <td className="py-2 px-3 max-w-[190px]">
                              <p className="font-semibold text-[var(--text-ink)] truncate">
                                {row.studentName}
                              </p>
                              {row.studentNim && (
                                <p className="text-[10.5px] font-mono-tabular text-[var(--text-ink-3)] truncate">
                                  {row.studentNim}
                                </p>
                              )}
                            </td>

                            <td className="py-2 px-2.5 whitespace-nowrap">
                              <div className="font-mono-tabular font-semibold text-[var(--text-ink)]">
                                {r.effectiveScore !== null ? r.effectiveScore : '-'} / {r.maxPoints}
                              </div>
                              {r.totalAdjusted && (
                                <span
                                  title={t('aiGrading.import.totalAdjustedTooltip', {
                                    reported: r.reportedScore ?? '-',
                                    sum: r.effectiveScore ?? '-',
                                  })}
                                  className="inline-block mt-0.5 px-1.5 py-0.2 rounded text-[10px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]"
                                >
                                  {t('aiGrading.import.totalAdjustedBadge')}
                                </span>
                              )}
                            </td>

                            {rubricCols.map((c) => (
                              <td
                                key={c.id}
                                className="py-2 px-2 text-center font-mono-tabular text-[var(--text-ink-2)] hidden xl:table-cell"
                              >
                                {r.rubricScores[c.id] !== undefined ? r.rubricScores[c.id] : '-'}
                              </td>
                            ))}

                            <td className="py-2 px-2.5 whitespace-nowrap">
                              <span className="font-mono-tabular text-[11px] text-[var(--text-ink)]">
                                {r.annotationCounts.ok} / {r.annotationCounts.repaired} /{' '}
                                <span
                                  className={
                                    r.annotationCounts.unmatched > 0
                                      ? 'font-bold text-[var(--semantic-warning)]'
                                      : ''
                                  }
                                >
                                  {r.annotationCounts.unmatched}
                                </span>
                              </span>
                              {r.annotationCounts.truncatedComments > 0 && (
                                <span className="block text-[10px] font-medium text-[var(--semantic-warning)]">
                                  {t('aiGrading.import.truncatedBadge', {
                                    count: r.annotationCounts.truncatedComments,
                                  })}
                                </span>
                              )}
                            </td>

                            <td className="py-2 px-2.5 whitespace-nowrap">
                              <span className="font-mono-tabular text-[11px] text-[var(--text-ink-2)]">
                                {r.confidence !== null
                                  ? `${Math.round(r.confidence * 100)}%`
                                  : '-'}
                              </span>
                              {r.flags.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-0.5">
                                  {r.flags.slice(0, 2).map((flag) => (
                                    <span
                                      key={flag}
                                      className="px-1.5 py-0.2 rounded text-[10px] font-medium bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]"
                                    >
                                      {flag}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>

                            <td className="py-2 px-3 whitespace-nowrap">
                              {renderStatusBadge(r.status)}
                            </td>
                          </tr>
                        );
                      })}
                      {bottomPad > 0 && (
                        <tr aria-hidden="true" style={{ height: bottomPad }}>
                          <td colSpan={5 + rubricCols.length} />
                        </tr>
                      )}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Side Preview Inspector */}
              <div className="lg:col-span-5 xl:col-span-4 min-h-0 overflow-y-auto p-4 bg-[var(--bg-surface-2)]/20 space-y-4">
                {!selectedRow ? (
                  <p className="text-xs text-[var(--text-ink-3)] text-center py-10">
                    {t('aiGrading.import.selectRowPrompt')}
                  </p>
                ) : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[var(--text-ink)] truncate">
                          {selectedRow.studentName}
                        </h3>
                        <p className="text-[11px] font-mono-tabular text-[var(--text-ink-3)]">
                          {selectedRow.result.submissionId || '-'}
                        </p>
                      </div>
                      {renderStatusBadge(selectedRow.result.status)}
                    </div>

                    {/* Errors */}
                    {selectedRow.result.errors.length > 0 && (
                      <div className="rounded-xl border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)] p-3 space-y-1">
                        <p className="text-[11px] font-semibold text-[var(--semantic-danger)]">
                          {t('aiGrading.import.sideErrorsTitle')}
                        </p>
                        <ul className="list-disc pl-4 text-xs text-[var(--text-ink)] space-y-0.5">
                          {selectedRow.result.errors.map((err, i) => (
                            <li key={i}>{err}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Warnings (e.g. total adjusted, truncated comment) */}
                    {selectedRow.result.warnings.length > 0 && (
                      <div className="rounded-xl border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)] p-3 space-y-1">
                        <p className="text-[11px] font-semibold text-[var(--semantic-warning)]">
                          {t('aiGrading.import.sideWarningsTitle')}
                        </p>
                        <ul className="list-disc pl-4 text-xs text-[var(--text-ink)] space-y-0.5">
                          {selectedRow.result.warnings.map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Criterion Scores */}
                    {rubricCols.length > 0 && (
                      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-ink)]">
                          <span>{t('aiGrading.import.sideRubricTitle')}</span>
                          <span className="font-mono-tabular">
                            {selectedRow.result.effectiveScore ?? '-'} / {selectedRow.result.maxPoints}
                          </span>
                        </div>
                        <div className="space-y-1 pt-1">
                          {rubricCols.map((c) => (
                            <div
                              key={c.id}
                              className="flex items-center justify-between gap-2 text-[11px]"
                            >
                              <span className="text-[var(--text-ink-2)] truncate">{c.title}</span>
                              <span className="font-mono-tabular font-semibold text-[var(--text-ink)] shrink-0">
                                {selectedRow.result.rubricScores[c.id] ?? '-'} / {c.maxPoints}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Written Feedback Preview (plain text only) */}
                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-1.5">
                      <p className="text-xs font-semibold text-[var(--text-ink)]">
                        {t('aiGrading.import.sideFeedbackTitle')}
                      </p>
                      <p className="text-xs text-[var(--text-ink-2)] whitespace-pre-wrap break-words leading-relaxed">
                        {selectedFeedbackPreview || '-'}
                      </p>
                    </div>

                    {/* Highlighted Student Text (plain text React spans, never HTML) */}
                    {selectedSubText && (
                      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-1.5">
                        <p className="text-xs font-semibold text-[var(--text-ink)]">
                          {t('aiGrading.import.sideAnswerTitle')}
                        </p>
                        <div className="text-xs text-[var(--text-ink)] whitespace-pre-wrap break-words leading-relaxed max-h-56 overflow-y-auto pr-1">
                          {selectedSegments.map((seg, i) =>
                            seg.annotation ? (
                              <mark
                                key={i}
                                title={seg.annotation.comment}
                                className={`rounded px-0.5 ${severityHighlightClass(
                                  seg.annotation.severity
                                )}`}
                              >
                                {seg.text}
                              </mark>
                            ) : (
                              <React.Fragment key={i}>{seg.text}</React.Fragment>
                            )
                          )}
                        </div>
                      </div>
                    )}

                    {/* Annotations Detail List */}
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[var(--text-ink)]">
                        {t('aiGrading.import.sideAnnotationsTitle', {
                          count: selectedRow.result.annotations.length,
                        })}
                      </p>
                      {selectedRow.result.annotations.length === 0 ? (
                        <p className="text-[11px] text-[var(--text-ink-3)]">
                          {t('aiGrading.import.sideNoAnnotations')}
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {selectedRow.result.annotations.map((ann, idx) => (
                            <li
                              key={idx}
                              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-1.5 text-xs"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                {ann.status === 'ok' && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]">
                                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                                    {t('aiGrading.import.annStatusOk')}
                                  </span>
                                )}
                                {ann.status === 'repaired' && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--semantic-info-tint)] text-[var(--semantic-info)]">
                                    <Wrench className="w-3 h-3" aria-hidden="true" />
                                    {t('aiGrading.import.annStatusRepaired')}
                                  </span>
                                )}
                                {ann.status === 'unmatched' && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                                    <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                                    {t('aiGrading.import.annStatusUnmatched')}
                                  </span>
                                )}
                                {ann.isDuplicate && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-3)]">
                                    {t('aiGrading.import.annDuplicate')}
                                  </span>
                                )}
                                {ann.commentTruncated && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]">
                                    {t('aiGrading.import.annTruncated')}
                                  </span>
                                )}
                                <span className="ml-auto text-[10px] uppercase font-semibold text-[var(--text-ink-3)]">
                                  {ann.severity}
                                </span>
                              </div>
                              <p className="text-[11px] font-mono bg-[var(--bg-surface-2)]/70 rounded px-2 py-1 text-[var(--text-ink)] break-words">
                                &ldquo;{ann.quote ?? ann.originalQuote}&rdquo;
                              </p>
                              <p className="text-xs text-[var(--text-ink-2)] whitespace-pre-wrap break-words">
                                {ann.comment}
                              </p>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: APPLYING PROGRESS */}
        {step === 'applying' && (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-5">
            <Loader2 className="w-8 h-8 text-[var(--brand-action)] animate-spin" aria-hidden="true" />
            <div className="space-y-1 max-w-md">
              <h3 className="text-sm font-bold text-[var(--text-ink)]">
                {applyProgress.cancelling
                  ? t('aiGrading.import.cancellingTitle')
                  : t('aiGrading.import.applyingTitle')}
              </h3>
              <p className="text-xs text-[var(--text-ink-3)]">
                {t('aiGrading.import.applyingSubtitle', {
                  completed: applyProgress.completed,
                  total: applyProgress.total,
                })}
              </p>
            </div>

            <div className="w-full max-w-md space-y-2">
              <div className="h-2.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                <div
                  className="h-full bg-[var(--brand-action)] transition-all duration-200"
                  style={{
                    width: `${
                      applyProgress.total > 0
                        ? Math.round((applyProgress.completed / applyProgress.total) * 100)
                        : 0
                    }%`,
                  }}
                />
              </div>
              <div className="flex items-center justify-between text-xs font-mono-tabular text-[var(--text-ink-2)]">
                <span>
                  {t('aiGrading.import.progressSaved', { count: applyProgress.saved })}
                </span>
                <span>
                  {t('aiGrading.import.progressAnnotations', {
                    count: applyProgress.annotationsAdded,
                  })}
                </span>
                <span>
                  {t('aiGrading.import.progressFailed', { count: applyProgress.failed })}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={applyProgress.cancelling}
              onClick={handleCancelApplying}
              className="min-h-[44px] px-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50 inline-flex items-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
            >
              <Square className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {applyProgress.cancelling
                  ? t('aiGrading.import.cancellingBtn')
                  : t('aiGrading.import.cancelApplyBtn')}
              </span>
            </button>
          </div>
        )}

        {/* STEP 4: RESULT SUMMARY */}
        {step === 'result' && applySummary && (
          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
            {/* Cancelled Notice */}
            {applySummary.cancelled && (
              <div className="rounded-xl border border-[var(--semantic-warning)]/35 bg-[var(--semantic-warning-tint)] px-4 py-3 flex items-start gap-2.5 text-xs text-[var(--text-ink)]">
                <AlertTriangle
                  className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <span>{t('aiGrading.import.cancelledSummaryNote')}</span>
              </div>
            )}

            {/* Plain Reminder */}
            <div className="rounded-xl border border-[var(--semantic-success)]/35 bg-[var(--semantic-success-tint)] px-4 py-3 flex items-start gap-2.5 text-xs font-medium text-[var(--text-ink)]">
              <CheckCircle2
                className="w-4 h-4 text-[var(--semantic-success)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <span>{t('aiGrading.import.resultDraftReminder')}</span>
            </div>

            {/* Count Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 p-3">
                <p className="text-[11px] text-[var(--text-ink-3)]">
                  {t('aiGrading.import.resSaved')}
                </p>
                <p className="text-xl font-bold font-mono-tabular text-[var(--semantic-success)]">
                  {applySummary.saved}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 p-3">
                <p className="text-[11px] text-[var(--text-ink-3)]">
                  {t('aiGrading.import.resSkipped')}
                </p>
                <p className="text-xl font-bold font-mono-tabular text-[var(--text-ink-2)]">
                  {applySummary.skipped}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 p-3">
                <p className="text-[11px] text-[var(--text-ink-3)]">
                  {t('aiGrading.import.resFailed')}
                </p>
                <p
                  className={`text-xl font-bold font-mono-tabular ${
                    applySummary.failed > 0
                      ? 'text-[var(--semantic-danger)]'
                      : 'text-[var(--text-ink-2)]'
                  }`}
                >
                  {applySummary.failed}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 p-3">
                <p className="text-[11px] text-[var(--text-ink-3)]">
                  {t('aiGrading.import.resRepaired')}
                </p>
                <p className="text-xl font-bold font-mono-tabular text-[var(--semantic-info)]">
                  {applySummary.repairedQuotes}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 p-3">
                <p className="text-[11px] text-[var(--text-ink-3)]">
                  {t('aiGrading.import.resUnmatched')}
                </p>
                <p className="text-xl font-bold font-mono-tabular text-[var(--semantic-warning)]">
                  {applySummary.unmatchedQuotes}
                </p>
              </div>
            </div>

            {/* Failures List + Retry Button */}
            {applySummary.failures.length > 0 && (
              <div className="rounded-xl border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)]/60 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[var(--semantic-danger)]">
                    {t('aiGrading.import.failuresHeading', {
                      count: applySummary.failures.length,
                    })}
                  </p>
                  <button
                    type="button"
                    disabled={!isOnline}
                    onClick={handleRetryFailed}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--semantic-danger)]/40 text-xs font-semibold text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] disabled:opacity-45 inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('aiGrading.import.retryFailedBtn')}</span>
                  </button>
                </div>
                <ul className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
                  {applySummary.failures.map((f, idx) => (
                    <li
                      key={`${f.submissionId}-${idx}`}
                      className="rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] px-3 py-2 flex flex-col gap-0.5"
                    >
                      <span className="font-semibold text-[var(--text-ink)]">
                        {f.studentName}{' '}
                        <span className="font-mono-tabular text-[11px] text-[var(--text-ink-3)]">
                          ({f.submissionId})
                        </span>
                      </span>
                      <span className="text-[var(--semantic-danger)]">{f.message}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Footer */}
        {step !== 'applying' && (
          <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/30 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
            >
              {t('common.close')}
            </button>

            {step === 'input' && (
              <button
                type="button"
                disabled={parsedAggregate.results.length === 0}
                onClick={() => {
                  setStep('preview');
                  setSelectedRowKey(null);
                }}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--brand-action)]"
              >
                <span>
                  {t('aiGrading.import.previewBtn', {
                    count: parsedAggregate.results.length,
                  })}
                </span>
                <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            )}

            {step === 'preview' && (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs text-[var(--text-ink-2)]">
                  {t('aiGrading.import.footerSummary', {
                    grades: previewCounts.toSaveGrades,
                    annotations: previewCounts.toAddAnnotations,
                  })}
                </span>
                <button
                  type="button"
                  disabled={!isOnline || previewCounts.toSaveGrades === 0}
                  onClick={() => setConfirmOpen(true)}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--brand-action)]"
                >
                  <span>{t('aiGrading.import.applyBtn')}</span>
                </button>
              </div>
            )}

            {step === 'result' && applySummary && (
              <div className="flex flex-wrap items-center gap-2">
                {applySummary.savedIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenQueueFiltered(applySummary.savedIds);
                      onClose();
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:opacity-95 inline-flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--brand-action)]"
                  >
                    <span>{t('aiGrading.import.openQueueBtn')}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Confirm Before Apply Overlay */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setConfirmOpen(false);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="ai-import-confirm-title"
            className="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl p-5 space-y-4"
          >
            <h3
              id="ai-import-confirm-title"
              className="text-sm font-bold text-[var(--text-ink)]"
            >
              {t('aiGrading.import.confirmTitle')}
            </h3>
            <p className="text-xs text-[var(--text-ink-2)] leading-relaxed">
              {t('aiGrading.import.confirmBody', {
                grades: previewCounts.toSaveGrades,
                annotations: previewCounts.toAddAnnotations,
              })}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={!isOnline}
                onClick={handleConfirmApply}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-45 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--brand-action)]"
              >
                {t('aiGrading.import.confirmApplyBtn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
