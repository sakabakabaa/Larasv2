import {
  normalizeRoutePath,
  scrubErrorMessage,
} from '../../../shared/errorScrubbing';
import { ApiError, ClientErrorSource, TelemetryApi } from '../types';
import { MockStore } from './state';

const ALLOWED_CLIENT_ERROR_SOURCES = new Set<ClientErrorSource>([
  'window.onerror',
  'unhandledrejection',
  'http',
  'react',
]);
const TELEMETRY_REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const DEDUP_WINDOW_MS = 10_000;

export function createMockTelemetryApi(store: MockStore): TelemetryApi {
  return {
    reportClientError(input) {
      return store.runMutation(
        'telemetry.reportClientError',
        input.requestId ?? `cli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        () => {
          if (!store.currentUser) {
            throw new ApiError({
              code: 'UNAUTHORIZED',
              status: 401,
              message: 'Sign in required.',
            });
          }

          if (
            typeof input?.message !== 'string' ||
            !input.message.trim() ||
            [...input.message].length > 300
          ) {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'Pesan galat wajib diisi (maksimal 300 karakter).',
            });
          }

          if (input.name !== undefined && (typeof input.name !== 'string' || [...input.name].length > 60)) {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'Nama galat tidak valid (maksimal 60 karakter).',
            });
          }

          if (input.source !== undefined && !ALLOWED_CLIENT_ERROR_SOURCES.has(input.source)) {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'Sumber galat klien tidak valid.',
            });
          }

          if (input.route !== undefined && (typeof input.route !== 'string' || [...input.route].length > 200)) {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'Rute galat tidak valid (maksimal 200 karakter).',
            });
          }

          if (
            input.status !== undefined &&
            (typeof input.status !== 'number' ||
              !Number.isInteger(input.status) ||
              input.status < 0 ||
              input.status > 599)
          ) {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'Kode status galat harus bilangan bulat 0-599.',
            });
          }

          if (input.requestId !== undefined && !TELEMETRY_REQUEST_ID_RE.test(input.requestId)) {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'Format requestId tidak valid.',
            });
          }

          if (
            input.userAgentFamily !== undefined &&
            (typeof input.userAgentFamily !== 'string' || [...input.userAgentFamily].length > 40)
          ) {
            throw new ApiError({
              code: 'VALIDATION_ERROR',
              status: 400,
              message: 'userAgentFamily tidak valid (maksimal 40 karakter).',
            });
          }

          const cleanRoute = normalizeRoutePath(input.route ?? '/') || '/';
          const cleanStatus = input.status ?? 0;
          const cleanErrorCode = (input.name?.trim() || input.source || 'CLIENT_ERROR').slice(0, 60);
          const cleanSummary = scrubErrorMessage(input.message);
          const nowMs = Date.now();
          const dedupSinceMs = nowMs - DEDUP_WINDOW_MS;

          const existing = store.errorEvents.find(
            (item) =>
              item.route === cleanRoute &&
              item.status === cleanStatus &&
              (item.errorCode ?? null) === (cleanErrorCode ?? null) &&
              item.summary === cleanSummary &&
              Date.parse(item.createdAt) >= dedupSinceMs
          );

          if (existing) {
            existing.occurrences += 1;
            return { ok: true as const };
          }

          const actor = store.actorUser ?? store.currentUser;
          store.errorEvents.unshift({
            id: `err-mock-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
            source: 'client',
            route: cleanRoute,
            method: input.source === 'http' ? 'HTTP' : 'CLIENT',
            status: cleanStatus,
            requestId: input.requestId ?? null,
            errorCode: cleanErrorCode,
            summary: cleanSummary,
            occurrences: 1,
            redactedUserId: `red_${actor.id}`,
            userRole: actor.role,
            linkedUserId: actor.id,
            linkedTicketId: null,
            aiProviderId: null,
            createdAt: new Date(nowMs).toISOString(),
          });

          return { ok: true as const };
        }
      );
    },
  };
}
