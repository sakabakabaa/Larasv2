import assert from 'node:assert/strict';
import test from 'node:test';
import { createMockAdminApi } from '../../src/data/api/mock/admin.ts';
import { createMockAuthApi } from '../../src/data/api/mock/auth.ts';
import { createMockSupportApi } from '../../src/data/api/mock/support.ts';
import { MOCK_ADMIN_USER, MOCK_LECTURER_USER, MockStore } from '../../src/data/api/mock/state.ts';
import {
  INITIAL_ADMIN_USERS_FILTERS,
  PIPELINE_LABEL_MAP,
  PRIORITY_LABEL_MAP,
  REPORT_CATEGORY_OPTIONS,
  SOURCE_LABEL_MAP,
  adminUsersFilterReducer,
  buildAdminTicketsQuery,
  buildAdminUsersQuery,
  formatAgeMinutesIndonesian,
  formatSlaRemainingIndonesian,
  getInitialsFromName,
  getSlaBadgeMeta,
  groupTicketsByPipeline,
} from '../../src/shared/adminCrm.ts';
import { resetI18nStore, setCurrentLocale } from '../../src/i18n/store.ts';
import {
  resolvePathDeepLink,
  resolveRouteRedirect,
} from '../../src/shared/navigation.ts';

function setupMockCrm() {
  const store = new MockStore({ mode: 'normal', latencyRangeMs: [0, 0], initialSignedIn: false });
  const auth = createMockAuthApi(store);
  const admin = createMockAdminApi(store);
  const support = createMockSupportApi(store);
  return { store, auth, admin, support };
}

test('adminCrm pure helpers format ages, SLA labels, queries, reducer state, and pipeline grouping', () => {
  try {
    setCurrentLocale('id');
    assert.equal(formatAgeMinutesIndonesian(0), 'Baru saja');
    assert.equal(formatAgeMinutesIndonesian(42), '42 mnt');
    assert.equal(formatAgeMinutesIndonesian(125), '2 jam 5 mnt');
    assert.equal(formatAgeMinutesIndonesian(1500), '1 hr 1 jam');

    assert.equal(getSlaBadgeMeta('ok').label, 'Dalam SLA');
    assert.equal(getSlaBadgeMeta('warning').label, 'Dekat batas SLA');
    assert.equal(getSlaBadgeMeta('breached').label, 'Lewat SLA');
    assert.equal(PIPELINE_LABEL_MAP.baru, 'Baru');
    assert.equal(PRIORITY_LABEL_MAP.urgent, 'Mendesak');
    assert.equal(SOURCE_LABEL_MAP.in_app, 'Dalam aplikasi');
    assert.equal(REPORT_CATEGORY_OPTIONS[0].label, 'Akun & Akses');

    const now = Date.UTC(2026, 10, 26, 12, 0, 0);
    assert.equal(
      formatSlaRemainingIndonesian(new Date(now + 90 * 60_000).toISOString(), 'baru', now),
      'Sisa 1 jam 30 mnt'
    );
    assert.equal(
      formatSlaRemainingIndonesian(new Date(now - 35 * 60_000).toISOString(), 'ditangani', now),
      'Terlambat 35 mnt'
    );
    assert.equal(
      formatSlaRemainingIndonesian(new Date(now - 35 * 60_000).toISOString(), 'selesai', now),
      'Tuntas'
    );

    // Switching locale updates dynamic label maps and duration/SLA formatters
    setCurrentLocale('en');
    assert.equal(formatAgeMinutesIndonesian(0), 'Just now');
    assert.equal(formatAgeMinutesIndonesian(42), '42m');
    assert.equal(formatAgeMinutesIndonesian(125), '2h 5m');
    assert.equal(formatAgeMinutesIndonesian(1500), '1d 1h');
    assert.equal(getSlaBadgeMeta('ok').label, 'Within SLA');
    assert.equal(getSlaBadgeMeta('warning').label, 'Near SLA limit');
    assert.equal(getSlaBadgeMeta('breached').label, 'SLA breached');
    assert.equal(PIPELINE_LABEL_MAP.baru, 'New');
    assert.equal(PRIORITY_LABEL_MAP.urgent, 'Urgent');
    assert.equal(SOURCE_LABEL_MAP.in_app, 'In-app');
    assert.equal(REPORT_CATEGORY_OPTIONS[0].label, 'Account & Access');
    assert.equal(
      formatSlaRemainingIndonesian(new Date(now + 90 * 60_000).toISOString(), 'baru', now),
      '1h 30m left'
    );
    assert.equal(
      formatSlaRemainingIndonesian(new Date(now - 35 * 60_000).toISOString(), 'ditangani', now),
      'Overdue 35m'
    );
    assert.equal(
      formatSlaRemainingIndonesian(new Date(now - 35 * 60_000).toISOString(), 'selesai', now),
      'Resolved'
    );
  } finally {
    resetI18nStore();
  }

  // Reducer resets page to 1 when filters/pageSize change
  let state = adminUsersFilterReducer(INITIAL_ADMIN_USERS_FILTERS, { type: 'setPage', page: 3 });
  assert.equal(state.page, 3);
  state = adminUsersFilterReducer(state, { type: 'setQuery', query: 'maya' });
  assert.equal(state.page, 1);
  assert.equal(state.query, 'maya');
  state = adminUsersFilterReducer(state, { type: 'setPage', page: 2 });
  state = adminUsersFilterReducer(state, { type: 'setRole', role: 'dosen' });
  assert.equal(state.page, 1);
  assert.equal(state.role, 'dosen');
  state = adminUsersFilterReducer(state, { type: 'setPageSize', pageSize: 200 });
  assert.equal(state.pageSize, 100);
  state = adminUsersFilterReducer(state, { type: 'reset' });
  assert.deepEqual(state, INITIAL_ADMIN_USERS_FILTERS);

  assert.equal(
    buildAdminUsersQuery({ query: 'maya', role: 'mahasiswa', status: 'active', lastLogin: '7d', page: 2, pageSize: 25 }),
    'query=maya&role=mahasiswa&status=active&lastLogin=7d&page=2&pageSize=25'
  );
  assert.equal(
    buildAdminTicketsQuery({ status: 'baru', source: 'guest', query: 'otp', page: 1 }),
    'status=baru&source=guest&query=otp&page=1'
  );

  assert.equal(getInitialsFromName('Maya Chen'), 'MC');
  assert.equal(getInitialsFromName('Administrator'), 'AD');

  const grouped = groupTicketsByPipeline([
    { id: '1', pipelineStatus: 'baru' },
    { id: '2', pipelineStatus: 'selesai' },
    { id: '3', pipelineStatus: 'baru' },
  ]);
  assert.equal(grouped.baru.length, 2);
  assert.equal(grouped.ditangani.length, 0);
  assert.equal(grouped.menunggu_pengguna.length, 0);
  assert.equal(grouped.selesai.length, 1);
});

test('navigation supports admin_user and dukungan ticketRef deep links while protecting non-admin roles', () => {
  assert.deepEqual(resolvePathDeepLink('/', '', 'admin', '#/admin/pengguna/stu-maya'), {
    route: { view: 'admin_user', userId: 'stu-maya' },
    openAssistantPanel: false,
  });
  assert.deepEqual(resolvePathDeepLink('/admin/pengguna/lec-elena', '', 'admin'), {
    route: { view: 'admin_user', userId: 'lec-elena' },
    openAssistantPanel: false,
  });
  assert.deepEqual(resolvePathDeepLink('/pengguna/stu-2', '', 'admin'), {
    route: { view: 'admin_user', userId: 'stu-2' },
    openAssistantPanel: false,
  });
  assert.deepEqual(resolvePathDeepLink('/', '', 'admin', '#/admin/dukungan/TIK-102'), {
    route: { view: 'dukungan', ticketRef: 'TIK-102' },
    openAssistantPanel: false,
  });

  // Non-admin roles cannot access admin_user or dukungan
  const stuAttempt = resolvePathDeepLink('/', '', 'mahasiswa', '#/admin/pengguna/stu-maya');
  assert.deepEqual(stuAttempt?.route, { view: 'beranda' });
  assert.equal(stuAttempt?.redirectedFrom, 'admin_user');

  const lecAttempt = resolveRouteRedirect({ view: 'dukungan', ticketRef: 'TIK-102' }, 'dosen');
  assert.deepEqual(lecAttempt.route, { view: 'beranda' });
  assert.equal(lecAttempt.redirectedFrom, 'dukungan');
});

test('mock admin CRM API supports overview, directory filters, User 360 isolation, pipeline, linking ambiguity, and reporter isolation', async () => {
  const { store, auth, admin, support } = setupMockCrm();

  // Sign in as admin
  const loginAdmin = await auth.login(MOCK_ADMIN_USER.email, 'admin123', 'req-login-adm');
  assert.equal(loginAdmin.ok, true);

  // Overview & support summary
  const overviewRes = await admin.getOverview();
  assert.equal(overviewRes.ok, true);
  if (!overviewRes.ok) return;
  assert.equal(overviewRes.data.openTickets >= 3, true);
  assert.equal(overviewRes.data.errors24h, 0);
  assert.equal(overviewRes.data.failedAiCalls24h, 0);
  assert.equal(overviewRes.data.recentAudit.length > 0, true);

  const sumRes = await admin.getSupportSummary();
  assert.equal(sumRes.ok, true);
  if (sumRes.ok) {
    assert.equal(sumRes.data.openTickets, overviewRes.data.openTickets);
  }

  // Directory filters
  const lecDir = await admin.listUsersDirectory({ role: 'dosen', page: 1, pageSize: 10 });
  assert.equal(lecDir.ok, true);
  if (lecDir.ok) {
    assert.equal(lecDir.data.users.every((u) => u.role === 'dosen'), true);
  }

  const neverLoginDir = await admin.listUsersDirectory({ lastLogin: 'never', page: 1, pageSize: 50 });
  assert.equal(neverLoginDir.ok, true);
  if (neverLoginDir.ok) {
    assert.equal(neverLoginDir.data.users.every((u) => u.lastLoginAt === null), true);
  }

  // User 360 has zero grade/submission keys
  const stu = store.workspace.students[0];
  const u360Res = await admin.getUser360(stu.id);
  assert.equal(u360Res.ok, true);
  if (u360Res.ok) {
    const rawKeys = Object.keys(u360Res.data);
    assert.equal(rawKeys.includes('grades'), false);
    assert.equal(rawKeys.includes('submissions'), false);
    assert.equal(u360Res.data.profile.id, stu.id);
    assert.deepEqual(u360Res.data.recentErrors, []);
  }

  // Ticket pipeline, reply, internal notes & account linking
  const detailBefore = await admin.getTicketDetail('TIK-102');
  assert.equal(detailBefore.ok, true);
  if (!detailBefore.ok) return;
  assert.equal(detailBefore.data.ticket.linkedUserId, null);
  assert.equal(detailBefore.data.ticket.internalNotes.length >= 1, true);

  const notFoundLink = await admin.linkTicketUser('TIK-102', { nim: '99999999' }, 'req-link-404');
  assert.equal(notFoundLink.ok, false);
  if (!notFoundLink.ok) {
    assert.equal(notFoundLink.error.status, 404);
  }

  // Inject duplicate NIM to test 409 AMBIGUOUS_USER_MATCH
  const dupStu = store.workspace.students[1];
  store.studentAccountOverrides.set(dupStu.id, { nim: stu.nim });
  const ambigLink = await admin.linkTicketUser('TIK-102', { nim: stu.nim }, 'req-link-409');
  assert.equal(ambigLink.ok, false);
  if (!ambigLink.ok) {
    assert.equal(ambigLink.error.status, 409);
    assert.equal(ambigLink.error.code, 'AMBIGUOUS_USER_MATCH');
  }

  // Exact email links cleanly
  const okLink = await admin.linkTicketUser('TIK-102', { email: stu.email }, 'req-link-ok');
  assert.equal(okLink.ok, true);
  if (okLink.ok) {
    assert.equal(okLink.data.ticket.linkedUser?.id, stu.id);
  }

  // Verify guest & issue reset link
  const verifyRes = await support.inboxAction('TIK-102', 'verify', 'req-verify-guest');
  assert.equal(verifyRes.ok, true);
  const resetRes = await support.inboxResetLink('TIK-102', 'req-reset-guest');
  assert.equal(resetRes.ok, true);

  // Add internal note & reply on TIK-103 (lecturer's ticket)
  const addNoteRes = await admin.addTicketInternalNote(
    'TIK-103',
    'RAHASIA_ADMIN_INTERNAL_ONLY',
    'req-note-103'
  );
  assert.equal(addNoteRes.ok, true);

  const patchPipe = await admin.updateTicket(
    'TIK-103',
    { pipelineStatus: 'ditangani', priority: 'high' },
    'req-patch-103'
  );
  assert.equal(patchPipe.ok, true);

  // Guest poll must never leak internal notes
  const guestPoll = await support.guestPoll('TIK-102', 'tok');
  assert.equal(guestPoll.ok, true);
  if (guestPoll.ok) {
    assert.equal(JSON.stringify(guestPoll.data).includes('Catatan internal admin'), false);
  }

  // Sign in as lecturer and verify my-tickets never leaks internal notes & submitReport/replyMyTicket work
  const loginLec = await auth.login(MOCK_LECTURER_USER.email, 'lecturer123', 'req-login-lec');
  assert.equal(loginLec.ok, true);

  const myTicketsRes = await support.listMyTickets();
  assert.equal(myTicketsRes.ok, true);
  if (myTicketsRes.ok) {
    const t103 = myTicketsRes.data.tickets.find((t) => t.ref === 'TIK-103');
    assert.ok(t103);
    assert.equal(JSON.stringify(t103).includes('RAHASIA_ADMIN_INTERNAL_ONLY'), false);
  }

  const myDetailRes = await support.getMyTicket('TIK-103');
  assert.equal(myDetailRes.ok, true);
  if (myDetailRes.ok) {
    assert.equal('internalNotes' in myDetailRes.data.ticket, false);
    assert.equal(JSON.stringify(myDetailRes.data).includes('RAHASIA_ADMIN_INTERNAL_ONLY'), false);
  }

  const reportRes = await support.submitReport(
    {
      category: 'permintaan_roster',
      subject: 'Aktivasi 1 mahasiswa susulan',
      message: 'Mohon aktivasi NIM 230699999 pada DATA-101.',
    },
    'req-submit-rep'
  );
  assert.equal(reportRes.ok, true);
  if (!reportRes.ok) return;
  const createdRef = reportRes.data.ticket.ref;

  const replyMine = await support.replyMyTicket(createdRef, 'NIM sudah saya cek ulang.', 'req-reply-mine');
  assert.equal(replyMine.ok, true);
  if (replyMine.ok) {
    assert.equal(replyMine.data.ticket.messages?.length, 2);
  }

  // Cannot access someone else's ticket
  const forbiddenOther = await support.getMyTicket('TIK-104');
  assert.equal(forbiddenOther.ok, false);
  if (!forbiddenOther.ok) {
    assert.equal(forbiddenOther.error.status, 403);
  }
});
