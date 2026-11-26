import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActiveRoute,
  ActivityElement,
  ActivityVersion,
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
  CourseFileKind,
  CourseFolder,
  CourseSection,
  FileTagColor,
  GradeReleaseRecord,
  LanguageCode,
  Lesson,
  LessonType,
  LiveClassSession,
  QAPost,
  QAReply,
  StudentAILimits,
  StudentProfile,
  Submission,
  ToastMessage,
  UserRole,
} from '../types/lms';
import {
  apiRequest,
  broadcastAuthChange,
  generateRequestId,
  setMemoryToken,
  subscribeAuthSync,
} from '../utils/apiClient';

function clearGuestSupportSessionStorage() {
  try {
    sessionStorage.removeItem('laras-guest-support');
    for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = sessionStorage.key(index);
      if (key?.startsWith('laras-guest-support-messages:')) sessionStorage.removeItem(key);
    }
  } catch { /* storage may be unavailable */ }
}
import { clearRecoverySnooze } from '../utils/recoverySnooze';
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
  criteria: {
    title: string;
    maxPoints: number;
    exemplary?: string;
    proficient?: string;
    developing?: string;
  }[];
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

interface WorkspacePayload {
  courses: Course[];
  lessons: Lesson[];
  assignments: Assignment[];
  submissions: Submission[];
  releaseHistory: GradeReleaseRecord[];
  liveSessions: LiveClassSession[];
  attendance: AttendanceSession[];
  files: CourseFile[];
  folders: CourseFolder[];
  recommendations: AIRecommendation[];
  agentTasks: AgentTask[];
  announcements: Announcement[];
  qaPosts: QAPost[];
  exams: CourseExam[];
  students: StudentProfile[];
  remindedKeys: Record<string, boolean>;
}

interface LMSContextValue {
  // Auth & Session
  authUser: AuthUser | null;
  authLoading: boolean;
  workspaceLoading: boolean;
  workspaceClaimed: boolean;
  sessionExpiresAt: string | null;
  role: UserRole;
  login: (identifier: string, password: string) => Promise<void>;
  bootstrapWorkspace: (password: string, initialRole: UserRole) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  submitRecoveryEmail: (email: string) => Promise<void>;
  resendEmailVerification: (purpose: 'recovery_email' | 'primary_email') => Promise<void>;
  updateUserSettings: (patch: {
    name?: string;
    language?: LanguageCode;
    recoveryEmail?: string;
    recoveryPromptDismissed?: boolean;
    welcomeTourSeen?: boolean;
  }) => Promise<void>;
  refreshSession: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;

  // Navigation & Search
  route: ActiveRoute;
  navigate: (route: ActiveRoute) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  tourOpen: boolean;
  setTourOpen: (open: boolean) => void;
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  openChatThreadId: string | null;
  setOpenChatThreadId: (threadId: string | null) => void;
  openChat: (threadId?: string) => void;

  // Domain State
  courses: Course[];
  lessons: Lesson[];
  assignments: Assignment[];
  submissions: Submission[];
  releaseHistory: GradeReleaseRecord[];
  liveSessions: LiveClassSession[];
  attendance: AttendanceSession[];
  files: CourseFile[];
  folders: CourseFolder[];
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
  getCourseStudentAverage: (
    courseId: string,
    studentId?: string,
    includeUnreleased?: boolean
  ) => number | null;
  getUnreadCountForCourse: (courseId: string) => number;
  getNeedsGradingQueue: (courseId?: string, assignmentId?: string) => Submission[];
  getCourseAIContext: (courseId: string) => string;

  // Course, RPS, Roster, Attendance actions (API-first with rollback)
  createCourse: (input: NewCourseInput) => Promise<Course | null>;
  updateCourseRPS: (courseId: string, sections: CourseSection[]) => Promise<void>;
  resolveCourseRpsDiff: (courseId: string, proposed: CourseSection[], decisions: Record<string, 'accept' | 'reject'>) => Promise<CourseSection[] | null>;
  updateCourseAILimits: (courseId: string, limits: StudentAILimits) => Promise<void>;
  incrementStudentAIUsage: (courseId: string, usedToday?: number) => void;
  syncStudentsFromRoster: (newStudents: Partial<StudentProfile>[]) => void;
  updateStudentLanguageLocal: (studentId: string, lang: LanguageCode) => void;
  updateAttendanceStatus: (
    sessionId: string,
    studentId: string,
    status: AttendanceStatus
  ) => Promise<void>;
  createAttendanceSession: (courseId: string, title: string, date: string) => Promise<void>;

  // Live Class & Activity Builder actions
  createLiveSession: (
    courseId: string,
    title: string,
    scheduledDate: string,
    startTime: string
  ) => Promise<LiveClassSession | null>;
  updateLiveSessionMeta: (sessionId: string, patch: { title?: string }) => Promise<void>;
  updateLiveSessionElements: (
    sessionId: string,
    elements: ActivityElement[],
    saveVersionLabel?: string
  ) => Promise<void>;
  restoreLiveSessionVersion: (sessionId: string, versionId: string) => Promise<void>;
  publishLiveSession: (sessionId: string, status: LiveClassSession['status']) => Promise<void>;
  checkInLiveSession: (sessionId: string) => Promise<void>;
  saveLiveAnswer: (sessionId: string, answers: Record<string, unknown>, baseRevision: number, requestId: string) => Promise<{ revision?: number }>;
  submitLiveSession: (sessionId: string) => Promise<boolean>;
  gradeLiveAttempt: (
    sessionId: string,
    studentId: string,
    score: number,
    feedback: string
  ) => Promise<void>;

  // Lessons, Assignments, Grading & Release actions
  toggleLessonComplete: (lessonId: string) => Promise<void>;
  addLesson: (courseId: string, input: NewLessonInput) => Promise<Lesson | null>;
  updateLessonElements: (
    lessonId: string,
    elements: ActivityElement[],
    meta?: {
      title?: string;
      topic?: string;
      duration?: string;
      week?: number;
      saveVersionLabel?: string;
    }
  ) => Promise<void>;
  restoreLessonVersion: (lessonId: string, versionId: string) => Promise<void>;
  addAssignment: (courseId: string, input: NewAssignmentInput) => Promise<Assignment | null>;
  updateAssignmentElements: (
    assignmentId: string,
    elements: ActivityElement[],
    meta?: {
      title?: string;
      dueDate?: string;
      dueTime?: string;
      points?: number;
      saveVersionLabel?: string;
    }
  ) => Promise<void>;
  restoreAssignmentVersion: (assignmentId: string, versionId: string) => Promise<void>;
  submitAssignment: (
    assignmentId: string,
    payload: {
      mode: 'typed' | 'file' | 'audio' | 'paper_scan';
      textResponse?: string;
      attachmentName?: string;
      audioDurationSec?: number;
      onBehalfOfStudentId?: string;
    }
  ) => Promise<void>;
  gradeSubmission: (
    submissionId: string,
    score: number,
    rubricScores: Record<string, number>,
    feedback: string,
    releaseNow: boolean
  ) => Promise<void>;
  releaseSubmission: (submissionId: string) => Promise<void>;
  releaseBatchForCourseOrAssignment: (courseId?: string, assignmentId?: string) => Promise<number>;
  overrideSubmissionGrade: (
    submissionId: string,
    overrideScore: number,
    reason: string
  ) => Promise<void>;
  addSubmissionAnnotation: (submissionId: string, quote: string, comment: string) => Promise<void>;
  setSubmissionAIDraft: (submissionId: string, draft: AIDraftEvaluation) => Promise<void>;
  flagAIMissedError: (submissionId: string, errorNote: string) => Promise<void>;
  markFeedbackRead: (submissionId: string, actedOn?: boolean) => Promise<void>;

  // Files & Folders (Berkas — Finder)
  uploadCourseFile: (
    courseId: string,
    name: string,
    kind: CourseFileKind,
    size: string,
    extractedText: string,
    folderId?: string | null,
    fileOptions?: { mimeType?: string; contentBase64?: string }
  ) => Promise<CourseFile | null>;
  downloadCourseFile: (fileId: string) => Promise<void>;
  createFolder: (
    courseId: string,
    parentId: string | null,
    name: string
  ) => Promise<CourseFolder | null>;
  renameFolder: (folderId: string, newName: string) => Promise<void>;
  deleteFolder: (folderId: string) => Promise<void>;
  renameFile: (fileId: string, newName: string) => Promise<void>;
  moveFileToFolder: (
    fileId: string,
    targetFolderId: string | null,
    targetCourseId?: string
  ) => Promise<void>;
  toggleFileStar: (fileId: string) => Promise<void>;
  toggleFileTag: (fileId: string, tag: FileTagColor) => Promise<void>;
  trashFile: (fileId: string) => Promise<void>;
  restoreTrashedFile: (fileId: string) => Promise<void>;
  permanentlyDeleteFile: (fileId: string) => Promise<void>;
  emptyTrash: (courseId?: string) => Promise<void>;
  snapshotFileVersion: (fileId: string, label: string, newText?: string) => Promise<void>;
  restoreFileVersion: (fileId: string, versionId: string) => Promise<void>;
  toggleFileAIContext: (fileId: string) => Promise<void>;
  setFileAISuggestions: (fileId: string, suggestions: string) => Promise<void>;

  // AI Recommendations & Agent Tasks
  updateRecommendationStatus: (
    recId: string,
    status: AIRecommendation['status']
  ) => Promise<void>;
  launchAgentTask: (courseId: string, title: string, summary: string) => Promise<void>;
  updateAgentTaskStatus: (taskId: string, status: AgentTask['status']) => Promise<void>;

  // Announcements, Q&A, Reminders
  postAnnouncement: (courseId: string, title: string, body: string) => Promise<void>;
  markCourseAnnouncementsRead: (courseId: string) => Promise<void>;
  addQuestion: (
    courseId: string,
    title: string,
    body: string,
    lessonId?: string
  ) => Promise<void>;
  addReply: (questionId: string, body: string) => Promise<void>;
  toggleVerifyReply: (questionId: string, replyId: string) => Promise<void>;
  sendReminder: (assignmentId: string, studentId: string) => Promise<void>;
  logServerAudit: (
    category: 'auth' | 'roster' | 'grades' | 'ai' | 'support',
    action: string,
    target: string,
    details: string
  ) => void;
}

const FALLBACK_STUDENT: StudentProfile = {
  id: '',
  name: 'Student',
  nim: '',
  email: '',
  major: 'General Studies',
  year: 'Semester 1',
  initials: 'ST',
  language: 'id',
  mustChangePassword: false,
  practiceSessionsCount: 0,
  feedbackUptakeRate: 100,
};

const LMSContext = createContext<LMSContextValue | null>(null);

export const LMSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Auth state
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const authUserIdRef = useRef<string | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceClaimed, setWorkspaceClaimed] = useState(false);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);

  const [route, setRoute] = useState<ActiveRoute>({ view: 'login' });
  const [searchOpen, setSearchOpen] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [openChatThreadId, setOpenChatThreadId] = useState<string | null>(null);
  const [supportUnreadCount, setSupportUnreadCount] = useState(0);

  // Domain state — always loaded from PostgreSQL via /api/workspace (never seeded client-side)
  const [courses, setCourses] = useState<Course[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [releaseHistory, setReleaseHistory] = useState<GradeReleaseRecord[]>([]);
  const [liveSessions, setLiveSessions] = useState<LiveClassSession[]>([]);
  const [attendance, setAttendance] = useState<AttendanceSession[]>([]);
  const [files, setFiles] = useState<CourseFile[]>([]);
  const [folders, setFolders] = useState<CourseFolder[]>([]);
  const [recommendations, setRecommendations] = useState<AIRecommendation[]>([]);
  const [agentTasks, setAgentTasks] = useState<AgentTask[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [qaPosts, setQaPosts] = useState<QAPost[]>([]);
  const [exams, setExams] = useState<CourseExam[]>([]);
  const [students, setStudents] = useState<StudentProfile[]>([]);
  const [remindedKeys, setRemindedKeys] = useState<Record<string, boolean>>({});
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const role: UserRole = authUser?.role ?? 'mahasiswa';

  const currentStudent = useMemo<StudentProfile>(() => {
    if (authUser?.role === 'mahasiswa') {
      const match = students.find(
        (s) => s.id === authUser.id || (authUser.nim && s.nim === authUser.nim)
      );
      if (match) return match;
      return {
        id: authUser.id,
        name: authUser.name,
        nim: authUser.nim ?? '',
        email: authUser.email,
        major: authUser.major ?? 'General Studies',
        year: authUser.year ?? 'Semester 1',
        initials: authUser.initials,
        language: authUser.language,
        mustChangePassword: authUser.mustChangePassword,
        practiceSessionsCount: 0,
        feedbackUptakeRate: 100,
      };
    }
    return students[0] ?? FALLBACK_STUDENT;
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

  const clearDomainState = useCallback(() => {
    setCourses([]);
    setLessons([]);
    setAssignments([]);
    setSubmissions([]);
    setReleaseHistory([]);
    setLiveSessions([]);
    setAttendance([]);
    setFiles([]);
    setFolders([]);
    setRecommendations([]);
    setAgentTasks([]);
    setAnnouncements([]);
    setQaPosts([]);
    setExams([]);
    setStudents([]);
    setRemindedKeys({});
    setSupportUnreadCount(0);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    setWorkspaceLoading(true);
    try {
      const data = await apiRequest<WorkspacePayload>('/api/workspace');
      setCourses(data.courses ?? []);
      setLessons(data.lessons ?? []);
      setAssignments(data.assignments ?? []);
      setSubmissions(data.submissions ?? []);
      setReleaseHistory(data.releaseHistory ?? []);
      setLiveSessions(data.liveSessions ?? []);
      setAttendance(data.attendance ?? []);
      setFiles(data.files ?? []);
      setFolders(data.folders ?? []);
      setRecommendations(data.recommendations ?? []);
      setAgentTasks(data.agentTasks ?? []);
      setAnnouncements(data.announcements ?? []);
      setQaPosts(data.qaPosts ?? []);
      setExams(data.exams ?? []);
      setStudents(data.students ?? []);
      setRemindedKeys(data.remindedKeys ?? {});
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to load workspace data.', 'error');
    } finally {
      setWorkspaceLoading(false);
    }
  }, [pushToast]);

  const logServerAudit = useCallback(
    (
      category: 'auth' | 'roster' | 'grades' | 'ai' | 'support',
      action: string,
      target: string,
      details: string
    ) => {
      apiRequest('/api/audit', {
        method: 'POST',
        body: { category, action, target, details },
      }).catch(() => {});
    },
    []
  );

  const refreshSupportUnread = useCallback(async () => {
    try {
      const data = await apiRequest<{
        conversations: { unreadByLecturer: number; status: string }[];
      }>('/api/support/inbox');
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
        if (authUserIdRef.current && authUserIdRef.current !== data.user.id) {
          clearGuestSupportSessionStorage();
          clearDomainState();
        }
        authUserIdRef.current = data.user.id;
        if (data.token) setMemoryToken(data.token);
        setAuthUser(data.user);
        setSessionExpiresAt(data.sessionExpiresAt ?? null);
        if (!data.user.welcomeTourSeen) {
          setTourOpen(true);
        }
        if (data.user.mustChangePassword) {
          clearDomainState();
        } else {
          setRoute((prev) => (prev.view === 'login' ? { view: 'home' } : prev));
          await refreshWorkspace();
        }
      } else {
        authUserIdRef.current = null;
        setAuthUser(null);
        setSessionExpiresAt(null);
        setMemoryToken(null);
        clearDomainState();
      }
    } catch {
      authUserIdRef.current = null;
      setAuthUser(null);
      clearDomainState();
    } finally {
      setAuthLoading(false);
    }
  }, [clearDomainState, refreshWorkspace]);

  // Initial session load + URL token handling (?tugas=<token>, ?reset=<token>, ?verifyEmail=<token>, ?view=login)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const resetTok = params.get('reset');
    const verifyEmailTok = params.get('verifyEmail');
    const tugasTok = params.get('tugas');
    const viewParam = params.get('view');

    const init = async () => {
      if (verifyEmailTok) {
        try {
          const res = await apiRequest<{ message: string; purpose: string; email: string }>(
            '/api/auth/verify-email',
            {
              method: 'POST',
              body: { token: verifyEmailTok },
            }
          );
          pushToast(res.message || 'Email address verified.', 'success');
        } catch (err) {
          pushToast(
            err instanceof Error ? err.message : 'Verification link is invalid or expired.',
            'error'
          );
        } finally {
          params.delete('verifyEmail');
          const nextSearch = params.toString();
          const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
          window.history.replaceState({}, '', cleanUrl);
        }
      }

      await refreshSession();

      if (resetTok) {
        setRoute({ view: 'login', resetToken: resetTok });
      } else if (tugasTok) {
        try {
          const pub = await apiRequest<{ assignment: Assignment; course: Course | null }>(
            `/api/public/assignments/${encodeURIComponent(tugasTok)}`
          );
          if (pub.course) {
            setCourses((prev) =>
              prev.some((c) => c.id === pub.course!.id) ? prev : [...prev, pub.course!]
            );
          }
          setAssignments((prev) =>
            prev.some((a) => a.id === pub.assignment.id) ? prev : [...prev, pub.assignment]
          );
          setRoute({
            view: 'assignment',
            courseId: pub.assignment.courseId,
            assignmentId: pub.assignment.id,
            viaToken: true,
          });
        } catch {
          pushToast('Assignment link not found or expired.', 'error');
        }
      } else if (viewParam === 'login') {
        setRoute({ view: 'login' });
      }
    };

    void init();

    const unsub = subscribeAuthSync((ev) => {
      if (ev.type === 'logout') {
        clearGuestSupportSessionStorage();
        authUserIdRef.current = null;
        setAuthUser(null);
        setSessionExpiresAt(null);
        setMemoryToken(null);
        setTourOpen(false);
        setChatOpen(false);
        setOpenChatThreadId(null);
        clearDomainState();
        setRoute({ view: 'login' });
        return;
      }

      // On account switch or login of a different user, clear previous user's state immediately
      // before fetching the new session so previous user's data is never shown.
      if (ev.type === 'switch' || (ev.userId && ev.userId !== authUserIdRef.current)) {
        clearGuestSupportSessionStorage();
        authUserIdRef.current = null;
        setAuthUser(null);
        setSessionExpiresAt(null);
        setMemoryToken(null);
        setChatOpen(false);
        setOpenChatThreadId(null);
        clearDomainState();
      }
      void refreshSession();
    });
    return unsub;
  }, [clearDomainState, pushToast, refreshSession]);

  useEffect(() => {
    if (authUser?.role === 'dosen' && !authUser.mustChangePassword) {
      refreshSupportUnread();
    }
  }, [authUser, refreshSupportUnread]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const prevUserId = authUserIdRef.current;
      const data = await apiRequest<{
        token: string;
        sessionExpiresAt: string;
        user: AuthUser;
      }>('/api/auth/login', {
        method: 'POST',
        body: { identifier, password },
      });
      clearGuestSupportSessionStorage();
      if (prevUserId && prevUserId !== data.user.id) {
        clearDomainState();
      }
      authUserIdRef.current = data.user.id;
      setMemoryToken(data.token);
      setAuthUser(data.user);
      setSessionExpiresAt(data.sessionExpiresAt);
      setWorkspaceClaimed(true);
      broadcastAuthChange(
        prevUserId && prevUserId !== data.user.id ? 'switch' : 'login',
        data.user.id
      );
      if (data.user.mustChangePassword) {
        clearDomainState();
      } else {
        await refreshWorkspace();
        if (!data.user.welcomeTourSeen) setTourOpen(true);
        const next = new URLSearchParams(window.location.search).get('next');
        const liveMatch = next?.match(/^\/app\/kelas-terjadwal\/([^/?#]+)\/([^/?#]+)/);
        if (liveMatch) setRoute({ view: 'live_class', courseId: decodeURIComponent(liveMatch[1]), sessionId: decodeURIComponent(liveMatch[2]) });
        else setRoute({ view: 'home' });
      }
      pushToast(`Welcome back, ${data.user.name}`, 'success');
    },
    [clearDomainState, pushToast, refreshWorkspace]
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
      clearGuestSupportSessionStorage();
      authUserIdRef.current = data.user.id;
      setMemoryToken(data.token);
      setAuthUser(data.user);
      setSessionExpiresAt(data.sessionExpiresAt);
      setWorkspaceClaimed(true);
      broadcastAuthChange('login', data.user.id);
      if (data.user.mustChangePassword) {
        clearDomainState();
      } else {
        await refreshWorkspace();
        if (!data.user.welcomeTourSeen) setTourOpen(true);
        setRoute({ view: 'home' });
      }
      pushToast(`Workspace initialized · Signed in as ${data.user.name}`, 'success');
    },
    [clearDomainState, pushToast, refreshWorkspace]
  );

  const logout = useCallback(async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    clearGuestSupportSessionStorage();
    authUserIdRef.current = null;
    setMemoryToken(null);
    setAuthUser(null);
    setSessionExpiresAt(null);
    setTourOpen(false);
    setChatOpen(false);
    setOpenChatThreadId(null);
    clearDomainState();
    broadcastAuthChange('logout', null);
    setRoute({ view: 'login' });
    pushToast('Signed out', 'info');
  }, [clearDomainState, pushToast]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const wasForced = Boolean(authUser?.mustChangePassword);
      const data = await apiRequest<{ user: AuthUser }>('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      authUserIdRef.current = data.user.id;
      setAuthUser(data.user);
      pushToast('Password updated', 'success');
      if (wasForced && !data.user.mustChangePassword) {
        await refreshWorkspace();
        setRoute({ view: 'home' });
        broadcastAuthChange('refresh', data.user.id);
      }
    },
    [authUser?.mustChangePassword, pushToast, refreshWorkspace]
  );

  const submitRecoveryEmail = useCallback(
    async (email: string) => {
      const data = await apiRequest<{ user: AuthUser; message: string }>(
        '/api/auth/recovery-email',
        {
          method: 'POST',
          body: { recoveryEmail: email },
        }
      );
      setAuthUser(data.user);
      clearRecoverySnooze(data.user.id);
      pushToast(
        data.message || 'Verification link sent. Verify your email before using it for resets.',
        'success'
      );
    },
    [pushToast]
  );

  const resendEmailVerification = useCallback(
    async (purpose: 'recovery_email' | 'primary_email') => {
      const data = await apiRequest<{ message: string }>('/api/auth/send-email-verification', {
        method: 'POST',
        body: { purpose },
      });
      pushToast(data.message || 'Verification link sent.', 'success');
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
    }) => {
      const data = await apiRequest<{ user: AuthUser; verificationSent?: boolean }>(
        '/api/auth/settings',
        {
          method: 'PATCH',
          body: patch,
        }
      );
      setAuthUser(data.user);
      if (patch.language && data.user.role === 'mahasiswa') {
        setStudents((prev) =>
          prev.map((s) => (s.id === data.user.id ? { ...s, language: patch.language! } : s))
        );
      }
      if (data.verificationSent) {
        clearRecoverySnooze(data.user.id);
        pushToast('Recovery email saved. Check your inbox for the verification link.', 'success');
      } else if (!patch.welcomeTourSeen && !patch.recoveryPromptDismissed) {
        pushToast('Settings saved', 'success');
      }
    },
    [pushToast]
  );

  const markCourseAnnouncementsRead = useCallback(
    async (courseId: string) => {
      const prevSnapshot = announcements;
      try {
        await apiRequest(`/api/courses/${encodeURIComponent(courseId)}/announcements/read`, {
          method: 'POST',
        });
        setAnnouncements((prev) =>
          prev.map((a) => (a.courseId === courseId && a.unread ? { ...a, unread: false } : a))
        );
      } catch (err) {
        setAnnouncements(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Could not update announcement status.', 'error');
      }
    },
    [announcements, pushToast]
  );

  const openChat = useCallback((threadId?: string) => {
    if (threadId) setOpenChatThreadId(threadId);
    setChatOpen(true);
  }, []);

  const navigate = useCallback(
    (next: ActiveRoute) => {
      if (next.view === 'help') {
        setChatOpen(true);
        return;
      }
      setRoute(next);
      if (next.view === 'course' && role === 'mahasiswa') {
        void markCourseAnnouncementsRead(next.courseId);
      }
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [role, markCourseAnnouncementsRead]
  );

  const getCourseById = useCallback(
    (courseId: string) => courses.find((c) => c.id === courseId),
    [courses]
  );
  const getStudentById = useCallback(
    (studentId: string) => students.find((s) => s.id === studentId),
    [students]
  );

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
        const sub = submissions.find(
          (s) => s.assignmentId === a.id && s.studentId === currentStudent.id
        );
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
    (
      courseId: string,
      studentId: string = currentStudent.id,
      includeUnreleased = false
    ): number | null => {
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
      const attachedFiles = files.filter(
        (f) => f.courseId === courseId && f.attachedToAI && !f.trashed
      );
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

  // ==========================================
  // COURSE, RPS, ROSTER & ATTENDANCE MUTATIONS
  // ==========================================
  const createCourse = useCallback(
    async (input: NewCourseInput): Promise<Course | null> => {
      const prevSnapshot = courses;
      const requestId = generateRequestId();
      try {
        const data = await apiRequest<{ course: Course }>('/api/courses', {
          method: 'POST',
          requestId,
          body: {
            code: input.code.trim().toUpperCase(),
            title: input.title.trim(),
            semester: input.semester.trim() || 'Ganjil 2026/2027',
            scheduleLabel: input.scheduleLabel,
            room: input.room,
            accentColor: input.accentColor,
            coverImage: input.coverImage,
          },
        });
        setCourses((prev) => [data.course, ...prev.filter((c) => c.id !== data.course.id)]);
        pushToast(`Created course ${data.course.code}`, 'success');
        return data.course;
      } catch (err) {
        setCourses(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to create course.', 'error');
        return null;
      }
    },
    [courses, pushToast]
  );

  const updateCourseRPS = useCallback(
    async (courseId: string, sections: CourseSection[]) => {
      const prevSnapshot = courses;
      try {
        const data = await apiRequest<{ courseId: string; sections: CourseSection[] }>(
          `/api/courses/${encodeURIComponent(courseId)}/rps`,
          {
            method: 'PATCH',
            body: { sections },
          }
        );
        setCourses((prev) =>
          prev.map((c) => (c.id === courseId ? { ...c, sections: data.sections } : c))
        );
        pushToast('RPS lesson plan saved', 'success');
      } catch (err) {
        setCourses(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to save RPS plan.', 'error');
      }
    },
    [courses, pushToast]
  );

  const resolveCourseRpsDiff = useCallback(
    async (
      courseId: string,
      proposed: CourseSection[],
      decisions: Record<string, 'accept' | 'reject'>
    ): Promise<CourseSection[] | null> => {
      const prevSnapshot = courses;
      try {
        const data = await apiRequest<{ courseId: string; sections: CourseSection[] }>(
          `/api/courses/${encodeURIComponent(courseId)}/rps/diff/resolve`,
          {
            method: 'POST',
            body: { proposed, decisions },
          }
        );
        setCourses((prev) =>
          prev.map((c) => (c.id === courseId ? { ...c, sections: data.sections } : c))
        );
        pushToast('RPS diff decisions applied', 'success');
        return data.sections;
      } catch (err) {
        setCourses(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to apply RPS diff.', 'error');
        return null;
      }
    },
    [courses, pushToast]
  );

  const updateCourseAILimits = useCallback(
    async (courseId: string, limits: StudentAILimits) => {
      const prevSnapshot = courses;
      try {
        const data = await apiRequest<{ courseId: string; limits: StudentAILimits }>(
          `/api/courses/${encodeURIComponent(courseId)}/ai-limits`,
          {
            method: 'PATCH',
            body: { limits },
          }
        );
        setCourses((prev) =>
          prev.map((c) => (c.id === courseId ? { ...c, studentAILimits: data.limits } : c))
        );
        pushToast('Student AI assistant limits updated', 'success');
      } catch (err) {
        setCourses(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to update AI limits.', 'error');
      }
    },
    [courses, pushToast]
  );

  const incrementStudentAIUsage = useCallback((courseId: string, usedToday?: number) => {
    setCourses((prev) => prev.map((course) => course.id === courseId ? {
      ...course,
      studentAILimits: { ...course.studentAILimits, usedToday: usedToday ?? course.studentAILimits.usedToday + 1 },
    } : course));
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
            email: r.email ?? `${r.nim}@laraslernen.com`,
            major: r.major ?? 'General Studies',
            year: r.year ?? 'Semester 1',
            initials: r.initials ?? 'ST',
            language: r.language ?? 'id',
            mustChangePassword: true,
            activatedBy: r.activatedBy ?? 'Lecturer',
            activatedAt: r.activatedAt ?? 'Today',
            practiceSessionsCount: r.practiceSessionsCount ?? 0,
            feedbackUptakeRate: r.feedbackUptakeRate ?? 100,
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
    async (sessionId: string, studentId: string, status: AttendanceStatus) => {
      const prevSnapshot = attendance;
      try {
        const data = await apiRequest<{
          sessionId: string;
          studentId: string;
          status: AttendanceStatus;
        }>(`/api/attendance/${encodeURIComponent(sessionId)}/status`, {
          method: 'PATCH',
          body: { studentId, status },
        });
        setAttendance((prev) =>
          prev.map((sess) =>
            sess.id === data.sessionId
              ? { ...sess, records: { ...sess.records, [data.studentId]: data.status } }
              : sess
          )
        );
      } catch (err) {
        setAttendance(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to update attendance.', 'error');
      }
    },
    [attendance, pushToast]
  );

  const createAttendanceSession = useCallback(
    async (courseId: string, title: string, date: string) => {
      const prevSnapshot = attendance;
      try {
        const data = await apiRequest<{ session: AttendanceSession }>(
          `/api/courses/${encodeURIComponent(courseId)}/attendance`,
          {
            method: 'POST',
            body: { title, date },
          }
        );
        setAttendance((prev) => [data.session, ...prev.filter((a) => a.id !== data.session.id)]);
        pushToast(`Attendance sheet created for "${data.session.title}"`, 'success');
      } catch (err) {
        setAttendance(prevSnapshot);
        pushToast(
          err instanceof Error ? err.message : 'Failed to create attendance sheet.',
          'error'
        );
      }
    },
    [attendance, pushToast]
  );

  // ==========================================
  // LIVE CLASS & ACTIVITY BUILDER MUTATIONS
  // ==========================================
  const createLiveSession = useCallback(
    async (
      courseId: string,
      title: string,
      scheduledDate: string,
      startTime: string
    ): Promise<LiveClassSession | null> => {
      const prevSnapshot = liveSessions;
      try {
        const data = await apiRequest<{ session: LiveClassSession }>(
          `/api/courses/${encodeURIComponent(courseId)}/live-sessions`,
          {
            method: 'POST',
            body: { title, scheduledDate, startTime },
          }
        );
        setLiveSessions((prev) => [data.session, ...prev.filter((s) => s.id !== data.session.id)]);
        pushToast(`Created draft live class "${data.session.title}"`, 'success');
        return data.session;
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to create live session.', 'error');
        return null;
      }
    },
    [liveSessions, pushToast]
  );

  const updateLiveSessionMeta = useCallback(
    async (sessionId: string, patch: { title?: string }) => {
      const prevSnapshot = liveSessions;
      try {
        const data = await apiRequest<{ sessionId: string; title?: string }>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/meta`,
          {
            method: 'PATCH',
            body: patch,
          }
        );
        setLiveSessions((prev) =>
          prev.map((sess) =>
            sess.id === sessionId
              ? { ...sess, title: data.title !== undefined ? data.title : sess.title }
              : sess
          )
        );
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to update session title.', 'error');
      }
    },
    [liveSessions, pushToast]
  );

  const updateLiveSessionElements = useCallback(
    async (sessionId: string, elements: ActivityElement[], saveVersionLabel?: string) => {
      const prevSnapshot = liveSessions;
      try {
        const data = await apiRequest<{
          sessionId: string;
          elements?: ActivityElement[];
          versions?: LiveClassSession['versions'];
        }>(`/api/live-sessions/${encodeURIComponent(sessionId)}/elements`, {
          method: 'PATCH',
          body: { elements, saveVersionLabel },
        });
        setLiveSessions((prev) =>
          prev.map((sess) =>
            sess.id === sessionId
              ? {
                  ...sess,
                  elements: data.elements ?? elements,
                  versions: data.versions ?? sess.versions,
                }
              : sess
          )
        );
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(
          err instanceof Error ? err.message : 'Failed to save live class blocks.',
          'error'
        );
      }
    },
    [liveSessions, pushToast]
  );

  const restoreLiveSessionVersion = useCallback(
    async (sessionId: string, versionId: string) => {
      const prevSnapshot = liveSessions;
      try {
        const data = await apiRequest<{ sessionId: string; elements: ActivityElement[]; versions?: ActivityVersion[] }>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/restore-version`,
          {
            method: 'POST',
            body: { versionId },
          }
        );
        setLiveSessions((prev) =>
          prev.map((sess) =>
            sess.id === sessionId
              ? { ...sess, elements: data.elements, ...(data.versions ? { versions: data.versions } : {}) }
              : sess
          )
        );
        pushToast('Restored selected activity version', 'success');
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to restore version.', 'error');
      }
    },
    [liveSessions, pushToast]
  );

  const publishLiveSession = useCallback(
    async (sessionId: string, status: LiveClassSession['status']) => {
      const prevSnapshot = liveSessions;
      try {
        const data = await apiRequest<{
          sessionId: string;
          status: LiveClassSession['status'];
          joinWindowOpen: boolean;
        }>(`/api/live-sessions/${encodeURIComponent(sessionId)}/publish`, {
          method: 'POST',
          body: { status },
        });
        setLiveSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? { ...s, status: data.status, joinWindowOpen: data.joinWindowOpen }
              : s
          )
        );
        pushToast(
          data.status === 'live'
            ? 'Live class is now open for student check-in'
            : `Session saved as ${data.status}`,
          'success'
        );
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(
          err instanceof Error ? err.message : 'Failed to update live session status.',
          'error'
        );
      }
    },
    [liveSessions, pushToast]
  );

  const checkInLiveSession = useCallback(
    async (sessionId: string) => {
      const prevSnapshot = liveSessions;
      try {
        const data = await apiRequest<{
          sessionId: string;
          attempt: LiveClassSession['attempts'][string];
        }>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/check-in`,
          { method: 'POST' }
        );
        setLiveSessions((prev) =>
          prev.map((sess) =>
            sess.id === sessionId
              ? {
                  ...sess,
                  attempts: { ...sess.attempts, [data.attempt.studentId]: data.attempt },
                }
              : sess
          )
        );
        pushToast('Checked in to live class', 'success');
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to check in.', 'error');
      }
    },
    [liveSessions, pushToast]
  );

  const saveLiveAnswer = useCallback(
    async (sessionId: string, answers: Record<string, unknown>, baseRevision: number, requestId: string) => {
        const data = await apiRequest<{
          sessionId: string;
          attempt: LiveClassSession['attempts'][string];
        }>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/answer`,
          {
            method: 'POST',
            body: { answers, baseRevision, requestId },
            requestId,
          }
        );
        setLiveSessions((prev) =>
          prev.map((sess) =>
            sess.id === sessionId
              ? {
                  ...sess,
                  attempts: { ...sess.attempts, [data.attempt.studentId]: data.attempt },
                }
              : sess
          )
        );
        return { revision: data.attempt.revision };
    },
    []
  );

  const submitLiveSession = useCallback(
    async (sessionId: string): Promise<boolean> => {
      const prevSnapshot = liveSessions;
      try {
        const data = await apiRequest<{
          sessionId: string;
          attempt: LiveClassSession['attempts'][string];
        }>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/submit`,
          { method: 'POST' }
        );
        setLiveSessions((prev) =>
          prev.map((sess) =>
            sess.id === sessionId
              ? {
                  ...sess,
                  attempts: { ...sess.attempts, [data.attempt.studentId]: data.attempt },
                }
              : sess
          )
        );
        pushToast('Live class answers submitted · Results unlocked', 'success');
        return true;
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(
          err instanceof Error ? err.message : 'Failed to submit live class answers.',
          'error'
        );
        return false;
      }
    },
    [liveSessions, pushToast]
  );

  const gradeLiveAttempt = useCallback(
    async (sessionId: string, studentId: string, score: number, feedback: string) => {
      const prevSnapshot = liveSessions;
      try {
        const data = await apiRequest<{
          sessionId: string;
          attempt: LiveClassSession['attempts'][string];
        }>(
          `/api/live-sessions/${encodeURIComponent(sessionId)}/grade`,
          {
            method: 'POST',
            body: { studentId, score, feedback },
          }
        );
        setLiveSessions((prev) =>
          prev.map((sess) =>
            sess.id === sessionId
              ? {
                  ...sess,
                  attempts: { ...sess.attempts, [data.attempt.studentId]: data.attempt },
                }
              : sess
          )
        );
        pushToast('Live class feedback saved', 'success');
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(
          err instanceof Error ? err.message : 'Failed to save live class grade.',
          'error'
        );
      }
    },
    [liveSessions, pushToast]
  );

  // ==========================================
  // LESSONS & ASSIGNMENTS MUTATIONS
  // ==========================================
  const toggleLessonComplete = useCallback(
    async (lessonId: string) => {
      const prevSnapshot = lessons;
      try {
        const data = await apiRequest<{ lessonId: string; completed: boolean }>(
          `/api/lessons/${encodeURIComponent(lessonId)}/toggle-complete`,
          { method: 'POST' }
        );
        setLessons((prev) =>
          prev.map((l) => {
            if (l.id !== lessonId) return l;
            return {
              ...l,
              completed: data.completed,
              studentsCompletedCount: data.completed
                ? l.studentsCompletedCount + (l.completed ? 0 : 1)
                : Math.max(0, l.studentsCompletedCount - (l.completed ? 1 : 0)),
            };
          })
        );
        pushToast(data.completed ? 'Lesson marked done' : 'Lesson marked incomplete', 'info');
      } catch (err) {
        setLessons(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to update lesson status.', 'error');
      }
    },
    [lessons, pushToast]
  );

  const addLesson = useCallback(
    async (courseId: string, input: NewLessonInput): Promise<Lesson | null> => {
      const prevSnapshot = lessons;
      try {
        const data = await apiRequest<{ lesson: Lesson }>(
          `/api/courses/${encodeURIComponent(courseId)}/lessons`,
          {
            method: 'POST',
            body: input,
          }
        );
        setLessons((prev) => [...prev.filter((l) => l.id !== data.lesson.id), data.lesson]);
        pushToast(`Published lesson "${data.lesson.title}"`, 'success');
        return data.lesson;
      } catch (err) {
        setLessons(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to create lesson.', 'error');
        return null;
      }
    },
    [lessons, pushToast]
  );

  const updateLessonElements = useCallback(
    async (
      lessonId: string,
      elements: ActivityElement[],
      meta?: {
        title?: string;
        topic?: string;
        duration?: string;
        week?: number;
        saveVersionLabel?: string;
      }
    ) => {
      const prevSnapshot = lessons;
      try {
        const data = await apiRequest<{
          lessonId: string;
          title?: string;
          topic?: string;
          duration?: string;
          week?: number;
          summary?: string;
          elements?: ActivityElement[];
          versions?: Lesson['versions'];
        }>(`/api/lessons/${encodeURIComponent(lessonId)}/elements`, {
          method: 'PATCH',
          body: { elements, meta },
        });
        setLessons((prev) =>
          prev.map((les) =>
            les.id === lessonId
              ? {
                  ...les,
                  title: data.title ?? les.title,
                  topic: data.topic ?? les.topic,
                  duration: data.duration ?? les.duration,
                  week: data.week ?? les.week,
                  summary: data.summary ?? les.summary,
                  elements: data.elements ?? elements,
                  versions: data.versions ?? les.versions,
                }
              : les
          )
        );
      } catch (err) {
        setLessons(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to save lesson blocks.', 'error');
      }
    },
    [lessons, pushToast]
  );

  const restoreLessonVersion = useCallback(
    async (lessonId: string, versionId: string) => {
      const prevSnapshot = lessons;
      try {
        const data = await apiRequest<{ lessonId: string; elements: ActivityElement[] }>(
          `/api/lessons/${encodeURIComponent(lessonId)}/restore-version`,
          {
            method: 'POST',
            body: { versionId },
          }
        );
        setLessons((prev) =>
          prev.map((les) => (les.id === lessonId ? { ...les, elements: data.elements } : les))
        );
        pushToast('Restored selected lesson version', 'success');
      } catch (err) {
        setLessons(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to restore lesson version.', 'error');
      }
    },
    [lessons, pushToast]
  );

  const addAssignment = useCallback(
    async (courseId: string, input: NewAssignmentInput): Promise<Assignment | null> => {
      const prevSnapshot = assignments;
      try {
        const data = await apiRequest<{ assignment: Assignment }>(
          `/api/courses/${encodeURIComponent(courseId)}/assignments`,
          {
            method: 'POST',
            body: input,
          }
        );
        setAssignments((prev) => [
          data.assignment,
          ...prev.filter((a) => a.id !== data.assignment.id),
        ]);
        pushToast(`Published "${data.assignment.title}"`, 'success');
        return data.assignment;
      } catch (err) {
        setAssignments(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to create assignment.', 'error');
        return null;
      }
    },
    [assignments, pushToast]
  );

  const updateAssignmentElements = useCallback(
    async (
      assignmentId: string,
      elements: ActivityElement[],
      meta?: {
        title?: string;
        dueDate?: string;
        dueTime?: string;
        points?: number;
        saveVersionLabel?: string;
      }
    ) => {
      const prevSnapshot = assignments;
      try {
        const data = await apiRequest<{ assignment: Assignment }>(
          `/api/assignments/${encodeURIComponent(assignmentId)}/elements`,
          {
            method: 'PATCH',
            body: { elements, meta },
          }
        );
        if (data.assignment) {
          setAssignments((prev) =>
            prev.map((asg) => (asg.id === assignmentId ? data.assignment : asg))
          );
        }
      } catch (err) {
        setAssignments(prevSnapshot);
        pushToast(
          err instanceof Error ? err.message : 'Failed to save assignment blocks.',
          'error'
        );
      }
    },
    [assignments, pushToast]
  );

  const restoreAssignmentVersion = useCallback(
    async (assignmentId: string, versionId: string) => {
      const prevSnapshot = assignments;
      try {
        const data = await apiRequest<{ assignment: Assignment }>(
          `/api/assignments/${encodeURIComponent(assignmentId)}/restore-version`,
          {
            method: 'POST',
            body: { versionId },
          }
        );
        if (data.assignment) {
          setAssignments((prev) =>
            prev.map((asg) => (asg.id === assignmentId ? data.assignment : asg))
          );
        }
        pushToast('Restored selected assignment version', 'success');
      } catch (err) {
        setAssignments(prevSnapshot);
        pushToast(
          err instanceof Error ? err.message : 'Failed to restore assignment version.',
          'error'
        );
      }
    },
    [assignments, pushToast]
  );

  const submitAssignment = useCallback(
    async (
      assignmentId: string,
      payload: {
        mode: 'typed' | 'file' | 'audio' | 'paper_scan';
        textResponse?: string;
        attachmentName?: string;
        audioDurationSec?: number;
        onBehalfOfStudentId?: string;
      }
    ) => {
      const prevSnapshot = submissions;
      const asg = assignments.find((a) => a.id === assignmentId);
      try {
        const data = await apiRequest<{ submission: Submission }>(
          `/api/assignments/${encodeURIComponent(assignmentId)}/submit`,
          {
            method: 'POST',
            body: payload,
          }
        );
        setSubmissions((prev) => {
          const idx = prev.findIndex((s) => s.id === data.submission.id);
          if (idx >= 0) {
            const copy = [...prev];
            copy[idx] = data.submission;
            return copy;
          }
          return [data.submission, ...prev];
        });
        pushToast(
          payload.onBehalfOfStudentId
            ? `Submitted scanned paper for ${students.find((s) => s.id === payload.onBehalfOfStudentId)?.name ?? 'student'}`
            : `Handed in "${asg?.title ?? 'Assignment'}"`,
          'success'
        );
      } catch (err) {
        setSubmissions(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to submit assignment.', 'error');
      }
    },
    [assignments, pushToast, students, submissions]
  );

  const gradeSubmission = useCallback(
    async (
      submissionId: string,
      score: number,
      rubricScores: Record<string, number>,
      feedback: string,
      releaseNow: boolean
    ) => {
      const prevSubmissions = submissions;
      const prevHistory = releaseHistory;
      try {
        const data = await apiRequest<{
          submission: Submission;
          releaseRecord?: GradeReleaseRecord;
        }>(`/api/submissions/${encodeURIComponent(submissionId)}/grade`, {
          method: 'POST',
          body: { score, rubricScores, feedback, releaseNow },
        });
        setSubmissions((prev) =>
          prev.map((s) => (s.id === submissionId ? data.submission : s))
        );
        if (data.releaseRecord) {
          setReleaseHistory((prev) => [
            data.releaseRecord!,
            ...prev.filter((r) => r.id !== data.releaseRecord!.id),
          ]);
        }
        pushToast(
          releaseNow ? 'Grade published to student' : 'Grade saved as draft (not yet released)',
          'success'
        );
      } catch (err) {
        setSubmissions(prevSubmissions);
        setReleaseHistory(prevHistory);
        pushToast(err instanceof Error ? err.message : 'Failed to save grade.', 'error');
      }
    },
    [pushToast, releaseHistory, submissions]
  );

  const releaseSubmission = useCallback(
    async (submissionId: string) => {
      const prevSubmissions = submissions;
      const prevHistory = releaseHistory;
      try {
        const data = await apiRequest<{
          submission: Submission;
          releaseRecord?: GradeReleaseRecord;
          alreadyReleased: boolean;
        }>(`/api/submissions/${encodeURIComponent(submissionId)}/release`, {
          method: 'POST',
        });
        setSubmissions((prev) =>
          prev.map((s) => (s.id === submissionId ? data.submission : s))
        );
        if (data.releaseRecord) {
          setReleaseHistory((prev) => [
            data.releaseRecord!,
            ...prev.filter((r) => r.id !== data.releaseRecord!.id),
          ]);
        }
        pushToast(
          data.alreadyReleased ? 'Grade was already released' : 'Grade released to student',
          'success'
        );
      } catch (err) {
        setSubmissions(prevSubmissions);
        setReleaseHistory(prevHistory);
        pushToast(err instanceof Error ? err.message : 'Failed to release grade.', 'error');
      }
    },
    [pushToast, releaseHistory, submissions]
  );

  const releaseBatchForCourseOrAssignment = useCallback(
    async (courseId?: string, assignmentId?: string): Promise<number> => {
      const prevSubmissions = submissions;
      const prevHistory = releaseHistory;
      try {
        const data = await apiRequest<{
          count: number;
          releasedIds: string[];
          releasedAt?: string;
          releaseRecord?: GradeReleaseRecord;
        }>('/api/grades/release-batch', {
          method: 'POST',
          body: { courseId, assignmentId },
        });
        if (data.count === 0) return 0;
        const ids = new Set(data.releasedIds);
        setSubmissions((prev) =>
          prev.map((s) =>
            ids.has(s.id) ? { ...s, released: true, releasedAt: data.releasedAt ?? 'Just now' } : s
          )
        );
        if (data.releaseRecord) {
          setReleaseHistory((prev) => [
            data.releaseRecord!,
            ...prev.filter((r) => r.id !== data.releaseRecord!.id),
          ]);
        }
        pushToast(`Released ${data.count} grade(s) to students`, 'success');
        return data.count;
      } catch (err) {
        setSubmissions(prevSubmissions);
        setReleaseHistory(prevHistory);
        pushToast(err instanceof Error ? err.message : 'Failed to release grades.', 'error');
        return 0;
      }
    },
    [pushToast, releaseHistory, submissions]
  );

  const overrideSubmissionGrade = useCallback(
    async (submissionId: string, overrideScore: number, reason: string) => {
      const prevSnapshot = submissions;
      try {
        const data = await apiRequest<{ submission: Submission }>(
          `/api/submissions/${encodeURIComponent(submissionId)}/override`,
          {
            method: 'POST',
            body: { overrideScore, reason },
          }
        );
        setSubmissions((prev) =>
          prev.map((s) => (s.id === submissionId ? data.submission : s))
        );
        pushToast('Manual grade override recorded in audit log', 'success');
      } catch (err) {
        setSubmissions(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to override grade.', 'error');
      }
    },
    [pushToast, submissions]
  );

  const addSubmissionAnnotation = useCallback(
    async (submissionId: string, quote: string, comment: string) => {
      const prevSnapshot = submissions;
      try {
        const data = await apiRequest<{ submission: Submission }>(
          `/api/submissions/${encodeURIComponent(submissionId)}/annotations`,
          {
            method: 'POST',
            body: { quote, comment },
          }
        );
        setSubmissions((prev) =>
          prev.map((s) => (s.id === submissionId ? data.submission : s))
        );
        pushToast('Inline annotation added', 'info');
      } catch (err) {
        setSubmissions(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to add annotation.', 'error');
      }
    },
    [pushToast, submissions]
  );

  const setSubmissionAIDraft = useCallback(
    async (submissionId: string, draft: AIDraftEvaluation) => {
      const prevSnapshot = submissions;
      try {
        const data = await apiRequest<{ submission: Submission }>(
          `/api/submissions/${encodeURIComponent(submissionId)}/ai-draft`,
          {
            method: 'POST',
            body: { draft },
          }
        );
        setSubmissions((prev) =>
          prev.map((s) => (s.id === submissionId ? data.submission : s))
        );
      } catch (err) {
        setSubmissions(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to save AI draft.', 'error');
      }
    },
    [pushToast, submissions]
  );

  const flagAIMissedError = useCallback(
    async (submissionId: string, errorNote: string) => {
      const prevSnapshot = submissions;
      try {
        const data = await apiRequest<{ submission: Submission }>(
          `/api/submissions/${encodeURIComponent(submissionId)}/ai-missed-error`,
          {
            method: 'POST',
            body: { errorNote },
          }
        );
        setSubmissions((prev) =>
          prev.map((s) => (s.id === submissionId ? data.submission : s))
        );
        pushToast('Logged error missed by AI draft', 'info');
      } catch (err) {
        setSubmissions(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to log AI error note.', 'error');
      }
    },
    [pushToast, submissions]
  );

  const markFeedbackRead = useCallback(
    async (submissionId: string, actedOn?: boolean) => {
      const prevSnapshot = submissions;
      try {
        const data = await apiRequest<{ submission: Submission }>(
          `/api/submissions/${encodeURIComponent(submissionId)}/feedback-read`,
          {
            method: 'POST',
            body: { actedOn },
          }
        );
        setSubmissions((prev) =>
          prev.map((s) => (s.id === submissionId ? data.submission : s))
        );
        if (actedOn) pushToast('Marked feedback as acted on', 'success');
      } catch (err) {
        setSubmissions(prevSnapshot);
        pushToast(
          err instanceof Error ? err.message : 'Failed to update feedback status.',
          'error'
        );
      }
    },
    [pushToast, submissions]
  );

  // ==========================================
  // FILES & FOLDERS (PRIVATE STORAGE + SIGNED URLS)
  // ==========================================
  const uploadCourseFile = useCallback(
    async (
      courseId: string,
      name: string,
      kind: CourseFileKind,
      size: string,
      extractedText: string,
      folderId: string | null = null,
      fileOptions?: { mimeType?: string; contentBase64?: string }
    ): Promise<CourseFile | null> => {
      const prevSnapshot = files;
      try {
        const data = await apiRequest<{ file: CourseFile }>(
          `/api/courses/${encodeURIComponent(courseId)}/files`,
          {
            method: 'POST',
            body: {
              name,
              kind,
              size,
              extractedText,
              folderId,
              mimeType: fileOptions?.mimeType,
              contentBase64: fileOptions?.contentBase64,
            },
          }
        );
        setFiles((prev) => [data.file, ...prev.filter((f) => f.id !== data.file.id)]);
        pushToast(`Uploaded "${data.file.name}"`, 'success');
        return data.file;
      } catch (err) {
        setFiles(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'File upload failed.', 'error');
        return null;
      }
    },
    [files, pushToast]
  );

  const downloadCourseFile = useCallback(
    async (fileId: string) => {
      try {
        const data = await apiRequest<{
          signedUrl: string;
          expiresAt: string;
          fileName: string;
        }>(`/api/files/${encodeURIComponent(fileId)}/download-url`);
        const a = document.createElement('a');
        a.href = data.signedUrl;
        a.download = data.fileName;
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Could not prepare file download.', 'error');
      }
    },
    [pushToast]
  );

  const createFolder = useCallback(
    async (
      courseId: string,
      parentId: string | null,
      name: string
    ): Promise<CourseFolder | null> => {
      const prevSnapshot = folders;
      try {
        const data = await apiRequest<{ folder: CourseFolder }>(
          `/api/courses/${encodeURIComponent(courseId)}/folders`,
          {
            method: 'POST',
            body: { parentId, name },
          }
        );
        setFolders((prev) => [...prev.filter((f) => f.id !== data.folder.id), data.folder]);
        pushToast(`Created folder "${data.folder.name}"`, 'success');
        return data.folder;
      } catch (err) {
        setFolders(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to create folder.', 'error');
        return null;
      }
    },
    [folders, pushToast]
  );

  const renameFolder = useCallback(
    async (folderId: string, newName: string) => {
      const clean = newName.trim();
      if (!clean) return;
      const prevSnapshot = folders;
      try {
        const data = await apiRequest<{ folder: CourseFolder }>(
          `/api/folders/${encodeURIComponent(folderId)}`,
          {
            method: 'PATCH',
            body: { name: clean },
          }
        );
        setFolders((prev) => prev.map((f) => (f.id === folderId ? data.folder : f)));
        pushToast(`Renamed folder to "${data.folder.name}"`, 'info');
      } catch (err) {
        setFolders(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to rename folder.', 'error');
      }
    },
    [folders, pushToast]
  );

  const deleteFolder = useCallback(
    async (folderId: string) => {
      const prevFolders = folders;
      const prevFiles = files;
      try {
        await apiRequest(`/api/folders/${encodeURIComponent(folderId)}`, {
          method: 'DELETE',
        });
        const toRemove = new Set<string>([folderId]);
        let changed = true;
        while (changed) {
          changed = false;
          for (const f of prevFolders) {
            if (f.parentId && toRemove.has(f.parentId) && !toRemove.has(f.id)) {
              toRemove.add(f.id);
              changed = true;
            }
          }
        }
        setFolders((prev) => prev.filter((f) => !toRemove.has(f.id)));
        setFiles((prev) =>
          prev.map((file) =>
            file.folderId && toRemove.has(file.folderId)
              ? { ...file, folderId: null, trashed: true }
              : file
          )
        );
        pushToast('Folder deleted (contained files moved to Trash)', 'info');
      } catch (err) {
        setFolders(prevFolders);
        setFiles(prevFiles);
        pushToast(err instanceof Error ? err.message : 'Failed to delete folder.', 'error');
      }
    },
    [files, folders, pushToast]
  );

  const patchFile = useCallback(
    async (fileId: string, body: Record<string, unknown>, successToast?: { msg: string; tone?: 'success' | 'info' }) => {
      const prevSnapshot = files;
      try {
        const data = await apiRequest<{ file: CourseFile }>(
          `/api/files/${encodeURIComponent(fileId)}`,
          {
            method: 'PATCH',
            body,
          }
        );
        setFiles((prev) => prev.map((f) => (f.id === fileId ? data.file : f)));
        if (successToast) pushToast(successToast.msg, successToast.tone ?? 'info');
      } catch (err) {
        setFiles(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to update file.', 'error');
      }
    },
    [files, pushToast]
  );

  const renameFile = useCallback(
    async (fileId: string, newName: string) => {
      const clean = newName.trim();
      if (!clean) return;
      await patchFile(fileId, { action: 'rename', name: clean }, { msg: `Renamed to "${clean}"`, tone: 'info' });
    },
    [patchFile]
  );

  const moveFileToFolder = useCallback(
    async (fileId: string, targetFolderId: string | null, targetCourseId?: string) => {
      await patchFile(
        fileId,
        { action: 'move', folderId: targetFolderId, courseId: targetCourseId },
        { msg: 'File moved', tone: 'success' }
      );
    },
    [patchFile]
  );

  const toggleFileStar = useCallback(
    async (fileId: string) => {
      await patchFile(fileId, { action: 'toggle_star' });
    },
    [patchFile]
  );

  const toggleFileTag = useCallback(
    async (fileId: string, tag: FileTagColor) => {
      await patchFile(fileId, { action: 'toggle_tag', tag });
    },
    [patchFile]
  );

  const trashFile = useCallback(
    async (fileId: string) => {
      await patchFile(fileId, { action: 'trash' }, { msg: 'Moved to Trash', tone: 'info' });
    },
    [patchFile]
  );

  const restoreTrashedFile = useCallback(
    async (fileId: string) => {
      const prevSnapshot = files;
      try {
        const data = await apiRequest<{ file: CourseFile }>(
          `/api/files/${encodeURIComponent(fileId)}/restore`,
          { method: 'POST' }
        );
        if (data.file) {
          setFiles((prev) => prev.map((f) => (f.id === fileId ? data.file : f)));
        }
        pushToast('Restored from Trash', 'success');
      } catch (err) {
        setFiles(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to restore file.', 'error');
      }
    },
    [files, pushToast]
  );

  const permanentlyDeleteFile = useCallback(
    async (fileId: string) => {
      const prevSnapshot = files;
      try {
        await apiRequest(`/api/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
        setFiles((prev) => prev.filter((f) => f.id !== fileId));
        pushToast('Permanently deleted file', 'info');
      } catch (err) {
        setFiles(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to delete file.', 'error');
      }
    },
    [files, pushToast]
  );

  const emptyTrash = useCallback(
    async (courseId?: string) => {
      const prevSnapshot = files;
      try {
        const data = await apiRequest<{ deletedIds: string[] }>('/api/files/empty-trash', {
          method: 'POST',
          body: { courseId },
        });
        const removed = new Set(data.deletedIds);
        setFiles((prev) => prev.filter((f) => !removed.has(f.id)));
        pushToast('Trash emptied', 'info');
      } catch (err) {
        setFiles(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to empty trash.', 'error');
      }
    },
    [files, pushToast]
  );

  const snapshotFileVersion = useCallback(
    async (fileId: string, label: string, newText?: string) => {
      await patchFile(
        fileId,
        { action: 'snapshot_version', label, newText },
        { msg: 'File version snapshot saved', tone: 'success' }
      );
    },
    [patchFile]
  );

  const restoreFileVersion = useCallback(
    async (fileId: string, versionId: string) => {
      await patchFile(
        fileId,
        { action: 'restore_version', versionId },
        { msg: 'Restored file version', tone: 'success' }
      );
    },
    [patchFile]
  );

  const toggleFileAIContext = useCallback(
    async (fileId: string) => {
      await patchFile(fileId, { action: 'toggle_ai_context' });
    },
    [patchFile]
  );

  const setFileAISuggestions = useCallback(
    async (fileId: string, suggestions: string) => {
      await patchFile(fileId, { action: 'set_ai_suggestions', aiSuggestions: suggestions });
    },
    [patchFile]
  );

  // ==========================================
  // RECOMMENDATIONS & AGENT TASKS
  // ==========================================
  const updateRecommendationStatus = useCallback(
    async (recId: string, status: AIRecommendation['status']) => {
      const prevSnapshot = recommendations;
      try {
        const data = await apiRequest<{ id: string; status: AIRecommendation['status'] }>(
          `/api/recommendations/${encodeURIComponent(recId)}`,
          {
            method: 'PATCH',
            body: { status },
          }
        );
        setRecommendations((prev) =>
          prev.map((r) => (r.id === recId ? { ...r, status: data.status } : r))
        );
        pushToast(
          status === 'approved' ? 'Recommendation approved' : 'Recommendation dismissed',
          'info'
        );
      } catch (err) {
        setRecommendations(prevSnapshot);
        pushToast(
          err instanceof Error ? err.message : 'Failed to update recommendation.',
          'error'
        );
      }
    },
    [pushToast, recommendations]
  );

  const launchAgentTask = useCallback(
    async (courseId: string, title: string, summary: string) => {
      const prevSnapshot = agentTasks;
      try {
        const data = await apiRequest<{ task: AgentTask }>(
          `/api/courses/${encodeURIComponent(courseId)}/agent-tasks`,
          {
            method: 'POST',
            body: { title, summary },
          }
        );
        setAgentTasks((prev) => [data.task, ...prev.filter((t) => t.id !== data.task.id)]);
        pushToast(`Agent draft ready for review: ${data.task.title}`, 'info');
      } catch (err) {
        setAgentTasks(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to launch agent task.', 'error');
      }
    },
    [agentTasks, pushToast]
  );

  const updateAgentTaskStatus = useCallback(
    async (taskId: string, status: AgentTask['status']) => {
      const prevSnapshot = agentTasks;
      try {
        const data = await apiRequest<{ id: string; status: AgentTask['status'] }>(
          `/api/agent-tasks/${encodeURIComponent(taskId)}`,
          {
            method: 'PATCH',
            body: { status },
          }
        );
        setAgentTasks((prev) =>
          prev.map((t) => (t.id === taskId ? { ...t, status: data.status } : t))
        );
        pushToast(status === 'approved' ? 'Agent draft approved' : 'Agent draft discarded', 'info');
      } catch (err) {
        setAgentTasks(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to update agent task.', 'error');
      }
    },
    [agentTasks, pushToast]
  );

  // ==========================================
  // ANNOUNCEMENTS, Q&A & REMINDERS
  // ==========================================
  const postAnnouncement = useCallback(
    async (courseId: string, title: string, body: string) => {
      const prevSnapshot = announcements;
      try {
        const data = await apiRequest<{ announcement: Announcement }>(
          `/api/courses/${encodeURIComponent(courseId)}/announcements`,
          {
            method: 'POST',
            body: { title, body },
          }
        );
        setAnnouncements((prev) => [
          data.announcement,
          ...prev.filter((a) => a.id !== data.announcement.id),
        ]);
        pushToast('Announcement posted to all students', 'success');
      } catch (err) {
        setAnnouncements(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to post announcement.', 'error');
      }
    },
    [announcements, pushToast]
  );

  const addQuestion = useCallback(
    async (courseId: string, title: string, body: string, lessonId?: string) => {
      const prevSnapshot = qaPosts;
      try {
        const data = await apiRequest<{ post: QAPost }>(
          `/api/courses/${encodeURIComponent(courseId)}/qa`,
          {
            method: 'POST',
            body: { title, body, lessonId },
          }
        );
        setQaPosts((prev) => [data.post, ...prev.filter((q) => q.id !== data.post.id)]);
        pushToast('Question posted', 'success');
      } catch (err) {
        setQaPosts(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to post question.', 'error');
      }
    },
    [pushToast, qaPosts]
  );

  const addReply = useCallback(
    async (questionId: string, body: string) => {
      const prevSnapshot = qaPosts;
      try {
        const data = await apiRequest<{ postId: string; reply: QAReply }>(
          `/api/qa/${encodeURIComponent(questionId)}/replies`,
          {
            method: 'POST',
            body: { body },
          }
        );
        setQaPosts((prev) =>
          prev.map((q) =>
            q.id === questionId ? { ...q, replies: [...q.replies, data.reply] } : q
          )
        );
        pushToast('Reply posted', 'success');
      } catch (err) {
        setQaPosts(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to post reply.', 'error');
      }
    },
    [pushToast, qaPosts]
  );

  const toggleVerifyReply = useCallback(
    async (questionId: string, replyId: string) => {
      const prevSnapshot = qaPosts;
      try {
        const data = await apiRequest<{
          postId: string;
          replyId: string;
          verifiedByInstructor: boolean;
        }>(`/api/qa/${encodeURIComponent(questionId)}/replies/${encodeURIComponent(replyId)}/verify`, {
          method: 'POST',
        });
        setQaPosts((prev) =>
          prev.map((q) =>
            q.id === questionId
              ? {
                  ...q,
                  replies: q.replies.map((r) =>
                    r.id === replyId
                      ? { ...r, verifiedByInstructor: data.verifiedByInstructor }
                      : r
                  ),
                }
              : q
          )
        );
      } catch (err) {
        setQaPosts(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to verify reply.', 'error');
      }
    },
    [pushToast, qaPosts]
  );

  const sendReminder = useCallback(
    async (assignmentId: string, studentId: string) => {
      const prevSnapshot = remindedKeys;
      const stu = students.find((s) => s.id === studentId);
      try {
        const data = await apiRequest<{ key: string }>(
          `/api/assignments/${encodeURIComponent(assignmentId)}/remind`,
          {
            method: 'POST',
            body: { studentId },
          }
        );
        setRemindedKeys((prev) => ({ ...prev, [data.key]: true }));
        pushToast(`Reminder sent to ${stu?.name ?? 'student'}`, 'success');
      } catch (err) {
        setRemindedKeys(prevSnapshot);
        pushToast(err instanceof Error ? err.message : 'Failed to send reminder.', 'error');
      }
    },
    [pushToast, remindedKeys, students]
  );

  const value: LMSContextValue = {
    authUser,
    authLoading,
    workspaceLoading,
    workspaceClaimed,
    sessionExpiresAt,
    role,
    login,
    bootstrapWorkspace,
    logout,
    changePassword,
    submitRecoveryEmail,
    resendEmailVerification,
    updateUserSettings,
    refreshSession,
    refreshWorkspace,
    route,
    navigate,
    searchOpen,
    setSearchOpen,
    tourOpen,
    setTourOpen,
    chatOpen,
    setChatOpen,
    openChatThreadId,
    setOpenChatThreadId,
    openChat,
    courses,
    lessons,
    assignments,
    submissions,
    releaseHistory,
    liveSessions,
    attendance,
    files,
    folders,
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
    resolveCourseRpsDiff,
    updateCourseAILimits,
    incrementStudentAIUsage,
    syncStudentsFromRoster,
    updateStudentLanguageLocal,
    updateAttendanceStatus,
    createAttendanceSession,
    createLiveSession,
    updateLiveSessionMeta,
    updateLiveSessionElements,
    restoreLiveSessionVersion,
    publishLiveSession,
    checkInLiveSession,
    saveLiveAnswer,
    submitLiveSession,
    gradeLiveAttempt,
    toggleLessonComplete,
    addLesson,
    updateLessonElements,
    restoreLessonVersion,
    addAssignment,
    updateAssignmentElements,
    restoreAssignmentVersion,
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
    downloadCourseFile,
    createFolder,
    renameFolder,
    deleteFolder,
    renameFile,
    moveFileToFolder,
    toggleFileStar,
    toggleFileTag,
    trashFile,
    restoreTrashedFile,
    permanentlyDeleteFile,
    emptyTrash,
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
