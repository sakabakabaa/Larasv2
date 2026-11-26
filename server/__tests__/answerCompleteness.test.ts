import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_LIVE_SESSIONS } from '../../src/data/seedData.ts';
import { liveAnswerIssue } from '../../src/utils/answerCompleteness.ts';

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
