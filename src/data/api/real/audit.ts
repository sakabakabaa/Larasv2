import { swrCache } from '../cache';
import { rawApiRequest, safeApiCall } from '../http';
import { AuditApi, AuditEntry, paginateArray } from '../types';

export function createRealAuditApi(): AuditApi {
  return {
    list(params) {
      return safeApiCall(async () => {
        const res = await swrCache.getOrFetch('audit:logs', () =>
          rawApiRequest<{ logs: AuditEntry[] }>('/api/audit')
        );
        const logs = res.logs ?? [];
        const paged = paginateArray(logs, params);
        return { ...paged, logs };
      });
    },
    listForCourse(courseId, params) {
      return safeApiCall(async () => {
        const res = await swrCache.getOrFetch(`audit:course:${courseId}`, () =>
          rawApiRequest<{ logs: AuditEntry[] }>(
            `/api/courses/${encodeURIComponent(courseId)}/audit`
          )
        );
        const logs = res.logs ?? [];
        const paged = paginateArray(logs, params);
        return { ...paged, logs };
      });
    },
    log(entry, requestId) {
      return safeApiCall(async () => {
        await rawApiRequest('/api/audit', {
          method: 'POST',
          body: entry,
          requestId,
        });
        swrCache.invalidate('audit:');
        return { ok: true };
      });
    },
  };
}
