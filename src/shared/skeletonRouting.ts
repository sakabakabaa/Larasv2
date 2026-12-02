import type { TranslationKey } from '../i18n/locales/en';
import type { ActiveRoute, CourseTab, NavUserRole, PenilaianRouteTab } from './navigation';

export const DEFAULT_SKELETON_DELAY_MS = 150;

export type SkeletonKind =
  | 'auth'
  | 'home-lecturer'
  | 'home-student'
  | 'courses-directory'
  | 'calendar'
  | 'course-workspace'
  | 'tugas'
  | 'penilaian'
  | 'assignment'
  | 'lesson'
  | 'files'
  | 'practice'
  | 'live-class'
  | 'builder'
  | 'rps'
  | 'analytics'
  | 'notifications'
  | 'settings'
  | 'help'
  | 'admin-overview'
  | 'admin-support'
  | 'admin-users'
  | 'admin-user-360'
  | 'admin-calendar'
  | 'admin-courses'
  | 'admin-ai'
  | 'admin-errors'
  | 'admin-audit';

export type SkeletonChrome = 'app-shell' | 'auth';

export interface RouteSkeletonSpec {
  kind: SkeletonKind;
  chrome: SkeletonChrome;
  roleHint: NavUserRole | null;
  labelKey: TranslationKey;
  courseTab?: CourseTab;
  tugasTab?: 'semua' | 'perlu_dinilai' | 'nilai';
  penilaianTab?: PenilaianRouteTab;
  assignmentTab?: 'overview' | 'context_matrix';
  analyticsTab?: 'analitik' | 'riset';
}

/**
 * Pure mapping from any ActiveRoute + optional caller role to a deterministic
 * skeleton descriptor. Used identically by initial boot, lazy route fallbacks,
 * and workspace hydration states so the visual frame never jumps between stages.
 */
export function resolveRouteSkeletonSpec(
  route: ActiveRoute,
  role: NavUserRole | null = null
): RouteSkeletonSpec {
  switch (route.view) {
    case 'login':
      return {
        kind: 'auth',
        chrome: 'auth',
        roleHint: null,
        labelKey: 'states.loading.auth',
      };
    case 'beranda':
      if (role === 'admin') {
        return {
          kind: 'admin-overview',
          chrome: 'app-shell',
          roleHint: 'admin',
          labelKey: 'adminOverview.loading',
        };
      }
      return {
        kind: role === 'dosen' ? 'home-lecturer' : 'home-student',
        chrome: 'app-shell',
        roleHint: role,
        labelKey: 'homeDash.loading',
      };
    case 'kelas':
      return {
        kind: route.showCalendar ? 'calendar' : 'courses-directory',
        chrome: 'app-shell',
        roleHint: role,
        labelKey: route.showCalendar ? 'states.loading.calendar' : 'coursesDir.loading',
      };
    case 'jadwal':
      return {
        kind: 'calendar',
        chrome: 'app-shell',
        roleHint: role,
        labelKey: 'states.loading.calendar',
      };
    case 'course':
      return {
        kind: 'course-workspace',
        chrome: 'app-shell',
        roleHint: role,
        labelKey: 'courseWs.loading',
        courseTab: route.tab ?? 'materi',
      };
    case 'tugas':
      return {
        kind: 'tugas',
        chrome: 'app-shell',
        roleHint: role,
        labelKey: route.tab === 'perlu_dinilai' ? 'tugas.loadingQueue' : 'tugas.loadingList',
        tugasTab: route.tab ?? 'semua',
      };
    case 'penilaian':
      return {
        kind: 'penilaian',
        chrome: 'app-shell',
        roleHint: 'dosen',
        labelKey: 'states.loading.penilaian',
        penilaianTab: route.tab ?? 'nilai',
      };
    case 'assignment':
      return {
        kind: 'assignment',
        chrome: 'app-shell',
        roleHint: role,
        labelKey: 'states.loading.assignment',
        assignmentTab: route.tab ?? 'overview',
      };
    case 'lesson':
      return {
        kind: 'lesson',
        chrome: 'app-shell',
        roleHint: role,
        labelKey: 'states.loading.lesson',
      };
    case 'rps':
      return {
        kind: 'rps',
        chrome: 'app-shell',
        roleHint: 'dosen',
        labelKey: 'states.loading.rps',
      };
    case 'berkas':
      return {
        kind: 'files',
        chrome: 'app-shell',
        roleHint: role,
        labelKey: 'files.loading',
      };
    case 'latihan':
      return {
        kind: 'practice',
        chrome: 'app-shell',
        roleHint: 'mahasiswa',
        labelKey: 'states.loading.practice',
      };
    case 'live_class':
      return {
        kind: 'live-class',
        chrome: 'app-shell',
        roleHint: role,
        labelKey: 'liveClass.loading',
      };
    case 'builder':
      return {
        kind: 'builder',
        chrome: 'app-shell',
        roleHint: 'dosen',
        labelKey: 'builder.loading',
      };
    case 'wawasan':
      return {
        kind: 'analytics',
        chrome: 'app-shell',
        roleHint: 'dosen',
        labelKey: 'states.loading.analytics',
        analyticsTab: route.tab ?? 'analitik',
      };
    case 'dukungan':
      return {
        kind: 'admin-support',
        chrome: 'app-shell',
        roleHint: 'admin',
        labelKey: 'adminSupport.loading',
      };
    case 'pengguna':
      return {
        kind: 'admin-users',
        chrome: 'app-shell',
        roleHint: 'admin',
        labelKey: 'adminUsers.loading',
      };
    case 'admin_user':
      return {
        kind: 'admin-user-360',
        chrome: 'app-shell',
        roleHint: 'admin',
        labelKey: 'adminUser360.loading',
      };
    case 'academic_calendar':
      return {
        kind: 'admin-calendar',
        chrome: 'app-shell',
        roleHint: 'admin',
        labelKey: 'states.loading.adminCalendar',
      };
    case 'ai_providers':
      return {
        kind: 'admin-ai',
        chrome: 'app-shell',
        roleHint: 'admin',
        labelKey: 'aiSettings.loading',
      };
    case 'admin_courses':
      return {
        kind: 'admin-courses',
        chrome: 'app-shell',
        roleHint: 'admin',
        labelKey: 'states.loading.adminCourses',
      };
    case 'galat':
      return {
        kind: 'admin-errors',
        chrome: 'app-shell',
        roleHint: 'admin',
        labelKey: 'adminErrors.loading',
      };
    case 'audit':
      return {
        kind: 'admin-audit',
        chrome: 'app-shell',
        roleHint: 'admin',
        labelKey: 'audit.loading',
      };
    case 'pemberitahuan':
      return {
        kind: 'notifications',
        chrome: 'app-shell',
        roleHint: role,
        labelKey: 'states.loading.notifications',
      };
    case 'settings':
      return {
        kind: 'settings',
        chrome: 'app-shell',
        roleHint: role,
        labelKey: 'states.loading.settings',
      };
    case 'help':
      return {
        kind: 'help',
        chrome: 'app-shell',
        roleHint: role,
        labelKey: 'states.loading.help',
      };
  }
}

/**
 * Resolves the cold-boot skeleton before `/api/auth/me` responds.
 * Detects explicit guest/login/reset URLs so guests see an auth card skeleton
 * instead of authenticated app chrome.
 */
export function resolveBootSkeletonSpec(
  pathname: string,
  search: string,
  currentRoute: ActiveRoute,
  roleHint: NavUserRole | null = null
): RouteSkeletonSpec {
  const normalizedPath = pathname.replace(/\/+$/, '').toLowerCase();
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  if (
    normalizedPath === '/login' ||
    normalizedPath === '/reset-password' ||
    params.has('resetToken') ||
    params.has('revertCredential')
  ) {
    return {
      kind: 'auth',
      chrome: 'auth',
      roleHint: null,
      labelKey: 'states.loading.auth',
    };
  }

  return resolveRouteSkeletonSpec(currentRoute, roleHint);
}

export interface DelayedLoadingTransition {
  showSkeleton: boolean;
  scheduleTimer: boolean;
  delayMs: number;
}

/**
 * Pure state-transition rule for the 150ms anti-flash skeleton gate:
 * - When loading becomes false: clear skeleton immediately and cancel any timer.
 * - When loading is true and delayMs <= 0: show skeleton immediately.
 * - When loading is true and delayMs > 0 and not yet visible: keep hidden & schedule timer.
 */
export function computeDelayedLoadingTransition(
  loading: boolean,
  currentlyVisible: boolean,
  delayMs: number = DEFAULT_SKELETON_DELAY_MS
): DelayedLoadingTransition {
  const safeDelay = Math.max(0, Math.floor(delayMs));
  if (!loading) {
    return { showSkeleton: false, scheduleTimer: false, delayMs: safeDelay };
  }
  if (currentlyVisible || safeDelay === 0) {
    return { showSkeleton: true, scheduleTimer: false, delayMs: safeDelay };
  }
  return { showSkeleton: false, scheduleTimer: true, delayMs: safeDelay };
}
