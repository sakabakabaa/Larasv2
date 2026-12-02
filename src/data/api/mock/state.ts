import {
  CURRENT_STUDENT_ID,
  INITIAL_AGENT_TASKS,
  INITIAL_ANNOUNCEMENTS,
  INITIAL_ASSIGNMENTS,
  INITIAL_ATTENDANCE,
  INITIAL_COURSES,
  INITIAL_EXAMS,
  INITIAL_FILES,
  INITIAL_FOLDERS,
  INITIAL_LESSONS,
  INITIAL_LIVE_SESSIONS,
  INITIAL_QA_POSTS,
  INITIAL_RECOMMENDATIONS,
  INITIAL_RELEASE_HISTORY,
  INITIAL_SUBMISSIONS,
  STUDENTS,
  TODAY_ISO,
} from '../../seedData';
import { AuthUser, ClassMeeting } from '../../../types/lms';
import { MockFailureMode, getActiveMockMode } from '../config';
import { notifyGlobalApiError } from '../http';
import {
  AIProviderConfig,
  AIFeatureRouting,
  AdminAccessEntry,
  AdminTicketMessageDTO,
  ApiError,
  AuditEntry,
  ChatContact,
  ChatThreadView,
  ErrorEventSource,
  GuestMessage,
  ImpersonationSessionInfo,
  InternalNoteDTO,
  PipelineStatus,
  Result,
  SlaState,
  SupportConversation,
  TicketPriority,
  TicketSource,
  WorkspacePayload,
  err,
  ok,
} from '../types';

export interface MockErrorEventRecord {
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
  aiProviderId: string | null;
  createdAt: string;
}

export interface MockCrmTicketRecord {
  id: string;
  ref: string;
  source: TicketSource;
  status: 'open' | 'held' | 'resolved';
  pipelineStatus: PipelineStatus;
  priority: TicketPriority;
  category: string | null;
  subject: string | null;
  assigneeId: string | null;
  linkedUserId: string | null;
  linkedByAdminId: string | null;
  verifiedBy: string | null;
  slaDueAt: string | null;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  unreadCount: number;
  messages: AdminTicketMessageDTO[];
  internalNotes: InternalNoteDTO[];
  createdAt: string;
  updatedAt: string;
}

export function computeMockSlaState(
  slaDueAt: string | null,
  pipelineStatus: PipelineStatus
): SlaState {
  if (pipelineStatus === 'selesai') return 'ok';
  if (!slaDueAt) return 'ok';
  const remainingMs = Date.parse(slaDueAt) - Date.now();
  if (!Number.isFinite(remainingMs)) return 'ok';
  if (remainingMs <= 0) return 'breached';
  if (remainingMs <= 6 * 3600_000) return 'warning';
  return 'ok';
}

export interface MockOptions {
  mode?: MockFailureMode;
  latencyRangeMs?: [number, number];
  initialSignedIn?: boolean;
}

export const MOCK_ADMIN_PASSWORD = 'admin123';
export const MOCK_STEP_UP_TTL_MS = 5 * 60 * 1000;
export const MOCK_VALID_REVERT_TOKEN = 'mock_revert_token_valid_32chars_01';
export const MOCK_EXPIRED_REVERT_TOKEN = 'mock_revert_token_expired_32ch_02';
export const MOCK_USED_REVERT_TOKEN = 'mock_revert_token_used_32chars_03';

export interface MockRevertTokenRecord {
  token: string;
  targetUserId: string;
  changeKind: 'email' | 'password' | 'deactivate' | 'recovery_reset' | 'recovery_email';
  previousEmail?: string;
  previousStatus?: 'active' | 'deactivated';
  previousMustChangePassword?: boolean;
  previousRecoveryEmail?: string | null;
  previousRecoveryEmailVerified?: boolean;
  adminName: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}

const BYPASS_READONLY_OPERATIONS = new Set([
  'admin.stopImpersonation',
  'admin.upgradeImpersonation',
  'admin.stepUp',
  'auth.logout',
  'auth.revertCredentialPreview',
  'auth.revertCredentialConsume',
  'telemetry.reportClientError',
]);

const BYPASS_EXPIRY_OPERATIONS = new Set([
  'auth.getSession',
  'auth.logout',
  'admin.stopImpersonation',
  'auth.revertCredentialPreview',
  'auth.revertCredentialConsume',
]);

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export const MOCK_ADMIN_USER: AuthUser = {
  id: 'adm-1',
  role: 'admin',
  name: 'Admin LARAS',
  email: 'admin@larasv2.test',
  initials: 'AD',
  language: 'id',
  mustChangePassword: false,
  emailVerified: true,
  recoveryPromptDismissed: true,
  welcomeTourSeen: true,
  status: 'active',
  lastLoginAt: null,
};

export const MOCK_LECTURER_USER: AuthUser = {
  id: 'lec-elena',
  role: 'dosen',
  name: 'Dr. Elena Rostova',
  email: 'elena.rostova@larasv2.test',
  initials: 'ER',
  language: 'id',
  mustChangePassword: false,
  emailVerified: true,
  recoveryEmail: 'elena.backup@larasv2.test',
  recoveryEmailVerified: true,
  recoveryPromptDismissed: true,
  welcomeTourSeen: true,
  status: 'active',
  lastLoginAt: null,
};

export function studentToAuthUser(
  stu: (typeof STUDENTS)[number],
  override?: Partial<AuthUser>
): AuthUser {
  return {
    id: stu.id,
    role: 'mahasiswa',
    name: stu.name,
    email: stu.email,
    nim: stu.nim,
    major: stu.major,
    year: stu.year,
    initials: stu.initials,
    avatarUrl: stu.avatarUrl ?? null,
    language: stu.language,
    mustChangePassword: Boolean(stu.mustChangePassword),
    emailVerified: true,
    recoveryPromptDismissed: true,
    welcomeTourSeen: true,
    status: 'active',
    lastLoginAt: null,
    ...override,
  };
}

export function maskEmailMock(email: string): string {
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0) return '***';
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  return `${local.slice(0, 2)}***@${domain}`;
}

export class MockStore {
  readonly workspace: WorkspacePayload;
  readonly idempotencyCache = new Map<string, Result<unknown>>();
  readonly supportInbox: SupportConversation[] = [];
  readonly crmTickets: MockCrmTicketRecord[] = [];
  readonly guestThreads = new Map<string, { status: string; messages: GuestMessage[] }>();
  readonly chatThreads: ChatThreadView[] = [];
  readonly chatContacts: ChatContact[] = [];
  readonly auditLogs: AuditEntry[] = [];
  readonly errorEvents: MockErrorEventRecord[] = [];
  readonly lecturers: AuthUser[] = [deepClone(MOCK_LECTURER_USER)];
  readonly admins: AuthUser[] = [deepClone(MOCK_ADMIN_USER)];
  readonly studentAccountOverrides = new Map<string, Partial<AuthUser>>();
  readonly adminAccessHistory = new Map<string, AdminAccessEntry[]>();
  readonly revertTokens = new Map<string, MockRevertTokenRecord>();
  /** Class (A/B) sections per course id. */
  readonly courseSections = new Map<
    string,
    { id: string; name: string; sortOrder: number; meeting?: ClassMeeting | null; scheduleNote?: string | null }[]
  >();
  /** `${courseId}:${studentId}` -> section id. Missing = Unassigned. */
  readonly studentSectionByCourse = new Map<string, string>();
  /** `${courseId}:${studentId}` for students dropped from a course. */
  readonly droppedFromCourse = new Set<string>();

  aiProviders: AIProviderConfig[] = [
    {
      id: 'builtin-gemini',
      name: 'Gemini (Server Env)',
      kind: 'gemini-builtin',
      model: 'gemini-2.5-flash',
      isDefault: true,
      active: true,
    },
  ];
  aiDefaultProviderId: string | null = 'builtin-gemini';
  aiRouting: AIFeatureRouting = {
    lecturerAssistant: { providerId: 'builtin-gemini', model: 'gemini-2.5-flash' },
    gradingDraft: { providerId: 'builtin-gemini', model: 'gemini-2.5-flash' },
    rpsAndActivity: { providerId: 'builtin-gemini', model: 'gemini-2.5-flash' },
    studentAssistant: { providerId: 'builtin-gemini', model: 'gemini-2.5-flash' },
    practiceAndQuiz: { providerId: 'builtin-gemini', model: 'gemini-2.5-flash' },
  };

  workspaceClaimed = true;
  currentUser: AuthUser | null;
  actorUser: AuthUser | null = null;
  impersonation: ImpersonationSessionInfo | null = null;
  stepUpVerifiedAtMs: number | null = null;
  stepUpFailCount = 0;
  stepUpLockedUntilMs: number | null = null;
  impersonationEnabled = true;
  mockAdminPassword = MOCK_ADMIN_PASSWORD;
  impersonationExpiredNotice = false;

  readonly todayIso = TODAY_ISO;
  private readonly fixedMode?: MockFailureMode;
  private readonly latencyRangeMs: [number, number];

  constructor(options: MockOptions = {}) {
    this.fixedMode = options.mode;
    this.latencyRangeMs = options.latencyRangeMs ?? [200, 900];
    this.currentUser = options.initialSignedIn === false ? null : deepClone(MOCK_LECTURER_USER);

    this.workspace = {
      courses: deepClone(INITIAL_COURSES),
      lessons: deepClone(INITIAL_LESSONS),
      assignments: deepClone(INITIAL_ASSIGNMENTS),
      submissions: deepClone(INITIAL_SUBMISSIONS),
      releaseHistory: deepClone(INITIAL_RELEASE_HISTORY),
      liveSessions: deepClone(INITIAL_LIVE_SESSIONS),
      attendance: deepClone(INITIAL_ATTENDANCE),
      files: deepClone(INITIAL_FILES),
      folders: deepClone(INITIAL_FOLDERS),
      recommendations: deepClone(INITIAL_RECOMMENDATIONS),
      agentTasks: deepClone(INITIAL_AGENT_TASKS),
      announcements: deepClone(INITIAL_ANNOUNCEMENTS),
      qaPosts: deepClone(INITIAL_QA_POSTS),
      exams: deepClone(INITIAL_EXAMS),
      personalEvents: [],
      academicTerms: [],
      academicCalendarEvents: [],
      gradebookColumns: [],
      gradebookEntries: [],
      students: deepClone(STUDENTS),
      remindedKeys: {},
    };

    const firstStu = this.workspace.students[0];
    if (firstStu) {
      this.supportInbox.push({
        id: 'sup-mock-1',
        nim: firstStu.nim,
        studentId: firstStu.id,
        studentName: firstStu.name,
        status: 'active',
        assignedLecturerId: MOCK_LECTURER_USER.id,
        assignedLecturerName: MOCK_LECTURER_USER.name,
        unreadByLecturer: 1,
        unreadByGuest: 0,
        verifiedBy: MOCK_LECTURER_USER.id,
        updatedAt: new Date().toISOString(),
        messages: [
          {
            id: 'sup-msg-1',
            sender: 'guest',
            senderName: firstStu.name,
            body: 'Halo Bu, saya mengalami kendala saat masuk ke sesi live.',
            createdAt: new Date().toISOString(),
          },
        ],
      });

      this.adminAccessHistory.set(firstStu.id, [
        {
          id: 'acc-seed-stu-1',
          kind: 'impersonation',
          action: 'Started View Impersonation',
          adminName: MOCK_ADMIN_USER.name,
          mode: 'view',
          reason: 'Verifikasi tampilan kelas dan status pengumpulan tugas (TIKET-101)',
          timestamp: new Date(Date.now() - 3 * 3600_000).toISOString(),
        },
      ]);

      this.revertTokens.set(MOCK_VALID_REVERT_TOKEN, {
        token: MOCK_VALID_REVERT_TOKEN,
        targetUserId: firstStu.id,
        changeKind: 'email',
        previousEmail: firstStu.email,
        adminName: MOCK_ADMIN_USER.name,
        createdAt: new Date(Date.now() - 15 * 60_000).toISOString(),
        expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
        usedAt: null,
      });
      this.revertTokens.set(MOCK_EXPIRED_REVERT_TOKEN, {
        token: MOCK_EXPIRED_REVERT_TOKEN,
        targetUserId: firstStu.id,
        changeKind: 'password',
        adminName: MOCK_ADMIN_USER.name,
        createdAt: new Date(Date.now() - 26 * 3600_000).toISOString(),
        expiresAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
        usedAt: null,
      });
      this.revertTokens.set(MOCK_USED_REVERT_TOKEN, {
        token: MOCK_USED_REVERT_TOKEN,
        targetUserId: firstStu.id,
        changeKind: 'deactivate',
        previousStatus: 'active',
        adminName: MOCK_ADMIN_USER.name,
        createdAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
        expiresAt: new Date(Date.now() + 21 * 3600_000).toISOString(),
        usedAt: new Date(Date.now() - 3600_000).toISOString(),
      });
    }

    this.adminAccessHistory.set(MOCK_LECTURER_USER.id, [
      {
        id: 'acc-seed-lec-1',
        kind: 'impersonation',
        action: 'Started View Impersonation',
        adminName: MOCK_ADMIN_USER.name,
        mode: 'view',
        reason: 'Pengecekan konfigurasi materi kelas bersama dosen',
        timestamp: new Date(Date.now() - 6 * 3600_000).toISOString(),
      },
    ]);

    this.chatContacts.push(
      {
        id: MOCK_LECTURER_USER.id,
        name: MOCK_LECTURER_USER.name,
        role: 'dosen',
        initials: MOCK_LECTURER_USER.initials,
      },
      ...this.workspace.students.map((s) => ({
        id: s.id,
        name: s.name,
        role: 'mahasiswa' as const,
        nim: s.nim,
        initials: s.initials,
        major: s.major,
        year: s.year,
      }))
    );

    if (firstStu) {
      this.chatThreads.push({
        id: 'chat-mock-dm-1',
        kind: 'dm',
        title: firstStu.name,
        subtitle: `NIM ${firstStu.nim}`,
        studentId: firstStu.id,
        studentNim: firstStu.nim,
        participantIds: [MOCK_LECTURER_USER.id, firstStu.id],
        updatedAt: 'Just now',
        updatedAtMs: Date.now(),
        unreadCount: 0,
        messages: [],
      });
    }

    const nowMs = Date.now();
    if (firstStu) {
      this.studentAccountOverrides.set(firstStu.id, {
        lastLoginAt: new Date(nowMs - 2 * 24 * 3600_000).toISOString(),
      });
    }
    const thirdStu = this.workspace.students[2];
    if (thirdStu) {
      this.studentAccountOverrides.set(thirdStu.id, {
        lastLoginAt: new Date(nowMs - 14 * 24 * 3600_000).toISOString(),
      });
    }
    const fourthStu = this.workspace.students[3];
    if (fourthStu) {
      this.studentAccountOverrides.set(fourthStu.id, {
        lastLoginAt: new Date(nowMs - 45 * 24 * 3600_000).toISOString(),
      });
    }
    this.lecturers[0].lastLoginAt = new Date(nowMs - 1 * 24 * 3600_000).toISOString();
    this.admins[0].lastLoginAt = new Date(nowMs - 30 * 60_000).toISOString();

    this.crmTickets.push(
      {
        id: 'sup-mock-1',
        ref: 'sup-mock-1',
        source: 'guest',
        status: 'open',
        pipelineStatus: 'baru',
        priority: 'high',
        category: 'akun',
        subject: 'Kendala masuk ke sesi live',
        assigneeId: null,
        linkedUserId: firstStu?.id ?? null,
        linkedByAdminId: null,
        verifiedBy: MOCK_ADMIN_USER.id,
        slaDueAt: new Date(nowMs + 2 * 3600_000).toISOString(),
        firstResponseAt: null,
        resolvedAt: null,
        unreadCount: 1,
        messages: [
          {
            id: 'sup-msg-1',
            senderId: firstStu?.id ?? null,
            senderName: firstStu?.name ?? 'Tamu',
            senderRole: 'guest',
            body: 'Halo Admin, saya mengalami kendala saat masuk ke sesi live dan perlu verifikasi akun.',
            createdAtLabel: 'Baru saja',
            createdAt: new Date(nowMs - 5 * 3600_000).toISOString(),
            actedByAdminId: null,
            actedByAdminName: null,
          },
        ],
        internalNotes: [],
        createdAt: new Date(nowMs - 5 * 3600_000).toISOString(),
        updatedAt: new Date(nowMs - 5 * 3600_000).toISOString(),
      },
      {
        id: 'tik-mock-2',
        ref: 'TIK-102',
        source: 'guest',
        status: 'open',
        pipelineStatus: 'ditangani',
        priority: 'urgent',
        category: 'akun',
        subject: 'Tamu belum terhubung — lupa kata sandi NIM 230610048',
        assigneeId: MOCK_ADMIN_USER.id,
        linkedUserId: null,
        linkedByAdminId: null,
        verifiedBy: null,
        slaDueAt: new Date(nowMs - 90 * 60_000).toISOString(),
        firstResponseAt: new Date(nowMs - 20 * 3600_000).toISOString(),
        resolvedAt: null,
        unreadCount: 1,
        messages: [
          {
            id: 'tik-msg-2a',
            senderId: null,
            senderName: 'Tamu (NIM 230610048)',
            senderRole: 'guest',
            body: 'Saya belum pernah login dan OTP sementara saya kedaluwarsa.',
            createdAtLabel: 'Kemarin',
            createdAt: new Date(nowMs - 26 * 3600_000).toISOString(),
            actedByAdminId: null,
            actedByAdminName: null,
          },
        ],
        internalNotes: [
          {
            id: 'note-mock-1',
            ticketId: 'tik-mock-2',
            authorId: MOCK_ADMIN_USER.id,
            authorName: MOCK_ADMIN_USER.name,
            body: 'Catatan internal admin: cek NIM 230610048 sebelum menerbitkan tautan reset.',
            createdAt: new Date(nowMs - 18 * 3600_000).toISOString(),
          },
        ],
        createdAt: new Date(nowMs - 26 * 3600_000).toISOString(),
        updatedAt: new Date(nowMs - 18 * 3600_000).toISOString(),
      },
      {
        id: 'tik-mock-3',
        ref: 'TIK-103',
        source: 'in_app',
        status: 'open',
        pipelineStatus: 'menunggu_pengguna',
        priority: 'normal',
        category: 'permintaan_roster',
        subject: 'Permintaan aktivasi mahasiswa pindahan DAF-101',
        assigneeId: MOCK_ADMIN_USER.id,
        linkedUserId: MOCK_LECTURER_USER.id,
        linkedByAdminId: null,
        verifiedBy: null,
        slaDueAt: new Date(nowMs + 16 * 3600_000).toISOString(),
        firstResponseAt: new Date(nowMs - 2 * 3600_000).toISOString(),
        resolvedAt: null,
        unreadCount: 0,
        messages: [
          {
            id: 'tik-msg-3a',
            senderId: MOCK_LECTURER_USER.id,
            senderName: MOCK_LECTURER_USER.name,
            senderRole: 'dosen',
            body: 'Mohon bantu aktivasi 2 NIM baru untuk kelas DAF-101.',
            createdAtLabel: '4 jam lalu',
            createdAt: new Date(nowMs - 4 * 3600_000).toISOString(),
            actedByAdminId: null,
            actedByAdminName: null,
          },
          {
            id: 'tik-msg-3b',
            senderId: MOCK_ADMIN_USER.id,
            senderName: MOCK_ADMIN_USER.name,
            senderRole: 'admin',
            body: 'Silakan kirimkan daftar NIM beserta alamat email kampus mahasiswa terkait.',
            createdAtLabel: '2 jam lalu',
            createdAt: new Date(nowMs - 2 * 3600_000).toISOString(),
            actedByAdminId: null,
            actedByAdminName: null,
          },
        ],
        internalNotes: [
          {
            id: 'note-mock-2',
            ticketId: 'tik-mock-3',
            authorId: MOCK_ADMIN_USER.id,
            authorName: MOCK_ADMIN_USER.name,
            body: 'Siap diproses via panel Aktivasi & Roster NIM setelah daftar diterima.',
            createdAt: new Date(nowMs - 2 * 3600_000).toISOString(),
          },
        ],
        createdAt: new Date(nowMs - 4 * 3600_000).toISOString(),
        updatedAt: new Date(nowMs - 2 * 3600_000).toISOString(),
      },
      {
        id: 'tik-mock-4',
        ref: 'TIK-104',
        source: 'in_app',
        status: 'resolved',
        pipelineStatus: 'selesai',
        priority: 'low',
        category: 'masalah_teknis',
        subject: 'Tampilan timer sesi live di browser seluler',
        assigneeId: MOCK_ADMIN_USER.id,
        linkedUserId: firstStu?.id ?? null,
        linkedByAdminId: null,
        verifiedBy: null,
        slaDueAt: new Date(nowMs - 48 * 3600_000).toISOString(),
        firstResponseAt: new Date(nowMs - 70 * 3600_000).toISOString(),
        resolvedAt: new Date(nowMs - 48 * 3600_000).toISOString(),
        unreadCount: 0,
        messages: [
          {
            id: 'tik-msg-4a',
            senderId: firstStu?.id ?? null,
            senderName: firstStu?.name ?? 'Mahasiswa',
            senderRole: 'mahasiswa',
            body: 'Sudah terbaca dengan jelas setelah muat ulang halaman.',
            createdAtLabel: '2 hari lalu',
            createdAt: new Date(nowMs - 72 * 3600_000).toISOString(),
            actedByAdminId: null,
            actedByAdminName: null,
          },
        ],
        internalNotes: [],
        createdAt: new Date(nowMs - 72 * 3600_000).toISOString(),
        updatedAt: new Date(nowMs - 48 * 3600_000).toISOString(),
      }
    );

    this.auditLogs.push(
      {
        id: 'aud-mock-1',
        timestamp: new Date(nowMs - 3600_000).toISOString(),
        category: 'auth',
        actorId: MOCK_LECTURER_USER.id,
        actorName: MOCK_LECTURER_USER.name,
        actorRole: 'dosen',
        action: 'mock_session_init',
        target: 'workspace',
        details: 'Initialized in-memory mock workspace from seedData.',
      },
      {
        id: 'aud-mock-2',
        timestamp: new Date(nowMs - 1800_000).toISOString(),
        category: 'grades',
        actorId: MOCK_LECTURER_USER.id,
        actorName: MOCK_LECTURER_USER.name,
        actorRole: 'dosen',
        action: 'Published Assignment Grades',
        target: 'Woche 2 · Zahlen & Trennbare Verben',
        courseId: 'data-101',
        details: 'Released feedback and grades for data-101.',
      },
      {
        id: 'aud-mock-3',
        timestamp: new Date(nowMs - 900_000).toISOString(),
        category: 'admin',
        actorId: MOCK_ADMIN_USER.id,
        actorName: MOCK_ADMIN_USER.name,
        actorRole: 'admin',
        action: 'Updated AI Model Routing',
        target: 'Global Platform Settings',
        courseId: 'data-101',
        details: 'Configured default AI provider (admin-only visibility).',
      },
      {
        id: 'aud-mock-4',
        timestamp: new Date(nowMs - 600_000).toISOString(),
        category: 'impersonation',
        actorId: MOCK_ADMIN_USER.id,
        actorName: MOCK_ADMIN_USER.name,
        actorRole: 'admin',
        action: 'Started View Impersonation',
        target: firstStu?.name ?? 'Maya Chen',
        targetId: firstStu?.id,
        details: 'Verifikasi tampilan kelas dan status dukungan (TIKET-101).',
        actedByAdminId: MOCK_ADMIN_USER.id,
        actedByAdminName: MOCK_ADMIN_USER.name,
      }
    );

    const secondStu = this.workspace.students[1];
    this.errorEvents.push(
      {
        id: 'err-mock-1',
        source: 'server',
        route: 'ai:generate',
        method: 'AI',
        status: 500,
        requestId: 'req_mock_ai500_01a2b3c4',
        errorCode: 'AI_PROVIDER_FAILURE',
        summary: 'Penyedia Gemini mengembalikan galat layanan sementara (503).',
        occurrences: 3,
        redactedUserId: 'red_lec_elena',
        userRole: 'dosen',
        linkedUserId: MOCK_LECTURER_USER.id,
        linkedTicketId: 'tik-mock-3',
        aiProviderId: 'builtin-gemini',
        createdAt: new Date(nowMs - 26 * 3600_000).toISOString(),
      },
      {
        id: 'err-mock-2',
        source: 'client',
        route: '/admin/pengguna',
        method: 'CLIENT',
        status: 0,
        requestId: 'req_mock_cli_02b3c4d5',
        errorCode: 'UNHANDLEDREJECTION',
        summary: 'Gagal memuat pratinjau ekspor direktori pengguna.',
        occurrences: 2,
        redactedUserId: 'red_adm_1',
        userRole: 'admin',
        linkedUserId: null,
        linkedTicketId: null,
        aiProviderId: null,
        createdAt: new Date(nowMs - 30 * 3600_000).toISOString(),
      },
      {
        id: 'err-mock-3',
        source: 'server',
        route: 'ai:grading',
        method: 'AI',
        status: 502,
        requestId: 'req_mock_aitmo_03c4d5e6',
        errorCode: 'AI_TIMEOUT',
        summary: 'Permintaan draf penilaian AI melebihi batas waktu tunggu.',
        occurrences: 1,
        redactedUserId: secondStu ? `red_${secondStu.id}` : null,
        userRole: secondStu ? 'mahasiswa' : null,
        linkedUserId: secondStu?.id ?? null,
        linkedTicketId: 'tik-mock-2',
        aiProviderId: 'builtin-gemini',
        createdAt: new Date(nowMs - 36 * 3600_000).toISOString(),
      },
      {
        id: 'err-mock-4',
        source: 'client',
        route: '/api/courses/:id',
        method: 'GET',
        status: 500,
        requestId: 'req_mock_4a9b1c2d',
        errorCode: 'HTTP_500',
        summary: 'Gagal mengambil rincian kelas dari server.',
        occurrences: 4,
        redactedUserId: thirdStu ? `red_${thirdStu.id}` : null,
        userRole: thirdStu ? 'mahasiswa' : null,
        linkedUserId: thirdStu?.id ?? null,
        linkedTicketId: null,
        aiProviderId: null,
        createdAt: new Date(nowMs - 48 * 3600_000).toISOString(),
      },
      {
        id: 'err-mock-5',
        source: 'server',
        route: '/api/support/threads/:id',
        method: 'GET',
        status: 404,
        requestId: 'req_mock_5e7f8a9b',
        errorCode: 'NOT_FOUND',
        summary: 'Utas dukungan yang diminta tidak ditemukan.',
        occurrences: 1,
        redactedUserId: null,
        userRole: null,
        linkedUserId: null,
        linkedTicketId: null,
        aiProviderId: null,
        createdAt: new Date(nowMs - 60 * 3600_000).toISOString(),
      }
    );
  }

  getMockUserCourses(userId: string): Array<{ courseId: string; code: string; name: string; status: string }> {
    const out: Array<{ courseId: string; code: string; name: string; status: string }> = [];
    const user = this.findAnyUserById(userId);
    if (!user) return out;
    if (user.role === 'dosen') {
      for (const c of this.workspace.courses) {
        if (c.instructor === user.name || user.id === MOCK_LECTURER_USER.id) {
          if (user.id === MOCK_LECTURER_USER.id && c.instructor !== user.name) continue;
          out.push({ courseId: c.id, code: c.code, name: c.title, status: 'instructor' });
        }
      }
      return out;
    }
    if (user.role === 'mahasiswa') {
      for (const c of this.workspace.courses) {
        out.push({ courseId: c.id, code: c.code, name: c.title, status: 'active' });
      }
    }
    return out;
  }

  findUsersForTicketLink(input: { userId?: string; nim?: string; email?: string }): AuthUser[] {
    const cleanId = input.userId?.trim();
    const cleanNim = input.nim?.trim().toLowerCase();
    const cleanEmail = input.email?.trim().toLowerCase();
    if (!cleanId && !cleanNim && !cleanEmail) return [];
    return this.getAllDirectoryUsers().filter((u) => {
      if (cleanId && u.id === cleanId) return true;
      if (cleanNim && u.nim?.toLowerCase() === cleanNim) return true;
      if (cleanEmail && u.email.toLowerCase() === cleanEmail) return true;
      return false;
    });
  }

  getAllDirectoryUsers(): AuthUser[] {
    const stuUsers = this.workspace.students.map((s) =>
      studentToAuthUser(s, this.studentAccountOverrides.get(s.id))
    );
    return [...stuUsers, ...this.lecturers.map((l) => ({ ...l })), ...this.admins.map((a) => ({ ...a }))];
  }

  findAnyUserById(userId: string): AuthUser | null {
    const adm = this.admins.find((a) => a.id === userId);
    if (adm) return { ...adm };
    const lec = this.lecturers.find((l) => l.id === userId);
    if (lec) return { ...lec };
    const stu = this.workspace.students.find((s) => s.id === userId);
    if (stu) return studentToAuthUser(stu, this.studentAccountOverrides.get(stu.id));
    return null;
  }

  updateAnyUser(userId: string, patch: Partial<AuthUser>): AuthUser | null {
    const syncContact = (next: AuthUser) => {
      const contact = this.chatContacts.find((c) => c.id === userId);
      if (contact) {
        contact.name = next.name;
        if (patch.avatarUrl !== undefined) {
          contact.avatarUrl = next.avatarUrl ?? null;
        }
      }
    };
    const adm = this.admins.find((a) => a.id === userId);
    if (adm) {
      Object.assign(adm, patch);
      syncContact(adm);
      return { ...adm };
    }
    const lec = this.lecturers.find((l) => l.id === userId);
    if (lec) {
      Object.assign(lec, patch);
      syncContact(lec);
      return { ...lec };
    }
    const stu = this.workspace.students.find((s) => s.id === userId);
    if (stu) {
      if (patch.name !== undefined) stu.name = patch.name;
      if (patch.email !== undefined) stu.email = patch.email;
      if (patch.language !== undefined) stu.language = patch.language;
      if (patch.mustChangePassword !== undefined) stu.mustChangePassword = patch.mustChangePassword;
      if (patch.avatarUrl !== undefined) stu.avatarUrl = patch.avatarUrl;
      const existing = this.studentAccountOverrides.get(stu.id) ?? {};
      this.studentAccountOverrides.set(stu.id, { ...existing, ...patch });
      const mapped = studentToAuthUser(stu, this.studentAccountOverrides.get(stu.id));
      syncContact(mapped);
      return mapped;
    }
    return null;
  }

  appendAdminAccessEntry(userId: string, entry: AdminAccessEntry): void {
    const current = this.adminAccessHistory.get(userId) ?? [];
    this.adminAccessHistory.set(userId, [entry, ...current]);
  }

  getStepUpActiveUntil(): string | null {
    if (this.stepUpVerifiedAtMs === null) return null;
    const expiresMs = this.stepUpVerifiedAtMs + MOCK_STEP_UP_TTL_MS;
    if (Date.now() >= expiresMs) return null;
    return new Date(expiresMs).toISOString();
  }

  hasRecentStepUp(): boolean {
    return this.getStepUpActiveUntil() !== null;
  }

  assertRecentStepUp(): void {
    if (!this.hasRecentStepUp()) {
      throw new ApiError({
        code: 'STEP_UP_REQUIRED',
        status: 403,
        message: 'Verifikasi ulang kata sandi administrator diperlukan.',
      });
    }
  }

  assertActorAdmin(): AuthUser {
    const actor = this.actorUser ?? this.currentUser;
    if (!actor) {
      throw new ApiError({ code: 'UNAUTHORIZED', status: 401, message: 'Sign in required.' });
    }
    if (actor.role !== 'admin') {
      throw new ApiError({
        code: 'FORBIDDEN',
        status: 403,
        message: 'Administrator access required.',
      });
    }
    return actor;
  }

  assertAdmin(): void {
    if (!this.currentUser) {
      throw new ApiError({ code: 'UNAUTHORIZED', status: 401, message: 'Sign in required.' });
    }
    if (this.currentUser.role !== 'admin') {
      throw new ApiError({
        code: 'FORBIDDEN',
        status: 403,
        message: 'Administrator access required.',
      });
    }
  }

  assertDosen(): void {
    if (!this.currentUser) {
      throw new ApiError({ code: 'UNAUTHORIZED', status: 401, message: 'Sign in required.' });
    }
    if (this.currentUser.role !== 'dosen') {
      throw new ApiError({
        code: 'FORBIDDEN',
        status: 403,
        message: 'Lecturer access required.',
      });
    }
  }

  assertAcademic(): void {
    if (!this.currentUser) {
      throw new ApiError({ code: 'UNAUTHORIZED', status: 401, message: 'Sign in required.' });
    }
    if (this.currentUser.role !== 'dosen' && this.currentUser.role !== 'mahasiswa') {
      throw new ApiError({
        code: 'FORBIDDEN',
        status: 403,
        message: 'Course participant access required.',
      });
    }
  }

  expireImpersonationIfNeeded(): boolean {
    if (!this.impersonation) return false;
    if (Date.now() < Date.parse(this.impersonation.expiresAt)) return false;
    if (this.actorUser) {
      this.currentUser = { ...this.actorUser };
    }
    this.actorUser = null;
    this.impersonation = null;
    this.impersonationExpiredNotice = true;
    return true;
  }

  checkImpersonationGuards(isMutation: boolean, operation: string): ApiError | null {
    if (this.impersonation && !BYPASS_EXPIRY_OPERATIONS.has(operation)) {
      if (this.expireImpersonationIfNeeded()) {
        return new ApiError({
          code: 'IMPERSONATION_EXPIRED',
          status: 409,
          message: 'Sesi penyamaran berakhir.',
        });
      }
    }
    if (
      isMutation &&
      this.impersonation?.active &&
      this.impersonation.mode === 'view' &&
      !BYPASS_READONLY_OPERATIONS.has(operation)
    ) {
      return new ApiError({
        code: 'IMPERSONATION_READ_ONLY',
        status: 403,
        message: 'Mode Lihat: perubahan tidak diizinkan.',
      });
    }
    return null;
  }

  getMode(): MockFailureMode {
    return this.fixedMode ?? getActiveMockMode();
  }

  isEmptyMode(): boolean {
    return this.getMode() === 'empty';
  }

  async simulateLatency(): Promise<void> {
    const mode = this.getMode();
    const [minMs, maxMs] = this.latencyRangeMs;
    const base =
      maxMs > minMs ? minMs + Math.floor(Math.random() * (maxMs - minMs + 1)) : minMs;
    const extra = mode === 'slow' ? Math.max(1500, base + 1200) : base;
    if (extra > 0) {
      await new Promise((resolve) => setTimeout(resolve, extra));
    }
  }

  checkFailureMode(options: {
    requiresAuth?: boolean;
    isMutation?: boolean;
    conflictPayload?: unknown;
  }): ApiError | null {
    const mode = this.getMode();
    if (mode === 'offline') {
      return new ApiError({
        code: 'OFFLINE',
        status: 0,
        message: 'Perangkat sedang offline (simulasi ?mock=offline).',
      });
    }
    if (mode === 'error') {
      return new ApiError({
        code: 'SERVER_ERROR',
        status: 500,
        message: 'Terjadi kesalahan server sementara (simulasi ?mock=error).',
      });
    }
    if (mode === 'expired' && options.requiresAuth !== false) {
      return new ApiError({
        code: 'UNAUTHORIZED',
        status: 401,
        message: 'Sesi Anda telah berakhir (simulasi ?mock=expired). Silakan masuk kembali.',
      });
    }
    if (mode === 'forbidden' && options.requiresAuth !== false) {
      return new ApiError({
        code: 'FORBIDDEN',
        status: 403,
        message: 'Anda tidak memiliki izin untuk mengakses data ini.',
      });
    }
    if (mode === 'not_found' && options.requiresAuth !== false) {
      return new ApiError({
        code: 'NOT_FOUND',
        status: 404,
        message: 'Data yang diminta tidak ditemukan.',
      });
    }
    if (mode === 'rate_limit') {
      return new ApiError({
        code: 'RATE_LIMITED',
        status: 429,
        retryAfterMs: 5000,
        message: 'Terlalu banyak permintaan. Tunggu sebentar sebelum mencoba lagi.',
      });
    }
    if (mode === 'conflict' && options.isMutation) {
      return new ApiError({
        code: 'CONFLICT',
        status: 409,
        message: 'Perubahan berkonflik dengan versi terbaru di server (simulasi ?mock=conflict).',
        payload: options.conflictPayload,
      });
    }
    return null;
  }

  async runQuery<T>(
    fn: () => T | Promise<T>,
    options: { requiresAuth?: boolean; operation?: string } = {}
  ): Promise<Result<T>> {
    await this.simulateLatency();
    const impErr = this.checkImpersonationGuards(false, options.operation ?? 'query');
    if (impErr) {
      notifyGlobalApiError(impErr);
      return err(impErr);
    }
    const failure = this.checkFailureMode({
      requiresAuth: options.requiresAuth,
      isMutation: false,
    });
    if (failure) {
      notifyGlobalApiError(failure);
      return err(failure);
    }
    try {
      return ok(await fn());
    } catch (error) {
      const apiErr =
        error instanceof ApiError
          ? error
          : new ApiError({
              code: 'SERVER_ERROR',
              status: 500,
              message: error instanceof Error ? error.message : 'Mock query failed.',
            });
      notifyGlobalApiError(apiErr);
      return err(apiErr);
    }
  }

  async runMutation<T>(
    operation: string,
    requestId: string,
    fn: () => T | Promise<T>,
    options: { requiresAuth?: boolean; conflictPayload?: unknown } = {}
  ): Promise<Result<T>> {
    const actorKey = this.currentUser?.id ?? 'anon';
    const cacheKey = `${actorKey}:${operation}:${requestId}`;
    const existing = this.idempotencyCache.get(cacheKey);
    if (existing) {
      await this.simulateLatency();
      return existing as Result<T>;
    }

    await this.simulateLatency();
    const impErr = this.checkImpersonationGuards(true, operation);
    if (impErr) {
      notifyGlobalApiError(impErr);
      return err(impErr);
    }
    const failure = this.checkFailureMode({
      requiresAuth: options.requiresAuth,
      isMutation: true,
      conflictPayload: options.conflictPayload,
    });
    if (failure) {
      notifyGlobalApiError(failure);
      return err(failure);
    }

    try {
      const value = await fn();
      const result = ok(value);
      this.idempotencyCache.set(cacheKey, result);
      return result;
    } catch (error) {
      const apiErr =
        error instanceof ApiError
          ? error
          : new ApiError({
              code: 'SERVER_ERROR',
              status: 500,
              message: error instanceof Error ? error.message : 'Mock mutation failed.',
            });
      notifyGlobalApiError(apiErr);
      return err(apiErr);
    }
  }
}
