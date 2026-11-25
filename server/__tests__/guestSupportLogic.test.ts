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
  assert.equal(verifyPhantomToken(`${token.slice(0, -1)}0`), false);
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
  assert.ok([...redactSecrets('x'.repeat(1100))].length <= 1000);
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
