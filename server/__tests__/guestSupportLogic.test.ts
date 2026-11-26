import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPhantomToken, hashGuestToken, hashNim, normalizeNim, safeHashEqual, verifyPhantomToken } from '../support/crypto.ts';
import { redactSecrets } from '../support/redaction.ts';
import { MemoryLimiter } from '../support/limits.ts';
import { guestVisibleStatus, lecturerOwnsStudentThread, statusForNewThread, supportJsonSize } from '../support/contracts.ts';

test('guest tokens and phantom tokens are verified without exposing the secret', () => {
  process.env.SUPPORT_HASH_KEY = 'test-key';
  const token = createPhantomToken();
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.equal(verifyPhantomToken(token), true);
  assert.equal(verifyPhantomToken(`${token.slice(0, -1)}${token.endsWith('0') ? '1' : '0'}`), false);
  assert.equal(safeHashEqual(hashGuestToken('secret'), hashGuestToken('secret')), true);
  assert.equal(normalizeNim(' 123@STUDENT.UPI.EDU '), '123');
  assert.equal(hashNim(' 123 '), hashNim('123'));
});

test('guest support fails closed without hash key', () => {
  delete process.env.SUPPORT_HASH_KEY;
  assert.throws(() => hashNim('123'));
});

test('guest redaction removes credentials and caps messages', () => {
  assert.match(redactSecrets('password saya: abc123'), /\[dihapus\]/);
  assert.match(redactSecrets('OTP 123456'), /\[dihapus\]/);
  for (const secret of [
    'Bearer abcdefghijklmnopqrstuvwxyz0123456789',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturetoken123456789',
    'sk-proj-abcdefghijklmnopqrstuvwxyz0123456789',
    'MixedToken0123456789LongValue',
    'a'.repeat(48),
    'b'.repeat(64),
    'password: P@ss!word#42',
    'password myP@ssword42',
    'p a s s w o r d: abc123',
    'p.a.s.s.w.o.r.d = abc123',
  ]) {
    const redacted = redactSecrets(secret);
    assert.match(redacted, /\[dihapus\]/, `redacts ${secret.slice(0, 18)}`);
    assert.ok(!redacted.includes(secret));
  }
  assert.ok([...redactSecrets(`${'x'.repeat(990)} ${'y'.repeat(200)} password: secret`)].length <= 1000);
  assert.ok([...redactSecrets('😀'.repeat(1001))].length <= 1000);
  const boundary = redactSecrets(`${'x'.repeat(991)} password: secret`);
  assert.ok(boundary.endsWith('[dihapus]'));
  assert.equal(boundary.slice(-9), '[dihapus]', 'truncation does not split the redaction marker');
});

test('guest limiter enforces sliding-window limits', () => {
  let now = 0;
  const limiter = new MemoryLimiter(10, () => now);
  assert.equal(limiter.consume('ip', 2, 1000), true);
  assert.equal(limiter.consume('ip', 2, 1000), true);
  assert.equal(limiter.consume('ip', 2, 1000), false);
  now = 1001;
  assert.equal(limiter.consume('ip', 2, 1000), true);
});

test('guest limiter consumes multiple buckets only when all have capacity', () => {
  const limiter = new MemoryLimiter();
  assert.equal(limiter.consumeAll([{ key: 'ip', max: 1, windowMs: 1000 }, { key: 'token', max: 1, windowMs: 1000 }]), true);
  assert.equal(limiter.consumeAll([{ key: 'ip', max: 1, windowMs: 1000 }, { key: 'token-2', max: 1, windowMs: 1000 }]), false);
  assert.equal(limiter.consume('token-2', 1, 1000), true, 'rejection does not consume the other bucket');
});

test('known and phantom session response contracts have matching shape and size', () => {
  process.env.SUPPORT_HASH_KEY = 'test-key';
  const knownStart = { ref: `gs-${'a'.repeat(36)}`, token: 'a'.repeat(64) };
  const phantomStart = { ref: `gs-${'b'.repeat(36)}`, token: createPhantomToken() };
  assert.deepEqual(Object.keys(knownStart), Object.keys(phantomStart));
  assert.equal(supportJsonSize(knownStart), supportJsonSize(phantomStart));
  const knownPoll = { status: guestVisibleStatus('open' as const), messages: [] };
  const phantomPoll = { status: guestVisibleStatus('held' as const), messages: [] };
  assert.deepEqual(Object.keys(knownPoll), Object.keys(phantomPoll));
  assert.equal(supportJsonSize(knownPoll), supportJsonSize(phantomPoll));
  assert.equal(guestVisibleStatus('held'), 'open');
  assert.equal(guestVisibleStatus('resolved'), 'resolved');
  assert.equal(statusForNewThread(2), 'open');
  assert.equal(statusForNewThread(3), 'held');
  assert.equal(lecturerOwnsStudentThread('student-a', new Set(['student-a'])), true);
  assert.equal(lecturerOwnsStudentThread('student-b', new Set(['student-a'])), false);
  assert.equal(lecturerOwnsStudentThread(null, new Set(['student-a'])), false);
  const knownMessage = { message: { id: `gsm-${'a'.repeat(36)}`, sender: 'guest', senderName: 'Guest', body: 'Question', createdAt: 'Today, 12:00' }, statusNotice: 'Message received. A lecturer will reply here if the account is registered.' };
  const phantomMessage = { message: { ...knownMessage.message, id: `gsm-${'b'.repeat(36)}` }, statusNotice: knownMessage.statusNotice };
  assert.deepEqual(Object.keys(knownMessage), Object.keys(phantomMessage));
  assert.equal(supportJsonSize(knownMessage), supportJsonSize(phantomMessage));
});
