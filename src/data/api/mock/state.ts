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
import { AuthUser } from '../../../types/lms';
import { MockFailureMode, getActiveMockMode } from '../config';
import { notifyGlobalApiError } from '../http';
import {
  AIProviderConfig,
  AIFeatureRouting,
  AdminAccessEntry,
  ApiError,
  AuditEntry,
  ChatContact,
  ChatThreadView,
  GuestMessage,
  ImpersonationSessionInfo,
  Result,
  SupportConversation,
  WorkspacePayload,
  err,
  ok,
} from '../types';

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
  readonly guestThreads = new Map<string, { status: string; messages: GuestMessage[] }>();
  readonly chatThreads: ChatThreadView[] = [];
  readonly chatContacts: ChatContact[] = [];
  readonly auditLogs: AuditEntry[] = [];
  readonly lecturers: AuthUser[] = [deepClone(MOCK_LECTURER_USER)];
  readonly admins: AuthUser[] = [deepClone(MOCK_ADMIN_USER)];
  readonly studentAccountOverrides = new Map<string, Partial<AuthUser>>();
  readonly adminAccessHistory = new Map<string, AdminAccessEntry[]>();
  readonly revertTokens = new Map<string, MockRevertTokenRecord>();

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

    this.auditLogs.push(
      {
        id: 'aud-mock-1',
        timestamp: new Date().toISOString(),
        category: 'auth',
        actorName: MOCK_LECTURER_USER.name,
        actorRole: 'dosen',
        action: 'mock_session_init',
        target: 'workspace',
        details: 'Initialized in-memory mock workspace from seedData.',
      },
      {
        id: 'aud-mock-2',
        timestamp: new Date().toISOString(),
        category: 'grades',
        actorName: MOCK_LECTURER_USER.name,
        actorRole: 'dosen',
        action: 'Published Assignment Grades',
        target: 'Week 2 · Linear Regression',
        courseId: 'data-101',
        details: 'Released feedback and grades for data-101.',
      },
      {
        id: 'aud-mock-3',
        timestamp: new Date().toISOString(),
        category: 'admin',
        actorName: MOCK_ADMIN_USER.name,
        actorRole: 'admin',
        action: 'Updated AI Model Routing',
        target: 'Global Platform Settings',
        courseId: 'data-101',
        details: 'Configured default AI provider (admin-only visibility).',
      }
    );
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
    const adm = this.admins.find((a) => a.id === userId);
    if (adm) {
      Object.assign(adm, patch);
      return { ...adm };
    }
    const lec = this.lecturers.find((l) => l.id === userId);
    if (lec) {
      Object.assign(lec, patch);
      return { ...lec };
    }
    const stu = this.workspace.students.find((s) => s.id === userId);
    if (stu) {
      if (patch.name !== undefined) stu.name = patch.name;
      if (patch.email !== undefined) stu.email = patch.email;
      if (patch.language !== undefined) stu.language = patch.language;
      if (patch.mustChangePassword !== undefined) stu.mustChangePassword = patch.mustChangePassword;
      const existing = this.studentAccountOverrides.get(stu.id) ?? {};
      this.studentAccountOverrides.set(stu.id, { ...existing, ...patch });
      return studentToAuthUser(stu, this.studentAccountOverrides.get(stu.id));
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
