import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  GraduationCap,
  Loader2,
  Lock,
  MessageSquare,
  Printer,
  Radio,
} from 'lucide-react';
import type {
  Assignment,
  AttendanceSession,
  AttendanceStatus,
  Course,
  LiveClassSession,
  Submission,
} from '../../types/lms';
import {
  CourseGradebookLedger,
  INDONESIAN_GRADE_SCALE,
  ResolvedGradebookColumn,
  UNMAPPED_COMPONENT_CODE,
} from '../../shared/gradebook';
import {
  computeStudentPreUasReadiness,
  isUasGradebookColumn,
} from '../../shared/penilaianWorkspace';
import {
  computeOpenEndedElementScores,
  evaluateSingleElement,
  formatJakartaDateShort,
  formatJakartaTime24,
  isAttemptLecturerGraded,
  parseScheduledStartJakarta,
  resolveStudentAttendanceStatus,
} from '../../shared/liveClassHelpers';
import { scoreLiveAnswers } from '../../shared/liveScoring';
import { useMotionPreference } from '../../context/MotionContext';
import { useI18n, type TranslationKey } from '../../i18n';
import { EmptyState } from '../states';
import { AttendanceStatusBadge } from '../attendance/AttendanceStatusMark';
import { useStudentReportCardPrint } from './useStudentReportCardPrint';

interface GradebookStudentViewProps {
  course: Course;
  ledger: CourseGradebookLedger;
  assignments?: Assignment[];
  submissions?: Submission[];
  liveSessions?: LiveClassSession[];
  attendance?: AttendanceSession[];
  studentId?: string;
  onOpenAssignment: (assignmentId: string) => void;
  onOpenLiveSession?: (sessionId: string) => void;
}

const ATTENDANCE_LABEL_KEY: Record<AttendanceStatus, TranslationKey> = {
  present: 'liveClass.lecturer.attendancePresent',
  late: 'liveClass.lecturer.attendanceLate',
  excused: 'liveClass.lecturer.attendanceExcused',
  absent: 'liveClass.lecturer.attendanceAbsent',
};

export const GradebookStudentView: React.FC<GradebookStudentViewProps> = ({
  course,
  ledger,
  assignments = [],
  submissions = [],
  liveSessions = [],
  attendance = [],
  studentId,
  onOpenAssignment,
  onOpenLiveSession,
}) => {
  const { t, locale, formatNumber } = useI18n();
  const { reducedMotion } = useMotionPreference();
  const localeKey: 'id' | 'en' = locale === 'en' ? 'en' : 'id';
  const [scaleOpen, setScaleOpen] = useState(false);
  const [expandedColumnIds, setExpandedColumnIds] = useState<Record<string, boolean>>({});
  const {
    isStudentRole,
    busyCourseId,
    getPrintAvailability,
    triggerPrint,
    printSheetPortal,
  } = useStudentReportCardPrint();

  const row = ledger.rows[0];
  const resolvedStudentId = studentId ?? row?.student.id ?? '';
  const printAvailability = getPrintAvailability(ledger);
  const isPrintingThisCourse = busyCourseId === course.id;
  const printDisabledTooltip = !printAvailability.canPrint
    ? printAvailability.reason === 'no_published'
      ? t('penilaian.reportCard.studentPrintDisabledNoPublished')
      : t('penilaian.reportCard.studentPrintDisabledNoRow')
    : undefined;
  const publishedGroups = ledger.groups
    .map((g) => ({
      ...g,
      columns: g.columns.filter((col) => !row?.cellsByColumnId[col.id]?.notApplicable),
    }))
    .filter((g) => g.columns.length > 0);

  const preUasInfo = useMemo(() => {
    if (!row) return null;
    const hasPublishedNonUas = ledger.columns.some(
      (col) => col.includeInTotal && !isUasGradebookColumn(col)
    );
    const hasPublishedUas = ledger.columns.some(isUasGradebookColumn);
    const courseHasUasComponent = (course.assessmentComponents ?? []).some((comp) =>
      isUasGradebookColumn({ title: comp.title, componentCode: comp.code, kind: 'exam' })
    );
    const isPreUasPhase =
      hasPublishedNonUas &&
      !hasPublishedUas &&
      (courseHasUasComponent ||
        (ledger.configuredWeightPct > 0 && row.coveredWeightPct < ledger.configuredWeightPct));
    if (!isPreUasPhase) return null;
    const readiness = computeStudentPreUasReadiness(row, ledger.columns, { publishedOnly: true });
    if (readiness.status === 'no_requirements') return null;
    return readiness;
  }, [row, ledger.columns, ledger.configuredWeightPct, course.assessmentComponents]);

  const assignmentById = useMemo(
    () => new Map(assignments.map((a) => [a.id, a])),
    [assignments]
  );

  const submissionByAssignmentId = useMemo(
    () => new Map(submissions.map((s) => [s.assignmentId, s])),
    [submissions]
  );

  const releasedLiveResults = useMemo(() => {
    if (!resolvedStudentId) return [];
    return liveSessions
      .filter((session) => {
        if (session.courseId !== course.id) return false;
        if (!session.resultsReleasedAt) return false;
        const attempt = session.attempts[resolvedStudentId];
        return Boolean(attempt?.submittedAt);
      })
      .sort((a, b) => {
        const dateCmp = b.scheduledDate.localeCompare(a.scheduledDate);
        if (dateCmp !== 0) return dateCmp;
        return b.startTime.localeCompare(a.startTime);
      })
      .map((session) => {
        const attempt = session.attempts[resolvedStudentId];
        const maxPoints = session.elements.reduce((acc, el) => acc + el.points, 0);
        const autoScore = scoreLiveAnswers(session.elements, attempt.answers);
        const lecturerGraded = isAttemptLecturerGraded(attempt);
        const openEndedScores = computeOpenEndedElementScores(session.elements, attempt);
        const evaluations = session.elements.map((el) =>
          evaluateSingleElement(el, attempt.answers[el.id], {
            lecturerGraded,
            openEndedScore: openEndedScores[el.id],
          })
        );
        const awaitingCount = evaluations.filter((ev) => ev.awaitingGrading).length;
        const provisional = !lecturerGraded && awaitingCount > 0;
        const score = provisional
          ? evaluations.reduce((sum, ev) => sum + ev.earned, 0)
          : (attempt.score ?? autoScore);

        const linkedAttendance = attendance.find(
          (att) => att.courseId === session.courseId && att.date === session.scheduledDate
        );
        const startsAt = parseScheduledStartJakarta(session.scheduledDate, session.startTime);
        const resolvedStatus = resolveStudentAttendanceStatus({
          linkedStatus: linkedAttendance?.records[resolvedStudentId],
          attempt,
          startsAt,
        });
        const attendanceStatus: AttendanceStatus | null =
          resolvedStatus === 'not_checked_in' ? null : resolvedStatus;

        return {
          session,
          score,
          maxPoints,
          attendanceStatus,
        };
      });
  }, [attendance, course.id, liveSessions, resolvedStudentId]);

  const toggleColumnExpanded = (columnId: string) => {
    setExpandedColumnIds((prev) => ({ ...prev, [columnId]: !prev[columnId] }));
  };

  const sourceLabel = (col: ResolvedGradebookColumn): string => {
    switch (col.sourceType) {
      case 'assignment':
        return t('gradebook.source.assignment');
      case 'live_session':
        return t('gradebook.source.live_session');
      case 'attendance':
        return t('gradebook.source.attendance');
      default:
        return t('gradebook.source.manual');
    }
  };

  return (
    <div className="space-y-5">
      {/* Privacy Notice when grades exist but are not yet published */}
      {row?.hasHiddenGraded && (
        <div
          role="status"
          className="rounded-xl border border-[var(--semantic-info)]/30 bg-[var(--semantic-info-tint)] px-4 py-3 flex items-start gap-2.5 text-xs"
        >
          <Lock className="w-4 h-4 text-[var(--semantic-info)] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold text-[var(--text-ink)]">{t('courseGrades.hiddenTitle')}</p>
            <p className="text-[var(--text-ink-2)] mt-0.5">{t('courseGrades.hiddenDesc')}</p>
          </div>
        </div>
      )}

      {/* Published Summary Strip: single elevation, crisp tabular numerals */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3">
            <div>
              <div className="flex items-center gap-2">
                <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
                  {t('courseGrades.published')}
                </p>
                {preUasInfo && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--semantic-info-tint)] text-[var(--semantic-info)] border border-[var(--semantic-info)]/30">
                    {t('penilaian.preUas.studentInterimBadge')}
                  </span>
                )}
              </div>
              {row && row.finalPercentage !== null ? (
                <div className="flex items-baseline gap-3 mt-1 font-mono tabular-nums">
                  <span className="text-3xl font-semibold text-[var(--text-ink)]">
                    {row.finalPercentage}%
                  </span>
                  <span className="text-xl font-semibold text-[var(--brand-text)]">
                    {row.letterGrade}
                  </span>
                  {row.mutu !== null && (
                    <span className="text-xs text-[var(--text-ink-3)]">
                      {t('gradebook.mutuShort', { mutu: row.mutu.toFixed(2) })}
                    </span>
                  )}
                </div>
              ) : (
                <p className="text-base font-medium text-[var(--text-ink-2)] mt-1">
                  {t('courseGrades.awaitingRelease')}
                </p>
              )}
            </div>

            {ledger.calculationMode === 'rps_weighted' && (
              <div className="border-l border-[var(--border-subtle)] pl-6">
                <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-ink-3)]">
                  {t('gradebook.student.weightCovered')}
                </p>
                <p className="text-lg font-mono font-semibold text-[var(--text-ink)] tabular-nums mt-1">
                  {row ? row.coveredWeightPct : 0}%{' '}
                  <span className="text-xs font-normal text-[var(--text-ink-3)]">
                    / {ledger.configuredWeightPct}%
                  </span>
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 self-start md:self-center">
            {isStudentRole && (
              <button
                type="button"
                onClick={() => triggerPrint(course, ledger)}
                disabled={!printAvailability.canPrint || isPrintingThisCourse}
                title={printDisabledTooltip}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-xs font-medium text-[var(--text-ink)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {isPrintingThisCourse ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <Printer className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {isPrintingThisCourse
                    ? t('penilaian.reportCard.studentPrintPreparing')
                    : t('penilaian.reportCard.studentPrintBtn')}
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setScaleOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] whitespace-nowrap"
            >
              <span>{t('gradebook.scale.toggle')}</span>
              {scaleOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Component Weight Breakdown Line (unboxed typographic separators) */}
        {ledger.calculationMode === 'rps_weighted' && ledger.components.length > 0 && (
          <div className="mt-4 pt-3.5 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-ink-2)]">
            <span className="text-[11px] uppercase tracking-wider text-[var(--text-ink-3)] font-medium">
              {t('gradebook.rpsWeightsLabel')}
            </span>
            {ledger.components.map((comp, idx) => {
              const sub = row?.componentSubtotals[comp.code];
              return (
                <span key={comp.code} className="inline-flex items-center gap-1.5 tabular-nums">
                  {idx > 0 && <span className="text-[var(--border-strong)]" aria-hidden="true">·</span>}
                  <span className="font-medium text-[var(--text-ink)]">{comp.title}</span>
                  <span className="font-mono text-[var(--text-ink-3)]">{comp.weight ?? 0}%</span>
                  {sub?.percentage !== null && sub?.percentage !== undefined && (
                    <span className="font-mono text-[var(--brand-text)] font-medium">
                      ({sub.percentage}%)
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        )}

        {/* Collapsible Indonesian University Scale Reference */}
        {scaleOpen && (
          <div className="mt-4 pt-3.5 border-t border-[var(--border-subtle)]">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-ink-3)] mb-2">
              {t('gradebook.scale.heading')}
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2 text-xs font-mono tabular-nums">
              {INDONESIAN_GRADE_SCALE.map((tier) => (
                <div
                  key={tier.letter}
                  className="px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-center"
                >
                  <div className="font-semibold text-[var(--text-ink)]">{tier.letter}</div>
                  <div className="text-[11px] text-[var(--text-ink-2)]">
                    {tier.minPct > 0 ? `≥ ${tier.minPct}` : '< 55'}
                  </div>
                  <div className="text-[10px] text-[var(--text-ink-3)]">{tier.mutu.toFixed(1)}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Pre-UAS Readiness Banner */}
      {preUasInfo && (
        <section
          role="status"
          className={`rounded-xl border px-4 py-3.5 space-y-2.5 text-xs ${
            preUasInfo.status === 'eligible'
              ? 'border-[var(--semantic-success)]/30 bg-[var(--semantic-success-tint)]'
              : 'border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning-tint)]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {preUasInfo.status === 'eligible' ? (
              <CheckCircle2
                className="w-4 h-4 text-[var(--semantic-success)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
            ) : (
              <AlertTriangle
                className="w-4 h-4 text-[var(--semantic-warning)] shrink-0 mt-0.5"
                aria-hidden="true"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-[var(--text-ink)]">
                {preUasInfo.status === 'eligible'
                  ? t('penilaian.preUas.studentEligibleTitle')
                  : t('penilaian.preUas.studentMissingTitle')}
              </p>
              <p className="text-[var(--text-ink-2)] mt-0.5">
                {preUasInfo.status === 'eligible'
                  ? t('penilaian.preUas.studentEligibleDesc', {
                      completed: preUasInfo.completedCount,
                      total: preUasInfo.totalRequired,
                    })
                  : t('penilaian.preUas.studentMissingDesc', {
                      missing: preUasInfo.missingColumns.length,
                      total: preUasInfo.totalRequired,
                    })}
              </p>
              {preUasInfo.missingColumns.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {preUasInfo.missingColumns.map((col) => {
                    const canOpenAsg = col.sourceType === 'assignment' && Boolean(col.sourceId);
                    const canOpenLive =
                      col.sourceType === 'live_session' &&
                      Boolean(col.sourceId) &&
                      Boolean(onOpenLiveSession);
                    if (canOpenAsg && col.sourceId) {
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => onOpenAssignment(col.sourceId!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/40 text-[11px] font-semibold text-[var(--text-ink)] hover:border-[var(--brand-action)] hover:text-[var(--brand-text)] transition-colors"
                        >
                          <span>{col.title}</span>
                          <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                        </button>
                      );
                    }
                    if (canOpenLive && col.sourceId && onOpenLiveSession) {
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => onOpenLiveSession(col.sourceId!)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--semantic-warning)]/40 text-[11px] font-semibold text-[var(--text-ink)] hover:border-[var(--brand-action)] hover:text-[var(--brand-text)] transition-colors"
                        >
                          <span>{col.title}</span>
                          <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                        </button>
                      );
                    }
                    return (
                      <span
                        key={col.id}
                        className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-ink-2)]"
                      >
                        {col.title}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Published Items Ledger */}
      {publishedGroups.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title={t('gradebook.student.emptyTitle')}
          description={t('gradebook.student.emptyDesc', { course: course.title })}
        />
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] text-[var(--text-ink-3)] uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">{t('gradebook.col.item')}</th>
                  <th className="py-2.5 px-3 font-medium hidden sm:table-cell">{t('gradebook.col.source')}</th>
                  <th className="py-2.5 px-3 font-medium text-right">{t('courseGrades.colScore')}</th>
                  <th className="py-2.5 px-4 font-medium hidden sm:table-cell">{t('courseGrades.colFeedback')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {publishedGroups.map((group) => {
                  const sub =
                    !group.isUnmapped && row
                      ? row.componentSubtotals[group.code]
                      : undefined;
                  return (
                    <React.Fragment key={group.code}>
                      {/* Component Group Sub-header Row */}
                      <tr className="bg-[var(--bg-surface-2)]/60">
                        <td
                          colSpan={4}
                          className="py-2 px-4 text-[11px] font-semibold text-[var(--text-ink-2)]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span>
                              {group.code === UNMAPPED_COMPONENT_CODE
                                ? t('gradebook.unmapped')
                                : group.title}
                              {group.weight > 0 && (
                                <span className="font-mono text-[var(--text-ink-3)] font-normal ml-2">
                                  {t('gradebook.weightLabel', { weight: group.weight })}
                                </span>
                              )}
                            </span>
                            {sub && sub.percentage !== null && (
                              <span className="font-mono tabular-nums text-[var(--text-ink)]">
                                {sub.percentage}% ({sub.earnedPoints}/{sub.possiblePoints})
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>

                      {group.columns.map((col) => {
                        const cell = row?.cellsByColumnId[col.id];
                        const isAssignment = col.sourceType === 'assignment' && Boolean(col.sourceId);
                        const isLiveSession = col.sourceType === 'live_session' && Boolean(col.sourceId);
                        const assignment = isAssignment ? assignmentById.get(col.sourceId!) : undefined;
                        const submission = isAssignment
                          ? submissionByAssignmentId.get(col.sourceId!)
                          : undefined;

                        // Strict unreleased gating: only expose feedback/rubric/score when released
                        const isReleasedAssignment = Boolean(
                          isAssignment && cell?.published && submission?.released
                        );
                        const isExpandable =
                          isReleasedAssignment &&
                          (cell?.score !== null ||
                            Boolean(submission?.feedback?.trim()) ||
                            Boolean(
                              assignment?.rubric?.length &&
                                submission?.rubricScores &&
                                Object.keys(submission.rubricScores).length > 0
                            ));
                        const isExpanded = isExpandable && Boolean(expandedColumnIds[col.id]);
                        const panelId = `gradebook-detail-${col.id.replace(/[^a-zA-Z0-9_-]/g, '_')}`;

                        const pct =
                          cell && cell.published && cell.score !== null && col.maxPoints > 0
                            ? Math.round((cell.score / col.maxPoints) * 1000) / 10
                            : null;

                        const rubricRows =
                          isReleasedAssignment &&
                          assignment?.rubric &&
                          assignment.rubric.length > 0 &&
                          submission?.rubricScores
                            ? assignment.rubric
                                .filter((crit) => submission.rubricScores?.[crit.id] !== undefined)
                                .map((crit) => {
                                  const earned = submission.rubricScores![crit.id];
                                  const matchedLevel = crit.levels.find(
                                    (lvl) => lvl.points === earned
                                  );
                                  const judgedAgainst =
                                    submission.studentJudgedAgainst?.[crit.id]?.length
                                      ? submission.studentJudgedAgainst[crit.id]
                                      : null;
                                  return {
                                    criterion: crit,
                                    earned,
                                    matchedLevel,
                                    judgedAgainst,
                                  };
                                })
                            : [];

                        const feedbackText = isReleasedAssignment
                          ? submission?.feedback?.trim() ?? ''
                          : '';

                        const feedbackStatus =
                          cell?.published &&
                          cell.hasFeedback &&
                          (!isAssignment || isReleasedAssignment) ? (
                                  cell.feedbackActedOn ? (
                                    <span className="text-[var(--semantic-success)] font-medium inline-flex items-center gap-1">
                                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                      {t('courseGrades.readActed')}
                                    </span>
                                  ) : cell.feedbackReadAt ? (
                                    <span className="text-[var(--brand-text)]">
                                      {t('courseGrades.read')}
                                    </span>
                                  ) : (
                                    <span className="text-[var(--semantic-warning)] font-medium">
                                      {t('courseGrades.unread')}
                                    </span>
                                  )
                                ) : (
                                  <span className="text-[var(--text-ink-3)]">-</span>
                                );

                        const handleRowClick = () => {
                          if (isExpandable) {
                            toggleColumnExpanded(col.id);
                          } else if (isAssignment && col.sourceId) {
                            onOpenAssignment(col.sourceId);
                          } else if (isLiveSession && col.sourceId && cell?.published && onOpenLiveSession) {
                            onOpenLiveSession(col.sourceId);
                          }
                        };

                        const rowInteractive =
                          isExpandable ||
                          isAssignment ||
                          Boolean(isLiveSession && cell?.published && onOpenLiveSession);

                        return (
                          <React.Fragment key={col.id}>
                            <tr
                              onClick={rowInteractive ? handleRowClick : undefined}
                              className={`h-10 ${
                                rowInteractive ? 'hover:bg-[var(--bg-surface-2)] cursor-pointer' : ''
                              }`}
                            >
                              <td className="py-2 px-4">
                                <div className="flex items-center gap-2 min-w-0">
                                  {isExpandable && (
                                    <button
                                      type="button"
                                      aria-expanded={isExpanded}
                                      aria-controls={panelId}
                                      aria-label={t(
                                        isExpanded
                                          ? 'gradebook.student.collapseDetailsAria'
                                          : 'gradebook.student.expandDetailsAria',
                                        { title: col.title }
                                      )}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleColumnExpanded(col.id);
                                      }}
                                      className="p-1 -ml-1 rounded-md text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0 focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                                    >
                                      <ChevronDown
                                        className={`w-3.5 h-3.5 ${
                                          reducedMotion ? '' : 'transition-transform duration-150'
                                        } ${isExpanded ? 'rotate-180' : ''}`}
                                        aria-hidden="true"
                                      />
                                    </button>
                                  )}
                                  <div className="min-w-0">
                                    <span className="font-medium text-[var(--text-ink)] break-words">
                                      {col.title}
                                    </span>
                                    <div className="sm:hidden mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--text-ink-3)]">
                                      <span>{sourceLabel(col)}</span>
                                      {cell?.published && cell.hasFeedback && (!isAssignment || isReleasedAssignment) && feedbackStatus}
                                    </div>
                                  </div>
                                  {!col.includeInTotal && (
                                    <span className="text-[11px] text-[var(--text-ink-3)]">
                                      · {t('gradebook.excludedShort')}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-[var(--text-ink-3)] hidden sm:table-cell">
                                {sourceLabel(col)}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                                {cell?.status === 'excused' ? (
                                  <span className="text-[var(--text-ink-3)] font-sans">
                                    {t('gradebook.status.excused')}
                                  </span>
                                ) : cell &&
                                  cell.published &&
                                  cell.score !== null &&
                                  (!isAssignment || isReleasedAssignment) ? (
                                  <span>
                                    <span className="font-semibold text-[var(--text-ink)]">
                                      {cell.score}
                                    </span>
                                    <span className="text-[var(--text-ink-3)]">
                                      {' '}
                                      / {col.maxPoints}
                                    </span>
                                    {pct !== null && (
                                      <span className="text-[var(--text-ink-3)] ml-1.5">
                                        ({pct}%)
                                      </span>
                                    )}
                                  </span>
                                ) : cell?.needsGrading ? (
                                  <span className="inline-flex items-center gap-1 text-[var(--text-ink-3)] font-sans">
                                    <Clock className="w-3 h-3" aria-hidden="true" />
                                    {t('courseGrades.hiddenUntilReleased')}
                                  </span>
                                ) : cell?.status === 'missing' ? (
                                  <span className="text-[var(--semantic-danger)] font-sans font-medium">
                                    {t('gradebook.status.missing')}
                                  </span>
                                ) : (
                                  <span className="text-[var(--text-ink-3)]">-</span>
                                )}
                              </td>
                              <td className="py-2 px-4 whitespace-nowrap hidden sm:table-cell">
                                {feedbackStatus}
                              </td>
                            </tr>

                            {isExpanded && (
                              <tr id={panelId} className="bg-[var(--bg-canvas)]">
                                <td colSpan={4} className="px-4 py-3.5">
                                  <div className="pl-5 space-y-3.5">
                                    {/* Lecturer feedback comment */}
                                    <div className="space-y-1">
                                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)] inline-flex items-center gap-1.5">
                                        <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                                        {t(submission?.gradedByAi ? 'gradebook.student.aiFeedbackHeading' : 'gradebook.student.feedbackHeading')}
                                      </p>
                                      {feedbackText ? (
                                        <p className="text-xs sm:text-sm text-[var(--text-ink)] leading-relaxed whitespace-pre-line">
                                          {feedbackText}
                                        </p>
                                      ) : (
                                        <p className="text-xs text-[var(--text-ink-3)]">
                                          {t('gradebook.student.noFeedback')}
                                        </p>
                                      )}
                                    </div>

                                    {/* Per-criterion rubric scores */}
                                    {rubricRows.length > 0 && (
                                      <div className="space-y-2">
                                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-ink-3)]">
                                          {t('gradebook.student.rubricHeading')}
                                        </p>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                          {rubricRows.map(
                                            ({
                                              criterion,
                                              earned,
                                              matchedLevel,
                                              judgedAgainst,
                                            }) => (
                                              <div
                                                key={criterion.id}
                                                className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-1"
                                              >
                                                <div className="flex items-start justify-between gap-2">
                                                  <p className="text-xs font-semibold text-[var(--text-ink)]">
                                                    {criterion.title}
                                                  </p>
                                                  <span className="text-xs font-mono tabular-nums font-semibold text-[var(--text-ink)] shrink-0">
                                                    {formatNumber(earned)} / {formatNumber(criterion.maxPoints)}
                                                  </span>
                                                </div>
                                                {matchedLevel && (
                                                  <p className="text-[11px] text-[var(--text-ink-2)] leading-snug">
                                                    <span className="font-medium text-[var(--text-ink)]">
                                                      {matchedLevel.label}:
                                                    </span>{' '}
                                                    {matchedLevel.description}
                                                  </p>
                                                )}
                                                {judgedAgainst && (
                                                  <p className="text-[11px] text-[var(--text-ink-3)]">
                                                    <span className="font-medium text-[var(--text-ink-2)]">
                                                      {t('contextMatrix.student.judgedAgainst')}:
                                                    </span>{' '}
                                                    {judgedAgainst.join(', ')}
                                                  </p>
                                                )}
                                              </div>
                                            )
                                          )}
                                        </div>
                                      </div>
                                    )}

                                    {/* Secondary jump to full assignment page */}
                                    {col.sourceId && (
                                      <div className="pt-0.5">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onOpenAssignment(col.sourceId!);
                                          }}
                                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-text)] hover:underline"
                                        >
                                          {t('gradebook.student.openAssignment')}
                                          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Second Section: Released Live Class Results */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[var(--text-ink)] inline-flex items-center gap-2">
              <Radio className="w-4 h-4 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
              {t('gradebook.student.liveResultsTitle')}
            </h3>
            <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
              {t('gradebook.student.liveResultsSubtitle')}
            </p>
          </div>
          {releasedLiveResults.length > 0 && (
            <span className="text-xs font-mono tabular-nums text-[var(--text-ink-3)] shrink-0">
              {formatNumber(releasedLiveResults.length)}
            </span>
          )}
        </div>

        {releasedLiveResults.length === 0 ? (
          <div className="px-4 py-4 text-xs text-[var(--text-ink-3)]">
            {t('gradebook.student.liveResultsEmpty')}
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {releasedLiveResults.map(({ session, score, maxPoints, attendanceStatus }) => {
              const badgeLabel = attendanceStatus ? t(ATTENDANCE_LABEL_KEY[attendanceStatus]) : '';
              return (
                <button
                  key={session.id}
                  type="button"
                  onClick={() => onOpenLiveSession?.(session.id)}
                  aria-label={t('gradebook.student.openLiveResultAria', { title: session.title })}
                  className="w-full text-left px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 hover:bg-[var(--bg-surface-2)] transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs sm:text-sm font-medium text-[var(--text-ink)] truncate">
                      {session.title}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[var(--text-ink-3)]">
                      {formatJakartaDateShort(session.scheduledDate, localeKey)} ·{' '}
                      {formatJakartaTime24(session.startTime)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {attendanceStatus && (
                      <AttendanceStatusBadge
                        status={attendanceStatus}
                        label={badgeLabel}
                      />
                    )}
                    <span className="text-xs sm:text-sm font-mono tabular-nums font-semibold text-[var(--text-ink)] whitespace-nowrap">
                      {formatNumber(score)}{' '}
                      <span className="font-normal text-[var(--text-ink-3)]">
                        / {formatNumber(maxPoints)}
                      </span>
                    </span>
                    <ChevronRight
                      className="w-4 h-4 text-[var(--text-ink-3)] shrink-0"
                      aria-hidden="true"
                    />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
      {printSheetPortal}
    </div>
  );
};

