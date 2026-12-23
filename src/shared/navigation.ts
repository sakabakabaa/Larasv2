import type { TranslationKey } from '../i18n/locales/en';

export type NavUserRole = 'admin' | 'dosen' | 'mahasiswa';

export type CourseTab =
  | 'materi'
  | 'tugas'
  | 'diskusi'
  | 'mahasiswa'
  | 'berkas'
  | 'nilai'
  | 'audit';

export type LegacyCourseTab =
  | CourseTab
  | 'jadwal'
  | 'calendar'
  | 'ringkasan'
  | 'overview'
  | 'live'
  | 'assignments'
  | 'grades'
  | 'roster'
  | 'files'
  | 'qa'
  | 'aktivitas';

export type SettingsSection = 'profile' | 'security' | 'sessions' | 'notifications';
export type BuilderTargetType = 'live_class' | 'lesson' | 'assignment';

export function liveGradingRoute(
  courseId: string,
  sessionId: string,
  opts?: { studentId?: string; returnTo?: string }
): Extract<ActiveRoute, { view: 'live_grading' }> {
  return {
    view: 'live_grading',
    courseId,
    sessionId,
    ...(opts?.studentId ? { studentId: opts.studentId } : {}),
    ...(opts?.returnTo ? { returnTo: opts.returnTo } : {}),
  };
}

export type PenilaianRouteTab = 'nilai' | 'komponen' | 'analitik';
export type LiveClassRouteTab = 'overview' | 'work' | 'attendance' | 'materials';

export type ActiveRoute =
  | { view: 'login'; resetToken?: string }
  | { view: 'beranda' }
  | { view: 'kelas' }
  | { view: 'jadwal'; courseId?: string }
  | {
      view: 'course';
      courseId: string;
      tab: CourseTab;
      sectionId?: string;
      qaFocus?: boolean;
      rosterSubTab?: 'roster' | 'attendance' | 'enrollment';
    }
  | {
      view: 'tugas';
      tab?: 'semua' | 'perlu_dinilai' | 'live_class' | 'nilai';
      courseId?: string;
      assignmentId?: string;
      submissionId?: string;
      action?: 'create';
      returnTo?: string;
    }
  | {
      view: 'penilaian';
      courseId?: string;
      sectionId?: string;
      tab?: PenilaianRouteTab;
      expanded?: boolean;
    }
  | {
      view: 'assignment';
      courseId: string;
      assignmentId: string;
      viaToken?: boolean;
      tab?: 'overview' | 'context_matrix';
    }
  | { view: 'lesson'; courseId: string; lessonId: string }
  | { view: 'rps'; courseId: string }
  | { view: 'berkas'; courseId?: string }
  | { view: 'latihan'; courseId?: string }
  | {
      view: 'live_class';
      courseId: string;
      sessionId: string;
      tab?: LiveClassRouteTab;
      studentId?: string;
      returnTo?: string;
    }
  | {
      view: 'live_grading';
      courseId: string;
      sessionId: string;
      studentId?: string;
      returnTo?: string;
    }
  | {
      view: 'builder';
      courseId: string;
      sessionId?: string;
      targetType?: BuilderTargetType;
      targetId?: string;
    }
  | { view: 'asisten'; courseId?: string }
  | { view: 'wawasan'; tab?: 'analitik' | 'latihan' | 'riset' }
  | { view: 'dukungan'; ticketRef?: string }
  | { view: 'pengguna'; tab?: 'directory' | 'roster' }
  | { view: 'admin_user'; userId: string }
  | { view: 'academic_calendar'; tab?: 'calendar' | 'terms' | 'events' }
  | { view: 'ai_providers' }
  | { view: 'admin_courses' }
  | { view: 'galat'; errorId?: string; preset?: '24h' | 'ai' }
  | { view: 'pemberitahuan' }
  | { view: 'settings'; section?: SettingsSection }
  | { view: 'help' }
  | { view: 'audit' };

export type LegacyRoute =
  | ActiveRoute
  | { view: 'kelas'; showCalendar?: boolean }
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
  | { view: 'inbox' }
  | {
      view: 'course';
      courseId: string;
      tab: LegacyCourseTab;
      sectionId?: string;
      qaFocus?: boolean;
      rosterSubTab?: 'roster' | 'attendance' | 'enrollment';
    };

export type PrimaryNavId =
  | 'beranda'
  | 'kelas'
  | 'tugas'
  | 'berkas'
  | 'latihan'
  | 'dukungan'
  | 'pengguna'
  | 'audit';

export type SidebarItemId =
  | PrimaryNavId
  | 'jadwal'
  | 'penilaian'
  | 'asisten'
  | 'analitik'
  | 'academic_calendar'
  | 'ai_providers'
  | 'admin_courses'
  | 'galat';

export type UserMenuItemId = 'notifications' | 'settings' | 'help' | 'audit';

export interface NavItemSpec {
  id: PrimaryNavId;
  label: string;
  labelKey: TranslationKey;
  route: ActiveRoute;
}

export interface SidebarItemSpec {
  id: SidebarItemId;
  label: string;
  labelKey: TranslationKey;
  route?: ActiveRoute;
  action?: 'open_assistant_panel';
  badgeKey?: 'tugas' | 'dukungan' | 'kelas' | 'galat';
}

export interface SidebarSectionSpec {
  id: string;
  label?: string;
  labelKey?: TranslationKey;
  collapsible?: boolean;
  items: SidebarItemSpec[];
}

export interface UserMenuItemSpec {
  id: UserMenuItemId;
  label: string;
  labelKey: TranslationKey;
  description: string;
  descriptionKey: TranslationKey;
  route: ActiveRoute;
}

export interface CourseTabSpec {
  id: CourseTab;
  label: string;
  labelKey: TranslationKey;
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
  materi: 'materi',
  tugas: 'tugas',
  jadwal: 'materi',
  calendar: 'materi',
  diskusi: 'diskusi',
  mahasiswa: 'mahasiswa',
  berkas: 'berkas',
  nilai: 'nilai',
  audit: 'audit',
  ringkasan: 'materi',
  aktivitas: 'audit',
  overview: 'materi',
  live: 'materi',
  roster: 'mahasiswa',
  files: 'berkas',
  grades: 'nilai',
  qa: 'diskusi',
  assignments: 'tugas',
};

export const ROUTE_REDIRECT_MAP: Record<string, string> = {
  home: 'beranda',
  courses: 'kelas',
  calendar: 'jadwal',
  grading: 'tugas?tab=perlu_dinilai',
  grades: 'tugas',
  files: 'berkas',
  support: 'dukungan',
  inbox: 'dukungan',
  analytics: 'wawasan',
  research: 'wawasan?tab=riset',
  ai_hub: 'asisten',
  practice: 'latihan',
};

export type AcademicTermCode = 'RPS' | 'CPL' | 'CPMK';

export const TERM_EXPLANATIONS: Record<AcademicTermCode, string> = {
  RPS: 'RPS: rencana mingguan berisi topik, kegiatan, dan penilaian.',
  CPL: 'CPL: kemampuan utama yang dipelajari di program studi ini.',
  CPMK: 'CPMK: target kemampuan yang kamu pelajari di kelas ini.',
};

export const TERM_EXPLANATION_KEYS: Record<AcademicTermCode, TranslationKey> = {
  RPS: 'nav.term.rps',
  CPL: 'nav.term.cpl',
  CPMK: 'nav.term.cpmk',
};

export function getSidebarSections(
  role: NavUserRole,
  options?: { studentAssistantEnabled?: boolean; studentHasFiles?: boolean }
): SidebarSectionSpec[] {
  if (role === 'admin') {
    return [
      {
        id: 'top',
        items: [{ id: 'beranda', label: 'Beranda', labelKey: 'nav.item.beranda', route: { view: 'beranda' } }],
      },
      {
        id: 'operasional',
        label: 'Kelola',
        labelKey: 'nav.admin.operations',
        collapsible: true,
        items: [
          { id: 'dukungan', label: 'Bantuan', labelKey: 'nav.item.dukungan', route: { view: 'dukungan' }, badgeKey: 'dukungan' },
          { id: 'pengguna', label: 'Pengguna', labelKey: 'nav.item.pengguna', route: { view: 'pengguna' } },
          { id: 'admin_courses', label: 'Mata Kuliah', labelKey: 'nav.item.adminCourses', route: { view: 'admin_courses' } },
        ],
      },
      {
        id: 'sistem',
        label: 'Sistem',
        labelKey: 'nav.admin.system',
        collapsible: true,
        items: [
          { id: 'academic_calendar', label: 'Kalender Kuliah', labelKey: 'nav.item.academicCalendar', route: { view: 'academic_calendar' } },
          { id: 'ai_providers', label: 'Pengaturan AI', labelKey: 'nav.item.aiProviders', route: { view: 'ai_providers' } },
          { id: 'audit', label: 'Catatan', labelKey: 'nav.item.audit', route: { view: 'audit' } },
          { id: 'galat', label: 'Error', labelKey: 'nav.item.galat', route: { view: 'galat' }, badgeKey: 'galat' },
        ],
      },
    ];
  }

  if (role === 'dosen') {
    return [
      {
        id: 'top',
        items: [{ id: 'beranda', label: 'Beranda', labelKey: 'nav.item.beranda', route: { view: 'beranda' } }],
      },
      {
        id: 'mengajar',
        label: 'Mengajar',
        labelKey: 'nav.lecturer.teaching',
        collapsible: true,
        items: [
          { id: 'kelas', label: 'Mata Kuliah', labelKey: 'nav.item.kelas', route: { view: 'kelas' } },
          { id: 'jadwal', label: 'Jadwal', labelKey: 'nav.item.jadwal', route: { view: 'jadwal' } },
          { id: 'tugas', label: 'Tugas', labelKey: 'nav.item.tugas', route: { view: 'tugas', tab: 'semua' }, badgeKey: 'tugas' },
          { id: 'penilaian', label: 'Nilai', labelKey: 'nav.item.penilaian', route: { view: 'penilaian' } },
        ],
      },
      {
        id: 'sumber',
        label: 'Sumber',
        labelKey: 'nav.lecturer.sources',
        collapsible: true,
        items: [
          { id: 'berkas', label: 'File', labelKey: 'nav.item.berkas', route: { view: 'berkas' } },
          { id: 'asisten', label: 'Asisten', labelKey: 'nav.item.asisten', route: { view: 'asisten' } },
        ],
      },
      {
        id: 'wawasan',
        label: 'Ringkasan',
        labelKey: 'nav.lecturer.insights',
        collapsible: true,
        items: [
          { id: 'analitik', label: 'Statistik', labelKey: 'nav.item.analitik', route: { view: 'wawasan', tab: 'analitik' } },
        ],
      },
    ];
  }

  const sections: SidebarSectionSpec[] = [
    {
      id: 'top',
      items: [{ id: 'beranda', label: 'Beranda', labelKey: 'nav.item.beranda', route: { view: 'beranda' } }],
    },
    {
      id: 'belajar',
      label: 'Belajar',
      labelKey: 'nav.student.learning',
      collapsible: true,
      items: [
        { id: 'kelas', label: 'Mata Kuliah', labelKey: 'nav.item.kelas', route: { view: 'kelas' }, badgeKey: 'kelas' },
        { id: 'jadwal', label: 'Jadwal', labelKey: 'nav.item.jadwal', route: { view: 'jadwal' } },
        { id: 'tugas', label: 'Tugas', labelKey: 'nav.item.tugas', route: { view: 'tugas', tab: 'semua' }, badgeKey: 'tugas' },
        { id: 'latihan', label: 'Latihan', labelKey: 'nav.item.latihan', route: { view: 'latihan' } },
        // Files are lecturer-only by default, so students get this entry only once something is shared.
        ...(options?.studentHasFiles
          ? [{ id: 'berkas' as const, label: 'File', labelKey: 'nav.item.berkas' as const, route: { view: 'berkas' as const } }]
          : []),
      ],
    },
  ];

  if (options?.studentAssistantEnabled) {
    sections.push({
      id: 'asisten-section',
      items: [{ id: 'asisten', label: 'Asisten', labelKey: 'nav.item.asisten', action: 'open_assistant_panel' }],
    });
  }

  return sections;
}

export function getPrimaryNavItems(role: NavUserRole): NavItemSpec[] {
  if (role === 'admin') {
    return [
      { id: 'beranda', label: 'Beranda', labelKey: 'nav.item.beranda', route: { view: 'beranda' } },
      { id: 'dukungan', label: 'Bantuan', labelKey: 'nav.item.dukungan', route: { view: 'dukungan' } },
      { id: 'pengguna', label: 'Pengguna', labelKey: 'nav.item.pengguna', route: { view: 'pengguna' } },
      { id: 'audit', label: 'Catatan', labelKey: 'nav.item.audit', route: { view: 'audit' } },
    ];
  }
  if (role === 'dosen') {
    return [
      { id: 'beranda', label: 'Beranda', labelKey: 'nav.item.beranda', route: { view: 'beranda' } },
      { id: 'kelas', label: 'Mata Kuliah', labelKey: 'nav.item.kelas', route: { view: 'kelas' } },
      { id: 'tugas', label: 'Tugas', labelKey: 'nav.item.tugas', route: { view: 'tugas' } },
      { id: 'berkas', label: 'File', labelKey: 'nav.item.berkas', route: { view: 'berkas' } },
    ];
  }
  return [
    { id: 'beranda', label: 'Beranda', labelKey: 'nav.item.beranda', route: { view: 'beranda' } },
    { id: 'kelas', label: 'Mata Kuliah', labelKey: 'nav.item.kelas', route: { view: 'kelas' } },
    { id: 'tugas', label: 'Tugas', labelKey: 'nav.item.tugas', route: { view: 'tugas' } },
    { id: 'latihan', label: 'Latihan', labelKey: 'nav.item.latihan', route: { view: 'latihan' } },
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
  if (role === 'admin') {
    return [
      {
        id: 'settings',
        label: 'Pengaturan',
        labelKey: 'nav.userMenu.settings',
        description: 'Profil, bahasa, dan kata sandi',
        descriptionKey: 'nav.userMenu.settingsDescription',
        route: { view: 'settings' },
      },
    ];
  }
  if (role === 'mahasiswa') {
    return [
      {
        id: 'notifications',
        label: 'Notifikasi',
        labelKey: 'nav.userMenu.notifications',
        description: 'Nilai dan hasil terbaru',
        descriptionKey: 'nav.userMenu.notificationsDescription',
        route: { view: 'pemberitahuan' },
      },
      {
        id: 'settings',
        label: 'Pengaturan',
        labelKey: 'nav.userMenu.settings',
        description: 'Profil, bahasa, dan kata sandi',
        descriptionKey: 'nav.userMenu.settingsDescription',
        route: { view: 'settings' },
      },
      {
        id: 'help',
        label: 'Bantuan',
        labelKey: 'nav.userMenu.help',
        description: 'Panduan cepat dan lapor masalah',
        descriptionKey: 'nav.userMenu.helpDescription',
        route: { view: 'help' },
      },
    ];
  }
  return [
    {
      id: 'settings',
      label: 'Pengaturan',
      labelKey: 'nav.userMenu.settings',
      description: 'Profil, bahasa, dan kata sandi',
      descriptionKey: 'nav.userMenu.settingsDescription',
      route: { view: 'settings' },
    },
    {
      id: 'help',
      label: 'Bantuan',
      labelKey: 'nav.userMenu.help',
      description: 'Panduan cepat dan lapor masalah',
      descriptionKey: 'nav.userMenu.helpDescription',
      route: { view: 'help' },
    },
  ];
}

export function getCourseTabs(
  role: NavUserRole,
  options?: { studentHasFiles?: boolean }
): CourseTabSpec[] {
  if (role === 'admin') {
    return [];
  }
  const tabs: CourseTabSpec[] = [
    { id: 'materi', label: 'Materi', labelKey: 'nav.courseTab.materi' },
    { id: 'tugas', label: 'Tugas', labelKey: 'nav.courseTab.tugas' },
    { id: 'diskusi', label: 'Tanya Jawab', labelKey: 'nav.courseTab.diskusi' },
  ];
  if (role === 'dosen') {
    tabs.push({ id: 'mahasiswa', label: 'Mahasiswa', labelKey: 'nav.courseTab.mahasiswa' });
  }
  if (role === 'dosen' || options?.studentHasFiles) {
    tabs.push({ id: 'berkas', label: 'File', labelKey: 'nav.courseTab.berkas' });
  }
  tabs.push({ id: 'nilai', label: 'Nilai', labelKey: 'nav.courseTab.nilai' });
  if (role === 'dosen') {
    tabs.push({ id: 'audit', label: 'Aktivitas', labelKey: 'nav.courseTab.audit' });
  }
  return tabs;
}

export function resolveCourseTab(tab: LegacyCourseTab, role: NavUserRole): CourseTab {
  if (role === 'admin') {
    return 'materi';
  }
  const mapped = COURSE_TAB_REDIRECT_MAP[tab] ?? 'materi';
  if ((mapped === 'mahasiswa' || mapped === 'audit') && role !== 'dosen') {
    return 'materi';
  }
  return mapped;
}

export function resolveRouteRedirect(
  input: LegacyRoute,
  role: NavUserRole
): RouteResolution {
  switch (input.view) {
    case 'login':
    case 'beranda':
    case 'settings':
    case 'help':
      return { route: input, openAssistantPanel: false };

    case 'home':
      return { route: { view: 'beranda' }, openAssistantPanel: false, redirectedFrom: 'home' };

    case 'support':
    case 'inbox':
      if (role === 'admin') {
        return {
          route: { view: 'dukungan' },
          openAssistantPanel: false,
          redirectedFrom: input.view,
        };
      }
      return {
        route: { view: 'beranda' },
        openAssistantPanel: false,
        redirectedFrom: input.view,
      };

    case 'dukungan':
      if (role === 'admin') {
        return {
          route: input.ticketRef ? { view: 'dukungan', ticketRef: input.ticketRef } : { view: 'dukungan' },
          openAssistantPanel: false,
        };
      }
      return {
        route: { view: 'beranda' },
        openAssistantPanel: false,
        redirectedFrom: input.view,
      };

    case 'galat':
      if (role === 'admin') {
        return {
          route:
            input.errorId || input.preset
              ? {
                  view: 'galat',
                  ...(input.errorId ? { errorId: input.errorId } : {}),
                  ...(input.preset ? { preset: input.preset } : {}),
                }
              : { view: 'galat' },
          openAssistantPanel: false,
        };
      }
      return {
        route: { view: 'beranda' },
        openAssistantPanel: false,
        redirectedFrom: input.view,
      };

    case 'pengguna':
    case 'admin_user':
    case 'academic_calendar':
    case 'ai_providers':
    case 'admin_courses':
    case 'audit':
      if (role === 'admin') {
        return { route: input, openAssistantPanel: false };
      }
      return {
        route: { view: 'beranda' },
        openAssistantPanel: false,
        redirectedFrom: input.view,
      };

    case 'courses':
      if (role === 'admin') {
        return { route: { view: 'beranda' }, openAssistantPanel: false, redirectedFrom: 'courses' };
      }
      return { route: { view: 'kelas' }, openAssistantPanel: false, redirectedFrom: 'courses' };

    case 'calendar':
      if (role === 'admin') {
        return { route: { view: 'beranda' }, openAssistantPanel: false, redirectedFrom: 'calendar' };
      }
      if (input.courseId) {
        return {
          route: { view: 'course', courseId: input.courseId, tab: 'materi' },
          openAssistantPanel: false,
          redirectedFrom: 'calendar',
        };
      }
      return {
        route: { view: 'jadwal' },
        openAssistantPanel: false,
        redirectedFrom: 'calendar',
      };

    case 'grading':
      if (role === 'admin') {
        return { route: { view: 'beranda' }, openAssistantPanel: false, redirectedFrom: 'grading' };
      }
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
      if (role === 'admin') {
        return { route: { view: 'beranda' }, openAssistantPanel: false, redirectedFrom: 'grades' };
      }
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
      if (role === 'admin') {
        return { route: { view: 'beranda' }, openAssistantPanel: false, redirectedFrom: 'files' };
      }
      return {
        route: { view: 'berkas', courseId: input.courseId },
        openAssistantPanel: false,
        redirectedFrom: 'files',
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

    case 'asisten':
      if (role === 'dosen') {
        return { route: input, openAssistantPanel: false };
      }
      if (role === 'admin') {
        return {
          route: { view: 'ai_providers' },
          openAssistantPanel: false,
          redirectedFrom: 'asisten',
        };
      }
      return {
        route: { view: 'latihan' },
        openAssistantPanel: false,
        redirectedFrom: 'asisten',
      };

    case 'ai_hub':
      if (role === 'admin') {
        return {
          route: { view: 'ai_providers' },
          openAssistantPanel: false,
          redirectedFrom: 'ai_hub',
        };
      }
      if (role === 'dosen') {
        return {
          route: { view: 'asisten' },
          openAssistantPanel: false,
          redirectedFrom: 'ai_hub',
        };
      }
      return {
        route: { view: 'latihan' },
        openAssistantPanel: false,
        redirectedFrom: 'ai_hub',
      };

    case 'practice':
      if (role === 'admin') {
        return { route: { view: 'beranda' }, openAssistantPanel: false, redirectedFrom: 'practice' };
      }
      return {
        route: { view: 'latihan', courseId: input.courseId },
        openAssistantPanel: false,
        redirectedFrom: 'practice',
      };

    case 'course': {
      if (role === 'admin') {
        return {
          route: { view: 'beranda' },
          openAssistantPanel: false,
          redirectedFrom: 'course',
        };
      }
      const requestedTab: LegacyCourseTab =
        input.qaFocus && (input.tab === 'ringkasan' || input.tab === 'overview' || input.tab === 'materi')
          ? 'diskusi'
          : input.tab;
      const nextTab = resolveCourseTab(requestedTab, role);
      const redirectedFrom =
        nextTab !== input.tab ? `course:${input.tab}` : undefined;
      const sectionId =
        input.sectionId && input.sectionId !== 'all' ? input.sectionId : undefined;
      return {
        route: {
          view: 'course',
          courseId: input.courseId,
          tab: nextTab,
          qaFocus: undefined,
          ...(sectionId ? { sectionId } : {}),
          ...(nextTab === 'mahasiswa' && input.rosterSubTab
            ? { rosterSubTab: input.rosterSubTab }
            : {}),
        },
        openAssistantPanel: false,
        redirectedFrom,
      };
    }

    case 'wawasan':
    case 'builder':
    case 'rps':
      if (role === 'dosen') {
        return { route: input, openAssistantPanel: false };
      }
      return {
        route: { view: 'beranda' },
        openAssistantPanel: false,
        redirectedFrom: input.view,
      };

    case 'kelas':
      if (role === 'admin') {
        return {
          route: { view: 'beranda' },
          openAssistantPanel: false,
          redirectedFrom: input.view,
        };
      }
      if ('showCalendar' in input && input.showCalendar) {
        return {
          route: { view: 'jadwal' },
          openAssistantPanel: false,
          redirectedFrom: 'kelas:calendar',
        };
      }
      return { route: { view: 'kelas' }, openAssistantPanel: false };

    case 'jadwal':
    case 'assignment':
    case 'lesson':
    case 'berkas':
    case 'latihan':
    case 'live_class':
      if (role === 'admin') {
        return {
          route: { view: 'beranda' },
          openAssistantPanel: false,
          redirectedFrom: input.view,
        };
      }
      return { route: input, openAssistantPanel: false };

    case 'penilaian':
      if (role === 'dosen') {
        return { route: input, openAssistantPanel: false };
      }
      if (role === 'admin') {
        // Admins have no courses of their own; the Courses list replaces this page for them.
        return { route: { view: 'admin_courses' }, openAssistantPanel: false, redirectedFrom: 'penilaian' };
      }
      return {
        route: { view: 'tugas', tab: 'nilai', ...(input.courseId ? { courseId: input.courseId } : {}) },
        openAssistantPanel: false,
        redirectedFrom: 'penilaian',
      };

    case 'pemberitahuan':
      if (role === 'mahasiswa') {
        return { route: { view: 'pemberitahuan' }, openAssistantPanel: false };
      }
      return {
        route: { view: 'beranda' },
        openAssistantPanel: false,
        redirectedFrom: 'pemberitahuan',
      };

    case 'live_grading':
      if (role === 'dosen' || role === 'admin') {
        return { route: input, openAssistantPanel: false };
      }
      return {
        route: { view: 'beranda' },
        openAssistantPanel: false,
        redirectedFrom: 'live_grading',
      };

    case 'tugas':
      if (role === 'admin') {
        return {
          route: { view: 'beranda' },
          openAssistantPanel: false,
          redirectedFrom: 'tugas',
        };
      }
      if ((input.tab === 'perlu_dinilai' || input.tab === 'live_class') && role === 'mahasiswa') {
        return {
          route: { view: 'tugas', tab: 'semua', courseId: input.courseId },
          openAssistantPanel: false,
          redirectedFrom: `tugas:${input.tab}`,
        };
      }
      return { route: input, openAssistantPanel: false };
  }
}

export function internalReturnPath(value: string | null | undefined): string | undefined {
  if (!value?.startsWith('/') || value.startsWith('//') || /[\\\t\r\n]/.test(value)) return undefined;
  return value;
}

export function resolvePathDeepLink(
  pathname: string,
  search: string,
  role: NavUserRole,
  hash = ''
): RouteResolution | null {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const rawHash = hash.replace(/^#/, '');
  const hashQueryIdx = rawHash.indexOf('?');
  const cleanHash = (hashQueryIdx >= 0 ? rawHash.slice(0, hashQueryIdx) : rawHash).replace(/\/+$/, '');
  const hashSearch = hashQueryIdx >= 0 ? rawHash.slice(hashQueryIdx) : '';
  const params = new URLSearchParams(cleanHash.startsWith('/') && hashSearch ? hashSearch : search);
  const viewParam = params.get('view');

  if (viewParam === 'login') {
    const resetToken = params.get('reset') ?? undefined;
    return {
      route: resetToken ? { view: 'login', resetToken } : { view: 'login' },
      openAssistantPanel: false,
    };
  }

  const target = cleanHash.startsWith('/') ? cleanHash : viewParam ? `/${viewParam}` : cleanPath;
  const segments = target.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  const head = segments[0].toLowerCase();
  const second = segments[1] ? decodeURIComponent(segments[1]) : undefined;
  const third = segments[2] ? decodeURIComponent(segments[2]) : undefined;
  const fourth = segments[3] ? decodeURIComponent(segments[3]) : undefined;

  if (head === 'login') {
    const resetToken = params.get('reset') ?? undefined;
    return {
      route: resetToken ? { view: 'login', resetToken } : { view: 'login' },
      openAssistantPanel: false,
    };
  }

  if (head === 'admin') {
    const sub = second?.toLowerCase();
    if (!sub || sub === 'beranda') {
      return resolveRouteRedirect({ view: 'beranda' }, role);
    }
    if (sub === 'pengguna') {
      const rawTab = params.get('tab');
      const tab = rawTab === 'roster' ? 'roster' : rawTab === 'directory' ? 'directory' : undefined;
      return third
        ? resolveRouteRedirect({ view: 'admin_user', userId: third }, role)
        : resolveRouteRedirect(tab ? { view: 'pengguna', tab } : { view: 'pengguna' }, role);
    }
    if (sub === 'dukungan') {
      return third
        ? resolveRouteRedirect({ view: 'dukungan', ticketRef: third }, role)
        : resolveRouteRedirect({ view: 'dukungan' }, role);
    }
    if (sub === 'academic-calendar' || sub === 'academic_calendar' || sub === 'kalender-akademik') {
      const rawTab = params.get('tab');
      const tab =
        rawTab === 'calendar'
          ? 'calendar'
          : rawTab === 'events'
          ? 'events'
          : rawTab === 'terms'
          ? 'terms'
          : undefined;
      return resolveRouteRedirect(
        tab ? { view: 'academic_calendar', tab } : { view: 'academic_calendar' },
        role
      );
    }
    if (sub === 'courses' || sub === 'mata-kuliah') {
      return resolveRouteRedirect({ view: 'admin_courses' }, role);
    }
    if (sub === 'ai-providers' || sub === 'ai_providers') {
      return resolveRouteRedirect({ view: 'ai_providers' }, role);
    }
    if (sub === 'galat') {
      const rawPreset = params.get('preset');
      const preset = rawPreset === '24h' || rawPreset === 'ai' ? rawPreset : undefined;
      return resolveRouteRedirect(
        {
          view: 'galat',
          ...(third ? { errorId: third } : {}),
          ...(preset ? { preset } : {}),
        },
        role
      );
    }
    if (sub === 'audit') {
      return resolveRouteRedirect({ view: 'audit' }, role);
    }
    return resolveRouteRedirect({ view: 'beranda' }, role);
  }
  if (head === 'home' || head === 'dashboard') {
    return resolveRouteRedirect({ view: 'home' }, role);
  }
  if (head === 'beranda') {
    return resolveRouteRedirect({ view: 'beranda' }, role);
  }
  if (head === 'courses') {
    if (second) {
      // Old deep links (?lesson=ID) now open the dedicated lesson page.
      const legacyLessonId = params.get('lesson');
      if (legacyLessonId) {
        return resolveRouteRedirect(
          { view: 'lesson', courseId: second, lessonId: legacyLessonId },
          role
        );
      }
      const rawSub = params.get('sub');
      const rosterSubTab =
        rawSub === 'attendance' || rawSub === 'enrollment' || rawSub === 'roster'
          ? rawSub
          : undefined;
      const rawClass = params.get('class') ?? params.get('section') ?? undefined;
      const sectionId = rawClass && rawClass !== 'all' ? rawClass : undefined;
      return resolveRouteRedirect(
        {
          view: 'course',
          courseId: second,
          tab: (third as LegacyCourseTab) || 'materi',
          ...(sectionId ? { sectionId } : {}),
          ...(rosterSubTab ? { rosterSubTab } : {}),
        },
        role
      );
    }
    return resolveRouteRedirect({ view: 'courses' }, role);
  }
  if (head === 'kelas') {
    if (second) {
      // Old deep links (?lesson=ID) now open the dedicated lesson page.
      const legacyLessonId = params.get('lesson');
      if (legacyLessonId) {
        return resolveRouteRedirect(
          { view: 'lesson', courseId: second, lessonId: legacyLessonId },
          role
        );
      }
      const rawSub = params.get('sub');
      const rosterSubTab =
        rawSub === 'attendance' || rawSub === 'enrollment' || rawSub === 'roster'
          ? rawSub
          : undefined;
      const rawClass = params.get('class') ?? params.get('section') ?? undefined;
      const sectionId = rawClass && rawClass !== 'all' ? rawClass : undefined;
      return resolveRouteRedirect(
        {
          view: 'course',
          courseId: second,
          tab: (third as LegacyCourseTab) || 'materi',
          ...(sectionId ? { sectionId } : {}),
          ...(rosterSubTab ? { rosterSubTab } : {}),
        },
        role
      );
    }
    if (params.get('calendar') === '1' || params.get('tab') === 'calendar') {
      return resolveRouteRedirect({ view: 'kelas', showCalendar: true }, role);
    }
    return resolveRouteRedirect({ view: 'kelas' }, role);
  }
  if (head === 'jadwal') {
    if (second) {
      return resolveRouteRedirect({ view: 'course', courseId: second, tab: 'materi' }, role);
    }
    const courseId = params.get('courseId') ?? undefined;
    return resolveRouteRedirect(courseId ? { view: 'jadwal', courseId } : { view: 'jadwal' }, role);
  }
  if (head === 'calendar' || head === 'kalender' || head === 'schedule') {
    return resolveRouteRedirect({ view: 'calendar', courseId: second }, role);
  }
  if (head === 'penilaian') {
    const courseId = params.get('course') ?? params.get('courseId') ?? second ?? undefined;
    const sectionId = params.get('class') ?? params.get('section') ?? undefined;
    const rawTab = params.get('tab');
    const tab: PenilaianRouteTab | undefined =
      rawTab === 'komponen' || rawTab === 'analitik' || rawTab === 'nilai'
        ? rawTab
        : undefined;
    const rawExpanded = params.get('expanded');
    const expanded: boolean | undefined =
      rawExpanded === '1' || rawExpanded === 'true'
        ? true
        : rawExpanded === '0' || rawExpanded === 'false'
        ? false
        : undefined;
    return resolveRouteRedirect(
      {
        view: 'penilaian',
        ...(courseId ? { courseId } : {}),
        ...(sectionId ? { sectionId } : {}),
        ...(tab ? { tab } : {}),
        ...(expanded !== undefined ? { expanded } : {}),
      },
      role
    );
  }
  if (head === 'grading') {
    return resolveRouteRedirect({ view: 'grading', courseId: second }, role);
  }
  if (head === 'grades' || head === 'nilai') {
    return resolveRouteRedirect({ view: 'grades', courseId: second }, role);
  }
  if (head === 'tugas' || head === 'assignments') {
    const rawTab = params.get('tab');
    const tab: 'semua' | 'perlu_dinilai' | 'live_class' | 'nilai' =
      rawTab === 'perlu_dinilai'
        ? 'perlu_dinilai'
        : rawTab === 'live_class'
        ? 'live_class'
        : rawTab === 'nilai'
        ? 'nilai'
        : 'semua';
    const assignmentId = params.get('assignmentId') ?? undefined;
    const submissionId = params.get('submissionId') ?? undefined;
    const liveSessionId = params.get('liveSessionId')?.trim();
    const studentId = params.get('studentId')?.trim();
    const returnTo = internalReturnPath(params.get('returnTo'));
    // Legacy deep links to live attempts inside Ruang Penilaian now route to the dedicated page.
    if (tab === 'perlu_dinilai' && second && liveSessionId) {
      return resolveRouteRedirect(
        {
          view: 'live_grading',
          courseId: second,
          sessionId: liveSessionId,
          ...(studentId ? { studentId } : {}),
          ...(returnTo ? { returnTo } : {}),
        },
        role
      );
    }
    const action = params.get('action') === 'create' ? 'create' : undefined;
    return resolveRouteRedirect(
      {
        view: 'tugas',
        tab,
        ...(second ? { courseId: second } : {}),
        ...(assignmentId ? { assignmentId } : {}),
        ...(submissionId ? { submissionId } : {}),
        ...(action ? { action } : {}),
        ...(returnTo ? { returnTo } : {}),
      },
      role
    );
  }
  if (head === 'rps' && second) {
    return resolveRouteRedirect({ view: 'rps', courseId: second }, role);
  }
  if (head === 'lesson' && second && third) {
    return resolveRouteRedirect({ view: 'lesson', courseId: second, lessonId: third }, role);
  }
  if (head === 'assignment' && second && third) {
    const viaToken = params.get('viaToken') === '1';
    const rawTab = params.get('tab');
    const tab = rawTab === 'context_matrix' ? 'context_matrix' : rawTab === 'overview' ? 'overview' : undefined;
    return resolveRouteRedirect(
      {
        view: 'assignment',
        courseId: second,
        assignmentId: third,
        ...(viaToken ? { viaToken: true } : {}),
        ...(tab ? { tab } : {}),
      },
      role
    );
  }
  if (
    (head === 'kelas-live' || head === 'live-class' || head === 'live_class' || head === 'kelas-terjadwal') &&
    second &&
    third
  ) {
    const studentId = params.get('studentId')?.trim() || undefined;
    const returnTo = internalReturnPath(params.get('returnTo'));
    if (fourth?.toLowerCase() === 'penilaian') {
      return resolveRouteRedirect(
        {
          view: 'live_grading',
          courseId: second,
          sessionId: third,
          ...(studentId ? { studentId } : {}),
          ...(returnTo ? { returnTo } : {}),
        },
        role
      );
    }
    const rawTab = params.get('tab');
    const tab = rawTab === 'overview' || rawTab === 'work' || rawTab === 'attendance' || rawTab === 'materials'
      ? rawTab
      : undefined;
    return resolveRouteRedirect(
      {
        view: 'live_class', courseId: second, sessionId: third,
        ...(tab ? { tab } : {}),
        ...(studentId ? { studentId } : {}),
        ...(returnTo ? { returnTo } : {}),
      },
      role
    );
  }
  if (head === 'builder' && second) {
    const sessionId = params.get('sessionId') ?? undefined;
    const rawTargetType = params.get('targetType');
    const targetType: BuilderTargetType | undefined =
      rawTargetType === 'live_class' || rawTargetType === 'lesson' || rawTargetType === 'assignment'
        ? rawTargetType
        : undefined;
    const targetId = params.get('targetId') ?? undefined;
    return resolveRouteRedirect(
      {
        view: 'builder',
        courseId: second,
        ...(sessionId ? { sessionId } : {}),
        ...(targetType ? { targetType } : {}),
        ...(targetId ? { targetId } : {}),
      },
      role
    );
  }
  if (head === 'berkas') {
    return resolveRouteRedirect(second ? { view: 'berkas', courseId: second } : { view: 'berkas' }, role);
  }
  if (head === 'files') {
    return resolveRouteRedirect({ view: 'files', courseId: second }, role);
  }
  if (head === 'dukungan') {
    return second
      ? resolveRouteRedirect({ view: 'dukungan', ticketRef: second }, role)
      : resolveRouteRedirect({ view: 'dukungan' }, role);
  }
  if (head === 'pengguna') {
    const rawTab = params.get('tab');
    const tab = rawTab === 'roster' ? 'roster' : rawTab === 'directory' ? 'directory' : undefined;
    return second
      ? resolveRouteRedirect({ view: 'admin_user', userId: second }, role)
      : resolveRouteRedirect(tab ? { view: 'pengguna', tab } : { view: 'pengguna' }, role);
  }
  if (head === 'academic-calendar' || head === 'academic_calendar' || head === 'kalender-akademik') {
    const rawTab = params.get('tab');
    const tab =
      rawTab === 'calendar'
        ? 'calendar'
        : rawTab === 'events'
        ? 'events'
        : rawTab === 'terms'
        ? 'terms'
        : undefined;
    return resolveRouteRedirect(
      tab ? { view: 'academic_calendar', tab } : { view: 'academic_calendar' },
      role
    );
  }
  if (head === 'ai-providers' || head === 'ai_providers') {
    return resolveRouteRedirect({ view: 'ai_providers' }, role);
  }
  if (head === 'galat') {
    const rawPreset = params.get('preset');
    const preset = rawPreset === '24h' || rawPreset === 'ai' ? rawPreset : undefined;
    return resolveRouteRedirect(
      {
        view: 'galat',
        ...(second ? { errorId: second } : {}),
        ...(preset ? { preset } : {}),
      },
      role
    );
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
    const rawTab = params.get('tab');
    const tab = rawTab === 'riset' ? 'riset' : rawTab === 'latihan' ? 'latihan' : 'analitik';
    return resolveRouteRedirect({ view: 'wawasan', tab }, role);
  }
  if (head === 'ai' || head === 'ai_hub' || head === 'assistant' || head === 'asisten') {
    return resolveRouteRedirect(
      second ? { view: 'asisten', courseId: second } : { view: 'asisten' },
      role
    );
  }
  if (head === 'latihan') {
    return resolveRouteRedirect(second ? { view: 'latihan', courseId: second } : { view: 'latihan' }, role);
  }
  if (head === 'practice') {
    return resolveRouteRedirect({ view: 'practice', courseId: second }, role);
  }
  if (head === 'pemberitahuan' || head === 'notifications') {
    return resolveRouteRedirect({ view: 'pemberitahuan' }, role);
  }
  if (head === 'settings' || head === 'pengaturan') {
    const rawSection = second ?? params.get('section') ?? undefined;
    const section: SettingsSection | undefined =
      rawSection === 'profile' ||
      rawSection === 'security' ||
      rawSection === 'sessions' ||
      rawSection === 'notifications'
        ? rawSection
        : undefined;
    return resolveRouteRedirect(section ? { view: 'settings', section } : { view: 'settings' }, role);
  }
  if (head === 'help' || head === 'bantuan') {
    return resolveRouteRedirect({ view: 'help' }, role);
  }
  if (head === 'audit' || head === 'log') {
    return resolveRouteRedirect({ view: 'audit' }, role);
  }

  return null;
}
