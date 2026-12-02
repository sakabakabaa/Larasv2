import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ActiveRoute, CourseTab } from '../navigation';
import {
  computeDelayedLoadingTransition,
  DEFAULT_SKELETON_DELAY_MS,
  resolveBootSkeletonSpec,
  resolveRouteSkeletonSpec,
} from '../skeletonRouting';

describe('resolveRouteSkeletonSpec', () => {
  it('maps home route distinctly for lecturer, student, and admin', () => {
    const dosen = resolveRouteSkeletonSpec({ view: 'beranda' }, 'dosen');
    const student = resolveRouteSkeletonSpec({ view: 'beranda' }, 'mahasiswa');
    const admin = resolveRouteSkeletonSpec({ view: 'beranda' }, 'admin');

    assert.equal(dosen.kind, 'home-lecturer');
    assert.equal(dosen.chrome, 'app-shell');

    assert.equal(student.kind, 'home-student');
    assert.equal(student.chrome, 'app-shell');

    assert.equal(admin.kind, 'admin-overview');
    assert.equal(admin.chrome, 'app-shell');
  });

  it('preserves all seven CourseTab values on course workspace route', () => {
    const tabs: CourseTab[] = [
      'materi',
      'tugas',
      'diskusi',
      'mahasiswa',
      'berkas',
      'nilai',
      'audit',
    ];
    for (const tab of tabs) {
      const spec = resolveRouteSkeletonSpec(
        { view: 'course', courseId: 'c1', tab },
        'dosen'
      );
      assert.equal(spec.kind, 'course-workspace');
      assert.equal(spec.courseTab, tab);
      assert.equal(spec.chrome, 'app-shell');
    }
  });

  it('maps every student and lecturer workspace route cleanly', () => {
    const cases: Array<[ActiveRoute, string]> = [
      [{ view: 'kelas' }, 'courses-directory'],
      [{ view: 'kelas', showCalendar: true }, 'calendar'],
      [{ view: 'jadwal' }, 'calendar'],
      [{ view: 'tugas', tab: 'semua' }, 'tugas'],
      [{ view: 'tugas', tab: 'perlu_dinilai' }, 'tugas'],
      [{ view: 'penilaian', tab: 'nilai' }, 'penilaian'],
      [{ view: 'assignment', courseId: 'c1', assignmentId: 'a1' }, 'assignment'],
      [
        { view: 'assignment', courseId: 'c1', assignmentId: 'a1', tab: 'context_matrix' },
        'assignment',
      ],
      [{ view: 'lesson', courseId: 'c1', lessonId: 'l1' }, 'lesson'],
      [{ view: 'rps', courseId: 'c1' }, 'rps'],
      [{ view: 'berkas' }, 'files'],
      [{ view: 'latihan' }, 'practice'],
      [{ view: 'live_class', courseId: 'c1', sessionId: 's1' }, 'live-class'],
      [{ view: 'builder', courseId: 'c1' }, 'builder'],
      [{ view: 'wawasan', tab: 'analitik' }, 'analytics'],
      [{ view: 'wawasan', tab: 'riset' }, 'analytics'],
      [{ view: 'pemberitahuan' }, 'notifications'],
      [{ view: 'settings', section: 'profile' }, 'settings'],
      [{ view: 'help' }, 'help'],
    ];

    for (const [route, expectedKind] of cases) {
      const spec = resolveRouteSkeletonSpec(route, 'dosen');
      assert.equal(spec.kind, expectedKind, `Expected ${route.view} -> ${expectedKind}`);
      assert.equal(spec.chrome, 'app-shell');
    }
  });

  it('maps every admin route to its dedicated admin skeleton', () => {
    const adminCases: Array<[ActiveRoute, string]> = [
      [{ view: 'beranda' }, 'admin-overview'],
      [{ view: 'dukungan' }, 'admin-support'],
      [{ view: 'pengguna' }, 'admin-users'],
      [{ view: 'admin_user', userId: 'u1' }, 'admin-user-360'],
      [{ view: 'academic_calendar' }, 'admin-calendar'],
      [{ view: 'ai_providers' }, 'admin-ai'],
      [{ view: 'admin_courses' }, 'admin-courses'],
      [{ view: 'galat' }, 'admin-errors'],
      [{ view: 'audit' }, 'admin-audit'],
    ];

    for (const [route, expectedKind] of adminCases) {
      const spec = resolveRouteSkeletonSpec(route, 'admin');
      assert.equal(spec.kind, expectedKind, `Expected admin ${route.view} -> ${expectedKind}`);
      assert.equal(spec.chrome, 'app-shell');
      assert.equal(spec.roleHint, 'admin');
    }
  });

  it('maps login route to auth chrome', () => {
    const spec = resolveRouteSkeletonSpec({ view: 'login' }, null);
    assert.equal(spec.kind, 'auth');
    assert.equal(spec.chrome, 'auth');
  });
});

describe('resolveBootSkeletonSpec', () => {
  it('uses auth chrome for /login, /reset-password, and reset/revert query tokens', () => {
    assert.equal(
      resolveBootSkeletonSpec('/login', '', { view: 'beranda' }, null).chrome,
      'auth'
    );
    assert.equal(
      resolveBootSkeletonSpec('/reset-password/', '', { view: 'beranda' }, null).chrome,
      'auth'
    );
    assert.equal(
      resolveBootSkeletonSpec('/', '?resetToken=abc', { view: 'beranda' }, null).chrome,
      'auth'
    );
    assert.equal(
      resolveBootSkeletonSpec('/', '?revertCredential=xyz', { view: 'beranda' }, null).chrome,
      'auth'
    );
  });

  it('uses app-shell chrome plus matched route body on authenticated deep links', () => {
    const spec = resolveBootSkeletonSpec(
      '/courses/c1',
      '',
      { view: 'course', courseId: 'c1', tab: 'nilai' },
      'mahasiswa'
    );
    assert.equal(spec.chrome, 'app-shell');
    assert.equal(spec.kind, 'course-workspace');
    assert.equal(spec.courseTab, 'nilai');
  });
});

describe('computeDelayedLoadingTransition', () => {
  it('defaults delay to 150ms', () => {
    assert.equal(DEFAULT_SKELETON_DELAY_MS, 150);
  });

  it('defers showing skeleton when loading begins with positive delay', () => {
    const next = computeDelayedLoadingTransition(true, false, 150);
    assert.deepEqual(next, {
      showSkeleton: false,
      scheduleTimer: true,
      delayMs: 150,
    });
  });

  it('shows skeleton immediately if already visible or delay is 0', () => {
    assert.deepEqual(computeDelayedLoadingTransition(true, true, 150), {
      showSkeleton: true,
      scheduleTimer: false,
      delayMs: 150,
    });
    assert.deepEqual(computeDelayedLoadingTransition(true, false, 0), {
      showSkeleton: true,
      scheduleTimer: false,
      delayMs: 0,
    });
  });

  it('clears skeleton immediately when loading finishes', () => {
    assert.deepEqual(computeDelayedLoadingTransition(false, true, 150), {
      showSkeleton: false,
      scheduleTimer: false,
      delayMs: 150,
    });
    assert.deepEqual(computeDelayedLoadingTransition(false, false, 150), {
      showSkeleton: false,
      scheduleTimer: false,
      delayMs: 150,
    });
  });
});
