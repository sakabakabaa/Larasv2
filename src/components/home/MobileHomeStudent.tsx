import React, { useMemo } from 'react';
import { Check, ChevronRight } from 'lucide-react';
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
}

export interface MobileHomeStudentProps {
  greeting: string;
  clockText: string;
  dateText: string;
  nextAction: StudentActionKind;
  onNextAction: () => void;
  classCard: MobileHomeClassCard | null;
  assignment: { title: string; dueText: string | null; overdue: boolean } | null;
  lesson: { id: string; title: string; courseCode: string; courseId?: string } | null;
  dueSoon: MobileHomeTask[];
  onToggleTask: (taskId: string) => void;
  onOpenLesson: () => void;
  courses: MobileHomeCourseCard[];
  onOpenCourse: (courseId: string) => void;
  onAllCourses: () => void;
  selectedCourseId?: string;
  onSelectCourseId?: (courseId: string) => void;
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
  nextAction,
  onNextAction,
  classCard,
  assignment,
  lesson,
  dueSoon,
  onToggleTask,
  onOpenLesson,
  courses,
  onOpenCourse,
  onAllCourses,
  selectedCourseId = 'all',
  onSelectCourseId,
}) => {
  const { t } = useI18n();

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

      {/* Next-action card: the one primary focal card on the screen */}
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

      {/* Due soon: Threads-style edge-to-edge hairline feed */}
      {visibleDueSoon.length > 0 && (
        <section>
          <div className="px-4 pb-2 flex items-center justify-between">
            <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
              {t('mobileHome.dueSoon')}
            </h2>
            <span className="font-mono-tabular text-[11px] font-semibold text-[var(--text-ink-3)]">
              {visibleDueSoon.length}
            </span>
          </div>
          <ul className="bg-[var(--bg-surface)] border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            {visibleDueSoon.map((task) => (
              <li key={task.id}>
                <button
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
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Continue learning: edge-to-edge Threads-style row */}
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

      {/* Your courses: YouTube-style horizontal media strip */}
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
          <div className="flex gap-3 overflow-x-auto no-scrollbar px-4 pb-1">
            {visibleCourses.map((course) => (
              <button
                key={course.id}
                type="button"
                onClick={() => onOpenCourse(course.id)}
                className="w-40 shrink-0 rounded-[16px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2 text-left transition-transform active:scale-[0.98]"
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
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
