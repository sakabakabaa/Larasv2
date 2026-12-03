import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  MinusCircle,
  Printer,
  RotateCcw,
  Scale,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { Course } from '../../types/lms';
import type { ClassSection } from '../../data/api/types';
import type {
  ResolvedGradebookColumn,
  ResolvedStudentRow,
} from '../../shared/gradebook';
import {
  isLiveAttemptCellLinkable,
  isSubmissionCellLinkable,
  type ColumnKindGroupKey,
  type FinalGradeOverrideRecord,
  type StudentGradeStatus,
} from '../../shared/penilaianWorkspace';
import {
  buildStudentReportCardModel,
  type ReportCardAttentionFlag,
  type ReportCardItem,
} from '../../shared/studentReportCard';
import { routeToPath } from '../../shared/navigationHistory';
import { formatDate, formatDateTime, useI18n, useT } from '../../i18n';
import { AnimatedDrawer } from '../motion';
import { StudentReportCardPrintSheet } from './StudentReportCardPrintSheet';

export interface StudentDetailDrawerProps {
  open: boolean;
  course: Course;
  row: ResolvedStudentRow | null;
  columns: readonly ResolvedGradebookColumn[];
  sections: readonly ClassSection[];
  override: FinalGradeOverrideRecord | null;
  savingOverride: boolean;
  onClose: () => void;
  onOpenAssignment: (assignmentId: string) => void;
  onOpenSubmission: (assignmentId: string, submissionId: string) => void;
  getSubmissionHref?: (assignmentId: string, submissionId: string) => string;
  onOpenLiveAttempt: (sessionId: string, studentId: string) => void;
  getLiveAttemptHref: (sessionId: string, studentId: string) => string | undefined;
  onSaveOverride: (studentId: string, score: number, note: string) => Promise<void>;
  onClearOverride: (studentId: string) => Promise<void>;
}

const STATUS_BADGE_CLASS: Record<StudentGradeStatus, string> = {
  published:
    'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border-[var(--semantic-success)]/30',
  complete:
    'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] border-[var(--semantic-info)]/30',
  incomplete:
    'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30',
  ungraded:
    'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border-[var(--border-subtle)]',
};

const GROUP_COLLAPSE_LIMIT = 3;

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'textarea:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export const StudentDetailDrawer: React.FC<StudentDetailDrawerProps> = ({
  open,
  course,
  row,
  columns,
  sections,
  override,
  savingOverride,
  onClose,
  onOpenAssignment,
  onOpenSubmission,
  getSubmissionHref,
  onOpenLiveAttempt,
  getLiveAttemptHref,
  onSaveOverride,
  onClearOverride,
}) => {
  const t = useT();
  const { locale } = useI18n();

  const [scoreDraft, setScoreDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const [outcomesOpen, setOutcomesOpen] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [highlightedTargetId, setHighlightedTargetId] = useState<string | null>(null);
  const [generatedAt, setGeneratedAt] = useState<Date>(() => new Date());

  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const breakdownSectionRef = useRef<HTMLElement | null>(null);
  const rowElementMapRef = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const highlightTimerRef = useRef<number | null>(null);

  const isVisible = open && Boolean(row);

  // Reset local state when opening or switching students
  useEffect(() => {
    if (!isVisible || !row) return;
    setGeneratedAt(new Date());
    setFormError(null);
    setConfirmClearOpen(false);
    setOutcomesOpen(false);
    setOverrideOpen(false);
    setExpandedGroups(new Set());
    setHighlightedTargetId(null);

    if (override) {
      setScoreDraft(String(override.score));
      setNoteDraft(override.note ?? '');
    } else if (row.finalPercentage !== null) {
      setScoreDraft(String(row.finalPercentage));
      setNoteDraft('');
    } else {
      setScoreDraft('');
      setNoteDraft('');
    }
  }, [isVisible, row?.student.id, override?.score, override?.note, override?.updatedAt]);

  // Mark document body so @media print (including Ctrl+P) prints only the A4 report card sheet
  useEffect(() => {
    if (!isVisible) return;
    document.body.setAttribute('data-report-card-open', 'true');
    return () => {
      document.body.removeAttribute('data-report-card-open');
    };
  }, [isVisible]);

  // Focus trap + Escape key handling + focus restoration
  useEffect(() => {
    if (!isVisible) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;

    const rafId = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }

      if (event.key === 'Tab' && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null);

        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (event.shiftKey) {
          if (!active || active === first || !panelRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !panelRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', handleKeyDown, true);
      if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
        previouslyFocused.focus();
      }
    };
  }, [isVisible, onClose]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const model = useMemo(() => {
    if (!row) return null;
    return buildStudentReportCardModel({
      course,
      row,
      columns,
      sections,
      override,
    });
  }, [course, row, columns, sections, override]);

  const formattedGeneratedDate = useMemo(
    () =>
      formatDate(generatedAt, locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    [generatedAt, locale]
  );

  const formattedOverrideDate = useMemo(() => {
    if (!override?.updatedAt) return null;
    return formatDateTime(override.updatedAt, locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }, [override?.updatedAt, locale]);

  const toggleGroupExpanded = (sectionKey: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(sectionKey)) next.delete(sectionKey);
      else next.add(sectionKey);
      return next;
    });
  };

  const triggerHighlight = (targetId: string) => {
    setHighlightedTargetId(targetId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedTargetId(null);
      highlightTimerRef.current = null;
    }, 1800);
  };

  const handleAttentionClick = (flag: ReportCardAttentionFlag) => {
    if (flag.targetColumnId === '__breakdown__') {
      breakdownSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      triggerHighlight('__breakdown__');
      return;
    }

    // Open the component section that holds the target item, so its row can be scrolled to.
    const targetSection = model?.groups.find((group) =>
      group.items.some((item) => item.column.id === flag.targetColumnId)
    );
    if (targetSection) {
      setExpandedGroups((prev) => {
        if (prev.has(targetSection.sectionKey)) return prev;
        const next = new Set(prev);
        next.add(targetSection.sectionKey);
        return next;
      });
    }

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const targetEl = rowElementMapRef.current.get(flag.targetColumnId);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
          triggerHighlight(flag.targetColumnId);
        } else {
          breakdownSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!row) return;
    const normalized = scoreDraft.trim().replace(',', '.');
    const parsed = Number(normalized);
    if (!normalized || !Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      setFormError(t('penilaian.drawer.overrideInvalid'));
      setOverrideOpen(true);
      return;
    }
    setFormError(null);
    await onSaveOverride(row.student.id, Math.round(parsed * 10) / 10, noteDraft.trim());
    setConfirmClearOpen(false);
  };

  const handleConfirmedClear = async () => {
    if (!row) return;
    setFormError(null);
    await onClearOverride(row.student.id);
    setConfirmClearOpen(false);
  };

  const handlePrint = () => {
    window.print();
  };

  const renderItemStatus = (item: ReportCardItem) => {
    if (item.status === 'excused') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--semantic-info)] whitespace-nowrap">
          <MinusCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('penilaian.reportCard.itemStatusExcused')}</span>
        </span>
      );
    }
    if (item.status === 'missing') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--semantic-danger)] whitespace-nowrap">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('penilaian.reportCard.itemStatusMissing')}</span>
        </span>
      );
    }
    if (item.status === 'needs_grading') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--semantic-warning)] whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('penilaian.reportCard.itemStatusNeedsGrading')}</span>
        </span>
      );
    }
    if (item.status === 'not_graded') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-ink-3)] whitespace-nowrap">
          <CircleDashed className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('penilaian.reportCard.itemStatusNotGraded')}</span>
        </span>
      );
    }
    // Graded: publication is shown once as a banner. Only a row that differs from the
    // rest of the card (minority publication state) gets a small icon marker.
    const isMarked =
      model !== null &&
      model.minorityPublication !== null &&
      (item.isUnpublished
        ? model.minorityPublication === 'unpublished'
        : model.minorityPublication === 'published');
    const markerLabel = item.isUnpublished
      ? t('penilaian.reportCard.itemStatusUnpublished')
      : t('penilaian.reportCard.itemPublishedMarker');
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--semantic-success)] whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t('penilaian.reportCard.itemStatusGraded')}</span>
        </span>
        {isMarked && (
          <span
            role="img"
            title={markerLabel}
            aria-label={markerLabel}
            className="inline-flex items-center text-[var(--text-ink-3)]"
          >
            {item.isUnpublished ? (
              <EyeOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
          </span>
        )}
      </span>
    );
  };

  const renderRowLink = (item: ReportCardItem) => {
    if (!row) return null;
    const { column: col, cell } = item;

    const isLinkableSubmission = isSubmissionCellLinkable(col, cell);
    const submissionHref =
      isLinkableSubmission && col.sourceId && cell?.submissionId
        ? getSubmissionHref
          ? getSubmissionHref(col.sourceId, cell.submissionId)
          : routeToPath({
              view: 'tugas',
              tab: 'perlu_dinilai',
              courseId: course.id,
              assignmentId: col.sourceId,
              submissionId: cell.submissionId,
            })
        : undefined;

    const liveHref =
      col.sourceId && isLiveAttemptCellLinkable(col, cell)
        ? getLiveAttemptHref(col.sourceId, row.student.id)
        : undefined;

    const directHref = liveHref ?? submissionHref;
    if (directHref) {
      const tooltip = liveHref
        ? t('penilaian.grid.tooltipOpenLiveAttempt', { student: row.student.name })
        : t('penilaian.grid.tooltipOpenSubmission', { student: row.student.name });
      return (
        <a
          href={directHref}
          title={tooltip}
          aria-label={tooltip}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
              return;
            }
            e.preventDefault();
            if (col.sourceId && liveHref) {
              onOpenLiveAttempt(col.sourceId, row.student.id);
            } else if (col.sourceId && cell?.submissionId) {
              onOpenSubmission(col.sourceId, cell.submissionId);
            }
          }}
          className="inline-flex items-center justify-center w-6 h-6 rounded-md text-[var(--text-ink-3)] hover:text-[var(--brand-text)] hover:bg-[var(--brand-tint)]/70 transition-colors shrink-0"
        >
          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      );
    }

    if (col.sourceType === 'assignment' && col.sourceId) {
      const label = t('penilaian.drawer.openEvaluation');
      return (
        <button
          type="button"
          title={label}
          aria-label={label}
          onClick={() => onOpenAssignment(col.sourceId!)}
          className="inline-flex items-center justify-center w-6 h-6 rounded-md text-[var(--text-ink-3)] hover:text-[var(--brand-text)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0"
        >
          <ExternalLink className="w-3 h-3" aria-hidden="true" />
        </button>
      );
    }

    return null;
  };

  const renderAttentionLabel = (flag: ReportCardAttentionFlag): string => {
    if (flag.kind === 'missing_assignments') {
      return t('penilaian.reportCard.attentionMissingAssignments', { count: flag.count });
    }
    if (flag.kind === 'missing_items') {
      return t('penilaian.reportCard.attentionMissingItems', { count: flag.count });
    }
    return t('penilaian.reportCard.attentionWeightUnbalanced');
  };

  return (
    <>
      <AnimatedDrawer
        open={isVisible}
        onClose={onClose}
        side="right"
        containerClassName="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex justify-end"
        panelClassName="w-full sm:w-[600px] sm:max-w-[640px] h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col"
        ariaLabel={
          row
            ? t('penilaian.reportCard.dialogAria', { name: row.student.name })
            : t('penilaian.drawer.title')
        }
      >
        {row && model && (
          <div ref={panelRef} className="flex flex-col h-full min-h-0">
            {/* 1. STICKY HEADER (Identity Block + Print / Close) */}
            <header className="px-6 py-4 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div
                    aria-hidden="true"
                    className="w-10 h-10 rounded-full bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] flex items-center justify-center text-sm font-semibold text-[var(--text-ink-2)] shrink-0 mt-0.5 select-none"
                  >
                    {model.initials}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-[var(--text-ink)] leading-snug truncate">
                      {row.student.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5 text-xs text-[var(--text-ink-3)]">
                      <span className="font-mono tabular-nums">
                        {row.student.nim?.trim() ? row.student.nim : t('penilaian.grid.nimMissing')}
                      </span>
                      {model.sectionLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-ink-2)] whitespace-nowrap">
                            {model.sectionLabel}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('penilaian.reportCard.printSavePdf')}</span>
                  </button>
                  <button
                    ref={closeButtonRef}
                    type="button"
                    onClick={onClose}
                    aria-label={t('common.close')}
                    className="p-2 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Compact course & generation metadata */}
              <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)]/70 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-ink-3)]">
                <span className="font-mono font-medium text-[var(--text-ink-2)]">
                  {course.code}
                </span>
                <span className="text-[var(--text-ink-2)] truncate max-w-[260px]" title={course.title}>
                  {course.title}
                </span>
                {course.semester && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{course.semester}</span>
                  </>
                )}
                {course.instructor && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t('penilaian.reportCard.lecturerLabel')}: {course.instructor}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {t('penilaian.reportCard.generatedOn', { date: formattedGeneratedDate })}
                </span>
              </div>
            </header>

            {/* SCROLLABLE REPORT CARD BODY */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {/* 2. FINAL RESULT HERO BLOCK */}
              <section
                aria-label={t('penilaian.reportCard.finalResultLabel')}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/55 p-5 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--text-ink-2)]">
                    {model.effective.isOverridden
                      ? t('penilaian.reportCard.finalOverriddenLabel')
                      : t('penilaian.reportCard.finalResultLabel')}
                  </span>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold whitespace-nowrap ${STATUS_BADGE_CLASS[model.status]}`}
                    >
                      {t(`penilaian.status.${model.status}`)}
                    </span>
                    {model.provisional && model.effective.finalPercentage !== null && (
                      <span
                        title={t('penilaian.reportCard.provisionalTitle')}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[11px] font-medium text-[var(--text-ink-3)] whitespace-nowrap"
                      >
                        <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>{t('penilaian.reportCard.provisionalBadge')}</span>
                      </span>
                    )}
                    {model.passed !== null && (
                      <span
                        title={t('penilaian.reportCard.passThresholdTitle', {
                          threshold: model.passLinePct,
                        })}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${
                          model.passed
                            ? 'bg-[var(--bg-surface)] text-[var(--semantic-success)] border-[var(--border-subtle)]'
                            : 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border-[var(--semantic-danger)]/30'
                        }`}
                      >
                        {model.passed ? (
                          <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {model.passed
                            ? t('penilaian.reportCard.passBadge')
                            : t('penilaian.reportCard.failBadge')}
                        </span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Primary score display */}
                <div className="flex items-baseline gap-3">
                  <span className="text-4xl font-bold font-mono tabular-nums tracking-tight text-[var(--text-ink)] leading-none">
                    {model.effective.finalPercentage !== null
                      ? model.effective.finalPercentage.toFixed(1)
                      : '—'}
                  </span>
                  {model.effective.letterGrade && (
                    <span className="px-3 py-1 rounded-xl bg-[var(--brand-tint)] text-[var(--brand-text)] text-lg font-bold font-mono tabular-nums leading-none">
                      {model.effective.letterGrade}
                    </span>
                  )}
                  {model.effective.mutu !== null && (
                    <span className="text-xs font-mono tabular-nums text-[var(--text-ink-3)]">
                      {t('penilaian.reportCard.mutuLabel', {
                        mutu: model.effective.mutu.toFixed(1),
                      })}
                    </span>
                  )}
                </div>

                {/* Override details when lecturer override is active */}
                {model.effective.isOverridden && (
                  <div className="pt-2.5 border-t border-[var(--border-subtle)]/80 space-y-1 text-xs text-[var(--text-ink-3)]">
                    <p className="font-mono tabular-nums">
                      {t('penilaian.reportCard.systemComputed', {
                        score:
                          row.finalPercentage !== null ? row.finalPercentage.toFixed(1) : '—',
                      })}
                    </p>
                    {model.effective.overrideNote && (
                      <p className="text-[var(--text-ink-2)] leading-relaxed">
                        &ldquo;{model.effective.overrideNote}&rdquo;
                      </p>
                    )}
                    {formattedOverrideDate && (
                      <p className="text-[11px] text-[var(--text-ink-3)]">
                        {override?.updatedBy
                          ? t('penilaian.reportCard.overrideMetaByAt', {
                              by: override.updatedBy,
                              date: formattedOverrideDate,
                            })
                          : t('penilaian.reportCard.overrideMetaAt', {
                              date: formattedOverrideDate,
                            })}
                      </p>
                    )}
                  </div>
                )}

                {/* Alternate empty-cell mode comparison (single quiet line) */}
                {model.alternateEmptyMode && (
                  <p className="text-xs text-[var(--text-ink-3)] font-mono tabular-nums">
                    {model.alternateEmptyMode.mode === 'zero'
                      ? t('penilaian.reportCard.altIfZero', {
                          score: model.alternateEmptyMode.score.toFixed(1),
                        })
                      : t('penilaian.reportCard.altIfSkip', {
                          score: model.alternateEmptyMode.score.toFixed(1),
                        })}
                  </p>
                )}

                {/* Slim covered weight progress bar */}
                {model.coverage.total > 0 && (
                  <div className="pt-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-ink-3)]">
                      <span>
                        {model.coverage.mode === 'weighted'
                          ? t('penilaian.reportCard.coveredWeight', {
                              covered: model.coverage.covered,
                              total: model.coverage.total,
                            })
                          : t('penilaian.reportCard.coveredItems', {
                              covered: model.coverage.covered,
                              total: model.coverage.total,
                            })}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-[var(--text-ink-2)]">
                        {model.coverage.percent}%
                      </span>
                    </div>
                    <div
                      className="h-1.5 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden"
                      role="progressbar"
                      aria-valuenow={model.coverage.percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className="h-full rounded-full bg-[var(--text-ink-2)] transition-[width] duration-200"
                        style={{ width: `${model.coverage.percent}%` }}
                      />
                    </div>
                  </div>
                )}
              </section>

              {/* 4. ATTENTION STRIP (only rendered when there is something to flag) */}
              {model.attentionFlags.length > 0 && (
                <div
                  role="region"
                  aria-label={t('penilaian.reportCard.attentionRegion')}
                  className="flex flex-wrap items-center gap-2"
                >
                  {model.attentionFlags.map((flag) => {
                    const icon =
                      flag.kind === 'weight_unbalanced' ? (
                        <Scale className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      );

                    const title =
                      flag.kind === 'weight_unbalanced' && flag.totalWeightPct !== undefined
                        ? t('penilaian.reportCard.attentionWeightTitle', {
                            total: flag.totalWeightPct,
                          })
                        : undefined;

                    return (
                      <button
                        key={flag.kind}
                        type="button"
                        title={title}
                        onClick={() => handleAttentionClick(flag)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--semantic-warning)]/30 bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-xs font-medium hover:brightness-95 transition-all whitespace-nowrap cursor-pointer"
                      >
                        {icon}
                        <span>{renderAttentionLabel(flag)}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {model.unpublishedCount > 0 && (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 px-3 py-2 text-xs text-[var(--text-ink-2)]"
                >
                  <EyeOff className="w-3.5 h-3.5 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
                  <span>{t('penilaian.reportCard.unpublishedBanner')}</span>
                </div>
              )}

              {/* 3. SCORE BREAKDOWN TABLE */}
              <section
                ref={breakdownSectionRef}
                className={`space-y-3 rounded-xl transition-colors ${
                  highlightedTargetId === '__breakdown__'
                    ? 'ring-2 ring-[var(--semantic-warning)]/40 ring-offset-4 ring-offset-[var(--bg-surface)]'
                    : ''
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                    {t('penilaian.reportCard.breakdownHeading')}
                  </h3>
                  <span className="text-xs font-mono tabular-nums text-[var(--text-ink-3)]">
                    {t('penilaian.reportCard.breakdownProgress', {
                      done: model.scoredOrExcusedCount,
                      total: model.applicableItemCount,
                    })}
                  </span>
                </div>

                {model.groups.length === 0 ? (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 px-4 py-6 text-center text-xs text-[var(--text-ink-3)]">
                    {t('penilaian.reportCard.emptyBreakdown')}
                  </div>
                ) : (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
                    <table className="w-full border-collapse table-fixed">
                      <thead>
                        <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/45 text-left text-[11px] font-medium text-[var(--text-ink-3)]">
                          <th scope="col" className="py-2.5 pl-4 pr-2">
                            {t('penilaian.reportCard.colComponent')}
                          </th>
                          <th scope="col" className="py-2.5 px-2 text-right w-[132px]">
                            {t('penilaian.reportCard.colScore')}
                          </th>
                          <th scope="col" className="py-2.5 px-2 w-[108px]">
                            {t('penilaian.reportCard.colStatus')}
                          </th>
                          <th scope="col" className="py-2.5 pl-2 pr-4 text-right w-[96px]">
                            {t('penilaian.reportCard.colWeight')}
                          </th>
                        </tr>
                      </thead>

                      {model.groups.map((group) => {
                        const isExpanded = expandedGroups.has(group.sectionKey);
                        const hasOverflow = group.items.length > GROUP_COLLAPSE_LIMIT;
                        const visibleItems =
                          hasOverflow && !isExpanded
                            ? group.items.slice(0, GROUP_COLLAPSE_LIMIT)
                            : group.items;
                        const hiddenCount = group.items.length - GROUP_COLLAPSE_LIMIT;

                        return (
                          <tbody
                            key={group.sectionKey}
                            className="divide-y divide-[var(--border-subtle)]/70"
                          >
                            {/* Group Header Row */}
                            <tr className="bg-[var(--bg-surface-2)]/75 border-y border-[var(--border-subtle)]">
                              <th
                                scope="colgroup"
                                colSpan={4}
                                className="py-2 px-4 text-left font-normal"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="text-xs font-semibold text-[var(--text-ink)] truncate">
                                      {group.componentTitle ?? t(`penilaian.grid.group.${group.groupKey}`)}
                                    </span>
                                    {group.weightPct !== null && (
                                      <span className="text-[11px] font-mono tabular-nums text-[var(--text-ink-3)]">
                                        {t('penilaian.reportCard.groupWeightPct', {
                                          weight: group.weightPct,
                                        })}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums">
                                    {group.subtotalPct !== null && (
                                      <span className="text-[var(--text-ink-2)]">
                                        {t('penilaian.reportCard.groupSubtotalPct', {
                                          pct: group.subtotalPct.toFixed(1),
                                        })}
                                      </span>
                                    )}
                                    {group.contributionPts !== null && (
                                      <span className="font-semibold text-[var(--text-ink)]">
                                        {group.isBonus
                                          ? t('penilaian.reportCard.groupBonusPts', {
                                              pts: group.contributionPts.toFixed(1),
                                            })
                                          : t('penilaian.reportCard.groupContributionPts', {
                                              pts: group.contributionPts.toFixed(1),
                                            })}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </th>
                            </tr>

                            {group.weightSharedEqually && (
                              <tr>
                                <td
                                  colSpan={4}
                                  className="px-4 py-1.5 text-[11px] text-[var(--text-ink-3)] bg-[var(--bg-surface)]"
                                >
                                  {t('penilaian.reportCard.groupWeightShared')}
                                </td>
                              </tr>
                            )}

                            {/* Item Rows */}
                            {visibleItems.map((item) => {
                              const isHighlighted = highlightedTargetId === item.column.id;
                              const isQuietRow =
                                item.status === 'excused' ||
                                item.status === 'missing' ||
                                item.status === 'not_graded';

                              return (
                                <tr
                                  key={item.column.id}
                                  ref={(el) => {
                                    if (el) rowElementMapRef.current.set(item.column.id, el);
                                    else rowElementMapRef.current.delete(item.column.id);
                                  }}
                                  className={`transition-colors duration-300 ${
                                    isHighlighted
                                      ? 'bg-[var(--semantic-warning-tint)]/75'
                                      : 'hover:bg-[var(--bg-surface-2)]/35'
                                  }`}
                                >
                                  {/* Title + link icon */}
                                  <td className="py-2.5 pl-4 pr-2 align-middle">
                                    <div className="flex items-center gap-1 min-w-0">
                                      <div className="min-w-0">
                                        {group.compactItem ? (
                                          // Section header already shows this name; keep it for screen readers only.
                                          <span className="sr-only">{item.column.title}</span>
                                        ) : (
                                          <span
                                            title={item.column.title}
                                            className={`block text-xs truncate ${
                                              isQuietRow
                                                ? 'text-[var(--text-ink-2)]'
                                                : 'font-medium text-[var(--text-ink)]'
                                            }`}
                                          >
                                            {item.column.title}
                                          </span>
                                        )}
                                      </div>
                                      {renderRowLink(item)}
                                    </div>
                                  </td>

                                  {/* Score + mini bar */}
                                  <td className="py-2.5 px-2 text-right align-middle">
                                    {item.score !== null ? (
                                      <div className="inline-flex flex-col items-end gap-1">
                                        <span className="text-xs font-mono tabular-nums font-medium text-[var(--text-ink)] whitespace-nowrap">
                                          {t('penilaian.drawer.scoreOf', {
                                            score: item.score,
                                            max: item.maxPoints,
                                          })}
                                        </span>
                                        {item.normalizedPct !== null && (
                                          <div
                                            className="w-16 h-1 rounded-full bg-[var(--bg-surface-3)] overflow-hidden"
                                            aria-hidden="true"
                                          >
                                            <div
                                              className="h-full rounded-full bg-[var(--text-ink-2)]"
                                              style={{
                                                width: `${Math.min(100, Math.max(0, item.normalizedPct))}%`,
                                              }}
                                            />
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="text-xs font-mono tabular-nums text-[var(--text-ink-3)]">
                                        —
                                      </span>
                                    )}
                                  </td>

                                  {/* Status icon + text */}
                                  <td className="py-2.5 px-2 align-middle">
                                    {renderItemStatus(item)}
                                  </td>

                                  {/* Item weight */}
                                  <td className="py-2.5 pl-2 pr-4 text-right align-middle font-mono tabular-nums text-[11px] text-[var(--text-ink-3)] whitespace-nowrap">
                                    {item.itemWeightPct !== null
                                      ? `${item.itemWeightPct}%`
                                      : item.bonusCap !== null
                                      ? `+${item.bonusCap}`
                                      : '—'}
                                  </td>
                                </tr>
                              );
                            })}

                            {/* Collapse / Expand toggle for groups with > 3 items */}
                            {hasOverflow && (
                              <tr>
                                <td colSpan={4} className="px-4 py-1.5 bg-[var(--bg-surface)]">
                                  <button
                                    type="button"
                                    aria-expanded={isExpanded}
                                    onClick={() => toggleGroupExpanded(group.sectionKey)}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-text)] hover:underline py-0.5 cursor-pointer"
                                  >
                                    {isExpanded ? (
                                      <>
                                        <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>{t('penilaian.reportCard.showLess')}</span>
                                      </>
                                    ) : (
                                      <>
                                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>
                                          {t('penilaian.reportCard.showMore', {
                                            count: hiddenCount,
                                          })}
                                        </span>
                                      </>
                                    )}
                                  </button>
                                </td>
                              </tr>
                            )}
                          </tbody>
                        );
                      })}
                    </table>
                  </div>
                )}
              </section>

              {/* 5. OPTIONAL OUTCOMES SECTION (Collapsed by default, omitted if unmapped) */}
              {model.cpmkRows.length > 0 && (
                <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={outcomesOpen}
                    onClick={() => setOutcomesOpen((prev) => !prev)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-surface-2)]/50 transition-colors cursor-pointer"
                  >
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="text-sm font-semibold text-[var(--text-ink)]">
                        {t('penilaian.reportCard.outcomesHeading')}
                      </span>
                      <span className="text-xs text-[var(--text-ink-3)]">
                        {t('penilaian.reportCard.outcomesSummary', {
                          count: model.cpmkRows.length,
                        })}
                      </span>
                    </div>
                    {outcomesOpen ? (
                      <ChevronUp
                        className="w-4 h-4 text-[var(--text-ink-3)] shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <ChevronDown
                        className="w-4 h-4 text-[var(--text-ink-3)] shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </button>

                  {outcomesOpen && (
                    <div className="border-t border-[var(--border-subtle)]">
                      <table className="w-full border-collapse">
                        <thead>
                          <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40 text-left text-[11px] font-medium text-[var(--text-ink-3)]">
                            <th scope="col" className="py-2 pl-4 pr-2 w-24">
                              {t('penilaian.reportCard.colOutcomeCode')}
                            </th>
                            <th scope="col" className="py-2 px-2">
                              {t('penilaian.reportCard.colOutcomeDesc')}
                            </th>
                            <th scope="col" className="py-2 pl-2 pr-4 text-right w-24">
                              {t('penilaian.reportCard.colOutcomePct')}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-subtle)]/70">
                          {model.cpmkRows.map((cpmk) => (
                            <tr key={cpmk.code}>
                              <td className="py-2.5 pl-4 pr-2 align-top font-mono text-xs font-semibold text-[var(--text-ink)] whitespace-nowrap">
                                {cpmk.code}
                              </td>
                              <td className="py-2.5 px-2 align-top text-xs text-[var(--text-ink-2)] leading-relaxed">
                                {cpmk.description}
                              </td>
                              <td className="py-2.5 pl-2 pr-4 align-top text-right whitespace-nowrap">
                                {cpmk.achievementPct !== null ? (
                                  <div className="inline-flex flex-col items-end gap-1">
                                    <span className="text-xs font-mono tabular-nums font-semibold text-[var(--text-ink)]">
                                      {cpmk.achievementPct.toFixed(1)}%
                                    </span>
                                    <div
                                      className="w-12 h-1 rounded-full bg-[var(--bg-surface-3)] overflow-hidden"
                                      aria-hidden="true"
                                    >
                                      <div
                                        className="h-full rounded-full bg-[var(--text-ink-2)]"
                                        style={{
                                          width: `${Math.min(100, Math.max(0, cpmk.achievementPct))}%`,
                                        }}
                                      />
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-xs font-mono tabular-nums text-[var(--text-ink-3)]">
                                    —
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {/* 6. LECTURER ACTIONS (Bottom, collapsed under "Tetapkan nilai akhir") */}
              <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
                <button
                  type="button"
                  aria-expanded={overrideOpen}
                  onClick={() => setOverrideOpen((prev) => !prev)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-surface-2)]/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <SlidersHorizontal
                      className="w-4 h-4 text-[var(--text-ink-3)] shrink-0"
                      aria-hidden="true"
                    />
                    <span className="text-sm font-semibold text-[var(--text-ink)]">
                      {t('penilaian.reportCard.lecturerActionsHeading')}
                    </span>
                    {model.effective.isOverridden && (
                      <span className="px-2 py-0.5 rounded-md bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-[11px] font-semibold">
                        {t('penilaian.reportCard.overrideActiveBadge')}
                      </span>
                    )}
                  </div>
                  {overrideOpen ? (
                    <ChevronUp
                      className="w-4 h-4 text-[var(--text-ink-3)] shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <ChevronDown
                      className="w-4 h-4 text-[var(--text-ink-3)] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                </button>

                {overrideOpen && (
                  <div className="px-4 pb-4 pt-3 border-t border-[var(--border-subtle)] space-y-3">
                    <p className="text-xs text-[var(--text-ink-3)] leading-relaxed">
                      {t('penilaian.drawer.overrideExplanation')}
                    </p>

                    {formError && (
                      <div
                        role="alert"
                        className="flex items-start gap-2 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 px-3 py-2 text-xs text-[var(--semantic-danger)]"
                      >
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{formError}</span>
                      </div>
                    )}

                    <form onSubmit={(e) => void handleSave(e)} className="space-y-3">
                      <div>
                        <label
                          htmlFor="penilaian-override-score"
                          className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
                        >
                          {t('penilaian.drawer.overrideScoreLabel')}
                        </label>
                        <input
                          id="penilaian-override-score"
                          type="number"
                          min={0}
                          max={100}
                          step="0.1"
                          value={scoreDraft}
                          onChange={(e) => setScoreDraft(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-sm font-mono tabular-nums text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="penilaian-override-note"
                          className="block text-xs font-medium text-[var(--text-ink-2)] mb-1"
                        >
                          {t('penilaian.drawer.overrideNoteLabel')}
                        </label>
                        <textarea
                          id="penilaian-override-note"
                          rows={2}
                          value={noteDraft}
                          onChange={(e) => setNoteDraft(e.target.value)}
                          placeholder={t('penilaian.drawer.overrideNotePlaceholder')}
                          className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                        />
                      </div>

                      {override && confirmClearOpen ? (
                        <div className="rounded-lg border border-[var(--semantic-danger)]/30 bg-[var(--semantic-danger-tint)] p-3 space-y-2.5">
                          <p className="text-xs text-[var(--semantic-danger)] font-medium">
                            {t('penilaian.reportCard.clearConfirmPrompt')}
                          </p>
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={savingOverride}
                              onClick={() => setConfirmClearOpen(false)}
                              className="px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface)] transition-colors"
                            >
                              {t('penilaian.reportCard.clearConfirmCancel')}
                            </button>
                            <button
                              type="button"
                              disabled={savingOverride}
                              onClick={() => void handleConfirmedClear()}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--semantic-danger-solid)] text-white hover:bg-[var(--semantic-danger-solid-hover)] transition-colors disabled:opacity-50"
                            >
                              {t('penilaian.reportCard.clearConfirmYes')}
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          {override ? (
                            <button
                              type="button"
                              disabled={savingOverride}
                              onClick={() => setConfirmClearOpen(true)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] transition-colors disabled:opacity-50 whitespace-nowrap"
                            >
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('penilaian.drawer.clearOverride')}</span>
                            </button>
                          ) : (
                            <span />
                          )}

                          <button
                            type="submit"
                            disabled={savingOverride}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] transition-colors disabled:opacity-50 whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{t('penilaian.drawer.saveOverride')}</span>
                          </button>
                        </div>
                      )}
                    </form>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </AnimatedDrawer>

      {/* 7. A4 PRINT SHEET PORTAL (hidden on screen, active on Print / Ctrl+P) */}
      {isVisible && row && model && (
        <StudentReportCardPrintSheet
          course={course}
          row={row}
          override={override}
          model={model}
          generatedAt={generatedAt}
        />
      )}
    </>
  );
};
