import type { TidyPlan } from '../../shared/fileTidy';
import type {
  AdminCourseProposalsResponseDTO,
  AdminOpsDigestDTO,
} from '../../shared/adminAi';
import type { TicketCopilotProposalDTO } from '../../shared/adminTicketCopilot';
import type { AdminCommandResultDTO } from '../../shared/adminCommand';
import {
  AcademicCalendarEvent,
  AcademicCalendarEventCategory,
  AcademicExamKind,
  AcademicSemester,
  AcademicTerm,
  ActivityElement,
  ActivityMeta,
  ActivityVersion,
  ElementMediaKind,
  StudentElementMediaRef,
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
  BatchAiAdminOverview,
  BatchAiJob,
  BatchAiLimitsConfig,
  BatchAiPreview,
  ClassMeeting,
  Course,
  StudentSectionAssignment,
  WorkspaceCourseSection,
  CourseCatalogItem,
  CourseEnrollmentSettings,
  EntryCefrLevel,
  SelfEnrollMode,
  CourseExam,
  CourseFile,
  CourseFileKind,
  CourseFileVisibility,
  CourseFolder,
  CourseFolderSnapshot,
  CourseSection,
  RpsPlan,
  FileTagColor,
  ClassGradebook,
  GradebookBulkAction,
  GradebookChangeSet,
  GradebookColumn,
  GradebookColumnKind,
  GradebookColumnSourceType,
  GradebookCsvScope,
  GradebookEntry,
  GradebookEntryStatus,
  GradebookEvent,
  HeldClassScore,
  GradeReleaseRecord,
  AdminAgreementReport,
  AssignmentGradingRule,
  ContextLinkRole,
  ContextMaterialScope,
  ContextMatrixPayload,
  ContextSourceType,
  CriterionAiTrace,
  GradingLecturerNotes,
  GradingStandard,
  LanguageCode,
  LearningExplanationLanguage,
  LearningSupportStyle,
  Lesson,
  LessonPlan,
  LessonPlanRevision,
  LessonPlanSnapshot,
  LessonType,
  LiveAnswerOverrides,
  LiveClassSession,
  LiveStudentAttempt,
  PersonalCalendarEvent,
  PersonalEventCategory,
  QAPost,
  QAReply,
  RubricCriterion,
  StudentAILimits,
  StudentLearningProfile,
  StudentProfile,
  Submission,
  UserRole,
} from '../../types/lms';
import { IssuedOtpEntry, ParsedRosterRow } from '../../utils/rosterClient';
import type {
  DirectoryRoleFilter,
  DirectoryStatusFilter,
  InAppReportCategory,
  LastLoginFilter,
  PipelineStatus,
  SlaState,
  TicketPriority,
  TicketSource,
} from '../../shared/adminCrm';
import type { TaskReminder } from '../../shared/notifications';
import type { V1CalendarJsonPayload } from '../../shared/academicSchedule';
import type {
  ExecutedLecturerActionResult,
  LecturerActionPayload,
  LecturerActionProposal,
  LecturerActionType,
  AttachedScoreTable,
  LecturerActivePageContext,
  LecturerAssistantAttachmentInput,
  LecturerChatHistoryItem,
} from '../../shared/lecturerAssistant';
import type {
  QuickPracticeRequest,
  QuickPracticeResponse,
  StudentStudioMode,
  StudentStudioThreadDetail,
  StudentStudioThreadSummary,
  StudentStudioTurn,
} from '../../shared/studentStudio';
import type {
  AdminAiDailyPoint,
  AdminAiLecturerRow,
  AdminAiUsageAnalytics,
  AiFeatureUsageItem,
  AiLecturerQuotaOverride,
  AiQuotaDefaults,
  AiQuotaWarningStatus,
  AiUsageRange,
  LecturerMonthlyUsageSummary,
} from '../../shared/aiUsageQuotas';

export type {
  AdminAiDailyPoint,
  AdminAiLecturerRow,
  AdminAiUsageAnalytics,
  AiFeatureUsageItem,
  AiLecturerQuotaOverride,
  AiQuotaDefaults,
  AiQuotaWarningStatus,
  AiUsageRange,
  DirectoryRoleFilter,
  DirectoryStatusFilter,
  InAppReportCategory,
  LastLoginFilter,
  LecturerMonthlyUsageSummary,
  PipelineStatus,
  SlaState,
  TicketPriority,
  TicketSource,
};

export type ApiErrorCode =
  | 'OFFLINE'
  | 'NETWORK_ERROR'
  | 'ABORTED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'VALIDATION_ERROR'
  | 'SERVER_ERROR'
  | 'UNKNOWN'
  | (string & {});

export interface ApiErrorOptions {
  code: ApiErrorCode;
  message: string;
  status: number;
  retryAfterMs?: number;
  requestId?: string;
  fieldErrors?: Record<string, string>;
  payload?: unknown;
}

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly retryAfterMs?: number;
  readonly requestId?: string;
  readonly fieldErrors?: Record<string, string>;
  readonly payload?: unknown;

  constructor(options: ApiErrorOptions) {
    super(options.message);
    this.name = 'ApiError';
    this.code = options.code;
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
    this.requestId = options.requestId;
    this.fieldErrors = options.fieldErrors;
    this.payload = options.payload;
  }
}

export type Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError };

export type AsyncState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'empty' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: ApiError };

export function ok<T>(data: T): Result<T> {
  return { ok: true, data };
}

export function err<T = never>(error: ApiError): Result<T> {
  return { ok: false, error };
}

export function statusToErrorCode(status: number): ApiErrorCode {
  if (status === 0) return 'OFFLINE';
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'CONFLICT';
  if (status === 429) return 'RATE_LIMITED';
  if (status === 400 || status === 422) return 'VALIDATION_ERROR';
  if (status >= 500) return 'SERVER_ERROR';
  return 'UNKNOWN';
}

export function toApiError(input: unknown, fallbackMessage = 'Request failed.'): ApiError {
  if (input instanceof ApiError) return input;
  if (input instanceof Error) {
    const raw = input as Error & {
      status?: number;
      code?: string;
      retryAfterMs?: number;
      requestId?: string;
      fieldErrors?: Record<string, string>;
      payload?: unknown;
    };
    const isAborted = input.name === 'AbortError' || raw.code === 'ABORTED';
    const isNetwork =
      !isAborted &&
      (input.name === 'TypeError' ||
        /network|failed to fetch|offline/i.test(input.message));
    const status = typeof raw.status === 'number' ? raw.status : isAborted || isNetwork ? 0 : 500;
    const code = isAborted
      ? 'ABORTED'
      : (raw.code as ApiErrorCode | undefined) ?? statusToErrorCode(status);
    const payloadReqId =
      raw.payload && typeof raw.payload === 'object' && typeof (raw.payload as { requestId?: unknown }).requestId === 'string'
        ? (raw.payload as { requestId: string }).requestId
        : undefined;
    return new ApiError({
      code,
      message: input.message || fallbackMessage,
      status,
      retryAfterMs: raw.retryAfterMs,
      requestId: raw.requestId ?? payloadReqId,
      fieldErrors: raw.fieldErrors,
      payload: raw.payload,
    });
  }
  return new ApiError({
    code: 'UNKNOWN',
    message: typeof input === 'string' && input ? input : fallbackMessage,
    status: 500,
  });
}

export function unwrapResult<T>(result: Result<T>): T {
  if (result.ok) return result.data;
  throw result.error;
}

export function asyncIdle<T>(): AsyncState<T> {
  return { status: 'idle' };
}

export function asyncLoading<T>(): AsyncState<T> {
  return { status: 'loading' };
}

export function asyncEmpty<T>(): AsyncState<T> {
  return { status: 'empty' };
}

export function asyncSuccess<T>(data: T): AsyncState<T> {
  return { status: 'success', data };
}

export function asyncError<T>(error: ApiError): AsyncState<T> {
  return { status: 'error', error };
}

export function resultToAsyncState<T>(
  result: Result<T>,
  isEmpty?: (data: T) => boolean
): AsyncState<T> {
  if (!result.ok) return asyncError(result.error);
  if (isEmpty && isEmpty(result.data)) return asyncEmpty();
  if (Array.isArray(result.data) && result.data.length === 0) return asyncEmpty();
  return asyncSuccess(result.data);
}

export interface PageParams {
  cursor?: string | null;
  limit?: number;
}

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
}

export function paginateArray<T>(items: T[], params?: PageParams): PageResult<T> {
  const limit = Math.max(1, params?.limit ?? 50);
  const start = params?.cursor ? Math.max(0, Number.parseInt(params.cursor, 10) || 0) : 0;
  const slice = items.slice(start, start + limit);
  const nextOffset = start + slice.length;
  return {
    items: slice,
    nextCursor: nextOffset < items.length ? String(nextOffset) : null,
  };
}

// ==========================================
// DOMAIN DTOs
// ==========================================
export interface WorkspacePayload {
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
  /** Students only: tasks their lecturer reminded them about. */
  taskReminders?: TaskReminder[];
  courseSections?: Record<string, WorkspaceCourseSection[]>;
  studentSections?: Record<string, Record<string, StudentSectionAssignment>>;
}

export interface NewCourseInput {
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

export interface NewLessonInput {
  title: string;
  topic: string;
  week: number;
  type: LessonType;
  duration: string;
  summary: string;
  content: string;
  attachmentName?: string;
}

export interface NewAssignmentInput {
  /** The one class this task is for; null or absent = every class. */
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

export interface AssignmentBuilderMetaUpdate {
  /** The one class this task is for; null = every class. */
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
}

export type RosterRowStatus = 'created' | 'already_active' | 'invalid' | 'failed';
export type ActivationState = 'pending_first_login' | 'active';

export interface RosterRowResult {
  rowIndex: number;
  nim: string;
  name: string;
  email?: string;
  language: LanguageCode;
  status: RosterRowStatus;
  studentId?: string;
  activationState?: ActivationState;
  oneTimePassword?: string;
  reason?: string;
}

export interface RosterBatchResponse {
  results: RosterRowResult[];
  summary: {
    total: number;
    created: number;
    alreadyActive: number;
    invalid: number;
    failed: number;
  };
  cursor: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  activated: Partial<StudentProfile>[];
}

export interface VerifiedNimStatus {
  nim: string;
  state: 'not_created' | ActivationState;
  studentId?: string;
  name?: string;
  email?: string;
  enrolledInScope: boolean;
  canRetryCreate: boolean;
  canReissuePassword: boolean;
}

export interface RosterStatusItem {
  id: string;
  nim: string;
  name: string;
  email: string;
  major: string;
  year: string;
  initials: string;
  avatarUrl?: string | null;
  language: LanguageCode;
  mustChangePassword: boolean;
  activationState: ActivationState;
  activatedBy: string | null;
  activatedAt: string | null;
  practiceSessionsCount: number;
  feedbackUptakeRate: number;
}

export interface PaginatedRosterResponse {
  items: RosterStatusItem[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
    hasPrev: boolean;
    hasNext: boolean;
  };
  nextCursor?: string | null;
}

export interface ScheduleItem {
  id: string;
  courseId: string;
  kind: 'live_session' | 'exam' | 'meeting';
  title: string;
  date: string;
  time: string;
  room?: string;
}

export interface RpsCoverageRow {
  code: string;
  cplCode: string;
  description: string;
  assessed: boolean;
  sections: { id: string; week: number; assessmentNote: string }[];
}

export interface SupportMessage {
  id: string;
  sender: 'guest' | 'lecturer';
  senderName: string;
  body: string;
  createdAt: string;
}

export interface SupportConversation {
  id: string;
  nim: string;
  studentId: string;
  studentName: string;
  status: 'active' | 'held' | 'resolved';
  assignedLecturerId: string | null;
  assignedLecturerName: string | null;
  unreadByLecturer: number;
  unreadByGuest: number;
  verifiedBy?: string | null;
  updatedAt: string;
  messages: SupportMessage[];
}

export interface GuestAttachment {
  name: string;
  mimeType: string;
  sizeLabel: string;
  dataUrl: string;
}

export interface GuestMessage {
  id: string;
  sender: 'guest' | 'lecturer';
  senderName: string;
  body: string;
  attachment?: GuestAttachment;
  createdAt: string;
}

export interface GuestSession {
  ref: string;
  token: string;
  nim?: string;
  displayName?: string;
  topicLabel?: string;
}

export type GuestNimCheckResult =
  | { found: false }
  | {
      found: true;
      maskedName: string;
      challengeToken: string;
      maxAttempts: number;
    };

export type GuestNameVerifyResult =
  | { verified: false; remainingAttempts: number }
  | {
      verified: true;
      verificationToken: string;
      displayName: string;
      nim: string;
    };

export interface GuestStartOptions {
  verificationToken?: string;
  category?: InAppReportCategory;
  subject?: string;
}

export type ChatThreadKind = 'course' | 'dm' | 'guest';

export interface ChatAttachment {
  name: string;
  mimeType: string;
  sizeLabel: string;
  dataUrl: string;
}

export interface ChatMessage {
  id: string;
  threadId: string;
  senderId: string;
  senderName: string;
  senderRole: 'admin' | 'dosen' | 'mahasiswa' | 'guest';
  body: string;
  attachment?: ChatAttachment;
  reactions?: Record<string, string[]>;
  actedByAdminId?: string | null;
  actedByAdminName?: string | null;
  createdAt: string;
  createdAtMs?: number;
}

export interface ChatThreadView {
  id: string;
  kind: ChatThreadKind;
  title: string;
  subtitle: string;
  courseId?: string;
  courseCode?: string;
  studentId?: string;
  studentNim?: string;
  participantIds: string[];
  updatedAt: string;
  updatedAtMs: number;
  messages: ChatMessage[];
  unreadCount: number;
  readReceipts?: Record<string, number>;
}

export interface ChatContact {
  id: string;
  name: string;
  role: 'admin' | 'dosen' | 'mahasiswa';
  nim?: string;
  initials: string;
  avatarUrl?: string | null;
  major?: string;
  year?: string;
}

export interface AIProviderConfig {
  id: string;
  name: string;
  kind: 'gemini' | 'gemini-builtin' | 'openai-compatible' | 'codex';
  baseUrl?: string;
  model: string;
  apiKeyMasked?: string | null;
  isDefault?: boolean;
  active?: boolean;
}

export interface AIFeatureRouting {
  lecturerAssistant: { providerId: string; model: string };
  gradingDraft: { providerId: string; model: string };
  rpsAndActivity: { providerId: string; model: string };
  studentAssistant: { providerId: string; model: string };
  practiceAndQuiz: { providerId: string; model: string };
}

export interface RedactedAiStatus {
  configured: boolean;
  geminiConfigured: boolean;
  defaultProviderName: string;
  defaultModel: string;
  features: Record<
    keyof AIFeatureRouting,
    { providerName: string; model: string; configured: boolean }
  >;
}

export interface RosterUsersResponse {
  students: AuthUser[];
  lecturers: AuthUser[];
}

export interface AISourceRef {
  fileId: string;
  fileName: string;
  section?: string;
}

export interface AISettingsPayload {
  providers: AIProviderConfig[];
  routing: Partial<AIFeatureRouting> | null;
  usage: { totalRequests: number; estimatedTokens: number; byFeature: Record<string, number> };
  geminiConfigured: boolean;
  defaultProviderId?: string | null;
}

export type AuditCategory =
  | 'auth'
  | 'roster'
  | 'grades'
  | 'ai'
  | 'support'
  | 'live_class'
  | 'admin'
  | 'impersonation';

export interface AuditEntry {
  id: string;
  timestamp: string;
  category: AuditCategory;
  actorId?: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  target: string;
  targetId?: string;
  courseId?: string | null;
  details: string;
  actedByAdminId?: string | null;
  actedByAdminName?: string | null;
}

export interface ImpersonationSessionInfo {
  active: true;
  mode: 'view' | 'full';
  expiresAt: string;
  reason: string;
  ticketRef: string | null;
  actor: { id: string; name: string };
}

export interface StepUpResponse {
  ok: true;
  stepUpVerifiedAt: string;
  stepUpExpiresAt: string;
}

export interface StartImpersonationInput {
  userId: string;
  mode: 'view' | 'full';
  reason?: string;
  ticketRef?: string | null;
  ttlMinutes?: number;
  confirmDeactivated?: boolean;
  adminPassword?: string;
}

export interface UpgradeImpersonationInput {
  reason?: string;
  ticketRef?: string | null;
  ttlMinutes?: number;
  adminPassword?: string;
}

export interface ImpersonationStartResponse {
  ok: true;
  user: AuthUser;
  actor: AuthUser;
  impersonation: ImpersonationSessionInfo;
}

export interface ImpersonationStopResponse {
  ok: true;
  stopped: boolean;
  previousTargetUserId: string | null;
  previousMode: 'view' | 'full' | null;
  user: AuthUser;
  actor: null;
  impersonation: null;
}

export interface RevertCredentialPreviewResponse {
  valid: true;
  changeKind: 'email' | 'password' | 'deactivate' | 'recovery_reset' | 'recovery_email';
  maskedEmail: string;
  createdAt: string;
  expiresAt: string;
}

export interface RevertCredentialConsumeResponse {
  ok: true;
  changeKind: 'email' | 'password' | 'deactivate' | 'recovery_reset' | 'recovery_email';
  maskedEmail: string;
  sessionsRevoked: number;
  impersonationsCleared: number;
}

export interface AdminAccessEntry {
  id: string;
  kind: 'impersonation' | 'credential_change';
  action: string;
  adminName: string;
  mode: 'view' | 'full' | null;
  reason: string | null;
  timestamp: string;
  revertedAt?: string | null;
}

export interface AdminUserEmailResult {
  ok: true;
  /** False when the change was saved but the email about it could not be sent. */
  noticeSent?: boolean;
  user: AuthUser;
  sessionsRevoked: number;
}

export interface AdminUserPasswordInput {
  mode: 'temporary' | 'set';
  password?: string;
  mustChangePassword?: boolean;
  reason: string;
}

export interface AdminUserPasswordResult {
  ok: true;
  /** False when the change was saved but the email about it could not be sent. */
  noticeSent?: boolean;
  mode: 'temporary' | 'set';
  temporaryPassword?: string;
  mustChangePassword: boolean;
  sessionsRevoked: number;
  user: AuthUser;
}

export interface AdminUserDeactivateResult {
  ok: true;
  /** False when the change was saved but the email about it could not be sent. */
  noticeSent?: boolean;
  user: AuthUser;
  sessionsRevoked: number;
  impersonationsCleared: number;
}

export interface AdminUserReactivateResult {
  ok: true;
  user: AuthUser;
}

export interface AdminUserRecoveryResetResult {
  ok: true;
  /** False when the change was saved but the email about it could not be sent. */
  noticeSent?: boolean;
  user: AuthUser;
}

export interface AdminOverviewAuditEntryDTO {
  id: string;
  category: string;
  actorId: string | null;
  actorName: string;
  actorRole: string;
  action: string;
  target: string;
  targetId: string | null;
  details: string;
  actedByAdminId: string | null;
  actedByAdminName: string | null;
  timestamp: string;
}

export interface AdminOverviewDTO {
  openTickets: number;
  oldestWaitingTicket: {
    ref: string;
    ageMinutes: number;
    subject: string;
  } | null;
  unreadMessages: number;
  usersTotal: number;
  studentsTotal: number;
  lecturersTotal: number;
  adminsTotal: number;
  notActivated: number;
  deactivated: number;
  aiStatus: {
    configured: boolean;
    defaultProvider?: string;
  };
  errors24h: number;
  failedAiCalls24h: number;
  recentAudit: AdminOverviewAuditEntryDTO[];
}

export type AdminOverviewResponse = AdminOverviewDTO;

export interface AdminSupportSummaryDTO {
  openTickets: number;
  unreadMessages: number;
  countsByStatus: Record<PipelineStatus, number>;
  breachedSlaCount: number;
  warningSlaCount: number;
}

export interface AdminUserDirectoryRowDTO {
  id: string;
  name: string;
  email: string;
  role: string;
  nim: string | null;
  program: string | null;
  status: string;
  emailVerified: boolean;
  lastLoginAt: string | null;
  courseCodes: string[];
  openTicketCount: number;
  activated: boolean;
  avatarUrl?: string | null;
}

export interface AdminUsersDirectoryParams {
  query?: string;
  role?: DirectoryRoleFilter;
  status?: DirectoryStatusFilter;
  courseId?: string;
  lastLogin?: LastLoginFilter;
  page?: number;
  pageSize?: number;
}

export interface AdminCourseRowDTO {
  id: string;
  code: string;
  title: string;
  semester: string;
  termId: string | null;
  curriculumSemester: number | null;
  lecturer: { id: string; name: string; email: string };
  studentCount: number;
  sections: Array<{ id: string; name: string; studentCount: number }>;
  unassignedStudentCount: number;
  enrollment: { mode: string; closesAt: string | null; codeSet: boolean };
  assignmentCount: number;
  toGradeCount: number;
  lastActivityAt: string | null;
  archivedAt: string | null;
  createdAt: string;
}

export interface AdminUsersDirectoryResponse {
  users: AdminUserDirectoryRowDTO[];
  total: number;
  page: number;
  pageSize: number;
}

export interface User360DTO {
  profile: {
    id: string;
    name: string;
    email: string;
    initials: string;
    avatarUrl?: string | null;
    role: string;
    nim: string | null;
    program: string | null;
    language: string;
    status: string;
    createdAt: string;
    lastLoginAt: string | null;
    emailVerified: boolean;
    recoveryEmailVerified: boolean;
    mustChangePassword: boolean;
    activated: boolean;
    activatedBy: string | null;
    activatedAt: string | null;
    deactivatedBy: string | null;
    deactivatedAt: string | null;
  };
  enrolments: Array<{
    courseId: string;
    code: string;
    name: string;
    status: string;
  }>;
  accountHealth: {
    status: string;
    activated: boolean;
    mustChangePassword: boolean;
    emailVerified: boolean;
    recoveryEmailVerified: boolean;
    activeSessionCount: number;
    lastLoginAt: string | null;
  };
  openTickets: Array<{
    id: string;
    ref: string;
    source: TicketSource;
    pipelineStatus: PipelineStatus;
    priority: TicketPriority;
    category: string | null;
    subject: string | null;
    slaDueAt: string | null;
    slaState: SlaState;
    createdAt: string;
    updatedAt: string;
  }>;
  timeline: AdminOverviewAuditEntryDTO[];
  recentErrors: UserRecentErrorDTO[];
}

export interface UserRecentErrorDTO {
  id: string;
  createdAt: string;
  route: string;
  status: number;
  errorCode: string | null;
  summary: string;
  source: 'server' | 'client';
}

export interface TicketLinkedErrorDTO {
  id: string;
  createdAt: string;
  route: string;
  status: number;
}

export type ErrorEventSource = 'server' | 'client';

export interface ErrorEventDTO {
  id: string;
  source: ErrorEventSource;
  route: string;
  method: string;
  status: number;
  requestId: string | null;
  errorCode: string | null;
  summary: string;
  occurrences: number;
  redactedUserId: string | null;
  userRole: string | null;
  linkedUserId: string | null;
  linkedTicketId: string | null;
  linkedTicketRef: string | null;
  aiProviderId: string | null;
  createdAt: string;
}

export interface ErrorSummary24hDTO {
  last24h: number;
  serverLast24h: number;
  clientLast24h: number;
  aiFailuresLast24h: number;
  topRoutes: Array<{ route: string; count: number }>;
}

export interface AdminErrorsListParams {
  source?: ErrorEventSource;
  status?: '4xx' | '5xx' | number;
  route?: string;
  userId?: string;
  ticketRef?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface AdminErrorsListResponse {
  errors: ErrorEventDTO[];
  total: number;
  page: number;
  pageSize: number;
  summary: ErrorSummary24hDTO;
}

export interface AdminErrorLinkInput {
  ticketRef?: string | null;
  userId?: string | null;
  unlink?: boolean;
}

export type ClientErrorSource = 'window.onerror' | 'unhandledrejection' | 'http' | 'react';

export interface ClientErrorReportInput {
  message: string;
  name?: string;
  source?: ClientErrorSource;
  route?: string;
  status?: number;
  requestId?: string;
  userAgentFamily?: string;
}

export interface LinkedTicketUserSummary {
  id: string;
  name: string;
  email: string;
  role: string;
  nim: string | null;
  program: string | null;
}

export interface TicketAssigneeSummary {
  id: string;
  name: string;
  email: string;
}

export interface AdminTicketMessageDTO {
  id: string;
  senderId: string | null;
  senderName: string;
  senderRole: string;
  body: string;
  createdAtLabel: string;
  createdAt: string;
  actedByAdminId: string | null;
  actedByAdminName: string | null;
}

export interface InternalNoteDTO {
  id: string;
  ticketId: string;
  authorId: string | null;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface AdminTicketSummaryDTO {
  id: string;
  ref: string;
  source: TicketSource;
  status: 'open' | 'held' | 'resolved';
  pipelineStatus: PipelineStatus;
  priority: TicketPriority;
  category: string | null;
  subject: string | null;
  assigneeId: string | null;
  assignee: TicketAssigneeSummary | null;
  linkedUserId: string | null;
  linkedUser: LinkedTicketUserSummary | null;
  linkedByAdminId: string | null;
  slaDueAt: string | null;
  slaState: SlaState;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  unreadCount: number;
  messageCount: number;
  noteCount: number;
  lastMessagePreview: string | null;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminTicketDetailDTO extends AdminTicketSummaryDTO {
  verifiedBy: string | null;
  messages: AdminTicketMessageDTO[];
  internalNotes: InternalNoteDTO[];
  linkedErrors?: TicketLinkedErrorDTO[];
}

export interface AdminTicketsListParams {
  status?: PipelineStatus;
  assignee?: string;
  source?: TicketSource;
  query?: string;
  page?: number;
  pageSize?: number;
}

export interface AdminTicketsListResponse {
  tickets: AdminTicketSummaryDTO[];
  total: number;
  page: number;
  pageSize: number;
  countsByStatus: Record<PipelineStatus, number>;
}

export interface AdminTicketPatchInput {
  pipelineStatus?: PipelineStatus;
  assigneeId?: string | null;
  category?: string | null;
  subject?: string | null;
  priority?: TicketPriority;
}

export interface LinkTicketUserInput {
  unlink?: boolean;
  userId?: string;
  nim?: string;
  email?: string;
}

export interface ReporterMessageDTO {
  id: string;
  sender: 'user' | 'support';
  senderName: string;
  body: string;
  createdAt: string;
}

export interface ReporterTicketDTO {
  id: string;
  ref: string;
  source: 'in_app';
  status: 'open' | 'resolved';
  pipelineStatus: PipelineStatus;
  category: string | null;
  subject: string | null;
  createdAt: string;
  updatedAt: string;
  messages?: ReporterMessageDTO[];
}

export interface AdminApi {
  stepUp(password: string, requestId: string): Promise<Result<StepUpResponse>>;
  startImpersonation(
    input: StartImpersonationInput,
    requestId: string
  ): Promise<Result<ImpersonationStartResponse>>;
  upgradeImpersonation(
    input: UpgradeImpersonationInput,
    requestId: string
  ): Promise<Result<ImpersonationStartResponse>>;
  stopImpersonation(
    reason: string | undefined,
    requestId: string
  ): Promise<Result<ImpersonationStopResponse>>;
  changeUserEmail(
    userId: string,
    payload: { email: string; reason: string },
    requestId: string
  ): Promise<Result<AdminUserEmailResult>>;
  setUserPassword(
    userId: string,
    payload: AdminUserPasswordInput,
    requestId: string
  ): Promise<Result<AdminUserPasswordResult>>;
  deactivateUser(
    userId: string,
    reason: string,
    requestId: string
  ): Promise<Result<AdminUserDeactivateResult>>;
  reactivateUser(
    userId: string,
    reason: string,
    requestId: string
  ): Promise<Result<AdminUserReactivateResult>>;
  resetUserRecovery(
    userId: string,
    reason: string,
    requestId: string
  ): Promise<Result<AdminUserRecoveryResetResult>>;
  getOverview(): Promise<Result<AdminOverviewDTO>>;
  getSupportSummary(): Promise<Result<AdminSupportSummaryDTO>>;
  listUsersDirectory(
    params?: AdminUsersDirectoryParams
  ): Promise<Result<AdminUsersDirectoryResponse>>;
  getUser360(userId: string): Promise<Result<User360DTO>>;
  listCourses(): Promise<Result<{ courses: AdminCourseRowDTO[] }>>;
  assignCoursesTerm(
    input: {
      courseIds: string[];
      termId?: string | null;
      curriculumSemester?: number | null;
    },
    requestId: string
  ): Promise<Result<{ updatedCount: number; termId: string | null; courses: AdminCourseRowDTO[] }>>;
  generateOpsDigest(locale?: 'en' | 'id'): Promise<Result<AdminOpsDigestDTO>>;
  generateCourseProposals(
    locale?: 'en' | 'id'
  ): Promise<Result<AdminCourseProposalsResponseDTO>>;
  runTicketCopilot(
    ref: string,
    locale?: 'en' | 'id'
  ): Promise<Result<TicketCopilotProposalDTO>>;
  executeTicketCopilot(
    ref: string,
    input: {
      actionKind: 'send_password_reset_token' | 'reply_and_wait' | 'reply_and_resolve';
      replyBody: string;
    },
    requestId: string
  ): Promise<
    Result<{
      ticket: AdminTicketDetailDTO;
      actionExecuted: string;
      maskedTargetEmail: string | null;
    }>
  >;
  runAdminCommand(
    query: string,
    locale?: 'en' | 'id'
  ): Promise<Result<AdminCommandResultDTO>>;
  listTickets(params?: AdminTicketsListParams): Promise<Result<AdminTicketsListResponse>>;
  getTicketDetail(ref: string): Promise<Result<{ ticket: AdminTicketDetailDTO }>>;
  updateTicket(
    ref: string,
    patch: AdminTicketPatchInput,
    requestId: string
  ): Promise<Result<{ ticket: AdminTicketDetailDTO }>>;
  replyToTicket(
    ref: string,
    body: string,
    requestId: string
  ): Promise<Result<{ ticket: AdminTicketDetailDTO }>>;
  addTicketInternalNote(
    ref: string,
    body: string,
    requestId: string
  ): Promise<Result<{ note: InternalNoteDTO }>>;
  linkTicketUser(
    ref: string,
    input: LinkTicketUserInput,
    requestId: string
  ): Promise<Result<{ ticket: AdminTicketDetailDTO }>>;
  errors: {
    list(params?: AdminErrorsListParams): Promise<Result<AdminErrorsListResponse>>;
    get(id: string): Promise<Result<{ errorEvent: ErrorEventDTO }>>;
    link(
      id: string,
      input: AdminErrorLinkInput,
      requestId: string
    ): Promise<Result<{ errorEvent: ErrorEventDTO }>>;
  };
}

export interface TelemetryApi {
  reportClientError(input: ClientErrorReportInput): Promise<Result<{ ok: true }>>;
}

export interface CourseAnalyticsPayload {
  courseId: string;
  submissionsCount: number;
  averageScore: number | null;
  completionRate: number;
  [key: string]: unknown;
}

// ==========================================
// DOMAIN API INTERFACES
// ==========================================
export interface AuthApi {
  getSession(): Promise<
    Result<{
      authenticated: boolean;
      workspaceClaimed: boolean;
      token?: string;
      sessionExpiresAt?: string;
      serverNow?: string;
      user: AuthUser | null;
      actor?: AuthUser | null;
      impersonation?: ImpersonationSessionInfo | null;
      stepUpActiveUntil?: string | null;
      impersonationExpired?: boolean;
      impersonationEnded?: boolean;
    }>
  >;
  bootstrap(
    password: string,
    initialRole: UserRole,
    requestId: string
  ): Promise<Result<{ token: string; sessionExpiresAt: string; user: AuthUser }>>;
  login(
    identifier: string,
    password: string,
    requestId: string
  ): Promise<Result<{ token: string; sessionExpiresAt: string; user: AuthUser }>>;
  logout(requestId: string): Promise<Result<{ ok: boolean }>>;
  forgotPassword(
    email: string,
    requestId: string
  ): Promise<Result<{ message: string; validMinutes: number }>>;
  resetPassword(
    token: string,
    newPassword: string,
    requestId: string
  ): Promise<Result<{ ok: boolean; message?: string }>>;
  submitRecoveryEmail(
    recoveryEmail: string,
    requestId: string
  ): Promise<Result<{ user: AuthUser; message: string; verificationSent?: boolean }>>;
  sendEmailVerification(
    purpose: 'recovery_email' | 'primary_email',
    requestId: string
  ): Promise<Result<{ message: string }>>;
  verifyEmail(
    token: string,
    requestId: string
  ): Promise<Result<{ message: string; purpose: string; email: string }>>;
  changePassword(
    currentPassword: string,
    newPassword: string,
    requestId: string
  ): Promise<Result<{ user: AuthUser }>>;
  updateSettings(
    patch: {
      name?: string;
      language?: LanguageCode;
      recoveryEmail?: string;
      recoveryPromptDismissed?: boolean;
      welcomeTourSeen?: boolean;
      preferredName?: string | null;
      avatarTint?: string | null;
      privacyNoticeVersion?: string;
    },
    requestId: string
  ): Promise<Result<{ user: AuthUser; verificationSent?: boolean; verificationFailed?: boolean }>>;
  uploadAvatar(
    payload: { contentBase64: string; mimeType: string },
    requestId: string
  ): Promise<Result<{ user: AuthUser }>>;
  deleteAvatar(requestId: string): Promise<Result<{ user: AuthUser }>>;
  getAdminAccessHistory(): Promise<Result<{ entries: AdminAccessEntry[] }>>;
  revertCredentialPreview(
    token: string,
    requestId: string
  ): Promise<Result<RevertCredentialPreviewResponse>>;
  revertCredentialConsume(
    token: string,
    requestId: string
  ): Promise<Result<RevertCredentialConsumeResponse>>;
}

export interface CoursesApi {
  getWorkspace(): Promise<Result<WorkspacePayload>>;
  list(params?: PageParams): Promise<Result<PageResult<Course>>>;
  create(input: NewCourseInput, requestId: string): Promise<Result<{ course: Course }>>;
  updateRps(
    courseId: string,
    sections: CourseSection[],
    requestId: string
  ): Promise<Result<{ courseId: string; sections: CourseSection[] }>>;
  diffRps(
    courseId: string,
    sections: CourseSection[],
    requestId: string
  ): Promise<Result<{ changes: { id: string; before?: CourseSection; after?: CourseSection }[] }>>;
  resolveRpsDiff(
    courseId: string,
    proposed: CourseSection[],
    decisions: Record<string, 'accept' | 'reject'>,
    requestId: string
  ): Promise<Result<{ courseId: string; sections: CourseSection[] }>>;
  getRpsCoverage(courseId: string): Promise<Result<{ coverage: RpsCoverageRow[] }>>;
  saveRpsPlan(courseId: string, plan: RpsPlan, requestId: string): Promise<Result<{ courseId: string; plan: RpsPlan }>>;
  setCourseTerm(courseId: string, termId: string | null, requestId: string): Promise<Result<{ course: Course }>>;
  setCourseCurriculumSemester(courseId: string, curriculumSemester: number | null, requestId: string): Promise<Result<{ course: Course }>>;
  setCourseArchived(courseId: string, archived: boolean, requestId: string): Promise<Result<{ course: Course }>>;
  setCourseMeeting(
    courseId: string,
    input: {
      daysOfWeek: number[];
      startTime: string;
      endTime: string;
      room: string;
      credits?: number | string | null;
    },
    requestId: string
  ): Promise<Result<{ course: Course }>>;
  uploadThumbnail(
    courseId: string,
    payload: { contentBase64: string; mimeType: string },
    requestId?: string
  ): Promise<Result<{ course: Course }>>;
  removeThumbnail(
    courseId: string,
    requestId?: string
  ): Promise<Result<{ course: Course }>>;
  updateAiLimits(
    courseId: string,
    limits: StudentAILimits,
    requestId: string
  ): Promise<Result<{ courseId: string; limits: StudentAILimits }>>;
  postAnnouncement(
    courseId: string,
    input: { title: string; body: string },
    requestId: string
  ): Promise<Result<{ announcement: Announcement }>>;
  markAnnouncementsRead(courseId: string, requestId: string): Promise<Result<{ ok: boolean }>>;
  addQuestion(
    courseId: string,
    input: { title: string; body: string; lessonId?: string },
    requestId: string
  ): Promise<Result<{ post: QAPost }>>;
  addReply(
    questionId: string,
    body: string,
    requestId: string
  ): Promise<Result<{ postId: string; reply: QAReply }>>;
  toggleVerifyReply(
    questionId: string,
    replyId: string,
    requestId: string
  ): Promise<Result<{ postId: string; replyId: string; verifiedByInstructor: boolean }>>;
  addLesson(
    courseId: string,
    input: NewLessonInput,
    requestId: string
  ): Promise<Result<{ lesson: Lesson }>>;
  toggleLessonComplete(
    lessonId: string,
    requestId: string
  ): Promise<Result<{ lessonId: string; completed: boolean }>>;
  updateLessonPlanMeta(
    lessonId: string,
    input: { objectives: string[]; lecturerNotes: string; outcomeCodes: string[] },
    requestId: string
  ): Promise<
    Result<{
      lesson: {
        id: string;
        objectives: string[];
        lecturerNotes: string;
        outcomeCodes: string[];
      };
    }>
  >;
  listStudents(courseId: string): Promise<Result<{ students: AuthUser[] }>>;
  listCatalog(termId?: string | null): Promise<Result<{ courses: CourseCatalogItem[] }>>;
  selfEnroll(
    courseId: string,
    input: { sectionId?: string | null; enrollCode?: string | null },
    requestId: string
  ): Promise<
    Result<{
      ok: true;
      status: 'enrolled' | 'already_enrolled';
      sectionId: string | null;
      sectionName: string | null;
    }>
  >;
  getEnrollmentSettings(courseId: string): Promise<Result<CourseEnrollmentSettings>>;
  updateEnrollmentSettings(
    courseId: string,
    input: {
      selfEnrollMode?: SelfEnrollMode;
      enrollCode?: string | null;
      enrollClosesAt?: string | null;
      studentsChooseClass?: boolean;
      sectionCapacities?: Array<{
        sectionId: string;
        capacity: number | null;
        scheduleNote?: string | null;
      }>;
    },
    requestId: string
  ): Promise<Result<{ ok: true }>>;
}

export interface RosterApi {
  listUsers(): Promise<Result<RosterUsersResponse>>;
  listStatus(
    params: PageParams & { courseId?: string; page?: number; pageSize?: number; search?: string }
  ): Promise<Result<PaginatedRosterResponse>>;
  bulkActivate(
    payload: {
      courseId?: string;
      rows: ParsedRosterRow[];
      cursor: string | null;
      totalRows: number;
    },
    requestId: string
  ): Promise<Result<RosterBatchResponse>>;
  verifyStatus(
    payload: { courseId?: string; nims: string[] },
    requestId: string
  ): Promise<Result<{ statuses: VerifiedNimStatus[] }>>;
  reissuePasswords(
    studentIds: string[],
    requestId: string
  ): Promise<Result<{ reissued: IssuedOtpEntry[] }>>;
  reissueStudentPassword(
    studentId: string,
    requestId: string
  ): Promise<Result<IssuedOtpEntry & { studentId: string }>>;
  updateStudentLanguage(
    studentId: string,
    language: LanguageCode,
    requestId: string
  ): Promise<Result<{ ok: boolean }>>;
  issueResetLink(
    studentId: string,
    requestId: string
  ): Promise<Result<{ token: string; expiresAt: string; studentName: string; nim: string }>>;
  createAttendanceSession(
    courseId: string,
    input: { title: string; date: string; sectionId?: string | null },
    requestId: string
  ): Promise<Result<{ session: AttendanceSession }>>;
  updateAttendanceStatus(
    sessionId: string,
    input: { studentId: string; status: AttendanceStatus },
    requestId: string
  ): Promise<Result<{ sessionId: string; studentId: string; status: AttendanceStatus }>>;
  bulkSetAttendance(
    courseId: string,
    changes: AttendanceCellChange[],
    requestId: string
  ): Promise<Result<{ sessions: AttendanceSession[] }>>;
  createAttendanceBatch(
    courseId: string,
    input: {
      sectionId?: string | null;
      prefill?: 'present' | 'none';
      sessions: { title: string; date: string }[];
    },
    requestId: string
  ): Promise<Result<{ sessions: AttendanceSession[]; skipped: { title: string; date: string }[] }>>;
}

export interface PersonalEventInput {
  title: string;
  category: PersonalEventCategory;
  eventDate: string;
  startTime: string;
  endTime: string;
  allDay?: boolean;
  courseId?: string | null;
  location?: string;
  notes?: string;
  completed?: boolean;
}

export interface CourseExamInput {
  title: string;
  date: string;
  time: string;
  room: string;
}

export interface ScheduleApi {
  getTodayIso(): string;
  listSchedule(params?: PageParams & { courseId?: string }): Promise<Result<PageResult<ScheduleItem>>>;
  listExams(params?: PageParams & { courseId?: string }): Promise<Result<PageResult<CourseExam>>>;
  listPersonalEvents(): Promise<Result<{ events: PersonalCalendarEvent[] }>>;
  createPersonalEvent(
    input: PersonalEventInput,
    requestId: string
  ): Promise<Result<{ event: PersonalCalendarEvent }>>;
  updatePersonalEvent(
    eventId: string,
    patch: Partial<PersonalEventInput>,
    requestId: string
  ): Promise<Result<{ event: PersonalCalendarEvent }>>;
  deletePersonalEvent(
    eventId: string,
    requestId: string
  ): Promise<Result<{ deleted: boolean; eventId: string }>>;
  createExam(
    courseId: string,
    input: CourseExamInput,
    requestId: string
  ): Promise<Result<{ exam: CourseExam }>>;
  updateExam(
    examId: string,
    patch: Partial<CourseExamInput>,
    requestId: string
  ): Promise<Result<{ exam: CourseExam }>>;
  deleteExam(
    examId: string,
    requestId: string
  ): Promise<Result<{ deleted: boolean; examId: string }>>;
}

export interface LiveClassApi {
  list(params?: PageParams & { courseId?: string }): Promise<Result<PageResult<LiveClassSession>>>;
  get(
    sessionId: string
  ): Promise<Result<{ session: LiveClassSession; attendance: AttendanceSession | null }>>;
  create(
    courseId: string,
    input: {
      title: string;
      scheduledDate: string;
      startTime: string;
      rpsWeek?: number | null;
      durationMinutes?: number;
      /** Limit the live class to one class. null/absent = whole course. */
      sectionId?: string | null;
    },
    requestId: string
  ): Promise<Result<{ session: LiveClassSession }>>;
  updateMeta(
    sessionId: string,
    patch: {
      title?: string;
      scheduledDate?: string;
      startTime?: string;
      rpsWeek?: number | null;
      durationMinutes?: number;
    },
    requestId: string
  ): Promise<
    Result<{
      sessionId: string;
      title?: string;
      scheduledDate?: string;
      startTime?: string;
      rpsWeek?: number | null;
      durationMinutes?: number;
      joinWindowLabel?: string;
      joinUntil?: string;
      endsAt?: string;
      revision?: number;
    }>
  >;
  delete(
    sessionId: string,
    requestId: string
  ): Promise<Result<{ deleted: boolean; sessionId: string }>>;
  publish(
    sessionId: string,
    status: LiveClassSession['status'],
    requestId: string
  ): Promise<
    Result<{
      sessionId: string;
      status: LiveClassSession['status'];
      joinWindowOpen: boolean;
      resultsReleasedAt?: string | null;
      revision?: number;
    }>
  >;
  releaseResults(
    sessionId: string,
    requestId: string
  ): Promise<
    Result<{ sessionId: string; resultsReleasedAt: string; alreadyReleased: boolean }>
  >;
  setAttendance(
    sessionId: string,
    payload: { studentId?: string; studentIds?: string[]; status: AttendanceStatus },
    requestId: string
  ): Promise<Result<{ sessionId: string; attendance: AttendanceSession }>>;
  checkIn(
    sessionId: string,
    requestId: string
  ): Promise<
    Result<{ sessionId: string; attempt: LiveStudentAttempt; attendanceStatus?: AttendanceStatus }>
  >;
  saveAnswer(
    sessionId: string,
    payload: { answers: Record<string, unknown>; baseRevision: number },
    requestId: string
  ): Promise<Result<{ sessionId: string; attempt: LiveStudentAttempt }>>;
  submit(
    sessionId: string,
    requestId: string
  ): Promise<Result<{ sessionId: string; attempt: LiveStudentAttempt }>>;
  gradeAttempt(
    sessionId: string,
    payload: {
      studentId: string;
      score: number;
      feedback: string;
      answerOverrides?: LiveAnswerOverrides | null;
      baseRevision?: number;
    },
    requestId: string
  ): Promise<Result<{ sessionId: string; attempt: LiveStudentAttempt }>>;
  addAnnotation(
    sessionId: string,
    studentId: string,
    payload: {
      elementId: string;
      quote: string;
      comment: string;
      severity: AnnotationSeverity;
      baseRevision?: number;
    },
    requestId: string
  ): Promise<Result<{ sessionId: string; attempt: LiveStudentAttempt }>>;
  updateAnnotation(
    sessionId: string,
    studentId: string,
    annotationId: string,
    payload: {
      elementId: string;
      quote?: string;
      comment?: string;
      severity?: AnnotationSeverity;
      baseRevision?: number;
    },
    requestId: string
  ): Promise<Result<{ sessionId: string; attempt: LiveStudentAttempt }>>;
  deleteAnnotation(
    sessionId: string,
    studentId: string,
    annotationId: string,
    payload: {
      elementId: string;
      baseRevision?: number;
    },
    requestId: string
  ): Promise<Result<{ sessionId: string; attempt: LiveStudentAttempt }>>;
  generateAiDraft(
    sessionId: string,
    studentId: string,
    payload: {
      elementId?: string;
      elementIds?: string[];
      baseRevision?: number;
    },
    requestId: string
  ): Promise<
    Result<{ sessionId: string; attempt: LiveStudentAttempt; generatedElementIds: string[] }>
  >;
  reviewAiFinding(
    sessionId: string,
    studentId: string,
    payload: {
      elementId?: string;
      action: 'approve' | 'edit' | 'reject' | 'approve_all';
      findingId?: string;
      editedComment?: string;
      baseRevision?: number;
    },
    requestId: string
  ): Promise<Result<{ sessionId: string; attempt: LiveStudentAttempt }>>;
  previewBatchAi(
    sessionId: string,
    sectionId?: string | null
  ): Promise<Result<BatchAiPreview>>;
  startBatchAi(
    sessionId: string,
    requestId: string,
    sectionId?: string | null
  ): Promise<Result<{ batch: BatchAiJob; deduplicated: boolean }>>;
  listBatches(sessionId: string): Promise<Result<{ batches: BatchAiJob[] }>>;
  getBatch(batchId: string): Promise<Result<{ batch: BatchAiJob }>>;
  cancelBatch(batchId: string, requestId: string): Promise<Result<{ batch: BatchAiJob }>>;
  retryBatch(
    batchId: string,
    itemIds: string[] | undefined,
    requestId: string
  ): Promise<Result<{ batch: BatchAiJob }>>;
  acceptHighConfidence(
    sessionId: string,
    requestId: string,
    sectionId?: string | null
  ): Promise<Result<{ sessionId: string; acceptedCount: number; attempts: LiveStudentAttempt[] }>>;
  viewAs(sessionId: string, studentId: string, requestId: string): Promise<Result<{ ok: boolean }>>;
}

export interface BuilderApi {
  updateLiveSessionElements(
    sessionId: string,
    payload: {
      elements: ActivityElement[];
      activities?: ActivityMeta[] | null;
      saveVersionLabel?: string;
      baseRevision?: number;
      baseElements?: ActivityElement[];
    },
    requestId: string
  ): Promise<
    Result<{
      sessionId: string;
      elements?: ActivityElement[];
      activities?: ActivityMeta[];
      versions?: ActivityVersion[];
      revision?: number;
    }>
  >;
  restoreLiveSessionVersion(
    sessionId: string,
    versionId: string,
    requestId: string
  ): Promise<
    Result<{
      sessionId: string;
      elements: ActivityElement[];
      activities?: ActivityMeta[];
      versions?: ActivityVersion[];
      revision?: number;
    }>
  >;
  updateLessonElements(
    lessonId: string,
    payload: {
      elements: ActivityElement[];
      activities?: ActivityMeta[] | null;
      meta?: {
        title?: string;
        topic?: string;
        duration?: string;
        week?: number;
        saveVersionLabel?: string;
        activities?: ActivityMeta[] | null;
      };
    },
    requestId: string
  ): Promise<
    Result<{
      lessonId: string;
      title?: string;
      topic?: string;
      duration?: string;
      week?: number;
      summary?: string;
      elements?: ActivityElement[];
      activities?: ActivityMeta[];
      versions?: ActivityVersion[];
    }>
  >;
  restoreLessonVersion(
    lessonId: string,
    versionId: string,
    requestId: string
  ): Promise<Result<{ lessonId: string; elements: ActivityElement[]; activities?: ActivityMeta[] }>>;
  updateAssignmentElements(
    assignmentId: string,
    payload: {
      elements: ActivityElement[];
      activities?: ActivityMeta[] | null;
      meta?: AssignmentBuilderMetaUpdate;
    },
    requestId: string
  ): Promise<Result<{ assignment: Assignment }>>;
  restoreAssignmentVersion(
    assignmentId: string,
    versionId: string,
    requestId: string
  ): Promise<Result<{ assignment: Assignment }>>;
  importDocument(
    payload: { text?: string; fileName?: string; mimeType?: string; contentBase64?: string },
    requestId: string
  ): Promise<Result<{ elements: Array<Record<string, unknown>> }>>;
  uploadActivityMedia(
    courseId: string,
    payload: {
      fileName: string;
      mimeType: string;
      contentBase64: string;
      kind: ElementMediaKind;
      durationSec?: number;
    },
    requestId: string
  ): Promise<Result<{ media: StudentElementMediaRef }>>;
}

export interface AssignmentParticipantDto {
  student: StudentProfile;
  submission: Submission | null;
}

export interface PaperExtractResponse {
  extractedText: string;
  method: 'text' | 'ai_ocr';
  matchStatus: 'matched' | 'ambiguous' | 'unmatched';
  matchedStudent: { id: string; name: string; nim: string } | null;
  candidates: Array<{ id: string; name: string; nim: string }>;
  skippedReason?: string;
}

export interface BatchReleaseItemResult {
  submissionId: string;
  studentId: string;
  status: 'released' | 'skipped' | 'failed';
  reason?: string;
}

export interface AssignmentsApi {
  list(params?: PageParams & { courseId?: string }): Promise<Result<PageResult<Assignment>>>;
  getPublicByToken(token: string): Promise<Result<{ assignment: Assignment; course: Course | null }>>;
  getParticipants(
    assignmentId: string
  ): Promise<Result<{ assignment: Assignment; participants: AssignmentParticipantDto[] }>>;
  extractPaper(
    assignmentId: string,
    payload: {
      fileName: string;
      mimeType?: string;
      contentBase64?: string;
      rawText?: string;
    },
    requestId: string
  ): Promise<Result<PaperExtractResponse>>;
  create(
    courseId: string,
    input: NewAssignmentInput,
    requestId: string
  ): Promise<Result<{ assignment: Assignment }>>;
  delete(
    assignmentId: string,
    requestId: string
  ): Promise<Result<{ deleted: boolean; assignmentId: string }>>;
  saveDraft(
    assignmentId: string,
    payload: { elementAnswers: Record<string, unknown> },
    requestId: string
  ): Promise<Result<{ submission: Submission; draftAnswers: Record<string, unknown>; draftSavedAt: string }>>;
  submit(
    assignmentId: string,
    payload: {
      mode: 'typed' | 'file' | 'audio' | 'paper_scan';
      textResponse?: string;
      attachmentName?: string;
      attachmentText?: string;
      attachmentContentBase64?: string;
      attachmentMimeType?: string;
      linkUrl?: string;
      audioDurationSec?: number;
      onBehalfOfStudentId?: string;
      elementAnswers?: Record<string, unknown>;
    },
    requestId: string
  ): Promise<Result<{ submission: Submission }>>;
  sendReminder(
    assignmentId: string,
    studentId: string,
    requestId: string
  ): Promise<Result<{ key: string }>>;
}

export interface GradingApi {
  listQueue(
    params?: PageParams & { courseId?: string; assignmentId?: string }
  ): Promise<Result<PageResult<Submission>>>;
  /** Returns all submissions for a single assignment without pagination (including released). */
  listAssignmentSubmissions(assignmentId: string): Promise<Result<Submission[]>>;
  gradeSubmission(
    submissionId: string,
    payload: {
      score: number;
      rubricScores?: Record<string, number>;
      feedback: string;
      releaseNow: boolean;
      gradedByAi?: boolean;
    },
    requestId: string
  ): Promise<Result<{ submission: Submission; releaseRecord?: GradeReleaseRecord }>>;
  releaseSubmission(
    submissionId: string,
    requestId: string
  ): Promise<Result<{ submission: Submission; releaseRecord?: GradeReleaseRecord; alreadyReleased: boolean }>>;
  republishSubmission(
    submissionId: string,
    requestId: string
  ): Promise<Result<{ submission: Submission; releaseRecord?: GradeReleaseRecord; alreadyReleased: boolean }>>;
  unreleaseSubmission(
    submissionId: string,
    reason: string | undefined,
    requestId: string
  ): Promise<Result<{ submission: Submission; releaseRecord?: GradeReleaseRecord; alreadyUnreleased: boolean }>>;
  requestRevision(
    submissionId: string,
    payload: { note: string; dueAt?: string },
    requestId: string
  ): Promise<Result<{ submission: Submission }>>;
  cancelRevisionRequest(
    submissionId: string,
    revisionRequestId: string,
    requestId: string
  ): Promise<Result<{ submission: Submission }>>;
  releaseBatch(
    payload: {
      courseId?: string;
      assignmentId?: string;
      submissionIds?: string[];
      approvePendingFindings?: boolean;
      continueOnError?: boolean;
    },
    requestId: string
  ): Promise<
    Result<{
      count: number;
      releasedIds: string[];
      releasedAt?: string;
      submissions?: Submission[];
      skippedCount?: number;
      failedCount?: number;
      capped?: boolean;
      results?: BatchReleaseItemResult[];
      releaseRecord?: GradeReleaseRecord;
    }>
  >;
  overrideGrade(
    submissionId: string,
    payload: { overrideScore: number; reason: string },
    requestId: string
  ): Promise<Result<{ submission: Submission; releaseRecord?: GradeReleaseRecord }>>;
  getGradeHistory(submissionId: string): Promise<Result<{ history: AuditEntry[] }>>;
  getAttachmentDownload(
    submissionId: string,
    version?: number
  ): Promise<Result<{ signedUrl?: string; expiresAt?: string; inlineContent?: string; fileName: string }>>;
  getAttachmentContent(
    submissionId: string,
    options?: { version?: number; signal?: AbortSignal }
  ): Promise<
    Result<{
      blob: Blob;
      contentType: string;
      previewSource: 'binary' | 'extracted-text' | null;
    }>
  >;
  addAnnotation(
    submissionId: string,
    payload: { quote: string; comment: string; severity?: AnnotationSeverity; fromAi?: boolean },
    requestId: string
  ): Promise<Result<{ submission: Submission }>>;
  updateAnnotation(
    submissionId: string,
    annotationId: string,
    payload: { quote?: string; comment?: string; severity?: AnnotationSeverity },
    requestId: string
  ): Promise<Result<{ submission: Submission }>>;
  deleteAnnotation(
    submissionId: string,
    annotationId: string,
    requestId: string
  ): Promise<Result<{ submission: Submission }>>;
  showAiComments(
    submissionId: string,
    payload: { show: boolean; noteIds?: string[]; findingIds?: string[]; feedback?: boolean },
    requestId: string
  ): Promise<Result<{ submission: Submission }>>;
  setAiDraft(
    submissionId: string,
    draft: AIDraftEvaluation,
    requestId: string
  ): Promise<Result<{ submission: Submission }>>;
  reviewAiDraft(
    submissionId: string,
    payload: {
      action: 'approve' | 'edit' | 'reject' | 'approve_all';
      findingId?: string;
      editedComment?: string;
    },
    requestId: string
  ): Promise<Result<{ submission: Submission }>>;
  flagAiMissedError(
    submissionId: string,
    errorNote: string,
    requestId: string
  ): Promise<Result<{ submission: Submission; commonErrors?: string[] }>>;
  markFeedbackRead(
    submissionId: string,
    actedOn: boolean | undefined,
    requestId: string
  ): Promise<Result<{ submission: Submission }>>;
}

export interface GradebookColumnUpsertInput {
  /** Class whose grade book gets the column; null = students without a class. */
  sectionId?: string | null;
  sourceType: GradebookColumnSourceType;
  sourceId?: string | null;
  kind?: GradebookColumnKind;
  title: string;
  componentCode: string | null;
  maxPoints: number;
  weight?: number | null;
  bonusMax?: number | null;
  attendanceCredit?: number | null;
  sortOrder?: number;
  published?: boolean;
  locked?: boolean;
  includeInTotal?: boolean;
  dueDate?: string | null;
}

export interface GradebookColumnPatchInput {
  title?: string;
  kind?: GradebookColumnKind;
  componentCode?: string | null;
  maxPoints?: number;
  weight?: number | null;
  bonusMax?: number | null;
  attendanceCredit?: number | null;
  sortOrder?: number;
  published?: boolean;
  locked?: boolean;
  includeInTotal?: boolean;
  dueDate?: string | null;
}

export interface GradebookEntryUpsertInput {
  score: number | null;
  status: GradebookEntryStatus;
  note?: string | null;
}

export interface GradebookChangeSetCreateInput {
  title: string;
  reason?: string;
  submitForApproval?: boolean;
  items: Array<{
    columnId: string;
    studentId: string;
    score: number | null;
    status: GradebookEntryStatus;
    note?: string | null;
  }>;
}

export interface GradebookFinalOverride {
  courseId: string;
  studentId: string;
  score: number;
  note: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface GradebookComponentSyncColumnInput {
  persistedId: string | null;
  sourceType: GradebookColumnSourceType;
  sourceId: string | null;
  title: string;
  kind: GradebookColumnKind;
  componentCode: string | null;
  weight: number | null;
  maxPoints: number;
  bonusMax?: number;
  sortOrder: number;
  published?: boolean;
  locked?: boolean;
  includeInTotal?: boolean;
  dueDate?: string | null;
}

export interface GradebookComponentsSyncInput {
  /** Class whose weights and columns are saved; null = students without a class. */
  sectionId?: string | null;
  columns: GradebookComponentSyncColumnInput[];
  assessmentComponents: AssessmentComponent[];
}

export interface GradebookApi {
  listFinalOverrides(
    courseId: string
  ): Promise<Result<{ overrides: GradebookFinalOverride[] }>>;
  setFinalGradeOverride(
    courseId: string,
    studentId: string,
    payload: { score: number; note?: string },
    requestId?: string
  ): Promise<Result<{ override: GradebookFinalOverride }>>;
  clearFinalGradeOverride(
    courseId: string,
    studentId: string,
    requestId?: string
  ): Promise<Result<{ deleted: boolean; studentId: string }>>;
  listReleaseHistory(
    params?: PageParams & { courseId?: string }
  ): Promise<Result<PageResult<GradeReleaseRecord>>>;
  createOrUpsertColumn(
    courseId: string,
    payload: GradebookColumnUpsertInput,
    requestId?: string
  ): Promise<Result<{ column: GradebookColumn }>>;
  updateColumn(
    courseId: string,
    columnId: string,
    patch: GradebookColumnPatchInput,
    requestId?: string
  ): Promise<Result<{ column: GradebookColumn; releaseCount: number; skipped?: Array<{ submissionId: string; reason: string }> }>>;
  deleteColumn(
    courseId: string,
    columnId: string,
    requestId?: string
  ): Promise<Result<{ deleted: boolean; columnId: string }>>;
  upsertEntry(
    courseId: string,
    columnId: string,
    studentId: string,
    payload: GradebookEntryUpsertInput,
    requestId?: string
  ): Promise<Result<{ entry: GradebookEntry }>>;
  bulkColumnAction(
    courseId: string,
    columnId: string,
    action: GradebookBulkAction,
    requestId?: string
  ): Promise<Result<{ affectedCount: number; entries: GradebookEntry[] }>>;
  /** Makes the grade book follow the RPS weights again (one class when sectionId is given). */
  syncRpsWeights(
    courseId: string,
    sectionId: string | null | undefined,
    requestId?: string
  ): Promise<Result<{ columns: GradebookColumn[]; syncedCount: number }>>;
  syncComponentsAndRps(
    courseId: string,
    payload: GradebookComponentsSyncInput,
    requestId?: string
  ): Promise<
    Result<{
      columns: GradebookColumn[];
      assessmentComponents: AssessmentComponent[];
    }>
  >;
  exportCsv(
    courseId: string,
    options: { scope: GradebookCsvScope; delimiter?: ',' | ';'; sectionId?: string }
  ): Promise<Result<{ csv: string; filename: string }>>;
  listChangeSets(courseId: string): Promise<Result<{ changeSets: GradebookChangeSet[] }>>;
  createChangeSet(
    courseId: string,
    payload: GradebookChangeSetCreateInput,
    requestId?: string
  ): Promise<Result<{ changeSet: GradebookChangeSet }>>;
  submitChangeSet(
    courseId: string,
    changeSetId: string,
    requestId?: string
  ): Promise<Result<{ changeSet: GradebookChangeSet }>>;
  approveChangeSet(
    courseId: string,
    changeSetId: string,
    requestId?: string
  ): Promise<Result<{ changeSet: GradebookChangeSet; entries: GradebookEntry[] }>>;
  rejectChangeSet(
    courseId: string,
    changeSetId: string,
    reason?: string,
    requestId?: string
  ): Promise<Result<{ changeSet: GradebookChangeSet }>>;
  revertChangeSet(
    courseId: string,
    changeSetId: string,
    requestId?: string
  ): Promise<Result<{ changeSet: GradebookChangeSet; entries: GradebookEntry[]; skipped?: string[] }>>;
  listEvents(
    courseId: string,
    limit?: number
  ): Promise<Result<{ events: GradebookEvent[] }>>;
}

export interface TidyPlanResponse extends TidyPlan {
  /** Names exactly this plan; it is refused when the files changed in between. */
  token: string;
  undo: { id: string; expiresAt: string } | null;
}

export interface FilesApi {
  list(
    params?: PageParams & { courseId?: string; folderId?: string | null; trashed?: boolean }
  ): Promise<Result<PageResult<CourseFile>>>;
  upload(
    courseId: string,
    payload: {
      name: string;
      kind: CourseFileKind;
      size: string;
      extractedText: string;
      folderId: string | null;
      mimeType?: string;
      contentBase64?: string;
      visibility?: CourseFileVisibility;
      visibleSectionIds?: string[];
      autoFolder?: boolean;
    },
    requestId: string
  ): Promise<Result<{ file: CourseFile; folderPath?: string[]; folders?: CourseFolder[] }>>;
  getTidyPlan(courseId: string): Promise<Result<TidyPlanResponse>>;
  applyTidyPlan(
    courseId: string,
    token: string,
    requestId: string
  ): Promise<Result<{ moved: number; trashed: number; folders: number }>>;
  undoTidy(courseId: string, undoId: string, requestId: string): Promise<Result<{ restored: number; kept: number }>>;
  getDownloadUrl(
    fileId: string
  ): Promise<Result<{ signedUrl: string; expiresAt: string; fileName: string }>>;
  getPreviewContent(
    fileId: string,
    signal?: AbortSignal
  ): Promise<
    Result<{
      blob: Blob;
      contentType: string;
      previewSource: 'binary' | 'extracted-text' | null;
    }>
  >;
  createFolder(
    courseId: string,
    payload: { parentId: string | null; name: string },
    requestId: string
  ): Promise<Result<{ folder: CourseFolder }>>;
  renameFolder(
    folderId: string,
    name: string,
    requestId: string
  ): Promise<Result<{ folder: CourseFolder }>>;
  deleteFolder(folderId: string, requestId: string): Promise<Result<{ ok: boolean }>>;
  patchFile(
    fileId: string,
    body: Record<string, unknown>,
    requestId: string
  ): Promise<Result<{ file: CourseFile }>>;
  setBulkVisibility(
    courseId: string,
    payload: {
      fileIds?: string[];
      folderId?: string | null;
      includeSubfolders?: boolean;
      visibility: CourseFileVisibility;
      sectionIds?: string[];
    },
    requestId?: string
  ): Promise<Result<{ files: CourseFile[]; updatedCount: number }>>;
  checkUsage(
    courseId: string,
    payload: {
      fileIds?: string[];
      folderId?: string | null;
      includeSubfolders?: boolean;
    }
  ): Promise<
    Result<{
      references: Array<{
        kind: 'lesson' | 'assignment' | 'live_session';
        id: string;
        title: string;
        fileIds: string[];
      }>;
      checkedFileCount: number;
    }>
  >;
  restoreFile(fileId: string, requestId: string): Promise<Result<{ file: CourseFile }>>;
  deleteFilePermanently(fileId: string, requestId: string): Promise<Result<{ ok: boolean }>>;
  emptyTrash(
    courseId: string | undefined,
    requestId: string
  ): Promise<Result<{ deletedIds: string[] }>>;
  listFolderSnapshots(
    courseId: string,
    folderId?: string | null
  ): Promise<Result<{ snapshots: CourseFolderSnapshot[] }>>;
  createFolderSnapshot(
    courseId: string,
    payload: { folderId: string | null; label: string },
    requestId?: string
  ): Promise<Result<{ snapshot: CourseFolderSnapshot }>>;
  restoreFolderSnapshot(
    courseId: string,
    snapshotId: string,
    requestId?: string
  ): Promise<
    Result<{
      snapshot: CourseFolderSnapshot;
      restoredCount: number;
      trashedNewerCount: number;
      files: CourseFile[];
    }>
  >;
}

export interface SupportApi {
  guestCheckNim(
    nim: string,
    requestId: string
  ): Promise<Result<GuestNimCheckResult>>;
  guestVerifyName(
    challengeToken: string,
    fullName: string,
    requestId: string
  ): Promise<Result<GuestNameVerifyResult>>;
  guestStart(
    nim: string,
    message: string,
    requestId: string,
    options?: GuestStartOptions
  ): Promise<Result<GuestSession>>;
  guestPoll(
    ref: string,
    token: string
  ): Promise<Result<{ status: string; messages: GuestMessage[] }>>;
  guestMessage(
    session: GuestSession,
    message: string,
    requestId: string
  ): Promise<Result<{ message: GuestMessage; statusNotice: string }>>;
  listInbox(
    params?: PageParams
  ): Promise<Result<PageResult<SupportConversation> & { conversations: SupportConversation[]; maxActiveLimit: number }>>;
  inboxAction(
    conversationId: string,
    action: 'mark_read' | 'resolve' | 'claim' | 'release' | 'verify',
    requestId: string
  ): Promise<Result<{ ok: boolean }>>;
  inboxReply(
    conversationId: string,
    body: string,
    requestId: string
  ): Promise<Result<{ ok: boolean }>>;
  inboxResetLink(
    conversationId: string,
    requestId: string
  ): Promise<Result<{ token: string; studentName: string }>>;
  reportProblem(
    payload: { category: string; summary: string; details: string },
    requestId: string
  ): Promise<Result<{ ok: boolean }>>;
  submitReport(
    payload: { category: InAppReportCategory; subject: string; message: string },
    requestId: string
  ): Promise<Result<{ ticket: ReporterTicketDTO }>>;
  listMyTickets(): Promise<Result<{ tickets: ReporterTicketDTO[] }>>;
  getMyTicket(ref: string): Promise<Result<{ ticket: ReporterTicketDTO }>>;
  replyMyTicket(
    ref: string,
    message: string,
    requestId: string
  ): Promise<Result<{ ticket: ReporterTicketDTO }>>;
  listChatThreads(
    params?: PageParams
  ): Promise<
    Result<
      PageResult<ChatThreadView> & {
        threads: ChatThreadView[];
        contacts: ChatContact[];
        onlineUserIds: string[];
      }
    >
  >;
  markChatRead(
    threadId: string,
    requestId: string
  ): Promise<Result<{ ok: boolean; lastReadAtMs?: number }>>;
  startDm(targetUserId: string, requestId: string): Promise<Result<{ thread: ChatThreadView }>>;
  sendChatMessage(
    threadId: string,
    payload: { body: string; attachment?: ChatAttachment },
    requestId: string
  ): Promise<Result<{ message: ChatMessage; thread: ChatThreadView }>>;
  toggleChatReaction(
    threadId: string,
    messageId: string,
    emoji: string,
    requestId: string
  ): Promise<Result<{ messageId: string; reactions: Record<string, string[]> }>>;
  sendChatResetLink(
    threadId: string,
    postInChat: boolean,
    requestId: string
  ): Promise<
    Result<{
      token: string;
      expiresInMinutes: number;
      studentName: string;
      studentNim: string;
      thread: ChatThreadView;
    }>
  >;
}

export interface AiApi {
  status(): Promise<Result<RedactedAiStatus>>;
  getLecturerUsage(): Promise<Result<LecturerMonthlyUsageSummary>>;
  getAdminUsage(range?: AiUsageRange): Promise<Result<AdminAiUsageAnalytics>>;
  updateQuotaDefaults(
    payload: AiQuotaDefaults,
    requestId: string
  ): Promise<Result<{ quotaDefaults: AiQuotaDefaults }>>;
  setLecturerQuotaOverride(
    lecturerId: string,
    payload: {
      monthlyTokenLimit: number | null;
      monthlyGenerationLimit: number | null;
      note?: string | null;
    },
    requestId: string
  ): Promise<Result<{ override: AiLecturerQuotaOverride }>>;
  resetLecturerQuotaOverride(
    lecturerId: string,
    requestId: string
  ): Promise<Result<{ ok: boolean }>>;
  getSettings(): Promise<Result<AISettingsPayload>>;
  listProviderModels(providerId: string): Promise<Result<{ models: string[] }>>;
  saveProvider(
    payload: {
      name: string;
      kind: 'openai-compatible';
      baseUrl?: string;
      model: string;
      apiKey: string;
    },
    requestId: string
  ): Promise<Result<{ provider: AIProviderConfig; providers: AIProviderConfig[] }>>;
  updateProvider(
    providerId: string,
    patch: {
      name?: string;
      baseUrl?: string;
      model?: string;
      apiKey?: string;
      active?: boolean;
    },
    requestId: string
  ): Promise<Result<{ provider: AIProviderConfig; providers: AIProviderConfig[] }>>;
  deleteProvider(
    providerId: string,
    requestId: string
  ): Promise<Result<{ ok: boolean; providers: AIProviderConfig[] }>>;
  testProvider(
    providerId: string,
    requestId: string
  ): Promise<Result<{ ok: boolean; models: string[]; manualEntry: boolean }>>;
  updateRouting(
    patch: { routing?: AIFeatureRouting; defaultProviderId?: string | null },
    requestId: string
  ): Promise<Result<{ ok: boolean }>>;
  lecturerAssistant(
    payload: {
      message: string;
      toolAction: string;
      courseId?: string;
      history?: LecturerChatHistoryItem[];
      agentMode?: boolean;
      activeContext?: LecturerActivePageContext;
      pinnedFileIds?: string[];
      pinnedRpsWeeks?: number[];
      attachment?: LecturerAssistantAttachmentInput | null;
      attachedTable?: AttachedScoreTable | null;
    },
    requestId: string,
    signal?: AbortSignal
  ): Promise<
    Result<{
      output: string;
      modelUsed: string;
      toolAction: string;
      sources?: AISourceRef[];
      toolsUsed?: string[];
      proposedActions?: LecturerActionProposal[];
      attachedTable?: AttachedScoreTable;
    }>
  >;
  /** Takes back a confirmed helper action within one hour; `skipped` lists newer scores that were kept. */
  undoLecturerAction(undoId: string, requestId: string): Promise<Result<{ ok: true; skipped: string[] }>>;
  executeLecturerAction(
    payload: {
      courseId: string;
      actionType: LecturerActionType;
      payload: LecturerActionPayload | Record<string, unknown>;
    },
    requestId: string
  ): Promise<Result<ExecutedLecturerActionResult>>;
  draftEvaluation(
    payload: { submissionId: string },
    requestId: string,
    signal?: AbortSignal
  ): Promise<Result<{ draft?: boolean; output: string; modelUsed?: string; submission?: Submission; stale?: boolean }>>;
  fileSuggestions(
    payload: { courseId: string; mode: 'rps' | 'file'; fileId?: string },
    requestId: string
  ): Promise<Result<{ output: string; sources?: { fileId: string; fileName: string }[] }>>;
  studentHelp(
    payload: {
      mode: string;
      courseId: string;
      prompt: string;
      language: LanguageCode;
      hintsOnly: boolean;
    },
    requestId: string
  ): Promise<
    Result<{
      output: string;
      usedToday?: number;
      sources?: { fileId: string; fileName: string; section?: string }[];
    }>
  >;
  listStudentThreads(
    courseId?: string
  ): Promise<Result<{ threads: StudentStudioThreadSummary[] }>>;
  createStudentThread(
    payload: { courseId: string; title?: string; mode?: StudentStudioMode },
    requestId: string
  ): Promise<Result<{ thread: StudentStudioThreadDetail }>>;
  getStudentThread(
    threadId: string
  ): Promise<Result<{ thread: StudentStudioThreadDetail }>>;
  updateStudentThread(
    threadId: string,
    patch: { title?: string; mode?: StudentStudioMode },
    requestId: string
  ): Promise<Result<{ thread: StudentStudioThreadSummary }>>;
  deleteStudentThread(
    threadId: string,
    requestId: string
  ): Promise<Result<{ deleted: boolean; threadId: string }>>;
  studentStudioChat(
    payload: {
      threadId?: string;
      courseId: string;
      message: string;
      mode: StudentStudioMode;
      language?: LanguageCode;
    },
    requestId: string,
    signal?: AbortSignal
  ): Promise<
    Result<{
      thread: StudentStudioThreadSummary;
      userMessage: StudentStudioTurn;
      aiMessage: StudentStudioTurn;
      usedToday?: number;
    }>
  >;
  quickPractice(
    payload: QuickPracticeRequest,
    requestId: string,
    signal?: AbortSignal
  ): Promise<Result<QuickPracticeResponse>>;
  updateRecommendationStatus(
    recId: string,
    status: AIRecommendation['status'],
    requestId: string
  ): Promise<Result<{ id: string; status: AIRecommendation['status'] }>>;
  launchAgentTask(
    courseId: string,
    payload: { title: string; summary: string },
    requestId: string
  ): Promise<Result<{ task: AgentTask }>>;
  updateAgentTaskStatus(
    taskId: string,
    status: AgentTask['status'],
    requestId: string
  ): Promise<Result<{ id: string; status: AgentTask['status'] }>>;
}

export interface AnalyticsApi {
  getCourseAnalytics(courseId: string): Promise<Result<CourseAnalyticsPayload>>;
  exportResearchCsv(courseId: string): Promise<Result<string>>;
}

export interface AuditApi {
  list(params?: PageParams): Promise<Result<PageResult<AuditEntry> & { logs: AuditEntry[] }>>;
  listForCourse(
    courseId: string,
    params?: PageParams
  ): Promise<Result<PageResult<AuditEntry> & { logs: AuditEntry[] }>>;
  log(
    entry: {
      category: AuditCategory;
      action: string;
      target: string;
      details: string;
    },
    requestId: string
  ): Promise<Result<{ ok: boolean }>>;
}

export interface AcademicTermInput {
  name: string;
  academicYear: string;
  semester: AcademicSemester;
  startDate: string;
  endDate: string;
  teachingWeeks?: number;
  isCurrent?: boolean;
}

export interface AcademicCalendarEventInput {
  termId?: string | null;
  title: string;
  startDate: string;
  endDate?: string | null;
  category: AcademicCalendarEventCategory;
  examKind?: AcademicExamKind | null;
  blocksTeaching?: boolean;
  sourceLabel?: string | null;
  sourceUrl?: string | null;
  note?: string | null;
}

export interface AcademicCalendarImportTermPreview {
  index: number;
  name: string;
  academicYear: string;
  semester: AcademicSemester | '';
  startDate: string;
  endDate: string;
  teachingWeeks: number;
  status: 'create' | 'match_existing' | 'invalid';
  matchedTermId?: string;
  reason?: string;
}

export interface AcademicCalendarImportRowPreview {
  index: number;
  title: string;
  startDate: string;
  endDate: string | null;
  termLabel?: string | null;
  category?: AcademicCalendarEventCategory;
  examKind?: AcademicExamKind | null;
  blocksTeaching?: boolean;
  status: 'create' | 'skip_duplicate' | 'skip_category' | 'invalid';
  reason?: string;
}

export interface AcademicCalendarImportResult {
  dryRun: boolean;
  summary: {
    total: number;
    willCreate: number;
    willSkipDuplicates: number;
    willSkipCategories: number;
    invalid: number;
  };
  termSummary?: {
    total: number;
    willCreate: number;
    willMatchExisting: number;
    invalid: number;
  };
  termRows?: AcademicCalendarImportTermPreview[];
  rows: AcademicCalendarImportRowPreview[];
  createdTerms?: AcademicTerm[];
  createdEvents: AcademicCalendarEvent[];
}

export interface CloseAcademicTermResult {
  term: AcademicTerm;
  closedEnrollmentCount: number;
  archivedCount: number;
}

export interface AcademicCalendarPdfExtractResult {
  payload: V1CalendarJsonPayload;
  preview: AcademicCalendarImportResult;
  warnings: string[];
  modelUsed: string;
}

export interface AcademicCalendarApi {
  listTerms(): Promise<Result<{ terms: AcademicTerm[] }>>;
  createTerm(input: AcademicTermInput, requestId: string): Promise<Result<{ term: AcademicTerm }>>;
  updateTerm(
    termId: string,
    patch: Partial<AcademicTermInput>,
    requestId: string
  ): Promise<Result<{ term: AcademicTerm }>>;
  setCurrentTerm(termId: string, requestId: string): Promise<Result<{ term: AcademicTerm }>>;
  closeTerm(
    termId: string,
    options: { closeSelfEnrollment: boolean; archiveCourses: boolean },
    requestId: string
  ): Promise<Result<CloseAcademicTermResult>>;
  deleteTerm(termId: string, requestId: string): Promise<Result<{ deleted: boolean; termId: string }>>;
  listEvents(): Promise<Result<{ events: AcademicCalendarEvent[] }>>;
  createEvent(
    input: AcademicCalendarEventInput,
    requestId: string
  ): Promise<Result<{ event: AcademicCalendarEvent }>>;
  updateEvent(
    eventId: string,
    patch: Partial<AcademicCalendarEventInput>,
    requestId: string
  ): Promise<Result<{ event: AcademicCalendarEvent }>>;
  deleteEvent(
    eventId: string,
    requestId: string
  ): Promise<Result<{ deleted: boolean; eventId: string }>>;
  importEvents(
    payload: V1CalendarJsonPayload & { termId?: string | null },
    options: { dryRun: boolean },
    requestId: string
  ): Promise<Result<AcademicCalendarImportResult>>;
  extractFromPdf(
    payload: {
      fileName: string;
      mimeType: string;
      contentBase64: string;
      termId?: string | null;
    },
    requestId: string
  ): Promise<Result<AcademicCalendarPdfExtractResult>>;
  exportEvents(): Promise<Result<V1CalendarJsonPayload>>;
}

export interface LessonPlanUpsertInput extends Partial<LessonPlanSnapshot> {
  changeNote?: string;
}

export interface LessonPlansApi {
  listByCourse(courseId: string): Promise<Result<{ plans: LessonPlan[] }>>;
  getRevisions(
    courseId: string,
    sectionId: string
  ): Promise<Result<{ plan: LessonPlan | null; revisions: LessonPlanRevision[] }>>;
  save(
    courseId: string,
    sectionId: string,
    input: LessonPlanUpsertInput,
    requestId: string
  ): Promise<Result<{ plan: LessonPlan; revision: LessonPlanRevision }>>;
  restoreRevision(
    courseId: string,
    sectionId: string,
    revisionId: string,
    requestId: string
  ): Promise<Result<{ plan: LessonPlan; revision: LessonPlanRevision }>>;
}

export interface StudentLearningProfileInput {
  goals?: string;
  priorExperience?: string;
  confidence?: number;
  preferredExplanationLanguage?: LearningExplanationLanguage;
  supportStyle?: LearningSupportStyle;
  entryCefrLevel?: EntryCefrLevel;
  markOnboardingPrompted?: boolean;
  sharedWithLecturer?: boolean;
}

export interface LearningProfilesApi {
  getMine(): Promise<Result<{ profile: StudentLearningProfile }>>;
  updateMine(
    input: StudentLearningProfileInput,
    requestId: string
  ): Promise<Result<{ profile: StudentLearningProfile }>>;
  listCourseSharingStatuses(
    courseId: string
  ): Promise<Result<{ sharedByStudentId: Record<string, boolean> }>>;
  getStudentProfileForCourse(
    courseId: string,
    studentId: string
  ): Promise<Result<{ shared: boolean; profile: StudentLearningProfile | null }>>;
}

export interface BatchPreGradeApi {
  /** `sectionId`: 'unassigned' or a class id limits the run to that class. Omit for the whole assignment. */
  preview(courseId: string, assignmentId: string, sectionId?: string | null): Promise<Result<BatchAiPreview>>;
  start(
    courseId: string,
    assignmentId: string,
    requestId: string,
    sectionId?: string | null
  ): Promise<Result<{ batch: BatchAiJob; deduplicated: boolean }>>;
  listForAssignment(
    courseId: string,
    assignmentId: string
  ): Promise<Result<{ batches: BatchAiJob[] }>>;
  listAll(): Promise<Result<{ batches: BatchAiJob[] }>>;
  getBatch(batchId: string): Promise<Result<{ batch: BatchAiJob }>>;
  cancelBatch(batchId: string, requestId: string): Promise<Result<{ batch: BatchAiJob }>>;
  retryFailed(
    batchId: string,
    payload: { itemIds?: string[] },
    requestId: string
  ): Promise<Result<{ batch: BatchAiJob; deduplicated: boolean }>>;
  acceptSuggestion(
    submissionId: string,
    requestId: string
  ): Promise<Result<{ submission: Submission }>>;
  discardSuggestion(
    submissionId: string,
    requestId: string
  ): Promise<Result<{ submission: Submission }>>;
  acceptAllHighConfidence(
    courseId: string,
    assignmentId: string,
    requestId: string,
    sectionId?: string | null
  ): Promise<Result<{ acceptedCount: number; skippedCount: number; updatedSubmissions: Submission[] }>>;
  getAdminOverview(): Promise<Result<BatchAiAdminOverview>>;
  updateAdminLimits(
    payload: {
      defaultCourseDailyLimit: number;
      defaultLecturerDailyLimit: number;
      overrides: { scope: 'course' | 'lecturer'; targetId: string; dailyItemLimit: number }[];
    },
    requestId: string
  ): Promise<Result<{ limits: BatchAiLimitsConfig }>>;
}

export interface GradingContextMatrixSaveInput {
  links?: Array<{
    criterionId: string;
    sourceType: ContextSourceType;
    sourceId: string;
    role: ContextLinkRole;
    scope?: ContextMaterialScope | null;
  }>;
  rules?: Array<{
    id?: string;
    ruleType: AssignmentGradingRule['ruleType'];
    criterionId?: string | null;
    enabled: boolean;
    label: string;
    params: AssignmentGradingRule['params'];
  }>;
  lecturerNotes?: GradingLecturerNotes;
  confidenceThresholdOverride?: number | null;
}

export interface GradingContextMatrixApi {
  get(courseId: string, assignmentId: string): Promise<Result<ContextMatrixPayload>>;
  save(
    courseId: string,
    assignmentId: string,
    payload: GradingContextMatrixSaveInput,
    requestId?: string
  ): Promise<Result<ContextMatrixPayload>>;
  propose(
    courseId: string,
    assignmentId: string,
    requestId?: string
  ): Promise<Result<{ payload: ContextMatrixPayload; modelUsed: string; rationale: string }>>;
  approve(
    courseId: string,
    assignmentId: string,
    mode: 'matrix' | 'rubric_only',
    requestId?: string
  ): Promise<Result<ContextMatrixPayload>>;
  listStandards(courseId: string): Promise<Result<{ standards: GradingStandard[] }>>;
  createStandard(
    courseId: string,
    payload: {
      code?: string;
      title: string;
      framework?: string;
      level?: string;
      skill?: string;
      descriptorsText: string;
    },
    requestId?: string
  ): Promise<Result<{ standard: GradingStandard }>>;
  deleteStandard(
    courseId: string,
    standardId: string,
    requestId?: string
  ): Promise<Result<{ deleted: boolean }>>;
  setCourseConfidenceThreshold(
    courseId: string,
    threshold: number,
    requestId?: string
  ): Promise<Result<{ courseId: string; defaultConfidenceThreshold: number }>>;
  getSubmissionTraces(
    submissionId: string
  ): Promise<Result<{ traces: CriterionAiTrace[] }>>;
  reviewCriterionTrace(
    submissionId: string,
    criterionId: string,
    payload: {
      action: 'accept' | 'edit' | 'discard';
      chosenLevel?: string;
      points?: number;
    },
    requestId?: string
  ): Promise<Result<{ trace: CriterionAiTrace; submission: Submission | null }>>;
  getAdminAgreementReport(): Promise<Result<AdminAgreementReport>>;
  getLecturerAgreementReport(courseId?: string): Promise<Result<AdminAgreementReport>>;
}

/** One class (A/B) of a course. Lecturer/admin data only. */
export interface ClassSection {
  id: string;
  name: string;
  sortOrder: number;
  studentCount: number;
  scheduleNote?: string | null;
  meeting?: ClassMeeting | null;
}

export type SectionMeetingUpdateInput =
  | { meeting: null }
  | {
      daysOfWeek: number[];
      startTime: string;
      endTime: string;
      room: string;
    };

export interface CourseSectionsListing {
  sections: ClassSection[];
  unassignedCount: number;
}

export type CourseSectionsMutation = CourseSectionsListing & { section: ClassSection };

export type EnrollStudentStatus = 'enrolled' | 'reactivated' | 'already_enrolled';

/**
 * Classes and roster membership of one course. Error codes arrive in ApiError.code:
 * invalid_name, duplicate_name, section_limit, section_not_empty, section_in_use,
 * not_enrolled (payload.invalidStudentIds), no_account, wrong_section, invalid_nim.
 */
export interface CourseSectionsApi {
  list(courseId: string): Promise<Result<CourseSectionsListing>>;
  create(courseId: string, name: string, requestId: string): Promise<Result<CourseSectionsMutation>>;
  rename(
    courseId: string,
    sectionId: string,
    name: string,
    requestId: string
  ): Promise<Result<CourseSectionsMutation>>;
  setMeeting(
    courseId: string,
    sectionId: string,
    input: SectionMeetingUpdateInput,
    requestId: string
  ): Promise<Result<CourseSectionsMutation>>;
  remove(
    courseId: string,
    sectionId: string,
    requestId: string
  ): Promise<Result<CourseSectionsListing & { ok: boolean }>>;
  /** Moves up to 200 students to a class, or to Unassigned when sectionId is null. */
  assignStudents(
    courseId: string,
    input: { studentIds: string[]; sectionId: string | null },
    requestId: string
  ): Promise<
    Result<CourseSectionsListing & { updated: number; sectionId: string | null; heldScores?: HeldClassScore[] }>
  >;
  /** Brings manual scores that stayed in the previous class along to the new one. */
  moveClassScores(
    courseId: string,
    studentIds: string[],
    requestId: string
  ): Promise<Result<{ moved: number; heldScores: HeldClassScore[] }>>;
  addStudent(
    courseId: string,
    input: { nim: string; sectionId?: string | null },
    requestId: string
  ): Promise<Result<{ status: EnrollStudentStatus; student: AuthUser | null; heldScores?: HeldClassScore[] }>>;
  /** Drops (does not delete) the student from the course. */
  removeStudent(
    courseId: string,
    studentId: string,
    requestId: string
  ): Promise<Result<{ ok: boolean; studentId: string; status: 'dropped' }>>;
}

export interface NotificationsApi {
  list(params?: {
    cursor?: string;
    unreadOnly?: boolean;
    limit?: number;
  }): Promise<Result<import('../../shared/notifications').NotificationListResponse>>;
  markSeen(
    ids: string[],
    requestId?: string
  ): Promise<Result<{ ok: boolean; seenAt: string; unreadCount: number }>>;
  markAllSeen(
    requestId?: string
  ): Promise<Result<{ ok: boolean; seenAt: string; unreadCount: number }>>;
  getPreferences(): Promise<Result<import('../../shared/notifications').NotificationPreferences>>;
  setPreferences(
    input: { emailOnRelease: boolean },
    requestId?: string
  ): Promise<Result<import('../../shared/notifications').NotificationPreferences>>;
}

export interface LarasApi {
  auth: AuthApi;
  admin: AdminApi;
  courses: CoursesApi;
  lessonPlans: LessonPlansApi;
  learningProfiles: LearningProfilesApi;
  roster: RosterApi;
  courseSections: CourseSectionsApi;
  schedule: ScheduleApi;
  academicCalendar: AcademicCalendarApi;
  liveClass: LiveClassApi;
  builder: BuilderApi;
  assignments: AssignmentsApi;
  grading: GradingApi;
  batchPreGrade: BatchPreGradeApi;
  gradingContextMatrix: GradingContextMatrixApi;
  gradebook: GradebookApi;
  files: FilesApi;
  support: SupportApi;
  ai: AiApi;
  analytics: AnalyticsApi;
  audit: AuditApi;
  telemetry: TelemetryApi;
  notifications: NotificationsApi;
}
