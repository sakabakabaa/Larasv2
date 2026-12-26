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
  Sparkles,
  Bell,
} from 'lucide-react';
import { useLMS } from '../context/LMSContext';
import {
  compareHomeClassSchedule,
  computeHomeLiveCountdown,
  getHomeIsoDate,
  type HomeCountdownPhase,
} from '../shared/homeCountdown';
import { diffDaysIso } from '../shared/academicSchedule';
import { getOpenRevisionRequest } from '../shared/submissionRevisions';
import {
  pickLecturerAction,
  pickStudentAction,
  type MobileHomeClassPhase,
} from '../shared/mobileHome';
import { summarizeLecturerLiveSessions } from '../shared/liveClassHelpers';
import { liveGradingRoute, type ActiveRoute } from '../shared/navigation';
import { MobileHomeLecturer } from './home/MobileHomeLecturer';
import { MobileHomeStudent } from './home/MobileHomeStudent';
import { TaskReminderNotices } from './notifications/TaskReminderNotices';
import { MobileGradeSheet } from './home/MobileGradeSheet';
import { api } from '../data/api';
import { useI18n, type TKey } from '../i18n';
import {
  formatFullDate,
  formatLiveClock,
  getGreeting,
  greetingName,
} from '../utils/formatters';
import {
  EmptyState,
  ErrorState,
  ForbiddenState,
  LogoLoader,
  NotFoundState,
} from './states';
import {
  AnimatedAccordion,
  AnimatedProgressBar,
  SlidingTabIndicator,
  StaggerItem,
} from './motion';
import { DotMatrixCourseTile } from './courses/DotMatrixCodeGraphic';

// Animated route art; the SVG carries its own prefers-reduced-motion handling.
const heroRouteSrc = '/brand/hero-rute-animated.svg';

interface HomeDashboardProps {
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

const HERO_PHASE_KEY: Record<string, TKey> = {
  before_checkin: 'homeDash.checkinOpensIn',
  checkin_open: 'homeDash.checkinClosesIn',
  running: 'homeDash.classEndsIn',
  ended: 'homeDash.classEnded',
  cancelled: 'homeDash.classCancelled',
  none: 'homeDash.classEnded',
};

const TASK_FILTER_KEY: Record<'all' | 'pending' | 'done', TKey> = {
  all: 'homeDash.filter.all',
  pending: 'homeDash.filter.pending',
  done: 'homeDash.filter.done',
};

/** Countdown phase -> mobile class phase. `assignment_deadline` and anything unknown map to 'none'. */
function toMobileClassPhase(phase: HomeCountdownPhase): MobileHomeClassPhase {
  switch (phase) {
    case 'before_checkin':
    case 'checkin_open':
    case 'running':
    case 'ended':
    case 'cancelled':
      return phase;
    default:
      return 'none';
  }
}

function formatCountdownText(targetMs: number): string {
  const { hhmm, ss } = formatHMS(Math.ceil(targetMs / 1000));
  return `${hhmm}:${ss}`;
}

export const HomeDashboard: React.FC<HomeDashboardProps> = () => {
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
    courseSectionsByCourse,
    studentSectionsByCourse,
    navigate,
    openChat,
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
    notifications,
    markNotificationsSeen,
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
  // Today is the real Jakarta date from `now`, not the seed TODAY_ISO.
  const realTodayIso = getHomeIsoDate(now);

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

  // Mini-calendar state (starts on the month of today's date)
  const [calYear, setCalYear] = useState(() => Number(api.schedule.getTodayIso().slice(0, 4)));
  const [calMonth, setCalMonth] = useState(() => Number(api.schedule.getTodayIso().slice(5, 7)) - 1); // 0-indexed
  const [selectedDay, setSelectedDay] = useState<number | null>(null);

  // Stacked folder cards state (defaults to back card 'events' expanded)
  const [activeFolderTab, setActiveFolderTab] = useState<
    'events' | 'announcements' | 'materials' | 'feed'
  >('events');

  // Performance card period selector
  const [perfPeriod, setPerfPeriod] = useState<'term' | 'courses'>('term');

  // Course filter pill state
  const [courseFilterId, setCourseFilterId] = useState<string>('all');

  // Phone quick-grade sheet (lecturer, below lg).
  const [gradeSheetOpen, setGradeSheetOpen] = useState(false);

  // Active live class & urgent assignment
  // Live sessions first, then by scheduled date and start time (same-day classes sort by time).
  const activeLiveSessions = useMemo(
    () =>
      [...liveSessions]
        .filter((s) => s.status === 'live' || s.status === 'scheduled')
        .sort((a, b) => {
          const aLive = a.status === 'live';
          const bLive = b.status === 'live';
          if (aLive !== bLive) return aLive ? -1 : 1;
          return compareHomeClassSchedule(a, b);
        }),
    [liveSessions]
  );
  // Prefer a class that has not ended yet; only keep an ended class if it was scheduled today.
  const nextLiveClass = useMemo(() => {
    const notEnded = activeLiveSessions.filter(
      (s) =>
        computeHomeLiveCountdown({
          now,
          nextLiveClass: {
            scheduledDate: s.scheduledDate,
            startTime: s.startTime,
            checkInClosesAt: s.joinUntil,
            endsAt: s.endsAt,
            status: s.status as 'scheduled' | 'live' | 'completed' | 'cancelled',
          },
        }).phase !== 'ended'
    );
    if (notEnded.length > 0) return notEnded[0];
    const endedToday = activeLiveSessions.filter((s) => s.scheduledDate === realTodayIso);
    return endedToday[endedToday.length - 1];
  }, [activeLiveSessions, now, realTodayIso]);
  const primaryCourse = courses[0];
  /** Opens a tab of the first course, or the course list when there is no course yet. */
  const openPrimaryCourse = (
    target: Pick<Extract<ActiveRoute, { view: 'course' }>, 'tab' | 'rosterSubTab'>
  ) =>
    navigate(
      primaryCourse ? { view: 'course', courseId: primaryCourse.id, ...target } : { view: 'kelas' }
    );
  const pendingDrafts = useMemo(
    () => recommendations.filter((r) => r.status === 'pending'),
    [recommendations]
  );

  const gradingQueue = getNeedsGradingQueue();
  const toGradeCount = useMemo(
    () => gradingQueue.filter((s) => s.status === 'submitted').length,
    [gradingQueue]
  );
  const unsharedGradeCount = useMemo(
    () => gradingQueue.filter((s) => s.status === 'graded' && !s.released).length,
    [gradingQueue]
  );
  const liveGradingSummary = useMemo(
    () => (role === 'dosen' ? summarizeLecturerLiveSessions(liveSessions) : null),
    [role, liveSessions]
  );

  const upcomingAssignments = useMemo(
    () =>
      assignments
        .filter((asg) => role !== 'mahasiswa' || asg.published)
        .map((asg) => {
          const sub = getStudentSubmission(asg.id);
          const hasRevision = Boolean(sub && getOpenRevisionRequest(sub));
          return { asg, sub, hasRevision };
        })
        .filter(
          ({ sub, hasRevision }) =>
            hasRevision || !sub || sub.status === 'not_started' || sub.status === 'missing'
        )
        .sort((a, b) => {
          if (a.hasRevision !== b.hasRevision) return a.hasRevision ? -1 : 1;
          return a.asg.dueDate.localeCompare(b.asg.dueDate);
        }),
    [assignments, getStudentSubmission, role]
  );

  const urgentAssignmentItem = upcomingAssignments[0];
  const urgentAssignment = urgentAssignmentItem?.asg;

  // Build unified My Tasks list:
  // - Students see real open/late/revision assignments first, plus personal custom tasks.
  // - Lecturers keep lesson prep items plus personal custom tasks.
  const unifiedTasks = useMemo(() => {
    const primaryItems =
      role === 'mahasiswa'
        ? upcomingAssignments.slice(0, 6).map(({ asg, hasRevision }) => {
            const c = getCourseById(asg.courseId);
            const lateDays = diffDaysIso(asg.dueDate, realTodayIso);
            const stateText = hasRevision
              ? t('homeDash.hero.revisionDue')
              : lateDays > 0
              ? t('homeDash.hero.daysLate', { count: lateDays })
              : t('homeDash.dueAt', { time: asg.dueTime });
            return {
              id: asg.id,
              kind: 'assignment' as const,
              title: asg.title,
              subtitle: c ? `${c.code} · ${stateText}` : stateText,
              done: false,
              urgent: hasRevision || lateDays > 0,
              courseId: asg.courseId,
            };
          })
        : lessons.slice(0, 5).map((l) => {
            const c = getCourseById(l.courseId);
            return {
              id: l.id,
              kind: 'lesson' as const,
              title: l.title,
              subtitle: c
                ? `${c.code} · ${t('homeDash.weekLabel', { week: l.week })}`
                : t('homeDash.weekLabel', { week: l.week }),
              done: l.completed,
              urgent: false,
              courseId: l.courseId,
            };
          });
    const extras = customTasks.map((ct) => ({
      id: ct.id,
      kind: 'custom' as const,
      title: ct.title,
      subtitle: t('homeDash.personalTask'),
      done: ct.done,
      urgent: false,
      courseId: undefined,
    }));
    return [...primaryItems, ...extras];
  }, [role, upcomingAssignments, lessons, customTasks, getCourseById, t, realTodayIso]);

  const filteredTasks = useMemo(() => {
    if (taskFilter === 'pending') return unifiedTasks.filter((t) => !t.done);
    if (taskFilter === 'done') return unifiedTasks.filter((t) => t.done);
    return unifiedTasks;
  }, [unifiedTasks, taskFilter]);

  const handleToggleTask = (item: (typeof unifiedTasks)[number]) => {
    if (item.kind === 'assignment') {
      if (item.courseId) {
        navigate({ view: 'assignment', courseId: item.courseId, assignmentId: item.id });
      }
      return;
    }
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
          onClick: () => navigate({ view: 'course', courseId: ex.courseId, tab: 'materi' }),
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
    return monthEvents.filter((e) => e.dateIso >= realTodayIso).slice(0, 4);
  }, [monthEvents, selectedDay, realTodayIso]);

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
    // No records yet: show that, never a made-up number
    const pct = total === 0 ? null : Math.round((present / total) * 100);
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
    let late = 0;
    let upcoming = 0;
    for (const asg of assignments) {
      if (!asg.published) continue;
      const sub = getStudentSubmission(asg.id);
      const hasRevision = Boolean(sub && getOpenRevisionRequest(sub));
      if (hasRevision) {
        late += 1;
      } else if (sub?.status === 'graded') {
        graded += 1;
      } else if (sub?.status === 'submitted') {
        submitted += 1;
      } else if (sub?.status === 'missing' || asg.dueDate < realTodayIso) {
        late += 1;
      } else {
        upcoming += 1;
      }
    }
    const publishedTotal = graded + submitted + late + upcoming;
    const total = Math.max(1, publishedTotal);
    const done = graded + submitted;
    const segments = [
      { label: t('homeDash.seg.graded'), count: graded, color: 'var(--semantic-success)' },
      { label: t('homeDash.seg.submitted'), count: submitted, color: 'var(--semantic-accent)' },
      ...(late > 0
        ? [{ label: t('homeDash.seg.late'), count: late, color: 'var(--semantic-danger, var(--brand-action))' }]
        : []),
      ...(upcoming > 0 || late === 0
        ? [{ label: t('homeDash.seg.upcoming'), count: upcoming, color: 'var(--semantic-warning)' }]
        : []),
    ];
    return {
      primaryCount: done,
      total,
      centerLabel: `${done} of ${total}`,
      centerSub: t('homeDash.seg.centerDone'),
      segments,
    };
  }, [role, submissions, assignments, getStudentSubmission, t, realTodayIso]);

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
            onClick: () => navigate({ view: 'tugas', action: 'create' }),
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
            onClick: () => navigate({ view: 'asisten' }),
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
          files.some((f) => !f.trashed)
            ? {
                id: 'materials',
                label: t('homeDash.tile.files'),
                icon: FolderOpen,
                onClick: () => navigate({ view: 'berkas' }),
              }
            : {
                id: 'notifications',
                label: t('nav.item.notifications'),
                icon: Bell,
                onClick: () => navigate({ view: 'pemberitahuan' }),
              },
          {
            id: 'questions',
            label: t('homeDash.tile.qa'),
            icon: MessageCircle,
            onClick: () =>
              openPrimaryCourse({ tab: 'diskusi' }),
          },
        ];

  // Hero card display values
  const countdown = computeHomeLiveCountdown({
    now,
    nextLiveClass: nextLiveClass
      ? {
          scheduledDate: nextLiveClass.scheduledDate,
          startTime: nextLiveClass.startTime,
          checkInClosesAt: nextLiveClass.joinUntil,
          endsAt: nextLiveClass.endsAt,
          status: nextLiveClass.status as 'scheduled' | 'live' | 'completed' | 'cancelled',
        }
      : null,
    nextAssignment: urgentAssignment
      ? { dueDate: urgentAssignment.dueDate, dueTime: urgentAssignment.dueTime }
      : null,
  });
  const hasCountdown = 'targetMs' in countdown;
  const studentClassOpen =
    !!nextLiveClass && ['before_checkin', 'checkin_open', 'running'].includes(countdown.phase);
  const heroTime = hasCountdown
    ? formatHMS(Math.ceil(countdown.targetMs / 1000))
    : { hhmm: '--:--', ss: '--' };
  const heroTimeText = `${heroTime.hhmm}:${heroTime.ss}`;
  const heroCourse = nextLiveClass
    ? getCourseById(nextLiveClass.courseId)
    : urgentAssignment
    ? getCourseById(urgentAssignment.courseId)
    : primaryCourse;
  const urgentLateDays = urgentAssignment ? diffDaysIso(urgentAssignment.dueDate, realTodayIso) : 0;
  const urgentIsRevision = Boolean(urgentAssignmentItem?.hasRevision);
  const heroHeadline = (() => {
    if (role === 'dosen') {
      if (nextLiveClass && hasCountdown) return heroTimeText;
      if (gradingQueue.length > 0) return String(toGradeCount > 0 ? toGradeCount : gradingQueue.length);
      return t('homeDash.hero.noClassToday');
    }
    if (studentClassOpen && hasCountdown) return heroTimeText;
    if (urgentAssignment) {
      if (urgentIsRevision) return t('homeDash.hero.revisionDue');
      if (urgentLateDays > 0) return t('homeDash.hero.daysLate', { count: urgentLateDays });
      if (hasCountdown) return heroTimeText;
    }
    if (hasCountdown) return heroTimeText;
    return t('homeDash.allDone');
  })();
  const heroHeadlineIsClock =
    (role === 'dosen' && Boolean(nextLiveClass) && hasCountdown) ||
    (role === 'mahasiswa' && studentClassOpen && hasCountdown) ||
    (role === 'mahasiswa' && Boolean(urgentAssignment) && !urgentIsRevision && urgentLateDays <= 0 && hasCountdown);

  const heroSubtitle =
    role === 'dosen'
      ? nextLiveClass
        ? t('homeDash.nextClass', {
            title: nextLiveClass.title,
            present: Object.keys(nextLiveClass.attempts).length,
            total: students.length,
          })
        : gradingQueue.length > 0
        ? t('homeDash.needsGradingSplit', {
            toGrade: toGradeCount,
            unshared: unsharedGradeCount,
          })
        : t('homeDash.lecturerQueue', { grading: gradingQueue.length, drafts: pendingDrafts.length })
      : nextLiveClass && studentClassOpen
      ? t(HERO_PHASE_KEY[countdown.phase] ?? 'homeDash.classEnded', {
          time: heroTimeText,
          course: heroCourse?.title ?? t('homeDash.liveClassFallback'),
        })
      : urgentAssignment
      ? `${heroCourse?.code ? `${heroCourse.code} · ` : ''}${urgentAssignment.title}`
      : nextLiveClass
      ? t(HERO_PHASE_KEY[countdown.phase] ?? 'homeDash.classEnded', {
          time: heroTimeText,
          course: heroCourse?.title ?? t('homeDash.liveClassFallback'),
        })
      : t('homeDash.allDone');

  const heroCtaLabel =
    role === 'dosen'
      ? gradingQueue.length > 0
        ? t('homeDash.cta.grade', { count: toGradeCount > 0 ? toGradeCount : gradingQueue.length })
        : t('homeDash.cta.startClass')
      : studentClassOpen
      ? t('homeDash.cta.joinClass')
      : urgentAssignment
      ? urgentIsRevision
        ? t('homeDash.cta.revise')
        : t('homeDash.cta.hand')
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

    if (nextLiveClass && studentClassOpen) {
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

  const heroProgressPct = 'progressPct' in countdown ? countdown.progressPct : null;

  // Filtered courses for bottom strip & mobile cards
  const filteredCourses = useMemo(
    () =>
      courseFilterId === 'all'
        ? courses
        : courses.filter((c) => c.id === courseFilterId),
    [courses, courseFilterId]
  );

  // Course performance bars — always derived from real grades, never made-up numbers.
  const performanceRows = useMemo(
    () =>
      courses.map((c) => {
        const prog = getCourseProgress(c.id);
        let score: number | null = null;
        if (role === 'dosen') {
          const courseAsgMap = new Map(
            assignments.filter((a) => a.courseId === c.id && a.points > 0).map((a) => [a.id, a.points])
          );
          let earned = 0;
          let possible = 0;
          for (const sub of submissions) {
            if (sub.courseId !== c.id || sub.status !== 'graded') continue;
            const maxPts = courseAsgMap.get(sub.assignmentId);
            const val = sub.overrideScore ?? sub.score;
            if (maxPts && typeof val === 'number' && Number.isFinite(val)) {
              earned += val;
              possible += maxPts;
            }
          }
          score = possible > 0 ? Math.round((earned / possible) * 100) : null;
        } else {
          score = getCourseStudentAverage(c.id);
        }
        return {
          id: c.id,
          code: c.code,
          title: c.title,
          color: c.accentColor,
          score,
          progPct: prog.percent,
        };
      }),
    [courses, assignments, submissions, getCourseStudentAverage, getCourseProgress, role]
  );

  // SVG Donut Helpers
  const ringRadius = 54;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const attendanceDash = ((attendanceStats.pct ?? 0) / 100) * ringCircumference;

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

  // ---- Mobile Home (< lg) values. Desktop uses the hero values above unchanged. ----
  const mobileClassPhase: MobileHomeClassPhase = nextLiveClass
    ? toMobileClassPhase(countdown.phase)
    : 'none';
  const mobileNextLesson = courses[0]
    ? lessons.find((l) => l.courseId === courses[0].id && !l.completed)
    : undefined;
  const mobileStudentAction = pickStudentAction({
    classPhase: mobileClassPhase,
    hasDueAssignment: !!urgentAssignment,
    hasNextLesson: !!mobileNextLesson,
  }).kind;
  const mobileLecturerAction = pickLecturerAction({
    classPhase: mobileClassPhase,
    gradingCount: gradingQueue.length,
  }).kind;
  const heroMeetingRoom = (() => {
    if (!heroCourse) return '';
    if (role === 'mahasiswa') {
      const ownRoom = studentSectionsByCourse[heroCourse.id]?.[currentStudent.id]?.meeting?.room;
      if (typeof ownRoom === 'string' && ownRoom.trim()) return ownRoom.trim();
    } else if (nextLiveClass?.sectionId) {
      const secRoom = courseSectionsByCourse[heroCourse.id]?.find(
        (s) => s.id === nextLiveClass.sectionId
      )?.meeting?.room;
      if (typeof secRoom === 'string' && secRoom.trim()) return secRoom.trim();
    }
    return heroCourse.meeting?.room ?? '';
  })();
  const mobileClassCard = nextLiveClass
    ? {
        title: nextLiveClass.title,
        courseCode: heroCourse?.code ?? '',
        room: heroMeetingRoom,
        subtitle: t(HERO_PHASE_KEY[countdown.phase] ?? 'homeDash.classEnded', {
          time: heroTimeText,
          course: heroCourse?.title ?? t('homeDash.liveClassFallback'),
        }),
        timeText: heroTimeText,
        progressPct: heroProgressPct,
        checkedIn: {
          present: Object.keys(nextLiveClass.attempts).length,
          total: students.length,
        },
      }
    : null;
  const handInCountdown = urgentAssignment
    ? computeHomeLiveCountdown({
        now,
        nextLiveClass: null,
        nextAssignment: { dueDate: urgentAssignment.dueDate, dueTime: urgentAssignment.dueTime },
      })
    : null;
  const handInTargetMs =
    handInCountdown && 'targetMs' in handInCountdown ? handInCountdown.targetMs : null;
  // No countdown target while the due moment is still ahead means it has already passed.
  const handInOverdue = !!urgentAssignment && handInTargetMs === null;
  const mobileAssignment = urgentAssignment
    ? {
        title: urgentAssignment.title,
        overdue: handInOverdue,
        dueText: handInOverdue
          ? t('mobileHome.overdue', {
              date: formatDate(new Date(urgentAssignment.dueDate + 'T00:00:00'), {
                month: 'short',
                day: 'numeric',
              }),
            })
          : handInTargetMs === null
            ? null
            : t('mobileHome.dueIn', { time: formatCountdownText(handInTargetMs) }),
      }
    : null;
  const mobileLesson = mobileNextLesson
    ? {
        id: mobileNextLesson.id,
        title: mobileNextLesson.title,
        courseCode: getCourseById(mobileNextLesson.courseId)?.code ?? '',
        courseId: mobileNextLesson.courseId,
      }
    : null;
  const mobileDueSoon = unifiedTasks.filter((task) => !task.done).slice(0, 5);
  const mobileCourseCards = courses.map((course) => {
    const prog = getCourseProgress(course.id);
    const avg = role === 'mahasiswa' ? getCourseStudentAverage(course.id) : null;
    return {
      id: course.id,
      title: course.title,
      coverImage: course.coverImage,
      code: course.code,
      accentColor: course.accentColor,
      progressPct: prog.percent,
      scorePct: avg ?? prog.percent,
      healthText: t('homeDash.healthModules', {
        code: course.code,
        done: prog.completed,
        total: prog.total,
      }),
      toGradeCount: role === 'dosen' ? getNeedsGradingQueue(course.id).length : 0,
    };
  });
  // Today is the real Jakarta date from `now`, not the seed TODAY_ISO. Ended classes sort last.
  const mobileTodaysClasses = activeLiveSessions
    .filter((s) => s.scheduledDate === realTodayIso)
    .map((s) => ({
      session: s,
      ended:
        computeHomeLiveCountdown({
          now,
          nextLiveClass: {
            scheduledDate: s.scheduledDate,
            startTime: s.startTime,
            checkInClosesAt: s.joinUntil,
            endsAt: s.endsAt,
            status: s.status as 'scheduled' | 'live' | 'completed' | 'cancelled',
          },
        }).phase === 'ended',
    }))
    .sort((a, b) => Number(a.ended) - Number(b.ended) || compareHomeClassSchedule(a.session, b.session))
    .slice(0, 5)
    .map(({ session: s }) => ({
      id: s.id,
      title: s.title,
      courseCode: getCourseById(s.courseId)?.code ?? '',
      courseId: s.courseId,
      startTime: s.startTime,
    }));
  const oldestGrading = [...gradingQueue].sort((a, b) => {
    if (!a.submittedAt || !b.submittedAt) return a.submittedAt ? -1 : b.submittedAt ? 1 : 0;
    return a.submittedAt.localeCompare(b.submittedAt);
  })[0];
  const mobileGradingPreview = oldestGrading
    ? [
        students.find((s) => s.id === oldestGrading.studentId)?.name,
        assignments.find((a) => a.id === oldestGrading.assignmentId)?.title,
      ]
        .filter(Boolean)
        .join(' · ')
    : null;

  // Mobile CTA routing. Join class keeps the same check-in rule as the desktop hero.
  // Reminders have their own place on this page.
  const gradeNews = notifications.filter((n) => !n.unavailable && n.kind !== 'task_reminder');

  const handleMobileStudentAction = () => {
    switch (mobileStudentAction) {
      case 'join_class':
        if (nextLiveClass) {
          if (!nextLiveClass.attempts[currentStudent.id] && nextLiveClass.joinWindowOpen) {
            checkInLiveSession(nextLiveClass.id);
          }
          navigate({
            view: 'live_class',
            courseId: nextLiveClass.courseId,
            sessionId: nextLiveClass.id,
          });
        }
        return;
      case 'view_class':
        if (nextLiveClass) {
          navigate({
            view: 'live_class',
            courseId: nextLiveClass.courseId,
            sessionId: nextLiveClass.id,
          });
        }
        return;
      case 'hand_in':
        if (urgentAssignment) {
          navigate({
            view: 'assignment',
            courseId: urgentAssignment.courseId,
            assignmentId: urgentAssignment.id,
          });
        }
        return;
      case 'continue_lesson':
        if (mobileNextLesson) {
          navigate({
            view: 'lesson',
            courseId: mobileNextLesson.courseId,
            lessonId: mobileNextLesson.id,
          });
        }
        return;
      case 'all_done':
        navigate({ view: 'kelas' });
        return;
    }
  };

  const openLiveSessionById = (sessionId: string) => {
    const session = activeLiveSessions.find((s) => s.id === sessionId);
    if (session) {
      navigate({ view: 'live_class', courseId: session.courseId, sessionId: session.id });
    }
  };

  const handleOpenGradeSheet = () => {
    setGradeSheetOpen(true);
  };

  const handleMobileLecturerAction = () => {
    switch (mobileLecturerAction) {
      case 'open_class':
        if (nextLiveClass) {
          navigate({
            view: 'live_class',
            courseId: nextLiveClass.courseId,
            sessionId: nextLiveClass.id,
          });
        }
        return;
      case 'grade_next':
        handleOpenGradeSheet();
        return;
      case 'view_courses':
        navigate({ view: 'kelas' });
        return;
    }
  };

  if (role === 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }

  if (workspaceLoading && courses.length === 0) {
    return <LogoLoader skeleton="dashboard" label={t('homeDash.loading')} />;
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
          MOBILE NEXT-ACTION HOME (< lg): one primary button per role
      ================================================================ */}
      <div className="lg:hidden">
        {role === 'dosen' && gradeSheetOpen && (
          <MobileGradeSheet onClose={() => setGradeSheetOpen(false)} />
        )}
        {role === 'dosen' ? (
          <MobileHomeLecturer
            greeting={`${getGreeting(now)}, ${firstName}`}
            clockText={formatLiveClock(now)}
            dateText={formatFullDate(now)}
            nextAction={mobileLecturerAction}
            onNextAction={handleMobileLecturerAction}
            classCard={mobileClassCard}
            gradingCount={gradingQueue.length}
            gradingPreview={mobileGradingPreview}
            onOpenGradeSheet={handleOpenGradeSheet}
            onOpenFullGrader={() => navigate({ view: 'tugas', tab: 'perlu_dinilai' })}
            draftsCount={pendingDrafts.length}
            onOpenDrafts={() => navigate({ view: 'asisten' })}
            todaysClasses={mobileTodaysClasses}
            onOpenClass={openLiveSessionById}
            courses={mobileCourseCards}
            onOpenCourse={(courseId) => navigate({ view: 'course', courseId, tab: 'materi' })}
            onAllCourses={() => navigate({ view: 'kelas' })}
            selectedCourseId={courseFilterId}
            onSelectCourseId={setCourseFilterId}
          />
        ) : (
          <div className="space-y-4">
            <MobileHomeStudent
              greeting={`${getGreeting(now)}, ${firstName}`}
              clockText={formatLiveClock(now)}
              dateText={formatFullDate(now)}
              notice={<TaskReminderNotices className="px-4" />}
              nextAction={mobileStudentAction}
              onNextAction={handleMobileStudentAction}
              classCard={mobileClassCard}
              assignment={mobileAssignment}
              lesson={mobileLesson}
              dueSoon={mobileDueSoon}
              onToggleTask={(taskId) => {
                const item = unifiedTasks.find((task) => task.id === taskId);
                if (item) handleToggleTask(item);
              }}
              onAddTask={(title) => {
                setCustomTasks((prev) => [
                  { id: `ct-${Date.now()}`, title, done: false },
                  ...prev,
                ]);
                pushToast(t('homeDash.toastTaskAdded'), 'success');
              }}
              onOpenLesson={() => {
                if (mobileNextLesson) {
                  navigate({
                    view: 'lesson',
                    courseId: mobileNextLesson.courseId,
                    lessonId: mobileNextLesson.id,
                  });
                }
              }}
              courses={mobileCourseCards}
              onOpenCourse={(courseId) => navigate({ view: 'course', courseId, tab: 'materi' })}
              onAllCourses={() => navigate({ view: 'kelas' })}
              selectedCourseId={courseFilterId}
              onSelectCourseId={setCourseFilterId}
              quickActions={quickActionTiles.filter((tile) =>
                ['continue', 'grades', 'live', 'practice'].includes(tile.id)
              )}
              attendanceStats={attendanceStats}
              onOpenAttendance={() =>
                openPrimaryCourse({ tab: 'nilai' })
              }
              progressStats={progressRingStats}
              onOpenTasks={() => navigate({ view: 'tugas' })}
              upcomingEvents={visibleEvents.map((ev) => ({
                id: ev.id,
                title: ev.title,
                meta: ev.meta,
                badge: String(ev.day),
                onClick: ev.onClick,
              }))}
              recentAnnouncements={recentAnnouncements.map((ann) => ({
                id: ann.id,
                title: ann.title,
                meta: `${getCourseById(ann.courseId)?.code ?? ''} · ${ann.postedAt}`,
                onClick: () =>
                  navigate({ view: 'course', courseId: ann.courseId, tab: 'materi' }),
              }))}
              recentMaterials={recentFiles.map((f) => ({
                id: f.id,
                title: f.name,
                meta: `${getCourseById(f.courseId)?.code ?? ''} · ${f.size}`,
                onClick: () =>
                  navigate({ view: 'course', courseId: f.courseId, tab: 'berkas' }),
              }))}
              onOpenCalendar={() => navigate({ view: 'jadwal' })}
            />

            {/* Student Recently Graded feed (mobile, Threads-style edge-to-edge) */}
            {(() => {
              const selectedCourseCode =
                courseFilterId === 'all' ? null : getCourseById(courseFilterId)?.code ?? null;
              const mobileRecent = gradeNews
                .filter((n) => !selectedCourseCode || n.courseCode === selectedCourseCode)
                .slice(0, 3);
              return (
                <section aria-label={t('homeDash.recentGrades.title')} className="pb-2">
                  <div className="px-4 pb-2 flex items-center justify-between gap-2">
                    <h2 className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-ink-3)]">
                      {t('homeDash.recentGrades.title')}
                    </h2>
                    <button
                      type="button"
                      onClick={() => navigate({ view: 'pemberitahuan' })}
                      className="inline-flex items-center gap-1 min-h-[32px] text-xs font-semibold text-[var(--brand-text)] whitespace-nowrap"
                    >
                      <span>{t('notifications.viewAll')}</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  {mobileRecent.length === 0 ? (
                    <div className="bg-[var(--bg-surface)] border-y border-[var(--border-subtle)] px-4 py-4">
                      <p className="text-xs text-[var(--text-ink-3)]">
                        {t('homeDash.recentGrades.empty')}
                      </p>
                    </div>
                  ) : (
                    <div className="bg-[var(--bg-surface)] border-y border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                      {mobileRecent.map((item) => {
                        const unseen = !item.seenAt;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              if (unseen) void markNotificationsSeen([item.id]);
                              navigate(item.route);
                            }}
                            className="w-full min-h-[54px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[var(--bg-surface-2)] transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-[13.5px] font-semibold text-[var(--text-ink)] truncate">
                                {item.title}
                              </p>
                              <p className="text-xs text-[var(--text-ink-3)] mt-0.5">
                                {item.courseCode}
                              </p>
                            </div>
                            {unseen && (
                              <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] shrink-0">
                                {t('notifications.badge.new')}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })()}
          </div>
        )}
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
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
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
                    {unsharedGradeCount > 0
                      ? t('homeDash.needsGradingSplit', {
                          toGrade: toGradeCount,
                          unshared: unsharedGradeCount,
                        })
                      : t('homeDash.answersWaiting', { count: toGradeCount })}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-mono-tabular font-bold bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)] shrink-0">
                  {toGradeCount}
                </span>
              </button>
            </StaggerItem>

            <StaggerItem index={2}>
              <button
                type="button"
                onClick={() => {
                  const target = liveGradingSummary?.newestAttentionSession;
                  if (target) {
                    navigate(
                      liveGradingRoute(target.courseId, target.id, { returnTo: '/beranda' })
                    );
                  } else {
                    navigate({ view: 'tugas', tab: 'live_class' });
                  }
                }}
                className="w-full bento-card px-4 py-3 flex items-center justify-between gap-3 text-left hover:border-[var(--brand-action)]/40 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-ink-3)]">
                    {t('homeDash.liveClassCardTitle')}
                  </p>
                  <p className="text-sm font-bold text-[var(--text-ink)] truncate mt-0.5">
                    {t('homeDash.liveClassSummary', {
                      waitingRelease: liveGradingSummary?.awaitingReleaseTotal ?? 0,
                      needsReview: liveGradingSummary?.needsReviewTotal ?? 0,
                    })}
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[11px] font-mono-tabular font-bold shrink-0 ${
                    (liveGradingSummary?.needsReviewTotal ?? 0) > 0
                      ? 'bg-[var(--semantic-warning-tint)] text-[var(--semantic-warning)]'
                      : (liveGradingSummary?.awaitingReleaseTotal ?? 0) > 0
                      ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                      : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)]'
                  }`}
                >
                  {(liveGradingSummary?.awaitingReleaseTotal ?? 0) +
                    (liveGradingSummary?.needsReviewTotal ?? 0)}
                </span>
              </button>
            </StaggerItem>

            <StaggerItem index={3}>
              <button
                type="button"
                onClick={() => navigate({ view: 'asisten' })}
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

        {role === 'mahasiswa' && <TaskReminderNotices />}
        {role === 'mahasiswa' && (
          <section
            aria-label={t('homeDash.recentGrades.title')}
            className="bento-card px-5 py-3.5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-sm font-bold text-[var(--text-ink)] tracking-tight">
                  {t('homeDash.recentGrades.title')}
                </h2>
                {gradeNews.length === 0 && (
                  <span className="text-xs text-[var(--text-ink-3)] truncate">
                    {t('homeDash.recentGrades.empty')}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => navigate({ view: 'pemberitahuan' })}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline whitespace-nowrap shrink-0"
              >
                <span>{t('notifications.viewAll')}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {gradeNews.length > 0 && (
              <div className="mt-3 grid grid-cols-3 gap-3">
                {gradeNews
                  .slice(0, 3)
                  .map((item) => {
                    const unseen = !item.seenAt;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (unseen) void markNotificationsSeen([item.id]);
                          navigate(item.route);
                        }}
                        className={`rounded-xl px-3.5 py-2.5 border text-left transition-colors flex items-center justify-between gap-2.5 min-w-0 ${
                          unseen
                            ? 'bg-[var(--brand-tint-soft)]/70 border-[var(--brand-action)]/25 hover:border-[var(--brand-action)]/50'
                            : 'bg-[var(--bg-canvas)] border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <p
                            title={item.title}
                            className="text-xs font-bold text-[var(--text-ink)] truncate"
                          >
                            {item.title}
                          </p>
                          <p className="text-[11px] font-medium text-[var(--text-ink-3)] mt-0.5 truncate">
                            {item.courseCode}
                          </p>
                        </div>
                        {unseen && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--brand-tint)] text-[var(--brand-text)] shrink-0">
                            {t('notifications.badge.new')}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            )}
          </section>
        )}

        <div className="grid grid-cols-12 gap-5 items-stretch">
          {/* ==================== COLUMN 1: HERO + 2x4 TILES + TASKS ==================== */}
          <div className="col-span-12 lg:col-span-4 flex flex-col gap-5 lg:h-[748px]">
            {/* 1. Brand Live Hero Card (static height: 184px) */}
            <section className="relative h-[184px] shrink-0 overflow-hidden rounded-[24px] bg-gradient-to-br from-[var(--brand-900)] via-[var(--brand-700)] to-[var(--brand-action)] text-white p-5 shadow-[0_16px_38px_rgba(127,29,22,0.28)] flex flex-col justify-between">
              {/* Hero Rute route art covers the whole card; soft left scrim keeps longer headlines crisp. */}
              <img
                src={heroRouteSrc}
                alt=""
                aria-hidden="true"
                draggable={false}
                className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-right opacity-85"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[var(--brand-900)]/80 via-[var(--brand-900)]/35 to-transparent"
              />

              <div className="relative z-10 flex flex-col justify-between h-full">
                <div>
                  <div
                    className={`${
                      heroHeadlineIsClock ? 'font-mono-tabular text-[32px]' : 'text-[26px]'
                    } font-bold tracking-tight leading-none`}
                  >
                    {heroHeadlineIsClock ? (
                      <>
                        <span>{heroTime.hhmm}</span>
                        <span className="text-white/55">:{heroTime.ss}</span>
                      </>
                    ) : (
                      <span>{heroHeadline}</span>
                    )}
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
                    percent={heroProgressPct ?? 0}
                    glow
                    className={`h-2 rounded-full bg-black/25 overflow-hidden ${heroProgressPct === null ? 'opacity-0' : ''}`}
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
                            task.kind === 'assignment'
                              ? task.urgent
                                ? 'bg-[var(--brand-tint)] text-[var(--brand-text)]'
                                : 'bg-[var(--bg-surface-2)] text-[var(--text-ink-3)]'
                              : task.done
                              ? 'bg-[var(--semantic-success-solid)] text-[var(--on-success-solid)]'
                              : 'border-[1.5px] border-[var(--border-strong)] group-hover:border-[var(--brand-action)] bg-[var(--bg-surface)]'
                          }`}
                        >
                          {task.kind === 'assignment' ? (
                            <FileText className="w-2.5 h-2.5" />
                          ) : (
                            task.done && <Check className="w-3 h-3 stroke-[3]" />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block text-[13px] truncate ${
                              task.done
                                ? 'line-through text-[var(--text-ink-3)]'
                                : 'text-[var(--text-ink-2)] font-medium'
                            }`}
                          >
                            {task.title}
                          </span>
                          {task.kind === 'assignment' && (
                            <span
                              className={`block text-[11px] truncate ${
                                task.urgent ? 'text-[var(--brand-text)] font-medium' : 'text-[var(--text-ink-3)]'
                              }`}
                            >
                              {task.subtitle}
                            </span>
                          )}
                        </span>
                      </button>
                      {task.courseId && (
                        <button
                          type="button"
                          onClick={() =>
                            task.kind === 'assignment'
                              ? navigate({
                                  view: 'assignment',
                                  courseId: task.courseId!,
                                  assignmentId: task.id,
                                })
                              : navigate({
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
                ).filter((card) => card.id !== 'materials' || role === 'dosen' || recentFiles.length > 0).map((card, cardIdx, cards) => {
                  const isOpen = activeFolderTab === card.id;
                  const isLast = cardIdx === cards.length - 1;

                  return (
                    <div
                      key={card.id}
                      className={`relative flex flex-col overflow-hidden ${card.zCls} bg-[var(--bg-surface)] border-t ${
                        card.borderCls
                      } rounded-t-[20px] transition-shadow duration-300 ${
                        isOpen ? 'lg:flex-1 lg:min-h-0' : 'shrink-0'
                      } ${
                        cardIdx > 0
                          ? '-mt-3 shadow-[0_-6px_18px_rgba(15,23,42,0.06)] dark:shadow-[0_-8px_20px_rgba(0,0,0,0.42)]'
                          : ''
                      }`}
                    >
                      <div className={`flex flex-col flex-1 min-h-0 ${card.cardBg}`}>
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
                                    {selectedDay === null
                                      ? t('homeDash.noUpcomingEvents')
                                      : t('homeDash.noItemsDay')}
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
                                        tab: 'materi',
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
                                        tab: 'diskusi',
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
                    openPrimaryCourse(
                      role === 'dosen'
                        ? { tab: 'mahasiswa', rosterSubTab: 'attendance' }
                        : { tab: 'nilai' }
                    )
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
                      strokeLinecap={attendanceDash > 0 ? 'round' : 'butt'}
                      strokeDasharray={`${attendanceDash} ${ringCircumference}`}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-mono-tabular text-2xl font-bold text-[var(--text-ink)]">
                      {attendanceStats.pct === null ? '–' : `${attendanceStats.pct}%`}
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
                  const rawVal = perfPeriod === 'term' ? row.score : row.progPct;
                  const barVal = rawVal ?? 0;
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
                          {rawVal === null ? '–' : `${rawVal}%`}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--bg-surface-3)] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${barVal}%`,
                            backgroundColor:
                              rawVal === null
                                ? 'var(--border-strong)'
                                : rawVal >= 85
                                ? 'var(--semantic-success)'
                                : rawVal >= 70
                                ? 'var(--brand-action)'
                                : 'var(--semantic-warning)',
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
                    navigate({ view: 'course', courseId: course.id, tab: 'materi' })
                  }
                  className="group bg-[var(--bg-surface)] rounded-[24px] p-3.5 h-[244px] shadow-[0_12px_32px_rgba(15,23,42,0.06)] hover:shadow-[0_16px_38px_rgba(15,23,42,0.1)] hover:-translate-y-0.5 transition-all text-left flex flex-col justify-between"
                >
                  <DotMatrixCourseTile
                    code={course.code}
                    className="h-40 w-full rounded-[18px]"
                  />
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
