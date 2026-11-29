import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Calendar as CalendarIcon,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileText,
  FolderOpen,
  GraduationCap,
  MessageCircle,
  Play,
  Plus,
  Radio,
  Search,
  Sparkles,
  Square,
  Timer,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import { api } from '../data/api';
import { useI18n, type TKey } from '../i18n';
import {
  formatFocusHMS,
  formatFullDate,
  formatLiveClock,
  getGreeting,
  greetingName,
} from '../utils/formatters';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LoadingSkeleton,
  NotFoundState,
} from './states';
import {
  AnimatedAccordion,
  AnimatedProgressBar,
  SlidingTabIndicator,
  StaggerItem,
} from './motion';
import { CourseCoverImage } from './course/CourseCoverImage';

interface HomeDashboardProps {
  focusActive?: boolean;
  focusSeconds?: number;
  onToggleFocus?: () => void;
  onOpenMobileMenu?: () => void;
}

interface CustomTask {
  id: string;
  title: string;
  done: boolean;
}

function formatHMS(totalSec: number): { hhmm: string; ss: string } {
  const safe = Math.max(0, totalSec);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return {
    hhmm: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
    ss: String(s).padStart(2, '0'),
  };
}

const TASK_FILTER_KEY: Record<'all' | 'pending' | 'done', TKey> = {
  all: 'homeDash.filter.all',
  pending: 'homeDash.filter.pending',
  done: 'homeDash.filter.done',
};

export const HomeDashboard: React.FC<HomeDashboardProps> = ({
  focusActive = false,
  focusSeconds = 0,
  onToggleFocus,
}) => {
  const {
    authUser,
    role,
    courses,
    lessons,
    assignments,
    submissions,
    liveSessions,
    attendance,
    announcements,
    files,
    qaPosts,
    exams,
    students,
    recommendations,
    currentStudent,
    navigate,
    openChat,
    setSearchOpen,
    setAssistantOpen,
    getCourseById,
    getStudentSubmission,
    getCourseProgress,
    getCourseStudentAverage,
    getNeedsGradingQueue,
    checkInLiveSession,
    toggleLessonComplete,
    pushToast,
    workspaceLoading,
    workspaceError,
    refreshWorkspace,
  } = useLMS();
  const { t, formatDate } = useI18n();
  // 2026-01-04 is a Sunday: a fixed reference week gives locale-aware weekday labels
  const weekdayLabels = [0, 1, 2, 3, 4, 5, 6].map((i) =>
    formatDate(new Date(2026, 0, 4 + i), { weekday: 'short' })
  );

  const firstName = greetingName(authUser?.name);

  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Live countdown seconds for the Cobalt Hero Card (starts at 38m 03s left in live class)
  const [countdownSec, setCountdownSec] = useState(38 * 60 + 3);
  useEffect(() => {
    const id = window.setInterval(() => {
      setCountdownSec((prev) => (prev > 0 ? prev - 1 : 38 * 60));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // My Tasks state
  const [taskFilter, setTaskFilter] = useState<'all' | 'pending' | 'done'>('pending');
  const [addingTask, setAddingTask] = useState(false);
  const [newTaskText, setNewTaskText] = useState('');
  const [customTasks, setCustomTasks] = useState<CustomTask[]>([
    {
      id: 'ct-1',
      title:
        role === 'dosen'
          ? t('homeDash.defaultTaskRubric')
          : t('homeDash.defaultTaskQuiz'),
      done: false,
    },
  ]);

  // Mini-calendar state (defaults to November 2026 matching TODAY_ISO)
  const [calYear, setCalYear] = useState(2026);
  const [calMonth, setCalMonth] = useState(10); // 0-indexed: 10 = November
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  // Stacked folder cards state (defaults to back card 'events' expanded)
  const [activeFolderTab, setActiveFolderTab] = useState<
    'events' | 'announcements' | 'materials' | 'feed'
  >('events');

  // Performance card period selector
  const [perfPeriod, setPerfPeriod] = useState<'term' | 'courses'>('term');

  // Course filter pill state
  const [courseFilterId, setCourseFilterId] = useState<string>('all');

  // Active live class & urgent assignment
  const activeLiveSessions = useMemo(
    () =>
      [...liveSessions]
        .filter((s) => s.status === 'live' || s.status === 'scheduled')
        .sort((a, b) =>
          a.status === 'live'
            ? -1
            : b.status === 'live'
            ? 1
            : a.scheduledDate.localeCompare(b.scheduledDate)
        ),
    [liveSessions]
  );
  const nextLiveClass = activeLiveSessions[0];
  const primaryCourse = courses[0];
  const pendingDrafts = useMemo(
    () => recommendations.filter((r) => r.status === 'pending'),
    [recommendations]
  );

  const gradingQueue = getNeedsGradingQueue();

  const upcomingAssignments = useMemo(
    () =>
      assignments
        .map((asg) => ({ asg, sub: getStudentSubmission(asg.id) }))
        .filter(({ sub }) => !sub || sub.status === 'not_started' || sub.status === 'missing')
        .sort((a, b) => a.asg.dueDate.localeCompare(b.asg.dueDate)),
    [assignments, getStudentSubmission]
  );

  const urgentAssignment = upcomingAssignments[0]?.asg;

  // Build unified My Tasks list (live course lessons + custom tasks)
  const unifiedTasks = useMemo(() => {
    const lessonTasks = lessons.slice(0, 5).map((l) => {
      const c = getCourseById(l.courseId);
      return {
        id: l.id,
        kind: 'lesson' as const,
        title: l.title,
        subtitle: c
          ? `${c.code} · ${t('homeDash.weekLabel', { week: l.week })}`
          : t('homeDash.weekLabel', { week: l.week }),
        done: l.completed,
        courseId: l.courseId,
      };
    });
    const extras = customTasks.map((ct) => ({
      id: ct.id,
      kind: 'custom' as const,
      title: ct.title,
      subtitle: t('homeDash.personalTask'),
      done: ct.done,
      courseId: undefined,
    }));
    return [...lessonTasks, ...extras];
  }, [lessons, customTasks, getCourseById, t]);

  const filteredTasks = useMemo(() => {
    if (taskFilter === 'pending') return unifiedTasks.filter((t) => !t.done);
    if (taskFilter === 'done') return unifiedTasks.filter((t) => t.done);
    return unifiedTasks;
  }, [unifiedTasks, taskFilter]);

  const handleToggleTask = (item: (typeof unifiedTasks)[number]) => {
    if (item.kind === 'lesson') {
      toggleLessonComplete(item.id);
    } else {
      setCustomTasks((prev) =>
        prev.map((t) => (t.id === item.id ? { ...t, done: !t.done } : t))
      );
    }
  };

  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskText.trim()) return;
    setCustomTasks((prev) => [
      { id: `ct-${Date.now()}`, title: newTaskText.trim(), done: false },
      ...prev,
    ]);
    setNewTaskText('');
    setAddingTask(false);
    pushToast(t('homeDash.toastTaskAdded'), 'success');
  };

  // Build calendar events for the selected month from assignments, exams, and live sessions
  const monthEvents = useMemo(() => {
    const items: {
      id: string;
      day: number;
      dateIso: string;
      title: string;
      meta: string;
      kind: 'assignment' | 'exam' | 'live';
      onClick: () => void;
    }[] = [];

    const matchesMonth = (iso: string) => {
      const [y, m] = iso.split('-').map(Number);
      return y === calYear && m === calMonth + 1;
    };

    for (const asg of assignments) {
      if (matchesMonth(asg.dueDate)) {
        const day = Number(asg.dueDate.split('-')[2]);
        const c = getCourseById(asg.courseId);
        items.push({
          id: `ev-asg-${asg.id}`,
          day,
          dateIso: asg.dueDate,
          title: `${asg.title}`,
          meta: `${c?.code ?? ''} · ${t('homeDash.dueAt', { time: asg.dueTime })}`,
          kind: 'assignment',
          onClick: () =>
            navigate({ view: 'assignment', courseId: asg.courseId, assignmentId: asg.id }),
        });
      }
    }

    for (const ex of exams) {
      if (matchesMonth(ex.date)) {
        const day = Number(ex.date.split('-')[2]);
        const c = getCourseById(ex.courseId);
        items.push({
          id: `ev-ex-${ex.id}`,
          day,
          dateIso: ex.date,
          title: ex.title,
          meta: `${c?.code ?? ''} · ${ex.time}`,
          kind: 'exam',
          onClick: () => navigate({ view: 'course', courseId: ex.courseId, tab: 'ringkasan' }),
        });
      }
    }

    for (const ls of liveSessions) {
      if (matchesMonth(ls.scheduledDate)) {
        const day = Number(ls.scheduledDate.split('-')[2]);
        const c = getCourseById(ls.courseId);
        items.push({
          id: `ev-ls-${ls.id}`,
          day,
          dateIso: ls.scheduledDate,
          title: ls.title,
          meta: `${c?.code ?? ''} · ${t('homeDash.liveAt', { time: ls.startTime })}`,
          kind: 'live',
          onClick: () =>
            navigate({ view: 'live_class', courseId: ls.courseId, sessionId: ls.id }),
        });
      }
    }

    return items.sort((a, b) => a.day - b.day);
  }, [assignments, exams, liveSessions, calYear, calMonth, getCourseById, navigate, t]);

  const eventDaysSet = useMemo(() => new Set(monthEvents.map((e) => e.day)), [monthEvents]);

  const visibleEvents = useMemo(() => {
    if (selectedDay !== null) {
      return monthEvents.filter((e) => e.day === selectedDay);
    }
    return monthEvents.slice(0, 4);
  }, [monthEvents, selectedDay]);

  const calendarCells = useMemo(() => {
    const firstDayOfWeek = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDayOfWeek; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) cells.push(d);
    return cells;
  }, [calYear, calMonth]);

  const todayParts = api.schedule.getTodayIso().split('-').map(Number);
  const isTodayCell = (day: number) =>
    todayParts[0] === calYear && todayParts[1] === calMonth + 1 && todayParts[2] === day;

  const shiftMonth = (delta: number) => {
    setSelectedDay(null);
    const next = new Date(calYear, calMonth + delta, 1);
    setCalYear(next.getFullYear());
    setCalMonth(next.getMonth());
  };

  // Attendance ring calculations
  const attendanceStats = useMemo(() => {
    let present = 0;
    let total = 0;
    for (const sess of attendance) {
      if (role === 'dosen') {
        const vals = Object.values(sess.records);
        total += vals.length;
        present += vals.filter((v) => v === 'present' || v === 'late').length;
      } else {
        const st = sess.records[currentStudent.id];
        if (st) {
          total += 1;
          if (st === 'present' || st === 'late') present += 1;
        }
      }
    }
    const pct = total === 0 ? 88 : Math.round((present / total) * 100);
    return { present, absent: Math.max(0, total - present), total, pct };
  }, [attendance, role, currentStudent.id]);

  // Assignments / Grading multi-segment donut calculations
  const progressRingStats = useMemo(() => {
    if (role === 'dosen') {
      const graded = submissions.filter((s) => s.status === 'graded' && s.released).length;
      const submitted = submissions.filter(
        (s) => s.status === 'submitted' || (s.status === 'graded' && !s.released)
      ).length;
      const upcoming = submissions.filter(
        (s) => s.status === 'not_started' || s.status === 'missing'
      ).length;
      const total = Math.max(1, graded + submitted + upcoming);
      return {
        primaryCount: graded,
        total,
        centerLabel: `${graded} of ${total}`,
        centerSub: t('homeDash.seg.centerGraded'),
        segments: [
          { label: t('homeDash.seg.graded'), count: graded, color: 'var(--semantic-success)' },
          { label: t('homeDash.seg.toGrade'), count: submitted, color: 'var(--semantic-accent)' },
          { label: t('homeDash.seg.pending'), count: upcoming, color: 'var(--semantic-warning)' },
        ],
      };
    }
    let graded = 0;
    let submitted = 0;
    let upcoming = 0;
    for (const asg of assignments) {
      const sub = getStudentSubmission(asg.id);
      if (sub?.status === 'graded') graded += 1;
      else if (sub?.status === 'submitted') submitted += 1;
      else upcoming += 1;
    }
    const total = Math.max(1, assignments.length);
    const done = graded + submitted;
    return {
      primaryCount: done,
      total,
      centerLabel: `${done} of ${total}`,
      centerSub: t('homeDash.seg.centerDone'),
      segments: [
        { label: t('homeDash.seg.graded'), count: graded, color: 'var(--semantic-success)' },
        { label: t('homeDash.seg.submitted'), count: submitted, color: 'var(--semantic-accent)' },
        { label: t('homeDash.seg.upcoming'), count: upcoming, color: 'var(--semantic-warning)' },
      ],
    };
  }, [role, submissions, assignments, getStudentSubmission, t]);

  // Quick-Action 2x4 tiles
  const nextIncompleteLesson = lessons.find((l) => !l.completed) ?? lessons[0];
  const quickActionTiles =
    role === 'dosen'
      ? [
          {
            id: 'start_class',
            label: t('homeDash.tile.startClass'),
            icon: Radio,
            featured: true,
            onClick: () =>
              nextLiveClass
                ? navigate({
                    view: 'live_class',
                    courseId: nextLiveClass.courseId,
                    sessionId: nextLiveClass.id,
                  })
                : navigate({ view: 'kelas' }),
          },
          {
            id: 'create_task',
            label: t('homeDash.tile.createTask'),
            icon: FileText,
            onClick: () => navigate({ view: 'tugas' }),
          },
          {
            id: 'grade',
            label:
              gradingQueue.length > 0
                ? t('homeDash.tile.gradeCount', { count: gradingQueue.length })
                : t('homeDash.tile.gradeAnswers'),
            icon: ClipboardCheck,
            onClick: () => navigate({ view: 'tugas', tab: 'perlu_dinilai' }),
          },
          {
            id: 'upload_files',
            label: t('homeDash.tile.uploadMaterials'),
            icon: FolderOpen,
            onClick: () => navigate({ view: 'berkas' }),
          },
          {
            id: 'review_drafts',
            label:
              pendingDrafts.length > 0
                ? t('homeDash.tile.draftCount', { count: pendingDrafts.length })
                : t('homeDash.tile.reviewDrafts'),
            icon: Sparkles,
            onClick: () => setAssistantOpen(true),
          },
          {
            id: 'courses',
            label: t('homeDash.tile.courses'),
            icon: BookOpen,
            onClick: () => navigate({ view: 'kelas' }),
          },
          {
            id: 'wawasan',
            label: t('homeDash.tile.insights'),
            icon: BarChart3,
            onClick: () => navigate({ view: 'wawasan' }),
          },
          {
            id: 'live_chat',
            label: t('homeDash.tile.liveChat'),
            icon: MessageCircle,
            onClick: () => openChat(),
          },
        ]
      : [
          {
            id: 'continue',
            label: t('homeDash.tile.continue'),
            icon: Play,
            featured: true,
            onClick: () =>
              nextIncompleteLesson
                ? navigate({
                    view: 'lesson',
                    courseId: nextIncompleteLesson.courseId,
                    lessonId: nextIncompleteLesson.id,
                  })
                : navigate({ view: 'kelas' }),
          },
          {
            id: 'courses',
            label: t('homeDash.tile.courses'),
            icon: BookOpen,
            onClick: () => navigate({ view: 'kelas' }),
          },
          {
            id: 'assignments',
            label: t('homeDash.tile.assignments'),
            icon: FileText,
            onClick: () =>
              urgentAssignment
                ? navigate({
                    view: 'assignment',
                    courseId: urgentAssignment.courseId,
                    assignmentId: urgentAssignment.id,
                  })
                : navigate({ view: 'tugas' }),
          },
          {
            id: 'grades',
            label: t('homeDash.tile.grades'),
            icon: GraduationCap,
            onClick: () => navigate({ view: 'tugas', tab: 'nilai' }),
          },
          {
            id: 'live',
            label: t('homeDash.tile.schedule'),
            icon: Radio,
            onClick: () =>
              nextLiveClass
                ? navigate({
                    view: 'live_class',
                    courseId: nextLiveClass.courseId,
                    sessionId: nextLiveClass.id,
                  })
                : navigate({ view: 'jadwal' }),
          },
          {
            id: 'practice',
            label: t('homeDash.tile.practice'),
            icon: Sparkles,
            onClick: () => navigate({ view: 'latihan' }),
          },
          {
            id: 'materials',
            label: t('homeDash.tile.files'),
            icon: FolderOpen,
            onClick: () =>
              navigate({
                view: 'course',
                courseId: primaryCourse?.id ?? 'data-101',
                tab: 'berkas',
              }),
          },
          {
            id: 'questions',
            label: t('homeDash.tile.qa'),
            icon: MessageCircle,
            onClick: () =>
              navigate({
                view: 'course',
                courseId: primaryCourse?.id ?? 'data-101',
                tab: 'ringkasan',
                qaFocus: true,
              }),
          },
        ];

  // Hero card display values
  const heroTime = focusActive ? formatHMS(focusSeconds) : formatHMS(countdownSec);
  const heroCourse = nextLiveClass ? getCourseById(nextLiveClass.courseId) : primaryCourse;
  const heroSubtitle = focusActive
    ? t('homeDash.focusRunning')
    : role === 'dosen'
    ? nextLiveClass
      ? t('homeDash.nextClass', {
          title: nextLiveClass.title,
          present: Object.keys(nextLiveClass.attempts).length,
          total: students.length,
        })
      : t('homeDash.lecturerQueue', { grading: gradingQueue.length, drafts: pendingDrafts.length })
    : nextLiveClass
    ? t('homeDash.minutesLeft', {
        minutes: Math.ceil(countdownSec / 60),
        course: heroCourse?.title ?? t('homeDash.liveClassFallback'),
      })
    : urgentAssignment
    ? t('homeDash.dueSoon', { title: urgentAssignment.title })
    : t('homeDash.allDone');

  const heroCtaLabel =
    role === 'dosen'
      ? gradingQueue.length > 0
        ? t('homeDash.cta.grade', { count: gradingQueue.length })
        : t('homeDash.cta.startClass')
      : nextLiveClass
      ? t('homeDash.cta.joinClass')
      : urgentAssignment
      ? t('homeDash.cta.hand')
      : t('homeDash.cta.viewCourses');

  const handleHeroCta = () => {
    if (role === 'dosen') {
      if (gradingQueue.length > 0) {
        navigate({ view: 'tugas', tab: 'perlu_dinilai' });
      } else if (nextLiveClass) {
        navigate({
          view: 'live_class',
          courseId: nextLiveClass.courseId,
          sessionId: nextLiveClass.id,
        });
      } else {
        navigate({ view: 'kelas' });
      }
      return;
    }

    if (nextLiveClass) {
      if (!nextLiveClass.attempts[currentStudent.id] && nextLiveClass.joinWindowOpen) {
        checkInLiveSession(nextLiveClass.id);
      }
      navigate({
        view: 'live_class',
        courseId: nextLiveClass.courseId,
        sessionId: nextLiveClass.id,
      });
    } else if (urgentAssignment) {
      navigate({
        view: 'assignment',
        courseId: urgentAssignment.courseId,
        assignmentId: urgentAssignment.id,
      });
    } else {
      navigate({ view: 'kelas' });
    }
  };

  const heroProgressPct = focusActive
    ? Math.min(100, Math.round(((focusSeconds % 1500) / 1500) * 100))
    : Math.max(18, Math.min(92, Math.round(((60 * 60 - countdownSec) / (60 * 60)) * 100)));

  // Filtered courses for bottom strip & mobile cards
  const filteredCourses = useMemo(
    () =>
      courseFilterId === 'all'
        ? courses
        : courses.filter((c) => c.id === courseFilterId),
    [courses, courseFilterId]
  );

  // Course performance bars
  const performanceRows = useMemo(
    () =>
      courses.map((c) => {
        const avg = getCourseStudentAverage(c.id);
        const prog = getCourseProgress(c.id);
        const score =
          role === 'dosen'
            ? Math.max(68, Math.min(96, 76 + (c.sections.length * 4) % 19))
            : avg ?? prog.percent;
        return {
          id: c.id,
          code: c.code,
          title: c.title,
          color: c.accentColor,
          score,
          progPct: prog.percent,
        };
      }),
    [courses, getCourseStudentAverage, getCourseProgress, role]
  );

  // SVG Donut Helpers
  const ringRadius = 54;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const attendanceDash = (attendanceStats.pct / 100) * ringCircumference;

  // Multi-segment donut offsets
  const multiRadius = 54;
  const multiCirc = 2 * Math.PI * multiRadius;
  let runningOffset = 0;
  const multiSegments = progressRingStats.segments.map((seg) => {
    const frac = seg.count / progressRingStats.total;
    const len = frac * multiCirc;
    const offset = runningOffset;
    runningOffset += len;
    return { ...seg, len, offset };
  });

  // Recent materials & feed items for Stacked Folder-Tab Card
  const recentFiles = useMemo(
    () => files.filter((f) => !f.trashed).slice(0, 3),
    [files]
  );
  const recentAnnouncements = announcements.slice(0, 3);
  const recentFeed = qaPosts.slice(0, 3);

  const featuredMobileCourse = heroCourse ?? courses[0];

  if (role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  if (workspaceLoading && courses.length === 0) {
    return (
      <div className="max-w-6xl mx-auto px-5 sm:px-8 pt-5 pb-12">
        <LoadingSkeleton variant="dashboard" label={t('homeDash.loading')} />
      </div>
    );
  }

  if (workspaceError && courses.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-6 pb-12">
        {workspaceError.code === 'FORBIDDEN' ? (
          <ForbiddenState onBack={() => navigate({ view: 'kelas' })} />
        ) : workspaceError.code === 'NOT_FOUND' ? (
          <NotFoundState onBack={() => void refreshWorkspace()} actionLabel={t('homeDash.reloadHome')} />
        ) : (
          <ErrorState
            error={workspaceError}
            contextLabel={t('homeDash.contextLabel')}
            onRetry={refreshWorkspace}
          />
        )}
      </div>
    );
  }

  if (courses.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 pt-6 pb-12 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-ink)]">
              {getGreeting(now)}, {firstName}
            </h1>
            {focusActive && (
              <button
                type="button"
                onClick={onToggleFocus}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-xs font-semibold font-mono-tabular hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                <Timer className="w-3.5 h-3.5" />
                <span>{formatFocusHMS(focusSeconds)}</span>
                <Square className="w-2.5 h-2.5 fill-current ml-0.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs sm:text-[13px] font-medium text-[var(--text-ink-3)] whitespace-nowrap shrink-0">
            <span className="font-mono-tabular font-semibold text-[var(--text-ink-2)]">
              {formatLiveClock(now)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatFullDate(now)}</span>
          </div>
        </div>
        <p className="text-sm text-[var(--text-ink-2)]">
          {role === 'dosen' ? t('homeDash.noActiveClass') : t('homeDash.noEnrolledClass')}
        </p>
        <EmptyState
          title={t('homeDash.emptyTitle')}
          description={
            role === 'dosen'
              ? t('homeDash.emptyLecturer')
              : t('homeDash.emptyStudent')
          }
          icon={BookOpen}
          action={{
            label: role === 'dosen' ? t('homeDash.emptyCreateOrView') : t('homeDash.emptyViewList'),
            onClick: () => navigate({ view: 'kelas' }),
          }}
        />
      </div>
    );
  }

  return (
    <>
      {/* ================================================================
          MOBILE AIRY CARD STACK (< lg) - Photo-Forward Reference Layout
      ================================================================ */}
      <div className="lg:hidden px-5 pt-4 pb-8 space-y-5">
        {/* Calm Greeting + Clock/Date Heading */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[22px] font-bold tracking-tight text-[var(--text-ink)] leading-[1.2]">
              {getGreeting(now)}, {firstName}
            </h1>
            {focusActive && (
              <button
                type="button"
                onClick={onToggleFocus}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-xs font-semibold font-mono-tabular hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                <Timer className="w-3.5 h-3.5" />
                <span>{formatFocusHMS(focusSeconds)}</span>
                <Square className="w-2.5 h-2.5 fill-current ml-0.5" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-[var(--text-ink-3)]">
            <span className="font-mono-tabular font-semibold text-[var(--text-ink-2)]">
              {formatLiveClock(now)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatFullDate(now)}</span>
          </div>
          <p className="text-sm font-medium text-[var(--text-ink-2)]">
            {role === 'dosen' ? t('homeDash.readyTeach') : t('homeDash.readyLearn')}
          </p>
          {role === 'dosen' && (
            <div className="pt-1.5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate({ view: 'tugas', tab: 'perlu_dinilai' })}
                className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-ink)]"
              >
                {t('homeDash.gradePill', { count: gradingQueue.length })}
              </button>
              <button
                type="button"
                onClick={() => setAssistantOpen(true)}
                className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)]"
              >
                {t('homeDash.draftPill', { count: pendingDrafts.length })}
              </button>
            </div>
          )}
        </div>

        {/* Floating White Search Bar */}
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="w-full flex items-center justify-between pl-5 pr-2 py-2 rounded-[20px] bg-[var(--bg-surface)] shadow-[0_10px_28px_rgba(15,23,42,0.06)] text-left"
        >
          <span className="text-sm text-[var(--text-ink-3)] truncate">
            {t('homeDash.searchPlaceholder')}
          </span>
          <span className="w-10 h-10 rounded-[14px] bg-[var(--bg-canvas)] flex items-center justify-center text-[var(--text-ink-2)] shrink-0">
            <Search className="w-4 h-4" />
          </span>
        </button>

        {/* Horizontal Course Filter Pills */}
        <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1 -mx-5 px-5">
          <button
            type="button"
            onClick={() => setCourseFilterId('all')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
              courseFilterId === 'all'
                ? 'bg-[var(--brand-action)] text-white shadow-[0_6px_16px_rgba(37,99,235,0.28)]'
                : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] shadow-[0_6px_18px_rgba(15,23,42,0.05)]'
            }`}
          >
            {t('homeDash.allCourses')}
          </button>
          {courses.map((c) => {
            const active = courseFilterId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCourseFilterId(c.id)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)] shadow-[0_6px_16px_rgba(15,23,42,0.2)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] shadow-[0_6px_18px_rgba(15,23,42,0.05)]'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: c.accentColor }}
                />
                {c.code}
              </button>
            );
          })}
        </div>

        {/* Full-Bleed Featured Hero Card with Floating White CTA Pill */}
        {featuredMobileCourse && (
          <div className="relative h-72 rounded-[28px] overflow-hidden shadow-[0_18px_40px_rgba(15,23,42,0.16)] bg-[var(--control-dark)] dark:border dark:border-[var(--border-strong)]">
            <CourseCoverImage
              src={featuredMobileCourse.coverImage}
              alt={featuredMobileCourse.title}
              code={featuredMobileCourse.code}
              accentColor={featuredMobileCourse.accentColor}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/10" />

            {/* Top-Right Status Pill */}
            <div className="absolute top-4 right-4 bg-[var(--bg-surface)]/95 backdrop-blur-xs rounded-full px-3.5 py-1.5 shadow-sm flex items-center gap-1.5">
              <span className="font-mono-tabular text-xs font-bold text-[var(--text-ink)]">
                {nextLiveClass ? `${heroTime.hhmm}` : `${getCourseProgress(featuredMobileCourse.id).percent}%`}
              </span>
              <span className="text-[11px] font-semibold text-[var(--semantic-success)]">
                {nextLiveClass ? 'LIVE' : t('homeDash.doneBadge')}
              </span>
            </div>

            {/* Bottom Content + Floating White CTA */}
            <div className="absolute bottom-4 left-4 right-4 space-y-3">
              <div>
                <p className="text-xs font-medium text-white/80">
                  {featuredMobileCourse.code} · {featuredMobileCourse.meeting.room}
                </p>
                <h2 className="text-xl font-bold text-white tracking-tight truncate mt-0.5">
                  {nextLiveClass ? nextLiveClass.title : featuredMobileCourse.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={handleHeroCta}
                className="w-full py-3 px-5 rounded-[18px] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-2)] text-[var(--text-ink)] text-sm font-semibold shadow-md transition-colors"
              >
                {heroCtaLabel}
              </button>
            </div>
          </div>
        )}

        {/* 2-Column Visual Course Cards */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--text-ink)] tracking-tight">{t('homeDash.yourCourses')}</h2>
            <button
              type="button"
              onClick={() => navigate({ view: 'kelas' })}
              className="text-xs font-semibold text-[var(--brand-text)]"
            >
              {t('homeDash.allCoursesLink')}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3.5">
            {filteredCourses.map((course) => {
              const prog = getCourseProgress(course.id);
              const queueCount = getNeedsGradingQueue(course.id).length;
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() =>
                    navigate({ view: 'course', courseId: course.id, tab: 'ringkasan' })
                  }
                  className="bg-[var(--bg-surface)] rounded-[22px] p-2.5 shadow-[0_10px_26px_rgba(15,23,42,0.06)] text-left transition-transform active:scale-[0.98]"
                >
                  <div className="h-28 rounded-[16px] overflow-hidden bg-[var(--bg-surface-3)]">
                    <CourseCoverImage
                      src={course.coverImage}
                      alt={course.title}
                      code={course.code}
                      accentColor={course.accentColor}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="mt-2.5 px-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[var(--text-ink)] truncate">
                        {course.title}
                      </p>
                      <span className="font-mono-tabular text-[11px] font-semibold text-[var(--brand-text)] shrink-0">
                        {prog.percent}%
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-ink-3)] truncate">
                      {role === 'dosen' && queueCount > 0
                        ? t('homeDash.needsGradingCount', { count: queueCount })
                        : t('homeDash.modulesDone', { done: prog.completed, total: prog.total })}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Compact Mobile Tasks */}
        <section className="bento-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[var(--text-ink)] tracking-tight">{t('homeDash.myTasks')}</h2>
            <span className="text-xs font-mono-tabular font-semibold text-[var(--brand-text)]">
              {t('homeDash.leftCount', { count: unifiedTasks.filter((task) => !task.done).length })}
            </span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {unifiedTasks.slice(0, 4).map((task) => (
              <button
                key={task.id}
                type="button"
                onClick={() => handleToggleTask(task)}
                className="w-full py-2.5 flex items-center gap-3 text-left"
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
                <span
                  className={`text-xs font-medium truncate ${
                    task.done ? 'line-through text-[var(--text-ink-3)]' : 'text-[var(--text-ink-2)]'
                  }`}
                >
                  {task.title}
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* ================================================================
          DESKTOP 3-COLUMN FLOATING BENTO DASHBOARD (lg+)
      ================================================================ */}
      <div className="hidden lg:block w-full max-w-[1600px] mx-auto px-6 xl:px-8 pt-4 pb-8 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <h1 className="text-xl xl:text-2xl font-bold tracking-tight text-[var(--text-ink)]">
              {getGreeting(now)}, {firstName}
            </h1>
            {focusActive && (
              <button
                type="button"
                onClick={onToggleFocus}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--brand-tint)] text-[var(--brand-text)] text-xs font-semibold font-mono-tabular hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                <Timer className="w-3.5 h-3.5" />
                <span>{formatFocusHMS(focusSeconds)}</span>
                <Square className="w-2.5 h-2.5 fill-current ml-0.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5 text-[13px] font-medium text-[var(--text-ink-3)] whitespace-nowrap shrink-0">
            <span className="font-mono-tabular font-semibold text-[var(--text-ink-2)]">
              {formatLiveClock(now)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatFullDate(now)}</span>
          </div>
        </div>

        {role === 'dosen' && (
          <div className="grid grid-cols-3 gap-4">
            <StaggerItem index={0}>
              <button
                type="button"
                onClick={() =>
                  nextLiveClass
                    ? navigate({ view: 'live_class', courseId: nextLiveClass.courseId, sessionId: nextLiveClass.id })
                    : navigate({ view: 'jadwal' })
                }
                className="w-full bento-card px-4 py-3 flex items-center justify-between gap-3 text-left hover:border-[var(--brand-action)]/40 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
                    {t('homeDash.classToday')}
                  </p>
                  <p className="text-sm font-bold text-[var(--text-ink)] truncate mt-0.5">
                    {nextLiveClass
                      ? nextLiveClass.title
                      : activeLiveSessions.length > 0
                      ? t('homeDash.sessionsScheduled', { count: activeLiveSessions.length })
                      : t('homeDash.noClassToday')}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] shrink-0">
                  {nextLiveClass ? t('homeDash.next') : t('homeDash.scheduleBadge')}
                </span>
              </button>
            </StaggerItem>

            <StaggerItem index={1}>
              <button
                type="button"
                onClick={() => navigate({ view: 'tugas', tab: 'perlu_dinilai' })}
                className="w-full bento-card px-4 py-3 flex items-center justify-between gap-3 text-left hover:border-[var(--brand-action)]/40 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
                    {t('homeDash.needsGrading')}
                  </p>
                  <p className="text-sm font-bold text-[var(--text-ink)] truncate mt-0.5">
                    {t('homeDash.answersWaiting', { count: gradingQueue.length })}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-mono-tabular font-bold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] shrink-0">
                  {gradingQueue.length}
                </span>
              </button>
            </StaggerItem>

            <StaggerItem index={2}>
              <button
                type="button"
                onClick={() => setAssistantOpen(true)}
                className="w-full bento-card px-4 py-3 flex items-center justify-between gap-3 text-left hover:border-[var(--brand-action)]/40 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
                    {t('homeDash.aiDraftsWaiting')}
                  </p>
                  <p className="text-sm font-bold text-[var(--text-ink)] truncate mt-0.5">
                    {pendingDrafts.length > 0
                      ? t('homeDash.draftsReady', { count: pendingDrafts.length })
                      : t('homeDash.openAssistant')}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-mono-tabular font-bold bg-[var(--brand-tint)] text-[var(--brand-text)] shrink-0">
                  {pendingDrafts.length}
                </span>
              </button>
            </StaggerItem>
          </div>
        )}
        <div className="grid grid-cols-12 gap-5 items-stretch">
          {/* ==================== COLUMN 1: HERO + 2x4 TILES + TASKS ==================== */}
          <div className="col-span-12 lg:col-span-4 flex flex-col gap-5 lg:h-[748px]">
            {/* 1. Brand Live Hero Card (static height: 184px) */}
            <section className="relative h-[184px] shrink-0 overflow-hidden rounded-[24px] bg-gradient-to-br from-[var(--brand-900)] via-[var(--brand-700)] to-[var(--brand-action)] text-white p-5 shadow-[0_16px_38px_rgba(127,29,22,0.28)] flex flex-col justify-between">
              {/* Subtle oversized translucent clock watermark on right */}
              <svg
                aria-hidden="true"
                viewBox="0 0 120 120"
                className="pointer-events-none absolute -right-3 top-3 w-28 h-28 text-white/[0.14]"
                fill="none"
              >
                <circle cx="60" cy="60" r="46" stroke="currentColor" strokeWidth="9" />
                <path
                  d="M60 32V60L78 72"
                  stroke="currentColor"
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>

              <div className="relative z-10 flex flex-col justify-between h-full">
                <div>
                  <div className="font-mono-tabular text-[32px] font-bold tracking-tight leading-none">
                    <span>{heroTime.hhmm}</span>
                    <span className="text-white/55">:{heroTime.ss}</span>
                  </div>
                  <p className="mt-1.5 text-[12.5px] font-medium text-white/85 truncate pr-14">
                    {heroSubtitle}
                  </p>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={handleHeroCta}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-black/25 hover:bg-black/35 backdrop-blur-xs text-xs font-semibold text-white transition-colors whitespace-nowrap"
                  >
                    <Radio className="w-3.5 h-3.5 shrink-0" />
                    <span>{heroCtaLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>

                {/* Anchored bottom progress bar */}
                <div>
                  <AnimatedProgressBar
                    percent={heroProgressPct}
                    glow
                    className="h-2 rounded-full bg-black/25 overflow-hidden"
                    barClassName="bg-[var(--bg-surface)]"
                  />
                </div>
              </div>
            </section>

            {/* 2. 2×4 Floating Quick-Action Icon Tiles (static height: 178px) */}
            <section
              aria-label={t('homeDash.quickActions')}
              className="grid grid-cols-4 grid-rows-2 gap-2.5 h-[178px] shrink-0"
            >
              {quickActionTiles.map((tile) => {
                const Icon = tile.icon;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    onClick={tile.onClick}
                    className={`group rounded-[18px] h-full px-1.5 flex flex-col items-center justify-center gap-1.5 transition-all duration-200 hover:-translate-y-0.5 ${
                      tile.featured
                        ? 'bg-gradient-to-br from-[var(--brand-action)] to-[var(--brand-900)] text-white shadow-[0_12px_26px_rgba(179,38,30,0.28)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] shadow-[0_8px_22px_rgba(15,23,42,0.05)] hover:shadow-[0_12px_28px_rgba(15,23,42,0.09)]'
                    }`}
                  >
                    <Icon
                      className={`w-[19px] h-[19px] transition-transform group-hover:scale-105 ${
                        tile.featured ? 'text-white' : 'text-[var(--brand-text)]'
                      }`}
                    />
                    <span
                      className={`text-[10.5px] font-semibold tracking-tight leading-[1.15] text-center line-clamp-2 max-w-full ${
                        tile.featured ? 'text-white' : 'text-[var(--text-ink-2)]'
                      }`}
                    >
                      {tile.label}
                    </span>
                  </button>
                );
              })}
            </section>

            {/* 3. Interactive "My Tasks" Checklist Card (fills remaining 346px flush) */}
            <section className="bento-card p-5 flex-1 min-h-0 flex flex-col">
              <div className="flex items-center justify-between gap-2 shrink-0 pb-3">
                <h2 className="text-[15px] font-bold text-[var(--text-ink)] tracking-tight">
                  {t('homeDash.myTasks')}
                </h2>
                <div className="flex items-center gap-1">
                  {(['all', 'pending', 'done'] as const).map((tab) => {
                    const active = taskFilter === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setTaskFilter(tab)}
                        className={`relative px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize transition-colors whitespace-nowrap ${
                          active
                            ? 'text-[var(--brand-text)]'
                            : 'text-[var(--text-ink-3)] hover:text-[var(--text-ink)] border border-[var(--border-subtle)]'
                        }`}
                      >
                        {active && (
                          <SlidingTabIndicator
                            layoutId="home-task-filter"
                            className="rounded-lg bg-[var(--brand-tint)]"
                          />
                        )}
                        <span className="relative z-10">{t(TASK_FILTER_KEY[tab])}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="divide-y divide-[var(--border-subtle)] flex-1 min-h-0 overflow-y-auto pr-1">
                {filteredTasks.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--text-ink-3)] font-medium">
                    {taskFilter === 'done' ? t('homeDash.noDone') : t('homeDash.noPending')}
                  </p>
                ) : (
                  filteredTasks.map((task) => (
                    <div
                      key={task.id}
                      className="py-2.5 flex items-center justify-between gap-3 group"
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleTask(task)}
                        className="flex items-center gap-3 min-w-0 text-left flex-1"
                      >
                        <span
                          className={`w-4 h-4 rounded-[5px] flex items-center justify-center shrink-0 transition-colors ${
                            task.done
                              ? 'bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)]'
                              : 'border-[1.5px] border-[var(--border-strong)] group-hover:border-[var(--brand-action)] bg-[var(--bg-surface)]'
                          }`}
                        >
                          {task.done && <Check className="w-3 h-3 stroke-[3]" />}
                        </span>
                        <span
                          className={`text-[13px] truncate ${
                            task.done
                              ? 'line-through text-[var(--text-ink-3)]'
                              : 'text-[var(--text-ink-2)] font-medium'
                          }`}
                        >
                          {task.title}
                        </span>
                      </button>
                      {task.courseId && (
                        <button
                          type="button"
                          onClick={() =>
                            navigate({
                              view: 'lesson',
                              courseId: task.courseId!,
                              lessonId: task.id,
                            })
                          }
                          className="text-[11px] font-medium text-[var(--text-ink-3)] hover:text-[var(--brand-text)] shrink-0 whitespace-nowrap"
                        >
                          {t('homeDash.open')}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="shrink-0 pt-3 border-t border-[var(--border-subtle)] mt-1">
                <AnimatedAccordion open={addingTask}>
                  <form onSubmit={handleCreateTask} className="flex items-center gap-2">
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
                      className="flex-1 px-3 py-1.5 rounded-xl bg-[var(--bg-canvas)] text-xs text-[var(--text-ink-2)] placeholder:text-[var(--text-ink-3)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-action)]/40"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-xl bg-[var(--brand-action)] text-white text-xs font-semibold hover:bg-[var(--brand-action-hover)] whitespace-nowrap"
                    >
                      {t('homeDash.add')}
                    </button>
                  </form>
                </AnimatedAccordion>
                {!addingTask && (
                  <button
                    type="button"
                    onClick={() => setAddingTask(true)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--brand-text)] transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t('homeDash.newTask')}</span>
                  </button>
                )}
              </div>
            </section>
          </div>

          {/* ==================== COLUMN 2: CALENDAR + STACKED FOLDER TABS ==================== */}
          <div className="col-span-12 lg:col-span-4 lg:h-[748px]">
            <section className="bento-card h-full overflow-hidden flex flex-col">
              {/* Top: Compact Monthly Mini-Calendar */}
              <div className="px-4 pt-3.5 pb-2.5 shrink-0 flex flex-col gap-2">
                <div className="flex items-center justify-between shrink-0">
                  <h2 className="text-[15px] font-bold text-[var(--text-ink)] tracking-tight">
                    {t('homeDash.eventsTitle')}
                  </h2>
                  <button
                    type="button"
                    onClick={() => navigate({ view: 'jadwal' })}
                    className="text-xs font-semibold text-[var(--brand-text)] hover:underline"
                  >
                    {t('homeDash.fullCalendar')}
                  </button>
                </div>

                {/* Month Selector */}
                <div className="flex items-center justify-center gap-4">
                  <button
                    type="button"
                    onClick={() => shiftMonth(-1)}
                    aria-label={t('homeDash.prevMonth')}
                    className="p-0.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-semibold text-[var(--text-ink-2)] min-w-[106px] text-center">
                    {formatDate(new Date(calYear, calMonth, 1), { month: 'long', year: 'numeric' })}
                  </span>
                  <button
                    type="button"
                    onClick={() => shiftMonth(1)}
                    aria-label={t('homeDash.nextMonth')}
                    className="p-0.5 rounded-lg text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-3)]"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Compact Day Grid */}
                <div>
                  <div className="grid grid-cols-7 text-center mb-1">
                    {weekdayLabels.map((d) => (
                      <span
                        key={d}
                        className="text-[10.5px] font-medium text-[var(--text-ink-3)] lowercase"
                      >
                        {d}
                      </span>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-y-0.5 text-center">
                    {calendarCells.map((day, idx) => {
                      if (day === null) return <span key={`empty-${idx}`} />;
                      const hasEvent = eventDaysSet.has(day);
                      const selected = selectedDay === day;
                      const today = isTodayCell(day);
                      return (
                        <div key={day} className="flex items-center justify-center">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedDay((prev) => (prev === day ? null : day))
                            }
                            className={`w-7 h-7 rounded-full text-[11px] font-medium font-mono-tabular flex items-center justify-center transition-all ${
                              selected
                                ? 'bg-[var(--brand-action)] text-white font-semibold shadow-[0_4px_12px_rgba(37,99,235,0.35)]'
                                : hasEvent
                                ? 'border border-[var(--brand-action)] text-[var(--brand-text)] font-semibold hover:bg-[var(--brand-tint)]'
                                : today
                                ? 'bg-[var(--bg-surface-3)] text-[var(--text-ink)] font-semibold'
                                : 'text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-3)]'
                            }`}
                          >
                            {day}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Bottom: Interactive 4-Card Overlapping Stacked Deck (flex-fills remaining column height) */}
              <div className="flex-1 min-h-0 flex flex-col pt-1 bg-[var(--bg-canvas)]">
                {(
                  [
                    {
                      id: 'events' as const,
                      label: t('homeDash.card.events'),
                      count: visibleEvents.length,
                      cardBg: 'bg-[var(--semantic-warning-tint)]',
                      borderCls: 'border-[var(--semantic-warning)]/30',
                      titleCls: 'text-[var(--semantic-warning)]',
                      countCls: 'text-[var(--semantic-warning)]/80',
                      dividerCls: 'divide-[var(--semantic-warning)]/20',
                      zCls: 'z-10',
                    },
                    {
                      id: 'announcements' as const,
                      label: t('homeDash.card.announcements'),
                      count: announcements.length,
                      cardBg: 'bg-[var(--semantic-success-tint)]',
                      borderCls: 'border-[var(--semantic-success)]/30',
                      titleCls: 'text-[var(--semantic-success)]',
                      countCls: 'text-[var(--semantic-success)]/80',
                      dividerCls: 'divide-[var(--semantic-success)]/20',
                      zCls: 'z-20',
                    },
                    {
                      id: 'materials' as const,
                      label: t('homeDash.card.materials'),
                      count: recentFiles.length,
                      cardBg: 'bg-[var(--semantic-info-tint)]',
                      borderCls: 'border-[var(--semantic-info)]/30',
                      titleCls: 'text-[var(--semantic-info)]',
                      countCls: 'text-[var(--semantic-info)]/80',
                      dividerCls: 'divide-[var(--semantic-info)]/20',
                      zCls: 'z-30',
                    },
                    {
                      id: 'feed' as const,
                      label: t('homeDash.card.feed'),
                      count: qaPosts.length,
                      cardBg: 'bg-[var(--bg-surface)]',
                      borderCls: 'border-[var(--brand-action)]/25',
                      titleCls: 'text-[var(--brand-text)]',
                      countCls: 'text-[var(--text-ink-3)]',
                      dividerCls: 'divide-[var(--border-subtle)]',
                      zCls: 'z-40',
                    },
                  ] as const
                ).map((card, cardIdx) => {
                  const isOpen = activeFolderTab === card.id;
                  const isLast = cardIdx === 3;

                  return (
                    <div
                      key={card.id}
                      className={`relative flex flex-col ${card.zCls} ${card.cardBg} border-t ${
                        card.borderCls
                      } rounded-t-[20px] transition-shadow duration-300 ${
                        isOpen ? 'lg:flex-1 lg:min-h-0' : 'shrink-0'
                      } ${
                        cardIdx > 0
                          ? '-mt-3 shadow-[0_-6px_18px_rgba(15,23,42,0.06)]'
                          : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveFolderTab(card.id)}
                        aria-expanded={isOpen}
                        className={`w-full shrink-0 text-left px-5 flex items-center justify-between transition-colors cursor-pointer rounded-t-[20px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-action)] ${
                          isOpen
                            ? 'pt-3 pb-1.5'
                            : isLast
                            ? 'py-3'
                            : 'pt-3 pb-4'
                        }`}
                      >
                        <span
                          className={`text-[11px] font-bold tracking-wider ${card.titleCls}`}
                        >
                          {card.label}
                        </span>
                        <span
                          className={`font-mono-tabular text-[11px] font-semibold ${card.countCls}`}
                        >
                          {card.count}
                        </span>
                      </button>

                      {/* Smooth expanding/collapsing card body; flex-fills remaining height on lg+ */}
                      <div
                        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
                          isOpen
                            ? 'grid-rows-[1fr] opacity-100 lg:flex-1 lg:min-h-0'
                            : 'grid-rows-[0fr] opacity-0 pointer-events-none'
                        }`}
                      >
                        <div className="overflow-hidden min-h-0">
                          <div
                            className={`px-5 h-[220px] lg:h-full overflow-y-auto ${
                              isLast ? 'pb-3' : 'pb-5'
                            } divide-y ${card.dividerCls}`}
                          >
                            {card.id === 'events' && (
                              <div className="space-y-1.5 pt-1">
                                {selectedDay !== null && (
                                  <div className="flex items-center justify-between text-[11px] text-[var(--text-ink-3)] px-1 pb-0.5">
                                    <span>
                                      {t('homeDash.showing', { date: formatDate(new Date(calYear, calMonth, selectedDay), { month: 'long', day: 'numeric' }) })}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setSelectedDay(null)}
                                      className="text-[var(--brand-text)] font-semibold hover:underline"
                                    >
                                      {t('homeDash.showAll')}
                                    </button>
                                  </div>
                                )}
                                {visibleEvents.length === 0 ? (
                                  <p className="py-3 text-center text-xs text-[var(--semantic-warning)]/80">
                                    {t('homeDash.noItemsDay')}
                                  </p>
                                ) : (
                                  visibleEvents.map((ev, idx) => (
                                    <button
                                      key={ev.id}
                                      type="button"
                                      onClick={ev.onClick}
                                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-left transition-colors ${
                                        idx === 0
                                          ? 'bg-[var(--bg-surface)] text-[var(--text-ink)] hover:bg-[var(--bg-surface)]/80 shadow-2xs'
                                          : 'hover:bg-[var(--bg-surface)]/60 text-[var(--text-ink-2)]'
                                      }`}
                                    >
                                      <span
                                        className={`w-7 h-7 rounded-full text-[11px] font-bold font-mono-tabular flex items-center justify-center shrink-0 ${
                                          idx === 0
                                            ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                                            : 'border border-[var(--semantic-warning)]/35 bg-[var(--bg-surface)]/60 text-[var(--text-ink-2)]'
                                        }`}
                                      >
                                        {ev.day}
                                      </span>
                                      <div className="min-w-0 flex-1">
                                        <p
                                          className={`text-xs font-semibold truncate ${
                                            idx === 0 ? 'text-[var(--brand-text)]' : 'text-[var(--text-ink-2)]'
                                          }`}
                                        >
                                          {ev.title}
                                        </p>
                                        <p className="text-[11px] text-[var(--text-ink-3)] truncate">{ev.meta}</p>
                                      </div>
                                    </button>
                                  ))
                                )}
                              </div>
                            )}

                            {card.id === 'announcements' &&
                              (recentAnnouncements.length === 0 ? (
                                <p className="py-3 text-xs text-[var(--semantic-success)]/70">
                                  {t('homeDash.noAnnouncements')}
                                </p>
                              ) : (
                                recentAnnouncements.map((ann) => (
                                  <button
                                    key={ann.id}
                                    type="button"
                                    onClick={() =>
                                      navigate({
                                        view: 'course',
                                        courseId: ann.courseId,
                                        tab: 'ringkasan',
                                      })
                                    }
                                    className="w-full py-2.5 text-left group"
                                  >
                                    <p className="text-xs font-semibold text-[var(--text-ink-2)] group-hover:text-[var(--semantic-success)] truncate">
                                      {ann.title}
                                    </p>
                                    <p className="text-[11px] text-[var(--text-ink-3)] truncate mt-0.5">
                                      {getCourseById(ann.courseId)?.code} · {ann.postedAt}
                                    </p>
                                  </button>
                                ))
                              ))}

                            {card.id === 'materials' &&
                              (recentFiles.length === 0 ? (
                                <p className="py-3 text-xs text-[var(--brand-text)]/70">
                                  {t('homeDash.noMaterials')}
                                </p>
                              ) : (
                                recentFiles.map((f) => (
                                  <button
                                    key={f.id}
                                    type="button"
                                    onClick={() =>
                                      role === 'dosen'
                                        ? navigate({ view: 'berkas' })
                                        : navigate({ view: 'course', courseId: f.courseId, tab: 'berkas' })
                                    }
                                    className="w-full py-2.5 text-left group flex items-center justify-between gap-2"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold text-[var(--text-ink-2)] group-hover:text-[var(--brand-text)] truncate">
                                        {f.name}
                                      </p>
                                      <p className="text-[11px] text-[var(--text-ink-3)] truncate mt-0.5">
                                        {getCourseById(f.courseId)?.code} · {f.uploadedAt}
                                      </p>
                                    </div>
                                    <span className="font-mono-tabular text-[11px] text-[var(--text-ink-3)] shrink-0">
                                      {f.size}
                                    </span>
                                  </button>
                                ))
                              ))}

                            {card.id === 'feed' &&
                              (recentFeed.length === 0 ? (
                                <p className="py-3 text-xs text-[var(--text-ink-3)]">
                                  {t('homeDash.noDiscussions')}
                                </p>
                              ) : (
                                recentFeed.map((post) => (
                                  <button
                                    key={post.id}
                                    type="button"
                                    onClick={() =>
                                      navigate({
                                        view: 'course',
                                        courseId: post.courseId,
                                        tab: 'ringkasan',
                                        qaFocus: true,
                                      })
                                    }
                                    className="w-full py-2.5 text-left group"
                                  >
                                    <p className="text-xs font-semibold text-[var(--text-ink-2)] group-hover:text-[var(--brand-text)] truncate">
                                      {post.title}
                                    </p>
                                    <p className="text-[11px] text-[var(--text-ink-3)] truncate mt-0.5">
                                      {post.authorName} · {t('homeDash.replies', { count: post.replies.length })}
                                    </p>
                                  </button>
                                ))
                              ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* ==================== COLUMN 3: VISUAL RINGS & PERFORMANCE ==================== */}
          <div className="col-span-12 lg:col-span-4 flex flex-col gap-5 lg:h-[748px]">
            {/* 1. Attendance Donut Ring (static height: 228px) */}
            <section className="bento-card p-5 h-[228px] shrink-0 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-bold text-[var(--text-ink)] tracking-tight">
                  {role === 'dosen' ? t('homeDash.classAttendance') : t('homeDash.myAttendance')}
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    navigate({
                      view: 'course',
                      courseId: primaryCourse?.id ?? 'data-101',
                      tab: role === 'dosen' ? 'mahasiswa' : 'ringkasan',
                    })
                  }
                  className="text-[11px] font-semibold text-[var(--text-ink-3)] hover:text-[var(--brand-text)]"
                >
                  {t('homeDash.details')}
                </button>
              </div>

              <div className="flex flex-col items-center">
                <div className="relative w-32 h-32 flex items-center justify-center">
                  <svg viewBox="0 0 136 136" className="w-32 h-32 -rotate-90">
                    <circle
                      cx="68"
                      cy="68"
                      r={ringRadius}
                      fill="none"
                      stroke="var(--border-subtle)"
                      strokeWidth="10"
                    />
                    <circle
                      cx="68"
                      cy="68"
                      r={ringRadius}
                      fill="none"
                      stroke="var(--semantic-success-solid)"
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={`${attendanceDash} ${ringCircumference}`}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-mono-tabular text-2xl font-bold text-[var(--text-ink)]">
                      {attendanceStats.pct}%
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 w-full flex items-center justify-center gap-6 text-xs font-medium text-[var(--text-ink-2)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-full border-[3px] border-[var(--semantic-success-solid)] bg-[var(--bg-surface)]" />
                    <span>{t('homeDash.present')}</span>
                    <span className="font-mono-tabular text-[var(--text-ink-3)]">
                      ({attendanceStats.present})
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-full border-[3px] border-[var(--border-strong)] bg-[var(--bg-surface)]" />
                    <span>{t('homeDash.absent')}</span>
                    <span className="font-mono-tabular text-[var(--text-ink-3)]">
                      ({attendanceStats.absent})
                    </span>
                  </span>
                </div>
              </div>
            </section>

            {/* 2. Assignments / Grading Progress Multi-Segment Donut Ring (static height: 228px) */}
            <section className="bento-card p-5 h-[228px] shrink-0 flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-bold text-[var(--text-ink)] tracking-tight">
                  {role === 'dosen' ? t('homeDash.gradingProgress') : t('homeDash.assignmentsProgress')}
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      role === 'dosen'
                        ? { view: 'tugas', tab: 'perlu_dinilai' }
                        : { view: 'tugas' }
                    )
                  }
                  className="text-[11px] font-semibold text-[var(--text-ink-3)] hover:text-[var(--brand-text)]"
                >
                  {t('homeDash.open')}
                </button>
              </div>

              <div className="flex flex-col items-center">
                <div className="relative w-32 h-32 flex items-center justify-center">
                  <svg viewBox="0 0 136 136" className="w-32 h-32 -rotate-90">
                    <circle
                      cx="68"
                      cy="68"
                      r={multiRadius}
                      fill="none"
                      stroke="var(--border-subtle)"
                      strokeWidth="10"
                    />
                    {multiSegments.map(
                      (seg) =>
                        seg.len > 0 && (
                          <circle
                            key={seg.label}
                            cx="68"
                            cy="68"
                            r={multiRadius}
                            fill="none"
                            stroke={seg.color}
                            strokeWidth="10"
                            strokeDasharray={`${Math.max(0, seg.len - 4)} ${multiCirc}`}
                            strokeDashoffset={-seg.offset}
                            strokeLinecap="round"
                          />
                        )
                    )}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                    <span className="font-mono-tabular text-[15px] font-bold text-[var(--text-ink)] leading-tight">
                      {progressRingStats.centerLabel}
                    </span>
                    <span className="text-[11px] text-[var(--text-ink-3)] font-medium mt-0.5">
                      {progressRingStats.centerSub}
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 w-full flex items-center justify-center gap-3.5 text-[11px] font-medium text-[var(--text-ink-2)] flex-wrap">
                  {progressRingStats.segments.map((seg) => (
                    <span key={seg.label} className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span>{seg.label}</span>
                      <span className="font-mono-tabular text-[var(--text-ink-3)]">
                        ({seg.count})
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            </section>

            {/* 3. Course Performance Snapshot Card (fills remaining 252px flush) */}
            <section className="bento-card p-5 flex-1 min-h-0 flex flex-col">
              <div className="flex items-center justify-between gap-2 shrink-0 pb-3">
                <h2 className="text-[15px] font-bold text-[var(--text-ink)] tracking-tight">
                  {t('homeDash.coursePerformance')}
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setPerfPeriod((p) => (p === 'term' ? 'courses' : 'term'))
                  }
                  className="px-3 py-1 rounded-full bg-[var(--bg-canvas)] hover:bg-[var(--brand-tint)] text-[11px] font-semibold text-[var(--text-ink-2)] hover:text-[var(--brand-text)] transition-colors whitespace-nowrap"
                >
                  {perfPeriod === 'term' ? t('homeDash.thisTerm') : t('homeDash.completion')}
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto space-y-2.5 pr-1">
                {performanceRows.map((row) => {
                  const val = perfPeriod === 'term' ? row.score : row.progPct;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() =>
                        navigate({ view: 'course', courseId: row.id, tab: 'nilai' })
                      }
                      className="w-full text-left group space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[var(--text-ink-2)] group-hover:text-[var(--brand-text)] truncate pr-3">
                          {row.code} · {row.title}
                        </span>
                        <span className="font-mono-tabular font-semibold text-[var(--text-ink)] shrink-0">
                          {val}%
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${val}%`,
                            backgroundColor:
                              val >= 85 ? 'var(--semantic-success)' : val >= 70 ? 'var(--brand-action)' : 'var(--semantic-warning)',
                          }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2.5 shrink-0 flex justify-end border-t border-[var(--border-subtle)] mt-1">
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      role === 'dosen'
                        ? { view: 'wawasan' }
                        : { view: 'tugas', tab: 'nilai' }
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline"
                >
                  <span>{role === 'dosen' ? t('homeDash.openInsights') : t('homeDash.allGrades')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </section>
          </div>
        </div>

        {/* ================================================================
            BELOW THE BENTO: "YOUR COURSES" PHOTO-FORWARD VISUAL STRIP
        ================================================================ */}
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-lg font-bold text-[var(--text-ink)] tracking-tight mr-2">
                {t('homeDash.yourCourses')}
              </h2>
              <button
                type="button"
                onClick={() => setCourseFilterId('all')}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap ${
                  courseFilterId === 'all'
                    ? 'bg-[var(--brand-action)] text-white shadow-[0_6px_16px_rgba(37,99,235,0.28)]'
                    : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] shadow-[0_6px_18px_rgba(15,23,42,0.05)] hover:text-[var(--text-ink)]'
                }`}
              >
                {t('homeDash.all')}
              </button>
              {courses.map((course) => {
                const active = courseFilterId === course.id;
                return (
                  <button
                    key={course.id}
                    type="button"
                    onClick={() => setCourseFilterId(course.id)}
                    className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap ${
                      active
                        ? 'bg-[var(--control-dark)] dark:bg-[var(--bg-surface-3)] dark:border dark:border-[var(--border-strong)] text-[var(--on-control-dark)] shadow-[0_6px_16px_rgba(15,23,42,0.22)]'
                        : 'bg-[var(--bg-surface)] text-[var(--text-ink-2)] shadow-[0_6px_18px_rgba(15,23,42,0.05)] hover:text-[var(--text-ink)]'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: course.accentColor }}
                    />
                    <span>{course.code}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => navigate({ view: 'kelas' })}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline whitespace-nowrap"
            >
              <span>{t('homeDash.allCoursesLink')}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
            {filteredCourses.map((course) => {
              const prog = getCourseProgress(course.id);
              const queueCount = getNeedsGradingQueue(course.id).length;
              const healthText =
                role === 'dosen'
                  ? queueCount > 0
                    ? t('homeDash.healthGrading', { code: course.code, count: queueCount })
                    : t('homeDash.healthDone', { code: course.code, percent: prog.percent })
                  : t('homeDash.healthModules', { code: course.code, done: prog.completed, total: prog.total });
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() =>
                    navigate({ view: 'course', courseId: course.id, tab: 'ringkasan' })
                  }
                  className="group bg-[var(--bg-surface)] rounded-[24px] p-3.5 h-[244px] shadow-[0_12px_32px_rgba(15,23,42,0.06)] hover:shadow-[0_16px_38px_rgba(15,23,42,0.1)] hover:-translate-y-0.5 transition-all text-left flex flex-col justify-between"
                >
                  <div className="relative h-40 w-full rounded-[18px] overflow-hidden bg-[var(--bg-surface-3)]">
                    <CourseCoverImage
                      src={course.coverImage}
                      alt={course.title}
                      code={course.code}
                      accentColor={course.accentColor}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  </div>
                  <div className="mt-3.5 px-1.5 pb-1 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[var(--text-ink)] tracking-tight truncate group-hover:text-[var(--brand-text)] transition-colors">
                        {course.title}
                      </h3>
                      <p className="text-[11px] text-[var(--text-ink-3)] font-medium truncate mt-0.5">
                        {healthText}
                      </p>
                    </div>
                    <span className="font-mono-tabular text-sm font-bold text-[var(--brand-text)] shrink-0">
                      {role === 'dosen' && queueCount > 0
                        ? t('homeDash.dueCount', { count: queueCount })
                        : `${prog.percent}%`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </>
  );
};
