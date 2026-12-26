import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAuditDetails, formatAuditTarget } from '../formatAuditDetails.ts';

test('formatAuditDetails converts grading JSON diffs into readable text', () => {
  const raw =
    'Before: {"score":null,"released":false,"status":"submitted"}. After: {"score":75,"released":true,"status":"graded"}.';
  assert.equal(
    formatAuditDetails(raw),
    'Score: none → 75 · Released: no → yes · Status: submitted → graded'
  );
});

test('formatAuditDetails preserves reason and ignores unchanged fields', () => {
  const raw =
    'Before: {"overrideScore":null,"score":70}. After: {"overrideScore":85,"score":70}. Reason: Rubric recount';
  assert.equal(
    formatAuditDetails(raw),
    'Override score: none → 85 · Reason: Rubric recount'
  );
});

test('formatAuditDetails handles nested rubric objects and trailing flags', () => {
  const raw =
    'Before: {"score":null,"overrideScore":null,"rubricScores":null}. After: {"score":75,"overrideScore":null,"rubricScores":{"rc-1798273982214-0":75}}. feedbackChanged: true, rubricChanged: true. Reason: lecturer grading.';
  assert.equal(
    formatAuditDetails(raw),
    'Score: none → 75 · Rubric scores: none → 1 item · Feedback updated · Rubric updated · Reason: lecturer grading'
  );
});

test('formatAuditDetails leaves plain sentences and malformed JSON untouched', () => {
  assert.equal(formatAuditDetails('Updated attendance for Class A'), 'Updated attendance for Class A');
  const malformed = 'Before: {bad}. After: {worse}.';
  assert.equal(formatAuditDetails(malformed), malformed);
});

test('formatAuditTarget softens internal id prefixes', () => {
  assert.equal(formatAuditTarget('stu-sofia · asg-1798272442544-3mg'), 'sofia · Assignment');
  assert.equal(formatAuditTarget('Class A attendance'), 'Class A attendance');
});
