import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export function normalizeNim(value: string): string {
  return value.trim().toLowerCase().replace(/@student\.upi\.edu$/i, '');
}

function supportKey(): string {
  const key = process.env.SUPPORT_HASH_KEY?.trim();
  if (!key) throw new Error('Guest support is unavailable.');
  return key;
}

export function hashNim(value: string): string {
  return createHmac('sha256', supportKey()).update(normalizeNim(value)).digest('hex');
}

export function hashSupportIp(value: string): string {
  return createHmac('sha256', supportKey()).update('guest-ip:').update(value).digest('hex');
}

export function createGuestToken(): string {
  return randomBytes(32).toString('hex');
}

export function hashGuestToken(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function safeHashEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

export function createPhantomToken(): string {
  const nonce = randomBytes(16);
  const tag = createHmac('sha256', supportKey()).update('phantom-v2').update(nonce).digest().subarray(0, 16);
  return Buffer.concat([nonce, tag]).toString('hex');
}

export function verifyPhantomToken(token: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const bytes = Buffer.from(token, 'hex');
  const nonce = bytes.subarray(0, 16);
  const given = bytes.subarray(16);
  const expected = createHmac('sha256', supportKey()).update('phantom-v2').update(nonce).digest().subarray(0, 16);
  return timingSafeEqual(given, expected);
}
