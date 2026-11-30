import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import { SupportApi, SupportConversation, ChatThreadView, paginateArray } from '../types';

export function createRealSupportApi(): SupportApi {
  return {
    guestCheckNim(nim, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/support/guest/check-nim', {
          method: 'POST',
          body: { nim },
          requestId,
        })
      );
    },
    guestVerifyName(challengeToken, fullName, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/support/guest/verify-name', {
          method: 'POST',
          body: { challengeToken, fullName },
          requestId,
        })
      );
    },
    guestStart(nim, message, requestId, options) {
      return safeApiCall(() =>
        rawApiRequest('/api/support/guest/start', {
          method: 'POST',
          body: {
            nim,
            message,
            ...(options?.verificationToken ? { verificationToken: options.verificationToken } : {}),
            ...(options?.category ? { category: options.category } : {}),
            ...(options?.subject ? { subject: options.subject } : {}),
          },
          requestId,
        })
      );
    },
    guestPoll(ref, token) {
      return safeApiCall(() =>
        rawApiRequest(`/api/support/guest/poll?ref=${encodeURIComponent(ref)}`, {
          headers: { 'X-Support-Token': token },
        })
      );
    },
    guestMessage(session, message, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/support/guest/message', {
          method: 'POST',
          body: { ...session, message },
          requestId,
        })
      );
    },
    listInbox(params) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{
          conversations: SupportConversation[];
          maxActiveLimit: number;
        }>('/api/support/inbox');
        const paged = paginateArray(res.conversations ?? [], params);
        return {
          ...paged,
          conversations: res.conversations ?? [],
          maxActiveLimit: res.maxActiveLimit,
        };
      });
    },
    inboxAction(conversationId, action, requestId) {
      return safeApiCall(async () => {
        await rawApiRequest(`/api/support/inbox/${encodeURIComponent(conversationId)}/action`, {
          method: 'POST',
          body: { action },
          requestId,
        });
        swrCache.invalidate('support:');
        return { ok: true };
      });
    },
    inboxReply(conversationId, body, requestId) {
      return safeApiCall(async () => {
        await rawApiRequest(`/api/support/inbox/${encodeURIComponent(conversationId)}/reply`, {
          method: 'POST',
          body: { body },
          requestId,
        });
        swrCache.invalidate('support:');
        return { ok: true };
      });
    },
    inboxResetLink(conversationId, requestId) {
      return safeApiCall(() =>
        rawApiRequest(`/api/support/inbox/${encodeURIComponent(conversationId)}/reset-link`, {
          method: 'POST',
          requestId,
        })
      );
    },
    reportProblem(payload, requestId) {
      return safeApiCall(async () => {
        await rawApiRequest('/api/support/report', {
          method: 'POST',
          body: {
            category: 'masalah_teknis',
            subject: `[${payload.category}] ${payload.summary}`,
            message: payload.details || payload.summary,
          },
          requestId,
        });
        return { ok: true };
      });
    },
    submitReport(payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest<{ ticket: import('../types').ReporterTicketDTO }>('/api/support/report', {
          method: 'POST',
          body: payload,
          requestId,
        })
      );
    },
    listMyTickets() {
      return safeApiCall(() =>
        rawApiRequest<{ tickets: import('../types').ReporterTicketDTO[] }>('/api/support/my-tickets')
      );
    },
    getMyTicket(ref) {
      return safeApiCall(() =>
        rawApiRequest<{ ticket: import('../types').ReporterTicketDTO }>(
          `/api/support/my-tickets/${encodeURIComponent(ref)}`
        )
      );
    },
    replyMyTicket(ref, message, requestId) {
      return safeApiCall(() =>
        rawApiRequest<{ ticket: import('../types').ReporterTicketDTO }>(
          `/api/support/my-tickets/${encodeURIComponent(ref)}/messages`,
          {
            method: 'POST',
            body: { message },
            requestId,
          }
        )
      );
    },
    listChatThreads(params) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{
          threads: ChatThreadView[];
          contacts: any[];
          onlineUserIds: string[];
        }>('/api/chat/threads');
        const paged = paginateArray(res.threads ?? [], params);
        return {
          ...paged,
          threads: res.threads ?? [],
          contacts: res.contacts ?? [],
          onlineUserIds: res.onlineUserIds ?? [],
        };
      });
    },
    markChatRead(threadId, requestId) {
      return safeApiCall(async () => {
        const res = await rawApiRequest<{ ok: boolean; lastReadAtMs?: number }>(
          `/api/chat/threads/${encodeURIComponent(threadId)}/read`,
          {
            method: 'POST',
            requestId,
          }
        );
        return { ok: true, lastReadAtMs: res.lastReadAtMs };
      });
    },
    startDm(targetUserId, requestId) {
      return safeApiCall(() =>
        rawApiRequest('/api/chat/dm', {
          method: 'POST',
          body: { targetUserId },
          requestId,
        })
      );
    },
    sendChatMessage(threadId, payload, requestId) {
      return safeApiCall(() =>
        rawApiRequest(`/api/chat/threads/${encodeURIComponent(threadId)}/messages`, {
          method: 'POST',
          body: payload,
          requestId,
        })
      );
    },
    toggleChatReaction(threadId, messageId, emoji, requestId) {
      return safeApiCall(() =>
        rawApiRequest<{ messageId: string; reactions: Record<string, string[]> }>(
          `/api/chat/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(messageId)}/reactions`,
          {
            method: 'POST',
            body: { emoji },
            requestId,
          }
        )
      );
    },
    sendChatResetLink(threadId, postInChat, requestId) {
      return safeApiCall(() =>
        rawApiRequest(`/api/chat/threads/${encodeURIComponent(threadId)}/reset-link`, {
          method: 'POST',
          body: { postInChat },
          requestId,
        })
      );
    },
  };
}
