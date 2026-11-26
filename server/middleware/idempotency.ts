import { createHash } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import {
  findIdempotencyResult,
  saveIdempotencyResult,
} from '../repositories/sessionsRepo.ts';
import type { ServerUser } from '../repositories/usersRepo.ts';

interface IdempotentRequest extends Request {
  authUser?: ServerUser;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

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
  const actorScope = req.authUser?.id ? `user:${req.authUser.id}` : `anon:${req.ip || 'unknown'}`;

  findIdempotencyResult(actorScope, requestId, req.method, req.originalUrl, requestHash)
    .then((cached) => {
      if (cached && cached.requestHash !== requestHash) {
        res.status(409).json({ code: 'idempotency_conflict', error: 'Request ID was already used with different request data.' });
        return;
      }
      if (cached) {
        res.setHeader('X-Idempotent-Replay', 'true');
        res.status(cached.statusCode).json(cached.responseBody);
        return;
      }

      const origJson = res.json.bind(res);
      let recorded = false;
      res.json = ((body: unknown) => {
        if (!recorded && res.statusCode < 500) {
          recorded = true;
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
            console.error('Failed to persist idempotency record:', err);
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
