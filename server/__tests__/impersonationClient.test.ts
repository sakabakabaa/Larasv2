import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { SwrCache, swrCache } from '../../src/data/api/cache.ts';
import {
  isImpersonationHeaderActive,
  setImpersonationHeaderActive,
  subscribeGlobalApiError,
} from '../../src/data/api/http.ts';
import { createMockAdminApi } from '../../src/data/api/mock/admin.ts';
import { createMockAuthApi } from '../../src/data/api/mock/auth.ts';
import { createMockApi } from '../../src/data/api/mock/index.ts';
import {
  MOCK_ADMIN_PASSWORD,
  MOCK_EXPIRED_REVERT_TOKEN,
  MOCK_USED_REVERT_TOKEN,
  MOCK_VALID_REVERT_TOKEN,
  MockStore,
  studentToAuthUser,
} from '../../src/data/api/mock/state.ts';
import {
  extractRevertTokenFromSearch,
  formatAdminAccessEntryTitle,
  formatImpersonationCountdown,
  formatRevertChangeKindLabel,
  formatRoleLabelIndonesian,
  getImpersonationBarHeightPx,
  isStepUpValid,
  mapImpersonationErrorMessage,
  stripQueryParamFromUrl,
  validateRevertTokenFormatClient,
} from '../../src/shared/impersonation.ts';

test('impersonation pure helpers format countdowns, milestones, heights, and URL token cleanup', () => {
  const base = Date.UTC(2026, 10, 26, 12, 0, 0);

  // Normal countdown
  const c1 = formatImpersonationCountdown(new Date(base + 14 * 60 * 1000 + 5_000).toISOString(), base);
  assert.equal(c1.text, 'Sisa 14:05');
  assert.equal(c1.expired, false);
  assert.equal(c1.milestone, null);

  // 60s and 10s milestones
  const c60 = formatImpersonationCountdown(new Date(base + 60_000).toISOString(), base);
  assert.equal(c60.text, 'Sisa 01:00');
  assert.equal(c60.milestone, '60s');

  const c10 = formatImpersonationCountdown(new Date(base + 10_000).toISOString(), base);
  assert.equal(c10.text, 'Sisa 00:10');
  assert.equal(c10.milestone, '10s');

  // Expired / missing
  const cExp = formatImpersonationCountdown(new Date(base - 1000).toISOString(), base);
  assert.equal(cExp.text, 'Sisa 00:00');
  assert.equal(cExp.expired, true);
  assert.equal(formatImpersonationCountdown(null, base).expired, true);

  // Bar heights
  assert.equal(getImpersonationBarHeightPx(false, 1280), 0);
  assert.equal(getImpersonationBarHeightPx(true, 1280), 44);
  assert.equal(getImpersonationBarHeightPx(true, 390), 56);

  // Step-up TTL helper
  assert.equal(isStepUpValid(null, base), false);
  assert.equal(isStepUpValid(new Date(base - 100).toISOString(), base), false);
  assert.equal(isStepUpValid(new Date(base + 60_000).toISOString(), base), true);

  // URL extraction & stripping
  const rawToken = 'abcDEF1234567890_valid_token_99999';
  assert.equal(
    extractRevertTokenFromSearch(`?foo=1&revertCredential=${rawToken}&bar=2`),
    rawToken
  );
  assert.equal(extractRevertTokenFromSearch('?foo=1'), null);
  assert.equal(
    stripQueryParamFromUrl(
      { pathname: '/', search: `?foo=1&revertCredential=${rawToken}&bar=2`, hash: '#top' },
      'revertCredential'
    ),
    '/?foo=1&bar=2#top'
  );
  assert.equal(
    stripQueryParamFromUrl(
      { pathname: '/', search: `?revertCredential=${rawToken}`, hash: '' },
      'revertCredential'
    ),
    '/'
  );

  // Format validation & labels
  assert.equal(validateRevertTokenFormatClient(rawToken), true);
  assert.equal(validateRevertTokenFormatClient('too-short'), false);
  assert.equal(validateRevertTokenFormatClient('bad$chars!' + 'a'.repeat(30)), false);

  assert.equal(formatRoleLabelIndonesian('admin'), 'Administrator');
  assert.equal(formatRoleLabelIndonesian('dosen'), 'Dosen');
  assert.equal(formatRoleLabelIndonesian('mahasiswa'), 'Mahasiswa');
  assert.equal(formatRevertChangeKindLabel('email'), 'Perubahan email login');
  assert.equal(
    formatAdminAccessEntryTitle({
      kind: 'impersonation',
      action: 'Started View Impersonation',
      mode: 'view',
    }),
    'Menyamar dalam Mode Lihat'
  );
  assert.equal(
    mapImpersonationErrorMessage({ code: 'IMPERSONATION_READ_ONLY' }),
    'Mode Lihat: perubahan tidak diizinkan.'
  );
  assert.equal(
    mapImpersonationErrorMessage({ code: 'IMPERSONATION_EXPIRED' }),
    'Sesi penyamaran berakhir.'
  );
});

test('mock API executes full impersonation lifecycle: view read-only, step-up upgrade, cache clear, header, stop, and expiry', async () => {
  setImpersonationHeaderActive(false);
  swrCache.clear();
  const mockApi = createMockApi({ initialSignedIn: false, latencyRangeMs: [0, 0] });

  // Login as admin
  const loginRes = await mockApi.auth.login('admin@larasv2.test', MOCK_ADMIN_PASSWORD, 'req-login');
  assert.equal(loginRes.ok, true);
  if (!loginRes.ok) return;
  assert.equal(loginRes.data.user.role, 'admin');

  // Cannot impersonate self
  const selfRes = await mockApi.admin.startImpersonation(
    { userId: 'adm-1', mode: 'view', reason: 'Cek akun sendiri' },
    'req-self'
  );
  assert.equal(selfRes.ok, false);
  if (!selfRes.ok) assert.equal(selfRes.error.code, 'CANNOT_IMPERSONATE_SELF');

  // Populate SWR cache to confirm start/stop clears it
  await swrCache.getOrFetch('admin:stale', async () => 'admin-cached');
  assert.ok(swrCache.get('admin:stale'));

  // Start View impersonation as first student (Maya Chen)
  const startRes = await mockApi.admin.startImpersonation(
    {
      userId: 'stu-maya',
      mode: 'view',
      reason: 'Membantu mahasiswa memeriksa berkas tugas',
      ticketRef: 'TIKET-201',
      ttlMinutes: 30,
    },
    'req-start'
  );
  assert.equal(startRes.ok, true);
  if (!startRes.ok) return;
  assert.equal(startRes.data.user.id, 'stu-maya');
  assert.equal(startRes.data.actor.id, 'adm-1');
  assert.equal(startRes.data.impersonation.mode, 'view');
  assert.equal(isImpersonationHeaderActive(), true);
  assert.equal(swrCache.get('admin:stale'), undefined);

  const wsRes = await mockApi.courses.getWorkspace();
  assert.equal(wsRes.ok, true);
  if (!wsRes.ok) return;
  const targetStudent = wsRes.data.students[0];
  const targetLessonId = wsRes.data.lessons[0].id;

  // View mode blocks mutations with 403 IMPERSONATION_READ_ONLY & notifies global listener
  const observedErrors: string[] = [];
  const unsubscribe = subscribeGlobalApiError((err) => {
    observedErrors.push(err.code);
  });
  try {
    const blockedRes = await mockApi.courses.toggleLessonComplete(targetLessonId, 'req-ro');
    assert.equal(blockedRes.ok, false);
    if (!blockedRes.ok) {
      assert.equal(blockedRes.error.status, 403);
      assert.equal(blockedRes.error.code, 'IMPERSONATION_READ_ONLY');
    }
    assert.equal(observedErrors.includes('IMPERSONATION_READ_ONLY'), true);
  } finally {
    unsubscribe();
  }

  // Non-allowlisted admin endpoints are also blocked in view mode
  const startWhileView = await mockApi.admin.startImpersonation(
    { userId: 'lec-elena', mode: 'view', reason: 'Pindah target' },
    'req-start-while-view'
  );
  assert.equal(startWhileView.ok, false);
  if (!startWhileView.ok) assert.equal(startWhileView.error.code, 'IMPERSONATION_READ_ONLY');

  // Upgrade without step-up fails with STEP_UP_REQUIRED
  const upgFailRes = await mockApi.admin.upgradeImpersonation(
    { reason: 'Perlu memperbaiki pengaturan bahasa', ttlMinutes: 15 },
    'req-upg-1'
  );
  assert.equal(upgFailRes.ok, false);
  if (!upgFailRes.ok) assert.equal(upgFailRes.error.code, 'STEP_UP_REQUIRED');

  // Wrong step-up password fails 401
  const badStep = await mockApi.admin.stepUp('wrong-pw', 'req-step-bad');
  assert.equal(badStep.ok, false);
  if (!badStep.ok) assert.equal(badStep.error.code, 'INVALID_PASSWORD');

  // Valid step-up succeeds
  const okStep = await mockApi.admin.stepUp(MOCK_ADMIN_PASSWORD, 'req-step-ok');
  assert.equal(okStep.ok, true);

  // Upgrade now succeeds
  await swrCache.getOrFetch('view:cached', async () => 'stale-view');
  const upgOkRes = await mockApi.admin.upgradeImpersonation(
    { reason: 'Perlu memperbaiki pengaturan bahasa', ttlMinutes: 15 },
    'req-upg-2'
  );
  assert.equal(upgOkRes.ok, true);
  if (!upgOkRes.ok) return;
  assert.equal(upgOkRes.data.impersonation.mode, 'full');
  assert.equal(swrCache.get('view:cached'), undefined);

  // Admin-only routes are blocked with FORBIDDEN while acting as impersonated student (matches server.ts requireAdmin)
  const secondRes = await mockApi.admin.startImpersonation(
    { userId: 'lec-elena', mode: 'view', reason: 'Pindah target' },
    'req-second'
  );
  assert.equal(secondRes.ok, false);
  if (!secondRes.ok) assert.equal(secondRes.error.code, 'FORBIDDEN');

  // Mutations now succeed in full mode
  const mutOk = await mockApi.courses.toggleLessonComplete(targetLessonId, 'req-mut-ok');
  assert.equal(mutOk.ok, true);

  // Stop impersonation restores admin actor
  const stopRes = await mockApi.admin.stopImpersonation('Selesai membantu', 'req-stop');
  assert.equal(stopRes.ok, true);
  if (!stopRes.ok) return;
  assert.equal(stopRes.data.user.id, 'adm-1');
  assert.equal(stopRes.data.impersonation, null);
  assert.equal(isImpersonationHeaderActive(), false);

  // Admin access history recorded on target student (sign in as student to verify)
  await mockApi.auth.login(targetStudent.nim, 'demo-pass', 'req-stu-login');
  const histRes = await mockApi.auth.getAdminAccessHistory();
  assert.equal(histRes.ok, true);
  if (histRes.ok) {
    assert.ok(histRes.data.entries.length >= 2);
    assert.ok(histRes.data.entries.some((e) => e.reason?.includes('Membantu mahasiswa')));
  }
});

test('mock store handles step-up rate limiting, expired impersonation auto-exit, admin account edits, and 24h revert flow', async () => {
  setImpersonationHeaderActive(false);
  const store = new MockStore({ initialSignedIn: false, latencyRangeMs: [0, 0] });
  const storeAdminApi = createMockAdminApi(store);
  const mockApi = createMockApi({ initialSignedIn: false, latencyRangeMs: [0, 0] });

  // Test rate limit directly on isolated MockStore via createMockAdminApi(store)
  store.currentUser = store.admins[0];
  for (let i = 0; i < 9; i++) {
    const fail = await storeAdminApi.stepUp('wrong', `req-rl-${i}`);
    assert.equal(fail.ok, false);
    if (!fail.ok) assert.equal(fail.error.code, 'INVALID_PASSWORD');
  }
  const tenth = await storeAdminApi.stepUp('wrong', 'req-rl-9');
  assert.equal(tenth.ok, false);
  if (!tenth.ok) {
    assert.equal(tenth.error.code, 'STEP_UP_RATE_LIMITED');
    assert.equal(tenth.error.status, 429);
  }
  const blockedValid = await storeAdminApi.stepUp(MOCK_ADMIN_PASSWORD, 'req-rl-blocked');
  assert.equal(blockedValid.ok, false);
  if (!blockedValid.ok) assert.equal(blockedValid.error.code, 'STEP_UP_RATE_LIMITED');

  // Test expired impersonation -> 409 IMPERSONATION_EXPIRED on query/mutation and auto-exit on getSession
  const expStore = new MockStore({ initialSignedIn: false, latencyRangeMs: [0, 0] });
  expStore.currentUser = studentToAuthUser(expStore.workspace.students[0]);
  expStore.actorUser = expStore.admins[0];
  expStore.impersonation = {
    active: true,
    mode: 'view',
    expiresAt: new Date(Date.now() - 10_000).toISOString(),
    reason: 'Expired test',
    ticketRef: null,
    actor: { id: expStore.admins[0].id, name: expStore.admins[0].name },
  };
  let notified409 = false;
  const unsub = subscribeGlobalApiError((err) => {
    if (err.code === 'IMPERSONATION_EXPIRED') notified409 = true;
  });
  try {
    const expiredQuery = await expStore.runQuery(() => 'should-fail');
    assert.equal(expiredQuery.ok, false);
    if (!expiredQuery.ok) {
      assert.equal(expiredQuery.error.status, 409);
      assert.equal(expiredQuery.error.code, 'IMPERSONATION_EXPIRED');
    }
    assert.equal(notified409, true);

    const expAuth = createMockAuthApi(expStore);
    const expSession = await expAuth.getSession();
    assert.equal(expSession.ok, true);
    if (expSession.ok) {
      assert.equal(expSession.data.impersonation, null);
      assert.equal(expSession.data.impersonationExpired, true);
      assert.equal(expSession.data.user?.id, expStore.admins[0].id);
    }
  } finally {
    unsub();
  }

  // Test mockApi account management + revert token consume + one-time reuse rejection
  await mockApi.auth.login('admin@larasv2.test', MOCK_ADMIN_PASSWORD, 'req-adm-2');
  const stu1Id = 'stu-maya';
  const stu2Id = 'stu-liam';

  // Without step-up -> 403 STEP_UP_REQUIRED
  const needStep = await mockApi.admin.changeUserEmail(
    stu1Id,
    { email: 'maya.new@larasv2.test', reason: 'Permintaan resmi mahasiswa' },
    'req-email-1'
  );
  assert.equal(needStep.ok, false);
  if (!needStep.ok) assert.equal(needStep.error.code, 'STEP_UP_REQUIRED');

  await mockApi.admin.stepUp(MOCK_ADMIN_PASSWORD, 'req-step-2');

  // Pre-seeded revert tokens behave accurately
  const expPreview = await mockApi.auth.revertCredentialPreview(MOCK_EXPIRED_REVERT_TOKEN, 'req-rev-exp');
  assert.equal(expPreview.ok, false);
  if (!expPreview.ok) assert.equal(expPreview.error.code, 'REVERT_TOKEN_EXPIRED');

  const usedPreview = await mockApi.auth.revertCredentialPreview(MOCK_USED_REVERT_TOKEN, 'req-rev-used');
  assert.equal(usedPreview.ok, false);
  if (!usedPreview.ok) assert.equal(usedPreview.error.code, 'REVERT_TOKEN_USED');

  // Valid pre-seeded revert token: preview -> consume -> second consume fails
  const validPreview = await mockApi.auth.revertCredentialPreview(MOCK_VALID_REVERT_TOKEN, 'req-rev-ok-1');
  assert.equal(validPreview.ok, true);
  if (validPreview.ok) {
    assert.equal(validPreview.data.valid, true);
    assert.equal(validPreview.data.changeKind, 'email');
  }

  const validConsume = await mockApi.auth.revertCredentialConsume(MOCK_VALID_REVERT_TOKEN, 'req-rev-ok-2');
  assert.equal(validConsume.ok, true);
  if (validConsume.ok) {
    assert.equal(validConsume.data.ok, true);
    assert.equal(validConsume.data.changeKind, 'email');
  }

  const reuseConsume = await mockApi.auth.revertCredentialConsume(MOCK_VALID_REVERT_TOKEN, 'req-rev-ok-3');
  assert.equal(reuseConsume.ok, false);
  if (!reuseConsume.ok) assert.equal(reuseConsume.error.code, 'REVERT_TOKEN_USED');

  // Re-login as admin and exercise temp password, deactivate + deactivated impersonation check, reactivate, recovery reset
  await mockApi.auth.login('admin@larasv2.test', MOCK_ADMIN_PASSWORD, 'req-adm-3');
  await mockApi.admin.stepUp(MOCK_ADMIN_PASSWORD, 'req-step-3');

  const tempPwRes = await mockApi.admin.setUserPassword(
    stu1Id,
    { mode: 'temporary', reason: 'Reset lupa kata sandi via tiket' },
    'req-pw-temp'
  );
  assert.equal(tempPwRes.ok, true);
  if (tempPwRes.ok) {
    assert.ok(tempPwRes.data.temporaryPassword && tempPwRes.data.temporaryPassword.length >= 10);
    assert.equal(tempPwRes.data.mustChangePassword, true);
  }

  const deactRes = await mockApi.admin.deactivateUser(stu2Id, 'Cuti akademik semester ini', 'req-deact');
  assert.equal(deactRes.ok, true);
  if (deactRes.ok) assert.equal(deactRes.data.user.status, 'deactivated');

  const blockedDeactImp = await mockApi.admin.startImpersonation(
    { userId: stu2Id, mode: 'view', reason: 'Cek status akun nonaktif' },
    'req-imp-deact-1'
  );
  assert.equal(blockedDeactImp.ok, false);
  if (!blockedDeactImp.ok) assert.equal(blockedDeactImp.error.code, 'TARGET_DEACTIVATED');

  const confirmedDeactImp = await mockApi.admin.startImpersonation(
    { userId: stu2Id, mode: 'view', reason: 'Cek status akun nonaktif', confirmDeactivated: true },
    'req-imp-deact-2'
  );
  assert.equal(confirmedDeactImp.ok, true);
  await mockApi.admin.stopImpersonation(undefined, 'req-stop-deact');

  const reactRes = await mockApi.admin.reactivateUser(stu2Id, 'Aktif kembali semester baru', 'req-react');
  assert.equal(reactRes.ok, true);
  if (reactRes.ok) assert.equal(reactRes.data.user.status, 'active');

  const recResetRes = await mockApi.admin.resetUserRecovery(
    stu1Id,
    'Email pemulihan lama tidak aktif',
    'req-rec-reset'
  );
  assert.equal(recResetRes.ok, true);
  if (recResetRes.ok) {
    assert.equal(recResetRes.data.user.recoveryEmail, undefined);
    assert.equal(recResetRes.data.user.recoveryEmailVerified, false);
  }

  // SwrCache test helper check
  const localCache = new SwrCache(100);
  await localCache.getOrFetch('k', async () => 42);
  localCache.clear();
  assert.equal(localCache.get('k'), undefined);
});

test('ImpersonationBar sits at z-[80] and fixed/sticky shell overlays consume --impersonation-bar-h', () => {
  const root = path.resolve(process.cwd());
  const barSrc = fs.readFileSync(path.join(root, 'src/components/ImpersonationBar.tsx'), 'utf8');
  assert.match(barSrc, /z-\[80\]/);
  assert.match(barSrc, /--impersonation-bar-h/);
  assert.match(barSrc, /aria-live="polite"/);

  const offsetFiles = [
    'src/App.tsx',
    'src/components/Sidebar.tsx',
    'src/components/AccountGuards.tsx',
    'src/components/AssistantDrawer.tsx',
    'src/components/CommandPalette.tsx',
    'src/components/FloatingChatWidget.tsx',
    'src/components/MessagingDock.tsx',
    'src/components/Toast.tsx',
    'src/components/admin/ImpersonationDialogs.tsx',
    'src/components/states/ConfirmDialog.tsx',
    'src/components/states/ConflictDialog.tsx',
  ];
  for (const rel of offsetFiles) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(
      src.includes('--impersonation-bar-h'),
      `${rel} must offset fixed/sticky elements using --impersonation-bar-h`
    );
  }
});
