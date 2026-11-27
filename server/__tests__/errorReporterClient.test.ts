import assert from 'node:assert/strict';
import test from 'node:test';
import { createMockAdminApi } from '../../src/data/api/mock/admin.ts';
import { createMockAuthApi } from '../../src/data/api/mock/auth.ts';
import { createMockTelemetryApi } from '../../src/data/api/mock/telemetry.ts';
import {
  MOCK_ADMIN_PASSWORD,
  MOCK_ADMIN_USER,
  MOCK_LECTURER_USER,
  MockStore,
} from '../../src/data/api/mock/state.ts';
import {
  ClientErrorReporter,
  isReportableHttpFailure,
} from '../../src/data/api/errorReporter.ts';
import { ApiError } from '../../src/data/api/types.ts';
import {
  appendServerErrorReference,
  buildAdminErrorsQuery,
  extractUserAgentFamily,
  formatApiErrorForToast,
  formatErrorReferenceCode,
  normalizeRoutePath,
  scrubErrorMessage,
  stripQueryAndHash,
} from '../../src/shared/errorScrubbing.ts';
import {
  resolvePathDeepLink,
  resolveRouteRedirect,
} from '../../src/shared/navigation.ts';

function setupMockErrorsEnv() {
  const store = new MockStore({ mode: 'normal', latencyRangeMs: [0, 0], initialSignedIn: false });
  const auth = createMockAuthApi(store);
  const admin = createMockAdminApi(store);
  const telemetry = createMockTelemetryApi(store);
  return { store, auth, admin, telemetry };
}

test('errorScrubbing removes emails, URL secrets/queries, tokens, long digits, and normalizes routes', () => {
  const scrubbed = scrubErrorMessage(
    'Failed for maya.chen@campus.ac.id at https://user:secret@lms.example.com/api/auth?token=abc123&next=/home#frag with Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3OCJ9.abc12345678 and sk_test_1234567890abcdef and NIM 20240100999'
  );
  assert.ok(!scrubbed.includes('maya.chen@campus.ac.id'));
  assert.ok(!scrubbed.includes('secret@'));
  assert.ok(!scrubbed.includes('token=abc123'));
  assert.ok(!scrubbed.includes('#frag'));
  assert.ok(!scrubbed.includes('eyJhbGci'));
  assert.ok(!scrubbed.includes('sk_test_1234567890abcdef'));
  assert.ok(!scrubbed.includes('20240100999'));
  assert.ok([...scrubbed].length <= 300);

  const longInput = `Error prefix ${'x'.repeat(350)}`;
  assert.equal([...scrubErrorMessage(longInput)].length, 300);

  assert.equal(stripQueryAndHash('https://app.test/api/courses/123?foo=bar#sec'), '/api/courses/123');
  assert.equal(normalizeRoutePath('/api/users/550e8400-e29b-41d4-a716-446655440000/profile?x=1'), '/api/users/:id/profile');
  assert.equal(normalizeRoutePath('/api/tickets/987654/messages'), '/api/tickets/:id/messages');
  assert.equal(normalizeRoutePath('/api/admin/errors/err_1234567/link'), '/api/admin/errors/:id/link');
  assert.equal(normalizeRoutePath('ai:grading'), 'ai:grading');

  assert.equal(
    extractUserAgentFamily('Mozilla/5.0 Chrome/124.0.0.0 Safari/537.36'),
    'Chrome'
  );
  assert.equal(
    extractUserAgentFamily('Mozilla/5.0 Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0'),
    'Edge'
  );
  assert.equal(extractUserAgentFamily('Mozilla/5.0 Firefox/126.0'), 'Firefox');

  assert.equal(formatErrorReferenceCode('req_abcd1234efgh'), 'req_abcd');
  assert.equal(
    appendServerErrorReference('Gagal menyimpan.', 500, 'req_abcd1234efgh'),
    'Gagal menyimpan. · Kode referensi: req_abcd'
  );
  assert.equal(
    appendServerErrorReference('Input tidak valid.', 400, 'req_abcd1234efgh'),
    'Input tidak valid.'
  );
  assert.equal(
    formatApiErrorForToast(
      new ApiError({
        code: 'INTERNAL_ERROR',
        status: 502,
        message: 'Layanan bermasalah.',
        requestId: 'req_xyz987654321',
      }),
      'Fallback'
    ),
    'Layanan bermasalah. · Kode referensi: req_xyz9'
  );
  assert.equal(
    formatApiErrorForToast(
      new ApiError({
        code: 'FORBIDDEN',
        status: 403,
        message: 'Akses ditolak.',
        requestId: 'req_xyz987654321',
      }),
      'Fallback'
    ),
    'Akses ditolak.'
  );

  assert.equal(
    buildAdminErrorsQuery({ source: 'server', status: '5xx', route: '/api/ai', page: 2, pageSize: 25 }),
    'source=server&status=5xx&route=%2Fapi%2Fai&page=2&pageSize=25'
  );
});

test('isReportableHttpFailure filters 4xx, expected auth/impersonation codes, aborted requests, telemetry endpoint, and mock mode', () => {
  assert.equal(isReportableHttpFailure({ path: '/api/courses', status: 500 }), true);
  assert.equal(isReportableHttpFailure({ path: '/api/courses', status: 503 }), true);
  assert.equal(isReportableHttpFailure({ path: '/api/courses', status: 0, code: 'NETWORK_ERROR' }), true);

  assert.equal(isReportableHttpFailure({ path: '/api/courses', status: 400 }), false);
  assert.equal(isReportableHttpFailure({ path: '/api/courses', status: 401 }), false);
  assert.equal(isReportableHttpFailure({ path: '/api/courses', status: 403 }), false);
  assert.equal(isReportableHttpFailure({ path: '/api/courses', status: 404 }), false);
  assert.equal(isReportableHttpFailure({ path: '/api/courses', status: 409 }), false);
  assert.equal(isReportableHttpFailure({ path: '/api/courses', status: 429 }), false);
  assert.equal(
    isReportableHttpFailure({ path: '/api/courses', status: 500, code: 'IMPERSONATION_READ_ONLY' }),
    false
  );
  assert.equal(
    isReportableHttpFailure({ path: '/api/courses', status: 500, code: 'STEP_UP_REQUIRED' }),
    false
  );
  assert.equal(
    isReportableHttpFailure({ path: '/api/courses', status: 0, code: 'ABORTED', isAborted: true }),
    false
  );
  assert.equal(
    isReportableHttpFailure({ path: '/api/telemetry/client-error?retry=1', status: 500 }),
    false
  );
  assert.equal(
    isReportableHttpFailure({ path: '/api/courses', status: 500, isMock: true }),
    false
  );
});

test('ClientErrorReporter enforces auth gate, cooldown, dedup, session cap, 429 backoff, logout reset, and rejection safety', async () => {
  let clockMs = 1_000_000;
  const sentPayloads: Array<{ message: string; route?: string; status?: number; requestId?: string }> = [];
  let nextError: unknown = null;

  const reporter = new ClientErrorReporter({
    now: () => clockMs,
    isMockMode: () => false,
    getCurrentRoute: () => '/admin/pengguna/stu-123456?tab=audit',
    getUserAgentFamily: () => 'Chrome',
    send: async (payload) => {
      if (nextError) {
        const err = nextError;
        nextError = null;
        throw err;
      }
      sentPayloads.push(payload);
    },
  });

  // Unauthenticated: suppressed
  assert.equal(reporter.report({ source: 'window.onerror', message: 'Before login' }), false);
  assert.equal(sentPayloads.length, 0);

  // Authenticated: first event sends with normalized route
  reporter.setAuthenticated(true);
  assert.equal(
    reporter.report({
      source: 'http',
      message: 'Failed for user@example.com on /api?token=secret',
      status: 500,
      requestId: 'req_12345678',
    }),
    true
  );
  assert.equal(sentPayloads.length, 1);
  assert.equal(sentPayloads[0].route, '/admin/pengguna/:id');
  assert.ok(!sentPayloads[0].message.includes('user@example.com'));
  assert.ok(!sentPayloads[0].message.includes('token=secret'));

  // 5s cooldown blocks immediate different message
  clockMs += 3_000;
  assert.equal(reporter.report({ source: 'window.onerror', message: 'Second within cooldown' }), false);

  // After 5s cooldown, duplicate message still blocked within 60s window
  clockMs += 3_000; // total +6s
  assert.equal(
    reporter.report({
      source: 'http',
      message: 'Failed for user@example.com on /api?token=secret',
      status: 500,
    }),
    false
  );

  // Different message succeeds after cooldown
  assert.equal(reporter.report({ source: 'window.onerror', message: 'Distinct failure 2' }), true);
  assert.equal(sentPayloads.length, 2);

  // 429 backoff pauses sending for Retry-After ms (never throws unhandled rejection)
  clockMs += 6_000;
  nextError = Object.assign(new Error('Too Many Requests'), { status: 429, retryAfterMs: 30_000 });
  assert.equal(reporter.report({ source: 'window.onerror', message: 'Triggers 429' }), true);
  await Promise.resolve();
  await Promise.resolve();

  clockMs += 10_000;
  assert.equal(reporter.report({ source: 'window.onerror', message: 'During 429 backoff' }), false);

  clockMs += 25_000;
  assert.equal(reporter.report({ source: 'window.onerror', message: 'After 429 backoff' }), true);

  // Logout reset stops reporting and clears counters/throttles
  reporter.setAuthenticated(false);
  reporter.reset();
  assert.equal(reporter.getStateSnapshot().sessionSentCount, 0);
  assert.equal(reporter.getStateSnapshot().dedupSize, 0);
  assert.equal(reporter.getStateSnapshot().backoffUntilMs, 0);
  assert.equal(reporter.report({ source: 'window.onerror', message: 'After logout' }), false);

  // Re-login: verify hard cap of 20 per session
  reporter.setAuthenticated(true);
  for (let i = 0; i < 25; i += 1) {
    clockMs += 6_000;
    const accepted = reporter.report({ source: 'react', message: `Cap test error ${i}` });
    assert.equal(accepted, i < 20);
  }
  assert.equal(reporter.getStateSnapshot().sessionSentCount, 20);
});

test('navigation resolves /admin/galat/:errorId and /galat/:errorId while blocking non-admins', () => {
  assert.deepEqual(resolvePathDeepLink('/', '', 'admin', '#/admin/galat/err-mock-1'), {
    route: { view: 'galat', errorId: 'err-mock-1' },
    openAssistantPanel: false,
  });
  assert.deepEqual(resolvePathDeepLink('/galat/err-mock-2', '', 'admin'), {
    route: { view: 'galat', errorId: 'err-mock-2' },
    openAssistantPanel: false,
  });

  const studentDenied = resolveRouteRedirect({ view: 'galat', errorId: 'err-mock-1' }, 'mahasiswa');
  assert.equal(studentDenied.route.view, 'beranda');
  assert.equal(studentDenied.redirectedFrom, 'galat');
});

test('mock telemetry + admin.errors supports filters, summary, linking/unlinking, User 360 recentErrors, Ticket linkedErrors, and view impersonation telemetry', async () => {
  const { store, auth, admin, telemetry } = setupMockErrorsEnv();

  const adminLogin = await auth.login(MOCK_ADMIN_USER.email, MOCK_ADMIN_PASSWORD, 'req_admin_login');
  assert.equal(adminLogin.ok, true);

  // Seeded overview has 0 errors in last 24h (all seeded errorEvents are >24h old)
  const beforeOverview = await admin.getOverview();
  assert.equal(beforeOverview.ok, true);
  if (!beforeOverview.ok) return;
  assert.equal(beforeOverview.data.errors24h, 0);
  assert.equal(beforeOverview.data.failedAiCalls24h, 0);

  // List seeded historical errors with filters
  const listRes = await admin.errors.list({ source: 'server', status: '5xx', page: 1, pageSize: 10 });
  assert.equal(listRes.ok, true);
  if (!listRes.ok) return;
  assert.ok(listRes.data.errors.length >= 2);

  // Get single error detail
  const getRes = await admin.errors.get('err-mock-1');
  assert.equal(getRes.ok, true);
  if (!getRes.ok) return;
  assert.equal(getRes.data.errorEvent.linkedTicketRef, 'TIK-103');

  // Validation checks on link endpoint
  const badBothRes = await admin.errors.link(
    'err-mock-1',
    { unlink: true, ticketRef: 'sup-mock-1' },
    'req_bad_1'
  );
  assert.equal(badBothRes.ok, false);
  if (!badBothRes.ok) assert.equal(badBothRes.error.status, 400);

  const missingTicketRes = await admin.errors.link(
    'err-mock-1',
    { ticketRef: 'TIK-999999' },
    'req_bad_2'
  );
  assert.equal(missingTicketRes.ok, false);
  if (!missingTicketRes.ok) assert.equal(missingTicketRes.error.status, 404);

  // Link err-mock-2 to a student and ticket sup-mock-1, then verify User 360 and Ticket detail reflect it
  const targetStudent = store.workspace.students[0]!;
  const linkRes = await admin.errors.link(
    'err-mock-2',
    { ticketRef: 'sup-mock-1', userId: targetStudent.id },
    'req_link_1'
  );
  assert.equal(linkRes.ok, true);
  if (!linkRes.ok) return;
  assert.equal(linkRes.data.errorEvent.linkedTicketRef, 'sup-mock-1');
  assert.equal(linkRes.data.errorEvent.linkedUserId, targetStudent.id);

  const user360Res = await admin.getUser360(targetStudent.id);
  assert.equal(user360Res.ok, true);
  if (!user360Res.ok) return;
  assert.ok(user360Res.data.recentErrors.some((err) => err.id === 'err-mock-2'));

  const ticketRes = await admin.getTicketDetail('sup-mock-1');
  assert.equal(ticketRes.ok, true);
  if (!ticketRes.ok) return;
  assert.ok(ticketRes.data.ticket.linkedErrors?.some((err) => err.id === 'err-mock-2'));

  // Unlink err-mock-2
  const unlinkRes = await admin.errors.link('err-mock-2', { unlink: true }, 'req_unlink_1');
  assert.equal(unlinkRes.ok, true);
  if (!unlinkRes.ok) return;
  assert.equal(unlinkRes.data.errorEvent.linkedTicketId, null);
  assert.equal(unlinkRes.data.errorEvent.linkedUserId, null);

  // Telemetry allowlisted even during 'view' impersonation
  const stepUp = await admin.stepUp(MOCK_ADMIN_PASSWORD, 'req_stepup_err');
  assert.equal(stepUp.ok, true);
  const startImp = await admin.startImpersonation(
    {
      userId: MOCK_LECTURER_USER.id,
      mode: 'view',
      reason: 'Verifikasi laporan galat dosen',
    },
    'req_imp_err'
  );
  assert.equal(startImp.ok, true);

  const reportRes = await telemetry.reportClientError({
    source: 'http',
    message: 'Server returned 503 during grade preview',
    name: 'HTTP_503',
    route: '/api/courses/data-101/grades',
    status: 503,
    requestId: 'req_client_503',
    userAgentFamily: 'Chrome',
  });
  assert.equal(reportRes.ok, true);

  await admin.stopImpersonation(undefined, 'req_stop_imp_err');

  // New report shows up in 24h KPIs and summary
  const afterOverview = await admin.getOverview();
  assert.equal(afterOverview.ok, true);
  if (!afterOverview.ok) return;
  assert.equal(afterOverview.data.errors24h, 1);
  assert.equal(afterOverview.data.failedAiCalls24h, 0);

  const afterList = await admin.errors.list({ source: 'client', status: 503 });
  assert.equal(afterList.ok, true);
  if (!afterList.ok) return;
  assert.equal(afterList.data.errors.length, 1);
  assert.equal(afterList.data.summary.clientLast24h, 1);
  assert.equal(afterList.data.errors[0].requestId, 'req_client_503');
});
