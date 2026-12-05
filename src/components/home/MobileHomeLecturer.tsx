import React, { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { LecturerActionKind } from '../../shared/mobileHome';
import { MobileHeroCard } from './MobileHeroCard';
import { DotMatrixCourseTile } from '../courses/DotMatrixCodeGraphic';
import { FilterChipRail } from '../mobile/FilterChipRail';
import type { MobileHomeClassCard, MobileHomeCourseCard } from './MobileHomeStudent';

export interface MobileHomeTodayClass {
  id: string;
  title: string;
  courseCode: string;
  courseId?: string;
  startTime: string;
}

export interface MobileHomeLecturerCourseCard extends MobileHomeCourseCard {
  toGradeCount: number;
}

export interface MobileHomeLecturerProps {
  greeting: string;
  clockText: string;
  dateText: string;
  nextAction: LecturerActionKind;
  onNextAction: () => void;
  classCard: MobileHomeClassCard | null;
  gradingCount: number;
  /** One-line preview of the oldest submission waiting to be graded. */
  gradingPreview: string | null;
  /** Opens the phone quick-grade sheet. Falls back to the full grader when absent. */
  onOpenGradeSheet?: () => void;
  onOpenFullGrader: () => void;
  draftsCount: number;
  onOpenDrafts: () => void;
  todaysClasses: MobileHomeTodayClass[];
  onOpenClass: (sessionId: string) => void;
  courses: MobileHomeLecturerCourseCard[];
  onOpenCourse: (courseId: string) => void;
  onAllCourses: () => void;
  selectedCourseId?: string;
  onSelectCourseId?: (courseId: string) => void;
}

export const MobileHomeLecturer: React.FC<MobileHomeLecturerProps> = ({
  greeting,
  clockText,
  dateText,
  nextAction,
  onNextAction,
  classCard,
  gradingCount,
  gradingPreview,
  onOpenGradeSheet,
  onOpenFullGrader,
  draftsCount,
  onOpenDrafts,
  todaysClasses,
  onOpenClass,
  courses,
  onOpenCourse,
  onAllCourses,
  selectedCourseId = 'all',
  onSelectCourseId,
}) => {
  const { t } = useI18n();
  const openGradeSheet = onOpenGradeSheet ?? onOpenFullGrader;

  // Hero content mirrors pickLecturerAction. Only this card carries a primary button.
  const showClassHero = nextAction === 'open_class' && classCard !== null;
  const heroTitle = showClassHero
    ? classCard.title
    : nextAction === 'grade_next'
    ? t('mobileHome.waitingToGrade', { count: gradingCount })
    : t('mobileHome.nothingWaiting');
  const heroMeta = showClassHero
    ? classCard.room
      ? `${classCard.courseCode} · ${classCard.room}`
      : classCard.courseCode
    : nextAction === 'grade_next'
    ? gradingPreview
    : null;
  const heroLabel =
    nextAction === 'open_class'
      ? t('mobileHome.openClass')
      : nextAction === 'grade_next'
      ? t('mobileHome.gradeNext')
      : t('mobileHome.viewCourses');

  const courseChips = useMemo(
    () => [
      { id: 'all', label: t('homeDash.all') },
      ...courses.map((c) => ({
        id: c.id,
        label: c.code || c.title,
        accentColor: c.accentColor,
        count: c.toGradeCount > 0 ? c.toGradeCount : undefined,
      })),
    ],
    [courses, t]
  );

  const visibleTodaysClasses = useMemo(
    () =>
      selectedCourseId === 'all'
        ? todaysClasses
        : todaysClasses.filter((s) => !s.courseId || s.courseId === selectedCourseId),
    [todaysClasses, selectedCourseId]
  );

  const visibleCourses = useMemo(
    () =>
      selectedCourseId === 'all'
        ? courses
        : courses.filter((c) => c.id === selectedCourseId),
    [courses, selectedCourseId]
  );

  const hasActionFeed = gradingCount > 0 || draftsCount > 0;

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
          timeText={showClassHero ? classCard.timeText : null}
          title={heroTitle}
          meta={heroMeta}
          subtitle={showClassHero ? classCard.subtitle : null}
          extra={
            showClassHero && classCard.checkedIn
              ? t('mobileHome.checkedIn', {
                  present: classCard.checkedIn.present,
                  total: classCard.checkedIn.total,
                })
              : null
          }
          progressPct={showClassHero ? classCard.progressPct : null}
          ctaLabel={heroLabel}
          onCta={onNextAction}
        />
      </div>

      {/* Needs grading & drafts: Threads-style edge-to-edge action block */}
      {hasActionFeed && (
        <section className="bg-[var(--bg-surface)] border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
          {gradingCount > 0 && (
            <div className="px-4 py-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[14px] font-bold text-[var(--text-ink)] tracking-tight">
                    {t('mobileHome.needsGrading')}
                  </h2>
                  {gradingPreview && (
                    <p className="text-xs text-[var(--text-ink-3)] truncate mt-0.5">
                      {gradingPreview}
                    </p>
                  )}
                </div>
                <span className="px-2.5 py-0.5 rounded-full font-mono-tabular text-xs font-bold bg-[var(--brand-tint)] text-[var(--brand-text)] shrink-0">
                  {gradingCount}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={openGradeSheet}
                  className="min-h-[38px] px-3.5 rounded-full bg-[var(--brand-tint)] text-xs font-semibold text-[var(--brand-text)] active:opacity-80 transition-opacity"
                >
                  {t('mobileHome.gradeNext')}
                </button>
                <button
                  type="button"
                  onClick={onOpenFullGrader}
                  className="min-h-[38px] px-3.5 rounded-full bg-[var(--bg-surface-2)] text-xs font-semibold text-[var(--text-ink-2)] active:bg-[var(--bg-surface-3)] transition-colors"
                >
                  {t('mobileHome.openFullGrader')}
                </button>
              </div>
            </div>
          )}

          {draftsCount > 0 && (
            <button
              type="button"
              onClick={onOpenDrafts}
              className="w-full min-h-[52px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[var(--bg-surface-2)] transition-colors"
            >
              <span className="text-[13.5px] font-semibold text-[var(--text-ink)]">
                {t('mobileHome.draftsToReview')}
              </span>
              <span className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-full font-mono-tabular text-xs font-bold bg-[var(--brand-tint)] text-[var(--brand-text)]">
                  {draftsCount}
                </span>
                <ChevronRight className="w-4 h-4 text-[var(--text-ink-3)]" />
              </span>
            </button>
          )}
        </section>
      )}

      {/* Today's classes: Threads-style edge-to-edge hairline list */}
      {visibleTodaysClasses.length > 0 && (
        <section>
          <h2 className="px-4 pb-2 text-[11px] font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
            {t('mobileHome.todaysClasses')}
          </h2>
          <ul className="bg-[var(--bg-surface)] border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            {visibleTodaysClasses.map((session) => (
              <li key={session.id}>
                <button
                  type="button"
                  onClick={() => onOpenClass(session.id)}
                  className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[var(--bg-surface-2)] transition-colors"
                >
                  <span className="min-w-0">
                    <span className="block text-[13.5px] font-semibold text-[var(--text-ink)] truncate">
                      {session.title}
                    </span>
                    <span className="block text-xs text-[var(--text-ink-3)] truncate mt-0.5">
                      {session.courseCode}
                    </span>
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-[var(--bg-surface-2)] font-mono-tabular text-xs font-semibold text-[var(--text-ink-2)] shrink-0">
                    {session.startTime}
                  </span>
                </button>
              </li>
            ))}
          </ul>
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
                {course.toGradeCount > 0 && (
                  <p className="mt-0.5 px-0.5 text-[11px] text-[var(--text-ink-3)] truncate">
                    {t('mobileHome.toGrade', { count: course.toGradeCount })}
                  </p>
                )}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
