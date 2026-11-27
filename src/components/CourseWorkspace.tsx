import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronLeft, ClipboardCheck, Sparkles } from 'lucide-react';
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
import { ErrorState, ForbiddenState, LoadingSkeleton, NotFoundState } from './states';
import { useT } from '../i18n';
import { SlidingTabIndicator } from './motion';

interface CourseWorkspaceProps {
  courseId: string;
  activeTab: CourseTab;
  openLessonId?: string;
  qaFocus?: boolean;
}

export const CourseWorkspace: React.FC<CourseWorkspaceProps> = ({
  courseId,
  activeTab,
  openLessonId,
  qaFocus,
}) => {
  const {
    role,
    lessons,
    submissions,
    liveSessions,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
    getCourseById,
    getCourseProgress,
    getCourseStudentAverage,
    getNeedsGradingQueue,
    navigate,
  } = useLMS();
  const t = useT();

  const [ringkasanSection, setRingkasanSection] = useState<'materi' | 'tugas' | 'qa'>(
    qaFocus ? 'qa' : 'materi'
  );

  useEffect(() => {
    if (qaFocus) {
      setRingkasanSection('qa');
    }
  }, [qaFocus]);

  const course = getCourseById(courseId);

  const courseLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.courseId === courseId)
        .sort((a, b) => a.week - b.week),
    [lessons, courseId]
  );

  const classAvg = useMemo(() => {
    const graded = submissions.filter(
      (s) => s.courseId === courseId && s.status === 'graded' && s.score !== undefined
    );
    if (graded.length === 0) return 86;
    const sum = graded.reduce((acc, s) => acc + (s.overrideScore ?? s.score ?? 0), 0);
    return Math.min(100, Math.round(sum / graded.length));
  }, [submissions, courseId]);

  const milestoneLessons = useMemo(() => courseLessons.slice(0, 6), [courseLessons]);
  const nodePositions = useMemo(() => {
    const count = Math.max(1, milestoneLessons.length);
    const waveY = [126, 78, 114, 62, 102, 54];
    return milestoneLessons.map((lesson, idx) => {
      const x = count === 1 ? 360 : 84 + (idx / (count - 1)) * 552;
      const y = waveY[idx % waveY.length];
      return { lesson, idx, x, y };
    });
  }, [milestoneLessons]);

  const svgCurvePath = useMemo(() => {
    if (nodePositions.length < 2) return '';
    let d = `M ${nodePositions[0].x} ${nodePositions[0].y}`;
    for (let i = 0; i < nodePositions.length - 1; i++) {
      const p0 = nodePositions[i];
      const p1 = nodePositions[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return d;
  }, [nodePositions]);

  if (role === 'admin') {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-8 pb-12">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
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
          secondaryAction={{ label: t('courseWs.backToCourses'), onClick: () => navigate({ view: 'kelas' }) }}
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
          onBack={() => navigate({ view: 'kelas' })}
        />
      </div>
    );
  }

  const prog = getCourseProgress(course.id);
  const queueCount = getNeedsGradingQueue(course.id).length;
  const liveCount = liveSessions.filter(
    (s) => s.courseId === course.id && s.status === 'live'
  ).length;
  const studentAvg = getCourseStudentAverage(course.id);
  const remainingLessons = courseLessons.filter((l) => !l.completed).length;

  // First incomplete lesson is the active pulsing amber node
  const currentLessonIdx = courseLessons.findIndex((l) => !l.completed);

  const visibleTabs = getCourseTabs(role).map((spec) => ({
    ...spec,
    badge: spec.id === 'jadwal' && liveCount > 0 ? liveCount : undefined,
  }));

  return (
    <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-5 pb-12 space-y-6">
      {/* 1. Minimal Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            onClick={() => navigate({ view: 'kelas' })}
            aria-label={t('courseWs.backToList')}
            className="w-11 h-11 rounded-full bg-[var(--bg-surface)] shadow-[0_8px_22px_rgba(15,23,42,0.08)] hover:shadow-[0_10px_26px_rgba(15,23,42,0.12)] flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] transition-all shrink-0"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div className="min-w-0">
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[var(--text-ink)] truncate leading-tight">
              {course.title}
            </h1>
            <p className="text-xs sm:text-sm font-medium text-[var(--text-ink-3)] truncate mt-0.5">
              {course.code} · {course.semester} · {course.meeting.room}
            </p>
          </div>
        </div>

        <div className="shrink-0">
          {role === 'dosen' ? (
            <button
              type="button"
              onClick={() => navigate({ view: 'tugas', tab: 'perlu_dinilai', courseId: course.id })}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs sm:text-sm font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white shadow-[0_10px_24px_rgba(37,99,235,0.28)] transition-all whitespace-nowrap"
            >
              <ClipboardCheck className="w-4 h-4 shrink-0" />
              <span>{t('courseWs.needsGrading', { count: queueCount })}</span>
            </button>
          ) : role === 'mahasiswa' ? (
            <button
              type="button"
              onClick={() => navigate({ view: 'latihan', courseId: course.id })}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs sm:text-sm font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white shadow-[0_10px_24px_rgba(37,99,235,0.28)] transition-all whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{t('courseWs.selfPractice')}</span>
            </button>
          ) : null}
        </div>
      </header>

      {/* 2. Interactive Lesson Milestone Path */}
      <section className="bento-card relative overflow-hidden p-5 sm:p-7">
        {/* Soft faded course cover backdrop */}
        <div className="pointer-events-none absolute inset-0">
          <img
            src={course.coverImage}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-[0.22] scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[var(--bg-surface)] via-[var(--bg-surface)]/80 to-[var(--bg-surface)]/45" />
          <div className="absolute inset-0 bg-gradient-to-t from-[var(--bg-surface)] via-transparent to-[var(--bg-surface)]/75" />
        </div>

        <div className="relative z-10 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-[var(--text-ink-3)]">{t('courseWs.learningPath')}</p>
              <h2 className="text-base sm:text-lg font-bold text-[var(--text-ink)] tracking-tight">
                {t('courseWs.milestones', { count: courseLessons.length })}
              </h2>
            </div>

            <div className="flex items-center gap-4 text-[11px] font-medium text-[var(--text-ink-3)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--semantic-success)]" />
                {t('courseWs.legendDone')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--semantic-warning)]" />
                {t('courseWs.legendCurrent')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--border-strong)]" />
                {t('courseWs.legendNext')}
              </span>
            </div>
          </div>

          {/* Interactive SVG Curved Path */}
          <div className="w-full overflow-x-auto no-scrollbar">
            <svg
              viewBox="0 0 720 180"
              className="w-full min-w-[540px] h-44 select-none"
              role="group"
              aria-label={t('courseWs.pathLabel')}
            >
              <defs>
                <linearGradient id="larasv2PathGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="var(--semantic-success)" />
                  <stop offset="55%" stopColor="var(--semantic-warning)" />
                  <stop offset="100%" stopColor="var(--border-strong)" />
                </linearGradient>
                <filter id="nodeGlow" x="-40%" y="-40%" width="180%" height="180%">
                  <feGaussianBlur stdDeviation="4" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {svgCurvePath && (
                <>
                  <path
                    d={svgCurvePath}
                    fill="none"
                    stroke="var(--bg-surface)"
                    strokeOpacity="0.85"
                    strokeWidth="8"
                    strokeLinecap="round"
                  />
                  <path
                    d={svgCurvePath}
                    fill="none"
                    stroke="url(#larasv2PathGrad)"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                    strokeDasharray="1 0"
                  />
                </>
              )}

              {nodePositions.map(({ lesson, idx, x, y }) => {
                const isDone = lesson.completed;
                const isCurrent =
                  !isDone && (idx === currentLessonIdx || (currentLessonIdx === -1 && idx === nodePositions.length - 1));
                const fill = isDone ? 'var(--semantic-success)' : isCurrent ? 'var(--semantic-warning)' : 'var(--text-ink-3)';
                const halo = isDone
                  ? 'var(--semantic-success-tint)'
                  : isCurrent
                  ? 'var(--semantic-warning-tint)'
                  : 'var(--bg-surface-3)';

                return (
                  <g
                    key={lesson.id}
                    transform={`translate(${x}, ${y})`}
                    onClick={() =>
                      navigate({
                        view: 'course',
                        courseId: course.id,
                        tab: 'ringkasan',
                        openLessonId: lesson.id,
                      })
                    }
                    className="cursor-pointer group"
                    role="button"
                    tabIndex={0}
                    aria-label={t('courseWs.nodeLabel', { week: lesson.week, title: lesson.title })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        navigate({
                          view: 'course',
                          courseId: course.id,
                          tab: 'ringkasan',
                          openLessonId: lesson.id,
                        });
                      }
                    }}
                  >
                    {/* Soft glow halo */}
                    <circle r={isCurrent ? 22 : 18} fill={halo} />
                    {/* Crisp surface outer node disc */}
                    <circle
                      r="14"
                      fill="var(--bg-surface)"
                      filter="url(#nodeGlow)"
                    />
                    {/* Status core dot */}
                    <circle r="7.5" fill={fill} />

                    {/* Label pill below/above node */}
                    <text
                      y={y < 85 ? -24 : 32}
                      textAnchor="middle"
                      className="fill-[var(--text-ink)] text-[11px] font-semibold"
                    >
                      {t('courseWs.week', { week: lesson.week })}
                    </text>
                    <text
                      y={y < 85 ? -10 : 46}
                      textAnchor="middle"
                      className="fill-[var(--text-ink-3)] text-[10px] font-medium"
                    >
                      {lesson.title.length > 20
                        ? `${lesson.title.slice(0, 19)}…`
                        : lesson.title}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Accessible quick-tap milestone strip */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
            {courseLessons.map((lesson, idx) => {
              const isCurrent = !lesson.completed && idx === currentLessonIdx;
              return (
                <button
                  key={lesson.id}
                  type="button"
                  onClick={() =>
                    navigate({
                      view: 'course',
                      courseId: course.id,
                      tab: 'ringkasan',
                      openLessonId: lesson.id,
                    })
                  }
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                    lesson.completed
                      ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)] hover:bg-[var(--semantic-success-tint)]'
                      : isCurrent
                      ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] hover:bg-[var(--semantic-warning-tint)]'
                      : 'bg-[var(--bg-surface)]/90 text-[var(--text-ink-2)] hover:bg-[var(--bg-surface)] shadow-xs'
                  }`}
                >
                  {lesson.completed ? (
                    <Check className="w-3.5 h-3.5 text-[var(--semantic-success)]" />
                  ) : (
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isCurrent ? 'bg-[var(--semantic-warning)]' : 'bg-[var(--border-strong)]'
                      }`}
                    />
                  )}
                  <span>{t('courseWs.weekShort', { week: lesson.week })}</span>
                  <span className="max-w-[140px] truncate font-medium">
                    {lesson.title}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. 3-Column Floating Mini-Stat Tiles */}
      <section className="grid grid-cols-3 gap-3 sm:gap-5">
        <div className="bg-[var(--bg-surface)] rounded-[22px] px-4 py-4 sm:px-6 sm:py-5 shadow-[0_10px_28px_rgba(15,23,42,0.06)]">
          <p className="text-[11px] sm:text-xs font-medium text-[var(--text-ink-3)]">{t('courseWs.progress')}</p>
          <p className="mt-1 font-mono-tabular text-lg sm:text-2xl font-bold text-[var(--text-ink)]">
            {prog.percent}%
          </p>
        </div>

        <div className="bg-[var(--bg-surface)] rounded-[22px] px-4 py-4 sm:px-6 sm:py-5 shadow-[0_10px_28px_rgba(15,23,42,0.06)]">
          <p className="text-[11px] sm:text-xs font-medium text-[var(--text-ink-3)]">
            {role === 'dosen' ? t('courseWs.submissions') : t('courseWs.lessonsLeft')}
          </p>
          <p className="mt-1 font-mono-tabular text-lg sm:text-2xl font-bold text-[var(--text-ink)]">
            {role === 'dosen' ? t('courseWs.dueCount', { count: queueCount }) : t('courseWs.leftCount', { count: remainingLessons })}
          </p>
        </div>

        <div className="bg-[var(--bg-surface)] rounded-[22px] px-4 py-4 sm:px-6 sm:py-5 shadow-[0_10px_28px_rgba(15,23,42,0.06)]">
          <p className="text-[11px] sm:text-xs font-medium text-[var(--text-ink-3)]">
            {role === 'dosen' ? t('courseWs.classAvg') : t('courseWs.currentGrade')}
          </p>
          <p className="mt-1 font-mono-tabular text-lg sm:text-2xl font-bold text-[var(--text-ink)]">
            {role === 'dosen'
              ? `${classAvg}%`
              : studentAvg !== null
              ? `${studentAvg}%`
              : '-'}
          </p>
        </div>
      </section>

      {/* 4. Pill Tab Switcher */}
      <nav
        aria-label={t('courseWs.sectionsLabel')}
        className="flex items-center gap-2 overflow-x-auto no-scrollbar py-1"
      >
        {visibleTabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() =>
                navigate({ view: 'course', courseId: course.id, tab: tab.id })
              }
              aria-current={isActive ? 'page' : undefined}
              className={`relative tactile-press inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'text-white'
                  : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] shadow-[0_6px_18px_rgba(15,23,42,0.05)]'
              }`}
            >
              {isActive && (
                <SlidingTabIndicator
                  layoutId="course-workspace-tab"
                  className="bg-[var(--brand-action)] rounded-full shadow-[0_8px_20px_rgba(37,99,235,0.28)]"
                />
              )}
              <span className="relative z-10 inline-flex items-center gap-2">
                <span>{t(tab.labelKey)}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono-tabular font-bold ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                    }`}
                  >
                    LIVE
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </nav>

      {/* 5. Active Tab Body */}
      <div className="space-y-4">
        {activeTab === 'ringkasan' && (
          <>
            <div className="inline-flex items-center gap-1.5 p-1 rounded-full bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              {(
                [
                  { id: 'materi', labelKey: 'courseWs.sec.materi' },
                  { id: 'tugas', labelKey: 'courseWs.sec.tugas' },
                  { id: 'qa', labelKey: 'courseWs.sec.qa' },
                ] as const
              ).map((sec) => (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setRingkasanSection(sec.id)}
                  className={`relative px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    ringkasanSection === sec.id
                      ? 'text-[var(--brand-text)]'
                      : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  {ringkasanSection === sec.id && (
                    <SlidingTabIndicator
                      layoutId="course-ringkasan-subtab"
                      className="bg-[var(--brand-tint)] rounded-full"
                    />
                  )}
                  <span className="relative z-10">{t(sec.labelKey)}</span>
                </button>
              ))}
            </div>

            {ringkasanSection === 'materi' && (
              <CourseOverviewTab course={course} initialOpenLessonId={openLessonId} />
            )}
            {ringkasanSection === 'tugas' && <CourseAssignmentsTab course={course} />}
            {ringkasanSection === 'qa' && <CourseQATab course={course} />}
          </>
        )}
        {activeTab === 'jadwal' && (
          <div className="space-y-6">
            <CourseLiveTab course={course} />
            <CalendarView embedded filterCourseId={course.id} />
          </div>
        )}
        {activeTab === 'mahasiswa' && role === 'dosen' && <CourseRosterTab course={course} />}
        {activeTab === 'berkas' && <CourseFilesView filterCourseId={course.id} embedded />}
        {activeTab === 'nilai' && <CourseGradesTab course={course} />}
        {activeTab === 'audit' && role === 'dosen' && <CourseAuditTab course={course} />}
      </div>
    </div>
  );
};
