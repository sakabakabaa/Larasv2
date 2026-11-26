import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall, setImpersonationHeaderActive } from '../http';
import { AdminApi } from '../types';

export function createRealAdminApi(): AdminApi {
  return {
    stepUp(password, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/admin/step-up', {
          method: 'POST',
          body: { password },
          requestId,
        })
      );
    },
    startImpersonation(input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>('/api/admin/impersonation/start', {
          method: 'POST',
          body: input,
          requestId,
        });
        swrCache.clear();
        setImpersonationHeaderActive(true);
        return res;
      });
    },
    upgradeImpersonation(input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>('/api/admin/impersonation/upgrade', {
          method: 'POST',
          body: input,
          requestId,
        });
        swrCache.clear();
        setImpersonationHeaderActive(true);
        return res;
      });
    },
    stopImpersonation(reason, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>('/api/admin/impersonation/stop', {
          method: 'POST',
          body: reason ? { reason } : {},
          requestId,
        });
        swrCache.clear();
        setImpersonationHeaderActive(false);
        return res;
      });
    },
    changeUserEmail(userId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/admin/users/${encodeURIComponent(userId)}/email`,
          {
            method: 'PATCH',
            body: payload,
            requestId,
          }
        );
        swrCache.invalidate('roster:');
        return res;
      });
    },
    setUserPassword(userId, payload, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/admin/users/${encodeURIComponent(userId)}/password`,
          {
            method: 'POST',
            body: payload,
            requestId,
          }
        );
        swrCache.invalidate('roster:');
        return res;
      });
    },
    deactivateUser(userId, reason, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/admin/users/${encodeURIComponent(userId)}/deactivate`,
          {
            method: 'POST',
            body: { reason },
            requestId,
          }
        );
        swrCache.invalidate('roster:');
        return res;
      });
    },
    reactivateUser(userId, reason, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/admin/users/${encodeURIComponent(userId)}/reactivate`,
          {
            method: 'POST',
            body: { reason },
            requestId,
          }
        );
        swrCache.invalidate('roster:');
        return res;
      });
    },
    resetUserRecovery(userId, reason, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<any>(
          `/api/admin/users/${encodeURIComponent(userId)}/recovery-reset`,
          {
            method: 'POST',
            body: { reason },
            requestId,
          }
        );
        swrCache.invalidate('roster:');
        return res;
      });
    },
  };
}
