import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActivityElement, LiveStudentAttempt } from '../../types/lms';
import { autoLiveScore100, liveHeadlineScore } from '../liveScore100';
import { computeOpenEndedElementScores, evaluateSingleElement } from '../liveClassHelpers';
import { buildLiveAnswerCards } from '../liveAnswerCards';
import { scoreLiveAnswers } from '../liveScoring';

const el = (type: ActivityElement['type'], over: Partial<ActivityElement> = {}): ActivityElement =>
  ({ id: type, type, title: type, instruction: '', instructionDe: '', showGerman: true, points: 10, ...over }) as ActivityElement;
const mcq = (id: string, points = 10) => el('mcq', { id, points, options: ['a', 'b'], correctOptionIndex: 0 });
const attempt = (over: Partial<LiveStudentAttempt>): LiveStudentAttempt =>
  ({ studentId: 's', checkedInAt: '', lastSavedAt: '', submittedAt: '2026-12-01T03:00:00Z', answers: {}, ...over }) as LiveStudentAttempt;

test('a perfect 20-point session scores 100, not 20', () => {
  assert.equal(autoLiveScore100([mcq('a'), mcq('b')], undefined, { a: 0, b: 0 }), 100);
  assert.equal(autoLiveScore100([mcq('a'), mcq('b')], undefined, { a: 0, b: 1 }), 50);
  assert.equal(autoLiveScore100([mcq('a', 100), mcq('b', 50)], undefined, { a: 0, b: 1 }), 67);
});

test('work a person must read is never scored on submit', () => {
  for (const type of ['writing', 'reflection', 'code_math', 'file_upload'] as const) {
    assert.equal(autoLiveScore100([mcq('a'), el(type)], undefined, { a: 0, [type]: 'x' }), null, type);
    assert.equal(scoreLiveAnswers([el(type)], { [type]: type === 'file_upload' ? { mediaId: 'm' } : 'x' }), 0, type);
  }
  assert.equal(autoLiveScore100([mcq('a'), el('short_answer')], undefined, { a: 0, short_answer: 'x' }), null);
});

test('polls do not force manual grading; a poll-only session scores participation', () => {
  const poll = el('likert_poll', { points: 5 });
  assert.equal(autoLiveScore100([mcq('a'), poll], undefined, { a: 0, likert_poll: 3 }), 100);
  assert.equal(autoLiveScore100([poll], undefined, { likert_poll: 3 }), 100);
  assert.equal(autoLiveScore100([poll], undefined, {}), 0);
});

test('list answers get the same partial credit in cards and in scoring', () => {
  const list = el('short_answer', { id: 'l', points: 5, answerKeyText: '1. JA\n2. NEIN\n3. JA' });
  const answers = { l: '1. JA\n2. JA\n3. NEIN' };
  assert.equal(scoreLiveAnswers([list], answers), buildLiveAnswerCards([list], undefined, answers).autoSummary.earned);
});

test('a keyed short answer is auto-graded, not awaiting a lecturer', () => {
  const short = el('short_answer', { answerKeyText: 'Berlin' });
  const result = evaluateSingleElement(short, 'Berlin');
  assert.deepEqual([result.earned, result.awaitingGrading], [10, false]);
});

test('headline shows the stored 0-100 score, and points only while written work waits', () => {
  const elements = [mcq('a'), el('writing')];
  const answers = { a: 0, writing: 'text' };
  assert.deepEqual(liveHeadlineScore(elements, attempt({ answers })), { score: 10, max: 20, provisional: true });
  assert.deepEqual(liveHeadlineScore(elements, attempt({ answers, score: 100, gradedAt: 'x' })), { score: 100, max: 100, provisional: false });
});

test('written points are derived from the 0-100 score', () => {
  const elements = [mcq('a'), el('writing')];
  const answers = { a: 0, writing: 'text' };
  assert.deepEqual(computeOpenEndedElementScores(elements, attempt({ answers, score: 90, gradedAt: 'x' })), { writing: 8 });
});
