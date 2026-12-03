import test from 'node:test';
import assert from 'node:assert/strict';
import { describeRouteForBack } from '../../src/shared/backLabel.ts';
import {
  liveAttemptStudioRoute,
  resolvePathDeepLink,
  resolveRouteRedirect,
  type ActiveRoute,
  type CourseTab,
  type NavUserRole,
  type SettingsSection,
} from '../../src/shared/navigation.ts';
import {
  canGoBackInHistory,
  createHistoryState,
  createScrollPositionStore,
  getCurrentEntry,
  getPreviousRoute,
  isLarasHistoryState,
  isSameRoute,
  markHistoryEntryBrowserBacked,
  parseRoutePath,
  popHistory,
  pushOrReplaceHistory,
  resetHistory,
  resolveBack,
  resolvePopTarget,
  resolvePenilaianReturnRoute,
  routeToPath,
  shouldReplace,
  syncHistoryToPop,
} from '../../src/shared/navigationHistory.ts';

function assertRoundTrip(route: ActiveRoute, role: NavUserRole, label?: string) {
  const path = routeToPath(route);
  assert.ok(path.startsWith('/'), `routeToPath must return leading-slash path for ${label ?? route.view}: got ${path}`);
  const parsed = parseRoutePath(path, role);
  assert.ok(parsed, `parseRoutePath must resolve ${path} for role=${role} (${label ?? route.view})`);
  const expected = resolveRouteRedirect(route, role).route;
  assert.equal(
    isSameRoute(parsed.route, expected),
    true,
    `round-trip mismatch for ${label ?? route.view} (${path}): got ${JSON.stringify(parsed.route)}, expected ${JSON.stringify(expected)}`
  );
}

test('live class grading links round-trip the tab, student, and Penilaian filters', () => {
  const penilaian = { view: 'penilaian', courseId: 'course/1', sectionId: 'section A', tab: 'nilai', expanded: true } as const;
  const target = {
    view: 'live_class',
    courseId: penilaian.courseId,
    sessionId: 'live/1',
    tab: 'work',
    studentId: 'student + 1',
    returnTo: routeToPath(penilaian),
  } as const;
  const parsed = parseRoutePath(routeToPath(target), 'dosen');
  assert.deepEqual(parsed?.route, target);
  const returnRoute = resolvePenilaianReturnRoute(target.returnTo, 'dosen');
  assert.ok(returnRoute && isSameRoute(returnRoute, penilaian));
  const courseGrades = { view: 'course', courseId: 'course/1', tab: 'nilai' } as const;
  const courseReturnRoute = resolvePenilaianReturnRoute(routeToPath(courseGrades), 'dosen');
  assert.ok(courseReturnRoute && isSameRoute(courseReturnRoute, courseGrades));

  for (const tab of ['overview', 'attendance', 'materials'] as const) {
    assertRoundTrip({ ...target, tab }, 'dosen');
    assert.equal(isSameRoute(target, { ...target, tab }), false);
  }
  assert.equal(isSameRoute(target, { ...target, studentId: 'student-2' }), false);
  assert.equal(isSameRoute(target, { ...target, returnTo: undefined }), false);
});

test('live class links ignore invalid tabs and reject unsafe return destinations', () => {
  for (const returnTo of ['https://example.com', '//example.com', '/\\example.com', '/\t/example.com']) {
    const query = new URLSearchParams({ tab: 'unknown', studentId: '', returnTo });
    const parsed = parseRoutePath(`/live-class/course-1/live-1?${query}`, 'dosen');
    assert.deepEqual(parsed?.route, { view: 'live_class', courseId: 'course-1', sessionId: 'live-1' });
    assert.equal(resolvePenilaianReturnRoute(returnTo, 'dosen'), null);
  }
  assert.equal(resolvePenilaianReturnRoute('/course/course-1?tab=materi', 'dosen'), null);
  assert.equal(resolvePenilaianReturnRoute('/penilaian?course=course-1', 'mahasiswa'), null);
});

test('studio links round-trip a live attempt and return to the same Penilaian filters', () => {
  const penilaian: ActiveRoute = { view: 'penilaian', courseId: 'course-1', sectionId: 'section-a', tab: 'nilai', expanded: true };
  const route = liveAttemptStudioRoute('course-1', { sessionId: 'session & 01', studentId: 'student+01' }, routeToPath(penilaian));
  assert.equal(route.tab, 'perlu_dinilai');
  assert.deepEqual(route.liveAttempt, { sessionId: 'session & 01', studentId: 'student+01' });
  assertRoundTrip(route, 'dosen');
  const parsed = parseRoutePath(routeToPath(route), 'dosen');
  assert.deepEqual(parsed?.route, route);
  const returnRoute = resolvePenilaianReturnRoute(route.returnTo, 'dosen');
  assert.ok(returnRoute && isSameRoute(returnRoute, penilaian));
  assert.equal(isSameRoute(route, { ...route, liveAttempt: { ...route.liveAttempt, sessionId: 'another' } }), false);
  assert.equal(isSameRoute(route, { ...route, liveAttempt: { ...route.liveAttempt, studentId: 'another' } }), false);
  assert.equal(shouldReplace(penilaian, route), false);
  assert.equal(describeRouteForBack(route, () => ({ code: 'GER1', title: 'German' }), (key) => key), 'GER1 · tugas.gradingStudioTitle');
  assertRoundTrip(route, 'mahasiswa');
  assertRoundTrip(route, 'admin');
});

test('studio links ignore incomplete live targets and unsafe return paths', () => {
  const parseStudio = (query: string) => parseRoutePath(`/tugas/course-1?${query}`, 'dosen')?.route;
  const bareStudio = { view: 'tugas', courseId: 'course-1', tab: 'perlu_dinilai' };
  assert.deepEqual(parseStudio('tab=perlu_dinilai&liveSessionId=one'), bareStudio);
  assert.deepEqual(parseStudio('tab=perlu_dinilai&studentId=two'), bareStudio);
  assert.deepEqual(parseStudio('tab=semua&liveSessionId=one&studentId=two'), { ...bareStudio, tab: 'semua' });
  assert.deepEqual(parseStudio('tab=perlu_dinilai&liveSessionId=one&studentId=two&returnTo=%2F%2Fevil.example'), {
    ...bareStudio, liveAttempt: { sessionId: 'one', studentId: 'two' },
  });
});

test('routeToPath round-trips every ActiveRoute view for matching roles', () => {
  // Auth / login
  assertRoundTrip({ view: 'login' }, 'mahasiswa', 'login');
  assertRoundTrip({ view: 'login', resetToken: 'tok-abc-123' }, 'mahasiswa', 'login with resetToken');

  // Shared top-level views
  assertRoundTrip({ view: 'beranda' }, 'dosen', 'beranda dosen');
  assertRoundTrip({ view: 'beranda' }, 'mahasiswa', 'beranda mahasiswa');
  assertRoundTrip({ view: 'beranda' }, 'admin', 'beranda admin');
  assertRoundTrip({ view: 'help' }, 'dosen', 'help');
  assertRoundTrip({ view: 'kelas' }, 'dosen', 'kelas');
  assertRoundTrip({ view: 'kelas' }, 'mahasiswa', 'kelas mahasiswa');
  assert.deepEqual(
    resolveRouteRedirect({ view: 'kelas', showCalendar: true }, 'dosen').route,
    { view: 'jadwal' }
  );
  assert.deepEqual(parseRoutePath('/kelas?calendar=1', 'dosen')?.route, { view: 'jadwal' });

  // Jadwal
  assertRoundTrip({ view: 'jadwal' }, 'dosen', 'jadwal');
  assertRoundTrip({ view: 'jadwal', courseId: 'crs-101' }, 'mahasiswa', 'jadwal with courseId');

  // Course tabs (all dosen tabs + encoded courseId)
  const dosenTabs: CourseTab[] = [
    'materi',
    'tugas',
    'diskusi',
    'mahasiswa',
    'berkas',
    'nilai',
    'audit',
  ];
  for (const tab of dosenTabs) {
    assertRoundTrip({ view: 'course', courseId: 'crs-german-1', tab }, 'dosen', `course tab=${tab}`);
  }
  assertRoundTrip(
    { view: 'course', courseId: 'crs-german-1', tab: 'mahasiswa', rosterSubTab: 'attendance' },
    'dosen',
    'course mahasiswa rosterSubTab=attendance'
  );
  assertRoundTrip(
    { view: 'course', courseId: 'crs-german-1', tab: 'mahasiswa', rosterSubTab: 'enrollment' },
    'dosen',
    'course mahasiswa rosterSubTab=enrollment'
  );
  assertRoundTrip(
    { view: 'lesson', courseId: 'crs-german-1', lessonId: 'les-42' },
    'mahasiswa',
    'dedicated lesson page'
  );
  assertRoundTrip(
    { view: 'lesson', courseId: 'crs/special 1', lessonId: 'les 1/2' },
    'dosen',
    'lesson page with characters needing encoding'
  );
  assertRoundTrip(
    { view: 'course', courseId: 'crs/special 1', tab: 'tugas' },
    'dosen',
    'course with special characters in courseId'
  );

  // Tugas view with tabs and filters
  assertRoundTrip({ view: 'tugas' }, 'dosen', 'tugas default');
  assertRoundTrip({ view: 'tugas', action: 'create' }, 'dosen', 'tugas action=create');
  assertRoundTrip({ view: 'tugas', tab: 'semua' }, 'mahasiswa', 'tugas semua');
  assertRoundTrip({ view: 'tugas', tab: 'perlu_dinilai' }, 'dosen', 'tugas perlu_dinilai');
  assertRoundTrip({ view: 'tugas', tab: 'nilai', courseId: 'crs-1' }, 'mahasiswa', 'tugas nilai + courseId');
  assertRoundTrip(
    {
      view: 'tugas',
      tab: 'perlu_dinilai',
      courseId: 'crs-1',
      assignmentId: 'asg-9',
      submissionId: 'sub-77',
    },
    'dosen',
    'tugas full grading deep params'
  );
  assertRoundTrip(
    {
      view: 'tugas',
      tab: 'perlu_dinilai',
      courseId: 'crs-1',
      assignmentId: 'asg-9',
      submissionId: 'sub-77',
      returnTo: '/penilaian?course=crs-1&class=sec-a',
    },
    'dosen',
    'tugas full grading deep params with penilaian returnTo'
  );
  const unsafeReturnParsed = parseRoutePath(
    '/tugas/crs-1?tab=perlu_dinilai&assignmentId=asg-9&submissionId=sub-77&returnTo=//evil.example/steal',
    'dosen'
  );
  assert.ok(unsafeReturnParsed && unsafeReturnParsed.route.view === 'tugas');
  assert.equal(unsafeReturnParsed.route.returnTo, undefined);

  // Assignment detail
  assertRoundTrip(
    { view: 'assignment', courseId: 'crs-1', assignmentId: 'asg-1' },
    'mahasiswa',
    'assignment'
  );
  assertRoundTrip(
    { view: 'assignment', courseId: 'crs-1', assignmentId: 'asg-2', viaToken: true },
    'mahasiswa',
    'assignment viaToken'
  );

  // Berkas & Latihan
  assertRoundTrip({ view: 'berkas' }, 'dosen', 'berkas');
  assertRoundTrip({ view: 'berkas', courseId: 'crs-1' }, 'mahasiswa', 'berkas courseId');
  assertRoundTrip({ view: 'latihan' }, 'mahasiswa', 'latihan');
  assertRoundTrip({ view: 'latihan', courseId: 'crs-1' }, 'mahasiswa', 'latihan courseId');

  // Live class
  assertRoundTrip(
    { view: 'live_class', courseId: 'crs-1', sessionId: 'live-88' },
    'dosen',
    'live_class dosen'
  );
  assertRoundTrip(
    { view: 'live_class', courseId: 'crs-1', sessionId: 'live-88' },
    'mahasiswa',
    'live_class mahasiswa'
  );

  // RPS editor (lecturer only)
  assertRoundTrip({ view: 'rps', courseId: 'crs-1' }, 'dosen', 'rps editor');
  assertRoundTrip({ view: 'rps', courseId: 'crs/odd 1' }, 'dosen', 'rps editor with encoded id');

  // Visual Builder (live_class, lesson, assignment targets)
  assertRoundTrip({ view: 'builder', courseId: 'crs-1' }, 'dosen', 'builder courseId only');
  assertRoundTrip(
    { view: 'builder', courseId: 'crs-1', sessionId: 'live-1' },
    'dosen',
    'builder sessionId'
  );
  assertRoundTrip(
    {
      view: 'builder',
      courseId: 'crs-1',
      sessionId: 'live-1',
      targetType: 'live_class',
      targetId: 'live-1',
    },
    'dosen',
    'builder live_class full'
  );
  assertRoundTrip(
    { view: 'builder', courseId: 'crs-1', targetType: 'lesson', targetId: 'les-7' },
    'dosen',
    'builder lesson'
  );
  assertRoundTrip(
    { view: 'builder', courseId: 'crs-1', targetType: 'assignment', targetId: 'asg-5' },
    'dosen',
    'builder assignment'
  );

  // Wawasan
  assertRoundTrip({ view: 'wawasan' }, 'dosen', 'wawasan default');
  assertRoundTrip({ view: 'wawasan', tab: 'analitik' }, 'dosen', 'wawasan analitik');
  assertRoundTrip({ view: 'wawasan', tab: 'latihan' }, 'dosen', 'wawasan latihan');
  assertRoundTrip({ view: 'wawasan', tab: 'riset' }, 'dosen', 'wawasan riset');

  // Settings sections
  assertRoundTrip({ view: 'settings' }, 'mahasiswa', 'settings default');
  const sections: SettingsSection[] = ['profile', 'security', 'sessions'];
  for (const section of sections) {
    assertRoundTrip({ view: 'settings', section }, 'dosen', `settings section=${section}`);
  }

  // Admin views
  assertRoundTrip({ view: 'dukungan' }, 'admin', 'dukungan');
  assertRoundTrip({ view: 'dukungan', ticketRef: 'TIK-204' }, 'admin', 'dukungan ticketRef');
  assertRoundTrip({ view: 'pengguna' }, 'admin', 'pengguna');
  assertRoundTrip({ view: 'pengguna', tab: 'roster' }, 'admin', 'pengguna roster');
  assertRoundTrip({ view: 'admin_user', userId: 'usr-maya' }, 'admin', 'admin_user');
  assertRoundTrip({ view: 'academic_calendar' }, 'admin', 'academic_calendar default');
  assertRoundTrip({ view: 'academic_calendar', tab: 'events' }, 'admin', 'academic_calendar events');
  assertRoundTrip({ view: 'ai_providers' }, 'admin', 'ai_providers');
  assertRoundTrip({ view: 'galat' }, 'admin', 'galat');
  assertRoundTrip({ view: 'galat', errorId: 'err-42' }, 'admin', 'galat errorId');
  assertRoundTrip({ view: 'galat', preset: '24h' }, 'admin', 'galat preset=24h');
  assertRoundTrip({ view: 'galat', preset: 'ai' }, 'admin', 'galat preset=ai');
  assertRoundTrip(
    { view: 'galat', errorId: 'err-42', preset: 'ai' },
    'admin',
    'galat errorId + preset'
  );
  assertRoundTrip({ view: 'audit' }, 'admin', 'audit');
});

test('admin hash deep links remain supported alongside path URLs', () => {
  assert.deepEqual(resolvePathDeepLink('/', '', 'admin', '#/admin/pengguna/stu-1')?.route, {
    view: 'admin_user',
    userId: 'stu-1',
  });
  assert.deepEqual(resolvePathDeepLink('/', '', 'admin', '#/admin/dukungan/TIK-9')?.route, {
    view: 'dukungan',
    ticketRef: 'TIK-9',
  });
  assert.deepEqual(resolvePathDeepLink('/', '', 'admin', '#/admin/galat/err-9')?.route, {
    view: 'galat',
    errorId: 'err-9',
  });
});

test('shouldReplace distinguishes same-course tab switches and identical routes from forward pushes', () => {
  // Tab and sub-tab switches within the SAME course/workspace -> replace
  assert.equal(
    shouldReplace(
      { view: 'course', courseId: 'crs-1', tab: 'materi' },
      { view: 'course', courseId: 'crs-1', tab: 'tugas' }
    ),
    true
  );
  assert.equal(
    shouldReplace(
      { view: 'course', courseId: 'crs-1', tab: 'tugas' },
      { view: 'course', courseId: 'crs-1', tab: 'nilai' }
    ),
    true
  );
  assert.equal(
    shouldReplace(
      { view: 'course', courseId: 'crs-1', tab: 'mahasiswa', rosterSubTab: 'roster' },
      { view: 'course', courseId: 'crs-1', tab: 'mahasiswa', rosterSubTab: 'attendance' }
    ),
    true
  );
  assert.equal(
    shouldReplace({ view: 'wawasan', tab: 'analitik' }, { view: 'wawasan', tab: 'riset' }),
    true
  );
  assert.equal(
    shouldReplace({ view: 'wawasan', tab: 'analitik' }, { view: 'wawasan', tab: 'latihan' }),
    true
  );
  assert.equal(
    shouldReplace({ view: 'pengguna', tab: 'directory' }, { view: 'pengguna', tab: 'roster' }),
    true
  );
  assert.equal(
    shouldReplace(
      { view: 'academic_calendar', tab: 'terms' },
      { view: 'academic_calendar', tab: 'events' }
    ),
    true
  );

  // Navigating to a DIFFERENT course -> push
  assert.equal(
    shouldReplace(
      { view: 'course', courseId: 'crs-1', tab: 'materi' },
      { view: 'course', courseId: 'crs-2', tab: 'materi' }
    ),
    false
  );

  // Same route identity (including default-equivalent optional fields) -> replace
  assert.equal(shouldReplace({ view: 'kelas' }, { view: 'kelas' }), true);
  assert.equal(shouldReplace({ view: 'tugas' }, { view: 'tugas', tab: 'semua' }), true);
  assert.equal(shouldReplace({ view: 'wawasan' }, { view: 'wawasan', tab: 'analitik' }), true);
  assert.equal(shouldReplace({ view: 'settings' }, { view: 'settings', section: 'profile' }), true);

  // Different routes -> push
  assert.equal(
    shouldReplace(
      { view: 'course', courseId: 'crs-1', tab: 'tugas' },
      { view: 'builder', courseId: 'crs-1', targetType: 'assignment', targetId: 'asg-1' }
    ),
    false
  );
  assert.equal(
    shouldReplace({ view: 'kelas' }, { view: 'course', courseId: 'crs-1', tab: 'materi' }),
    false
  );
});

test('Kelas -> course tugas tab -> builder(assignment) -> goBack returns to {view:"course", tab:"tugas"}', () => {
  let stack = createHistoryState({ view: 'kelas' }, 'k0');
  assert.equal(canGoBackInHistory(stack), false);
  assert.equal(getPreviousRoute(stack), undefined);

  // Open course (materi) -> push
  const step1 = pushOrReplaceHistory(
    stack,
    { view: 'course', courseId: 'crs-1', tab: 'materi' },
    { key: 'k1' }
  );
  assert.equal(step1.mode, 'push');
  stack = step1.state;
  assert.equal(stack.entries.length, 2);
  assert.equal(stack.index, 1);

  // Switch to tugas tab within same course -> replace (does NOT add a history entry)
  const step2 = pushOrReplaceHistory(
    stack,
    { view: 'course', courseId: 'crs-1', tab: 'tugas' }
  );
  assert.equal(step2.mode, 'replace');
  stack = step2.state;
  assert.equal(stack.entries.length, 2);
  assert.equal(stack.index, 1);
  assert.deepEqual(getCurrentEntry(stack)?.route, {
    view: 'course',
    courseId: 'crs-1',
    tab: 'tugas',
  });

  // Open visual builder for an assignment -> push
  const step3 = pushOrReplaceHistory(
    stack,
    { view: 'builder', courseId: 'crs-1', targetType: 'assignment', targetId: 'asg-1' },
    { key: 'k2' }
  );
  assert.equal(step3.mode, 'push');
  stack = step3.state;
  assert.equal(stack.entries.length, 3);
  assert.equal(stack.index, 2);
  assert.equal(canGoBackInHistory(stack), true);
  assert.deepEqual(getPreviousRoute(stack), {
    view: 'course',
    courseId: 'crs-1',
    tab: 'tugas',
  });

  // goBack from builder resolves to pop (not fallback {view:'assignment'})
  const backFromBuilder = resolveBack(stack.index, {
    view: 'assignment',
    courseId: 'crs-1',
    assignmentId: 'asg-1',
  });
  assert.deepEqual(backFromBuilder, { action: 'pop' });

  // Simulate browser popstate back 1 step
  stack = popHistory(stack);
  assert.equal(stack.index, 1);
  assert.deepEqual(getCurrentEntry(stack)?.route, {
    view: 'course',
    courseId: 'crs-1',
    tab: 'tugas',
  });

  // One more Back leaves the course directly to Kelas (does NOT cycle through materi tab)
  const backFromCourse = resolveBack(stack.index, { view: 'kelas' });
  assert.deepEqual(backFromCourse, { action: 'pop' });
  stack = popHistory(stack);
  assert.equal(stack.index, 0);
  assert.deepEqual(getCurrentEntry(stack)?.route, { view: 'kelas' });
  assert.equal(canGoBackInHistory(stack), false);
});

test('goBack with no history (refresh / deep link) uses fallback with replace:true', () => {
  const stack = createHistoryState(
    { view: 'builder', courseId: 'crs-1', targetType: 'assignment', targetId: 'asg-1' },
    'k-deep'
  );
  assert.equal(stack.index, 0);
  assert.equal(canGoBackInHistory(stack), false);
  assert.equal(getPreviousRoute(stack), undefined);

  const fallback = { view: 'assignment' as const, courseId: 'crs-1', assignmentId: 'asg-1' };
  const decision = resolveBack(stack.index, fallback);
  assert.deepEqual(decision, {
    action: 'fallback',
    route: fallback,
    replace: true,
  });

  // Negative or NaN stackDepth also safely falls back
  assert.deepEqual(resolveBack(-1, fallback), {
    action: 'fallback',
    route: fallback,
    replace: true,
  });
  assert.deepEqual(resolveBack(Number.NaN, fallback), {
    action: 'fallback',
    route: fallback,
    replace: true,
  });
});

test('tab switch within one course does not add history entries across multiple switches', () => {
  let stack = createHistoryState({ view: 'beranda' }, 'k0');
  stack = pushOrReplaceHistory(
    stack,
    { view: 'course', courseId: 'crs-1', tab: 'materi' },
    { key: 'k1' }
  ).state;

  const tabs: CourseTab[] = ['tugas', 'diskusi', 'berkas', 'nilai', 'materi'];
  for (const tab of tabs) {
    const res = pushOrReplaceHistory(stack, { view: 'course', courseId: 'crs-1', tab });
    assert.equal(res.mode, 'replace');
    stack = res.state;
    assert.equal(stack.entries.length, 2);
    assert.equal(stack.index, 1);
  }
  assert.deepEqual(getPreviousRoute(stack), { view: 'beranda' });
});

test('reset on logout / login / impersonation clears stack so Back cannot reach prior user pages', () => {
  let stack = createHistoryState({ view: 'beranda' }, 'k0');
  stack = pushOrReplaceHistory(stack, { view: 'kelas' }, { key: 'k1' }).state;
  stack = pushOrReplaceHistory(
    stack,
    { view: 'course', courseId: 'crs-1', tab: 'tugas' },
    { key: 'k2' }
  ).state;
  assert.equal(stack.index, 2);
  assert.equal(canGoBackInHistory(stack), true);

  // Logout resets history to login at idx 0
  stack = resetHistory({ view: 'login' }, 'k-logout');
  assert.equal(stack.entries.length, 1);
  assert.equal(stack.index, 0);
  assert.equal(canGoBackInHistory(stack), false);
  assert.equal(getPreviousRoute(stack), undefined);
  assert.deepEqual(getCurrentEntry(stack)?.route, { view: 'login' });

  // Login resets history to beranda at idx 0
  stack = resetHistory({ view: 'beranda' }, 'k-login');
  assert.equal(stack.entries.length, 1);
  assert.equal(stack.index, 0);
  assert.equal(canGoBackInHistory(stack), false);
  assert.equal(getPreviousRoute(stack), undefined);
});

test('syncHistoryToPop and isLarasHistoryState validate and reconcile browser popstate entries', () => {
  assert.equal(isLarasHistoryState(null), false);
  assert.equal(isLarasHistoryState({}), false);
  assert.equal(isLarasHistoryState({ larasRoute: { view: 'kelas' }, idx: 'bad', key: 'k' }), false);
  assert.equal(
    isLarasHistoryState({ larasRoute: { view: 'kelas' }, idx: 1, key: 'k1' }),
    true
  );

  let stack = createHistoryState({ view: 'beranda' }, 'k0');
  stack = pushOrReplaceHistory(stack, { view: 'kelas' }, { key: 'k1' }).state;
  stack = pushOrReplaceHistory(
    stack,
    { view: 'course', courseId: 'crs-1', tab: 'materi' },
    { key: 'k2' }
  ).state;

  // Browser back to idx 1
  stack = syncHistoryToPop(stack, 1, { view: 'kelas' }, 'k1');
  assert.equal(stack.index, 1);
  assert.deepEqual(getPreviousRoute(stack), { view: 'beranda' });

  // Browser forward to idx 2
  stack = syncHistoryToPop(stack, 2, { view: 'course', courseId: 'crs-1', tab: 'materi' }, 'k2');
  assert.equal(stack.index, 2);
  assert.deepEqual(getPreviousRoute(stack), { view: 'kelas' });
});

test('scroll position store persists per key and survives storage exceptions', () => {
  const backing = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => backing.get(k) ?? null,
    setItem: (k: string, v: string) => {
      backing.set(k, v);
    },
  };
  const store = createScrollPositionStore(mockStorage);
  store.save('k1', 420);
  assert.equal(store.read('k1'), 420);
  assert.equal(store.read('missing'), undefined);

  // New store instance reading from the same sessionStorage recovers saved value
  const store2 = createScrollPositionStore(mockStorage);
  assert.equal(store2.read('k1'), 420);

  // Throwing storage falls back to in-memory map cleanly without throwing
  const brokenStorage = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  const fallbackStore = createScrollPositionStore(brokenStorage);
  fallbackStore.save('k2', 310);
  assert.equal(fallbackStore.read('k2'), 310);
});

test('old ?lesson= deep links open the dedicated lesson page, admins are redirected away', () => {
  const legacy = parseRoutePath('/kelas/crs-1/materi?lesson=les-7', 'mahasiswa');
  assert.ok(legacy);
  assert.deepEqual(legacy.route, { view: 'lesson', courseId: 'crs-1', lessonId: 'les-7' });
  const viaCourses = parseRoutePath('/courses/crs-1/materi?lesson=les-7', 'dosen');
  assert.ok(viaCourses);
  assert.deepEqual(viaCourses.route, { view: 'lesson', courseId: 'crs-1', lessonId: 'les-7' });

  // a course URL without ?lesson= is unchanged
  const plain = parseRoutePath('/kelas/crs-1/materi', 'mahasiswa');
  assert.ok(plain);
  assert.equal(plain.route.view, 'course');

  // the lesson page lives at /lesson/:course/:lesson and is not available to admins
  assert.equal(routeToPath({ view: 'lesson', courseId: 'c', lessonId: 'l' }), '/lesson/c/l');
  const adminRoute = resolveRouteRedirect({ view: 'lesson', courseId: 'c', lessonId: 'l' }, 'admin').route;
  assert.equal(adminRoute.view, 'beranda');
});

test('the RPS editor is lecturer-only: students and admins are redirected to the home view', () => {
  for (const role of ['mahasiswa', 'admin'] as const) {
    const resolved = resolvePathDeepLink('/rps/crs-1', '', role);
    assert.deepEqual(resolved?.route, { view: 'beranda' }, role);
  }
  assert.deepEqual(resolvePathDeepLink('/rps/crs-1', '', 'dosen')?.route, { view: 'rps', courseId: 'crs-1' });
});

test('resolvePopTarget returns exact previous screen/tab and flags iframe pushState failures safely', () => {
  // Empty stack (direct link / refresh) -> null (caller uses logical parent fallback)
  const fresh = createHistoryState(
    { view: 'builder', courseId: 'crs-1', targetType: 'assignment', targetId: 'asg-1' },
    'k0'
  );
  assert.equal(resolvePopTarget(fresh), null);

  // Normal flow: Kelas -> Course(materi) -> switch to Tugas tab -> Visual Builder
  let stack = createHistoryState({ view: 'kelas' }, 'k0');
  stack = pushOrReplaceHistory(
    stack,
    { view: 'course', courseId: 'crs-1', tab: 'materi' },
    { key: 'k1' }
  ).state;
  stack = pushOrReplaceHistory(
    stack,
    { view: 'course', courseId: 'crs-1', tab: 'tugas' }
  ).state;
  const builderStep = pushOrReplaceHistory(
    stack,
    { view: 'builder', courseId: 'crs-1', targetType: 'assignment', targetId: 'asg-1' },
    { key: 'k2' }
  );
  stack = builderStep.state;

  const pop1 = resolvePopTarget(stack);
  assert.ok(pop1);
  assert.equal(pop1.useBrowserBack, true);
  assert.equal(pop1.targetIndex, 1);
  assert.deepEqual(pop1.targetEntry.route, { view: 'course', courseId: 'crs-1', tab: 'tugas' });

  // When browser pushState failed in a sandboxed iframe, resolvePopTarget sets useBrowserBack=false
  const restrictedStack = markHistoryEntryBrowserBacked(stack, builderStep.idx, false);
  const popRestricted = resolvePopTarget(restrictedStack);
  assert.ok(popRestricted);
  assert.equal(popRestricted.useBrowserBack, false);
  assert.deepEqual(popRestricted.targetEntry.route, {
    view: 'course',
    courseId: 'crs-1',
    tab: 'tugas',
  });
  assert.equal(popRestricted.nextState.index, 1);
});
