import { swrCache } from '../cache';
import { setImpersonationHeaderActive } from '../http';
import { AdminApi, ApiError } from '../types';
import { MOCK_STEP_UP_TTL_MS, MockStore } from './state';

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
  };
}
