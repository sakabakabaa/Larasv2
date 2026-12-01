import React from 'react';
import { Radio } from 'lucide-react';
import type { Course, LiveClassSession } from '../../types/lms';
import type { TranslateFn } from '../../i18n';
import type {
  NextClassResult,
  StudentCardSummaryResult,
} from '../../shared/courseOverview';
import { isCustomCoverImage } from '../../shared/courseOverview';
import { CourseCoverImage } from '../course/CourseCoverImage';
import { formatNextClassLine, formatShortDate } from './courseFormatting';

export interface StudentCourseItem {
  course: Course;
  termLabel: string;
  isPast: boolean;
  summary: StudentCardSummaryResult;
  liveSession: LiveClassSession | null;
}

export interface StudentSummaryMetrics {
  nextClassItem: { course: Course; next: NextClassResult } | null;
  dueNext7DaysCount: number;
  totalNewItems: number;
}

interface StudentSummaryStripProps {
  metrics: StudentSummaryMetrics;
  locale: 'id' | 'en';
  t: TranslateFn;
  onOpenCourse: (courseId: string) => void;
}

export const StudentSummaryStrip: React.FC<StudentSummaryStripProps> = ({
  metrics,
  locale,
  t,
  onOpenCourse,
}) => {
  const nextFormatted = metrics.nextClassItem
    ? formatNextClassLine(metrics.nextClassItem.next, locale, t)
    : null;

  return (
    <section
      aria-label={t('coursesDir.summary.label')}
      className="flex overflow-x-auto snap-x snap-mandatory gap-3 -mx-4 px-4 pb-1 no-scrollbar sm:mx-0 sm:px-0 sm:overflow-visible sm:grid sm:grid-cols-3"
    >
      {/* 1. Next class */}
      <button
        type="button"
        disabled={!metrics.nextClassItem}
        onClick={() => {
          if (metrics.nextClassItem) onOpenCourse(metrics.nextClassItem.course.id);
        }}
        className="snap-start min-w-[220px] sm:min-w-0 flex-1 text-left rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 transition-colors hover:border-[var(--border-strong)] disabled:hover:border-[var(--border-subtle)] disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40"
      >
        <p className="text-xs font-medium text-[var(--text-ink-3)] truncate">
          {t('coursesDir.summary.nextClass')}
        </p>
        {metrics.nextClassItem && nextFormatted ? (
          <>
            <p className="mt-1.5 text-sm font-semibold text-[var(--text-ink)] tabular-nums truncate">
              {nextFormatted.primary}
            </p>
            <p className="mt-0.5 text-xs text-[var(--text-ink-2)] truncate">
              <span className="font-mono-tabular font-semibold text-[var(--brand-text)]">
                {metrics.nextClassItem.course.code}
              </span>
              {nextFormatted.secondary ? ` · ${nextFormatted.secondary}` : ''}
            </p>
          </>
        ) : (
          <p className="mt-1.5 text-sm font-medium text-[var(--text-ink-3)]">
            {t('coursesDir.nextClass.none')}
          </p>
        )}
      </button>

      {/* 2. Assignments due in next 7 days */}
      <div className="snap-start min-w-[196px] sm:min-w-0 flex-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5">
        <p className="text-xs font-medium text-[var(--text-ink-3)] truncate">
          {t('coursesDir.summary.dueNext7Days')}
        </p>
        <p
          className={`mt-1.5 text-xl font-bold font-mono-tabular leading-tight ${
            metrics.dueNext7DaysCount > 0
              ? 'text-[var(--semantic-warning)]'
              : 'text-[var(--text-ink)]'
          }`}
        >
          {metrics.dueNext7DaysCount}
        </p>
        <p className="mt-0.5 text-xs text-[var(--text-ink-3)] truncate">
          {metrics.dueNext7DaysCount > 0
            ? t('coursesDir.summary.dueNext7DaysSub', {
                count: metrics.dueNext7DaysCount,
              })
            : t('coursesDir.student.noOpenDeadlines')}
        </p>
      </div>

      {/* 3. New / unopened items */}
      <div className="snap-start min-w-[196px] sm:min-w-0 flex-1 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5">
        <p className="text-xs font-medium text-[var(--text-ink-3)] truncate">
          {t('coursesDir.summary.newItems')}
        </p>
        <p
          className={`mt-1.5 text-xl font-bold font-mono-tabular leading-tight ${
            metrics.totalNewItems > 0 ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink)]'
          }`}
        >
          {metrics.totalNewItems}
        </p>
        <p className="mt-0.5 text-xs text-[var(--text-ink-3)] truncate">
          {metrics.totalNewItems > 0
            ? t('coursesDir.summary.newItemsSub')
            : t('coursesDir.summary.nothingNew')}
        </p>
      </div>
    </section>
  );
};

interface StudentCourseCardsProps {
  items: StudentCourseItem[];
  locale: 'id' | 'en';
  t: TranslateFn;
  onOpenCourse: (courseId: string) => void;
  onOpenAssignments: (courseId: string) => void;
  onOpenGrades: (courseId: string) => void;
}

export const StudentCourseCards: React.FC<StudentCourseCardsProps> = ({
  items,
  locale,
  t,
  onOpenCourse,
  onOpenAssignments,
  onOpenGrades,
}) => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {items.map((item) => {
        const { course, isPast, summary, liveSession } = item;
        const hasCustomCover = isCustomCoverImage(course.coverImage);
        const bandColor = isPast ? 'var(--border-strong)' : course.accentColor;
        const nextLine = formatNextClassLine(summary.nextClass, locale, t);
        const classDisplay = summary.enrolledClassName
          ? t('coursesDir.student.classLabel', { name: summary.enrolledClassName })
          : t('coursesDir.student.classNotAssigned');

        // Assignments fact value
        let assignmentValue: string;
        let assignmentTone = 'text-[var(--text-ink-3)]';
        if (summary.openRevisionRequestsCount > 0) {
          assignmentValue = t('coursesDir.student.revisionRequested', {
            count: summary.openRevisionRequestsCount,
          });
          assignmentTone = 'text-[var(--semantic-warning)] font-medium';
        } else if (summary.nextOpenDeadline) {
          assignmentValue = t('coursesDir.student.nextDeadline', {
            title: summary.nextOpenDeadline.title,
            date: formatShortDate(summary.nextOpenDeadline.dueDate, locale),
          });
          assignmentTone = 'text-[var(--text-ink)] font-medium';
        } else {
          assignmentValue = t('coursesDir.student.noOpenDeadlines');
        }

        // Latest released grade value (strictly release-gated)
        let latestGradeValue: string;
        let latestGradeTone = 'text-[var(--text-ink-3)]';
        if (summary.latestReleasedGrade) {
          latestGradeValue = t('coursesDir.student.scoreValue', {
            score: summary.latestReleasedGrade.score,
            max: summary.latestReleasedGrade.maxPoints,
          });
          latestGradeTone = 'font-mono-tabular font-semibold text-[var(--text-ink)]';
        } else if (summary.hasSubmittedAwaitingRelease) {
          latestGradeValue = t('coursesDir.student.waitingRelease');
        } else {
          latestGradeValue = t('coursesDir.student.noGradesYet');
        }

        // Attendance value (strictly publish-gated)
        let attendanceValue: string;
        let attendanceTone = 'text-[var(--text-ink-3)]';
        if (!summary.attendancePublished) {
          attendanceValue = t('coursesDir.student.shownOncePublished');
        } else if (summary.attendancePct !== null) {
          attendanceValue = `${summary.attendancePct}%`;
          attendanceTone = 'font-mono-tabular font-semibold text-[var(--text-ink)]';
        } else {
          attendanceValue = t('coursesDir.student.noAttendanceYet');
        }

        return (
          <article
            key={course.id}
            className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden flex flex-col transition-colors hover:border-[var(--border-strong)] ${
              isPast ? 'opacity-90' : ''
            }`}
          >
            {/* Top accent band (muted for past courses) or compact custom cover banner */}
            {hasCustomCover ? (
              <div className="relative h-24 w-full overflow-hidden bg-[var(--bg-surface-2)]">
                <CourseCoverImage
                  src={course.coverImage}
                  alt={course.title}
                  code={course.code}
                  accentColor={course.accentColor}
                  className={`w-full h-full object-cover ${isPast ? 'grayscale opacity-75' : ''}`}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-transparent to-transparent" />
              </div>
            ) : (
              <div
                className="h-1.5 w-full shrink-0"
                style={{ backgroundColor: bandColor }}
                aria-hidden="true"
              />
            )}

            <div className="p-4 sm:p-5 flex-1 flex flex-col gap-4">
              {/* Header */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`font-mono-tabular text-xs font-semibold truncate ${
                        isPast ? 'text-[var(--text-ink-3)]' : 'text-[var(--brand-text)]'
                      }`}
                    >
                      {course.code}
                    </span>
                    {item.termLabel && (
                      <>
                        <span className="text-[var(--text-ink-3)]" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-xs text-[var(--text-ink-3)] truncate">
                          {item.termLabel}
                        </span>
                      </>
                    )}
                    {liveSession && !isPast && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--semantic-success)] whitespace-nowrap shrink-0">
                        <Radio className="w-3 h-3" aria-hidden="true" />
                        {t('coursesDir.live')}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {summary.newItemsCount > 0 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] whitespace-nowrap tabular-nums">
                        {t('coursesDir.student.newBadge', { count: summary.newItemsCount })}
                      </span>
                    )}
                    {isPast && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] whitespace-nowrap">
                        {t('coursesDir.status.past')}
                      </span>
                    )}
                  </div>
                </div>

                <h2 className="text-base sm:text-[17px] font-semibold tracking-tight text-[var(--text-ink)] leading-snug">
                  <button
                    type="button"
                    onClick={() => onOpenCourse(course.id)}
                    className="text-left hover:text-[var(--brand-text)] transition-colors focus-visible:outline-none focus-visible:underline"
                  >
                    {course.title}
                  </button>
                </h2>

                <p className="text-xs text-[var(--text-ink-3)] truncate">
                  <span>{course.instructor}</span>
                  <span aria-hidden="true"> · </span>
                  <span>{classDisplay}</span>
                </p>
              </div>

              {/* Next class block */}
              <div className="rounded-xl bg-[var(--bg-surface-2)] px-3.5 py-2.5 flex items-baseline justify-between gap-3 text-xs">
                <span className="font-medium text-[var(--text-ink-3)] shrink-0">
                  {t('coursesDir.nextClass.label')}
                </span>
                <div className="text-right min-w-0 tabular-nums">
                  <span
                    className={
                      summary.nextClass
                        ? 'font-semibold text-[var(--text-ink)]'
                        : 'text-[var(--text-ink-3)]'
                    }
                  >
                    {nextLine.primary}
                  </span>
                  {nextLine.secondary && (
                    <span className="block sm:inline text-[var(--text-ink-3)] sm:ml-1.5">
                      <span className="hidden sm:inline" aria-hidden="true">
                        ·{' '}
                      </span>
                      {nextLine.secondary}
                    </span>
                  )}
                </div>
              </div>

              {/* Progress bar (hidden when no plan dates exist) */}
              {summary.progress.kind !== 'no_dates' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-ink-2)] tabular-nums">
                      {summary.progress.kind === 'upcoming'
                        ? t('coursesDir.progress.startsIn', {
                            count: summary.progress.daysUntilStart ?? 1,
                          })
                        : t('coursesDir.progress.weekOf', {
                            current: summary.progress.currentWeek,
                            total: summary.progress.totalWeeks,
                          })}
                    </span>
                    {summary.progress.kind === 'in_progress' && (
                      <span className="font-mono-tabular text-[var(--text-ink-3)]">
                        {summary.progress.percent}%
                      </span>
                    )}
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${summary.progress.percent}%`,
                        backgroundColor: bandColor,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Three student-safe fact rows */}
              <dl className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] text-xs">
                <div className="py-2.5 flex items-baseline justify-between gap-3">
                  <dt className="text-[var(--text-ink-3)] font-medium shrink-0">
                    {t('coursesDir.student.rowAssignments')}
                  </dt>
                  <dd className={`text-right min-w-0 truncate tabular-nums ${assignmentTone}`}>
                    {assignmentValue}
                  </dd>
                </div>

                <div className="py-2.5 flex items-baseline justify-between gap-3">
                  <dt className="text-[var(--text-ink-3)] font-medium shrink-0">
                    {t('coursesDir.student.rowLatestGrade')}
                  </dt>
                  <dd className={`text-right min-w-0 truncate ${latestGradeTone}`}>
                    {latestGradeValue}
                  </dd>
                </div>

                <div className="py-2.5 flex items-baseline justify-between gap-3">
                  <dt className="text-[var(--text-ink-3)] font-medium shrink-0">
                    {t('coursesDir.student.rowAttendance')}
                  </dt>
                  <dd className={`text-right min-w-0 truncate ${attendanceTone}`}>
                    {attendanceValue}
                  </dd>
                </div>
              </dl>

              {/* Actions */}
              <div className="mt-auto pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenCourse(course.id)}
                  className={`min-h-[44px] sm:min-h-[34px] px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 ${
                    isPast
                      ? 'border border-[var(--border-strong)] bg-[var(--bg-surface-2)] text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)] transition-colors'
                      : 'btn-brand'
                  }`}
                >
                  {t('coursesDir.action.openCourse')}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAssignments(course.id)}
                  className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap shrink-0"
                >
                  {t('coursesDir.assignments')}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenGrades(course.id)}
                  className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap shrink-0"
                >
                  {t('coursesDir.action.myGrades')}
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
};
