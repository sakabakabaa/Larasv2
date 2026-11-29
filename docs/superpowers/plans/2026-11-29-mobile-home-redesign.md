# Mobile Home redesign: next-action launcher (plan, 2026-11-29)

Owner decision: on a phone, Home answers "what do I do next?" with ONE primary button. Heavy work stays on desktop. Lecturers can quick-grade short work on the phone.

## Scope

In: the mobile Home (below `lg`, 1024px) for student and lecturer, plus a phone quick-grade sheet for lecturers.
Out: desktop Home (`hidden lg:block` block) stays untouched. No AI features. No new server routes. No new routes in `src/shared/navigation.ts`. No commits, no pushes.

## Current state (do not re-research)

- Mobile layout = the `<div className="lg:hidden ...">` block in `src/components/HomeDashboard.tsx` (about lines 808 to 1028): greeting, big search bar, course filter pills, 288px photo hero, 2-column course photo cards, "My Tasks" last.
- HomeDashboard already computes everything needed, reuse it and do not recompute: `countdown` (from `computeHomeLiveCountdown`), `hasCountdown`, `heroTime`, `heroTimeText`, `heroProgressPct`, `heroSubtitle`, `heroCtaLabel`, `handleHeroCta`, `studentClassOpen`, `nextLiveClass`, `urgentAssignment`, `unifiedTasks`, `gradingQueue` (= `getNeedsGradingQueue()`), `pendingDrafts`, `courses`, `getCourseProgress`, `handleToggleTask`, `navigate`, `now`, `role` (`'dosen'` or `'mahasiswa'`), `t`.
- Floating bottom nav is `fixed bottom-4`, about 58px tall, in `src/App.tsx` line ~674. Page content needs about 112px bottom padding on mobile so nothing hides under it.
- Header already has a search icon, so the big search bar on Home is redundant.
- Existing desktop `handleHeroCta` for lecturers prefers grading over the live class. The mobile lecturer logic below differs on purpose.
- Grading data: `Submission` in `src/types/lms.ts`. `gradeSubmission(submissionId, score, rubricScores, feedback, releaseNow, requestId?)` in `useLMS()` returns `Result<void>` (use `unwrapResult` from `src/data/api` as `GradingQueueView.tsx` does). Rules in `src/shared/gradingRules.ts`: `checkSubmissionPublishReadiness`, `validateNumericScore`, `validateRubricAndTotal`, `countDraftFindings`, `computeSubmissionContentHash`.
- Full grader: `navigate({ view: 'tugas', tab: 'perlu_dinilai', courseId, assignmentId, submissionId })`.

## Target design

### Student, top to bottom
1. Compact greeting (one line: "Good morning, Maya") with date and clock on the same line (small).
2. **Next-action card** (replaces the photo hero). Content by priority:
   - class phase `checkin_open` or `running`: course code + room, `heroSubtitle` text, progress bar (`heroProgressPct`), primary button "Join class".
   - class phase `before_checkin`: big countdown `heroTimeText`, subtitle "Check-in opens in ...", button "View class" (navigates to the live class; no check-in).
   - else nearest due assignment: title, "Due in ...", button "Hand in assignment".
   - else if a next lesson exists (see below): "Continue lesson" button.
   - else: calm "All caught up" text, button "View courses".
3. **Due soon**: next 3 tasks from `unifiedTasks` (not done), each row tappable (reuse `handleToggleTask` for the checkbox), due time shown.
4. **Continue learning**: ONE card only if cheaply derivable from existing context data (first lesson of the first course that is not completed, using lesson completion data in `LMSContext`). If no completion data exists, omit this section completely. Do not invent data.
5. **Your courses**: horizontal scroll strip of small cover cards (title, progress %), "All courses" link. Small, last.
Removed on mobile: big search bar, course filter pills, big 2-column course grid, big photo hero.

### Lecturer, top to bottom
1. Compact greeting line.
2. **Next-action card**, priority:
   - a class in `before_checkin`, `checkin_open` or `running`: title, course code, countdown or phase subtitle, check-in count ("12 / 24 checked in", from `Object.keys(nextLiveClass.attempts).length` and `students.length`), button "Open class".
   - else if `gradingQueue.length > 0`: "N waiting to grade", button "Grade next" (opens the quick-grade sheet).
   - else: "Nothing waiting", button "View courses".
3. **Needs grading** row card: count + 1 line preview of the oldest item, button "Grade next" (opens the sheet); small text link "Open full grader" (navigates to the `tugas` perlu_dinilai tab).
4. **Drafts to review**: count row that opens the existing assistant drawer (`setAssistantOpen(true)`), as the current draftPill does.
5. **Today's classes**: live sessions scheduled today (use existing `activeLiveSessions`/`liveSessions` data), max 3 rows, tap opens the class.
6. **Your courses**: same horizontal strip as student, with "N to grade" under the title when `getNeedsGradingQueue(course.id).length > 0`.

### Quick-grade sheet (lecturer, phone only)
A full-screen overlay opened from Home (state in HomeDashboard, like `assistantOpen`; no router change). Closes with a visible Close button and the Escape key. One submission per screen:
- Header: "3 of 11", progress dots or bar, Close.
- Student name, assignment title, course code, submitted time, "Late" badge when `isLate`.
- Response: `submission.textResponse` (or `attachmentText`) in a scroll box, clamped to about 8 lines with "Show all" toggle. Read-only. If `textResponse.length > 1500`, show a hint "Long response: read it fully, or open the full grader to annotate".
- Score, no rubric: stepper (minus, number input, plus) between 0 and `assignment.points` (`validateNumericScore`); if the submission has `aiDraft?.suggestedScore`, prefill with it and show a small "AI suggested N" label; else start empty.
- Score, with rubric (most seeded assignments have one): one row per criterion (title, small stepper 0 to `criterion.maxPoints`, prefilled from `submission.rubricScores` when present, else empty). The total is the SUM of criteria, shown read-only ("Total 14 / 20"), and that sum is passed as `score` with the `rubricScores` map to `gradeSubmission` (the server requires sum === score and every criterion scored). Rubric level descriptions are not shown on the phone.
- Feedback: textarea, prefilled with `aiDraft?.summaryFeedback` when present, max 10,000 chars.
- Buttons: primary "Publish and next" (`gradeSubmission(..., releaseNow=true)`), secondary "Save, publish later" (`releaseNow=false`), text link "Open full grader".
- Publish disabled with a reason line when `getQuickGradeEligibility` says not eligible or `checkSubmissionPublishReadiness` is not ready.
- After success: toast (existing `Toast` mechanism if one is accessible, else inline "Saved"), advance to the next item; at the end show "All done" with a Close button. On error show the message inline and stay.
- Not eligible items still appear but show only the response and "Open full grader" (no score inputs).

Eligibility (pure function, unit tested): eligible only when ALL are true:
- `submissionMode` is undefined, `'typed'` or `'file'` (not `'audio'`, not `'paper_scan'`).
- the assignment is not interactive (`isInteractiveAssignment` from `src/shared/interactiveAssignment`).
- (rubric assignments ARE allowed: the sheet scores every criterion; Task 4 removes the `'rubric'` reason and its tests and i18n key `mobileHome.quickGrade.notEligible.rubric`.)
- pending AI findings count is 0 (`countDraftFindings(draft).pending === 0`), so AI-finding review stays on desktop.
- `aiDraft` is not stale (use `checkSubmissionPublishReadiness` with the intended score to confirm, no extra rule needed).
Sort order for the queue: eligible first, then oldest `submittedAt`.

## Calls made (owner can overrule)
- Overlay sheet instead of a new route: no navigation tests to touch, trade-off is no deep link.
- "Publish and next" releases to the student immediately; "Save, publish later" keeps it in the queue (a graded and unreleased submission stays in `getNeedsGradingQueue`).
- AI-finding review and annotation stay desktop-only for now.
- Mobile lecturer hero puts a live class (check-in or running) above grading; desktop unchanged.

## Tasks (execute in order, shared checkout, do not commit, do not touch the desktop block)

Common rules for every task: read the files named before editing; keep edits small; run `npm run lint` (this is `tsc --noEmit`; errors under `docs/laras-v1-reference/` are known and ignorable, any error in `src/` or `server/` is yours to fix), `npm run i18n:check`, and the tests named; use existing CSS variable tokens (`var(--bg-surface)`, `var(--text-ink)` etc., copy from neighbours), no hard-coded colours; all user-visible strings through `t()` with keys in BOTH `src/i18n/locales/en.ts` and `id.ts`; touch targets at least 44px high; 16px side padding (`px-4`); page bottom padding `pb-28` on the mobile block.

### Task 1: pure logic + tests
Create `src/shared/mobileHome.ts` (no React, no imports from `src/components`) exporting:
- `pickStudentAction(input)` returning `{ kind: 'join_class' | 'view_class' | 'hand_in' | 'continue_lesson' | 'all_done' }` from `{ classPhase: 'before_checkin'|'checkin_open'|'running'|'ended'|'cancelled'|'none', hasDueAssignment: boolean, hasNextLesson: boolean }`.
- `pickLecturerAction(input)` returning `{ kind: 'open_class' | 'grade_next' | 'view_courses' }` from `{ classPhase, gradingCount }`.
- `getQuickGradeEligibility({ submission, assignment })` returning `{ eligible: boolean, reason?: 'audio'|'paper_scan'|'interactive'|'rubric'|'pending_findings' }` per the rules above.
- `sortQuickGradeQueue(items)` eligible first, then oldest `submittedAt` first (missing date last), stable.
Tests in `server/__tests__/mobileHome.test.ts` in the same style as `server/__tests__/homeCountdown.test.ts` (node:test, `.ts` import suffix). Cover every branch and each ineligibility reason. Run: `PGLITE_DATA_DIR=memory:// npx tsx --test server/__tests__/mobileHome.test.ts`.

### Task 2: i18n
Add keys under a new `mobileHome.*` prefix in en and id (e.g. `mobileHome.nextAction`, `joinClass`, `viewClass`, `handIn`, `continueLesson`, `allCaughtUp`, `dueSoon`, `continueLearning`, `yourCourses`, `needsGrading`, `gradeNext`, `openFullGrader`, `draftsToReview`, `todaysClasses`, `checkedIn` ({present}/{total}), `waitingToGrade` ({count}), `nothingWaiting`, and quick-grade strings: `quickGrade.title`, `progress` ({current} of {total}), `late`, `showAll`, `longResponse`, `aiSuggested` ({score}), `score`, `feedback`, `publishNext`, `saveLater`, `notEligible.*` per reason, `allDone`, `close`, `saved`, `error`). Reuse existing `homeDash.*` keys where the string already exists. Indonesian must be natural, short, informal-polite (same register as existing id strings). Run `npm run i18n:check`.

### Task 3: mobile Home components + wiring
Create `src/components/home/MobileHomeStudent.tsx` and `src/components/home/MobileHomeLecturer.tsx` (presentational, props only, no data fetching). In `HomeDashboard.tsx` replace the contents of the `lg:hidden` block with the one for the current role, passing the already-computed values. Add a mobile-specific CTA handler for the lecturer (live class first, then grading, per design) using `pickLecturerAction`/`pickStudentAction`; do NOT change the existing desktop `handleHeroCta`. Remove mobile-only state that becomes unused (`courseFilterId` and `featuredMobileCourse` only if the desktop block does not use them; check with grep). Keep the greeting, role-gated content and the real countdown (no hard-coded "LIVE").

### Task 4: quick-grade sheet
Create `src/components/home/MobileGradeSheet.tsx` per the design, state `gradeSheetOpen` in HomeDashboard, opened by "Grade next". Use `getQuickGradeEligibility`, `sortQuickGradeQueue`, `checkSubmissionPublishReadiness`, `gradeSubmission`. Must work with the keyboard open on a phone (inputs not hidden behind the bottom buttons: use a sticky bottom action bar inside the sheet, `pb-[env(safe-area-inset-bottom)]`). Trap focus is not required; Escape closes.

### Task 5: QA with screenshots (preview browser)
Dev server runs on port 3000 (`npm run dev`, in-memory DB; start it if not running). Student demo login is already open as Maya in the preview tab; lecturer demo login is `elena.rostova@larasv2.test` (password is the demo lecturer password from the seed, find it in the repo `.env`/seed docs; never print it in your report). Resize the preview to 390x844 (also 360x740 and 430x932), and capture with `preview_snapshot` using `save=true`: student Home (top and scrolled), lecturer Home, the quick-grade sheet (eligible item, ineligible item, last "All done"), light and dark, English and Indonesian, plus a 1280px desktop Home to prove it is unchanged. Check no horizontal page scroll, bottom nav not covering the last content, no text overflow. Report any defect you cannot fix.

## Acceptance
- `npm run lint` has no errors outside `docs/laras-v1-reference/`; `npm run i18n:check` passes; new unit tests pass; existing 24 related tests still pass (`server/__tests__/homeCountdown.test.ts`, i18n tests).
- Mobile Home has exactly one primary button above the fold for both roles and its label/handler match the phase.
- Quick-grade publishes via `gradeSubmission` and the item leaves the queue; an ineligible item never shows score inputs.
- Desktop Home pixel-identical in behaviour.
