import {
  ApiError,
  ChatThreadView,
  GuestMessage,
  InAppReportCategory,
  ReporterMessageDTO,
  ReporterTicketDTO,
  SupportApi,
  paginateArray,
} from '../types';
import { MockCrmTicketRecord, MockStore } from './state';
import {
  GUEST_NAME_VERIFY_MAX_ATTEMPTS,
  maskStudentName,
  normalizeGuestFullName,
} from '../../../shared/guestVerification';

function toReporterMessages(ticket: MockCrmTicketRecord): ReporterMessageDTO[] {
  return ticket.messages.map((m) => ({
    id: m.id,
    sender: m.senderRole === 'admin' || m.senderRole === 'support' || m.senderRole === 'lecturer' ? 'support' : 'user',
    senderName: m.senderName,
    body: m.body,
    createdAt: m.createdAt,
  }));
}

function toReporterTicket(ticket: MockCrmTicketRecord, includeMessages: boolean): ReporterTicketDTO {
  const dto: ReporterTicketDTO = {
    id: ticket.id,
    ref: ticket.ref,
    source: 'in_app',
    status: ticket.pipelineStatus === 'selesai' ? 'resolved' : 'open',
    pipelineStatus: ticket.pipelineStatus,
    category: ticket.category,
    subject: ticket.subject,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
  };
  if (includeMessages) {
    dto.messages = toReporterMessages(ticket);
  }
  return dto;
}

export function createMockSupportApi(store: MockStore): SupportApi {
  const mockChallenges = new Map<
    string,
    { studentId: string; nim: string; fullName: string; attempts: number; exp: number }
  >();
  const mockVerifications = new Map<
    string,
    { studentId: string; nim: string; exp: number }
  >();

  return {
    guestCheckNim(nim, requestId) {
      return store.runMutation(
        'support.guestCheckNim',
        requestId,
        () => {
          const clean = nim.trim().toLowerCase().replace(/@student\.upi\.edu$/i, '');
          if (!clean) {
            throw new ApiError({
              code: 'INVALID_INPUT',
              status: 400,
              message: 'Please enter a valid NIM.',
            });
          }
          const matches = store
            .findUsersForTicketLink({ nim: clean })
            .filter((u) => u.role === 'mahasiswa');
          const student = matches[0];
          if (!student) {
            return { found: false as const };
          }
          const challengeToken = `mchal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
          mockChallenges.set(challengeToken, {
            studentId: student.id,
            nim: student.nim ?? clean,
            fullName: student.name,
            attempts: 0,
            exp: Date.now() + 10 * 60_000,
          });
          return {
            found: true as const,
            maskedName: maskStudentName(student.name),
            challengeToken,
            maxAttempts: GUEST_NAME_VERIFY_MAX_ATTEMPTS,
          };
        },
        { requiresAuth: false }
      );
    },
    guestVerifyName(challengeToken, fullName, requestId) {
      return store.runMutation(
        'support.guestVerifyName',
        requestId,
        () => {
          const entry = mockChallenges.get(challengeToken);
          if (!entry || entry.exp <= Date.now()) {
            mockChallenges.delete(challengeToken);
            throw new ApiError({
              code: 'CHALLENGE_EXPIRED',
              status: 400,
              message: 'Verification session expired. Please check your NIM again.',
            });
          }
          if (entry.attempts >= GUEST_NAME_VERIFY_MAX_ATTEMPTS) {
            throw new ApiError({
              code: 'RATE_LIMITED',
              status: 429,
              message: 'Too many incorrect name attempts. Please check your NIM again.',
            });
          }
          const submitted = normalizeGuestFullName(fullName);
          const expected = normalizeGuestFullName(entry.fullName);
          if (!submitted || submitted !== expected) {
            entry.attempts += 1;
            return {
              verified: false as const,
              remainingAttempts: Math.max(0, GUEST_NAME_VERIFY_MAX_ATTEMPTS - entry.attempts),
            };
          }
          mockChallenges.delete(challengeToken);
          const verificationToken = `mver-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
          mockVerifications.set(verificationToken, {
            studentId: entry.studentId,
            nim: entry.nim,
            exp: Date.now() + 15 * 60_000,
          });
          return {
            verified: true as const,
            verificationToken,
            displayName: entry.fullName,
            nim: entry.nim,
          };
        },
        { requiresAuth: false }
      );
    },
    guestStart(nim, message, requestId, options) {
      return store.runMutation(
        'support.guestStart',
        requestId,
        () => {
          const cleanNim = nim.trim().toLowerCase().replace(/@student\.upi\.edu$/i, '');
          if (options?.verificationToken) {
            const verified = mockVerifications.get(options.verificationToken);
            if (!verified || verified.exp <= Date.now() || verified.nim.toLowerCase() !== cleanNim) {
              throw new ApiError({
                code: 'FORBIDDEN',
                status: 403,
                message: 'Identity verification expired or invalid. Please verify your NIM and name again.',
              });
            }
          }
          const ref = `gs-${Date.now().toString(36)}`;
          const token = `gtok-${Math.random().toString(36).slice(2, 10)}`;
          const nowIso = new Date().toISOString();
          const msg: GuestMessage = {
            id: `gmsg-${Date.now().toString(36)}`,
            sender: 'guest',
            senderName: `NIM ${nim}`,
            body: message,
            createdAt: nowIso,
          };
          store.guestThreads.set(ref, { status: 'open', messages: [msg] });
          const matched = store.findUsersForTicketLink({ nim: cleanNim });
          const singleMatch = matched.length === 1 ? matched[0] : null;
          store.crmTickets.unshift({
            id: ref,
            ref,
            source: 'guest',
            status: 'open',
            pipelineStatus: 'baru',
            priority: 'normal',
            category: options?.category ?? 'akun',
            subject: options?.subject?.trim() || `Bantuan tamu NIM ${nim}`,
            assigneeId: null,
            linkedUserId: singleMatch?.id ?? null,
            linkedByAdminId: null,
            verifiedBy: null,
            slaDueAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
            firstResponseAt: null,
            resolvedAt: null,
            unreadCount: 1,
            messages: [
              {
                id: msg.id,
                senderId: singleMatch?.id ?? null,
                senderName: `Tamu (NIM ${nim})`,
                senderRole: 'guest',
                body: message,
                createdAtLabel: 'Baru saja',
                createdAt: nowIso,
                actedByAdminId: null,
                actedByAdminName: null,
              },
            ],
            internalNotes: [],
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          return { ref, token };
        },
        { requiresAuth: false }
      );
    },
    guestPoll(ref) {
      return store.runQuery(
        () => {
          const entry = store.guestThreads.get(ref);
          const crm = store.crmTickets.find((t) => t.ref === ref || t.id === ref);
          const staffMessages: GuestMessage[] = crm
            ? crm.messages
                .filter((m) => m.senderRole === 'admin' || m.senderRole === 'lecturer')
                .map((m) => ({
                  id: m.id,
                  sender: 'lecturer',
                  senderName: m.senderName,
                  body: m.body,
                  createdAt: m.createdAt,
                }))
            : entry?.messages.filter((m) => m.sender === 'lecturer') ?? [];
          return {
            status: crm?.status ?? entry?.status ?? 'open',
            messages: staffMessages,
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
          const nowIso = new Date().toISOString();
          const msg: GuestMessage = {
            id: `gmsg-${Date.now().toString(36)}`,
            sender: 'guest',
            senderName: 'Guest',
            body: message,
            createdAt: nowIso,
          };
          entry.messages.push(msg);
          store.guestThreads.set(session.ref, entry);
          const crm = store.crmTickets.find((t) => t.ref === session.ref || t.id === session.ref);
          if (crm) {
            crm.messages.push({
              id: msg.id,
              senderId: crm.linkedUserId,
              senderName: 'Tamu',
              senderRole: 'guest',
              body: message,
              createdAtLabel: 'Baru saja',
              createdAt: nowIso,
              actedByAdminId: null,
              actedByAdminName: null,
            });
            crm.unreadCount += 1;
            crm.updatedAt = nowIso;
          }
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
        const crm = store.crmTickets.find((t) => t.ref === conversationId || t.id === conversationId);
        if (!conv && !crm) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Conversation not found.' });
        }
        const nowIso = new Date().toISOString();
        if (conv) {
          if (action === 'mark_read') conv.unreadByLecturer = 0;
          else if (action === 'resolve') conv.status = 'resolved';
          else if (action === 'claim') conv.status = 'active';
          else if (action === 'release') conv.status = 'held';
          else if (action === 'verify') conv.verifiedBy = store.currentUser?.id ?? 'adm-1';
          conv.updatedAt = nowIso;
        }
        if (crm) {
          if (action === 'mark_read') crm.unreadCount = 0;
          else if (action === 'resolve') {
            crm.status = 'resolved';
            crm.pipelineStatus = 'selesai';
            crm.resolvedAt = nowIso;
          } else if (action === 'claim') {
            crm.status = 'open';
            if (crm.pipelineStatus === 'baru') crm.pipelineStatus = 'ditangani';
            crm.assigneeId = store.currentUser?.id ?? crm.assigneeId;
          } else if (action === 'release') {
            crm.status = 'held';
          } else if (action === 'verify') {
            crm.verifiedBy = store.currentUser?.id ?? 'adm-1';
          }
          crm.updatedAt = nowIso;
        }
        return { ok: true };
      });
    },
    inboxReply(conversationId, body, requestId) {
      return store.runMutation('support.inboxReply', requestId, () => {
        store.assertAdmin();
        const conv = store.supportInbox.find((c) => c.id === conversationId);
        const crm = store.crmTickets.find((t) => t.ref === conversationId || t.id === conversationId);
        if (!conv && !crm) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Conversation not found.' });
        }
        const nowIso = new Date().toISOString();
        const msgId = `sup-msg-${Date.now().toString(36)}`;
        if (conv) {
          conv.messages.push({
            id: msgId,
            sender: 'lecturer',
            senderName: store.currentUser?.name ?? 'Administrator',
            body,
            createdAt: nowIso,
          });
          conv.updatedAt = nowIso;
        }
        if (crm) {
          crm.messages.push({
            id: msgId,
            senderId: store.currentUser?.id ?? 'adm-1',
            senderName: store.currentUser?.name ?? 'Administrator',
            senderRole: 'admin',
            body,
            createdAtLabel: 'Baru saja',
            createdAt: nowIso,
            actedByAdminId: null,
            actedByAdminName: null,
          });
          if (!crm.firstResponseAt) crm.firstResponseAt = nowIso;
          crm.unreadCount = 0;
          crm.updatedAt = nowIso;
        }
        return { ok: true };
      });
    },
    inboxResetLink(conversationId, requestId) {
      return store.runMutation('support.inboxResetLink', requestId, () => {
        store.assertAdmin();
        const conv = store.supportInbox.find((c) => c.id === conversationId);
        const crm = store.crmTickets.find((t) => t.ref === conversationId || t.id === conversationId);
        if (!conv && !crm) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Conversation not found.' });
        }
        const linked = crm?.linkedUserId ? store.findAnyUserById(crm.linkedUserId) : null;
        if (crm && (!linked || !crm.verifiedBy)) {
          throw new ApiError({
            code: 'PRECONDITION_FAILED',
            status: 409,
            message: 'Verifikasi tamu dan tautkan akun mahasiswa terlebih dahulu sebelum menerbitkan tautan reset.',
          });
        }
        const nimLabel = conv?.nim ?? linked?.nim ?? '000000';
        return {
          token: `mock-reset-${nimLabel}-${Date.now().toString(36)}`,
          studentName: conv?.studentName ?? linked?.name ?? 'Mahasiswa',
        };
      });
    },
    reportProblem(payload, requestId) {
      return store.runMutation('support.reportProblem', requestId, () => {
        if (store.currentUser && (store.currentUser.role === 'dosen' || store.currentUser.role === 'mahasiswa')) {
          const validCats: InAppReportCategory[] = [
            'akun',
            'permintaan_roster',
            'masalah_teknis',
            'ai_assistant',
            'lainnya',
          ];
          const category: InAppReportCategory = validCats.includes(payload.category as InAppReportCategory)
            ? (payload.category as InAppReportCategory)
            : 'masalah_teknis';
          const nowIso = new Date().toISOString();
          const ref = `TIK-${105 + store.crmTickets.length}`;
          store.crmTickets.unshift({
            id: `tik-${Date.now().toString(36)}`,
            ref,
            source: 'in_app',
            status: 'open',
            pipelineStatus: 'baru',
            priority: 'normal',
            category,
            subject: payload.summary.trim() || `[${payload.category}] Laporan masalah`,
            assigneeId: null,
            linkedUserId: store.currentUser.id,
            linkedByAdminId: null,
            verifiedBy: null,
            slaDueAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
            firstResponseAt: null,
            resolvedAt: null,
            unreadCount: 1,
            messages: [
              {
                id: `tik-msg-${Date.now().toString(36)}`,
                senderId: store.currentUser.id,
                senderName: store.currentUser.name,
                senderRole: store.currentUser.role,
                body: (payload.details || payload.summary).trim(),
                createdAtLabel: 'Baru saja',
                createdAt: nowIso,
                actedByAdminId: null,
                actedByAdminName: null,
              },
            ],
            internalNotes: [],
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }
        return { ok: true };
      });
    },
    submitReport(payload, requestId) {
      return store.runMutation('support.submitReport', requestId, () => {
        store.assertAcademic();
        const user = store.currentUser!;
        const subject = payload.subject.trim();
        const message = payload.message.trim();
        if (!subject || !message) {
          throw new ApiError({
            code: 'INVALID_INPUT',
            status: 400,
            message: 'Subjek dan pesan laporan wajib diisi.',
          });
        }
        const nowIso = new Date().toISOString();
        const ref = `TIK-${105 + store.crmTickets.length}`;
        const record: MockCrmTicketRecord = {
          id: `tik-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          ref,
          source: 'in_app',
          status: 'open',
          pipelineStatus: 'baru',
          priority: 'normal',
          category: payload.category,
          subject,
          assigneeId: null,
          linkedUserId: user.id,
          linkedByAdminId: null,
          verifiedBy: null,
          slaDueAt: new Date(Date.now() + 24 * 3600_000).toISOString(),
          firstResponseAt: null,
          resolvedAt: null,
          unreadCount: 1,
          messages: [
            {
              id: `tik-msg-${Date.now().toString(36)}`,
              senderId: user.id,
              senderName: user.name,
              senderRole: user.role,
              body: message,
              createdAtLabel: 'Baru saja',
              createdAt: nowIso,
              actedByAdminId: null,
              actedByAdminName: null,
            },
          ],
          internalNotes: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        store.crmTickets.unshift(record);
        return { ticket: toReporterTicket(record, true) };
      });
    },
    listMyTickets() {
      return store.runQuery(() => {
        store.assertAcademic();
        if (store.isEmptyMode()) return { tickets: [] };
        const uid = store.currentUser!.id;
        const mine = store.crmTickets
          .filter((t) => t.source === 'in_app' && t.linkedUserId === uid)
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
        return {
          tickets: mine.map((t) => toReporterTicket(t, false)),
        };
      });
    },
    getMyTicket(ref) {
      return store.runQuery(() => {
        store.assertAcademic();
        const ticket = store.crmTickets.find((t) => t.ref === ref || t.id === ref);
        if (!ticket) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Tiket tidak ditemukan.' });
        }
        if (ticket.source !== 'in_app' || ticket.linkedUserId !== store.currentUser!.id) {
          throw new ApiError({
            code: 'FORBIDDEN',
            status: 403,
            message: 'Anda tidak memiliki akses ke tiket ini.',
          });
        }
        return { ticket: toReporterTicket(ticket, true) };
      });
    },
    replyMyTicket(ref, message, requestId) {
      return store.runMutation('support.replyMyTicket', requestId, () => {
        store.assertAcademic();
        const ticket = store.crmTickets.find((t) => t.ref === ref || t.id === ref);
        if (!ticket) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Tiket tidak ditemukan.' });
        }
        if (ticket.source !== 'in_app' || ticket.linkedUserId !== store.currentUser!.id) {
          throw new ApiError({
            code: 'FORBIDDEN',
            status: 403,
            message: 'Anda tidak memiliki akses ke tiket ini.',
          });
        }
        if (ticket.pipelineStatus === 'selesai') {
          throw new ApiError({
            code: 'TICKET_CLOSED',
            status: 409,
            message: 'Tiket sudah selesai dan tidak dapat menerima balasan baru.',
          });
        }
        const trimmed = message.trim();
        if (!trimmed) {
          throw new ApiError({
            code: 'INVALID_INPUT',
            status: 400,
            message: 'Pesan balasan tidak boleh kosong.',
          });
        }
        const nowIso = new Date().toISOString();
        ticket.messages.push({
          id: `tik-msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          senderId: store.currentUser!.id,
          senderName: store.currentUser!.name,
          senderRole: store.currentUser!.role,
          body: trimmed,
          createdAtLabel: 'Baru saja',
          createdAt: nowIso,
          actedByAdminId: null,
          actedByAdminName: null,
        });
        if (ticket.pipelineStatus === 'menunggu_pengguna') {
          ticket.pipelineStatus = 'ditangani';
        }
        ticket.unreadCount += 1;
        ticket.updatedAt = nowIso;
        return { ticket: toReporterTicket(ticket, true) };
      });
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
