import React from 'react';
import { ChevronRight } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { LecturerActionKind } from '../../shared/mobileHome';
import { MobileHeroCard } from './MobileHeroCard';
import { CourseCoverImage } from '../course/CourseCoverImage';
import type { MobileHomeClassCard, MobileHomeCourseCard } from './MobileHomeStudent';

export interface MobileHomeTodayClass {
  id: string;
  title: string;
  courseCode: string;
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

  return (
    <div className="px-4 pt-4 pb-28 space-y-5">
      {/* Compact greeting: name, then clock and date on one small line */}
      <div className="space-y-1">
        <h1 className="text-[22px] font-bold tracking-tight text-[var(--text-ink)] leading-[1.2]">
          {greeting}
        </h1>
        <p className="flex flex-wrap items-center gap-x-2 text-xs font-medium text-[var(--text-ink-3)]">
          <span className="font-mono-tabular font-semibold text-[var(--text-ink-2)]">{clockText}</span>
          <span aria-hidden="true">·</span>
          <span>{dateText}</span>
        </p>
      </div>

      {/* Next-action card: same brand hero as desktop, the one primary button on the screen */}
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

      {/* Needs grading: count and preview; secondary actions only (hero holds the primary button).
          Hidden at zero, because the hero already says "Nothing waiting". */}
      {gradingCount > 0 && (
        <section className="bento-card p-4 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-[var(--text-ink)] tracking-tight">
              {t('mobileHome.needsGrading')}
            </h2>
            <span className="font-mono-tabular text-sm font-semibold text-[var(--brand-text)]">
              {gradingCount}
            </span>
          </div>
          {gradingPreview && (
            <p className="text-xs text-[var(--text-ink-3)] truncate">{gradingPreview}</p>
          )}
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={openGradeSheet}
              className="min-h-[44px] px-3 text-xs font-semibold text-[var(--brand-text)]"
            >
              {t('mobileHome.gradeNext')}
            </button>
            <button
              type="button"
              onClick={onOpenFullGrader}
              className="min-h-[44px] px-3 text-xs font-semibold text-[var(--text-ink-2)]"
            >
              {t('mobileHome.openFullGrader')}
            </button>
          </div>
        </section>
      )}

      {/* Drafts to review: opens the existing assistant drawer */}
      {draftsCount > 0 && (
        <button
          type="button"
          onClick={onOpenDrafts}
          className="w-full min-h-[44px] bento-card px-4 py-3 flex items-center justify-between gap-3 text-left"
        >
          <span className="text-sm font-semibold text-[var(--text-ink)]">
            {t('mobileHome.draftsToReview')}
          </span>
          <span className="flex items-center gap-2">
            <span className="font-mono-tabular text-sm font-semibold text-[var(--brand-text)]">
              {draftsCount}
            </span>
            <ChevronRight className="w-4 h-4 text-[var(--text-ink-3)]" />
          </span>
        </button>
      )}

      {/* Today's classes: max three rows */}
      {todaysClasses.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-base font-bold text-[var(--text-ink)] tracking-tight">
            {t('mobileHome.todaysClasses')}
          </h2>
          <ul className="bento-card px-4 divide-y divide-[var(--border-subtle)]">
            {todaysClasses.map((session) => (
              <li key={session.id}>
                <button
                  type="button"
                  onClick={() => onOpenClass(session.id)}
                  className="w-full min-h-[44px] py-2.5 flex items-center justify-between gap-3 text-left"
                >
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-[var(--text-ink)] truncate">
                      {session.title}
                    </span>
                    <span className="block text-[11px] text-[var(--text-ink-3)] truncate">
                      {session.courseCode}
                    </span>
                  </span>
                  <span className="font-mono-tabular text-xs font-semibold text-[var(--text-ink-2)] shrink-0">
                    {session.startTime}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Your courses: small horizontal strip, last on the page */}
      {courses.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--text-ink)] tracking-tight">
              {t('mobileHome.yourCourses')}
            </h2>
            <button
              type="button"
              onClick={onAllCourses}
              className="min-h-[44px] px-2 text-xs font-semibold text-[var(--brand-text)]"
            >
              {t('mobileHome.allCourses')}
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-4 px-4 pb-1">
            {courses.map((course) => (
              <button
                key={course.id}
                type="button"
                onClick={() => onOpenCourse(course.id)}
                className="w-36 shrink-0 bento-card !rounded-[18px] p-2 text-left transition-transform active:scale-[0.98]"
              >
                <div className="h-20 rounded-[12px] overflow-hidden bg-[var(--bg-surface-3)]">
                  <CourseCoverImage
                    src={course.coverImage}
                    alt=""
                    code={course.code}
                    accentColor={course.accentColor}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="mt-2 px-1 flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[var(--text-ink)] truncate">{course.title}</p>
                  <span className="font-mono-tabular text-[11px] font-semibold text-[var(--brand-text)] shrink-0">
                    {course.progressPct}%
                  </span>
                </div>
                {course.toGradeCount > 0 && (
                  <p className="mt-0.5 px-1 text-[11px] text-[var(--text-ink-3)] truncate">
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
