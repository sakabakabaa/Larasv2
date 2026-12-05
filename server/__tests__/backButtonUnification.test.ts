import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { translate } from '../../src/i18n/core.ts';
import { en, type TranslationKey } from '../../src/i18n/locales/en.ts';
import { id } from '../../src/i18n/locales/id.ts';
import type { ActiveRoute, LegacyRoute } from '../../src/shared/navigation.ts';
import {
  describeRouteForBack,
  resolveBackTargetRoute,
} from '../../src/shared/backLabel.ts';

const ROOT = path.resolve(process.cwd());
const COMPONENTS_DIR = path.join(ROOT, 'src/components');
const BACK_BUTTON_REL = 'src/components/ui/BackButton.tsx';

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const REQUIRED_BACK_BUTTON_IMPORTERS = [
  'src/components/ActivityBuilderView.tsx',
  'src/components/AssignmentDetailView.tsx',
  'src/components/CourseWorkspace.tsx',
  'src/components/LessonView.tsx',
  'src/components/LiveClassView.tsx',
  'src/components/live/LecturerLiveMonitor.tsx',
  'src/components/live/StudentResultsView.tsx',
  'src/components/admin/AdminUser360View.tsx',
];

/**
 * Legitimate non-route-back uses of `<ArrowLeft` or `<ChevronLeft` in `src/components/`.
 * Each entry must document why it is NOT a page-level back button.
 */
const ALLOWED_LEFT_ICON_FILES: Record<string, string> = {
  'src/components/HomeDashboard.tsx': 'Calendar previous-month navigation chevron',
  'src/components/CalendarView.tsx': 'Calendar previous-period navigation chevron',
  'src/components/calendar/CalendarMiniMonth.tsx': 'Mini-month calendar previous-month chevron',
  'src/components/CourseFilesView.tsx': 'Finder internal folder history back/forward chevron',
  'src/components/CourseFilesMobile.tsx': 'Finder internal folder-up and preview modal close chevron',
  'src/components/GradingQueueView.tsx': 'Grading queue pagination previous-page chevron',
  'src/components/grading/MarkedAnswerScript.tsx': 'Answer script page/question stepper chevron',
  'src/components/admin/AdminErrorsView.tsx': 'Error log table pagination previous-page chevron',
  'src/components/admin/AdminUsersView.tsx': 'User directory table pagination previous-page chevron',
  'src/components/admin/RosterManagerPanel.tsx': 'Roster table pagination previous-page chevron',
  'src/components/LiveClassView.tsx': 'Live-class activity previous-item stepper (setActiveIndex)',
  'src/components/activities/ActivityStepper.tsx': 'Reusable activity/lesson stepper previous-step button (onPrev)',
  'src/components/LegalNoticePage.tsx': 'Public privacy and cookie page (also signed out, outside the LMS provider): closes the page, not a route back',
  'src/components/ui/controls/Calendar.tsx': 'Date picker previous-month chevron',
  'src/components/ui/controls/ControlsLab.tsx': 'Dev-only /ui-lab page close button (not a route back)',
  'src/components/RevertCredentialPage.tsx': 'Standalone full-width pill action beside Retry button',
  'src/components/GuestSupportMessenger.tsx': 'Guest support flow step-back (change NIM), not route navigation',
  'src/components/penilaian/GradebookImportModal.tsx': 'Import wizard previous-step button inside a modal',
  'src/components/penilaian/PenilaianSpreadsheet.tsx': 'Gradebook table scroll-left edge arrow',
  'src/components/UserMenu.tsx': 'Language selector sub-panel back-to-menu button (in-popover navigation, not route back)',
  'src/components/grading/LiveClassGradingView.tsx': 'Participant pagination previous-student chevron and unsaved-guarded dense-toolbar return control',
  'src/components/preview/PdfCanvasViewer.tsx': 'PDF preview previous-page pagination chevron',
  'src/components/builder/elements/FlashcardsElement.tsx': 'Flashcards previous-card navigation chevron',
  'src/components/admin/AdminAcademicCalendarView.tsx': 'Admin academic calendar previous-month navigation chevron',
};

test('BackButton component exists, uses goBack, ChevronLeft, 44px touch target, and data-back-button', () => {
  const fullPath = path.join(ROOT, BACK_BUTTON_REL);
  assert.ok(fs.existsSync(fullPath), `${BACK_BUTTON_REL} must exist`);

  const src = fs.readFileSync(fullPath, 'utf8');
  assert.match(src, /useLMS\(/, 'BackButton must read navigation helpers from useLMS()');
  assert.match(src, /\bgoBack\(/, 'BackButton must call goBack(fallback)');
  assert.match(src, /ChevronLeft/, 'BackButton must always use ChevronLeft from lucide-react');
  assert.doesNotMatch(src, /\bArrowLeft\b/, 'BackButton must not use ArrowLeft');
  assert.match(src, /w-4 h-4/, 'BackButton icon must be w-4 h-4');
  assert.match(src, /min-w-\[44px\]/, 'BackButton icon variant must enforce 44px min width');
  assert.match(src, /min-h-\[44px\]/, 'BackButton icon variant must enforce 44px min height');
  assert.match(src, /aria-label=/, 'BackButton must always set aria-label');
  assert.match(src, /data-back-button/, 'BackButton must set data-back-button attribute');
  assert.match(src, /common\.back/, 'BackButton must use common.back i18n key');
  assert.match(src, /common\.backTo/, 'BackButton must use common.backTo i18n key');
});

test('all page-level views import and render shared BackButton', () => {
  for (const rel of REQUIRED_BACK_BUTTON_IMPORTERS) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(
      src,
      /import\s*\{[^}]*\bBackButton\b[^}]*\}\s*from\s*['"][^'"]*ui\/BackButton['"]/,
      `${rel} must import BackButton from ui/BackButton`
    );
    assert.match(src, /<BackButton\b/, `${rel} must render <BackButton`);
  }
});

test('no component outside BackButton renders a bespoke route-level back button with ArrowLeft or ChevronLeft', () => {
  const files = walkFiles(COMPONENTS_DIR);
  const routeBackButtonViolations: string[] = [];
  const unlistedIconViolations: string[] = [];

  // Matches any <button ...>...</button> block (non-greedy across newlines)
  const buttonBlockRe = /<button\b[\s\S]*?<\/button>/g;
  const leftIconRe = /<(?:ArrowLeft|ChevronLeft)\b/;
  const routeNavCallRe = /\b(?:navigate|goBack)\s*\(/;

  for (const absPath of files) {
    const rel = path.relative(ROOT, absPath).replace(/\\/g, '/');
    if (rel === BACK_BUTTON_REL) continue;

    const src = fs.readFileSync(absPath, 'utf8');
    if (!leftIconRe.test(src)) continue;

    // 1. Strict check: no <button> containing <ArrowLeft or <ChevronLeft may call navigate( or goBack(
    const buttons = src.match(buttonBlockRe) ?? [];
    for (const block of buttons) {
      if (leftIconRe.test(block) && routeNavCallRe.test(block)) {
        routeBackButtonViolations.push(rel);
        break;
      }
    }

    // 2. Allowlist check: any file rendering <ArrowLeft or <ChevronLeft must be explicitly justified
    if (!ALLOWED_LEFT_ICON_FILES[rel]) {
      unlistedIconViolations.push(rel);
    }
  }

  assert.deepEqual(
    routeBackButtonViolations,
    [],
    `Bespoke route-level back button(s) found calling navigate()/goBack() with ArrowLeft/ChevronLeft: ${routeBackButtonViolations.join(', ')}`
  );
  assert.deepEqual(
    unlistedIconViolations,
    [],
    `Unlisted component(s) rendering <ArrowLeft or <ChevronLeft (use <BackButton /> or document non-back rationale): ${unlistedIconViolations.join(', ')}`
  );
});

test('describeRouteForBack and i18n common.back / common.backTo produce accurate labels', () => {
  const catalogs = { en, id };
  const makeT = (locale: 'en' | 'id') => (
    key: TranslationKey,
    vars?: Record<string, string | number>
  ) => translate(catalogs, locale, key, vars, { fallbackLocale: 'en' });

  const tEn = makeT('en');
  const tId = makeT('id');

  // Verify required i18n keys exist and interpolate cleanly in both locales
  assert.equal(tEn('common.back' as TranslationKey), 'Back');
  assert.equal(tId('common.back' as TranslationKey), 'Kembali');
  assert.equal(tEn('common.backTo' as TranslationKey, { name: 'Courses' }), 'Back to Courses');
  assert.equal(tId('common.backTo' as TranslationKey, { name: 'Kelas' }), 'Kembali ke Kelas');

  const courses: Record<string, { code: string; title: string }> = {
    'crs-daf101': { code: 'DAF 101', title: 'Deutsch als Fremdsprache I' },
  };
  const assignments: Record<string, { title: string }> = {
    'asg-1': { title: 'Aufsatz: Mein Alltag' },
  };

  const getCourseById = (courseId: string) => courses[courseId];
  const getAssignmentById = (assignmentId: string) => assignments[assignmentId];

  // previousRoute present vs absent (fallback)
  const prevRoute: ActiveRoute = { view: 'kelas' };
  const fallbackRoute: LegacyRoute = { view: 'beranda' };
  assert.deepEqual(resolveBackTargetRoute(prevRoute, fallbackRoute), prevRoute);
  assert.deepEqual(resolveBackTargetRoute(undefined, fallbackRoute), fallbackRoute);

  assert.equal(
    describeRouteForBack(resolveBackTargetRoute(prevRoute, fallbackRoute), getCourseById, tEn),
    'Courses'
  );
  assert.equal(
    describeRouteForBack(resolveBackTargetRoute(undefined, fallbackRoute), getCourseById, tEn),
    'Home'
  );
  assert.equal(
    describeRouteForBack(resolveBackTargetRoute(undefined, fallbackRoute), getCourseById, tId),
    'Beranda'
  );

  // kelas & tugas
  assert.equal(describeRouteForBack({ view: 'kelas' }, getCourseById, tId), 'Kelas');
  assert.equal(describeRouteForBack({ view: 'tugas' }, getCourseById, tEn), 'Assignments');
  assert.equal(describeRouteForBack({ view: 'tugas' }, getCourseById, tId), 'Tugas');
  assert.equal(
    describeRouteForBack({ view: 'tugas', courseId: 'crs-daf101' }, getCourseById, tEn),
    'DAF 101 · Assignments'
  );

  // course tab (canonical & legacy)
  assert.equal(
    describeRouteForBack(
      { view: 'course', courseId: 'crs-daf101', tab: 'tugas' },
      getCourseById,
      tEn
    ),
    'DAF 101 · Assignments'
  );
  assert.equal(
    describeRouteForBack(
      { view: 'course', courseId: 'crs-daf101', tab: 'jadwal' },
      getCourseById,
      tId
    ),
    'DAF 101 · Materi'
  );
  assert.equal(
    describeRouteForBack(
      { view: 'course', courseId: 'crs-daf101', tab: 'live' },
      getCourseById,
      tEn
    ),
    'DAF 101 · Materials'
  );
  assert.equal(
    describeRouteForBack(
      { view: 'course', courseId: 'missing-course', tab: 'materi' },
      getCourseById,
      tEn
    ),
    'Materials'
  );

  // assignment with and without title lookup
  assert.equal(
    describeRouteForBack(
      { view: 'assignment', courseId: 'crs-daf101', assignmentId: 'asg-1' },
      getCourseById,
      tEn,
      getAssignmentById
    ),
    'Aufsatz: Mein Alltag'
  );
  assert.equal(
    describeRouteForBack(
      { view: 'assignment', courseId: 'crs-daf101', assignmentId: 'asg-missing' },
      getCourseById,
      tEn,
      getAssignmentById
    ),
    'Assignment'
  );
  assert.equal(
    describeRouteForBack(
      { view: 'assignment', courseId: 'crs-daf101', assignmentId: 'asg-1' },
      getCourseById,
      tId
    ),
    'Tugas'
  );

  // builder & live_class
  assert.equal(
    describeRouteForBack({ view: 'builder', courseId: 'crs-daf101' }, getCourseById, tEn),
    'Visual Builder'
  );
  assert.equal(
    describeRouteForBack(
      { view: 'live_class', courseId: 'crs-daf101', sessionId: 'ls-1' },
      getCourseById,
      tEn
    ),
    'Live Class'
  );
  assert.equal(
    describeRouteForBack(
      { view: 'live_class', courseId: 'crs-daf101', sessionId: 'ls-1' },
      getCourseById,
      tId
    ),
    'Kelas Live'
  );

  // wawasan, settings, admin views
  assert.equal(describeRouteForBack({ view: 'wawasan' }, getCourseById, tEn), 'Analytics');
  assert.equal(
    describeRouteForBack({ view: 'wawasan', tab: 'riset' }, getCourseById, tEn),
    'Research'
  );
  assert.equal(describeRouteForBack({ view: 'settings' }, getCourseById, tEn), 'Settings');
  assert.equal(describeRouteForBack({ view: 'settings' }, getCourseById, tId), 'Pengaturan');
  assert.equal(describeRouteForBack({ view: 'pengguna' }, getCourseById, tEn), 'Users');
  assert.equal(
    describeRouteForBack({ view: 'admin_user', userId: 'u-1' }, getCourseById, tId),
    'Pengguna'
  );
  assert.equal(describeRouteForBack({ view: 'dukungan' }, getCourseById, tEn), 'Support');
  assert.equal(describeRouteForBack({ view: 'galat' }, getCourseById, tEn), 'Errors');
  assert.equal(describeRouteForBack({ view: 'ai_providers' }, getCourseById, tEn), 'AI & Providers');
  assert.equal(describeRouteForBack({ view: 'audit' }, getCourseById, tEn), 'Audit');

  // Unknown view falls back safely without throwing
  const unknownRoute = { view: 'nonexistent_view' } as unknown as ActiveRoute;
  assert.equal(describeRouteForBack(unknownRoute, getCourseById, tEn), 'Home');
  assert.equal(describeRouteForBack(unknownRoute, getCourseById, tId), 'Beranda');
  assert.equal(describeRouteForBack(undefined, getCourseById, tEn), 'Home');
});
