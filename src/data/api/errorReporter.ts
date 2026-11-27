import {
  extractUserAgentFamily,
  normalizeRoutePath,
  scrubErrorMessage,
  stripQueryAndHash,
} from '../../shared/errorScrubbing';
import { isMockActive } from './config';
import { rawApiRequest, setHttpFailureTelemetryHook } from './http';
import { ApiError, ClientErrorReportInput, ClientErrorSource } from './types';

const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const TELEMETRY_ENDPOINT_PATH = '/api/telemetry/client-error';

const IGNORED_ERROR_CODES = new Set([
  'ABORTED',
  'OFFLINE',
  'IMPERSONATION_READ_ONLY',
  'IMPERSONATION_EXPIRED',
  'IMPERSONATION_ENDED',
  'STEP_UP_REQUIRED',
]);

export const CLIENT_ERROR_COOLDOWN_MS = 5_000;
export const CLIENT_ERROR_DEDUP_WINDOW_MS = 60_000;
export const CLIENT_ERROR_SESSION_CAP = 20;
export const CLIENT_ERROR_DEFAULT_429_BACKOFF_MS = 60_000;

export interface HttpFailureCheckInput {
  path: string;
  status: number;
  code?: string;
  isAborted?: boolean;
  isMock?: boolean;
}

export function isReportableHttpFailure(input: HttpFailureCheckInput): boolean {
  if (input.isMock) return false;
  if (input.isAborted) return false;
  if (input.code && IGNORED_ERROR_CODES.has(input.code)) return false;

  const cleanPath = stripQueryAndHash(input.path, 200);
  if (cleanPath === TELEMETRY_ENDPOINT_PATH || cleanPath.startsWith(`${TELEMETRY_ENDPOINT_PATH}/`)) {
    return false;
  }

  if (input.status >= 400 && input.status < 500) {
    return false;
  }
  if (input.status >= 500 && input.status <= 599) {
    return true;
  }
  if (input.status === 0) {
    return input.code === 'NETWORK_ERROR' || !input.code;
  }
  return false;
}

export interface ClientErrorReporterDependencies {
  now?: () => number;
  isMockMode?: () => boolean;
  getCurrentRoute?: () => string;
  getUserAgentFamily?: () => string | undefined;
  send?: (payload: ClientErrorReportInput) => Promise<void>;
  cooldownMs?: number;
  dedupWindowMs?: number;
  maxPerSession?: number;
}

export interface ReportClientErrorEvent {
  source: ClientErrorSource;
  message: string;
  name?: string;
  route?: string;
  status?: number;
  requestId?: string;
}

function getBrowserRoutePath(): string {
  if (typeof window === 'undefined') return '/';
  const rawHash = window.location.hash;
  if (rawHash && rawHash.startsWith('#/')) {
    return rawHash.slice(1);
  }
  return window.location.pathname || '/';
}

export class ClientErrorReporter {
  private readonly now: () => number;
  private readonly isMockMode: () => boolean;
  private readonly getCurrentRoute: () => string;
  private readonly getUserAgentFamily: () => string | undefined;
  private readonly send: (payload: ClientErrorReportInput) => Promise<void>;
  private readonly cooldownMs: number;
  private readonly dedupWindowMs: number;
  private readonly maxPerSession: number;

  private authenticated = false;
  private sessionSentCount = 0;
  private lastSentAtMs: number | null = null;
  private backoffUntilMs = 0;
  private readonly dedupSeenAt = new Map<string, number>();

  constructor(deps: ClientErrorReporterDependencies = {}) {
    this.now = deps.now ?? (() => Date.now());
    this.isMockMode = deps.isMockMode ?? (() => isMockActive());
    this.getCurrentRoute = deps.getCurrentRoute ?? getBrowserRoutePath;
    this.getUserAgentFamily =
      deps.getUserAgentFamily ??
      (() =>
        typeof navigator !== 'undefined'
          ? extractUserAgentFamily(navigator.userAgent)
          : undefined);
    this.send =
      deps.send ??
      (async (payload) => {
        await rawApiRequest<void>(TELEMETRY_ENDPOINT_PATH, {
          method: 'POST',
          body: payload,
          skipTelemetry: true,
        });
      });
    this.cooldownMs = deps.cooldownMs ?? CLIENT_ERROR_COOLDOWN_MS;
    this.dedupWindowMs = deps.dedupWindowMs ?? CLIENT_ERROR_DEDUP_WINDOW_MS;
    this.maxPerSession = deps.maxPerSession ?? CLIENT_ERROR_SESSION_CAP;
  }

  setAuthenticated(authenticated: boolean): void {
    this.authenticated = authenticated;
  }

  isAuthenticated(): boolean {
    return this.authenticated;
  }

  reset(): void {
    this.sessionSentCount = 0;
    this.lastSentAtMs = null;
    this.backoffUntilMs = 0;
    this.dedupSeenAt.clear();
  }

  getStateSnapshot(): {
    authenticated: boolean;
    sessionSentCount: number;
    lastSentAtMs: number | null;
    backoffUntilMs: number;
    dedupSize: number;
  } {
    return {
      authenticated: this.authenticated,
      sessionSentCount: this.sessionSentCount,
      lastSentAtMs: this.lastSentAtMs,
      backoffUntilMs: this.backoffUntilMs,
      dedupSize: this.dedupSeenAt.size,
    };
  }

  private pruneDedup(now: number): void {
    for (const [key, seenAt] of this.dedupSeenAt.entries()) {
      if (now - seenAt >= this.dedupWindowMs) {
        this.dedupSeenAt.delete(key);
      }
    }
  }

  report(event: ReportClientErrorEvent): boolean {
    if (!this.authenticated) return false;
    if (this.isMockMode()) return false;

    const now = this.now();
    if (now < this.backoffUntilMs) return false;
    if (this.sessionSentCount >= this.maxPerSession) return false;
    if (this.lastSentAtMs !== null && now - this.lastSentAtMs < this.cooldownMs) {
      return false;
    }

    this.pruneDedup(now);
    const cleanMessage = scrubErrorMessage(event.message || 'Unexpected client error', 300);
    const prevSeen = this.dedupSeenAt.get(cleanMessage);
    if (prevSeen !== undefined && now - prevSeen < this.dedupWindowMs) {
      return false;
    }

    const payload: ClientErrorReportInput = {
      message: cleanMessage,
      source: event.source,
      route: normalizeRoutePath(event.route ?? this.getCurrentRoute(), 200),
    };

    if (event.name && event.name.trim()) {
      payload.name = scrubErrorMessage(event.name.trim(), 60).slice(0, 60);
    }
    if (
      typeof event.status === 'number' &&
      Number.isInteger(event.status) &&
      event.status >= 0 &&
      event.status <= 599
    ) {
      payload.status = event.status;
    }
    if (event.requestId && REQUEST_ID_RE.test(event.requestId.trim())) {
      payload.requestId = event.requestId.trim();
    }
    const uaFamily = this.getUserAgentFamily();
    if (uaFamily) {
      payload.userAgentFamily = uaFamily.slice(0, 40);
    }

    this.lastSentAtMs = now;
    this.dedupSeenAt.set(cleanMessage, now);
    this.sessionSentCount += 1;

    try {
      void Promise.resolve(this.send(payload)).catch((sendErr: unknown) => {
        if (sendErr && typeof sendErr === 'object') {
          const candidate = sendErr as { status?: unknown; retryAfterMs?: unknown };
          if (candidate.status === 429) {
            const retryMs =
              typeof candidate.retryAfterMs === 'number' && candidate.retryAfterMs > 0
                ? candidate.retryAfterMs
                : CLIENT_ERROR_DEFAULT_429_BACKOFF_MS;
            const currentNow = this.now();
            this.backoffUntilMs = Math.max(this.backoffUntilMs, currentNow + Math.max(1000, retryMs));
          }
        }
      });
    } catch {
      // Fire-and-forget: never throw synchronously or cause unhandled rejections
    }

    return true;
  }

  reportHttpFailure(path: string, error: ApiError): boolean {
    if (
      !isReportableHttpFailure({
        path,
        status: error.status,
        code: error.code,
        isAborted: error.code === 'ABORTED',
        isMock: this.isMockMode(),
      })
    ) {
      return false;
    }

    return this.report({
      source: 'http',
      message: error.message || `HTTP ${error.status}`,
      name: error.code ? String(error.code) : error.name,
      route: normalizeRoutePath(path, 200),
      status: error.status,
      requestId: error.requestId,
    });
  }
}

export const clientErrorReporter = new ClientErrorReporter();

let globalListenersInstalled = false;

export function installClientErrorTelemetry(): () => void {
  setHttpFailureTelemetryHook(({ path, error }) => {
    clientErrorReporter.reportHttpFailure(path, error);
  });

  if (typeof window === 'undefined' || globalListenersInstalled) {
    return () => {
      setHttpFailureTelemetryHook(null);
    };
  }

  globalListenersInstalled = true;

  const onWindowError = (ev: ErrorEvent) => {
    const errObj = ev.error as { message?: unknown; name?: unknown } | undefined;
    const rawMsg =
      (errObj && typeof errObj.message === 'string' && errObj.message.trim()) ||
      (typeof ev.message === 'string' && ev.message.trim()) ||
      'Uncaught window error';
    const rawName = errObj && typeof errObj.name === 'string' ? errObj.name : undefined;
    clientErrorReporter.report({
      source: 'window.onerror',
      message: rawMsg,
      name: rawName,
    });
  };

  const onUnhandledRejection = (ev: PromiseRejectionEvent) => {
    const reason = ev.reason as unknown;
    if (reason && typeof reason === 'object') {
      const candidate = reason as {
        name?: unknown;
        code?: unknown;
        status?: unknown;
        message?: unknown;
      };
      if (candidate.name === 'AbortError' || candidate.code === 'ABORTED') {
        return;
      }
      if (
        typeof candidate.status === 'number' &&
        candidate.status >= 400 &&
        candidate.status < 500
      ) {
        return;
      }
    }

    const rawMsg =
      reason instanceof Error
        ? reason.message || reason.name || 'Unhandled promise rejection'
        : typeof reason === 'string' && reason.trim()
        ? reason
        : 'Unhandled promise rejection';
    const rawName = reason instanceof Error ? reason.name : undefined;

    clientErrorReporter.report({
      source: 'unhandledrejection',
      message: rawMsg,
      name: rawName,
    });
  };

  window.addEventListener('error', onWindowError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);

  return () => {
    globalListenersInstalled = false;
    setHttpFailureTelemetryHook(null);
    window.removeEventListener('error', onWindowError);
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
  };
}
