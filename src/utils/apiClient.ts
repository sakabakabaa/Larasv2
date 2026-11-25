// In-memory session token holder (never stored in localStorage/sessionStorage for XSS safety).
// Server also sets HttpOnly; Secure; SameSite=None; Partitioned cookie for 1-year persistence.
let memoryBearerToken: string | null = null;

export function setMemoryToken(token: string | null) {
  memoryBearerToken = token;
}

export function getMemoryToken(): string | null {
  return memoryBearerToken;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'AlderApp',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (memoryBearerToken) {
    headers['Authorization'] = `Bearer ${memoryBearerToken}`;
  }

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = (data as { error?: string }).error || `Request failed (${res.status})`;
    const err = new Error(errMsg) as Error & { status?: number; payload?: unknown };
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data as T;
}

// Cross-tab auth synchronization using BroadcastChannel
const AUTH_CHANNEL_NAME = 'alder-auth-sync';

export function broadcastAuthChange(event: 'login' | 'logout' | 'refresh') {
  if (typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
    ch.postMessage({ type: event, at: Date.now() });
    ch.close();
  } catch {
    // ignore in restricted environments
  }
}

export function subscribeAuthSync(onChange: (event: 'login' | 'logout' | 'refresh') => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
  ch.onmessage = (ev) => {
    if (ev.data?.type) onChange(ev.data.type);
  };
  return () => ch.close();
}
