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

export type GlobalApiSuccessListener = () => void;
const globalApiSuccessListeners = new Set<GlobalApiSuccessListener>();

export function subscribeGlobalApiSuccess(listener: GlobalApiSuccessListener): () => void {
  globalApiSuccessListeners.add(listener);
  return () => {
    globalApiSuccessListeners.delete(listener);
  };
}

export function notifyGlobalApiSuccess(): void {
  for (const listener of globalApiSuccessListeners) {
    try {
      listener();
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

export type HttpFailureTelemetryHook = (failure: {
  path: string;
  method: string;
  error: ApiError;
}) => void;

let httpFailureTelemetryHook: HttpFailureTelemetryHook | null = null;

export function setHttpFailureTelemetryHook(hook: HttpFailureTelemetryHook | null): void {
  httpFailureTelemetryHook = hook;
}

function emitHttpFailureTelemetry(path: string, method: string, error: ApiError): void {
  if (!httpFailureTelemetryHook) return;
  try {
    httpFailureTelemetryHook({ path, method, error });
  } catch {
    // Telemetry must never break transport flow
  }
}

export interface HttpRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  requestId?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  skipTelemetry?: boolean;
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
  const outgoingRequestId = MUTATING_METHODS.has(method)
    ? options.requestId ?? generateRequestId()
    : undefined;
  if (outgoingRequestId) {
    headers['X-Request-Id'] = outgoingRequestId;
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
    const isAborted =
      (networkErr instanceof Error && networkErr.name === 'AbortError') ||
      Boolean(options.signal?.aborted);
    const errObj = new ApiError({
      code: isAborted
        ? 'ABORTED'
        : typeof navigator !== 'undefined' && navigator.onLine === false
        ? 'OFFLINE'
        : 'NETWORK_ERROR',
      message:
        networkErr instanceof Error && networkErr.message
          ? networkErr.message
          : isAborted
          ? 'Request aborted.'
          : 'Network request failed.',
      status: 0,
      requestId: outgoingRequestId,
    });
    if (!isAborted) {
      notifyGlobalApiError(errObj);
      if (!options.skipTelemetry) {
        emitHttpFailureTelemetry(path, method, errObj);
      }
    }
    throw errObj;
  }

  notifyGlobalApiSuccess();

  const rotatedToken = res.headers.get('X-Session-Token');
  if (rotatedToken) {
    const changed = rotatedToken !== memoryBearerToken;
    setMemoryToken(rotatedToken);
    if (changed) {
      broadcastTokenRotation(rotatedToken);
    }
  }

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const payload = data as {
      error?: string;
      code?: string;
      retryAfterMs?: number;
      retryAfterSeconds?: number;
      requestId?: string;
      fieldErrors?: Record<string, string>;
    };
    const retryHeader = res.headers.get('Retry-After');
    const retryAfterMs =
      typeof payload.retryAfterMs === 'number'
        ? payload.retryAfterMs
        : typeof payload.retryAfterSeconds === 'number'
        ? payload.retryAfterSeconds * 1000
        : retryHeader && /^\d+$/.test(retryHeader)
        ? Number(retryHeader) * 1000
        : undefined;
    const headerRequestId = res.headers.get('X-Request-Id')?.trim();
    const bodyRequestId = typeof payload.requestId === 'string' ? payload.requestId.trim() : undefined;
    const responseRequestId = headerRequestId || bodyRequestId || outgoingRequestId;

    const apiErr = new ApiError({
      code: (payload.code as ApiError['code'] | undefined) ?? statusToErrorCode(res.status),
      message: payload.error || `Request failed (${res.status})`,
      status: res.status,
      retryAfterMs,
      requestId: responseRequestId,
      fieldErrors: payload.fieldErrors,
      payload: data,
    });
    notifyGlobalApiError(apiErr);
    if (!options.skipTelemetry) {
      emitHttpFailureTelemetry(path, method, apiErr);
    }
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

export interface RawBlobResponse {
  blob: Blob;
  contentType: string;
  previewSource: 'binary' | 'extracted-text' | null;
}

export async function rawBlobRequest(
  path: string,
  options: HttpRequestOptions = {}
): Promise<RawBlobResponse> {
  const res = await performHttpRequest(path, options);
  const blob = await res.blob();
  const contentType = res.headers.get('Content-Type') || blob.type || 'application/octet-stream';
  const rawSource = res.headers.get('X-Laras-Preview-Source');
  const previewSource =
    rawSource === 'binary' || rawSource === 'extracted-text' ? rawSource : null;
  return { blob, contentType, previewSource };
}

export async function safeApiCall<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return ok(await fn());
  } catch (error) {
    const apiErr = toApiError(error);
    if (apiErr.code !== 'ABORTED') {
      notifyGlobalApiError(apiErr);
    }
    return err(apiErr);
  }
}

// ==========================================
// CROSS-TAB AUTH & IMPERSONATION SYNCHRONIZATION
// ==========================================
const AUTH_CHANNEL_NAME = 'larasv2-auth-sync';
const AUTH_STORAGE_KEY = 'larasv2:auth-sync-event';
const TOKEN_SYNC_CHANNEL_NAME = 'larasv2-session-token-sync';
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

// Unique per-window identifier so BroadcastChannel messages created on throwaway
// channel instances never self-deliver back to the originating tab.
const CURRENT_TAB_ID = `tab-${makeNonce()}`;

// In-memory-only cross-tab sync for rotated Bearer tokens (never written to localStorage).
export function broadcastTokenRotation(token: string): void {
  if (!token || typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(TOKEN_SYNC_CHANNEL_NAME);
    ch.postMessage({ token, at: Date.now(), nonce: makeNonce(), senderTabId: CURRENT_TAB_ID });
    ch.close();
  } catch {
    // ignore in restricted environments
  }
}

export function subscribeTokenRotationSync(onToken: (token: string) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const seenNonces = new Set<string>();
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(TOKEN_SYNC_CHANNEL_NAME);
    ch.onmessage = (ev) => {
      const raw = ev.data as { token?: unknown; nonce?: unknown; senderTabId?: unknown } | null;
      if (!raw || typeof raw.token !== 'string' || !raw.token || typeof raw.nonce !== 'string') {
        return;
      }
      if (raw.senderTabId === CURRENT_TAB_ID) return;
      if (seenNonces.has(raw.nonce)) return;
      seenNonces.add(raw.nonce);
      if (seenNonces.size > 50) {
        const first = seenNonces.values().next().value;
        if (first) seenNonces.delete(first);
      }
      onToken(raw.token);
    };
  } catch {
    ch = null;
  }
  return () => {
    if (ch) {
      try {
        ch.close();
      } catch {
        // ignore
      }
    }
  };
}

export function broadcastAuthChange(
  type: AuthSyncEventType,
  userId: string | null = null
): void {
  const payload: AuthSyncPayload & { senderTabId: string } = {
    type,
    userId,
    at: Date.now(),
    nonce: makeNonce(),
    senderTabId: CURRENT_TAB_ID,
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
    const payload = raw as Partial<AuthSyncPayload> & { senderTabId?: unknown };
    if (!payload.type || !payload.nonce) return;
    if (payload.senderTabId === CURRENT_TAB_ID) return;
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
  const payload: ImpersonationSyncPayload & { senderTabId: string } = {
    type,
    targetUserId,
    mode,
    at: Date.now(),
    nonce: makeNonce(),
    senderTabId: CURRENT_TAB_ID,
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
    const payload = raw as Partial<ImpersonationSyncPayload> & { senderTabId?: unknown };
    if (!payload.type || !payload.nonce) return;
    if (payload.senderTabId === CURRENT_TAB_ID) return;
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
