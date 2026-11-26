import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, pseudonymizeStudentId, researchCsv } from '../analytics.ts';
import { getMailer } from '../mailer.ts';

test('research pseudonyms are stable and do not expose source ids', () => {
  const first = pseudonymizeStudentId('student-private-id');
  assert.equal(first, pseudonymizeStudentId('student-private-id'));
  assert.notEqual(first, 'student-private-id');
  assert.equal(first.length, 64);
});

test('CSV quotes fields and neutralizes formula prefixes', () => {
  assert.equal(csvCell('=1+1'), "\"'=1+1\"");
  assert.equal(csvCell('+x'), "\"'+x\"");
  assert.equal(csvCell('-x'), "\"'-x\"");
  assert.equal(csvCell('@x'), "\"'@x\"");
  assert.equal(csvCell('a,"b'), '"a,""b"');
});

test('research export contains pseudonymous student ids and no source identity columns', () => {
  const csv = researchCsv([{ studentId: 's-123', assignmentId: 'a-1', status: 'graded', score: 80, isLate: false, feedbackActedOn: true }]);
  assert.match(csv, /"student_id","assignment_id","status","score","is_late","feedback_acted_on"/);
  assert.doesNotMatch(csv, /s-123|name|email|nim/i);
  assert.match(csv, new RegExp(pseudonymizeStudentId('s-123')));
});

test('development mail logging omits message content and tokens', async () => {
  const output: string[] = [];
  const original = console.info;
  console.info = (...args: unknown[]) => output.push(args.map(String).join(' '));
  try {
    await getMailer().sendMail({ to: 'person@example.test', subject: 'Reset', text: 'password=secret reset-token=private-token' });
  } finally { console.info = original; }
  assert.doesNotMatch(output.join(' '), /secret|private-token|person@example/);
});
