import {
  buildMockScenarioNotifications,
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
} from '../../../shared/notifications';
import { getActiveMockMode } from '../config';
import { NotificationsApi, ok } from '../types';
import { MockStore } from './state';

export function createMockNotificationsApi(store: MockStore): NotificationsApi {
  const resolveStudentId = (): string => {
    if (store.currentUser?.role === 'mahasiswa') {
      return store.currentUser.id;
    }
    return store.workspace.submissions[0]?.studentId ?? 'stu-1';
  };

  const deriveAll = (): GradeNotification[] => {
    const studentId = resolveStudentId();
    const seenMap = loadNotificationSeenMap(studentId);
    const scenario = getNotificationMockScenario();

    const base = deriveStudentNotificationsFromWorkspace(
      {
        studentId,
        courses: store.workspace.courses,
        assignments: store.workspace.assignments,
        submissions: store.workspace.submissions,
        liveSessions: store.workspace.liveSessions,
        gradebookColumns: store.workspace.gradebookColumns ?? [],
        releaseHistory: store.workspace.releaseHistory ?? [],
        taskReminders: store.workspace.taskReminders ?? [],
      },
      seenMap
    );

    if (scenario) {
      return buildMockScenarioNotifications(
        scenario,
        base,
        store.workspace.courses,
        seenMap
      );
    }

    if (store.isEmptyMode()) {
      return [];
    }

    return base;
  };

  return {
    async list(params) {
      const studentId = resolveStudentId();
      const mode = getActiveMockMode();

      if (mode === 'offline') {
        const cached = loadNotificationCache(studentId);
        const page = paginateNotifications(cached, params);
        return ok({ ...page, offlineCached: true });
      }

      return store.runQuery(() => {
        const all = deriveAll();
        saveNotificationCache(studentId, all);
        return paginateNotifications(all, params);
      });
    },

    markSeen(ids, requestId) {
      return store.runMutation(
        'notifications.markSeen',
        requestId ?? `mock-notif-seen-${Date.now()}`,
        () => {
          const studentId = resolveStudentId();
          const seenAt = new Date().toISOString();
          const seenMap = loadNotificationSeenMap(studentId);
          for (const id of ids) {
            if (typeof id === 'string' && id.trim().length > 0) {
              seenMap[id] = seenAt;
            }
          }
          saveNotificationSeenMap(studentId, seenMap);
          const all = deriveAll();
          saveNotificationCache(studentId, all);
          const unreadCount = all.filter((n) => !n.seenAt && !n.unavailable).length;
          return { ok: true, seenAt, unreadCount };
        }
      );
    },

    markAllSeen(requestId) {
      return store.runMutation(
        'notifications.markAllSeen',
        requestId ?? `mock-notif-seen-all-${Date.now()}`,
        () => {
          const studentId = resolveStudentId();
          const seenAt = new Date().toISOString();
          const allBefore = deriveAll();
          const seenMap = loadNotificationSeenMap(studentId);
          for (const item of allBefore) {
            if (!item.unavailable) {
              seenMap[item.id] = seenAt;
            }
          }
          saveNotificationSeenMap(studentId, seenMap);
          const allAfter = deriveAll();
          saveNotificationCache(studentId, allAfter);
          const unreadCount = allAfter.filter((n) => !n.seenAt && !n.unavailable).length;
          return { ok: true, seenAt, unreadCount };
        }
      );
    },

    getPreferences() {
      return store.runQuery(() => {
        const studentId = resolveStudentId();
        return loadNotificationPrefs(studentId);
      });
    },

    setPreferences(input, requestId) {
      return store.runMutation(
        'notifications.setPreferences',
        requestId ?? `mock-notif-prefs-${Date.now()}`,
        () => {
          const studentId = resolveStudentId();
          const next: NotificationPreferences = {
            inApp: true,
            emailOnRelease: Boolean(input.emailOnRelease),
          };
          saveNotificationPrefs(studentId, next);
          return next;
        }
      );
    },
  };
}
