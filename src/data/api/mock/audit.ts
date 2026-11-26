import { AuditApi, AuditEntry, paginateArray } from '../types';
import { MockStore } from './state';

export function createMockAuditApi(store: MockStore): AuditApi {
  return {
    list(params) {
      return store.runQuery(() => {
        store.assertAdmin();
        const logs = store.isEmptyMode() ? [] : [...store.auditLogs];
        const paged = paginateArray(logs, params);
        return { ...paged, logs };
      });
    },
    listForCourse(courseId, params) {
      return store.runQuery(() => {
        store.assertDosen();
        const logs = store.isEmptyMode()
          ? []
          : store.auditLogs.filter(
              (entry) => entry.courseId === courseId && entry.actorRole !== 'admin'
            );
        const paged = paginateArray(logs, params);
        return { ...paged, logs };
      });
    },
    log(entry, requestId) {
      return store.runMutation('audit.log', requestId, () => {
        store.assertAdmin();
        const record: AuditEntry = {
          id: `aud-${Date.now().toString(36)}`,
          timestamp: new Date().toISOString(),
          category: entry.category,
          actorName: store.currentUser?.name ?? 'Admin LARAS',
          actorRole: store.currentUser?.role ?? 'admin',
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
