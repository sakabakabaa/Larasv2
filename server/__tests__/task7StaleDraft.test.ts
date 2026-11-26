import test from 'node:test';
import assert from 'node:assert/strict';
import { isAiDraftStale } from '../repositories/gradesRepo.ts';

test('AI draft is stale when submission revision or rubric changes', () => {
  const rubricUpdatedAt = new Date('2026-01-01T00:00:00Z');
  const draft = { generatedAt: '2026-01-02T00:00:00Z', generatedForRevision: 2 } as never;
  assert.equal(isAiDraftStale(draft, 2, rubricUpdatedAt, new Date('2026-01-03')), false);
  assert.equal(isAiDraftStale(draft, 3, rubricUpdatedAt, new Date('2026-01-03')), true);
  assert.equal(isAiDraftStale(draft, 2, new Date('2026-01-03'), new Date('2026-01-04')), true);
});
