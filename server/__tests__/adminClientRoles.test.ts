import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCourseTabs,
  getMobileNavItems,
  getPrimaryNavItems,
  getSidebarSections,
  getUserMenuItems,
  resolveCourseTab,
  resolvePathDeepLink,
  resolveRouteRedirect,
} from '../../src/shared/navigation.ts';
import { createMockApi } from '../../src/data/api/mock/index.ts';

test('admin sidebar, mobile nav, user menu, and course tabs match P1.4 spec', () => {
  const sections = getSidebarSections('admin');
  assert.deepEqual(
    sections.map((s) => ({
      label: s.label ?? null,
      collapsible: Boolean(s.collapsible),
      items: s.items.map((i) => i.label),
    })),
    [
      { label: null, collapsible: false, items: ['Beranda'] },
      { label: 'Operasional', collapsible: true, items: ['Dukungan', 'Pengguna'] },
      {
        label: 'Sistem',
        collapsible: true,
        items: ['AI & Penyedia', 'Audit', 'Galat', 'Pengaturan'],
      },
    ]
  );

  assert.deepEqual(
    getMobileNavItems('admin').map((i) => i.label),
    ['Beranda', 'Dukungan', 'Pengguna', 'Audit']
  );
  assert.deepEqual(
    getPrimaryNavItems('admin').map((i) => i.label),
    ['Beranda', 'Dukungan', 'Pengguna', 'Audit']
  );
  assert.deepEqual(
    getUserMenuItems('admin').map((i) => i.label),
    ['Pengaturan', 'Log Audit Global', 'Bantuan']
  );
  assert.deepEqual(getCourseTabs('admin'), []);
  assert.equal(resolveCourseTab('mahasiswa', 'admin'), 'ringkasan');
  assert.equal(resolveCourseTab('audit', 'admin'), 'ringkasan');

  const lecturerItems = getSidebarSections('dosen').flatMap((s) => s.items.map((i) => i.id));
  assert.equal(lecturerItems.includes('dukungan'), false);
  assert.equal(lecturerItems.includes('pengguna'), false);
  assert.equal(lecturerItems.includes('ai_providers'), false);
  assert.equal(lecturerItems.includes('galat'), false);
  assert.equal(lecturerItems.includes('audit'), false);
  assert.equal((lecturerItems as string[]).includes('inbox'), false);
});

test('three-way route redirects and deep links isolate admin, dosen, and mahasiswa cleanly', () => {
  const adminAllowed = ['beranda', 'dukungan', 'pengguna', 'ai_providers', 'galat', 'audit', 'settings', 'help'] as const;
  for (const view of adminAllowed) {
    assert.deepEqual(resolveRouteRedirect({ view }, 'admin').route, { view });
  }

  const adminOnly = ['dukungan', 'pengguna', 'ai_providers', 'galat', 'audit'] as const;
  for (const view of adminOnly) {
    assert.deepEqual(resolveRouteRedirect({ view }, 'dosen').route, { view: 'beranda' });
    assert.deepEqual(resolveRouteRedirect({ view }, 'mahasiswa').route, { view: 'beranda' });
  }

  const academicViews = [
    { view: 'kelas' as const },
    { view: 'course' as const, courseId: 'crs-data', tab: 'ringkasan' as const },
    { view: 'tugas' as const },
    { view: 'assignment' as const, courseId: 'crs-data', assignmentId: 'asg-1' },
    { view: 'berkas' as const },
    { view: 'latihan' as const },
    { view: 'live_class' as const, courseId: 'crs-data', sessionId: 'live-1' },
    { view: 'wawasan' as const },
    { view: 'builder' as const, courseId: 'crs-data' },
  ];
  for (const route of academicViews) {
    const res = resolveRouteRedirect(route, 'admin');
    assert.deepEqual(res.route, { view: 'beranda' });
    assert.equal(res.openAssistantPanel, false);
  }

  // Legacy redirects for admin never fall back to student routes
  assert.deepEqual(resolveRouteRedirect({ view: 'support' }, 'admin').route, { view: 'dukungan' });
  assert.deepEqual(resolveRouteRedirect({ view: 'inbox' }, 'admin').route, { view: 'dukungan' });
  assert.deepEqual(resolveRouteRedirect({ view: 'ai_hub' }, 'admin').route, { view: 'ai_providers' });
  assert.deepEqual(resolveRouteRedirect({ view: 'practice' }, 'admin').route, { view: 'beranda' });
  assert.deepEqual(resolveRouteRedirect({ view: 'grading' }, 'admin').route, { view: 'beranda' });

  // Deep links
  assert.deepEqual(resolvePathDeepLink('/pengguna', '', 'admin')?.route, { view: 'pengguna' });
  assert.deepEqual(resolvePathDeepLink('/ai-providers', '', 'admin')?.route, { view: 'ai_providers' });
  assert.deepEqual(resolvePathDeepLink('/galat', '', 'admin')?.route, { view: 'galat' });
  assert.deepEqual(resolvePathDeepLink('/dukungan', '', 'dosen')?.route, { view: 'beranda' });
  assert.deepEqual(resolvePathDeepLink('/audit', '', 'dosen')?.route, { view: 'beranda' });
  assert.deepEqual(resolvePathDeepLink('/courses/crs-data/audit', '', 'dosen')?.route, {
    view: 'course',
    courseId: 'crs-data',
    tab: 'audit',
    openLessonId: undefined,
    qaFocus: undefined,
  });
  assert.deepEqual(resolvePathDeepLink('/courses/crs-data/audit', '', 'mahasiswa')?.route, {
    view: 'course',
    courseId: 'crs-data',
    tab: 'ringkasan',
    openLessonId: undefined,
    qaFocus: undefined,
  });
  assert.deepEqual(resolvePathDeepLink('/courses/crs-data/audit', '', 'admin')?.route, {
    view: 'beranda',
  });
});

test('mock API enforces P1.4 three-role isolation across admin, dosen, and mahasiswa', async () => {
  const api = createMockApi({ latencyRangeMs: [0, 0], initialSignedIn: false });

  // 1. Admin session
  const adminLogin = await api.auth.login('admin@larasv2.test', 'AdminPass123!', 'req-login-admin');
  assert.equal(adminLogin.ok, true);
  if (adminLogin.ok) {
    assert.equal(adminLogin.data.user.role, 'admin');
  }

  const adminWorkspace = await api.courses.getWorkspace();
  assert.equal(adminWorkspace.ok, true);
  if (adminWorkspace.ok) {
    assert.deepEqual(adminWorkspace.data.courses, []);
    assert.deepEqual(adminWorkspace.data.assignments, []);
    assert.deepEqual(adminWorkspace.data.submissions, []);
    assert.deepEqual(adminWorkspace.data.students, []);
  }

  const adminCourseList = await api.courses.list({});
  assert.equal(adminCourseList.ok, true);
  if (adminCourseList.ok) {
    assert.deepEqual(adminCourseList.data.items, []);
  }

  const adminStudents = await api.courses.listStudents('data-101');
  assert.equal(adminStudents.ok, false);
  if (!adminStudents.ok) assert.equal(adminStudents.error.status, 403);

  const adminCourseAudit = await api.audit.listForCourse('data-101', {});
  assert.equal(adminCourseAudit.ok, false);
  if (!adminCourseAudit.ok) assert.equal(adminCourseAudit.error.status, 403);

  const adminAudit = await api.audit.list({});
  assert.equal(adminAudit.ok, true);
  if (adminAudit.ok) {
    assert.ok(adminAudit.data.logs.some((entry) => entry.actorRole === 'admin'));
  }

  const adminRosterUsers = await api.roster.listUsers();
  assert.equal(adminRosterUsers.ok, true);

  const adminAiSettings = await api.ai.getSettings();
  assert.equal(adminAiSettings.ok, true);

  const adminChat = await api.support.listChatThreads({});
  assert.equal(adminChat.ok, false);
  if (!adminChat.ok) assert.equal(adminChat.error.status, 403);

  // 2. Lecturer session
  const dosenLogin = await api.auth.login(
    'elena.rostova@larasv2.test',
    'LecturerPass123!',
    'req-login-dosen'
  );
  assert.equal(dosenLogin.ok, true);
  if (dosenLogin.ok) {
    assert.equal(dosenLogin.data.user.role, 'dosen');
  }

  const dosenStudents = await api.courses.listStudents('data-101');
  assert.equal(dosenStudents.ok, true);
  if (dosenStudents.ok) {
    assert.ok(dosenStudents.data.students.length > 0);
  }

  const dosenCourseAudit = await api.audit.listForCourse('data-101', {});
  assert.equal(dosenCourseAudit.ok, true);
  if (dosenCourseAudit.ok) {
    assert.ok(dosenCourseAudit.data.logs.length > 0);
    assert.ok(dosenCourseAudit.data.logs.every((entry) => entry.actorRole !== 'admin'));
  }

  const dosenAiStatus = await api.ai.status();
  assert.equal(dosenAiStatus.ok, true);
  if (dosenAiStatus.ok) {
    assert.equal('providers' in dosenAiStatus.data, false);
    assert.equal(typeof dosenAiStatus.data.configured, 'boolean');
  }

  const dosenGlobalAudit = await api.audit.list({});
  assert.equal(dosenGlobalAudit.ok, false);
  if (!dosenGlobalAudit.ok) assert.equal(dosenGlobalAudit.error.status, 403);

  const dosenRosterUsers = await api.roster.listUsers();
  assert.equal(dosenRosterUsers.ok, false);
  if (!dosenRosterUsers.ok) assert.equal(dosenRosterUsers.error.status, 403);

  const dosenSupportInbox = await api.support.listInbox({});
  assert.equal(dosenSupportInbox.ok, false);
  if (!dosenSupportInbox.ok) assert.equal(dosenSupportInbox.error.status, 403);

  const dosenAiSettings = await api.ai.getSettings();
  assert.equal(dosenAiSettings.ok, false);
  if (!dosenAiSettings.ok) assert.equal(dosenAiSettings.error.status, 403);

  const dosenChatReset = await api.support.sendChatResetLink('chat-1', false, 'req-chat-reset');
  assert.equal(dosenChatReset.ok, false);
  if (!dosenChatReset.ok) assert.equal(dosenChatReset.error.status, 403);

  // 3. Student session
  const stuLogin = await api.auth.login('230610042', 'StudentPass123!', 'req-login-student');
  assert.equal(stuLogin.ok, true);
  if (stuLogin.ok) {
    assert.equal(stuLogin.data.user.role, 'mahasiswa');
  }

  const stuCourseStudents = await api.courses.listStudents('data-101');
  assert.equal(stuCourseStudents.ok, false);
  if (!stuCourseStudents.ok) assert.equal(stuCourseStudents.error.status, 403);

  const stuCourseAudit = await api.audit.listForCourse('data-101', {});
  assert.equal(stuCourseAudit.ok, false);
  if (!stuCourseAudit.ok) assert.equal(stuCourseAudit.error.status, 403);

  const stuAiStatus = await api.ai.status();
  assert.equal(stuAiStatus.ok, false);
  if (!stuAiStatus.ok) assert.equal(stuAiStatus.error.status, 403);

  // Public bootstrap refuses 'admin' role
  const badBootstrap = await api.auth.bootstrap('StrongPass123!', 'admin', 'req-bad-bootstrap');
  assert.equal(badBootstrap.ok, false);
});
