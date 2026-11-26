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
  getUserMenuItems,
  resolveCourseTab,
  resolvePathDeepLink,
  resolveRouteRedirect,
} from '../../src/shared/navigation.ts';

test('dosen primary and mobile nav items match simplified navigation order', () => {
  const desktop = getPrimaryNavItems('dosen');
  const mobile = getMobileNavItems('dosen');
  assert.deepEqual(
    desktop.map((item) => item.label),
    ['Beranda', 'Kelas', 'Tugas', 'Berkas']
  );
  assert.deepEqual(
    mobile.map((item) => item.label),
    ['Beranda', 'Kelas', 'Tugas', 'Berkas']
  );
  assert.deepEqual(getHeaderUtilities('dosen'), {
    showInbox: true,
    showAssistantPanel: true,
  });
  assert.deepEqual(
    getUserMenuItems('dosen').map((item) => item.label),
    ['Wawasan', 'Pengaturan', 'Bantuan', 'Log Aktivitas']
  );
});

test('mahasiswa primary and mobile nav items match spec and hide Inbox and Asisten', () => {
  const desktop = getPrimaryNavItems('mahasiswa');
  const mobile = getMobileNavItems('mahasiswa');
  assert.deepEqual(
    desktop.map((item) => item.label),
    ['Beranda', 'Kelas', 'Tugas', 'Latihan']
  );
  assert.deepEqual(
    mobile.map((item) => item.label),
    ['Beranda', 'Kelas', 'Tugas', 'Latihan']
  );
  assert.deepEqual(getHeaderUtilities('mahasiswa'), {
    showInbox: false,
    showAssistantPanel: false,
  });
  assert.deepEqual(
    getUserMenuItems('mahasiswa').map((item) => item.label),
    ['Pengaturan', 'Bantuan']
  );
});

test('course tabs reflect role permissions and simplified tab set', () => {
  assert.deepEqual(
    getCourseTabs('dosen').map((t) => t.label),
    ['Ringkasan', 'Jadwal', 'Mahasiswa', 'Berkas', 'Nilai']
  );
  assert.deepEqual(
    getCourseTabs('mahasiswa').map((t) => t.label),
    ['Ringkasan', 'Jadwal', 'Berkas', 'Nilai']
  );
  assert.equal(resolveCourseTab('overview', 'dosen'), 'ringkasan');
  assert.equal(resolveCourseTab('live', 'mahasiswa'), 'jadwal');
  assert.equal(resolveCourseTab('roster', 'dosen'), 'mahasiswa');
  assert.equal(resolveCourseTab('roster', 'mahasiswa'), 'ringkasan');
  assert.equal(resolveCourseTab('files', 'dosen'), 'berkas');
  assert.equal(resolveCourseTab('grades', 'mahasiswa'), 'nilai');
  assert.equal(COURSE_TAB_REDIRECT_MAP.qa, 'ringkasan');
});

test('legacy route redirect map resolves old routes for dosen and mahasiswa', () => {
  assert.ok(ROUTE_REDIRECT_MAP.calendar);
  assert.deepEqual(resolveRouteRedirect({ view: 'home' }, 'dosen').route, { view: 'beranda' });
  assert.deepEqual(resolveRouteRedirect({ view: 'courses' }, 'dosen').route, { view: 'kelas' });
  assert.deepEqual(resolveRouteRedirect({ view: 'calendar' }, 'dosen').route, {
    view: 'kelas',
    showCalendar: true,
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'calendar', courseId: 'data-101' }, 'dosen').route, {
    view: 'course',
    courseId: 'data-101',
    tab: 'jadwal',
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
  assert.deepEqual(resolveRouteRedirect({ view: 'support' }, 'dosen').route, { view: 'inbox' });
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
  assert.deepEqual(aiDosen.route, { view: 'beranda' });
  assert.equal(aiDosen.openAssistantPanel, true);

  const aiStudent = resolveRouteRedirect({ view: 'ai_hub' }, 'mahasiswa');
  assert.deepEqual(aiStudent.route, { view: 'latihan' });
  assert.equal(aiStudent.openAssistantPanel, false);

  assert.deepEqual(
    resolveRouteRedirect({ view: 'course', courseId: 'data-101', tab: 'assignments' }, 'dosen').route,
    { view: 'tugas', tab: 'semua', courseId: 'data-101' }
  );
  assert.deepEqual(
    resolveRouteRedirect({ view: 'course', courseId: 'data-101', tab: 'qa' }, 'mahasiswa').route,
    {
      view: 'course',
      courseId: 'data-101',
      tab: 'ringkasan',
      openLessonId: undefined,
      qaFocus: true,
    }
  );
});

test('deep link path parser redirects legacy URLs and respects roles', () => {
  assert.deepEqual(resolvePathDeepLink('/calendar', '', 'dosen')?.route, {
    view: 'kelas',
    showCalendar: true,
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
    tab: 'ringkasan',
    openLessonId: undefined,
    qaFocus: undefined,
  });
  const aiLink = resolvePathDeepLink('/assistant', '', 'dosen');
  assert.equal(aiLink?.openAssistantPanel, true);
  assert.deepEqual(aiLink?.route, { view: 'beranda' });
});

test('unavoidable academic terms have plain-Indonesian explanations without em dashes', () => {
  for (const key of ['RPS', 'CPL', 'CPMK'] as const) {
    assert.ok(TERM_EXPLANATIONS[key].length > 10);
    assert.equal(TERM_EXPLANATIONS[key].includes('—'), false);
  }
});
