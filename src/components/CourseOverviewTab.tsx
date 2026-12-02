import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  ClipboardList,
  Clock,
  FileText,
  LayoutGrid,
  Megaphone,
  PlayCircle,
  Plus,
  Presentation,
  Radio,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course, CourseSection, LessonType } from '../types/lms';
import { useI18n } from '../i18n';
import { AnimatedAccordion } from './motion';
import { DESKTOP_ONLY_MIN_WIDTH } from './workspace/DesktopOnlyGate';
import { useWorkspaceMinWidth } from './workspace/tokens';
import {
  buildCourseActionStrip,
  getDefaultExpandedWeeks,
  groupLessonsByWeek,
  groupLiveSessionsByWeek,
} from '../shared/courseWorkspaceHelpers';
import { formatJakartaDateShort, formatJakartaTime24 } from '../shared/liveClassHelpers';
import {
  formatCompactScheduleLabel,
  formatCourseScheduleLabel,
  hasConfiguredMeeting,
} from '../shared/calendarLayout';
import { CourseAnnouncementsModal } from './course/CourseAnnouncementsModal';
import { LessonPlanModal } from './course/LessonPlanModal';
import { ScheduleLiveClassForm } from './course/ScheduleLiveClassForm';
import { LiveSessionRow } from './course/LiveSessionRow';
import { WeeklyScheduleModal } from './course/WeeklyScheduleModal';
import { useCourseSections } from './course/useCourseSections';
import { useStudentClasses } from './course/useStudentClasses';

interface CourseOverviewTabProps {
  course: Course;
  addLessonSignal?: number;
}

export const CourseOverviewTab: React.FC<CourseOverviewTabProps> = ({
  course,
  addLessonSignal = 0,
}) => {
  const {
    role,
    lessons,
    assignments,
    submissions,
    liveSessions,
    announcements,
    currentStudent,
    authUser,
    toggleLessonComplete,
    addLesson,
    navigate,
    pushToast,
  } = useLMS();
  const { t, locale } = useI18n();
  const displayLocale: 'id' | 'en' = locale === 'en' ? 'en' : 'id';
  const { sections: classSections, setListing: setClassSectionsListing } = useCourseSections(
    course.id,
    role === 'dosen'
  );
  const studentClasses = useStudentClasses(course.id, role === 'dosen');
  const [scheduleLiveOpen, setScheduleLiveOpen] = useState(false);
  const [weeklyScheduleOpen, setWeeklyScheduleOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const courseLessons = useMemo(
    () =>
      lessons
        .filter((l) => l.courseId === course.id)
        .sort((a, b) => a.week - b.week),
    [lessons, course.id]
  );

  const courseAssignments = useMemo(
    () => assignments.filter((a) => a.courseId === course.id),
    [assignments, course.id]
  );

  const courseSubmissions = useMemo(
    () => submissions.filter((s) => s.courseId === course.id),
    [submissions, course.id]
  );

  const courseLiveSessions = useMemo(
    () => liveSessions.filter((s) => s.courseId === course.id),
    [liveSessions, course.id]
  );

  const courseAnnouncements = useMemo(
    () => announcements.filter((a) => a.courseId === course.id),
    [announcements, course.id]
  );

  const weeklyGroups = useMemo(
    () => groupLessonsByWeek(courseLessons, course.sections),
    [courseLessons, course.sections]
  );

  const groupedLiveSessions = useMemo(
    () => groupLiveSessionsByWeek(courseLiveSessions, weeklyGroups),
    [courseLiveSessions, weeklyGroups]
  );

  const actionStrip = useMemo(
    () =>
      buildCourseActionStrip({
        role,
        liveSessions: courseLiveSessions,
        assignments: courseAssignments,
        submissions: courseSubmissions,
        currentStudentId: currentStudent.id,
        announcements: courseAnnouncements,
        now,
        locale: displayLocale,
      }),
    [
      role,
      courseLiveSessions,
      courseAssignments,
      courseSubmissions,
      currentStudent.id,
      courseAnnouncements,
      now,
      displayLocale,
    ]
  );

  const [expandedWeeks, setExpandedWeeks] = useState<Set<number>>(
    () => new Set(getDefaultExpandedWeeks(weeklyGroups))
  );
  const [lessonPlanTarget, setLessonPlanTarget] = useState<{
    section: CourseSection | null;
    week: number;
    title: string;
  } | null>(null);

  // Reset default expanded week and inline schedule form when switching courses
  useEffect(() => {
    setExpandedWeeks(new Set(getDefaultExpandedWeeks(weeklyGroups)));
    setScheduleLiveOpen(false);
    setWeeklyScheduleOpen(false);
  }, [course.id]);

  const weeklyScheduleSummary = useMemo(() => {
    const dayNames: Record<number, string> = {
      1: t('weeklySchedule.day.1'),
      2: t('weeklySchedule.day.2'),
      3: t('weeklySchedule.day.3'),
      4: t('weeklySchedule.day.4'),
      5: t('weeklySchedule.day.5'),
      6: t('weeklySchedule.day.6'),
      7: t('weeklySchedule.day.7'),
    };
    const credits = course.courseDetails?.credits;
    const creditsLabel =
      typeof credits === 'number' && Number.isFinite(credits)
        ? t('weeklySchedule.creditsUnit', { count: credits })
        : '';

    const hasAnyClassSchedule = classSections.some((sec) => hasConfiguredMeeting(sec.meeting));
    if (hasAnyClassSchedule) {
      const classParts: string[] = [];
      for (const sec of classSections) {
        const effective = hasConfiguredMeeting(sec.meeting)
          ? sec.meeting
          : hasConfiguredMeeting(course.meeting)
          ? course.meeting
          : null;
        if (!effective) continue;
        const compact = formatCompactScheduleLabel(effective, dayNames);
        if (!compact) continue;
        const room = typeof effective.room === 'string' ? effective.room.trim() : '';
        classParts.push(room ? `${sec.name}: ${compact} (${room})` : `${sec.name}: ${compact}`);
      }
      if (classParts.length > 0) {
        if (creditsLabel) classParts.push(creditsLabel);
        return classParts.join(' · ');
      }
    }

    const base = formatCourseScheduleLabel(course.meeting, dayNames);
    if (!base) return null;
    const parts = [base];
    const trimmedRoom = typeof course.meeting?.room === 'string' ? course.meeting.room.trim() : '';
    if (trimmedRoom) parts.push(trimmedRoom);
    if (creditsLabel) parts.push(creditsLabel);
    return parts.join(' · ');
  }, [classSections, course.meeting, course.courseDetails?.credits, t]);

  const nextDefaultWeek = useMemo(() => {
    const maxWeek = weeklyGroups.reduce((max, g) => Math.max(max, g.week), 0);
    return Math.min(16, maxWeek + 1 || 1);
  }, [weeklyGroups]);

  // Adding a lesson goes straight to the visual lesson builder (there is no separate pop-up form).
  const [creatingLesson, setCreatingLesson] = useState(false);
  const builderFits = useWorkspaceMinWidth(DESKTOP_ONLY_MIN_WIDTH);
  const openAddLessonForWeek = async (week: number, topic?: string) => {
    if (creatingLesson) return;
    if (!builderFits) {
      // The builder only runs on a tablet or computer; do not leave an empty lesson behind.
      pushToast(t('courseOv.addLessonDesktopOnly'), 'info');
      return;
    }
    setCreatingLesson(true);
    try {
      const created = await addLesson(course.id, {
        title: `Week ${week} Interactive Lesson`,
        topic: topic?.trim() || 'Interactive Module',
        week,
        type: 'reading',
        duration: '15 min',
        summary: 'Built with the visual drag-and-drop lesson studio.',
        content: '',
      });
      if (!created) return;
      navigate({ view: 'builder', courseId: course.id, targetType: 'lesson', targetId: created.id });
    } finally {
      setCreatingLesson(false);
    }
  };

  // Respond to the slim-header "+ Add lesson" trigger
  useEffect(() => {
    if (addLessonSignal > 0 && role === 'dosen') {
      void openAddLessonForWeek(nextDefaultWeek);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addLessonSignal]);

  // Announcements modal
  const [announcementsOpen, setAnnouncementsOpen] = useState(false);
  const [announcementsCompose, setAnnouncementsCompose] = useState(false);

  if (role === 'admin') {
    return null;
  }

  const firstIncompleteId = courseLessons.find((l) => !l.completed)?.id;
  const allExpanded = weeklyGroups.length > 0 && expandedWeeks.size >= weeklyGroups.length;

  const toggleWeek = (week: number) => {
    setExpandedWeeks((prev) => {
      const next = new Set(prev);
      if (next.has(week)) {
        next.delete(week);
      } else {
        next.add(week);
      }
      return next;
    });
  };

  const toggleExpandAll = () => {
    if (allExpanded) {
      setExpandedWeeks(new Set());
    } else {
      setExpandedWeeks(new Set(weeklyGroups.map((g) => g.week)));
    }
  };

  const lessonTypeMeta = (type: LessonType) => {
    if (type === 'video') {
      return {
        label: t('courseOv.type.video'),
        icon: <PlayCircle className="w-4 h-4 text-[var(--brand-text)]" />,
      };
    }
    if (type === 'slides') {
      return {
        label: t('courseOv.type.slides'),
        icon: <Presentation className="w-4 h-4 text-[var(--semantic-accent)]" />,
      };
    }
    return {
      label: type === 'lab' ? t('courseOv.type.lab') : t('courseOv.type.reading'),
      icon: <FileText className="w-4 h-4 text-[var(--text-ink-3)]" />,
    };
  };

  const showTwoSlotStrip = Boolean(actionStrip.liveHighlight && actionStrip.dueHighlight);

  return (
    <div className="space-y-4">
      {/* 1. Compact Auto-Hiding Live Class, Due-Soon & Announcement Strip */}
      {actionStrip.hasItems && (
        <section className="space-y-2">
          {(actionStrip.liveHighlight || actionStrip.dueHighlight) && (
            <div
              className={`grid gap-2.5 ${
                showTwoSlotStrip ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {actionStrip.liveHighlight && (
                <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        actionStrip.liveHighlight.isLiveNow
                          ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                          : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      }`}
                    >
                      {actionStrip.liveHighlight.isLiveNow ? (
                        <Radio className="w-4 h-4" />
                      ) : (
                        <CalendarClock className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] font-semibold">
                        <span
                          className={
                            actionStrip.liveHighlight.isLiveNow
                              ? 'text-[var(--semantic-success)] inline-flex items-center gap-1.5'
                              : 'text-[var(--brand-text)]'
                          }
                        >
                          {actionStrip.liveHighlight.isLiveNow && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-success)] animate-pulse" />
                          )}
                          {actionStrip.liveHighlight.isLiveNow
                            ? t('courseWs.stripLiveNow')
                            : t('courseWs.stripLiveNext')}
                        </span>
                        <span className="text-[var(--text-ink-3)] font-mono-tabular font-normal truncate">
                          · {formatJakartaDateShort(actionStrip.liveHighlight.session.scheduledDate, displayLocale)}{' '}
                          {formatJakartaTime24(actionStrip.liveHighlight.session.startTime)}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[var(--text-ink)] truncate">
                        {actionStrip.liveHighlight.session.title}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      navigate({
                        view: 'live_class',
                        courseId: course.id,
                        sessionId: actionStrip.liveHighlight!.session.id,
                      });
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      actionStrip.liveHighlight.isLiveNow
                        ? 'bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]'
                        : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                    }`}
                  >
                    {actionStrip.liveHighlight.isLiveNow
                      ? role === 'dosen'
                        ? t('courseWs.stripMonitorLive')
                        : t('courseWs.stripOpenLive')
                      : role === 'dosen'
                      ? t('courseWs.stripMonitorLive')
                      : t('courseLive.openPreview')}
                  </button>
                </div>
              )}

              {actionStrip.dueHighlight && (
                <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        actionStrip.dueHighlight.isOverdue && role !== 'dosen'
                          ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                          : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                      }`}
                    >
                      <Clock className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] font-semibold">
                        <span
                          className={
                            actionStrip.dueHighlight.isOverdue && role !== 'dosen'
                              ? 'text-[var(--semantic-danger)]'
                              : 'text-[var(--semantic-warning)]'
                          }
                        >
                          {role === 'dosen' && actionStrip.dueHighlight.ungradedCount > 0
                            ? t('courseWs.stripNeedsGrading', {
                                count: actionStrip.dueHighlight.ungradedCount,
                              })
                            : actionStrip.dueHighlight.isOverdue
                            ? t('courseWs.stripOverdue')
                            : t('courseWs.stripDueSoon')}
                        </span>
                        <span className="text-[var(--text-ink-3)] font-mono-tabular font-normal truncate">
                          · {formatJakartaDateShort(actionStrip.dueHighlight.assignment.dueDate, displayLocale)}{' '}
                          {formatJakartaTime24(actionStrip.dueHighlight.assignment.dueTime)}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[var(--text-ink)] truncate">
                        {actionStrip.dueHighlight.assignment.title}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (role === 'dosen' && actionStrip.dueHighlight!.ungradedCount > 0) {
                        navigate({
                          view: 'tugas',
                          tab: 'perlu_dinilai',
                          courseId: course.id,
                          assignmentId: actionStrip.dueHighlight!.assignment.id,
                        });
                      } else {
                        navigate({
                          view: 'assignment',
                          courseId: course.id,
                          assignmentId: actionStrip.dueHighlight!.assignment.id,
                        });
                      }
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors whitespace-nowrap shrink-0"
                  >
                    {role === 'dosen' && actionStrip.dueHighlight.ungradedCount > 0
                      ? t('courseWs.stripGradeNow')
                      : t('courseWs.stripOpenAssignment')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Slim 1-line pinned announcement bar */}
          {actionStrip.latestAnnouncement && (
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => {
                  setAnnouncementsCompose(false);
                  setAnnouncementsOpen(true);
                }}
                className="flex items-center gap-2.5 min-w-0 text-left flex-1 group"
              >
                <Megaphone className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" />
                <span className="text-xs font-semibold text-[var(--text-ink)] group-hover:text-[var(--brand-text)] transition-colors truncate">
                  {actionStrip.latestAnnouncement.title}
                </span>
                <span className="hidden sm:inline text-xs text-[var(--text-ink-3)] truncate">
                  — {actionStrip.latestAnnouncement.body}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAnnouncementsCompose(false);
                  setAnnouncementsOpen(true);
                }}
                className="text-xs font-semibold text-[var(--brand-text)] hover:underline whitespace-nowrap shrink-0"
              >
                {t('courseWs.stripAnnouncementsAll', { count: actionStrip.totalAnnouncements })}
              </button>
            </div>
          )}
        </section>
      )}

      {/* 2. Weekly Modules Section Header & Compact Controls */}
      <section className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-bold text-[var(--text-ink)] tracking-tight">
              {t('courseWs.weeklyTitle')}
            </h2>
            <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
              {courseLessons.length}
            </span>
            {weeklyGroups.length > 1 && (
              <button
                type="button"
                onClick={toggleExpandAll}
                className="text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)] transition-colors"
              >
                · {allExpanded ? t('courseWs.collapseAll') : t('courseWs.expandAll')}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate({ view: 'jadwal', courseId: course.id })}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors whitespace-nowrap"
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>{t('courseOv.openCalendar')}</span>
            </button>
            {role === 'dosen' ? (
              <>
                <button
                  type="button"
                  onClick={() => setWeeklyScheduleOpen(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors whitespace-nowrap"
                >
                  <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('weeklySchedule.button')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAnnouncementsCompose(true);
                    setAnnouncementsOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors whitespace-nowrap"
                >
                  <Megaphone className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t('courseWs.announcementsBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleLiveOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors whitespace-nowrap"
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>{t('courseLive.schedule')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openAddLessonForWeek(nextDefaultWeek)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--brand-action)] hover:bg-[var(--brand-action-hover)] text-white transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('courseOv.addLesson')}</span>
                </button>
              </>
            ) : (
              courseAnnouncements.length > 0 && !actionStrip.latestAnnouncement && (
                <button
                  type="button"
                  onClick={() => setAnnouncementsOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                >
                  <Megaphone className="w-3.5 h-3.5" />
                  <span>{t('courseWs.announcementsBtn')}</span>
                </button>
              )
            )}
          </div>
        </div>

        {role === 'dosen' && (
          <div className="flex items-start gap-2 text-xs text-[var(--text-ink-3)] min-w-0">
            <CalendarClock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
            {weeklyScheduleSummary ? (
              <span className="font-mono-tabular text-[var(--text-ink-2)] break-words min-w-0">
                {weeklyScheduleSummary}
              </span>
            ) : (
              <span>{t('weeklySchedule.notSetHint')}</span>
            )}
          </div>
        )}

        <ScheduleLiveClassForm
          course={course}
          open={scheduleLiveOpen}
          onClose={() => setScheduleLiveOpen(false)}
          classSections={classSections}
        />

        {/* 3. Scannable Weekly Module Rows */}
        {weeklyGroups.length === 0 ? (
          <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center space-y-3">
            <BookOpen className="w-6 h-6 text-[var(--text-ink-3)] opacity-50 mx-auto" />
            <p className="text-sm font-semibold text-[var(--text-ink-2)]">{t('courseOv.noLessons')}</p>
            {role === 'dosen' && (
              <button
                type="button"
                onClick={() => openAddLessonForWeek(1)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white"
              >
                {t('courseOv.addLessonPlus')}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {weeklyGroups.map((group) => {
              const isOpen = expandedWeeks.has(group.week);
              const weekLiveSessions = groupedLiveSessions.byWeek.get(group.week) ?? [];
              const progressPct =
                group.totalCount > 0
                  ? Math.round((group.completedCount / group.totalCount) * 100)
                  : 0;

              return (
                <div
                  key={group.week}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden"
                >
                  {/* Week Header */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isOpen}
                    onClick={() => toggleWeek(group.week)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleWeek(group.week);
                      }
                    }}
                    className="px-4 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--bg-surface-2)]/60 transition-colors select-none"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {role === 'mahasiswa' ? (
                        group.allCompleted ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--semantic-success)] shrink-0" />
                        ) : group.hasCurrentLesson ? (
                          <span className="w-4 h-4 flex items-center justify-center shrink-0">
                            <span className="w-2.5 h-2.5 rounded-full bg-[var(--brand-action)] ring-4 ring-[var(--brand-tint)]" />
                          </span>
                        ) : (
                          <Circle className="w-4 h-4 text-[var(--border-strong)] shrink-0" />
                        )
                      ) : (
                        <span className="font-mono-tabular text-xs font-bold text-[var(--brand-text)] w-7 shrink-0">
                          {t('courseWs.weekShort', { week: group.week })}
                        </span>
                      )}

                      <div className="flex items-baseline gap-2 min-w-0">
                        {role === 'mahasiswa' && (
                          <span className="font-mono-tabular text-xs font-bold text-[var(--text-ink-3)] shrink-0">
                            {t('courseWs.weekShort', { week: group.week })}
                          </span>
                        )}
                        <h3 className="text-sm font-semibold text-[var(--text-ink)] truncate">
                          {group.title || t('courseWs.week', { week: group.week })}
                        </h3>
                        {group.topic && group.topic !== group.title && (
                          <span className="hidden md:inline text-xs text-[var(--text-ink-3)] truncate">
                            · {group.topic}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {weekLiveSessions.length > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono-tabular font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)]">
                          <Radio className="w-3 h-3" aria-hidden="true" />
                          {weekLiveSessions.length}
                        </span>
                      )}
                      {role === 'mahasiswa' && group.totalCount > 0 ? (
                        <div className="flex items-center gap-2">
                          <span className="hidden sm:block w-14 h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                            <span
                              className={`block h-full rounded-full transition-all ${
                                group.allCompleted
                                  ? 'bg-[var(--semantic-success)]'
                                  : 'bg-[var(--brand-action)]'
                              }`}
                              style={{ width: `${progressPct}%` }}
                            />
                          </span>
                          <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
                            {group.completedCount}/{group.totalCount}
                          </span>
                        </div>
                      ) : (
                        <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
                          {t('courseWs.weekLessonsCount', { count: group.totalCount + weekLiveSessions.length })}
                        </span>
                      )}

                      {role === 'dosen' && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLessonPlanTarget({
                                section: group.section ?? null,
                                week: group.week,
                                title: group.title,
                              });
                            }}
                            title={t('lessonPlan.openButtonTooltip', { week: group.week })}
                            aria-label={t('lessonPlan.openButtonTooltip', { week: group.week })}
                            className="h-7 px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--brand-action)]/50 hover:text-[var(--brand-text)] text-[var(--text-ink-3)] inline-flex items-center gap-1 text-[11px] font-medium transition-colors"
                          >
                            <ClipboardList className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">{t('lessonPlan.shortButton')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openAddLessonForWeek(group.week, group.title);
                            }}
                            title={t('courseWs.addToWeek', { week: group.week })}
                            aria-label={t('courseWs.addToWeek', { week: group.week })}
                            className="w-7 h-7 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--brand-action)]/50 hover:text-[var(--brand-text)] text-[var(--text-ink-3)] flex items-center justify-center transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      <ChevronDown
                        className={`w-4 h-4 text-[var(--text-ink-3)] transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </div>

                  {/* Week Lessons & Live Sessions List */}
                  <AnimatedAccordion open={isOpen}>
                    <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                      {group.lessons.length === 0 && weekLiveSessions.length === 0 ? (
                        <div className="px-4 py-3 flex items-center justify-between gap-3 text-xs text-[var(--text-ink-3)]">
                          <span>{group.section?.learningActivity || t('courseWs.weekEmpty')}</span>
                          {role === 'dosen' && (
                            <button
                              type="button"
                              onClick={() => openAddLessonForWeek(group.week, group.title)}
                              className="font-semibold text-[var(--brand-text)] hover:underline whitespace-nowrap"
                            >
                              + {t('courseOv.addLesson')}
                            </button>
                          )}
                        </div>
                      ) : (
                        <>
                          {group.lessons.map((lesson) => {
                          const meta = lessonTypeMeta(lesson.type);
                          const isCurrent =
                            role === 'mahasiswa' &&
                            !lesson.completed &&
                            lesson.id === firstIncompleteId;

                          return (
                            <div
                              key={lesson.id}
                              onClick={() => navigate({ view: 'lesson', courseId: course.id, lessonId: lesson.id })}
                              className={`px-4 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--bg-surface-2)]/70 transition-colors ${
                                isCurrent ? 'bg-[var(--brand-tint-soft)]/50' : ''
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                {role === 'mahasiswa' ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleLessonComplete(lesson.id);
                                    }}
                                    aria-label={
                                      lesson.completed
                                        ? t('courseOv.completed')
                                        : t('courseOv.markComplete')
                                    }
                                    className={`shrink-0 transition-colors ${
                                      lesson.completed
                                        ? 'text-[var(--semantic-success)]'
                                        : 'text-[var(--text-ink-3)] hover:text-[var(--semantic-success)]'
                                    }`}
                                  >
                                    {lesson.completed ? (
                                      <CheckCircle2 className="w-4 h-4" />
                                    ) : (
                                      <Circle className="w-4 h-4" />
                                    )}
                                  </button>
                                ) : (
                                  <span className="shrink-0">{meta.icon}</span>
                                )}

                                <div className="min-w-0">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <p
                                      className={`text-sm truncate ${
                                        lesson.completed && role === 'mahasiswa'
                                          ? 'font-medium text-[var(--text-ink-2)]'
                                          : isCurrent
                                          ? 'font-bold text-[var(--text-ink)]'
                                          : 'font-semibold text-[var(--text-ink)]'
                                      }`}
                                    >
                                      {lesson.title}
                                    </p>
                                    {isCurrent && (
                                      <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-action)] shrink-0" />
                                    )}
                                  </div>
                                  <p className="text-xs text-[var(--text-ink-3)] flex items-center gap-1.5 truncate mt-0.5">
                                    <span>{meta.label}</span>
                                    <span>·</span>
                                    <span className="font-mono-tabular">{lesson.duration}</span>
                                    {lesson.summary && (
                                      <span className="hidden lg:inline truncate">
                                        · {lesson.summary}
                                      </span>
                                    )}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2.5 shrink-0">
                                {role === 'dosen' && (
                                  <>
                                    <span className="hidden sm:inline text-xs font-mono-tabular text-[var(--text-ink-3)]">
                                      {t('courseOv.readCount', {
                                        read: lesson.studentsCompletedCount,
                                        total: course.enrolledCount,
                                      })}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        navigate({
                                          view: 'builder',
                                          courseId: course.id,
                                          targetType: 'lesson',
                                          targetId: lesson.id,
                                        });
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--brand-action)]/50 text-[var(--text-ink-2)] hover:text-[var(--brand-text)] text-xs font-medium transition-colors whitespace-nowrap"
                                    >
                                      <LayoutGrid className="w-3 h-3" />
                                      <span>{t('courseOv.builder')}</span>
                                    </button>
                                  </>
                                )}
                                <ChevronRight className="w-4 h-4 text-[var(--text-ink-3)]" />
                              </div>
                            </div>
                          );
                          })}
                          {weekLiveSessions.map((session) => (
                            <LiveSessionRow
                              key={session.id}
                              course={course}
                              session={session}
                              allCourseSessions={courseLiveSessions}
                              now={now}
                              classSections={classSections}
                              studentClasses={studentClasses}
                            />
                          ))}
                        </>
                      )}
                    </div>
                  </AnimatedAccordion>
                </div>
              );
            })}
          </div>
        )}

        {groupedLiveSessions.unlinked.length > 0 && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between gap-3 bg-[var(--bg-canvas)]/50">
              <div className="flex items-center gap-2.5 min-w-0">
                <Radio className="w-4 h-4 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[var(--text-ink)] truncate">
                  {t('courseOv.otherLiveSessions')}
                </h3>
              </div>
              <span className="font-mono-tabular text-xs text-[var(--text-ink-3)] shrink-0">
                {groupedLiveSessions.unlinked.length}
              </span>
            </div>
            <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
              {groupedLiveSessions.unlinked.map((session) => (
                <LiveSessionRow
                  key={session.id}
                  course={course}
                  session={session}
                  allCourseSessions={courseLiveSessions}
                  now={now}
                  classSections={classSections}
                  studentClasses={studentClasses}
                  showRpsWeekBadge
                />
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Announcements Modal */}
      <CourseAnnouncementsModal
        course={course}
        announcements={courseAnnouncements}
        open={announcementsOpen}
        startComposerOpen={announcementsCompose}
        onClose={() => setAnnouncementsOpen(false)}
      />

      <LessonPlanModal
        open={lessonPlanTarget !== null}
        onClose={() => setLessonPlanTarget(null)}
        course={course}
        section={lessonPlanTarget?.section ?? null}
        fallbackWeek={lessonPlanTarget?.week ?? 1}
        fallbackTitle={lessonPlanTarget?.title ?? ''}
      />

      {role === 'dosen' && (
        <WeeklyScheduleModal
          course={course}
          open={weeklyScheduleOpen}
          onClose={() => setWeeklyScheduleOpen(false)}
          classSections={classSections}
          onSectionsUpdated={setClassSectionsListing}
        />
      )}
    </div>
  );
};
