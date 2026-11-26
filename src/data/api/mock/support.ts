import { ApiError, ChatThreadView, GuestMessage, SupportApi, paginateArray } from '../types';
import { MockStore } from './state';

export function createMockSupportApi(store: MockStore): SupportApi {
  return {
    guestStart(nim, message, requestId) {
      return store.runMutation(
        'support.guestStart',
        requestId,
        () => {
          const ref = `gref-${Date.now().toString(36)}`;
          const token = `gtok-${Math.random().toString(36).slice(2, 10)}`;
          const msg: GuestMessage = {
            id: `gmsg-${Date.now().toString(36)}`,
            sender: 'guest',
            senderName: `NIM ${nim}`,
            body: message,
            createdAt: new Date().toISOString(),
          };
          store.guestThreads.set(ref, { status: 'open', messages: [msg] });
          return { ref, token };
        },
        { requiresAuth: false }
      );
    },
    guestPoll(ref) {
      return store.runQuery(
        () => {
          const entry = store.guestThreads.get(ref);
          return {
            status: entry?.status ?? 'open',
            messages: entry?.messages.filter((m) => m.sender === 'lecturer') ?? [],
          };
        },
        { requiresAuth: false }
      );
    },
    guestMessage(session, message, requestId) {
      return store.runMutation(
        'support.guestMessage',
        requestId,
        () => {
          const entry = store.guestThreads.get(session.ref) ?? { status: 'open', messages: [] };
          const msg: GuestMessage = {
            id: `gmsg-${Date.now().toString(36)}`,
            sender: 'guest',
            senderName: 'Guest',
            body: message,
            createdAt: new Date().toISOString(),
          };
          entry.messages.push(msg);
          store.guestThreads.set(session.ref, entry);
          return {
            message: msg,
            statusNotice: 'Message received. A lecturer will reply here if the account is registered.',
          };
        },
        { requiresAuth: false }
      );
    },
    listInbox(params) {
      return store.runQuery(() => {
        store.assertAdmin();
        const items = store.isEmptyMode() ? [] : store.supportInbox;
        const paged = paginateArray(items, params);
        return {
          ...paged,
          conversations: JSON.parse(JSON.stringify(items)),
          maxActiveLimit: 3,
        };
      });
    },
    inboxAction(conversationId, action, requestId) {
      return store.runMutation('support.inboxAction', requestId, () => {
        store.assertAdmin();
        const conv = store.supportInbox.find((c) => c.id === conversationId);
        if (!conv) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Conversation not found.' });
        if (action === 'mark_read') conv.unreadByLecturer = 0;
        else if (action === 'resolve') conv.status = 'resolved';
        else if (action === 'claim') conv.status = 'active';
        else if (action === 'release') conv.status = 'held';
        else if (action === 'verify') conv.verifiedBy = store.currentUser?.id ?? 'adm-1';
        conv.updatedAt = new Date().toISOString();
        return { ok: true };
      });
    },
    inboxReply(conversationId, body, requestId) {
      return store.runMutation('support.inboxReply', requestId, () => {
        store.assertAdmin();
        const conv = store.supportInbox.find((c) => c.id === conversationId);
        if (!conv) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Conversation not found.' });
        conv.messages.push({
          id: `sup-msg-${Date.now().toString(36)}`,
          sender: 'lecturer',
          senderName: store.currentUser?.name ?? 'Administrator',
          body,
          createdAt: new Date().toISOString(),
        });
        conv.updatedAt = new Date().toISOString();
        return { ok: true };
      });
    },
    inboxResetLink(conversationId, requestId) {
      return store.runMutation('support.inboxResetLink', requestId, () => {
        store.assertAdmin();
        const conv = store.supportInbox.find((c) => c.id === conversationId);
        if (!conv) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Conversation not found.' });
        return {
          token: `mock-reset-${conv.nim}-${Date.now().toString(36)}`,
          studentName: conv.studentName,
        };
      });
    },
    reportProblem(_payload, requestId) {
      return store.runMutation('support.reportProblem', requestId, () => ({ ok: true }));
    },
    listChatThreads(params) {
      return store.runQuery(() => {
        store.assertAcademic();
        const list = store.isEmptyMode() ? [] : store.chatThreads;
        const paged = paginateArray(list, params);
        return {
          ...paged,
          threads: JSON.parse(JSON.stringify(list)),
          contacts: JSON.parse(JSON.stringify(store.chatContacts)),
          onlineUserIds: store.currentUser ? [store.currentUser.id] : [],
        };
      });
    },
    markChatRead(threadId, requestId) {
      return store.runMutation('support.markChatRead', requestId, () => {
        store.assertAcademic();
        const t = store.chatThreads.find((th) => th.id === threadId);
        const nowMs = Date.now();
        if (t) {
          t.unreadCount = 0;
          const uid = store.currentUser?.id ?? 'lec-elena';
          t.readReceipts = { ...(t.readReceipts ?? {}), [uid]: nowMs };
        }
        return { ok: true, lastReadAtMs: nowMs };
      });
    },
    startDm(targetUserId, requestId) {
      return store.runMutation('support.startDm', requestId, () => {
        store.assertAcademic();
        const existing = store.chatThreads.find(
          (t) => t.kind === 'dm' && t.participantIds.includes(targetUserId)
        );
        if (existing) return { thread: existing };
        const contact = store.chatContacts.find((c) => c.id === targetUserId);
        const thread: ChatThreadView = {
          id: `chat-dm-${Date.now().toString(36)}`,
          kind: 'dm',
          title: contact?.name ?? 'Pesan Langsung',
          subtitle: contact?.nim ? `NIM ${contact.nim}` : 'Percakapan langsung',
          studentId: contact?.role === 'mahasiswa' ? contact.id : undefined,
          studentNim: contact?.nim,
          participantIds: [store.currentUser?.id ?? 'lec-elena', targetUserId],
          updatedAt: 'Baru saja',
          updatedAtMs: Date.now(),
          messages: [],
          unreadCount: 0,
          readReceipts: {},
        };
        store.chatThreads.unshift(thread);
        return { thread };
      });
    },
    sendChatMessage(threadId, payload, requestId) {
      return store.runMutation('support.sendChatMessage', requestId, () => {
        store.assertAcademic();
        const thread = store.chatThreads.find((t) => t.id === threadId);
        if (!thread) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Thread not found.' });
        const nowMs = Date.now();
        const message = {
          id: `cmsg-${nowMs.toString(36)}`,
          threadId,
          senderId: store.currentUser?.id ?? 'lec-elena',
          senderName: store.currentUser?.name ?? 'User',
          senderRole: store.currentUser?.role ?? 'dosen',
          body: payload.body,
          attachment: payload.attachment,
          reactions: {},
          createdAt: new Date(nowMs).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false }),
          createdAtMs: nowMs,
        };
        thread.messages.push(message);
        thread.updatedAt = 'Baru saja';
        thread.updatedAtMs = nowMs;
        return { message, thread };
      });
    },
    toggleChatReaction(threadId, messageId, emoji, requestId) {
      return store.runMutation('support.toggleChatReaction', requestId, () => {
        store.assertAcademic();
        const thread = store.chatThreads.find((t) => t.id === threadId);
        const msg = thread?.messages.find((m) => m.id === messageId);
        if (!msg) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Message not found.' });
        const uid = store.currentUser?.id ?? 'lec-elena';
        const next: Record<string, string[]> = { ...(msg.reactions ?? {}) };
        const users = next[emoji] ?? [];
        const updated = users.includes(uid) ? users.filter((id) => id !== uid) : [...users, uid];
        if (updated.length > 0) next[emoji] = updated;
        else delete next[emoji];
        msg.reactions = next;
        return { messageId, reactions: next };
      });
    },
    sendChatResetLink(threadId, _postInChat, requestId) {
      return store.runMutation('support.sendChatResetLink', requestId, () => {
        store.assertAdmin();
        const thread = store.chatThreads.find((t) => t.id === threadId);
        if (!thread) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Thread not found.' });
        return {
          token: `mock-reset-${Date.now().toString(36)}`,
          expiresInMinutes: 30,
          studentName: thread.title,
          studentNim: thread.studentNim ?? '000000',
          thread,
        };
      });
    },
  };
}
