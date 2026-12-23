import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP, type LookupFunction } from 'node:net';
import https from 'node:https';

type LookupResult = { address: string; family: number }[];
export type ProviderDnsLookup = (hostname: string, options: { all: true; verbatim: true }) => Promise<LookupResult>;
type Lookup = ProviderDnsLookup;
const dnsCache = new Map<string, { safe: boolean; expires: number }>();
const allowHosts = () => (process.env.AI_PROVIDER_ALLOW_HOSTS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(s) && !s.includes('..'));
const normHost = (host: string) => host.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');

function ipv6Bytes(raw: string): number[] | null {
  let input = raw.toLowerCase();
  if (input.includes('.')) {
    const pos = input.lastIndexOf(':');
    const ipv4 = input.slice(pos + 1);
    if (isIP(ipv4) !== 4) return null;
    const [a, b, c, d] = ipv4.split('.').map(Number);
    input = `${input.slice(0, pos)}:${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = input.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.some((g) => !/^[\da-f]{1,4}$/.test(g))) return null;
  return groups.flatMap((g) => { const n = Number.parseInt(g, 16); return [n >> 8, n & 255]; });
}

function ipv4Blocked(host: string): boolean {
  const p = host.split('.').map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true;
  const [a, b, c] = p;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 198 && (b === 18 || b === 19))
    || (a === 192 && b === 0 && c === 0) || a >= 224;
}

export function isBlockedAddress(raw: string): boolean {
  const host = normHost(raw);
  const ver = isIP(host);
  if (ver === 4) return ipv4Blocked(host);
  if (ver !== 6) return false;
  const bytes = ipv6Bytes(host);
  if (!bytes) return true;
  const words = Array.from({ length: 8 }, (_, i) => (bytes[i * 2]! << 8) | bytes[i * 2 + 1]!);
  const first96Zero = words.slice(0, 6).every((w) => w === 0);
  const first80Zero = words.slice(0, 5).every((w) => w === 0);
  const embedded = bytes.slice(12).join('.');
  const mapped = first80Zero && words[5] === 0xffff;
  const mappedCompat = first96Zero === false && words[0] === 0 && words[1] === 0 && words[2] === 0xffff && words[3] === 0 && words[4] === 0 && words[5] === 0;
  const mappedReserved96 = words[0] === 0 && words[1] === 0 && words[2] === 0 && words[3] === 0 && words[4] === 0xffff && words[5] === 0;
  const compatible = first96Zero;
  const nat64 = words[0] === 0x64 && words[1] === 0xff9b && words.slice(2, 6).every((w) => w === 0);
  const nat64Local = words[0] === 0x64 && words[1] === 0xff9b && words[2] === 1;
  const sixToFour = words[0] === 0x2002;
  const sixToFourIpv4 = bytes.slice(2, 6).join('.');
  return bytes.every((b) => b === 0) || (first96Zero && words[7] === 1) || (mapped && ipv4Blocked(embedded))
    || (compatible && (ipv4Blocked(embedded) || bytes.every((b) => b === 0))) || mappedCompat || mappedReserved96
    || (nat64 && ipv4Blocked(embedded)) || nat64Local || (sixToFour && ipv4Blocked(sixToFourIpv4)) || (words[0]! & 0xfe00) === 0xfc00
    || (words[0]! & 0xffc0) === 0xfe80 || (words[0]! & 0xff00) === 0xff00;
}

const blockedHost = (host: string) => {
  const h = normHost(host);
  return ['localhost', 'localhost.localdomain', 'metadata', 'metadata.google.internal', 'metadata.goog'].includes(h)
    || ['.local', '.internal', '.localhost', '.lan'].some((suffix) => h.endsWith(suffix)) || isBlockedAddress(h);
};

export function validateProviderEndpointUrl(raw: string): { valid: boolean; reason?: string; normalized?: string } {
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return { valid: false, reason: 'Invalid provider URL.' }; }
  const host = normHost(url.hostname);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return { valid: false, reason: 'Provider URL must use HTTPS without credentials, query, or fragment.' };
  if (blockedHost(host)) return { valid: false, reason: 'Private, loopback, link-local, or reserved provider hosts are blocked.' };
  if (isIP(host) || (!host.includes('.') && !allowHosts().includes(host))) return { valid: false, reason: 'IP literals and unapproved bare hostnames are blocked.' };
  return { valid: true, normalized: url.toString() };
}

async function dnsSafe(hostname: string, lookup: Lookup): Promise<boolean> {
  const host = normHost(hostname);
  if (blockedHost(host)) return false;
  if (allowHosts().includes(host)) return true;
  const now = Date.now();
  const cached = dnsCache.get(host);
  if (cached && cached.expires > now) return cached.safe;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const answers = await Promise.race([
      lookup(host, { all: true, verbatim: true }) as Promise<LookupResult>,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('DNS timeout')), 2000); }),
    ]);
    const safe = answers.length > 0 && answers.every(({ address }) => !isBlockedAddress(address));
    dnsCache.set(host, { safe, expires: now + 60_000 });
    while (dnsCache.size > 200) dnsCache.delete(dnsCache.keys().next().value!);
    return safe;
  } catch { return false; } finally { if (timer) clearTimeout(timer); }
}

export async function validateProviderHost(url: string, deps: { lookup?: Lookup } = {}) {
  const parsed = validateProviderEndpointUrl(url);
  return parsed.valid && await dnsSafe(new URL(parsed.normalized!).hostname, deps.lookup ?? dnsLookup as unknown as Lookup);
}

async function resolvePinned(host: string, lookup: Lookup): Promise<string | null> {
  try {
    const answers = await lookup(normHost(host), { all: true, verbatim: true });
    if (!answers.length || (!allowHosts().includes(normHost(host)) && answers.some(({ address }) => isBlockedAddress(address)))) return null;
    return answers[0]!.address;
  } catch { return null; }
}

/** Well above any model answer or model list; stops a broken provider from filling the server's memory. */
const MAX_PROVIDER_RESPONSE_BYTES = 8 * 1024 * 1024;

export function fetchPinned(url: string, init: RequestInit, address: string): Promise<Response> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const request = https.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: `${parsed.pathname}${parsed.search}`,
      method: init.method ?? 'GET',
      headers: init.headers as Record<string, string> | undefined,
      servername: parsed.hostname,
      // Node 20+ (autoSelectFamily) calls lookup with { all: true } and expects an array of results.
      lookup: ((_hostname: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => {
        const family = isIP(address);
        if (options && options.all) callback(null, [{ address, family }]);
        else callback(null, address, family);
      }) as unknown as LookupFunction,
      signal: init.signal ?? undefined,
    }, (response) => {
      const chunks: Buffer[] = [];
      let received = 0;
      response.on('data', (chunk: Buffer) => {
        received += chunk.length;
        if (received > MAX_PROVIDER_RESPONSE_BYTES) request.destroy(new Error('Provider response is too large.'));
        else chunks.push(chunk);
      });
      // A connection cut mid-answer never emits 'end'.
      response.on('error', reject);
      response.on('end', () => resolve(new Response(Buffer.concat(chunks), { status: response.statusCode, headers: response.headers as HeadersInit })));
    });
    request.on('error', reject);
    if (typeof init.body === 'string' || init.body instanceof Uint8Array) request.write(init.body);
    request.end();
  });
}

export async function fetchWithProviderGuard(input: string, init: RequestInit = {}, deps: { fetch?: typeof fetch; lookup?: Lookup } = {}): Promise<Response | null> {
  const fetcher = deps.fetch;
  const lookup = deps.lookup ?? dnsLookup as unknown as Lookup;
  let current = input;
  let requestInit: RequestInit = { ...init };
  const initialOrigin = new URL(input).origin;
  for (let hop = 0; hop <= 3; hop += 1) {
    const checked = validateProviderEndpointUrl(current);
    if (!checked.valid) return null;
    const target = new URL(checked.normalized!);
    const pinnedAddress = await resolvePinned(target.hostname, lookup);
    if (!pinnedAddress) return null;
    const response = fetcher
      ? await fetcher(checked.normalized!, { ...requestInit, redirect: 'manual' })
      : await fetchPinned(checked.normalized!, { ...requestInit, redirect: 'manual' }, pinnedAddress);
    if (response.status < 300 || response.status >= 400) return response;
    if (init.method?.toUpperCase() === 'POST') { await response.body?.cancel(); throw new Error('Provider POST redirects are not allowed.'); }
    if (hop === 3) { await response.body?.cancel(); return null; }
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (!location) return null;
    const next = new URL(location, checked.normalized);
    if (next.origin !== initialOrigin) {
      const headers = new Headers(requestInit.headers);
      headers.delete('authorization');
      requestInit = { ...requestInit, headers };
    }
    current = next.toString();
  }
  return null;
}
