import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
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
import { LiveClassList, buildLiveClassListItems } from './LiveClassList';
import { countTaskStudents } from '../shared/taskClass';
import { AssignmentActionsMenu } from './assignments/AssignmentActionsMenu';
import { daysUntil } from '../shared/tugasList';
import { getOpenRevisionRequest } from '../shared/submissionRevisions';
import { resolvePenilaianReturnRoute, routeToPath } from '../shared/navigationHistory';
import { liveGradingRoute } from '../shared/navigation';
import { summarizeLecturerLiveSessions } from '../shared/liveClassHelpers';
import { GlobalGradesView } from './GlobalGradesView';
import {
  ErrorState,
  ForbiddenState,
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
    courseSectionsByCourse,
    studentSectionsByCourse,
    assignments,
    submissions,
    liveSessions,
    getCourseById,
    getStudentSubmission,
    getNeedsGradingQueue,
    addAssignment,
    deleteLiveSession,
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

  const liveListItems = useMemo(
    () =>
      role === 'dosen'
        ? buildLiveClassListItems({
            sessions: liveSessions,
            getCourseById,
            sectionsByCourse: courseSectionsByCourse,
          })
        : [],
    [role, liveSessions, getCourseById, courseSectionsByCourse]
  );

  const liveGradingSummary = useMemo(
    () =>
      role === 'dosen'
        ? summarizeLecturerLiveSessions(
            liveSessions.filter((s) => courseFilter === 'all' || s.courseId === courseFilter)
          )
        : null,
    [role, liveSessions, courseFilter]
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
          className: (courseSectionsByCourse[asg.courseId] ?? []).find((s) => s.id === asg.sectionId)?.name,
          enrolled: Math.max(
            countTaskStudents(asg, course?.enrolledCount ?? 0, studentSectionsByCourse[asg.courseId]),
            submitted
          ),
          isInteractive: isInteractiveAssignment(asg),
          canPreGrade: asg.published && supportsBatchPreGrade(asg),
          activeBatchStatus: activeBatchesByAssignment[asg.id]?.status ?? null,
          attention: !asg.published || needsGrading > 0,
          done: asg.published && needsGrading === 0 && asg.dueDate < todayIso,
        };
      }

      const sub = getStudentSubmission(asg.id);
      const status = getStudentAssignmentStatus(asg, sub);
      const hasOpenRevision = Boolean(sub && getOpenRevisionRequest(sub));
      const effectiveScore = sub?.released ? getEffectiveScore(sub) : undefined;
      const isHiddenGraded = Boolean(sub?.status === 'graded' && !sub.released);
      const done = (sub?.status === 'submitted' || sub?.status === 'graded') && !hasOpenRevision;
      return {
        ...base,
        needsGrading: 0,
        submitted: 0,
        enrolled: 0,
        attention: hasOpenRevision || (!done && daysUntil(todayIso, asg.dueDate) <= 1),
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
    courseSectionsByCourse,
    studentSectionsByCourse,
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
          : 'max-w-6xl mx-auto px-4 sm:px-8 pt-4 lg:pt-5 pb-12 space-y-4 lg:space-y-6'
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

          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0 sm:flex-wrap pb-0.5 sm:pb-0">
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
          <LogoLoader skeleton="list" label={t('tugas.loadingQueue')} />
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
        <LiveClassList
          items={liveListItems}
          courses={courses.map((c) => ({ id: c.id, code: c.code }))}
          courseFilter={courseFilter}
          onCourseFilterChange={setCourseFilter}
          onOpenGrading={(item) =>
            navigate(
              liveGradingRoute(item.courseId, item.id, {
                returnTo: routeToPath({
                  view: 'tugas',
                  tab: 'live_class',
                  ...(courseFilter !== 'all' ? { courseId: courseFilter } : {}),
                }),
              })
            )
          }
          onOpenSession={(item) =>
            navigate({ view: 'live_class', courseId: item.courseId, sessionId: item.id })
          }
          onOpenBuilder={(item) =>
            navigate({
              view: 'builder',
              courseId: item.courseId,
              targetType: 'live_class',
              targetId: item.id,
            })
          }
          onDeleteSession={(item) => deleteLiveSession(item.id)}
        />
      ) : activeTab === 'nilai' && role === 'mahasiswa' ? (
        <GlobalGradesView />
      ) : workspaceLoading && assignments.length === 0 ? (
        <LogoLoader skeleton="list" label={t('tugas.loadingList')} />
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
          courses={courses.map((c) => ({ id: c.id, code: c.code, accentColor: c.accentColor }))}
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
