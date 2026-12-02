import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_LIVE_SESSIONS } from '../../src/data/seedData.ts';
import { liveAnswerIssue, isElementRequired, isElementAnswered } from '../../src/utils/answerCompleteness.ts';

test('seeded live-data-w4 explainer is read-only and does not count as a required answer', () => {
  const session = INITIAL_LIVE_SESSIONS.find((entry) => entry.id === 'live-data-w4');
  assert.ok(session);
  assert.ok(session.elements.some((element) => element.type === 'explainer'));
  assert.equal(liveAnswerIssue(session.elements, {}), 'incomplete');
  const answers = Object.fromEntries(session.elements
    .filter((element) => element.type !== 'explainer')
    .map((element) => [element.id, element.type === 'read_confirm' ? true : element.type === 'mcq' ? 0 : element.type === 'sort_list' ? element.sortItems : element.type === 'pair_match' ? Object.fromEntries((element.pairs ?? []).map((pair) => [pair.left, pair.right])) : element.type === 'gap_fill' ? element.gapAnswers : 'answer']));
  assert.equal(liveAnswerIssue(session.elements, answers), null);
});

test('passage block is read-only when points are 0 and required when points > 0', () => {
  const readOnlyPassage = {
    id: 'p-ro',
    type: 'passage' as const,
    title: 'Source Text',
    instruction: 'Read carefully.',
    instructionDe: '',
    showGerman: false,
    points: 0,
    passageText: 'Der Klimawandel ist ein wichtiges Thema.',
  };
  const gradedPassage = {
    ...readOnlyPassage,
    id: 'p-graded',
    points: 10,
  };
  const writing = {
    id: 'w-1',
    type: 'writing' as const,
    title: 'Essay',
    instruction: 'Write your essay.',
    instructionDe: '',
    showGerman: false,
    points: 90,
  };

  assert.equal(isElementRequired(readOnlyPassage), false);
  assert.equal(isElementAnswered(readOnlyPassage, 'anything'), false);
  assert.equal(isElementRequired(gradedPassage), true);
  assert.equal(isElementAnswered(gradedPassage, 'Analysis text'), true);

  // Read-only passage + writing only requires writing
  assert.equal(liveAnswerIssue([readOnlyPassage, writing], { 'w-1': 'My essay' }), null);
  // Graded passage + writing requires both
  assert.equal(liveAnswerIssue([gradedPassage, writing], { 'w-1': 'My essay' }), 'incomplete');
  assert.equal(
    liveAnswerIssue([gradedPassage, writing], { 'p-graded': 'Analysis', 'w-1': 'My essay' }),
    null
  );
});
