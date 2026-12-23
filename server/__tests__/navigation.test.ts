import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COURSE_TAB_REDIRECT_MAP,
  ROUTE_REDIRECT_MAP,
  TERM_EXPLANATIONS,
  getCourseTabs,
  getHeaderUtilities,
  getMobileNavItems,
  getPrimaryNavItems,
  getSidebarSections,
  getUserMenuItems,
  resolveCourseTab,
  resolvePathDeepLink,
  resolveRouteRedirect,
} from '../../src/shared/navigation.ts';

test('dosen sidebar sections, mobile nav, header utilities, and user menu match grouped sidebar spec', () => {
  const sections = getSidebarSections('dosen');
  assert.deepEqual(
    sections.map((s) => ({
      label: s.label ?? null,
      items: s.items.map((i) => i.label),
    })),
    [
      { label: null, items: ['Beranda'] },
      { label: 'Mengajar', items: ['Mata Kuliah', 'Jadwal', 'Tugas', 'Nilai'] },
      { label: 'Sumber', items: ['File', 'Asisten'] },
      { label: 'Ringkasan', items: ['Statistik'] },
    ]
  );

  const mobile = getMobileNavItems('dosen');
  assert.deepEqual(
    mobile.map((item) => item.label),
    ['Beranda', 'Mata Kuliah', 'Tugas', 'File']
  );
  assert.deepEqual(
    getPrimaryNavItems('dosen').map((item) => item.label),
    ['Beranda', 'Mata Kuliah', 'Tugas', 'File']
  );
  assert.deepEqual(getHeaderUtilities('dosen'), {
    showInbox: false,
    showAssistantPanel: false,
    showSearch: true,
    showThemeToggle: true,
  });
  assert.deepEqual(
    getUserMenuItems('dosen').map((item) => item.label),
    ['Pengaturan', 'Bantuan']
  );
});

test('mahasiswa sidebar sections respect student assistant flag and hide lecturer-only entries', () => {
  const withAssistant = getSidebarSections('mahasiswa', { studentAssistantEnabled: true, studentHasFiles: true });
  assert.deepEqual(
    withAssistant.map((s) => ({
      label: s.label ?? null,
      items: s.items.map((i) => i.label),
    })),
    [
      { label: null, items: ['Beranda'] },
      { label: 'Belajar', items: ['Mata Kuliah', 'Jadwal', 'Tugas', 'Latihan', 'File'] },
      { label: null, items: ['Asisten'] },
    ]
  );

  const withoutAssistant = getSidebarSections('mahasiswa', { studentAssistantEnabled: false });
  assert.deepEqual(
    withoutAssistant.map((s) => ({
      label: s.label ?? null,
      items: s.items.map((i) => i.label),
    })),
    [
      { label: null, items: ['Beranda'] },
      { label: 'Belajar', items: ['Mata Kuliah', 'Jadwal', 'Tugas', 'Latihan'] },
    ]
  );

  const allLabels = withAssistant.flatMap((s) => s.items.map((i) => i.label));
  assert.equal(allLabels.includes('Inbox'), false);
  assert.equal(allLabels.includes('Analitik'), false);
  assert.equal(allLabels.includes('Research'), false);

  const mobile = getMobileNavItems('mahasiswa');
  assert.deepEqual(
    mobile.map((item) => item.label),
    ['Beranda', 'Mata Kuliah', 'Tugas', 'Latihan']
  );
  assert.deepEqual(getHeaderUtilities('mahasiswa'), {
    showInbox: false,
    showAssistantPanel: false,
    showSearch: true,
    showThemeToggle: true,
  });
  assert.deepEqual(
    getUserMenuItems('mahasiswa').map((item) => item.label),
    ['Notifikasi', 'Pengaturan', 'Bantuan']
  );
});

test('course tabs reflect role permissions and flattened single-row tab set', () => {
  const dosenTabs = getCourseTabs('dosen');
  const studentTabs = getCourseTabs('mahasiswa', { studentHasFiles: true });
  assert.equal(dosenTabs.length, 7);
  assert.equal(studentTabs.length, 5);
  assert.deepEqual(
    dosenTabs.map((t) => t.label),
    ['Materi', 'Tugas', 'Tanya Jawab', 'Mahasiswa', 'File', 'Nilai', 'Aktivitas']
  );
  assert.deepEqual(
    studentTabs.map((t) => t.label),
    ['Materi', 'Tugas', 'Tanya Jawab', 'File', 'Nilai']
  );
  assert.equal(resolveCourseTab('ringkasan', 'dosen'), 'materi');
  assert.equal(resolveCourseTab('overview', 'dosen'), 'materi');
  assert.equal(resolveCourseTab('assignments', 'mahasiswa'), 'tugas');
  assert.equal(resolveCourseTab('jadwal', 'dosen'), 'materi');
  assert.equal(resolveCourseTab('jadwal', 'mahasiswa'), 'materi');
  assert.equal(resolveCourseTab('live', 'mahasiswa'), 'materi');
  assert.equal(resolveCourseTab('calendar', 'dosen'), 'materi');
  assert.equal(resolveCourseTab('calendar', 'mahasiswa'), 'materi');
  assert.equal(resolveCourseTab('qa', 'mahasiswa'), 'diskusi');
  assert.equal(resolveCourseTab('roster', 'dosen'), 'mahasiswa');
  assert.equal(resolveCourseTab('roster', 'mahasiswa'), 'materi');
  assert.equal(resolveCourseTab('files', 'dosen'), 'berkas');
  assert.equal(resolveCourseTab('grades', 'mahasiswa'), 'nilai');
  assert.equal(resolveCourseTab('audit', 'dosen'), 'audit');
  assert.equal(resolveCourseTab('aktivitas', 'dosen'), 'audit');
  assert.equal(resolveCourseTab('audit', 'mahasiswa'), 'materi');
  assert.equal(COURSE_TAB_REDIRECT_MAP.qa, 'diskusi');
  assert.equal(COURSE_TAB_REDIRECT_MAP.ringkasan, 'materi');
  assert.equal(COURSE_TAB_REDIRECT_MAP.jadwal, 'materi');
  assert.equal(COURSE_TAB_REDIRECT_MAP.live, 'materi');
  assert.equal(COURSE_TAB_REDIRECT_MAP.calendar, 'materi');
});

test('legacy route redirect map resolves old routes for dosen and mahasiswa', () => {
  assert.equal(ROUTE_REDIRECT_MAP.calendar, 'jadwal');
  assert.deepEqual(resolveRouteRedirect({ view: 'home' }, 'dosen').route, { view: 'beranda' });
  assert.deepEqual(resolveRouteRedirect({ view: 'courses' }, 'dosen').route, { view: 'kelas' });
  assert.deepEqual(resolveRouteRedirect({ view: 'calendar' }, 'dosen').route, {
    view: 'jadwal',
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'calendar' }, 'mahasiswa').route, {
    view: 'jadwal',
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'calendar' }, 'admin').route, {
    view: 'beranda',
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'jadwal' }, 'dosen').route, {
    view: 'jadwal',
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'jadwal', courseId: 'data-101' }, 'mahasiswa').route, {
    view: 'jadwal',
    courseId: 'data-101',
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'calendar', courseId: 'data-101' }, 'dosen').route, {
    view: 'course',
    courseId: 'data-101',
    tab: 'materi',
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'grading', courseId: 'data-101' }, 'dosen').route, {
    view: 'tugas',
    tab: 'perlu_dinilai',
    courseId: 'data-101',
    assignmentId: undefined,
    submissionId: undefined,
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'grading' }, 'mahasiswa').route, {
    view: 'tugas',
    courseId: undefined,
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'grades' }, 'mahasiswa').route, {
    view: 'tugas',
    tab: 'semua',
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'grades', courseId: 'data-101' }, 'mahasiswa').route, {
    view: 'course',
    courseId: 'data-101',
    tab: 'nilai',
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'files' }, 'dosen').route, {
    view: 'berkas',
    courseId: undefined,
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'support' }, 'admin').route, { view: 'dukungan' });
  assert.deepEqual(resolveRouteRedirect({ view: 'support' }, 'dosen').route, { view: 'beranda' });
  assert.deepEqual(resolveRouteRedirect({ view: 'support' }, 'mahasiswa').route, { view: 'beranda' });
  assert.deepEqual(resolveRouteRedirect({ view: 'analytics' }, 'dosen').route, {
    view: 'wawasan',
    tab: 'analitik',
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'research' }, 'dosen').route, {
    view: 'wawasan',
    tab: 'riset',
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'analytics' }, 'mahasiswa').route, { view: 'beranda' });

  const aiDosen = resolveRouteRedirect({ view: 'ai_hub' }, 'dosen');
  assert.deepEqual(aiDosen.route, { view: 'asisten' });
  assert.equal(aiDosen.openAssistantPanel, false);

  const aiStudent = resolveRouteRedirect({ view: 'ai_hub' }, 'mahasiswa');
  assert.deepEqual(aiStudent.route, { view: 'latihan' });
  assert.equal(aiStudent.openAssistantPanel, false);

  assert.deepEqual(
    resolveRouteRedirect({ view: 'course', courseId: 'data-101', tab: 'assignments' }, 'dosen').route,
    {
      view: 'course',
      courseId: 'data-101',
      tab: 'tugas',
      qaFocus: undefined,
    }
  );
  assert.deepEqual(
    resolveRouteRedirect({ view: 'course', courseId: 'data-101', tab: 'qa' }, 'mahasiswa').route,
    {
      view: 'course',
      courseId: 'data-101',
      tab: 'diskusi',
      qaFocus: undefined,
    }
  );
  assert.deepEqual(
    resolveRouteRedirect({ view: 'course', courseId: 'data-101', tab: 'ringkasan' }, 'mahasiswa').route,
    {
      view: 'course',
      courseId: 'data-101',
      tab: 'materi',
      qaFocus: undefined,
    }
  );
  assert.deepEqual(
    resolveRouteRedirect({ view: 'course', courseId: 'data-101', tab: 'jadwal' }, 'dosen').route,
    {
      view: 'course',
      courseId: 'data-101',
      tab: 'materi',
      qaFocus: undefined,
    }
  );
  assert.deepEqual(
    resolveRouteRedirect({ view: 'course', courseId: 'data-101', tab: 'live' }, 'mahasiswa').route,
    {
      view: 'course',
      courseId: 'data-101',
      tab: 'materi',
      qaFocus: undefined,
    }
  );
  assert.deepEqual(
    resolveRouteRedirect({ view: 'course', courseId: 'data-101', tab: 'calendar' }, 'dosen').route,
    {
      view: 'course',
      courseId: 'data-101',
      tab: 'materi',
      qaFocus: undefined,
    }
  );
});

test('deep link path parser redirects legacy URLs and respects roles', () => {
  assert.deepEqual(resolvePathDeepLink('/calendar', '', 'dosen')?.route, {
    view: 'jadwal',
  });
  assert.deepEqual(resolvePathDeepLink('/jadwal', '', 'mahasiswa')?.route, {
    view: 'jadwal',
  });
  assert.deepEqual(resolvePathDeepLink('/jadwal', '?courseId=data-101', 'dosen')?.route, {
    view: 'jadwal',
    courseId: 'data-101',
  });
  assert.deepEqual(resolvePathDeepLink('/jadwal', '', 'admin')?.route, {
    view: 'beranda',
  });
  assert.deepEqual(resolvePathDeepLink('/jadwal/data-101', '', 'dosen')?.route, {
    view: 'course',
    courseId: 'data-101',
    tab: 'materi',
    qaFocus: undefined,
  });
  assert.deepEqual(resolvePathDeepLink('/courses/data-101/jadwal', '', 'dosen')?.route, {
    view: 'course',
    courseId: 'data-101',
    tab: 'materi',
    qaFocus: undefined,
  });
  assert.deepEqual(resolvePathDeepLink('/kelas/data-101/jadwal', '', 'mahasiswa')?.route, {
    view: 'course',
    courseId: 'data-101',
    tab: 'materi',
    qaFocus: undefined,
  });
  assert.deepEqual(resolvePathDeepLink('/grading', '', 'dosen')?.route, {
    view: 'tugas',
    tab: 'perlu_dinilai',
    courseId: undefined,
    assignmentId: undefined,
    submissionId: undefined,
  });
  assert.deepEqual(resolvePathDeepLink('/research', '', 'dosen')?.route, {
    view: 'wawasan',
    tab: 'riset',
  });
  assert.deepEqual(resolvePathDeepLink('/courses/data-101/roster', '', 'mahasiswa')?.route, {
    view: 'course',
    courseId: 'data-101',
    tab: 'materi',
    qaFocus: undefined,
  });
  const aiLink = resolvePathDeepLink('/assistant', '', 'dosen');
  assert.equal(aiLink?.openAssistantPanel, false);
  assert.deepEqual(aiLink?.route, { view: 'asisten' });

  // New tab/sub-tab/action deep links
  assert.deepEqual(resolvePathDeepLink('/wawasan', '?tab=latihan', 'dosen')?.route, {
    view: 'wawasan',
    tab: 'latihan',
  });
  assert.deepEqual(
    resolvePathDeepLink('/kelas/data-101/mahasiswa', '?sub=attendance', 'dosen')?.route,
    {
      view: 'course',
      courseId: 'data-101',
      tab: 'mahasiswa',
      qaFocus: undefined,
      rosterSubTab: 'attendance',
    }
  );
  assert.deepEqual(
    resolvePathDeepLink('/kelas/data-101/mahasiswa', '?sub=attendance', 'mahasiswa')?.route,
    {
      view: 'course',
      courseId: 'data-101',
      tab: 'materi',
      qaFocus: undefined,
    }
  );
  assert.deepEqual(resolvePathDeepLink('/tugas', '?action=create', 'dosen')?.route, {
    view: 'tugas',
    tab: 'semua',
    action: 'create',
  });
  assert.deepEqual(resolvePathDeepLink('/admin/pengguna', '?tab=roster', 'admin')?.route, {
    view: 'pengguna',
    tab: 'roster',
  });
  assert.deepEqual(resolvePathDeepLink('/admin/academic-calendar', '?tab=events', 'admin')?.route, {
    view: 'academic_calendar',
    tab: 'events',
  });
});

test('unavoidable academic terms have plain-Indonesian explanations without em dashes', () => {
  for (const key of ['RPS', 'CPL', 'CPMK'] as const) {
    assert.ok(TERM_EXPLANATIONS[key].length > 10);
    assert.equal(TERM_EXPLANATIONS[key].includes('—'), false);
  }
});
