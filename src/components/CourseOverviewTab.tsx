import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  ClipboardList,
  Play,
  Plus,
  Radio,
  Sparkles,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course, CourseSection, Submission } from '../types/lms';
import type { ClassSection } from '../data/api/types';
import { useI18n } from '../i18n';
import { AnimatedAccordion, AnimatedModal } from './motion';
import { Select } from './ui/controls';
import { DESKTOP_ONLY_MIN_WIDTH } from './workspace/DesktopOnlyGate';
import { useWorkspaceMinWidth } from './workspace/tokens';
import {
  buildCourseActionStrip,
  getDefaultExpandedWeeks,
  groupLessonsByWeek,
  isDueWithinTwoDays,
  pickNextLesson,
} from '../shared/courseWorkspaceHelpers';
import { formatJakartaTime24, getJakartaTodayIso } from '../shared/liveClassHelpers';
import type { SectionSelection } from '../shared/penilaianSort';
import { findNextMeetingId, foldPastWeeks, relativeMeetingDay } from '../shared/weekMeetings';
import {
  buildWeeklyOverviewModel,
  formatWeekDateRange,
  readSavedWeeklyClass,
  resolveInitialWeeklyClassSelection,
  resolveOverviewClassSections,
  resolveWeekMarker,
  writeSavedWeeklyClass,
  type WeeklyClassSection,
  type WeeklyOverviewWeek,
} from '../shared/weeklyOverview';
import { DateTile, MeetingTile } from './course/DateTile';
import { LessonPlanModal } from './course/LessonPlanModal';
import { ScheduleLiveClassForm } from './course/ScheduleLiveClassForm';
import { LiveSessionRow } from './course/LiveSessionRow';
import { WeekAgendaRow } from './course/WeekAgendaRow';
import { useStudentClasses } from './course/useStudentClasses';

interface CourseOverviewTabProps {
  course: Course;
  addLessonSignal?: number;
  /** Classes of the course; loaded by the page so its header menus can use them too. */
  classSections: ClassSection[];
  scheduleLiveOpen: boolean;
  onCloseScheduleLive: () => void;
  initialSectionId?: string;
}

export const CourseOverviewTab: React.FC<CourseOverviewTabProps> = ({
  course,
  addLessonSignal = 0,
  classSections,
  scheduleLiveOpen,
  onCloseScheduleLive,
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

  const studentClasses = useStudentClasses(course.id, role === 'dosen');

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
  const [pastOpen, setPastOpen] = useState(false);
  const [expandedOutcomes, setExpandedOutcomes] = useState<Set<number>>(() => new Set());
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

  const { folded, visible } = useMemo(() => foldPastWeeks(overviewModel.weeks), [overviewModel.weeks]);
  const defaultOpenWeeks = (): number[] => {
    if (overviewModel.currentWeekNumber !== null) return [overviewModel.currentWeekNumber];
    // Between two weeks (a holiday, say) the next one matters, not one inside the folded past.
    if (folded.length > 0) return [visible[0].week];
    return getDefaultExpandedWeeks(weeklyGroups);
  };
  const [expandedWeeks, setExpandedWeeks] = useState<Set<number>>(() => new Set(defaultOpenWeeks()));

  const [lessonPlanTarget, setLessonPlanTarget] = useState<{
    section: CourseSection | null;
    week: number;
    title: string;
  } | null>(null);

  const classTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Start fresh when switching courses
  useEffect(() => {
    setExpandedOutcomes(new Set());
    setPastOpen(false);
    setExpandedWeeks(new Set(defaultOpenWeeks()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id]);

  // The current week can become known after the first render, once the semester dates load
  useEffect(() => {
    const current = overviewModel.currentWeekNumber;
    if (current !== null) setExpandedWeeks((prev) => (prev.has(current) ? prev : new Set(prev).add(current)));
  }, [course.id, overviewModel.currentWeekNumber]);

  const nextDefaultWeek = useMemo(() => {
    const maxWeek = overviewModel.weeks.reduce((max, w) => Math.max(max, w.week), 0);
    return Math.min(16, maxWeek + 1 || 1);
  }, [overviewModel.weeks]);

  // Adding a lesson asks for a title and topic first so one click never creates a live placeholder.
  const [creatingLesson, setCreatingLesson] = useState(false);
  const [addLessonDraft, setAddLessonDraft] = useState<{
    week: number;
    title: string;
    topic: string;
  } | null>(null);
  const builderFits = useWorkspaceMinWidth(DESKTOP_ONLY_MIN_WIDTH);
  const openAddLessonForWeek = (week: number, topic?: string) => {
    if (creatingLesson) return;
    if (!builderFits) {
      pushToast(t('courseOv.addLessonDesktopOnly'), 'info');
      return;
    }
    setAddLessonDraft({
      week,
      title: t('courseOv.newLesson.title', { week }),
      topic: topic?.trim() || t('courseOv.newLesson.topic'),
    });
  };

  const confirmAddLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addLessonDraft || creatingLesson) return;
    const title = addLessonDraft.title.trim();
    const topic = addLessonDraft.topic.trim() || t('courseOv.newLesson.topic');
    if (!title) return;
    setCreatingLesson(true);
    try {
      const created = await addLesson(course.id, {
        title,
        topic,
        week: addLessonDraft.week,
        type: 'reading',
        duration: '15 min',
        summary: t('courseOv.newLesson.summary'),
        content: '',
      });
      if (!created) return;
      setAddLessonDraft(null);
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

  if (role === 'admin') {
    return null;
  }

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

  const toggleOutcomes = (week: number) => {
    setExpandedOutcomes((prev) => {
      const next = new Set(prev);
      if (next.has(week)) next.delete(week);
      else next.add(week);
      return next;
    });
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

  const nextMeetingId = findNextMeetingId(
    overviewModel.weeks.flatMap((week) => week.meetings),
    now
  );
  const unfinishedInPast = folded.reduce((sum, w) => sum + w.materiCount - w.completedMateriCount, 0);
  const completedLessons = courseLessons.filter((l) => l.completed).length;
  const nextLesson = pickNextLesson(courseLessons, overviewModel.currentWeekNumber);
  const liveNow = actionStrip.liveHighlight?.isLiveNow ? actionStrip.liveHighlight.session : null;
  // Later tasks are already in their week, so they do not need a card of their own yet
  const dueTask =
    role === 'mahasiswa' &&
    actionStrip.dueHighlight &&
    isDueWithinTwoDays(actionStrip.dueHighlight.assignment.dueDate, todayIso)
      ? actionStrip.dueHighlight
      : null;
  const toGradeCount = courseSubmissions.filter((s) => s.status === 'submitted').length;
  const unsharedCount = courseSubmissions.filter((s) => s.status === 'graded' && !s.released).length;

  const meetingDayLabel = (dateIso: string, id: string): string | null => {
    if (id !== nextMeetingId) return null;
    const day = relativeMeetingDay(dateIso, todayIso);
    return day ? t(day === 'today' ? 'weeklyOv.day.today' : 'weeklyOv.day.tomorrow') : null;
  };

  const renderWeek = (week: WeeklyOverviewWeek) => {
    const isOpen = expandedWeeks.has(week.week);
    const dateRangeText = formatWeekDateRange(week.dateRange, displayLocale);
    const outcomesOpen = expandedOutcomes.has(week.week);
    const marker = resolveWeekMarker(week, role);
    const bodyId = `course-week-${week.week}`;
    return (
      <li
        key={week.week}
        className={`relative border-t border-[var(--border-subtle)] first:border-t-0 ${
          week.isCurrent
            ? 'before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-[var(--brand-action)]'
            : ''
        }`}
      >
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={bodyId}
          onClick={() => toggleWeek(week.week)}
          className="flex w-full items-center gap-3 px-4 py-3 min-h-12 text-left hover:bg-[var(--bg-surface-2)]/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]"
        >
          <span
            className={`w-8 shrink-0 text-xs font-semibold tabular-nums ${
              week.isCurrent ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'
            }`}
          >
            {t('courseWs.weekShort', { week: week.week })}
          </span>
          <span className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span
              className={`basis-full sm:basis-auto min-w-0 leading-snug ${
                week.isCurrent ? 'text-[15px]' : 'text-sm'
              } ${
                week.status === 'past'
                  ? 'font-medium text-[var(--text-ink-2)]'
                  : 'font-semibold text-[var(--text-ink)]'
              }`}
            >
              {week.title || t('courseWs.week', { week: week.week })}
            </span>
            {week.isCurrent && (
              <span className="rounded-md bg-[var(--brand-tint)] px-2 py-0.5 text-[11px] font-semibold text-[var(--brand-text)] whitespace-nowrap">
                {t('weeklyOv.badge.currentWeek')}
              </span>
            )}
            {dateRangeText && (
              <span className="sm:ml-auto text-[13px] font-semibold tabular-nums text-[var(--text-ink)] whitespace-nowrap">
                {dateRangeText}
              </span>
            )}
          </span>
          {marker === 'done' && (
            <CheckCircle2
              className="w-4 h-4 shrink-0 text-[var(--semantic-success)]"
              aria-label={t('weeklyOv.status.completed')}
            />
          )}
          {marker === 'unfinished' && (
            <Circle
              className="w-4 h-4 shrink-0 text-[var(--semantic-warning)]"
              aria-label={t('weeklyOv.status.unfinished')}
            />
          )}
          <ChevronDown
            className={`w-4 h-4 shrink-0 text-[var(--text-ink-3)] transition-transform duration-200 ${
              isOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        <AnimatedAccordion open={isOpen}>
          <div id={bodyId} className="pb-3 pl-4 sm:pl-[60px] pr-4">
            {week.meetings.length > 0 ? (
              <ul className="mb-3 grid gap-2.5 sm:grid-cols-2">
                {week.meetings.map((meeting) => (
                  <MeetingTile
                    key={meeting.id}
                    meeting={meeting}
                    isNext={meeting.id === nextMeetingId}
                    dayLabel={meetingDayLabel(meeting.dateIso, meeting.id)}
                  />
                ))}
              </ul>
            ) : (
              // No exact date is known, so only the usual class time is shown.
              (week.classLines.length > 0 || week.meetingDayTimeLabel) && (
                <p className="mb-2.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[13px] font-semibold tabular-nums text-[var(--text-ink-2)]">
                  {week.classLines.length > 0
                    ? week.classLines
                        .filter((line) => line.meetingScheduleLabel)
                        .map((line) => (
                          <span key={line.sectionId}>
                            {t('sections.label', { name: line.sectionName })}: {line.meetingScheduleLabel}
                          </span>
                        ))
                    : week.meetingDayTimeLabel}
                </p>
              )
            )}

            {week.agenda.length === 0 ? (
              <p className="border-t border-[var(--border-subtle)] py-3 text-xs text-[var(--text-ink-3)]">
                {t('weeklyOv.agenda.empty')}
              </p>
            ) : (
              week.agenda.map((item) => (
                <WeekAgendaRow
                  key={item.id}
                  course={course}
                  item={item}
                  now={now}
                  showClass={selectedClass === 'all'}
                  showMeetingDate={week.meetings.length > 1}
                  submission={
                    item.kind === 'assignment'
                      ? studentSubmissionByAssignment.get(item.assignment.id)
                      : undefined
                  }
                />
              ))
            )}

            {(role === 'dosen' || week.outcomeCodes.length > 0) && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-[var(--border-subtle)] pt-2 text-xs font-medium text-[var(--text-ink-2)]">
                {role === 'dosen' && (
                  <>
                    <button
                      type="button"
                      onClick={() => openAddLessonForWeek(week.week, week.title)}
                      className="inline-flex items-center gap-1.5 min-h-8 font-semibold text-[var(--brand-text)] hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('weeklyOv.addToWeek', { week: week.week })}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setLessonPlanTarget({ section: week.section ?? null, week: week.week, title: week.title })
                      }
                      className="inline-flex items-center gap-1.5 min-h-8 hover:text-[var(--text-ink)]"
                    >
                      <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
                      {t('lessonPlan.shortButton')}
                    </button>
                  </>
                )}
                {week.outcomeCodes.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={outcomesOpen}
                    onClick={() => toggleOutcomes(week.week)}
                    className="inline-flex items-center gap-1 min-h-8 hover:text-[var(--text-ink)]"
                  >
                    {t('weeklyOv.outcomes.toggle', { count: week.outcomeCodes.length })}
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-150 ${outcomesOpen ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                )}
                {outcomesOpen && (
                  <div className="basis-full flex flex-wrap gap-1.5 pb-1">
                    {week.outcomeCodes.map((code) => (
                      <span
                        key={code}
                        className="rounded-md border border-[var(--border-subtle)] px-2 py-0.5 text-[11px] font-medium"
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
      </li>
    );
  };

  return (
    <div className="space-y-3">
      {/* What needs attention now */}
      {liveNow && (
        <div className="flex items-center gap-3 rounded-xl bg-[var(--semantic-success-tint)] py-2 pl-4 pr-2">
          <Radio className="w-4 h-4 shrink-0 text-[var(--semantic-success)]" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm font-semibold text-[var(--text-ink)] truncate">
            <span className="text-[var(--semantic-success)]">{t('courseWs.stripLiveNow')}</span> · {liveNow.title}
          </p>
          <button
            type="button"
            onClick={() => navigate({ view: 'live_class', courseId: course.id, sessionId: liveNow.id })}
            className="min-h-9 shrink-0 rounded-lg bg-[var(--semantic-success-solid)] px-3.5 text-xs font-semibold text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]"
          >
            {t(role === 'dosen' ? 'courseWs.stripMonitorLive' : 'courseWs.stripOpenLive')}
          </button>
        </div>
      )}

      {role === 'dosen' && toGradeCount + unsharedCount > 0 && (
        <div
          className={`flex items-center gap-3 rounded-xl py-2 pl-4 pr-2 ${
            toGradeCount > 0
              ? 'bg-[var(--semantic-warning-tint)]'
              : 'border border-[var(--border-subtle)] bg-[var(--bg-surface)]'
          }`}
        >
          <p className="min-w-0 flex-1 flex flex-wrap gap-x-3 text-[13px] font-semibold tabular-nums">
            {toGradeCount > 0 && (
              <span className="text-[var(--semantic-warning)]">
                {t('courseWs.todoToGrade', { count: toGradeCount })}
              </span>
            )}
            {unsharedCount > 0 && (
              <span className="font-medium text-[var(--text-ink-2)]">
                {t('courseWs.todoUnshared', { count: unsharedCount })}
              </span>
            )}
          </p>
          <button
            type="button"
            onClick={() => navigate({ view: 'tugas', tab: 'perlu_dinilai', courseId: course.id })}
            className="min-h-9 shrink-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-semibold text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
          >
            {t('courseWs.todoReview')}
          </button>
        </div>
      )}

      {dueTask && (
        <button
          type="button"
          onClick={() =>
            navigate({ view: 'assignment', courseId: course.id, assignmentId: dueTask.assignment.id })
          }
          className={`flex w-full items-center gap-3 rounded-xl border bg-[var(--bg-surface)] p-2 pr-3 text-left hover:bg-[var(--bg-surface-2)]/60 ${
            dueTask.isOverdue ? 'border-[var(--brand-action)]/35' : 'border-[var(--border-subtle)]'
          }`}
        >
          <DateTile dateIso={dueTask.assignment.dueDate} tone={dueTask.isOverdue ? 'accent' : 'neutral'} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-[var(--text-ink)] truncate">
              {dueTask.assignment.title}
            </span>
            <span
              className={`block text-xs font-medium tabular-nums ${
                dueTask.isOverdue ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-3)]'
              }`}
            >
              {[
                dueTask.isOverdue ? t('courseWs.stripOverdue') : null,
                dueTask.assignment.dueTime
                  ? t('weeklyOv.assignment.dueAt', { time: formatJakartaTime24(dueTask.assignment.dueTime) })
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
          <ChevronRight className="w-4 h-4 shrink-0 text-[var(--text-ink-3)]" aria-hidden="true" />
        </button>
      )}

      {role === 'mahasiswa' && courseLessons.length > 0 && (
        <section className="flex flex-col gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 text-xs tabular-nums text-[var(--text-ink-3)]">
              <span className="h-1.5 w-16 overflow-hidden rounded-full bg-[var(--bg-surface-3)]" aria-hidden="true">
                <span
                  className="block h-full rounded-full bg-[var(--brand-action)]"
                  style={{ width: `${(completedLessons / courseLessons.length) * 100}%` }}
                />
              </span>
              {t('courseWs.materialProgress', { done: completedLessons, total: courseLessons.length })}
            </div>
            <p className="mt-1.5 text-[15px] font-semibold leading-snug text-[var(--text-ink)]">
              {nextLesson
                ? `${t('courseWs.weekShort', { week: nextLesson.week })} · ${nextLesson.title}`
                : t('courseWs.allMaterialDone')}
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              navigate(
                nextLesson
                  ? { view: 'lesson', courseId: course.id, lessonId: nextLesson.id }
                  : { view: 'latihan', courseId: course.id }
              )
            }
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--brand-action)] px-5 text-sm font-semibold text-white hover:bg-[var(--brand-action-hover)]"
          >
            {nextLesson ? (
              <Play className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            )}
            {t(nextLesson ? 'courseWs.continueLearning' : 'courseWs.selfPractice')}
          </button>
        </section>
      )}

      <ScheduleLiveClassForm
        course={course}
        open={scheduleLiveOpen}
        onClose={onCloseScheduleLive}
        classSections={classSections}
      />

      {classSwitchSpec.showSwitch && overviewModel.totalWeeks > 0 &&
        (classSwitchSpec.useDropdown ? (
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
        ))}

      {overviewModel.totalWeeks === 0 ? (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center space-y-3">
          <BookOpen className="w-6 h-6 text-[var(--text-ink-3)] opacity-50 mx-auto" aria-hidden="true" />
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
        <ol className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {folded.length > 0 && (
            <li>
              <button
                type="button"
                aria-expanded={pastOpen}
                onClick={() => setPastOpen((v) => !v)}
                className="flex w-full items-center gap-3 px-4 py-3 min-h-12 text-left text-sm font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)]"
              >
                <span className="min-w-0 flex-1 tabular-nums">
                  {t('weeklyOv.foldedPast', { from: folded[0].week, to: folded[folded.length - 1].week })}
                </span>
                {role === 'mahasiswa' &&
                  (unfinishedInPast > 0 ? (
                    <span className="shrink-0 text-xs font-semibold text-[var(--semantic-warning)]">
                      {t('weeklyOv.foldedUnfinished', { count: unfinishedInPast })}
                    </span>
                  ) : (
                    <CheckCircle2
                      className="w-4 h-4 shrink-0 text-[var(--semantic-success)]"
                      aria-label={t('weeklyOv.status.completed')}
                    />
                  ))}
                <ChevronDown
                  className={`w-4 h-4 shrink-0 text-[var(--text-ink-3)] transition-transform duration-200 ${
                    pastOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>
              <AnimatedAccordion open={pastOpen}>
                <ol className="border-t border-[var(--border-subtle)]">{folded.map(renderWeek)}</ol>
              </AnimatedAccordion>
            </li>
          )}
          {visible.map(renderWeek)}
        </ol>
      )}

      {overviewModel.unlinkedLiveSessions.length > 0 && (
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between gap-3 bg-[var(--bg-canvas)]/50">
            <div className="flex items-center gap-2.5 min-w-0">
              <Radio className="w-4 h-4 text-[var(--brand-text)] shrink-0" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[var(--text-ink)] truncate">
                {t('courseOv.otherLiveSessions')}
              </h3>
            </div>
            <span className="tabular-nums text-xs text-[var(--text-ink-3)] shrink-0">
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

      <LessonPlanModal
        open={lessonPlanTarget !== null}
        onClose={() => setLessonPlanTarget(null)}
        course={course}
        section={lessonPlanTarget?.section ?? null}
        fallbackWeek={lessonPlanTarget?.week ?? 1}
        fallbackTitle={lessonPlanTarget?.title ?? ''}
      />

      <AnimatedModal
        open={addLessonDraft !== null}
        onBackdropClick={() => {
          if (!creatingLesson) setAddLessonDraft(null);
        }}
        ariaLabelledBy="add-lesson-dialog-title"
        panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl"
      >
        <h3 id="add-lesson-dialog-title" className="text-base font-bold text-[var(--text-ink)]">
          {addLessonDraft ? t('courseOv.addLessonDialog.title', { week: addLessonDraft.week }) : ''}
        </h3>
        <form onSubmit={(e) => void confirmAddLesson(e)} className="space-y-3">
          <div>
            <label htmlFor="add-lesson-title" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
              {t('courseOv.addLessonDialog.titleLabel')}
            </label>
            <input
              id="add-lesson-title"
              autoFocus
              required
              value={addLessonDraft?.title ?? ''}
              onChange={(e) =>
                setAddLessonDraft((prev) => (prev ? { ...prev, title: e.target.value } : prev))
              }
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
            />
          </div>
          <div>
            <label htmlFor="add-lesson-topic" className="block text-xs font-medium text-[var(--text-ink-2)] mb-1">
              {t('courseOv.addLessonDialog.topicLabel')}
            </label>
            <input
              id="add-lesson-topic"
              value={addLessonDraft?.topic ?? ''}
              onChange={(e) =>
                setAddLessonDraft((prev) => (prev ? { ...prev, topic: e.target.value } : prev))
              }
              className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
            />
          </div>
          <p className="text-xs text-[var(--text-ink-3)]">
            {t('courseOv.addLessonDialog.visibleNote')}
          </p>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={creatingLesson}
              onClick={() => setAddLessonDraft(null)}
              className="px-3.5 py-2 rounded-lg border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={creatingLesson || !addLessonDraft?.title.trim()}
              className="px-3.5 py-2 rounded-lg bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
            >
              {creatingLesson ? t('common.saving') : t('courseOv.addLessonDialog.confirm')}
            </button>
          </div>
        </form>
      </AnimatedModal>
    </div>
  );
};
