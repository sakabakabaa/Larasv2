import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardCheck,
  FileText,
  GraduationCap,
  Plus,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { useT } from '../i18n';
import { AssignmentCategory, type BatchAiJob } from '../types/lms';
import { api } from '../data/api';
import {
  getEffectiveScore,
  getStudentAssignmentStatus,
} from '../utils/formatters';
import { isInteractiveAssignment } from '../shared/interactiveAssignment';
import { GradingQueueView } from './GradingQueueView';
import { BatchPreGradeModal } from './grading/BatchPreGradeModal';
import { TugasList, type TugasListItem } from './TugasList';
import { daysUntil } from '../shared/tugasList';
import { GlobalGradesView } from './GlobalGradesView';
import {
  ErrorState,
  ForbiddenState,
  LoadingSkeleton,
  SkeletonAvatar,
  SkeletonBentoCard,
  SkeletonBlock,
  SkeletonRegion,
  SkeletonText,
} from './states';
import { AnimatedModal, CountBadgePop, SlidingTabIndicator } from './motion';
import { DateField, Select, TimeField } from './ui/controls';

interface TugasViewProps {
  initialTab?: 'semua' | 'perlu_dinilai' | 'nilai';
  initialCourseId?: string;
  initialAssignmentId?: string;
  initialSubmissionId?: string;
}

export const TugasView: React.FC<TugasViewProps> = ({
  initialTab = 'semua',
  initialCourseId,
  initialAssignmentId,
  initialSubmissionId,
}) => {
  const {
    role,
    courses,
    assignments,
    submissions,
    getCourseById,
    getStudentSubmission,
    getNeedsGradingQueue,
    addAssignment,
    navigate,
    route,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
    unseenAssignmentNotificationIds,
  } = useLMS();
  const t = useT();

  const [activeTab, setActiveTab] = useState<'semua' | 'perlu_dinilai' | 'nilai'>(
    role === 'dosen' && initialTab === 'perlu_dinilai'
      ? 'perlu_dinilai'
      : role === 'mahasiswa' && initialTab === 'nilai'
      ? 'nilai'
      : 'semua'
  );
  const [courseFilter, setCourseFilter] = useState<string>(initialCourseId ?? 'all');

  // Quick Create Assignment modal for dosen
  const [createOpen, setCreateOpen] = useState(false);
  const [targetCourseId, setTargetCourseId] = useState<string>(
    initialCourseId ?? courses[0]?.id ?? 'data-101'
  );
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<AssignmentCategory>('Assignments');
  const [dueDate, setDueDate] = useState(() => api.schedule.getTodayIso());
  const [dueTime, setDueTime] = useState('23:59');
  const [points, setPoints] = useState(100);
  const [brief, setBrief] = useState('');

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

  // Re-sync the tab and class filter on every navigation to this view, including
  // clicking "Tugas" in the sidebar while a different tab is open. Depending on
  // `route` (a new object per navigation) instead of the initial* props means the
  // sidebar always lands on the default list, not the last tab the user left open.
  useEffect(() => {
    setActiveTab(
      role === 'dosen' && initialTab === 'perlu_dinilai'
        ? 'perlu_dinilai'
        : role === 'mahasiswa' && initialTab === 'nilai'
        ? 'nilai'
        : 'semua'
    );
    setCourseFilter(initialCourseId ?? 'all');
    if (initialCourseId) setTargetCourseId(initialCourseId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, role]);

  const queueTotal = getNeedsGradingQueue(
    courseFilter === 'all' ? undefined : courseFilter
  ).length;

  const todayIso = api.schedule.getTodayIso();

  const listItems = useMemo<TugasListItem[]>(() => {
    return assignments.map((asg) => {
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
      };

      if (role === 'dosen') {
        const needsGrading = getNeedsGradingQueue(asg.courseId, asg.id).length;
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
          activeBatchStatus: activeBatchesByAssignment[asg.id]?.status ?? null,
          attention: needsGrading > 0,
          done: needsGrading === 0 && asg.dueDate < todayIso,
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
  }, [assignments, role, submissions, todayIso, getCourseById, getStudentSubmission, getNeedsGradingQueue, activeBatchesByAssignment, unseenAssignmentNotificationIds, t]);

  const handleCreateAssignment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !targetCourseId) return;
    const created = await addAssignment(targetCourseId, {
      title: title.trim(),
      category,
      dueDate,
      dueTime,
      points,
      allowedAttempts: 2,
      brief: brief.trim() || 'Selesaikan tugas sesuai panduan di kelas.',
      instructions: [],
      criteria: [
        { title: 'Ketepatan Konsep', maxPoints: Math.round(points * 0.5) },
        { title: 'Analisis & Kejelasan', maxPoints: points - Math.round(points * 0.5) },
      ],
    });
    if (!created) return;
    setCreateOpen(false);
    setTitle('');
    setBrief('');
    navigate({ view: 'assignment', courseId: created.courseId, assignmentId: created.id });
  };

  if (role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  const isGradingStudio = activeTab === 'perlu_dinilai' && role === 'dosen';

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
            <div
              role="tablist"
              aria-label={t('tugas.viewAria')}
              className="inline-flex items-center gap-1 p-1 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'semua'}
                onClick={() => setActiveTab('semua')}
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

              {role === 'dosen' ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'perlu_dinilai'}
                  onClick={() => setActiveTab('perlu_dinilai')}
                  className={`relative inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeTab === 'perlu_dinilai'
                      ? 'text-white'
                      : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {activeTab === 'perlu_dinilai' && (
                    <SlidingTabIndicator
                      layoutId="tugas-view-tab"
                      className="bg-[var(--brand-action)] rounded-xl"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    <span>{t('tugas.group.needsGrading')}</span>
                    {queueTotal > 0 && (
                      <CountBadgePop
                        count={queueTotal}
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono-tabular font-bold ${
                          activeTab === 'perlu_dinilai'
                            ? 'bg-white/20 text-white'
                            : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                        }`}
                      >
                        {queueTotal}
                      </CountBadgePop>
                    )}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'nilai'}
                  onClick={() => setActiveTab('nilai')}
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
              )}
            </div>

            {role === 'dosen' && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs sm:text-sm font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white shadow-[0_8px_20px_rgba(179,38,30,0.24)] transition-all whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{t('tugas.newButton')}</span>
              </button>
            )}
          </div>
        </header>
      )}

      {isGradingStudio ? (
        workspaceLoading && assignments.length === 0 ? (
          <SkeletonRegion label={t('tugas.loadingQueue')} minHeightClass="min-h-[420px]">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <SkeletonBentoCard className="lg:col-span-4 p-4 space-y-2.5">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-[var(--border-subtle)] p-3 flex items-center gap-3"
                  >
                    <SkeletonAvatar size="sm" />
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <SkeletonBlock className="h-3.5 w-32" rounded="md" />
                      <SkeletonBlock className="h-3 w-24" tone="subtle" rounded="md" />
                    </div>
                  </div>
                ))}
              </SkeletonBentoCard>
              <SkeletonBentoCard className="lg:col-span-8 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <SkeletonBlock className="h-5 w-52" rounded="md" />
                  <SkeletonBlock className="h-8 w-24" rounded="xl" />
                </div>
                <SkeletonBlock className="h-44 w-full" rounded="xl" />
                <SkeletonText lines={3} />
              </SkeletonBentoCard>
            </div>
          </SkeletonRegion>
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
            onSelectAllAssignments={() => setActiveTab('semua')}
          />
        )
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
            navigate({ view: 'assignment', courseId: item.courseId, assignmentId: item.id })
          }
          onCreate={role === 'dosen' ? () => setCreateOpen(true) : undefined}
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
        />
      )}

      {/* Quick Create Assignment Modal (Dosen) */}
      <AnimatedModal
        open={createOpen && role === 'dosen'}
        onBackdropClick={() => setCreateOpen(false)}
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl max-w-lg w-full p-6 shadow-2xl"
        ariaLabel={t('tugas.createNew')}
      >
          <form onSubmit={handleCreateAssignment} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[var(--text-ink)]">{t('tugas.createNew')}</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label={t('tugas.closeDialogAria')}
                className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  {t('tugas.form.course')}
                </label>
                <Select
                  value={targetCourseId}
                  onChange={(e) => setTargetCourseId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)]"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.title}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  {t('tugas.form.category')}
                </label>
                <Select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as AssignmentCategory)}
                  className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)]"
                >
                  <option value="Assignments">{t('courseAsg.category.assignments')}</option>
                  <option value="Labs">{t('courseAsg.category.labs')}</option>
                  <option value="Quizzes">{t('courseAsg.category.quizzes')}</option>
                  <option value="Exams">{t('tugas.form.categoryExams')}</option>
                </Select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('tugas.form.titleLabel')}
              </label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('tugas.form.titlePlaceholder')}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  {t('tugas.form.dueDate')}
                </label>
                <DateField
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular text-[var(--text-ink)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  {t('tugas.form.time')}
                </label>
                <TimeField
                  value={dueTime}
                  onChange={(e) => setDueTime(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular text-[var(--text-ink)]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                  {t('tugas.form.points')}
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={points}
                  onChange={(e) => setPoints(Number(e.target.value) || 100)}
                  className="w-full px-2.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular text-[var(--text-ink)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('tugas.form.brief')}
              </label>
              <textarea
                rows={3}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                placeholder={t('tugas.form.briefPlaceholder')}
                className="w-full px-3 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-full text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-full text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white"
              >
                {t('tugas.form.save')}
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
