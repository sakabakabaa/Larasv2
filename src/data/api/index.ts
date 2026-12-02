import { swrCache } from './cache';
import { getActiveMockMode, getDataLayerConfig, isMockActive, parseMockQueryParam, setMockConfigOverride } from './config';
import {
  AuthSyncEventType,
  AuthSyncPayload,
  GlobalApiErrorListener,
  GlobalApiSuccessListener,
  ImpersonationSyncEventType,
  ImpersonationSyncPayload,
  broadcastAuthChange,
  broadcastImpersonationChange,
  generateRequestId,
  getMemoryToken,
  isImpersonationHeaderActive,
  setImpersonationHeaderActive,
  setMemoryToken,
  subscribeAuthSync,
  subscribeGlobalApiError,
  subscribeGlobalApiSuccess,
  subscribeImpersonationSync,
  subscribeTokenRotationSync,
} from './http';
import {
  clientErrorReporter,
  installClientErrorTelemetry,
} from './errorReporter';
import { createMockApi } from './mock';
import { createRealApi } from './real';
import { LarasApi } from './types';

let cachedRealApi: LarasApi | null = null;
let cachedMockApi: LarasApi | null = null;

export function getApi(): LarasApi {
  if (isMockActive()) {
    if (!cachedMockApi) cachedMockApi = createMockApi();
    return cachedMockApi;
  }
  if (!cachedRealApi) cachedRealApi = createRealApi();
  return cachedRealApi;
}

export const api: LarasApi = getApi();

export function resetApiInstances(): void {
  cachedRealApi = null;
  cachedMockApi = null;
  swrCache.clear();
  setImpersonationHeaderActive(false);
}

export {
  broadcastAuthChange,
  broadcastImpersonationChange,
  clientErrorReporter,
  createMockApi,
  createRealApi,
  generateRequestId,
  getActiveMockMode,
  getDataLayerConfig,
  getMemoryToken,
  installClientErrorTelemetry,
  isImpersonationHeaderActive,
  isMockActive,
  parseMockQueryParam,
  setImpersonationHeaderActive,
  setMemoryToken,
  setMockConfigOverride,
  subscribeAuthSync,
  subscribeGlobalApiError,
  subscribeGlobalApiSuccess,
  subscribeImpersonationSync,
  subscribeTokenRotationSync,
  swrCache,
};
export type {
  AuthSyncEventType,
  AuthSyncPayload,
  GlobalApiErrorListener,
  GlobalApiSuccessListener,
  ImpersonationSyncEventType,
  ImpersonationSyncPayload,
};
export * from './types';
