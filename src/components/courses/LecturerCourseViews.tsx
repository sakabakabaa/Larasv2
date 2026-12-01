import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Archive, ArchiveRestore, MoreHorizontal, Radio } from 'lucide-react';
import type { Course, LiveClassSession } from '../../types/lms';
import type { TranslateFn } from '../../i18n';
import type {
  AttendanceSummaryResult,
  CourseClassBreakdown,
  CourseNeedsAttentionResult,
  GradingSummaryResult,
  NextClassResult,
  PlanProgressResult,
} from '../../shared/courseOverview';
import { isCustomCoverImage } from '../../shared/courseOverview';
import { CourseCoverImage } from '../course/CourseCoverImage';
import {
  formatAttendanceSummaryText,
  formatClassBreakdownLine,
  formatGradingSummaryText,
  formatNextClassLine,
} from './courseFormatting';

export interface LecturerCourseItem {
  course: Course;
  termKey: string | null;
  termLabel: string;
  isPast: boolean;
  isArchived: boolean;
  progress: PlanProgressResult;
  nextClass: NextClassResult | null;
  grading: GradingSummaryResult;
  attendance: AttendanceSummaryResult;
  attention: CourseNeedsAttentionResult;
  classBreakdown: CourseClassBreakdown;
  liveSession: LiveClassSession | null;
}

export interface LecturerSummaryMetrics {
  nextClassItem: { course: Course; next: NextClassResult } | null;
  totalWaitingToGrade: number;
  coursesWithUnreleased: number;
  coursesWithMissingAttendance: number;
}

interface LecturerSummaryStripProps {
  metrics: LecturerSummaryMetrics;
  locale: 'id' | 'en';
  t: TranslateFn;
  onOpenCourse: (courseId: string) => void;
  onFilterNeedsAttention: () => void;
}

export const LecturerSummaryStrip: React.FC<LecturerSummaryStripProps> = ({
  metrics,
  locale,
  t,
  onOpenCourse,
  onFilterNeedsAttention,
}) => {
  const nextFormatted = metrics.nextClassItem
    ? formatNextClassLine(metrics.nextClassItem.next, locale, t)
    : null;

  return (
    <section
      aria-label={t('coursesDir.summary.label')}
      className="flex overflow-x-auto snap-x snap-mandatory gap-3 -mx-4 px-4 pb-1 no-scrollbar sm:mx-0 sm:px-0 sm:overflow-visible sm:grid sm:grid-cols-2 lg:grid-cols-4"
    >
      {/* 1. Next class */}
      <button
        type="button"
        disabled={!metrics.nextClassItem}
        onClick={() => {
          if (metrics.nextClassItem) onOpenCourse(metrics.nextClassItem.course.id);
        }}
        className="snap-start min-w-[216px] sm:min-w-0 flex-1 text-left rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 transition-colors hover:border-[var(--border-strong)] disabled:hover:border-[var(--border-subtle)] disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40"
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

      {/* 2. Submissions waiting to grade */}
      <button
        type="button"
        onClick={onFilterNeedsAttention}
        className="snap-start min-w-[200px] sm:min-w-0 flex-1 text-left rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40"
      >
        <p className="text-xs font-medium text-[var(--text-ink-3)] truncate">
          {t('coursesDir.summary.waitingToGrade')}
        </p>
        <p
          className={`mt-1.5 text-xl font-bold font-mono-tabular leading-tight ${
            metrics.totalWaitingToGrade > 0
              ? 'text-[var(--semantic-warning)]'
              : 'text-[var(--text-ink)]'
          }`}
        >
          {metrics.totalWaitingToGrade}
        </p>
        <p className="mt-0.5 text-xs text-[var(--text-ink-3)] truncate">
          {metrics.totalWaitingToGrade > 0
            ? t('coursesDir.summary.waitingToGradeSub', {
                count: metrics.totalWaitingToGrade,
              })
            : t('coursesDir.summary.allCaughtUp')}
        </p>
      </button>

      {/* 3. Gradebooks with unreleased scores */}
      <button
        type="button"
        onClick={onFilterNeedsAttention}
        className="snap-start min-w-[200px] sm:min-w-0 flex-1 text-left rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40"
      >
        <p className="text-xs font-medium text-[var(--text-ink-3)] truncate">
          {t('coursesDir.summary.unreleasedGradebooks')}
        </p>
        <p
          className={`mt-1.5 text-xl font-bold font-mono-tabular leading-tight ${
            metrics.coursesWithUnreleased > 0
              ? 'text-[var(--semantic-warning)]'
              : 'text-[var(--text-ink)]'
          }`}
        >
          {metrics.coursesWithUnreleased}
        </p>
        <p className="mt-0.5 text-xs text-[var(--text-ink-3)] truncate">
          {metrics.coursesWithUnreleased > 0
            ? t('coursesDir.summary.unreleasedSub', {
                count: metrics.coursesWithUnreleased,
              })
            : t('coursesDir.summary.allCaughtUp')}
        </p>
      </button>

      {/* 4. Courses with missing attendance */}
      <button
        type="button"
        onClick={onFilterNeedsAttention}
        className="snap-start min-w-[200px] sm:min-w-0 flex-1 text-left rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40"
      >
        <p className="text-xs font-medium text-[var(--text-ink-3)] truncate">
          {t('coursesDir.summary.missingAttendance')}
        </p>
        <p
          className={`mt-1.5 text-xl font-bold font-mono-tabular leading-tight ${
            metrics.coursesWithMissingAttendance > 0
              ? 'text-[var(--semantic-warning)]'
              : 'text-[var(--text-ink)]'
          }`}
        >
          {metrics.coursesWithMissingAttendance}
        </p>
        <p className="mt-0.5 text-xs text-[var(--text-ink-3)] truncate">
          {metrics.coursesWithMissingAttendance > 0
            ? t('coursesDir.summary.missingAttendanceSub', {
                count: metrics.coursesWithMissingAttendance,
              })
            : t('coursesDir.summary.allCaughtUp')}
        </p>
      </button>
    </section>
  );
};

function getLecturerStatusBadge(item: LecturerCourseItem, t: TranslateFn): {
  label: string;
  toneClass: string;
} {
  if (item.isArchived) {
    return {
      label: t('coursesDir.status.archived'),
      toneClass: 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)]',
    };
  }
  if (item.isPast) {
    return {
      label: t('coursesDir.status.past'),
      toneClass: 'bg-[var(--bg-surface-2)] text-[var(--text-ink-2)]',
    };
  }
  if (item.grading.waitingToGradeCount > 0) {
    return {
      label: t('coursesDir.status.toGrade', {
        count: item.grading.waitingToGradeCount,
      }),
      toneClass: 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]',
    };
  }
  if (item.attention.needsAttention) {
    return {
      label: t('coursesDir.status.needsAttention'),
      toneClass: 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]',
    };
  }
  return {
    label: t('coursesDir.status.onTrack'),
    toneClass: 'bg-[var(--semantic-success-tint)] text-[var(--semantic-success)]',
  };
}

interface LecturerCoursesProps {
  items: LecturerCourseItem[];
  locale: 'id' | 'en';
  t: TranslateFn;
  onOpen: (courseId: string) => void;
  onGrade: (courseId: string) => void;
  onAttendance: (courseId: string) => void;
  onStudents: (courseId: string) => void;
  onRequestArchiveToggle?: (course: Course, nextArchived: boolean) => void;
}

const CourseOverflowMenu: React.FC<{
  course: Course;
  isArchived: boolean;
  t: TranslateFn;
  onSelect: (course: Course, nextArchived: boolean) => void;
}> = ({ course, isArchived, t, onSelect }) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const openMenu = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const menuWidth = 196;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const top = Math.min(rect.bottom + 6, window.innerHeight - 64);
    setCoords({ top, left });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (
        buttonRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const handleScrollOrResize = () => setOpen(false);

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={`${t('coursesDir.menu.moreActions')} (${course.code})`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openMenu())}
        className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] sm:min-w-7 sm:min-h-7 w-7 h-7 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)]/40 shrink-0"
      >
        <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ top: coords.top, left: coords.left }}
            className="fixed z-50 w-[196px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 shadow-lg"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSelect(course, !isArchived);
              }}
              className="w-full min-h-[40px] sm:min-h-[34px] flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors text-left"
            >
              {isArchived ? (
                <ArchiveRestore className="w-3.5 h-3.5 text-[var(--text-ink-2)] shrink-0" aria-hidden="true" />
              ) : (
                <Archive className="w-3.5 h-3.5 text-[var(--text-ink-2)] shrink-0" aria-hidden="true" />
              )}
              <span>
                {isArchived
                  ? t('coursesDir.action.restoreCourse')
                  : t('coursesDir.action.archiveCourse')}
              </span>
            </button>
          </div>,
          document.body
        )}
    </>
  );
};

export const LecturerCourseCards: React.FC<LecturerCoursesProps> = ({
  items,
  locale,
  t,
  onOpen,
  onGrade,
  onAttendance,
  onStudents,
  onRequestArchiveToggle,
}) => {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {items.map((item) => {
        const { course, progress, nextClass, grading, attendance, classBreakdown, liveSession } =
          item;
        const statusBadge = getLecturerStatusBadge(item, t);
        const nextLine = formatNextClassLine(nextClass, locale, t);
        const classLine = formatClassBreakdownLine(classBreakdown, t);
        const gradingText = formatGradingSummaryText(grading, t);
        const attendanceText = formatAttendanceSummaryText(attendance, t);
        const hasCustomCover = isCustomCoverImage(course.coverImage);
        const bandColor = item.isPast || item.isArchived ? 'var(--border-strong)' : course.accentColor;

        return (
          <article
            key={course.id}
            className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden flex flex-col transition-colors hover:border-[var(--border-strong)]"
          >
            {/* Top visual band: compact banner only for real custom covers; thin accent band otherwise */}
            {hasCustomCover ? (
              <div className="relative h-24 w-full overflow-hidden bg-[var(--bg-surface-2)]">
                <CourseCoverImage
                  src={course.coverImage}
                  alt={course.title}
                  code={course.code}
                  accentColor={course.accentColor}
                  className="w-full h-full object-cover"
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
              {/* Header: code, status, title, class breakdown */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono-tabular text-xs font-semibold text-[var(--brand-text)] truncate">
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
                    {liveSession && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--semantic-success)] whitespace-nowrap shrink-0">
                        <Radio className="w-3 h-3" aria-hidden="true" />
                        {t('coursesDir.live')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 tabular-nums ${statusBadge.toneClass}`}
                    >
                      {statusBadge.label}
                    </span>
                    {onRequestArchiveToggle && (
                      <CourseOverflowMenu
                        course={course}
                        isArchived={item.isArchived}
                        t={t}
                        onSelect={onRequestArchiveToggle}
                      />
                    )}
                  </div>
                </div>

                <h2 className="text-base sm:text-[17px] font-semibold tracking-tight text-[var(--text-ink)] leading-snug">
                  <button
                    type="button"
                    onClick={() => onOpen(course.id)}
                    className="text-left hover:text-[var(--brand-text)] transition-colors focus-visible:outline-none focus-visible:underline"
                  >
                    {course.title}
                  </button>
                </h2>

                <p className="text-xs text-[var(--text-ink-3)] tabular-nums truncate">
                  {classLine}
                </p>
              </div>

              {/* Weekly progress bar (hidden when no plan dates exist) */}
              {progress.kind !== 'no_dates' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text-ink-2)] tabular-nums">
                      {progress.kind === 'upcoming'
                        ? t('coursesDir.progress.startsIn', {
                            count: progress.daysUntilStart ?? 1,
                          })
                        : t('coursesDir.progress.weekOf', {
                            current: progress.currentWeek,
                            total: progress.totalWeeks,
                          })}
                    </span>
                    {progress.kind === 'in_progress' && (
                      <span className="font-mono-tabular text-[var(--text-ink-3)]">
                        {progress.percent}%
                      </span>
                    )}
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${progress.percent}%`,
                        backgroundColor: bandColor,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Three operational fact rows */}
              <dl className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)] text-xs">
                <div className="py-2.5 flex items-baseline justify-between gap-3">
                  <dt className="text-[var(--text-ink-3)] font-medium shrink-0">
                    {t('coursesDir.nextClass.label')}
                  </dt>
                  <dd className="text-right min-w-0 tabular-nums">
                    <span
                      className={
                        nextClass
                          ? 'font-medium text-[var(--text-ink)]'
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
                  </dd>
                </div>

                <div className="py-2.5 flex items-baseline justify-between gap-3">
                  <dt className="text-[var(--text-ink-3)] font-medium shrink-0">
                    {t('coursesDir.row.grading')}
                  </dt>
                  <dd
                    className={`text-right min-w-0 truncate tabular-nums font-medium ${
                      grading.kind === 'all_clear'
                        ? 'text-[var(--text-ink-3)] font-normal'
                        : 'text-[var(--semantic-warning)]'
                    }`}
                  >
                    {gradingText}
                  </dd>
                </div>

                <div className="py-2.5 flex items-baseline justify-between gap-3">
                  <dt className="text-[var(--text-ink-3)] font-medium shrink-0">
                    {t('coursesDir.row.attendance')}
                  </dt>
                  <dd
                    className={`text-right min-w-0 truncate tabular-nums ${
                      attendance.hasMissingPastAttendance
                        ? 'text-[var(--semantic-warning)] font-medium'
                        : 'text-[var(--text-ink-2)]'
                    }`}
                  >
                    {attendanceText}
                  </dd>
                </div>
              </dl>

              {/* Action footer: Open is primary */}
              <div className="mt-auto pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpen(course.id)}
                  className="btn-brand min-h-[44px] sm:min-h-[34px] px-4 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  {t('coursesDir.action.open')}
                </button>
                <button
                  type="button"
                  onClick={() => onGrade(course.id)}
                  className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap shrink-0"
                >
                  {t('coursesDir.action.grade')}
                </button>
                <button
                  type="button"
                  onClick={() => onAttendance(course.id)}
                  className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap shrink-0"
                >
                  {t('coursesDir.action.attendance')}
                </button>
                <button
                  type="button"
                  onClick={() => onStudents(course.id)}
                  className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap shrink-0"
                >
                  {t('coursesDir.action.students')}
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
};

export const LecturerCourseList: React.FC<LecturerCoursesProps> = ({
  items,
  locale,
  t,
  onOpen,
  onGrade,
  onAttendance,
  onStudents,
  onRequestArchiveToggle,
}) => {
  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      {/* Desktop structured table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/60 text-[11px] font-semibold text-[var(--text-ink-3)]">
              <th className="py-2.5 pl-4 pr-3">{t('coursesDir.col.course')}</th>
              <th className="py-2.5 px-3">{t('coursesDir.col.progress')}</th>
              <th className="py-2.5 px-3">{t('coursesDir.col.nextClass')}</th>
              <th className="py-2.5 px-3">{t('coursesDir.col.grading')}</th>
              <th className="py-2.5 px-3">{t('coursesDir.col.attendance')}</th>
              <th className="py-2.5 pl-3 pr-4 text-right">{t('coursesDir.col.actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)] text-xs">
            {items.map((item) => {
              const { course, progress, nextClass, grading, attendance, classBreakdown } = item;
              const statusBadge = getLecturerStatusBadge(item, t);
              const nextLine = formatNextClassLine(nextClass, locale, t);
              const classLine = formatClassBreakdownLine(classBreakdown, t);
              const gradingText = formatGradingSummaryText(grading, t);
              const attendanceText = formatAttendanceSummaryText(attendance, t);
              const bandColor =
                item.isPast || item.isArchived ? 'var(--border-strong)' : course.accentColor;

              return (
                <tr
                  key={course.id}
                  className="hover:bg-[var(--bg-surface-2)]/50 transition-colors align-middle"
                >
                  <td className="py-3.5 pl-4 pr-3 max-w-[280px]">
                    <div className="flex items-start gap-2.5">
                      <span
                        className="mt-1.5 w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: bandColor }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular text-[11px] font-semibold text-[var(--brand-text)]">
                            {course.code}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap ${statusBadge.toneClass}`}
                          >
                            {statusBadge.label}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpen(course.id)}
                          className="mt-0.5 block text-left text-[13px] font-semibold text-[var(--text-ink)] hover:text-[var(--brand-text)] truncate max-w-full"
                        >
                          {course.title}
                        </button>
                        <p className="text-[11px] text-[var(--text-ink-3)] tabular-nums truncate">
                          {classLine}
                        </p>
                      </div>
                    </div>
                  </td>

                  <td className="py-3.5 px-3 whitespace-nowrap tabular-nums">
                    {progress.kind === 'no_dates' ? (
                      <span className="text-[var(--text-ink-3)]">-</span>
                    ) : progress.kind === 'upcoming' ? (
                      <span className="text-[var(--text-ink-2)]">
                        {t('coursesDir.progress.startsIn', {
                          count: progress.daysUntilStart ?? 1,
                        })}
                      </span>
                    ) : (
                      <div className="w-28 space-y-1">
                        <span className="text-[var(--text-ink-2)] font-medium">
                          {t('coursesDir.progress.weekOf', {
                            current: progress.currentWeek,
                            total: progress.totalWeeks,
                          })}
                        </span>
                        <div className="h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${progress.percent}%`,
                              backgroundColor: bandColor,
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </td>

                  <td className="py-3.5 px-3 tabular-nums">
                    <div
                      className={
                        nextClass
                          ? 'font-medium text-[var(--text-ink)] whitespace-nowrap'
                          : 'text-[var(--text-ink-3)] whitespace-nowrap'
                      }
                    >
                      {nextLine.primary}
                    </div>
                    {nextLine.secondary && (
                      <div className="text-[11px] text-[var(--text-ink-3)] truncate max-w-[160px]">
                        {nextLine.secondary}
                      </div>
                    )}
                  </td>

                  <td className="py-3.5 px-3 tabular-nums">
                    <span
                      className={
                        grading.kind === 'all_clear'
                          ? 'text-[var(--text-ink-3)]'
                          : 'font-medium text-[var(--semantic-warning)]'
                      }
                    >
                      {gradingText}
                    </span>
                  </td>

                  <td className="py-3.5 px-3 tabular-nums">
                    <span
                      className={
                        attendance.hasMissingPastAttendance
                          ? 'font-medium text-[var(--semantic-warning)]'
                          : 'text-[var(--text-ink-2)]'
                      }
                    >
                      {attendanceText}
                    </span>
                  </td>

                  <td className="py-3.5 pl-3 pr-4">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpen(course.id)}
                        className="btn-brand px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        {t('coursesDir.action.open')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onGrade(course.id)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] whitespace-nowrap shrink-0"
                      >
                        {t('coursesDir.action.grade')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onAttendance(course.id)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] whitespace-nowrap shrink-0"
                      >
                        {t('coursesDir.action.attendance')}
                      </button>
                      <button
                        type="button"
                        onClick={() => onStudents(course.id)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:border-[var(--border-strong)] whitespace-nowrap shrink-0"
                      >
                        {t('coursesDir.action.students')}
                      </button>
                      {onRequestArchiveToggle && (
                        <CourseOverflowMenu
                          course={course}
                          isArchived={item.isArchived}
                          t={t}
                          onSelect={onRequestArchiveToggle}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile list fallback (< md) to avoid horizontal page overflow */}
      <div className="md:hidden divide-y divide-[var(--border-subtle)]">
        {items.map((item) => {
          const { course, progress, nextClass, grading, attendance, classBreakdown } = item;
          const statusBadge = getLecturerStatusBadge(item, t);
          const nextLine = formatNextClassLine(nextClass, locale, t);
          const classLine = formatClassBreakdownLine(classBreakdown, t);
          const gradingText = formatGradingSummaryText(grading, t);
          const attendanceText = formatAttendanceSummaryText(attendance, t);

          return (
            <div key={course.id} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono-tabular text-xs font-semibold text-[var(--brand-text)]">
                    {course.code}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpen(course.id)}
                    className="block text-left text-sm font-semibold text-[var(--text-ink)] mt-0.5"
                  >
                    {course.title}
                  </button>
                  <p className="text-xs text-[var(--text-ink-3)] tabular-nums mt-0.5">
                    {classLine}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${statusBadge.toneClass}`}
                  >
                    {statusBadge.label}
                  </span>
                  {onRequestArchiveToggle && (
                    <CourseOverflowMenu
                      course={course}
                      isArchived={item.isArchived}
                      t={t}
                      onSelect={onRequestArchiveToggle}
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-1.5 text-xs tabular-nums">
                {progress.kind !== 'no_dates' && (
                  <p className="text-[var(--text-ink-2)]">
                    {progress.kind === 'upcoming'
                      ? t('coursesDir.progress.startsIn', {
                          count: progress.daysUntilStart ?? 1,
                        })
                      : t('coursesDir.progress.weekOf', {
                          current: progress.currentWeek,
                          total: progress.totalWeeks,
                        })}
                  </p>
                )}
                <p className="text-[var(--text-ink-2)]">
                  <span className="text-[var(--text-ink-3)]">{t('coursesDir.nextClass.label')}: </span>
                  {nextLine.primary}
                  {nextLine.secondary ? ` · ${nextLine.secondary}` : ''}
                </p>
                <p
                  className={
                    grading.kind === 'all_clear'
                      ? 'text-[var(--text-ink-3)]'
                      : 'text-[var(--semantic-warning)] font-medium'
                  }
                >
                  <span className="text-[var(--text-ink-3)] font-normal">{t('coursesDir.row.grading')}: </span>
                  {gradingText}
                </p>
                <p
                  className={
                    attendance.hasMissingPastAttendance
                      ? 'text-[var(--semantic-warning)] font-medium'
                      : 'text-[var(--text-ink-2)]'
                  }
                >
                  <span className="text-[var(--text-ink-3)] font-normal">{t('coursesDir.row.attendance')}: </span>
                  {attendanceText}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onOpen(course.id)}
                  className="btn-brand min-h-[44px] px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap"
                >
                  {t('coursesDir.action.open')}
                </button>
                <button
                  type="button"
                  onClick={() => onGrade(course.id)}
                  className="min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] whitespace-nowrap"
                >
                  {t('coursesDir.action.grade')}
                </button>
                <button
                  type="button"
                  onClick={() => onAttendance(course.id)}
                  className="min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] whitespace-nowrap"
                >
                  {t('coursesDir.action.attendance')}
                </button>
                <button
                  type="button"
                  onClick={() => onStudents(course.id)}
                  className="min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium border border-[var(--border-subtle)] text-[var(--text-ink-2)] whitespace-nowrap"
                >
                  {t('coursesDir.action.students')}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const CoursesDirectorySkeleton: React.FC<{ tiles?: 3 | 4; label: string }> = ({
  tiles = 4,
  label,
}) => (
  <div role="status" aria-label={label} className="space-y-5 animate-pulse">
    <div
      className={`grid grid-cols-2 gap-3 ${
        tiles === 4 ? 'lg:grid-cols-4' : 'sm:grid-cols-3'
      }`}
    >
      {Array.from({ length: tiles }).map((_, idx) => (
        <div
          key={idx}
          className="h-20 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-2"
        >
          <div className="h-3 w-24 rounded bg-[var(--bg-surface-2)]" />
          <div className="h-5 w-16 rounded bg-[var(--bg-surface-2)]" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden"
        >
          <div className="h-1.5 bg-[var(--bg-surface-3)]" />
          <div className="p-5 space-y-4">
            <div className="space-y-2">
              <div className="h-3 w-20 rounded bg-[var(--bg-surface-2)]" />
              <div className="h-5 w-3/4 rounded bg-[var(--bg-surface-2)]" />
              <div className="h-3 w-36 rounded bg-[var(--bg-surface-2)]" />
            </div>
            <div className="h-2 w-full rounded-full bg-[var(--bg-surface-2)]" />
            <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
              <div className="h-3.5 w-full rounded bg-[var(--bg-surface-2)]" />
              <div className="h-3.5 w-5/6 rounded bg-[var(--bg-surface-2)]" />
              <div className="h-3.5 w-2/3 rounded bg-[var(--bg-surface-2)]" />
            </div>
            <div className="flex gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <div className="h-8 w-20 rounded-lg bg-[var(--bg-surface-2)]" />
              <div className="h-8 w-20 rounded-lg bg-[var(--bg-surface-2)]" />
              <div className="h-8 w-24 rounded-lg bg-[var(--bg-surface-2)]" />
            </div>
          </div>
        </div>
      ))}
    </div>
  </div>
);
