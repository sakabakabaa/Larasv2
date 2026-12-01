import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall, setImpersonationHeaderActive } from '../http';
import { AuthApi } from '../types';

export function createRealAuthApi(): AuthApi {
  return {
    getSession() {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>('/api/auth/session');
        setImpersonationHeaderActive(Boolean(res?.impersonation?.active));
        return res;
      });
    },
    bootstrap(password, initialRole, requestId) {
      swrCache.invalidate('workspace');
      return safeApiCall(() =>
        rawApiRequest('/api/auth/bootstrap', {
          method: 'POST',
          body: { password, role: initialRole },
          requestId,
        })
      );
    },
    login(identifier, password, requestId, options) {
      swrCache.invalidate('workspace');
      return safeApiCall(() =>
        rawApiRequest('/api/auth/login', {
          method: 'POST',
          body: { identifier, password, ...(options?.keepSignedIn === undefined ? {} : { keepSignedIn: options.keepSignedIn }) },
          requestId,
        })
      );
    },
    logout(requestId) {
      swrCache.clear();
      setImpersonationHeaderActive(false);
      return safeApiCall(async () => {
        await rawApiRequest('/api/auth/logout', { method: 'POST', requestId });
        return { ok: true };
      });
    },
    forgotPassword(email, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/auth/forgot-password', {
          method: 'POST',
          body: { email },
          requestId,
        })
      );
    },
    resetPassword(token, newPassword, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ message?: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: { token, newPassword },
          requestId,
        });
        return { ok: true, message: res.message };
      });
    },
    submitRecoveryEmail(recoveryEmail, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/auth/recovery-email', {
          method: 'POST',
          body: { email: recoveryEmail },
          requestId,
        })
      );
    },
    sendEmailVerification(purpose, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/auth/send-email-verification', {
          method: 'POST',
          body: { purpose },
          requestId,
        })
      );
    },
    verifyEmail(token, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/auth/verify-email', {
          method: 'POST',
          body: { token },
          requestId,
        })
      );
    },
    changePassword(currentPassword, newPassword, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/auth/change-password', {
          method: 'POST',
          body: { currentPassword, newPassword },
          requestId,
        })
      );
    },
    updateSettings(patch, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/auth/settings', {
          method: 'PATCH',
          body: patch,
          requestId,
        })
      );
    },
    uploadAvatar(payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/auth/avatar', {
          method: 'PUT',
          body: payload,
          requestId,
        })
      );
    },
    deleteAvatar(requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/auth/avatar', {
          method: 'DELETE',
          requestId,
        })
      );
    },
    getAdminAccessHistory() {
      return safeApiCall(() => rawApiRequest('/api/auth/admin-access'));
    },
    revertCredentialPreview(token, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/auth/revert-credential-change/preview', {
          method: 'POST',
          body: { token },
          requestId,
        })
      );
    },
    revertCredentialConsume(token, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/auth/revert-credential-change', {
          method: 'POST',
          body: { token },
          requestId,
        })
      );
    },
  };
}
