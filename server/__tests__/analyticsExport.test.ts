import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, pseudonymizeStudentId, researchCsv } from '../analytics.ts';
import { getMailer } from '../mailer.ts';

test('research pseudonyms are stable, require RESEARCH_EXPORT_KEY in production, and ignore AI_KEY_ENCRYPTION_SECRET', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevResearchKey = process.env.RESEARCH_EXPORT_KEY;
  const prevAiSecret = process.env.AI_KEY_ENCRYPTION_SECRET;
  try {
    delete process.env.RESEARCH_EXPORT_KEY;
    process.env.NODE_ENV = 'test';
    process.env.AI_KEY_ENCRYPTION_SECRET = 'secret-a';
    const devA = pseudonymizeStudentId('student-private-id');
    process.env.AI_KEY_ENCRYPTION_SECRET = 'secret-b';
    const devB = pseudonymizeStudentId('student-private-id');
    assert.equal(devA, devB);
    assert.notEqual(devA, 'student-private-id');
    assert.equal(devA.length, 64);

    process.env.RESEARCH_EXPORT_KEY = 'dedicated-research-key';
    const dedicated = pseudonymizeStudentId('student-private-id');
    assert.notEqual(dedicated, devA);

    delete process.env.RESEARCH_EXPORT_KEY;
    process.env.NODE_ENV = 'production';
    process.env.AI_KEY_ENCRYPTION_SECRET = 'still-set-but-must-not-be-used';
    assert.throws(() => pseudonymizeStudentId('student-private-id'), /RESEARCH_EXPORT_KEY is required/);
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevResearchKey === undefined) delete process.env.RESEARCH_EXPORT_KEY;
    else process.env.RESEARCH_EXPORT_KEY = prevResearchKey;
    if (prevAiSecret === undefined) delete process.env.AI_KEY_ENCRYPTION_SECRET;
    else process.env.AI_KEY_ENCRYPTION_SECRET = prevAiSecret;
  }
});

test('CSV quotes fields and neutralizes formula prefixes including tabs, CR, and leading spaces', () => {
  assert.equal(csvCell('=1+1'), "\"'=1+1\"");
  assert.equal(csvCell('+x'), "\"'+x\"");
  assert.equal(csvCell('-x'), "\"'-x\"");
  assert.equal(csvCell('@x'), "\"'@x\"");
  assert.equal(csvCell('\t=1+1'), "\"'\t=1+1\"");
  assert.equal(csvCell('\tfoo'), "\"'\tfoo\"");
  assert.equal(csvCell('\r=1+1'), "\"'\r=1+1\"");
  assert.equal(csvCell('\rfoo'), "\"'\rfoo\"");
  assert.equal(csvCell(' =1+1'), "\"' =1+1\"");
  assert.equal(csvCell('  +cmd'), "\"'  +cmd\"");
  assert.equal(csvCell('  -cmd'), "\"'  -cmd\"");
  assert.equal(csvCell('  @cmd'), "\"'  @cmd\"");
  assert.equal(csvCell('  hello'), '"  hello"');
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
