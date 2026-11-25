// In-memory session token holder (never stored in localStorage/sessionStorage for XSS safety).
// Server also sets HttpOnly; Secure; SameSite=Lax cookie for 1-year persistence.
let memoryBearerToken: string | null = null;

export function setMemoryToken(token: string | null) {
  memoryBearerToken = token;
}

export function getMemoryToken(): string | null {
  return memoryBearerToken;
}

export function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

export async function apiRequest<T = unknown>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    requestId?: string;
    headers?: Record<string, string>;
  } = {}
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    'X-Requested-With': 'LarasApp',
    ...options.headers,
  };
  if (MUTATING_METHODS.has(method)) {
    headers['X-Request-Id'] = options.requestId ?? generateRequestId();
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (memoryBearerToken) {
    headers['Authorization'] = `Bearer ${memoryBearerToken}`;
  }

  const res = await fetch(path, {
    method,
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  // Capture silently rotated session token from sliding renewal
  const rotatedToken = res.headers.get('X-Session-Token');
  if (rotatedToken) {
    setMemoryToken(rotatedToken);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = (data as { error?: string }).error || `Request failed (${res.status})`;
    const err = new Error(errMsg) as Error & { status?: number; payload?: unknown; code?: string };
    err.status = res.status;
    err.payload = data;
    err.code = (data as { code?: string }).code;
    throw err;
  }
  return data as T;
}

// ==========================================
// CROSS-TAB AUTH SYNCHRONIZATION
// BroadcastChannel + localStorage `storage` event fallback (never stores tokens or secrets)
// ==========================================
const AUTH_CHANNEL_NAME = 'alder-auth-sync';
const AUTH_STORAGE_KEY = 'alder:auth-sync-event';

export type AuthSyncEventType = 'login' | 'logout' | 'switch' | 'refresh';

export interface AuthSyncPayload {
  type: AuthSyncEventType;
  userId: string | null;
  at: number;
  nonce: string;
}

function makeNonce(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function broadcastAuthChange(
  type: AuthSyncEventType,
  userId: string | null = null
): void {
  const payload: AuthSyncPayload = {
    type,
    userId,
    at: Date.now(),
    nonce: makeNonce(),
  };

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    } catch {
      // ignore in restricted environments
    }
  }

  // Fallback for tabs/browsers where BroadcastChannel does not deliver across browsing contexts.
  // Stores only the non-sensitive event type, userId, timestamp, and dedupe nonce (never session tokens).
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(payload));
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function subscribeAuthSync(
  onChange: (payload: AuthSyncPayload) => void
): () => void {
  const seenNonces = new Set<string>();
  const dispatchOnce = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const payload = raw as Partial<AuthSyncPayload>;
    if (!payload.type || !payload.nonce) return;
    if (seenNonces.has(payload.nonce)) return;
    seenNonces.add(payload.nonce);
    // Keep dedupe set bounded
    if (seenNonces.size > 50) {
      const first = seenNonces.values().next().value;
      if (first) seenNonces.delete(first);
    }
    onChange({
      type: payload.type,
      userId: typeof payload.userId === 'string' ? payload.userId : null,
      at: typeof payload.at === 'number' ? payload.at : Date.now(),
      nonce: payload.nonce,
    });
  };

  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
      ch.onmessage = (ev) => dispatchOnce(ev.data);
    } catch {
      ch = null;
    }
  }

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== AUTH_STORAGE_KEY || !ev.newValue) return;
    try {
      dispatchOnce(JSON.parse(ev.newValue));
    } catch {
      // ignore malformed payloads
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  return () => {
    if (ch) {
      try {
        ch.close();
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}
