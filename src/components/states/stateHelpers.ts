import type { ApiErrorCode } from '../../data/api/types';
import { t as defaultT, type TranslateFn } from '../../i18n';

export type ErrorCopyKind =
  | 'offline'
  | 'expired'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'conflict'
  | 'validation'
  | 'server';

export interface ErrorCopyResult {
  kind: ErrorCopyKind;
  title: string;
  description: string;
  actionLabel: string;
  retryAfterMs?: number;
}

export type SaveStatusKind = 'saved' | 'saving' | 'unsaved' | 'offline' | 'error';

export interface SaveStatusCopy {
  label: string;
  ariaLabel: string;
  tone: 'success' | 'info' | 'warning' | 'danger';
  showRetry: boolean;
}

export interface ConflictField {
  id: string;
  label: string;
  yours: string;
  theirs: string;
  base?: string;
}

export type ConflictChoice = 'yours' | 'theirs';

interface ErrorLike {
  code?: ApiErrorCode | string;
  status?: number;
  message?: string;
  retryAfterMs?: number;
}

/**
 * Computes exponential backoff delay in ms, respecting an explicit server retryAfterMs.
 */
export function computeRetryDelayMs(
  attempt: number,
  retryAfterMs?: number,
  baseMs = 1000,
  maxMs = 30000
): number {
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const exp = Math.min(maxMs, baseMs * Math.pow(2, safeAttempt));
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs > 0) {
    return Math.max(Math.min(maxMs, Math.ceil(retryAfterMs)), exp);
  }
  return exp;
}

/**
 * Formats milliseconds into localized plain duration text (no raw ms or error codes).
 */
export function formatRetryAfter(ms: number, tFn: TranslateFn = defaultT): string {
  if (!Number.isFinite(ms) || ms <= 0) return tFn('states.retryAfter.moments');
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  if (seconds < 60) {
    return tFn('states.retryAfter.seconds', { count: seconds });
  }
  const minutes = Math.ceil(seconds / 60);
  return tFn('states.retryAfter.minutes', { count: minutes });
}

/**
 * Backwards-compatible alias for `formatRetryAfter`.
 */
export function formatRetryAfterIndonesian(
  ms: number,
  tFn: TranslateFn = defaultT
): string {
  return formatRetryAfter(ms, tFn);
}

function detectCodeFromError(error: unknown): { code: ApiErrorCode; retryAfterMs?: number } {
  if (!error || typeof error !== 'object') {
    return { code: 'UNKNOWN' };
  }
  const candidate = error as ErrorLike;
  const retryAfterMs =
    typeof candidate.retryAfterMs === 'number' && candidate.retryAfterMs > 0
      ? candidate.retryAfterMs
      : undefined;

  if (typeof candidate.code === 'string') {
    const upper = candidate.code.toUpperCase();
    if (
      upper === 'OFFLINE' ||
      upper === 'NETWORK_ERROR' ||
      upper === 'UNAUTHORIZED' ||
      upper === 'FORBIDDEN' ||
      upper === 'NOT_FOUND' ||
      upper === 'CONFLICT' ||
      upper === 'RATE_LIMITED' ||
      upper === 'VALIDATION_ERROR' ||
      upper === 'SERVER_ERROR'
    ) {
      return { code: upper as ApiErrorCode, retryAfterMs };
    }
  }

  if (typeof candidate.status === 'number') {
    if (candidate.status === 0) return { code: 'OFFLINE', retryAfterMs };
    if (candidate.status === 401) return { code: 'UNAUTHORIZED', retryAfterMs };
    if (candidate.status === 403) return { code: 'FORBIDDEN', retryAfterMs };
    if (candidate.status === 404) return { code: 'NOT_FOUND', retryAfterMs };
    if (candidate.status === 409) return { code: 'CONFLICT', retryAfterMs };
    if (candidate.status === 429) return { code: 'RATE_LIMITED', retryAfterMs };
    if (candidate.status === 400 || candidate.status === 422) {
      return { code: 'VALIDATION_ERROR', retryAfterMs };
    }
    if (candidate.status >= 500) return { code: 'SERVER_ERROR', retryAfterMs };
  }

  return { code: 'UNKNOWN', retryAfterMs };
}

/**
 * Maps an error into plain localized copy with no raw error codes or HTTP numbers.
 */
export function getErrorCopy(
  error: unknown,
  contextLabel?: string,
  tFn: TranslateFn = defaultT
): ErrorCopyResult {
  const { code, retryAfterMs } = detectCodeFromError(error);
  const subject = contextLabel?.trim();

  switch (code) {
    case 'OFFLINE':
    case 'NETWORK_ERROR':
      return {
        kind: 'offline',
        title: tFn('states.error.offline.title'),
        description: tFn('states.error.offline.description'),
        actionLabel: tFn('common.retry'),
        retryAfterMs,
      };
    case 'UNAUTHORIZED':
      return {
        kind: 'expired',
        title: tFn('states.error.expired.title'),
        description: tFn('states.error.expired.description'),
        actionLabel: tFn('states.sessionExpired.signInAgain'),
        retryAfterMs,
      };
    case 'FORBIDDEN':
      return {
        kind: 'forbidden',
        title: tFn('states.error.forbidden.title'),
        description: tFn('states.error.forbidden.description'),
        actionLabel: tFn('common.backToHome'),
      };
    case 'NOT_FOUND':
      return {
        kind: 'not_found',
        title: subject
          ? tFn('states.error.notFound.titleWithSubject', { subject })
          : tFn('states.error.notFound.title'),
        description: tFn('states.error.notFound.description'),
        actionLabel: tFn('common.backToHome'),
      };
    case 'RATE_LIMITED': {
      const waitText = retryAfterMs
        ? formatRetryAfter(retryAfterMs, tFn)
        : tFn('states.retryAfter.moments');
      return {
        kind: 'rate_limited',
        title: tFn('states.error.rateLimited.title'),
        description: tFn('states.error.rateLimited.description', { duration: waitText }),
        actionLabel: tFn('common.retry'),
        retryAfterMs,
      };
    }
    case 'CONFLICT':
      return {
        kind: 'conflict',
        title: tFn('states.error.conflict.title'),
        description: tFn('states.error.conflict.description'),
        actionLabel: tFn('states.error.conflict.action'),
      };
    case 'VALIDATION_ERROR':
      return {
        kind: 'validation',
        title: tFn('states.error.validation.title'),
        description: tFn('states.error.validation.description'),
        actionLabel: tFn('states.error.validation.action'),
      };
    default:
      return {
        kind: 'server',
        title: subject
          ? tFn('states.error.server.titleWithSubject', { subject })
          : tFn('states.error.server.title'),
        description: tFn('states.error.server.description'),
        actionLabel: tFn('common.retry'),
        retryAfterMs,
      };
  }
}

export function getSaveStatusCopy(
  status: SaveStatusKind,
  pendingCount = 0,
  tFn: TranslateFn = defaultT
): SaveStatusCopy {
  switch (status) {
    case 'saving':
      return {
        label: tFn('states.saveStatus.saving.label'),
        ariaLabel: tFn('states.saveStatus.saving.aria'),
        tone: 'info',
        showRetry: false,
      };
    case 'offline':
      return {
        label:
          pendingCount > 0
            ? tFn('states.saveStatus.offline.labelWithCount', { count: pendingCount })
            : tFn('states.saveStatus.offline.label'),
        ariaLabel:
          pendingCount > 0
            ? tFn('states.saveStatus.offline.ariaWithCount', { count: pendingCount })
            : tFn('states.saveStatus.offline.aria'),
        tone: 'warning',
        showRetry: true,
      };
    case 'unsaved':
      return {
        label: tFn('states.saveStatus.unsaved.label'),
        ariaLabel: tFn('states.saveStatus.unsaved.aria'),
        tone: 'warning',
        showRetry: true,
      };
    case 'error':
      return {
        label: tFn('states.saveStatus.error.label'),
        ariaLabel: tFn('states.saveStatus.error.aria'),
        tone: 'danger',
        showRetry: true,
      };
    case 'saved':
    default:
      return {
        label: tFn('states.saveStatus.saved.label'),
        ariaLabel: tFn('states.saveStatus.saved.aria'),
        tone: 'success',
        showRetry: false,
      };
  }
}

/**
 * Classifies conflict fields into truly conflicting vs auto-mergeable entries.
 */
export function partitionConflictFields(fields: ConflictField[]): {
  conflicting: ConflictField[];
  autoMergeable: Array<{ id: string; resolvedValue: string; choice: ConflictChoice }>;
} {
  const conflicting: ConflictField[] = [];
  const autoMergeable: Array<{ id: string; resolvedValue: string; choice: ConflictChoice }> = [];

  for (const field of fields) {
    if (field.yours === field.theirs) {
      autoMergeable.push({ id: field.id, resolvedValue: field.yours, choice: 'yours' });
    } else if (field.base !== undefined && field.yours === field.base) {
      autoMergeable.push({ id: field.id, resolvedValue: field.theirs, choice: 'theirs' });
    } else if (field.base !== undefined && field.theirs === field.base) {
      autoMergeable.push({ id: field.id, resolvedValue: field.yours, choice: 'yours' });
    } else {
      conflicting.push(field);
    }
  }

  return { conflicting, autoMergeable };
}

export function resolveMergedConflictValues(
  fields: ConflictField[],
  choices: Record<string, ConflictChoice>
): Record<string, string> {
  const { autoMergeable } = partitionConflictFields(fields);
  const autoMap = new Map(autoMergeable.map((a) => [a.id, a.resolvedValue]));
  const result: Record<string, string> = {};

  for (const field of fields) {
    if (autoMap.has(field.id)) {
      result[field.id] = autoMap.get(field.id)!;
      continue;
    }
    const choice = choices[field.id] ?? 'yours';
    result[field.id] = choice === 'theirs' ? field.theirs : field.yours;
  }

  return result;
}
