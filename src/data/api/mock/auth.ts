import { ApiError, AuthApi } from '../types';
import { MOCK_ADMIN_USER, MOCK_LECTURER_USER, MockStore, studentToAuthUser } from './state';

export function createMockAuthApi(store: MockStore): AuthApi {
  return {
    async getSession() {
      await store.simulateLatency();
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
              ? { ...MOCK_LECTURER_USER }
              : studentToAuthUser(store.workspace.students[0]);
          store.currentUser = user;
          return {
            token: 'mock-session-token',
            sessionExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
            user: { ...user },
          };
        },
        { requiresAuth: false }
      );
    },
    login(identifier, password, requestId) {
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
          const user = isAdminMatch
            ? { ...MOCK_ADMIN_USER }
            : stu
            ? studentToAuthUser(stu)
            : { ...MOCK_LECTURER_USER };
          store.currentUser = user;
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
        store.currentUser = {
          ...store.currentUser,
          recoveryEmail,
          recoveryEmailVerified: false,
        };
        return {
          user: { ...store.currentUser },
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
        if (newPassword.length < 8) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: 'New password must be at least 8 characters.',
          });
        }
        store.currentUser = { ...store.currentUser, mustChangePassword: false };
        return { user: { ...store.currentUser } };
      });
    },
    updateSettings(patch, requestId) {
      return store.runMutation('auth.updateSettings', requestId, () => {
        if (!store.currentUser) {
          throw new ApiError({ code: 'UNAUTHORIZED', status: 401, message: 'Not signed in.' });
        }
        const verificationSent =
          Boolean(patch.recoveryEmail) && patch.recoveryEmail !== store.currentUser.recoveryEmail;
        store.currentUser = {
          ...store.currentUser,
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
        };
        return { user: { ...store.currentUser }, verificationSent };
      });
    },
  };
}
