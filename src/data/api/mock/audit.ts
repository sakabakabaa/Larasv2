import { AuditApi, AuditEntry, paginateArray } from '../types';
import { MockStore } from './state';

export function createMockAuditApi(store: MockStore): AuditApi {
  return {
    list(params) {
      return store.runQuery(() => {
        const paged = paginateArray(store.auditLogs, params);
        return { ...paged, logs: [...store.auditLogs] };
      });
    },
    log(entry, requestId) {
      return store.runMutation('audit.log', requestId, () => {
        const record: AuditEntry = {
          id: `aud-${Date.now().toString(36)}`,
          timestamp: new Date().toISOString(),
          category: entry.category,
          actorName: store.currentUser?.name ?? 'User',
          actorRole: store.currentUser?.role ?? 'dosen',
          action: entry.action,
          target: entry.target,
          details: entry.details,
        };
        store.auditLogs.unshift(record);
        return { ok: true };
      });
    },
  };
}
