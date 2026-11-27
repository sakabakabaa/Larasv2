import {
  extractUserAgentFamily,
  normalizeRoutePath,
  scrubErrorMessage,
} from '../../../shared/errorScrubbing';
import { rawApiRequest, safeApiCall } from '../http';
import { ClientErrorReportInput, TelemetryApi } from '../types';

const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function sanitizeClientErrorPayload(input: ClientErrorReportInput): ClientErrorReportInput {
  const cleanMessage = scrubErrorMessage(input.message, 300);
  const payload: ClientErrorReportInput = {
    message: cleanMessage,
  };

  if (input.name && input.name.trim()) {
    payload.name = scrubErrorMessage(input.name.trim(), 60).slice(0, 60);
  }
  if (input.source) {
    payload.source = input.source;
  }
  if (input.route && input.route.trim()) {
    payload.route = normalizeRoutePath(input.route, 200);
  }
  if (typeof input.status === 'number' && Number.isInteger(input.status) && input.status >= 0 && input.status <= 599) {
    payload.status = input.status;
  }
  if (input.requestId && REQUEST_ID_RE.test(input.requestId.trim())) {
    payload.requestId = input.requestId.trim();
  }
  const uaFamily =
    input.userAgentFamily?.trim() ||
    (typeof navigator !== 'undefined' ? extractUserAgentFamily(navigator.userAgent) : undefined);
  if (uaFamily) {
    payload.userAgentFamily = uaFamily.slice(0, 40);
  }

  return payload;
}

export function createRealTelemetryApi(): TelemetryApi {
  return {
    reportClientError(input) {
      return safeApiCall(async () => {
        const body = sanitizeClientErrorPayload(input);
        await rawApiRequest<void>('/api/telemetry/client-error', {
          method: 'POST',
          body,
          skipTelemetry: true,
        });
        return { ok: true as const };
      });
    },
  };
}
