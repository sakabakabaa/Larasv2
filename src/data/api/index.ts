import { swrCache } from './cache';
import { getActiveMockMode, getDataLayerConfig, isMockActive, parseMockQueryParam, setMockConfigOverride } from './config';
import {
  AuthSyncEventType,
  AuthSyncPayload,
  broadcastAuthChange,
  generateRequestId,
  getMemoryToken,
  setMemoryToken,
  subscribeAuthSync,
} from './http';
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
}

export {
  broadcastAuthChange,
  createMockApi,
  createRealApi,
  generateRequestId,
  getActiveMockMode,
  getDataLayerConfig,
  getMemoryToken,
  isMockActive,
  parseMockQueryParam,
  setMemoryToken,
  setMockConfigOverride,
  subscribeAuthSync,
  swrCache,
};
export type { AuthSyncEventType, AuthSyncPayload };
export * from './types';
