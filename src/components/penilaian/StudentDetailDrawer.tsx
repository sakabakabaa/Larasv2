import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  PenLine,
  Radio,
  RotateCcw,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import type { Course } from '../../types/lms';
import type { ClassSection } from '../../data/api/types';
import type {
  ResolvedGradebookColumn,
  ResolvedStudentRow,
} from '../../shared/gradebook';
import {
  classifyStudentGradeStatus,
  computeEffectiveFinalGrade,
  isSubmissionCellLinkable,
  isLiveAttemptCellLinkable,
  type FinalGradeOverrideRecord,
  type StudentGradeStatus,
} from '../../shared/penilaianWorkspace';
import { routeToPath } from '../../shared/navigationHistory';
import { useT } from '../../i18n';
import { AnimatedDrawer } from '../motion';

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
  const [scoreDraft, setScoreDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !row) return;
    setFormError(null);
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
  }, [open, row, override]);

  const sectionLabel = row?.student.sectionId
    ? sections.find((s) => s.id === row.student.sectionId)?.name ?? row.student.sectionName ?? null
    : row?.student.sectionName ?? null;

  const effective = row ? computeEffectiveFinalGrade(row, override) : null;
  // Both versions of the final grade. The override wins, so both are equal (and the block hides) when overridden.
  const activeEmptyCellMode: 'skip' | 'zero' = course.emptyCellMode ?? 'skip';
  const skipVersionPct = row ? computeEffectiveFinalGrade(row, override, 'skip').finalPercentage : null;
  const zeroVersionPct = row ? computeEffectiveFinalGrade(row, override, 'zero').finalPercentage : null;
  const showEmptyModeComparison = skipVersionPct !== zeroVersionPct;
  const status = row ? classifyStudentGradeStatus(row, columns, override) : 'ungraded';

  const activeWeightSum = columns
    .filter((c) => c.includeInTotal && c.kind !== 'bonus' && (c.weight ?? 0) > 0)
    .reduce((sum, c) => sum + Number(c.weight ?? 0), 0);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!row) return;
    const normalized = scoreDraft.trim().replace(',', '.');
    const parsed = Number(normalized);
    if (!normalized || !Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
      setFormError(t('penilaian.drawer.overrideInvalid'));
      return;
    }
    setFormError(null);
    await onSaveOverride(row.student.id, Math.round(parsed * 10) / 10, noteDraft.trim());
  };

  const sourceIcon = (col: ResolvedGradebookColumn) => {
    if (col.sourceType === 'assignment') return <BookOpen className="w-3.5 h-3.5 text-[var(--brand-text)]" />;
    if (col.sourceType === 'live_session') return <Radio className="w-3.5 h-3.5 text-[var(--semantic-info)]" />;
    if (col.sourceType === 'attendance') return <UserCheck className="w-3.5 h-3.5 text-[var(--semantic-success)]" />;
    return <PenLine className="w-3.5 h-3.5 text-[var(--text-ink-3)]" />;
  };

  const sourceLabel = (col: ResolvedGradebookColumn) => {
    if (col.sourceType === 'assignment') return t('penilaian.grid.sourceAssignment');
    if (col.sourceType === 'live_session') return t('penilaian.grid.sourceLive');
    if (col.sourceType === 'attendance') return t('penilaian.grid.sourceAttendance');
    return t('penilaian.grid.sourceManual');
  };

  return (
    <AnimatedDrawer
      open={open && Boolean(row)}
      onClose={onClose}
      side="right"
      containerClassName="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 flex justify-end"
      panelClassName="w-full max-w-lg h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] shadow-2xl flex flex-col"
      ariaLabel={t('penilaian.drawer.title')}
    >
      {row && effective && (
        <>
          {/* Header */}
          <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                {t('penilaian.drawer.title')}
              </p>
              <h2 className="text-base font-bold text-[var(--text-ink)] truncate mt-0.5">
                {row.student.name}
              </h2>
              <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-[var(--text-ink-3)]">
                <span className="font-mono tabular-nums">
                  {row.student.nim?.trim() ? row.student.nim : t('penilaian.grid.nimMissing')}
                </span>
                {sectionLabel && (
                  <span className="px-2 py-0.5 rounded-md bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-ink-2)]">
                    {sectionLabel}
                  </span>
                )}
                <span
                  className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${STATUS_BADGE_CLASS[status]}`}
                >
                  {t(`penilaian.status.${status}`)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="p-2 rounded-xl text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            {/* Final grade summary */}
            <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/70 p-4 flex items-center justify-between gap-4">
              <div className="space-y-1">
                <span className="text-xs font-medium text-[var(--text-ink-3)] block">
                  {t('penilaian.drawer.finalScoreLabel')}
                </span>
                <div className="flex items-baseline gap-2.5">
                  <span className="text-3xl font-bold font-mono tabular-nums text-[var(--text-ink)]">
                    {effective.finalPercentage !== null ? effective.finalPercentage.toFixed(1) : '-'}
                  </span>
                  {effective.letterGrade && (
                    <span className="px-2.5 py-0.5 rounded-lg bg-[var(--brand-tint)] text-[var(--brand-text)] text-sm font-bold">
                      {effective.letterGrade}
                    </span>
                  )}
                  {effective.mutu !== null && (
                    <span className="text-xs font-mono tabular-nums text-[var(--text-ink-3)]">
                      ({effective.mutu.toFixed(1)})
                    </span>
                  )}
                </div>
                {showEmptyModeComparison && (
                  <div className="pt-1 space-y-0.5 font-mono tabular-nums text-[11px]">
                    {(
                      [
                        { mode: 'skip' as const, label: t('penilaian.emptyMode.drawerSkip'), value: skipVersionPct },
                        { mode: 'zero' as const, label: t('penilaian.emptyMode.drawerZero'), value: zeroVersionPct },
                      ]
                    ).map((line) => {
                      const isActive = line.mode === activeEmptyCellMode;
                      return (
                        <p
                          key={line.mode}
                          className={`flex items-center gap-1 ${
                            isActive ? 'font-semibold text-[var(--text-ink)]' : 'text-[var(--text-ink-3)]'
                          }`}
                        >
                          {isActive ? (
                            <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                          ) : (
                            <span className="w-3 h-3 shrink-0" aria-hidden="true" />
                          )}
                          <span className="font-sans">{line.label}</span>
                          <span>{line.value !== null ? line.value.toFixed(1) : '-'}</span>
                        </p>
                      );
                    })}
                  </div>
                )}
                {effective.isOverridden && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] text-[11px] font-semibold">
                      <ShieldAlert className="w-3 h-3" />
                      {t('penilaian.grid.overrideTag')}
                    </span>
                    <span className="text-[11px] text-[var(--text-ink-3)]">
                      {t('penilaian.drawer.computedScoreLabel', {
                        score: row.finalPercentage !== null ? row.finalPercentage.toFixed(1) : '-',
                      })}
                    </span>
                  </div>
                )}
              </div>
              <div className="text-right text-xs text-[var(--text-ink-3)] shrink-0">
                <p className="font-medium text-[var(--text-ink-2)]">{course.code}</p>
                <p className="font-mono tabular-nums mt-0.5">
                  {columns.filter((c) => {
                    const cell = row.cellsByColumnId[c.id];
                    return cell && (cell.score !== null || cell.status === 'excused');
                  }).length}
                  /{columns.length}
                </p>
              </div>
            </section>

            {/* Per-component breakdown */}
            <section className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                {t('penilaian.drawer.breakdownTitle')}
              </h3>
              <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
                {columns.map((col) => {
                  const cell = row.cellsByColumnId[col.id];
                  const hasScore = cell && cell.score !== null && cell.score !== undefined;
                  const isLinkableSubmission = isSubmissionCellLinkable(col, cell);
                  const openSubmissionTooltip = isLinkableSubmission
                    ? t('penilaian.grid.tooltipOpenSubmission', {
                        student: row.student.name,
                      })
                    : undefined;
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
                  const liveHref = col.sourceId && isLiveAttemptCellLinkable(col, cell)
                    ? getLiveAttemptHref(col.sourceId, row.student.id)
                    : undefined;
                  const scoreHref = liveHref ?? submissionHref;
                  const scoreTooltip = liveHref
                    ? t('penilaian.grid.tooltipOpenLiveAttempt', { student: row.student.name })
                    : openSubmissionTooltip;
                  const handleScoreClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                      return;
                    }
                    e.preventDefault();
                    if (col.sourceId && liveHref) {
                      onOpenLiveAttempt(col.sourceId, row.student.id);
                    } else if (col.sourceId && cell?.submissionId) {
                      onOpenSubmission(col.sourceId, cell.submissionId);
                    }
                  };
                  const normPct =
                    hasScore && col.maxPoints > 0
                      ? Math.round((Math.max(0, Math.min(cell.score!, col.maxPoints)) / col.maxPoints) * 1000) / 10
                      : null;
                  const weightedPts =
                    normPct !== null && col.weight && activeWeightSum > 0 && col.includeInTotal
                      ? Math.round(((normPct * col.weight) / activeWeightSum) * 10) / 10
                      : null;
                  return (
                    <div key={col.id} className="p-3.5 flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          {sourceIcon(col)}
                          <span className="text-sm font-medium text-[var(--text-ink)] truncate">
                            {col.title}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-ink-3)]">
                          <span>{sourceLabel(col)}</span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">
                            {t('penilaian.grid.maxShort', { max: col.maxPoints })}
                          </span>
                          {col.weight !== null && col.weight > 0 && (
                            <>
                              <span>·</span>
                              <span className="font-mono tabular-nums">
                                {t('penilaian.grid.weightShort', { weight: col.weight })}
                              </span>
                            </>
                          )}
                          {col.sourceType === 'live_session' && !col.published && (
                            <span className="inline-flex items-center gap-1 text-[var(--semantic-warning)] font-medium">
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-warning)]" />
                              {t('penilaian.grid.unreleasedDot')}
                            </span>
                          )}
                        </div>
                        {col.sourceType === 'assignment' && col.sourceId && (
                          isLinkableSubmission && submissionHref ? (
                            <a
                              href={submissionHref}
                              title={openSubmissionTooltip}
                              onClick={handleScoreClick}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-text)] hover:underline pt-0.5 cursor-pointer"
                            >
                              {t('penilaian.drawer.openSubmission')}
                              <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenAssignment(col.sourceId!)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-text)] hover:underline pt-0.5"
                            >
                              {t('penilaian.drawer.openEvaluation')}
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          )
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        {cell?.status === 'excused' ? (
                          <span className="px-2 py-0.5 rounded-md bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] text-xs font-semibold">
                            Excused
                          </span>
                        ) : hasScore ? (
                          <div>
                            {scoreHref ? (
                              <a
                                href={scoreHref}
                                title={scoreTooltip}
                                onClick={handleScoreClick}
                                className="group/sub inline-flex items-center justify-end gap-0.5 text-sm font-semibold font-mono tabular-nums text-[var(--text-ink)] underline decoration-[var(--border-strong)]/70 underline-offset-2 hover:text-[var(--brand-text)] hover:decoration-[var(--brand-text)] cursor-pointer transition-colors"
                              >
                                <span>
                                  {t('penilaian.drawer.scoreOf', {
                                    score: cell.score!,
                                    max: col.maxPoints,
                                  })}
                                </span>
                                <ArrowUpRight
                                  className="w-3.5 h-3.5 shrink-0 opacity-0 group-hover/sub:opacity-100 group-focus-visible/sub:opacity-100 transition-opacity"
                                  aria-hidden="true"
                                />
                              </a>
                            ) : (
                              <p className="text-sm font-semibold font-mono tabular-nums text-[var(--text-ink)]">
                                {t('penilaian.drawer.scoreOf', {
                                  score: cell.score!,
                                  max: col.maxPoints,
                                })}
                              </p>
                            )}
                            {normPct !== null && (
                              <p className="text-[11px] font-mono tabular-nums text-[var(--text-ink-3)]">
                                {t('penilaian.drawer.normalizedPct', { pct: normPct })}
                              </p>
                            )}
                            {weightedPts !== null && (
                              <p className="text-[11px] font-mono tabular-nums text-[var(--brand-text)]">
                                {t('penilaian.drawer.weightedContribution', { pts: weightedPts })}
                              </p>
                            )}
                          </div>
                        ) : scoreHref ? (
                          <a
                            href={scoreHref}
                            title={scoreTooltip}
                            onClick={handleScoreClick}
                            className="group/sub inline-flex items-center justify-end gap-0.5 text-xs font-medium text-[var(--semantic-warning)] underline decoration-[var(--semantic-warning)]/50 underline-offset-2 hover:text-[var(--brand-text)] hover:decoration-[var(--brand-text)] cursor-pointer transition-colors"
                          >
                            <span>{t(cell?.needsGrading ? 'courseGrades.needsGrade' : 'penilaian.drawer.notGradedYet')}</span>
                            <ArrowUpRight
                              className="w-3.5 h-3.5 shrink-0 opacity-0 group-hover/sub:opacity-100 group-focus-visible/sub:opacity-100 transition-opacity"
                              aria-hidden="true"
                            />
                          </a>
                        ) : (
                          <span className="text-xs text-[var(--text-ink-3)]">
                            {t('penilaian.drawer.notGradedYet')}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Final grade override */}
            <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                  {t('penilaian.drawer.overrideTitle')}
                </h3>
                <p className="text-xs text-[var(--text-ink-3)] mt-1 leading-relaxed">
                  {t('penilaian.drawer.overrideExplanation')}
                </p>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg bg-[var(--semantic-danger-tint)] border border-[var(--semantic-danger)]/30 px-3 py-2 text-xs text-[var(--semantic-danger)]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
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
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {override ? (
                    <button
                      type="button"
                      disabled={savingOverride}
                      onClick={() => void onClearOverride(row.student.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] transition-colors disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {t('penilaian.drawer.clearOverride')}
                    </button>
                  ) : (
                    <span />
                  )}
                  <button
                    type="submit"
                    disabled={savingOverride}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)] transition-colors disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {t('penilaian.drawer.saveOverride')}
                  </button>
                </div>
              </form>
            </section>
          </div>
        </>
      )}
    </AnimatedDrawer>
  );
};
