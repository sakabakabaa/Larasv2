import { ApiError, Result, err, ok, statusToErrorCode, toApiError } from './types';

let memoryBearerToken: string | null = null;
let impersonationHeaderActive = false;

export function setMemoryToken(token: string | null): void {
  memoryBearerToken = token;
}

export function getMemoryToken(): string | null {
  return memoryBearerToken;
}

export function setImpersonationHeaderActive(active: boolean): void {
  impersonationHeaderActive = active;
}

export function isImpersonationHeaderActive(): boolean {
  return impersonationHeaderActive;
}

export type GlobalApiErrorListener = (error: ApiError) => void;
const globalApiErrorListeners = new Set<GlobalApiErrorListener>();
const notifiedGlobalErrors = new WeakSet<ApiError>();

export function subscribeGlobalApiError(listener: GlobalApiErrorListener): () => void {
  globalApiErrorListeners.add(listener);
  return () => {
    globalApiErrorListeners.delete(listener);
  };
}

export function notifyGlobalApiError(error: ApiError): void {
  if (notifiedGlobalErrors.has(error)) return;
  notifiedGlobalErrors.add(error);
  for (const listener of globalApiErrorListeners) {
    try {
      listener(error);
    } catch {
      // ignore listener errors
    }
  }
}

export function generateRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

export interface HttpRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  requestId?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

async function performHttpRequest(
  path: string,
  options: HttpRequestOptions = {}
): Promise<Response> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = {
    'X-Requested-With': 'LarasApp',
    ...options.headers,
  };
  if (impersonationHeaderActive) {
    headers['X-Impersonating'] = '1';
  }
  if (MUTATING_METHODS.has(method)) {
    headers['X-Request-Id'] = options.requestId ?? generateRequestId();
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (memoryBearerToken) {
    headers['Authorization'] = `Bearer ${memoryBearerToken}`;
  }

  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
  } catch (networkErr) {
    const errObj = new ApiError({
      code: typeof navigator !== 'undefined' && navigator.onLine === false ? 'OFFLINE' : 'NETWORK_ERROR',
      message:
        networkErr instanceof Error && networkErr.message
          ? networkErr.message
          : 'Network request failed.',
      status: 0,
    });
    notifyGlobalApiError(errObj);
    throw errObj;
  }

  const rotatedToken = res.headers.get('X-Session-Token');
  if (rotatedToken) {
    setMemoryToken(rotatedToken);
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const payload = data as {
      error?: string;
      code?: string;
      retryAfterMs?: number;
      fieldErrors?: Record<string, string>;
    };
    const retryHeader = res.headers.get('Retry-After');
    const retryAfterMs =
      typeof payload.retryAfterMs === 'number'
        ? payload.retryAfterMs
        : retryHeader && /^\d+$/.test(retryHeader)
        ? Number(retryHeader) * 1000
        : undefined;
    const apiErr = new ApiError({
      code: (payload.code as ApiError['code'] | undefined) ?? statusToErrorCode(res.status),
      message: payload.error || `Request failed (${res.status})`,
      status: res.status,
      retryAfterMs,
      fieldErrors: payload.fieldErrors,
      payload: data,
    });
    notifyGlobalApiError(apiErr);
    throw apiErr;
  }

  return res;
}

export async function rawApiRequest<T = unknown>(
  path: string,
  options: HttpRequestOptions = {}
): Promise<T> {
  const res = await performHttpRequest(path, options);
  const data = await res.json().catch(() => ({}));
  return data as T;
}

export async function rawTextRequest(
  path: string,
  options: HttpRequestOptions = {}
): Promise<string> {
  const res = await performHttpRequest(path, options);
  return res.text();
}

export async function safeApiCall<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await fn());
  } catch (error) {
    const apiErr = toApiError(error);
    notifyGlobalApiError(apiErr);
    return err(apiErr);
  }
}

// ==========================================
// CROSS-TAB AUTH & IMPERSONATION SYNCHRONIZATION
// ==========================================
const AUTH_CHANNEL_NAME = 'larasv2-auth-sync';
const AUTH_STORAGE_KEY = 'larasv2:auth-sync-event';
const IMPERSONATION_CHANNEL_NAME = 'larasv2-impersonation';
const IMPERSONATION_STORAGE_KEY = 'larasv2:impersonation-sync-event';

export type AuthSyncEventType = 'login' | 'logout' | 'switch' | 'refresh';
export type ImpersonationSyncEventType = 'start' | 'upgrade' | 'stop' | 'expired';

export interface AuthSyncPayload {
  type: AuthSyncEventType;
  userId: string | null;
  at: number;
  nonce: string;
}

export interface ImpersonationSyncPayload {
  type: ImpersonationSyncEventType;
  targetUserId: string | null;
  mode: 'view' | 'full' | null;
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

export function broadcastImpersonationChange(
  type: ImpersonationSyncEventType,
  targetUserId: string | null = null,
  mode: 'view' | 'full' | null = null
): void {
  const payload: ImpersonationSyncPayload = {
    type,
    targetUserId,
    mode,
    at: Date.now(),
    nonce: makeNonce(),
  };

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(IMPERSONATION_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    } catch {
      // ignore in restricted environments
    }
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(IMPERSONATION_STORAGE_KEY, JSON.stringify(payload));
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function subscribeImpersonationSync(
  onChange: (payload: ImpersonationSyncPayload) => void
): () => void {
  const seenNonces = new Set<string>();
  const dispatchOnce = (raw: unknown) => {
    if (!raw || typeof raw !== 'object') return;
    const payload = raw as Partial<ImpersonationSyncPayload>;
    if (!payload.type || !payload.nonce) return;
    if (seenNonces.has(payload.nonce)) return;
    seenNonces.add(payload.nonce);
    if (seenNonces.size > 50) {
      const first = seenNonces.values().next().value;
      if (first) seenNonces.delete(first);
    }
    onChange({
      type: payload.type,
      targetUserId: typeof payload.targetUserId === 'string' ? payload.targetUserId : null,
      mode: payload.mode === 'view' || payload.mode === 'full' ? payload.mode : null,
      at: typeof payload.at === 'number' ? payload.at : Date.now(),
      nonce: payload.nonce,
    });
  };

  let ch: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      ch = new BroadcastChannel(IMPERSONATION_CHANNEL_NAME);
      ch.onmessage = (ev) => dispatchOnce(ev.data);
    } catch {
      ch = null;
    }
  }

  const onStorage = (ev: StorageEvent) => {
    if (ev.key !== IMPERSONATION_STORAGE_KEY || !ev.newValue) return;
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
