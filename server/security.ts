import crypto from 'crypto';
import net from 'net';
import bcrypt from 'bcryptjs';

export type PasswordHashAlgo = 'scrypt' | 'bcrypt';

// ==========================================
// Password Hashing (scrypt primary + legacy bcrypt verification with rehash)
// ==========================================
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function detectPasswordAlgo(
  storedHash: string,
  declaredAlgo?: string | null
): PasswordHashAlgo {
  if (
    declaredAlgo === 'bcrypt' ||
    storedHash.startsWith('$2a$') ||
    storedHash.startsWith('$2b$') ||
    storedHash.startsWith('$2y$')
  ) {
    return 'bcrypt';
  }
  return 'scrypt';
}

export function verifyPasswordWithUpgrade(
  password: string,
  storedHash: string,
  declaredAlgo?: string | null
): { valid: boolean; needsRehash: boolean } {
  const algo = detectPasswordAlgo(storedHash, declaredAlgo);

  if (algo === 'bcrypt') {
    const normalizedHash = storedHash.startsWith('$2y$')
      ? `$2a$${storedHash.slice(4)}`
      : storedHash;
    try {
      const ok = bcrypt.compareSync(password, normalizedHash);
      return { valid: ok, needsRehash: ok };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  const parts = storedHash.split(':');
  if (parts.length !== 2) return { valid: false, needsRehash: false };
  const [salt, expectedHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derivedBuf.length !== expectedBuf.length) {
    return { valid: false, needsRehash: false };
  }
  const ok = crypto.timingSafeEqual(derivedBuf, expectedBuf);
  return { valid: ok, needsRehash: false };
}

export function verifyPassword(
  password: string,
  storedHash: string,
  declaredAlgo?: string | null
): boolean {
  return verifyPasswordWithUpgrade(password, storedHash, declaredAlgo).valid;
}

export function generateSecureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function sha256Hex(input: Buffer | string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

// ==========================================
// Trusted Client IP Extraction (X-Forwarded-For right-to-left hop)
// ==========================================
export function normalizeIp(raw: string | undefined | null): string {
  if (!raw) return 'unknown';
  let trimmed = raw.trim();
  if (!trimmed) return 'unknown';
  // Strip IPv6 brackets and optional port for IPv4-with-port
  if (trimmed.startsWith('[') && trimmed.includes(']')) {
    trimmed = trimmed.slice(1, trimmed.indexOf(']'));
  }
  if (trimmed.startsWith('::ffff:')) {
    const mapped = trimmed.slice(7);
    if (net.isIP(mapped) === 4) return mapped;
  }
  return trimmed;
}

/**
 * Extracts the client IP from the hop appended by our outermost trusted reverse proxy.
 * Never trusts the leftmost client-supplied X-Forwarded-For value.
 *
 * Example (trustedProxyCount = 1):
 *   Client spoofs "1.2.3.4, 5.6.7.8" -> Proxy appends real client "203.0.113.9"
 *   Header is "1.2.3.4, 5.6.7.8, 203.0.113.9" -> hops[hops.length - 1] = "203.0.113.9"
 *
 * Example (trustedProxyCount = 2, e.g. CDN + LB):
 *   Header is "spoofed, 203.0.113.9, 10.0.0.5" -> hops[hops.length - 2] = "203.0.113.9"
 */
/** Cloudflare edge ranges (https://www.cloudflare.com/ips/). Same list the Traefik entrypoint trusts. */
const cloudflareRanges = (() => {
  const list = new net.BlockList();
  for (const cidr of [
    '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22',
    '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20',
    '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
    '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  ]) {
    const [addr, bits] = cidr.split('/');
    list.addSubnet(addr, Number(bits), 'ipv4');
  }
  for (const cidr of [
    '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32',
    '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
  ]) {
    const [addr, bits] = cidr.split('/');
    list.addSubnet(addr, Number(bits), 'ipv6');
  }
  return list;
})();

export function isCloudflareIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 0) return false;
  return cloudflareRanges.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

export function extractTrustedClientIp(params: {
  forwardedFor?: string | string[] | null;
  remoteAddress?: string | null;
  trustedProxyCount: number;
}): string {
  const proxyCount = Number.isInteger(params.trustedProxyCount)
    ? Math.max(0, params.trustedProxyCount)
    : 0;

  if (proxyCount === 0) {
    return normalizeIp(params.remoteAddress);
  }

  const rawHeader = Array.isArray(params.forwardedFor)
    ? params.forwardedFor.join(',')
    : params.forwardedFor ?? '';

  const hops = rawHeader
    .split(',')
    .map((part) => normalizeIp(part))
    .filter((ip) => ip !== 'unknown' && net.isIP(ip) !== 0);

  if (hops.length >= proxyCount) {
    const index = hops.length - proxyCount;
    // Behind Cloudflare our proxy appends the Cloudflare edge address, so the real visitor is the hop
    // before it. Cloudflare is only trusted by address range, so a direct client cannot fake this.
    if (index > 0 && isCloudflareIp(hops[index])) {
      return hops[index - 1];
    }
    return hops[index];
  }

  return normalizeIp(params.remoteAddress);
}

// ==========================================
// Sliding-Window Rate Limiter (injectable clock for deterministic tests)
// ==========================================
export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimitRule {
  key: string;
  max: number;
  windowMs: number;
}

const LIMITER_PRUNE_INTERVAL_MS = 60 * 1000;

export class SlidingWindowRateLimiter {
  private readonly store = new Map<string, { hits: number[]; windowMs: number }>();
  private readonly nowFn: () => number;
  private lastPrunedAt = 0;

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn;
  }

  /** Number of keys held in memory. */
  get size(): number {
    return this.store.size;
  }

  private activeHits(key: string, windowMs: number, now: number): number[] {
    return (this.store.get(key)?.hits ?? []).filter((ts) => now - ts < windowMs);
  }

  /** Drops keys whose window has passed, so guessing with endless names cannot fill the memory. */
  private prune(now: number): void {
    if (now - this.lastPrunedAt < LIMITER_PRUNE_INTERVAL_MS) return;
    this.lastPrunedAt = now;
    for (const [key, entry] of this.store) {
      const last = entry.hits[entry.hits.length - 1];
      if (last === undefined || now - last >= entry.windowMs) this.store.delete(key);
    }
  }

  private check(rules: RateLimitRule[], record: boolean): RateLimitResult {
    const now = this.nowFn();
    this.prune(now);
    let retryAfterSeconds = 0;
    let remaining = Infinity;
    const active = rules.map((rule) => {
      const hits = this.activeHits(rule.key, rule.windowMs, now);
      if (hits.length >= rule.max) {
        retryAfterSeconds = Math.max(
          retryAfterSeconds,
          Math.max(1, Math.ceil((rule.windowMs - (now - hits[0])) / 1000))
        );
      }
      remaining = Math.min(remaining, Math.max(0, rule.max - hits.length - (record ? 1 : 0)));
      return { rule, hits };
    });
    if (retryAfterSeconds > 0) return { allowed: false, remaining: 0, retryAfterSeconds };
    if (record) {
      for (const { rule, hits } of active) {
        this.store.set(rule.key, { hits: [...hits, now], windowMs: rule.windowMs });
      }
    }
    return { allowed: true, remaining, retryAfterSeconds: 0 };
  }

  consume(key: string, maxAttempts: number, windowMs: number): RateLimitResult {
    return this.check([{ key, max: maxAttempts, windowMs }], true);
  }

  /**
   * Checks several keys together, each with its own limit. If any is full, nothing is recorded and the
   * longest wait is returned; otherwise the attempt counts on all of them.
   */
  consumeRules(rules: RateLimitRule[]): RateLimitResult {
    return this.check(rules, true);
  }

  consumeAll(keys: string[], maxAttempts: number, windowMs: number): RateLimitResult {
    return this.check(this.toRules(keys, maxAttempts, windowMs), true);
  }

  /** Checks whether any of the keys is already full without counting an attempt. */
  peekAll(keys: string[], maxAttempts: number, windowMs: number): RateLimitResult {
    return this.check(this.toRules(keys, maxAttempts, windowMs), false);
  }

  private toRules(keys: string[], max: number, windowMs: number): RateLimitRule[] {
    return Array.from(new Set(keys.filter(Boolean))).map((key) => ({ key, max, windowMs }));
  }

  clear(key: string): void {
    this.store.delete(key);
  }

  resetAll(): void {
    this.store.clear();
  }
}

/** Whole classes can share one campus address, so this one is high. */
export const LOGIN_RATE_LIMIT_MAX = 300;
export const LOGIN_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
/** Wrong passwords for one account from one address. */
export const LOGIN_ACCOUNT_LIMIT_MAX = 10;
/** Wrong passwords for one account from anywhere. Higher, so a stranger cannot easily lock someone out. */
export const LOGIN_ACCOUNT_ANYWHERE_LIMIT_MAX = 50;
export const LOGIN_ACCOUNT_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const STEP_UP_RATE_LIMIT_MAX = 10;
export const STEP_UP_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const CLIENT_ERROR_RATE_LIMIT_MAX = 30;
export const CLIENT_ERROR_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;

const defaultLimiter = new SlidingWindowRateLimiter();

export function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number
): RateLimitResult {
  return defaultLimiter.consume(key, maxAttempts, windowMs);
}

export function checkLoginRateLimit(clientIp: string, identifier: string): RateLimitResult {
  const { account, accountFromIp } = loginAccountKeys(clientIp, identifier);
  return defaultLimiter.consumeRules([
    { key: `login:ip:${normalizeIp(clientIp)}`, max: LOGIN_RATE_LIMIT_MAX, windowMs: LOGIN_RATE_LIMIT_WINDOW_MS },
    { key: accountFromIp, max: LOGIN_ACCOUNT_LIMIT_MAX, windowMs: LOGIN_ACCOUNT_LIMIT_WINDOW_MS },
    { key: account, max: LOGIN_ACCOUNT_ANYWHERE_LIMIT_MAX, windowMs: LOGIN_ACCOUNT_LIMIT_WINDOW_MS },
  ]);
}

/** After a correct password: earlier wrong attempts no longer count against the account. */
export function clearLoginRateLimit(clientIp: string, identifier: string): void {
  const { account, accountFromIp } = loginAccountKeys(clientIp, identifier);
  defaultLimiter.clear(account);
  defaultLimiter.clear(accountFromIp);
}

function loginAccountKeys(clientIp: string, identifier: string) {
  // Long input is cut so it cannot be used to fill the memory.
  const id = identifier.trim().toLowerCase().slice(0, 200);
  return { account: `login:id:${id}`, accountFromIp: `login:id-ip:${id}|${normalizeIp(clientIp)}` };
}

export function checkClientErrorRateLimit(userId: string, clientIp: string): RateLimitResult {
  const userKey = `client-error:user:${userId}`;
  const ipKey = `client-error:ip:${normalizeIp(clientIp)}`;
  return defaultLimiter.consumeAll(
    [userKey, ipKey],
    CLIENT_ERROR_RATE_LIMIT_MAX,
    CLIENT_ERROR_RATE_LIMIT_WINDOW_MS
  );
}

export function peekStepUpRateLimit(actorId: string, clientIp: string): RateLimitResult {
  const actorKey = `stepup:actor:${actorId}`;
  const ipKey = `stepup:ip:${normalizeIp(clientIp)}`;
  return defaultLimiter.peekAll([actorKey, ipKey], STEP_UP_RATE_LIMIT_MAX, STEP_UP_RATE_LIMIT_WINDOW_MS);
}

export function recordStepUpFailure(actorId: string, clientIp: string): RateLimitResult {
  const actorKey = `stepup:actor:${actorId}`;
  const ipKey = `stepup:ip:${normalizeIp(clientIp)}`;
  return defaultLimiter.consumeAll([actorKey, ipKey], STEP_UP_RATE_LIMIT_MAX, STEP_UP_RATE_LIMIT_WINDOW_MS);
}

export function clearStepUpRateLimit(actorId: string): void {
  defaultLimiter.clear(`stepup:actor:${actorId}`);
}

export function clearRateLimit(key: string): void {
  defaultLimiter.clear(key);
}

export function maskEmail(email: string): string {
  const clean = email.trim();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

export function generateTemporaryPassword(): string {
  // 16-char high-entropy password with mixed upper/lower/digits/symbols
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_';
  const all = upper + lower + digits + symbols;
  const bytes = crypto.randomBytes(16);
  const chars = [
    upper[bytes[0] % upper.length],
    lower[bytes[1] % lower.length],
    digits[bytes[2] % digits.length],
    symbols[bytes[3] % symbols.length],
  ];
  for (let i = 4; i < 16; i++) {
    chars.push(all[bytes[i] % all.length]);
  }
  // Fisher-Yates shuffle with additional random bytes
  const shuffleBytes = crypto.randomBytes(chars.length);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = shuffleBytes[i] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

// ==========================================
// Unsafe Provider Host Validator (SSRF Guard)
// ==========================================
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  '0.0.0.0',
  'metadata.google.internal',
  'metadata.goog',
  'metadata',
  '169.254.169.254',
  '::1',
  '[::1]',
]);

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (clean === '::1' || clean === '::') return true;
  if (clean.startsWith('fc') || clean.startsWith('fd')) return true;
  if (
    clean.startsWith('fe8') ||
    clean.startsWith('fe9') ||
    clean.startsWith('fea') ||
    clean.startsWith('feb')
  ) {
    return true;
  }
  if (clean.startsWith('::ffff:')) {
    return isPrivateIPv4(clean.replace('::ffff:', ''));
  }
  return false;
}

export function validateProviderEndpointUrl(
  rawUrl: string
): { valid: boolean; reason?: string; normalized?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Provider endpoint URL is required.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Invalid URL format.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only HTTPS provider endpoints are permitted.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: 'Embedded credentials in URLs are not permitted.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost') ||
    host.endsWith('.lan')
  ) {
    return { valid: false, reason: `Blocked unsafe host: ${host}` };
  }

  const ipVersion = net.isIP(host.replace(/^\[|\]$/g, ''));
  if (ipVersion === 4 && isPrivateIPv4(host)) {
    return { valid: false, reason: 'Private, loopback, or metadata IPv4 addresses are blocked.' };
  }
  if (ipVersion === 6 && isPrivateIPv6(host)) {
    return { valid: false, reason: 'Private or loopback IPv6 addresses are blocked.' };
  }

  return { valid: true, normalized: parsed.toString() };
}

// ==========================================
// Cookie Parsing Helper
// ==========================================
export function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v; // Malformed escape such as "%": keep the raw text, never throw on client input.
    }
  }
  return out;
}
