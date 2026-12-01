import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Eye,
  Pencil,
  RefreshCw,
  Send,
  StopCircle,
  Users,
  XCircle,
} from 'lucide-react';
import type {
  AttendanceSession,
  AttendanceStatus,
  Course,
  LiveClassSession,
  StudentProfile,
} from '../../types/lms';
import {
  buildLiveClassCsv,
  computeLiveSessionWindow,
  computeGroupedPerActivityStats,
  formatJakartaClockSeconds,
  formatJakartaDateShort,
  formatJakartaTime24,
  resolveStudentAttendanceStatus,
  type RosterAttendanceBadge,
} from '../../shared/liveClassHelpers';
import { groupElementsIntoRows } from '../../data/builderCatalog';
import { groupIntoActivities, isActivityDone } from '../../shared/activities';
import { api, generateRequestId } from '../../data/api';
import { downloadTextFile } from '../../utils/formatters';
import { ActivityElementRenderer } from '../ActivityElementRenderer';
import { SlidingTabIndicator } from '../motion';
import { ConfirmDialog } from '../states';
import { BackButton } from '../ui/BackButton';
import { useI18n } from '../../i18n';
import { Select } from '../ui/controls';

interface LecturerLiveMonitorProps {
  course: Course;
  session: LiveClassSession;
  students: StudentProfile[];
  linkedAttendance?: AttendanceSession;
  onEditInBuilder: () => void;
  onEndClass: () => Promise<void>;
  onCancelClass: () => Promise<void>;
  onReleaseResults: () => Promise<boolean>;
  onSetLiveAttendance: (studentIds: string[], status: AttendanceStatus) => Promise<boolean>;
  onRefresh: () => Promise<LiveClassSession | null>;
  onGradeAttempt: (studentId: string, score: number, feedback: string) => void;
  onToast: (message: string, tone?: 'success' | 'info' | 'error') => void;
}

const ATTENDANCE_OPTIONS: AttendanceStatus[] = ['present', 'late', 'excused', 'absent'];
const MONITOR_POLL_MS = 15_000;

export const LecturerLiveMonitor: React.FC<LecturerLiveMonitorProps> = ({
  course,
  session,
  students,
  linkedAttendance,
  onEditInBuilder,
  onEndClass,
  onCancelClass,
  onReleaseResults,
  onSetLiveAttendance,
  onRefresh,
  onGradeAttempt,
  onToast,
}) => {
  const { t, locale, formatNumber } = useI18n();
  const localeKey: 'id' | 'en' = locale === 'en' ? 'en' : 'id';

  const [now, setNow] = useState(() => new Date());
  const [lastUpdatedAt, setLastUpdatedAt] = useState(() => new Date());
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState<'roster' | 'per_activity'>('roster');
  const [mirrorStudentId, setMirrorStudentId] = useState<string | null>(null);
  const [feedbackDraft, setFeedbackDraft] = useState('');
  const [scoreDraft, setScoreDraft] = useState('0');
  const [endConfirmOpen, setEndConfirmOpen] = useState(false);
  const [endingClass, setEndingClass] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [cancellingClass, setCancellingClass] = useState(false);
  const [releaseConfirmOpen, setReleaseConfirmOpen] = useState(false);
  const [releasingResults, setReleasingResults] = useState(false);
  const [attendanceBusy, setAttendanceBusy] = useState(false);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [showPlannedTime, setShowPlannedTime] = useState(true);
  const [expandedActivityIds, setExpandedActivityIds] = useState<Set<string>>(() => new Set());
  const refreshInFlightRef = useRef(false);
  // The parent passes a fresh onRefresh closure on every render (this view re-renders each second
  // for the clock). Read it through a ref so the polling effect is not torn down before 15s elapse.
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  const triggerRefresh = useCallback(async () => {
    if (refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    setRefreshing(true);
    try {
      const updated = await onRefreshRef.current();
      if (updated) {
        setLastUpdatedAt(new Date());
      }
    } finally {
      refreshInFlightRef.current = false;
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Poll live session + attempts every 15s while active & visible; refresh on focus/visibilitychange
  const shouldPoll = session.status !== 'completed' && session.status !== 'cancelled';
  useEffect(() => {
    if (!shouldPoll) return;

    const handleVisibilityOrFocus = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void triggerRefresh();
    };

    const intervalId = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void triggerRefresh();
    }, MONITOR_POLL_MS);

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [shouldPoll, triggerRefresh]);

  useEffect(() => {
    if (!mirrorStudentId || !session.attempts[mirrorStudentId]) return;
    void api.liveClass.viewAs(session.id, mirrorStudentId, generateRequestId()).catch(() => undefined);
  }, [mirrorStudentId, session.id]);

  const windowInfo = useMemo(
    () => computeLiveSessionWindow(session, now, localeKey),
    [session, now, localeKey]
  );

  const totalPoints = useMemo(
    () => session.elements.reduce((acc, el) => acc + el.points, 0),
    [session.elements]
  );

  const groupedRows = useMemo(
    () =>
      computeGroupedPerActivityStats(
        session.elements,
        session.activities,
        session.attempts,
        students.length
      ),
    [session.elements, session.activities, session.attempts, students.length]
  );

  const groups = useMemo(
    () => groupIntoActivities(session.elements, session.activities, { legacy: 'per-element' }),
    [session.elements, session.activities]
  );
  // Progress counts activities that must be completed; if a class has only material, count them all.
  const progressGroups = useMemo(() => {
    const required = groups.filter((g) => g.required);
    return required.length > 0 ? required : groups;
  }, [groups]);

  const toggleActivityExpanded = (id: string) =>
    setExpandedActivityIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rosterRows = useMemo(() => {
    return students.map((stu) => {
      const attempt = session.attempts[stu.id];
      const linkedStatus = linkedAttendance?.records[stu.id];
      const badge = resolveStudentAttendanceStatus({
        linkedStatus,
        attempt,
        startsAt: windowInfo.startsAt,
      });
      const doneCount = attempt
        ? progressGroups.filter((g) => isActivityDone(g, attempt.answers)).length
        : 0;
      return {
        student: stu,
        attempt,
        badge,
        doneCount,
      };
    });
  }, [linkedAttendance?.records, progressGroups, session.attempts, students, windowInfo.startsAt]);

  const presentCount = rosterRows.filter(
    (row) => row.badge === 'present' || row.badge === 'late'
  ).length;

  const statusPillMeta = (() => {
    switch (windowInfo.displayStatus) {
      case 'live':
        return {
          label: t('liveClass.lecturer.statusLive'),
          cls: 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border-[var(--semantic-success)]/35',
          dot: true,
        };
      case 'completed':
        return {
          label: t('liveClass.lecturer.statusEnded'),
          cls: 'bg-[var(--bg-surface-3)] text-[var(--text-ink-2)] border-[var(--border-subtle)]',
          dot: false,
        };
      case 'cancelled':
        return {
          label: t('liveClass.lecturer.statusCancelled'),
          cls: 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border-[var(--semantic-danger)]/35',
          dot: false,
        };
      default:
        return {
          label: t('liveClass.lecturer.statusNotStarted'),
          cls: 'bg-[var(--brand-tint)] text-[var(--brand-text)] border-[var(--brand-action)]/30',
          dot: false,
        };
    }
  })();

  const attendanceBadgeLabel: Record<RosterAttendanceBadge, string> = {
    not_checked_in: t('liveClass.lecturer.attendanceNotCheckedIn'),
    present: t('liveClass.lecturer.attendancePresent'),
    late: t('liveClass.lecturer.attendanceLate'),
    excused: t('liveClass.lecturer.attendanceExcused'),
    absent: t('liveClass.lecturer.attendanceAbsent'),
  };

  const attendanceChipClass = (badge: RosterAttendanceBadge) => {
    switch (badge) {
      case 'present':
        return 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] border-[var(--semantic-success)]/30';
      case 'late':
        return 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30';
      case 'excused':
        return 'bg-[var(--brand-tint)] text-[var(--brand-text)] border-[var(--brand-action)]/25';
      case 'absent':
        return 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border-[var(--semantic-danger)]/30';
      default:
        return 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border-[var(--border-subtle)]';
    }
  };

  const handleMarkAllPresent = async () => {
    if (students.length === 0 || attendanceBusy) return;
    setAttendanceBusy(true);
    try {
      const ok = await onSetLiveAttendance(
        students.map((stu) => stu.id),
        'present'
      );
      if (ok) {
        setLastUpdatedAt(new Date());
      }
    } finally {
      setAttendanceBusy(false);
    }
  };

  const handleSingleAttendanceChange = async (studentId: string, status: AttendanceStatus) => {
    setAttendanceBusy(true);
    try {
      const ok = await onSetLiveAttendance([studentId], status);
      if (ok) {
        setLastUpdatedAt(new Date());
      }
    } finally {
      setAttendanceBusy(false);
    }
  };

  const handleConfirmEndClass = async () => {
    setEndingClass(true);
    try {
      await onEndClass();
      setEndConfirmOpen(false);
      setLastUpdatedAt(new Date());
      onToast(t('liveClass.lecturer.endClassToast'), 'success');
    } finally {
      setEndingClass(false);
    }
  };

  const handleConfirmCancelClass = async () => {
    setCancellingClass(true);
    try {
      await onCancelClass();
      setCancelConfirmOpen(false);
      setLastUpdatedAt(new Date());
    } finally {
      setCancellingClass(false);
    }
  };

  const handleConfirmReleaseResults = async () => {
    setReleasingResults(true);
    try {
      const ok = await onReleaseResults();
      if (ok) {
        setReleaseConfirmOpen(false);
        setLastUpdatedAt(new Date());
      }
    } finally {
      setReleasingResults(false);
    }
  };

  const handleDownloadCsv = () => {
    const csv = buildLiveClassCsv({
      session,
      students,
      attendanceMap: linkedAttendance?.records,
      startsAt: windowInfo.startsAt,
      statusLabels: attendanceBadgeLabel,
      submissionLabels: {
        submitted: t('liveClass.lecturer.stateSubmitted'),
        saved: t('liveClass.lecturer.stateSaved'),
        notStarted: t('liveClass.lecturer.stateNotStarted'),
      },
      headers: [
        'NIM',
        t('liveClass.lecturer.colStudent'),
        t('liveClass.lecturer.colStatus'),
        t('liveClass.lecturer.colCheckIn'),
        t('liveClass.lecturer.colLastSeen'),
        t('liveClass.lecturer.colProgress'),
        t('liveClass.lecturer.colSubmission'),
        t('liveClass.lecturer.colScore'),
      ],
      activityHeader: t('liveClass.lecturer.colActivity'),
    });
    const safeSlug = session.id.replace(/[^a-z0-9_-]/gi, '_');
    downloadTextFile(`rekap-${safeSlug}.csv`, csv);
    onToast(t('liveClass.lecturer.csvToast'), 'success');
  };

  const openStudentMirror = (studentId: string) => {
    const att = session.attempts[studentId];
    setMirrorStudentId(studentId);
    setFeedbackDraft(att?.feedback ?? '');
    setScoreDraft(String(att?.score ?? Math.round(totalPoints * 0.85)));
  };

  const isCancelled = session.status === 'cancelled';
  const isCompleted = session.status === 'completed';
  const isReleased = Boolean(session.resultsReleasedAt);
  const canMarkAllPresent = students.length > 0 && !isCancelled && !attendanceBusy;
  const canEndClass = !isCompleted && !isCancelled;
  const canReleaseResults = isCompleted && !isReleased;
  const canCancelClass = !isCompleted && !isCancelled;

  const endDisabledReason = isCompleted
    ? t('liveClass.lecturer.endClassAlreadyReason')
    : isCancelled
    ? t('liveClass.lecturer.cancelClassAlreadyReason')
    : null;

  const releaseStatusText = isReleased && session.resultsReleasedAt
    ? t('liveClass.lecturer.resultsReleasedBadge', {
        time: formatJakartaTime24(session.resultsReleasedAt),
      })
    : isCancelled
    ? t('liveClass.lecturer.cancelClassAlreadyReason')
    : !isCompleted
    ? t('liveClass.lecturer.releaseDisabledNotEnded')
    : null;

  const cancelDisabledReason = isCompleted
    ? t('liveClass.lecturer.cancelClassDisabledCompleted')
    : isCancelled
    ? t('liveClass.lecturer.cancelClassAlreadyReason')
    : null;

  const updatedTimeFormatted = formatJakartaClockSeconds(lastUpdatedAt).replace(/\./g, ':');

  // Read-only Student Mirror sub-view
  if (mirrorStudentId) {
    const mirrorStudent = students.find((s) => s.id === mirrorStudentId);
    const activeAttempt = session.attempts[mirrorStudentId];

    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5 overflow-x-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <BackButton
            fallback={{ view: 'course', courseId: course.id, tab: 'jadwal' }}
            variant="link"
            label={t('liveClass.lecturer.backToRoster')}
            onClick={() => setMirrorStudentId(null)}
          />

          <Select
            value={mirrorStudentId}
            onChange={(e) => openStudentMirror(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg text-[var(--text-ink)]"
          >
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {session.attempts[s.id]
                  ? t('liveClass.lecturer.mirrorOptionCheckedIn', { name: s.name, nim: s.nim })
                  : t('liveClass.lecturer.mirrorOptionNotJoined', { name: s.name, nim: s.nim })}
              </option>
            ))}
          </Select>
        </div>

        <div className="bg-[var(--semantic-warning-tint)] border border-[var(--semantic-warning)]/30 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-0.5 min-w-0">
            <p className="text-xs font-semibold text-[var(--semantic-warning)] inline-flex items-center gap-1.5">
              <Eye className="w-4 h-4" />
              {t('liveClass.lecturer.mirrorLabel')} {mirrorStudent?.name ?? ''} ({mirrorStudent?.nim})
            </p>
            <p className="text-xs text-[var(--text-ink-2)]">
              {t('liveClass.lecturer.mirrorHint', { name: mirrorStudent?.name ?? '' })}
            </p>
          </div>

          {activeAttempt && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onGradeAttempt(mirrorStudentId, Number(scoreDraft) || 0, feedbackDraft);
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="number"
                min={0}
                max={totalPoints}
                value={scoreDraft}
                onChange={(e) => setScoreDraft(e.target.value)}
                className="w-20 px-2.5 py-1.5 text-xs font-mono-tabular bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg text-[var(--text-ink)]"
              />
              <input
                type="text"
                value={feedbackDraft}
                onChange={(e) => setFeedbackDraft(e.target.value)}
                placeholder={t('liveClass.lecturer.feedbackPlaceholder')}
                className="w-56 max-w-full px-2.5 py-1.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-lg text-[var(--text-ink)]"
              />
              <button
                type="submit"
                className="px-3.5 py-1.5 text-xs font-medium bg-[var(--control-dark)] text-[var(--on-control-dark)] hover:bg-[var(--control-dark-hover)] rounded-lg whitespace-nowrap"
              >
                {t('liveClass.lecturer.saveFeedback')}
              </button>
            </form>
          )}
        </div>

        <div className="space-y-5">
          {groups.map((group) => {
            const multi = group.elements.length > 1;
            const rows = groupElementsIntoRows(group.elements).map((row) => (
              <div
                key={row.id}
                className={
                  row.isTwoCol
                    ? 'grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch'
                    : 'grid grid-cols-1 gap-4'
                }
              >
                {row.items.map(({ element: el }) => (
                  <ActivityElementRenderer
                    key={el.id}
                    element={el}
                    index={session.elements.findIndex((candidate) => candidate.id === el.id)}
                    value={activeAttempt?.answers[el.id]}
                    readOnly
                    showResults={session.status === 'completed'}
                    activityShowIndonesianSubtitle={showSubtitles}
                    showPlannedTime={showPlannedTime}
                  />
                ))}
              </div>
            ));
            if (!multi) return <React.Fragment key={group.id}>{rows}</React.Fragment>;
            return (
              <section
                key={group.id}
                className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-4"
              >
                <h3 className="text-sm font-semibold text-[var(--text-ink)]">
                  <span className="font-mono-tabular text-[var(--text-ink-3)] mr-2">
                    {String(group.index + 1).padStart(2, '0')}
                  </span>
                  {group.title}
                </h3>
                <div className="space-y-4">{rows}</div>
              </section>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-5 overflow-x-hidden">
      {/* Top nav row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackButton
          fallback={{ view: 'course', courseId: course.id, tab: 'jadwal' }}
          variant="link"
        />

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)] cursor-pointer">
            <input
              type="checkbox"
              checked={showSubtitles}
              onChange={(e) => setShowSubtitles(e.target.checked)}
              className="rounded text-[var(--brand-text)]"
            />
            <span>{t('liveClass.lecturer.subtitleToggleLabel')}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)] cursor-pointer">
            <input
              type="checkbox"
              checked={showPlannedTime}
              onChange={(e) => setShowPlannedTime(e.target.checked)}
              className="rounded text-[var(--brand-text)]"
            />
            <span>{t('liveClass.lecturer.plannedTimeToggleLabel')}</span>
          </label>
          <button
            type="button"
            onClick={onEditInBuilder}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-ink-2)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] rounded-lg whitespace-nowrap"
          >
            <Pencil className="w-3.5 h-3.5" />
            {t('liveClass.lecturer.editInBuilder')}
          </button>
        </div>
      </div>

      {/* Header card */}
      <header className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusPillMeta.cls}`}
              >
                {statusPillMeta.dot && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-success)]" />
                )}
                {statusPillMeta.label}
              </span>
              <span className="text-xs text-[var(--text-ink-3)]">
                {course.code} · {formatJakartaDateShort(session.scheduledDate, localeKey)}
              </span>
            </div>
            <h1 className="text-xl font-bold text-[var(--text-ink)] break-words">
              {session.title}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-ink-2)]">
              <span>{t('liveClass.lecturer.joinWindowLabel', { range: windowInfo.joinRangeText })}</span>
              <span className="font-semibold text-[var(--text-ink)] tabular-nums inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                {t('liveClass.lecturer.presentSummary', {
                  present: presentCount,
                  total: students.length,
                })}
              </span>
            </div>
          </div>

          {/* Live Jakarta clock + Updated/Refresh control */}
          <div className="flex flex-col sm:items-end gap-1.5 shrink-0 self-start">
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
              <Clock className="w-4 h-4 text-[var(--brand-text)]" />
              <span className="font-mono-tabular text-sm font-semibold text-[var(--text-ink)]">
                {formatJakartaClockSeconds(now)} {t('liveClass.lecturer.liveClockLabel')}
              </span>
            </div>
            <div className="inline-flex items-center gap-2 text-[11px] text-[var(--text-ink-3)]">
              <span className="font-mono-tabular">
                {t('liveClass.lecturer.updatedAt', { time: updatedTimeFormatted })}
              </span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => void triggerRefresh()}
                disabled={refreshing}
                className="inline-flex items-center gap-1 font-medium text-[var(--brand-text)] hover:underline disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${refreshing ? 'animate-spin' : ''}`} />
                {refreshing ? t('liveClass.lecturer.refreshing') : t('liveClass.lecturer.refresh')}
              </button>
            </div>
          </div>
        </div>

        {/* Toolbar (every disabled button has a one-line reason right next to it) */}
        <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-start gap-3">
          {/* Tandai semua hadir */}
          <div className="inline-flex flex-col gap-1">
            <button
              type="button"
              disabled={!canMarkAllPresent}
              onClick={() => void handleMarkAllPresent()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              {t('liveClass.lecturer.markAllPresent')}
            </button>
            {students.length === 0 && (
              <span className="text-[11px] text-[var(--text-ink-3)]">
                {t('liveClass.lecturer.rosterEmpty')}
              </span>
            )}
            {isCancelled && students.length > 0 && (
              <span className="text-[11px] text-[var(--text-ink-3)]">
                {t('liveClass.lecturer.cancelClassAlreadyReason')}
              </span>
            )}
          </div>

          {/* Akhiri kelas */}
          <div className="inline-flex flex-col gap-1">
            <button
              type="button"
              disabled={!canEndClass}
              onClick={() => setEndConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-[var(--control-dark)] text-[var(--on-control-dark)] hover:bg-[var(--control-dark-hover)] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <StopCircle className="w-3.5 h-3.5" />
              {t('liveClass.lecturer.endClass')}
            </button>
            {endDisabledReason && (
              <span className="text-[11px] text-[var(--text-ink-3)]">{endDisabledReason}</span>
            )}
          </div>

          {/* Rilis hasil */}
          <div className="inline-flex flex-col gap-1">
            <button
              type="button"
              disabled={!canReleaseResults}
              onClick={() => setReleaseConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-[var(--brand-action)] text-white hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              {t('liveClass.lecturer.releaseResults')}
            </button>
            {releaseStatusText && (
              <span
                className={`text-[11px] ${
                  isReleased ? 'text-[var(--semantic-success)] font-medium' : 'text-[var(--text-ink-3)]'
                }`}
              >
                {releaseStatusText}
              </span>
            )}
          </div>

          {/* Batalkan kelas */}
          <div className="inline-flex flex-col gap-1">
            <button
              type="button"
              disabled={!canCancelClass}
              onClick={() => setCancelConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[var(--semantic-danger)]/35 text-[var(--semantic-danger)] bg-[var(--bg-surface)] hover:bg-[var(--semantic-danger-tint)] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <XCircle className="w-3.5 h-3.5" />
              {t('liveClass.lecturer.cancelClass')}
            </button>
            {cancelDisabledReason && (
              <span className="text-[11px] text-[var(--text-ink-3)]">{cancelDisabledReason}</span>
            )}
          </div>

          {/* Unduh rekap (CSV) */}
          <div className="inline-flex flex-col gap-1 sm:ml-auto">
            <button
              type="button"
              disabled={students.length === 0}
              onClick={handleDownloadCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-45 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {t('liveClass.lecturer.downloadCsv')}
            </button>
            {students.length === 0 && (
              <span className="text-[11px] text-[var(--text-ink-3)]">
                {t('liveClass.lecturer.rosterEmpty')}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Tabs: Peserta | Per kegiatan */}
      <div className="inline-flex items-center gap-1 p-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl">
        <button
          type="button"
          onClick={() => setActiveTab('roster')}
          className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors ${
            activeTab === 'roster'
              ? 'text-[var(--on-control-dark)]'
              : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
          }`}
        >
          {activeTab === 'roster' && (
            <SlidingTabIndicator
              layoutId="live-lecturer-monitor-tab"
              className="rounded-lg bg-[var(--control-dark)]"
            />
          )}
          <span className="relative z-10 inline-flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            {t('liveClass.lecturer.tabRoster', { count: students.length })}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('per_activity')}
          className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg transition-colors ${
            activeTab === 'per_activity'
              ? 'text-[var(--on-control-dark)]'
              : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
          }`}
        >
          {activeTab === 'per_activity' && (
            <SlidingTabIndicator
              layoutId="live-lecturer-monitor-tab"
              className="rounded-lg bg-[var(--control-dark)]"
            />
          )}
          <span className="relative z-10 inline-flex items-center gap-1.5">
            <BarChart3 className="w-3.5 h-3.5" />
            {t('liveClass.lecturer.tabPerActivity', { count: groups.length })}
          </span>
        </button>
      </div>

      {/* Tab content */}
      {activeTab === 'roster' ? (
        rosterRows.length === 0 ? (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-10 text-center text-sm text-[var(--text-ink-3)]">
            {t('liveClass.lecturer.rosterEmpty')}
          </div>
        ) : (
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[700px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)] bg-[var(--bg-canvas)]">
                  <th className="sticky left-0 z-10 bg-[var(--bg-canvas)] py-3 pl-4 pr-3 min-w-[165px] shadow-[1px_0_0_var(--border-subtle)]">
                    {t('liveClass.lecturer.colStudent')}
                  </th>
                  <th className="py-3 px-2.5">{t('liveClass.lecturer.colStatus')}</th>
                  <th className="py-3 px-2.5">{t('liveClass.lecturer.colCheckIn')}</th>
                  <th className="py-3 px-2.5">{t('liveClass.lecturer.colLastSeen')}</th>
                  <th className="py-3 px-2.5">{t('liveClass.lecturer.colProgress')}</th>
                  <th className="py-3 px-2.5">{t('liveClass.lecturer.colSubmission')}</th>
                  <th className="py-3 px-2.5">{t('liveClass.lecturer.colScore')}</th>
                  <th className="py-3 pl-2.5 pr-4 text-right">{t('liveClass.lecturer.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
                {rosterRows.map(({ student, attempt, badge, doneCount }) => {
                  const totalActs = progressGroups.length;
                  const pct = totalActs > 0 ? Math.round((doneCount / totalActs) * 100) : 0;
                  const selectValue =
                    linkedAttendance?.records[student.id] ??
                    (badge !== 'not_checked_in' ? badge : '');

                  return (
                    <tr
                      key={student.id}
                      className="group hover:bg-[var(--bg-canvas)]/60 transition-colors"
                    >
                      <td className="sticky left-0 z-10 bg-[var(--bg-surface)] group-hover:bg-[var(--bg-canvas)] py-3 pl-4 pr-3 min-w-[165px] max-w-[220px] shadow-[1px_0_0_var(--border-subtle)] transition-colors">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-[11px] font-semibold flex items-center justify-center shrink-0">
                            {student.initials}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-medium text-[var(--text-ink)] truncate">
                              {student.name}
                            </p>
                            <p className="font-mono-tabular text-[11px] text-[var(--text-ink-3)] truncate">
                              {student.nim}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-2.5">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap ${attendanceChipClass(badge)}`}
                        >
                          {attendanceBadgeLabel[badge]}
                        </span>
                      </td>

                      <td className="py-3 px-2.5 font-mono-tabular text-[var(--text-ink-2)] whitespace-nowrap">
                        {attempt ? formatJakartaTime24(attempt.checkedInAt) : '—'}
                      </td>

                      <td className="py-3 px-2.5 font-mono-tabular text-[var(--text-ink-2)] whitespace-nowrap">
                        {attempt ? formatJakartaTime24(attempt.lastSavedAt) : '—'}
                      </td>

                      <td className="py-3 px-2.5 min-w-[115px]">
                        <div className="space-y-1">
                          <span className="font-mono-tabular text-[11px] text-[var(--text-ink-2)] whitespace-nowrap">
                            {t('liveClass.lecturer.progressOf', {
                              done: doneCount,
                              total: totalActs,
                            })}
                          </span>
                          <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--brand-action)] transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-2.5 whitespace-nowrap">
                        {!attempt ? (
                          <span className="text-[var(--text-ink-3)]">
                            {t('liveClass.lecturer.stateNotStarted')}
                          </span>
                        ) : attempt.submittedAt ? (
                          <span className="font-medium text-[var(--semantic-success)]">
                            {t('liveClass.lecturer.stateSubmitted')}
                          </span>
                        ) : (
                          <span className="font-medium text-[var(--text-ink-2)]">
                            {t('liveClass.lecturer.stateSaved')}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-2.5 font-mono-tabular font-semibold text-[var(--text-ink)] whitespace-nowrap">
                        {attempt?.score !== undefined
                          ? `${formatNumber(attempt.score)} / ${formatNumber(totalPoints)}`
                          : '—'}
                      </td>

                      <td className="py-3 pl-2.5 pr-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={!attempt}
                            title={!attempt ? t('liveClass.lecturer.attendanceNotCheckedIn') : undefined}
                            onClick={() => openStudentMirror(student.id)}
                            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-medium text-[var(--brand-text)] bg-[var(--brand-tint)] hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {t('liveClass.lecturer.viewAnswers')}
                          </button>

                          <Select
                            aria-label={t('liveClass.lecturer.setAttendanceAria', {
                              name: student.name,
                            })}
                            disabled={attendanceBusy || isCancelled}
                            value={selectValue}
                            onChange={(e) => {
                              const val = e.target.value as AttendanceStatus;
                              if (val) {
                                void handleSingleAttendanceChange(student.id, val);
                              }
                            }}
                            className="px-2 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink-2)] disabled:opacity-50"
                          >
                            <option value="">{t('liveClass.lecturer.attendanceNotCheckedIn')}</option>
                            {ATTENDANCE_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {attendanceBadgeLabel[opt]}
                              </option>
                            ))}
                          </Select>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : groupedRows.length === 0 ? (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl p-10 text-center text-sm text-[var(--text-ink-3)]">
          {t('liveClass.lecturer.activitiesEmpty')}
        </div>
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[600px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)] bg-[var(--bg-canvas)]">
                <th className="py-3 px-4">{t('liveClass.lecturer.perActivityColActivity')}</th>
                <th className="py-3 px-3">{t('liveClass.lecturer.perActivityColType')}</th>
                <th className="py-3 px-3">{t('liveClass.lecturer.perActivityColFinished')}</th>
                <th className="py-3 px-4 text-right">{t('liveClass.lecturer.perActivityColAvg')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
              {groupedRows.map((row) => {
                const multi = row.elementRows.length > 1;
                const expanded = expandedActivityIds.has(row.group.id);
                const pct =
                  row.totalStudents > 0
                    ? Math.round((row.completedCount / row.totalStudents) * 100)
                    : 0;
                return (
                  <React.Fragment key={row.group.id}>
                    <tr className="hover:bg-[var(--bg-canvas)]/60">
                      <td className="py-3.5 px-4">
                        <div className="flex items-start gap-2">
                          {multi ? (
                            <button
                              type="button"
                              onClick={() => toggleActivityExpanded(row.group.id)}
                              aria-expanded={expanded}
                              aria-label={t(
                                expanded
                                  ? 'liveClass.lecturer.collapseActivityAria'
                                  : 'liveClass.lecturer.expandActivityAria',
                                { title: row.group.title }
                              )}
                              className="mt-0.5 p-0.5 rounded text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] shrink-0"
                            >
                              {expanded ? (
                                <ChevronDown className="w-4 h-4" />
                              ) : (
                                <ChevronRight className="w-4 h-4" />
                              )}
                            </button>
                          ) : (
                            <span className="w-5 shrink-0" aria-hidden="true" />
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[var(--text-ink)]">
                              <span className="font-mono-tabular text-xs text-[var(--text-ink-3)] mr-2">
                                {String(row.index + 1).padStart(2, '0')}
                              </span>
                              {row.group.title}
                            </p>
                            {multi && (
                              <p className="text-[11px] text-[var(--text-ink-3)] font-mono-tabular mt-0.5">
                                {t('liveClass.focus.elementsCount', { count: row.elementRows.length })}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]">
                          {t(
                            row.required
                              ? 'liveClass.focus.requiredPill'
                              : 'liveClass.focus.optionalPill'
                          )}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 min-w-[180px]">
                        <div className="space-y-1">
                          <span className="font-mono-tabular text-[var(--text-ink-2)]">
                            {t('liveClass.lecturer.perActivityFinishedCount', {
                              done: row.completedCount,
                              total: row.totalStudents,
                            })}
                          </span>
                          <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--semantic-success)]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-[var(--text-ink)] whitespace-nowrap">
                        {row.maxPoints <= 0 ? (
                          t('liveClass.lecturer.perActivityNoScore')
                        ) : row.awaitingGrading ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium font-sans border bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30">
                            {t('liveClass.lecturer.perActivityAwaitingGrading')}
                          </span>
                        ) : row.averageScore !== null ? (
                          `${formatNumber(row.averageScore)} / ${formatNumber(row.maxPoints)}`
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>

                    {multi &&
                      expanded &&
                      row.elementRows.map((elRow) => {
                        const elPct =
                          elRow.totalStudents > 0
                            ? Math.round((elRow.completedCount / elRow.totalStudents) * 100)
                            : 0;
                        return (
                          <tr
                            key={elRow.element.id}
                            data-activity-element-row={elRow.element.id}
                            className="bg-[var(--bg-canvas)]/50"
                          >
                            <td className="py-2.5 pl-11 pr-4">
                              <p className="text-xs text-[var(--text-ink-2)]">{elRow.element.title}</p>
                            </td>
                            <td className="py-2.5 px-3">
                              <span className="text-[11px] text-[var(--text-ink-3)]">
                                {t(
                                  elRow.required
                                    ? 'liveClass.focus.requiredPill'
                                    : 'liveClass.focus.optionalPill'
                                )}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 min-w-[180px]">
                              <div className="space-y-1">
                                <span className="font-mono-tabular text-[11px] text-[var(--text-ink-3)]">
                                  {t('liveClass.lecturer.perActivityFinishedCount', {
                                    done: elRow.completedCount,
                                    total: elRow.totalStudents,
                                  })}
                                </span>
                                <div className="h-1 w-full rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-[var(--semantic-success)]/70"
                                    style={{ width: `${elPct}%` }}
                                  />
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono-tabular text-xs text-[var(--text-ink-2)] whitespace-nowrap">
                              {elRow.maxPoints <= 0 ? (
                                t('liveClass.lecturer.perActivityNoScore')
                              ) : elRow.awaitingGrading ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium font-sans border bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border-[var(--semantic-warning)]/30">
                                  {t('liveClass.lecturer.perActivityAwaitingGrading')}
                                </span>
                              ) : elRow.averageScore !== null ? (
                                `${formatNumber(elRow.averageScore)} / ${formatNumber(elRow.maxPoints)}`
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>
                        );
                      })}

                    {multi && expanded && (
                      <tr className="bg-[var(--bg-canvas)]/50">
                        <td
                          colSpan={3}
                          className="py-2 pl-11 pr-4 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]"
                        >
                          {t('liveClass.lecturer.activitySubtotalRow')}
                        </td>
                        <td className="py-2 px-4 text-right font-mono-tabular text-xs font-semibold text-[var(--text-ink)] whitespace-nowrap">
                          {row.maxPoints <= 0
                            ? '—'
                            : row.averageScore !== null
                            ? `${formatNumber(row.averageScore)} / ${formatNumber(row.maxPoints)}`
                            : '—'}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Confirm dialog for "Akhiri kelas" */}
      <ConfirmDialog
        open={endConfirmOpen}
        title={t('liveClass.lecturer.endClassConfirmTitle')}
        itemName={session.title}
        description={t('liveClass.lecturer.endClassConfirmDesc')}
        confirmLabel={t('liveClass.lecturer.endClass')}
        destructive={false}
        busy={endingClass}
        onCancel={() => setEndConfirmOpen(false)}
        onConfirm={handleConfirmEndClass}
      />

      {/* Confirm dialog for "Rilis hasil" */}
      <ConfirmDialog
        open={releaseConfirmOpen}
        title={t('liveClass.lecturer.releaseConfirmTitle')}
        itemName={session.title}
        description={t('liveClass.lecturer.releaseConfirmDesc')}
        confirmLabel={t('liveClass.lecturer.releaseResults')}
        destructive={false}
        busy={releasingResults}
        onCancel={() => setReleaseConfirmOpen(false)}
        onConfirm={handleConfirmReleaseResults}
      />

      {/* Confirm dialog for "Batalkan kelas" */}
      <ConfirmDialog
        open={cancelConfirmOpen}
        title={t('liveClass.lecturer.cancelClassConfirmTitle')}
        itemName={session.title}
        description={t('liveClass.lecturer.cancelClassConfirmDesc')}
        confirmLabel={t('liveClass.lecturer.cancelClass')}
        destructive={true}
        busy={cancellingClass}
        onCancel={() => setCancelConfirmOpen(false)}
        onConfirm={handleConfirmCancelClass}
      />
    </div>
  );
};
