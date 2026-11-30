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

const CHALLENGE_TTL_MS = 10 * 60_000;
const VERIFICATION_TTL_MS = 15 * 60_000;

function signSupportPayload(domain: string, payloadB64: string): string {
  return createHmac('sha256', supportKey()).update(domain).update(':').update(payloadB64).digest('base64url');
}

function verifySignedPayload<T extends { exp?: unknown }>(domain: string, token: string): T | null {
  if (typeof token !== 'string' || token.length > 1024) return null;
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1 || token.indexOf('.', dot + 1) !== -1) return null;
  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  const expectedSig = signSupportPayload(domain, payloadB64);
  const givenBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (givenBuf.length === 0 || givenBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(givenBuf, expectedBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as T;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || parsed.exp <= Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface GuestChallengeClaims {
  studentId: string;
  nimHash: string;
  nonce: string;
  exp: number;
}

export function createGuestChallengeToken(params: {
  studentId: string;
  nimHash: string;
  ttlMs?: number;
}): string {
  const claims: GuestChallengeClaims = {
    studentId: params.studentId,
    nimHash: params.nimHash,
    nonce: randomBytes(12).toString('hex'),
    exp: Date.now() + (params.ttlMs ?? CHALLENGE_TTL_MS),
  };
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = signSupportPayload('guest-challenge-v1', payloadB64);
  return `${payloadB64}.${sig}`;
}

export function verifyGuestChallengeToken(token: string): GuestChallengeClaims | null {
  const claims = verifySignedPayload<Partial<GuestChallengeClaims>>('guest-challenge-v1', token);
  if (
    !claims ||
    typeof claims.studentId !== 'string' ||
    !claims.studentId ||
    typeof claims.nimHash !== 'string' ||
    !claims.nimHash ||
    typeof claims.nonce !== 'string' ||
    !claims.nonce ||
    typeof claims.exp !== 'number'
  ) {
    return null;
  }
  return claims as GuestChallengeClaims;
}

export interface GuestVerificationClaims {
  studentId: string;
  nimHash: string;
  exp: number;
}

export function createGuestVerificationToken(params: {
  studentId: string;
  nimHash: string;
  ttlMs?: number;
}): string {
  const claims: GuestVerificationClaims = {
    studentId: params.studentId,
    nimHash: params.nimHash,
    exp: Date.now() + (params.ttlMs ?? VERIFICATION_TTL_MS),
  };
  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = signSupportPayload('guest-verified-v1', payloadB64);
  return `${payloadB64}.${sig}`;
}

export function verifyGuestVerificationToken(token: string): GuestVerificationClaims | null {
  const claims = verifySignedPayload<Partial<GuestVerificationClaims>>('guest-verified-v1', token);
  if (
    !claims ||
    typeof claims.studentId !== 'string' ||
    !claims.studentId ||
    typeof claims.nimHash !== 'string' ||
    !claims.nimHash ||
    typeof claims.exp !== 'number'
  ) {
    return null;
  }
  return claims as GuestVerificationClaims;
}

export function safeNormalizedNameEqual(leftNormalized: string, rightNormalized: string): boolean {
  const leftDigest = createHash('sha256').update(leftNormalized, 'utf8').digest();
  const rightDigest = createHash('sha256').update(rightNormalized, 'utf8').digest();
  return timingSafeEqual(leftDigest, rightDigest);
}

