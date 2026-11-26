export type NavUserRole = 'dosen' | 'mahasiswa';

export type CourseTab =
  | 'ringkasan'
  | 'jadwal'
  | 'mahasiswa'
  | 'berkas'
  | 'nilai';

export type LegacyCourseTab =
  | CourseTab
  | 'overview'
  | 'live'
  | 'assignments'
  | 'grades'
  | 'roster'
  | 'files'
  | 'qa';

export type SettingsSection = 'profile' | 'security' | 'sessions';
export type BuilderTargetType = 'live_class' | 'lesson' | 'assignment';

export type ActiveRoute =
  | { view: 'login'; resetToken?: string }
  | { view: 'beranda' }
  | { view: 'kelas'; showCalendar?: boolean }
  | {
      view: 'course';
      courseId: string;
      tab: CourseTab;
      openLessonId?: string;
      qaFocus?: boolean;
    }
  | {
      view: 'tugas';
      tab?: 'semua' | 'perlu_dinilai' | 'nilai';
      courseId?: string;
      assignmentId?: string;
      submissionId?: string;
    }
  | { view: 'assignment'; courseId: string; assignmentId: string; viaToken?: boolean }
  | { view: 'berkas'; courseId?: string }
  | { view: 'inbox' }
  | { view: 'latihan'; courseId?: string }
  | { view: 'live_class'; courseId: string; sessionId: string }
  | {
      view: 'builder';
      courseId: string;
      sessionId?: string;
      targetType?: BuilderTargetType;
      targetId?: string;
    }
  | { view: 'wawasan'; tab?: 'analitik' | 'riset' }
  | { view: 'settings'; section?: SettingsSection }
  | { view: 'help' }
  | { view: 'audit' };

export type LegacyRoute =
  | ActiveRoute
  | { view: 'home' }
  | { view: 'courses' }
  | { view: 'calendar'; courseId?: string }
  | { view: 'grades'; courseId?: string }
  | { view: 'grading'; courseId?: string; assignmentId?: string; submissionId?: string }
  | { view: 'files'; courseId?: string }
  | { view: 'ai_hub' }
  | { view: 'practice'; courseId?: string }
  | { view: 'analytics' }
  | { view: 'research' }
  | { view: 'support' }
  | {
      view: 'course';
      courseId: string;
      tab: LegacyCourseTab;
      openLessonId?: string;
      qaFocus?: boolean;
    };

export type PrimaryNavId = 'beranda' | 'kelas' | 'tugas' | 'berkas' | 'latihan';
export type SidebarItemId =
  | PrimaryNavId
  | 'jadwal'
  | 'penilaian'
  | 'asisten'
  | 'inbox'
  | 'analitik'
  | 'riset';
export type UserMenuItemId = 'settings' | 'help' | 'audit';

export interface NavItemSpec {
  id: PrimaryNavId;
  label: string;
  route: ActiveRoute;
}

export interface SidebarItemSpec {
  id: SidebarItemId;
  label: string;
  route?: ActiveRoute;
  action?: 'open_assistant_panel';
  badgeKey?: 'tugas' | 'penilaian' | 'inbox' | 'kelas';
}

export interface SidebarSectionSpec {
  id: string;
  label?: string;
  collapsible?: boolean;
  items: SidebarItemSpec[];
}

export interface UserMenuItemSpec {
  id: UserMenuItemId;
  label: string;
  description: string;
  route: ActiveRoute;
}

export interface CourseTabSpec {
  id: CourseTab;
  label: string;
}

export interface HeaderUtilitySpec {
  showInbox: boolean;
  showAssistantPanel: boolean;
  showSearch: boolean;
  showThemeToggle: boolean;
}

export interface RouteResolution {
  route: ActiveRoute;
  openAssistantPanel: boolean;
  redirectedFrom?: string;
}

export const COURSE_TAB_REDIRECT_MAP: Record<LegacyCourseTab, CourseTab> = {
  ringkasan: 'ringkasan',
  jadwal: 'jadwal',
  mahasiswa: 'mahasiswa',
  berkas: 'berkas',
  nilai: 'nilai',
  overview: 'ringkasan',
  live: 'jadwal',
  roster: 'mahasiswa',
  files: 'berkas',
  grades: 'nilai',
  qa: 'ringkasan',
  assignments: 'ringkasan',
};

export const ROUTE_REDIRECT_MAP: Record<string, string> = {
  home: 'beranda',
  courses: 'kelas',
  calendar: 'kelas?view=calendar',
  grading: 'tugas?tab=perlu_dinilai',
  grades: 'tugas',
  files: 'berkas',
  support: 'inbox',
  analytics: 'wawasan',
  research: 'wawasan?tab=riset',
  ai_hub: 'beranda#asisten',
  practice: 'latihan',
};

export const TERM_EXPLANATIONS: Record<'RPS' | 'CPL' | 'CPMK', string> = {
  RPS: 'Rencana Pembelajaran Semester: peta topik, aktivitas belajar, dan penilaian tiap minggu.',
  CPL: 'Capaian Pembelajaran Lulusan: kompetensi utama program studi yang dituju mata kuliah.',
  CPMK: 'Capaian Pembelajaran Mata Kuliah: target kemampuan spesifik mahasiswa di kelas ini.',
};

export function getSidebarSections(
  role: NavUserRole,
  options?: { studentAssistantEnabled?: boolean }
): SidebarSectionSpec[] {
  if (role === 'dosen') {
    return [
      {
        id: 'top',
        items: [{ id: 'beranda', label: 'Beranda', route: { view: 'beranda' } }],
      },
      {
        id: 'mengajar',
        label: 'Mengajar',
        collapsible: true,
        items: [
          { id: 'kelas', label: 'Kelas', route: { view: 'kelas', showCalendar: false } },
          { id: 'jadwal', label: 'Jadwal', route: { view: 'kelas', showCalendar: true } },
          { id: 'tugas', label: 'Tugas', route: { view: 'tugas', tab: 'semua' }, badgeKey: 'tugas' },
          {
            id: 'penilaian',
            label: 'Penilaian',
            route: { view: 'tugas', tab: 'perlu_dinilai' },
            badgeKey: 'penilaian',
          },
        ],
      },
      {
        id: 'sumber',
        label: 'Sumber',
        collapsible: true,
        items: [
          { id: 'berkas', label: 'Berkas', route: { view: 'berkas' } },
          { id: 'asisten', label: 'Asisten', action: 'open_assistant_panel' },
        ],
      },
      {
        id: 'komunikasi',
        label: 'Komunikasi',
        collapsible: true,
        items: [
          { id: 'inbox', label: 'Inbox', route: { view: 'inbox' }, badgeKey: 'inbox' },
        ],
      },
      {
        id: 'wawasan',
        label: 'Wawasan',
        collapsible: true,
        items: [
          { id: 'analitik', label: 'Analitik', route: { view: 'wawasan', tab: 'analitik' } },
          { id: 'riset', label: 'Research', route: { view: 'wawasan', tab: 'riset' } },
        ],
      },
    ];
  }

  const sections: SidebarSectionSpec[] = [
    {
      id: 'top',
      items: [{ id: 'beranda', label: 'Beranda', route: { view: 'beranda' } }],
    },
    {
      id: 'belajar',
      label: 'Belajar',
      collapsible: true,
      items: [
        { id: 'kelas', label: 'Kelas', route: { view: 'kelas', showCalendar: false }, badgeKey: 'kelas' },
        { id: 'tugas', label: 'Tugas', route: { view: 'tugas', tab: 'semua' } },
        { id: 'latihan', label: 'Latihan', route: { view: 'latihan' } },
        { id: 'berkas', label: 'Berkas', route: { view: 'berkas' } },
      ],
    },
  ];

  if (options?.studentAssistantEnabled) {
    sections.push({
      id: 'asisten-section',
      items: [{ id: 'asisten', label: 'Asisten', action: 'open_assistant_panel' }],
    });
  }

  return sections;
}

export function getPrimaryNavItems(role: NavUserRole): NavItemSpec[] {
  if (role === 'dosen') {
    return [
      { id: 'beranda', label: 'Beranda', route: { view: 'beranda' } },
      { id: 'kelas', label: 'Kelas', route: { view: 'kelas' } },
      { id: 'tugas', label: 'Tugas', route: { view: 'tugas' } },
      { id: 'berkas', label: 'Berkas', route: { view: 'berkas' } },
    ];
  }
  return [
    { id: 'beranda', label: 'Beranda', route: { view: 'beranda' } },
    { id: 'kelas', label: 'Kelas', route: { view: 'kelas' } },
    { id: 'tugas', label: 'Tugas', route: { view: 'tugas' } },
    { id: 'latihan', label: 'Latihan', route: { view: 'latihan' } },
  ];
}

export function getMobileNavItems(role: NavUserRole): NavItemSpec[] {
  return getPrimaryNavItems(role);
}

export function getHeaderUtilities(_role: NavUserRole): HeaderUtilitySpec {
  return {
    showInbox: false,
    showAssistantPanel: false,
    showSearch: true,
    showThemeToggle: true,
  };
}

export function getUserMenuItems(role: NavUserRole): UserMenuItemSpec[] {
  if (role === 'dosen') {
    return [
      {
        id: 'settings',
        label: 'Pengaturan',
        description: 'Profil, bahasa, dan keamanan akun',
        route: { view: 'settings' },
      },
      {
        id: 'help',
        label: 'Bantuan',
        description: 'Panduan singkat dan laporan kendala',
        route: { view: 'help' },
      },
      {
        id: 'audit',
        label: 'Log Aktivitas',
        description: 'Riwayat akun, nilai, dan AI',
        route: { view: 'audit' },
      },
    ];
  }
  return [
    {
      id: 'settings',
      label: 'Pengaturan',
      description: 'Profil, bahasa, dan keamanan akun',
      route: { view: 'settings' },
    },
    {
      id: 'help',
      label: 'Bantuan',
      description: 'Panduan singkat dan laporan kendala',
      route: { view: 'help' },
    },
  ];
}

export function getCourseTabs(role: NavUserRole): CourseTabSpec[] {
  const tabs: CourseTabSpec[] = [
    { id: 'ringkasan', label: 'Ringkasan' },
    { id: 'jadwal', label: 'Jadwal' },
  ];
  if (role === 'dosen') {
    tabs.push({ id: 'mahasiswa', label: 'Mahasiswa' });
  }
  tabs.push({ id: 'berkas', label: 'Berkas' }, { id: 'nilai', label: 'Nilai' });
  return tabs;
}

export function resolveCourseTab(tab: LegacyCourseTab, role: NavUserRole): CourseTab {
  const mapped = COURSE_TAB_REDIRECT_MAP[tab] ?? 'ringkasan';
  if (mapped === 'mahasiswa' && role !== 'dosen') {
    return 'ringkasan';
  }
  return mapped;
}

export function resolveRouteRedirect(
  input: LegacyRoute,
  role: NavUserRole
): RouteResolution {
  switch (input.view) {
    case 'home':
      return { route: { view: 'beranda' }, openAssistantPanel: false, redirectedFrom: 'home' };

    case 'courses':
      return { route: { view: 'kelas' }, openAssistantPanel: false, redirectedFrom: 'courses' };

    case 'calendar':
      if (input.courseId) {
        return {
          route: { view: 'course', courseId: input.courseId, tab: 'jadwal' },
          openAssistantPanel: false,
          redirectedFrom: 'calendar',
        };
      }
      return {
        route: { view: 'kelas', showCalendar: true },
        openAssistantPanel: false,
        redirectedFrom: 'calendar',
      };

    case 'grading':
      return {
        route:
          role === 'dosen'
            ? {
                view: 'tugas',
                tab: 'perlu_dinilai',
                courseId: input.courseId,
                assignmentId: input.assignmentId,
                submissionId: input.submissionId,
              }
            : { view: 'tugas', courseId: input.courseId },
        openAssistantPanel: false,
        redirectedFrom: 'grading',
      };

    case 'grades':
      if (input.courseId) {
        return {
          route: { view: 'course', courseId: input.courseId, tab: 'nilai' },
          openAssistantPanel: false,
          redirectedFrom: 'grades',
        };
      }
      return {
        route: { view: 'tugas', tab: 'semua' },
        openAssistantPanel: false,
        redirectedFrom: 'grades',
      };

    case 'files':
      return {
        route: { view: 'berkas', courseId: input.courseId },
        openAssistantPanel: false,
        redirectedFrom: 'files',
      };

    case 'support':
      return {
        route: role === 'dosen' ? { view: 'inbox' } : { view: 'beranda' },
        openAssistantPanel: false,
        redirectedFrom: 'support',
      };

    case 'analytics':
      return {
        route: role === 'dosen' ? { view: 'wawasan', tab: 'analitik' } : { view: 'beranda' },
        openAssistantPanel: false,
        redirectedFrom: 'analytics',
      };

    case 'research':
      return {
        route: role === 'dosen' ? { view: 'wawasan', tab: 'riset' } : { view: 'beranda' },
        openAssistantPanel: false,
        redirectedFrom: 'research',
      };

    case 'ai_hub':
      return role === 'dosen'
        ? {
            route: { view: 'beranda' },
            openAssistantPanel: true,
            redirectedFrom: 'ai_hub',
          }
        : {
            route: { view: 'latihan' },
            openAssistantPanel: false,
            redirectedFrom: 'ai_hub',
          };

    case 'practice':
      return {
        route: { view: 'latihan', courseId: input.courseId },
        openAssistantPanel: false,
        redirectedFrom: 'practice',
      };

    case 'course': {
      if (input.tab === 'assignments') {
        return {
          route: { view: 'tugas', tab: 'semua', courseId: input.courseId },
          openAssistantPanel: false,
          redirectedFrom: 'course:assignments',
        };
      }
      const nextTab = resolveCourseTab(input.tab, role);
      const redirectedFrom =
        nextTab !== input.tab ? `course:${input.tab}` : undefined;
      return {
        route: {
          view: 'course',
          courseId: input.courseId,
          tab: nextTab,
          openLessonId: input.openLessonId,
          qaFocus: input.qaFocus || input.tab === 'qa' ? true : undefined,
        },
        openAssistantPanel: false,
        redirectedFrom,
      };
    }

    case 'inbox':
    case 'wawasan':
    case 'audit':
    case 'builder':
      if (role !== 'dosen') {
        return {
          route: { view: 'beranda' },
          openAssistantPanel: false,
          redirectedFrom: input.view,
        };
      }
      return { route: input, openAssistantPanel: false };

    case 'tugas':
      if (input.tab === 'perlu_dinilai' && role !== 'dosen') {
        return {
          route: { view: 'tugas', tab: 'semua', courseId: input.courseId },
          openAssistantPanel: false,
          redirectedFrom: 'tugas:perlu_dinilai',
        };
      }
      return { route: input, openAssistantPanel: false };

    default:
      return { route: input, openAssistantPanel: false };
  }
}

export function resolvePathDeepLink(
  pathname: string,
  search: string,
  role: NavUserRole
): RouteResolution | null {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const viewParam = params.get('view');

  if (viewParam === 'login') {
    return { route: { view: 'login', resetToken: params.get('reset') ?? undefined }, openAssistantPanel: false };
  }

  const target = viewParam ? `/${viewParam}` : cleanPath;
  const segments = target.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  const head = segments[0].toLowerCase();
  const second = segments[1] ? decodeURIComponent(segments[1]) : undefined;
  const third = segments[2] ? decodeURIComponent(segments[2]) : undefined;

  if (head === 'home' || head === 'dashboard') {
    return resolveRouteRedirect({ view: 'home' }, role);
  }
  if (head === 'beranda') {
    return resolveRouteRedirect({ view: 'beranda' }, role);
  }
  if (head === 'courses') {
    if (second) {
      return resolveRouteRedirect(
        { view: 'course', courseId: second, tab: (third as LegacyCourseTab) || 'ringkasan' },
        role
      );
    }
    return resolveRouteRedirect({ view: 'courses' }, role);
  }
  if (head === 'kelas') {
    if (second) {
      return resolveRouteRedirect(
        { view: 'course', courseId: second, tab: (third as LegacyCourseTab) || 'ringkasan' },
        role
      );
    }
    return resolveRouteRedirect(
      { view: 'kelas', showCalendar: params.get('calendar') === '1' || params.get('tab') === 'calendar' },
      role
    );
  }
  if (head === 'calendar' || head === 'kalender' || head === 'schedule' || head === 'jadwal') {
    return resolveRouteRedirect({ view: 'calendar', courseId: second }, role);
  }
  if (head === 'grading' || head === 'penilaian') {
    return resolveRouteRedirect({ view: 'grading', courseId: second }, role);
  }
  if (head === 'grades' || head === 'nilai') {
    return resolveRouteRedirect({ view: 'grades', courseId: second }, role);
  }
  if (head === 'tugas' || head === 'assignments') {
    const tab = params.get('tab') === 'perlu_dinilai' ? 'perlu_dinilai' : 'semua';
    return resolveRouteRedirect({ view: 'tugas', tab, courseId: second }, role);
  }
  if (head === 'files' || head === 'berkas') {
    return resolveRouteRedirect({ view: 'files', courseId: second }, role);
  }
  if (head === 'support' || head === 'inbox') {
    return resolveRouteRedirect({ view: 'support' }, role);
  }
  if (head === 'analytics' || head === 'analitik') {
    return resolveRouteRedirect({ view: 'analytics' }, role);
  }
  if (head === 'research' || head === 'riset') {
    return resolveRouteRedirect({ view: 'research' }, role);
  }
  if (head === 'wawasan') {
    const tab = params.get('tab') === 'riset' ? 'riset' : 'analitik';
    return resolveRouteRedirect({ view: 'wawasan', tab }, role);
  }
  if (head === 'ai' || head === 'ai_hub' || head === 'assistant' || head === 'asisten') {
    return resolveRouteRedirect({ view: 'ai_hub' }, role);
  }
  if (head === 'practice' || head === 'latihan') {
    return resolveRouteRedirect({ view: 'practice', courseId: second }, role);
  }
  if (head === 'settings' || head === 'pengaturan') {
    return resolveRouteRedirect({ view: 'settings' }, role);
  }
  if (head === 'help' || head === 'bantuan') {
    return resolveRouteRedirect({ view: 'help' }, role);
  }
  if (head === 'audit' || head === 'log') {
    return resolveRouteRedirect({ view: 'audit' }, role);
  }

  return null;
}
