import { buildAdminTicketsQuery, buildAdminUsersQuery } from '../../../shared/adminCrm';
import { buildAdminErrorsQuery } from '../../../shared/errorScrubbing';
import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall, setImpersonationHeaderActive } from '../http';
import {
  AdminApi,
  AdminErrorsListResponse,
  AdminOverviewDTO,
  AdminSupportSummaryDTO,
  AdminTicketDetailDTO,
  AdminTicketsListResponse,
  AdminCourseRowDTO,
  AdminUsersDirectoryResponse,
  ErrorEventDTO,
  InternalNoteDTO,
  User360DTO,
} from '../types';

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
        swrCache.invalidate('admin:');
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
        swrCache.invalidate('admin:');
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
        swrCache.invalidate('admin:');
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
        swrCache.invalidate('admin:');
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
        swrCache.invalidate('admin:');
        return res;
      });
    },
    getOverview() {
      return safeApiCall(() => rawApiRequest<AdminOverviewDTO>('/api/admin/overview'));
    },
    getSupportSummary() {
      return safeApiCall(() =>
        rawApiRequest<AdminSupportSummaryDTO>('/api/admin/support/summary')
      );
    },
    listUsersDirectory(params = {}) {
      const qs = buildAdminUsersQuery(params);
      const url = qs ? `/api/admin/users?${qs}` : '/api/admin/users';
      return safeApiCall(() => rawApiRequest<AdminUsersDirectoryResponse>(url));
    },
    listCourses() {
      return safeApiCall(() => rawApiRequest<{ courses: AdminCourseRowDTO[] }>('/api/admin/courses'));
    },
    assignCoursesTerm(input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{
          updatedCount: number;
          termId: string | null;
          courses: AdminCourseRowDTO[];
        }>('/api/admin/courses/assign-term', {
          method: 'POST',
          body: input,
          requestId,
        });
        swrCache.invalidate('admin:');
        swrCache.invalidate('workspace:');
        return res;
      });
    },
    getUser360(userId) {
      return safeApiCall(() =>
        rawApiRequest<User360DTO>(`/api/admin/users/${encodeURIComponent(userId)}`)
      );
    },
    listTickets(params = {}) {
      const qs = buildAdminTicketsQuery(params);
      const url = qs ? `/api/admin/tickets?${qs}` : '/api/admin/tickets';
      return safeApiCall(() => rawApiRequest<AdminTicketsListResponse>(url));
    },
    getTicketDetail(ref) {
      return safeApiCall(() =>
        rawApiRequest<{ ticket: AdminTicketDetailDTO }>(
          `/api/admin/tickets/${encodeURIComponent(ref)}`
        )
      );
    },
    updateTicket(ref, patch, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ ticket: AdminTicketDetailDTO }>(
          `/api/admin/tickets/${encodeURIComponent(ref)}`,
          {
            method: 'PATCH',
            body: patch,
            requestId,
          }
        );
        swrCache.invalidate('admin:');
        swrCache.invalidate('support:');
        return res;
      });
    },
    replyToTicket(ref, body, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ ticket: AdminTicketDetailDTO }>(
          `/api/admin/tickets/${encodeURIComponent(ref)}/reply`,
          {
            method: 'POST',
            body: { body },
            requestId,
          }
        );
        swrCache.invalidate('admin:');
        swrCache.invalidate('support:');
        return res;
      });
    },
    addTicketInternalNote(ref, body, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ note: InternalNoteDTO }>(
          `/api/admin/tickets/${encodeURIComponent(ref)}/notes`,
          {
            method: 'POST',
            body: { body },
            requestId,
          }
        );
        swrCache.invalidate('admin:');
        return res;
      });
    },
    linkTicketUser(ref, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ ticket: AdminTicketDetailDTO }>(
          `/api/admin/tickets/${encodeURIComponent(ref)}/link-user`,
          {
            method: 'POST',
            body: input,
            requestId,
          }
        );
        swrCache.invalidate('admin:');
        swrCache.invalidate('support:');
        return res;
      });
    },
    errors: {
      list(params = {}) {
        const qs = buildAdminErrorsQuery(params);
        const url = qs ? `/api/admin/errors?${qs}` : '/api/admin/errors';
        return safeApiCall(() => rawApiRequest<AdminErrorsListResponse>(url));
      },
      get(id) {
        return safeApiCall(() =>
          rawApiRequest<{ errorEvent: ErrorEventDTO }>(`/api/admin/errors/${encodeURIComponent(id)}`)
        );
      },
      link(id, input, requestId) {
        return safeApiCall(async () => {
          const res = await rawApiRequest<{ errorEvent: ErrorEventDTO }>(
            `/api/admin/errors/${encodeURIComponent(id)}/link`,
            {
              method: 'PATCH',
              body: input,
              requestId,
            }
          );
          swrCache.invalidate('admin:');
          return res;
        });
      },
    },
    generateOpsDigest(locale) {
      return safeApiCall(() =>
        rawApiRequest('/api/admin/ai/ops-digest', {
          method: 'POST',
          body: { locale: locale ?? 'id' },
        })
      );
    },
    generateCourseProposals(locale) {
      return safeApiCall(() =>
        rawApiRequest('/api/admin/ai/course-proposals', {
          method: 'POST',
          body: { locale: locale ?? 'id' },
        })
      );
    },
    runTicketCopilot(ref, locale) {
      return safeApiCall(() =>
        rawApiRequest(`/api/admin/tickets/${encodeURIComponent(ref)}/ai-copilot`, {
          method: 'POST',
          body: { locale: locale ?? 'id' },
        })
      );
    },
    executeTicketCopilot(ref, input, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{
          ticket: AdminTicketDetailDTO;
          actionExecuted: string;
          maskedTargetEmail: string | null;
        }>(`/api/admin/tickets/${encodeURIComponent(ref)}/ai-execute`, {
          method: 'POST',
          body: input,
          requestId,
        });
        swrCache.invalidate('admin:');
        return res;
      });
    },
    runAdminCommand(query, locale) {
      return safeApiCall(() =>
        rawApiRequest('/api/admin/ai/command', {
          method: 'POST',
          body: { query, locale: locale ?? 'id' },
        })
      );
    },
  };
}
