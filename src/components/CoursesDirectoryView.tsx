import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  BookOpen,
  Calendar as CalendarIcon,
  CheckCircle2,
  Compass,
  LayoutGrid,
  List as ListIcon,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { CalendarView } from './CalendarView';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  NotFoundState,
} from './states';
import { useI18n } from '../i18n';
import { CourseCatalogPanel } from './courses/CourseCatalogPanel';
import { Select } from './ui/controls';
import {
  attendanceSummary,
  courseNeedsAttention,
  getCourseClassBreakdown,
  getCourseTermOption,
  gradingSummary,
  nextClass,
  normalizeSemesterLabel,
  planProgress,
  studentCardSummary,
  todayIsoLocal,
} from '../shared/courseOverview';
import { getCourseStatus } from '../shared/courseStatus';
import { hasConfiguredMeeting } from '../shared/calendarLayout';
import { findActiveTermForDate } from '../shared/academicSchedule';
import type { Course } from '../types/lms';
import {
  CoursesDirectorySkeleton,
  LecturerCourseCards,
  LecturerCourseList,
  LecturerSummaryStrip,
  type LecturerCourseItem,
  type LecturerSummaryMetrics,
} from './courses/LecturerCourseViews';
import {
  StudentCourseCards,
  StudentSummaryStrip,
  type StudentCourseItem,
  type StudentSummaryMetrics,
} from './courses/StudentCourseViews';

const ACCENT_CHOICES = [
  { label: 'Crimson', color: '#b3261e' },
  { label: 'Teal', color: '#0F766E' },
  { label: 'Indigo', color: '#4F46E5' },
  { label: 'Amber', color: '#D97706' },
];

type LecturerStatusTab = 'active' | 'needs_attention' | 'archived';
type LecturerSortKey = 'next_class' | 'most_to_grade' | 'az';
type LecturerLayoutMode = 'cards' | 'list';
type StudentStatusTab = 'current' | 'past';

export const CoursesDirectoryView: React.FC<{ initialShowCalendar?: boolean }> = ({
  initialShowCalendar = false,
}) => {
  const {
    role,
    courses,
    assignments,
    submissions,
    liveSessions,
    attendance,
    announcements,
    academicTerms,
    gradebookColumns,
    gradebookEntries,
    courseSectionsByCourse,
    studentSectionsByCourse,
    notifications,
    currentStudent,
    navigate,
    createCourse,
    setCourseArchived,
    pushToast,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
  } = useLMS();
  const { t, locale } = useI18n();
  const displayLocale: 'id' | 'en' = locale === 'en' ? 'en' : 'id';

  const [showCalendar, setShowCalendar] = useState(initialShowCalendar);
  const [studentTab, setStudentTab] = useState<'mine' | 'browse'>('mine');

  // Component-state-only filters (never persisted)
  const [searchQuery, setSearchQuery] = useState('');
  const [lecturerStatusTab, setLecturerStatusTab] = useState<LecturerStatusTab>('active');
  const [lecturerTermFilter, setLecturerTermFilter] = useState<string>('all');
  const [lecturerSort, setLecturerSort] = useState<LecturerSortKey>('next_class');
  const [lecturerLayout, setLecturerLayout] = useState<LecturerLayoutMode>('cards');
  const [studentStatusTab, setStudentStatusTab] = useState<StudentStatusTab>('current');

  // Archive / Restore confirmation modal state
  const [archiveTarget, setArchiveTarget] = useState<{
    course: Course;
    nextArchived: boolean;
  } | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);

  // New course modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [code, setCode] = useState('');
  const [title, setTitle] = useState('');
  const [semester, setSemester] = useState('Ganjil 2026/2027');
  const [scheduleLabel, setScheduleLabel] = useState('Mon, Wed · 09:00');
  const [room, setRoom] = useState('Hall 204');
  const [accentIdx, setAccentIdx] = useState(0);

  useEffect(() => {
    setShowCalendar(Boolean(initialShowCalendar));
  }, [initialShowCalendar]);

  useEffect(() => {
    if (!archiveTarget) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !archiveBusy) {
        setArchiveTarget(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [archiveTarget, archiveBusy]);

  const handleConfirmArchiveToggle = async () => {
    if (!archiveTarget || archiveBusy) return;
    setArchiveBusy(true);
    try {
      const res = await setCourseArchived(
        archiveTarget.course.id,
        archiveTarget.nextArchived
      );
      if (!res.ok) {
        pushToast(res.error.message || t('coursesDir.archive.failedToast'), 'error');
        return;
      }
      pushToast(
        archiveTarget.nextArchived
          ? t('coursesDir.archive.archivedToast', { code: archiveTarget.course.code })
          : t('coursesDir.archive.restoredToast', { code: archiveTarget.course.code }),
        'success'
      );
      setArchiveTarget(null);
    } finally {
      setArchiveBusy(false);
    }
  };

  const today = useMemo(() => todayIsoLocal(), []);

  const termsById = useMemo(
    () => new Map(academicTerms.map((term) => [term.id, term])),
    [academicTerms]
  );

  // Header term label: active academic term -> first course's linked term or normalized semester -> i18n fallback
  const headerTermLabel = useMemo(() => {
    const activeTerm = findActiveTermForDate(today, academicTerms);
    if (activeTerm) return normalizeSemesterLabel(activeTerm, null);
    for (const c of courses) {
      const opt = getCourseTermOption(c, termsById);
      if (opt?.label) return opt.label;
    }
    return t('coursesDir.semester');
  }, [academicTerms, courses, termsById, today, t]);

  // Distinct terms for lecturer Term Select (hidden automatically when <= 1)
  const termOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const course of courses) {
      const opt = getCourseTermOption(course, termsById);
      if (opt && !map.has(opt.key)) {
        map.set(opt.key, opt.label);
      }
    }
    return Array.from(map.entries()).map(([key, label]) => ({ key, label }));
  }, [courses, termsById]);

  useEffect(() => {
    if (
      lecturerTermFilter !== 'all' &&
      !termOptions.some((o) => o.key === lecturerTermFilter)
    ) {
      setLecturerTermFilter('all');
    }
  }, [lecturerTermFilter, termOptions]);

  // ==========================================
  // LECTURER DERIVED DATA
  // ==========================================
  const lecturerItems = useMemo<LecturerCourseItem[]>(() => {
    if (role !== 'dosen') return [];
    return courses.map((course) => {
      const linkedTerm = course.termId ? termsById.get(course.termId) ?? null : null;
      const termOpt = getCourseTermOption(course, termsById);
      const sections = courseSectionsByCourse[course.id] ?? [];
      const stuSections = studentSectionsByCourse[course.id] ?? {};
      const status = getCourseStatus({
        course,
        term: linkedTerm,
        today,
      });
      const isArchived = status === 'archived';
      const isPast = status === 'past';
      const progress = planProgress(course.sections ?? [], today);
      const effectiveLecturerMeeting = hasConfiguredMeeting(course.meeting)
        ? course.meeting
        : sections.find((s) => hasConfiguredMeeting(s.meeting))?.meeting ?? course.meeting;
      const upcoming = nextClass(course.sections ?? [], effectiveLecturerMeeting, today);
      const grading = gradingSummary({
        courseId: course.id,
        assignments,
        submissions,
        gradebookColumns,
        gradebookEntries,
        liveSessions,
      });
      const att = attendanceSummary({
        courseId: course.id,
        planRows: course.sections ?? [],
        attendanceSessions: attendance,
        courseSections: sections,
        today,
      });
      const attention = courseNeedsAttention({ grading, attendance: att });
      const classBreakdown = getCourseClassBreakdown({
        enrolledCount: course.enrolledCount,
        courseSections: sections,
        studentSections: stuSections,
      });
      const liveNow =
        liveSessions.find((s) => s.courseId === course.id && s.status === 'live') ?? null;

      return {
        course,
        termKey: termOpt?.key ?? null,
        termLabel: termOpt?.label ?? '',
        isPast,
        isArchived,
        progress,
        nextClass: upcoming,
        grading,
        attendance: att,
        attention,
        classBreakdown,
        liveSession: liveNow,
      };
    });
  }, [
    role,
    courses,
    termsById,
    courseSectionsByCourse,
    studentSectionsByCourse,
    assignments,
    submissions,
    gradebookColumns,
    gradebookEntries,
    liveSessions,
    attendance,
    today,
  ]);

  const lecturerCounts = useMemo(() => {
    let active = 0;
    let needsAttention = 0;
    let archived = 0;
    for (const item of lecturerItems) {
      if (item.isArchived) {
        archived += 1;
      } else {
        active += 1;
        if (item.attention.needsAttention) needsAttention += 1;
      }
    }
    return { active, needsAttention, archived };
  }, [lecturerItems]);

  const lecturerSummaryMetrics = useMemo<LecturerSummaryMetrics>(() => {
    let nextClassItem: LecturerSummaryMetrics['nextClassItem'] = null;
    let totalWaitingToGrade = 0;
    let coursesWithUnreleased = 0;
    let coursesWithMissingAttendance = 0;

    for (const item of lecturerItems) {
      if (item.isArchived) continue;
      if (item.nextClass) {
        if (
          !nextClassItem ||
          item.nextClass.date < nextClassItem.next.date ||
          (item.nextClass.date === nextClassItem.next.date &&
            (item.nextClass.startTime ?? '99:99') < (nextClassItem.next.startTime ?? '99:99'))
        ) {
          nextClassItem = { course: item.course, next: item.nextClass };
        }
      }
      totalWaitingToGrade += item.grading.waitingToGradeCount;
      if (item.grading.hasUnreleasedScores) coursesWithUnreleased += 1;
      if (item.attendance.hasMissingPastAttendance) coursesWithMissingAttendance += 1;
    }

    return {
      nextClassItem,
      totalWaitingToGrade,
      coursesWithUnreleased,
      coursesWithMissingAttendance,
    };
  }, [lecturerItems]);

  const filteredLecturerItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = lecturerItems.filter((item) => {
      if (lecturerStatusTab === 'archived') {
        if (!item.isArchived) return false;
      } else if (lecturerStatusTab === 'needs_attention') {
        if (item.isArchived || !item.attention.needsAttention) return false;
      } else {
        if (item.isArchived) return false;
      }

      if (lecturerTermFilter !== 'all' && item.termKey !== lecturerTermFilter) {
        return false;
      }

      if (q) {
        const classNames = item.classBreakdown.classes
          .map((c) => c.name.toLowerCase())
          .join(' ');
        const hay = `${item.course.code} ${item.course.title} ${classNames}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return [...list].sort((a, b) => {
      // Under Active, keep current courses ahead of past courses
      if (lecturerStatusTab !== 'archived' && a.isPast !== b.isPast) {
        return a.isPast ? 1 : -1;
      }

      if (lecturerSort === 'most_to_grade') {
        const diffWait = b.grading.waitingToGradeCount - a.grading.waitingToGradeCount;
        if (diffWait !== 0) return diffWait;
        const diffDraft = b.grading.draftUnreleasedCount - a.grading.draftUnreleasedCount;
        if (diffDraft !== 0) return diffDraft;
        return a.course.title.localeCompare(b.course.title);
      }

      if (lecturerSort === 'az') {
        return (
          a.course.title.localeCompare(b.course.title) ||
          a.course.code.localeCompare(b.course.code)
        );
      }

      // Default: 'next_class'
      const aDate = a.nextClass?.date ?? '9999-12-31';
      const bDate = b.nextClass?.date ?? '9999-12-31';
      if (aDate !== bDate) return aDate.localeCompare(bDate);
      const aTime = a.nextClass?.startTime ?? '99:99';
      const bTime = b.nextClass?.startTime ?? '99:99';
      if (aTime !== bTime) return aTime.localeCompare(bTime);
      return a.course.title.localeCompare(b.course.title);
    });
  }, [lecturerItems, lecturerStatusTab, lecturerTermFilter, lecturerSort, searchQuery]);

  // ==========================================
  // STUDENT DERIVED DATA (STRICTLY STUDENT-SAFE)
  // ==========================================
  const studentItems = useMemo<StudentCourseItem[]>(() => {
    if (role !== 'mahasiswa') return [];
    return courses.map((course) => {
      const linkedTerm = course.termId ? termsById.get(course.termId) ?? null : null;
      const termOpt = getCourseTermOption(course, termsById);
      const status = getCourseStatus({
        course,
        term: linkedTerm,
        today,
      });
      // Student Past tab shows both schedule-ended ('past') and lecturer-archived ('archived') courses.
      const isPast = status === 'past' || status === 'archived';
      // Student workspace never exposes other students' classes; reads own class only if present
      const ownSection = studentSectionsByCourse[course.id]?.[currentStudent.id] ?? null;
      const ownClass = ownSection?.sectionName ?? null;
      const summary = studentCardSummary({
        course,
        studentId: currentStudent.id,
        assignments,
        submissions,
        attendance,
        gradebookColumns,
        announcements,
        notifications,
        enrolledClassName: ownClass,
        enrolledClassMeeting: ownSection?.meeting ?? null,
        today,
      });
      const liveNow =
        liveSessions.find((s) => s.courseId === course.id && s.status === 'live') ?? null;

      return {
        course,
        termLabel: termOpt?.label ?? '',
        isPast,
        summary,
        liveSession: liveNow,
      };
    });
  }, [
    role,
    courses,
    termsById,
    studentSectionsByCourse,
    currentStudent.id,
    assignments,
    submissions,
    attendance,
    gradebookColumns,
    announcements,
    notifications,
    liveSessions,
    today,
  ]);

  const studentCounts = useMemo(() => {
    let current = 0;
    let past = 0;
    for (const item of studentItems) {
      if (item.isPast) past += 1;
      else current += 1;
    }
    return { current, past };
  }, [studentItems]);

  const studentSummaryMetrics = useMemo<StudentSummaryMetrics>(() => {
    let nextClassItem: StudentSummaryMetrics['nextClassItem'] = null;
    let dueNext7DaysCount = 0;
    let totalNewItems = 0;

    for (const item of studentItems) {
      if (!item.isPast && item.summary.nextClass) {
        if (
          !nextClassItem ||
          item.summary.nextClass.date < nextClassItem.next.date ||
          (item.summary.nextClass.date === nextClassItem.next.date &&
            (item.summary.nextClass.startTime ?? '99:99') <
              (nextClassItem.next.startTime ?? '99:99'))
        ) {
          nextClassItem = { course: item.course, next: item.summary.nextClass };
        }
      }
      if (!item.isPast) {
        dueNext7DaysCount += item.summary.dueWithin7DaysCount;
      }
      totalNewItems += item.summary.newItemsCount;
    }

    return { nextClassItem, dueNext7DaysCount, totalNewItems };
  }, [studentItems]);

  const filteredStudentItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return studentItems
      .filter((item) => {
        if (studentStatusTab === 'past' ? !item.isPast : item.isPast) return false;
        if (q) {
          const hay = `${item.course.code} ${item.course.title} ${item.course.instructor}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aDate = a.summary.nextClass?.date ?? '9999-12-31';
        const bDate = b.summary.nextClass?.date ?? '9999-12-31';
        if (aDate !== bDate) return aDate.localeCompare(bDate);
        return a.course.title.localeCompare(b.course.title);
      });
  }, [studentItems, studentStatusTab, searchQuery]);

  const hasActiveLecturerFilters =
    searchQuery.trim().length > 0 ||
    lecturerTermFilter !== 'all' ||
    lecturerStatusTab !== 'active';

  const hasActiveStudentFilters = searchQuery.trim().length > 0;

  const clearLecturerFilters = () => {
    setSearchQuery('');
    setLecturerTermFilter('all');
    setLecturerStatusTab('active');
    setLecturerSort('next_class');
  };

  const clearStudentFilters = () => {
    setSearchQuery('');
    setStudentStatusTab('current');
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !title.trim()) return;
    const picked = ACCENT_CHOICES[accentIdx] ?? ACCENT_CHOICES[0];
    const created = await createCourse({
      code,
      title,
      semester,
      scheduleLabel,
      room,
      accentColor: picked.color,
      coverImage: '',
    });
    if (!created) return;
    setCreateOpen(false);
    setCode('');
    setTitle('');
    navigate({ view: 'course', courseId: created.id, tab: 'materi' });
  };

  if (role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 pt-5 pb-12 space-y-5 overflow-x-clip">
      {/* Page Header */}
      <header className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[var(--text-ink-3)]">{headerTermLabel}</p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-ink)] mt-0.5">
              {role === 'dosen' ? t('coursesDir.titleLecturer') : t('coursesDir.titleStudent')}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Existing Directory / Calendar switch */}
            <div
              role="group"
              aria-label={t('coursesDir.viewMode')}
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
            >
              <button
                type="button"
                onClick={() => setShowCalendar(false)}
                aria-pressed={!showCalendar}
                className={`inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[30px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  !showCalendar
                    ? 'bg-[var(--brand-action)] text-white'
                    : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('coursesDir.list')}</span>
              </button>
              <button
                type="button"
                onClick={() => navigate({ view: 'jadwal' })}
                aria-pressed={showCalendar}
                className={`inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[30px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  showCalendar
                    ? 'bg-[var(--brand-action)] text-white'
                    : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('coursesDir.calendar')}</span>
              </button>
            </div>

            {/* Lecturer Cards | List toggle (when not in Calendar view) */}
            {role === 'dosen' && !showCalendar && (
              <div
                role="group"
                aria-label={t('coursesDir.layoutGroup')}
                className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
              >
                <button
                  type="button"
                  onClick={() => setLecturerLayout('cards')}
                  aria-pressed={lecturerLayout === 'cards'}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[30px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    lecturerLayout === 'cards'
                      ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink)]'
                      : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('coursesDir.layoutCards')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLecturerLayout('list')}
                  aria-pressed={lecturerLayout === 'list'}
                  className={`inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[30px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    lecturerLayout === 'list'
                      ? 'bg-[var(--bg-surface-2)] text-[var(--text-ink)]'
                      : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
                  }`}
                >
                  <ListIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('coursesDir.layoutList')}</span>
                </button>
              </div>
            )}

            {/* Existing Lecturer New course CTA */}
            {role === 'dosen' && (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="btn-brand inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('coursesDir.newCourse')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Student My courses | Browse courses switch */}
        {role === 'mahasiswa' && !showCalendar && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label={t('coursesDir.studentViewGroup')}
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]"
            >
              <button
                type="button"
                onClick={() => setStudentTab('mine')}
                aria-pressed={studentTab === 'mine'}
                className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  studentTab === 'mine'
                    ? 'bg-[var(--brand-action)] text-white'
                    : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('coursesDir.tab.mine')}</span>
              </button>
              <button
                type="button"
                onClick={() => setStudentTab('browse')}
                aria-pressed={studentTab === 'browse'}
                className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  studentTab === 'browse'
                    ? 'bg-[var(--brand-action)] text-white'
                    : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                }`}
              >
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('coursesDir.tab.browse')}</span>
              </button>
            </div>
            {studentTab === 'browse' && (
              <p className="text-xs text-[var(--text-ink-3)]">{t('coursesDir.browseHint')}</p>
            )}
          </div>
        )}
      </header>

      {/* Main Content */}
      {role === 'mahasiswa' && !showCalendar && studentTab === 'browse' ? (
        <CourseCatalogPanel />
      ) : workspaceLoading && courses.length === 0 ? (
        <CoursesDirectorySkeleton
          tiles={role === 'dosen' ? 4 : 3}
          label={t('coursesDir.loading')}
        />
      ) : workspaceError && courses.length === 0 ? (
        workspaceError.code === 'FORBIDDEN' ? (
          <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
        ) : workspaceError.code === 'NOT_FOUND' ? (
          <NotFoundState
            onBack={() => void refreshWorkspace()}
            actionLabel={t('coursesDir.reloadCourses')}
          />
        ) : (
          <ErrorState
            error={workspaceError}
            contextLabel={t('coursesDir.contextLabel')}
            onRetry={refreshWorkspace}
          />
        )
      ) : showCalendar ? (
        <CalendarView embedded />
      ) : courses.length === 0 ? (
        <EmptyState
          title={t('coursesDir.emptyTitle')}
          description={
            role === 'dosen' ? t('coursesDir.emptyLecturer') : t('coursesDir.emptyStudent')
          }
          icon={BookOpen}
          action={
            role === 'dosen'
              ? { label: t('coursesDir.emptyCreate'), onClick: () => setCreateOpen(true) }
              : {
                  label: t('coursesDir.tab.browse'),
                  onClick: () => setStudentTab('browse'),
                }
          }
        />
      ) : role === 'dosen' ? (
        /* ==========================================
           LECTURER DIRECTORY BODY
           ========================================== */
        <div className="space-y-5">
          {/* 4-tile Summary Strip */}
          <LecturerSummaryStrip
            metrics={lecturerSummaryMetrics}
            locale={displayLocale}
            t={t}
            onOpenCourse={(courseId) =>
              navigate({ view: 'course', courseId, tab: 'materi' })
            }
            onFilterNeedsAttention={() => setLecturerStatusTab('needs_attention')}
          />

          {/* Filter & Search Toolbar */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            {/* Segmented status filter: Active | Needs attention | Archived */}
            <div
              role="tablist"
              aria-label={t('coursesDir.filterStatusGroup')}
              className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] self-start"
            >
              {(
                [
                  {
                    id: 'active' as const,
                    label: t('coursesDir.filter.active'),
                    count: lecturerCounts.active,
                  },
                  {
                    id: 'needs_attention' as const,
                    label: t('coursesDir.filter.needsAttention'),
                    count: lecturerCounts.needsAttention,
                  },
                  {
                    id: 'archived' as const,
                    label: t('coursesDir.filter.archived'),
                    count: lecturerCounts.archived,
                  },
                ] as const
              ).map((tab) => {
                const active = lecturerStatusTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setLecturerStatusTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[var(--brand-action)] text-white'
                        : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`font-mono-tabular text-[11px] ${
                        active ? 'text-white/85' : 'text-[var(--text-ink-3)]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search + Term Select (when >1 term) + Sort Select */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px] sm:w-60 sm:flex-initial">
                <Search
                  className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('coursesDir.searchPlaceholderLecturer')}
                  aria-label={t('coursesDir.searchPlaceholderLecturer')}
                  className="w-full min-h-[44px] sm:min-h-[34px] pl-8 pr-8 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/35"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={t('coursesDir.clearSearch')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {termOptions.length > 1 && (
                <Select
                  sizeVariant="comfortable"
                  aria-label={t('coursesDir.filter.termLabel')}
                  value={lecturerTermFilter}
                  onChange={(e) => setLecturerTermFilter(e.target.value)}
                  className="min-h-[44px] sm:min-h-[34px] min-w-[140px]"
                >
                  <option value="all">{t('coursesDir.filter.allTerms')}</option>
                  {termOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              )}

              <Select
                sizeVariant="comfortable"
                aria-label={t('coursesDir.sort.label')}
                value={lecturerSort}
                onChange={(e) => setLecturerSort(e.target.value as LecturerSortKey)}
                className="min-h-[44px] sm:min-h-[34px] min-w-[145px]"
              >
                <option value="next_class">{t('coursesDir.sort.nextClass')}</option>
                <option value="most_to_grade">{t('coursesDir.sort.mostToGrade')}</option>
                <option value="az">{t('coursesDir.sort.az')}</option>
              </Select>
            </div>
          </div>

          {/* Courses Content or Empty States */}
          {filteredLecturerItems.length === 0 ? (
            lecturerStatusTab === 'archived' && !searchQuery.trim() && lecturerTermFilter === 'all' ? (
              <EmptyState
                compact
                title={t('coursesDir.emptyArchivedTitle')}
                description={t('coursesDir.emptyArchivedDesc')}
                icon={Archive}
              />
            ) : lecturerStatusTab === 'needs_attention' &&
              !searchQuery.trim() &&
              lecturerTermFilter === 'all' ? (
              <EmptyState
                compact
                title={t('coursesDir.emptyNeedsAttentionTitle')}
                description={t('coursesDir.emptyNeedsAttentionDesc')}
                icon={CheckCircle2}
              />
            ) : (
              <EmptyState
                compact
                title={t('coursesDir.noMatchTitle')}
                description={t('coursesDir.noSearchMatchDesc')}
                icon={BookOpen}
                action={
                  hasActiveLecturerFilters
                    ? { label: t('coursesDir.clearFilters'), onClick: clearLecturerFilters }
                    : undefined
                }
              />
            )
          ) : lecturerLayout === 'list' ? (
            <LecturerCourseList
              items={filteredLecturerItems}
              locale={displayLocale}
              t={t}
              onOpen={(courseId) => navigate({ view: 'course', courseId, tab: 'materi' })}
              onGrade={(courseId) =>
                navigate({ view: 'tugas', tab: 'perlu_dinilai', courseId })
              }
              onAttendance={(courseId) =>
                navigate({
                  view: 'course',
                  courseId,
                  tab: 'mahasiswa',
                  rosterSubTab: 'attendance',
                })
              }
              onStudents={(courseId) =>
                navigate({
                  view: 'course',
                  courseId,
                  tab: 'mahasiswa',
                  rosterSubTab: 'roster',
                })
              }
              onRequestArchiveToggle={(course, nextArchived) =>
                setArchiveTarget({ course, nextArchived })
              }
            />
          ) : (
            <LecturerCourseCards
              items={filteredLecturerItems}
              locale={displayLocale}
              t={t}
              onOpen={(courseId) => navigate({ view: 'course', courseId, tab: 'materi' })}
              onGrade={(courseId) =>
                navigate({ view: 'tugas', tab: 'perlu_dinilai', courseId })
              }
              onAttendance={(courseId) =>
                navigate({
                  view: 'course',
                  courseId,
                  tab: 'mahasiswa',
                  rosterSubTab: 'attendance',
                })
              }
              onStudents={(courseId) =>
                navigate({
                  view: 'course',
                  courseId,
                  tab: 'mahasiswa',
                  rosterSubTab: 'roster',
                })
              }
              onRequestArchiveToggle={(course, nextArchived) =>
                setArchiveTarget({ course, nextArchived })
              }
            />
          )}
        </div>
      ) : (
        /* ==========================================
           STUDENT DIRECTORY BODY
           ========================================== */
        <div className="space-y-5">
          {/* 3-tile Student Summary Strip */}
          <StudentSummaryStrip
            metrics={studentSummaryMetrics}
            locale={displayLocale}
            t={t}
            onOpenCourse={(courseId) =>
              navigate({ view: 'course', courseId, tab: 'materi' })
            }
          />

          {/* Current | Past Filter + Search */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="tablist"
              aria-label={t('coursesDir.student.filterGroup')}
              className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] self-start"
            >
              {(
                [
                  {
                    id: 'current' as const,
                    label: t('coursesDir.student.current'),
                    count: studentCounts.current,
                  },
                  {
                    id: 'past' as const,
                    label: t('coursesDir.student.past'),
                    count: studentCounts.past,
                  },
                ] as const
              ).map((tab) => {
                const active = studentStatusTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStudentStatusTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[32px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[var(--brand-action)] text-white'
                        : 'text-[var(--text-ink-2)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={`font-mono-tabular text-[11px] ${
                        active ? 'text-white/85' : 'text-[var(--text-ink-3)]'
                      }`}
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-64">
              <Search
                className="w-3.5 h-3.5 text-[var(--text-ink-3)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('coursesDir.searchPlaceholderStudent')}
                aria-label={t('coursesDir.searchPlaceholderStudent')}
                className="w-full min-h-[44px] sm:min-h-[34px] pl-8 pr-8 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/35"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t('coursesDir.clearSearch')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Student Course Cards or Empty States */}
          {filteredStudentItems.length === 0 ? (
            studentStatusTab === 'past' && !searchQuery.trim() ? (
              <EmptyState
                compact
                title={t('coursesDir.emptyPastStudentTitle')}
                description={t('coursesDir.emptyPastStudentDesc')}
                icon={BookOpen}
              />
            ) : (
              <EmptyState
                compact
                title={t('coursesDir.noMatchTitle')}
                description={t('coursesDir.noSearchMatchDesc')}
                icon={BookOpen}
                action={
                  hasActiveStudentFilters
                    ? { label: t('coursesDir.clearFilters'), onClick: clearStudentFilters }
                    : undefined
                }
              />
            )
          ) : (
            <StudentCourseCards
              items={filteredStudentItems}
              locale={displayLocale}
              t={t}
              onOpenCourse={(courseId) =>
                navigate({ view: 'course', courseId, tab: 'materi' })
              }
              onOpenAssignments={(courseId) =>
                navigate({ view: 'course', courseId, tab: 'tugas' })
              }
              onOpenGrades={(courseId) =>
                navigate({ view: 'course', courseId, tab: 'nilai' })
              }
            />
          )}
        </div>
      )}

      {/* Existing Create Course Modal */}
      {createOpen && (
        <div className="fixed inset-0 top-[var(--impersonation-bar-h)] z-50 bg-[var(--scrim)] backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <h2 className="text-base font-bold text-[var(--text-ink)]">
                {t('coursesDir.createHeading')}
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label={t('common.close')}
                className="w-8 h-8 rounded-full bg-[var(--bg-surface-2)] flex items-center justify-center text-[var(--text-ink-3)] hover:text-[var(--text-ink)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('coursesDir.code')}
                  </label>
                  <input
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="JR241"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('coursesDir.courseTitle')}
                  </label>
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Deutsch A2 - Konversation"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('coursesDir.term')}
                  </label>
                  <input
                    value={semester}
                    onChange={(e) => setSemester(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('coursesDir.scheduleLabel')}
                  </label>
                  <input
                    value={scheduleLabel}
                    onChange={(e) => setScheduleLabel(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-1">
                    {t('coursesDir.room')}
                  </label>
                  <input
                    value={room}
                    onChange={(e) => setRoom(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-ink)]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[var(--text-ink-2)] mb-2">
                  {t('coursesDir.cover')}
                </label>
                <div className="grid grid-cols-4 gap-2.5">
                  {ACCENT_CHOICES.map((ch, idx) => (
                    <button
                      type="button"
                      key={ch.label}
                      onClick={() => setAccentIdx(idx)}
                      aria-label={ch.label}
                      aria-pressed={accentIdx === idx}
                      className={`h-10 rounded-lg border transition-all flex items-center justify-center ${
                        accentIdx === idx
                          ? 'ring-2 ring-[var(--brand-action)] ring-offset-2 ring-offset-[var(--bg-surface)] border-transparent'
                          : 'border-[var(--border-subtle)]'
                      }`}
                      style={{ backgroundColor: ch.color }}
                    />
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="min-h-[40px] sm:min-h-[34px] px-4 py-2 rounded-lg text-xs font-semibold text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="btn-brand min-h-[40px] sm:min-h-[34px] px-5 py-2 rounded-lg text-xs font-semibold"
                >
                  {t('coursesDir.create')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Archive / Restore Course Confirmation Modal */}
      {archiveTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !archiveBusy) {
              setArchiveTarget(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="archive-course-dialog-title"
            className="w-full max-w-md rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <h2
                id="archive-course-dialog-title"
                className="text-base font-semibold text-[var(--text-ink)]"
              >
                {archiveTarget.nextArchived
                  ? t('coursesDir.archive.confirmTitle', { code: archiveTarget.course.code })
                  : t('coursesDir.archive.restoreTitle', { code: archiveTarget.course.code })}
              </h2>
              <button
                type="button"
                disabled={archiveBusy}
                onClick={() => setArchiveTarget(null)}
                aria-label={t('coursesDir.archive.cancel')}
                className="p-1 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <p className="text-sm text-[var(--text-ink-2)] leading-relaxed">
              {archiveTarget.nextArchived
                ? t('coursesDir.archive.confirmBody', { title: archiveTarget.course.title })
                : t('coursesDir.archive.restoreBody', { title: archiveTarget.course.title })}
            </p>

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={archiveBusy}
                onClick={() => setArchiveTarget(null)}
                className="min-h-[44px] sm:min-h-[36px] px-4 py-2 rounded-lg text-xs font-semibold border border-[var(--border-subtle)] text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50"
              >
                {t('coursesDir.archive.cancel')}
              </button>
              <button
                type="button"
                disabled={archiveBusy}
                onClick={() => void handleConfirmArchiveToggle()}
                className="btn-brand min-h-[44px] sm:min-h-[36px] px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-50"
              >
                {archiveBusy
                  ? archiveTarget.nextArchived
                    ? t('coursesDir.archive.archiving')
                    : t('coursesDir.archive.restoring')
                  : archiveTarget.nextArchived
                    ? t('coursesDir.archive.confirmButton')
                    : t('coursesDir.archive.restoreButton')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
