import { createHash } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import {
  findIdempotencyResult,
  saveIdempotencyResult,
} from '../repositories/sessionsRepo.ts';
import type { ServerUser } from '../repositories/usersRepo.ts';

interface IdempotentRequest extends Request {
  authActor?: ServerUser;
  authUser?: ServerUser;
  impersonation?: { active: boolean; mode: 'view' | 'full' } | null;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
type FlightResult = { statusCode: number; responseBody: unknown };
/** `response` resolves to null when the first request ended without a JSON answer that could be replayed. */
const inFlightRequests = new Map<string, { requestHash: string; response: Promise<FlightResult | null>; resolve: (result: FlightResult | null) => void }>();
/** How long a handler may keep working after its client disconnected before a retry is allowed to run again. */
const ABANDONED_AFTER_MS = 30_000;

export function inFlightRequestCount(): number {
  return inFlightRequests.size;
}

/**
 * Routes whose responses contain one-time secrets, passwords, or session/reset tokens
 * must NEVER have their response bodies persisted to the idempotency_keys table.
 */
function isSecretBearingRoute(url: string): boolean {
  const pathOnly = url.split('?')[0];
  if (pathOnly.startsWith('/api/auth/')) return true;
  if (pathOnly === '/api/roster/bulk-activate') return true;
  if (pathOnly === '/api/roster/reissue-passwords') return true;
  if (/^\/api\/roster\/student\/[^/]+\/(reset-link|reissue-password)$/.test(pathOnly)) return true;
  if (/^\/api\/chat\/threads\/[^/]+\/reset-link$/.test(pathOnly)) return true;
  if (/^\/api\/admin\/users\/[^/]+\/password$/.test(pathOnly)) return true;
  return false;
}

function extractRequestId(req: Request): string | null {
  const fromHeader = req.headers['x-request-id'];
  if (typeof fromHeader === 'string' && fromHeader.trim()) {
    return fromHeader.trim().slice(0, 128);
  }
  const fromBody = (req.body as { requestId?: unknown } | undefined)?.requestId;
  if (typeof fromBody === 'string' && fromBody.trim()) {
    return fromBody.trim().slice(0, 128);
  }
  return null;
}

/**
 * Idempotency middleware for mutating routes:
 * When a client sends X-Request-Id (or body.requestId), replays the exact original
 * response on duplicate submissions without executing the mutation twice.
 */
export function idempotencyMiddleware(
  req: IdempotentRequest,
  res: Response,
  next: NextFunction
): void {
  if (!MUTATING_METHODS.has(req.method) || isSecretBearingRoute(req.originalUrl)) {
    next();
    return;
  }

  const requestId = extractRequestId(req);
  if (!requestId) {
    next();
    return;
  }

  const requestHash = createHash('sha256').update(JSON.stringify(req.body ?? null)).digest('hex');
  const actorScope =
    req.impersonation?.active && req.authActor?.id && req.authUser?.id
      ? `${req.authActor.id}:${req.authUser.id}:${req.impersonation.mode}`
      : req.authUser?.id
      ? `user:${req.authUser.id}`
      : `anon:${req.ip || 'unknown'}`;

  const flightKey = `${actorScope}:${requestId}:${req.method}:${req.originalUrl}`;
  findIdempotencyResult(actorScope, requestId, req.method, req.originalUrl, requestHash)
    .then(async (cached) => {
      if (cached && cached.requestHash !== requestHash) {
        res.status(409).json({ code: 'idempotency_conflict', error: 'Request ID was already used with different request data.' });
        return;
      }
      if (cached) {
        res.setHeader('X-Idempotent-Replay', 'true');
        res.status(cached.statusCode).json(cached.responseBody);
        return;
      }

      const pending = inFlightRequests.get(flightKey);
      if (pending) {
        if (pending.requestHash !== requestHash) {
          res.status(409).json({ code: 'idempotency_conflict', error: 'Request ID was already used with different request data.' });
          return;
        }
        const result = await pending.response;
        if (!result) {
          res.setHeader('Retry-After', '1');
          res.status(409).json({ code: 'request_interrupted', error: 'The first attempt was interrupted. Check whether it was saved, then try again.' });
          return;
        }
        res.setHeader('X-Idempotent-Replay', 'true');
        res.status(result.statusCode).json(result.responseBody);
        return;
      }

      let resolveResponse!: (result: FlightResult | null) => void;
      const response = new Promise<FlightResult | null>((resolve) => { resolveResponse = resolve; });
      const flight = { requestHash, response, resolve: resolveResponse };
      inFlightRequests.set(flightKey, flight);
      const release = () => {
        if (inFlightRequests.get(flightKey) === flight) inFlightRequests.delete(flightKey);
        flight.resolve(null);
      };
      // Without this, a dropped connection or a non-JSON answer left the entry behind and every retry hung.
      res.once('close', () => {
        if (recorded) return;
        if (res.writableFinished) release();
        else setTimeout(() => { if (!recorded) release(); }, ABANDONED_AFTER_MS).unref();
      });
      const origJson = res.json.bind(res);
      let recorded = false;
      res.json = ((body: unknown) => {
        if (!recorded) {
          recorded = true;
          flight.resolve({ statusCode: res.statusCode, responseBody: body });
          if (res.statusCode >= 500) {
            if (inFlightRequests.get(flightKey) === flight) inFlightRequests.delete(flightKey);
            return origJson(body);
          }
          // Persist idempotency key before completing (best effort, conflict-safe)
          saveIdempotencyResult({
            actorScope,
            requestId,
            method: req.method,
            path: req.originalUrl,
            requestHash,
            statusCode: res.statusCode,
            responseBody: body,
          }).catch((err) => {
            console.error('Failed to persist idempotency record.');
          }).finally(() => {
            if (inFlightRequests.get(flightKey) === flight) inFlightRequests.delete(flightKey);
          });
        }
        return origJson(body);
      }) as Response['json'];

      next();
    })
    .catch((err) => {
      next(err);
    });
}
