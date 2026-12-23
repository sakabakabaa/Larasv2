import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ActivityElement } from '../../types/lms';
import { buildLiveAnswerCards } from '../liveAnswerCards';
import { scoreLiveAnswers } from '../liveScoring';

function element(type: ActivityElement['type'], fields: Partial<ActivityElement> = {}): ActivityElement {
  return { id: type, type, title: type, instruction: '', instructionDe: '', showGerman: false, points: 6, ...fields };
}

const keyedCases = [
  { question: element('mcq', { options: ['Berlin', 'Bonn'], correctOptionIndex: 0 }),
    response: 0, answer: 'Berlin', expected: 'Berlin', earned: 6, verdict: 'correct' },
  { question: element('short_answer', { answerKeyText: ' Berlin ' }),
    response: ' BERLIN ', answer: 'BERLIN', expected: 'Berlin', earned: 6, verdict: 'correct' },
  { question: element('gap_fill', { gapTemplate: 'Ich ___ aus ___.', gapAnswers: ['komme', 'Bonn'] }),
    response: [' Komme ', ''], answer: ['Komme', null], expected: ['komme', 'Bonn'], earned: 0, verdict: 'wrong' },
  { question: element('sort_list', { sortItems: ['eins', 'zwei', 'drei'] }),
    response: ['eins', 'drei', 'zwei'], answer: ['eins', 'drei', 'zwei'], expected: ['eins', 'zwei', 'drei'], earned: 2, verdict: 'wrong' },
  { question: element('sort_list', { sortItems: ['statement 1', 'statement 2'], answerKeyText: 'JA, NEIN' }),
    response: ['ja', 'nein'], answer: ['ja', 'nein'], expected: ['JA', 'NEIN'], earned: 6, verdict: 'correct' },
  { question: element('pair_match', { points: 5, pairs: [{ left: 'good', right: 'gut' }, { left: 'bad', right: 'schlecht' }] }),
    response: { good: 'gut' }, answer: ['good → gut'], expected: ['good → gut', 'bad → schlecht'], earned: 2, verdict: 'wrong' },
];

for (const { question, response, answer, expected, earned, verdict } of keyedCases) {
  test(`formats and scores ${question.type} (${JSON.stringify(expected)})`, () => {
    const answers = { [question.id]: response };
    const result = buildLiveAnswerCards([question], undefined, answers);
    const [card] = result.autoActivities[0].cards;
    assert.deepEqual([card.answer, card.expected, card.earned, card.verdict], [answer, expected, earned, verdict]);
    assert.equal(card.earned, scoreLiveAnswers([question], answers));
    assert.equal(card.possible, question.points);
    assert.equal(result.showActivityHeadings, false);
    if (question.gapTemplate) assert.equal(card.prompt, question.gapTemplate);
  });
}

test('written responses remain manual even with a model answer; keyless short answers are manual', () => {
  const result = buildLiveAnswerCards([
    element('writing', { answerKeyText: 'Model response' }), element('reflection'), element('short_answer', { answerKeyText: ' ' }),
  ], undefined, { writing: 'Line 1\nLine 2', reflection: { first: 'Part one', second: 'Part two' }, short_answer: 'A short response' });
  assert.deepEqual(result.manualActivities.flatMap(({ cards }) => cards.map(({ answer, modelAnswer, verdict, earned }) =>
    ({ answer, modelAnswer, verdict, earned }))), [
    { answer: 'Line 1\nLine 2', modelAnswer: 'Model response', verdict: 'manual', earned: null },
    { answer: 'Part one\n\nPart two', modelAnswer: null, verdict: 'manual', earned: null },
    { answer: 'A short response', modelAnswer: null, verdict: 'manual', earned: null },
  ]);
  assert.equal(result.autoActivities.length, 0);
});

test('missing, malformed and whitespace answers are unanswered; actual zero-point answers get a verdict', () => {
  const elements = [
    element('mcq', { id: 'blank', options: ['A'], correctOptionIndex: 0 }),
    element('mcq', { id: 'invalid', options: ['A'], correctOptionIndex: 0 }),
    element('writing'),
    element('short_answer', { id: 'zero', answerKeyText: 'Berlin', points: 0 }),
    element('short_answer', { id: 'wrong', answerKeyText: 'Berlin', points: 0 }),
  ];
  const result = buildLiveAnswerCards(elements, undefined, { invalid: 9, writing: ' \t ', zero: 'Berlin', wrong: 'Bonn' });
  assert.equal(result.manualActivities[0].cards[0].verdict, 'unanswered');
  assert.deepEqual(result.autoActivities.flatMap(({ cards }) => cards.map(({ verdict, possible, earned }) => [verdict, possible, earned])),
    [['unanswered', 6, 0], ['unanswered', 6, 0], ['correct', 0, 0], ['wrong', 0, 0]]);
  assert.partialDeepStrictEqual(result.autoSummary, { count: 4, needsAttention: 3, earned: 0, possible: 12, percent: 0 });
  assert.equal(buildLiveAnswerCards([elements[3]], undefined, { zero: 'Berlin' }).autoSummary.percent, null);
});

test('groups by activity, keeps mixed-key work manual, and omits all materials and read confirmations', () => {
  const materials = (['text', 'link_file', 'image', 'audio', 'video', 'passage', 'explainer', 'read_confirm'] as const)
    .map((type) => element(type, { bodyText: 'not a prompt' }));
  const result = buildLiveAnswerCards([
    ...materials,
    element('mcq', { activityId: 'quiz', options: ['A'], correctOptionIndex: 0 }),
    element('writing', { activityId: 'mixed', instruction: 'Write a reflection.' }),
    element('short_answer', { activityId: 'mixed', answerKeyText: 'A' }),
    element('pair_match', { id: 'keyless' }),
  ], [{ id: 'quiz', title: 'Quiz' }, { id: 'mixed', title: 'Mixed work' }], { mcq: 0, short_answer: 'A' });
  assert.equal(result.showActivityHeadings, true);
  assert.deepEqual(result.manualActivities.map(({ id }) => id), ['mixed', 'keyless']);
  assert.deepEqual(result.autoActivities.map(({ title }) => title), ['Quiz']);
  assert.deepEqual(result.manualActivities[0].cards.map(({ number }) => number), [2, 3]);
  assert.equal(result.manualActivities[0].cards[0].prompt, 'Write a reflection.');
  assert.partialDeepStrictEqual(result.manualActivities[0].auto, { count: 1, needsAttention: 0, earned: 6, possible: 6 });
  assert.partialDeepStrictEqual(result.autoSummary, { count: 2, needsAttention: 0, earned: 12, possible: 12, percent: 100 });
  assert.deepEqual(buildLiveAnswerCards(materials, undefined, {}).autoActivities, []);
  assert.deepEqual(buildLiveAnswerCards(materials, undefined, {}).manualActivities, []);
});

test('the studio live answer pane uses only compact cards, with no full activity renderer or fallback', () => {
  const pane = readFileSync(new URL('../../components/grading/LiveClassGradingView.tsx', import.meta.url), 'utf8');
  const cards = readFileSync(new URL('../../components/grading/LiveGradingAnswers.tsx', import.meta.url), 'utf8');
  assert.match(pane, /<LiveGradingAnswers\b/);
  assert.doesNotMatch(`${pane}\n${cards}`, /\b(?:LiveActivityAnswers|ActivityElementRenderer)\b/);
});
