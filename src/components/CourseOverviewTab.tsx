import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FileText,
  HelpCircle,
  LayoutGrid,
  Megaphone,
  PlayCircle,
  Plus,
  Presentation,
  Radio,
  Tag,
  Wrench,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course, CourseSection, LessonType, Submission } from '../types/lms';
import { useI18n } from '../i18n';
import { AnimatedAccordion, AnimatedPopover } from './motion';
import { FilterButton, FilterOptionList, FilterSection, Select } from './ui/controls';
import { DESKTOP_ONLY_MIN_WIDTH } from './workspace/DesktopOnlyGate';
import { useWorkspaceMinWidth } from './workspace/tokens';
import {
  buildCourseActionStrip,
  getDefaultExpandedWeeks,
  groupLessonsByWeek,
  resolveLecturerLiveAction,
} from '../shared/courseWorkspaceHelpers';
import {
  computeLiveSessionWindow,
  formatJakartaDateShort,
  formatJakartaTime24,
  getJakartaTodayIso,
  isLiveResultsReleased,
} from '../shared/liveClassHelpers';
import {
  formatCompactScheduleLabel,
  formatCourseScheduleLabel,
  hasConfiguredMeeting,
} from '../shared/calendarLayout';
import type { SectionSelection } from '../shared/penilaianSort';
import {
  buildWeeklyOverviewModel,
  filterWeeklyOverviewWeeks,
  formatWeekDateRange,
  readSavedWeeklyClass,
  resolveInitialWeeklyClassSelection,
  resolveOverviewClassSections,
  resolveWeekMarker,
  writeSavedWeeklyClass,
  type WeeklyClassSection,
  type WeeklyFilterChip,
  type WeeklyOverviewWeek,
  type WeekMarker,
} from '../shared/weeklyOverview';
import { getStatusPillClasses, getStudentAssignmentStatus } from '../utils/formatters';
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
  initialSectionId?: string;
}

const FILTER_CHIPS: ReadonlyArray<{
  id: WeeklyFilterChip;
  labelKey:
    | 'weeklyOv.filter.all'
    | 'weeklyOv.filter.current'
    | 'weeklyOv.filter.upcoming'
    | 'weeklyOv.filter.hasTasks';
}> = [
  { id: 'all', labelKey: 'weeklyOv.filter.all' },
  { id: 'current', labelKey: 'weeklyOv.filter.current' },
  { id: 'upcoming', labelKey: 'weeklyOv.filter.upcoming' },
  { id: 'has_tasks', labelKey: 'weeklyOv.filter.hasTasks' },
];

const WEEK_MARKER_LABELS: Record<
  WeekMarker,
  | 'weeklyOv.status.completed'
  | 'weeklyOv.status.unfinished'
  | 'weeklyOv.status.current'
  | 'weeklyOv.status.past'
  | 'weeklyOv.status.upcoming'
> = {
  done: 'weeklyOv.status.completed',
  unfinished: 'weeklyOv.status.unfinished',
  current: 'weeklyOv.status.current',
  past: 'weeklyOv.status.past',
  upcoming: 'weeklyOv.status.upcoming',
};

const WEEK_MARKER_DOTS: Record<Exclude<WeekMarker, 'done'>, string> = {
  unfinished: 'border-2 border-[var(--semantic-warning)]',
  current: 'bg-[var(--brand-action)] ring-4 ring-[var(--brand-tint)]',
  past: 'bg-[var(--border-strong)]',
  upcoming: 'border-2 border-[var(--border-strong)]',
};

export const CourseOverviewTab: React.FC<CourseOverviewTabProps> = ({
  course,
  addLessonSignal = 0,
  initialSectionId,
}) => {
  const {
    role,
    lessons,
    assignments,
    submissions,
    liveSessions,
    attendance,
    announcements,
    academicTerms,
    courseSectionsByCourse,
    studentSectionsByCourse,
    currentStudent,
    toggleLessonComplete,
    addLesson,
    checkInLiveSession,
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

  // Merge freshly fetched classSections with context courseSectionsByCourse to avoid initial flicker
  const ownClass =
    role === 'mahasiswa' ? studentSectionsByCourse[course.id]?.[currentStudent.id] ?? null : null;
  const studentOwnSectionId = ownClass?.sectionId ?? null;
  const effectiveClassSections = useMemo<WeeklyClassSection[]>(
    () =>
      resolveOverviewClassSections({
        role,
        sections:
          classSections.length > 0 ? classSections : courseSectionsByCourse[course.id] ?? [],
        ownClass,
      }),
    [role, classSections, courseSectionsByCourse, course.id, ownClass]
  );

  const sectionIdsKey = useMemo(
    () => effectiveClassSections.map((s) => s.id).join(','),
    [effectiveClassSections]
  );

  const classSwitchSpec = useMemo(
    () =>
      resolveInitialWeeklyClassSelection({
        role,
        sections: effectiveClassSections,
        studentSectionId: studentOwnSectionId,
        urlSectionId: initialSectionId,
        storedSectionId: readSavedWeeklyClass(course.id),
      }),
    [role, effectiveClassSections, studentOwnSectionId, initialSectionId, course.id]
  );

  const [selectedClass, setSelectedClass] = useState<SectionSelection>(classSwitchSpec.selection);
  const [activeFilter, setActiveFilter] = useState<WeeklyFilterChip>('all');
  const [expandedOutcomes, setExpandedOutcomes] = useState<Set<number>>(() => new Set());
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!addMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setAddMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [addMenuOpen]);

  // Reconcile class selection when course, role, URL param, or loaded sections change
  useEffect(() => {
    setSelectedClass(classSwitchSpec.selection);
  }, [course.id, role, initialSectionId, studentOwnSectionId, sectionIdsKey, classSwitchSpec.selection]);

  const handleSelectClass = (next: SectionSelection) => {
    setSelectedClass(next);
    if (role === 'dosen') {
      writeSavedWeeklyClass(course.id, next);
      navigate({
        view: 'course',
        courseId: course.id,
        tab: 'materi',
        ...(next !== 'all' ? { sectionId: next } : {}),
      });
    }
  };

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

  const studentSubmissionByAssignment = useMemo(() => {
    const map = new Map<string, Submission>();
    if (role !== 'mahasiswa') return map;
    for (const sub of courseSubmissions) {
      if (sub.studentId === currentStudent.id) {
        map.set(sub.assignmentId, sub);
      }
    }
    return map;
  }, [role, courseSubmissions, currentStudent.id]);

  const courseLiveSessions = useMemo(
    () => liveSessions.filter((s) => s.courseId === course.id),
    [liveSessions, course.id]
  );

  const courseAttendance = useMemo(
    () => attendance.filter((a) => a.courseId === course.id),
    [attendance, course.id]
  );

  const courseAnnouncements = useMemo(
    () => announcements.filter((a) => a.courseId === course.id),
    [announcements, course.id]
  );

  const courseTerm = useMemo(
    () => (course.termId ? academicTerms.find((term) => term.id === course.termId) ?? null : null),
    [academicTerms, course.termId]
  );

  const weeklyGroups = useMemo(
    () => groupLessonsByWeek(courseLessons, course.sections),
    [courseLessons, course.sections]
  );

  const todayIso = useMemo(() => getJakartaTodayIso(now), [now]);

  const overviewModel = useMemo(
    () =>
      buildWeeklyOverviewModel({
        role,
        sections: course.sections,
        lessons: courseLessons,
        liveSessions: courseLiveSessions,
        attendanceSessions: courseAttendance,
        assignments: courseAssignments,
        submissions: courseSubmissions,
        classSections: effectiveClassSections,
        studentSectionById: studentClasses,
        enrolledCount: course.enrolledCount,
        courseMeeting: course.meeting,
        courseStartDate: courseTerm?.startDate ?? null,
        selection: selectedClass,
        todayIso,
        locale: displayLocale,
      }),
    [
      role,
      course.sections,
      courseLessons,
      courseLiveSessions,
      courseAttendance,
      courseAssignments,
      courseSubmissions,
      effectiveClassSections,
      studentClasses,
      course.enrolledCount,
      course.meeting,
      courseTerm?.startDate,
      selectedClass,
      todayIso,
      displayLocale,
    ]
  );

  const visibleWeeks = useMemo(
    () => filterWeeklyOverviewWeeks(overviewModel.weeks, activeFilter),
    [overviewModel.weeks, activeFilter]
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

  const [expandedWeeks, setExpandedWeeks] = useState<Set<number>>(() => {
    if (overviewModel.currentWeekNumber !== null) {
      return new Set([overviewModel.currentWeekNumber]);
    }
    return new Set(getDefaultExpandedWeeks(weeklyGroups));
  });

  const [lessonPlanTarget, setLessonPlanTarget] = useState<{
    section: CourseSection | null;
    week: number;
    title: string;
  } | null>(null);

  const weekCardRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const autoScrolledCourseRef = useRef<string | null>(null);
  const classTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Reset UI state when switching courses
  useEffect(() => {
    autoScrolledCourseRef.current = null;
    setActiveFilter('all');
    setExpandedOutcomes(new Set());
    setScheduleLiveOpen(false);
    setWeeklyScheduleOpen(false);
    if (overviewModel.currentWeekNumber !== null) {
      setExpandedWeeks(new Set([overviewModel.currentWeekNumber]));
    } else {
      setExpandedWeeks(new Set(getDefaultExpandedWeeks(weeklyGroups)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id]);

  // Auto-expand and scroll the current week into view once per course load
  useEffect(() => {
    const targetWeek = overviewModel.currentWeekNumber;
    if (targetWeek === null || autoScrolledCourseRef.current === course.id) return;
    autoScrolledCourseRef.current = course.id;
    setExpandedWeeks((prev) => {
      if (prev.has(targetWeek)) return prev;
      const next = new Set(prev);
      next.add(targetWeek);
      return next;
    });
    const rafId = window.requestAnimationFrame(() => {
      const el = weekCardRefs.current.get(targetWeek);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [course.id, overviewModel.currentWeekNumber]);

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

    const hasAnyClassSchedule = effectiveClassSections.some((sec) => hasConfiguredMeeting(sec.meeting));
    if (hasAnyClassSchedule) {
      const classParts: string[] = [];
      for (const sec of effectiveClassSections) {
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
  }, [effectiveClassSections, course.meeting, course.courseDetails?.credits, t]);

  const nextDefaultWeek = useMemo(() => {
    const maxWeek = overviewModel.weeks.reduce((max, w) => Math.max(max, w.week), 0);
    return Math.min(16, maxWeek + 1 || 1);
  }, [overviewModel.weeks]);

  // Adding a lesson goes straight to the visual lesson builder (there is no separate pop-up form).
  const [creatingLesson, setCreatingLesson] = useState(false);
  const builderFits = useWorkspaceMinWidth(DESKTOP_ONLY_MIN_WIDTH);
  const openAddLessonForWeek = async (week: number, topic?: string) => {
    if (creatingLesson) return;
    if (!builderFits) {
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
  const allExpanded =
    visibleWeeks.length > 0 && visibleWeeks.every((w) => expandedWeeks.has(w.week));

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
      setExpandedWeeks(new Set(visibleWeeks.map((w) => w.week)));
    }
  };

  const toggleOutcomes = (week: number) => {
    setExpandedOutcomes((prev) => {
      const next = new Set(prev);
      if (next.has(week)) next.delete(week);
      else next.add(week);
      return next;
    });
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

  const classSwitchOptions: Array<{ id: SectionSelection; label: string }> = [
    { id: 'all', label: t('weeklyOv.classAll') },
    ...effectiveClassSections.map((sec) => ({
      id: sec.id as SectionSelection,
      label: t('sections.label', { name: sec.name }),
    })),
  ];

  const handleClassTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const count = classSwitchOptions.length;
    if (count === 0) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % count;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + count) % count;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = count - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    handleSelectClass(classSwitchOptions[nextIdx].id);
    classTabRefs.current[nextIdx]?.focus();
  };

  const formatCompactCounts = (week: WeeklyOverviewWeek): string[] => {
    const parts: string[] = [];
    if (week.materiCount > 0) parts.push(t('weeklyOv.count.materi', { count: week.materiCount }));
    if (week.tugasCount > 0) parts.push(t('weeklyOv.count.tugas', { count: week.tugasCount }));
    if (week.kuisCount > 0) parts.push(t('weeklyOv.count.kuis', { count: week.kuisCount }));
    return parts;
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
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        actionStrip.dueHighlight.isOverdue && role !== 'dosen'
                          ? 'bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)]'
                          : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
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

      {/* 2. Weekly Schedule Overview Header & Sticky Controls */}
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2 className="text-sm font-bold text-[var(--text-ink)] tracking-tight">
              {t('courseWs.weeklyTitle')}
            </h2>
            {overviewModel.totalWeeks > 0 && (
              <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
                {t('weeklyOv.summaryMeta', {
                  total: overviewModel.totalWeeks,
                  done: overviewModel.completedWeeks,
                })}
              </span>
            )}
            {visibleWeeks.length > 1 && (
              <button
                type="button"
                onClick={toggleExpandAll}
                className="text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)] transition-colors"
              >
                · {allExpanded ? t('courseWs.collapseAll') : t('courseWs.expandAll')}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {role === 'dosen' ? (
              <div className="relative inline-flex items-stretch" ref={addMenuRef}>
                <button
                  type="button"
                  onClick={() => openAddLessonForWeek(nextDefaultWeek)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-l-lg text-xs font-semibold border border-[var(--brand-action)]/30 bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('courseOv.addLesson')}</span>
                </button>
                <button
                  type="button"
                  aria-label={t('courseWs.announcementsBtn')}
                  aria-expanded={addMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setAddMenuOpen((v) => !v)}
                  className="inline-flex items-center justify-center h-8 w-7 rounded-r-lg border border-l-0 border-[var(--brand-action)]/30 bg-[var(--brand-tint)] text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)] transition-colors"
                >
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <AnimatedPopover
                  open={addMenuOpen}
                  placement="bottom-right"
                  role="menu"
                  className="absolute right-0 top-full mt-1.5 w-52 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-40 py-1 text-xs"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddMenuOpen(false);
                      setScheduleLiveOpen((v) => !v);
                    }}
                    className="w-full px-3 py-2 text-left text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2 font-medium"
                  >
                    <Radio className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                    <span>{t('courseLive.schedule')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAddMenuOpen(false);
                      setAnnouncementsCompose(true);
                      setAnnouncementsOpen(true);
                    }}
                    className="w-full px-3 py-2 text-left text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] flex items-center gap-2 font-medium"
                  >
                    <Megaphone className="w-3.5 h-3.5 text-[var(--text-ink-3)]" aria-hidden="true" />
                    <span>{t('courseWs.announcementsBtn')}</span>
                  </button>
                </AnimatedPopover>
              </div>
            ) : (
              <>
                {courseAnnouncements.length > 0 && !actionStrip.latestAnnouncement && (
                  <button
                    type="button"
                    onClick={() => setAnnouncementsOpen(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                  >
                    <Megaphone className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('courseWs.announcementsBtn')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => navigate({ view: 'jadwal', courseId: course.id })}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors whitespace-nowrap"
                >
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('courseOv.openCalendar')}</span>
                </button>
              </>
            )}
          </div>
        </div>

        <ScheduleLiveClassForm
          course={course}
          open={scheduleLiveOpen}
          onClose={() => setScheduleLiveOpen(false)}
          classSections={classSections}
        />

        {/* Sticky Class Switch & Filter Chips Toolbar */}
        {overviewModel.totalWeeks > 0 && (
          <div className="sticky top-[calc(var(--impersonation-bar-h)+var(--app-header-h))] z-20 -mx-1 px-1 py-2 bg-[var(--bg-canvas)]/95 backdrop-blur-md border-b border-[var(--border-subtle)]/70">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                {/* Class Switch: segmented pills (<= 5 classes) or dropdown (> 5 classes); hidden for students & <= 1 class */}
                {classSwitchSpec.showSwitch && (
                  classSwitchSpec.useDropdown ? (
                    <Select
                      aria-label={t('weeklyOv.classSwitchLabel')}
                      value={selectedClass}
                      onChange={(e) => handleSelectClass(e.target.value as SectionSelection)}
                      className="h-8 px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]"
                    >
                      {classSwitchOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <div
                      role="tablist"
                      aria-label={t('weeklyOv.classSwitchLabel')}
                      className="inline-flex items-center p-0.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/80 overflow-x-auto no-scrollbar max-w-full"
                    >
                      {classSwitchOptions.map((opt, idx) => {
                        const active = selectedClass === opt.id;
                        return (
                          <button
                            key={opt.id}
                            ref={(el) => {
                              classTabRefs.current[idx] = el;
                            }}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            tabIndex={active ? 0 : -1}
                            onClick={() => handleSelectClass(opt.id)}
                            onKeyDown={(e) => handleClassTabKeyDown(e, idx)}
                            className={`h-7 px-3 rounded-[9px] text-xs transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] ${
                              active
                                ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] font-semibold shadow-xs border border-[var(--border-subtle)]/80'
                                : 'text-[var(--text-ink-3)] font-medium hover:text-[var(--text-ink)]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  )
                )}

                {/* Unified Filter Button */}
                <FilterButton
                  size="sm"
                  align="start"
                  label={
                    activeFilter === 'all'
                      ? t('files.filter.button')
                      : t(FILTER_CHIPS.find((c) => c.id === activeFilter)?.labelKey ?? 'weeklyOv.filter.all')
                  }
                  headerTitle={t('weeklyOv.filterLabel')}
                  ariaLabel={t('weeklyOv.filterLabel')}
                  activeCount={activeFilter !== 'all' ? 1 : 0}
                  resetLabel={t('files.filter.reset')}
                  onReset={() => setActiveFilter('all')}
                  panelClassName="w-[240px] p-3.5"
                >
                  {({ close }) => (
                    <FilterSection label={t('weeklyOv.filterLabel')}>
                      <FilterOptionList
                        layout="list"
                        value={activeFilter}
                        onChange={(val) => {
                          setActiveFilter(val as WeeklyFilterChip);
                          close();
                        }}
                        options={FILTER_CHIPS.map((chip) => ({
                          value: chip.id,
                          label: t(chip.labelKey),
                        }))}
                      />
                    </FilterSection>
                  )}
                </FilterButton>
              </div>

              {role === 'dosen' && (
                <div className="flex items-center gap-1.5 min-w-0 max-w-full">
                  <button
                    type="button"
                    onClick={() => setWeeklyScheduleOpen(true)}
                    title={t('weeklySchedule.button')}
                    className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface)] border border-transparent hover:border-[var(--border-subtle)] transition-colors min-w-0 max-w-full"
                  >
                    <CalendarClock className="w-3.5 h-3.5 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
                    <span className="font-mono-tabular truncate">
                      {weeklyScheduleSummary || t('weeklySchedule.button')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate({ view: 'jadwal', courseId: course.id })}
                    title={t('courseOv.openCalendar')}
                    aria-label={t('courseOv.openCalendar')}
                    className="inline-flex items-center justify-center h-8 w-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors shrink-0"
                  >
                    <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3. Weekly Schedule Overview List */}
        {overviewModel.totalWeeks === 0 ? (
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
        ) : visibleWeeks.length === 0 ? (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-8 text-center space-y-2.5">
            <p className="text-sm font-medium text-[var(--text-ink-2)]">
              {t('weeklyOv.filterEmpty.title')}
            </p>
            <button
              type="button"
              onClick={() => setActiveFilter('all')}
              className="inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--brand-text)] hover:bg-[var(--bg-surface-2)] transition-colors"
            >
              {t('weeklyOv.filterEmpty.reset')}
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {visibleWeeks.map((week) => {
              const isOpen = expandedWeeks.has(week.week);
              const dateRangeText = formatWeekDateRange(week.dateRange, displayLocale);
              const compactCounts = formatCompactCounts(week);
              const showClassLines = week.classLines.length > 0;
              const outcomesOpen = expandedOutcomes.has(week.week);
              const marker = resolveWeekMarker(week, role);
              const markerLabel = t(WEEK_MARKER_LABELS[marker]);

              return (
                <div
                  key={week.week}
                  ref={(el) => {
                    if (el) weekCardRefs.current.set(week.week, el);
                    else weekCardRefs.current.delete(week.week);
                  }}
                  className={`rounded-xl border bg-[var(--bg-surface)] overflow-hidden transition-colors ${
                    week.isCurrent
                      ? 'border-[var(--brand-action)]/45 ring-1 ring-[var(--brand-action)]/15'
                      : 'border-[var(--border-subtle)]'
                  }`}
                >
                  {/* Collapsed / Clickable Week Header */}
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={isOpen}
                    onClick={() => toggleWeek(week.week)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleWeek(week.week);
                      }
                    }}
                    className="px-4 py-3 cursor-pointer hover:bg-[var(--bg-surface-2)]/60 transition-colors select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {/* Week marker: green only for a student who finished every material */}
                        <span
                          className="mt-1 w-4 h-4 flex items-center justify-center shrink-0"
                          title={markerLabel}
                        >
                          {marker === 'done' ? (
                            <CheckCircle2
                              className="w-4 h-4 text-[var(--semantic-success)]"
                              aria-label={markerLabel}
                            />
                          ) : (
                            <span
                              role="img"
                              aria-label={markerLabel}
                              className={`w-2.5 h-2.5 rounded-full ${WEEK_MARKER_DOTS[marker]}`}
                            />
                          )}
                        </span>

                        <div className="min-w-0 flex-1 space-y-1">
                          {/* Primary line: M# + Title + Date range + Minggu ini + UTS/UAS badge */}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                            <span className="font-mono-tabular text-xs font-bold text-[var(--brand-text)] shrink-0">
                              {t('courseWs.weekShort', { week: week.week })}
                            </span>
                            <h3 className="text-sm font-semibold text-[var(--text-ink)] truncate min-w-0">
                              {week.title || t('courseWs.week', { week: week.week })}
                            </h3>
                            {dateRangeText && (
                              <span className="font-mono-tabular text-xs text-[var(--text-ink-3)] whitespace-nowrap shrink-0">
                                {dateRangeText}
                              </span>
                            )}
                            {week.isCurrent && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] border border-[var(--brand-action)]/30 whitespace-nowrap shrink-0">
                                {t('weeklyOv.badge.currentWeek')}
                              </span>
                            )}
                            {week.examKind === 'uts' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] border border-[var(--semantic-warning)]/35 whitespace-nowrap shrink-0">
                                {t('weeklyOv.badge.uts')}
                              </span>
                            )}
                            {week.examKind === 'uas' && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/35 whitespace-nowrap shrink-0">
                                {t('weeklyOv.badge.uas')}
                              </span>
                            )}
                          </div>

                          {/* Meeting-type line + compact counts */}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-ink-3)]">
                            {week.meetingTypeLabel && (
                              <span className="text-[var(--text-ink-2)] font-medium">
                                {week.meetingTypeLabel}
                                {!showClassLines && week.meetingDayTimeLabel
                                  ? ` · ${week.meetingDayTimeLabel}`
                                  : ''}
                              </span>
                            )}
                            {!week.meetingTypeLabel && !showClassLines && week.meetingDayTimeLabel && (
                              <span className="font-mono-tabular text-[var(--text-ink-2)]">
                                {week.meetingDayTimeLabel}
                              </span>
                            )}
                            {compactCounts.length > 0 && (
                              <>
                                {(week.meetingTypeLabel || (!showClassLines && week.meetingDayTimeLabel)) && (
                                  <span aria-hidden="true">·</span>
                                )}
                                <span className="font-mono-tabular">
                                  {compactCounts.join(' · ')}
                                </span>
                              </>
                            )}
                          </div>

                          {/* Semua view: one compact line per class */}
                          {showClassLines && (
                            <div className="pt-1 space-y-0.5">
                              {week.classLines.map((line) => {
                                const lineParts: string[] = [];
                                if (line.meetingScheduleLabel) {
                                  lineParts.push(line.meetingScheduleLabel);
                                }
                                if (line.taskCount > 0) {
                                  lineParts.push(t('weeklyOv.count.tugas', { count: line.taskCount }));
                                }
                                if (line.quizCount > 0) {
                                  lineParts.push(t('weeklyOv.count.kuis', { count: line.quizCount }));
                                }
                                if (
                                  role === 'dosen' &&
                                  line.taskCount + line.quizCount > 0 &&
                                  line.totalStudents > 0
                                ) {
                                  lineParts.push(
                                    t('weeklyOv.classLine.submitted', {
                                      submitted: line.submittedCount,
                                      total: line.totalStudents,
                                    })
                                  );
                                }
                                return (
                                  <div
                                    key={line.sectionId}
                                    className="flex flex-wrap items-center gap-x-1.5 text-xs text-[var(--text-ink-3)] font-mono-tabular"
                                  >
                                    <span className="font-semibold text-[var(--text-ink-2)]">
                                      {line.sectionName}
                                    </span>
                                    {lineParts.length > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span>{lineParts.join(' · ')}</span>
                                      </>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right side controls */}
                      <div className="flex items-center gap-2 shrink-0 mt-0.5">
                        {role === 'dosen' && (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setLessonPlanTarget({
                                  section: week.section ?? null,
                                  week: week.week,
                                  title: week.title,
                                });
                              }}
                              title={t('lessonPlan.openButtonTooltip', { week: week.week })}
                              aria-label={t('lessonPlan.openButtonTooltip', { week: week.week })}
                              className="h-7 px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--brand-action)]/50 hover:text-[var(--brand-text)] text-[var(--text-ink-3)] inline-flex items-center gap-1 text-[11px] font-medium transition-colors"
                            >
                              <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
                              <span className="hidden sm:inline">{t('lessonPlan.shortButton')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openAddLessonForWeek(week.week, week.title);
                              }}
                              title={t('courseWs.addToWeek', { week: week.week })}
                              aria-label={t('courseWs.addToWeek', { week: week.week })}
                              className="w-7 h-7 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:border-[var(--brand-action)]/50 hover:text-[var(--brand-text)] text-[var(--text-ink-3)] flex items-center justify-center transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </>
                        )}

                        <ChevronDown
                          className={`w-4 h-4 text-[var(--text-ink-3)] transition-transform duration-200 ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Expanded Week = Date-Ordered Mini Agenda */}
                  <AnimatedAccordion open={isOpen}>
                    <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                      {week.agenda.length === 0 ? (
                        <div className="px-4 py-3 flex items-center justify-between gap-3 text-xs text-[var(--text-ink-3)]">
                          <span>{t('weeklyOv.agenda.empty')}</span>
                          {role === 'dosen' && (
                            <button
                              type="button"
                              onClick={() => openAddLessonForWeek(week.week, week.title)}
                              className="font-semibold text-[var(--brand-text)] hover:underline whitespace-nowrap"
                            >
                              + {t('courseOv.addLesson')}
                            </button>
                          )}
                        </div>
                      ) : (
                        week.agenda.map((item) => {
                          if (item.kind === 'live_session') {
                            const session = item.session;
                            const win = computeLiveSessionWindow(session, now, displayLocale);
                            const myAttempt = session.attempts[currentStudent.id];
                            const released = isLiveResultsReleased(session, myAttempt);
                            const showResults = resolveLecturerLiveAction(session, now) === 'results';

                            return (
                              <div
                                key={item.id}
                                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 bg-[var(--bg-surface)]"
                              >
                                <div className="flex items-start gap-3 min-w-0">
                                  <span
                                    className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                      win.classWindowOpen
                                        ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                                        : 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                                    }`}
                                  >
                                    <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                                  </span>
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-[11px] font-semibold text-[var(--brand-text)]">
                                        {item.meetingType}
                                      </span>
                                      {selectedClass === 'all' && item.sectionName && (
                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]">
                                          {t('sections.label', { name: item.sectionName })}
                                        </span>
                                      )}
                                      <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
                                        · {formatJakartaDateShort(session.scheduledDate, displayLocale)}{' '}
                                        {formatJakartaTime24(session.startTime)}
                                      </span>
                                    </div>
                                    <p
                                      className={`text-sm font-semibold text-[var(--text-ink)] truncate ${
                                        session.status === 'cancelled' ? 'line-through opacity-65' : ''
                                      }`}
                                    >
                                      {session.title}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 shrink-0 pl-10 sm:pl-0">
                                  {role === 'dosen' ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          navigate({
                                            view: 'builder',
                                            courseId: course.id,
                                            sessionId: session.id,
                                          })
                                        }
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] whitespace-nowrap"
                                      >
                                        <Wrench className="w-3 h-3" aria-hidden="true" />
                                        <span>{t('courseOv.builder')}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          navigate({
                                            view: 'live_class',
                                            courseId: course.id,
                                            sessionId: session.id,
                                          })
                                        }
                                        className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                                          showResults
                                            ? 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                                            : win.classWindowOpen
                                            ? 'bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]'
                                            : 'bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]'
                                        }`}
                                      >
                                        {t(showResults ? 'courseLive.viewResults' : 'courseLive.monitor')}
                                      </button>
                                    </>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={session.status === 'draft'}
                                      onClick={() => {
                                        if (session.status !== 'cancelled' && !myAttempt && win.joinWindowOpen) {
                                          checkInLiveSession(session.id);
                                        }
                                        navigate({
                                          view: 'live_class',
                                          courseId: course.id,
                                          sessionId: session.id,
                                        });
                                      }}
                                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed transition-colors ${
                                        win.joinWindowOpen
                                          ? 'bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]'
                                          : 'border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                                      }`}
                                    >
                                      {win.joinWindowOpen
                                        ? t('weeklyOv.agenda.joinNow')
                                        : released
                                        ? t('courseLive.viewResults')
                                        : myAttempt
                                        ? t('courseLive.continueActivity')
                                        : t('courseLive.openPreview')}
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          }

                          if (item.kind === 'attendance') {
                            const att = item.attendance;
                            const recordValues = Object.values(att.records);
                            const presentCount = recordValues.filter(
                              (st) => st === 'present' || st === 'late'
                            ).length;

                            return (
                              <div
                                key={item.id}
                                onClick={
                                  role === 'dosen'
                                    ? () =>
                                        navigate({
                                          view: 'course',
                                          courseId: course.id,
                                          tab: 'mahasiswa',
                                          rosterSubTab: 'attendance',
                                        })
                                    : undefined
                                }
                                className={`px-4 py-3 flex items-center justify-between gap-3 ${
                                  role === 'dosen'
                                    ? 'cursor-pointer hover:bg-[var(--bg-surface-2)]/70 transition-colors'
                                    : ''
                                }`}
                              >
                                <div className="flex items-start gap-3 min-w-0">
                                  <span className="mt-0.5 w-7 h-7 rounded-lg bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] flex items-center justify-center shrink-0">
                                    <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                  </span>
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-[11px] font-semibold text-[var(--text-ink-2)]">
                                        {item.meetingType}
                                      </span>
                                      {selectedClass === 'all' && item.sectionName && (
                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]">
                                          {t('sections.label', { name: item.sectionName })}
                                        </span>
                                      )}
                                      <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
                                        · {formatJakartaDateShort(att.date, displayLocale)}
                                      </span>
                                    </div>
                                    {role === 'dosen' ? (
                                      <button
                                        type="button"
                                        className="block max-w-full text-left cursor-pointer text-sm font-medium text-[var(--text-ink)] truncate"
                                      >
                                        {att.title || t('weeklyOv.attendance.label')}
                                      </button>
                                    ) : (
                                      <p className="text-sm font-medium text-[var(--text-ink)] truncate">
                                        {att.title || t('weeklyOv.attendance.label')}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {role === 'dosen' && (
                                  <div className="flex items-center gap-2 shrink-0">
                                    {recordValues.length > 0 && (
                                      <span className="font-mono-tabular text-xs text-[var(--text-ink-3)]">
                                        {t('weeklyOv.attendance.recorded', {
                                          present: presentCount,
                                          total: recordValues.length,
                                        })}
                                      </span>
                                    )}
                                    <ChevronRight className="w-4 h-4 text-[var(--text-ink-3)]" aria-hidden="true" />
                                  </div>
                                )}
                              </div>
                            );
                          }

                          if (item.kind === 'lesson') {
                            const lesson = item.lesson;
                            const meta = lessonTypeMeta(lesson.type);
                            const isCurrentLesson =
                              role === 'mahasiswa' &&
                              !lesson.completed &&
                              lesson.id === firstIncompleteId;

                            return (
                              <div
                                key={item.id}
                                onClick={() =>
                                  navigate({ view: 'lesson', courseId: course.id, lessonId: lesson.id })
                                }
                                className={`px-4 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--bg-surface-2)]/70 transition-colors ${
                                  isCurrentLesson ? 'bg-[var(--brand-tint-soft)]/50' : ''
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
                                    <span className="w-7 h-7 rounded-lg bg-[var(--bg-surface-2)] flex items-center justify-center shrink-0">
                                      {meta.icon}
                                    </span>
                                  )}

                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 min-w-0">
                                      {/* The click reaches the row; the button makes it work by keyboard */}
                                      <button
                                        type="button"
                                        className={`min-w-0 text-left cursor-pointer text-sm truncate ${
                                          lesson.completed && role === 'mahasiswa'
                                            ? 'font-medium text-[var(--text-ink-2)]'
                                            : isCurrentLesson
                                            ? 'font-bold text-[var(--text-ink)]'
                                            : 'font-semibold text-[var(--text-ink)]'
                                        }`}
                                      >
                                        {lesson.title}
                                      </button>
                                      {isCurrentLesson && (
                                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-action)] shrink-0" />
                                      )}
                                    </div>
                                    <p className="text-xs text-[var(--text-ink-3)] flex items-center gap-1.5 truncate mt-0.5">
                                      <span>{meta.label}</span>
                                      {lesson.duration && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="font-mono-tabular">{lesson.duration}</span>
                                        </>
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
                                        <LayoutGrid className="w-3 h-3" aria-hidden="true" />
                                        <span>{t('courseOv.builder')}</span>
                                      </button>
                                    </>
                                  )}
                                  <ChevronRight className="w-4 h-4 text-[var(--text-ink-3)]" aria-hidden="true" />
                                </div>
                              </div>
                            );
                          }

                          // item.kind === 'assignment'
                          const asg = item.assignment;
                          const studentSub = studentSubmissionByAssignment.get(asg.id);
                          const studentStatus =
                            role === 'mahasiswa'
                              ? getStudentAssignmentStatus(asg, studentSub)
                              : null;
                          const stats = item.lecturerStats;
                          const dueDisplay = `${formatJakartaDateShort(asg.dueDate, displayLocale)}${
                            asg.dueTime ? ` · ${formatJakartaTime24(asg.dueTime)}` : ''
                          }`;

                          return (
                            <div
                              key={item.id}
                              onClick={() => {
                                if (role === 'dosen') {
                                  navigate({
                                    view: 'tugas',
                                    tab: 'perlu_dinilai',
                                    courseId: course.id,
                                    assignmentId: asg.id,
                                  });
                                } else {
                                  navigate({
                                    view: 'assignment',
                                    courseId: course.id,
                                    assignmentId: asg.id,
                                  });
                                }
                              }}
                              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 cursor-pointer hover:bg-[var(--bg-surface-2)]/70 transition-colors"
                            >
                              <div className="flex items-start gap-3 min-w-0">
                                <span
                                  className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                                    item.isQuiz
                                      ? 'bg-[var(--semantic-info-tint)] text-[var(--semantic-info)]'
                                      : 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                                  }`}
                                >
                                  {item.isQuiz ? (
                                    <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                                  ) : (
                                    <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                  )}
                                </span>
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-[11px] font-semibold text-[var(--text-ink-2)]">
                                      {item.isQuiz
                                        ? t('weeklyOv.assignment.quiz')
                                        : t('weeklyOv.assignment.task')}
                                    </span>
                                    {selectedClass === 'all' && item.sectionName && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]">
                                        {t('sections.label', { name: item.sectionName })}
                                      </span>
                                    )}
                                    {role === 'dosen' && !asg.published && (
                                      <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-3)] border border-[var(--border-subtle)]">
                                        {t('weeklyOv.assignment.draft')}
                                      </span>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    className="block max-w-full text-left cursor-pointer text-sm font-semibold text-[var(--text-ink)] truncate"
                                  >
                                    {asg.title}
                                  </button>
                                  <p className="text-xs font-mono-tabular text-[var(--text-ink-3)] truncate">
                                    {t('weeklyOv.assignment.due', { date: dueDisplay })}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0 pl-10 sm:pl-0">
                                {role === 'mahasiswa' && studentStatus && (
                                  <span
                                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${getStatusPillClasses(
                                      studentStatus.tone
                                    )}`}
                                  >
                                    {studentStatus.label}
                                  </span>
                                )}
                                {role === 'dosen' && stats && (
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-mono-tabular text-[var(--text-ink-3)]">
                                    <span className="text-[var(--text-ink-2)]">
                                      {t('weeklyOv.assignment.submitted', {
                                        submitted: stats.submittedCount,
                                        total: stats.totalStudents,
                                      })}
                                    </span>
                                    {stats.needsGradingCount > 0 && (
                                      <>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-semibold text-[var(--semantic-warning)]">
                                          {t('weeklyOv.assignment.needsGrading', {
                                            count: stats.needsGradingCount,
                                          })}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                )}
                                <ChevronRight className="w-4 h-4 text-[var(--text-ink-3)]" aria-hidden="true" />
                              </div>
                            </div>
                          );
                        })
                      )}

                      {/* Outcome chips (collapsed by default) */}
                      {week.outcomeCodes.length > 0 && (
                        <div className="px-4 py-2.5 bg-[var(--bg-canvas)]/40">
                          <button
                            type="button"
                            aria-expanded={outcomesOpen}
                            onClick={() => toggleOutcomes(week.week)}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)] transition-colors"
                          >
                            <Tag className="w-3 h-3" aria-hidden="true" />
                            <span>
                              {t('weeklyOv.outcomes.toggle', { count: week.outcomeCodes.length })}
                            </span>
                            <ChevronDown
                              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                                outcomesOpen ? 'rotate-180' : ''
                              }`}
                              aria-hidden="true"
                            />
                          </button>
                          {outcomesOpen && (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {week.outcomeCodes.map((code) => (
                                <span
                                  key={code}
                                  className="inline-flex items-center px-2 py-0.5 rounded-md font-mono-tabular text-[11px] font-medium bg-[var(--bg-surface)] text-[var(--text-ink-2)] border border-[var(--border-subtle)]"
                                >
                                  {code}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </AnimatedAccordion>
                </div>
              );
            })}
          </div>
        )}

        {overviewModel.unlinkedLiveSessions.length > 0 && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between gap-3 bg-[var(--bg-canvas)]/50">
              <div className="flex items-center gap-2.5 min-w-0">
                <Radio className="w-4 h-4 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[var(--text-ink)] truncate">
                  {t('courseOv.otherLiveSessions')}
                </h3>
              </div>
              <span className="font-mono-tabular text-xs text-[var(--text-ink-3)] shrink-0">
                {overviewModel.unlinkedLiveSessions.length}
              </span>
            </div>
            <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
              {overviewModel.unlinkedLiveSessions.map((session) => (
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
