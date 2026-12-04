import assert from 'node:assert/strict';
import test from 'node:test';
import { SwrCache } from '../../src/data/api/cache';
import {
  getDataLayerConfig,
  parseMockQueryParam,
  setMockConfigOverride,
} from '../../src/data/api/config';
import {
  getMemoryToken,
  rawTextRequest,
  setMemoryToken,
  subscribeTokenRotationSync,
} from '../../src/data/api/http';
import { createMockApi } from '../../src/data/api/mock';
import {
  ApiError,
  asyncEmpty,
  asyncIdle,
  asyncLoading,
  err,
  ok,
  paginateArray,
  resultToAsyncState,
  toApiError,
  unwrapResult,
} from '../../src/data/api/types';

test('Result and AsyncState helpers cover loading, empty, success, and error states', () => {
  assert.deepEqual(asyncIdle(), { status: 'idle' });
  assert.deepEqual(asyncLoading(), { status: 'loading' });
  assert.deepEqual(asyncEmpty(), { status: 'empty' });

  const emptyListResult = ok<string[]>([]);
  assert.deepEqual(resultToAsyncState(emptyListResult), { status: 'empty' });

  const nonEmptyResult = ok([{ id: '1' }]);
  assert.deepEqual(resultToAsyncState(nonEmptyResult), {
    status: 'success',
    data: [{ id: '1' }],
  });
  assert.deepEqual(
    resultToAsyncState(ok({ items: [] as string[] }), (d) => d.items.length === 0),
    { status: 'empty' }
  );

  const apiErr = new ApiError({
    code: 'CONFLICT',
    status: 409,
    message: 'Version conflict',
    retryAfterMs: 1500,
    fieldErrors: { title: 'Required' },
  });
  const failed = err<string>(apiErr);
  assert.deepEqual(resultToAsyncState(failed), { status: 'error', error: apiErr });
  assert.throws(() => unwrapResult(failed), (thrown) => thrown === apiErr);
  assert.equal(unwrapResult(ok('ready')), 'ready');

  const normalized = toApiError(new TypeError('Failed to fetch'));
  assert.equal(normalized.code, 'OFFLINE');
  assert.equal(normalized.status, 0);
});

test('paginateArray slices items with cursor and limit', () => {
  const items = ['a', 'b', 'c', 'd', 'e'];
  const p1 = paginateArray(items, { limit: 2 });
  assert.deepEqual(p1, { items: ['a', 'b'], nextCursor: '2' });

  const p2 = paginateArray(items, { cursor: p1.nextCursor, limit: 2 });
  assert.deepEqual(p2, { items: ['c', 'd'], nextCursor: '4' });

  const p3 = paginateArray(items, { cursor: p2.nextCursor, limit: 2 });
  assert.deepEqual(p3, { items: ['e'], nextCursor: null });
});

test('parseMockQueryParam ignores ?mock= outside DEV and selects mock modes when DEV is true', () => {
  assert.equal(parseMockQueryParam('?mock=1'), null);
  assert.equal(parseMockQueryParam('?mock=offline', false), null);
  assert.deepEqual(parseMockQueryParam('?mock=1', true), { useMock: true, mockMode: 'normal' });
  assert.deepEqual(parseMockQueryParam('?mock=slow', true), { useMock: true, mockMode: 'slow' });
  assert.deepEqual(parseMockQueryParam('?mock=offline', true), { useMock: true, mockMode: 'offline' });
  assert.deepEqual(parseMockQueryParam('?mock=error', true), { useMock: true, mockMode: 'error' });
  assert.deepEqual(parseMockQueryParam('?mock=conflict', true), { useMock: true, mockMode: 'conflict' });
  assert.deepEqual(parseMockQueryParam('?mock=expired', true), { useMock: true, mockMode: 'expired' });
  assert.deepEqual(parseMockQueryParam('?mock=off', true), { useMock: false, mockMode: 'normal' });
  assert.equal(parseMockQueryParam('?view=home', true), null);

  setMockConfigOverride({ useMock: true, mockMode: 'conflict' });
  try {
    assert.deepEqual(getDataLayerConfig(), { useMock: true, mockMode: 'conflict' });
  } finally {
    setMockConfigOverride(null);
  }
});

test('SwrCache serves fresh hits, revalidates stale entries, and invalidates by prefix', async () => {
  const cache = new SwrCache(50);
  let calls = 0;

  const first = await cache.getOrFetch('courses:all', async () => {
    calls += 1;
    return [`v${calls}`];
  });
  assert.deepEqual(first, ['v1']);
  assert.equal(calls, 1);

  const freshHit = await cache.getOrFetch('courses:all', async () => {
    calls += 1;
    return [`v${calls}`];
  });
  assert.deepEqual(freshHit, ['v1']);
  assert.equal(calls, 1);

  await new Promise((r) => setTimeout(r, 65));
  let revalidatedValue: string[] | null = null;
  const staleHit = await cache.getOrFetch(
    'courses:all',
    async () => {
      calls += 1;
      return [`v${calls}`];
    },
    {
      onRevalidate: (val) => {
        revalidatedValue = val;
      },
    }
  );
  assert.deepEqual(staleHit, ['v1']);
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(revalidatedValue, ['v2']);
  assert.equal(calls, 2);

  cache.set('courses:one', ['x']);
  cache.set('audit:logs', ['y']);
  const removed = cache.invalidate('courses:');
  assert.equal(removed, 2);
  assert.equal(cache.get('courses:all'), undefined);
  assert.deepEqual(cache.get('audit:logs')?.value, ['y']);
});

test('mock API mutations are idempotent for repeated requestId', async () => {
  const mock = createMockApi({ mode: 'normal', latencyRangeMs: [0, 0] });
  const initialCount = (await mock.courses.list({ limit: 50 })).ok
    ? unwrapResult(await mock.courses.list({ limit: 50 })).items.length
    : 0;

  const termRes = await mock.academicCalendar.createTerm(
    {
      name: 'Ganjil 2026/2027',
      academicYear: '2026/2027',
      semester: 'ganjil',
      startDate: '2026-09-01',
      endDate: '2026-12-20',
      teachingWeeks: 16,
      isCurrent: true,
    },
    'req-term-idempotent-1'
  );
  assert.equal(termRes.ok, true);
  if (!termRes.ok) return;

  const reqId = 'req-course-idempotent-1';
  const first = await mock.courses.create(
    {
      code: 'DE-401',
      title: 'Pragmatics',
      termId: termRes.data.term.id,
      curriculumSemester: 3,
      scheduleLabel: 'Mon 10:00',
      room: 'R.201',
      accentColor: '#1e40af',
    },
    reqId
  );
  const second = await mock.courses.create(
    {
      code: 'DE-401',
      title: 'Pragmatics',
      termId: termRes.data.term.id,
      curriculumSemester: 3,
      scheduleLabel: 'Mon 10:00',
      room: 'R.201',
      accentColor: '#1e40af',
    },
    reqId
  );

  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  if (first.ok && second.ok) {
    assert.equal(first.data.course.id, second.data.course.id);
    assert.equal(first.data.course.termId, termRes.data.term.id);
    assert.equal(first.data.course.curriculumSemester, 3);
  }
  const afterCount = unwrapResult(await mock.courses.list({ limit: 50 })).items.length;
  assert.equal(afterCount, initialCount + 1);

  const qaReqId = 'req-qa-1';
  const q1 = await mock.courses.addQuestion(
    'crs-data',
    { title: 'Question 1', body: 'Body 1' },
    qaReqId
  );
  const q2 = await mock.courses.addQuestion(
    'crs-data',
    { title: 'Question 1', body: 'Body 1' },
    qaReqId
  );
  assert.equal(q1.ok, true);
  assert.equal(q2.ok, true);
  if (q1.ok && q2.ok) {
    assert.equal(q1.data.post.id, q2.data.post.id);
  }
});

test('mock failure switches produce matching ApiError codes and statuses', async () => {
  const offlineMock = createMockApi({ mode: 'offline', latencyRangeMs: [0, 0] });
  const offlineRes = await offlineMock.courses.list();
  assert.equal(offlineRes.ok, false);
  if (!offlineRes.ok) {
    assert.equal(offlineRes.error.code, 'OFFLINE');
    assert.equal(offlineRes.error.status, 0);
  }

  const errorMock = createMockApi({ mode: 'error', latencyRangeMs: [0, 0] });
  const errorRes = await errorMock.courses.list();
  assert.equal(errorRes.ok, false);
  if (!errorRes.ok) {
    assert.equal(errorRes.error.code, 'SERVER_ERROR');
    assert.equal(errorRes.error.status, 500);
  }

  const conflictMock = createMockApi({ mode: 'conflict', latencyRangeMs: [0, 0] });
  const listOk = await conflictMock.courses.list();
  assert.equal(listOk.ok, true);
  const conflictRes = await conflictMock.liveClass.saveAnswer(
    'live-1',
    { answers: { q1: 'A' }, baseRevision: 0 },
    'req-conflict-1'
  );
  assert.equal(conflictRes.ok, false);
  if (!conflictRes.ok) {
    assert.equal(conflictRes.error.code, 'CONFLICT');
    assert.equal(conflictRes.error.status, 409);
  }

  const expiredMock = createMockApi({ mode: 'expired', latencyRangeMs: [0, 0] });
  const expiredRes = await expiredMock.courses.list();
  assert.equal(expiredRes.ok, false);
  if (!expiredRes.ok) {
    assert.equal(expiredRes.error.code, 'UNAUTHORIZED');
    assert.equal(expiredRes.error.status, 401);
  }

  // Unauthenticated routes remain accessible in expired mode
  const guestRes = await expiredMock.support.guestStart('230610042', 'Help me', 'req-guest-1');
  assert.equal(guestRes.ok, true);
});

test('SwrCache surfaces 401 and 403 errors during background revalidation instead of swallowing them', async () => {
  const cache = new SwrCache(15);
  const authEvents: Array<{ key: string; status: number }> = [];
  const unsubscribe = cache.onAuthError((error, key) => {
    const errObj = error as { status?: number };
    authEvents.push({ key, status: Number(errObj.status ?? 0) });
  });

  try {
    await cache.getOrFetch('analytics:c1', async () => ({ ok: 1 }));
    await new Promise((r) => setTimeout(r, 25));

    // Transient 500 does not evict cached value or fire auth error
    const staleBefore500 = await cache.getOrFetch(
      'analytics:c1',
      async () => {
        throw new ApiError({ code: 'SERVER_ERROR', status: 500, message: 'Temporary error' });
      }
    );
    assert.deepEqual(staleBefore500, { ok: 1 });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(authEvents.length, 0);
    assert.deepEqual(cache.get('analytics:c1')?.value, { ok: 1 });

    // Background 401 surfaces to listeners + onRevalidateError and evicts stale entry
    await new Promise((r) => setTimeout(r, 25));
    let onRevalidateErrCode: string | undefined;
    await cache.getOrFetch(
      'analytics:c1',
      async () => {
        throw new ApiError({ code: 'UNAUTHORIZED', status: 401, message: 'Session expired' });
      },
      {
        onRevalidateError: (err) => {
          onRevalidateErrCode = (err as ApiError).code;
        },
      }
    );
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(onRevalidateErrCode, 'UNAUTHORIZED');
    assert.deepEqual(authEvents, [{ key: 'analytics:c1', status: 401 }]);
    assert.equal(cache.get('analytics:c1'), undefined);

    // Background 403 also surfaces and evicts stale entry
    await cache.getOrFetch('analytics:c2', async () => ({ ok: 2 }));
    await new Promise((r) => setTimeout(r, 25));
    await cache.getOrFetch('analytics:c2', async () => {
      throw new ApiError({ code: 'FORBIDDEN', status: 403, message: 'Forbidden' });
    });
    await new Promise((r) => setTimeout(r, 15));
    assert.deepEqual(authEvents[1], { key: 'analytics:c2', status: 403 });
    assert.equal(cache.get('analytics:c2'), undefined);
  } finally {
    unsubscribe();
  }
});

test('rawTextRequest shares token rotation, offline error mapping, and API error parsing with rawApiRequest', async () => {
  const originalFetch = globalThis.fetch;
  try {
    setMemoryToken('initial-token');
    globalThis.fetch = (async (_input, init) => {
      const hdrs = init?.headers as Record<string, string>;
      assert.equal(hdrs.Authorization, 'Bearer initial-token');
      assert.equal(hdrs['X-Requested-With'], 'LarasApp');
      return new Response('col1,col2\na,b\n', {
        status: 200,
        headers: { 'X-Session-Token': 'rotated-token' },
      });
    }) as typeof fetch;

    const csv = await rawTextRequest('/api/courses/c1/research-export.csv');
    assert.equal(csv, 'col1,col2\na,b\n');
    assert.equal(getMemoryToken(), 'rotated-token');

    // Rotated token broadcasts across tabs via in-memory BroadcastChannel while ignoring same-tab self-delivery
    const receivedFromOtherTabs: string[] = [];
    const observedBroadcasts: Array<{ token?: unknown; senderTabId?: unknown }> = [];
    const probeChannel =
      typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel('larasv2-session-token-sync')
        : null;
    if (probeChannel) {
      probeChannel.onmessage = (ev) => {
        if (ev.data && typeof ev.data === 'object') {
          observedBroadcasts.push(ev.data as { token?: unknown; senderTabId?: unknown });
        }
      };
    }
    const unsubToken = subscribeTokenRotationSync((tok) => receivedFromOtherTabs.push(tok));
    try {
      globalThis.fetch = (async () =>
        new Response('ok', {
          status: 200,
          headers: { 'X-Session-Token': 'rotated-token-2' },
        })) as typeof fetch;
      await rawTextRequest('/api/courses/c1/research-export.csv');
      await new Promise((r) => setTimeout(r, 25));
      assert.equal(getMemoryToken(), 'rotated-token-2');
      if (typeof BroadcastChannel !== 'undefined') {
        assert.deepEqual(receivedFromOtherTabs, []);
        assert.equal(observedBroadcasts.length, 1);
        assert.equal(observedBroadcasts[0]?.token, 'rotated-token-2');
        assert.equal(typeof observedBroadcasts[0]?.senderTabId, 'string');

        const foreignChannel = new BroadcastChannel('larasv2-session-token-sync');
        try {
          foreignChannel.postMessage({
            token: 'rotated-token-from-other-tab',
            at: Date.now(),
            nonce: 'cross-tab-test-nonce',
            senderTabId: 'other-tab-id',
          });
          await new Promise((r) => setTimeout(r, 25));
          assert.deepEqual(receivedFromOtherTabs, ['rotated-token-from-other-tab']);
        } finally {
          foreignChannel.close();
        }
      }
    } finally {
      unsubToken();
      probeChannel?.close();
    }

    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    await assert.rejects(
      () => rawTextRequest('/api/courses/c1/research-export.csv'),
      (err: unknown) => err instanceof ApiError && (err.code === 'NETWORK_ERROR' || err.code === 'OFFLINE') && err.status === 0
    );

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'Rate limit', code: 'RATE_LIMITED' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '3' },
      })) as typeof fetch;
    await assert.rejects(
      () => rawTextRequest('/api/courses/c1/research-export.csv'),
      (err: unknown) =>
        err instanceof ApiError &&
        err.code === 'RATE_LIMITED' &&
        err.status === 429 &&
        err.retryAfterMs === 3000
    );
  } finally {
    globalThis.fetch = originalFetch;
    setMemoryToken(null);
  }
});

