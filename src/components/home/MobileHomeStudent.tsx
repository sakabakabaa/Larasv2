import React, { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  Check,
  ChevronRight,
  Plus,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { StudentActionKind } from '../../shared/mobileHome';
import { MobileHeroCard } from './MobileHeroCard';
import { DotMatrixCourseTile } from '../courses/DotMatrixCodeGraphic';
import { FilterChipRail } from '../mobile/FilterChipRail';

export interface MobileHomeClassCard {
  title: string;
  courseCode: string;
  room: string;
  /** Phase sentence built by HomeDashboard, e.g. "Check-in closes in 00:12:03 · Data 101". */
  subtitle: string;
  /** Countdown digits (HH:MM:SS), shown large before the class opens. */
  timeText: string;
  progressPct: number | null;
  checkedIn?: { present: number; total: number };
}

export interface MobileHomeTask {
  id: string;
  title: string;
  subtitle: string;
  done: boolean;
  courseId?: string;
}

export interface MobileHomeCourseCard {
  id: string;
  title: string;
  coverImage: string;
  code?: string;
  accentColor?: string;
  progressPct: number;
  scorePct?: number;
  healthText?: string;
}

export interface MobileQuickActionTile {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  featured?: boolean;
  onClick: () => void;
}

export interface MobileAttendanceStats {
  present: number;
  absent: number;
  total: number;
  /** null when nothing has been recorded yet */
  pct: number | null;
}

export interface MobileProgressRingStats {
  primaryCount: number;
  total: number;
  centerLabel: string;
  centerSub: string;
  segments: { label: string; count: number; color: string }[];
}

export interface MobileFeedItem {
  id: string;
  title: string;
  meta: string;
  badge?: string;
  onClick: () => void;
}

export interface MobileHomeStudentProps {
  greeting: string;
  clockText: string;
  dateText: string;
  /** Shown right under the greeting. */
  notice?: React.ReactNode;
  nextAction: StudentActionKind;
  onNextAction: () => void;
  classCard: MobileHomeClassCard | null;
  assignment: { title: string; dueText: string | null; overdue: boolean } | null;
  lesson: { id: string; title: string; courseCode: string; courseId?: string } | null;
  dueSoon: MobileHomeTask[];
  onToggleTask: (taskId: string) => void;
  onAddTask?: (title: string) => void;
  onOpenLesson: () => void;
  courses: MobileHomeCourseCard[];
  onOpenCourse: (courseId: string) => void;
  onAllCourses: () => void;
  selectedCourseId?: string;
  onSelectCourseId?: (courseId: string) => void;
  quickActions?: MobileQuickActionTile[];
  attendanceStats?: MobileAttendanceStats;
  onOpenAttendance?: () => void;
  progressStats?: MobileProgressRingStats;
  onOpenTasks?: () => void;
  upcomingEvents?: MobileFeedItem[];
  recentAnnouncements?: MobileFeedItem[];
  recentMaterials?: MobileFeedItem[];
  onOpenCalendar?: () => void;
}

interface HeroContent {
  title: string;
  meta: string | null;
  big: string | null;
  subtitle: string | null;
  /** Subtitle is an overdue warning: rendered in the danger colour, text only. */
  subtitleOverdue?: boolean;
  progressPct: number | null;
  label: string;
}

export const MobileHomeStudent: React.FC<MobileHomeStudentProps> = ({
  greeting,
  clockText,
  dateText,
  notice,
  nextAction,
  onNextAction,
  classCard,
  assignment,
  lesson,
  dueSoon,
  onToggleTask,
  onAddTask,
  onOpenLesson,
  courses,
  onOpenCourse,
  onAllCourses,
  selectedCourseId = 'all',
  onSelectCourseId,
  quickActions = [],
  attendanceStats,
  onOpenAttendance,
  progressStats,
  onOpenTasks,
  upcomingEvents = [],
  recentAnnouncements = [],
  recentMaterials = [],
  onOpenCalendar,
}) => {
  const { t } = useI18n();
  const [activityTab, setActivityTab] = useState<'events' | 'announcements' | 'materials'>('events');
  const [addingTask, setAddingTask] = useState(false);
  const [newTaskText, setNewTaskText] = useState('');

  const hero = ((): HeroContent => {
    if ((nextAction === 'join_class' || nextAction === 'view_class') && classCard) {
      const beforeCheckin = nextAction === 'view_class';
      return {
        title: classCard.title,
        meta: classCard.room
          ? `${classCard.courseCode} · ${classCard.room}`
          : classCard.courseCode,
        big: classCard.timeText,
        subtitle: beforeCheckin
          ? t('mobileHome.checkInOpensIn', { time: classCard.timeText })
          : classCard.subtitle,
        progressPct: beforeCheckin ? null : classCard.progressPct,
        label: beforeCheckin ? t('mobileHome.viewClass') : t('mobileHome.joinClass'),
      };
    }
    if (nextAction === 'hand_in' && assignment) {
      return {
        title: assignment.title,
        meta: null,
        big: null,
        subtitle: assignment.dueText,
        subtitleOverdue: assignment.overdue,
        progressPct: null,
        label: t('mobileHome.handIn'),
      };
    }
    if (nextAction === 'continue_lesson' && lesson) {
      return {
        title: lesson.title,
        meta: lesson.courseCode,
        big: null,
        subtitle: null,
        progressPct: null,
        label: t('mobileHome.continueLesson'),
      };
    }
    return {
      title: t('mobileHome.allCaughtUp'),
      meta: null,
      big: null,
      subtitle: null,
      progressPct: null,
      label: t('mobileHome.viewCourses'),
    };
  })();

  const progress = hero.progressPct === null ? null : Math.min(100, Math.max(0, hero.progressPct));

  const courseChips = useMemo(
    () => [
      { id: 'all', label: t('homeDash.all') },
      ...courses.map((c) => ({
        id: c.id,
        label: c.code || c.title,
        accentColor: c.accentColor,
      })),
    ],
    [courses, t]
  );

  const visibleDueSoon = useMemo(
    () =>
      selectedCourseId === 'all'
        ? dueSoon
        : dueSoon.filter((task) => !task.courseId || task.courseId === selectedCourseId),
    [dueSoon, selectedCourseId]
  );

  const visibleCourses = useMemo(
    () =>
      selectedCourseId === 'all'
        ? courses
        : courses.filter((c) => c.id === selectedCourseId),
    [courses, selectedCourseId]
  );

  // Lesson ids are unique across tasks (custom tasks use their own ids), so an id match is a duplicate.
  const heroLessonId = nextAction === 'continue_lesson' && lesson ? lesson.id : null;
  const showContinueLearning =
    !!lesson &&
    lesson.id !== heroLessonId &&
    !visibleDueSoon.some((task) => task.id === lesson.id) &&
    (selectedCourseId === 'all' || !lesson.courseId || lesson.courseId === selectedCourseId);

  // Compact SVG donut geometry (52x52)
  const miniR = 20;
  const miniCirc = 2 * Math.PI * miniR;
  const attendanceDash = attendanceStats ? ((attendanceStats.pct ?? 0) / 100) * miniCirc : 0;
  const progressSegments = useMemo(() => {
    if (!progressStats) return [];
    let offset = 0;
    return progressStats.segments.map((seg) => {
      const len = (seg.count / Math.max(1, progressStats.total)) * miniCirc;
      const item = { ...seg, len, offset };
      offset += len;
      return item;
    });
  }, [progressStats, miniCirc]);

  const activeFeedItems =
    activityTab === 'events'
      ? upcomingEvents
      : activityTab === 'announcements'
      ? recentAnnouncements
      : recentMaterials;

  const activeFeedEmpty =
    activityTab === 'events'
      ? t('homeDash.noItemsDay')
      : activityTab === 'announcements'
      ? t('homeDash.noAnnouncements')
      : t('homeDash.noMaterials');

  const handleSubmitTask = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTaskText.trim();
    if (!trimmed || !onAddTask) return;
    onAddTask(trimmed);
    setNewTaskText('');
    setAddingTask(false);
  };

  return (
    <div className="pt-3 pb-4 space-y-4">
      {/* Compact greeting + YouTube-style horizontal course filter rail */}
      <div className="px-4 space-y-3">
        <div className="space-y-0.5">
          <h1 className="text-[22px] font-bold tracking-tight text-[var(--text-ink)] leading-[1.2]">
            {greeting}
          </h1>
          <p className="flex flex-wrap items-center gap-x-2 text-xs font-medium text-[var(--text-ink-3)]">
            <span className="font-mono-tabular font-semibold text-[var(--text-ink-2)]">{clockText}</span>
            <span aria-hidden="true">·</span>
            <span>{dateText}</span>
          </p>
        </div>

        {courses.length > 1 && onSelectCourseId && (
          <FilterChipRail
            items={courseChips}
            activeId={selectedCourseId}
            onSelect={onSelectCourseId}
            ariaLabel={t('mobileHome.yourCourses')}
            className="-mx-4 px-4 py-0.5"
          />
        )}
      </div>

      {notice}

      {/* 1. Next-action hero card */}
      <div className="px-4">
        <MobileHeroCard
          eyebrow={t('mobileHome.nextAction')}
          timeText={hero.big}
          title={hero.title}
          meta={hero.meta}
          subtitle={hero.subtitle}
          subtitleOverdue={hero.subtitleOverdue}
          progressPct={progress}
          ctaLabel={hero.label}
          onCta={onNextAction}
        />
      </div>

      {/* 2. Compact 4-column Quick Actions strip (mirrors desktop quick-action tiles) */}
      {quickActions.length > 0 && (
        <section aria-label={t('homeDash.quickActions')} className="px-4">
          <div className="grid grid-cols-4 gap-2">
            {quickActions.slice(0, 4).map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={tile.onClick}
                  className={`tactile-press h-[66px] rounded-[16px] px-1.5 flex flex-col items-center justify-center gap-1.5 transition-colors ${
                    tile.featured
                      ? 'bg-gradient-to-br from-[var(--brand-action)] to-[var(--brand-900)] text-white shadow-[0_8px_18px_rgba(179,38,30,0.22)]'
                      : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink-2)] active:bg-[var(--bg-surface-2)]'
                  }`}
                >
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      tile.featured ? 'text-white' : 'text-[var(--brand-text)]'
                    }`}
                  />
                  <span
                    className={`text-[10.5px] font-semibold tracking-tight leading-tight text-center truncate max-w-full ${
                      tile.featured ? 'text-white' : 'text-[var(--text-ink-2)]'
                    }`}
                  >
                    {tile.label}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Compact 2-Column Metric Widgets: Attendance + Assignments Progress */}
      {(attendanceStats || progressStats) && (
        <section className="px-4 grid grid-cols-2 gap-2.5">
          {attendanceStats && (
            <button
              type="button"
              onClick={onOpenAttendance}
              className="tactile-press rounded-[18px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3 text-left flex flex-col justify-between gap-2.5 active:bg-[var(--bg-surface-2)] transition-colors"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-bold text-[var(--text-ink)] tracking-tight truncate">
                  {t('homeDash.myAttendance')}
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
              </div>

              <div className="flex items-center gap-2.5">
                <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
                  <svg viewBox="0 0 52 52" className="w-12 h-12 -rotate-90">
                    <circle
                      cx="26"
                      cy="26"
                      r={miniR}
                      fill="none"
                      stroke="var(--border-subtle)"
                      strokeWidth="5"
                    />
                    <circle
                      cx="26"
                      cy="26"
                      r={miniR}
                      fill="none"
                      stroke="var(--semantic-success-solid)"
                      strokeWidth="5"
                      strokeLinecap={attendanceDash > 0 ? 'round' : 'butt'}
                      strokeDasharray={`${attendanceDash} ${miniCirc}`}
                    />
                  </svg>
                  <span className="absolute font-mono-tabular text-[11px] font-bold text-[var(--text-ink)]">
                    {attendanceStats.pct === null ? '–' : `${attendanceStats.pct}%`}
                  </span>
                </div>
                <div className="min-w-0 space-y-0.5 text-[11px]">
                  <p className="text-[var(--text-ink-2)] font-medium truncate">
                    {t('homeDash.present')}{' '}
                    <span className="font-mono-tabular font-semibold text-[var(--text-ink)]">
                      {attendanceStats.present}
                    </span>
                  </p>
                  <p className="text-[var(--text-ink-3)] truncate">
                    {t('homeDash.absent')}{' '}
                    <span className="font-mono-tabular font-semibold">
                      {attendanceStats.absent}
                    </span>
                  </p>
                </div>
              </div>
            </button>
          )}

          {progressStats && (
            <button
              type="button"
              onClick={onOpenTasks}
              className="tactile-press rounded-[18px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3 text-left flex flex-col justify-between gap-2.5 active:bg-[var(--bg-surface-2)] transition-colors"
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-bold text-[var(--text-ink)] tracking-tight truncate">
                  {t('homeDash.assignmentsProgress')}
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
              </div>

              <div className="flex items-center gap-2.5">
                <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
                  <svg viewBox="0 0 52 52" className="w-12 h-12 -rotate-90">
                    <circle
                      cx="26"
                      cy="26"
                      r={miniR}
                      fill="none"
                      stroke="var(--border-subtle)"
                      strokeWidth="5"
                    />
                    {progressSegments.map(
                      (seg) =>
                        seg.len > 0 && (
                          <circle
                            key={seg.label}
                            cx="26"
                            cy="26"
                            r={miniR}
                            fill="none"
                            stroke={seg.color}
                            strokeWidth="5"
                            strokeDasharray={`${Math.max(0, seg.len - 2)} ${miniCirc}`}
                            strokeDashoffset={-seg.offset}
                            strokeLinecap="round"
                          />
                        )
                    )}
                  </svg>
                  <span className="absolute font-mono-tabular text-[10px] font-bold text-[var(--text-ink)]">
                    {progressStats.primaryCount}/{progressStats.total}
                  </span>
                </div>
                <div className="min-w-0 space-y-0.5">
                  {progressStats.segments.slice(0, 3).map((seg) => (
                    <p key={seg.label} className="flex items-center gap-1.5 text-[10.5px] text-[var(--text-ink-2)] truncate">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: seg.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{seg.label}</span>
                      <span className="font-mono-tabular text-[var(--text-ink-3)] shrink-0">
                        {seg.count}
                      </span>
                    </p>
                  ))}
                </div>
              </div>
            </button>
          )}
        </section>
      )}

      {/* 4. Due soon / My Tasks: Threads-style edge-to-edge hairline feed with inline "+ New task" */}
      {(visibleDueSoon.length > 0 || onAddTask) && (
        <section>
          <div className="px-4 pb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
                {t('mobileHome.dueSoon')}
              </h2>
              <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-ink-3)]">
                {visibleDueSoon.length}
              </span>
            </div>
            {onAddTask && !addingTask && (
              <button
                type="button"
                onClick={() => setAddingTask(true)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)]"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('homeDash.newTask')}</span>
              </button>
            )}
          </div>

          <div className="bg-[var(--bg-surface)] border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            {addingTask && onAddTask && (
              <form onSubmit={handleSubmitTask} className="px-4 py-2.5 flex items-center gap-2">
                <input
                  autoFocus
                  value={newTaskText}
                  onChange={(e) => setNewTaskText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setAddingTask(false);
                      setNewTaskText('');
                    }
                  }}
                  placeholder={t('homeDash.taskPlaceholder')}
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-base sm:text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                />
                <button
                  type="submit"
                  className="min-h-[38px] px-3.5 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold shrink-0"
                >
                  {t('homeDash.add')}
                </button>
              </form>
            )}

            {visibleDueSoon.length === 0 ? (
              <p className="px-4 py-3.5 text-xs text-[var(--text-ink-3)]">
                {t('homeDash.noPending')}
              </p>
            ) : (
              visibleDueSoon.map((task) => (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onToggleTask(task.id)}
                  className="w-full min-h-[52px] px-4 py-3 flex items-center gap-3 text-left active:bg-[var(--bg-surface-2)] transition-colors"
                >
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                      task.done
                        ? 'bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)]'
                        : 'border-2 border-[var(--border-strong)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    {task.done && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block text-[13.5px] font-semibold truncate ${
                        task.done ? 'line-through text-[var(--text-ink-3)]' : 'text-[var(--text-ink)]'
                      }`}
                    >
                      {task.title}
                    </span>
                    <span className="block text-xs text-[var(--text-ink-3)] truncate mt-0.5">
                      {task.subtitle}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        </section>
      )}

      {/* 5. Compact Activity & Schedule Widget (Events / Announcements / Materials) */}
      <section className="space-y-2">
        <div className="px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'events' as const, label: t('homeDash.card.events'), count: upcomingEvents.length },
                { id: 'announcements' as const, label: t('homeDash.card.announcements'), count: recentAnnouncements.length },
                { id: 'materials' as const, label: t('homeDash.card.materials'), count: recentMaterials.length },
              ] as const
            ).filter((tab) => tab.id !== 'materials' || tab.count > 0).map((tab) => {
              const active = activityTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActivityTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 min-h-[30px] px-3 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-[var(--text-ink)] text-[var(--bg-surface)]'
                      : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`font-mono-tabular text-[10px] ${active ? 'opacity-75' : 'text-[var(--text-ink-3)]'}`}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
          {onOpenCalendar && activityTab === 'events' && (
            <button
              type="button"
              onClick={onOpenCalendar}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] shrink-0 whitespace-nowrap"
            >
              <CalendarIcon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('homeDash.fullCalendar')}</span>
            </button>
          )}
        </div>

        <div className="bg-[var(--bg-surface)] border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
          {activeFeedItems.length === 0 ? (
            <p className="px-4 py-3.5 text-xs text-[var(--text-ink-3)]">{activeFeedEmpty}</p>
          ) : (
            activeFeedItems.slice(0, 3).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[var(--bg-surface-2)] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {item.badge && (
                    <span className="w-7 h-7 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] font-mono-tabular text-[11px] font-bold flex items-center justify-center shrink-0">
                      {item.badge}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px] font-semibold text-[var(--text-ink)] truncate">
                      {item.title}
                    </p>
                    <p className="text-xs text-[var(--text-ink-3)] truncate mt-0.5">
                      {item.meta}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" aria-hidden="true" />
              </button>
            ))
          )}
        </div>
      </section>

      {/* Continue learning: hidden when the hero or a Due soon row already shows this lesson */}
      {showContinueLearning && lesson && (
        <section>
          <h2 className="px-4 pb-2 text-[11px] font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
            {t('mobileHome.continueLearning')}
          </h2>
          <button
            type="button"
            onClick={onOpenLesson}
            className="w-full min-h-[54px] bg-[var(--bg-surface)] border-y border-[var(--border-subtle)] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[var(--bg-surface-2)] transition-colors"
          >
            <span className="min-w-0">
              <span className="block text-[13.5px] font-semibold text-[var(--text-ink)] truncate">
                {lesson.title}
              </span>
              <span className="block text-xs text-[var(--text-ink-3)] truncate mt-0.5">
                {lesson.courseCode}
              </span>
            </span>
            <ChevronRight className="w-4 h-4 text-[var(--text-ink-3)] shrink-0" />
          </button>
        </section>
      )}

      {/* 6. My Courses: Full-width rich card when 1 course, horizontal strip when 2+ */}
      {visibleCourses.length > 0 && (
        <section className="space-y-2">
          <div className="px-4 flex items-center justify-between">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
              {t('mobileHome.yourCourses')}
            </h2>
            <button
              type="button"
              onClick={onAllCourses}
              className="min-h-[36px] px-1 text-xs font-semibold text-[var(--brand-text)]"
            >
              {t('mobileHome.allCourses')}
            </button>
          </div>

          {visibleCourses.length === 1 ? (
            <div className="px-4">
              {(() => {
                const course = visibleCourses[0];
                const barVal = course.scorePct ?? course.progressPct;
                return (
                  <button
                    type="button"
                    onClick={() => onOpenCourse(course.id)}
                    className="w-full rounded-[18px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2.5 flex items-center gap-3 text-left active:scale-[0.99] transition-transform"
                  >
                    <DotMatrixCourseTile
                      code={course.code || course.title}
                      className="h-20 w-28 shrink-0 rounded-[12px]"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5 pr-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-sm font-bold text-[var(--text-ink)] truncate">
                          {course.title}
                        </p>
                        <span className="font-mono-tabular text-xs font-bold text-[var(--brand-text)] shrink-0">
                          {barVal}%
                        </span>
                      </div>
                      {course.healthText && (
                        <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                          {course.healthText}
                        </p>
                      )}
                      <div className="h-1.5 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[var(--brand-action)] transition-all duration-300"
                          style={{ width: `${Math.min(100, Math.max(0, barVal))}%` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })()}
            </div>
          ) : (
            <div className="flex gap-3 overflow-x-auto no-scrollbar px-4 pb-1">
              {visibleCourses.map((course) => (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => onOpenCourse(course.id)}
                  className="w-44 shrink-0 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2 text-left transition-transform active:scale-[0.98]"
                >
                  <DotMatrixCourseTile
                    code={course.code || course.title}
                    className="h-22 w-full rounded-[11px]"
                  />
                  <div className="mt-2 px-0.5 flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[var(--text-ink)] truncate">{course.title}</p>
                    <span className="font-mono-tabular text-[11px] font-semibold text-[var(--brand-text)] shrink-0">
                      {course.progressPct}%
                    </span>
                  </div>
                  <div className="mt-1.5 mx-0.5 h-1 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--brand-action)]"
                      style={{ width: `${Math.min(100, Math.max(0, course.progressPct))}%` }}
                    />
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
