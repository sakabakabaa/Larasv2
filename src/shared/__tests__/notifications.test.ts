import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMockScenarioNotifications,
  deriveStudentNotificationsFromWorkspace,
  formatRelativeNotificationTime,
  getFirstName,
  groupNotificationsByDay,
  isPerfectScoreAchievement,
  makeNotificationId,
  paginateNotifications,
  type NotificationWorkspaceSnapshot,
} from '../notifications.ts';
import {
  DEFAULT_EMAIL_BATCH_WINDOW_MS,
  escapeHtml,
  groupReleasesIntoEmailBatches,
  renderGradeReleasedBatchEmail,
  renderGradeReleasedEmail,
  type GradeReleasedEmailItem,
} from '../../emails/gradeReleasedEmail.ts';
import {
  resolvePathDeepLink,
  resolveRouteRedirect,
} from '../navigation.ts';
import { routeToPath } from '../navigationHistory.ts';
import type {
  Assignment,
  Course,
  GradebookColumn,
  GradeReleaseRecord,
  LiveClassSession,
  Submission,
} from '../../types/lms.ts';

function makeCourse(id: string, code: string, title: string): Course {
  return {
    id,
    code,
    title,
    subtitle: '',
    lecturer: 'Dr. Larasati',
    semester: 'Genap 2025/2026',
    credits: 3,
    studentCount: 30,
    color: '#b3261e',
    nextSession: '',
    description: '',
    enrolledStudents: [{ id: 'stu-1', name: 'Nadia Kusuma', nim: '220101' }],
    announcements: [],
    modules: [],
    schedules: [],
  } as unknown as Course;
}

function makeAssignment(id: string, courseId: string, title: string): Assignment {
  return {
    id,
    courseId,
    title,
    description: 'Prompt',
    dueDate: '2026-11-30T23:59:00.000Z',
    points: 100,
    type: 'Tugas',
    submissionTypes: ['text'],
    status: 'published',
  } as unknown as Assignment;
}

function makeSubmission(overrides: Partial<Submission>): Submission {
  return {
    id: 'sub-1',
    assignmentId: 'asg-1',
    studentId: 'stu-1',
    studentName: 'Nadia Kusuma',
    submittedAt: '2026-11-28T10:00:00.000Z',
    status: 'graded',
    score: 96,
    feedback: 'SECRET_FEEDBACK_DO_NOT_LEAK',
    released: true,
    releasedAt: '2026-11-29T09:00:00.000Z',
    rubricScores: { crit1: 48, crit2: 48 },
    ...overrides,
  } as unknown as Submission;
}

test('deriveStudentNotificationsFromWorkspace strips score, rubric, and feedback and excludes unreleased items', () => {
  const course = makeCourse('crs-1', 'IF-301', 'Analisis Data Terapan');
  const asgReleased = makeAssignment('asg-1', 'crs-1', 'Studi Kasus Regresi');
  const asgDraft = makeAssignment('asg-2', 'crs-1', 'Tugas Belum Dirilis');

  const liveReleased = {
    id: 'live-1',
    courseId: 'crs-1',
    title: 'Kuis Langsung Minggu 5',
    resultsReleasedAt: '2026-11-29T10:00:00.000Z',
    attempts: {
      'stu-1': {
        studentId: 'stu-1',
        studentName: 'Nadia Kusuma',
        score: 100,
        feedback: 'SECRET_LIVE_FEEDBACK',
      },
    },
  } as unknown as LiveClassSession;

  const gradebookCol = {
    id: 'col-1',
    courseId: 'crs-1',
    title: 'UTS',
    published: true,
    updatedAt: '2026-11-29T11:00:00.000Z',
  } as unknown as GradebookColumn;

  const snapshot: NotificationWorkspaceSnapshot = {
    studentId: 'stu-1',
    courses: [course],
    assignments: [asgReleased, asgDraft],
    submissions: [
      makeSubmission({ id: 'sub-1', assignmentId: 'asg-1', released: true }),
      makeSubmission({ id: 'sub-2', assignmentId: 'asg-2', released: false }),
      makeSubmission({ id: 'sub-other', assignmentId: 'asg-1', studentId: 'stu-2', released: true }),
    ],
    liveSessions: [liveReleased],
    gradebookColumns: [gradebookCol],
    releaseHistory: [],
  };

  const list = deriveStudentNotificationsFromWorkspace(snapshot, {});
  assert.equal(list.length, 3);
  assert.deepEqual(
    list.map((n) => n.kind),
    ['gradebook_published', 'live_results_released', 'grade_released']
  );

  // Strict privacy invariant: no score, rubric, or feedback text anywhere
  const serialized = JSON.stringify(list);
  assert.equal(serialized.includes('SECRET_FEEDBACK_DO_NOT_LEAK'), false);
  assert.equal(serialized.includes('SECRET_LIVE_FEEDBACK'), false);
  assert.equal(serialized.includes('rubricScores'), false);
  assert.equal(serialized.includes('"score"'), false);
  assert.equal(serialized.includes('96'), false);
});

test('re-release after seenAt resurfaces notification as unread with isUpdated=true, and un-release removes it', () => {
  const course = makeCourse('crs-1', 'IF-301', 'Analisis Data Terapan');
  const asg = makeAssignment('asg-1', 'crs-1', 'Proyek Visualisasi');
  const notifId = makeNotificationId('grade_released', 'asg-1');

  const releaseHistory: GradeReleaseRecord[] = [
    {
      id: 'rel-1',
      courseId: 'crs-1',
      assignmentTitle: 'Proyek Visualisasi',
      releasedAt: '2026-11-30T08:00:00.000Z',
      releasedBy: 'Dr. Larasati',
      count: 1,
      action: 'republish',
    },
  ];

  // Seen BEFORE the republish timestamp
  const seenMap = { [notifId]: '2026-11-29T12:00:00.000Z' };
  const snapshot: NotificationWorkspaceSnapshot = {
    studentId: 'stu-1',
    courses: [course],
    assignments: [asg],
    submissions: [
      makeSubmission({
        assignmentId: 'asg-1',
        released: true,
        releasedAt: '2026-11-29T09:00:00.000Z',
      }),
    ],
    liveSessions: [],
    gradebookColumns: [],
    releaseHistory,
  };

  const resurfaced = deriveStudentNotificationsFromWorkspace(snapshot, seenMap);
  assert.equal(resurfaced.length, 1);
  assert.equal(resurfaced[0].seenAt, null);
  assert.equal(resurfaced[0].isUpdated, true);

  // If seen AFTER the republish timestamp, it stays read
  const seenAfter = { [notifId]: '2026-11-30T08:05:00.000Z' };
  const readAgain = deriveStudentNotificationsFromWorkspace(snapshot, seenAfter);
  assert.equal(readAgain[0].seenAt, '2026-11-30T08:05:00.000Z');

  // If lecturer un-releases, notification disappears cleanly
  const unreleased = deriveStudentNotificationsFromWorkspace(
    {
      ...snapshot,
      submissions: [makeSubmission({ assignmentId: 'asg-1', released: false })],
    },
    {}
  );
  assert.equal(unreleased.length, 0);
});

test('paginateNotifications and groupNotificationsByDay handle 20/page pagination and day buckets', () => {
  const now = new Date(2026, 10, 30, 14, 0, 0); // 2026-11-30 14:00 local
  const course = makeCourse('crs-1', 'IF-301', 'Analisis Data');
  const many = buildMockScenarioNotifications('many', [], [course], {}, now);
  assert.ok(many.length >= 12);

  // Build 25 items to test 20/page cursor pagination
  const items25 = Array.from({ length: 25 }, (_, i) => ({
    ...many[i % many.length],
    id: `grade_released:p-${i}`,
    seenAt: i % 5 === 0 ? now.toISOString() : null,
    releasedAt: new Date(now.getTime() - i * 3600 * 1000).toISOString(),
  }));

  const page1 = paginateNotifications(items25, { limit: 20 });
  assert.equal(page1.items.length, 20);
  assert.equal(page1.nextCursor, '20');
  assert.equal(page1.totalCount, 25);
  assert.equal(page1.unreadCount, 20);

  const page2 = paginateNotifications(items25, { limit: 20, cursor: page1.nextCursor ?? undefined });
  assert.equal(page2.items.length, 5);
  assert.equal(page2.nextCursor, null);

  const unreadOnly = paginateNotifications(items25, { unreadOnly: true, limit: 20 });
  assert.equal(unreadOnly.items.length, 20);
  assert.equal(unreadOnly.nextCursor, null);
  assert.ok(unreadOnly.items.every((n) => n.seenAt === null));

  const groups = groupNotificationsByDay(many, now);
  assert.deepEqual(
    groups.map((g) => g.key),
    ['today', 'yesterday', 'older']
  );

  // Relative time helper produces non-empty localized labels without em dashes
  const relId = formatRelativeNotificationTime(new Date(now.getTime() - 120_000).toISOString(), 'id', now);
  const relEn = formatRelativeNotificationTime(new Date(now.getTime() - 120_000).toISOString(), 'en', now);
  assert.equal(relId, '2 mnt lalu');
  assert.equal(relEn, '2m ago');
});

test('isPerfectScoreAchievement and getFirstName enforce strict 100% released-only criteria', () => {
  assert.equal(
    isPerfectScoreAchievement({ released: true, score: 100, maxPoints: 100 }),
    true
  );
  assert.equal(
    isPerfectScoreAchievement({ released: true, score: 25, maxPoints: 25, provisional: false }),
    true
  );
  assert.equal(
    isPerfectScoreAchievement({ released: false, score: 100, maxPoints: 100 }),
    false
  );
  assert.equal(
    isPerfectScoreAchievement({ released: true, score: 100, maxPoints: 100, provisional: true }),
    false
  );
  assert.equal(
    isPerfectScoreAchievement({ released: true, score: 99.5, maxPoints: 100 }),
    false
  );
  assert.equal(
    isPerfectScoreAchievement({ released: true, score: 0, maxPoints: 0 }),
    false
  );
  assert.equal(
    isPerfectScoreAchievement({ released: true, score: null, maxPoints: 100 }),
    false
  );

  assert.equal(getFirstName('Nadia Kusuma Putri', 'Mahasiswa'), 'Nadia');
  assert.equal(getFirstName('   ', 'Student'), 'Student');
});

test('notification and notification-settings routes resolve for students and redirect non-students', () => {
  assert.deepEqual(resolvePathDeepLink('/pemberitahuan', '', 'mahasiswa')?.route, {
    view: 'pemberitahuan',
  });
  assert.deepEqual(resolvePathDeepLink('/notifications', '', 'mahasiswa')?.route, {
    view: 'pemberitahuan',
  });
  assert.deepEqual(resolvePathDeepLink('/pemberitahuan', '', 'dosen')?.route, {
    view: 'beranda',
  });
  assert.deepEqual(resolvePathDeepLink('/notifications', '', 'admin')?.route, {
    view: 'beranda',
  });
  assert.deepEqual(resolvePathDeepLink('/settings/notifications', '', 'mahasiswa')?.route, {
    view: 'settings',
    section: 'notifications',
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'pemberitahuan' }, 'mahasiswa').route, {
    view: 'pemberitahuan',
  });
  assert.deepEqual(resolveRouteRedirect({ view: 'pemberitahuan' }, 'dosen').route, {
    view: 'beranda',
  });
  assert.equal(routeToPath({ view: 'pemberitahuan' }), '/pemberitahuan');
});

test('email templates render score-free HTML + plain text, escape HTML, enforce 10-min batching, and cap at 5 + overflow', () => {
  const baseTime = Date.parse('2026-11-30T09:00:00.000Z');
  const makeItem = (idx: number, minOffset: number, title?: string): GradeReleasedEmailItem => ({
    kind: idx % 3 === 1 ? 'live_results_released' : 'grade_released',
    title: title ?? `Tugas Minggu ${idx}`,
    courseCode: idx % 2 === 0 ? 'IF-301' : 'IF-304',
    url: `https://laras.kampus.ac.id/courses/crs-1/assignments/asg-${idx}`,
    releasedAt: new Date(baseTime + minOffset * 60_000).toISOString(),
  });

  // Single email (ID + EN) + XSS escaping + javascript: URL rejection
  const singleId = renderGradeReleasedEmail({
    locale: 'id',
    studentFirstName: 'Nadia <script>alert(1)</script>',
    item: {
      ...makeItem(1, 0, 'Esai "Etika" & <Data>'),
      url: 'javascript:alert(1)',
    },
    settingsUrl: 'https://laras.kampus.ac.id/settings/notifications',
  });
  assert.equal(singleId.html.includes('<script>'), false);
  assert.equal(singleId.html.includes('javascript:'), false);
  assert.equal(singleId.html.includes('&lt;Data&gt;'), true);
  assert.equal(singleId.html.includes('—'), false);
  assert.equal(singleId.text.includes('—'), false);
  assert.equal(singleId.html.includes('Atur preferensi pemberitahuan'), true);
  assert.equal(singleId.html.includes('prefers-color-scheme: dark'), true);

  const singleEn = renderGradeReleasedEmail({
    locale: 'en',
    studentFirstName: 'Nadia',
    item: makeItem(2, 0, 'Linear Regression Lab'),
    settingsUrl: 'https://laras.kampus.ac.id/settings/notifications',
  });
  assert.equal(singleEn.subject, 'New grade: Linear Regression Lab');
  assert.equal(singleEn.text.includes('Hi Nadia,'), true);
  assert.equal(singleEn.html.includes('—'), false);
  assert.equal(singleEn.text.includes('—'), false);
  assert.equal(escapeHtml(`A & "B" <C> 'D'`), 'A &amp; &quot;B&quot; &lt;C&gt; &#39;D&#39;');

  // 10-minute batch grouping: 3 releases within 8 min => 1 batch; 1 release at +15 min => 2nd batch; another student isolated
  const batches = groupReleasesIntoEmailBatches(
    [
      { studentId: 'stu-1', item: makeItem(1, 0) },
      { studentId: 'stu-1', item: makeItem(2, 4) },
      { studentId: 'stu-1', item: makeItem(3, 8) },
      { studentId: 'stu-1', item: makeItem(4, 15) },
      { studentId: 'stu-2', item: makeItem(5, 2) },
    ],
    DEFAULT_EMAIL_BATCH_WINDOW_MS
  );
  assert.equal(batches.length, 3);
  const stu1Batches = batches.filter((b) => b.studentId === 'stu-1');
  assert.equal(stu1Batches.length, 2);
  assert.equal(stu1Batches[0].items.length, 3);
  assert.equal(stu1Batches[1].items.length, 1);

  // Batch email with 7 items lists 5 + "dan 2 lainnya" (id) / "and 2 more" (en)
  const sevenItems = Array.from({ length: 7 }, (_, i) => makeItem(i + 1, i));
  const batchId = renderGradeReleasedBatchEmail({
    locale: 'id',
    studentFirstName: 'Nadia',
    items: sevenItems,
    notificationsUrl: 'https://laras.kampus.ac.id/pemberitahuan',
    settingsUrl: 'https://laras.kampus.ac.id/settings/notifications',
  });
  assert.equal(batchId.subject, 'Nilai baru tersedia (7 item)');
  assert.equal(batchId.html.includes('Tugas Minggu 5'), true);
  assert.equal(batchId.html.includes('Tugas Minggu 6'), false);
  assert.equal(batchId.html.includes('dan 2 lainnya'), true);
  assert.equal(batchId.text.includes('dan 2 lainnya'), true);
  assert.equal(batchId.html.includes('—'), false);
  assert.equal(batchId.text.includes('—'), false);

  const batchEn = renderGradeReleasedBatchEmail({
    locale: 'en',
    studentFirstName: 'Nadia',
    items: sevenItems,
    notificationsUrl: 'https://laras.kampus.ac.id/notifications',
    settingsUrl: 'https://laras.kampus.ac.id/settings/notifications',
  });
  assert.equal(batchEn.subject, 'New grades ready (7 items)');
  assert.equal(batchEn.html.includes('and 2 more'), true);
  assert.equal(batchEn.text.includes('and 2 more'), true);
  assert.equal(batchEn.html.includes('—'), false);
});

test('a task reminder shows until the student hands in, and counts as new until it is opened', () => {
  const base: NotificationWorkspaceSnapshot = {
    studentId: 'stu-1',
    courses: [makeCourse('crs-1', 'IF-301', 'Analisis Data')],
    assignments: [makeAssignment('asg-1', 'crs-1', 'TP6')],
    submissions: [],
    liveSessions: [],
    gradebookColumns: [],
    releaseHistory: [],
    taskReminders: [
      { assignmentId: 'asg-1', remindedAt: '2026-11-29T09:00:00.000Z' },
      { assignmentId: 'asg-gone', remindedAt: '2026-11-29T09:00:00.000Z' },
    ],
  };
  const [item, ...rest] = deriveStudentNotificationsFromWorkspace(base);
  assert.equal(rest.length, 0);
  assert.equal(item.kind, 'task_reminder');
  assert.equal(item.title, 'TP6');
  assert.equal(item.seenAt, null);
  assert.deepEqual(item.route, { view: 'assignment', courseId: 'crs-1', assignmentId: 'asg-1' });

  const seenAt = '2026-11-29T10:00:00.000Z';
  assert.equal(deriveStudentNotificationsFromWorkspace(base, { [item.id]: seenAt })[0].seenAt, seenAt);

  const withStatus = (status: Submission['status']) =>
    deriveStudentNotificationsFromWorkspace({
      ...base,
      submissions: [makeSubmission({ status, released: false })],
    }).length;
  assert.equal(withStatus('not_started'), 1);
  assert.equal(withStatus('missing'), 1);
  assert.equal(withStatus('submitted'), 0);
  assert.equal(withStatus('graded'), 0);
});
