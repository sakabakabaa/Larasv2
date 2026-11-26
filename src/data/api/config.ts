export type MockFailureMode =
  | 'normal'
  | 'slow'
  | 'offline'
  | 'error'
  | 'conflict'
  | 'expired'
  | 'empty'
  | 'forbidden'
  | 'not_found'
  | 'rate_limit';

export interface DataLayerConfig {
  useMock: boolean;
  mockMode: MockFailureMode;
}

const VALID_MODES = new Set<MockFailureMode>([
  'normal',
  'slow',
  'offline',
  'error',
  'conflict',
  'expired',
  'empty',
  'forbidden',
  'not_found',
  'rate_limit',
]);

let overrideConfig: DataLayerConfig | null = null;

export function setMockConfigOverride(next: DataLayerConfig | null): void {
  overrideConfig = next;
}

function readEnvFlag(): boolean {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const raw =
    metaEnv?.VITE_USE_MOCK_API ??
    metaEnv?.VITE_MOCK_API ??
    (typeof process !== 'undefined'
      ? process.env.VITE_USE_MOCK_API ?? process.env.VITE_MOCK_API
      : undefined);

  if (!raw) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

export function parseMockQueryParam(
  search: string,
  isDev: boolean = Boolean(import.meta.env && import.meta.env.DEV === true)
): DataLayerConfig | null {
  if (!isDev || !search) return null;
  const params = new URLSearchParams(search);
  const raw = params.get('mock');
  if (raw === null) return null;

  const val = raw.trim().toLowerCase();
  if (val === '0' || val === 'false' || val === 'off' || val === 'real') {
    return { useMock: false, mockMode: 'normal' };
  }
  if (val === '' || val === '1' || val === 'true' || val === 'normal') {
    return { useMock: true, mockMode: 'normal' };
  }
  if (val === 'ratelimit' || val === 'rate-limit') {
    return { useMock: true, mockMode: 'rate_limit' };
  }
  if (val === 'notfound' || val === 'not-found') {
    return { useMock: true, mockMode: 'not_found' };
  }
  if (VALID_MODES.has(val as MockFailureMode)) {
    return { useMock: true, mockMode: val as MockFailureMode };
  }
  return { useMock: true, mockMode: 'normal' };
}

export function getDataLayerConfig(): DataLayerConfig {
  if (overrideConfig) return overrideConfig;

  if (
    import.meta.env &&
    import.meta.env.DEV === true &&
    typeof window !== 'undefined' &&
    window.location?.search
  ) {
    const fromQuery = parseMockQueryParam(window.location.search, true);
    if (fromQuery) return fromQuery;
  }

  return {
    useMock: readEnvFlag(),
    mockMode: 'normal',
  };
}

export function isMockActive(): boolean {
  return getDataLayerConfig().useMock;
}

export function getActiveMockMode(): MockFailureMode {
  return getDataLayerConfig().mockMode;
}
