import { createHmac, randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getServerConfig } from './config.ts';
import { getRequestActorContext, runWithRequestActorContext } from './requestContext.ts';
import type { ServerUser } from './repositories/usersRepo.ts';
import {
  recordErrorEvent,
  runOpportunisticErrorRetention,
  type ErrorEventSource,
  type RecordErrorEventInput,
} from './repositories/errorEventsRepo.ts';
import { redactSecrets } from './support/redaction.ts';

export const MAX_ERROR_INSERTS_PER_MINUTE = 200;
const ERROR_RATE_WINDOW_MS = 60 * 1000;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export interface RequestWithContext extends Request {
  requestId?: string;
  authUser?: ServerUser;
  authActor?: ServerUser;
}

const recentInsertTimestamps: number[] = [];
const pendingWrites = new Set<Promise<void>>();
let droppedCount = 0;
let testInsertHook: ((input: RecordErrorEventInput) => Promise<unknown>) | null = null;

export function resolveRequestId(rawHeader: unknown): string {
  if (typeof rawHeader === 'string') {
    const trimmed = rawHeader.trim();
    if (REQUEST_ID_RE.test(trimmed)) {
      return trimmed;
    }
  } else if (Array.isArray(rawHeader) && typeof rawHeader[0] === 'string') {
    const trimmed = rawHeader[0].trim();
    if (REQUEST_ID_RE.test(trimmed)) {
      return trimmed;
    }
  }
  return randomUUID();
}

export function ensureRequestId(req: Request, res: Response): string {
  if (req.requestId && REQUEST_ID_RE.test(req.requestId)) {
    if (!res.getHeader('X-Request-Id')) {
      res.setHeader('X-Request-Id', req.requestId);
    }
    return req.requestId;
  }
  const requestId = resolveRequestId(req.headers['x-request-id']);
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  return requestId;
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const requestId = ensureRequestId(req, res);
  runWithRequestActorContext({ requestId }, () => next());
}

export function computeRedactedUserId(userId: string): string {
  const secret =
    process.env.SUPPORT_HASH_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    getServerConfig().devSigningSecret;
  const digest = createHmac('sha256', secret).update(`error-user:${userId}`).digest('hex');
  return `usr_${digest.slice(0, 16)}`;
}

function scrubUrlMatch(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const hasCreds = Boolean(parsed.username || parsed.password);
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    const cleaned = parsed.toString();
    if (hasCreds) {
      return cleaned.replace(/^([a-z][a-z0-9+.-]*:\/\/)/i, '$1[dihapus]@');
    }
    return cleaned;
  } catch {
    return rawUrl
      .replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@\s/]+@/i, '$1[dihapus]@')
      .replace(/[?#][^\s"'<>]*/g, '');
  }
}

export function scrubErrorMessage(raw: string, maxLen = 300): string {
  let text = raw.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!text) return 'Unexpected error';

  // 1. Strip credentials and query/hash from URLs
  text = text.replace(/\b(?:https?|postgres(?:ql)?|redis|mysql|mongodb):\/\/[^\s"'<>]+/gi, scrubUrlMatch);

  // 2. Mask email addresses
  text = text.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[dihapus]');

  // 3. Mask Basic auth & sensitive HTTP headers
  text = text.replace(/\bBasic\s+[A-Za-z0-9+/=]{6,}/gi, 'Basic [dihapus]');
  text = text.replace(
    /\b(Authorization|Cookie|Set-Cookie|X-Api-Key)\s*[:=]\s*(?:Bearer\s+)?[^\s,;]+/gi,
    '$1: [dihapus]'
  );

  // 4. Mask common secret/API-key patterns and keyword assignments
  text = text.replace(
    /\b(?:sk|pk|rk|ghp|gho|ghu|ghs|ghr|xoxb|xoxp|xoxa|xoxr)-[A-Za-z0-9_-]{12,}\b/g,
    '[dihapus]'
  );
  text = text.replace(/\bAIza[A-Za-z0-9_-]{16,}\b/g, '[dihapus]');
  text = text.replace(
    /\b(?:secret|api[_-]?key|access[_-]?token|refresh[_-]?token|session[_-]?id)\s*[:=]\s*\S+/gi,
    '[dihapus]'
  );

  // 5. Mask long digit sequences (8+ digits, e.g., NIMs, phone/ID numbers)
  text = text.replace(/(?<!\d)\d{8,}(?!\d)/g, '[dihapus]');

  // 6. Mask long hex tokens (24+ hex chars)
  text = text.replace(/\b[a-f0-9]{24,}\b/gi, '[dihapus]');

  // 7. Mask long base64-like tokens
  text = text.replace(/(?<![A-Za-z0-9_])[A-Za-z0-9+/]{24,}={0,2}(?![A-Za-z0-9_])/g, (candidate) => {
    if (/[+/=]/.test(candidate)) return '[dihapus]';
    if (/[A-Z]/.test(candidate) && /[a-z]/.test(candidate) && /\d/.test(candidate)) {
      return '[dihapus]';
    }
    return candidate;
  });

  // 8. Apply shared secret redaction & enforce 300-char limit
  const redacted = redactSecrets(text, maxLen).trim();
  if (!redacted) return 'Unexpected error';
  const points = [...redacted];
  return points.length <= maxLen ? redacted : points.slice(0, maxLen).join('');
}

export function stripQueryAndHash(rawPath: string, maxLen = 200): string {
  let clean = rawPath.trim();
  if (/^https?:\/\//i.test(clean)) {
    try {
      clean = new URL(clean).pathname;
    } catch {
      clean = clean.replace(/^https?:\/\/[^/]+/i, '');
    }
  }
  clean = clean.split('?')[0]?.split('#')[0] ?? '/';
  clean = clean.replace(/[\r\n\t]/g, '').trim();
  if (!clean) clean = '/';
  if (!clean.startsWith('/') && !clean.startsWith('ai:')) {
    clean = `/${clean}`;
  }
  return clean.slice(0, maxLen);
}

const UUID_SEG_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeRoutePath(rawPath: string, maxLen = 240): string {
  const pathOnly = stripQueryAndHash(rawPath, maxLen);
  if (pathOnly.startsWith('ai:')) return pathOnly.slice(0, maxLen);

  const normalized = pathOnly
    .split('/')
    .map((segment) => {
      if (!segment) return segment;
      if (UUID_SEG_RE.test(segment)) return ':id';
      if (/^\d+$/.test(segment)) return ':id';
      if (segment.length >= 24) return ':id';
      if (/\d/.test(segment) && (segment.length >= 6 || /[-_]/.test(segment))) {
        return ':id';
      }
      return segment;
    })
    .join('/');

  return (normalized || '/').slice(0, maxLen);
}

function extractRouteFromRequest(req?: RequestWithContext): string {
  if (!req) return '/';
  const routeObj = req.route as { path?: unknown } | undefined;
  if (routeObj && typeof routeObj.path === 'string') {
    const base = typeof req.baseUrl === 'string' ? req.baseUrl : '';
    const pattern =
      base && !routeObj.path.startsWith(`${base}/`) && routeObj.path !== base
        ? `${base}${routeObj.path}`
        : routeObj.path;
    return stripQueryAndHash(pattern, 240);
  }
  return normalizeRoutePath(req.originalUrl || req.url || req.path || '/', 240);
}

function extractErrorCode(err: unknown, explicitCode?: string | null): string | null {
  if (explicitCode && explicitCode.trim()) {
    return scrubErrorMessage(explicitCode.trim(), 80).slice(0, 80);
  }
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' && err.code.trim()) {
    return scrubErrorMessage(err.code.trim(), 80).slice(0, 80);
  }
  if (err instanceof Error && err.name) {
    return err.name.slice(0, 80);
  }
  return 'UNKNOWN_ERROR';
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name || 'Unexpected error';
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    return err.message;
  }
  return 'Unexpected error';
}

function enqueueErrorWrite(input: RecordErrorEventInput): void {
  const now = Date.now();
  const cutoff = now - ERROR_RATE_WINDOW_MS;
  while (recentInsertTimestamps.length > 0 && recentInsertTimestamps[0]! <= cutoff) {
    recentInsertTimestamps.shift();
  }
  if (recentInsertTimestamps.length >= MAX_ERROR_INSERTS_PER_MINUTE) {
    droppedCount += 1;
    return;
  }
  recentInsertTimestamps.push(now);

  const task = (async () => {
    try {
      if (testInsertHook) {
        await testInsertHook(input);
      } else {
        await recordErrorEvent(input);
      }
      runOpportunisticErrorRetention();
    } catch {
      console.error('Failed to persist error event.');
    }
  })();

  pendingWrites.add(task);
  void task.finally(() => {
    pendingWrites.delete(task);
  });
}

export function logServerError(params: {
  req?: RequestWithContext;
  err: unknown;
  status?: number;
  source?: ErrorEventSource;
  route?: string;
  method?: string;
  requestId?: string | null;
  errorCode?: string | null;
  summaryOverride?: string;
  aiProviderId?: string | null;
}): void {
  try {
    const ctx = getRequestActorContext();
    const effectiveUser = params.req?.authUser ?? ctx?.effectiveUser;
    const status =
      typeof params.status === 'number' && Number.isFinite(params.status)
        ? Math.trunc(params.status)
        : 500;
    const route = params.route
      ? stripQueryAndHash(params.route, 240)
      : extractRouteFromRequest(params.req);
    const method = (params.method ?? params.req?.method ?? 'GET').toUpperCase().slice(0, 12);
    const requestId =
      (params.requestId ?? params.req?.requestId ?? ctx?.requestId ?? null)?.slice(0, 100) ?? null;
    const errorCode = extractErrorCode(params.err, params.errorCode);
    const rawMsg = params.summaryOverride ?? extractErrorMessage(params.err);
    const summary = scrubErrorMessage(rawMsg, 300);

    const linkedUserId = effectiveUser?.id ?? null;
    const userRole = effectiveUser?.role ?? null;
    const redactedUserId = linkedUserId ? computeRedactedUserId(linkedUserId) : null;

    enqueueErrorWrite({
      source: params.source ?? 'server',
      route,
      method,
      status,
      requestId,
      errorCode,
      summary,
      redactedUserId,
      userRole,
      linkedUserId,
      aiProviderId: params.aiProviderId ?? null,
    });
  } catch {
    console.error('Failed to prepare error event.');
  }
}

export function logClientError(params: {
  user: ServerUser;
  message: string;
  name?: string;
  clientSource?: string;
  route?: string;
  status?: number;
  requestId?: string | null;
}): void {
  try {
    const route = params.route ? stripQueryAndHash(params.route, 200) : '/';
    const status =
      typeof params.status === 'number' && Number.isFinite(params.status)
        ? Math.trunc(params.status)
        : 0;
    const rawCode =
      params.name?.trim() ||
      (params.clientSource ? `CLIENT_${params.clientSource.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}` : 'CLIENT_ERROR');
    const errorCode = scrubErrorMessage(rawCode, 80).slice(0, 80);
    const summary = scrubErrorMessage(params.message, 300);
    const linkedUserId = params.user.id;
    const userRole = params.user.role;
    const redactedUserId = computeRedactedUserId(linkedUserId);

    enqueueErrorWrite({
      source: 'client',
      route,
      method: 'CLIENT',
      status,
      requestId: params.requestId ? params.requestId.slice(0, 64) : null,
      errorCode,
      summary,
      redactedUserId,
      userRole,
      linkedUserId,
      aiProviderId: null,
    });
  } catch {
    console.error('Failed to prepare client error event.');
  }
}

export async function flushErrorLogger(): Promise<void> {
  while (pendingWrites.size > 0) {
    await Promise.allSettled(Array.from(pendingWrites));
  }
}

export function getErrorLoggerStats(): { dropped: number; windowCount: number } {
  const cutoff = Date.now() - ERROR_RATE_WINDOW_MS;
  while (recentInsertTimestamps.length > 0 && recentInsertTimestamps[0]! <= cutoff) {
    recentInsertTimestamps.shift();
  }
  return {
    dropped: droppedCount,
    windowCount: recentInsertTimestamps.length,
  };
}

export function resetErrorLoggerForTest(): void {
  recentInsertTimestamps.length = 0;
  droppedCount = 0;
}

export function setErrorInsertHookForTest(
  hook: ((input: RecordErrorEventInput) => Promise<unknown>) | null
): void {
  testInsertHook = hook;
}
