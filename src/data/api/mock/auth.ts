import { validateRevertTokenFormatClient } from '../../../shared/impersonation';
import { setImpersonationHeaderActive } from '../http';
import { ApiError, AuthApi } from '../types';
import {
  MOCK_ADMIN_USER,
  MOCK_LECTURER_USER,
  MockStore,
  maskEmailMock,
  studentToAuthUser,
} from './state';

export function createMockAuthApi(store: MockStore): AuthApi {
  return {
    async getSession() {
      await store.simulateLatency();
      const expiredNow = store.expireImpersonationIfNeeded();
      const expiredFlag = expiredNow || store.impersonationExpiredNotice;
      store.impersonationExpiredNotice = false;
      setImpersonationHeaderActive(Boolean(store.impersonation?.active));
      const activeActor = store.impersonation?.active ? store.actorUser : null;
      const isActorAdmin = (activeActor ?? store.currentUser)?.role === 'admin';
      return {
        ok: true,
        data: {
          authenticated: Boolean(store.currentUser),
          workspaceClaimed: store.workspaceClaimed,
          token: store.currentUser ? 'mock-session-token' : undefined,
          sessionExpiresAt: store.currentUser
            ? new Date(Date.now() + 86_400_000).toISOString()
            : undefined,
          user: store.currentUser ? { ...store.currentUser } : null,
          actor: activeActor ? { ...activeActor } : null,
          impersonation: store.impersonation ? { ...store.impersonation } : null,
          stepUpActiveUntil: isActorAdmin ? store.getStepUpActiveUntil() : null,
          ...(expiredFlag ? { impersonationExpired: true } : {}),
        },
      };
    },
    bootstrap(_password, initialRole, requestId) {
      return store.runMutation(
        'auth.bootstrap',
        requestId,
        () => {
          if (initialRole === 'admin') {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'Admin accounts cannot be created via public bootstrap.',
            });
          }
          store.workspaceClaimed = true;
          const user =
            initialRole === 'dosen'
              ? { ...(store.lecturers[0] ?? MOCK_LECTURER_USER) }
              : studentToAuthUser(
                  store.workspace.students[0],
                  store.studentAccountOverrides.get(store.workspace.students[0].id)
                );
          store.currentUser = user;
          store.actorUser = null;
          store.impersonation = null;
          store.stepUpVerifiedAtMs = null;
          setImpersonationHeaderActive(false);
          return {
            token: 'mock-session-token',
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            user: { ...user },
          };
        },
        { requiresAuth: false }
      );
    },
    login(identifier, password, requestId) {  // keepSignedIn is a server-side session concern; the mock ignores it
      return store.runMutation(
        'auth.login',
        requestId,
        () => {
          const clean = identifier.trim().toLowerCase();
          if (!clean || !password) {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'Identifier and password are required.',
            });
          }
          const isAdminMatch =
            clean === MOCK_ADMIN_USER.email.toLowerCase() || clean === 'admin';
          const stu = store.workspace.students.find(
            (s) => s.email.toLowerCase() === clean || s.nim.toLowerCase() === clean
          );
          const lec = store.lecturers.find((l) => l.email.toLowerCase() === clean);
          const user = isAdminMatch
            ? { ...(store.admins[0] ?? MOCK_ADMIN_USER) }
            : stu
            ? studentToAuthUser(stu, store.studentAccountOverrides.get(stu.id))
            : { ...(lec ?? store.lecturers[0] ?? MOCK_LECTURER_USER) };
          store.currentUser = user;
          store.actorUser = null;
          store.impersonation = null;
          store.stepUpVerifiedAtMs = null;
          store.impersonationExpiredNotice = false;
          setImpersonationHeaderActive(false);
          return {
            token: 'mock-session-token',
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            user: { ...user },
          };
        },
        { requiresAuth: false }
      );
    },
    logout(requestId) {
      return store.runMutation(
        'auth.logout',
        requestId,
        () => {
          store.currentUser = null;
          store.actorUser = null;
          store.impersonation = null;
          store.stepUpVerifiedAtMs = null;
          store.impersonationExpiredNotice = false;
          setImpersonationHeaderActive(false);
          return { ok: true };
        },
        { requiresAuth: false }
      );
    },
    forgotPassword(_email, requestId) {
      return store.runMutation(
        'auth.forgotPassword',
        requestId,
        () => ({
          message: 'If an account matches that address, a 30-minute reset link has been sent.',
          validMinutes: 30,
        }),
        { requiresAuth: false }
      );
    },
    resetPassword(token, newPassword, requestId) {
      return store.runMutation(
        'auth.resetPassword',
        requestId,
        () => {
          if (!token.trim() || newPassword.length < 8) {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'Valid reset token and password (min 8 chars) are required.',
            });
          }
          return { ok: true, message: 'Password reset complete.' };
        },
        { requiresAuth: false }
      );
    },
    submitRecoveryEmail(recoveryEmail, requestId) {
      return store.runMutation('auth.submitRecoveryEmail', requestId, () => {
        if (!store.currentUser) {
          throw new ApiError({ code: 'UNAUTHORIZED', status: 401, message: 'Not signed in.' });
        }
        if (store.impersonation?.active) {
          store.assertRecentStepUp();
        }
        const updated = store.updateAnyUser(store.currentUser.id, {
          recoveryEmail,
          recoveryEmailVerified: false,
        })!;
        store.currentUser = updated;
        return {
          user: { ...updated },
          message: 'Verification link sent. Verify your email before using it for resets.',
        };
      });
    },
    sendEmailVerification(_purpose, requestId) {
      return store.runMutation('auth.sendEmailVerification', requestId, () => ({
        message: 'Verification link sent.',
      }));
    },
    verifyEmail(token, requestId) {
      return store.runMutation(
        'auth.verifyEmail',
        requestId,
        () => ({
          message: `Email verified (${token.slice(0, 6)}).`,
          purpose: 'recovery_email',
          email: store.currentUser?.recoveryEmail ?? 'user@larasv2.test',
        }),
        { requiresAuth: false }
      );
    },
    changePassword(_currentPassword, newPassword, requestId) {
      return store.runMutation('auth.changePassword', requestId, () => {
        if (!store.currentUser) {
          throw new ApiError({ code: 'UNAUTHORIZED', status: 401, message: 'Not signed in.' });
        }
        if (store.impersonation?.active) {
          store.assertRecentStepUp();
        }
        if (newPassword.length < 8) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: 'New password must be at least 8 characters.',
          });
        }
        const updated = store.updateAnyUser(store.currentUser.id, {
          mustChangePassword: false,
        })!;
        store.currentUser = updated;
        return { user: { ...updated } };
      });
    },
    updateSettings(patch, requestId) {
      return store.runMutation('auth.updateSettings', requestId, () => {
        if (!store.currentUser) {
          throw new ApiError({ code: 'UNAUTHORIZED', status: 401, message: 'Not signed in.' });
        }
        if (patch.recoveryEmail !== undefined && store.impersonation?.active) {
          store.assertRecentStepUp();
        }
        const verificationSent =
          Boolean(patch.recoveryEmail) && patch.recoveryEmail !== store.currentUser.recoveryEmail;
        const updated = store.updateAnyUser(store.currentUser.id, {
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.language !== undefined ? { language: patch.language } : {}),
          ...(patch.recoveryEmail !== undefined
            ? { recoveryEmail: patch.recoveryEmail, recoveryEmailVerified: false }
            : {}),
          ...(patch.recoveryPromptDismissed !== undefined
            ? { recoveryPromptDismissed: patch.recoveryPromptDismissed }
            : {}),
          ...(patch.welcomeTourSeen !== undefined
            ? { welcomeTourSeen: patch.welcomeTourSeen }
            : {}),
        })!;
        store.currentUser = updated;
        return { user: { ...updated }, verificationSent };
      });
    },
    uploadAvatar(payload, requestId) {
      return store.runMutation('auth.uploadAvatar', requestId, () => {
        if (!store.currentUser) {
          throw new ApiError({ code: 'UNAUTHORIZED', status: 401, message: 'Not signed in.' });
        }
        const mime = (payload.mimeType || '').trim().toLowerCase();
        const normalizedMime = mime === 'image/jpg' ? 'image/jpeg' : mime;
        if (
          normalizedMime !== 'image/png' &&
          normalizedMime !== 'image/jpeg' &&
          normalizedMime !== 'image/webp'
        ) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: 'Only valid PNG, JPEG, or WebP images are allowed.',
          });
        }
        const rawBase64 = (payload.contentBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
        if (!rawBase64 || !/^[A-Za-z0-9+/=]+$/.test(rawBase64)) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: 'Invalid image payload.',
          });
        }
        const dataUrl = `data:${normalizedMime};base64,${rawBase64}`;
        const updated = store.updateAnyUser(store.currentUser.id, { avatarUrl: dataUrl })!;
        store.currentUser = updated;
        return { user: { ...updated } };
      });
    },
    deleteAvatar(requestId) {
      return store.runMutation('auth.deleteAvatar', requestId, () => {
        if (!store.currentUser) {
          throw new ApiError({ code: 'UNAUTHORIZED', status: 401, message: 'Not signed in.' });
        }
        const updated = store.updateAnyUser(store.currentUser.id, { avatarUrl: null })!;
        store.currentUser = updated;
        return { user: { ...updated } };
      });
    },
    getAdminAccessHistory() {
      return store.runQuery(() => {
        if (!store.currentUser) {
          throw new ApiError({ code: 'UNAUTHORIZED', status: 401, message: 'Not signed in.' });
        }
        const entries = store.adminAccessHistory.get(store.currentUser.id) ?? [];
        return { entries: entries.map((e) => ({ ...e })) };
      });
    },
    revertCredentialPreview(token, requestId) {
      return store.runMutation(
        'auth.revertCredentialPreview',
        requestId,
        () => {
          const clean = token.trim();
          if (!validateRevertTokenFormatClient(clean)) {
            throw new ApiError({
              code: 'INVALID_REVERT_TOKEN',
              status: 400,
              message: 'Format tautan pemulihan tidak valid.',
            });
          }
          const rec = store.revertTokens.get(clean);
          if (!rec) {
            throw new ApiError({
              code: 'REVERT_TOKEN_INVALID',
              status: 404,
              message: 'Tautan pemulihan tidak ditemukan.',
            });
          }
          if (rec.usedAt) {
            throw new ApiError({
              code: 'REVERT_TOKEN_USED',
              status: 410,
              message: 'Tautan pemulihan sudah pernah digunakan.',
            });
          }
          if (Date.now() >= Date.parse(rec.expiresAt)) {
            throw new ApiError({
              code: 'REVERT_TOKEN_EXPIRED',
              status: 410,
              message: 'Tautan pemulihan sudah kedaluwarsa.',
            });
          }
          const target = store.findAnyUserById(rec.targetUserId);
          return {
            valid: true as const,
            changeKind: rec.changeKind,
            maskedEmail: maskEmailMock(target?.email ?? rec.previousEmail ?? 'user@larasv2.test'),
            createdAt: rec.createdAt,
            expiresAt: rec.expiresAt,
          };
        },
        { requiresAuth: false }
      );
    },
    revertCredentialConsume(token, requestId) {
      return store.runMutation(
        'auth.revertCredentialConsume',
        requestId,
        () => {
          const clean = token.trim();
          if (!validateRevertTokenFormatClient(clean)) {
            throw new ApiError({
              code: 'INVALID_REVERT_TOKEN',
              status: 400,
              message: 'Format tautan pemulihan tidak valid.',
            });
          }
          const rec = store.revertTokens.get(clean);
          if (!rec) {
            throw new ApiError({
              code: 'REVERT_TOKEN_INVALID',
              status: 404,
              message: 'Tautan pemulihan tidak ditemukan.',
            });
          }
          if (rec.usedAt) {
            throw new ApiError({
              code: 'REVERT_TOKEN_USED',
              status: 410,
              message: 'Tautan pemulihan sudah pernah digunakan.',
            });
          }
          if (Date.now() >= Date.parse(rec.expiresAt)) {
            throw new ApiError({
              code: 'REVERT_TOKEN_EXPIRED',
              status: 410,
              message: 'Tautan pemulihan sudah kedaluwarsa.',
            });
          }
          const target = store.findAnyUserById(rec.targetUserId);
          if (!target) {
            throw new ApiError({
              code: 'REVERT_TOKEN_INVALID',
              status: 404,
              message: 'Akun target tidak ditemukan.',
            });
          }
          if (rec.changeKind === 'email' && rec.previousEmail) {
            const clash = store
              .getAllDirectoryUsers()
              .some(
                (u) =>
                  u.id !== target.id &&
                  u.email.toLowerCase() === rec.previousEmail!.toLowerCase()
              );
            if (clash) {
              throw new ApiError({
                code: 'REVERT_EMAIL_CONFLICT',
                status: 409,
                message: 'Email sebelumnya kini sudah digunakan oleh akun lain.',
              });
            }
            store.updateAnyUser(target.id, { email: rec.previousEmail });
          } else if (rec.changeKind === 'password') {
            store.updateAnyUser(target.id, {
              mustChangePassword: Boolean(rec.previousMustChangePassword),
            });
          } else if (rec.changeKind === 'deactivate') {
            store.updateAnyUser(target.id, { status: rec.previousStatus ?? 'active' });
          } else if (rec.changeKind === 'recovery_reset' || rec.changeKind === 'recovery_email') {
            store.updateAnyUser(target.id, {
              recoveryEmail: rec.previousRecoveryEmail ?? undefined,
              recoveryEmailVerified: Boolean(rec.previousRecoveryEmailVerified),
            });
          }
          rec.usedAt = new Date().toISOString();
          const refreshed = store.findAnyUserById(target.id);
          return {
            ok: true as const,
            changeKind: rec.changeKind,
            maskedEmail: maskEmailMock(refreshed?.email ?? target.email),
            sessionsRevoked: 1,
            impersonationsCleared: 0,
          };
        },
        { requiresAuth: false }
      );
    },
  };
}
