import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  ActiveRoute,
  ActivityElement,
  AgentTask,
  AIDraftEvaluation,
  AIRecommendation,
  Announcement,
  Assignment,
  AssignmentCategory,
  AttendanceSession,
  AttendanceStatus,
  AuthUser,
  Course,
  CourseExam,
  CourseFile,
  CourseSection,
  GradeReleaseRecord,
  LanguageCode,
  Lesson,
  LessonType,
  LiveClassSession,
  QAPost,
  RubricCriterion,
  StudentAILimits,
  StudentProfile,
  Submission,
  TextAnnotation,
  ToastMessage,
  UserRole,
} from '../types/lms';
import {
  CURRENT_STUDENT_ID,
  INITIAL_AGENT_TASKS,
  INITIAL_ANNOUNCEMENTS,
  INITIAL_ASSIGNMENTS,
  INITIAL_ATTENDANCE,
  INITIAL_COURSES,
  INITIAL_EXAMS,
  INITIAL_FILES,
  INITIAL_LESSONS,
  INITIAL_LIVE_SESSIONS,
  INITIAL_QA_POSTS,
  INITIAL_RECOMMENDATIONS,
  INITIAL_RELEASE_HISTORY,
  INITIAL_SUBMISSIONS,
  STUDENTS,
} from '../data/seedData';
import {
  apiRequest,
  broadcastAuthChange,
  setMemoryToken,
  subscribeAuthSync,
} from '../utils/apiClient';
import { getEffectiveScore } from '../utils/formatters';

interface NewLessonInput {
  title: string;
  topic: string;
  week: number;
  type: LessonType;
  duration: string;
  summary: string;
  content: string;
  attachmentName?: string;
}

interface NewAssignmentInput {
  title: string;
  category: AssignmentCategory;
  dueDate: string;
  dueTime: string;
  points: number;
  allowedAttempts?: number;
  brief: string;
  instructions: string[];
  criteria: { title: string; maxPoints: number; exemplary?: string; proficient?: string; developing?: string }[];
}

interface NewCourseInput {
  code: string;
  title: string;
  semester: string;
  scheduleLabel: string;
  room: string;
  accentColor: string;
  coverImage?: string;
}

interface LMSContextValue {
  // Auth & Session
  authUser: AuthUser | null;
  authLoading: boolean;
  workspaceClaimed: boolean;
  sessionExpiresAt: string | null;
  role: UserRole;
  login: (identifier: string, password: string) => Promise<void>;
  bootstrapWorkspace: (password: string, initialRole: UserRole) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  updateUserSettings: (patch: {
    name?: string;
    language?: LanguageCode;
    recoveryEmail?: string;
    recoveryPromptDismissed?: boolean;
    welcomeTourSeen?: boolean;
    verifyEmail?: boolean;
  }) => Promise<void>;
  refreshSession: () => Promise<void>;

  // Navigation & Search
  route: ActiveRoute;
  navigate: (route: ActiveRoute) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  tourOpen: boolean;
  setTourOpen: (open: boolean) => void;

  // Domain State
  courses: Course[];
  lessons: Lesson[];
  assignments: Assignment[];
  submissions: Submission[];
  releaseHistory: GradeReleaseRecord[];
  liveSessions: LiveClassSession[];
  attendance: AttendanceSession[];
  files: CourseFile[];
  recommendations: AIRecommendation[];
  agentTasks: AgentTask[];
  announcements: Announcement[];
  qaPosts: QAPost[];
  exams: CourseExam[];
  students: StudentProfile[];
  currentStudent: StudentProfile;
  remindedKeys: Record<string, boolean>;
  supportUnreadCount: number;
  refreshSupportUnread: () => Promise<void>;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  pushToast: (message: string, tone?: 'success' | 'info' | 'error') => void;

  // Derived helpers
  getCourseById: (courseId: string) => Course | undefined;
  getStudentById: (studentId: string) => StudentProfile | undefined;
  getStudentSubmission: (assignmentId: string, studentId?: string) => Submission | undefined;
  getCourseProgress: (courseId: string) => { completed: number; total: number; percent: number };
  getCourseStudentAverage: (courseId: string, studentId?: string, includeUnreleased?: boolean) => number | null;
  getUnreadCountForCourse: (courseId: string) => number;
  getNeedsGradingQueue: (courseId?: string, assignmentId?: string) => Submission[];
  getCourseAIContext: (courseId: string) => string;

  // Course, RPS, Roster, Attendance actions
  createCourse: (input: NewCourseInput) => Course;
  updateCourseRPS: (courseId: string, sections: CourseSection[]) => void;
  updateCourseAILimits: (courseId: string, limits: StudentAILimits) => void;
  incrementStudentAIUsage: (courseId: string) => void;
  syncStudentsFromRoster: (newStudents: Partial<StudentProfile>[]) => void;
  updateStudentLanguageLocal: (studentId: string, lang: LanguageCode) => void;
  updateAttendanceStatus: (sessionId: string, studentId: string, status: AttendanceStatus) => void;
  createAttendanceSession: (courseId: string, title: string, date: string) => void;

  // Live Class & Activity Builder actions
  createLiveSession: (courseId: string, title: string, scheduledDate: string, startTime: string) => LiveClassSession;
  updateLiveSessionElements: (sessionId: string, elements: ActivityElement[], saveVersionLabel?: string) => void;
  restoreLiveSessionVersion: (sessionId: string, versionId: string) => void;
  publishLiveSession: (sessionId: string, status: LiveClassSession['status']) => void;
  checkInLiveSession: (sessionId: string) => void;
  saveLiveAnswer: (sessionId: string, elementId: string, value: unknown) => void;
  submitLiveSession: (sessionId: string) => void;
  gradeLiveAttempt: (sessionId: string, studentId: string, score: number, feedback: string) => void;

  // Lessons, Assignments, Grading & Release actions
  toggleLessonComplete: (lessonId: string) => void;
  addLesson: (courseId: string, input: NewLessonInput) => void;
  addAssignment: (courseId: string, input: NewAssignmentInput) => Assignment;
  submitAssignment: (
    assignmentId: string,
    payload: {
      mode: 'typed' | 'file' | 'audio' | 'paper_scan';
      textResponse?: string;
      attachmentName?: string;
      audioDurationSec?: number;
      onBehalfOfStudentId?: string;
    }
  ) => void;
  gradeSubmission: (
    submissionId: string,
    score: number,
    rubricScores: Record<string, number>,
    feedback: string,
    releaseNow: boolean
  ) => void;
  releaseSubmission: (submissionId: string) => void;
  releaseBatchForCourseOrAssignment: (courseId?: string, assignmentId?: string) => number;
  overrideSubmissionGrade: (submissionId: string, overrideScore: number, reason: string) => void;
  addSubmissionAnnotation: (submissionId: string, quote: string, comment: string) => void;
  setSubmissionAIDraft: (submissionId: string, draft: AIDraftEvaluation) => void;
  flagAIMissedError: (submissionId: string, errorNote: string) => void;
  markFeedbackRead: (submissionId: string, actedOn?: boolean) => void;

  // Files (Berkas)
  uploadCourseFile: (courseId: string, name: string, kind: 'pdf' | 'doc' | 'slides', size: string, extractedText: string) => void;
  snapshotFileVersion: (fileId: string, label: string, newText?: string) => void;
  restoreFileVersion: (fileId: string, versionId: string) => void;
  toggleFileAIContext: (fileId: string) => void;
  setFileAISuggestions: (fileId: string, suggestions: string) => void;

  // AI Recommendations & Agent Tasks
  updateRecommendationStatus: (recId: string, status: AIRecommendation['status']) => void;
  launchAgentTask: (courseId: string, title: string, summary: string) => void;
  updateAgentTaskStatus: (taskId: string, status: AgentTask['status']) => void;

  // Announcements, Q&A, Reminders
  postAnnouncement: (courseId: string, title: string, body: string) => void;
  markCourseAnnouncementsRead: (courseId: string) => void;
  addQuestion: (courseId: string, title: string, body: string, lessonId?: string) => void;
  addReply: (questionId: string, body: string) => void;
  toggleVerifyReply: (questionId: string, replyId: string) => void;
  sendReminder: (assignmentId: string, studentId: string) => void;
  logServerAudit: (category: 'auth' | 'roster' | 'grades' | 'ai' | 'support', action: string, target: string, details: string) => void;
}

const LMSContext = createContext<LMSContextValue | null>(null);

export const LMSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Auth state
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [workspaceClaimed, setWorkspaceClaimed] = useState(false);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);

  const [route, setRoute] = useState<ActiveRoute>({ view: 'landing' });
  const [searchOpen, setSearchOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [supportUnreadCount, setSupportUnreadCount] = useState(2);

  // Domain state
  const [courses, setCourses] = useState<Course[]>(INITIAL_COURSES);
  const [lessons, setLessons] = useState<Lesson[]>(INITIAL_LESSONS);
  const [assignments, setAssignments] = useState<Assignment[]>(INITIAL_ASSIGNMENTS);
  const [submissions, setSubmissions] = useState<Submission[]>(INITIAL_SUBMISSIONS);
  const [releaseHistory, setReleaseHistory] = useState<GradeReleaseRecord[]>(INITIAL_RELEASE_HISTORY);
  const [liveSessions, setLiveSessions] = useState<LiveClassSession[]>(INITIAL_LIVE_SESSIONS);
  const [attendance, setAttendance] = useState<AttendanceSession[]>(INITIAL_ATTENDANCE);
  const [files, setFiles] = useState<CourseFile[]>(INITIAL_FILES);
  const [recommendations, setRecommendations] = useState<AIRecommendation[]>(INITIAL_RECOMMENDATIONS);
  const [agentTasks, setAgentTasks] = useState<AgentTask[]>(INITIAL_AGENT_TASKS);
  const [announcements, setAnnouncements] = useState<Announcement[]>(INITIAL_ANNOUNCEMENTS);
  const [qaPosts, setQaPosts] = useState<QAPost[]>(INITIAL_QA_POSTS);
  const [exams] = useState<CourseExam[]>(INITIAL_EXAMS);
  const [students, setStudents] = useState<StudentProfile[]>(STUDENTS);
  const [remindedKeys, setRemindedKeys] = useState<Record<string, boolean>>({});
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const role: UserRole = authUser?.role ?? 'mahasiswa';

  const currentStudent = useMemo(() => {
    if (authUser?.role === 'mahasiswa') {
      const match = students.find((s) => s.id === authUser.id || (authUser.nim && s.nim === authUser.nim));
      if (match) return match;
    }
    return students.find((s) => s.id === CURRENT_STUDENT_ID) ?? students[0];
  }, [authUser, students]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((message: string, tone: 'success' | 'info' | 'error' = 'success') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const logServerAudit = useCallback(
    (category: 'auth' | 'roster' | 'grades' | 'ai' | 'support', action: string, target: string, details: string) => {
      apiRequest('/api/audit', {
        method: 'POST',
        body: { category, action, target, details },
      }).catch(() => {});
    },
    []
  );

  const refreshSupportUnread = useCallback(async () => {
    try {
      const data = await apiRequest<{ conversations: { unreadByLecturer: number; status: string }[] }>('/api/support/inbox');
      const total = data.conversations
        .filter((c) => c.status !== 'resolved')
        .reduce((acc, c) => acc + c.unreadByLecturer, 0);
      setSupportUnreadCount(total);
    } catch {
      // ignore if not lecturer
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const data = await apiRequest<{
        authenticated: boolean;
        workspaceClaimed: boolean;
        token?: string;
        sessionExpiresAt?: string;
        user: AuthUser | null;
      }>('/api/auth/session');

      setWorkspaceClaimed(Boolean(data.workspaceClaimed));
      if (data.authenticated && data.user) {
        if (data.token) setMemoryToken(data.token);
        setAuthUser(data.user);
        setSessionExpiresAt(data.sessionExpiresAt ?? null);
        if (!data.user.welcomeTourSeen) {
          setTourOpen(true);
        }
        setRoute((prev) => (prev.view === 'landing' || prev.view === 'login' ? { view: 'home' } : prev));
      } else {
        setAuthUser(null);
        setSessionExpiresAt(null);
        setMemoryToken(null);
      }
    } catch {
      setAuthUser(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  // Initial session load + URL token handling (?tugas=<token>, ?reset=<token>, ?view=login)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const resetTok = params.get('reset');
    const tugasTok = params.get('tugas');
    const viewParam = params.get('view');

    refreshSession().then(() => {
      if (resetTok) {
        setRoute({ view: 'login', resetToken: resetTok });
      } else if (tugasTok) {
        const match = INITIAL_ASSIGNMENTS.find((a) => a.publicToken === tugasTok);
        if (match) {
          setRoute({ view: 'assignment', courseId: match.courseId, assignmentId: match.id, viaToken: true });
        }
      } else if (viewParam === 'login') {
        setRoute({ view: 'login' });
      }
    });

    const unsub = subscribeAuthSync((ev) => {
      if (ev === 'logout') {
        setAuthUser(null);
        setMemoryToken(null);
        setRoute({ view: 'login' });
      } else {
        refreshSession();
      }
    });
    return unsub;
  }, [refreshSession]);

  useEffect(() => {
    if (authUser?.role === 'dosen') {
      refreshSupportUnread();
    }
  }, [authUser, refreshSupportUnread]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const data = await apiRequest<{
        token: string;
        sessionExpiresAt: string;
        user: AuthUser;
      }>('/api/auth/login', {
        method: 'POST',
        body: { identifier, password },
      });
      setMemoryToken(data.token);
      setAuthUser(data.user);
      setSessionExpiresAt(data.sessionExpiresAt);
      setWorkspaceClaimed(true);
      broadcastAuthChange('login');
      if (!data.user.welcomeTourSeen) setTourOpen(true);
      setRoute({ view: 'home' });
      pushToast(`Welcome back, ${data.user.name}`, 'success');
    },
    [pushToast]
  );

  const bootstrapWorkspace = useCallback(
    async (password: string, initialRole: UserRole) => {
      const data = await apiRequest<{
        token: string;
        sessionExpiresAt: string;
        user: AuthUser;
      }>('/api/auth/bootstrap', {
        method: 'POST',
        body: { password, role: initialRole },
      });
      setMemoryToken(data.token);
      setAuthUser(data.user);
      setSessionExpiresAt(data.sessionExpiresAt);
      setWorkspaceClaimed(true);
      broadcastAuthChange('login');
      if (!data.user.welcomeTourSeen) setTourOpen(true);
      setRoute({ view: 'home' });
      pushToast(`Workspace initialized · Signed in as ${data.user.name}`, 'success');
    },
    [pushToast]
  );

  const logout = useCallback(async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setMemoryToken(null);
    setAuthUser(null);
    setSessionExpiresAt(null);
    setTourOpen(false);
    broadcastAuthChange('logout');
    setRoute({ view: 'login' });
    pushToast('Signed out', 'info');
  }, [pushToast]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const data = await apiRequest<{ user: AuthUser }>('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setAuthUser(data.user);
      pushToast('Password updated', 'success');
    },
    [pushToast]
  );

  const updateUserSettings = useCallback(
    async (patch: {
      name?: string;
      language?: LanguageCode;
      recoveryEmail?: string;
      recoveryPromptDismissed?: boolean;
      welcomeTourSeen?: boolean;
      verifyEmail?: boolean;
    }) => {
      const data = await apiRequest<{ user: AuthUser }>('/api/auth/settings', {
        method: 'PATCH',
        body: patch,
      });
      setAuthUser(data.user);
      if (patch.language && data.user.role === 'mahasiswa') {
        setStudents((prev) =>
          prev.map((s) => (s.id === data.user.id ? { ...s, language: patch.language! } : s))
        );
      }
      if (patch.verifyEmail) pushToast('Email verified', 'success');
      else if (patch.recoveryEmail) pushToast('Recovery email saved', 'success');
      else if (!patch.welcomeTourSeen && !patch.recoveryPromptDismissed) pushToast('Settings saved', 'success');
    },
    [pushToast]
  );

  const markCourseAnnouncementsRead = useCallback((courseId: string) => {
    setAnnouncements((prev) =>
      prev.map((a) => (a.courseId === courseId && a.unread ? { ...a, unread: false } : a))
    );
  }, []);

  const navigate = useCallback(
    (next: ActiveRoute) => {
      setRoute(next);
      if (next.view === 'course' && role === 'mahasiswa') {
        markCourseAnnouncementsRead(next.courseId);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [role, markCourseAnnouncementsRead]
  );

  const getCourseById = useCallback((courseId: string) => courses.find((c) => c.id === courseId), [courses]);
  const getStudentById = useCallback((studentId: string) => students.find((s) => s.id === studentId), [students]);

  const getStudentSubmission = useCallback(
    (assignmentId: string, studentId: string = currentStudent.id) =>
      submissions.find((s) => s.assignmentId === assignmentId && s.studentId === studentId),
    [submissions, currentStudent.id]
  );

  const getCourseProgress = useCallback(
    (courseId: string) => {
      const courseLessons = lessons.filter((l) => l.courseId === courseId);
      const courseAsgs = assignments.filter((a) => a.courseId === courseId);
      const doneLessons = courseLessons.filter((l) => l.completed).length;
      const doneAsgs = courseAsgs.filter((a) => {
        const sub = submissions.find((s) => s.assignmentId === a.id && s.studentId === currentStudent.id);
        return sub?.status === 'submitted' || sub?.status === 'graded';
      }).length;
      const total = courseLessons.length + courseAsgs.length;
      const completed = doneLessons + doneAsgs;
      const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
      return { completed, total, percent };
    },
    [lessons, assignments, submissions, currentStudent.id]
  );

  const getCourseStudentAverage = useCallback(
    (courseId: string, studentId: string = currentStudent.id, includeUnreleased = false): number | null => {
      const courseAsgs = assignments.filter((a) => a.courseId === courseId);
      let earned = 0;
      let possible = 0;
      for (const asg of courseAsgs) {
        const sub = submissions.find((s) => s.assignmentId === asg.id && s.studentId === studentId);
        const eff = getEffectiveScore(sub);
        if (sub?.status === 'graded' && eff !== undefined && (includeUnreleased || sub.released)) {
          earned += eff;
          possible += asg.points;
        }
      }
      if (possible === 0) return null;
      return Math.round((earned / possible) * 100);
    },
    [assignments, submissions, currentStudent.id]
  );

  const getUnreadCountForCourse = useCallback(
    (courseId: string) => announcements.filter((a) => a.courseId === courseId && a.unread).length,
    [announcements]
  );

  const getNeedsGradingQueue = useCallback(
    (courseId?: string, assignmentId?: string) =>
      submissions.filter((s) => {
        if (s.status !== 'submitted' && !(s.status === 'graded' && !s.released)) return false;
        if (courseId && s.courseId !== courseId) return false;
        if (assignmentId && s.assignmentId !== assignmentId) return false;
        return true;
      }),
    [submissions]
  );

  const getCourseAIContext = useCallback(
    (courseId: string) => {
      const c = courses.find((cr) => cr.id === courseId);
      const attachedFiles = files.filter((f) => f.courseId === courseId && f.attachedToAI);
      const courseLessons = lessons.filter((l) => l.courseId === courseId);
      const parts = [
        c ? `Course: ${c.code} - ${c.title} (${c.semester})` : '',
        c ? `CPL: ${c.cplOutcomes.map((o) => `${o.code}: ${o.description}`).join('; ')}` : '',
        c ? `CPMK: ${c.cpmkOutcomes.map((o) => `${o.code}: ${o.description}`).join('; ')}` : '',
        `Lessons: ${courseLessons.map((l) => `W${l.week} ${l.title}: ${l.summary}`).join(' | ')}`,
        attachedFiles.length > 0
          ? `Attached Course Files:\n${attachedFiles.map((f) => `[${f.name}]: ${f.extractedText}`).join('\n')}`
          : '',
      ];
      return parts.filter(Boolean).join('\n');
    },
    [courses, files, lessons]
  );

  // Course, RPS, Roster & Attendance actions
  const createCourse = useCallback(
    (input: NewCourseInput): Course => {
      const created: Course = {
        id: `crs-${Date.now().toString(36)}`,
        code: input.code.trim().toUpperCase(),
        title: input.title.trim(),
        instructor: authUser?.name ?? 'Dr. Elena Rostova',
        semester: input.semester.trim() || 'Ganjil 2026/2027',
        accentColor: input.accentColor || '#3730A3',
        coverImage: input.coverImage || '/src/assets/images/course_data_science_1795599364191.jpg',
        scheduleLabel: input.scheduleLabel || 'Mon, Wed · 09:00 AM',
        nextClassLabel: `Next class · ${input.room || 'Hall 101'}`,
        meeting: { daysOfWeek: [1, 3], startTime: '09:00 AM', endTime: '10:20 AM', room: input.room || 'Hall 101' },
        enrolledCount: students.length,
        weights: [
          { category: 'Assignments', weight: 40, color: input.accentColor || '#3730A3' },
          { category: 'Midterm', weight: 30, color: '#6366F1' },
          { category: 'Final', weight: 30, color: '#C7D2FE' },
        ],
        cplOutcomes: [{ code: 'CPL-1', description: 'Master core foundations and apply them to authentic cases.' }],
        cpmkOutcomes: [
          {
            code: 'CPMK-1',
            cplCode: 'CPL-1',
            description: 'Analyze weekly problems using structured academic methods.',
            linkedSectionIds: ['sec-new-1'],
          },
        ],
        sections: [
          {
            id: 'sec-new-1',
            week: 1,
            title: 'Course Kickoff & Core Concepts',
            topic: 'Orientation & diagnostic baseline',
            cpmkCodes: ['CPMK-1'],
            learningActivity: 'Live class discussion',
            assessmentNote: 'Formative check',
          },
        ],
        studentAILimits: { enabled: true, dailyMessageLimit: 12, usedToday: 0, hintsOnly: true },
      };
      setCourses((prev) => [created, ...prev]);
      logServerAudit('roster', 'Created Course', `${created.code} · ${created.title}`, `Semester: ${created.semester}`);
      pushToast(`Created course ${created.code}`, 'success');
      return created;
    },
    [authUser?.name, logServerAudit, pushToast, students.length]
  );

  const updateCourseRPS = useCallback(
    (courseId: string, sections: CourseSection[]) => {
      setCourses((prev) => prev.map((c) => (c.id === courseId ? { ...c, sections } : c)));
      pushToast('RPS lesson plan saved', 'success');
    },
    [pushToast]
  );

  const updateCourseAILimits = useCallback(
    (courseId: string, limits: StudentAILimits) => {
      setCourses((prev) => prev.map((c) => (c.id === courseId ? { ...c, studentAILimits: limits } : c)));
      pushToast('Student AI assistant limits updated', 'success');
    },
    [pushToast]
  );

  const incrementStudentAIUsage = useCallback((courseId: string) => {
    setCourses((prev) =>
      prev.map((c) =>
        c.id === courseId
          ? { ...c, studentAILimits: { ...c.studentAILimits, usedToday: c.studentAILimits.usedToday + 1 } }
          : c
      )
    );
  }, []);

  const syncStudentsFromRoster = useCallback((newRows: Partial<StudentProfile>[]) => {
    setStudents((prev) => {
      const map = new Map(prev.map((s) => [s.nim, s]));
      for (const r of newRows) {
        if (!r.nim) continue;
        const existing = map.get(r.nim);
        if (existing) {
          map.set(r.nim, { ...existing, ...r });
        } else {
          map.set(r.nim, {
            id: r.id ?? `stu-${r.nim}`,
            nim: r.nim,
            name: r.name ?? 'Student',
            email: r.email ?? `${r.nim}@alder.ac.id`,
            major: r.major ?? 'General Studies',
            year: r.year ?? 'Semester 1',
            initials: r.initials ?? 'ST',
            language: r.language ?? 'id',
            mustChangePassword: true,
            activatedBy: r.activatedBy ?? 'Dr. Elena Rostova',
            activatedAt: 'Today',
            practiceSessionsCount: 0,
            feedbackUptakeRate: 100,
          });
        }
      }
      return Array.from(map.values());
    });
  }, []);

  const updateStudentLanguageLocal = useCallback((studentId: string, lang: LanguageCode) => {
    setStudents((prev) => prev.map((s) => (s.id === studentId ? { ...s, language: lang } : s)));
  }, []);

  const updateAttendanceStatus = useCallback(
    (sessionId: string, studentId: string, status: AttendanceStatus) => {
      setAttendance((prev) =>
        prev.map((sess) =>
          sess.id === sessionId ? { ...sess, records: { ...sess.records, [studentId]: status } } : sess
        )
      );
    },
    []
  );

  const createAttendanceSession = useCallback(
    (courseId: string, title: string, date: string) => {
      const records: Record<string, AttendanceStatus> = {};
      for (const s of students) records[s.id] = 'present';
      setAttendance((prev) => [{ id: `att-${Date.now()}`, courseId, title, date, records }, ...prev]);
      pushToast(`Attendance sheet created for "${title}"`, 'success');
    },
    [pushToast, students]
  );

  // Live Class & Activity Builder
  const createLiveSession = useCallback(
    (courseId: string, title: string, scheduledDate: string, startTime: string): LiveClassSession => {
      const created: LiveClassSession = {
        id: `live-${Date.now().toString(36)}`,
        courseId,
        title: title.trim() || 'New Live Session',
        scheduledDate,
        startTime,
        joinWindowLabel: `Window opens 15 min before ${startTime}`,
        joinWindowOpen: true,
        status: 'draft',
        elements: [
          {
            id: `el-${Date.now()}-1`,
            type: 'text',
            title: 'Welcome & Objectives',
            instruction: 'Review today’s learning targets before starting the activities.',
            instructionDe: 'Lesen Sie die heutigen Lernziele vor Beginn der Aufgaben.',
            showGerman: true,
            plannedMinutes: 2,
            points: 0,
            bodyText: 'Edit this text element by clicking directly on the canvas.',
          },
        ],
        versions: [],
        attempts: {},
      };
      setLiveSessions((prev) => [created, ...prev]);
      pushToast(`Created draft live class "${created.title}"`, 'success');
      return created;
    },
    [pushToast]
  );

  const updateLiveSessionElements = useCallback(
    (sessionId: string, elements: ActivityElement[], saveVersionLabel?: string) => {
      const nowLabel = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
      setLiveSessions((prev) =>
        prev.map((sess) => {
          if (sess.id !== sessionId) return sess;
          const nextVersions = saveVersionLabel
            ? [
                {
                  id: `ver-${Date.now()}`,
                  savedAt: `Today, ${nowLabel}`,
                  label: saveVersionLabel,
                  elements: JSON.parse(JSON.stringify(elements)),
                },
                ...sess.versions,
              ]
            : sess.versions;
          return { ...sess, elements, versions: nextVersions };
        })
      );
    },
    []
  );

  const restoreLiveSessionVersion = useCallback(
    (sessionId: string, versionId: string) => {
      setLiveSessions((prev) =>
        prev.map((sess) => {
          if (sess.id !== sessionId) return sess;
          const ver = sess.versions.find((v) => v.id === versionId);
          if (!ver) return sess;
          return { ...sess, elements: JSON.parse(JSON.stringify(ver.elements)) };
        })
      );
      pushToast('Restored selected activity version', 'success');
    },
    [pushToast]
  );

  const publishLiveSession = useCallback(
    (sessionId: string, status: LiveClassSession['status']) => {
      setLiveSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, status, joinWindowOpen: status === 'live' } : s))
      );
      pushToast(status === 'live' ? 'Live class is now open for student check-in' : `Session saved as ${status}`, 'success');
    },
    [pushToast]
  );

  const checkInLiveSession = useCallback(
    (sessionId: string) => {
      const nowLabel = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      setLiveSessions((prev) =>
        prev.map((sess) => {
          if (sess.id !== sessionId) return sess;
          if (sess.attempts[currentStudent.id]) return sess;
          return {
            ...sess,
            attempts: {
              ...sess.attempts,
              [currentStudent.id]: {
                studentId: currentStudent.id,
                checkedInAt: nowLabel,
                lastSavedAt: nowLabel,
                answers: {},
              },
            },
          };
        })
      );
      pushToast('Checked in to live class', 'success');
    },
    [currentStudent.id, pushToast]
  );

  const saveLiveAnswer = useCallback(
    (sessionId: string, elementId: string, value: unknown) => {
      const nowLabel = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
      setLiveSessions((prev) =>
        prev.map((sess) => {
          if (sess.id !== sessionId) return sess;
          const existing = sess.attempts[currentStudent.id] ?? {
            studentId: currentStudent.id,
            checkedInAt: nowLabel,
            lastSavedAt: nowLabel,
            answers: {},
          };
          const updated = {
            ...existing,
            lastSavedAt: nowLabel,
            answers: { ...existing.answers, [elementId]: value },
          };
          // Autosave recovery snapshot in sessionStorage (only non-sensitive draft answers, never auth tokens!)
          try {
            window.localStorage.setItem(`alder-live-draft:${sessionId}:${currentStudent.id}`, JSON.stringify(updated.answers));
          } catch {
            // ignore
          }
          return {
            ...sess,
            attempts: { ...sess.attempts, [currentStudent.id]: updated },
          };
        })
      );
    },
    [currentStudent.id]
  );

  const submitLiveSession = useCallback(
    (sessionId: string) => {
      const nowLabel = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      setLiveSessions((prev) =>
        prev.map((sess) => {
          if (sess.id !== sessionId) return sess;
          const att = sess.attempts[currentStudent.id];
          if (!att) return sess;

          // Auto-score objective elements (mcq, short_answer, gap_fill)
          let autoScore = 0;
          for (const el of sess.elements) {
            const ans = att.answers[el.id];
            if (el.type === 'mcq' && typeof ans === 'number' && ans === el.correctOptionIndex) {
              autoScore += el.points;
            } else if (
              el.type === 'short_answer' &&
              typeof ans === 'string' &&
              el.answerKeyText &&
              ans.trim().toLowerCase() === el.answerKeyText.trim().toLowerCase()
            ) {
              autoScore += el.points;
            } else if (el.type === 'gap_fill' && Array.isArray(ans) && el.gapAnswers) {
              const allRight = el.gapAnswers.every(
                (expected, idx) => String(ans[idx] ?? '').trim().toLowerCase() === expected.trim().toLowerCase()
              );
              if (allRight) autoScore += el.points;
            } else if (el.points > 0 && ans) {
              autoScore += Math.round(el.points * 0.85);
            }
          }

          return {
            ...sess,
            attempts: {
              ...sess.attempts,
              [currentStudent.id]: {
                ...att,
                submittedAt: nowLabel,
                lastSavedAt: nowLabel,
                score: autoScore,
              },
            },
          };
        })
      );
      pushToast('Live class answers submitted · Results unlocked', 'success');
    },
    [currentStudent.id, pushToast]
  );

  const gradeLiveAttempt = useCallback(
    (sessionId: string, studentId: string, score: number, feedback: string) => {
      setLiveSessions((prev) =>
        prev.map((sess) => {
          if (sess.id !== sessionId) return sess;
          const att = sess.attempts[studentId];
          if (!att) return sess;
          return {
            ...sess,
            attempts: { ...sess.attempts, [studentId]: { ...att, score, feedback } },
          };
        })
      );
      pushToast('Live class feedback saved', 'success');
    },
    [pushToast]
  );

  // Lessons & Assignments
  const toggleLessonComplete = useCallback(
    (lessonId: string) => {
      let nowDone = false;
      setLessons((prev) =>
        prev.map((l) => {
          if (l.id !== lessonId) return l;
          nowDone = !l.completed;
          return {
            ...l,
            completed: nowDone,
            studentsCompletedCount: nowDone
              ? Math.min(students.length, l.studentsCompletedCount + 1)
              : Math.max(0, l.studentsCompletedCount - 1),
          };
        })
      );
      pushToast(nowDone ? 'Lesson marked done' : 'Lesson marked incomplete', 'info');
    },
    [pushToast, students.length]
  );

  const addLesson = useCallback(
    (courseId: string, input: NewLessonInput) => {
      const newLesson: Lesson = {
        id: `les-${Date.now()}`,
        courseId,
        week: input.week,
        topic: input.topic.trim() || 'New Topic',
        title: input.title.trim(),
        type: input.type,
        duration: input.duration.trim() || '15 min read',
        completed: false,
        studentsCompletedCount: 0,
        summary: input.summary.trim() || input.content.slice(0, 140),
        contentBlocks: input.content.split('\n').map((p) => p.trim()).filter(Boolean),
        attachments: input.attachmentName
          ? [{ id: `att-${Date.now()}`, name: input.attachmentName, size: '24 KB', type: 'notes', content: `# ${input.title}\n\n${input.content}` }]
          : [],
      };
      setLessons((prev) => [...prev, newLesson]);
      pushToast(`Published lesson "${newLesson.title}"`, 'success');
    },
    [pushToast]
  );

  const addAssignment = useCallback(
    (courseId: string, input: NewAssignmentInput): Assignment => {
      const rubric: RubricCriterion[] =
        input.criteria.length > 0
          ? input.criteria.map((c, idx) => ({
              id: `rc-${Date.now()}-${idx}`,
              title: c.title,
              maxPoints: c.maxPoints,
              levels: [
                { label: 'Exemplary', points: c.maxPoints, description: c.exemplary || 'Exceeds expectations cleanly.' },
                { label: 'Proficient', points: Math.round(c.maxPoints * 0.8), description: c.proficient || 'Meets core goals.' },
                { label: 'Developing', points: Math.round(c.maxPoints * 0.55), description: c.developing || 'Needs further depth.' },
              ],
            }))
          : [
              {
                id: `rc-${Date.now()}-0`,
                title: 'Overall Quality & Accuracy',
                maxPoints: input.points,
                levels: [
                  { label: 'Exemplary', points: input.points, description: 'Thorough and accurate.' },
                  { label: 'Proficient', points: Math.round(input.points * 0.82), description: 'Solid work.' },
                  { label: 'Developing', points: Math.round(input.points * 0.6), description: 'Needs revision.' },
                ],
              },
            ];

      const token = `tk-${courseId}-${Math.random().toString(36).slice(2, 8)}`;
      const newAsg: Assignment = {
        id: `asg-${Date.now()}`,
        courseId,
        title: input.title.trim(),
        category: input.category,
        dueDate: input.dueDate,
        dueTime: input.dueTime || '11:59 PM',
        points: input.points,
        allowedAttempts: input.allowedAttempts ?? 2,
        publicToken: token,
        published: true,
        brief: input.brief.trim(),
        instructions: input.instructions.length > 0 ? input.instructions : ['Hand in your response before the deadline.'],
        rubric,
        attachments: [],
        commonErrors: [],
      };
      setAssignments((prev) => [newAsg, ...prev]);
      setSubmissions((prev) => [
        ...students.map((stu) => ({
          id: `sub-${stu.id}-${newAsg.id}`,
          assignmentId: newAsg.id,
          courseId,
          studentId: stu.id,
          status: 'not_started' as const,
          revisions: [],
          annotations: [],
          released: false,
        })),
        ...prev,
      ]);
      pushToast(`Published "${newAsg.title}"`, 'success');
      return newAsg;
    },
    [pushToast, students]
  );

  const submitAssignment = useCallback(
    (
      assignmentId: string,
      payload: {
        mode: 'typed' | 'file' | 'audio' | 'paper_scan';
        textResponse?: string;
        attachmentName?: string;
        audioDurationSec?: number;
        onBehalfOfStudentId?: string;
      }
    ) => {
      const asg = assignments.find((a) => a.id === assignmentId);
      if (!asg) return;
      const targetStudentId = payload.onBehalfOfStudentId ?? currentStudent.id;
      const nowLabel = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      const timestamp = `Today, ${nowLabel}`;

      setSubmissions((prev) => {
        const idx = prev.findIndex((s) => s.assignmentId === assignmentId && s.studentId === targetStudentId);
        const existing = idx >= 0 ? prev[idx] : undefined;
        const nextRevNum = (existing?.revisions.length ?? 0) + 1;
        const newRevision = {
          version: nextRevNum,
          submittedAt: timestamp,
          mode: payload.mode,
          textResponse: payload.textResponse,
          attachmentName: payload.attachmentName,
          audioDurationSec: payload.audioDurationSec,
        };
        const updated: Submission = {
          id: existing?.id ?? `sub-${targetStudentId}-${Date.now()}`,
          assignmentId,
          courseId: asg.courseId,
          studentId: targetStudentId,
          status: 'submitted',
          submittedAt: timestamp,
          submissionMode: payload.mode,
          textResponse: payload.textResponse,
          attachmentName: payload.attachmentName,
          audioDurationSec: payload.audioDurationSec,
          revisions: [...(existing?.revisions ?? []), newRevision],
          annotations: existing?.annotations ?? [],
          released: false,
          aiDraft: existing?.aiDraft, // Keeps old draft so stale-draft detector catches it!
          isLate: existing?.status === 'missing',
        };
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = updated;
          return copy;
        }
        return [updated, ...prev];
      });
      pushToast(
        payload.onBehalfOfStudentId
          ? `Submitted scanned paper for ${students.find((s) => s.id === targetStudentId)?.name ?? 'student'}`
          : `Handed in "${asg.title}"`,
        'success'
      );
    },
    [assignments, currentStudent.id, pushToast, students]
  );

  const gradeSubmission = useCallback(
    (
      submissionId: string,
      score: number,
      rubricScores: Record<string, number>,
      feedback: string,
      releaseNow: boolean
    ) => {
      const nowLabel = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      let targetDesc = submissionId;
      setSubmissions((prev) =>
        prev.map((s) => {
          if (s.id !== submissionId) return s;
          const stu = students.find((st) => st.id === s.studentId);
          targetDesc = `${stu?.name ?? s.studentId} (${score} pts)`;
          return {
            ...s,
            status: 'graded',
            score,
            rubricScores,
            feedback: feedback.trim() || undefined,
            gradedAt: `Today, ${nowLabel}`,
            released: releaseNow ? true : s.released,
            releasedAt: releaseNow ? `Today, ${nowLabel}` : s.releasedAt,
            aiDraft: s.aiDraft ? { ...s.aiDraft, approved: true } : undefined,
          };
        })
      );
      logServerAudit(
        'grades',
        releaseNow ? 'Graded & Published' : 'Saved Draft Grade',
        targetDesc,
        releaseNow ? 'Visible to student immediately.' : 'Saved as unreleased draft.'
      );
      pushToast(releaseNow ? 'Grade published to student' : 'Grade saved as draft (not yet released)', 'success');
    },
    [logServerAudit, pushToast, students]
  );

  const releaseSubmission = useCallback(
    (submissionId: string) => {
      const nowLabel = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      const target = submissions.find((s) => s.id === submissionId);
      if (!target) return;
      const asg = assignments.find((a) => a.id === target.assignmentId);

      setSubmissions((prev) =>
        prev.map((s) => (s.id === submissionId ? { ...s, released: true, releasedAt: `Today, ${nowLabel}` } : s))
      );
      setReleaseHistory((prev) => [
        {
          id: `rel-${Date.now()}`,
          courseId: target.courseId,
          assignmentTitle: asg?.title ?? 'Assignment',
          count: 1,
          releasedBy: authUser?.name ?? 'Lecturer',
          releasedAt: `Today, ${nowLabel}`,
        },
        ...prev,
      ]);
      logServerAudit('grades', 'Released Single Grade', asg?.title ?? submissionId, 'Student can now view score & feedback.');
      pushToast('Grade released to student', 'success');
    },
    [assignments, authUser?.name, logServerAudit, pushToast, submissions]
  );

  const releaseBatchForCourseOrAssignment = useCallback(
    (courseId?: string, assignmentId?: string): number => {
      const nowLabel = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      const eligible = submissions.filter(
        (s) =>
          s.status === 'graded' &&
          !s.released &&
          (!courseId || s.courseId === courseId) &&
          (!assignmentId || s.assignmentId === assignmentId)
      );
      if (eligible.length === 0) return 0;

      const ids = new Set(eligible.map((e) => e.id));
      setSubmissions((prev) =>
        prev.map((s) => (ids.has(s.id) ? { ...s, released: true, releasedAt: `Today, ${nowLabel}` } : s))
      );
      const firstAsg = assignments.find((a) => a.id === eligible[0].assignmentId);
      setReleaseHistory((prev) => [
        {
          id: `rel-${Date.now()}`,
          courseId: courseId ?? eligible[0].courseId,
          assignmentTitle: assignmentId ? firstAsg?.title ?? 'Assignment' : 'Batch Release',
          count: eligible.length,
          releasedBy: authUser?.name ?? 'Lecturer',
          releasedAt: `Today, ${nowLabel}`,
        },
        ...prev,
      ]);
      logServerAudit('grades', 'Released Grade Batch', `${eligible.length} submissions`, 'Published grades & feedback to students.');
      pushToast(`Released ${eligible.length} grade(s) to students`, 'success');
      return eligible.length;
    },
    [assignments, authUser?.name, logServerAudit, pushToast, submissions]
  );

  const overrideSubmissionGrade = useCallback(
    (submissionId: string, overrideScore: number, reason: string) => {
      setSubmissions((prev) =>
        prev.map((s) => (s.id === submissionId ? { ...s, overrideScore, overrideReason: reason.trim() } : s))
      );
      logServerAudit('grades', 'Manual Grade Override', `Score -> ${overrideScore}`, `Reason: ${reason.trim()}`);
      pushToast('Manual grade override recorded in audit log', 'success');
    },
    [logServerAudit, pushToast]
  );

  const addSubmissionAnnotation = useCallback(
    (submissionId: string, quote: string, comment: string) => {
      const nowLabel = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      const ann: TextAnnotation = {
        id: `tann-${Date.now()}`,
        quote: quote.trim(),
        comment: comment.trim(),
        author: authUser?.name ?? 'Lecturer',
        createdAt: `Today, ${nowLabel}`,
      };
      setSubmissions((prev) =>
        prev.map((s) => (s.id === submissionId ? { ...s, annotations: [...s.annotations, ann] } : s))
      );
      pushToast('Inline annotation added', 'info');
    },
    [authUser?.name, pushToast]
  );

  const setSubmissionAIDraft = useCallback((submissionId: string, draft: AIDraftEvaluation) => {
    setSubmissions((prev) => prev.map((s) => (s.id === submissionId ? { ...s, aiDraft: draft } : s)));
  }, []);

  const flagAIMissedError = useCallback(
    (submissionId: string, errorNote: string) => {
      setSubmissions((prev) =>
        prev.map((s) =>
          s.id === submissionId && s.aiDraft
            ? { ...s, aiDraft: { ...s.aiDraft, missedErrors: [...s.aiDraft.missedErrors, errorNote.trim()] } }
            : s
        )
      );
      logServerAudit('ai', 'Flagged Missed AI Error', submissionId, errorNote.trim());
      pushToast('Logged error missed by AI draft', 'info');
    },
    [logServerAudit, pushToast]
  );

  const markFeedbackRead = useCallback(
    (submissionId: string, actedOn?: boolean) => {
      const nowLabel = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      setSubmissions((prev) =>
        prev.map((s) =>
          s.id === submissionId
            ? {
                ...s,
                feedbackReadAt: s.feedbackReadAt ?? `Today, ${nowLabel}`,
                feedbackActedOn: actedOn !== undefined ? actedOn : s.feedbackActedOn,
              }
            : s
        )
      );
      if (actedOn) pushToast('Marked feedback as acted on', 'success');
    },
    [pushToast]
  );

  // Files (Berkas)
  const uploadCourseFile = useCallback(
    (courseId: string, name: string, kind: 'pdf' | 'doc' | 'slides', size: string, extractedText: string) => {
      const created: CourseFile = {
        id: `file-${Date.now()}`,
        courseId,
        name,
        kind,
        size,
        uploadedAt: 'Just now',
        extractedText,
        attachedToAI: true,
        versions: [
          {
            id: `fv-${Date.now()}`,
            label: 'v1.0 — Initial Upload',
            savedAt: 'Just now',
            size,
            extractedText,
          },
        ],
      };
      setFiles((prev) => [created, ...prev]);
      pushToast(`Uploaded "${name}" & extracted text`, 'success');
    },
    [pushToast]
  );

  const snapshotFileVersion = useCallback(
    (fileId: string, label: string, newText?: string) => {
      const nowLabel = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      setFiles((prev) =>
        prev.map((f) => {
          if (f.id !== fileId) return f;
          const text = newText !== undefined ? newText : f.extractedText;
          return {
            ...f,
            extractedText: text,
            versions: [
              { id: `fv-${Date.now()}`, label: label || `Snapshot (${nowLabel})`, savedAt: `Today, ${nowLabel}`, size: f.size, extractedText: text },
              ...f.versions,
            ],
          };
        })
      );
      pushToast('File version snapshot saved', 'success');
    },
    [pushToast]
  );

  const restoreFileVersion = useCallback(
    (fileId: string, versionId: string) => {
      setFiles((prev) =>
        prev.map((f) => {
          if (f.id !== fileId) return f;
          const ver = f.versions.find((v) => v.id === versionId);
          return ver ? { ...f, extractedText: ver.extractedText } : f;
        })
      );
      pushToast('Restored file version', 'success');
    },
    [pushToast]
  );

  const toggleFileAIContext = useCallback((fileId: string) => {
    setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, attachedToAI: !f.attachedToAI } : f)));
  }, []);

  const setFileAISuggestions = useCallback((fileId: string, suggestions: string) => {
    setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, aiSuggestions: suggestions } : f)));
  }, []);

  // Recommendations & Agent Tasks
  const updateRecommendationStatus = useCallback(
    (recId: string, status: AIRecommendation['status']) => {
      setRecommendations((prev) => prev.map((r) => (r.id === recId ? { ...r, status } : r)));
      logServerAudit('ai', `Recommendation ${status}`, recId, `Lecturer marked AI recommendation ${status}.`);
      pushToast(status === 'approved' ? 'Recommendation approved' : 'Recommendation dismissed', 'info');
    },
    [logServerAudit, pushToast]
  );

  const launchAgentTask = useCallback(
    (courseId: string, title: string, summary: string) => {
      const id = `task-${Date.now()}`;
      setAgentTasks((prev) => [
        { id, courseId, title, status: 'running', progressPct: 30, summary: 'Analyzing course records…', createdAt: 'Just now' },
        ...prev,
      ]);
      window.setTimeout(() => {
        setAgentTasks((prev) =>
          prev.map((t) => (t.id === id ? { ...t, progressPct: 75, summary: 'Drafting structured recommendations…' } : t))
        );
      }, 900);
      window.setTimeout(() => {
        setAgentTasks((prev) =>
          prev.map((t) => (t.id === id ? { ...t, status: 'awaiting_approval', progressPct: 100, summary } : t))
        );
        pushToast(`Agent draft ready for review: ${title}`, 'info');
      }, 2000);
    },
    [pushToast]
  );

  const updateAgentTaskStatus = useCallback(
    (taskId: string, status: AgentTask['status']) => {
      setAgentTasks((prev) => prev.map((t) => (t.id === taskId ? { ...t, status } : t)));
      logServerAudit('ai', `Agent Task ${status}`, taskId, `Human reviewer set agent output to ${status}.`);
      pushToast(status === 'approved' ? 'Agent draft approved' : 'Agent draft discarded', 'info');
    },
    [logServerAudit, pushToast]
  );

  // Announcements, Q&A, Reminders
  const postAnnouncement = useCallback(
    (courseId: string, title: string, body: string) => {
      const course = courses.find((c) => c.id === courseId);
      setAnnouncements((prev) => [
        { id: `ann-${Date.now()}`, courseId, author: authUser?.name ?? course?.instructor ?? 'Lecturer', title: title.trim(), body: body.trim(), postedAt: 'Just now', unread: true },
        ...prev,
      ]);
      pushToast('Announcement posted to all students', 'success');
    },
    [authUser?.name, courses, pushToast]
  );

  const addQuestion = useCallback(
    (courseId: string, title: string, body: string, lessonId?: string) => {
      setQaPosts((prev) => [
        {
          id: `qa-${Date.now()}`,
          courseId,
          lessonId: lessonId || undefined,
          authorId: authUser?.id ?? CURRENT_STUDENT_ID,
          authorName: authUser?.name ?? currentStudent.name,
          title: title.trim(),
          body: body.trim(),
          postedAt: 'Just now',
          replies: [],
        },
        ...prev,
      ]);
      pushToast('Question posted', 'success');
    },
    [authUser, currentStudent.name, pushToast]
  );

  const addReply = useCallback(
    (questionId: string, body: string) => {
      setQaPosts((prev) =>
        prev.map((q) =>
          q.id === questionId
            ? {
                ...q,
                replies: [
                  ...q.replies,
                  {
                    id: `rep-${Date.now()}`,
                    authorId: authUser?.id ?? CURRENT_STUDENT_ID,
                    authorName: authUser?.name ?? currentStudent.name,
                    authorRole: role,
                    body: body.trim(),
                    postedAt: 'Just now',
                    verifiedByInstructor: role === 'dosen',
                  },
                ],
              }
            : q
        )
      );
      pushToast('Reply posted', 'success');
    },
    [authUser, currentStudent.name, pushToast, role]
  );

  const toggleVerifyReply = useCallback((questionId: string, replyId: string) => {
    setQaPosts((prev) =>
      prev.map((q) =>
        q.id === questionId
          ? {
              ...q,
              replies: q.replies.map((r) => (r.id === replyId ? { ...r, verifiedByInstructor: !r.verifiedByInstructor } : r)),
            }
          : q
      )
    );
  }, []);

  const sendReminder = useCallback(
    (assignmentId: string, studentId: string) => {
      const stu = students.find((s) => s.id === studentId);
      setRemindedKeys((prev) => ({ ...prev, [`${assignmentId}:${studentId}`]: true }));
      pushToast(`Reminder sent to ${stu?.name ?? 'student'}`, 'success');
    },
    [pushToast, students]
  );

  const value: LMSContextValue = {
    authUser,
    authLoading,
    workspaceClaimed,
    sessionExpiresAt,
    role,
    login,
    bootstrapWorkspace,
    logout,
    changePassword,
    updateUserSettings,
    refreshSession,
    route,
    navigate,
    searchOpen,
    setSearchOpen,
    tourOpen,
    setTourOpen,
    courses,
    lessons,
    assignments,
    submissions,
    releaseHistory,
    liveSessions,
    attendance,
    files,
    recommendations,
    agentTasks,
    announcements,
    qaPosts,
    exams,
    students,
    currentStudent,
    remindedKeys,
    supportUnreadCount,
    refreshSupportUnread,
    toasts,
    dismissToast,
    pushToast,
    getCourseById,
    getStudentById,
    getStudentSubmission,
    getCourseProgress,
    getCourseStudentAverage,
    getUnreadCountForCourse,
    getNeedsGradingQueue,
    getCourseAIContext,
    createCourse,
    updateCourseRPS,
    updateCourseAILimits,
    incrementStudentAIUsage,
    syncStudentsFromRoster,
    updateStudentLanguageLocal,
    updateAttendanceStatus,
    createAttendanceSession,
    createLiveSession,
    updateLiveSessionElements,
    restoreLiveSessionVersion,
    publishLiveSession,
    checkInLiveSession,
    saveLiveAnswer,
    submitLiveSession,
    gradeLiveAttempt,
    toggleLessonComplete,
    addLesson,
    addAssignment,
    submitAssignment,
    gradeSubmission,
    releaseSubmission,
    releaseBatchForCourseOrAssignment,
    overrideSubmissionGrade,
    addSubmissionAnnotation,
    setSubmissionAIDraft,
    flagAIMissedError,
    markFeedbackRead,
    uploadCourseFile,
    snapshotFileVersion,
    restoreFileVersion,
    toggleFileAIContext,
    setFileAISuggestions,
    updateRecommendationStatus,
    launchAgentTask,
    updateAgentTaskStatus,
    postAnnouncement,
    markCourseAnnouncementsRead,
    addQuestion,
    addReply,
    toggleVerifyReply,
    sendReminder,
    logServerAudit,
  };

  return <LMSContext.Provider value={value}>{children}</LMSContext.Provider>;
};

export function useLMS(): LMSContextValue {
  const ctx = useContext(LMSContext);
  if (!ctx) throw new Error('useLMS must be used inside LMSProvider');
  return ctx;
}
