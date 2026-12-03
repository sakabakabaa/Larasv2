import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ClipboardCheck,
  FileText,
  GraduationCap,
  LayoutGrid,
  Plus,
  Radio,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useT } from '../i18n';
import type { BatchAiJob } from '../types/lms';
import { api } from '../data/api';
import {
  getEffectiveScore,
  getStudentAssignmentStatus,
} from '../utils/formatters';
import { defaultAssignmentDueDate } from '../shared/assignmentBuilder';
import { isInteractiveAssignment } from '../shared/interactiveAssignment';
import { supportsBatchPreGrade } from '../shared/batchPreGrading';
import { GradingQueueView } from './GradingQueueView';
import { BatchPreGradeModal } from './grading/BatchPreGradeModal';
import { TugasList, type TugasListItem } from './TugasList';
import { AssignmentActionsMenu } from './assignments/AssignmentActionsMenu';
import { daysUntil } from '../shared/tugasList';
import { resolvePenilaianReturnRoute, routeToPath } from '../shared/navigationHistory';
import { liveGradingRoute } from '../shared/navigation';
import {
  computeLiveSessionGradingStats,
  formatJakartaDateShort,
  summarizeLecturerLiveSessions,
} from '../shared/liveClassHelpers';
import { GlobalGradesView } from './GlobalGradesView';
import {
  ErrorState,
  ForbiddenState,
  LoadingSkeleton,
  LogoLoader,
} from './states';
import { AnimatedModal, CountBadgePop, SlidingTabIndicator } from './motion';
import { Select } from './ui/controls';
import { DESKTOP_ONLY_MIN_WIDTH } from './workspace/DesktopOnlyGate';
import { useWorkspaceMinWidth } from './workspace/tokens';

interface TugasViewProps {
  initialTab?: 'semua' | 'perlu_dinilai' | 'live_class' | 'nilai';
  initialCourseId?: string;
  initialAssignmentId?: string;
  initialSubmissionId?: string;
  initialAction?: 'create';
  returnTo?: string;
}

export const TugasView: React.FC<TugasViewProps> = ({
  initialTab = 'semua',
  initialCourseId,
  initialAssignmentId,
  initialSubmissionId,
  initialAction,
  returnTo,
}) => {
  const {
    role,
    courses,
    assignments,
    submissions,
    liveSessions,
    getCourseById,
    getStudentSubmission,
    getNeedsGradingQueue,
    addAssignment,
    navigate,
    route,
    pushToast,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
    unseenAssignmentNotificationIds,
  } = useLMS();
  const t = useT();
  const builderFits = useWorkspaceMinWidth(DESKTOP_ONLY_MIN_WIDTH);

  const [activeTab, setActiveTab] = useState<'semua' | 'perlu_dinilai' | 'live_class' | 'nilai'>(
    role === 'dosen' && initialTab === 'perlu_dinilai'
      ? 'perlu_dinilai'
      : role === 'dosen' && initialTab === 'live_class'
      ? 'live_class'
      : role === 'mahasiswa' && initialTab === 'nilai'
      ? 'nilai'
      : 'semua'
  );
  const [courseFilter, setCourseFilter] = useState<string>(initialCourseId ?? 'all');

  // 1-step Select Course modal when creating a new assignment from "All Courses"
  const [coursePickerOpen, setCoursePickerOpen] = useState(false);
  const [targetCourseId, setTargetCourseId] = useState<string>(
    initialCourseId ?? courses[0]?.id ?? ''
  );
  const [creatingDraft, setCreatingDraft] = useState(false);

  // Batch AI pre-grading state for Needs Grading overview
  const [activeBatchesByAssignment, setActiveBatchesByAssignment] = useState<
    Record<string, BatchAiJob>
  >({});
  const [preGradeTarget, setPreGradeTarget] = useState<{
    courseId: string;
    assignmentId: string;
    title: string;
  } | null>(null);

  useEffect(() => {
    if (role !== 'dosen') return;
    let cancelled = false;
    api.batchPreGrade.listAll().then((res) => {
      if (cancelled || !res.ok) return;
      const map: Record<string, BatchAiJob> = {};
      for (const batch of res.data.batches) {
        if (!map[batch.assignmentId]) {
          map[batch.assignmentId] = batch;
        }
      }
      setActiveBatchesByAssignment(map);
    });
    return () => {
      cancelled = true;
    };
  }, [role, activeTab]);

  const createDraftAndOpenBuilder = useCallback(
    async (selectedCourseId: string) => {
      if (creatingDraft || !selectedCourseId) return;
      if (!builderFits) {
        pushToast(t('courseAsg.createDesktopOnly'), 'info');
        return;
      }
      setCreatingDraft(true);
      try {
        const courseCount = assignments.filter((a) => a.courseId === selectedCourseId).length;
        const created = await addAssignment(selectedCourseId, {
          title: t('courseAsg.untitledDraftTitle', { n: courseCount + 1 }),
          category: 'Assignments',
          dueDate: defaultAssignmentDueDate(),
          dueTime: '23:59',
          points: 100,
          allowedAttempts: 2,
          published: false,
          brief: '',
          instructions: [],
          criteria: [],
          elements: [],
        });
        if (!created) return;
        setCoursePickerOpen(false);
        navigate({
          view: 'builder',
          courseId: created.courseId,
          targetType: 'assignment',
          targetId: created.id,
        });
      } finally {
        setCreatingDraft(false);
      }
    },
    [creatingDraft, builderFits, pushToast, t, assignments, addAssignment, navigate]
  );

  const handleStartNewAssignment = useCallback(
    (explicitCourseId?: string) => {
      if (!builderFits) {
        pushToast(t('courseAsg.createDesktopOnly'), 'info');
        return;
      }
      const preferred =
        explicitCourseId ??
        (courseFilter !== 'all' ? courseFilter : courses.length === 1 ? courses[0].id : undefined);
      if (preferred) {
        void createDraftAndOpenBuilder(preferred);
        return;
      }
      if (courses.length === 0) return;
      setTargetCourseId((prev) =>
        courses.some((c) => c.id === prev) ? prev : courses[0].id
      );
      setCoursePickerOpen(true);
    },
    [builderFits, pushToast, t, courseFilter, courses, createDraftAndOpenBuilder]
  );

  // Re-sync the tab and class filter on every navigation to this view, including
  // clicking "Tugas" in the sidebar while a different tab is open.
  useEffect(() => {
    setActiveTab(
      role === 'dosen' && initialTab === 'perlu_dinilai'
        ? 'perlu_dinilai'
        : role === 'dosen' && initialTab === 'live_class'
        ? 'live_class'
        : role === 'mahasiswa' && initialTab === 'nilai'
        ? 'nilai'
        : 'semua'
    );
    setCourseFilter(initialCourseId ?? 'all');
    if (initialCourseId) setTargetCourseId(initialCourseId);
    if (role === 'dosen' && initialAction === 'create') {
      navigate(
        {
          view: 'tugas',
          tab: 'semua',
          ...(initialCourseId ? { courseId: initialCourseId } : {}),
        },
        { replace: true }
      );
      handleStartNewAssignment(initialCourseId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, role]);

  // Assignment-only grading queue count (live sessions have their own dedicated grading page).
  const queueTotal = getNeedsGradingQueue(
    courseFilter === 'all' ? undefined : courseFilter
  ).length;

  const filteredLiveSessions = useMemo(() => {
    if (role !== 'dosen') return [];
    return liveSessions
      .filter((s) => courseFilter === 'all' || s.courseId === courseFilter)
      .slice()
      .sort((a, b) => {
        const dateCmp = (b.scheduledDate ?? '').localeCompare(a.scheduledDate ?? '');
        if (dateCmp !== 0) return dateCmp;
        return (b.startTime ?? '').localeCompare(a.startTime ?? '');
      });
  }, [role, liveSessions, courseFilter]);

  const liveGradingSummary = useMemo(
    () => (role === 'dosen' ? summarizeLecturerLiveSessions(filteredLiveSessions) : null),
    [role, filteredLiveSessions]
  );
  const liveAttentionBadge =
    (liveGradingSummary?.needsReviewTotal ?? 0) + (liveGradingSummary?.awaitingReleaseTotal ?? 0);

  const todayIso = api.schedule.getTodayIso();

  const visibleAssignments = useMemo(
    () => (role === 'mahasiswa' ? assignments.filter((a) => a.published) : assignments),
    [assignments, role]
  );

  const listItems = useMemo<TugasListItem[]>(() => {
    return visibleAssignments.map((asg) => {
      const course = getCourseById(asg.courseId);
      const base = {
        id: asg.id,
        courseId: asg.courseId,
        courseCode: course?.code ?? asg.courseId,
        accentColor: course?.accentColor,
        title: asg.title,
        category: asg.category,
        dueDate: asg.dueDate,
        dueTime: asg.dueTime,
        points: asg.points,
        published: asg.published,
      };

      if (role === 'dosen') {
        const needsGrading = asg.published ? getNeedsGradingQueue(asg.courseId, asg.id).length : 0;
        const submitted = submissions.filter(
          (s) =>
            s.assignmentId === asg.id && (s.status === 'submitted' || s.status === 'graded')
        ).length;
        return {
          ...base,
          needsGrading,
          submitted,
          enrolled: Math.max(course?.enrolledCount ?? 0, submitted),
          isInteractive: isInteractiveAssignment(asg),
          canPreGrade: asg.published && supportsBatchPreGrade(asg),
          activeBatchStatus: activeBatchesByAssignment[asg.id]?.status ?? null,
          attention: !asg.published || needsGrading > 0,
          done: asg.published && needsGrading === 0 && asg.dueDate < todayIso,
        };
      }

      const sub = getStudentSubmission(asg.id);
      const status = getStudentAssignmentStatus(asg, sub);
      const effectiveScore = sub?.released ? getEffectiveScore(sub) : undefined;
      const isHiddenGraded = Boolean(sub?.status === 'graded' && !sub.released);
      const done = sub?.status === 'submitted' || sub?.status === 'graded';
      return {
        ...base,
        needsGrading: 0,
        submitted: 0,
        enrolled: 0,
        attention: !done && daysUntil(todayIso, asg.dueDate) <= 1,
        done,
        statusLabel: status.label,
        statusTone: status.tone,
        hasUnseenGrade: unseenAssignmentNotificationIds.has(asg.id),
        scoreLabel:
          effectiveScore !== undefined
            ? `${effectiveScore}/${asg.points}`
            : isHiddenGraded
            ? t('courseGrades.awaitingRelease')
            : t('tugas.points', { points: asg.points }),
      };
    });
  }, [
    visibleAssignments,
    role,
    submissions,
    todayIso,
    getCourseById,
    getStudentSubmission,
    getNeedsGradingQueue,
    activeBatchesByAssignment,
    unseenAssignmentNotificationIds,
    t,
  ]);

  const handleConfirmCoursePicker = (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetCourseId) return;
    void createDraftAndOpenBuilder(targetCourseId);
  };

  const isGradingStudio = activeTab === 'perlu_dinilai' && role === 'dosen';
  const resolvedReturnRoute = resolvePenilaianReturnRoute(returnTo, role);

  if (role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  return (
    <div
      className={
        isGradingStudio
          ? 'w-full max-w-[1640px] mx-auto px-3 sm:px-6 pt-3 pb-4'
          : 'max-w-6xl mx-auto px-5 sm:px-8 pt-5 pb-12 space-y-6'
      }
    >
      {!isGradingStudio && (
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[var(--text-ink-3)]">
              {role === 'dosen' ? t('tugas.headerAll') : t('tugas.headerGrades')}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-ink)] mt-0.5">
              {t('tugas.title')}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {role === 'dosen' ? (
              <>
                <div
                  role="tablist"
                  aria-label={t('tugas.viewAria')}
                  className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'semua'}
                    onClick={() => {
                      setActiveTab('semua');
                      navigate(
                        {
                          view: 'tugas',
                          tab: 'semua',
                          ...(courseFilter !== 'all' ? { courseId: courseFilter } : {}),
                        },
                        { replace: true }
                      );
                    }}
                    className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                      activeTab === 'semua'
                        ? 'text-white'
                        : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {activeTab === 'semua' && (
                      <SlidingTabIndicator
                        layoutId="tugas-lecturer-segment"
                        className="bg-[var(--brand-action)] rounded-xl"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5" />
                      <span>{t('tugas.tabAll', { count: listItems.length })}</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'live_class'}
                    onClick={() => {
                      setActiveTab('live_class');
                      navigate(
                        {
                          view: 'tugas',
                          tab: 'live_class',
                          ...(courseFilter !== 'all' ? { courseId: courseFilter } : {}),
                        },
                        { replace: true }
                      );
                    }}
                    className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                      activeTab === 'live_class'
                        ? 'text-white'
                        : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    {activeTab === 'live_class' && (
                      <SlidingTabIndicator
                        layoutId="tugas-lecturer-segment"
                        className="bg-[var(--brand-action)] rounded-xl"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <Radio className="w-3.5 h-3.5" />
                      <span>{t('tugas.tabLiveClass')}</span>
                      {liveAttentionBadge > 0 && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono-tabular font-bold leading-none ${
                            activeTab === 'live_class'
                              ? 'bg-white/20 text-white'
                              : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                          }`}
                        >
                          {liveAttentionBadge}
                        </span>
                      )}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    navigate({
                      view: 'tugas',
                      tab: 'perlu_dinilai',
                      ...(courseFilter !== 'all' ? { courseId: courseFilter } : {}),
                    })
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-[var(--text-ink)] transition-colors whitespace-nowrap"
                >
                  <ClipboardCheck className="w-4 h-4 shrink-0" />
                  <span>{t('tugas.gradingStudioTitle')}</span>
                  {queueTotal > 0 && (
                    <CountBadgePop
                      count={queueTotal}
                      className="px-1.5 py-0.5 rounded-full text-[10px] font-mono-tabular font-bold bg-[var(--brand-tint)] text-[var(--brand-text)]"
                    >
                      {queueTotal}
                    </CountBadgePop>
                  )}
                </button>
                <button
                  type="button"
                  disabled={creatingDraft || courses.length === 0}
                  onClick={() => handleStartNewAssignment()}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white shadow-[0_8px_20px_rgba(179,38,30,0.24)] transition-all disabled:opacity-50 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>{t('tugas.newButton')}</span>
                </button>
              </>
            ) : (
              <div
                role="tablist"
                aria-label={t('tugas.viewAria')}
                className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'semua'}
                  onClick={() => {
                    setActiveTab('semua');
                    navigate(
                      {
                        view: 'tugas',
                        tab: 'semua',
                        ...(courseFilter !== 'all' ? { courseId: courseFilter } : {}),
                      },
                      { replace: true }
                    );
                  }}
                  className={`relative inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeTab === 'semua'
                      ? 'text-white'
                      : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {activeTab === 'semua' && (
                    <SlidingTabIndicator
                      layoutId="tugas-view-tab"
                      className="bg-[var(--brand-action)] rounded-xl"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    <span>{t('tugas.tabAll', { count: listItems.length })}</span>
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'nilai'}
                  onClick={() => {
                    setActiveTab('nilai');
                    navigate(
                      {
                        view: 'tugas',
                        tab: 'nilai',
                        ...(courseFilter !== 'all' ? { courseId: courseFilter } : {}),
                      },
                      { replace: true }
                    );
                  }}
                  className={`relative inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeTab === 'nilai'
                      ? 'text-white'
                      : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {activeTab === 'nilai' && (
                    <SlidingTabIndicator
                      layoutId="tugas-view-tab"
                      className="bg-[var(--brand-action)] rounded-xl"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <GraduationCap className="w-3.5 h-3.5" />
                    <span>{t('tugas.gradeSummary')}</span>
                  </span>
                </button>
              </div>
            )}
          </div>
        </header>
      )}

      {isGradingStudio ? (
        workspaceLoading && assignments.length === 0 ? (
          <LogoLoader embedded label={t('tugas.loadingQueue')} minHeightClass="min-h-[360px]" />
        ) : workspaceError && assignments.length === 0 ? (
          workspaceError.code === 'FORBIDDEN' ? (
            <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
          ) : (
            <ErrorState
              error={workspaceError}
              contextLabel={t('tugas.contextQueue')}
              onRetry={refreshWorkspace}
            />
          )
        ) : (
          <GradingQueueView
            initialCourseId={courseFilter === 'all' ? undefined : courseFilter}
            initialAssignmentId={initialAssignmentId}
            initialSubmissionId={initialSubmissionId}
            allAssignmentsCount={listItems.length}
            needsGradingCount={queueTotal}
            returnToLabel={resolvedReturnRoute ? t('tugas.backToPenilaian') : undefined}
            onReturnTo={resolvedReturnRoute ? () => navigate(resolvedReturnRoute) : undefined}
            onSelectAllAssignments={() =>
              navigate({
                view: 'tugas',
                tab: 'semua',
                ...(courseFilter !== 'all' ? { courseId: courseFilter } : {}),
              })
            }
          />
        )
      ) : activeTab === 'live_class' && role === 'dosen' ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[var(--text-ink-2)]">
              {t('tugas.liveClassSubtitle', {
                waitingRelease: liveGradingSummary?.awaitingReleaseTotal ?? 0,
                needsReview: liveGradingSummary?.needsReviewTotal ?? 0,
              })}
            </p>
            {courses.length > 1 && (
              <Select
                aria-label={t('tugas.form.course')}
                value={courseFilter}
                onChange={(e) => setCourseFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink)]"
              >
                <option value="all">{t('gradingQueue.filter.all')}</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.title}
                  </option>
                ))}
              </Select>
            )}
          </div>

          {filteredLiveSessions.length === 0 ? (
            <div className="bento-card p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[var(--text-ink)]">
                {t('tugas.liveClassEmptyTitle')}
              </p>
              <p className="text-xs text-[var(--text-ink-3)]">
                {t('tugas.liveClassEmptyDesc')}
              </p>
            </div>
          ) : (
            <div className="bento-card divide-y divide-[var(--border-subtle)] overflow-hidden">
              {filteredLiveSessions.map((session) => {
                const course = getCourseById(session.courseId);
                const stats = computeLiveSessionGradingStats(session);
                const isReleased = Boolean(session.resultsReleasedAt);
                const waitingRelease = stats.awaitingReleaseCount;
                const returnToPath = routeToPath({
                  view: 'tugas',
                  tab: 'live_class',
                  ...(courseFilter !== 'all' ? { courseId: courseFilter } : {}),
                });
                return (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() =>
                      navigate(
                        liveGradingRoute(session.courseId, session.id, {
                          returnTo: returnToPath,
                        })
                      )
                    }
                    className="w-full text-left px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--bg-surface-2)]/70 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-ink-3)]">
                        {course && (
                          <span className="font-mono-tabular font-semibold text-[var(--text-ink-2)]">
                            {course.code}
                          </span>
                        )}
                        <span>·</span>
                        <span className="font-mono-tabular">
                          {formatJakartaDateShort(session.scheduledDate, 'id')}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-semibold ${
                            isReleased
                              ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                              : session.status === 'completed'
                              ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                              : session.status === 'live'
                              ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                              : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)]'
                          }`}
                        >
                          {isReleased
                            ? t('liveGrading.sessionStatus.released')
                            : session.status === 'completed'
                            ? t('liveGrading.sessionStatus.completed')
                            : session.status === 'live'
                            ? t('liveGrading.sessionStatus.live')
                            : t('liveGrading.sessionStatus.scheduled')}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[var(--text-ink)] truncate">
                        {session.title}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {stats.needsReviewCount > 0 && (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] font-mono-tabular">
                          {t('tugas.liveClassNeedsReviewChip', { count: stats.needsReviewCount })}
                        </span>
                      )}
                      {waitingRelease > 0 && (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] font-mono-tabular">
                          {t('tugas.liveClassWaitingReleaseChip', { count: waitingRelease })}
                        </span>
                      )}
                      <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] font-mono-tabular">
                        {t('tugas.liveClassSubmittedChip', { count: stats.submittedCount })}
                      </span>
                      <ArrowRight className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      ) : activeTab === 'nilai' && role === 'mahasiswa' ? (
        <GlobalGradesView />
      ) : workspaceLoading && assignments.length === 0 ? (
        <LoadingSkeleton variant="table" count={6} label={t('tugas.loadingList')} />
      ) : workspaceError && assignments.length === 0 ? (
        workspaceError.code === 'FORBIDDEN' ? (
          <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
        ) : (
          <ErrorState
            error={workspaceError}
            contextLabel={t('tugas.contextList')}
            onRetry={refreshWorkspace}
          />
        )
      ) : (
        <TugasList
          items={listItems}
          role={role === 'dosen' ? 'dosen' : 'mahasiswa'}
          courses={courses.map((c) => ({ id: c.id, code: c.code }))}
          courseFilter={courseFilter}
          onCourseFilterChange={setCourseFilter}
          todayIso={todayIso}
          onOpen={(item) =>
            role === 'dosen' && item.published === false
              ? navigate({
                  view: 'builder',
                  courseId: item.courseId,
                  targetType: 'assignment',
                  targetId: item.id,
                })
              : navigate({ view: 'assignment', courseId: item.courseId, assignmentId: item.id })
          }
          onCreate={role === 'dosen' && courses.length > 0 ? () => handleStartNewAssignment() : undefined}
          onPreGrade={
            role === 'dosen'
              ? (item) =>
                  setPreGradeTarget({
                    courseId: item.courseId,
                    assignmentId: item.id,
                    title: item.title,
                  })
              : undefined
          }
          renderRowActions={
            role === 'dosen'
              ? (item) => {
                  const asg = assignments.find((a) => a.id === item.id);
                  if (!asg) return null;
                  const subCount = submissions.filter((s) => s.assignmentId === asg.id).length;
                  return (
                    <AssignmentActionsMenu
                      assignment={asg}
                      submissionCount={subCount}
                      variant="row"
                    />
                  );
                }
              : undefined
          }
        />
      )}

      {/* 1-Step Select Course Modal -> Create Draft -> Visual Builder */}
      <AnimatedModal
        open={coursePickerOpen && role === 'dosen'}
        onBackdropClick={() => !creatingDraft && setCoursePickerOpen(false)}
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl max-w-md w-full p-6 shadow-2xl"
        ariaLabel={t('tugas.selectCourseTitle')}
      >
        <form onSubmit={handleConfirmCoursePicker} className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[var(--text-ink)]">
              {t('tugas.selectCourseTitle')}
            </h2>
            <button
              type="button"
              disabled={creatingDraft}
              onClick={() => setCoursePickerOpen(false)}
              aria-label={t('tugas.closeDialogAria')}
              className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1.5">
              {t('tugas.form.course')}
            </label>
            <Select
              value={targetCourseId}
              onChange={(e) => setTargetCourseId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)]"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={creatingDraft}
              onClick={() => setCoursePickerOpen(false)}
              className="px-4 py-2 rounded-full text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={creatingDraft || !targetCourseId}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white disabled:opacity-50"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              {t('tugas.openBuilderBtn')}
            </button>
          </div>
        </form>
      </AnimatedModal>

      {/* Batch AI Pre-Grading Modal from Needs Grading overview */}
      {preGradeTarget && (
        <BatchPreGradeModal
          open={Boolean(preGradeTarget)}
          courseId={preGradeTarget.courseId}
          assignmentId={preGradeTarget.assignmentId}
          assignmentTitle={preGradeTarget.title}
          onClose={() => setPreGradeTarget(null)}
          onStarted={(batch) => {
            setActiveBatchesByAssignment((prev) => ({
              ...prev,
              [batch.assignmentId]: batch,
            }));
          }}
        />
      )}
    </div>
  );
};
