import {
  buildMockScenarioNotifications,
  DEFAULT_NOTIFICATION_PREFERENCES,
  deriveStudentNotificationsFromWorkspace,
  getNotificationMockScenario,
  loadNotificationCache,
  loadNotificationPrefs,
  loadNotificationSeenMap,
  paginateNotifications,
  saveNotificationCache,
  saveNotificationPrefs,
  saveNotificationSeenMap,
  type GradeNotification,
  type NotificationPreferences,
  type NotificationWorkspaceSnapshot,
} from '../../../shared/notifications';
import { getActiveMockMode } from '../config';
import { ApiError, err, NotificationsApi, ok } from '../types';

let latestSnapshot: NotificationWorkspaceSnapshot | null = null;

/**
 * Feeds the already-fetched workspace data into the client-side notifications
 * adapter so student grade-release notifications work live without changing
 * server routes or the database schema in this task.
 */
export function setRealNotificationsWorkspaceSnapshot(
  snapshot: NotificationWorkspaceSnapshot | null
): void {
  latestSnapshot = snapshot;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function deriveCurrentNotifications(): {
  studentId: string;
  items: GradeNotification[];
} {
  const studentId = latestSnapshot?.studentId ?? '';
  if (!studentId || !latestSnapshot) {
    return { studentId: '', items: [] };
  }

  const seenMap = loadNotificationSeenMap(studentId);
  const scenario = getNotificationMockScenario();
  const base = deriveStudentNotificationsFromWorkspace(latestSnapshot, seenMap);

  if (scenario) {
    return {
      studentId,
      items: buildMockScenarioNotifications(
        scenario,
        base,
        latestSnapshot.courses,
        seenMap
      ),
    };
  }

  if (getActiveMockMode() === 'empty') {
    return { studentId, items: [] };
  }

  return { studentId, items: base };
}

export function createRealNotificationsApi(): NotificationsApi {
  return {
    async list(params) {
      const mode = getActiveMockMode();
      if (mode === 'slow') {
        await delay(900);
      }
      if (mode === 'error') {
        return err(
          new ApiError({
            code: 'INTERNAL_ERROR',
            message: 'Gagal memuat pemberitahuan. Silakan coba lagi.',
            status: 500,
          })
        );
      }

      const studentId = latestSnapshot?.studentId ?? '';
      const isBrowserOffline =
        typeof navigator !== 'undefined' && navigator.onLine === false;

      if (mode === 'offline' || isBrowserOffline) {
        const cached = studentId ? loadNotificationCache(studentId) : [];
        const page = paginateNotifications(cached, params);
        return ok({ ...page, offlineCached: true });
      }

      const { items } = deriveCurrentNotifications();
      if (studentId) {
        saveNotificationCache(studentId, items);
      }
      return ok(paginateNotifications(items, params));
    },

    async markSeen(ids) {
      const studentId = latestSnapshot?.studentId ?? '';
      const seenAt = new Date().toISOString();
      if (!studentId) {
        return ok({ ok: true, seenAt, unreadCount: 0 });
      }
      const seenMap = loadNotificationSeenMap(studentId);
      for (const id of ids) {
        if (typeof id === 'string' && id.trim().length > 0) {
          seenMap[id] = seenAt;
        }
      }
      saveNotificationSeenMap(studentId, seenMap);
      const { items } = deriveCurrentNotifications();
      saveNotificationCache(studentId, items);
      const unreadCount = items.filter((n) => !n.seenAt && !n.unavailable).length;
      return ok({ ok: true, seenAt, unreadCount });
    },

    async markAllSeen() {
      const studentId = latestSnapshot?.studentId ?? '';
      const seenAt = new Date().toISOString();
      if (!studentId) {
        return ok({ ok: true, seenAt, unreadCount: 0 });
      }
      const { items: before } = deriveCurrentNotifications();
      const seenMap = loadNotificationSeenMap(studentId);
      for (const item of before) {
        if (!item.unavailable) {
          seenMap[item.id] = seenAt;
        }
      }
      saveNotificationSeenMap(studentId, seenMap);
      const { items: after } = deriveCurrentNotifications();
      saveNotificationCache(studentId, after);
      const unreadCount = after.filter((n) => !n.seenAt && !n.unavailable).length;
      return ok({ ok: true, seenAt, unreadCount });
    },

    async getPreferences() {
      const studentId = latestSnapshot?.studentId ?? '';
      if (!studentId) {
        return ok({ ...DEFAULT_NOTIFICATION_PREFERENCES });
      }
      return ok(loadNotificationPrefs(studentId));
    },

    async setPreferences(input) {
      const studentId = latestSnapshot?.studentId ?? '';
      const next: NotificationPreferences = {
        inApp: true,
        emailOnRelease: Boolean(input.emailOnRelease),
      };
      if (studentId) {
        saveNotificationPrefs(studentId, next);
      }
      return ok(next);
    },
  };
}
