import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  ClipboardList,
  Ellipsis,
  ClipboardCheck,
  FileText,
  Megaphone,
  Plus,
  Radio,
  Sparkles,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { CourseTab, getCourseTabs } from '../shared/navigation';
import { CourseOverviewTab } from './CourseOverviewTab';
import { CourseAssignmentsTab } from './CourseAssignmentsTab';
import { CourseGradesTab } from './CourseGradesTab';
import { CourseRosterTab } from './CourseRosterTab';
import { CourseFilesView } from './CourseFilesView';
import { CourseQATab } from './CourseQATab';
import { CourseAuditTab } from './CourseAuditTab';
import { CourseAiLimitsModal } from './course/CourseAiLimitsModal';
import { CourseAnnouncementsModal } from './course/CourseAnnouncementsModal';
import { WeeklyScheduleModal } from './course/WeeklyScheduleModal';
import { useCourseSections } from './course/useCourseSections';
import { useCreateTaskDraft } from './course/useCreateTaskDraft';
import { groupStudentTasks } from '../shared/courseTasks';
import {
  ErrorState,
  ForbiddenState,
  LogoLoader,
  NotFoundState,
} from './states';
import { useI18n } from '../i18n';
import { AnimatedPopover, SlidingTabIndicator } from './motion';
import { BackButton } from './ui/BackButton';
import { computeLiveSessionWindow } from '../shared/liveClassHelpers';
import { formatCourseTerm } from '../shared/courseOverview';

interface CourseWorkspaceProps {
  courseId: string;
  activeTab: CourseTab;
  sectionId?: string;
  qaFocus?: boolean;
  rosterSubTab?: 'roster' | 'attendance' | 'enrollment';
}

const ICON_BUTTON =
  'relative inline-flex items-center justify-center w-11 h-11 sm:w-10 sm:h-10 shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors';

interface HeaderMenuItem {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onSelect: () => void;
}

/** Button that opens a short list of actions. Closes on outside click, Escape, or a choice. */
const HeaderMenu: React.FC<{
  label: string;
  className: string;
  items: HeaderMenuItem[];
  children: React.ReactNode;
}> = ({ label, className, items, children }) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="relative" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={className}
      >
        {children}
      </button>
      <AnimatedPopover
        open={open}
        placement="bottom-right"
        role="menu"
        ariaLabel={label}
        className="absolute right-0 top-full mt-1.5 w-56 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-40 p-1"
      >
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              item.onSelect();
            }}
            className="flex w-full items-center gap-2.5 min-h-10 rounded-lg px-3 text-left text-[13px] font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)]"
          >
            <item.icon className="w-4 h-4 shrink-0 text-[var(--text-ink-3)]" />
            {item.label}
          </button>
        ))}
      </AnimatedPopover>
    </div>
  );
};

export const CourseWorkspace: React.FC<CourseWorkspaceProps> = ({
  courseId,
  activeTab,
  sectionId,
  rosterSubTab,
}) => {
  const {
    role,
    academicTerms,
    assignments,
    submissions,
    liveSessions,
    files,
    announcements: allAnnouncements,
    studentSectionsByCourse,
    currentStudent,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
    getCourseById,
    navigate,
    goBack,
  } = useLMS();
  const { t, locale } = useI18n();
  const displayLocale: 'id' | 'en' = locale === 'en' ? 'en' : 'id';

  const [aiLimitsOpen, setAiLimitsOpen] = useState(false);
  const [addLessonSignal, setAddLessonSignal] = useState(0);
  const [scheduleLiveOpen, setScheduleLiveOpen] = useState(false);
  const [weeklyScheduleOpen, setWeeklyScheduleOpen] = useState(false);
  const [announcements, setAnnouncements] = useState<'closed' | 'list' | 'compose'>('closed');
  const {
    sections: classSections,
    unassignedCount,
    setListing: setClassSectionsListing,
  } = useCourseSections(
    courseId,
    role === 'dosen'
  );

  useEffect(() => {
    setScheduleLiveOpen(false);
    setWeeklyScheduleOpen(false);
    setAnnouncements('closed');
  }, [courseId]);

  const course = getCourseById(courseId);
  const { createTaskDraft } = useCreateTaskDraft(course);

  const courseLiveSessions = useMemo(
    () => liveSessions.filter((s) => s.courseId === courseId),
    [liveSessions, courseId]
  );

  const courseAnnouncements = useMemo(
    () => allAnnouncements.filter((a) => a.courseId === courseId),
    [allAnnouncements, courseId]
  );

  // Same rules as the Tugas tab, so the number on the tab matches its list
  const studentPendingAssignmentsCount = useMemo(() => {
    if (role !== 'mahasiswa') return 0;
    return groupStudentTasks({
      tasks: assignments.filter((a) => a.courseId === courseId),
      submissions,
      studentId: currentStudent.id,
      now: new Date(),
    }).todo.length;
  }, [role, assignments, submissions, courseId, currentStudent.id]);

  if (role === 'admin') {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-8 pb-12">
        <ForbiddenState onBack={() => goBack({ view: 'beranda' })} />
      </div>
    );
  }

  if (workspaceLoading && !course) {
    return <LogoLoader skeleton="detail" label={t('courseWs.loading')} />;
  }

  if (workspaceError && !course) {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-8 pb-12">
        <ErrorState
          error={workspaceError}
          contextLabel={t('courseWs.contextLabel')}
          onRetry={refreshWorkspace}
          secondaryAction={{
            label: t('courseWs.backToCourses'),
            onClick: () => goBack({ view: 'kelas' }),
          }}
        />
      </div>
    );
  }

  if (!course) {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-8 pb-12">
        <NotFoundState
          title={t('courseWs.notFound')}
          description={t('courseWs.notFoundDesc')}
          actionLabel={t('courseWs.backToCourses')}
          onBack={() => goBack({ view: 'kelas' })}
        />
      </div>
    );
  }

  const queueCount = submissions.filter((s) => s.courseId === course.id && s.status === 'submitted').length;
  const liveCount = courseLiveSessions.filter(
    (s) => computeLiveSessionWindow(s, new Date(), displayLocale).classWindowOpen
  ).length;
  const ownClassName =
    role === 'mahasiswa'
      ? studentSectionsByCourse[course.id]?.[currentStudent.id]?.sectionName ?? null
      : null;
  const unreadAnnouncements =
    role === 'mahasiswa' ? courseAnnouncements.filter((a) => a.unread).length : 0;

  /** Lessons and live classes are added inside the Materi tab. */
  const openInMateri = (action: () => void) => {
    if (activeTab !== 'materi') navigate({ view: 'course', courseId: course.id, tab: 'materi' });
    action();
  };

  const tugasBadgeCount = role === 'dosen' ? queueCount : studentPendingAssignmentsCount;

  const visibleTabs = getCourseTabs(role, {
    studentHasFiles: files.some((f) => f.courseId === courseId && !f.trashed),
  }).map((spec) => ({
    ...spec,
    liveBadge: spec.id === 'materi' && liveCount > 0,
    countBadge: spec.id === 'tugas' && tugasBadgeCount > 0 ? tugasBadgeCount : undefined,
  }));

  return (
    <div className="max-w-6xl w-full min-w-0 mx-auto px-4 sm:px-8 pt-4 pb-12 space-y-4">
      {/* 1. Course name and the few actions that belong to the whole course */}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2.5 min-w-0">
        <BackButton fallback={{ view: 'kelas' }} variant="icon" />
        {/* On phones the lecturer's three buttons need their own line; the student's one does not */}
        <div className={`min-w-0 sm:flex-1 ${role === 'dosen' ? 'flex-[1_0_calc(100%-3.75rem)]' : 'flex-1'}`}>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-ink)] leading-tight">
            {course.title}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-ink-3)] tabular-nums">
            {[
              course.code,
              formatCourseTerm(course, academicTerms),
              ownClassName ? t('sections.label', { name: ownClassName }) : null,
              role === 'dosen' ? t('courseWs.statStudents', { count: course.enrolledCount }) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>

        <div className="ml-auto flex items-center gap-2">
          {(role === 'dosen' || courseAnnouncements.length > 0) && (
            <button
              type="button"
              aria-label={
                unreadAnnouncements > 0
                  ? t('courseWs.announcementsUnread', { count: unreadAnnouncements })
                  : t('courseWs.announcementsBtn')
              }
              title={t('courseWs.announcementsBtn')}
              onClick={() => setAnnouncements('list')}
              className={ICON_BUTTON}
            >
              <Megaphone className="w-4 h-4" aria-hidden="true" />
              {unreadAnnouncements > 0 && (
                <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-[var(--brand-action)] text-white text-[10px] leading-4 font-semibold text-center">
                  {unreadAnnouncements}
                </span>
              )}
            </button>
          )}
          {role === 'dosen' && (
            <>
              <HeaderMenu
                label={t('courseWs.moreMenu')}
                className={ICON_BUTTON}
                items={[
                  {
                    icon: ClipboardList,
                    label: t('courseWs.rpsButton'),
                    onSelect: () => navigate({ view: 'rps', courseId: course.id }),
                  },
                  { icon: Sparkles, label: t('courseWs.aiButton'), onSelect: () => setAiLimitsOpen(true) },
                  {
                    icon: CalendarClock,
                    label: t('courseWs.classSchedule'),
                    onSelect: () => setWeeklyScheduleOpen(true),
                  },
                ]}
              >
                <Ellipsis className="w-4 h-4" aria-hidden="true" />
              </HeaderMenu>
              <HeaderMenu
                label={t('courseWs.addMenu')}
                className="inline-flex items-center gap-1.5 h-11 sm:h-10 px-4 rounded-xl bg-[var(--brand-action)] text-white text-sm font-semibold hover:bg-[var(--brand-action-hover)] transition-colors whitespace-nowrap"
                items={[
                  {
                    icon: FileText,
                    label: t('courseWs.addLesson'),
                    onSelect: () => openInMateri(() => setAddLessonSignal((n) => n + 1)),
                  },
                  {
                    icon: ClipboardCheck,
                    label: t('courseWs.addTask'),
                    onSelect: () => void createTaskDraft(),
                  },
                  {
                    icon: Radio,
                    label: t('courseWs.addLive'),
                    onSelect: () => openInMateri(() => setScheduleLiveOpen(true)),
                  },
                  {
                    icon: Megaphone,
                    label: t('courseWs.announcementsBtn'),
                    onSelect: () => setAnnouncements('compose'),
                  },
                ]}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                {t('courseWs.addMenu')}
              </HeaderMenu>
            </>
          )}
        </div>
      </header>

      {/* 2. Single-Row Flattened Tab Bar */}
      <nav
        aria-label={t('courseWs.sectionsLabel')}
        className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full min-w-0 border-b border-[var(--border-subtle)]"
      >
        {visibleTabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              // Keep the active tab visible when the strip scrolls horizontally (mobile).
              ref={(el) => {
                if (!el) return;
                if (!isActive) {
                  delete el.dataset.centered;
                  return;
                }
                if (el.dataset.centered === '1') return;
                el.dataset.centered = '1';
                const nav = el.parentElement;
                if (nav && nav.scrollWidth > nav.clientWidth) {
                  const delta = el.getBoundingClientRect().left - nav.getBoundingClientRect().left;
                  nav.scrollLeft += delta - (nav.clientWidth - el.offsetWidth) / 2;
                }
              }}
              onClick={() => navigate({ view: 'course', courseId: course.id, tab: tab.id })}
              aria-current={isActive ? 'page' : undefined}
              className={`relative px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                isActive
                  ? 'text-[var(--brand-text)]'
                  : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)]'
              }`}
            >
              <span>{t(tab.labelKey)}</span>
              {tab.countBadge !== undefined && (
                <span className="tabular-nums text-[11px] font-semibold text-[var(--text-ink-3)]">
                  {tab.countBadge}
                </span>
              )}
              {tab.liveBadge && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[var(--semantic-success)]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--semantic-success)] animate-pulse" />
                  LIVE
                </span>
              )}
              {isActive && (
                <span className="pointer-events-none absolute inset-x-2 bottom-0 h-[2px]">
                  <SlidingTabIndicator
                    layoutId="course-workspace-tab"
                    className="rounded-full bg-[var(--brand-action)]"
                  />
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* 3. Active Tab Body */}
      <div className="min-w-0 max-w-full">
        {activeTab === 'materi' && (
          <CourseOverviewTab
            course={course}
            addLessonSignal={addLessonSignal}
            initialSectionId={sectionId}
            classSections={classSections}
            scheduleLiveOpen={scheduleLiveOpen}
            onCloseScheduleLive={() => setScheduleLiveOpen(false)}
          />
        )}
        {activeTab === 'tugas' && <CourseAssignmentsTab course={course} />}
        {activeTab === 'diskusi' && <CourseQATab course={course} />}
        {activeTab === 'mahasiswa' && role === 'dosen' && (
          <CourseRosterTab
            course={course}
            initialSubTab={rosterSubTab}
            knownSections={{ sections: classSections, unassignedCount }}
          />
        )}
        {activeTab === 'berkas' && <CourseFilesView filterCourseId={course.id} embedded />}
        {activeTab === 'nilai' && <CourseGradesTab course={course} knownSections={{ sections: classSections, unassignedCount }} />}
        {activeTab === 'audit' && role === 'dosen' && <CourseAuditTab course={course} />}
      </div>

      <CourseAnnouncementsModal
        course={course}
        announcements={courseAnnouncements}
        open={announcements !== 'closed'}
        startComposerOpen={announcements === 'compose'}
        onClose={() => setAnnouncements('closed')}
      />

      {role === 'dosen' && (
        <>
          <CourseAiLimitsModal
            course={course}
            open={aiLimitsOpen}
            onClose={() => setAiLimitsOpen(false)}
          />
          <WeeklyScheduleModal
            course={course}
            open={weeklyScheduleOpen}
            onClose={() => setWeeklyScheduleOpen(false)}
            classSections={classSections}
            onSectionsUpdated={setClassSectionsListing}
          />
        </>
      )}
    </div>
  );
};
