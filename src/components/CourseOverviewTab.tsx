import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Clock,
  Download,
  FileText,
  LayoutGrid,
  Megaphone,
  PlayCircle,
  Plus,
  Presentation,
  Radio,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { Course, Lesson, LessonType } from '../types/lms';
import { downloadTextFile } from '../utils/formatters';
import { VisualBlocksRenderer } from './VisualBlocksRenderer';
import { useI18n } from '../i18n';
import { AnimatedAccordion, AnimatedModal } from './motion';
import {
  buildCourseActionStrip,
  getDefaultExpandedWeeks,
  groupLessonsByWeek,
} from '../shared/courseWorkspaceHelpers';
import { formatJakartaDateShort, formatJakartaTime24 } from '../shared/liveClassHelpers';
import { CourseAnnouncementsModal } from './course/CourseAnnouncementsModal';

interface CourseOverviewTabProps {
  course: Course;
  initialOpenLessonId?: string;
  addLessonSignal?: number;
}

export const CourseOverviewTab: React.FC<CourseOverviewTabProps> = ({
  course,
  initialOpenLessonId,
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
    toggleLessonComplete,
    addLesson,
    navigate,
  } = useLMS();
  const { t, locale } = useI18n();
  const displayLocale: 'id' | 'en' = locale === 'en' ? 'en' : 'id';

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

  const actionStrip = useMemo(
    () =>
      buildCourseActionStrip({
        role,
        liveSessions: courseLiveSessions,
        assignments: courseAssignments,
        submissions: courseSubmissions,
        currentStudentId: currentStudent.id,
        announcements: courseAnnouncements,
        locale: displayLocale,
      }),
    [
      role,
      courseLiveSessions,
      courseAssignments,
      courseSubmissions,
      currentStudent.id,
      courseAnnouncements,
      displayLocale,
    ]
  );

  const [expandedWeeks, setExpandedWeeks] = useState<Set<number>>(
    () => new Set(getDefaultExpandedWeeks(weeklyGroups, initialOpenLessonId))
  );

  // Reset default expanded week when switching courses
  useEffect(() => {
    setExpandedWeeks(new Set(getDefaultExpandedWeeks(weeklyGroups, initialOpenLessonId)));
  }, [course.id]);

  // Expand the week of any deep-linked lesson
  useEffect(() => {
    if (!initialOpenLessonId) return;
    const match = courseLessons.find((l) => l.id === initialOpenLessonId);
    if (match) {
      setExpandedWeeks((prev) => {
        if (prev.has(match.week)) return prev;
        const next = new Set(prev);
        next.add(match.week);
        return next;
      });
    }
  }, [initialOpenLessonId, courseLessons]);

  const [selectedLesson, setSelectedLesson] = useState<Lesson | null>(
    () => courseLessons.find((l) => l.id === initialOpenLessonId) ?? null
  );

  useEffect(() => {
    if (initialOpenLessonId) {
      const match = courseLessons.find((l) => l.id === initialOpenLessonId);
      if (match) setSelectedLesson(match);
    } else {
      setSelectedLesson(null);
    }
  }, [initialOpenLessonId, courseLessons]);

  const closeLessonModal = useCallback(() => {
    setSelectedLesson(null);
    if (initialOpenLessonId) {
      navigate({ view: 'course', courseId: course.id, tab: 'materi' });
    }
  }, [initialOpenLessonId, navigate, course.id]);

  useEffect(() => {
    if (!selectedLesson) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeLessonModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedLesson, closeLessonModal]);

  const nextDefaultWeek = useMemo(() => {
    const maxWeek = weeklyGroups.reduce((max, g) => Math.max(max, g.week), 0);
    return Math.min(16, maxWeek + 1 || 1);
  }, [weeklyGroups]);

  const [addLessonOpen, setAddLessonOpen] = useState(false);
  const [newLessonTitle, setNewLessonTitle] = useState('');
  const [newLessonWeek, setNewLessonWeek] = useState(nextDefaultWeek);
  const [newLessonTopic, setNewLessonTopic] = useState('');
  const [newLessonType, setNewLessonType] = useState<LessonType>('reading');
  const [newLessonDuration, setNewLessonDuration] = useState('15 min read');
  const [newLessonContent, setNewLessonContent] = useState('');

  // Respond to slim-header "+ Add lesson" trigger
  useEffect(() => {
    if (addLessonSignal > 0 && role === 'dosen') {
      setNewLessonWeek(nextDefaultWeek);
      setAddLessonOpen(true);
    }
  }, [addLessonSignal, role, nextDefaultWeek]);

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

  const openAddLessonForWeek = (week: number, topic?: string) => {
    setNewLessonWeek(week);
    setNewLessonTopic(topic ?? '');
    setAddLessonOpen(true);
  };

  const handleAddLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLessonTitle.trim()) return;
    const created = await addLesson(course.id, {
      title: newLessonTitle.trim(),
      topic: newLessonTopic.trim() || 'Weekly Topic',
      week: newLessonWeek,
      type: newLessonType,
      duration: newLessonDuration,
      summary: newLessonContent.slice(0, 140),
      content: newLessonContent || 'Lesson notes added by lecturer.',
    });
    if (!created) return;
    setExpandedWeeks((prev) => {
      const next = new Set(prev);
      next.add(created.week);
      return next;
    });
    setAddLessonOpen(false);
    setNewLessonTitle('');
    setNewLessonTopic('');
    setNewLessonContent('');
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
                      if (actionStrip.liveHighlight?.isLiveNow) {
                        navigate({
                          view: 'live_class',
                          courseId: course.id,
                          sessionId: actionStrip.liveHighlight.session.id,
                        });
                      } else {
                        navigate({ view: 'course', courseId: course.id, tab: 'jadwal' });
                      }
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
                      : t('courseWs.stripViewSchedule')}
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

          <div className="flex items-center gap-2">
            {role === 'dosen' ? (
              <>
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
                  onClick={async () => {
                    const created = await addLesson(course.id, {
                      title: `Week ${nextDefaultWeek} Interactive Lesson`,
                      topic: 'Interactive Module',
                      week: nextDefaultWeek,
                      type: 'reading',
                      duration: '15 min',
                      summary: 'Built with the visual drag-and-drop lesson studio.',
                      content: '',
                    });
                    if (!created) return;
                    navigate({
                      view: 'builder',
                      courseId: course.id,
                      targetType: 'lesson',
                      targetId: created.id,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--brand-text)] hover:border-[var(--brand-action)]/40 transition-colors whitespace-nowrap"
                >
                  <LayoutGrid className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                  <span className="hidden sm:inline">{t('courseOv.visualBuilder')}</span>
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
                          {t('courseWs.weekLessonsCount', { count: group.totalCount })}
                        </span>
                      )}

                      {role === 'dosen' && (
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
                      )}

                      <ChevronDown
                        className={`w-4 h-4 text-[var(--text-ink-3)] transition-transform duration-200 ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </div>
                  </div>

                  {/* Week Lessons List */}
                  <AnimatedAccordion open={isOpen}>
                    <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                      {group.lessons.length === 0 ? (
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
                        group.lessons.map((lesson) => {
                          const meta = lessonTypeMeta(lesson.type);
                          const isCurrent =
                            role === 'mahasiswa' &&
                            !lesson.completed &&
                            lesson.id === firstIncompleteId;

                          return (
                            <div
                              key={lesson.id}
                              onClick={() => setSelectedLesson(lesson)}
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
                        })
                      )}
                    </div>
                  </AnimatedAccordion>
                </div>
              );
            })}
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

      {/* Lesson Reader Modal */}
      <AnimatedModal
        open={Boolean(selectedLesson)}
        onBackdropClick={closeLessonModal}
        ariaLabel={selectedLesson?.title}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName={`bg-[var(--bg-surface)] rounded-[24px] border border-[var(--border-subtle)] shadow-2xl w-full max-h-[86vh] flex flex-col overflow-hidden ${
          selectedLesson?.elements && selectedLesson.elements.length > 0
            ? 'max-w-4xl'
            : 'max-w-2xl'
        }`}
      >
        {selectedLesson && (
          <>
            <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--brand-text)]">
                  {t('courseOv.lessonMeta', {
                    week: selectedLesson.week,
                    topic: selectedLesson.topic,
                    duration: selectedLesson.duration,
                  })}
                </p>
                <h3 className="text-lg font-bold text-[var(--text-ink)] truncate mt-0.5">
                  {selectedLesson.title}
                </h3>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {role === 'dosen' && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = selectedLesson.id;
                      setSelectedLesson(null);
                      navigate({
                        view: 'builder',
                        courseId: course.id,
                        targetType: 'lesson',
                        targetId,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--brand-text)] text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>{t('courseOv.editVisual')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeLessonModal}
                  aria-label={t('courseOv.closeLesson')}
                  className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] flex items-center justify-center text-[var(--text-ink-3)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-sm text-[var(--text-ink-2)] leading-relaxed">
              {selectedLesson.elements && selectedLesson.elements.length > 0 ? (
                <VisualBlocksRenderer elements={selectedLesson.elements} />
              ) : (
                <>
                  {selectedLesson.contentBlocks.map((block, i) => (
                    <p key={i}>{block}</p>
                  ))}

                  {selectedLesson.slides && selectedLesson.slides.length > 0 && (
                    <div className="space-y-2.5 pt-2">
                      <p className="text-xs font-bold text-[var(--text-ink-3)]">
                        {t('courseOv.slideHighlights')}
                      </p>
                      {selectedLesson.slides.map((sl, idx) => (
                        <div
                          key={idx}
                          className="p-4 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
                        >
                          <p className="font-bold text-[var(--text-ink)] text-xs">{sl.title}</p>
                          <ul className="mt-1.5 list-disc list-inside text-xs text-[var(--text-ink-2)] space-y-1">
                            {sl.points.map((pt, j) => (
                              <li key={j}>{pt}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {selectedLesson.attachments.length > 0 && (
                <div className="pt-2 space-y-2">
                  <p className="text-xs font-bold text-[var(--text-ink-3)]">
                    {t('courseOv.downloads')}
                  </p>
                  {selectedLesson.attachments.map((att) => (
                    <button
                      key={att.id}
                      type="button"
                      onClick={() => downloadTextFile(att.name, att.content)}
                      className="w-full px-4 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] hover:border-[var(--brand-action)]/40 flex items-center justify-between text-xs transition-colors"
                    >
                      <span className="font-semibold text-[var(--text-ink)]">{att.name}</span>
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--brand-text)]">
                        {att.size} <Download className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="px-6 py-3.5 border-t border-[var(--border-subtle)] flex items-center justify-between">
              {role === 'mahasiswa' ? (
                <button
                  type="button"
                  onClick={() => {
                    toggleLessonComplete(selectedLesson.id);
                    setSelectedLesson({
                      ...selectedLesson,
                      completed: !selectedLesson.completed,
                    });
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                    selectedLesson.completed
                      ? 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]'
                      : 'bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)] hover:bg-[var(--semantic-success-solid-hover)]'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {selectedLesson.completed
                      ? t('courseOv.completed')
                      : t('courseOv.markAsComplete')}
                  </span>
                </button>
              ) : (
                <span className="text-xs font-mono-tabular text-[var(--text-ink-3)]">
                  {t('courseOv.studentsCompleted', {
                    count: selectedLesson.studentsCompletedCount,
                  })}
                </span>
              )}
              <button
                type="button"
                onClick={closeLessonModal}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
              >
                {t('common.close')}
              </button>
            </div>
          </>
        )}
      </AnimatedModal>

      {/* Add Lesson Modal */}
      <AnimatedModal
        open={addLessonOpen}
        onBackdropClick={() => setAddLessonOpen(false)}
        scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
        panelClassName="bg-[var(--bg-surface)] rounded-[24px] border border-[var(--border-subtle)] shadow-2xl max-w-lg w-full overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h3 className="text-base font-bold text-[var(--text-ink)]">{t('courseOv.addLesson')}</h3>
          <button
            type="button"
            onClick={() => setAddLessonOpen(false)}
            aria-label={t('common.close')}
            className="w-8 h-8 rounded-lg border border-[var(--border-subtle)] hover:bg-[var(--bg-surface-2)] flex items-center justify-center text-[var(--text-ink-3)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <form onSubmit={handleAddLesson} className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
              {t('courseOv.lessonTitle')}
            </label>
            <input
              required
              value={newLessonTitle}
              onChange={(e) => setNewLessonTitle(e.target.value)}
              placeholder="Perfekt mit haben und sein (A2)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('courseOv.week')}
              </label>
              <input
                type="number"
                min={1}
                max={16}
                value={newLessonWeek}
                onChange={(e) => setNewLessonWeek(Number(e.target.value) || 1)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('courseOv.type')}
              </label>
              <select
                value={newLessonType}
                onChange={(e) => setNewLessonType(e.target.value as LessonType)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
              >
                <option value="reading">{t('courseOv.type.reading')}</option>
                <option value="slides">{t('courseOv.type.slides')}</option>
                <option value="video">{t('courseOv.type.video')}</option>
                <option value="lab">{t('courseOv.type.lab')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                {t('courseOv.duration')}
              </label>
              <input
                value={newLessonDuration}
                onChange={(e) => setNewLessonDuration(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
              {t('courseOv.topic')}
            </label>
            <input
              value={newLessonTopic}
              onChange={(e) => setNewLessonTopic(e.target.value)}
              placeholder="Grammatik A2"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
              {t('courseOv.lessonContent')}
            </label>
            <textarea
              rows={4}
              value={newLessonContent}
              onChange={(e) => setNewLessonContent(e.target.value)}
              placeholder={t('courseOv.contentPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAddLessonOpen(false)}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-3)]"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-lg text-xs font-semibold bg-[var(--brand-action)] text-white hover:bg-[var(--brand-action-hover)]"
            >
              {t('courseOv.publishLesson')}
            </button>
          </div>
        </form>
      </AnimatedModal>
    </div>
  );
};
