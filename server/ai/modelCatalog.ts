import { createHash } from 'node:crypto';
import { fetchWithProviderGuard, validateProviderEndpointUrl, type ProviderDnsLookup } from './hostGuard.ts';

const CACHE_TTL = 5 * 60_000;
const MAX_BODY = 1024 * 1024;
const cache = new Map<string, { models: string[]; expires: number }>();
export function clearModelCatalogCache() { cache.clear(); }

function modelIds(value: unknown): string[] {
  const obj = value as { data?: unknown; models?: unknown } | null;
  const items = Array.isArray(value) ? value : Array.isArray(obj?.data) ? obj.data : Array.isArray(obj?.models) ? obj.models : [];
  return [...new Set(items.map((entry) => typeof entry === 'string' ? entry.trim() : entry && typeof entry === 'object' ? String((entry as { id?: unknown; name?: unknown }).id ?? (entry as { name?: unknown }).name ?? '').trim() : '').filter(Boolean))].slice(0, 200);
}

async function readLimited(response: Response): Promise<string> {
  if (!response.body) throw new Error('Provider response is empty.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY) { await reader.cancel(); throw new Error('Provider response exceeds 1 MiB.'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const body = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.length; }
  return new TextDecoder().decode(body);
}

export async function fetchModelCatalog(input: { baseUrl: string; apiKey: string; ownerId?: string; providerId?: string }, deps: { fetch?: typeof fetch; now?: () => number; lookup?: ProviderDnsLookup } = {}) {
  const checked = validateProviderEndpointUrl(input.baseUrl);
  if (!checked.valid || !input.apiKey) return { ok: false, models: [] as string[] };
  const root = checked.normalized!.replace(/\/+$/, '');
  const key = createHash('sha256').update(`${input.ownerId ?? ''}:${input.providerId ?? ''}:${root}:${createHash('sha256').update(input.apiKey).digest('hex')}`).digest('hex');
  const now = deps.now?.() ?? Date.now();
  const cached = cache.get(key);
  if (cached && cached.expires > now) return { ok: true, models: [...cached.models] };
  try {
    const response = await fetchWithProviderGuard(`${root}/models`, { headers: { Authorization: `Bearer ${input.apiKey}` }, signal: AbortSignal.timeout(10_000) }, deps);
    if (!response?.ok) return { ok: false, models: [] };
    const models = modelIds(JSON.parse(await readLimited(response)));
    if (!models.length) return { ok: false, models: [] };
    cache.delete(key); cache.set(key, { models, expires: now + CACHE_TTL });
    while (cache.size > 100) cache.delete(cache.keys().next().value!);
    return { ok: true, models };
  } catch { return { ok: false, models: [] }; }
}
