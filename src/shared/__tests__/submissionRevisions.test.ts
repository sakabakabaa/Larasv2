import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRevisionRequest,
  buildRevisionRequest,
  canRequestRevision,
  cancelRevisionRequest,
  effectiveAttemptLimit,
  getFinalGrade,
  getOpenRevisionRequest,
} from '../submissionRevisions.ts';
import type { Submission, SubmissionRevision } from '../../types/lms.ts';

const rev = (version: number, grade?: SubmissionRevision['grade']): SubmissionRevision => ({
  version,
  submittedAt: '2026-01-01T00:00:00.000Z',
  mode: 'typed',
  textResponse: `text ${version}`,
  ...(grade ? { grade } : {}),
});
const grade = (score: number) => ({ score, annotations: [], released: true });

type Sub = Pick<
  Submission,
  'status' | 'released' | 'score' | 'overrideScore' | 'revisions' | 'revisionRequests' | 'extraAttempts'
>;
const base = (over: Partial<Sub> = {}): Sub => ({
  status: 'graded',
  released: true,
  score: 80,
  revisions: [rev(1)],
  revisionRequests: [],
  extraAttempts: 0,
  ...over,
});

test('attempt limit adds one extra attempt per granted request', () => {
  assert.equal(effectiveAttemptLimit(1, 0), 1);
  assert.equal(effectiveAttemptLimit(1, 1), 2);
  assert.equal(effectiveAttemptLimit(2, undefined), 2);
  assert.equal(effectiveAttemptLimit(1, -3), 1);
});

test('a revision can only be requested on a graded and released round, once at a time', () => {
  assert.deepEqual(canRequestRevision(base()), { ok: true });
  assert.deepEqual(canRequestRevision(base({ status: 'submitted', score: undefined })), { ok: false, reason: 'not_graded' });
  assert.deepEqual(canRequestRevision(base({ released: false })), { ok: false, reason: 'not_released' });
  const open = buildRevisionRequest({ id: 'r1', now: 'n', note: 'fix', basedOnRevision: 1 });
  assert.deepEqual(canRequestRevision(base({ revisionRequests: [open] })), { ok: false, reason: 'already_open' });
});

test('requesting grants one extra attempt and cancelling takes it back', () => {
  const req = buildRevisionRequest({ id: 'r1', now: 'n', note: 'fix', basedOnRevision: 1, dueAt: '2026-02-01' });
  const applied = applyRevisionRequest(base(), req);
  assert.equal(applied.extraAttempts, 1);
  assert.equal(applied.revisionRequests.length, 1);
  assert.equal(getOpenRevisionRequest(applied)?.dueAt, '2026-02-01');
  const cancelled = cancelRevisionRequest(applied, 'r1');
  assert.equal(cancelled?.extraAttempts, 0);
  assert.equal(cancelled?.revisionRequests[0].status, 'cancelled');
  assert.equal(cancelRevisionRequest({ ...applied, ...cancelled! }, 'r1'), null, 'already cancelled');
  assert.equal(cancelRevisionRequest(applied, 'missing'), null);
});

test('final grade is the latest graded revision', () => {
  const sub = base({ score: 90, revisions: [rev(1, grade(72)), rev(2)] });
  assert.deepEqual(getFinalGrade(sub), { score: 90, revision: 2, provisional: false });
});

test('while the latest revision is ungraded the previous graded round counts as provisional', () => {
  const sub = base({ status: 'submitted', score: undefined, released: false, revisions: [rev(1, grade(72)), rev(2)] });
  assert.deepEqual(getFinalGrade(sub), { score: 72, revision: 1, provisional: true });
});

test('a lower second round still stands as the final grade', () => {
  const sub = base({ score: 60, revisions: [rev(1, grade(85)), rev(2)] });
  assert.equal(getFinalGrade(sub)?.score, 60);
});

test('override counts over score; nothing graded gives no final grade', () => {
  assert.equal(getFinalGrade(base({ overrideScore: 95 }))?.score, 95);
  assert.equal(getFinalGrade(base({ status: 'submitted', score: undefined, revisions: [rev(1)] })), undefined);
});

import { listRevisionRounds, segmentTextWithAnnotations } from '../submissionRevisions.ts';

const ann = (id: string, quote: string) => ({ id, quote, comment: 'c', severity: 'minor' as const, author: 'a', createdAt: 'n' });

test('listRevisionRounds reads the live grade for the latest round and the archive for earlier ones', () => {
  const rounds = listRevisionRounds({
    revisions: [
      { ...rev(1, { score: 72, feedback: 'first', annotations: [ann('a1', 'x')], released: true }), textResponse: 'old text' },
      { ...rev(2), textResponse: 'new text' },
    ],
    textResponse: 'new text',
    status: 'graded',
    score: 90,
    overrideScore: undefined,
    feedback: 'second',
    annotations: [ann('a2', 'y')],
    released: false,
    submittedAt: 'n',
  } as never);
  assert.equal(rounds.length, 2);
  assert.deepEqual([rounds[0].score, rounds[0].feedback, rounds[0].released, rounds[0].text], [72, 'first', true, 'old text']);
  assert.deepEqual([rounds[1].score, rounds[1].isLatest, rounds[1].annotations[0].id], [90, true, 'a2']);
});

test('segmentTextWithAnnotations marks quotes in place and ignores overlaps and missing quotes', () => {
  const segs = segmentTextWithAnnotations('Ich wohne in Bandung seit zwei Jahre.', [ann('1', 'seit zwei Jahre'), ann('2', 'nicht da'), ann('3', 'zwei')]);
  assert.deepEqual(segs.map((s) => [s.text, s.annotation?.id]), [
    ['Ich wohne in Bandung ', undefined],
    ['seit zwei Jahre', '1'],
    ['.', undefined],
  ]);
  assert.deepEqual(segmentTextWithAnnotations('abc', []), [{ text: 'abc' }]);
});
