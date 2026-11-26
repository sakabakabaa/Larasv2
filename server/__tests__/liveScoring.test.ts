import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActivityElement } from '../../src/types/lms.ts';
import { scoreLiveAnswers } from '../../src/shared/liveScoring.ts';

const base = { instruction: '', instructionDe: '', showGerman: true } as const;

test('structured answer types receive credit only through their own answer key', () => {
  const elements: ActivityElement[] = [
    { ...base, id: 'mcq', type: 'mcq', title: 'Q', points: 10, options: ['a', 'b'], correctOptionIndex: 0 },
    { ...base, id: 'short', type: 'short_answer', title: 'Q', points: 10, answerKeyText: 'right' },
    { ...base, id: 'pair', type: 'pair_match', title: 'Q', points: 10, pairs: [{ left: 'a', right: 'A' }] },
    { ...base, id: 'sort', type: 'sort_list', title: 'Q', points: 10, sortItems: ['a', 'b'] },
  ];
  assert.equal(scoreLiveAnswers(elements, { mcq: 1, short: 'wrong', pair: { a: 'wrong' }, sort: ['b', 'a'] }), 0);
  assert.equal(scoreLiveAnswers(elements, { mcq: 0, short: 'right', pair: { a: 'A' }, sort: ['a', 'b'] }), 40);
});

test('open-ended credit requires non-empty trimmed content', () => {
  const writing: ActivityElement[] = [{ ...base, id: 'write', type: 'writing', title: 'Q', points: 10 }];
  assert.equal(scoreLiveAnswers(writing, { write: '   ' }), 0);
  assert.equal(scoreLiveAnswers(writing, { write: 'answer' }), 9);
});
