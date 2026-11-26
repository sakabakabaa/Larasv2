import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeRetryDelayMs,
  formatRetryAfterIndonesian,
  getErrorCopy,
  getSaveStatusCopy,
  partitionConflictFields,
  resolveMergedConflictValues,
} from '../../src/components/states/stateHelpers';
import { parseMockQueryParam } from '../../src/data/api/config';
import { createMockApi } from '../../src/data/api/mock';
import { ApiError } from '../../src/data/api/types';

test('computeRetryDelayMs applies exponential backoff and honors retryAfterMs', () => {
  assert.equal(computeRetryDelayMs(0, undefined, 1000, 16000), 1000);
  assert.equal(computeRetryDelayMs(1, undefined, 1000, 16000), 2000);
  assert.equal(computeRetryDelayMs(2, undefined, 1000, 16000), 4000);
  assert.equal(computeRetryDelayMs(5, undefined, 1000, 16000), 16000);
  assert.equal(computeRetryDelayMs(0, 5000, 1000, 16000), 5000);
  assert.equal(computeRetryDelayMs(3, 2000, 1000, 16000), 8000);
});

test('formatRetryAfterIndonesian formats seconds and minutes cleanly', () => {
  assert.equal(formatRetryAfterIndonesian(0), 'beberapa saat');
  assert.equal(formatRetryAfterIndonesian(4200), '5 detik');
  assert.equal(formatRetryAfterIndonesian(90000), '2 menit');
});

test('getErrorCopy returns plain Indonesian copy with no raw error codes or em dashes', () => {
  const cases: Array<{ err: ApiError; expectedKind: string }> = [
    { err: new ApiError({ code: 'OFFLINE', status: 0, message: 'offline' }), expectedKind: 'offline' },
    { err: new ApiError({ code: 'UNAUTHORIZED', status: 401, message: '401' }), expectedKind: 'expired' },
    { err: new ApiError({ code: 'FORBIDDEN', status: 403, message: '403' }), expectedKind: 'forbidden' },
    { err: new ApiError({ code: 'NOT_FOUND', status: 404, message: '404' }), expectedKind: 'not_found' },
    {
      err: new ApiError({ code: 'RATE_LIMITED', status: 429, message: '429', retryAfterMs: 6000 }),
      expectedKind: 'rate_limited',
    },
    { err: new ApiError({ code: 'CONFLICT', status: 409, message: '409' }), expectedKind: 'conflict' },
    { err: new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: '400' }), expectedKind: 'validation' },
    { err: new ApiError({ code: 'SERVER_ERROR', status: 500, message: '500' }), expectedKind: 'server' },
  ];

  for (const { err, expectedKind } of cases) {
    const copy = getErrorCopy(err, 'daftar kelas');
    assert.equal(copy.kind, expectedKind);
    assert.ok(copy.title.length > 4);
    assert.ok(copy.description.length > 10);
    assert.ok(!/\b(400|401|403|404|409|429|500|SERVER_ERROR|UNAUTHORIZED|FORBIDDEN)\b/.test(copy.title));
    assert.ok(!/\b(400|401|403|404|409|429|500|SERVER_ERROR|UNAUTHORIZED|FORBIDDEN)\b/.test(copy.description));
    assert.ok(!copy.title.includes('\u2014') && !copy.description.includes('\u2014'));
  }

  const rateLimitedCopy = getErrorCopy(
    new ApiError({ code: 'RATE_LIMITED', status: 429, message: '429', retryAfterMs: 6000 })
  );
  assert.match(rateLimitedCopy.description, /6 detik/);
});

test('getSaveStatusCopy returns consistent Indonesian labels and retry flags', () => {
  assert.equal(getSaveStatusCopy('saved').label, 'Tersimpan');
  assert.equal(getSaveStatusCopy('saved').showRetry, false);
  assert.equal(getSaveStatusCopy('saving').label, 'Menyimpan...');
  assert.equal(getSaveStatusCopy('unsaved').label, 'Belum tersimpan');
  assert.equal(getSaveStatusCopy('unsaved').showRetry, true);
  assert.equal(getSaveStatusCopy('offline', 3).label, 'Menunggu koneksi (3)');
  assert.equal(getSaveStatusCopy('error').tone, 'danger');
});

test('partitionConflictFields auto-merges non-conflicting fields and preserves choices', () => {
  const fields = [
    { id: 'title', label: 'Judul', base: 'Judul A', yours: 'Judul B', theirs: 'Judul A' },
    { id: 'subtitle', label: 'Subjudul', base: 'Sub 1', yours: 'Sub 1', theirs: 'Sub 2' },
    { id: 'prompt', label: 'Pertanyaan', base: 'Lama', yours: 'Versi Saya', theirs: 'Versi Server' },
  ];

  const { conflicting, autoMergeable } = partitionConflictFields(fields);
  assert.equal(autoMergeable.length, 2);
  assert.equal(conflicting.length, 1);
  assert.equal(conflicting[0].id, 'prompt');

  const merged = resolveMergedConflictValues(fields, { prompt: 'theirs' });
  assert.deepEqual(merged, {
    title: 'Judul B',
    subtitle: 'Sub 2',
    prompt: 'Versi Server',
  });
});

test('mock query switches support empty, forbidden, not_found, and rate_limit', async () => {
  assert.equal(parseMockQueryParam('?mock=empty'), null);
  assert.deepEqual(parseMockQueryParam('?mock=empty', true), { useMock: true, mockMode: 'empty' });
  assert.deepEqual(parseMockQueryParam('?mock=forbidden', true), { useMock: true, mockMode: 'forbidden' });
  assert.deepEqual(parseMockQueryParam('?mock=not_found', true), { useMock: true, mockMode: 'not_found' });
  assert.deepEqual(parseMockQueryParam('?mock=ratelimit', true), { useMock: true, mockMode: 'rate_limit' });

  const emptyApi = createMockApi({ mode: 'empty', latencyRangeMs: [0, 0] });
  const ws = await emptyApi.courses.getWorkspace();
  assert.equal(ws.ok, true);
  if (ws.ok) {
    assert.equal(ws.data.courses.length, 0);
  }

  const rateApi = createMockApi({ mode: 'rate_limit', latencyRangeMs: [0, 0] });
  const poll = await rateApi.support.guestPoll('ref-1', 'tok-1');
  assert.equal(poll.ok, false);
  if (!poll.ok) {
    assert.equal(poll.error.code, 'RATE_LIMITED');
    assert.equal(poll.error.status, 429);
    assert.equal(poll.error.retryAfterMs, 5000);
  }
});
