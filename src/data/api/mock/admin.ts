import { getInitialsFromName, PipelineStatus, SlaState } from '../../../shared/adminCrm';
import { AuthUser } from '../../../types/lms';
import { swrCache } from '../cache';
import { setImpersonationHeaderActive } from '../http';
import {
  AdminApi,
  AdminOverviewAuditEntryDTO,
  AdminTicketDetailDTO,
  AdminTicketSummaryDTO,
  ApiError,
  ErrorEventDTO,
  ErrorSummary24hDTO,
} from '../types';
import {
  computeMockSlaState,
  MOCK_STEP_UP_TTL_MS,
  MockCrmTicketRecord,
  MockErrorEventRecord,
  MockStore,
} from './state';

const NON_CONTENT_AUDIT_CATEGORIES = new Set(['auth', 'roster', 'support', 'admin', 'impersonation']);
const AI_FAILURE_CODES = new Set(['AI_PROVIDER_FAILURE', 'AI_TIMEOUT', 'AI_INVALID_OUTPUT']);

function isAiFailureRecord(e: MockErrorEventRecord): boolean {
  return (
    e.route.startsWith('ai:') ||
    e.aiProviderId !== null ||
    (e.errorCode !== null && AI_FAILURE_CODES.has(e.errorCode))
  );
}

function toErrorEventDTO(store: MockStore, e: MockErrorEventRecord): ErrorEventDTO {
  const ticket = e.linkedTicketId
    ? store.crmTickets.find((t) => t.id === e.linkedTicketId) ?? null
    : null;
  return {
    id: e.id,
    source: e.source,
    route: e.route,
    method: e.method,
    status: e.status,
    requestId: e.requestId,
    errorCode: e.errorCode,
    summary: e.summary,
    occurrences: e.occurrences,
    redactedUserId: e.redactedUserId,
    userRole: e.userRole,
    linkedUserId: e.linkedUserId,
    linkedTicketId: e.linkedTicketId,
    linkedTicketRef: ticket?.ref ?? null,
    aiProviderId: e.aiProviderId,
    createdAt: e.createdAt,
  };
}

function computeMockErrorSummary24h(store: MockStore): ErrorSummary24hDTO {
  if (store.isEmptyMode()) {
    return {
      last24h: 0,
      serverLast24h: 0,
      clientLast24h: 0,
      aiFailuresLast24h: 0,
      topRoutes: [],
    };
  }
  const sinceMs = Date.now() - 24 * 3600_000;
  let last24h = 0;
  let serverLast24h = 0;
  let clientLast24h = 0;
  let aiFailuresLast24h = 0;
  const routeCounts = new Map<string, number>();

  for (const e of store.errorEvents) {
    const ts = Date.parse(e.createdAt);
    if (!Number.isFinite(ts) || ts < sinceMs) continue;
    last24h += e.occurrences;
    if (e.source === 'server') serverLast24h += e.occurrences;
    else clientLast24h += e.occurrences;
    if (isAiFailureRecord(e)) aiFailuresLast24h += e.occurrences;
    routeCounts.set(e.route, (routeCounts.get(e.route) ?? 0) + e.occurrences);
  }

  const topRoutes = Array.from(routeCounts.entries())
    .map(([route, count]) => ({ route, count }))
    .sort((a, b) => b.count - a.count || a.route.localeCompare(b.route))
    .slice(0, 5);

  return {
    last24h,
    serverLast24h,
    clientLast24h,
    aiFailuresLast24h,
    topRoutes,
  };
}

function toTicketSummaryDTO(store: MockStore, t: MockCrmTicketRecord): AdminTicketSummaryDTO {
  const assigneeUser = t.assigneeId ? store.findAnyUserById(t.assigneeId) : null;
  const linked = t.linkedUserId ? store.findAnyUserById(t.linkedUserId) : null;
  const lastMsg = t.messages[t.messages.length - 1] ?? null;
  return {
    id: t.id,
    ref: t.ref,
    source: t.source,
    status: t.status,
    pipelineStatus: t.pipelineStatus,
    priority: t.priority,
    category: t.category,
    subject: t.subject,
    assigneeId: t.assigneeId,
    assignee: assigneeUser
      ? { id: assigneeUser.id, name: assigneeUser.name, email: assigneeUser.email }
      : null,
    linkedUserId: t.linkedUserId,
    linkedUser: linked
      ? {
          id: linked.id,
          name: linked.name,
          email: linked.email,
          role: linked.role,
          nim: linked.nim ?? null,
          program: linked.major ?? null,
        }
      : null,
    linkedByAdminId: t.linkedByAdminId,
    slaDueAt: t.slaDueAt,
    slaState: computeMockSlaState(t.slaDueAt, t.pipelineStatus),
    firstResponseAt: t.firstResponseAt,
    resolvedAt: t.resolvedAt,
    unreadCount: t.unreadCount,
    messageCount: t.messages.length,
    noteCount: t.internalNotes.length,
    lastMessagePreview: lastMsg ? lastMsg.body.slice(0, 140) : null,
    lastMessageAt: lastMsg ? lastMsg.createdAt : null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

function toTicketDetailDTO(store: MockStore, t: MockCrmTicketRecord): AdminTicketDetailDTO {
  const linkedErrors = store.errorEvents
    .filter((e) => e.linkedTicketId === t.id)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 20)
    .map((e) => ({
      id: e.id,
      createdAt: e.createdAt,
      route: e.route,
      status: e.status,
    }));

  return {
    ...toTicketSummaryDTO(store, t),
    verifiedBy: t.verifiedBy,
    messages: JSON.parse(JSON.stringify(t.messages)),
    internalNotes: JSON.parse(JSON.stringify(t.internalNotes)),
    linkedErrors,
  };
}

function toOverviewAuditEntry(a: import('../types').AuditEntry): AdminOverviewAuditEntryDTO {
  return {
    id: a.id,
    category: a.category,
    actorId: a.actorId ?? null,
    actorName: a.actorName,
    actorRole: a.actorRole,
    action: a.action,
    target: a.target,
    targetId: a.targetId ?? null,
    details: a.details,
    actedByAdminId: a.actedByAdminId ?? null,
    actedByAdminName: a.actedByAdminName ?? null,
    timestamp: a.timestamp,
  };
}

function validateReason(reason: unknown): string {
  const clean = typeof reason === 'string' ? reason.trim() : '';
  if (clean.length < 5 || clean.length > 500) {
    throw new ApiError({
      code: 'INVALID_REASON',
      status: 400,
      message: 'Alasan wajib diisi minimal 5 karakter (maksimal 500 karakter).',
    });
  }
  return clean;
}

function verifyPasswordStepUp(store: MockStore, password: string): number {
  const now = Date.now();
  if (store.stepUpLockedUntilMs && now < store.stepUpLockedUntilMs) {
    const retryAfterSeconds = Math.max(1, Math.ceil((store.stepUpLockedUntilMs - now) / 1000));
    throw new ApiError({
      code: 'STEP_UP_RATE_LIMITED',
      status: 429,
      retryAfterMs: retryAfterSeconds * 1000,
      message: `Terlalu banyak percobaan verifikasi kata sandi. Coba lagi dalam ${retryAfterSeconds} detik.`,
    });
  }
  if (!password) {
    throw new ApiError({
      code: 'PASSWORD_REQUIRED',
      status: 400,
      message: 'Kata sandi administrator wajib diisi.',
    });
  }
  if (password !== store.mockAdminPassword) {
    store.stepUpFailCount += 1;
    if (store.stepUpFailCount >= 10) {
      store.stepUpLockedUntilMs = now + 15 * 60 * 1000;
      throw new ApiError({
        code: 'STEP_UP_RATE_LIMITED',
        status: 429,
        retryAfterMs: 15 * 60 * 1000,
        message: 'Terlalu banyak percobaan verifikasi kata sandi. Coba lagi nanti.',
      });
    }
    throw new ApiError({
      code: 'INVALID_PASSWORD',
      status: 401,
      message: 'Kata sandi administrator tidak sesuai.',
    });
  }
  store.stepUpFailCount = 0;
  store.stepUpLockedUntilMs = null;
  store.stepUpVerifiedAtMs = now;
  return now;
}

function makeMockRevertToken(prefix: string): string {
  const raw = `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 18)}`;
  return raw.padEnd(36, '0').slice(0, 48).replace(/[^A-Za-z0-9_-]/g, '_');
}

export function createMockAdminApi(store: MockStore): AdminApi {
  return {
    stepUp(password, requestId) {
      return store.runMutation('admin.stepUp', requestId, () => {
        store.assertActorAdmin();
        const verifiedAt = verifyPasswordStepUp(store, password);
        return {
          ok: true as const,
          stepUpVerifiedAt: new Date(verifiedAt).toISOString(),
          stepUpExpiresAt: new Date(verifiedAt + MOCK_STEP_UP_TTL_MS).toISOString(),
        };
      });
    },

    startImpersonation(input, requestId) {
      return store.runMutation('admin.startImpersonation', requestId, () => {
        store.assertAdmin();
        const actor = store.assertActorAdmin();
        if (!store.impersonationEnabled) {
          throw new ApiError({
            code: 'IMPERSONATION_DISABLED',
            status: 403,
            message: 'Fitur penyamaran sedang dinonaktifkan.',
          });
        }
        if (store.impersonation?.active) {
          throw new ApiError({
            code: 'IMPERSONATION_ALREADY_ACTIVE',
            status: 409,
            message: 'Sesi penyamaran sudah aktif.',
          });
        }
        const target = store.findAnyUserById(input.userId);
        if (!target) {
          throw new ApiError({
            code: 'TARGET_NOT_FOUND',
            status: 404,
            message: 'Akun pengguna target tidak ditemukan.',
          });
        }
        if (target.id === actor.id) {
          throw new ApiError({
            code: 'CANNOT_IMPERSONATE_SELF',
            status: 403,
            message: 'Tidak dapat menyamar sebagai diri sendiri.',
          });
        }
        if (target.role === 'admin') {
          throw new ApiError({
            code: 'CANNOT_IMPERSONATE_ADMIN',
            status: 403,
            message: 'Akun administrator lain tidak dapat disamar.',
          });
        }
        if (target.status === 'deactivated' && !input.confirmDeactivated) {
          throw new ApiError({
            code: 'TARGET_DEACTIVATED',
            status: 403,
            message: 'Akun pengguna sedang dinonaktifkan. Konfirmasi untuk melanjutkan.',
          });
        }

        const cleanReason = validateReason(input.reason);
        const mode: 'view' | 'full' = input.mode === 'full' ? 'full' : 'view';
        if (mode === 'full') {
          if (input.adminPassword !== undefined) {
            verifyPasswordStepUp(store, input.adminPassword);
          } else {
            store.assertRecentStepUp();
          }
        }

        const defaultTtl = mode === 'full' ? 15 : 30;
        const maxTtl = mode === 'full' ? 30 : 60;
        const ttlMinutes = Math.min(
          maxTtl,
          Math.max(1, Math.round(input.ttlMinutes ?? defaultTtl))
        );
        const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
        const ticketRef = input.ticketRef?.trim() ? input.ticketRef.trim().slice(0, 120) : null;

        store.actorUser = { ...actor };
        store.currentUser = { ...target };
        store.impersonationExpiredNotice = false;
        store.impersonation = {
          active: true,
          mode,
          expiresAt,
          reason: cleanReason,
          ticketRef,
          actor: { id: actor.id, name: actor.name },
        };

        store.appendAdminAccessEntry(target.id, {
          id: `acc-${Date.now().toString(36)}`,
          kind: 'impersonation',
          action:
            mode === 'full' ? 'Started Full Impersonation' : 'Started View Impersonation',
          adminName: actor.name,
          mode,
          reason: cleanReason,
          timestamp: new Date().toISOString(),
        });

        swrCache.clear();
        setImpersonationHeaderActive(true);

        return {
          ok: true as const,
          user: { ...target },
          actor: { ...actor },
          impersonation: { ...store.impersonation },
        };
      });
    },

    upgradeImpersonation(input, requestId) {
      return store.runMutation('admin.upgradeImpersonation', requestId, () => {
        const actor = store.assertActorAdmin();
        if (!store.impersonationEnabled) {
          throw new ApiError({
            code: 'IMPERSONATION_DISABLED',
            status: 403,
            message: 'Fitur penyamaran sedang dinonaktifkan.',
          });
        }
        if (!store.impersonation?.active || !store.currentUser) {
          throw new ApiError({
            code: 'IMPERSONATION_NOT_ACTIVE',
            status: 409,
            message: 'Tidak ada sesi penyamaran aktif.',
          });
        }

        const cleanReason = validateReason(input.reason);
        if (input.adminPassword !== undefined) {
          verifyPasswordStepUp(store, input.adminPassword);
        } else {
          store.assertRecentStepUp();
        }

        const ttlMinutes = Math.min(30, Math.max(1, Math.round(input.ttlMinutes ?? 15)));
        const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
        const ticketRef =
          input.ticketRef === undefined
            ? store.impersonation.ticketRef
            : input.ticketRef?.trim()
            ? input.ticketRef.trim().slice(0, 120)
            : null;

        store.impersonation = {
          ...store.impersonation,
          mode: 'full',
          expiresAt,
          reason: cleanReason,
          ticketRef,
        };

        store.appendAdminAccessEntry(store.currentUser.id, {
          id: `acc-${Date.now().toString(36)}`,
          kind: 'impersonation',
          action: 'Upgraded Impersonation to Full',
          adminName: actor.name,
          mode: 'full',
          reason: cleanReason,
          timestamp: new Date().toISOString(),
        });

        swrCache.clear();
        setImpersonationHeaderActive(true);

        return {
          ok: true as const,
          user: { ...store.currentUser },
          actor: { ...actor },
          impersonation: { ...store.impersonation },
        };
      });
    },

    stopImpersonation(_reason, requestId) {
      return store.runMutation('admin.stopImpersonation', requestId, () => {
        const actor = store.assertActorAdmin();
        const prevTargetId = store.impersonation && store.currentUser ? store.currentUser.id : null;
        const prevMode = store.impersonation?.mode ?? null;
        const stopped = Boolean(store.impersonation?.active);

        store.currentUser = { ...actor };
        store.actorUser = null;
        store.impersonation = null;
        store.impersonationExpiredNotice = false;

        swrCache.clear();
        setImpersonationHeaderActive(false);

        return {
          ok: true as const,
          stopped,
          previousTargetUserId: prevTargetId,
          previousMode: prevMode,
          user: { ...actor },
          actor: null,
          impersonation: null,
        };
      });
    },

    changeUserEmail(userId, payload, requestId) {
      return store.runMutation('admin.changeUserEmail', requestId, () => {
        store.assertAdmin();
        const actor = store.assertActorAdmin();
        store.assertRecentStepUp();
        const cleanReason = validateReason(payload.reason);
        const cleanEmail = payload.email.trim().toLowerCase();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          throw new ApiError({
            code: 'INVALID_EMAIL',
            status: 400,
            message: 'Format alamat email tidak valid.',
          });
        }
        const target = store.findAnyUserById(userId);
        if (!target) {
          throw new ApiError({
            code: 'TARGET_NOT_FOUND',
            status: 404,
            message: 'Akun pengguna tidak ditemukan.',
          });
        }
        if (target.role === 'admin' || target.id === actor.id) {
          throw new ApiError({
            code: 'CANNOT_IMPERSONATE_ADMIN',
            status: 403,
            message: 'Aksi ini tidak diizinkan untuk akun administrator.',
          });
        }
        if (target.email.toLowerCase() === cleanEmail) {
          throw new ApiError({
            code: 'EMAIL_UNCHANGED',
            status: 400,
            message: 'Email baru sama dengan email saat ini.',
          });
        }
        const clash = store
          .getAllDirectoryUsers()
          .some((u) => u.id !== target.id && u.email.toLowerCase() === cleanEmail);
        if (clash) {
          throw new ApiError({
            code: 'EMAIL_TAKEN',
            status: 409,
            message: 'Alamat email tersebut sudah digunakan.',
          });
        }
        const prevEmail = target.email;
        const updated = store.updateAnyUser(target.id, { email: cleanEmail })!;
        const token = makeMockRevertToken('rev_email');
        store.revertTokens.set(token, {
          token,
          targetUserId: target.id,
          changeKind: 'email',
          previousEmail: prevEmail,
          adminName: actor.name,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
          usedAt: null,
        });
        store.appendAdminAccessEntry(target.id, {
          id: `acc-${Date.now().toString(36)}`,
          kind: 'credential_change',
          action: 'email',
          adminName: actor.name,
          mode: null,
          reason: cleanReason,
          timestamp: new Date().toISOString(),
          revertedAt: null,
        });
        return { ok: true as const, user: updated, sessionsRevoked: 1 };
      });
    },

    setUserPassword(userId, payload, requestId) {
      return store.runMutation('admin.setUserPassword', requestId, () => {
        store.assertAdmin();
        const actor = store.assertActorAdmin();
        store.assertRecentStepUp();
        const cleanReason = validateReason(payload.reason);
        const target = store.findAnyUserById(userId);
        if (!target) {
          throw new ApiError({
            code: 'TARGET_NOT_FOUND',
            status: 404,
            message: 'Akun pengguna tidak ditemukan.',
          });
        }
        if (target.role === 'admin' || target.id === actor.id) {
          throw new ApiError({
            code: 'CANNOT_IMPERSONATE_ADMIN',
            status: 403,
            message: 'Aksi ini tidak diizinkan untuk akun administrator.',
          });
        }

        let temporaryPassword: string | undefined;
        let mustChange = true;
        if (payload.mode === 'set') {
          if (!payload.password || payload.password.length < 12) {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'Kata sandi baru minimal 12 karakter.',
            });
          }
          mustChange = Boolean(payload.mustChangePassword);
        } else {
          temporaryPassword = `Tmp-${Math.random().toString(36).slice(2, 8).toUpperCase()}9#`;
          mustChange = true;
        }

        const updated = store.updateAnyUser(target.id, { mustChangePassword: mustChange })!;
        const token = makeMockRevertToken('rev_pw');
        store.revertTokens.set(token, {
          token,
          targetUserId: target.id,
          changeKind: 'password',
          previousMustChangePassword: target.mustChangePassword,
          adminName: actor.name,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
          usedAt: null,
        });
        store.appendAdminAccessEntry(target.id, {
          id: `acc-${Date.now().toString(36)}`,
          kind: 'credential_change',
          action: 'password',
          adminName: actor.name,
          mode: null,
          reason: cleanReason,
          timestamp: new Date().toISOString(),
          revertedAt: null,
        });
        return {
          ok: true as const,
          mode: payload.mode,
          ...(temporaryPassword ? { temporaryPassword } : {}),
          mustChangePassword: mustChange,
          sessionsRevoked: 1,
          user: updated,
        };
      });
    },

    deactivateUser(userId, reason, requestId) {
      return store.runMutation('admin.deactivateUser', requestId, () => {
        store.assertAdmin();
        const actor = store.assertActorAdmin();
        store.assertRecentStepUp();
        const cleanReason = validateReason(reason);
        const target = store.findAnyUserById(userId);
        if (!target) {
          throw new ApiError({
            code: 'TARGET_NOT_FOUND',
            status: 404,
            message: 'Akun pengguna tidak ditemukan.',
          });
        }
        if (target.role === 'admin' || target.id === actor.id) {
          throw new ApiError({
            code: 'CANNOT_IMPERSONATE_ADMIN',
            status: 403,
            message: 'Aksi ini tidak diizinkan untuk akun administrator.',
          });
        }

        const updated = store.updateAnyUser(target.id, { status: 'deactivated' })!;
        const token = makeMockRevertToken('rev_deact');
        store.revertTokens.set(token, {
          token,
          targetUserId: target.id,
          changeKind: 'deactivate',
          previousStatus: target.status ?? 'active',
          adminName: actor.name,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
          usedAt: null,
        });
        store.appendAdminAccessEntry(target.id, {
          id: `acc-${Date.now().toString(36)}`,
          kind: 'credential_change',
          action: 'deactivate',
          adminName: actor.name,
          mode: null,
          reason: cleanReason,
          timestamp: new Date().toISOString(),
          revertedAt: null,
        });
        return {
          ok: true as const,
          user: updated,
          sessionsRevoked: 1,
          impersonationsCleared: 0,
        };
      });
    },

    reactivateUser(userId, reason, requestId) {
      return store.runMutation('admin.reactivateUser', requestId, () => {
        store.assertAdmin();
        const actor = store.assertActorAdmin();
        store.assertRecentStepUp();
        const cleanReason = validateReason(reason);
        const target = store.findAnyUserById(userId);
        if (!target) {
          throw new ApiError({
            code: 'TARGET_NOT_FOUND',
            status: 404,
            message: 'Akun pengguna tidak ditemukan.',
          });
        }
        const updated = store.updateAnyUser(target.id, { status: 'active' })!;
        store.appendAdminAccessEntry(target.id, {
          id: `acc-${Date.now().toString(36)}`,
          kind: 'credential_change',
          action: 'reactivate',
          adminName: actor.name,
          mode: null,
          reason: cleanReason,
          timestamp: new Date().toISOString(),
          revertedAt: null,
        });
        return { ok: true as const, user: updated };
      });
    },

    resetUserRecovery(userId, reason, requestId) {
      return store.runMutation('admin.resetUserRecovery', requestId, () => {
        store.assertAdmin();
        const actor = store.assertActorAdmin();
        store.assertRecentStepUp();
        const cleanReason = validateReason(reason);
        const target = store.findAnyUserById(userId);
        if (!target) {
          throw new ApiError({
            code: 'TARGET_NOT_FOUND',
            status: 404,
            message: 'Akun pengguna tidak ditemukan.',
          });
        }
        if (target.role === 'admin' || target.id === actor.id) {
          throw new ApiError({
            code: 'CANNOT_IMPERSONATE_ADMIN',
            status: 403,
            message: 'Aksi ini tidak diizinkan untuk akun administrator.',
          });
        }

        const prevRecovery = target.recoveryEmail ?? null;
        const prevVerified = Boolean(target.recoveryEmailVerified);
        const updated = store.updateAnyUser(target.id, {
          recoveryEmail: undefined,
          recoveryEmailVerified: false,
        })!;
        const token = makeMockRevertToken('rev_recov');
        store.revertTokens.set(token, {
          token,
          targetUserId: target.id,
          changeKind: 'recovery_reset',
          previousRecoveryEmail: prevRecovery,
          previousRecoveryEmailVerified: prevVerified,
          adminName: actor.name,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
          usedAt: null,
        });
        store.appendAdminAccessEntry(target.id, {
          id: `acc-${Date.now().toString(36)}`,
          kind: 'credential_change',
          action: 'recovery_reset',
          adminName: actor.name,
          mode: null,
          reason: cleanReason,
          timestamp: new Date().toISOString(),
          revertedAt: null,
        });
        return { ok: true as const, user: updated };
      });
    },

    getOverview() {
      return store.runQuery(() => {
        store.assertAdmin();
        const empty = store.isEmptyMode();
        const allUsers = store.getAllDirectoryUsers();
        let usersTotal = 0;
        let studentsTotal = 0;
        let lecturersTotal = 0;
        let adminsTotal = 0;
        let notActivated = 0;
        let deactivated = 0;
        for (const u of allUsers) {
          usersTotal += 1;
          if (u.role === 'mahasiswa') studentsTotal += 1;
          else if (u.role === 'dosen') lecturersTotal += 1;
          else if (u.role === 'admin') adminsTotal += 1;
          if (u.status === 'deactivated') deactivated += 1;
          else if (u.mustChangePassword) notActivated += 1;
        }
        const activeTickets = empty
          ? []
          : store.crmTickets.filter((t) => t.pipelineStatus !== 'selesai');
        const waitingCandidates = activeTickets
          .filter((t) => t.pipelineStatus === 'baru' || t.pipelineStatus === 'ditangani')
          .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
        const fallbackCandidates = [...activeTickets].sort(
          (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
        );
        const oldest = waitingCandidates[0] ?? fallbackCandidates[0] ?? null;
        const defaultProvider = store.aiProviders.find(
          (p) => p.active && (p.id === store.aiDefaultProviderId || p.isDefault)
        );
        const recentAudit = empty
          ? []
          : store.auditLogs
              .filter((a) => NON_CONTENT_AUDIT_CATEGORIES.has(a.category))
              .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
              .slice(0, 12)
              .map(toOverviewAuditEntry);

        const errorSummary = computeMockErrorSummary24h(store);
        return {
          openTickets: activeTickets.length,
          oldestWaitingTicket: oldest
            ? {
                ref: oldest.ref,
                ageMinutes: Math.max(
                  0,
                  Math.floor((Date.now() - Date.parse(oldest.createdAt)) / 60_000)
                ),
                subject:
                  oldest.subject ||
                  (oldest.source === 'guest' ? 'Permintaan Bantuan Tamu' : 'Tiket Dukungan'),
              }
            : null,
          unreadMessages: activeTickets.reduce((sum, t) => sum + t.unreadCount, 0),
          usersTotal,
          studentsTotal,
          lecturersTotal,
          adminsTotal,
          notActivated,
          deactivated,
          aiStatus: {
            configured: Boolean(defaultProvider),
            ...(defaultProvider ? { defaultProvider: defaultProvider.name } : {}),
          },
          errors24h: errorSummary.last24h,
          failedAiCalls24h: errorSummary.aiFailuresLast24h,
          recentAudit,
        };
      });
    },

    getSupportSummary() {
      return store.runQuery(() => {
        store.assertAdmin();
        const tickets = store.isEmptyMode() ? [] : store.crmTickets;
        const countsByStatus: Record<PipelineStatus, number> = {
          baru: 0,
          ditangani: 0,
          menunggu_pengguna: 0,
          selesai: 0,
        };
        let breachedSlaCount = 0;
        let warningSlaCount = 0;
        let unreadMessages = 0;
        for (const t of tickets) {
          countsByStatus[t.pipelineStatus] += 1;
          if (t.pipelineStatus !== 'selesai') {
            unreadMessages += t.unreadCount;
            const sla: SlaState = computeMockSlaState(t.slaDueAt, t.pipelineStatus);
            if (sla === 'breached') breachedSlaCount += 1;
            else if (sla === 'warning') warningSlaCount += 1;
          }
        }
        const openTickets =
          countsByStatus.baru + countsByStatus.ditangani + countsByStatus.menunggu_pengguna;
        return {
          openTickets,
          unreadMessages,
          countsByStatus,
          breachedSlaCount,
          warningSlaCount,
        };
      });
    },

    listCourses() {
      return store.runQuery(() => {
        store.assertAdmin();
        return { courses: [] };
      });
    },
    assignCoursesTerm(input, requestId) {
      return store.runMutation('admin.assignCoursesTerm', requestId, () => {
        store.assertAdmin();
        return {
          updatedCount: input.courseIds.length,
          termId: input.termId ?? null,
          courses: [],
        };
      });
    },

    listUsersDirectory(params = {}) {
      return store.runQuery(() => {
        store.assertAdmin();
        if (store.isEmptyMode()) {
          return {
            users: [],
            total: 0,
            page: Math.max(1, params.page ?? 1),
            pageSize: Math.min(100, Math.max(1, params.pageSize ?? 25)),
          };
        }
        const now = Date.now();
        const sevenDaysAgo = now - 7 * 24 * 3600_000;
        const thirtyDaysAgo = now - 30 * 24 * 3600_000;
        const cleanQuery = params.query?.trim().toLowerCase() ?? '';
        const filtered = store
          .getAllDirectoryUsers()
          .filter((u: AuthUser) => {
            if (params.role && u.role !== params.role) return false;
            if (params.status && (u.status ?? 'active') !== params.status) return false;
            if (params.lastLogin) {
              const lastMs = u.lastLoginAt ? Date.parse(u.lastLoginAt) : null;
              if (params.lastLogin === 'never' && lastMs !== null) return false;
              if (params.lastLogin === '7d' && (!lastMs || lastMs <= sevenDaysAgo)) return false;
              if (params.lastLogin === '30d' && (!lastMs || lastMs <= thirtyDaysAgo)) return false;
              if (params.lastLogin === 'older' && (!lastMs || lastMs >= thirtyDaysAgo)) return false;
            }
            if (cleanQuery) {
              const hay = `${u.name} ${u.email} ${u.nim ?? ''} ${u.major ?? ''}`.toLowerCase();
              if (!hay.includes(cleanQuery)) return false;
            }
            if (params.courseId) {
              const courses = store.getMockUserCourses(u.id);
              if (!courses.some((c) => c.courseId === params.courseId)) return false;
            }
            return true;
          })
          .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

        const page = Math.max(1, Math.floor(params.page ?? 1));
        const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 25)));
        const start = (page - 1) * pageSize;
        const slice = filtered.slice(start, start + pageSize);

        return {
          users: slice.map((u) => {
            const courses = store.getMockUserCourses(u.id);
            const openTicketCount = store.crmTickets.filter(
              (t) => t.linkedUserId === u.id && t.pipelineStatus !== 'selesai'
            ).length;
            return {
              id: u.id,
              name: u.name,
              email: u.email,
              avatarUrl: u.avatarUrl ?? null,
              role: u.role,
              nim: u.nim ?? null,
              program: u.major ?? null,
              status: u.status ?? 'active',
              emailVerified: Boolean(u.emailVerified),
              lastLoginAt: u.lastLoginAt ?? null,
              courseCodes: courses.map((c) => c.code).sort(),
              openTicketCount,
              activated: !u.mustChangePassword,
            };
          }),
          total: filtered.length,
          page,
          pageSize,
        };
      });
    },

    getUser360(userId) {
      return store.runQuery(() => {
        store.assertAdmin();
        const u = store.findAnyUserById(userId);
        if (!u) {
          throw new ApiError({
            code: 'NOT_FOUND',
            status: 404,
            message: 'Pengguna tidak ditemukan.',
          });
        }
        const stuMeta = store.workspace.students.find((s) => s.id === u.id);
        const enrolments = store.getMockUserCourses(u.id);
        const openTickets = store.crmTickets
          .filter((t) => t.linkedUserId === u.id && t.pipelineStatus !== 'selesai')
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
          .map((t) => ({
            id: t.id,
            ref: t.ref,
            source: t.source,
            pipelineStatus: t.pipelineStatus,
            priority: t.priority,
            category: t.category,
            subject: t.subject,
            slaDueAt: t.slaDueAt,
            slaState: computeMockSlaState(t.slaDueAt, t.pipelineStatus),
            createdAt: t.createdAt,
            updatedAt: t.updatedAt,
          }));

        const auditTimeline = store.auditLogs
          .filter(
            (a) =>
              NON_CONTENT_AUDIT_CATEGORIES.has(a.category) &&
              (a.actorId === u.id ||
                a.targetId === u.id ||
                a.actedByAdminId === u.id ||
                a.target === u.name)
          )
          .map(toOverviewAuditEntry);

        const accessTimeline = (store.adminAccessHistory.get(u.id) ?? []).map((entry) => ({
          id: entry.id,
          category: entry.kind === 'impersonation' ? 'impersonation' : 'admin',
          actorId: null,
          actorName: entry.adminName,
          actorRole: 'admin',
          action: entry.action,
          target: u.name,
          targetId: u.id,
          details: entry.reason ?? '',
          actedByAdminId: null,
          actedByAdminName: entry.adminName,
          timestamp: entry.timestamp,
        }));

        const timeline = [...auditTimeline, ...accessTimeline]
          .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
          .slice(0, 50);

        const recentErrors = store.errorEvents
          .filter((e) => e.linkedUserId === u.id)
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
          .slice(0, 10)
          .map((e) => ({
            id: e.id,
            createdAt: e.createdAt,
            route: e.route,
            status: e.status,
            errorCode: e.errorCode,
            summary: e.summary,
            source: e.source,
          }));

        return {
          profile: {
            id: u.id,
            name: u.name,
            email: u.email,
            initials: u.initials || getInitialsFromName(u.name),
            avatarUrl: u.avatarUrl ?? null,
            role: u.role,
            nim: u.nim ?? null,
            program: u.major ?? null,
            language: u.language,
            status: u.status ?? 'active',
            createdAt: stuMeta?.activatedAt
              ? new Date(stuMeta.activatedAt).toISOString()
              : new Date(Date.now() - 60 * 24 * 3600_000).toISOString(),
            lastLoginAt: u.lastLoginAt ?? null,
            emailVerified: Boolean(u.emailVerified),
            recoveryEmailVerified: Boolean(u.recoveryEmailVerified),
            mustChangePassword: Boolean(u.mustChangePassword),
            activated: !u.mustChangePassword,
            activatedBy: stuMeta?.activatedBy ?? null,
            activatedAt: stuMeta?.activatedAt ?? null,
            deactivatedBy: null,
            deactivatedAt: null,
          },
          enrolments,
          accountHealth: {
            status: u.status ?? 'active',
            activated: !u.mustChangePassword,
            mustChangePassword: Boolean(u.mustChangePassword),
            emailVerified: Boolean(u.emailVerified),
            recoveryEmailVerified: Boolean(u.recoveryEmailVerified),
            activeSessionCount: u.status === 'deactivated' ? 0 : 1,
            lastLoginAt: u.lastLoginAt ?? null,
          },
          openTickets,
          timeline,
          recentErrors,
        };
      });
    },

    listTickets(params = {}) {
      return store.runQuery(() => {
        store.assertAdmin();
        if (store.isEmptyMode()) {
          return {
            tickets: [],
            total: 0,
            page: Math.max(1, params.page ?? 1),
            pageSize: Math.min(100, Math.max(1, params.pageSize ?? 25)),
            countsByStatus: {
              baru: 0,
              ditangani: 0,
              menunggu_pengguna: 0,
              selesai: 0,
            },
          };
        }
        const cleanQuery = params.query?.trim().toLowerCase() ?? '';
        const baseFiltered = store.crmTickets.filter((t) => {
          if (params.source && t.source !== params.source) return false;
          if (params.assignee === 'unassigned' && t.assigneeId !== null) return false;
          if (params.assignee && params.assignee !== 'unassigned' && t.assigneeId !== params.assignee) {
            return false;
          }
          if (cleanQuery) {
            const linked = t.linkedUserId ? store.findAnyUserById(t.linkedUserId) : null;
            const hay = `${t.ref} ${t.subject ?? ''} ${t.category ?? ''} ${linked?.name ?? ''} ${linked?.nim ?? ''} ${linked?.email ?? ''}`.toLowerCase();
            if (!hay.includes(cleanQuery)) return false;
          }
          return true;
        });

        const countsByStatus: Record<PipelineStatus, number> = {
          baru: 0,
          ditangani: 0,
          menunggu_pengguna: 0,
          selesai: 0,
        };
        for (const t of baseFiltered) {
          countsByStatus[t.pipelineStatus] += 1;
        }

        const statusFiltered = params.status
          ? baseFiltered.filter((t) => t.pipelineStatus === params.status)
          : baseFiltered;

        const sorted = [...statusFiltered].sort(
          (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
        );
        const page = Math.max(1, Math.floor(params.page ?? 1));
        const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 25)));
        const start = (page - 1) * pageSize;
        const slice = sorted.slice(start, start + pageSize);

        return {
          tickets: slice.map((t) => toTicketSummaryDTO(store, t)),
          total: sorted.length,
          page,
          pageSize,
          countsByStatus,
        };
      });
    },

    getTicketDetail(ref) {
      return store.runQuery(() => {
        store.assertAdmin();
        const t = store.crmTickets.find((item) => item.ref === ref || item.id === ref);
        if (!t) {
          throw new ApiError({
            code: 'NOT_FOUND',
            status: 404,
            message: 'Tiket tidak ditemukan.',
          });
        }
        t.unreadCount = 0;
        return { ticket: toTicketDetailDTO(store, t) };
      });
    },

    updateTicket(ref, patch, requestId) {
      return store.runMutation('admin.updateTicket', requestId, () => {
        store.assertAdmin();
        const actor = store.assertActorAdmin();
        const t = store.crmTickets.find((item) => item.ref === ref || item.id === ref);
        if (!t) {
          throw new ApiError({
            code: 'NOT_FOUND',
            status: 404,
            message: 'Tiket tidak ditemukan.',
          });
        }
        if (patch.assigneeId !== undefined) {
          if (patch.assigneeId === null || patch.assigneeId === '') {
            t.assigneeId = null;
          } else {
            const assignee = store.findAnyUserById(patch.assigneeId);
            if (!assignee || assignee.role !== 'admin') {
              throw new ApiError({
                code: 'VALIDATION_ERROR',
                status: 400,
                message: 'Penanggung jawab tiket harus merupakan admin aktif.',
              });
            }
            t.assigneeId = assignee.id;
          }
        }
        if (patch.pipelineStatus !== undefined) {
          t.pipelineStatus = patch.pipelineStatus;
          if (patch.pipelineStatus === 'selesai') {
            t.status = 'resolved';
            t.resolvedAt = t.resolvedAt ?? new Date().toISOString();
          } else {
            t.status = 'open';
            t.resolvedAt = null;
          }
          if (patch.pipelineStatus !== 'baru' && !t.firstResponseAt) {
            t.firstResponseAt = new Date().toISOString();
          }
        }
        if (patch.priority !== undefined) t.priority = patch.priority;
        if (patch.subject !== undefined) t.subject = patch.subject;
        if (patch.category !== undefined) t.category = patch.category;
        t.updatedAt = new Date().toISOString();

        store.auditLogs.unshift({
          id: `aud-${Date.now().toString(36)}`,
          timestamp: t.updatedAt,
          category: 'support',
          actorId: actor.id,
          actorName: actor.name,
          actorRole: 'admin',
          action: 'Updated Support Ticket',
          target: t.ref,
          targetId: t.id,
          details: `Updated ticket (${t.pipelineStatus}).`,
        });

        return { ticket: toTicketDetailDTO(store, t) };
      });
    },

    replyToTicket(ref, body, requestId) {
      return store.runMutation('admin.replyToTicket', requestId, () => {
        store.assertAdmin();
        const actor = store.assertActorAdmin();
        const cleanBody = body.trim();
        if (!cleanBody) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: 'Isi balasan wajib diisi.',
          });
        }
        const t = store.crmTickets.find((item) => item.ref === ref || item.id === ref);
        if (!t) {
          throw new ApiError({
            code: 'NOT_FOUND',
            status: 404,
            message: 'Tiket tidak ditemukan.',
          });
        }
        const nowIso = new Date().toISOString();
        t.messages.push({
          id: `tmsg-${Date.now().toString(36)}`,
          senderId: actor.id,
          senderName: actor.name,
          senderRole: 'admin',
          body: cleanBody,
          createdAtLabel: 'Baru saja',
          createdAt: nowIso,
          actedByAdminId: null,
          actedByAdminName: null,
        });
        if (t.pipelineStatus === 'baru' || t.pipelineStatus === 'ditangani') {
          t.pipelineStatus = 'menunggu_pengguna';
        }
        t.firstResponseAt = t.firstResponseAt ?? nowIso;
        t.unreadCount = 0;
        t.updatedAt = nowIso;

        return { ticket: toTicketDetailDTO(store, t) };
      });
    },

    addTicketInternalNote(ref, body, requestId) {
      return store.runMutation('admin.addTicketInternalNote', requestId, () => {
        store.assertAdmin();
        const actor = store.assertActorAdmin();
        const cleanBody = body.trim();
        if (!cleanBody) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: 'Catatan internal wajib diisi.',
          });
        }
        const t = store.crmTickets.find((item) => item.ref === ref || item.id === ref);
        if (!t) {
          throw new ApiError({
            code: 'NOT_FOUND',
            status: 404,
            message: 'Tiket tidak ditemukan.',
          });
        }
        const note = {
          id: `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          ticketId: t.id,
          authorId: actor.id,
          authorName: actor.name,
          body: cleanBody,
          createdAt: new Date().toISOString(),
        };
        t.internalNotes.push(note);
        t.updatedAt = note.createdAt;
        return { note: { ...note } };
      });
    },

    linkTicketUser(ref, input, requestId) {
      return store.runMutation('admin.linkTicketUser', requestId, () => {
        store.assertAdmin();
        const actor = store.assertActorAdmin();
        const t = store.crmTickets.find((item) => item.ref === ref || item.id === ref);
        if (!t) {
          throw new ApiError({
            code: 'NOT_FOUND',
            status: 404,
            message: 'Tiket tidak ditemukan.',
          });
        }
        if (input.unlink) {
          t.linkedUserId = null;
          t.linkedByAdminId = null;
          t.updatedAt = new Date().toISOString();
          return { ticket: toTicketDetailDTO(store, t) };
        }
        const matches = store.findUsersForTicketLink({
          userId: input.userId,
          nim: input.nim,
          email: input.email,
        });
        if (matches.length === 0) {
          throw new ApiError({
            code: 'NOT_FOUND',
            status: 404,
            message: 'Akun pengguna tidak ditemukan.',
          });
        }
        if (matches.length > 1) {
          throw new ApiError({
            code: 'AMBIGUOUS_USER_MATCH',
            status: 409,
            message: 'Pencarian cocok dengan lebih dari satu akun pengguna (ambigu).',
          });
        }
        t.linkedUserId = matches[0].id;
        t.linkedByAdminId = actor.id;
        t.updatedAt = new Date().toISOString();
        return { ticket: toTicketDetailDTO(store, t) };
      });
    },

    errors: {
      list(params = {}) {
        return store.runQuery(() => {
          store.assertAdmin();
          const page = Math.max(1, Math.floor(params.page ?? 1));
          const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 25)));
          const summary = computeMockErrorSummary24h(store);
          if (store.isEmptyMode()) {
            return { errors: [], total: 0, page, pageSize, summary };
          }

          if (params.source && params.source !== 'server' && params.source !== 'client') {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'Filter source tidak valid (server|client).',
            });
          }

          let fromMs: number | null = null;
          if (params.from) {
            const parsed = Date.parse(params.from);
            if (!Number.isFinite(parsed)) {
              throw new ApiError({
                code: 'VALIDATION_ERROR',
                status: 400,
                message: 'Filter tanggal from tidak valid.',
              });
            }
            fromMs = parsed;
          }

          let toMs: number | null = null;
          if (params.to) {
            const parsed = Date.parse(params.to);
            if (!Number.isFinite(parsed)) {
              throw new ApiError({
                code: 'VALIDATION_ERROR',
                status: 400,
                message: 'Filter tanggal to tidak valid.',
              });
            }
            toMs = parsed;
          }

          let ticketFilterId: string | null | undefined;
          if (params.ticketRef?.trim()) {
            const cleanRef = params.ticketRef.trim();
            const foundTicket = store.crmTickets.find((t) => t.ref === cleanRef);
            if (!foundTicket) {
              return { errors: [], total: 0, page, pageSize, summary };
            }
            ticketFilterId = foundTicket.id;
          }

          const routeQuery = params.route?.trim().toLowerCase() ?? '';
          const userFilter = params.userId?.trim() ?? '';

          const filtered = store.errorEvents
            .filter((item) => {
              if (params.source && item.source !== params.source) return false;
              if (params.status !== undefined) {
                if (params.status === '5xx') {
                  if (item.status < 500 || item.status >= 600) return false;
                } else if (params.status === '4xx') {
                  if (item.status < 400 || item.status >= 500) return false;
                } else if (item.status !== params.status) {
                  return false;
                }
              }
              if (routeQuery && !item.route.toLowerCase().includes(routeQuery)) return false;
              if (userFilter && item.linkedUserId !== userFilter) return false;
              if (ticketFilterId && item.linkedTicketId !== ticketFilterId) return false;
              const ts = Date.parse(item.createdAt);
              if (fromMs !== null && ts < fromMs) return false;
              if (toMs !== null && ts > toMs) return false;
              return true;
            })
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id));

          const start = (page - 1) * pageSize;
          const slice = filtered.slice(start, start + pageSize);

          return {
            errors: slice.map((item) => toErrorEventDTO(store, item)),
            total: filtered.length,
            page,
            pageSize,
            summary,
          };
        });
      },

      get(id) {
        return store.runQuery(() => {
          store.assertAdmin();
          const found = store.errorEvents.find((item) => item.id === id);
          if (!found) {
            throw new ApiError({
              code: 'NOT_FOUND',
              status: 404,
              message: 'Log galat tidak ditemukan.',
            });
          }
          return { errorEvent: toErrorEventDTO(store, found) };
        });
      },

      link(id, input, requestId) {
        return store.runMutation('admin.errors.link', requestId, () => {
          store.assertAdmin();
          const actor = store.assertActorAdmin();
          const existing = store.errorEvents.find((item) => item.id === id);
          if (!existing) {
            throw new ApiError({
              code: 'NOT_FOUND',
              status: 404,
              message: 'Log galat tidak ditemukan.',
            });
          }

          let isUnlinkOnly = false;
          let hasMutation = false;

          if (input.unlink === true) {
            if (
              (input.ticketRef !== undefined && input.ticketRef !== null) ||
              (input.userId !== undefined && input.userId !== null)
            ) {
              throw new ApiError({
                code: 'VALIDATION_ERROR',
                status: 400,
                message: 'Tidak dapat menggabungkan unlink: true dengan ticketRef atau userId.',
              });
            }
            existing.linkedTicketId = null;
            existing.linkedUserId = null;
            existing.redactedUserId = null;
            existing.userRole = null;
            isUnlinkOnly = true;
            hasMutation = true;
          } else {
            if (input.ticketRef !== undefined) {
              hasMutation = true;
              if (input.ticketRef === null || !input.ticketRef.trim()) {
                existing.linkedTicketId = null;
              } else {
                const ticket = store.crmTickets.find((t) => t.ref === input.ticketRef!.trim());
                if (!ticket) {
                  throw new ApiError({
                    code: 'NOT_FOUND',
                    status: 404,
                    message: 'Tiket dukungan tidak ditemukan.',
                  });
                }
                existing.linkedTicketId = ticket.id;
              }
            }

            if (input.userId !== undefined) {
              hasMutation = true;
              if (input.userId === null || !input.userId.trim()) {
                existing.linkedUserId = null;
                existing.redactedUserId = null;
                existing.userRole = null;
              } else {
                const targetUser = store.findAnyUserById(input.userId.trim());
                if (!targetUser) {
                  throw new ApiError({
                    code: 'NOT_FOUND',
                    status: 404,
                    message: 'Akun pengguna tidak ditemukan.',
                  });
                }
                existing.linkedUserId = targetUser.id;
                existing.redactedUserId = `red_${targetUser.id}`;
                existing.userRole = targetUser.role;
              }
            }
          }

          if (!hasMutation) {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'Masukkan ticketRef, userId, atau unlink: true.',
            });
          }

          const dto = toErrorEventDTO(store, existing);
          store.auditLogs.unshift({
            id: `aud-${Date.now().toString(36)}`,
            timestamp: new Date().toISOString(),
            category: 'admin',
            actorId: actor.id,
            actorName: actor.name,
            actorRole: 'admin',
            action: isUnlinkOnly ? 'Unlinked Error' : 'Linked Error',
            target: existing.id,
            targetId: existing.linkedUserId ?? existing.linkedTicketId ?? existing.id,
            details: isUnlinkOnly
              ? `Unlinked user and ticket from error event ${existing.id}.`
              : `Updated links on error event ${existing.id} (ticket=${dto.linkedTicketRef ?? 'none'}, user=${dto.linkedUserId ?? 'none'}).`,
          });

          return { errorEvent: dto };
        });
      },
    },
    async generateOpsDigest(locale = 'id') {
      return {
        ok: true as const,
        data: {
          generatedAt: new Date().toISOString(),
          source: 'rules' as const,
          healthStatus: 'healthy' as const,
          headline:
            locale === 'en'
              ? 'Mock ops digest: platform looks healthy.'
              : 'Ringkasan mock: platform berjalan normal.',
          summary:
            locale === 'en'
              ? 'No urgent errors detected in the mock environment.'
              : 'Tidak ada galat mendesak di lingkungan mock.',
          errorClusters: [],
          actionItems: [],
        },
      };
    },
    async generateCourseProposals(locale = 'id') {
      return {
        ok: true as const,
        data: {
          generatedAt: new Date().toISOString(),
          source: 'rules' as const,
          summary:
            locale === 'en'
              ? 'No cleanup proposals in mock mode.'
              : 'Tidak ada saran pembersihan di mode mock.',
          proposals: [],
        },
      };
    },
    async runTicketCopilot(ref, locale = 'id') {
      return {
        ok: true as const,
        data: {
          ticketRef: ref,
          generatedAt: new Date().toISOString(),
          source: 'rules' as const,
          tier: 'routine' as const,
          intent: 'general_howto' as const,
          confidence: 'medium' as const,
          summary:
            locale === 'en'
              ? 'Mock copilot: routine guidance ticket.'
              : 'Copilot mock: tiket panduan rutin.',
          proposedAction: {
            kind: 'reply_and_wait' as const,
            label: locale === 'en' ? 'Send reply & wait' : 'Kirim balasan & tunggu',
            canExecuteDirectly: true,
          },
          escalationReason: null,
          draftReply:
            locale === 'en'
              ? 'Hi, thanks for reaching out. Let us know if you need more help.'
              : 'Halo, terima kasih telah menghubungi kami. Kabari jika masih ada kendala.',
        },
      };
    },
    async executeTicketCopilot(ref, input, requestId) {
      const replyRes = await this.replyToTicket(ref, input.replyBody, requestId);
      if (!replyRes.ok) return replyRes;
      return {
        ok: true as const,
        data: {
          ticket: replyRes.data.ticket,
          actionExecuted: input.actionKind,
          maskedTargetEmail: null,
        },
      };
    },
    async runAdminCommand(query, locale = 'id') {
      return {
        ok: true as const,
        data: {
          query,
          generatedAt: new Date().toISOString(),
          source: 'rules' as const,
          answer:
            locale === 'en'
              ? `Mock command result for "${query}".`
              : `Hasil perintah mock untuk "${query}".`,
          items: [],
          proposedMutation: null,
        },
      };
    },
  };
}
