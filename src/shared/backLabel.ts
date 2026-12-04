import type { TranslationKey } from '../i18n/locales/en.ts';
import {
  COURSE_TAB_REDIRECT_MAP,
  type ActiveRoute,
  type CourseTab,
  type LegacyRoute,
} from './navigation.ts';

export type CourseSummaryLookup = (
  courseId: string
) => { code?: string; title?: string } | undefined;

export type AssignmentSummaryLookup = (
  assignmentId: string
) => { title?: string } | undefined;

export type LessonSummaryLookup = (lessonId: string) => { title?: string } | undefined;

export type BackLabelTranslateFn = (
  key: TranslationKey,
  vars?: Record<string, string | number>
) => string;

const COURSE_TAB_LABEL_KEY: Record<CourseTab, TranslationKey> = {
  materi: 'nav.courseTab.materi',
  tugas: 'nav.courseTab.tugas',
  diskusi: 'nav.courseTab.diskusi',
  mahasiswa: 'nav.courseTab.mahasiswa',
  berkas: 'nav.courseTab.berkas',
  nilai: 'nav.courseTab.nilai',
  audit: 'nav.courseTab.audit',
};

/**
 * Picks the route whose destination name should appear on a Back button:
 * uses the actual previous history entry when available, or the page's
 * fallback route on deep links / hard refreshes.
 */
export function resolveBackTargetRoute(
  previousRoute: ActiveRoute | undefined,
  fallback: LegacyRoute
): ActiveRoute | LegacyRoute {
  return previousRoute ?? fallback;
}

/**
 * Pure helper that converts an ActiveRoute or LegacyRoute into a concise,
 * human-readable destination name for `common.backTo` ("Back to {name}").
 */
export function describeRouteForBack(
  route: ActiveRoute | LegacyRoute | null | undefined,
  getCourseById: CourseSummaryLookup,
  t: BackLabelTranslateFn,
  getAssignmentById?: AssignmentSummaryLookup,
  getLessonById?: LessonSummaryLookup
): string {
  if (!route || typeof route !== 'object') {
    return t('nav.item.beranda');
  }

  switch (route.view) {
    case 'beranda':
    case 'home':
      return t('nav.item.beranda');

    case 'kelas':
    case 'courses':
      return t('nav.item.kelas');

    case 'jadwal':
    case 'calendar':
      return t('nav.item.jadwal');

    case 'tugas': {
      const base =
        route.tab === 'perlu_dinilai'
          ? t('nav.item.perluDinilai')
          : route.tab === 'live_class'
          ? t('tugas.tabLiveClass')
          : route.tab === 'nilai'
          ? t('nav.courseTab.nilai')
          : t('nav.item.tugas');
      if (route.courseId) {
        const course = getCourseById(route.courseId);
        const coursePrefix = course?.code?.trim() || course?.title?.trim();
        if (coursePrefix) {
          return `${coursePrefix} · ${base}`;
        }
      }
      return base;
    }

    case 'grading':
      return t('nav.item.perluDinilai');

    case 'penilaian': {
      const base = t('nav.item.penilaian');
      if (route.courseId) {
        const course = getCourseById(route.courseId);
        const coursePrefix = course?.code?.trim() || course?.title?.trim();
        if (coursePrefix) {
          return `${coursePrefix} · ${base}`;
        }
      }
      return base;
    }

    case 'grades':
      return t('nav.courseTab.nilai');

    case 'course': {
      const canonicalTab: CourseTab = COURSE_TAB_REDIRECT_MAP[route.tab] ?? 'materi';
      const tabLabel = t(COURSE_TAB_LABEL_KEY[canonicalTab]);
      const course = getCourseById(route.courseId);
      const coursePrefix = course?.code?.trim() || course?.title?.trim();
      return coursePrefix ? `${coursePrefix} · ${tabLabel}` : tabLabel;
    }

    case 'assignment': {
      const assignmentTitle = getAssignmentById?.(route.assignmentId)?.title?.trim();
      return assignmentTitle || t('builder.target.assignment');
    }

    case 'lesson': {
      const lessonTitle = getLessonById?.(route.lessonId)?.title?.trim();
      return lessonTitle || t('breadcrumb.lesson');
    }

    case 'berkas':
    case 'files':
      return t('nav.item.berkas');

    case 'latihan':
    case 'practice':
      return t('nav.item.latihan');

    case 'live_class':
      return t('builder.target.liveClass');

    case 'live_grading':
      return t('liveGrading.pageTitle');

    case 'builder':
      return t('assignmentDetail.visualBuilder');

    case 'rps':
      return t('rps.title');

    case 'wawasan':
      return route.tab === 'riset' ? t('nav.item.riset') : t('nav.item.analitik');

    case 'analytics':
      return t('nav.item.analitik');

    case 'research':
      return t('nav.item.riset');

    case 'asisten':
    case 'ai_hub':
      return t('nav.item.asisten');

    case 'dukungan':
    case 'support':
    case 'inbox':
      return t('nav.item.dukungan');

    case 'pengguna':
    case 'admin_user':
      return t('nav.item.pengguna');

    case 'ai_providers':
      return t('nav.item.aiProviders');

    case 'admin_courses':
      return t('nav.item.adminCourses');

    case 'galat':
      return t('nav.item.galat');

    case 'audit':
      return t('nav.item.audit');

    case 'settings':
      return t('nav.item.settings');

    case 'help':
      return t('nav.userMenu.help');

    case 'login':
      return t('auth.login.submit');

    default:
      return t('nav.item.beranda');
  }
}
