import type { ActiveRoute } from './navigation.ts';
import type {
  Assignment,
  Course,
  GradebookColumn,
  GradeReleaseRecord,
  LiveClassSession,
  Submission,
} from '../types/lms.ts';

export type GradeNotificationKind =
  | 'grade_released'
  | 'live_results_released'
  | 'gradebook_published'
  | 'task_reminder';

/** A lecturer's reminder to hand in a task. */
export interface TaskReminder {
  assignmentId: string;
  remindedAt: string;
}

/**
 * Student-facing grade release notification.
 * Privacy invariant: NEVER contains score, rubric breakdown, or feedback text.
 */
export interface GradeNotification {
  id: string;
  kind: GradeNotificationKind;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  targetId: string;
  title: string;
  releasedAt: string;
  seenAt: string | null;
  isUpdated?: boolean;
  unavailable?: boolean;
  route: ActiveRoute;
}

export interface NotificationPreferences {
  /** In-app notifications are always active for students. */
  inApp: true;
  /** Future channel: email on grade release. Disabled / off by default for now. */
  emailOnRelease: boolean;
}

export interface NotificationListParams {
  cursor?: string;
  unreadOnly?: boolean;
  limit?: number;
}

export interface NotificationListResponse {
  items: GradeNotification[];
  nextCursor: string | null;
  unreadCount: number;
  totalCount: number;
  offlineCached?: boolean;
}

export type NotificationDayGroupKey = 'today' | 'yesterday' | 'older';

export interface NotificationDayGroup {
  key: NotificationDayGroupKey;
  items: GradeNotification[];
}

export type NotificationMockScenario =
  | 'empty'
  | 'one'
  | 'many'
  | 'all_read'
  | 'unavailable';

export interface NotificationWorkspaceSnapshot {
  studentId: string;
  courses: Course[];
  assignments: Assignment[];
  submissions: Submission[];
  liveSessions: LiveClassSession[];
  gradebookColumns: GradebookColumn[];
  releaseHistory: GradeReleaseRecord[];
  taskReminders?: TaskReminder[];
}

const SEEN_STORAGE_PREFIX = 'laras:notif:seen:v1:';
const PREFS_STORAGE_PREFIX = 'laras:notif:prefs:v1:';
const CACHE_STORAGE_PREFIX = 'laras:notif:cache:v1:';
const CELEBRATED_STORAGE_PREFIX = 'laras:notif:celebrated:v1:';

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  inApp: true,
  emailOnRelease: false,
};

function safeLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadNotificationSeenMap(userId: string): Record<string, string> {
  const ls = safeLocalStorage();
  if (!ls || !userId) return {};
  try {
    const raw = ls.getItem(`${SEEN_STORAGE_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.length > 0) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveNotificationSeenMap(
  userId: string,
  map: Record<string, string>
): void {
  const ls = safeLocalStorage();
  if (!ls || !userId) return;
  try {
    ls.setItem(`${SEEN_STORAGE_PREFIX}${userId}`, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function loadNotificationPrefs(userId: string): NotificationPreferences {
  const ls = safeLocalStorage();
  if (!ls || !userId) return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  try {
    const raw = ls.getItem(`${PREFS_STORAGE_PREFIX}${userId}`);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<NotificationPreferences>;
    return {
      inApp: true,
      emailOnRelease: Boolean(parsed.emailOnRelease),
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
}

export function saveNotificationPrefs(
  userId: string,
  prefs: NotificationPreferences
): void {
  const ls = safeLocalStorage();
  if (!ls || !userId) return;
  try {
    ls.setItem(
      `${PREFS_STORAGE_PREFIX}${userId}`,
      JSON.stringify({ inApp: true, emailOnRelease: Boolean(prefs.emailOnRelease) })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadNotificationCache(userId: string): GradeNotification[] {
  const ls = safeLocalStorage();
  if (!ls || !userId) return [];
  try {
    const raw = ls.getItem(`${CACHE_STORAGE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as GradeNotification[]) : [];
  } catch {
    return [];
  }
}

export function saveNotificationCache(
  userId: string,
  items: GradeNotification[]
): void {
  const ls = safeLocalStorage();
  if (!ls || !userId) return;
  try {
    ls.setItem(`${CACHE_STORAGE_PREFIX}${userId}`, JSON.stringify(items.slice(0, 60)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCelebratedTargets(userId: string): Record<string, string> {
  const ls = safeLocalStorage();
  if (!ls || !userId) return {};
  try {
    const raw = ls.getItem(`${CELEBRATED_STORAGE_PREFIX}${userId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function markTargetCelebrated(userId: string, targetKey: string): void {
  const ls = safeLocalStorage();
  if (!ls || !userId || !targetKey) return;
  const existing = loadCelebratedTargets(userId);
  if (existing[targetKey]) return;
  existing[targetKey] = new Date().toISOString();
  try {
    ls.setItem(`${CELEBRATED_STORAGE_PREFIX}${userId}`, JSON.stringify(existing));
  } catch {
    // ignore storage quota errors
  }
}

export function getNotificationMockScenario(): NotificationMockScenario | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const explicit = params.get('notifMock') ?? params.get('mock');
    if (!explicit) return null;
    const normalized = explicit.trim().toLowerCase();
    if (normalized === 'notif_empty' || (params.get('notifMock') && normalized === 'empty')) {
      return 'empty';
    }
    if (normalized === 'notif_1' || normalized === 'notif_one' || normalized === 'one') {
      return 'one';
    }
    if (normalized === 'notif_many' || normalized === 'many') {
      return 'many';
    }
    if (normalized === 'notif_all_read' || normalized === 'all_read') {
      return 'all_read';
    }
    if (normalized === 'notif_unavailable' || normalized === 'unavailable') {
      return 'unavailable';
    }
    return null;
  } catch {
    return null;
  }
}

export function makeNotificationId(
  kind: GradeNotificationKind,
  targetId: string
): string {
  return `${kind}:${targetId}`;
}

function parseTimeMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Resolves seenAt against releasedAt:
 * If the work was re-released AFTER the student last saw it, the notification
 * becomes unread again (seenAt = null) and marked as isUpdated = true.
 */
function resolveSeenAndUpdated(
  id: string,
  releasedAt: string,
  seenMap: Record<string, string>,
  explicitlyUpdated: boolean
): { seenAt: string | null; isUpdated: boolean } {
  const recordedSeen = seenMap[id] ?? null;
  if (!recordedSeen) {
    return { seenAt: null, isUpdated: explicitlyUpdated };
  }
  const seenMs = parseTimeMs(recordedSeen);
  const relMs = parseTimeMs(releasedAt);
  if (relMs > seenMs + 1000) {
    return { seenAt: null, isUpdated: true };
  }
  return { seenAt: recordedSeen, isUpdated: explicitlyUpdated };
}

/**
 * Pure derivation of student grade-release notifications from workspace data.
 * Strictly strips score, rubric, and feedback text.
 */
export function deriveStudentNotificationsFromWorkspace(
  snapshot: NotificationWorkspaceSnapshot,
  seenMap: Record<string, string> = {}
): GradeNotification[] {
  const courseMap = new Map(snapshot.courses.map((c) => [c.id, c]));
  const assignmentMap = new Map(snapshot.assignments.map((a) => [a.id, a]));
  const notifications: GradeNotification[] = [];

  // Track republished assignments from release history (matched by courseId + assignmentTitle)
  const assignmentKey = (courseId: string, title: string) =>
    `${courseId}::${title.trim().toLowerCase()}`;
  const assignmentTitleKeys = new Set(
    snapshot.assignments.map((a) => assignmentKey(a.courseId, a.title))
  );
  const republishedAssignmentKeys = new Set<string>();
  const latestRepublishByAssignmentKey = new Map<string, string>();
  const latestGradebookPublishByCourse = new Map<string, { at: string; updated: boolean }>();

  for (const rec of snapshot.releaseHistory) {
    const titleStr = (rec.assignmentTitle ?? '').trim();
    const key = assignmentKey(rec.courseId, titleStr);
    const lowerTitle = titleStr.toLowerCase();
    const looksLikeGradebook =
      lowerTitle.includes('gradebook') ||
      lowerTitle.includes('buku nilai') ||
      lowerTitle.includes('rekap nilai') ||
      lowerTitle.includes('penilaian') ||
      (!assignmentTitleKeys.has(key) && rec.action === 'publish');

    if (rec.action === 'republish' && titleStr && !looksLikeGradebook) {
      republishedAssignmentKeys.add(key);
      const prev = latestRepublishByAssignmentKey.get(key);
      if (!prev || parseTimeMs(rec.releasedAt) > parseTimeMs(prev)) {
        latestRepublishByAssignmentKey.set(key, rec.releasedAt);
      }
    }
    if (
      looksLikeGradebook &&
      (rec.action === 'publish' || rec.action === 'republish' || !rec.action)
    ) {
      const prev = latestGradebookPublishByCourse.get(rec.courseId);
      const isNewer = !prev || parseTimeMs(rec.releasedAt) > parseTimeMs(prev.at);
      if (isNewer) {
        latestGradebookPublishByCourse.set(rec.courseId, {
          at: rec.releasedAt,
          updated: rec.action === 'republish' || Boolean(prev),
        });
      }
    }
  }

  // 1. Released assignment submissions belonging to this student
  for (const sub of snapshot.submissions) {
    if (sub.studentId !== snapshot.studentId) continue;
    if (!sub.released) continue;

    const assignment = assignmentMap.get(sub.assignmentId);
    if (!assignment) continue;
    const course = courseMap.get(assignment.courseId);
    if (!course) continue;

    const aKey = assignmentKey(course.id, assignment.title);
    const repubAt = latestRepublishByAssignmentKey.get(aKey);
    const subReleasedAt = sub.releasedAt || sub.submittedAt || new Date().toISOString();
    const effectiveReleasedAt =
      repubAt && parseTimeMs(repubAt) > parseTimeMs(subReleasedAt)
        ? repubAt
        : subReleasedAt;

    const id = makeNotificationId('grade_released', assignment.id);
    const { seenAt, isUpdated } = resolveSeenAndUpdated(
      id,
      effectiveReleasedAt,
      seenMap,
      republishedAssignmentKeys.has(aKey)
    );

    notifications.push({
      id,
      kind: 'grade_released',
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      targetId: assignment.id,
      title: assignment.title,
      releasedAt: effectiveReleasedAt,
      seenAt,
      ...(isUpdated ? { isUpdated: true } : {}),
      route: {
        view: 'assignment',
        courseId: course.id,
        assignmentId: assignment.id,
      },
    });
  }

  // 2. Released live-class results where student participated (or is enrolled in the course)
  for (const session of snapshot.liveSessions) {
    if (!session.resultsReleasedAt) continue;
    const course = courseMap.get(session.courseId);
    if (!course) continue;

    const attemptsRecord = session.attempts ?? {};
    const attemptKeys = Object.keys(attemptsRecord);
    const hasAttempt = Boolean(attemptsRecord[snapshot.studentId]);
    if (!hasAttempt && attemptKeys.length > 0) continue;

    const id = makeNotificationId('live_results_released', session.id);
    const { seenAt, isUpdated } = resolveSeenAndUpdated(
      id,
      session.resultsReleasedAt,
      seenMap,
      false
    );

    notifications.push({
      id,
      kind: 'live_results_released',
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      targetId: session.id,
      title: session.title,
      releasedAt: session.resultsReleasedAt,
      seenAt,
      ...(isUpdated ? { isUpdated: true } : {}),
      route: {
        view: 'live_class',
        courseId: course.id,
        sessionId: session.id,
      },
    });
  }

  // 3. Published gradebook per course
  const publishedColsByCourse = new Map<string, GradebookColumn[]>();
  for (const col of snapshot.gradebookColumns) {
    if (!col.published) continue;
    const list = publishedColsByCourse.get(col.courseId) ?? [];
    list.push(col);
    publishedColsByCourse.set(col.courseId, list);
  }

  for (const course of snapshot.courses) {
    const publishedCols = publishedColsByCourse.get(course.id) ?? [];
    const histPublish = latestGradebookPublishByCourse.get(course.id);
    if (publishedCols.length === 0 && !histPublish) continue;

    const latestColAt = publishedCols.reduce((latest, c) => {
      const ts = c.updatedAt || c.createdAt || '';
      return parseTimeMs(ts) > parseTimeMs(latest) ? ts : latest;
    }, '');

    const releasedAt =
      histPublish && parseTimeMs(histPublish.at) >= parseTimeMs(latestColAt)
        ? histPublish.at
        : latestColAt || new Date().toISOString();

    const id = makeNotificationId('gradebook_published', course.id);
    const { seenAt, isUpdated } = resolveSeenAndUpdated(
      id,
      releasedAt,
      seenMap,
      Boolean(histPublish?.updated)
    );

    notifications.push({
      id,
      kind: 'gradebook_published',
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      targetId: course.id,
      title: course.title,
      releasedAt,
      seenAt,
      ...(isUpdated ? { isUpdated: true } : {}),
      route: {
        view: 'course',
        courseId: course.id,
        tab: 'nilai',
      },
    });
  }

  // 4. Reminders from the lecturer, until the student hands in
  const handedIn = new Set(
    snapshot.submissions
      .filter(
        (s) =>
          s.studentId === snapshot.studentId && (s.status === 'submitted' || s.status === 'graded')
      )
      .map((s) => s.assignmentId)
  );
  for (const reminder of snapshot.taskReminders ?? []) {
    if (handedIn.has(reminder.assignmentId)) continue;
    const assignment = assignmentMap.get(reminder.assignmentId);
    const course = assignment && courseMap.get(assignment.courseId);
    if (!assignment || !course) continue;

    const id = makeNotificationId('task_reminder', assignment.id);
    notifications.push({
      id,
      kind: 'task_reminder',
      courseId: course.id,
      courseCode: course.code,
      courseTitle: course.title,
      targetId: assignment.id,
      title: assignment.title,
      releasedAt: reminder.remindedAt,
      seenAt: resolveSeenAndUpdated(id, reminder.remindedAt, seenMap, false).seenAt,
      route: { view: 'assignment', courseId: course.id, assignmentId: assignment.id },
    });
  }

  notifications.sort((a, b) => parseTimeMs(b.releasedAt) - parseTimeMs(a.releasedAt));
  return notifications;
}

export function paginateNotifications(
  allItems: GradeNotification[],
  params: NotificationListParams = {}
): NotificationListResponse {
  const unreadCount = allItems.filter((n) => !n.seenAt && !n.unavailable).length;
  const filtered = params.unreadOnly
    ? allItems.filter((n) => !n.seenAt && !n.unavailable)
    : allItems;

  const limit = Math.max(1, Math.min(100, params.limit ?? 20));
  const offset = params.cursor ? Number.parseInt(params.cursor, 10) : 0;
  const safeOffset = Number.isFinite(offset) && offset >= 0 ? offset : 0;
  const slice = filtered.slice(safeOffset, safeOffset + limit);
  const nextOffset = safeOffset + slice.length;
  const nextCursor = nextOffset < filtered.length ? String(nextOffset) : null;

  return {
    items: slice,
    nextCursor,
    unreadCount,
    totalCount: filtered.length,
  };
}

function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function groupNotificationsByDay(
  items: GradeNotification[],
  now: Date = new Date()
): NotificationDayGroup[] {
  const todayStart = startOfLocalDay(now);
  const yesterdayStart = todayStart - 24 * 60 * 60 * 1000;

  const buckets: Record<NotificationDayGroupKey, GradeNotification[]> = {
    today: [],
    yesterday: [],
    older: [],
  };

  for (const item of items) {
    const ms = parseTimeMs(item.releasedAt);
    if (ms >= todayStart) {
      buckets.today.push(item);
    } else if (ms >= yesterdayStart) {
      buckets.yesterday.push(item);
    } else {
      buckets.older.push(item);
    }
  }

  const order: NotificationDayGroupKey[] = ['today', 'yesterday', 'older'];
  return order
    .filter((key) => buckets[key].length > 0)
    .map((key) => ({ key, items: buckets[key] }));
}

export function formatRelativeNotificationTime(
  iso: string,
  locale: 'id' | 'en',
  now: Date = new Date()
): string {
  const ms = parseTimeMs(iso);
  if (!ms) return '';
  const diffSec = Math.max(0, Math.floor((now.getTime() - ms) / 1000));

  if (diffSec < 60) {
    return locale === 'id' ? 'Baru saja' : 'Just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return locale === 'id' ? `${diffMin} mnt lalu` : `${diffMin}m ago`;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    return locale === 'id' ? `${diffHr} jam lalu` : `${diffHr}h ago`;
  }
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) {
    return locale === 'id' ? 'Kemarin' : 'Yesterday';
  }
  if (diffDays < 7) {
    return locale === 'id' ? `${diffDays} hari lalu` : `${diffDays}d ago`;
  }
  try {
    return new Intl.DateTimeFormat(locale === 'id' ? 'id-ID' : 'en-US', {
      day: 'numeric',
      month: 'short',
    }).format(new Date(ms));
  } catch {
    return iso.slice(0, 10);
  }
}

export function isPerfectScoreAchievement(params: {
  released: boolean;
  score: number | null | undefined;
  maxPoints: number | null | undefined;
  provisional?: boolean;
}): boolean {
  if (!params.released || params.provisional) return false;
  if (typeof params.score !== 'number' || typeof params.maxPoints !== 'number') return false;
  if (!Number.isFinite(params.score) || !Number.isFinite(params.maxPoints)) return false;
  if (params.maxPoints <= 0) return false;
  return params.score >= params.maxPoints;
}

export function getFirstName(fullName: string | null | undefined, fallback = ''): string {
  const trimmed = (fullName ?? '').trim();
  if (!trimmed) return fallback;
  const first = trimmed.split(/\s+/)[0];
  return first || fallback;
}

/**
 * Builds deterministic scenario fixtures for ?notifMock= / ?mock= review states
 * (empty, 1 unread, many unread 9+, all read, unavailable item, long titles).
 */
export function buildMockScenarioNotifications(
  scenario: NotificationMockScenario,
  baseItems: GradeNotification[],
  courses: Course[],
  seenMap: Record<string, string>,
  now: Date = new Date()
): GradeNotification[] {
  if (scenario === 'empty') {
    return [];
  }

  const courseA = courses[0] ?? {
    id: 'crs-data',
    code: 'IF-301',
    title: 'Analisis Data Terapan',
  };
  const courseB = courses[1] ?? {
    id: 'crs-ux',
    code: 'IF-304',
    title: 'Desain Interaksi & Pengalaman Pengguna',
  };

  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600 * 1000).toISOString();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86400 * 1000).toISOString();

  if (scenario === 'one') {
    const first = baseItems[0];
    if (first) {
      const id = first.id;
      return [{ ...first, seenAt: seenMap[id] ?? null }];
    }
    const id = makeNotificationId('grade_released', 'demo-one');
    return [
      {
        id,
        kind: 'grade_released',
        courseId: courseA.id,
        courseCode: courseA.code,
        courseTitle: courseA.title,
        targetId: 'demo-one',
        title: 'Analisis Studi Kasus Regresi Linear',
        releasedAt: hoursAgo(1),
        seenAt: seenMap[id] ?? null,
        route: { view: 'course', courseId: courseA.id, tab: 'nilai' },
      },
    ];
  }

  if (scenario === 'all_read') {
    const source =
      baseItems.length > 0
        ? baseItems
        : buildMockScenarioNotifications('many', [], courses, {}, now).slice(0, 4);
    return source.map((item) => ({
      ...item,
      seenAt: item.seenAt ?? hoursAgo(0.5),
    }));
  }

  if (scenario === 'unavailable') {
    const active = baseItems.slice(0, 2).map((item) => ({
      ...item,
      seenAt: seenMap[item.id] ?? null,
    }));
    const removedItem: GradeNotification = {
      id: 'grade_released:unreleased-demo-1',
      kind: 'grade_released',
      courseId: courseA.id,
      courseCode: courseA.code,
      courseTitle: courseA.title,
      targetId: 'unreleased-demo-1',
      title: 'Kuis Mingguan 4 (Ditarik Kembali oleh Dosen)',
      releasedAt: hoursAgo(2),
      seenAt: null,
      unavailable: true,
      route: { view: 'course', courseId: courseA.id, tab: 'nilai' },
    };
    return [removedItem, ...active];
  }

  // scenario === 'many' (12+ items spanning today, yesterday, older, plus long title for 9+ badge & pagination)
  const syntheticTitles: Array<{
    id: string;
    kind: GradeNotificationKind;
    course: { id: string; code: string; title: string };
    title: string;
    at: string;
    isUpdated?: boolean;
  }> = [
    {
      id: 'grade_released:demo-m1',
      kind: 'grade_released',
      course: courseA,
      title:
        'Proyek Akhir Evaluasi Heuristik dan Pengujian Kegunaan Sistem Informasi Akademik Terpadu Semester Genap',
      at: hoursAgo(0.25),
    },
    {
      id: 'live_results_released:demo-m2',
      kind: 'live_results_released',
      course: courseB,
      title: 'Kuis Langsung Sesi 6: Arsitektur Informasi',
      at: hoursAgo(1.5),
    },
    {
      id: 'grade_released:demo-m3',
      kind: 'grade_released',
      course: courseA,
      title: 'Latihan Pembersihan Data Eksploratif',
      at: hoursAgo(3),
      isUpdated: true,
    },
    {
      id: 'gradebook_published:demo-m4',
      kind: 'gradebook_published',
      course: courseB,
      title: courseB.title,
      at: hoursAgo(5),
    },
    {
      id: 'grade_released:demo-m5',
      kind: 'grade_released',
      course: courseA,
      title: 'Laporan Praktikum Visualisasi Distribusi',
      at: daysAgo(1),
    },
    {
      id: 'live_results_released:demo-m6',
      kind: 'live_results_released',
      course: courseA,
      title: 'Tanya Jawab Langsung Uji Hipotesis',
      at: daysAgo(1),
    },
    {
      id: 'grade_released:demo-m7',
      kind: 'grade_released',
      course: courseB,
      title: 'Wireframe Interaktif Alur Pendaftaran',
      at: daysAgo(1),
    },
    {
      id: 'grade_released:demo-m8',
      kind: 'grade_released',
      course: courseA,
      title: 'Esai Refleksi Etika Pengumpulan Data',
      at: daysAgo(3),
    },
    {
      id: 'live_results_released:demo-m9',
      kind: 'live_results_released',
      course: courseB,
      title: 'Sesi Umpan Balik Prototipe Cepat',
      at: daysAgo(4),
    },
    {
      id: 'grade_released:demo-m10',
      kind: 'grade_released',
      course: courseA,
      title: 'Tugas Kelompok Pemodelan Prediktif',
      at: daysAgo(5),
    },
    {
      id: 'grade_released:demo-m11',
      kind: 'grade_released',
      course: courseB,
      title: 'Audit Aksesibilitas Kontras Warna',
      at: daysAgo(6),
    },
    {
      id: 'grade_released:demo-m12',
      kind: 'grade_released',
      course: courseA,
      title: 'Ringkasan Bacaan Statistik Deskriptif',
      at: daysAgo(8),
    },
  ];

  const baseMapped = baseItems.map((item) => ({
    ...item,
    seenAt: seenMap[item.id] ?? null,
  }));
  const existingIds = new Set(baseMapped.map((i) => i.id));

  const extra: GradeNotification[] = syntheticTitles
    .filter((s) => !existingIds.has(s.id))
    .map((s) => ({
      id: s.id,
      kind: s.kind,
      courseId: s.course.id,
      courseCode: s.course.code,
      courseTitle: s.course.title,
      targetId: s.id.split(':')[1] ?? s.id,
      title: s.title,
      releasedAt: s.at,
      seenAt: seenMap[s.id] ?? null,
      ...(s.isUpdated ? { isUpdated: true } : {}),
      route: { view: 'course', courseId: s.course.id, tab: 'nilai' },
    }));

  return [...baseMapped, ...extra].sort(
    (a, b) => parseTimeMs(b.releasedAt) - parseTimeMs(a.releasedAt)
  );
}
