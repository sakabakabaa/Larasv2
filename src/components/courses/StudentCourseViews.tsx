import React from 'react';
import { ArrowRight, Radio } from 'lucide-react';
import type { Course, LiveClassSession } from '../../types/lms';
import type { TranslateFn } from '../../i18n';
import type {
  NextClassResult,
  StudentCardSummaryResult,
} from '../../shared/courseOverview';
import { DotMatrixCodeGraphic } from './DotMatrixCodeGraphic';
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
        const nextLine = formatNextClassLine(summary.nextClass, locale, t);
        const classDisplay = summary.enrolledClassName
          ? t('coursesDir.student.classLabel', { name: summary.enrolledClassName })
          : t('coursesDir.student.classNotAssigned');

        // Concise right-side inline highlight (strictly respecting release/publish gates)
        let secondaryHighlight: string;
        let secondaryTone = 'text-[var(--text-ink-3)]';
        if (summary.openRevisionRequestsCount > 0) {
          secondaryHighlight = t('coursesDir.student.revisionRequested', {
            count: summary.openRevisionRequestsCount,
          });
          secondaryTone = 'text-[var(--semantic-warning)] font-medium';
        } else if (summary.nextOpenDeadline) {
          secondaryHighlight = t('coursesDir.student.nextDeadline', {
            title: summary.nextOpenDeadline.title,
            date: formatShortDate(summary.nextOpenDeadline.dueDate, locale),
          });
          secondaryTone = 'text-[var(--text-ink-2)] font-medium';
        } else if (summary.latestReleasedGrade) {
          secondaryHighlight = `${t('coursesDir.student.rowLatestGrade')}: ${t('coursesDir.student.scoreValue', {
            score: summary.latestReleasedGrade.score,
            max: summary.latestReleasedGrade.maxPoints,
          })}`;
          secondaryTone = 'font-mono-tabular font-medium text-[var(--text-ink-2)]';
        } else if (summary.attendancePublished && summary.attendancePct !== null) {
          secondaryHighlight = `${t('coursesDir.student.rowAttendance')} ${summary.attendancePct}%`;
          secondaryTone = 'font-mono-tabular text-[var(--text-ink-3)]';
        } else {
          secondaryHighlight = t('coursesDir.student.noOpenDeadlines');
        }

        // Top-right status badge
        const statusBadge = isPast
          ? {
              label: t('coursesDir.status.past'),
              toneClass: 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]',
            }
          : summary.openRevisionRequestsCount > 0
            ? {
                label: t('coursesDir.student.revisionRequested', {
                  count: summary.openRevisionRequestsCount,
                }),
                toneClass: 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]',
              }
            : summary.newItemsCount > 0
              ? {
                  label: t('coursesDir.student.newBadge', { count: summary.newItemsCount }),
                  toneClass: 'bg-[var(--brand-tint)] text-[var(--brand-text)]',
                }
              : null;

        return (
          <article
            key={course.id}
            className={`group ${
              isPast ? 'course-dot-card-muted opacity-90' : 'course-dot-card'
            } p-5 sm:p-6 flex flex-col gap-3.5 overflow-hidden`}
          >
            {/* Header: code · term (+ Live), status chip */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`font-mono-tabular text-xs font-semibold tracking-wide truncate ${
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

                {statusBadge && (
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 tabular-nums ${statusBadge.toneClass}`}
                  >
                    {statusBadge.label}
                  </span>
                )}
              </div>

              <h2 className="text-[17px] sm:text-[18px] font-bold tracking-tight text-[var(--text-ink)] leading-snug">
                <button
                  type="button"
                  onClick={() => onOpenCourse(course.id)}
                  className="text-left hover:text-[var(--brand-text)] transition-colors focus-visible:outline-none focus-visible:underline"
                >
                  {course.title}
                </button>
              </h2>

              {/* Single crisp split metadata line: lecturer · class on left, highlight on right */}
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="text-[var(--text-ink-3)] truncate">
                  {course.instructor}
                  <span aria-hidden="true"> · </span>
                  {classDisplay}
                </span>
                <span className={`truncate shrink-0 max-w-[48%] tabular-nums ${secondaryTone}`}>
                  {secondaryHighlight}
                </span>
              </div>
            </div>

            {/* Signature Dot-Matrix Course Code Stage + Next Class Anchor */}
            <div className="relative pt-3 pb-1.5 flex flex-col justify-between gap-2 min-h-[104px] sm:min-h-[116px]">
              <button
                type="button"
                onClick={() => onOpenCourse(course.id)}
                aria-label={`${t('coursesDir.action.openCourse')} ${course.title}`}
                className="w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 rounded-xl"
              >
                <DotMatrixCodeGraphic
                  code={course.code}
                  tone={isPast ? 'muted' : 'brand'}
                  variant="card"
                  className="w-full max-w-[380px] h-[64px] sm:h-[74px]"
                />
              </button>

              <p className="text-right text-xs tabular-nums truncate">
                <span
                  className={
                    summary.nextClass
                      ? 'font-medium text-[var(--text-ink-2)]'
                      : 'text-[var(--text-ink-3)]'
                  }
                >
                  {nextLine.primary}
                </span>
                {nextLine.secondary && (
                  <span className="text-[var(--text-ink-3)]">
                    <span aria-hidden="true"> · </span>
                    {nextLine.secondary}
                  </span>
                )}
              </p>
            </div>

            {/* Thin hairline progress bar (hidden when no plan dates exist) */}
            {summary.progress.kind !== 'no_dates' && (
              <div className="space-y-1.5">
                <div className="h-[3px] rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      isPast ? 'bg-[var(--border-strong)]' : 'bg-[var(--brand-action)]'
                    }`}
                    style={{ width: `${summary.progress.percent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] tabular-nums text-[var(--text-ink-3)]">
                  <span>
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
                    <span className="font-mono-tabular font-medium">
                      {summary.progress.percent}%
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Open Footer Action Bar: quiet outlined shortcuts on left, crimson Open -> on right */}
            <div className="mt-auto pt-2 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenAssignments(course.id)}
                  className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] transition-colors whitespace-nowrap shrink-0"
                >
                  {t('coursesDir.assignments')}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenGrades(course.id)}
                  className="min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-xl text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-surface)] transition-colors whitespace-nowrap shrink-0"
                >
                  {t('coursesDir.action.myGrades')}
                </button>
              </div>

              <button
                type="button"
                onClick={() => onOpenCourse(course.id)}
                className={`min-h-[40px] sm:min-h-[34px] px-2.5 py-1.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isPast
                    ? 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]'
                    : 'text-[var(--brand-text)] hover:bg-[var(--brand-tint-soft)]'
                }`}
              >
                <span>{t('coursesDir.action.openCourse')}</span>
                <ArrowRight
                  className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
};
