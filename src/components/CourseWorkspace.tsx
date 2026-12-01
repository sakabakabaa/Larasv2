import React, { useMemo, useState } from 'react';
import {
  ClipboardCheck,
  Image as ImageIcon,
  Play,
  Plus,
  Radio,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { CourseTab, getCourseTabs } from '../shared/navigation';
import { CourseOverviewTab } from './CourseOverviewTab';
import { CourseLiveTab } from './CourseLiveTab';
import { CourseAssignmentsTab } from './CourseAssignmentsTab';
import { CourseGradesTab } from './CourseGradesTab';
import { CourseRosterTab } from './CourseRosterTab';
import { CourseFilesView } from './CourseFilesView';
import { CourseQATab } from './CourseQATab';
import { CourseAuditTab } from './CourseAuditTab';
import { CalendarView } from './CalendarView';
import { CourseAiLimitsModal } from './course/CourseAiLimitsModal';
import { CourseThumbnailModal } from './course/CourseThumbnailModal';
import { ErrorState, ForbiddenState, LoadingSkeleton, NotFoundState } from './states';
import { useI18n } from '../i18n';
import { SlidingTabIndicator } from './motion';
import { BackButton } from './ui/BackButton';
import { resolveCoursePrimaryAction } from '../shared/courseWorkspaceHelpers';
import { computeLiveSessionWindow } from '../shared/liveClassHelpers';

interface CourseWorkspaceProps {
  courseId: string;
  activeTab: CourseTab;
  qaFocus?: boolean;
  rosterSubTab?: 'roster' | 'attendance' | 'enrollment';
}

export const CourseWorkspace: React.FC<CourseWorkspaceProps> = ({
  courseId,
  activeTab,
  rosterSubTab,
}) => {
  const {
    role,
    lessons,
    assignments,
    submissions,
    liveSessions,
    currentStudent,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
    getCourseById,
    getCourseProgress,
    getCourseStudentAverage,
    getNeedsGradingQueue,
    navigate,
    goBack,
  } = useLMS();
  const { t, locale } = useI18n();
  const displayLocale: 'id' | 'en' = locale === 'en' ? 'en' : 'id';

  const [aiLimitsOpen, setAiLimitsOpen] = useState(false);
  const [thumbnailOpen, setThumbnailOpen] = useState(false);
  const [addLessonSignal, setAddLessonSignal] = useState(0);

  const course = getCourseById(courseId);

  const courseLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.courseId === courseId)
        .sort((a, b) => a.week - b.week),
    [lessons, courseId]
  );

  const courseLiveSessions = useMemo(
    () => liveSessions.filter((s) => s.courseId === courseId),
    [liveSessions, courseId]
  );

  const classAvg = useMemo(() => {
    const graded = submissions.filter(
      (s) => s.courseId === courseId && s.status === 'graded' && s.score !== undefined
    );
    if (graded.length === 0) return 86;
    const sum = graded.reduce((acc, s) => acc + (s.overrideScore ?? s.score ?? 0), 0);
    return Math.min(100, Math.round(sum / graded.length));
  }, [submissions, courseId]);

  const studentPendingAssignmentsCount = useMemo(() => {
    if (role !== 'mahasiswa') return 0;
    const published = assignments.filter((a) => a.courseId === courseId && a.published);
    return published.filter((asg) => {
      const sub = submissions.find(
        (s) => s.assignmentId === asg.id && s.studentId === currentStudent.id
      );
      return !sub || (sub.status !== 'submitted' && sub.status !== 'graded');
    }).length;
  }, [role, assignments, submissions, courseId, currentStudent.id]);

  if (role === 'admin') {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-8 pb-12">
        <ForbiddenState onBack={() => goBack({ view: 'beranda' })} />
      </div>
    );
  }

  if (workspaceLoading && !course) {
    return (
      <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-5 pb-12">
        <LoadingSkeleton variant="detail" label={t('courseWs.loading')} />
      </div>
    );
  }

  if (workspaceError && !course) {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-8 pb-12">
        <ErrorState
          error={workspaceError}
          contextLabel={t('courseWs.contextLabel')}
          onRetry={refreshWorkspace}
          secondaryAction={{
            label: t('courseWs.backToCourses'),
            onClick: () => goBack({ view: 'kelas' }),
          }}
        />
      </div>
    );
  }

  if (!course) {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-8 pb-12">
        <NotFoundState
          title={t('courseWs.notFound')}
          description={t('courseWs.notFoundDesc')}
          actionLabel={t('courseWs.backToCourses')}
          onBack={() => goBack({ view: 'kelas' })}
        />
      </div>
    );
  }

  const prog = getCourseProgress(course.id);
  const queueCount = getNeedsGradingQueue(course.id).length;
  const liveCount = courseLiveSessions.filter(
    (s) => computeLiveSessionWindow(s, new Date(), displayLocale).classWindowOpen
  ).length;
  const studentAvg = getCourseStudentAverage(course.id);
  const remainingLessons = courseLessons.filter((l) => !l.completed).length;

  const primaryAction = resolveCoursePrimaryAction({
    role,
    lessons: courseLessons,
    liveSessions: courseLiveSessions,
    needsGradingCount: queueCount,
    locale: displayLocale,
  });

  const handlePrimaryAction = () => {
    switch (primaryAction.kind) {
      case 'join_live':
      case 'monitor_live':
        navigate({
          view: 'live_class',
          courseId: course.id,
          sessionId: primaryAction.sessionId,
        });
        break;
      case 'continue_lesson':
        navigate({
          view: 'lesson',
          courseId: course.id,
          lessonId: primaryAction.lessonId,
        });
        break;
      case 'practice':
        navigate({ view: 'latihan', courseId: course.id });
        break;
      case 'grade_queue':
        navigate({ view: 'tugas', tab: 'perlu_dinilai', courseId: course.id });
        break;
      case 'add_lesson':
        if (activeTab !== 'materi') {
          navigate({ view: 'course', courseId: course.id, tab: 'materi' });
        }
        setAddLessonSignal((n) => n + 1);
        break;
    }
  };

  const tugasBadgeCount = role === 'dosen' ? queueCount : studentPendingAssignmentsCount;

  const visibleTabs = getCourseTabs(role).map((spec) => ({
    ...spec,
    liveBadge: spec.id === 'jadwal' && liveCount > 0,
    countBadge: spec.id === 'tugas' && tugasBadgeCount > 0 ? tugasBadgeCount : undefined,
  }));

  return (
    <div className="max-w-6xl w-full min-w-0 mx-auto px-4 sm:px-8 pt-4 pb-12 space-y-4">
      {/* 1. Slim Course Header with Inline Tabular Stats & Contextual Next-Up CTA */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <BackButton
            fallback={{ view: 'kelas' }}
            variant="icon"
            className="mt-0.5 sm:mt-0"
          />

          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-ink)] truncate leading-tight">
              {course.title}
            </h1>

            {/* Single-line inline course metadata + tabular stats (zero floating pills) */}
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-ink-3)]">
              <span className="font-semibold text-[var(--text-ink-2)]">{course.code}</span>
              <span>·</span>
              <span>{course.semester}</span>

              {role === 'mahasiswa' ? (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[var(--text-ink-2)]">
                    <span className="w-12 h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden inline-block align-middle">
                      <span
                        className="block h-full rounded-full bg-[var(--brand-action)]"
                        style={{ width: `${prog.percent}%` }}
                      />
                    </span>
                    <span>{t('courseWs.statDone', { percent: prog.percent })}</span>
                  </span>
                  <span>·</span>
                  <span className="font-mono-tabular">
                    {remainingLessons > 0
                      ? t('courseWs.leftCount', { count: remainingLessons })
                      : t('courseWs.statAllDone')}
                  </span>
                  {studentAvg !== null && (
                    <>
                      <span>·</span>
                      <span className="font-mono-tabular font-semibold text-[var(--text-ink-2)]">
                        {t('courseWs.statGrade', { score: studentAvg })}
                      </span>
                    </>
                  )}
                </>
              ) : (
                <>
                  <span>·</span>
                  <span className="font-mono-tabular">
                    {t('courseWs.statStudents', { count: course.enrolledCount })}
                  </span>
                  <span>·</span>
                  <span className="font-mono-tabular font-semibold text-[var(--text-ink-2)]">
                    {t('courseWs.statAvg', { score: classAvg })}
                  </span>
                  {queueCount > 0 && (
                    <>
                      <span>·</span>
                      <span className="font-mono-tabular font-semibold text-[var(--semantic-warning)]">
                        {t('courseWs.statToGrade', { count: queueCount })}
                      </span>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right Contextual Actions */}
        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full sm:shrink-0">
          {role === 'dosen' && (
            <>
              <button
                type="button"
                onClick={() => navigate({ view: 'rps', courseId: course.id })}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{t('courseWs.rpsButton')}</span>
              </button>
              <button
                type="button"
                onClick={() => setThumbnailOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors whitespace-nowrap"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>{t('courseThumbnail.button')}</span>
              </button>
              <button
                type="button"
                onClick={() => setAiLimitsOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t('courseWs.aiButton')}</span>
              </button>
            </>
          )}

          {role === 'mahasiswa' && primaryAction.kind !== 'practice' && (
            <button
              type="button"
              onClick={() => navigate({ view: 'latihan', courseId: course.id })}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t('courseWs.selfPractice')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handlePrimaryAction}
            className={`inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap flex-1 sm:flex-initial ${
              primaryAction.kind === 'join_live' || primaryAction.kind === 'monitor_live'
                ? 'bg-[var(--semantic-success-solid)] hover:bg-[var(--semantic-success-solid-hover)] text-[var(--on-success-solid)]'
                : 'bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white'
            }`}
          >
            {(primaryAction.kind === 'join_live' || primaryAction.kind === 'monitor_live') && (
              <Radio className="w-4 h-4 shrink-0" />
            )}
            {primaryAction.kind === 'continue_lesson' && <Play className="w-3.5 h-3.5 shrink-0" />}
            {primaryAction.kind === 'practice' && <Sparkles className="w-3.5 h-3.5 shrink-0" />}
            {primaryAction.kind === 'grade_queue' && (
              <ClipboardCheck className="w-4 h-4 shrink-0" />
            )}
            {primaryAction.kind === 'add_lesson' && <Plus className="w-4 h-4 shrink-0" />}
            <span>
              {primaryAction.kind === 'join_live'
                ? t('courseWs.ctaJoinLive')
                : primaryAction.kind === 'monitor_live'
                ? t('courseWs.ctaMonitorLive')
                : primaryAction.kind === 'continue_lesson'
                ? t('courseWs.ctaContinueWeek', { week: primaryAction.week })
                : primaryAction.kind === 'practice'
                ? t('courseWs.selfPractice')
                : primaryAction.kind === 'grade_queue'
                ? t('courseWs.ctaGradeCount', { count: primaryAction.count })
                : t('courseOv.addLesson')}
            </span>
          </button>
        </div>
      </header>

      {/* 2. Single-Row Flattened Tab Bar */}
      <nav
        aria-label={t('courseWs.sectionsLabel')}
        className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full min-w-0 border-b border-[var(--border-subtle)]"
      >
        {visibleTabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => navigate({ view: 'course', courseId: course.id, tab: tab.id })}
              aria-current={isActive ? 'page' : undefined}
              className={`relative px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                isActive
                  ? 'text-[var(--brand-text)]'
                  : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
              }`}
            >
              <span>{t(tab.labelKey)}</span>
              {tab.countBadge !== undefined && (
                <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-ink-3)]">
                  {tab.countBadge}
                </span>
              )}
              {tab.liveBadge && (
                <span className="inline-flex items-center gap-1 text-[10px] font-mono-tabular font-bold text-[var(--semantic-success)]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-success)] animate-pulse" />
                  LIVE
                </span>
              )}
              {isActive && (
                <span className="pointer-events-none absolute inset-x-2 bottom-0 h-[2px]">
                  <SlidingTabIndicator
                    layoutId="course-workspace-tab"
                    className="rounded-full bg-[var(--brand-action)]"
                  />
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* 3. Active Tab Body */}
      <div className="min-w-0 max-w-full">
        {activeTab === 'materi' && (
          <CourseOverviewTab
            course={course}
            addLessonSignal={addLessonSignal}
          />
        )}
        {activeTab === 'tugas' && <CourseAssignmentsTab course={course} />}
        {activeTab === 'jadwal' && (
          <div className="space-y-6">
            <CourseLiveTab course={course} />
            <CalendarView embedded filterCourseId={course.id} />
          </div>
        )}
        {activeTab === 'diskusi' && <CourseQATab course={course} />}
        {activeTab === 'mahasiswa' && role === 'dosen' && (
          <CourseRosterTab course={course} initialSubTab={rosterSubTab} />
        )}
        {activeTab === 'berkas' && <CourseFilesView filterCourseId={course.id} embedded />}
        {activeTab === 'nilai' && <CourseGradesTab course={course} />}
        {activeTab === 'audit' && role === 'dosen' && <CourseAuditTab course={course} />}
      </div>

      {role === 'dosen' && (
        <>
          <CourseAiLimitsModal
            course={course}
            open={aiLimitsOpen}
            onClose={() => setAiLimitsOpen(false)}
          />
          <CourseThumbnailModal
            course={course}
            open={thumbnailOpen}
            onClose={() => setThumbnailOpen(false)}
          />
        </>
      )}
    </div>
  );
};
