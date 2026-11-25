import crypto from 'crypto';
import net from 'net';

// ==========================================
// Password Hashing (scrypt + random salt)
// ==========================================
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derivedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

export function generateSecureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

// ==========================================
// Rate Limiter (sliding window per key)
// ==========================================
interface RateEntry {
  timestamps: number[];
}

const rateStore = new Map<string, RateEntry>();

export function checkRateLimit(
  key: string,
  maxAttempts: number,
  windowMs: number
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  const entry = rateStore.get(key) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((t) => now - t < windowMs);

  if (entry.timestamps.length >= maxAttempts) {
    const oldest = entry.timestamps[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateStore.set(key, entry);
    return { allowed: false, remaining: 0, retryAfterSeconds };
  }

  entry.timestamps.push(now);
  rateStore.set(key, entry);
  return {
    allowed: true,
    remaining: Math.max(0, maxAttempts - entry.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function clearRateLimit(key: string): void {
  rateStore.delete(key);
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
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT
  if (a >= 224) return true; // Multicast / reserved
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (clean === '::1' || clean === '::') return true;
  if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA
  if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
    return true; // Link-local
  }
  if (clean.startsWith('::ffff:')) {
    return isPrivateIPv4(clean.replace('::ffff:', ''));
  }
  return false;
}

export function validateProviderEndpointUrl(rawUrl: string): { valid: boolean; reason?: string; normalized?: string } {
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
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}
