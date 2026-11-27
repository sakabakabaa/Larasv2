import { t } from '../i18n/store';

const KEYWORD_SOURCE =
  '(?:password|passwd|pass|pwd|pw|kata[\\s.-]+sandi|katasandi|sandi|pin|token|otp|kode)(?:nya)?';
const SENSITIVE_WORDS = new RegExp(KEYWORD_SOURCE, 'iu');
const UUID_SEG_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function hasCredentialSignal(value: string): boolean {
  const candidate = value.replace(/^[.,;!?]+|[.,;!?]+$/g, '');
  if (/\d/u.test(candidate) || /[^\p{L}\p{N}\s.,;!?]/u.test(candidate)) return true;
  return (
    [...candidate].length >= 8 &&
    /\p{L}/u.test(candidate) &&
    (/[\p{N}]/u.test(candidate) || /[^\p{L}\p{N}\s.,;!?]/u.test(candidate))
  );
}

export function redactSecretsClient(body: string, maxLen = 1000): string {
  let normalized = body
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '');
  normalized = normalized.replace(/(?:\p{L}[ .-]){4,}\p{L}/gu, (value) => {
    const compact = value.replace(/[ .-]/g, '');
    return SENSITIVE_WORDS.test(compact) ? compact : value;
  });
  normalized = normalized.replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/giu, 'Bearer [dihapus]');
  normalized = normalized.replace(/\b[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/gu, '[dihapus]');
  normalized = normalized.replace(/\b(?:sk|pk|rk|api|key)[_-][A-Za-z0-9_-]{12,}\b/giu, '[dihapus]');
  normalized = normalized.replace(/\b(?:[a-f0-9]{48}|[a-f0-9]{64})\b/giu, '[dihapus]');
  const separator = new RegExp(
    `(?<![\\p{L}\\p{N}_])${KEYWORD_SOURCE}(?:\\s+(?:saya|aku))?\\s*(?::|=|-|\\s+adalah\\b|\\s+is\\b)[^\\n]{0,200}`,
    'giu'
  );
  let redacted = normalized.replace(separator, '[dihapus]');
  const valueAfterKeyword = new RegExp(
    `(?<![\\p{L}\\p{N}_])(${KEYWORD_SOURCE})(?![\\p{L}\\p{N}_])\\s+(?:(saya|aku)\\s+)?([^\\s]+)`,
    'giu'
  );
  redacted = redacted.replace(
    valueAfterKeyword,
    (match, keyword: string, pronoun: string | undefined, value: string) => {
      const passwordPhrase = /^(?:password|passwd|pass|pwd|pw)/iu.test(keyword) && Boolean(pronoun);
      return passwordPhrase || /^token(?:nya)?$/iu.test(keyword) || hasCredentialSignal(value)
        ? '[dihapus]'
        : match;
    }
  );
  redacted = redacted.replace(
    /(?<![\p{L}\p{N}_])(?!(?:19|20)\d{2}(?!\d))(?!(?:[01]?\d|2[0-3]):[0-5]\d\b)\d{4,8}\b/gu,
    '[dihapus]'
  );
  redacted = redacted.replace(/(?<![\p{L}\p{N}_])[\p{L}\p{N}._~+/-]{20,}(?![\p{L}\p{N}_])/gu, (candidate) =>
    /\p{L}/u.test(candidate) && /\p{N}/u.test(candidate) ? '[dihapus]' : candidate
  );
  if ([...redacted].length <= maxLen) return redacted;
  const points = [...redacted];
  const truncated = points.slice(0, maxLen).join('');
  const marker = '[dihapus]';
  if (truncated.includes(marker)) return truncated;
  for (let length = marker.length - 1; length > 0; length -= 1) {
    if (truncated.endsWith(marker.slice(0, length))) {
      return points.slice(0, maxLen - length).join('') + marker;
    }
  }
  return truncated;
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

  // 5. Mask long digit sequences (8+ digits)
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

  // 8. Apply shared secret redaction & enforce maxLen
  const redacted = redactSecretsClient(text, maxLen).trim();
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

export function normalizeRoutePath(rawPath: string, maxLen = 200): string {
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

export function extractUserAgentFamily(userAgent?: string | null): string | undefined {
  if (!userAgent || typeof userAgent !== 'string') return undefined;
  const ua = userAgent.trim();
  if (!ua) return undefined;
  if (/Edg\//i.test(ua)) return 'Edge';
  if (/OPR\/|Opera/i.test(ua)) return 'Opera';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (/Chrome\//i.test(ua) && !/Chromium\//i.test(ua)) return 'Chrome';
  if (/Chromium\//i.test(ua)) return 'Chromium';
  if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) return 'Safari';
  if (/Node\.js|undici/i.test(ua)) return 'Node';
  return 'Other';
}

export function formatErrorReferenceCode(requestId?: string | null): string | null {
  if (typeof requestId !== 'string') return null;
  const trimmed = requestId.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 8);
}

export function appendServerErrorReference(
  message: string,
  status?: number | null,
  requestId?: string | null
): string {
  const cleanMsg =
    message === 'An unexpected server error occurred. Please try again.' || !message.trim()
      ? t('errorScrubbing.serverErrorFallback')
      : message.trim();

  if (typeof status !== 'number' || status < 500 || status >= 600) {
    return cleanMsg;
  }
  const ref = formatErrorReferenceCode(requestId);
  if (!ref) return cleanMsg;
  const refPrefix = t('errorBoundary.referenceCode');
  if (
    /(?:kode referensi|reference code):/i.test(cleanMsg) ||
    cleanMsg.toLowerCase().includes(`${refPrefix.toLowerCase()}:`)
  ) {
    return cleanMsg;
  }
  return t('errorScrubbing.withReference', { message: cleanMsg, ref });
}

export function formatApiErrorForToast(error: unknown, fallbackMessage: string): string {
  if (error && typeof error === 'object') {
    const candidate = error as {
      message?: unknown;
      status?: unknown;
      requestId?: unknown;
      payload?: unknown;
    };
    const msg =
      typeof candidate.message === 'string' && candidate.message.trim()
        ? candidate.message.trim()
        : fallbackMessage;
    const status = typeof candidate.status === 'number' ? candidate.status : undefined;
    let requestId =
      typeof candidate.requestId === 'string' && candidate.requestId.trim()
        ? candidate.requestId.trim()
        : undefined;
    if (!requestId && candidate.payload && typeof candidate.payload === 'object') {
      const payloadReqId = (candidate.payload as { requestId?: unknown }).requestId;
      if (typeof payloadReqId === 'string' && payloadReqId.trim()) {
        requestId = payloadReqId.trim();
      }
    }
    return appendServerErrorReference(msg, status, requestId);
  }
  return fallbackMessage;
}

export interface AdminErrorsQueryInput {
  source?: 'server' | 'client' | '';
  status?: string | number;
  route?: string;
  userId?: string;
  ticketRef?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export function buildAdminErrorsQuery(params: AdminErrorsQueryInput = {}): string {
  const sp = new URLSearchParams();
  if (params.source === 'server' || params.source === 'client') {
    sp.set('source', params.source);
  }
  if (params.status !== undefined && String(params.status).trim()) {
    sp.set('status', String(params.status).trim());
  }
  if (params.route?.trim()) {
    sp.set('route', params.route.trim());
  }
  if (params.userId?.trim()) {
    sp.set('userId', params.userId.trim());
  }
  if (params.ticketRef?.trim()) {
    sp.set('ticketRef', params.ticketRef.trim());
  }
  if (params.from?.trim()) {
    sp.set('from', params.from.trim());
  }
  if (params.to?.trim()) {
    sp.set('to', params.to.trim());
  }
  if (params.page !== undefined) {
    sp.set('page', String(Math.max(1, Math.floor(params.page))));
  }
  if (params.pageSize !== undefined) {
    sp.set('pageSize', String(Math.min(100, Math.max(1, Math.floor(params.pageSize)))));
  }
  return sp.toString();
}
