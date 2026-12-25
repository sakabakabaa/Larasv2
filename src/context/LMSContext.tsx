import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AcademicCalendarEvent,
  AcademicTerm,
  ActiveRoute,
  ActivityElement,
  ActivityMeta,
  ActivityVersion,
  AgentTask,
  AIDraftEvaluation,
  AIRecommendation,
  AnnotationSeverity,
  Announcement,
  AssessmentComponent,
  Assignment,
  AssignmentCategory,
  AttendanceCellChange,
  AttendanceSession,
  AttendanceStatus,
  AuthUser,
  Course,
  CourseExam,
  CourseFile,
  CourseFileKind,
  CourseFileVisibility,
  CourseFolder,
  CourseSection,
  RpsPlan,
  FileTagColor,
  GradebookBulkAction,
  GradebookColumn,
  GradebookCsvScope,
  GradebookEntry,
  ClassGradebook,
  GradeReleaseRecord,
  LanguageCode,
  LegacyRoute,
  Lesson,
  LessonType,
  LiveAnswerOverrides,
  LiveClassSession,
  LiveStudentAttempt,
  PersonalCalendarEvent,
  QAPost,
  QAReply,
  RubricCriterion,
  StudentAILimits,
  StudentProfile,
  StudentSectionAssignment,
  Submission,
  ToastMessage,
  UserRole,
  WorkspaceCourseSection,
} from '../types/lms';
import { applyAttendanceChangesLocally } from '../shared/attendanceMatrix';
import {
  rollbackGradebookColumnDelete,
  rollbackGradebookColumnUpdate,
  rollbackGradebookEntriesDelete,
  rollbackGradebookEntryUpsert,
} from '../shared/gradebookRollback';
import type { FileUsageReference } from '../shared/fileVisibility';
import { resolvePathDeepLink, resolveRouteRedirect, type NavUserRole } from '../shared/navigation';
import {
  canGoBackInHistory,
  createEntryKey,
  createHistoryState,
  createScrollPositionStore,
  getCurrentEntry,
  getPreviousRoute,
  isLarasHistoryState,
  isSameRoute,
  markHistoryEntryBrowserBacked,
  pushOrReplaceHistory,
  resetHistory,
  resolvePopTarget,
  routeToPath,
  syncHistoryToPop,
  type HistoryStackState,
  type LarasHistoryState,
  type ScrollPositionStore,
} from '../shared/navigationHistory';
import { isStepUpValid } from '../shared/impersonation';
import { formatApiErrorForToast } from '../shared/errorScrubbing';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  makeNotificationId,
  type GradeNotification,
  type GradeNotificationKind,
  type NotificationPreferences,
  type TaskReminder,
} from '../shared/notifications';
import { setRealNotificationsWorkspaceSnapshot } from '../data/api/real/notifications';
import { t } from '../i18n/store';
import {
  AcademicCalendarEventInput,
  AcademicCalendarImportResult,
  AcademicTermInput,
  ApiError,
  AuditCategory,
  BatchReleaseItemResult,
  CourseExamInput,
  CourseSectionsMutation,
  GradebookColumnPatchInput,
  GradebookColumnUpsertInput,
  GradebookComponentsSyncInput,
  GradebookEntryUpsertInput,
  ImpersonationSessionInfo,
  ImpersonationStartResponse,
  ImpersonationStopResponse,
  PersonalEventInput,
  Result,
  SectionMeetingUpdateInput,
  StartImpersonationInput,
  StepUpResponse,
  UpgradeImpersonationInput,
  api,
  broadcastAuthChange,
  broadcastImpersonationChange,
  clientErrorReporter,
  err,
  generateRequestId,
  installClientErrorTelemetry,
  ok,
  setImpersonationHeaderActive,
  setMemoryToken,
  subscribeAuthSync,
  subscribeTokenRotationSync,
  subscribeGlobalApiError,
  subscribeGlobalApiSuccess,
  subscribeImpersonationSync,
  swrCache,
  toApiError,
  unwrapResult,
} from '../data/api';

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
import {
  clearOfflineWorkspaceCache,
  loadOfflineWorkspaceSnapshot,
  saveOfflineWorkspaceSnapshot,
} from '../utils/offlineWorkspaceCache';
import { getEffectiveScore } from '../utils/formatters';
import { buildCourseGradebook, type ResolvedGradebookColumn } from '../shared/gradebook';
import type { V1CalendarJsonPayload } from '../shared/academicSchedule';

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
  sectionId?: string | null;
  title: string;
  category: AssignmentCategory;
  dueDate: string;
  dueTime: string;
  points: number;
  allowedAttempts?: number;
  published?: boolean;
  brief: string;
  instructions: string[];
  criteria: {
    title: string;
    maxPoints: number;
    exemplary?: string;
    proficient?: string;
    developing?: string;
  }[];
  elements?: ActivityElement[];
  activities?: ActivityMeta[] | null;
}

interface NewCourseInput {
  code: string;
  title: string;
  termId: string;
  curriculumSemester?: number | null;
  semester?: string;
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
  personalEvents?: PersonalCalendarEvent[];
  academicTerms?: AcademicTerm[];
  academicCalendarEvents?: AcademicCalendarEvent[];
  gradebookColumns?: GradebookColumn[];
  gradebookEntries?: GradebookEntry[];
  classGradebooks?: ClassGradebook[];
  students: StudentProfile[];
  remindedKeys: Record<string, boolean>;
  courseSections?: Record<string, WorkspaceCourseSection[]>;
  studentSections?: Record<string, Record<string, StudentSectionAssignment>>;
}

export interface NavigationGuard {
  isDirty: () => boolean;
  confirmLeave?: () => Promise<boolean>;
}

function buildBrowserUrlForRoute(targetRoute: ActiveRoute): string {
  const path = routeToPath(targetRoute);
  if (typeof window === 'undefined') return path;
  try {
    const currentParams = new URLSearchParams(window.location.search);
    const mockParam = currentParams.get('mock');
    if (mockParam !== null) {
      const qIdx = path.indexOf('?');
      const base = qIdx >= 0 ? path.slice(0, qIdx) : path;
      const sp = new URLSearchParams(qIdx >= 0 ? path.slice(qIdx) : '');
      sp.set('mock', mockParam);
      const qs = sp.toString();
      return qs ? `${base}?${qs}` : base;
    }
  } catch {
    // ignore URL parse error
  }
  return path;
}

interface LMSContextValue {
  // Auth & Session
  authUser: AuthUser | null;
  actor: AuthUser | null;
  impersonation: ImpersonationSessionInfo | null;
  stepUpActiveUntil: string | null;
  serverTimeOffsetMs: number;
  authLoading: boolean;
  workspaceLoading: boolean;
  workspaceError: ApiError | null;
  workspaceOfflineCachedAt: string | null;
  isOffline: boolean;
  sessionExpired: boolean;
  setSessionExpired: (expired: boolean) => void;
  setIsOffline: (offline: boolean) => void;
  reportApiError: (error: unknown) => ApiError;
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
  uploadProfileAvatar: (payload: { contentBase64: string; mimeType: string }) => Promise<AuthUser>;
  removeProfileAvatar: () => Promise<AuthUser>;
  avatarEditorOpen: boolean;
  avatarEditorInitialFile: File | null;
  openAvatarEditor: (initialFile?: File | null) => void;
  closeAvatarEditor: () => void;
  refreshSession: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
  verifyStepUp: (password: string) => Promise<StepUpResponse>;
  ensureStepUp: (subtitle?: string) => Promise<boolean>;
  stepUpDialogOpen: boolean;
  stepUpDialogSubtitle: string | null;
  closeStepUpDialog: (verified: boolean) => void;
  upgradeImpersonationDialogOpen: boolean;
  setUpgradeImpersonationDialogOpen: (open: boolean) => void;
  startImpersonation: (input: StartImpersonationInput) => Promise<ImpersonationStartResponse>;
  upgradeImpersonation: (input: UpgradeImpersonationInput) => Promise<ImpersonationStartResponse>;
  stopImpersonation: (reason?: string) => Promise<ImpersonationStopResponse>;

  // Navigation & Search
  route: ActiveRoute;
  navigate: (route: LegacyRoute, opts?: { replace?: boolean; preserveScroll?: boolean }) => void;
  goBack: (fallback: LegacyRoute) => void;
  canGoBack: boolean;
  previousRoute: ActiveRoute | undefined;
  registerNavigationGuard: (guard: NavigationGuard | null) => () => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  assistantOpen: boolean;
  setAssistantOpen: (open: boolean) => void;
  assistantContextSeed: {
    courseId?: string;
    prompt: string;
    mode?: import('../shared/studentStudio').StudentStudioMode;
    nonce: number;
  } | null;
  openAssistantWithContext: (seed: {
    courseId?: string;
    prompt: string;
    mode?: import('../shared/studentStudio').StudentStudioMode;
  }) => void;
  clearAssistantContextSeed: () => void;
  chatOpen: boolean;
  setChatOpen: (open: boolean) => void;
  chatUnreadCount: number;
  setChatUnreadCount: (count: number) => void;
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
  personalEvents: PersonalCalendarEvent[];
  academicTerms: AcademicTerm[];
  academicCalendarEvents: AcademicCalendarEvent[];
  gradebookColumns: GradebookColumn[];
  gradebookEntries: GradebookEntry[];
  /** Settings of the classes that have their own grade book. */
  classGradebooks: ClassGradebook[];
  students: StudentProfile[];
  currentStudent: StudentProfile;
  remindedKeys: Record<string, boolean>;
  courseSectionsByCourse: Record<string, WorkspaceCourseSection[]>;
  studentSectionsByCourse: Record<string, Record<string, StudentSectionAssignment>>;
  supportUnreadCount: number;
  errors24hCount: number;
  setErrors24hCount: (count: number) => void;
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
  /** Saves the whole RPS silently (used by autosave). Resolves true when stored. */
  saveCourseRpsPlan: (courseId: string, plan: RpsPlan) => Promise<boolean>;
  setCourseTerm: (courseId: string, termId: string | null) => Promise<Course | null>;
  setCourseCurriculumSemester: (courseId: string, curriculumSemester: number | null) => Promise<Course | null>;
  setCourseArchived: (courseId: string, archived: boolean, requestId?: string) => Promise<Result<Course>>;
  setCourseMeeting: (
    courseId: string,
    input: {
      daysOfWeek: number[];
      startTime: string;
      endTime: string;
      room: string;
      credits?: number | string | null;
    },
    requestId?: string
  ) => Promise<Result<Course>>;
  setSectionMeeting: (
    courseId: string,
    sectionId: string,
    input: SectionMeetingUpdateInput,
    requestId?: string
  ) => Promise<Result<CourseSectionsMutation>>;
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
  createAttendanceSession: (
    courseId: string,
    title: string,
    date: string,
    sectionId?: string | null
  ) => Promise<void>;
  /** Applies matrix cell edits at once (optimistic; rolls back on failure). */
  setAttendanceCells: (courseId: string, changes: AttendanceCellChange[]) => Promise<void>;
  createAttendanceBatch: (
    courseId: string,
    input: { sectionId?: string | null; prefill?: 'present' | 'none'; sessions: { title: string; date: string }[] }
  ) => Promise<{ created: number; skipped: number }>;

  // Live Class & Activity Builder actions
  createLiveSession: (
    courseId: string,
    title: string,
    scheduledDate: string,
    startTime: string,
    options?: { rpsWeek?: number | null; durationMinutes?: number; sectionId?: string | null }
  ) => Promise<LiveClassSession | null>;
  updateLiveSessionMeta: (
    sessionId: string,
    patch: {
      title?: string;
      scheduledDate?: string;
      startTime?: string;
      rpsWeek?: number | null;
      durationMinutes?: number;
    }
  ) => Promise<boolean>;
  deleteLiveSession: (sessionId: string) => Promise<boolean>;
  createPersonalEvent: (input: PersonalEventInput) => Promise<PersonalCalendarEvent | null>;
  updatePersonalEvent: (
    eventId: string,
    patch: Partial<PersonalEventInput>
  ) => Promise<PersonalCalendarEvent | null>;
  deletePersonalEvent: (eventId: string) => Promise<boolean>;
  createCourseExam: (courseId: string, input: CourseExamInput) => Promise<CourseExam | null>;
  updateCourseExam: (examId: string, patch: Partial<CourseExamInput>) => Promise<CourseExam | null>;
  deleteCourseExam: (examId: string) => Promise<boolean>;
  // Academic Calendar actions (Admin CRUD + import/export)
  refreshAcademicCalendar: () => Promise<void>;
  createAcademicTerm: (input: AcademicTermInput) => Promise<Result<{ term: AcademicTerm }>>;
  updateAcademicTerm: (
    termId: string,
    patch: Partial<AcademicTermInput>
  ) => Promise<Result<{ term: AcademicTerm }>>;
  setCurrentAcademicTerm: (termId: string) => Promise<Result<{ term: AcademicTerm }>>;
  closeAcademicTerm: (
    termId: string,
    options: { closeSelfEnrollment: boolean; archiveCourses: boolean }
  ) => Promise<Result<{ term: AcademicTerm; closedEnrollmentCount: number; archivedCount: number }>>;
  deleteAcademicTerm: (termId: string) => Promise<Result<{ deleted: boolean; termId: string }>>;
  createAcademicCalendarEvent: (
    input: AcademicCalendarEventInput
  ) => Promise<Result<{ event: AcademicCalendarEvent }>>;
  updateAcademicCalendarEvent: (
    eventId: string,
    patch: Partial<AcademicCalendarEventInput>
  ) => Promise<Result<{ event: AcademicCalendarEvent }>>;
  deleteAcademicCalendarEvent: (
    eventId: string
  ) => Promise<Result<{ deleted: boolean; eventId: string }>>;
  importAcademicCalendarEvents: (
    payload: V1CalendarJsonPayload & { termId?: string | null },
    options: { dryRun: boolean }
  ) => Promise<Result<AcademicCalendarImportResult>>;
  exportAcademicCalendarEvents: () => Promise<Result<V1CalendarJsonPayload>>;
  updateLiveSessionElements: (
    sessionId: string,
    elements: ActivityElement[],
    saveVersionLabel?: string,
    requestId?: string,
    options?: {
      baseRevision?: number;
      baseElements?: ActivityElement[];
      activities?: ActivityMeta[] | null;
    }
  ) => Promise<Result<{ revision?: number; elements?: ActivityElement[]; activities?: ActivityMeta[] }>>;
  acceptLiveSessionServerVersion: (
    sessionId: string,
    revision: number | undefined,
    elements: ActivityElement[],
    activities?: ActivityMeta[] | null
  ) => void;
  restoreLiveSessionVersion: (sessionId: string, versionId: string) => Promise<void>;
  publishLiveSession: (sessionId: string, status: LiveClassSession['status']) => Promise<void>;
  refreshLiveSession: (sessionId: string) => Promise<LiveClassSession | null>;
  releaseLiveSessionResults: (sessionId: string) => Promise<boolean>;
  updateLiveSessionAttendance: (
    sessionId: string,
    studentIds: string[],
    status: AttendanceStatus
  ) => Promise<boolean>;
  checkInLiveSession: (sessionId: string) => Promise<void>;
  saveLiveAnswer: (sessionId: string, answers: Record<string, unknown>, baseRevision: number, requestId: string) => Promise<{ revision?: number }>;
  submitLiveSession: (sessionId: string) => Promise<boolean>;
  gradeLiveAttempt: (
    sessionId: string,
    studentId: string,
    score: number,
    feedback: string,
    answerOverrides?: LiveAnswerOverrides | null,
    baseRevision?: number
  ) => Promise<boolean>;
  addLiveAttemptAnnotation: (
    sessionId: string,
    studentId: string,
    payload: {
      elementId: string;
      quote: string;
      comment: string;
      severity: AnnotationSeverity;
      baseRevision?: number;
    }
  ) => Promise<LiveStudentAttempt | null>;
  updateLiveAttemptAnnotation: (
    sessionId: string,
    studentId: string,
    annotationId: string,
    payload: {
      elementId: string;
      quote?: string;
      comment?: string;
      severity?: AnnotationSeverity;
      baseRevision?: number;
    }
  ) => Promise<LiveStudentAttempt | null>;
  deleteLiveAttemptAnnotation: (
    sessionId: string,
    studentId: string,
    annotationId: string,
    payload: { elementId: string; baseRevision?: number }
  ) => Promise<LiveStudentAttempt | null>;
  generateLiveAttemptAiDraft: (
    sessionId: string,
    studentId: string,
    elementId?: string
  ) => Promise<LiveStudentAttempt | null>;
  reviewLiveAttemptAiFinding: (
    sessionId: string,
    studentId: string,
    payload: {
      elementId: string;
      action: 'approve' | 'edit' | 'reject' | 'approve_all';
      findingId?: string;
      editedComment?: string;
      baseRevision?: number;
    }
  ) => Promise<LiveStudentAttempt | null>;
  acceptHighConfidenceLiveAttempts: (
    sessionId: string,
    sectionId?: string | null
  ) => Promise<{ acceptedCount: number } | null>;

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
      activities?: ActivityMeta[] | null;
    },
    requestId?: string
  ) => Promise<Result<void>>;
  restoreLessonVersion: (lessonId: string, versionId: string) => Promise<void>;
  addAssignment: (courseId: string, input: NewAssignmentInput) => Promise<Assignment | null>;
  deleteAssignment: (assignmentId: string) => Promise<boolean>;
  updateAssignmentElements: (
    assignmentId: string,
    elements: ActivityElement[],
    meta?: {
      sectionId?: string | null;
      title?: string;
      category?: AssignmentCategory;
      dueDate?: string;
      dueTime?: string;
      points?: number;
      allowedAttempts?: number;
      brief?: string;
      instructions?: string[];
      rubric?: RubricCriterion[];
      activities?: ActivityMeta[] | null;
      published?: boolean;
      saveVersionLabel?: string;
    },
    requestId?: string
  ) => Promise<Result<void>>;
  restoreAssignmentVersion: (assignmentId: string, versionId: string) => Promise<void>;
  saveAssignmentDraft: (
    assignmentId: string,
    elementAnswers: Record<string, unknown>,
    requestId?: string
  ) => Promise<{ draftSavedAt?: string }>;
  // Student grade-release notifications
  notifications: GradeNotification[];
  notificationsLoading: boolean;
  notificationsError: string | null;
  notificationsOfflineCached: boolean;
  unreadNotificationCount: number;
  unseenAssignmentNotificationIds: Set<string>;
  notificationPrefs: NotificationPreferences;
  refreshNotifications: () => Promise<void>;
  markNotificationsSeen: (ids: string[]) => Promise<void>;
  markAllNotificationsSeen: () => Promise<void>;
  markNotificationTargetSeen: (
    kind: GradeNotificationKind,
    targetId: string
  ) => Promise<void>;
  updateNotificationPrefs: (input: { emailOnRelease: boolean }) => Promise<void>;

  submitAssignment: (
    assignmentId: string,
    payload: {
      mode: 'typed' | 'file' | 'audio' | 'paper_scan';
      textResponse?: string;
      elementAnswers?: Record<string, unknown>;
      attachmentName?: string;
      attachmentText?: string;
      attachmentContentBase64?: string;
      attachmentMimeType?: string;
      linkUrl?: string;
      audioDurationSec?: number;
      onBehalfOfStudentId?: string;
    },
    options?: { onError?: (error: ApiError) => void }
  ) => Promise<Submission | null>;
  applyUpdatedSubmission: (submission: Submission) => void;
  gradeSubmission: (
    submissionId: string,
    score: number,
    rubricScores: Record<string, number>,
    feedback: string,
    releaseNow: boolean,
    requestId?: string
  ) => Promise<Result<void>>;
  releaseSubmission: (submissionId: string, requestId?: string) => Promise<Result<void>>;
  requestRevision: (
    submissionId: string,
    payload: { note: string; dueAt?: string },
    requestId?: string
  ) => Promise<Result<void>>;
  cancelRevisionRequest: (
    submissionId: string,
    revisionRequestId: string,
    requestId?: string
  ) => Promise<Result<void>>;
  republishSubmission: (submissionId: string, requestId?: string) => Promise<Result<void>>;
  unreleaseSubmission: (
    submissionId: string,
    reason?: string,
    requestId?: string
  ) => Promise<Result<void>>;
  releaseBatchForCourseOrAssignment: (
    courseId?: string,
    assignmentId?: string,
    requestId?: string,
    options?: {
      submissionIds?: string[];
      approvePendingFindings?: boolean;
      continueOnError?: boolean;
    }
  ) => Promise<
    Result<{
      count: number;
      skippedCount: number;
      failedCount: number;
      capped: boolean;
      results: BatchReleaseItemResult[];
    }>
  >;
  overrideSubmissionGrade: (
    submissionId: string,
    overrideScore: number,
    reason: string
  ) => Promise<Result<void>>;
  addSubmissionAnnotation: (
    submissionId: string,
    quote: string,
    comment: string,
    severity?: AnnotationSeverity
  ) => Promise<void>;
  updateSubmissionAnnotation: (
    submissionId: string,
    annotationId: string,
    patch: { quote?: string; comment?: string; severity?: AnnotationSeverity }
  ) => Promise<void>;
  deleteSubmissionAnnotation: (submissionId: string, annotationId: string) => Promise<void>;
  showAiComments: (submissionId: string, payload: { show: boolean; noteIds?: string[]; findingIds?: string[]; feedback?: boolean }) => Promise<void>;
  setSubmissionAIDraft: (submissionId: string, draft: AIDraftEvaluation) => Promise<void>;
  reviewSubmissionAiDraft: (
    submissionId: string,
    payload: {
      action: 'approve' | 'edit' | 'reject' | 'approve_all';
      findingId?: string;
      editedComment?: string;
    }
  ) => Promise<Result<Submission>>;
  flagAIMissedError: (submissionId: string, errorNote: string) => Promise<void>;
  markFeedbackRead: (submissionId: string, actedOn?: boolean) => Promise<void>;

  // Gradebook (Buku Nilai) actions
  createOrUpsertGradebookColumn: (
    courseId: string,
    payload: GradebookColumnUpsertInput
  ) => Promise<Result<{ column: GradebookColumn }>>;
  ensurePersistedGradebookColumn: (
    courseId: string,
    col: ResolvedGradebookColumn
  ) => Promise<Result<{ column: GradebookColumn }>>;
  updateGradebookColumn: (
    courseId: string,
    columnId: string,
    patch: GradebookColumnPatchInput
  ) => Promise<Result<{ column: GradebookColumn; releaseCount: number; skipped?: Array<{ submissionId: string; reason: string }> }>>;
  deleteGradebookColumn: (
    courseId: string,
    columnId: string
  ) => Promise<Result<{ deleted: boolean; columnId: string }>>;
  upsertGradebookEntry: (
    courseId: string,
    columnId: string,
    studentId: string,
    payload: GradebookEntryUpsertInput
  ) => Promise<Result<{ entry: GradebookEntry }>>;
  applyGradebookBulkAction: (
    courseId: string,
    columnId: string,
    action: GradebookBulkAction
  ) => Promise<Result<{ affectedCount: number; entries: GradebookEntry[] }>>;
  syncGradebookWithRps: (
    courseId: string,
    sectionId?: string | null
  ) => Promise<Result<{ columns: GradebookColumn[]; syncedCount: number }>>;
  syncGradebookComponentsAndRps: (
    courseId: string,
    payload: GradebookComponentsSyncInput
  ) => Promise<
    Result<{
      columns: GradebookColumn[];
      assessmentComponents: AssessmentComponent[];
    }>
  >;
  exportGradebookCsv: (
    courseId: string,
    options: { scope: GradebookCsvScope; delimiter?: ',' | ';'; sectionId?: string }
  ) => Promise<Result<{ csv: string; filename: string }>>;

  // Files & Folders (Berkas — Finder)
  uploadCourseFile: (
    courseId: string,
    name: string,
    kind: CourseFileKind,
    size: string,
    extractedText: string,
    folderId?: string | null,
    fileOptions?: {
      mimeType?: string;
      contentBase64?: string;
      visibility?: CourseFileVisibility;
      visibleSectionIds?: string[];
      autoFolder?: boolean;
    }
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
  setFileVisibility: (
    fileId: string,
    visibility: CourseFileVisibility,
    sectionIds?: string[]
  ) => Promise<boolean>;
  setBulkFilesVisibility: (
    courseId: string,
    payload: {
      fileIds?: string[];
      folderId?: string | null;
      includeSubfolders?: boolean;
      visibility: CourseFileVisibility;
      sectionIds?: string[];
    }
  ) => Promise<number>;
  checkFilesUsage: (
    courseId: string,
    payload: {
      fileIds?: string[];
      folderId?: string | null;
      includeSubfolders?: boolean;
    }
  ) => Promise<FileUsageReference[]>;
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
    category: AuditCategory,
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
  // Auth & impersonation state
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const authUserIdRef = useRef<string | null>(null);
  const [actor, setActor] = useState<AuthUser | null>(null);
  const [impersonation, setImpersonation] = useState<ImpersonationSessionInfo | null>(null);
  const impersonationActiveRef = useRef(false);
  const [stepUpActiveUntil, setStepUpActiveUntil] = useState<string | null>(null);
  const stepUpActiveUntilRef = useRef<string | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [stepUpDialogOpen, setStepUpDialogOpen] = useState(false);
  const [stepUpDialogSubtitle, setStepUpDialogSubtitle] = useState<string | null>(null);
  const stepUpResolverRef = useRef<((verified: boolean) => void) | null>(null);
  const [upgradeImpersonationDialogOpen, setUpgradeImpersonationDialogOpen] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<ApiError | null>(null);
  const [workspaceOfflineCachedAt, setWorkspaceOfflineCachedAt] = useState<string | null>(null);
  const [browserOffline, setBrowserOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [restSyncFailed, setRestSyncFailed] = useState<boolean>(false);
  const isOffline = browserOffline || restSyncFailed;
  const setIsOffline = useCallback((offline: boolean) => {
    setRestSyncFailed(offline);
    if (!offline && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      setBrowserOffline(false);
    }
  }, []);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [workspaceClaimed, setWorkspaceClaimed] = useState(false);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOffline = () => setBrowserOffline(true);
    const onOnline = () => {
      setBrowserOffline(false);
      setRestSyncFailed(false);
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  useEffect(() => {
    return subscribeGlobalApiSuccess(() => {
      setRestSyncFailed(false);
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        setBrowserOffline(false);
      }
    });
  }, []);

  const reportApiError = useCallback((error: unknown): ApiError => {
    const apiErr = toApiError(error);
    if (apiErr.code === 'OFFLINE' || apiErr.code === 'NETWORK_ERROR') {
      setRestSyncFailed(true);
    }
    if (apiErr.code === 'UNAUTHORIZED' && Boolean(authUserIdRef.current)) {
      setSessionExpired(true);
    }
    return apiErr;
  }, []);

  useEffect(() => {
    return swrCache.onAuthError((error) => {
      const apiErr = reportApiError(error);
      if (apiErr.code === 'FORBIDDEN') {
        setWorkspaceError(apiErr);
      }
    });
  }, [reportApiError]);

  const [route, setRoute] = useState<ActiveRoute>({ view: 'login' });
  const historyStackRef = useRef<HistoryStackState>(createHistoryState({ view: 'login' }));
  const didInitHistoryRef = useRef(false);
  const [historyMeta, setHistoryMeta] = useState<{
    canGoBack: boolean;
    previousRoute: ActiveRoute | undefined;
  }>({ canGoBack: false, previousRoute: undefined });
  const scrollStoreRef = useRef<ScrollPositionStore | null>(null);
  if (!scrollStoreRef.current) {
    let storage: Storage | null = null;
    try {
      storage = typeof window !== 'undefined' ? window.sessionStorage : null;
    } catch {
      storage = null;
    }
    scrollStoreRef.current = createScrollPositionStore(storage);
  }
  const navigationGuardRef = useRef<NavigationGuard | null>(null);
  const guardPromptInFlightRef = useRef(false);
  const bypassGuardOnceRef = useRef(false);
  const pendingInAppBackRef = useRef<{
    targetRoute: ActiveRoute;
    targetIdx: number;
    targetKey: string;
    timerId: number | null;
  } | null>(null);

  const clearPendingInAppBack = useCallback(() => {
    const pending = pendingInAppBackRef.current;
    if (pending?.timerId !== null && pending?.timerId !== undefined && typeof window !== 'undefined') {
      window.clearTimeout(pending.timerId);
    }
    pendingInAppBackRef.current = null;
  }, []);

  const syncHistoryMeta = useCallback((stack: HistoryStackState) => {
    historyStackRef.current = stack;
    setHistoryMeta({
      canGoBack: canGoBackInHistory(stack),
      previousRoute: getPreviousRoute(stack),
    });
  }, []);

  const resetRouteHistory = useCallback(
    (targetRoute: ActiveRoute, opts?: { preserveCurrentUrl?: boolean }) => {
      const freshRoute: ActiveRoute = { ...targetRoute };
      const nextStack = resetHistory(freshRoute);
      const entry = nextStack.entries[0];
      syncHistoryMeta(nextStack);
      setRoute(freshRoute);
      scrollStoreRef.current?.clear();
      if (typeof window !== 'undefined') {
        const statePayload: LarasHistoryState = {
          larasRoute: freshRoute,
          idx: 0,
          key: entry.key,
        };
        const targetUrl = opts?.preserveCurrentUrl
          ? `${window.location.pathname}${window.location.search}${window.location.hash}`
          : buildBrowserUrlForRoute(freshRoute);
        try {
          window.history.replaceState(statePayload, '', targetUrl);
        } catch {
          // ignore history errors in restricted environments
        }
      }
    },
    [syncHistoryMeta]
  );

  const registerNavigationGuard = useCallback((guard: NavigationGuard | null) => {
    navigationGuardRef.current = guard;
    return () => {
      if (navigationGuardRef.current === guard) {
        navigationGuardRef.current = null;
      }
    };
  }, []);

  const confirmLeaveIfDirty = useCallback(async (): Promise<boolean> => {
    const guard = navigationGuardRef.current;
    if (!guard || !guard.isDirty()) return true;
    if (guardPromptInFlightRef.current) return false;
    guardPromptInFlightRef.current = true;
    try {
      if (guard.confirmLeave) {
        return await guard.confirmLeave();
      }
      if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
        return window.confirm(t('builder.leaveGuard.description'));
      }
      return true;
    } finally {
      guardPromptInFlightRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let prevRestoration: ScrollRestoration | undefined;
    try {
      if ('scrollRestoration' in window.history) {
        prevRestoration = window.history.scrollRestoration;
        window.history.scrollRestoration = 'manual';
      }
    } catch {
      // ignore
    }
    let rafId: number | null = null;
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        const currentEntry = getCurrentEntry(historyStackRef.current);
        if (currentEntry) {
          scrollStoreRef.current?.save(currentEntry.key, window.scrollY);
        }
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      try {
        if (prevRestoration && 'scrollRestoration' in window.history) {
          window.history.scrollRestoration = prevRestoration;
        }
      } catch {
        // ignore
      }
    };
  }, []);

  const [searchOpen, setSearchOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantContextSeed, setAssistantContextSeed] = useState<{
    courseId?: string;
    prompt: string;
    mode?: import('../shared/studentStudio').StudentStudioMode;
    nonce: number;
  } | null>(null);
  const openAssistantWithContext = useCallback(
    (seed: {
      courseId?: string;
      prompt: string;
      mode?: import('../shared/studentStudio').StudentStudioMode;
    }) => {
      setAssistantContextSeed({ ...seed, nonce: Date.now() });
      setAssistantOpen(true);
    },
    []
  );
  const clearAssistantContextSeed = useCallback(() => {
    setAssistantContextSeed(null);
  }, []);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatUnreadCount, setChatUnreadCount] = useState(0);
  const [openChatThreadId, setOpenChatThreadId] = useState<string | null>(null);
  const [supportUnreadCount, setSupportUnreadCount] = useState(0);
  const [errors24hCount, setErrors24hCount] = useState(0);

  // Domain state — always loaded from PostgreSQL via /api/workspace (never seeded client-side)
  const [courses, setCourses] = useState<Course[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [releaseHistory, setReleaseHistory] = useState<GradeReleaseRecord[]>([]);
  const [liveSessions, setLiveSessions] = useState<LiveClassSession[]>([]);
  const liveSessionSyncRef = useRef<
    Record<string, { revision?: number; elements: ActivityElement[] }>
  >({});
  const [attendance, setAttendance] = useState<AttendanceSession[]>([]);
  const [files, setFiles] = useState<CourseFile[]>([]);
  const [folders, setFolders] = useState<CourseFolder[]>([]);
  const [recommendations, setRecommendations] = useState<AIRecommendation[]>([]);
  const [agentTasks, setAgentTasks] = useState<AgentTask[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [qaPosts, setQaPosts] = useState<QAPost[]>([]);
  const [exams, setExams] = useState<CourseExam[]>([]);
  const [personalEvents, setPersonalEvents] = useState<PersonalCalendarEvent[]>([]);
  const [academicTerms, setAcademicTerms] = useState<AcademicTerm[]>([]);
  const [academicCalendarEvents, setAcademicCalendarEvents] = useState<AcademicCalendarEvent[]>([]);
  const [gradebookColumns, setGradebookColumns] = useState<GradebookColumn[]>([]);
  const [gradebookEntries, setGradebookEntries] = useState<GradebookEntry[]>([]);
  const [classGradebooks, setClassGradebooks] = useState<ClassGradebook[]>([]);
  const [students, setStudents] = useState<StudentProfile[]>([]);
  const [remindedKeys, setRemindedKeys] = useState<Record<string, boolean>>({});
  const [taskReminders, setTaskReminders] = useState<TaskReminder[]>([]);
  const [courseSectionsByCourse, setCourseSectionsByCourse] = useState<
    Record<string, WorkspaceCourseSection[]>
  >({});
  const [studentSectionsByCourse, setStudentSectionsByCourse] = useState<
    Record<string, Record<string, StudentSectionAssignment>>
  >({});
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [notifications, setNotifications] = useState<GradeNotification[]>([]);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const [notificationsOfflineCached, setNotificationsOfflineCached] = useState(false);
  const [notificationPrefs, setNotificationPrefs] = useState<NotificationPreferences>({
    ...DEFAULT_NOTIFICATION_PREFERENCES,
  });

  const role: UserRole = authUser?.role ?? 'mahasiswa';

  const currentStudent = useMemo<StudentProfile>(() => {
    if (authUser?.role === 'admin') {
      return FALLBACK_STUDENT;
    }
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
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback((message: string, tone: 'success' | 'info' | 'error' = 'success') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    }, 3600);
  }, []);

  const refreshNotifications = useCallback(async () => {
    if (!authUser || role !== 'mahasiswa') {
      setNotifications([]);
      setNotificationsLoading(false);
      setNotificationsError(null);
      setNotificationsOfflineCached(false);
      return;
    }
    setNotificationsLoading(true);
    setNotificationsError(null);
    const res = await api.notifications.list({ limit: 100 });
    if (res.ok) {
      setNotifications(res.data.items);
      setNotificationsOfflineCached(Boolean(res.data.offlineCached));
      setNotificationsError(null);
    } else {
      setNotificationsError(res.error.message || t('notifications.errorTitle'));
    }
    setNotificationsLoading(false);
  }, [authUser, role]);

  useEffect(() => {
    if (!authUser || role !== 'mahasiswa') {
      setRealNotificationsWorkspaceSnapshot(null);
      setNotifications([]);
      setNotificationsError(null);
      setNotificationsOfflineCached(false);
      return;
    }
    setRealNotificationsWorkspaceSnapshot({
      studentId: currentStudent.id,
      courses,
      assignments,
      submissions,
      liveSessions,
      gradebookColumns,
      releaseHistory,
      taskReminders,
    });
    void refreshNotifications();
    void api.notifications.getPreferences().then((res) => {
      if (res.ok) setNotificationPrefs(res.data);
    });
  }, [
    authUser,
    role,
    currentStudent.id,
    courses,
    assignments,
    submissions,
    liveSessions,
    gradebookColumns,
    releaseHistory,
    taskReminders,
    refreshNotifications,
  ]);

  const markNotificationsSeen = useCallback(
    async (ids: string[]) => {
      if (role !== 'mahasiswa' || ids.length === 0) return;
      const idSet = new Set(ids);
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((n) => (idSet.has(n.id) && !n.seenAt ? { ...n, seenAt: nowIso } : n))
      );
      const res = await api.notifications.markSeen(ids, generateRequestId());
      if (res.ok) {
        await refreshNotifications();
      }
    },
    [role, refreshNotifications]
  );

  const markAllNotificationsSeen = useCallback(async () => {
    if (role !== 'mahasiswa') return;
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((n) => (!n.unavailable && !n.seenAt ? { ...n, seenAt: nowIso } : n))
    );
    const res = await api.notifications.markAllSeen(generateRequestId());
    if (res.ok) {
      await refreshNotifications();
    }
  }, [role, refreshNotifications]);

  const markNotificationTargetSeen = useCallback(
    async (kind: GradeNotificationKind, targetId: string) => {
      if (role !== 'mahasiswa' || !targetId) return;
      const targetNotifId = makeNotificationId(kind, targetId);
      const matching = notifications.find(
        (n) =>
          (n.id === targetNotifId || (n.kind === kind && n.targetId === targetId)) &&
          !n.seenAt &&
          !n.unavailable
      );
      if (!matching) return;
      await markNotificationsSeen([matching.id]);
    },
    [role, notifications, markNotificationsSeen]
  );

  const updateNotificationPrefs = useCallback(
    async (input: { emailOnRelease: boolean }) => {
      if (role !== 'mahasiswa') return;
      const res = await api.notifications.setPreferences(input, generateRequestId());
      if (res.ok) {
        setNotificationPrefs(res.data);
      }
    },
    [role]
  );

  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.seenAt && !n.unavailable).length,
    [notifications]
  );

  const unseenAssignmentNotificationIds = useMemo(() => {
    const set = new Set<string>();
    for (const n of notifications) {
      if (n.kind === 'grade_released' && !n.seenAt && !n.unavailable) {
        set.add(n.targetId);
      }
    }
    return set;
  }, [notifications]);

  const recordLiveSessionSync = useCallback(
    (sessionId: string, revision: number | undefined, elements: ActivityElement[]) => {
      liveSessionSyncRef.current[sessionId] = {
        revision,
        elements: JSON.parse(JSON.stringify(elements)) as ActivityElement[],
      };
    },
    []
  );

  const clearDomainState = useCallback(() => {
    setCourses([]);
    setLessons([]);
    setAssignments([]);
    setSubmissions([]);
    setReleaseHistory([]);
    setLiveSessions([]);
    liveSessionSyncRef.current = {};
    setAttendance([]);
    setFiles([]);
    setFolders([]);
    setRecommendations([]);
    setAgentTasks([]);
    setAnnouncements([]);
    setQaPosts([]);
    setExams([]);
    setPersonalEvents([]);
    setAcademicTerms([]);
    setAcademicCalendarEvents([]);
    setGradebookColumns([]);
    setGradebookEntries([]);
    setStudents([]);
    setRemindedKeys({});
    setTaskReminders([]);
    setCourseSectionsByCourse({});
    setStudentSectionsByCourse({});
    setSupportUnreadCount(0);
    setErrors24hCount(0);
    setChatUnreadCount(0);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    setWorkspaceLoading(true);
    setWorkspaceError(null);
    try {
      const data = unwrapResult(await api.courses.getWorkspace());
      setCourses(data.courses ?? []);
      setLessons(data.lessons ?? []);
      setAssignments(data.assignments ?? []);
      setSubmissions(data.submissions ?? []);
      setReleaseHistory(data.releaseHistory ?? []);
      const nextSessions = data.liveSessions ?? [];
      setLiveSessions(nextSessions);
      const synced: Record<string, { revision?: number; elements: ActivityElement[] }> = {};
      for (const sess of nextSessions) {
        synced[sess.id] = {
          revision: sess.revision,
          elements: JSON.parse(JSON.stringify(sess.elements ?? [])) as ActivityElement[],
        };
      }
      liveSessionSyncRef.current = synced;
      setAttendance(data.attendance ?? []);
      setFiles(data.files ?? []);
      setFolders(data.folders ?? []);
      setRecommendations(data.recommendations ?? []);
      setAgentTasks(data.agentTasks ?? []);
      setAnnouncements(data.announcements ?? []);
      setQaPosts(data.qaPosts ?? []);
      setExams(data.exams ?? []);
      setPersonalEvents(data.personalEvents ?? []);
      setAcademicTerms(data.academicTerms ?? []);
      setAcademicCalendarEvents(data.academicCalendarEvents ?? []);
      setGradebookColumns(data.gradebookColumns ?? []);
      setGradebookEntries(data.gradebookEntries ?? []);
      setClassGradebooks(data.classGradebooks ?? []);
      setStudents(data.students ?? []);
      setRemindedKeys(data.remindedKeys ?? {});
      setTaskReminders(data.taskReminders ?? []);
      setCourseSectionsByCourse(data.courseSections ?? {});
      setStudentSectionsByCourse(data.studentSections ?? {});
      setSessionExpired(false);
      setWorkspaceOfflineCachedAt(null);
      setIsOffline(typeof navigator !== 'undefined' ? navigator.onLine === false : false);
      if (authUserIdRef.current && !impersonationActiveRef.current) {
        saveOfflineWorkspaceSnapshot(authUserIdRef.current, {
          courses: data.courses ?? [],
          lessons: data.lessons ?? [],
          assignments: data.assignments ?? [],
          submissions: data.submissions ?? [],
          liveSessions: nextSessions,
          attendance: data.attendance ?? [],
          files: data.files ?? [],
          folders: data.folders ?? [],
          announcements: data.announcements ?? [],
          exams: data.exams ?? [],
          personalEvents: data.personalEvents ?? [],
          academicTerms: data.academicTerms ?? [],
          academicCalendarEvents: data.academicCalendarEvents ?? [],
          gradebookColumns: data.gradebookColumns ?? [],
          gradebookEntries: data.gradebookEntries ?? [],
          classGradebooks: data.classGradebooks ?? [],
          students: data.students ?? [],
          courseSections: data.courseSections ?? {},
          studentSections: data.studentSections ?? {},
        });
      }
    } catch (err) {
      const apiErr = reportApiError(err);
      const isNetworkFailure =
        apiErr.code === 'OFFLINE' ||
        apiErr.code === 'NETWORK_ERROR' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      if (isNetworkFailure && authUserIdRef.current && !impersonationActiveRef.current) {
        const cached = loadOfflineWorkspaceSnapshot(authUserIdRef.current);
        if (cached) {
          setCourses(cached.data.courses ?? []);
          setLessons(cached.data.lessons ?? []);
          setAssignments(cached.data.assignments ?? []);
          setSubmissions(cached.data.submissions ?? []);
          setLiveSessions(cached.data.liveSessions ?? []);
          setAttendance(cached.data.attendance ?? []);
          setFiles(cached.data.files ?? []);
          setFolders(cached.data.folders ?? []);
          setAnnouncements(cached.data.announcements ?? []);
          setExams(cached.data.exams ?? []);
          setPersonalEvents(cached.data.personalEvents ?? []);
          setAcademicTerms(cached.data.academicTerms ?? []);
          setAcademicCalendarEvents(cached.data.academicCalendarEvents ?? []);
          setGradebookColumns(cached.data.gradebookColumns ?? []);
          setGradebookEntries(cached.data.gradebookEntries ?? []);
          setClassGradebooks(cached.data.classGradebooks ?? []);
          setStudents(cached.data.students ?? []);
          setCourseSectionsByCourse(cached.data.courseSections ?? {});
          setStudentSectionsByCourse(cached.data.studentSections ?? {});
          setWorkspaceOfflineCachedAt(cached.savedAt);
          setWorkspaceError(null);
          return;
        }
      }
      setWorkspaceError(apiErr);
      pushToast(formatApiErrorForToast(apiErr, t('lms.toast.workspaceLoadFailed')), 'error');
    } finally {
      setWorkspaceLoading(false);
    }
  }, [pushToast, reportApiError, setIsOffline]);

  // Auto-resync cached offline workspace when connectivity returns
  useEffect(() => {
    if (typeof window === 'undefined' || !workspaceOfflineCachedAt) return;
    const onBackOnline = () => {
      if (authUserIdRef.current) { void refreshWorkspace(); }
    };
    window.addEventListener('online', onBackOnline);
    return () => window.removeEventListener('online', onBackOnline);
  }, [workspaceOfflineCachedAt, refreshWorkspace]);

  const logServerAudit = useCallback(
    (
      category: AuditCategory,
      action: string,
      target: string,
      details: string
    ) => {
      void api.audit.log({ category, action, target, details }, generateRequestId()).catch(() => {});
    },
    []
  );

  const refreshSupportUnread = useCallback(async () => {
    try {
      const [supportRes, overviewRes] = await Promise.all([
        api.admin.getSupportSummary(),
        api.admin.getOverview(),
      ]);
      if (supportRes.ok) {
        setSupportUnreadCount(supportRes.data.openTickets ?? 0);
      }
      if (overviewRes.ok) {
        setErrors24hCount(overviewRes.data.errors24h ?? 0);
      }
    } catch {
      // ignore if not admin
    }
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const reqStart = Date.now();
      const data = unwrapResult(await api.auth.getSession());
      if (data.serverNow) {
        const parsedServerNow = Date.parse(data.serverNow);
        if (Number.isFinite(parsedServerNow)) {
          setServerTimeOffsetMs(parsedServerNow - Math.round((reqStart + Date.now()) / 2));
        }
      }

      setWorkspaceClaimed(Boolean(data.workspaceClaimed));
      const nextImp = data.impersonation?.active ? data.impersonation : null;
      const nextActor = nextImp ? data.actor ?? null : null;
      const nextStepUp = data.stepUpActiveUntil ?? null;
      const impChanged = impersonationActiveRef.current !== Boolean(nextImp);
      impersonationActiveRef.current = Boolean(nextImp);
      setImpersonationHeaderActive(Boolean(nextImp));
      setActor(nextActor);
      setImpersonation(nextImp);
      stepUpActiveUntilRef.current = nextStepUp;
      setStepUpActiveUntil(nextStepUp);

      if (data.impersonationExpired || data.impersonationEnded) {
        pushToast(t('impersonation.error.ended'), 'error');
      }

      if (data.authenticated && data.user) {
        clientErrorReporter.setAuthenticated(true);
        const userChanged = Boolean(authUserIdRef.current && authUserIdRef.current !== data.user.id);
        if (userChanged || impChanged) {
          swrCache.clear();
          clearGuestSupportSessionStorage();
          clearDomainState();
        }
        authUserIdRef.current = data.user.id;
        if (data.token) setMemoryToken(data.token);
        setAuthUser(data.user);
        setSessionExpiresAt(data.sessionExpiresAt ?? null);
        setSessionExpired(false);
        if (data.user.mustChangePassword) {
          clearDomainState();
        } else {
          const shouldReset = !didInitHistoryRef.current || userChanged || impChanged;
          didInitHistoryRef.current = true;
          if (shouldReset) {
            const deep = resolvePathDeepLink(
              window.location.pathname,
              window.location.search,
              data.user.role,
              window.location.hash
            );
            if (deep && deep.route.view !== 'login') {
              resetRouteHistory(deep.route);
              if (deep.openAssistantPanel) setAssistantOpen(true);
            } else {
              resetRouteHistory({ view: 'beranda' });
            }
          } else {
            const currentEntry = getCurrentEntry(historyStackRef.current);
            if (!currentEntry || currentEntry.route.view === 'login') {
              resetRouteHistory({ view: 'beranda' });
            }
          }
          setWorkspaceLoading(true);
          setAuthLoading(false);
          void refreshWorkspace();
        }
      } else {
        const hadAuthedUser = Boolean(authUserIdRef.current);
        clientErrorReporter.setAuthenticated(false);
        clientErrorReporter.reset();
        authUserIdRef.current = null;
        impersonationActiveRef.current = false;
        setImpersonationHeaderActive(false);
        setAuthUser(null);
        setActor(null);
        setImpersonation(null);
        stepUpActiveUntilRef.current = null;
        setStepUpActiveUntil(null);
        setSessionExpiresAt(null);
        setSessionExpired(false);
        setMemoryToken(null);
        clearDomainState();
        if (hadAuthedUser) {
          navigationGuardRef.current = null;
          didInitHistoryRef.current = false;
          resetRouteHistory({ view: 'login' });
        }
      }
    } catch (err) {
      const apiErr = toApiError(err);
      if (authUserIdRef.current && apiErr.code !== 'UNAUTHORIZED') {
        reportApiError(apiErr);
      } else {
        clientErrorReporter.setAuthenticated(false);
        clientErrorReporter.reset();
        authUserIdRef.current = null;
        impersonationActiveRef.current = false;
        setImpersonationHeaderActive(false);
        setAuthUser(null);
        setActor(null);
        setImpersonation(null);
        stepUpActiveUntilRef.current = null;
        setStepUpActiveUntil(null);
        setSessionExpiresAt(null);
        setSessionExpired(false);
        setMemoryToken(null);
        clearDomainState();
      }
    } finally {
      setAuthLoading(false);
    }
  }, [clearDomainState, pushToast, refreshWorkspace, reportApiError, resetRouteHistory]);

  // Global handler for 409 IMPERSONATION_EXPIRED and 403 IMPERSONATION_READ_ONLY
  const lastReadOnlyToastAtRef = useRef(0);
  const handlingImpExpiredRef = useRef(false);
  useEffect(() => {
    return subscribeGlobalApiError((apiErr) => {
      if (apiErr.code === 'IMPERSONATION_READ_ONLY') {
        const now = Date.now();
        if (now - lastReadOnlyToastAtRef.current > 1500) {
          lastReadOnlyToastAtRef.current = now;
          pushToast(t('impersonation.error.readOnly'), 'error');
        }
        return;
      }
      if (apiErr.code === 'IMPERSONATION_EXPIRED' || apiErr.code === 'IMPERSONATION_ENDED') {
        if (handlingImpExpiredRef.current) return;
        handlingImpExpiredRef.current = true;
        impersonationActiveRef.current = false;
        setImpersonationHeaderActive(false);
        setImpersonation(null);
        setActor(null);
        swrCache.clear();
        clearGuestSupportSessionStorage();
        clearDomainState();
        pushToast(t('impersonation.error.ended'), 'error');
        broadcastImpersonationChange('expired', null, null);
        void refreshSession().finally(() => {
          navigationGuardRef.current = null;
          const currentEntry = getCurrentEntry(historyStackRef.current);
          if (!currentEntry || currentEntry.route.view !== 'login') {
            resetRouteHistory({ view: 'pengguna' });
          }
          window.setTimeout(() => {
            handlingImpExpiredRef.current = false;
          }, 800);
        });
      }
    });
  }, [clearDomainState, pushToast, refreshSession, resetRouteHistory]);

  const openTaskLink = useCallback(
    async (token: string) => {
      const res = await api.assignments.getPublicByToken(token);
      if (!res.ok) {
        if ((res.error.code as string) === 'task_sign_in_required') {
          pushToast(t('lms.toast.taskSignIn'), 'info');
        } else {
          pushToast(t('lms.toast.assignmentLinkInvalid'), 'error');
        }
        return;
      }
      const { course, assignment } = res.data;
      if (course) {
        setCourses((prev) => (prev.some((c) => c.id === course.id) ? prev : [...prev, course]));
      }
      setAssignments((prev) =>
        prev.some((a) => a.id === assignment.id) ? prev : [...prev, assignment]
      );
      resetRouteHistory(
        {
          view: 'assignment',
          courseId: assignment.courseId,
          assignmentId: assignment.id,
          viaToken: true,
        },
        // Signed in, the task gets its own address so a reload stays on it.
        { preserveCurrentUrl: !authUserIdRef.current }
      );
    },
    [pushToast, resetRouteHistory]
  );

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
          const res = unwrapResult(
            await api.auth.verifyEmail(verifyEmailTok, generateRequestId())
          );
          pushToast(res.message || t('lms.toast.emailVerified'), 'success');
        } catch (err) {
          pushToast(formatApiErrorForToast(err, t('lms.toast.verifyLinkInvalid')), 'error');
        } finally {
          params.delete('verifyEmail');
          const nextSearch = params.toString();
          const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
          window.history.replaceState(window.history.state, '', cleanUrl);
        }
      }

      await refreshSession();

      if (resetTok) {
        resetRouteHistory({ view: 'login', resetToken: resetTok });
      } else if (tugasTok) {
        await openTaskLink(tugasTok);
      } else if (viewParam === 'login') {
        resetRouteHistory({ view: 'login' });
      }
    };

    const uninstallTelemetry = installClientErrorTelemetry();
    void init();

    const unsubAuth = subscribeAuthSync((ev) => {
      if (ev.type === 'logout') {
        clientErrorReporter.setAuthenticated(false);
        clientErrorReporter.reset();
        clearGuestSupportSessionStorage();
        authUserIdRef.current = null;
        impersonationActiveRef.current = false;
        setImpersonationHeaderActive(false);
        setAuthUser(null);
        setActor(null);
        setImpersonation(null);
        stepUpActiveUntilRef.current = null;
        setStepUpActiveUntil(null);
        setSessionExpiresAt(null);
        setSessionExpired(false);
        setMemoryToken(null);
        setChatOpen(false);
        setOpenChatThreadId(null);
        clearDomainState();
        navigationGuardRef.current = null;
        didInitHistoryRef.current = false;
        resetRouteHistory({ view: 'login' });
        return;
      }

      // On account switch or login of a different user, clear previous user's state immediately
      // before fetching the new session so previous user's data is never shown.
      if (ev.type === 'switch' || (ev.userId && ev.userId !== authUserIdRef.current)) {
        swrCache.clear();
        clearGuestSupportSessionStorage();
        authUserIdRef.current = null;
        didInitHistoryRef.current = false;
        navigationGuardRef.current = null;
        setAuthUser(null);
        setSessionExpiresAt(null);
        setMemoryToken(null);
        setChatOpen(false);
        setOpenChatThreadId(null);
        clearDomainState();
      } else {
        // Same-user login/refresh in another tab updated the shared HttpOnly cookie; drop any
        // stale in-memory Bearer token so /api/auth/session authenticates with the fresh cookie.
        setMemoryToken(null);
      }
      void refreshSession();
    });

    const unsubTokenRotation = subscribeTokenRotationSync((nextToken) => {
      if (authUserIdRef.current) {
        setMemoryToken(nextToken);
        setSessionExpired(false);
      }
    });

    const unsubImp = subscribeImpersonationSync((ev) => {
      swrCache.clear();
      clearGuestSupportSessionStorage();
      clearDomainState();
      navigationGuardRef.current = null;
      setChatOpen(false);
      setOpenChatThreadId(null);
      setSearchOpen(false);
      setAssistantOpen(false);
      if (ev.type === 'expired') {
        pushToast(t('impersonation.error.ended'), 'error');
      }
      void refreshSession().then(() => {
        if (ev.type === 'start' || ev.type === 'upgrade') {
          resetRouteHistory({ view: 'beranda' });
        } else if (ev.type === 'stop' || ev.type === 'expired') {
          resetRouteHistory({ view: 'pengguna' });
        }
      });
    });

    return () => {
      uninstallTelemetry();
      unsubAuth();
      unsubTokenRotation();
      unsubImp();
    };
  }, [clearDomainState, pushToast, refreshSession, resetRouteHistory]);

  useEffect(() => {
    if (authUser?.role === 'admin' && !authUser.mustChangePassword) {
      refreshSupportUnread();
    }
  }, [authUser, refreshSupportUnread]);

  const login = useCallback(
    async (identifier: string, password: string) => {
      const taskLinkToken = new URLSearchParams(window.location.search).get('tugas');
      const prevUserId = authUserIdRef.current;
      const data = unwrapResult(
        await api.auth.login(identifier, password, generateRequestId())
      );
      swrCache.clear();
      clearGuestSupportSessionStorage();
      if (prevUserId && prevUserId !== data.user.id) {
        clientErrorReporter.reset();
        clearDomainState();
      }
      clientErrorReporter.setAuthenticated(true);
      authUserIdRef.current = data.user.id;
      impersonationActiveRef.current = false;
      setImpersonationHeaderActive(false);
      setActor(null);
      setImpersonation(null);
      stepUpActiveUntilRef.current = null;
      setStepUpActiveUntil(null);
      setMemoryToken(data.token);
      setAuthUser(data.user);
      setSessionExpiresAt(data.sessionExpiresAt);
      setSessionExpired(false);
      setWorkspaceClaimed(true);
      broadcastAuthChange(
        prevUserId && prevUserId !== data.user.id ? 'switch' : 'login',
        data.user.id
      );
      if (data.user.mustChangePassword) {
        clearDomainState();
      } else {
        const isSameUserReauth = Boolean(prevUserId && prevUserId === data.user.id);
        const currentEntry = getCurrentEntry(historyStackRef.current);
        const keepCurrentRoute =
          isSameUserReauth && Boolean(currentEntry && currentEntry.route.view !== 'login');
        didInitHistoryRef.current = true;
        if (!keepCurrentRoute) {
          navigationGuardRef.current = null;
          const next = new URLSearchParams(window.location.search).get('next');
          const liveMatch = next?.match(/^\/app\/kelas-terjadwal\/([^/?#]+)\/([^/?#]+)/);
          if (liveMatch) {
            resetRouteHistory({
              view: 'live_class',
              courseId: decodeURIComponent(liveMatch[1]),
              sessionId: decodeURIComponent(liveMatch[2]),
            });
          } else {
            const deep = resolvePathDeepLink(
              window.location.pathname,
              window.location.search,
              data.user.role,
              window.location.hash
            );
            if (deep && deep.route.view !== 'login') {
              resetRouteHistory(deep.route);
              if (deep.openAssistantPanel) setAssistantOpen(true);
            } else {
              resetRouteHistory({ view: 'beranda' });
            }
          }
        }
        setWorkspaceLoading(true);
        await refreshWorkspace();
        // They came from a task link that needed a sign-in first.
        if (taskLinkToken) await openTaskLink(taskLinkToken);
      }
      pushToast(t('lms.toast.welcomeBack', { name: data.user.name }), 'success');
    },
    [clearDomainState, pushToast, refreshWorkspace, resetRouteHistory, openTaskLink]
  );

  const bootstrapWorkspace = useCallback(
    async (password: string, initialRole: UserRole) => {
      const data = unwrapResult(
        await api.auth.bootstrap(password, initialRole, generateRequestId())
      );
      swrCache.clear();
      clearGuestSupportSessionStorage();
      clientErrorReporter.reset();
      clientErrorReporter.setAuthenticated(true);
      authUserIdRef.current = data.user.id;
      impersonationActiveRef.current = false;
      setImpersonationHeaderActive(false);
      setActor(null);
      setImpersonation(null);
      stepUpActiveUntilRef.current = null;
      setStepUpActiveUntil(null);
      setMemoryToken(data.token);
      setAuthUser(data.user);
      setSessionExpiresAt(data.sessionExpiresAt);
      setSessionExpired(false);
      setWorkspaceClaimed(true);
      broadcastAuthChange('login', data.user.id);
      if (data.user.mustChangePassword) {
        clearDomainState();
      } else {
        navigationGuardRef.current = null;
        didInitHistoryRef.current = true;
        resetRouteHistory({ view: 'beranda' });
        setWorkspaceLoading(true);
        await refreshWorkspace();
      }
      pushToast(t('lms.toast.workspaceInitialized', { name: data.user.name }), 'success');
    },
    [clearDomainState, pushToast, refreshWorkspace, resetRouteHistory]
  );

  const logout = useCallback(async () => {
    clientErrorReporter.setAuthenticated(false);
    clientErrorReporter.reset();
    await api.auth.logout(generateRequestId()).catch(() => {});
    swrCache.clear();
    clearGuestSupportSessionStorage();
    clearOfflineWorkspaceCache();
    setWorkspaceOfflineCachedAt(null);
    authUserIdRef.current = null;
    impersonationActiveRef.current = false;
    setImpersonationHeaderActive(false);
    setMemoryToken(null);
    setAuthUser(null);
    setActor(null);
    setImpersonation(null);
    stepUpActiveUntilRef.current = null;
    setStepUpActiveUntil(null);
    setSessionExpiresAt(null);
    setSessionExpired(false);
    setAssistantOpen(false);
    setChatOpen(false);
    setOpenChatThreadId(null);
    clearDomainState();
    broadcastAuthChange('logout', null);
    navigationGuardRef.current = null;
    didInitHistoryRef.current = false;
    resetRouteHistory({ view: 'login' });
    pushToast(t('lms.toast.signedOut'), 'info');
  }, [clearDomainState, pushToast, resetRouteHistory]);

  const verifyStepUp = useCallback(async (password: string): Promise<StepUpResponse> => {
    const res = unwrapResult(await api.admin.stepUp(password, generateRequestId()));
    stepUpActiveUntilRef.current = res.stepUpExpiresAt;
    setStepUpActiveUntil(res.stepUpExpiresAt);
    return res;
  }, []);

  const closeStepUpDialog = useCallback((verified: boolean) => {
    setStepUpDialogOpen(false);
    setStepUpDialogSubtitle(null);
    const resolver = stepUpResolverRef.current;
    stepUpResolverRef.current = null;
    resolver?.(verified);
  }, []);

  const ensureStepUp = useCallback(async (subtitle?: string): Promise<boolean> => {
    if (isStepUpValid(stepUpActiveUntilRef.current, Date.now() + serverTimeOffsetMs)) {
      return true;
    }
    return new Promise<boolean>((resolve) => {
      if (stepUpResolverRef.current) {
        stepUpResolverRef.current(false);
      }
      stepUpResolverRef.current = resolve;
      setStepUpDialogSubtitle(subtitle ?? null);
      setStepUpDialogOpen(true);
    });
  }, [serverTimeOffsetMs]);

  const startImpersonation = useCallback(
    async (input: StartImpersonationInput): Promise<ImpersonationStartResponse> => {
      const res = unwrapResult(
        await api.admin.startImpersonation(input, generateRequestId())
      );
      swrCache.clear();
      clearGuestSupportSessionStorage();
      clearDomainState();
      authUserIdRef.current = res.user.id;
      impersonationActiveRef.current = true;
      setImpersonationHeaderActive(true);
      setAuthUser(res.user);
      setActor(res.actor);
      setImpersonation(res.impersonation);
      if (input.mode === 'full' && input.adminPassword) {
        const until = new Date(Date.now() + 5 * 60 * 1000).toISOString();
        stepUpActiveUntilRef.current = until;
        setStepUpActiveUntil(until);
      }
      setAssistantOpen(false);
      setSearchOpen(false);
      setChatOpen(false);
      setOpenChatThreadId(null);
      broadcastImpersonationChange('start', res.user.id, res.impersonation.mode);
      navigationGuardRef.current = null;
      if (!res.user.mustChangePassword) {
        resetRouteHistory({ view: 'beranda' });
        await refreshWorkspace();
      }
      pushToast(
        t('lms.toast.impersonatingAs', {
          name: res.user.name,
          mode:
            res.impersonation.mode === 'full'
              ? t('impersonation.mode.full')
              : t('impersonation.mode.view'),
        }),
        'info'
      );
      return res;
    },
    [clearDomainState, pushToast, refreshWorkspace, resetRouteHistory]
  );

  const upgradeImpersonation = useCallback(
    async (input: UpgradeImpersonationInput): Promise<ImpersonationStartResponse> => {
      const res = unwrapResult(
        await api.admin.upgradeImpersonation(input, generateRequestId())
      );
      swrCache.clear();
      authUserIdRef.current = res.user.id;
      impersonationActiveRef.current = true;
      setImpersonationHeaderActive(true);
      setAuthUser(res.user);
      setActor(res.actor);
      setImpersonation(res.impersonation);
      if (input.adminPassword) {
        const until = new Date(Date.now() + 5 * 60 * 1000).toISOString();
        stepUpActiveUntilRef.current = until;
        setStepUpActiveUntil(until);
      }
      setUpgradeImpersonationDialogOpen(false);
      broadcastImpersonationChange('upgrade', res.user.id, res.impersonation.mode);
      await refreshWorkspace();
      pushToast(t('lms.toast.impersonationUpgraded'), 'info');
      return res;
    },
    [pushToast, refreshWorkspace]
  );

  const stopImpersonation = useCallback(
    async (reason?: string): Promise<ImpersonationStopResponse> => {
      const res = unwrapResult(
        await api.admin.stopImpersonation(reason, generateRequestId())
      );
      swrCache.clear();
      clearGuestSupportSessionStorage();
      clearDomainState();
      authUserIdRef.current = res.user.id;
      impersonationActiveRef.current = false;
      setImpersonationHeaderActive(false);
      setAuthUser(res.user);
      setActor(null);
      setImpersonation(null);
      setUpgradeImpersonationDialogOpen(false);
      setAssistantOpen(false);
      setSearchOpen(false);
      setChatOpen(false);
      setOpenChatThreadId(null);
      broadcastImpersonationChange('stop', null, null);
      navigationGuardRef.current = null;
      resetRouteHistory({ view: 'pengguna' });
      await refreshWorkspace();
      pushToast(t('lms.toast.impersonationStopped'), 'info');
      return res;
    },
    [clearDomainState, pushToast, refreshWorkspace, resetRouteHistory]
  );

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const wasForced = Boolean(authUser?.mustChangePassword);
      const data = unwrapResult(
        await api.auth.changePassword(currentPassword, newPassword, generateRequestId())
      );
      authUserIdRef.current = data.user.id;
      setAuthUser(data.user);
      pushToast(t('lms.toast.passwordUpdated'), 'success');
      if (wasForced && !data.user.mustChangePassword) {
        await refreshWorkspace();
        resetRouteHistory({ view: 'beranda' });
        broadcastAuthChange('refresh', data.user.id);
      }
    },
    [authUser?.mustChangePassword, pushToast, refreshWorkspace, resetRouteHistory]
  );

  const submitRecoveryEmail = useCallback(
    async (email: string) => {
      const data = unwrapResult(
        await api.auth.submitRecoveryEmail(email, generateRequestId())
      );
      setAuthUser(data.user);
      clearRecoverySnooze(data.user.id);
      if (data.verificationSent === false) {
        pushToast(t('lms.toast.verificationNotSent'), 'error');
        return;
      }
      pushToast(
        data.message || t('lms.toast.recoveryVerificationSent'),
        'success'
      );
    },
    [pushToast]
  );

  const resendEmailVerification = useCallback(
    async (purpose: 'recovery_email' | 'primary_email') => {
      const data = unwrapResult(
        await api.auth.sendEmailVerification(purpose, generateRequestId())
      );
      pushToast(data.message || t('lms.toast.verificationSent'), 'success');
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
      const data = unwrapResult(
        await api.auth.updateSettings(patch, generateRequestId())
      );
      setAuthUser(data.user);
      if (patch.language && data.user.role === 'mahasiswa') {
        setStudents((prev) =>
          prev.map((s) => (s.id === data.user.id ? { ...s, language: patch.language! } : s))
        );
      }
      if (data.verificationFailed) {
        pushToast(t('lms.toast.verificationNotSent'), 'error');
      } else if (data.verificationSent) {
        clearRecoverySnooze(data.user.id);
        pushToast(t('lms.toast.recoveryEmailSaved'), 'success');
      } else if (!patch.welcomeTourSeen && !patch.recoveryPromptDismissed) {
        pushToast(t('lms.toast.settingsSaved'), 'success');
      }
    },
    [pushToast]
  );

  const [avatarEditorOpen, setAvatarEditorOpen] = useState(false);
  const [avatarEditorInitialFile, setAvatarEditorInitialFile] = useState<File | null>(null);

  const openAvatarEditor = useCallback((initialFile?: File | null) => {
    setAvatarEditorInitialFile(initialFile ?? null);
    setAvatarEditorOpen(true);
  }, []);

  const closeAvatarEditor = useCallback(() => {
    setAvatarEditorOpen(false);
    setAvatarEditorInitialFile(null);
  }, []);

  const uploadProfileAvatar = useCallback(
    async (payload: { contentBase64: string; mimeType: string }) => {
      const data = unwrapResult(await api.auth.uploadAvatar(payload, generateRequestId()));
      setAuthUser(data.user);
      setStudents((prev) =>
        prev.map((s) =>
          s.id === data.user.id ? { ...s, avatarUrl: data.user.avatarUrl ?? null } : s
        )
      );
      pushToast(t('profileAvatar.savedToast'), 'success');
      return data.user;
    },
    [pushToast]
  );

  const removeProfileAvatar = useCallback(async () => {
    const data = unwrapResult(await api.auth.deleteAvatar(generateRequestId()));
    setAuthUser(data.user);
    setStudents((prev) =>
      prev.map((s) => (s.id === data.user.id ? { ...s, avatarUrl: null } : s))
    );
    pushToast(t('profileAvatar.removedToast'), 'success');
    return data.user;
  }, [pushToast]);

  const markCourseAnnouncementsRead = useCallback(
    async (courseId: string) => {
      const prevSnapshot = announcements;
      try {
        unwrapResult(await api.courses.markAnnouncementsRead(courseId, generateRequestId()));
        setAnnouncements((prev) =>
          prev.map((a) => (a.courseId === courseId && a.unread ? { ...a, unread: false } : a))
        );
      } catch (err) {
        setAnnouncements(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.announcementStatusFailed')), 'error');
      }
    },
    [announcements, pushToast]
  );

  const openChat = useCallback(
    (threadId?: string) => {
      if (role === 'admin') return;
      if (threadId) setOpenChatThreadId(threadId);
      setChatOpen(true);
    },
    [role]
  );

  const commitNavigation = useCallback(
    (next: LegacyRoute, opts?: { replace?: boolean; preserveScroll?: boolean }) => {
      clearPendingInAppBack();
      bypassGuardOnceRef.current = false;

      const resolved = resolveRouteRedirect(next, role);
      const freshRoute: ActiveRoute = { ...resolved.route };

      if (typeof window !== 'undefined') {
        const currentEntry = getCurrentEntry(historyStackRef.current);
        if (currentEntry) {
          scrollStoreRef.current?.save(currentEntry.key, window.scrollY);
        }
      }

      const transition = pushOrReplaceHistory(historyStackRef.current, freshRoute, {
        replace: opts?.replace,
      });
      let nextStack = transition.state;

      if (typeof window !== 'undefined') {
        const statePayload: LarasHistoryState = {
          larasRoute: freshRoute,
          idx: transition.idx,
          key: transition.entry.key,
        };
        const targetUrl = buildBrowserUrlForRoute(freshRoute);
        try {
          if (transition.mode === 'replace') {
            window.history.replaceState(statePayload, '', targetUrl);
          } else {
            window.history.pushState(statePayload, '', targetUrl);
          }
        } catch {
          nextStack = markHistoryEntryBrowserBacked(nextStack, transition.idx, false);
        }
      }

      syncHistoryMeta(nextStack);

      // Fresh object on every navigation: nav specs reuse constant route objects, and
      // views that re-sync local state on navigation need to see a new identity.
      setRoute(freshRoute);

      if (resolved.openAssistantPanel) {
        setAssistantOpen(true);
      }
      if (resolved.route.view === 'course' && role === 'mahasiswa') {
        void markCourseAnnouncementsRead(resolved.route.courseId);
      }
      if (typeof window !== 'undefined' && !opts?.preserveScroll) {
        window.scrollTo({ top: 0, behavior: 'auto' });
      }
    },
    [clearPendingInAppBack, role, markCourseAnnouncementsRead, syncHistoryMeta]
  );

  const applyResolvedRoutePop = useCallback(
    (
      rawRoute: ActiveRoute,
      targetIdx: number,
      targetKey: string | undefined,
      hadValidState: boolean
    ) => {
      const currentRole: NavUserRole = authUser ? authUser.role : 'mahasiswa';
      let effectiveRoute = rawRoute;
      let wasRedirected = false;

      if (!authUser) {
        if (
          effectiveRoute.view !== 'login' &&
          !(effectiveRoute.view === 'assignment' && effectiveRoute.viaToken)
        ) {
          effectiveRoute = { view: 'login' };
          wasRedirected = true;
        }
      } else {
        const resolved = resolveRouteRedirect(effectiveRoute, currentRole);
        if (!isSameRoute(resolved.route, effectiveRoute) || resolved.redirectedFrom) {
          wasRedirected = true;
        }
        effectiveRoute = resolved.route;
        if (resolved.openAssistantPanel) {
          setAssistantOpen(true);
        }
      }

      const freshRoute: ActiveRoute = { ...effectiveRoute };
      const nextStack = hadValidState
        ? syncHistoryToPop(historyStackRef.current, targetIdx, freshRoute, targetKey)
        : targetIdx < historyStackRef.current.entries.length
        ? syncHistoryToPop(historyStackRef.current, targetIdx, freshRoute, targetKey)
        : pushOrReplaceHistory(historyStackRef.current, freshRoute, {
            replace: false,
            key: targetKey,
          }).state;
      const nextEntry = getCurrentEntry(nextStack);
      syncHistoryMeta(nextStack);
      setRoute(freshRoute);

      if (typeof window !== 'undefined' && (wasRedirected || !hadValidState)) {
        const statePayload: LarasHistoryState = {
          larasRoute: freshRoute,
          idx: nextStack.index,
          key: nextEntry?.key ?? createEntryKey(),
        };
        try {
          window.history.replaceState(statePayload, '', buildBrowserUrlForRoute(freshRoute));
        } catch {
          // ignore
        }
      }

      if (freshRoute.view === 'course' && authUser?.role === 'mahasiswa') {
        void markCourseAnnouncementsRead(freshRoute.courseId);
      }

      if (typeof window !== 'undefined') {
        const restoreKey = nextEntry?.key ?? targetKey;
        const savedScroll = restoreKey ? scrollStoreRef.current?.read(restoreKey) : undefined;
        if (typeof savedScroll === 'number') {
          window.requestAnimationFrame(() => {
            window.scrollTo({ top: savedScroll, behavior: 'auto' });
          });
        } else {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
      }
    },
    [authUser, markCourseAnnouncementsRead, syncHistoryMeta]
  );

  const navigate = useCallback(
    (next: LegacyRoute, opts?: { replace?: boolean; preserveScroll?: boolean }) => {
      const resolved = resolveRouteRedirect(next, role);
      const currentEntry = getCurrentEntry(historyStackRef.current);
      const leavingDirtyView =
        Boolean(navigationGuardRef.current?.isDirty()) &&
        (!currentEntry || !isSameRoute(currentEntry.route, resolved.route));

      if (leavingDirtyView) {
        void confirmLeaveIfDirty().then((allowed) => {
          if (allowed) {
            commitNavigation(next, opts);
          }
        });
        return;
      }
      commitNavigation(next, opts);
    },
    [role, confirmLeaveIfDirty, commitNavigation]
  );

  const executeGoBack = useCallback(
    (fallback: LegacyRoute, guardAlreadyConfirmed: boolean) => {
      if (typeof window !== 'undefined') {
        const currentEntry = getCurrentEntry(historyStackRef.current);
        if (currentEntry) {
          scrollStoreRef.current?.save(currentEntry.key, window.scrollY);
        }
      }

      const popTarget = resolvePopTarget(historyStackRef.current);
      if (!popTarget) {
        commitNavigation(fallback, { replace: true });
        return;
      }

      if (typeof window !== 'undefined' && popTarget.useBrowserBack) {
        clearPendingInAppBack();
        if (guardAlreadyConfirmed) {
          bypassGuardOnceRef.current = true;
        }
        const { targetEntry, targetIndex } = popTarget;
        const timerId = window.setTimeout(() => {
          const pending = pendingInAppBackRef.current;
          if (!pending || pending.targetKey !== targetEntry.key) return;
          pendingInAppBackRef.current = null;
          bypassGuardOnceRef.current = false;
          applyResolvedRoutePop(targetEntry.route, targetIndex, targetEntry.key, false);
        }, 120);
        pendingInAppBackRef.current = {
          targetRoute: targetEntry.route,
          targetIdx: targetIndex,
          targetKey: targetEntry.key,
          timerId,
        };
        try {
          window.history.back();
        } catch {
          clearPendingInAppBack();
          bypassGuardOnceRef.current = false;
          applyResolvedRoutePop(targetEntry.route, targetIndex, targetEntry.key, false);
        }
        return;
      }

      applyResolvedRoutePop(
        popTarget.targetEntry.route,
        popTarget.targetIndex,
        popTarget.targetEntry.key,
        false
      );
    },
    [applyResolvedRoutePop, clearPendingInAppBack, commitNavigation]
  );

  const goBack = useCallback(
    (fallback: LegacyRoute) => {
      const currentEntry = getCurrentEntry(historyStackRef.current);
      const popTarget = resolvePopTarget(historyStackRef.current);
      const targetRoute = popTarget
        ? popTarget.targetEntry.route
        : resolveRouteRedirect(fallback, role).route;
      const leavingDirtyView =
        Boolean(navigationGuardRef.current?.isDirty()) &&
        (!currentEntry || !isSameRoute(currentEntry.route, targetRoute));

      if (leavingDirtyView) {
        void confirmLeaveIfDirty().then((allowed) => {
          if (allowed) {
            executeGoBack(fallback, true);
          }
        });
        return;
      }

      executeGoBack(fallback, false);
    },
    [confirmLeaveIfDirty, executeGoBack, role]
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const onPopState = (event: PopStateEvent) => {
      if (authUser?.mustChangePassword) return;

      const pending = pendingInAppBackRef.current;
      clearPendingInAppBack();
      const skipGuard = bypassGuardOnceRef.current;
      bypassGuardOnceRef.current = false;

      const prevEntry = getCurrentEntry(historyStackRef.current);
      const prevIdx = historyStackRef.current.index;

      let poppedRoute: ActiveRoute | null = null;
      let targetIdx = 0;
      let targetKey: string | undefined;
      let hadValidState = false;

      if (isLarasHistoryState(event.state)) {
        if (pending && event.state.key !== pending.targetKey) {
          // Browser history drifted from our authoritative stack during an in-app Back:
          // trust the exact previous screen & tab from our stack and heal browser state.
          poppedRoute = pending.targetRoute;
          targetIdx = pending.targetIdx;
          targetKey = pending.targetKey;
          hadValidState = false;
        } else {
          poppedRoute = event.state.larasRoute;
          targetIdx = event.state.idx;
          targetKey = event.state.key;
          hadValidState = true;
        }
      } else if (pending) {
        // Sandboxed iframe or browser popstate dropped state: use authoritative stack target.
        poppedRoute = pending.targetRoute;
        targetIdx = pending.targetIdx;
        targetKey = pending.targetKey;
        hadValidState = false;
      } else if (authUser) {
        const deep = resolvePathDeepLink(
          window.location.pathname,
          window.location.search,
          authUser.role,
          window.location.hash
        );
        if (deep && deep.route.view !== 'login') {
          poppedRoute = deep.route;
        } else {
          poppedRoute = { view: 'beranda' };
        }
      } else {
        poppedRoute = { view: 'login' };
      }

      if (!poppedRoute) return;

      if (
        !skipGuard &&
        navigationGuardRef.current?.isDirty() &&
        prevEntry &&
        !isSameRoute(prevEntry.route, poppedRoute)
      ) {
        const repushPrevEntry = () => {
          const restoreState: LarasHistoryState = {
            larasRoute: prevEntry.route,
            idx: prevIdx,
            key: prevEntry.key,
          };
          try {
            window.history.pushState(restoreState, '', buildBrowserUrlForRoute(prevEntry.route));
          } catch {
            // ignore
          }
        };

        if (guardPromptInFlightRef.current) {
          repushPrevEntry();
          return;
        }

        void confirmLeaveIfDirty().then((allowed) => {
          if (allowed) {
            applyResolvedRoutePop(poppedRoute!, targetIdx, targetKey, hadValidState);
          } else {
            repushPrevEntry();
          }
        });
        return;
      }

      applyResolvedRoutePop(poppedRoute, targetIdx, targetKey, hadValidState);
    };

    const onHashChange = () => {
      if (!authUser || authUser.mustChangePassword) return;
      if (!window.location.hash.startsWith('#/')) return;
      const deep = resolvePathDeepLink(
        window.location.pathname,
        window.location.search,
        authUser.role,
        window.location.hash
      );
      if (deep && deep.route.view !== 'login') {
        const currentEntry = getCurrentEntry(historyStackRef.current);
        if (currentEntry && isSameRoute(currentEntry.route, deep.route)) {
          return;
        }
        applyResolvedRoutePop(deep.route, historyStackRef.current.index, undefined, false);
      }
    };

    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      clearPendingInAppBack();
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [authUser, applyResolvedRoutePop, clearPendingInAppBack, confirmLeaveIfDirty]);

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
      const course = courses.find((c) => c.id === courseId);
      const targetStudent =
        students.find((s) => s.id === studentId) ??
        (studentId === currentStudent.id ? currentStudent : undefined);
      if (course && targetStudent) {
        const assignedSection = studentSectionsByCourse[courseId]?.[targetStudent.id];
        const enrichedStudent = assignedSection
          ? {
              ...targetStudent,
              sectionId: assignedSection.sectionId,
              sectionName: assignedSection.sectionName,
            }
          : targetStudent;
        const ledger = buildCourseGradebook({
          course,
          students: [enrichedStudent],
          assignments,
          submissions,
          liveSessions,
          attendance,
          persistedColumns: gradebookColumns,
          persistedEntries: gradebookEntries,
          classGradebooks,
          viewerRole: includeUnreleased ? 'dosen' : 'mahasiswa',
          viewerStudentId: targetStudent.id,
        });
        const row = ledger.rows[0];
        if (row) return row.finalPercentage;
      }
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
    [
      courses,
      students,
      currentStudent,
      studentSectionsByCourse,
      assignments,
      submissions,
      liveSessions,
      attendance,
      gradebookColumns,
      gradebookEntries,
      classGradebooks,
    ]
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
        const data = unwrapResult(
          await api.courses.create(
            {
              code: input.code.trim().toUpperCase(),
              title: input.title.trim(),
              termId: input.termId.trim(),
              ...(input.curriculumSemester !== undefined
                ? { curriculumSemester: input.curriculumSemester }
                : {}),
              scheduleLabel: input.scheduleLabel,
              room: input.room,
              accentColor: input.accentColor,
              coverImage: input.coverImage,
            },
            requestId
          )
        );
        setCourses((prev) => [data.course, ...prev.filter((c) => c.id !== data.course.id)]);
        pushToast(t('lms.toast.courseCreated', { code: data.course.code }), 'success');
        return data.course;
      } catch (err) {
        setCourses(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.courseCreateFailed')), 'error');
        return null;
      }
    },
    [courses, pushToast]
  );

  const updateCourseRPS = useCallback(
    async (courseId: string, sections: CourseSection[]) => {
      const prevSnapshot = courses;
      try {
        const data = unwrapResult(
          await api.courses.updateRps(courseId, sections, generateRequestId())
        );
        setCourses((prev) =>
          prev.map((c) => (c.id === courseId ? { ...c, sections: data.sections } : c))
        );
        pushToast(t('lms.toast.rpsSaved'), 'success');
      } catch (err) {
        setCourses(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.rpsSaveFailed')), 'error');
      }
    },
    [courses, pushToast]
  );

  const saveCourseRpsPlan = useCallback(
    async (courseId: string, plan: RpsPlan): Promise<boolean> => {
      try {
        const data = unwrapResult(await api.courses.saveRpsPlan(courseId, plan, generateRequestId()));
        setCourses((prev) => prev.map((c) => (c.id === courseId ? { ...c, ...data.plan } : c)));
        return true;
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.rpsSaveFailed')), 'error');
        return false;
      }
    },
    [pushToast]
  );

  const setCourseTerm = useCallback(
    async (courseId: string, termId: string | null): Promise<Course | null> => {
      try {
        const data = unwrapResult(
          await api.courses.setCourseTerm(courseId, termId, generateRequestId())
        );
        setCourses((prev) => prev.map((c) => (c.id === courseId ? data.course : c)));
        return data.course;
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('academicCalendar.toast.termAssignFailed')), 'error');
        return null;
      }
    },
    [pushToast]
  );

  const setCourseCurriculumSemester = useCallback(
    async (courseId: string, curriculumSemester: number | null): Promise<Course | null> => {
      try {
        const data = unwrapResult(
          await api.courses.setCourseCurriculumSemester(courseId, curriculumSemester, generateRequestId())
        );
        setCourses((prev) => prev.map((c) => (c.id === courseId ? data.course : c)));
        return data.course;
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('academicCalendar.toast.termAssignFailed')), 'error');
        return null;
      }
    },
    [pushToast]
  );

  const updateClassGradebook = useCallback(
    (courseId: string, sectionId: string, patch: Partial<ClassGradebook>) => {
      setClassGradebooks((prev) => {
        const current = prev.find((b) => b.sectionId === sectionId) ?? {
          courseId,
          sectionId,
          assessmentComponents: null,
        };
        return [...prev.filter((b) => b.sectionId !== sectionId), { ...current, ...patch }];
      });
    },
    []
  );

  const setCourseArchived = useCallback(
    async (courseId: string, archived: boolean, requestId?: string): Promise<Result<Course>> => {
      try {
        const data = unwrapResult(
          await api.courses.setCourseArchived(courseId, archived, requestId ?? generateRequestId())
        );
        setCourses((prev) => prev.map((c) => (c.id === courseId ? data.course : c)));
        return { ok: true, data: data.course };
      } catch (err) {
        return { ok: false, error: reportApiError(err) };
      }
    },
    [reportApiError]
  );

  const setCourseMeeting = useCallback(
    async (
      courseId: string,
      input: {
        daysOfWeek: number[];
        startTime: string;
        endTime: string;
        room: string;
        credits?: number | string | null;
      },
      requestId?: string
    ): Promise<Result<Course>> => {
      try {
        const data = unwrapResult(
          await api.courses.setCourseMeeting(courseId, input, requestId ?? generateRequestId())
        );
        setCourses((prev) => prev.map((c) => (c.id === courseId ? data.course : c)));
        return { ok: true, data: data.course };
      } catch (err) {
        return { ok: false, error: reportApiError(err) };
      }
    },
    [reportApiError]
  );

  const setSectionMeeting = useCallback(
    async (
      courseId: string,
      sectionId: string,
      input: SectionMeetingUpdateInput,
      requestId?: string
    ): Promise<Result<CourseSectionsMutation>> => {
      try {
        const data = unwrapResult(
          await api.courseSections.setMeeting(
            courseId,
            sectionId,
            input,
            requestId ?? generateRequestId()
          )
        );
        setCourseSectionsByCourse((prev) => ({
          ...prev,
          [courseId]: data.sections.map((s) => ({
            id: s.id,
            name: s.name,
            sortOrder: s.sortOrder,
            meeting: s.meeting ?? null,
          })),
        }));
        setStudentSectionsByCourse((prev) => {
          const forCourse = prev[courseId];
          if (!forCourse) return prev;
          let changed = false;
          const nextForCourse: Record<string, StudentSectionAssignment> = {};
          for (const [stuId, assign] of Object.entries(forCourse)) {
            if (assign.sectionId === sectionId) {
              changed = true;
              nextForCourse[stuId] = { ...assign, meeting: data.section.meeting ?? null };
            } else {
              nextForCourse[stuId] = assign;
            }
          }
          return changed ? { ...prev, [courseId]: nextForCourse } : prev;
        });
        return { ok: true, data };
      } catch (err) {
        return { ok: false, error: reportApiError(err) };
      }
    },
    [reportApiError]
  );

  const resolveCourseRpsDiff = useCallback(
    async (
      courseId: string,
      proposed: CourseSection[],
      decisions: Record<string, 'accept' | 'reject'>
    ): Promise<CourseSection[] | null> => {
      const prevSnapshot = courses;
      try {
        const data = unwrapResult(
          await api.courses.resolveRpsDiff(courseId, proposed, decisions, generateRequestId())
        );
        setCourses((prev) =>
          prev.map((c) => (c.id === courseId ? { ...c, sections: data.sections } : c))
        );
        pushToast(t('lms.toast.rpsDiffApplied'), 'success');
        return data.sections;
      } catch (err) {
        setCourses(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.rpsDiffFailed')), 'error');
        return null;
      }
    },
    [courses, pushToast]
  );

  const updateCourseAILimits = useCallback(
    async (courseId: string, limits: StudentAILimits) => {
      const prevSnapshot = courses;
      try {
        const data = unwrapResult(
          await api.courses.updateAiLimits(courseId, limits, generateRequestId())
        );
        setCourses((prev) =>
          prev.map((c) => (c.id === courseId ? { ...c, studentAILimits: data.limits } : c))
        );
        pushToast(t('lms.toast.aiLimitsUpdated'), 'success');
      } catch (err) {
        setCourses(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.aiLimitsFailed')), 'error');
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
        const data = unwrapResult(
          await api.roster.updateAttendanceStatus(
            sessionId,
            { studentId, status },
            generateRequestId()
          )
        );
        setAttendance((prev) =>
          prev.map((sess) =>
            sess.id === data.sessionId
              ? { ...sess, records: { ...sess.records, [data.studentId]: data.status } }
              : sess
          )
        );
      } catch (err) {
        setAttendance(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.attendanceUpdateFailed')), 'error');
      }
    },
    [attendance, pushToast]
  );

  const createAttendanceSession = useCallback(
    async (courseId: string, title: string, date: string, sectionId?: string | null) => {
      const prevSnapshot = attendance;
      try {
        const data = unwrapResult(
          await api.roster.createAttendanceSession(
            courseId,
            { title, date, ...(sectionId ? { sectionId } : {}) },
            generateRequestId()
          )
        );
        setAttendance((prev) => [data.session, ...prev.filter((a) => a.id !== data.session.id)]);
        pushToast(t('lms.toast.attendanceCreated', { title: data.session.title }), 'success');
      } catch (err) {
        setAttendance(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.attendanceCreateFailed')), 'error');
      }
    },
    [attendance, pushToast]
  );

  const attendanceWriteQueueRef = useRef<Map<string, Promise<void>>>(new Map());
  const attendanceWriteSeqRef = useRef<Map<string, number>>(new Map());

  const setAttendanceCells = useCallback(
    async (courseId: string, changes: AttendanceCellChange[]) => {
      if (changes.length === 0) return;
      const nextSeq = (attendanceWriteSeqRef.current.get(courseId) ?? 0) + 1;
      attendanceWriteSeqRef.current.set(courseId, nextSeq);

      let rollbackSnapshot: AttendanceSession[] = [];
      // Optimistic: apply immediately on click; capture prior state via functional updater so rapid clicks never lose edits.
      setAttendance((prev) => {
        rollbackSnapshot = prev;
        return applyAttendanceChangesLocally(prev, changes);
      });

      const previousTask = attendanceWriteQueueRef.current.get(courseId) ?? Promise.resolve();
      const currentTask = previousTask
        .catch(() => undefined)
        .then(async () => {
          try {
            const data = unwrapResult(
              await api.roster.bulkSetAttendance(courseId, changes, generateRequestId())
            );
            // Only reconcile server state when no newer local roll is still in flight for this course.
            if (attendanceWriteSeqRef.current.get(courseId) === nextSeq) {
              const updated = new Map(data.sessions.map((s) => [s.id, s]));
              setAttendance((prev) => prev.map((sess) => updated.get(sess.id) ?? sess));
            }
          } catch (err) {
            if (attendanceWriteSeqRef.current.get(courseId) === nextSeq) {
              setAttendance(rollbackSnapshot);
            }
            pushToast(formatApiErrorForToast(err, t('lms.toast.attendanceUpdateFailed')), 'error');
          }
        });

      attendanceWriteQueueRef.current.set(courseId, currentTask);
      await currentTask;
    },
    [pushToast]
  );

  const createAttendanceBatch = useCallback(
    async (
      courseId: string,
      input: { sectionId?: string | null; prefill?: 'present' | 'none'; sessions: { title: string; date: string }[] }
    ) => {
      try {
        const data = unwrapResult(
          await api.roster.createAttendanceBatch(courseId, input, generateRequestId())
        );
        const createdIds = new Set(data.sessions.map((s) => s.id));
        setAttendance((prev) => [...data.sessions, ...prev.filter((a) => !createdIds.has(a.id))]);
        return { created: data.sessions.length, skipped: data.skipped.length };
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.attendanceCreateFailed')), 'error');
        return { created: 0, skipped: 0 };
      }
    },
    [pushToast]
  );

  // ==========================================
  // LIVE CLASS & ACTIVITY BUILDER MUTATIONS
  // ==========================================
  const createLiveSession = useCallback(
    async (
      courseId: string,
      title: string,
      scheduledDate: string,
      startTime: string,
      options?: { rpsWeek?: number | null; durationMinutes?: number; sectionId?: string | null }
    ): Promise<LiveClassSession | null> => {
      const prevSnapshot = liveSessions;
      try {
        const data = unwrapResult(
          await api.liveClass.create(
            courseId,
            {
              title,
              scheduledDate,
              startTime,
              ...(options?.rpsWeek !== undefined ? { rpsWeek: options.rpsWeek } : {}),
              ...(options?.durationMinutes !== undefined
                ? { durationMinutes: options.durationMinutes }
                : {}),
              ...(options?.sectionId ? { sectionId: options.sectionId } : {}),
            },
            generateRequestId()
          )
        );
        setLiveSessions((prev) => [data.session, ...prev.filter((s) => s.id !== data.session.id)]);
        recordLiveSessionSync(data.session.id, data.session.revision, data.session.elements ?? []);
        pushToast(t('lms.toast.liveDraftCreated', { title: data.session.title }), 'success');
        return data.session;
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.liveCreateFailed')), 'error');
        return null;
      }
    },
    [liveSessions, pushToast, recordLiveSessionSync]
  );

  const updateLiveSessionMeta = useCallback(
    async (
      sessionId: string,
      patch: {
        title?: string;
        scheduledDate?: string;
        startTime?: string;
        rpsWeek?: number | null;
        durationMinutes?: number;
      }
    ): Promise<boolean> => {
      const prevSnapshot = liveSessions;
      try {
        const data = unwrapResult(
          await api.liveClass.updateMeta(sessionId, patch, generateRequestId())
        );
        setLiveSessions((prev) =>
          prev.map((sess) => {
            if (sess.id !== sessionId) return sess;
            const nextRevision = data.revision ?? sess.revision;
            recordLiveSessionSync(sessionId, nextRevision, sess.elements);
            return {
              ...sess,
              title: data.title !== undefined ? data.title : sess.title,
              scheduledDate:
                data.scheduledDate !== undefined ? data.scheduledDate : sess.scheduledDate,
              startTime: data.startTime !== undefined ? data.startTime : sess.startTime,
              rpsWeek: data.rpsWeek !== undefined ? data.rpsWeek : sess.rpsWeek,
              durationMinutes:
                data.durationMinutes !== undefined ? data.durationMinutes : sess.durationMinutes,
              joinWindowLabel:
                data.joinWindowLabel !== undefined ? data.joinWindowLabel : sess.joinWindowLabel,
              joinUntil: data.joinUntil !== undefined ? data.joinUntil : sess.joinUntil,
              endsAt: data.endsAt !== undefined ? data.endsAt : sess.endsAt,
              revision: nextRevision,
            };
          })
        );
        return true;
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.liveTitleFailed')), 'error');
        return false;
      }
    },
    [liveSessions, pushToast, recordLiveSessionSync]
  );

  const refreshAcademicCalendar = useCallback(async () => {
    const [termsRes, eventsRes] = await Promise.all([
      api.academicCalendar.listTerms(),
      api.academicCalendar.listEvents(),
    ]);
    if (termsRes.ok) setAcademicTerms(termsRes.data.terms);
    if (eventsRes.ok) setAcademicCalendarEvents(eventsRes.data.events);
  }, []);

  const createAcademicTerm = useCallback(async (input: AcademicTermInput) => {
    const res = await api.academicCalendar.createTerm(input, generateRequestId());
    if (res.ok) {
      setAcademicTerms((prev) => {
        const base = res.data.term.isCurrent
          ? prev.map((tItem) => ({ ...tItem, isCurrent: false }))
          : prev;
        return [...base.filter((tItem) => tItem.id !== res.data.term.id), res.data.term].sort(
          (a, b) => a.startDate.localeCompare(b.startDate)
        );
      });
      pushToast(t('academicCalendar.toast.termSaved'), 'success');
    }
    return res;
  }, [pushToast]);

  const updateAcademicTerm = useCallback(
    async (termId: string, patch: Partial<AcademicTermInput>) => {
      const res = await api.academicCalendar.updateTerm(termId, patch, generateRequestId());
      if (res.ok) {
        setAcademicTerms((prev) =>
          prev
            .map((tItem) => {
              if (tItem.id === termId) return res.data.term;
              if (res.data.term.isCurrent) return { ...tItem, isCurrent: false };
              return tItem;
            })
            .sort((a, b) => a.startDate.localeCompare(b.startDate))
        );
        pushToast(t('academicCalendar.toast.termSaved'), 'success');
      }
      return res;
    },
    [pushToast]
  );

  const setCurrentAcademicTerm = useCallback(
    async (termId: string) => {
      const res = await api.academicCalendar.setCurrentTerm(termId, generateRequestId());
      if (res.ok) {
        setAcademicTerms((prev) =>
          prev.map((tItem) => ({ ...tItem, isCurrent: tItem.id === termId }))
        );
        pushToast(t('academicCalendar.toast.currentTermSet', { name: res.data.term.name }), 'success');
      }
      return res;
    },
    [pushToast]
  );

  const closeAcademicTerm = useCallback(
    async (
      termId: string,
      options: { closeSelfEnrollment: boolean; archiveCourses: boolean }
    ) => {
      const res = await api.academicCalendar.closeTerm(termId, options, generateRequestId());
      if (res.ok) {
        pushToast(
          t('academicCalendar.toast.termClosed', {
            name: res.data.term.name,
            closed: res.data.closedEnrollmentCount,
            archived: res.data.archivedCount,
          }),
          'success'
        );
      }
      return res;
    },
    [pushToast]
  );

  const deleteAcademicTerm = useCallback(
    async (termId: string) => {
      const res = await api.academicCalendar.deleteTerm(termId, generateRequestId());
      if (res.ok) {
        setAcademicTerms((prev) => prev.filter((tItem) => tItem.id !== termId));
        pushToast(t('academicCalendar.toast.termDeleted'), 'info');
      }
      return res;
    },
    [pushToast]
  );

  const createAcademicCalendarEvent = useCallback(
    async (input: AcademicCalendarEventInput) => {
      const res = await api.academicCalendar.createEvent(input, generateRequestId());
      if (res.ok) {
        setAcademicCalendarEvents((prev) =>
          [...prev.filter((e) => e.id !== res.data.event.id), res.data.event].sort((a, b) =>
            a.startDate.localeCompare(b.startDate)
          )
        );
        pushToast(t('academicCalendar.toast.eventSaved'), 'success');
      }
      return res;
    },
    [pushToast]
  );

  const updateAcademicCalendarEvent = useCallback(
    async (eventId: string, patch: Partial<AcademicCalendarEventInput>) => {
      const res = await api.academicCalendar.updateEvent(eventId, patch, generateRequestId());
      if (res.ok) {
        setAcademicCalendarEvents((prev) =>
          prev
            .map((e) => (e.id === eventId ? res.data.event : e))
            .sort((a, b) => a.startDate.localeCompare(b.startDate))
        );
        pushToast(t('academicCalendar.toast.eventSaved'), 'success');
      }
      return res;
    },
    [pushToast]
  );

  const deleteAcademicCalendarEvent = useCallback(
    async (eventId: string) => {
      const res = await api.academicCalendar.deleteEvent(eventId, generateRequestId());
      if (res.ok) {
        setAcademicCalendarEvents((prev) => prev.filter((e) => e.id !== eventId));
        pushToast(t('academicCalendar.toast.eventDeleted'), 'info');
      }
      return res;
    },
    [pushToast]
  );

  const importAcademicCalendarEvents = useCallback(
    async (
      payload: V1CalendarJsonPayload & { termId?: string | null },
      options: { dryRun: boolean }
    ) => {
      const res = await api.academicCalendar.importEvents(payload, options, generateRequestId());
      if (res.ok && !options.dryRun) {
        const createdTerms = res.data.createdTerms ?? [];
        if (createdTerms.length > 0) {
          setAcademicTerms((prev) => {
            const hasNewCurrent = createdTerms.some((tItem) => tItem.isCurrent);
            const base = hasNewCurrent
              ? prev.map((tItem) => ({ ...tItem, isCurrent: false }))
              : prev;
            const existingIds = new Set(base.map((tItem) => tItem.id));
            const added = createdTerms.filter((tItem) => !existingIds.has(tItem.id));
            return [...base, ...added].sort((a, b) => a.startDate.localeCompare(b.startDate));
          });
        }
        if (res.data.createdEvents.length > 0) {
          setAcademicCalendarEvents((prev) => {
            const existingIds = new Set(prev.map((e) => e.id));
            const added = res.data.createdEvents.filter((e) => !existingIds.has(e.id));
            return [...prev, ...added].sort((a, b) => a.startDate.localeCompare(b.startDate));
          });
        }
        if (res.data.createdEvents.length > 0 || createdTerms.length > 0) {
          pushToast(
            t('academicCalendar.toast.imported', { count: res.data.createdEvents.length }),
            'success'
          );
        }
      }
      return res;
    },
    [pushToast]
  );

  const exportAcademicCalendarEvents = useCallback(async () => {
    return api.academicCalendar.exportEvents();
  }, []);

  const deleteLiveSession = useCallback(
    async (sessionId: string): Promise<boolean> => {
      const prevSnapshot = liveSessions;
      try {
        unwrapResult(await api.liveClass.delete(sessionId, generateRequestId()));
        setLiveSessions((prev) => prev.filter((sess) => sess.id !== sessionId));
        delete liveSessionSyncRef.current[sessionId];
        pushToast(t('calendar.toast.liveDeleted'), 'info');
        return true;
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('calendar.toast.saveFailed')), 'error');
        return false;
      }
    },
    [liveSessions, pushToast]
  );

  const createPersonalEvent = useCallback(
    async (input: PersonalEventInput): Promise<PersonalCalendarEvent | null> => {
      const prevSnapshot = personalEvents;
      try {
        const data = unwrapResult(
          await api.schedule.createPersonalEvent(input, generateRequestId())
        );
        setPersonalEvents((prev) => [
          ...prev.filter((e) => e.id !== data.event.id),
          data.event,
        ]);
        pushToast(t('calendar.toast.eventCreated', { title: data.event.title }), 'success');
        return data.event;
      } catch (err) {
        setPersonalEvents(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('calendar.toast.saveFailed')), 'error');
        return null;
      }
    },
    [personalEvents, pushToast]
  );

  const updatePersonalEvent = useCallback(
    async (
      eventId: string,
      patch: Partial<PersonalEventInput>
    ): Promise<PersonalCalendarEvent | null> => {
      const prevSnapshot = personalEvents;
      try {
        const data = unwrapResult(
          await api.schedule.updatePersonalEvent(eventId, patch, generateRequestId())
        );
        setPersonalEvents((prev) =>
          prev.map((e) => (e.id === eventId ? data.event : e))
        );
        return data.event;
      } catch (err) {
        setPersonalEvents(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('calendar.toast.saveFailed')), 'error');
        return null;
      }
    },
    [personalEvents, pushToast]
  );

  const deletePersonalEvent = useCallback(
    async (eventId: string): Promise<boolean> => {
      const prevSnapshot = personalEvents;
      try {
        unwrapResult(await api.schedule.deletePersonalEvent(eventId, generateRequestId()));
        setPersonalEvents((prev) => prev.filter((e) => e.id !== eventId));
        pushToast(t('calendar.toast.eventDeleted'), 'info');
        return true;
      } catch (err) {
        setPersonalEvents(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('calendar.toast.saveFailed')), 'error');
        return false;
      }
    },
    [personalEvents, pushToast]
  );

  const createCourseExam = useCallback(
    async (courseId: string, input: CourseExamInput): Promise<CourseExam | null> => {
      const prevSnapshot = exams;
      try {
        const data = unwrapResult(
          await api.schedule.createExam(courseId, input, generateRequestId())
        );
        setExams((prev) => [...prev.filter((e) => e.id !== data.exam.id), data.exam]);
        pushToast(t('calendar.toast.examCreated', { title: data.exam.title }), 'success');
        return data.exam;
      } catch (err) {
        setExams(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('calendar.toast.saveFailed')), 'error');
        return null;
      }
    },
    [exams, pushToast]
  );

  const updateCourseExam = useCallback(
    async (examId: string, patch: Partial<CourseExamInput>): Promise<CourseExam | null> => {
      const prevSnapshot = exams;
      try {
        const data = unwrapResult(
          await api.schedule.updateExam(examId, patch, generateRequestId())
        );
        setExams((prev) => prev.map((e) => (e.id === examId ? data.exam : e)));
        pushToast(t('calendar.toast.examUpdated'), 'success');
        return data.exam;
      } catch (err) {
        setExams(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('calendar.toast.saveFailed')), 'error');
        return null;
      }
    },
    [exams, pushToast]
  );

  const deleteCourseExam = useCallback(
    async (examId: string): Promise<boolean> => {
      const prevSnapshot = exams;
      try {
        unwrapResult(await api.schedule.deleteExam(examId, generateRequestId()));
        setExams((prev) => prev.filter((e) => e.id !== examId));
        pushToast(t('calendar.toast.examDeleted'), 'info');
        return true;
      } catch (err) {
        setExams(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('calendar.toast.saveFailed')), 'error');
        return false;
      }
    },
    [exams, pushToast]
  );

  const updateLiveSessionElements = useCallback(
    async (
      sessionId: string,
      elements: ActivityElement[],
      saveVersionLabel?: string,
      requestId?: string,
      options?: {
        baseRevision?: number;
        baseElements?: ActivityElement[];
        activities?: ActivityMeta[] | null;
      }
    ): Promise<Result<{ revision?: number; elements?: ActivityElement[]; activities?: ActivityMeta[] }>> => {
      const prevSnapshot = liveSessions;
      const tracked = liveSessionSyncRef.current[sessionId];
      const currentSess = liveSessions.find((s) => s.id === sessionId);
      const baseRevision = options?.baseRevision ?? tracked?.revision ?? currentSess?.revision;
      const baseElements = options?.baseElements ?? tracked?.elements ?? currentSess?.elements;
      try {
        const data = unwrapResult(
          await api.builder.updateLiveSessionElements(
            sessionId,
            {
              elements,
              ...(options?.activities !== undefined ? { activities: options.activities } : {}),
              saveVersionLabel,
              ...(baseRevision !== undefined
                ? { baseRevision, baseElements: baseElements ?? [] }
                : {}),
            },
            requestId ?? generateRequestId()
          )
        );
        const nextElements = data.elements ?? elements;
        const nextRevision = data.revision ?? baseRevision;
        const nextActivities =
          data.activities !== undefined
            ? data.activities
            : options?.activities === null
              ? undefined
              : options?.activities ?? currentSess?.activities;
        recordLiveSessionSync(sessionId, nextRevision, nextElements);
        setLiveSessions((prev) =>
          prev.map((sess) =>
            sess.id === sessionId
              ? {
                  ...sess,
                  elements: nextElements,
                  activities: nextActivities,
                  versions: data.versions ?? sess.versions,
                  revision: nextRevision,
                }
              : sess
          )
        );
        return ok({ revision: nextRevision, elements: nextElements, activities: nextActivities });
      } catch (e) {
        setLiveSessions(prevSnapshot);
        const apiErr = reportApiError(e);
        return err(apiErr);
      }
    },
    [liveSessions, recordLiveSessionSync, reportApiError]
  );

  const acceptLiveSessionServerVersion = useCallback(
    (
      sessionId: string,
      revision: number | undefined,
      elements: ActivityElement[],
      activities?: ActivityMeta[] | null
    ) => {
      const cloned = JSON.parse(JSON.stringify(elements)) as ActivityElement[];
      recordLiveSessionSync(sessionId, revision, cloned);
      setLiveSessions((prev) =>
        prev.map((sess) =>
          sess.id === sessionId
            ? {
                ...sess,
                elements: cloned,
                ...(activities !== undefined
                  ? { activities: activities ? JSON.parse(JSON.stringify(activities)) : undefined }
                  : {}),
                ...(revision !== undefined ? { revision } : {}),
              }
            : sess
        )
      );
    },
    [recordLiveSessionSync]
  );

  const restoreLiveSessionVersion = useCallback(
    async (sessionId: string, versionId: string) => {
      const prevSnapshot = liveSessions;
      try {
        const data = unwrapResult(
          await api.builder.restoreLiveSessionVersion(sessionId, versionId, generateRequestId())
        );
        const nextRevision = data.revision;
        recordLiveSessionSync(sessionId, nextRevision, data.elements);
        setLiveSessions((prev) =>
          prev.map((sess) =>
            sess.id === sessionId
              ? {
                  ...sess,
                  elements: data.elements,
                  activities: data.activities,
                  ...(data.versions ? { versions: data.versions } : {}),
                  ...(nextRevision !== undefined ? { revision: nextRevision } : {}),
                }
              : sess
          )
        );
        pushToast(t('lms.toast.activityVersionRestored'), 'success');
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.versionRestoreFailed')), 'error');
      }
    },
    [liveSessions, pushToast, recordLiveSessionSync]
  );

  const publishLiveSession = useCallback(
    async (sessionId: string, status: LiveClassSession['status']) => {
      const prevSnapshot = liveSessions;
      try {
        const data = unwrapResult(
          await api.liveClass.publish(sessionId, status, generateRequestId())
        );
        setLiveSessions((prev) =>
          prev.map((s) => {
            if (s.id !== sessionId) return s;
            const nextRevision = data.revision ?? s.revision;
            recordLiveSessionSync(sessionId, nextRevision, s.elements);
            return {
              ...s,
              status: data.status,
              joinWindowOpen: data.joinWindowOpen,
              resultsReleasedAt:
                data.resultsReleasedAt !== undefined ? data.resultsReleasedAt : s.resultsReleasedAt,
              revision: nextRevision,
            };
          })
        );
        pushToast(
          data.status === 'live'
            ? t('lms.toast.liveOpen')
            : data.status === 'cancelled'
            ? t('lms.toast.liveCancelled')
            : t('lms.toast.liveSavedAs', {
                status:
                  data.status === 'scheduled'
                    ? t('courseLive.status.scheduled')
                    : data.status === 'completed'
                    ? t('courseLive.status.completed')
                    : t('courseLive.status.draft'),
              }),
          'success'
        );
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.liveStatusFailed')), 'error');
      }
    },
    [liveSessions, pushToast, recordLiveSessionSync]
  );

  const refreshLiveSession = useCallback(
    async (sessionId: string): Promise<LiveClassSession | null> => {
      try {
        const data = unwrapResult(await api.liveClass.get(sessionId));
        setLiveSessions((prev) => {
          const exists = prev.some((s) => s.id === data.session.id);
          if (!exists) return [data.session, ...prev];
          return prev.map((s) => (s.id === data.session.id ? data.session : s));
        });
        if (data.attendance) {
          const updatedAtt = data.attendance;
          setAttendance((prev) => {
            const exists = prev.some((a) => a.id === updatedAtt.id);
            if (!exists) return [...prev, updatedAtt];
            return prev.map((a) => (a.id === updatedAtt.id ? updatedAtt : a));
          });
        }
        return data.session;
      } catch {
        return null;
      }
    },
    []
  );

  const releaseLiveSessionResults = useCallback(
    async (sessionId: string): Promise<boolean> => {
      const prevSnapshot = liveSessions;
      const prevSession = liveSessions.find((s) => s.id === sessionId);
      const wasReleasedBefore = Boolean(prevSession?.resultsReleasedAt);
      const notifiedCount = Math.max(
        Object.keys(prevSession?.attempts ?? {}).length,
        prevSession ? courses.find((c) => c.id === prevSession.courseId)?.enrolledCount ?? 0 : 0,
        1
      );
      try {
        const data = unwrapResult(
          await api.liveClass.releaseResults(sessionId, generateRequestId())
        );
        setLiveSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId ? { ...s, resultsReleasedAt: data.resultsReleasedAt } : s
          )
        );
        pushToast(
          wasReleasedBefore
            ? t('notifications.lecturerToast.releasedWithAlready', {
                count: notifiedCount,
                already: notifiedCount,
              })
            : t('notifications.lecturerToast.released', { count: notifiedCount }),
          'success'
        );
        return true;
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.liveResultsReleaseFailed')), 'error');
        return false;
      }
    },
    [courses, liveSessions, pushToast]
  );

  const updateLiveSessionAttendance = useCallback(
    async (
      sessionId: string,
      studentIds: string[],
      status: AttendanceStatus
    ): Promise<boolean> => {
      if (studentIds.length === 0) return false;
      const prevSnapshot = attendance;
      try {
        const payload =
          studentIds.length === 1
            ? { studentId: studentIds[0], status }
            : { studentIds, status };
        const data = unwrapResult(
          await api.liveClass.setAttendance(sessionId, payload, generateRequestId())
        );
        const updatedAtt = data.attendance;
        setAttendance((prev) => {
          const exists = prev.some((a) => a.id === updatedAtt.id);
          if (!exists) return [...prev, updatedAtt];
          return prev.map((a) => (a.id === updatedAtt.id ? updatedAtt : a));
        });
        pushToast(t('lms.toast.attendanceUpdated'), 'success');
        return true;
      } catch (err) {
        setAttendance(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.attendanceUpdateFailed')), 'error');
        return false;
      }
    },
    [attendance, pushToast]
  );

  const checkInLiveSession = useCallback(
    async (sessionId: string) => {
      const prevSnapshot = liveSessions;
      try {
        const data = unwrapResult(
          await api.liveClass.checkIn(sessionId, generateRequestId())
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
        pushToast(t('lms.toast.liveCheckedIn'), 'success');
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.liveCheckInFailed')), 'error');
      }
    },
    [liveSessions, pushToast]
  );

  const saveLiveAnswer = useCallback(
    async (sessionId: string, answers: Record<string, unknown>, baseRevision: number, requestId: string) => {
        const data = unwrapResult(
          await api.liveClass.saveAnswer(sessionId, { answers, baseRevision }, requestId)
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
        const data = unwrapResult(
          await api.liveClass.submit(sessionId, generateRequestId())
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
        pushToast(t('lms.toast.liveSubmitted'), 'success');
        return true;
      } catch (err) {
        setLiveSessions(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.liveSubmitFailed')), 'error');
        return false;
      }
    },
    [liveSessions, pushToast]
  );

  const gradeLiveAttempt = useCallback(
    async (
      sessionId: string,
      studentId: string,
      score: number,
      feedback: string,
      answerOverrides?: LiveAnswerOverrides | null,
      baseRevision?: number
    ) => {
      try {
        const data = unwrapResult(
          await api.liveClass.gradeAttempt(
            sessionId,
            {
              studentId,
              score,
              feedback,
              ...(answerOverrides !== undefined ? { answerOverrides } : {}),
              ...(baseRevision !== undefined ? { baseRevision } : {}),
            },
            generateRequestId()
          )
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
        pushToast(t('lms.toast.liveFeedbackSaved'), 'success');
        return true;
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.liveGradeFailed')), 'error');
        return false;
      }
    },
    [pushToast, t]
  );

  const applyLiveSessionAttempt = useCallback((sessionId: string, attempt: LiveStudentAttempt) => {
    setLiveSessions((prev) =>
      prev.map((sess) =>
        sess.id === sessionId
          ? {
              ...sess,
              attempts: { ...sess.attempts, [attempt.studentId]: attempt },
            }
          : sess
      )
    );
  }, []);

  const addLiveAttemptAnnotation = useCallback(
    async (
      sessionId: string,
      studentId: string,
      payload: {
        elementId: string;
        quote: string;
        comment: string;
        severity: AnnotationSeverity;
        baseRevision?: number;
      }
    ) => {
      try {
        const data = unwrapResult(
          await api.liveClass.addAnnotation(sessionId, studentId, payload, generateRequestId())
        );
        applyLiveSessionAttempt(sessionId, data.attempt);
        return data.attempt;
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.annotationAddFailed')), 'error');
        return null;
      }
    },
    [applyLiveSessionAttempt, pushToast, t]
  );

  const updateLiveAttemptAnnotation = useCallback(
    async (
      sessionId: string,
      studentId: string,
      annotationId: string,
      payload: {
        elementId: string;
        quote?: string;
        comment?: string;
        severity?: AnnotationSeverity;
        baseRevision?: number;
      }
    ) => {
      try {
        const data = unwrapResult(
          await api.liveClass.updateAnnotation(
            sessionId,
            studentId,
            annotationId,
            payload,
            generateRequestId()
          )
        );
        applyLiveSessionAttempt(sessionId, data.attempt);
        return data.attempt;
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.annotationUpdateFailed')), 'error');
        return null;
      }
    },
    [applyLiveSessionAttempt, pushToast, t]
  );

  const deleteLiveAttemptAnnotation = useCallback(
    async (
      sessionId: string,
      studentId: string,
      annotationId: string,
      payload: { elementId: string; baseRevision?: number }
    ) => {
      try {
        const data = unwrapResult(
          await api.liveClass.deleteAnnotation(
            sessionId,
            studentId,
            annotationId,
            payload,
            generateRequestId()
          )
        );
        applyLiveSessionAttempt(sessionId, data.attempt);
        return data.attempt;
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.annotationDeleteFailed')), 'error');
        return null;
      }
    },
    [applyLiveSessionAttempt, pushToast, t]
  );

  const generateLiveAttemptAiDraft = useCallback(
    async (sessionId: string, studentId: string, elementId?: string) => {
      try {
        const data = unwrapResult(
          await api.liveClass.generateAiDraft(
            sessionId,
            studentId,
            elementId ? { elementId } : {},
            generateRequestId()
          )
        );
        applyLiveSessionAttempt(sessionId, data.attempt);
        pushToast(t('liveGrading.ai.toastGenerated'), 'success');
        return data.attempt;
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('liveGrading.ai.toastGenerateFailed')), 'error');
        return null;
      }
    },
    [applyLiveSessionAttempt, pushToast, t]
  );

  const reviewLiveAttemptAiFinding = useCallback(
    async (
      sessionId: string,
      studentId: string,
      payload: {
        elementId: string;
        action: 'approve' | 'edit' | 'reject' | 'approve_all';
        findingId?: string;
        editedComment?: string;
        baseRevision?: number;
      }
    ) => {
      try {
        const data = unwrapResult(
          await api.liveClass.reviewAiFinding(sessionId, studentId, payload, generateRequestId())
        );
        applyLiveSessionAttempt(sessionId, data.attempt);
        return data.attempt;
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.aiReviewSaveFailed')), 'error');
        return null;
      }
    },
    [applyLiveSessionAttempt, pushToast, t]
  );

  const acceptHighConfidenceLiveAttempts = useCallback(
    async (sessionId: string, sectionId?: string | null) => {
      try {
        const data = unwrapResult(
          await api.liveClass.acceptHighConfidence(
            sessionId,
            generateRequestId(),
            sectionId ?? null
          )
        );
        if (data.attempts.length > 0) {
          setLiveSessions((prev) =>
            prev.map((sess) => {
              if (sess.id !== sessionId) return sess;
              const nextAttempts = { ...sess.attempts };
              for (const att of data.attempts) {
                nextAttempts[att.studentId] = att;
              }
              return { ...sess, attempts: nextAttempts };
            })
          );
        }
        pushToast(
          t('liveGrading.bulkAi.toastAccepted', { count: data.acceptedCount }),
          'success'
        );
        return { acceptedCount: data.acceptedCount };
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('liveGrading.bulkAi.toastAcceptFailed')), 'error');
        return null;
      }
    },
    [pushToast, t]
  );

  // ==========================================
  // LESSONS & ASSIGNMENTS MUTATIONS
  // ==========================================
  const toggleLessonComplete = useCallback(
    async (lessonId: string) => {
      const prevSnapshot = lessons;
      try {
        const data = unwrapResult(
          await api.courses.toggleLessonComplete(lessonId, generateRequestId())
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
        pushToast(
          data.completed ? t('lms.toast.lessonDone') : t('lms.toast.lessonIncomplete'),
          'info'
        );
      } catch (err) {
        setLessons(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.lessonStatusFailed')), 'error');
      }
    },
    [lessons, pushToast]
  );

  const addLesson = useCallback(
    async (courseId: string, input: NewLessonInput): Promise<Lesson | null> => {
      const prevSnapshot = lessons;
      try {
        const data = unwrapResult(
          await api.courses.addLesson(courseId, input, generateRequestId())
        );
        setLessons((prev) => [...prev.filter((l) => l.id !== data.lesson.id), data.lesson]);
        pushToast(t('lms.toast.lessonPublished', { title: data.lesson.title }), 'success');
        return data.lesson;
      } catch (err) {
        setLessons(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.lessonCreateFailed')), 'error');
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
        activities?: ActivityMeta[] | null;
      },
      requestId?: string
    ): Promise<Result<void>> => {
      const prevSnapshot = lessons;
      try {
        const data = unwrapResult(
          await api.builder.updateLessonElements(
            lessonId,
            {
              elements,
              ...(meta?.activities !== undefined ? { activities: meta.activities } : {}),
              meta,
            },
            requestId ?? generateRequestId()
          )
        );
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
                  activities:
                    data.activities !== undefined
                      ? data.activities
                      : meta?.activities === null
                        ? undefined
                        : meta?.activities ?? les.activities,
                  versions: data.versions ?? les.versions,
                }
              : les
          )
        );
        return ok(undefined);
      } catch (e) {
        setLessons(prevSnapshot);
        const apiErr = reportApiError(e);
        return err(apiErr);
      }
    },
    [lessons, reportApiError]
  );

  const restoreLessonVersion = useCallback(
    async (lessonId: string, versionId: string) => {
      const prevSnapshot = lessons;
      try {
        const data = unwrapResult(
          await api.builder.restoreLessonVersion(lessonId, versionId, generateRequestId())
        );
        setLessons((prev) =>
          prev.map((les) =>
            les.id === lessonId
              ? { ...les, elements: data.elements, activities: data.activities }
              : les
          )
        );
        pushToast(t('lms.toast.lessonVersionRestored'), 'success');
      } catch (err) {
        setLessons(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.lessonVersionRestoreFailed')), 'error');
      }
    },
    [lessons, pushToast]
  );

  const addAssignment = useCallback(
    async (courseId: string, input: NewAssignmentInput): Promise<Assignment | null> => {
      const prevSnapshot = assignments;
      try {
        const data = unwrapResult(
          await api.assignments.create(courseId, input, generateRequestId())
        );
        setAssignments((prev) => [
          data.assignment,
          ...prev.filter((a) => a.id !== data.assignment.id),
        ]);
        pushToast(
          data.assignment.published
            ? t('lms.toast.assignmentPublished', { title: data.assignment.title })
            : t('lms.toast.assignmentDraftCreated', { title: data.assignment.title }),
          'success'
        );
        return data.assignment;
      } catch (err) {
        setAssignments(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.assignmentCreateFailed')), 'error');
        return null;
      }
    },
    [assignments, pushToast]
  );

  const deleteAssignment = useCallback(
    async (assignmentId: string): Promise<boolean> => {
      const prevAssignments = assignments;
      const prevSubmissions = submissions;
      const targetTitle = prevAssignments.find((a) => a.id === assignmentId)?.title ?? '';
      try {
        unwrapResult(await api.assignments.delete(assignmentId, generateRequestId()));
        setAssignments((prev) => prev.filter((a) => a.id !== assignmentId));
        setSubmissions((prev) => prev.filter((s) => s.assignmentId !== assignmentId));
        pushToast(t('lms.toast.assignmentDeleted', { title: targetTitle }), 'success');
        return true;
      } catch (e) {
        setAssignments(prevAssignments);
        setSubmissions(prevSubmissions);
        pushToast(formatApiErrorForToast(e, t('lms.toast.assignmentDeleteFailed')), 'error');
        return false;
      }
    },
    [assignments, submissions, pushToast]
  );

  const updateAssignmentElements = useCallback(
    async (
      assignmentId: string,
      elements: ActivityElement[],
      meta?: {
        sectionId?: string | null;
        title?: string;
        category?: AssignmentCategory;
        dueDate?: string;
        dueTime?: string;
        points?: number;
        allowedAttempts?: number;
        brief?: string;
        instructions?: string[];
        rubric?: RubricCriterion[];
        activities?: ActivityMeta[] | null;
        published?: boolean;
        saveVersionLabel?: string;
      },
      requestId?: string
    ): Promise<Result<void>> => {
      const prevSnapshot = assignments;
      try {
        const data = unwrapResult(
          await api.builder.updateAssignmentElements(
            assignmentId,
            {
              elements,
              ...(meta?.activities !== undefined ? { activities: meta.activities } : {}),
              meta,
            },
            requestId ?? generateRequestId()
          )
        );
        if (data.assignment) {
          setAssignments((prev) =>
            prev.map((asg) => (asg.id === assignmentId ? data.assignment : asg))
          );
        }
        return ok(undefined);
      } catch (e) {
        setAssignments(prevSnapshot);
        const apiErr = reportApiError(e);
        return err(apiErr);
      }
    },
    [assignments, reportApiError]
  );

  const restoreAssignmentVersion = useCallback(
    async (assignmentId: string, versionId: string) => {
      const prevSnapshot = assignments;
      try {
        const data = unwrapResult(
          await api.builder.restoreAssignmentVersion(assignmentId, versionId, generateRequestId())
        );
        if (data.assignment) {
          setAssignments((prev) =>
            prev.map((asg) => (asg.id === assignmentId ? data.assignment : asg))
          );
        }
        pushToast(t('lms.toast.assignmentVersionRestored'), 'success');
      } catch (err) {
        setAssignments(prevSnapshot);
        pushToast(
          formatApiErrorForToast(err, t('lms.toast.assignmentVersionRestoreFailed')),
          'error'
        );
      }
    },
    [assignments, pushToast]
  );

  const applyUpdatedSubmission = useCallback((updated: Submission) => {
    setSubmissions((prev) => {
      const idx = prev.findIndex((s) => s.id === updated.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = updated;
        return copy;
      }
      return [updated, ...prev];
    });
  }, []);

  const saveAssignmentDraft = useCallback(
    async (
      assignmentId: string,
      elementAnswers: Record<string, unknown>,
      requestId?: string
    ): Promise<{ draftSavedAt?: string }> => {
      const res = await api.assignments.saveDraft(
        assignmentId,
        { elementAnswers },
        requestId ?? generateRequestId()
      );
      if (!res.ok) {
        throw res.error;
      }
      if (res.data.submission) {
        applyUpdatedSubmission(res.data.submission);
      }
      return { draftSavedAt: res.data.draftSavedAt ?? res.data.submission?.draftSavedAt };
    },
    [applyUpdatedSubmission]
  );

  const submitAssignment = useCallback(
    async (
      assignmentId: string,
      payload: {
        mode: 'typed' | 'file' | 'audio' | 'paper_scan';
        textResponse?: string;
        elementAnswers?: Record<string, unknown>;
        attachmentName?: string;
        attachmentText?: string;
        attachmentContentBase64?: string;
        attachmentMimeType?: string;
        linkUrl?: string;
        audioDurationSec?: number;
        onBehalfOfStudentId?: string;
      },
      options?: { onError?: (error: ApiError) => void }
    ): Promise<Submission | null> => {
      const asg = assignments.find((a) => a.id === assignmentId);
      try {
        const data = unwrapResult(
          await api.assignments.submit(assignmentId, payload, generateRequestId())
        );
        applyUpdatedSubmission(data.submission);
        pushToast(
          payload.onBehalfOfStudentId
            ? t('lms.toast.paperSubmittedFor', {
                name:
                  students.find((s) => s.id === payload.onBehalfOfStudentId)?.name ??
                  t('lms.fallback.studentLower'),
              })
            : t('lms.toast.assignmentSubmitted', {
                title: asg?.title ?? t('nav.item.tugas'),
              }),
          'success'
        );
        return data.submission;
      } catch (err) {
        const apiErr = toApiError(err);
        options?.onError?.(apiErr);
        pushToast(formatApiErrorForToast(err, t('lms.toast.submitAssignmentFailed')), 'error');
        return null;
      }
    },
    [applyUpdatedSubmission, assignments, pushToast, students]
  );

  const gradeSubmission = useCallback(
    async (
      submissionId: string,
      score: number,
      rubricScores: Record<string, number>,
      feedback: string,
      releaseNow: boolean,
      requestId?: string
    ): Promise<Result<void>> => {
      try {
        const data = unwrapResult(
          await api.grading.gradeSubmission(
            submissionId,
            { score, rubricScores, feedback, releaseNow },
            requestId ?? generateRequestId()
          )
        );
        applyUpdatedSubmission(data.submission);
        if (data.releaseRecord) {
          setReleaseHistory((prev) => [
            data.releaseRecord!,
            ...prev.filter((r) => r.id !== data.releaseRecord!.id),
          ]);
        }
        pushToast(
          releaseNow
            ? t('notifications.lecturerToast.released', { count: 1 })
            : t('lms.toast.gradeDraftSaved'),
          'success'
        );
        return { ok: true, data: undefined };
      } catch (err) {
        const apiErr = reportApiError(err);
        void refreshWorkspace();
        pushToast(formatApiErrorForToast(apiErr, t('lms.toast.gradeSaveFailed')), 'error');
        return { ok: false, error: apiErr };
      }
    },
    [applyUpdatedSubmission, pushToast, refreshWorkspace, reportApiError]
  );

  const requestRevision = useCallback(
    async (
      submissionId: string,
      payload: { note: string; dueAt?: string },
      requestId?: string
    ): Promise<Result<void>> => {
      try {
        const data = unwrapResult(
          await api.grading.requestRevision(submissionId, payload, requestId ?? generateRequestId())
        );
        applyUpdatedSubmission(data.submission);
        pushToast(t('revision.toast.requested'), 'success');
        return { ok: true, data: undefined };
      } catch (err) {
        const apiErr = reportApiError(err);
        void refreshWorkspace();
        pushToast(formatApiErrorForToast(apiErr, t('revision.toast.requestFailed')), 'error');
        return { ok: false, error: apiErr };
      }
    },
    [applyUpdatedSubmission, pushToast, refreshWorkspace, reportApiError, t]
  );

  const cancelRevisionRequest = useCallback(
    async (
      submissionId: string,
      revisionRequestId: string,
      requestId?: string
    ): Promise<Result<void>> => {
      try {
        const data = unwrapResult(
          await api.grading.cancelRevisionRequest(
            submissionId,
            revisionRequestId,
            requestId ?? generateRequestId()
          )
        );
        applyUpdatedSubmission(data.submission);
        pushToast(t('revision.toast.cancelled'), 'success');
        return { ok: true, data: undefined };
      } catch (err) {
        const apiErr = reportApiError(err);
        void refreshWorkspace();
        pushToast(formatApiErrorForToast(apiErr, t('revision.toast.cancelFailed')), 'error');
        return { ok: false, error: apiErr };
      }
    },
    [applyUpdatedSubmission, pushToast, refreshWorkspace, reportApiError, t]
  );

  const releaseSubmission = useCallback(
    async (submissionId: string, requestId?: string): Promise<Result<void>> => {
      try {
        const data = unwrapResult(
          await api.grading.releaseSubmission(submissionId, requestId ?? generateRequestId())
        );
        applyUpdatedSubmission(data.submission);
        if (data.releaseRecord) {
          setReleaseHistory((prev) => [
            data.releaseRecord!,
            ...prev.filter((r) => r.id !== data.releaseRecord!.id),
          ]);
        }
        pushToast(
          data.alreadyReleased
            ? t('notifications.lecturerToast.alreadyReleased', { count: 1 })
            : t('notifications.lecturerToast.released', { count: 1 }),
          'success'
        );
        return { ok: true, data: undefined };
      } catch (err) {
        const apiErr = reportApiError(err);
        void refreshWorkspace();
        pushToast(formatApiErrorForToast(apiErr, t('lms.toast.gradePublishFailed')), 'error');
        return { ok: false, error: apiErr };
      }
    },
    [applyUpdatedSubmission, pushToast, refreshWorkspace, reportApiError]
  );

  const republishSubmission = useCallback(
    async (submissionId: string, requestId?: string): Promise<Result<void>> => {
      try {
        const data = unwrapResult(
          await api.grading.republishSubmission(submissionId, requestId ?? generateRequestId())
        );
        applyUpdatedSubmission(data.submission);
        if (data.releaseRecord) {
          setReleaseHistory((prev) => [
            data.releaseRecord!,
            ...prev.filter((r) => r.id !== data.releaseRecord!.id),
          ]);
        }
        pushToast(t('notifications.lecturerToast.republished', { count: 1 }), 'success');
        return { ok: true, data: undefined };
      } catch (err) {
        const apiErr = reportApiError(err);
        void refreshWorkspace();
        pushToast(formatApiErrorForToast(apiErr, t('lms.toast.gradeRepublishFailed')), 'error');
        return { ok: false, error: apiErr };
      }
    },
    [applyUpdatedSubmission, pushToast, refreshWorkspace, reportApiError]
  );

  const unreleaseSubmission = useCallback(
    async (submissionId: string, reason?: string, requestId?: string): Promise<Result<void>> => {
      try {
        const data = unwrapResult(
          await api.grading.unreleaseSubmission(submissionId, reason, requestId ?? generateRequestId())
        );
        applyUpdatedSubmission(data.submission);
        if (data.releaseRecord) {
          setReleaseHistory((prev) => [
            data.releaseRecord!,
            ...prev.filter((r) => r.id !== data.releaseRecord!.id),
          ]);
        }
        pushToast(
          data.alreadyUnreleased
            ? t('lms.toast.gradeAlreadyUnreleased')
            : t('lms.toast.gradeUnreleased'),
          'info'
        );
        return { ok: true, data: undefined };
      } catch (err) {
        const apiErr = reportApiError(err);
        void refreshWorkspace();
        pushToast(formatApiErrorForToast(apiErr, t('lms.toast.gradeUnreleaseFailed')), 'error');
        return { ok: false, error: apiErr };
      }
    },
    [applyUpdatedSubmission, pushToast, refreshWorkspace, reportApiError]
  );

  const releaseBatchForCourseOrAssignment = useCallback(
    async (
      courseId?: string,
      assignmentId?: string,
      requestId?: string,
      options?: {
        submissionIds?: string[];
        approvePendingFindings?: boolean;
        continueOnError?: boolean;
      }
    ): Promise<
      Result<{
        count: number;
        skippedCount: number;
        failedCount: number;
        capped: boolean;
        results: BatchReleaseItemResult[];
      }>
    > => {
      try {
        const data = unwrapResult(
          await api.grading.releaseBatch(
            {
              courseId,
              assignmentId,
              submissionIds: options?.submissionIds,
              approvePendingFindings: options?.approvePendingFindings,
              continueOnError: options?.continueOnError,
            },
            requestId ?? generateRequestId()
          )
        );
        if (Array.isArray(data.submissions) && data.submissions.length > 0) {
          const updatedMap = new Map(data.submissions.map((s) => [s.id, s]));
          setSubmissions((prev) => prev.map((s) => updatedMap.get(s.id) ?? s));
        } else if (data.releasedIds.length > 0) {
          const ids = new Set(data.releasedIds);
          setSubmissions((prev) =>
            prev.map((s) =>
              ids.has(s.id) ? { ...s, released: true, releasedAt: data.releasedAt ?? new Date().toISOString() } : s
            )
          );
        }
        if (data.releaseRecord) {
          setReleaseHistory((prev) => [
            data.releaseRecord!,
            ...prev.filter((r) => r.id !== data.releaseRecord!.id),
          ]);
        }
        if (data.count > 0) {
          const skipped = data.skippedCount ?? 0;
          pushToast(
            skipped > 0
              ? t('notifications.lecturerToast.releasedWithAlready', {
                  count: data.count,
                  already: skipped,
                })
              : t('notifications.lecturerToast.released', { count: data.count }),
            'success'
          );
        } else {
          pushToast(t('lms.toast.batchNoneReady'), 'info');
        }
        return {
          ok: true,
          data: {
            count: data.count,
            skippedCount: data.skippedCount ?? 0,
            failedCount: data.failedCount ?? 0,
            capped: Boolean(data.capped),
            results: data.results ?? [],
          },
        };
      } catch (err) {
        const apiErr = reportApiError(err);
        void refreshWorkspace();
        pushToast(formatApiErrorForToast(apiErr, t('lms.toast.batchPublishFailed')), 'error');
        return { ok: false, error: apiErr };
      }
    },
    [pushToast, refreshWorkspace, reportApiError]
  );

  const overrideSubmissionGrade = useCallback(
    async (submissionId: string, overrideScore: number, reason: string): Promise<Result<void>> => {
      try {
        const data = unwrapResult(
          await api.grading.overrideGrade(
            submissionId,
            { overrideScore, reason },
            generateRequestId()
          )
        );
        applyUpdatedSubmission(data.submission);
        if (data.releaseRecord) {
          setReleaseHistory((prev) => [
            data.releaseRecord!,
            ...prev.filter((r) => r.id !== data.releaseRecord!.id),
          ]);
        }
        pushToast(t('lms.toast.overrideSaved'), 'success');
        return { ok: true, data: undefined };
      } catch (err) {
        const apiErr = reportApiError(err);
        void refreshWorkspace();
        pushToast(formatApiErrorForToast(apiErr, t('lms.toast.overrideSaveFailed')), 'error');
        return { ok: false, error: apiErr };
      }
    },
    [applyUpdatedSubmission, pushToast, refreshWorkspace, reportApiError]
  );

  const addSubmissionAnnotation = useCallback(
    async (
      submissionId: string,
      quote: string,
      comment: string,
      severity: AnnotationSeverity = 'minor'
    ) => {
      try {
        const data = unwrapResult(
          await api.grading.addAnnotation(
            submissionId,
            { quote, comment, severity },
            generateRequestId()
          )
        );
        applyUpdatedSubmission(data.submission);
        pushToast(t('lms.toast.annotationAdded'), 'info');
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.annotationAddFailed')), 'error');
      }
    },
    [applyUpdatedSubmission, pushToast]
  );

  const updateSubmissionAnnotation = useCallback(
    async (
      submissionId: string,
      annotationId: string,
      patch: { quote?: string; comment?: string; severity?: AnnotationSeverity }
    ) => {
      try {
        const data = unwrapResult(
          await api.grading.updateAnnotation(submissionId, annotationId, patch, generateRequestId())
        );
        applyUpdatedSubmission(data.submission);
        pushToast(t('lms.toast.annotationUpdated'), 'info');
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.annotationUpdateFailed')), 'error');
      }
    },
    [applyUpdatedSubmission, pushToast]
  );

  const deleteSubmissionAnnotation = useCallback(
    async (submissionId: string, annotationId: string) => {
      try {
        const data = unwrapResult(
          await api.grading.deleteAnnotation(submissionId, annotationId, generateRequestId())
        );
        applyUpdatedSubmission(data.submission);
        pushToast(t('lms.toast.annotationDeleted'), 'info');
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.annotationDeleteFailed')), 'error');
      }
    },
    [applyUpdatedSubmission, pushToast]
  );

  const showAiComments = useCallback(
    async (submissionId: string, payload: { show: boolean; noteIds?: string[]; findingIds?: string[]; feedback?: boolean }) => {
      try {
        const data = unwrapResult(await api.grading.showAiComments(submissionId, payload, generateRequestId()));
        applyUpdatedSubmission(data.submission);
        pushToast(t(payload.show ? 'lms.toast.aiCommentsShown' : 'lms.toast.aiCommentsHidden'), 'info');
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.annotationUpdateFailed')), 'error');
      }
    },
    [applyUpdatedSubmission, pushToast]
  );

  const setSubmissionAIDraft = useCallback(
    async (submissionId: string, draft: AIDraftEvaluation) => {
      try {
        const data = unwrapResult(
          await api.grading.setAiDraft(submissionId, draft, generateRequestId())
        );
        applyUpdatedSubmission(data.submission);
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.aiDraftSaveFailed')), 'error');
      }
    },
    [applyUpdatedSubmission, pushToast]
  );

  const reviewSubmissionAiDraft = useCallback(
    async (
      submissionId: string,
      payload: {
        action: 'approve' | 'edit' | 'reject' | 'approve_all';
        findingId?: string;
        editedComment?: string;
      }
    ): Promise<Result<Submission>> => {
      try {
        const data = unwrapResult(
          await api.grading.reviewAiDraft(submissionId, payload, generateRequestId())
        );
        applyUpdatedSubmission(data.submission);
        return { ok: true, data: data.submission };
      } catch (err) {
        const apiErr = reportApiError(err);
        pushToast(formatApiErrorForToast(apiErr, t('lms.toast.aiReviewSaveFailed')), 'error');
        return { ok: false, error: apiErr };
      }
    },
    [applyUpdatedSubmission, pushToast, reportApiError]
  );

  const flagAIMissedError = useCallback(
    async (submissionId: string, errorNote: string) => {
      try {
        const data = unwrapResult(
          await api.grading.flagAiMissedError(submissionId, errorNote, generateRequestId())
        );
        applyUpdatedSubmission(data.submission);
        if (Array.isArray(data.commonErrors)) {
          const asgId = data.submission.assignmentId;
          setAssignments((prev) =>
            prev.map((a) => (a.id === asgId ? { ...a, commonErrors: data.commonErrors! } : a))
          );
        }
        pushToast(t('lms.toast.aiMissedFlagged'), 'info');
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.aiMissedFlagFailed')), 'error');
      }
    },
    [applyUpdatedSubmission, pushToast]
  );

  const markFeedbackRead = useCallback(
    async (submissionId: string, actedOn?: boolean) => {
      try {
        const data = unwrapResult(
          await api.grading.markFeedbackRead(submissionId, actedOn, generateRequestId())
        );
        setSubmissions((prev) =>
          prev.map((s) => (s.id === submissionId ? data.submission : s))
        );
        if (actedOn) pushToast(t('lms.toast.feedbackActedOn'), 'success');
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.feedbackUpdateFailed')), 'error');
      }
    },
    [pushToast]
  );

  // ==========================================
  // GRADEBOOK (BUKU NILAI) MUTATIONS
  // ==========================================
  const createOrUpsertGradebookColumn = useCallback(
    async (
      courseId: string,
      payload: GradebookColumnUpsertInput
    ): Promise<Result<{ column: GradebookColumn }>> => {
      const res = await api.gradebook.createOrUpsertColumn(courseId, payload, generateRequestId());
      if (res.ok) {
        const col = res.data.column;
        setGradebookColumns((prev) => {
          const exists = prev.some((c) => c.id === col.id);
          return exists ? prev.map((c) => (c.id === col.id ? col : c)) : [...prev, col];
        });
        return res;
      }
      reportApiError(res.error);
      pushToast(formatApiErrorForToast(res.error, t('gradebook.toast.saveFailed')), 'error');
      return res;
    },
    [pushToast, reportApiError]
  );

  const ensurePersistedGradebookColumn = useCallback(
    async (
      courseId: string,
      col: ResolvedGradebookColumn
    ): Promise<Result<{ column: GradebookColumn }>> => {
      if (col.persistedId) {
        const existing = gradebookColumns.find((c) => c.id === col.persistedId);
        if (existing) {
          return ok({ column: existing });
        }
      }
      return createOrUpsertGradebookColumn(courseId, {
        sectionId: col.bookSectionId,
        sourceType: col.sourceType,
        sourceId: col.sourceId,
        kind: col.kind,
        title: col.title,
        componentCode: col.componentCode,
        maxPoints: col.maxPoints,
        weight: col.weight,
        bonusMax: col.bonusMax,
        attendanceCredit: col.attendanceCredit,
        sortOrder: col.sortOrder,
        published: col.published,
        locked: col.locked,
        includeInTotal: col.includeInTotal,
        dueDate: col.dueDate,
      });
    },
    [gradebookColumns, createOrUpsertGradebookColumn]
  );

  const updateGradebookColumn = useCallback(
    async (
      courseId: string,
      columnId: string,
      patch: GradebookColumnPatchInput
    ): Promise<Result<{ column: GradebookColumn; releaseCount: number; skipped?: Array<{ submissionId: string; reason: string }> }>> => {
      const prevColumn = gradebookColumns.find((c) => c.id === columnId);
      const patchKeys = Object.keys(patch) as Array<keyof GradebookColumn>;
      setGradebookColumns((prev) =>
        prev.map((c) => (c.id === columnId ? { ...c, ...patch } : c))
      );
      const res = await api.gradebook.updateColumn(courseId, columnId, patch, generateRequestId());
      if (res.ok) {
        const updated = res.data.column;
        setGradebookColumns((prev) =>
          prev.some((c) => c.id === updated.id)
            ? prev.map((c) => (c.id === updated.id ? updated : c))
            : [...prev, updated]
        );
        // Sync assignment submissions released status in client state
        if (typeof patch.published === 'boolean') {
          if (updated.sourceType === 'assignment' && updated.sourceId) {
            const nowIso = new Date().toISOString();
            // Work the server held back stays hidden here too.
            const heldBack = new Set((res.data.skipped ?? []).map((item) => item.submissionId));
            if (patch.published && heldBack.size > 0) {
              pushToast(t('gradebook.toast.publishHeldBack', { count: heldBack.size }), 'info');
            }
            setSubmissions((prev) =>
              prev.map((s) => {
                if (s.assignmentId !== updated.sourceId || s.status !== 'graded') return s;
                // Publishing in one class leaves the other classes' work as it is.
                const studentClass = studentSectionsByCourse[courseId]?.[s.studentId]?.sectionId ?? null;
                const inThisBook = updated.sectionId
                  ? studentClass === updated.sectionId
                  : !classGradebooks.some((b) => b.sectionId === studentClass);
                if (!inThisBook) return s;
                if (patch.published && heldBack.has(s.id)) return s;
                return {
                  ...s,
                  released: patch.published!,
                  releasedAt: patch.published ? s.releasedAt ?? nowIso : undefined,
                };
              })
            );
          }
        }
        return res;
      }
      setGradebookColumns((prev) =>
        rollbackGradebookColumnUpdate(prev, columnId, prevColumn, patchKeys)
      );
      reportApiError(res.error);
      pushToast(formatApiErrorForToast(res.error, t('gradebook.toast.saveFailed')), 'error');
      return res;
    },
    [gradebookColumns, classGradebooks, studentSectionsByCourse, pushToast, reportApiError]
  );

  const deleteGradebookColumn = useCallback(
    async (
      courseId: string,
      columnId: string
    ): Promise<Result<{ deleted: boolean; columnId: string }>> => {
      const removedIndex = gradebookColumns.findIndex((c) => c.id === columnId);
      const removedColumn = removedIndex >= 0 ? gradebookColumns[removedIndex] : undefined;
      const removedEntries = gradebookEntries.filter((e) => e.columnId === columnId);
      setGradebookColumns((prev) => prev.filter((c) => c.id !== columnId));
      setGradebookEntries((prev) => prev.filter((e) => e.columnId !== columnId));
      const res = await api.gradebook.deleteColumn(courseId, columnId, generateRequestId());
      if (res.ok) {
        pushToast(t('gradebook.toast.columnDeleted'), 'success');
        return res;
      }
      setGradebookColumns((prev) =>
        rollbackGradebookColumnDelete(prev, removedColumn, removedIndex)
      );
      setGradebookEntries((prev) => rollbackGradebookEntriesDelete(prev, removedEntries));
      reportApiError(res.error);
      pushToast(formatApiErrorForToast(res.error, t('gradebook.toast.deleteFailed')), 'error');
      return res;
    },
    [gradebookColumns, gradebookEntries, pushToast, reportApiError]
  );

  const upsertGradebookEntry = useCallback(
    async (
      courseId: string,
      columnId: string,
      studentId: string,
      payload: GradebookEntryUpsertInput
    ): Promise<Result<{ entry: GradebookEntry }>> => {
      const prevEntry = gradebookEntries.find(
        (e) => e.columnId === columnId && e.studentId === studentId
      );
      const requestId = generateRequestId();
      const optimisticId = prevEntry ? prevEntry.id : `gb-opt-${columnId}-${studentId}-${requestId}`;
      const optimisticUpdatedAt = new Date().toISOString();
      setGradebookEntries((prev) => {
        const existingIdx = prev.findIndex(
          (e) => e.columnId === columnId && e.studentId === studentId
        );
        const optimistic: GradebookEntry = {
          id: existingIdx >= 0 ? prev[existingIdx].id : optimisticId,
          columnId,
          courseId,
          studentId,
          score: payload.score,
          status: payload.status,
          note: payload.note ?? null,
          updatedById: authUser?.id ?? null,
          updatedByName: authUser?.name ?? null,
          updatedAt: optimisticUpdatedAt,
        };
        if (existingIdx >= 0) {
          const next = [...prev];
          next[existingIdx] = optimistic;
          return next;
        }
        return [...prev, optimistic];
      });

      const res = await api.gradebook.upsertEntry(
        courseId,
        columnId,
        studentId,
        payload,
        requestId
      );
      if (res.ok) {
        const saved = res.data.entry;
        setGradebookEntries((prev) => {
          const idx = prev.findIndex(
            (e) => e.columnId === saved.columnId && e.studentId === saved.studentId
          );
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = saved;
            return next;
          }
          return [...prev, saved];
        });
        return res;
      }
      setGradebookEntries((prev) =>
        rollbackGradebookEntryUpsert(prev, {
          columnId,
          studentId,
          previousEntry: prevEntry,
          optimisticId,
          optimisticUpdatedAt,
        })
      );
      reportApiError(res.error);
      pushToast(formatApiErrorForToast(res.error, t('gradebook.toast.saveFailed')), 'error');
      return res;
    },
    [gradebookEntries, authUser?.id, authUser?.name, pushToast, reportApiError]
  );

  const applyGradebookBulkAction = useCallback(
    async (
      courseId: string,
      columnId: string,
      action: GradebookBulkAction
    ): Promise<Result<{ affectedCount: number; entries: GradebookEntry[] }>> => {
      const res = await api.gradebook.bulkColumnAction(
        courseId,
        columnId,
        action,
        generateRequestId()
      );
      if (res.ok) {
        const returned = res.data.entries;
        setGradebookEntries((prev) => {
          const byKey = new Map(prev.map((e) => [`${e.columnId}:${e.studentId}`, e]));
          for (const entry of returned) {
            byKey.set(`${entry.columnId}:${entry.studentId}`, entry);
          }
          return Array.from(byKey.values());
        });
        pushToast(
          t('gradebook.toast.bulkApplied', { count: res.data.affectedCount }),
          'success'
        );
        return res;
      }
      reportApiError(res.error);
      pushToast(formatApiErrorForToast(res.error, t('gradebook.toast.saveFailed')), 'error');
      return res;
    },
    [pushToast, reportApiError]
  );

  const syncGradebookWithRps = useCallback(
    async (
      courseId: string,
      sectionId?: string | null
    ): Promise<Result<{ columns: GradebookColumn[]; syncedCount: number }>> => {
      const res = await api.gradebook.syncRpsWeights(courseId, sectionId, generateRequestId());
      if (res.ok) {
        if (sectionId) updateClassGradebook(courseId, sectionId, { assessmentComponents: null });
        setGradebookColumns((prev) => [
          ...prev.filter((c) => c.courseId !== courseId),
          ...res.data.columns,
        ]);
        pushToast(
          t('gradebook.toast.rpsSynced', { count: res.data.syncedCount }),
          'success'
        );
        return res;
      }
      reportApiError(res.error);
      pushToast(formatApiErrorForToast(res.error, t('gradebook.toast.saveFailed')), 'error');
      return res;
    },
    [pushToast, reportApiError]
  );

  const syncGradebookComponentsAndRps = useCallback(
    async (
      courseId: string,
      payload: GradebookComponentsSyncInput
    ): Promise<
      Result<{
        columns: GradebookColumn[];
        assessmentComponents: AssessmentComponent[];
      }>
    > => {
      const res = await api.gradebook.syncComponentsAndRps(
        courseId,
        payload,
        generateRequestId()
      );
      if (res.ok) {
        setGradebookColumns((prev) => [
          ...prev.filter((c) => c.courseId !== courseId),
          ...res.data.columns,
        ]);
        if (payload.sectionId) {
          updateClassGradebook(courseId, payload.sectionId, {
            assessmentComponents: res.data.assessmentComponents,
          });
          return res;
        }
        setCourses((prev) =>
          prev.map((course) =>
            course.id === courseId
              ? { ...course, assessmentComponents: res.data.assessmentComponents }
              : course
          )
        );
        return res;
      }
      reportApiError(res.error);
      pushToast(formatApiErrorForToast(res.error, t('gradebook.toast.saveFailed')), 'error');
      return res;
    },
    [pushToast, reportApiError]
  );

  const exportGradebookCsv = useCallback(
    async (
      courseId: string,
      options: { scope: GradebookCsvScope; delimiter?: ',' | ';'; sectionId?: string }
    ): Promise<Result<{ csv: string; filename: string }>> => {
      const res = await api.gradebook.exportCsv(courseId, options);
      if (!res.ok) {
        reportApiError(res.error);
        pushToast(formatApiErrorForToast(res.error, t('gradebook.toast.exportFailed')), 'error');
      }
      return res;
    },
    [pushToast, reportApiError]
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
      fileOptions?: {
        mimeType?: string;
        contentBase64?: string;
        visibility?: CourseFileVisibility;
        visibleSectionIds?: string[];
        autoFolder?: boolean;
      }
    ): Promise<CourseFile | null> => {
      const prevSnapshot = files;
      try {
        const data = unwrapResult(
          await api.files.upload(
            courseId,
            {
              name,
              kind,
              size,
              extractedText,
              folderId,
              mimeType: fileOptions?.mimeType,
              contentBase64: fileOptions?.contentBase64,
              visibility: fileOptions?.visibility,
              visibleSectionIds: fileOptions?.visibleSectionIds,
              autoFolder: fileOptions?.autoFolder,
            },
            generateRequestId()
          )
        );
        setFiles((prev) => [data.file, ...prev.filter((f) => f.id !== data.file.id)]);
        if (data.folders) {
          const updated = data.folders;
          setFolders((prev) => [...prev.filter((f) => f.courseId !== courseId), ...updated]);
        }
        pushToast(
          data.folderPath
            ? t('files.tidy.uploadedTo', { name: data.file.name, folder: data.folderPath.join(' / ') })
            : t('lms.toast.fileUploaded', { name: data.file.name }),
          'success'
        );
        return data.file;
      } catch (err) {
        setFiles(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.fileUploadFailed')), 'error');
        return null;
      }
    },
    [files, pushToast]
  );

  const downloadCourseFile = useCallback(
    async (fileId: string) => {
      try {
        const data = unwrapResult(await api.files.getDownloadUrl(fileId));
        const a = document.createElement('a');
        a.href = data.signedUrl;
        a.download = data.fileName;
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch (err) {
        pushToast(formatApiErrorForToast(err, t('lms.toast.fileDownloadFailed')), 'error');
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
        const data = unwrapResult(
          await api.files.createFolder(courseId, { parentId, name }, generateRequestId())
        );
        setFolders((prev) => [...prev.filter((f) => f.id !== data.folder.id), data.folder]);
        pushToast(t('lms.toast.folderCreated', { name: data.folder.name }), 'success');
        return data.folder;
      } catch (err) {
        setFolders(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.folderCreateFailed')), 'error');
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
        const data = unwrapResult(
          await api.files.renameFolder(folderId, clean, generateRequestId())
        );
        setFolders((prev) => prev.map((f) => (f.id === folderId ? data.folder : f)));
        pushToast(t('lms.toast.folderRenamed', { name: data.folder.name }), 'info');
      } catch (err) {
        setFolders(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.folderRenameFailed')), 'error');
      }
    },
    [folders, pushToast]
  );

  const deleteFolder = useCallback(
    async (folderId: string) => {
      const prevFolders = folders;
      const prevFiles = files;
      try {
        unwrapResult(await api.files.deleteFolder(folderId, generateRequestId()));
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
        pushToast(t('lms.toast.folderDeleted'), 'info');
      } catch (err) {
        setFolders(prevFolders);
        setFiles(prevFiles);
        pushToast(formatApiErrorForToast(err, t('lms.toast.folderDeleteFailed')), 'error');
      }
    },
    [files, folders, pushToast]
  );

  const patchFile = useCallback(
    async (fileId: string, body: Record<string, unknown>, successToast?: { msg: string; tone?: 'success' | 'info' }) => {
      const prevSnapshot = files;
      try {
        const data = unwrapResult(
          await api.files.patchFile(fileId, body, generateRequestId())
        );
        setFiles((prev) => prev.map((f) => (f.id === fileId ? data.file : f)));
        if (successToast) pushToast(successToast.msg, successToast.tone ?? 'info');
      } catch (err) {
        setFiles(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.fileUpdateFailed')), 'error');
      }
    },
    [files, pushToast]
  );

  const renameFile = useCallback(
    async (fileId: string, newName: string) => {
      const clean = newName.trim();
      if (!clean) return;
      await patchFile(
        fileId,
        { action: 'rename', name: clean },
        { msg: t('lms.toast.fileRenamed', { name: clean }), tone: 'info' }
      );
    },
    [patchFile]
  );

  const moveFileToFolder = useCallback(
    async (fileId: string, targetFolderId: string | null, targetCourseId?: string) => {
      await patchFile(
        fileId,
        { action: 'move', folderId: targetFolderId, courseId: targetCourseId },
        { msg: t('lms.toast.fileMoved'), tone: 'success' }
      );
    },
    [patchFile]
  );

  const setFileVisibility = useCallback(
    async (
      fileId: string,
      visibility: CourseFileVisibility,
      sectionIds: string[] = []
    ): Promise<boolean> => {
      const prevSnapshot = files;
      try {
        const data = unwrapResult(
          await api.files.patchFile(
            fileId,
            { action: 'set_visibility', visibility, sectionIds },
            generateRequestId()
          )
        );
        setFiles((prev) => prev.map((f) => (f.id === fileId ? data.file : f)));
        pushToast(t('files.visibility.updatedSingle'), 'success');
        return true;
      } catch (err) {
        setFiles(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.fileUpdateFailed')), 'error');
        return false;
      }
    },
    [files, pushToast]
  );

  const setBulkFilesVisibility = useCallback(
    async (
      courseId: string,
      payload: {
        fileIds?: string[];
        folderId?: string | null;
        includeSubfolders?: boolean;
        visibility: CourseFileVisibility;
        sectionIds?: string[];
      }
    ): Promise<number> => {
      const prevSnapshot = files;
      try {
        const data = unwrapResult(
          await api.files.setBulkVisibility(courseId, payload, generateRequestId())
        );
        const byId = new Map(data.files.map((f) => [f.id, f]));
        setFiles((prev) => prev.map((f) => byId.get(f.id) ?? f));
        pushToast(
          t('files.visibility.updatedBulk', { count: data.updatedCount }),
          'success'
        );
        return data.updatedCount;
      } catch (err) {
        setFiles(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.fileUpdateFailed')), 'error');
        return 0;
      }
    },
    [files, pushToast]
  );

  const checkFilesUsage = useCallback(
    async (
      courseId: string,
      payload: {
        fileIds?: string[];
        folderId?: string | null;
        includeSubfolders?: boolean;
      }
    ): Promise<FileUsageReference[]> => {
      try {
        const data = unwrapResult(await api.files.checkUsage(courseId, payload));
        return data.references ?? [];
      } catch {
        return [];
      }
    },
    []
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
      await patchFile(fileId, { action: 'trash' }, { msg: t('lms.toast.fileTrashed'), tone: 'info' });
    },
    [patchFile]
  );

  const restoreTrashedFile = useCallback(
    async (fileId: string) => {
      const prevSnapshot = files;
      try {
        const data = unwrapResult(await api.files.restoreFile(fileId, generateRequestId()));
        if (data.file) {
          setFiles((prev) => prev.map((f) => (f.id === fileId ? data.file : f)));
        }
        pushToast(t('lms.toast.fileRestored'), 'success');
      } catch (err) {
        setFiles(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.fileRestoreFailed')), 'error');
      }
    },
    [files, pushToast]
  );

  const permanentlyDeleteFile = useCallback(
    async (fileId: string) => {
      const prevSnapshot = files;
      try {
        unwrapResult(await api.files.deleteFilePermanently(fileId, generateRequestId()));
        setFiles((prev) => prev.filter((f) => f.id !== fileId));
        pushToast(t('lms.toast.fileDeletedPermanently'), 'info');
      } catch (err) {
        setFiles(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.fileDeleteFailed')), 'error');
      }
    },
    [files, pushToast]
  );

  const emptyTrash = useCallback(
    async (courseId?: string) => {
      const prevSnapshot = files;
      try {
        const data = unwrapResult(await api.files.emptyTrash(courseId, generateRequestId()));
        const removed = new Set(data.deletedIds);
        setFiles((prev) => prev.filter((f) => !removed.has(f.id)));
        pushToast(t('lms.toast.trashEmptied'), 'info');
      } catch (err) {
        setFiles(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.trashEmptyFailed')), 'error');
      }
    },
    [files, pushToast]
  );

  const snapshotFileVersion = useCallback(
    async (fileId: string, label: string, newText?: string) => {
      await patchFile(
        fileId,
        { action: 'snapshot_version', label, newText },
        { msg: t('lms.toast.fileVersionSaved'), tone: 'success' }
      );
    },
    [patchFile]
  );

  const restoreFileVersion = useCallback(
    async (fileId: string, versionId: string) => {
      await patchFile(
        fileId,
        { action: 'restore_version', versionId },
        { msg: t('lms.toast.fileVersionRestored'), tone: 'success' }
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
        const data = unwrapResult(
          await api.ai.updateRecommendationStatus(recId, status, generateRequestId())
        );
        setRecommendations((prev) =>
          prev.map((r) => (r.id === recId ? { ...r, status: data.status } : r))
        );
        pushToast(
          status === 'approved'
            ? t('lms.toast.recommendationApproved')
            : t('lms.toast.recommendationDismissed'),
          'info'
        );
      } catch (err) {
        setRecommendations(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.recommendationUpdateFailed')), 'error');
      }
    },
    [pushToast, recommendations]
  );

  const launchAgentTask = useCallback(
    async (courseId: string, title: string, summary: string) => {
      const prevSnapshot = agentTasks;
      try {
        const data = unwrapResult(
          await api.ai.launchAgentTask(courseId, { title, summary }, generateRequestId())
        );
        setAgentTasks((prev) => [data.task, ...prev.filter((task) => task.id !== data.task.id)]);
        pushToast(t('lms.toast.agentDraftReady', { title: data.task.title }), 'info');
      } catch (err) {
        setAgentTasks(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.agentLaunchFailed')), 'error');
      }
    },
    [agentTasks, pushToast]
  );

  const updateAgentTaskStatus = useCallback(
    async (taskId: string, status: AgentTask['status']) => {
      const prevSnapshot = agentTasks;
      try {
        const data = unwrapResult(
          await api.ai.updateAgentTaskStatus(taskId, status, generateRequestId())
        );
        setAgentTasks((prev) =>
          prev.map((task) => (task.id === taskId ? { ...task, status: data.status } : task))
        );
        pushToast(
          status === 'approved'
            ? t('lms.toast.agentDraftApproved')
            : t('lms.toast.agentDraftDiscarded'),
          'info'
        );
      } catch (err) {
        setAgentTasks(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.agentUpdateFailed')), 'error');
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
        const data = unwrapResult(
          await api.courses.postAnnouncement(courseId, { title, body }, generateRequestId())
        );
        setAnnouncements((prev) => [
          data.announcement,
          ...prev.filter((a) => a.id !== data.announcement.id),
        ]);
        pushToast(t('lms.toast.announcementPosted'), 'success');
      } catch (err) {
        setAnnouncements(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.announcementPostFailed')), 'error');
      }
    },
    [announcements, pushToast]
  );

  const addQuestion = useCallback(
    async (courseId: string, title: string, body: string, lessonId?: string) => {
      const prevSnapshot = qaPosts;
      try {
        const data = unwrapResult(
          await api.courses.addQuestion(courseId, { title, body, lessonId }, generateRequestId())
        );
        setQaPosts((prev) => [data.post, ...prev.filter((q) => q.id !== data.post.id)]);
        pushToast(t('lms.toast.questionPosted'), 'success');
      } catch (err) {
        setQaPosts(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.questionPostFailed')), 'error');
      }
    },
    [pushToast, qaPosts]
  );

  const addReply = useCallback(
    async (questionId: string, body: string) => {
      const prevSnapshot = qaPosts;
      try {
        const data = unwrapResult(
          await api.courses.addReply(questionId, body, generateRequestId())
        );
        setQaPosts((prev) =>
          prev.map((q) =>
            q.id === questionId ? { ...q, replies: [...q.replies, data.reply] } : q
          )
        );
        pushToast(t('lms.toast.replyPosted'), 'success');
      } catch (err) {
        setQaPosts(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.replyPostFailed')), 'error');
      }
    },
    [pushToast, qaPosts]
  );

  const toggleVerifyReply = useCallback(
    async (questionId: string, replyId: string) => {
      const prevSnapshot = qaPosts;
      try {
        const data = unwrapResult(
          await api.courses.toggleVerifyReply(questionId, replyId, generateRequestId())
        );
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
        pushToast(formatApiErrorForToast(err, t('lms.toast.replyVerifyFailed')), 'error');
      }
    },
    [pushToast, qaPosts]
  );

  const sendReminder = useCallback(
    async (assignmentId: string, studentId: string) => {
      const prevSnapshot = remindedKeys;
      const stu = students.find((s) => s.id === studentId);
      try {
        const data = unwrapResult(
          await api.assignments.sendReminder(assignmentId, studentId, generateRequestId())
        );
        setRemindedKeys((prev) => ({ ...prev, [data.key]: true }));
        pushToast(
          t('lms.toast.reminderSent', { name: stu?.name ?? t('lms.fallback.studentLower') }),
          'success'
        );
      } catch (err) {
        setRemindedKeys(prevSnapshot);
        pushToast(formatApiErrorForToast(err, t('lms.toast.reminderSendFailed')), 'error');
      }
    },
    [pushToast, remindedKeys, students]
  );

  const value: LMSContextValue = {
    authUser,
    actor,
    impersonation,
    stepUpActiveUntil,
    serverTimeOffsetMs,
    authLoading,
    workspaceLoading,
    workspaceError,
    workspaceOfflineCachedAt,
    isOffline,
    sessionExpired,
    setSessionExpired,
    setIsOffline,
    reportApiError,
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
    uploadProfileAvatar,
    removeProfileAvatar,
    avatarEditorOpen,
    avatarEditorInitialFile,
    openAvatarEditor,
    closeAvatarEditor,
    refreshSession,
    refreshWorkspace,
    verifyStepUp,
    ensureStepUp,
    stepUpDialogOpen,
    stepUpDialogSubtitle,
    closeStepUpDialog,
    upgradeImpersonationDialogOpen,
    setUpgradeImpersonationDialogOpen,
    startImpersonation,
    upgradeImpersonation,
    stopImpersonation,
    route,
    navigate,
    goBack,
    canGoBack: historyMeta.canGoBack,
    previousRoute: historyMeta.previousRoute,
    registerNavigationGuard,
    searchOpen,
    setSearchOpen,
    assistantOpen,
    setAssistantOpen,
    assistantContextSeed,
    openAssistantWithContext,
    clearAssistantContextSeed,
    chatOpen,
    setChatOpen,
    chatUnreadCount,
    setChatUnreadCount,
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
    personalEvents,
    academicTerms,
    academicCalendarEvents,
    gradebookColumns,
    gradebookEntries,
    classGradebooks,
    students,
    currentStudent,
    remindedKeys,
    courseSectionsByCourse,
    studentSectionsByCourse,
    supportUnreadCount,
    errors24hCount,
    setErrors24hCount,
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
    saveCourseRpsPlan,
    setCourseTerm,
    setCourseCurriculumSemester,
    setCourseArchived,
    setCourseMeeting,
    setSectionMeeting,
    resolveCourseRpsDiff,
    updateCourseAILimits,
    incrementStudentAIUsage,
    syncStudentsFromRoster,
    updateStudentLanguageLocal,
    updateAttendanceStatus,
    createAttendanceSession,
    setAttendanceCells,
    createAttendanceBatch,
    createLiveSession,
    updateLiveSessionMeta,
    deleteLiveSession,
    createPersonalEvent,
    updatePersonalEvent,
    deletePersonalEvent,
    createCourseExam,
    updateCourseExam,
    deleteCourseExam,
    refreshAcademicCalendar,
    createAcademicTerm,
    updateAcademicTerm,
    setCurrentAcademicTerm,
    closeAcademicTerm,
    deleteAcademicTerm,
    createAcademicCalendarEvent,
    updateAcademicCalendarEvent,
    deleteAcademicCalendarEvent,
    importAcademicCalendarEvents,
    exportAcademicCalendarEvents,
    updateLiveSessionElements,
    acceptLiveSessionServerVersion,
    restoreLiveSessionVersion,
    publishLiveSession,
    refreshLiveSession,
    releaseLiveSessionResults,
    updateLiveSessionAttendance,
    checkInLiveSession,
    saveLiveAnswer,
    submitLiveSession,
    gradeLiveAttempt,
    addLiveAttemptAnnotation,
    updateLiveAttemptAnnotation,
    deleteLiveAttemptAnnotation,
    generateLiveAttemptAiDraft,
    reviewLiveAttemptAiFinding,
    acceptHighConfidenceLiveAttempts,
    toggleLessonComplete,
    addLesson,
    updateLessonElements,
    restoreLessonVersion,
    addAssignment,
    deleteAssignment,
    updateAssignmentElements,
    restoreAssignmentVersion,
    saveAssignmentDraft,
    submitAssignment,
    applyUpdatedSubmission,
    gradeSubmission,
    requestRevision,
    cancelRevisionRequest,
    releaseSubmission,
    republishSubmission,
    unreleaseSubmission,
    releaseBatchForCourseOrAssignment,
    overrideSubmissionGrade,
    addSubmissionAnnotation,
    updateSubmissionAnnotation,
    deleteSubmissionAnnotation,
    showAiComments,
    setSubmissionAIDraft,
    reviewSubmissionAiDraft,
    flagAIMissedError,
    markFeedbackRead,
    createOrUpsertGradebookColumn,
    ensurePersistedGradebookColumn,
    updateGradebookColumn,
    deleteGradebookColumn,
    upsertGradebookEntry,
    applyGradebookBulkAction,
    syncGradebookWithRps,
    syncGradebookComponentsAndRps,
    exportGradebookCsv,
    uploadCourseFile,
    downloadCourseFile,
    createFolder,
    renameFolder,
    deleteFolder,
    renameFile,
    moveFileToFolder,
    setFileVisibility,
    setBulkFilesVisibility,
    checkFilesUsage,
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
    notifications,
    notificationsLoading,
    notificationsError,
    notificationsOfflineCached,
    unreadNotificationCount,
    unseenAssignmentNotificationIds,
    notificationPrefs,
    refreshNotifications,
    markNotificationsSeen,
    markAllNotificationsSeen,
    markNotificationTargetSeen,
    updateNotificationPrefs,
  };

  return <LMSContext.Provider value={value}>{children}</LMSContext.Provider>;
};

export function useLMS(): LMSContextValue {
  const ctx = useContext(LMSContext);
  if (!ctx) throw new Error('useLMS must be used inside LMSProvider');
  return ctx;
}
