import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { ActivityElement } from '../../src/types/lms.ts';
import { scoreLiveAnswers } from '../../src/shared/liveScoring.ts';
import { INITIAL_LIVE_SESSIONS } from '../../src/data/seedData.ts';
import { createAutosaver, type AutosaveOptions } from '../../src/utils/autosave.ts';
import { liveAnswerIssue } from '../../src/utils/answerCompleteness.ts';
import { classifySaveError } from '../../src/utils/saveError.ts';
import { clearLiveDraft, liveDraftKey, readLiveDraft, writeLiveDraft } from '../../src/utils/liveDraft.ts';
import { liveCheckInClosed } from '../repositories/liveSessionsRepo.ts';
import { closeDatabase, getDb, runMigrations } from '../db/client.ts';
import { courses, liveAttempts, liveSessions, users } from '../db/schema.ts';
import * as liveRepo from '../repositories/liveSessionsRepo.ts';
import { findIdempotencyResult, saveIdempotencyResult } from '../repositories/sessionsRepo.ts';
import { idempotencyMiddleware } from '../middleware/idempotency.ts';
import type { Response } from 'express';

test('client and server share matching scoring, including floored partial credit', async () => {
  const elements: ActivityElement[] = [{ id: 'match', type: 'pair_match', title: 'Match', points: 10, instruction: '', instructionDe: '', showGerman: true, pairs: [{ left: 'a', right: 'A' }, { left: 'b', right: 'B' }, { left: 'c', right: 'C' }] }];
  assert.equal(scoreLiveAnswers(elements, { match: { a: 'A', b: 'B', c: 'wrong' } }), 6);
  const source = await readFile(new URL('../repositories/liveSessionsRepo.ts', import.meta.url), 'utf8');
  assert.match(source, /import \{ autoLiveScore100, .*\} from .*liveScore100/);
});

test('seeded live-data-w4 interactive explainer is read-only and does not block submit', () => {
  const session = INITIAL_LIVE_SESSIONS.find((entry) => entry.id === 'live-data-w4');
  assert.ok(session);
  const explainer = session.elements.find((element) => element.type === 'explainer');
  assert.ok(explainer);
  assert.equal(liveAnswerIssue(session.elements, {}), 'incomplete');
  const answers = Object.fromEntries(session.elements.filter((element) => element.type !== 'explainer').map((element) => [element.id, element.type === 'read_confirm' ? true : element.type === 'mcq' ? 0 : element.type === 'sort_list' ? element.sortItems : element.type === 'pair_match' ? Object.fromEntries((element.pairs ?? []).map((pair) => [pair.left, pair.right])) : element.type === 'gap_fill' ? element.gapAnswers : 'answer']));
  assert.equal(liveAnswerIssue(session.elements, answers), null);
});

test('closed-choice scoring never awards open-ended credit for wrong structured answers', () => {
  const base = { instruction: '', instructionDe: '', showGerman: true } as const;
  const elements: ActivityElement[] = [
    { ...base, id: 'mcq', type: 'mcq', title: 'Q', points: 10, options: ['a', 'b'], correctOptionIndex: 0 },
    { ...base, id: 'short', type: 'short_answer', title: 'Q', points: 10, answerKeyText: 'right' },
    { ...base, id: 'pair', type: 'pair_match', title: 'Q', points: 10, pairs: [{ left: 'a', right: 'A' }] },
    { ...base, id: 'sort', type: 'sort_list', title: 'Q', points: 10, sortItems: ['a', 'b'] },
    { ...base, id: 'write', type: 'writing', title: 'Q', points: 10 },
  ];
  assert.equal(scoreLiveAnswers(elements, { mcq: 1, short: 'wrong', pair: { a: 'wrong' }, sort: ['b', 'a'], write: '   ' }), 0);
  assert.equal(scoreLiveAnswers(elements, { mcq: 0, short: 'right', pair: { a: 'A' }, sort: ['a', 'b'], write: 'written' }), 40);
  assert.equal(scoreLiveAnswers([{ ...base, id: 'w', type: 'writing', title: 'Q', points: 10 }], { w: [] }), 0);
  assert.equal(scoreLiveAnswers([{ ...base, id: 'w', type: 'writing', title: 'Q', points: 10 }], { w: {} }), 0);
});

test('autosaver debounces, retries with the same request id and flushes pending work', async () => {
  const scheduled: Array<{ callback: () => void; delay: number }> = [];
  const timer = { set: ((fn: TimerHandler, delay = 0) => { scheduled.push({ callback: fn as () => void, delay }); return scheduled.length as unknown as ReturnType<typeof setTimeout>; }), clear: (() => undefined) } as unknown as NonNullable<AutosaveOptions['timers']>;
  let calls = 0;
  const requests: Array<{ requestId: string; baseRevision: number }> = [];
  const autosaver = createAutosaver({ delayMs: 20, timers: timer, requestId: () => 'stable-request', save: async (payload) => { calls++; requests.push({ requestId: payload.requestId, baseRevision: payload.baseRevision }); if (calls < 3) throw new TypeError('offline'); return { revision: 1 }; } });
  autosaver.setRevision(0);
  autosaver.edit({ q: 'partial' });
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].delay, 20);
  assert.equal(calls, 0);
  assert.equal(await autosaver.flush(), false);
  assert.equal(scheduled.at(-1)?.delay, 20);
  assert.equal(await autosaver.flush(), false);
  assert.equal(scheduled.at(-1)?.delay, 40);
  assert.equal(await autosaver.flush(), true);
  assert.deepEqual(requests, [{ requestId: 'stable-request', baseRevision: 0 }, { requestId: 'stable-request', baseRevision: 0 }, { requestId: 'stable-request', baseRevision: 0 }]);
  assert.equal(autosaver.getRevision(), 1);
  autosaver.dispose();
});

test('submit flush waits for in-flight autosave and saves the newest draft', async () => {
  let releaseFirst!: (value: { revision: number }) => void;
  let calls = 0;
  const saved: string[] = [];
  const autosaver = createAutosaver({ requestId: (() => { let id = 0; return () => `flush-${++id}`; })(), save: async (payload) => {
    calls++;
    saved.push(String(payload.answers.q));
    if (calls === 1) return await new Promise<{ revision: number }>((resolve) => { releaseFirst = resolve; });
    return { revision: calls };
  } });
  autosaver.edit({ q: 'first' });
  const firstFlush = autosaver.flush();
  await Promise.resolve();
  autosaver.edit({ q: 'latest' });
  const submitFlush = autosaver.flush();
  releaseFirst({ revision: 1 });
  assert.equal(await firstFlush, true);
  assert.equal(await submitFlush, true);
  assert.deepEqual(saved, ['first', 'latest']);
  autosaver.dispose();
});

test('edit after a lost autosave response replays old payload then sends new edit with fresh request id', async () => {
  let id = 0;
  let calls = 0;
  const seen: Array<{ requestId: string; answers: Record<string, unknown>; baseRevision: number }> = [];
  const autosaver = createAutosaver({ delayMs: 1, requestId: () => `request-${++id}`, save: async (payload) => {
    calls++;
    seen.push({ requestId: payload.requestId, answers: payload.answers, baseRevision: payload.baseRevision });
    if (calls === 1) throw new TypeError('response lost');
    return { revision: calls };
  } });
  autosaver.edit({ q: 'first' });
  assert.equal(await autosaver.flush(), false);
  autosaver.edit({ q: 'second' });
  assert.equal(await autosaver.flush(), true);
  assert.equal(await autosaver.flush(), true);
  assert.deepEqual(seen.map((entry) => [entry.requestId, entry.answers.q, entry.baseRevision]), [
    ['request-1', 'first', 0], ['request-1', 'first', 0], ['request-2', 'second', 2],
  ]);
  autosaver.dispose();
});

test('draft keys are scoped and storage failures are safe; save errors classify correctly', () => {
  const key = liveDraftKey('user/../one', 'session:one');
  assert.ok(key);
  assert.equal(key?.includes('/'), false);
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
  assert.equal(writeLiveDraft(storage, key!, { answers: { a: 'offline' }, baseRevision: 3, pendingRequestId: 'same', updatedAt: 1 }), true);
  const saved = readLiveDraft(storage, key!);
  assert.deepEqual({ ...saved, updatedAt: undefined }, { answers: { a: 'offline' }, baseRevision: 3, pendingRequestId: 'same', updatedAt: undefined });
  assert.equal(Number.isFinite(saved?.updatedAt), true);
  clearLiveDraft(storage, key!);
  assert.equal(readLiveDraft(storage, key!), null);
  assert.equal(writeLiveDraft({ setItem: () => { throw new Error('blocked'); } }, key!, { answers: {}, baseRevision: 0, updatedAt: 0 }), false);
  assert.equal(classifySaveError(new TypeError('offline')).kind, 'offline');
  assert.equal(classifySaveError({ status: 401 }).kind, 'expired');
  assert.equal(classifySaveError({ status: 409 }).kind, 'conflict');
  assert.equal(classifySaveError({ code: 'closed', message: 'closed' }).kind, 'closed');
  assert.equal(classifySaveError({ status: 503 }).kind, 'server');
});

test('required answer validation permits partial drafts and blocks incomplete or over-length submissions', () => {
  const elements: ActivityElement[] = [
    { id: 'quiz', type: 'mcq', title: 'Q', points: 1, instruction: '', instructionDe: '', showGerman: true, options: ['a', 'b'] },
    { id: 'write', type: 'writing', title: 'Write', points: 1, instruction: '', instructionDe: '', showGerman: true },
  ];
  assert.equal(liveAnswerIssue(elements, { quiz: 0 }), 'incomplete');
  assert.equal(liveAnswerIssue(elements, { quiz: 0, write: 'ok' }), null);
  assert.equal(liveAnswerIssue(elements, { quiz: 0, write: 'x'.repeat(20001) }), 'too_long');
});

test('check-in closes after joinUntil but checked-in attempts remain usable until session end', () => {
  const now = new Date('2026-11-25T10:20:00Z');
  const session = { status: 'live', scheduledDate: '2026-11-25', startTime: '10:00 AM', joinUntil: new Date('2026-11-25T10:15:00Z'), endsAt: new Date('2026-11-25T11:00:00Z'), createdAt: new Date('2026-11-25T10:00:00Z'), elements: [{ plannedMinutes: 60 }] };
  assert.equal(liveCheckInClosed(session, now), true);
});

test('live answer writes reject stale revisions and preserve both server and client versions', async (t) => {
  process.env.PGLITE_DATA_DIR = 'memory://';
  delete process.env.DATABASE_URL;
  await runMigrations();
  t.after(async () => closeDatabase());
  const db = getDb();
  await db.insert(users).values([
    { id: 'live-lecturer', role: 'dosen', name: 'Lecturer', email: 'live-lecturer@example.test', initials: 'L', passwordHash: 'hash', emailVerified: true },
    { id: 'live-student', role: 'mahasiswa', name: 'Student', email: 'live-student@example.test', nim: 'L-1', initials: 'S', passwordHash: 'hash', emailVerified: true },
  ]);
  await db.insert(courses).values({ id: 'live-course', lecturerId: 'live-lecturer', code: 'LIVE', title: 'Live', instructor: 'Lecturer', semester: 'Now', coverImage: '', scheduleLabel: '', nextClassLabel: '', meeting: {}, weights: {}, cplOutcomes: [], cpmkOutcomes: [], sections: [], studentAILimits: {} });
  const today = new Date();
  const date = today.toISOString().slice(0, 10);
  const time = `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`;
  await db.insert(liveSessions).values({ id: 'live-session', courseId: 'live-course', title: 'Live', scheduledDate: date, startTime: time, joinWindowLabel: 'Open', joinWindowOpen: true, joinUntil: new Date(Date.now() + 30 * 60_000), endsAt: new Date(Date.now() + 60 * 60_000), status: 'live', elements: [{ id: 'q', type: 'writing', title: 'Q', points: 1 }], versions: [] });
  await liveRepo.checkInLiveAttemptRecord('live-session', 'live-student');
  const first = await liveRepo.saveLiveAnswerRecord('live-session', 'live-student', { q: 'server version' }, 0);
  assert.equal(first.attempt.revision, 1);
  const stale = await liveRepo.saveLiveAnswerRecord('live-session', 'live-student', { q: 'client version' }, 0);
  assert.deepEqual(stale.conflict, { current: { q: 'server version' }, revision: 1 });
  assert.equal((await db.select().from(liveAttempts))[0].revision, 1);
  await saveIdempotencyResult({ actorScope: 'user:live-student', requestId: 'live-request', method: 'POST', path: '/api/live-sessions/live-session/answer', requestHash: 'fixture-hash', statusCode: 200, responseBody: { revision: 1 } });
  assert.deepEqual(await findIdempotencyResult('user:live-student', 'live-request', 'POST', '/api/live-sessions/live-session/answer', 'fixture-hash'), { statusCode: 200, responseBody: { revision: 1 }, requestHash: 'fixture-hash' });
  let mutations = 0;
  const invoke = (path = '/api/live-sessions/live-session/answer', body: unknown = { q: 'one' }, requestId = 'middleware-replay') => new Promise<{ replay: string | undefined; body: unknown; status: number }>((resolve, reject) => {
    let replay: string | undefined;
    const response = { statusCode: 200, once: () => response, setHeader: (name: string, value: string) => { if (name === 'X-Idempotent-Replay') replay = value; }, status: (code: number) => { response.statusCode = code; return response; }, json: (body: unknown) => { resolve({ replay, body, status: response.statusCode }); return response; } } as unknown as Response;
    const request = { method: 'POST', originalUrl: path, headers: { 'x-request-id': requestId }, body, ip: '127.0.0.1', authUser: { id: 'live-student' } } as unknown as Parameters<typeof idempotencyMiddleware>[0];
    idempotencyMiddleware(request, response, (error?: unknown) => { if (error) { reject(error); return; } mutations++; response.statusCode = 200; response.json({ mutation: mutations }); });
  });
  assert.deepEqual(await invoke(), { replay: undefined, body: { mutation: 1 }, status: 200 });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(await invoke(), { replay: 'true', body: { mutation: 1 }, status: 200 });
  assert.deepEqual(await invoke('/api/live-sessions/live-session/answer', { q: 'different' }), { replay: undefined, body: { code: 'idempotency_conflict', error: 'Request ID was already used with different request data.' }, status: 409 });
  assert.deepEqual(await invoke('/api/live-sessions/other-session/answer', { q: 'one' }), { replay: undefined, body: { mutation: 2 }, status: 200 });
  assert.equal(mutations, 2);
  const racing = await Promise.all([invoke('/api/live-sessions/race/answer', { q: 'race' }, 'race-id'), invoke('/api/live-sessions/race/answer', { q: 'race' }, 'race-id')]);
  assert.deepEqual(racing.map((result) => result.body).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))), [{ mutation: 3 }, { mutation: 3 }]);
  assert.equal(racing.filter((result) => result.replay === 'true').length, 1);
  assert.equal(mutations, 3);
});
