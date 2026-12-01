import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Link2,
  Lock,
  Plus,
  ShieldAlert,
  Upload,
  UserX,
  X,
} from 'lucide-react';
import type { Course, GradebookEntryStatus } from '../../types/lms';
import type { ClassSection } from '../../data/api/types';
import type { CourseGradebookLedger, ResolvedGradebookColumn } from '../../shared/gradebook';
import {
  buildInitialColumnMappings,
  computeGradebookImportPlan,
  detectIdentifierColumns,
  formatSkippedImportReportCsv,
  type ColumnMappingAction,
  type GradebookImportMode,
  type GradebookImportPlan,
  type IdentifierColumnSelection,
  type ImportColumnMapping,
  type ParsedSheet,
  type PlannedCellDiff,
} from '../../shared/gradebookSpreadsheet';
import type { SectionSelection } from '../../shared/penilaianSort';
import {
  parseUploadedGradebookFile,
  SpreadsheetParseError,
  triggerTextDownload,
  type ParsedWorkbookResult,
} from '../../utils/gradebookExcelIO';
import { AnimatedModal } from '../motion';
import { useI18n, useT } from '../../i18n';
import { Select } from '../ui/controls';

export interface GradebookImportApplyProgress {
  completed: number;
  total: number;
  phase: 'columns' | 'entries';
}

export interface GradebookImportApplyResult {
  createdColumns: number;
  savedEntries: number;
  failedEntries: number;
}

export interface GradebookImportModalProps {
  open: boolean;
  course: Course;
  ledger: CourseGradebookLedger;
  activeSection: SectionSelection;
  sections: readonly ClassSection[];
  isGradesLocked: boolean;
  onClose: () => void;
  onDownloadTemplate: () => Promise<void>;
  onCommitImport: (
    plan: GradebookImportPlan,
    options: {
      unlockConfirmed: boolean;
      onProgress: (p: GradebookImportApplyProgress) => void;
    }
  ) => Promise<GradebookImportApplyResult>;
}

type WizardStep = 'upload' | 'map' | 'preview' | 'apply';
type ReviewFilterTab = 'all' | 'overwrites' | 'issues' | 'unmatched';

function formatCellValue(score: number | null, status: GradebookEntryStatus, excusedLabel: string): string {
  if (status === 'excused') return excusedLabel;
  if (score === null || score === undefined) return '-';
  return String(score);
}

export const GradebookImportModal: React.FC<GradebookImportModalProps> = ({
  open,
  course,
  ledger,
  activeSection,
  sections,
  isGradesLocked,
  onClose,
  onDownloadTemplate,
  onCommitImport,
}) => {
  const t = useT();
  const { locale } = useI18n();
  const exportLocale: 'id' | 'en' = locale === 'en' ? 'en' : 'id';

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<WizardStep>('upload');
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);

  const [workbook, setWorkbook] = useState<ParsedWorkbookResult | null>(null);
  const [selectedSheetIndex, setSelectedSheetIndex] = useState(0);

  const [identifiers, setIdentifiers] = useState<IdentifierColumnSelection>({
    nimColIndex: null,
    emailColIndex: null,
    nameColIndex: null,
  });
  const [columnMappings, setColumnMappings] = useState<ImportColumnMapping[]>([]);

  const [importMode, setImportMode] = useState<GradebookImportMode>('fill_empty');
  const [manualRowLinks, setManualRowLinks] = useState<Record<number, string>>({});
  const [reviewTab, setReviewTab] = useState<ReviewFilterTab>('all');
  const [unlockConfirmed, setUnlockConfirmed] = useState(false);

  const [applying, setApplying] = useState(false);
  const [progress, setProgress] = useState<GradebookImportApplyProgress>({
    completed: 0,
    total: 0,
    phase: 'columns',
  });
  const [applyResult, setApplyResult] = useState<GradebookImportApplyResult | null>(null);
  const [appliedPlanSnapshot, setAppliedPlanSnapshot] = useState<GradebookImportPlan | null>(null);

  // Reset state cleanly whenever modal opens
  useEffect(() => {
    if (!open) return;
    setStep('upload');
    setDragging(false);
    setParsing(false);
    setParseError(null);
    setWorkbook(null);
    setSelectedSheetIndex(0);
    setIdentifiers({ nimColIndex: null, emailColIndex: null, nameColIndex: null });
    setColumnMappings([]);
    setImportMode('fill_empty');
    setManualRowLinks({});
    setReviewTab('all');
    setUnlockConfirmed(false);
    setApplying(false);
    setProgress({ completed: 0, total: 0, phase: 'columns' });
    setApplyResult(null);
    setAppliedPlanSnapshot(null);
  }, [open]);

  const activeSheet: ParsedSheet | null = useMemo(() => {
    if (!workbook) return null;
    return workbook.sheets[selectedSheetIndex] ?? workbook.sheets[0] ?? null;
  }, [workbook, selectedSheetIndex]);

  const manualColumns: ResolvedGradebookColumn[] = useMemo(
    () => ledger.columns.filter((c) => c.sourceType === 'manual'),
    [ledger.columns]
  );

  const readOnlyColumns: ResolvedGradebookColumn[] = useMemo(
    () => ledger.columns.filter((c) => c.sourceType !== 'manual'),
    [ledger.columns]
  );

  // Re-initialize identifier & column mappings when active sheet changes
  const initMappingsForSheet = (sheet: ParsedSheet) => {
    const detected = detectIdentifierColumns(sheet.headers);
    setIdentifiers(detected);
    setColumnMappings(buildInitialColumnMappings(sheet, ledger.columns, detected));
    setManualRowLinks({});
  };

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setParseError(null);
    setParsing(true);
    try {
      const parsed = await parseUploadedGradebookFile(file);
      setWorkbook(parsed);
      setSelectedSheetIndex(0);
      initMappingsForSheet(parsed.sheets[0]);
    } catch (err) {
      setWorkbook(null);
      if (err instanceof SpreadsheetParseError) {
        if (err.code === 'FILE_TOO_LARGE') setParseError(t('penilaian.import.errTooLarge'));
        else if (err.code === 'UNSUPPORTED_FORMAT') setParseError(t('penilaian.import.errFormat'));
        else if (err.code === 'INVALID_XLSX') setParseError(t('penilaian.import.errInvalidXlsx'));
        else setParseError(t('penilaian.import.errEmpty'));
      } else {
        setParseError(t('penilaian.import.errInvalidXlsx'));
      }
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSheetIndexChange = (nextIndex: number) => {
    setSelectedSheetIndex(nextIndex);
    const sheet = workbook?.sheets[nextIndex];
    if (sheet) initMappingsForSheet(sheet);
  };

  const handleIdentifierChange = (
    field: keyof IdentifierColumnSelection,
    value: string
  ) => {
    const nextIdx = value === '' ? null : Number(value);
    const nextIds: IdentifierColumnSelection = { ...identifiers, [field]: nextIdx };
    setIdentifiers(nextIds);
    if (activeSheet) {
      setColumnMappings(buildInitialColumnMappings(activeSheet, ledger.columns, nextIds));
    }
  };

  const updateMapping = (colIndex: number, patch: Partial<ImportColumnMapping>) => {
    setColumnMappings((prev) =>
      prev.map((m) => (m.colIndex === colIndex ? { ...m, ...patch } : m))
    );
  };

  const handleMappingActionChange = (colIndex: number, action: ColumnMappingAction) => {
    setColumnMappings((prev) =>
      prev.map((m) => {
        if (m.colIndex !== colIndex) return m;
        if (action === 'map') {
          const fallbackTarget = m.targetColumnId ?? manualColumns[0]?.id ?? null;
          return { ...m, action, targetColumnId: fallbackTarget };
        }
        return { ...m, action };
      })
    );
  };

  const hasValidIdentifier =
    identifiers.nimColIndex !== null || identifiers.emailColIndex !== null;

  const activeMappingCount = useMemo(
    () =>
      columnMappings.filter(
        (m) =>
          (m.action === 'map' && Boolean(m.targetColumnId)) ||
          (m.action === 'create' && m.newTitle.trim().length > 0 && m.newMaxPoints > 0)
      ).length,
    [columnMappings]
  );

  // Live import diff plan
  const plan: GradebookImportPlan | null = useMemo(() => {
    if (!activeSheet) return null;
    return computeGradebookImportPlan({
      sheet: activeSheet,
      ledger,
      activeSection,
      identifiers,
      columnMappings,
      importMode,
      manualRowLinks,
    });
  }, [
    activeSheet,
    ledger,
    activeSection,
    identifiers,
    columnMappings,
    importMode,
    manualRowLinks,
  ]);

  // Enrolled students sorted alphabetically for manual unmatched linking
  const matchedStudentIds = useMemo(() => {
    const ids = new Set<string>();
    if (!plan) return ids;
    for (const r of plan.rows) {
      if (r.matchedRow && !r.isDuplicate) ids.add(r.matchedRow.student.id);
    }
    return ids;
  }, [plan]);

  const sortedEnrolledStudents = useMemo(
    () => [...ledger.rows].sort((a, b) => a.student.name.localeCompare(b.student.name)),
    [ledger.rows]
  );

  const filteredPreviewRows = useMemo(() => {
    if (!plan) return [];
    if (reviewTab === 'unmatched') {
      return plan.rows.filter(
        (r) => r.matchMethod === 'unmatched' || r.matchMethod === 'skipped_unmatched'
      );
    }
    if (reviewTab === 'overwrites') {
      return plan.rows.filter(
        (r) =>
          r.matchedRow &&
          !r.isDuplicate &&
          r.cells.some((c) => c.operation === 'overwrite')
      );
    }
    if (reviewTab === 'issues') {
      return plan.rows.filter(
        (r) =>
          r.isDuplicate ||
          r.outsideActiveSection ||
          r.matchMethod === 'unmatched' ||
          r.cells.some((c) => c.operation === 'invalid')
      );
    }
    return plan.rows;
  }, [plan, reviewTab]);

  const canApply =
    Boolean(plan) &&
    (plan!.summary.totalWrites > 0 || plan!.summary.columnsToCreate > 0) &&
    (!isGradesLocked || unlockConfirmed);

  const handleStartApply = async () => {
    if (!plan || !canApply) return;
    setStep('apply');
    setApplying(true);
    setAppliedPlanSnapshot(plan);
    setProgress({
      completed: 0,
      total: plan.summary.columnsToCreate + plan.summary.totalWrites,
      phase: plan.summary.columnsToCreate > 0 ? 'columns' : 'entries',
    });

    try {
      const result = await onCommitImport(plan, {
        unlockConfirmed,
        onProgress: (p) => setProgress(p),
      });
      setApplyResult(result);
    } finally {
      setApplying(false);
    }
  };

  const handleDownloadSkippedReport = () => {
    const targetPlan = appliedPlanSnapshot ?? plan;
    if (!targetPlan) return;
    const csv = formatSkippedImportReportCsv(targetPlan, exportLocale);
    const safeCode = course.code.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase();
    triggerTextDownload(csv, `impor-dilewati-${safeCode}.csv`);
  };

  const hasSkippedOrInvalidInSnapshot = useMemo(() => {
    const p = appliedPlanSnapshot ?? plan;
    if (!p) return false;
    return (
      p.summary.unmatchedRows > 0 ||
      p.summary.skippedUnmatchedRows > 0 ||
      p.summary.duplicateRows > 0 ||
      p.summary.invalidCells > 0
    );
  }, [appliedPlanSnapshot, plan]);

  const activeSectionName = useMemo(() => {
    if (activeSection === 'all') return t('penilaian.classAll');
    if (activeSection === 'unassigned') return t('penilaian.classUnassigned');
    return sections.find((s) => s.id === activeSection)?.name ?? activeSection;
  }, [activeSection, sections, t]);

  const steps: Array<{ id: WizardStep; num: number; label: string }> = [
    { id: 'upload', num: 1, label: t('penilaian.import.stepUpload') },
    { id: 'map', num: 2, label: t('penilaian.import.stepMap') },
    { id: 'preview', num: 3, label: t('penilaian.import.stepPreview') },
    { id: 'apply', num: 4, label: t('penilaian.import.stepApply') },
  ];

  const currentStepIdx = steps.findIndex((s) => s.id === step);
  const excusedWord = exportLocale === 'en' ? 'Excused' : 'Izin';

  const renderCellDiff = (cell: PlannedCellDiff) => {
    if (cell.operation === 'skip_blank') {
      return <span className="text-[var(--text-ink-3)] font-mono">-</span>;
    }
    if (cell.operation === 'invalid') {
      const reasonText =
        cell.validationReason === 'out_of_range'
          ? t('penilaian.import.cellErrRange', { max: cell.maxPoints })
          : cell.validationReason === 'negative'
            ? t('penilaian.import.cellErrNegative')
            : t('penilaian.import.cellErrNan');
      return (
        <span
          className="inline-flex items-center gap-1 text-[var(--semantic-danger)] font-medium"
          title={reasonText}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span className="font-mono">{cell.rawValue}</span>
          <span className="text-[10px] opacity-85">({reasonText})</span>
        </span>
      );
    }
    const prevText = formatCellValue(cell.previousScore, cell.previousStatus, excusedWord);
    const nextText = formatCellValue(cell.nextScore, cell.nextStatus, excusedWord);

    if (cell.operation === 'create') {
      return (
        <span className="inline-flex items-center gap-1 text-[var(--semantic-success)] font-mono tabular-nums font-semibold">
          <Plus className="w-3 h-3 shrink-0" />
          {nextText}
        </span>
      );
    }
    if (cell.operation === 'overwrite') {
      return (
        <span className="inline-flex items-center gap-1 text-[var(--semantic-warning)] font-mono tabular-nums font-semibold">
          <span className="line-through opacity-70">{prevText}</span>
          <ArrowRight className="w-3 h-3 shrink-0" />
          <span>{nextText}</span>
        </span>
      );
    }
    if (cell.operation === 'keep_existing') {
      return (
        <span className="text-[var(--text-ink-3)] font-mono tabular-nums">
          {prevText}{' '}
          <span className="font-sans text-[10px]">({t('penilaian.import.cellKept')})</span>
        </span>
      );
    }
    return <span className="text-[var(--text-ink-3)] font-mono tabular-nums">{prevText}</span>;
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={applying ? undefined : onClose}
      ariaLabelledBy="penilaian-import-modal-title"
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-xl max-w-5xl w-full p-5 flex flex-col max-h-[90vh]"
    >
      {/* Modal Header */}
      <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
            <Upload className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3
              id="penilaian-import-modal-title"
              className="text-sm font-semibold text-[var(--text-ink)] truncate"
            >
              {t('penilaian.import.title')}
            </h3>
            <p className="text-[11px] text-[var(--text-ink-3)] truncate">
              {course.code} - {course.title}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={applying}
          onClick={onClose}
          aria-label={t('common.close')}
          className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)] disabled:opacity-40"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Compact 4-Step Progress Strip (Zero-pill inline typography) */}
      <nav
        aria-label={t('penilaian.import.stepsAria')}
        className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2.5 border-b border-[var(--border-subtle)] text-xs shrink-0"
      >
        {steps.map((s, idx) => {
          const isCurrent = idx === currentStepIdx;
          const isDone = idx < currentStepIdx;
          return (
            <React.Fragment key={s.id}>
              {idx > 0 && <span className="text-[var(--border-strong)]">·</span>}
              <span
                className={`inline-flex items-center gap-1.5 ${
                  isCurrent
                    ? 'font-semibold text-[var(--brand-text)]'
                    : isDone
                      ? 'font-medium text-[var(--semantic-success)]'
                      : 'text-[var(--text-ink-3)]'
                }`}
              >
                <span className="font-mono tabular-nums">{s.num}.</span>
                <span>{s.label}</span>
              </span>
            </React.Fragment>
          );
        })}
      </nav>

      {/* Scrollable Step Body */}
      <div className="flex-1 overflow-y-auto py-4 space-y-4 min-h-0">
        {/* ================= STEP 1: UPLOAD ================= */}
        {step === 'upload' && (
          <div className="space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const dropped = e.dataTransfer.files?.[0] ?? null;
                void handleFileSelected(dropped);
              }}
              className={`rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
                dragging
                  ? 'border-[var(--brand-action)] bg-[var(--brand-tint)]'
                  : 'border-[var(--border-strong)] bg-[var(--bg-surface-2)]/40 hover:border-[var(--brand-action)]/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
              />
              <FileSpreadsheet className="w-8 h-8 text-[var(--brand-text)] mx-auto mb-2.5" />
              <p className="text-sm font-semibold text-[var(--text-ink)]">
                {t('penilaian.import.dropTitle')}
              </p>
              <p className="text-xs text-[var(--text-ink-3)] mt-1">
                {t('penilaian.import.dropSubtitle')}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2.5 mt-4">
                <button
                  type="button"
                  disabled={parsing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {parsing ? t('penilaian.import.parsing') : t('penilaian.import.browseBtn')}
                </button>
                <button
                  type="button"
                  disabled={downloadingTemplate}
                  onClick={async () => {
                    setDownloadingTemplate(true);
                    try {
                      await onDownloadTemplate();
                    } finally {
                      setDownloadingTemplate(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)] hover:border-[var(--border-strong)] disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                  {t('penilaian.import.downloadTemplateBtn')}
                </button>
              </div>
            </div>

            {parseError && (
              <div
                role="alert"
                className="rounded-xl border border-[var(--semantic-danger)]/40 bg-[var(--semantic-danger-tint)] px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-[var(--semantic-danger)]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{parseError}</span>
              </div>
            )}

            {workbook && activeSheet && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />
                    <span className="font-semibold text-[var(--text-ink)]">
                      {workbook.fileName}
                    </span>
                    <span className="text-[var(--text-ink-3)] font-mono tabular-nums">
                      · {t('penilaian.import.detectedStats', {
                        rows: activeSheet.rows.length,
                        cols: activeSheet.headers.length,
                      })}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkbook(null);
                      setParseError(null);
                    }}
                    className="text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                  >
                    {t('penilaian.import.changeFileBtn')}
                  </button>
                </div>

                {workbook.sheets.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <label
                      htmlFor="gb-import-sheet-select"
                      className="font-medium text-[var(--text-ink-2)]"
                    >
                      {t('penilaian.import.sheetLabel')}
                    </label>
                    <Select
                      id="gb-import-sheet-select"
                      value={selectedSheetIndex}
                      onChange={(e) => handleSheetIndexChange(Number(e.target.value))}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)]"
                    >
                      {workbook.sheets.map((s, idx) => (
                        <option key={`${s.name}-${idx}`} value={idx}>
                          {s.name} ({s.rows.length})
                        </option>
                      ))}
                    </Select>
                  </div>
                )}

                {(activeSheet.truncatedRows || activeSheet.truncatedCols) && (
                  <div className="flex items-start gap-2 text-xs text-[var(--semantic-warning)]">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{t('penilaian.import.truncatedWarning')}</span>
                  </div>
                )}
              </div>
            )}

            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-3 flex items-start gap-2.5 text-xs text-[var(--text-ink-2)]">
              <Info className="w-4 h-4 text-[var(--brand-text)] shrink-0 mt-0.5" />
              <p className="leading-relaxed">{t('penilaian.import.uploadHint')}</p>
            </div>
          </div>
        )}

        {/* ================= STEP 2: MAP COLUMNS ================= */}
        {step === 'map' && activeSheet && (
          <div className="space-y-4">
            {/* Identifier Selection */}
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 p-3.5 space-y-2.5">
              <div>
                <h4 className="text-xs font-semibold text-[var(--text-ink)]">
                  {t('penilaian.import.identifierHeading')}
                </h4>
                <p className="text-[11px] text-[var(--text-ink-3)]">
                  {t('penilaian.import.identifierDesc')}
                </p>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="gb-map-nim"
                    className="block text-[11px] font-medium text-[var(--text-ink-2)] mb-1"
                  >
                    {t('penilaian.import.nimColLabel')}
                  </label>
                  <Select
                    id="gb-map-nim"
                    value={identifiers.nimColIndex ?? ''}
                    onChange={(e) => handleIdentifierChange('nimColIndex', e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                  >
                    <option value="">{t('penilaian.import.noneOption')}</option>
                    {activeSheet.headers.map((h, idx) => (
                      <option key={idx} value={idx}>
                        {h}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label
                    htmlFor="gb-map-email"
                    className="block text-[11px] font-medium text-[var(--text-ink-2)] mb-1"
                  >
                    {t('penilaian.import.emailColLabel')}
                  </label>
                  <Select
                    id="gb-map-email"
                    value={identifiers.emailColIndex ?? ''}
                    onChange={(e) => handleIdentifierChange('emailColIndex', e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                  >
                    <option value="">{t('penilaian.import.noneOption')}</option>
                    {activeSheet.headers.map((h, idx) => (
                      <option key={idx} value={idx}>
                        {h}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label
                    htmlFor="gb-map-name"
                    className="block text-[11px] font-medium text-[var(--text-ink-2)] mb-1"
                  >
                    {t('penilaian.import.nameColLabel')}
                  </label>
                  <Select
                    id="gb-map-name"
                    value={identifiers.nameColIndex ?? ''}
                    onChange={(e) => handleIdentifierChange('nameColIndex', e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                  >
                    <option value="">{t('penilaian.import.noneOption')}</option>
                    {activeSheet.headers.map((h, idx) => (
                      <option key={idx} value={idx}>
                        {h}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              {!hasValidIdentifier && (
                <p className="text-[11px] text-[var(--semantic-danger)] flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  {t('penilaian.import.identifierRequired')}
                </p>
              )}
            </div>

            {/* Score Column Mapping List */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[var(--text-ink)]">
                  {t('penilaian.import.scoreColumnsHeading')}
                </h4>
                <span className="text-[11px] text-[var(--text-ink-3)]">
                  {t('penilaian.import.readOnlyHint')}
                </span>
              </div>

              {columnMappings.length === 0 ? (
                <div className="rounded-xl border border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-ink-3)]">
                  {t('penilaian.import.noScoreColumns')}
                </div>
              ) : (
                <div className="space-y-2">
                  {columnMappings.map((m) => (
                    <div
                      key={m.colIndex}
                      className={`rounded-xl border p-3 space-y-2.5 transition-colors ${
                        m.action === 'skip'
                          ? 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/30'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--text-ink)]">
                            {m.header}
                          </div>
                          <div className="text-[11px] text-[var(--text-ink-3)] mt-0.5 font-mono truncate max-w-md">
                            {m.sampleValues.length > 0
                              ? `${t('penilaian.import.samplesLabel')}: ${m.sampleValues.join(', ')}`
                              : t('penilaian.import.samplesEmpty')}
                          </div>
                          {m.readOnlyMatchTitle && (
                            <p className="text-[11px] text-[var(--semantic-warning)] mt-1 flex items-center gap-1">
                              <Lock className="w-3 h-3 shrink-0" />
                              {t('penilaian.import.readOnlyMatchedNote', {
                                title: m.readOnlyMatchTitle,
                              })}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Select
                            aria-label={`${m.header} action`}
                            value={m.action}
                            onChange={(e) =>
                              handleMappingActionChange(
                                m.colIndex,
                                e.target.value as ColumnMappingAction
                              )
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)]"
                          >
                            <option value="map" disabled={manualColumns.length === 0}>
                              {t('penilaian.import.actionMapExisting')}
                            </option>
                            <option value="create">
                              {t('penilaian.import.actionCreateNew')}
                            </option>
                            <option value="skip">{t('penilaian.import.actionSkip')}</option>
                          </Select>

                          {m.action === 'map' && (
                            <Select
                              aria-label={`${m.header} target`}
                              value={m.targetColumnId ?? ''}
                              onChange={(e) =>
                                updateMapping(m.colIndex, {
                                  targetColumnId: e.target.value || null,
                                })
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] max-w-xs"
                            >
                              {manualColumns.map((col) => (
                                <option key={col.id} value={col.id}>
                                  {col.title} (Maks {col.maxPoints})
                                </option>
                              ))}
                              {readOnlyColumns.length > 0 && (
                                <optgroup label={t('penilaian.import.readOnlyGroupLabel')}>
                                  {readOnlyColumns.map((col) => (
                                    <option key={col.id} value={col.id} disabled>
                                      {col.title} ({t('penilaian.import.readOnlyTag')})
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </Select>
                          )}
                        </div>
                      </div>

                      {m.action === 'create' && (
                        <div className="grid sm:grid-cols-3 gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
                          <div>
                            <label className="block text-[11px] font-medium text-[var(--text-ink-2)] mb-1">
                              {t('penilaian.import.newTitleLabel')}
                            </label>
                            <input
                              type="text"
                              maxLength={120}
                              value={m.newTitle}
                              onChange={(e) =>
                                updateMapping(m.colIndex, { newTitle: e.target.value })
                              }
                              className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[var(--text-ink-2)] mb-1">
                              {t('penilaian.import.newMaxLabel')}
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={10000}
                              step="0.5"
                              value={m.newMaxPoints}
                              onChange={(e) => {
                                const parsed = Number(e.target.value);
                                updateMapping(m.colIndex, {
                                  newMaxPoints: Number.isFinite(parsed) && parsed > 0 ? parsed : 100,
                                });
                              }}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-mono tabular-nums text-[var(--text-ink)]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-[var(--text-ink-2)] mb-1">
                              {t('penilaian.import.newWeightLabel')}
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step="0.5"
                              placeholder="-"
                              value={m.newWeight ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                if (raw === '') {
                                  updateMapping(m.colIndex, { newWeight: null });
                                  return;
                                }
                                const parsed = Number(raw);
                                if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
                                  updateMapping(m.colIndex, { newWeight: parsed });
                                }
                              }}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-mono tabular-nums text-[var(--text-ink)]"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================= STEP 3: PREVIEW DIFF & UNMATCHED REVIEW ================= */}
        {step === 'preview' && plan && (
          <div className="space-y-4">
            {/* Conflict Mode Choice */}
            <div className="grid sm:grid-cols-2 gap-2.5">
              {(['fill_empty', 'overwrite'] as GradebookImportMode[]).map((mode) => {
                const active = importMode === mode;
                return (
                  <label
                    key={mode}
                    className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer text-xs transition-colors ${
                      active
                        ? 'border-[var(--brand-action)] bg-[var(--brand-tint)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="gb-import-mode"
                      checked={active}
                      onChange={() => setImportMode(mode)}
                      className="mt-0.5 accent-[var(--brand-action)]"
                    />
                    <span>
                      <strong className="font-semibold text-[var(--text-ink)] block">
                        {t(`penilaian.import.mode.${mode}`)}
                      </strong>
                      <span className="text-[11px] text-[var(--text-ink-3)] block mt-0.5">
                        {t(`penilaian.import.modeDesc.${mode}`)}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>

            {/* Zero-pill summary metadata strip */}
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[var(--text-ink-2)] px-1"
            >
              <span className="font-mono tabular-nums font-semibold text-[var(--text-ink)]">
                {t('penilaian.import.sumMatched', {
                  matched: plan.summary.matchedStudents,
                  total: plan.summary.totalRows,
                })}
              </span>
              <span className="text-[var(--border-strong)]">·</span>
              <span className="font-mono tabular-nums text-[var(--semantic-success)] font-medium">
                {t('penilaian.import.sumNew', { count: plan.summary.cellsToCreate })}
              </span>
              <span className="text-[var(--border-strong)]">·</span>
              <span className="font-mono tabular-nums text-[var(--semantic-warning)] font-medium">
                {t('penilaian.import.sumOverwrite', { count: plan.summary.cellsToOverwrite })}
              </span>
              <span className="text-[var(--border-strong)]">·</span>
              <span className="font-mono tabular-nums text-[var(--text-ink-3)]">
                {t('penilaian.import.sumKept', {
                  count: plan.summary.cellsKeptExisting + plan.summary.cellsUnchanged,
                })}
              </span>
              {plan.summary.invalidCells > 0 && (
                <>
                  <span className="text-[var(--border-strong)]">·</span>
                  <span className="font-mono tabular-nums text-[var(--semantic-danger)] font-medium">
                    {t('penilaian.import.sumInvalid', { count: plan.summary.invalidCells })}
                  </span>
                </>
              )}
              {plan.summary.unmatchedRows > 0 && (
                <>
                  <span className="text-[var(--border-strong)]">·</span>
                  <button
                    type="button"
                    onClick={() => setReviewTab('unmatched')}
                    className="font-mono tabular-nums text-[var(--semantic-danger)] font-semibold underline underline-offset-2"
                  >
                    {t('penilaian.import.sumUnmatched', { count: plan.summary.unmatchedRows })}
                  </button>
                </>
              )}
            </div>

            {/* Contextual Warnings */}
            {plan.summary.duplicateRows > 0 && (
              <div className="rounded-xl border border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning-tint)] px-3.5 py-2.5 flex items-start gap-2 text-xs text-[var(--semantic-warning)]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {t('penilaian.import.duplicateWarning', { count: plan.summary.duplicateRows })}
                </span>
              </div>
            )}

            {plan.summary.crossClassRows > 0 && (
              <div className="rounded-xl border border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning-tint)] px-3.5 py-2.5 flex items-start gap-2 text-xs text-[var(--semantic-warning)]">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {t('penilaian.import.crossClassWarning', {
                    count: plan.summary.crossClassRows,
                    className: activeSectionName,
                  })}
                </span>
              </div>
            )}

            {isGradesLocked && (
              <label className="rounded-xl border border-[var(--semantic-warning)]/45 bg-[var(--semantic-warning-tint)] px-3.5 py-3 flex items-start gap-2.5 text-xs text-[var(--text-ink)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={unlockConfirmed}
                  onChange={(e) => setUnlockConfirmed(e.target.checked)}
                  className="mt-0.5 accent-[var(--semantic-warning)]"
                />
                <span>
                  <strong className="font-semibold text-[var(--semantic-warning)] block">
                    {t('penilaian.import.lockedTitle')}
                  </strong>
                  <span className="text-[var(--text-ink-2)]">
                    {t('penilaian.import.lockedBody')}
                  </span>
                </span>
              </label>
            )}

            {/* Filter Tabs */}
            <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border-subtle)]">
              {(
                [
                  { id: 'all' as const, label: t('penilaian.import.tabAll'), count: plan.rows.length },
                  {
                    id: 'overwrites' as const,
                    label: t('penilaian.import.tabOverwrites'),
                    count: plan.rows.filter(
                      (r) =>
                        r.matchedRow &&
                        !r.isDuplicate &&
                        r.cells.some((c) => c.operation === 'overwrite')
                    ).length,
                  },
                  {
                    id: 'issues' as const,
                    label: t('penilaian.import.tabIssues'),
                    count: plan.rows.filter(
                      (r) =>
                        r.isDuplicate ||
                        r.outsideActiveSection ||
                        r.matchMethod === 'unmatched' ||
                        r.cells.some((c) => c.operation === 'invalid')
                    ).length,
                  },
                  {
                    id: 'unmatched' as const,
                    label: t('penilaian.import.tabUnmatched'),
                    count: plan.summary.unmatchedRows + plan.summary.skippedUnmatchedRows,
                  },
                ] as const
              ).map((tab) => {
                const active = reviewTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setReviewTab(tab.id)}
                    className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors ${
                      active
                        ? 'border-[var(--brand-action)] text-[var(--brand-text)]'
                        : 'border-transparent text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {tab.label}{' '}
                    <span className="font-mono tabular-nums opacity-75">({tab.count})</span>
                  </button>
                );
              })}
            </div>

            {/* Unmatched Rows Resolution Panel OR Diff Table */}
            {reviewTab === 'unmatched' ? (
              <div className="space-y-2">
                {filteredPreviewRows.length === 0 ? (
                  <div className="rounded-xl border border-[var(--border-subtle)] p-6 text-center text-xs text-[var(--text-ink-3)]">
                    <CheckCircle2 className="w-5 h-5 text-[var(--semantic-success)] mx-auto mb-1.5" />
                    {t('penilaian.import.noUnmatchedRows')}
                  </div>
                ) : (
                  filteredPreviewRows.map((row) => {
                    const currentChoice = manualRowLinks[row.rowNumber] ?? '';
                    const isSkipped = row.matchMethod === 'skipped_unmatched';
                    return (
                      <div
                        key={row.rowNumber}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-[var(--text-ink-3)]">
                              #{row.rowNumber}
                            </span>
                            <span className="font-semibold text-[var(--text-ink)]">
                              {row.rawName || t('penilaian.import.unknownName')}
                            </span>
                            {isSkipped ? (
                              <span className="text-[11px] text-[var(--text-ink-3)]">
                                ({t('penilaian.import.rowSkippedTag')})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--semantic-danger)] font-medium">
                                <UserX className="w-3 h-3" />
                                {t('penilaian.import.unmatchedTag')}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--text-ink-3)] font-mono">
                            NIM: {row.rawNim || '-'} · Email: {row.rawEmail || '-'}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex items-center gap-1.5">
                            <Link2 className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />
                            <Select
                              aria-label={t('penilaian.import.linkStudentLabel')}
                              value={currentChoice === 'skip' ? '' : currentChoice}
                              onChange={(e) => {
                                const val = e.target.value;
                                setManualRowLinks((prev) => {
                                  const next = { ...prev };
                                  if (!val) delete next[row.rowNumber];
                                  else next[row.rowNumber] = val;
                                  return next;
                                });
                              }}
                              className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] max-w-xs"
                            >
                              <option value="">{t('penilaian.import.linkStudentPlaceholder')}</option>
                              {sortedEnrolledStudents.map((st) => {
                                const alreadyMatched = matchedStudentIds.has(st.student.id);
                                return (
                                  <option key={st.student.id} value={st.student.id}>
                                    {st.student.name} ({st.student.nim || st.student.email})
                                    {alreadyMatched ? ` [${t('penilaian.import.alreadyMatchedTag')}]` : ''}
                                  </option>
                                );
                              })}
                            </Select>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setManualRowLinks((prev) => {
                                const next = { ...prev };
                                if (next[row.rowNumber] === 'skip') delete next[row.rowNumber];
                                else next[row.rowNumber] = 'skip';
                                return next;
                              })
                            }
                            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium ${
                              isSkipped
                                ? 'border-[var(--brand-action)] bg-[var(--brand-tint)] text-[var(--brand-text)]'
                                : 'border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]'
                            }`}
                          >
                            {isSkipped
                              ? t('penilaian.import.undoSkipRowBtn')
                              : t('penilaian.import.skipRowBtn')}
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--border-subtle)] overflow-x-auto max-h-[340px]">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)]">
                    <tr>
                      <th className="px-2.5 py-2 text-left text-[11px] font-semibold text-[var(--text-ink-2)] whitespace-nowrap">
                        #
                      </th>
                      <th className="px-2.5 py-2 text-left text-[11px] font-semibold text-[var(--text-ink-2)] whitespace-nowrap">
                        {t('penilaian.import.colStudent')}
                      </th>
                      {plan.activeMappings.map((m) => (
                        <th
                          key={m.colIndex}
                          className="px-2.5 py-2 text-left text-[11px] font-semibold text-[var(--text-ink-2)] whitespace-nowrap"
                        >
                          {m.action === 'create'
                            ? `${m.newTitle} (${t('penilaian.import.newBadge')})`
                            : ledger.columns.find((c) => c.id === m.targetColumnId)?.title ?? m.header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredPreviewRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={2 + plan.activeMappings.length}
                          className="px-3 py-8 text-center text-[var(--text-ink-3)]"
                        >
                          {t('penilaian.import.noRowsInTab')}
                        </td>
                      </tr>
                    ) : (
                      filteredPreviewRows.slice(0, 200).map((row) => (
                        <tr
                          key={row.rowNumber}
                          className={
                            row.matchMethod === 'unmatched' || row.isDuplicate
                              ? 'bg-[var(--semantic-danger-tint)]/35'
                              : row.matchMethod === 'skipped_unmatched'
                                ? 'opacity-50'
                                : 'hover:bg-[var(--bg-surface-2)]/40'
                          }
                        >
                          <td className="px-2.5 py-2 font-mono tabular-nums text-[11px] text-[var(--text-ink-3)] align-top">
                            {row.rowNumber}
                          </td>
                          <td className="px-2.5 py-2 align-top min-w-[200px]">
                            {row.matchedRow ? (
                              <div>
                                <div className="font-medium text-[var(--text-ink)] flex flex-wrap items-center gap-1.5">
                                  <span>{row.matchedRow.student.name}</span>
                                  {row.matchedRow.student.sectionName && (
                                    <span className="text-[10px] text-[var(--text-ink-3)]">
                                      · {row.matchedRow.student.sectionName}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-[var(--text-ink-3)] font-mono flex flex-wrap items-center gap-1.5">
                                  <span>{row.matchedRow.student.nim || row.matchedRow.student.email}</span>
                                  <span className="font-sans text-[10px] text-[var(--brand-text)]">
                                    · {t(`penilaian.import.matchBy.${row.matchMethod}`)}
                                  </span>
                                  {row.isDuplicate && (
                                    <span className="font-sans text-[10px] text-[var(--semantic-danger)] font-semibold">
                                      · {t('penilaian.import.dupTag', { row: row.duplicateOfRowNumber ?? '' })}
                                    </span>
                                  )}
                                  {row.outsideActiveSection && !row.isDuplicate && (
                                    <span className="font-sans text-[10px] text-[var(--semantic-warning)] font-medium">
                                      · {t('penilaian.import.otherClassTag')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div>
                                <div className="font-medium text-[var(--semantic-danger)] flex items-center gap-1">
                                  <UserX className="w-3.5 h-3.5 shrink-0" />
                                  <span>{row.rawName || row.rawNim || row.rawEmail || '-'}</span>
                                </div>
                                <div className="text-[11px] text-[var(--text-ink-3)] font-mono">
                                  {row.rawNim || '-'} · {row.rawEmail || '-'}
                                </div>
                              </div>
                            )}
                          </td>
                          {row.cells.map((cell) => (
                            <td
                              key={cell.colIndex}
                              className="px-2.5 py-2 whitespace-nowrap align-top"
                            >
                              {row.matchedRow && !row.isDuplicate ? (
                                renderCellDiff(cell)
                              ) : (
                                <span className="font-mono text-[var(--text-ink-3)]">
                                  {cell.rawValue || '-'}
                                </span>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* ================= STEP 4: APPLY & SUMMARY ================= */}
        {step === 'apply' && (
          <div className="py-6 max-w-lg mx-auto space-y-5">
            {applying ? (
              <div className="space-y-3 text-center">
                <div className="text-sm font-semibold text-[var(--text-ink)]">
                  {progress.phase === 'columns'
                    ? t('penilaian.import.applyingColumns')
                    : t('penilaian.import.applyingEntries')}
                </div>
                <div className="w-full h-2.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--brand-action)] transition-all duration-150"
                    style={{
                      width: `${
                        progress.total > 0
                          ? Math.min(100, Math.round((progress.completed / progress.total) * 100))
                          : 100
                      }%`,
                    }}
                  />
                </div>
                <p className="text-xs font-mono tabular-nums text-[var(--text-ink-3)]">
                  {progress.completed} / {progress.total}
                </p>
              </div>
            ) : applyResult ? (
              <div className="space-y-4">
                <div className="text-center space-y-1.5">
                  {applyResult.failedEntries > 0 ? (
                    <ShieldAlert className="w-9 h-9 text-[var(--semantic-warning)] mx-auto" />
                  ) : (
                    <CheckCircle2 className="w-9 h-9 text-[var(--semantic-success)] mx-auto" />
                  )}
                  <h4 className="text-base font-bold text-[var(--text-ink)]">
                    {applyResult.failedEntries > 0
                      ? t('penilaian.import.donePartialTitle')
                      : t('penilaian.import.doneTitle')}
                  </h4>
                  <p className="text-xs text-[var(--text-ink-2)]">
                    {t('penilaian.import.doneSubtitle')}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 p-3 text-center">
                    <div className="text-[11px] text-[var(--text-ink-3)]">
                      {t('penilaian.import.resCreatedCols')}
                    </div>
                    <div className="text-lg font-bold font-mono tabular-nums text-[var(--text-ink)] mt-0.5">
                      {applyResult.createdColumns}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 p-3 text-center">
                    <div className="text-[11px] text-[var(--text-ink-3)]">
                      {t('penilaian.import.resSavedEntries')}
                    </div>
                    <div className="text-lg font-bold font-mono tabular-nums text-[var(--semantic-success)] mt-0.5">
                      {applyResult.savedEntries}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50 p-3 text-center">
                    <div className="text-[11px] text-[var(--text-ink-3)]">
                      {t('penilaian.import.resFailedEntries')}
                    </div>
                    <div
                      className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                        applyResult.failedEntries > 0
                          ? 'text-[var(--semantic-danger)]'
                          : 'text-[var(--text-ink-3)]'
                      }`}
                    >
                      {applyResult.failedEntries}
                    </div>
                  </div>
                </div>

                {hasSkippedOrInvalidInSnapshot && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                    <span className="text-[var(--text-ink-2)]">
                      {t('penilaian.import.skippedReportDesc')}
                    </span>
                    <button
                      type="button"
                      onClick={handleDownloadSkippedReport}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink)] hover:border-[var(--border-strong)]"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {t('penilaian.import.downloadSkippedBtn')}
                    </button>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>

      {/* Modal Footer Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)] shrink-0">
        <div>
          {step === 'map' && (
            <button
              type="button"
              onClick={() => setStep('upload')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t('penilaian.import.backBtn')}
            </button>
          )}
          {step === 'preview' && (
            <button
              type="button"
              onClick={() => setStep('map')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {t('penilaian.import.backBtn')}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {step !== 'apply' && (
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
            >
              {t('common.cancel')}
            </button>
          )}

          {step === 'upload' && (
            <button
              type="button"
              disabled={!activeSheet}
              onClick={() => setStep('map')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
            >
              {t('penilaian.import.nextToMapBtn')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {step === 'map' && (
            <button
              type="button"
              disabled={!hasValidIdentifier || activeMappingCount === 0}
              onClick={() => {
                setReviewTab('all');
                setStep('preview');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
            >
              {t('penilaian.import.nextToPreviewBtn')}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}

          {step === 'preview' && (
            <button
              type="button"
              disabled={!canApply}
              onClick={() => void handleStartApply()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {t('penilaian.import.applyBtn', { count: plan?.summary.totalWrites ?? 0 })}
            </button>
          )}

          {step === 'apply' && !applying && (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
            >
              {t('penilaian.import.doneBtn')}
            </button>
          )}
        </div>
      </div>
    </AnimatedModal>
  );
};
