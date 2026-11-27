# Larasv2 checklist

Source: the prompt files in `~/laras-demo` (`larasv2-port-prompts.md`, `larasv2-ui-first-prompts.md`, `larasv2-theme-prompt.md`) compared with `origin/main` on 2026-11-25. Status comes from reading code, not from running the app.

Legend: `[x]` present, `[~]` partial, `[ ]` not done. Update this file in the same commit that changes a status.

## Port prompts (backend behaviour)

### 1. Persistence
- [x] Drizzle + postgres, PGlite dev fallback, migrations committed
- [x] One repo module per area
- [x] Idempotency middleware (requestId)
- [x] Audit repo, `SEED_DB` flag, `/api/health` with `SELECT 1`, fail-fast config
- [x] Supabase Storage with signed download URLs
- [~] Transactions and `FOR UPDATE` on races, CHECK constraints, case-insensitive unique email (unverified)

### 2. Accounts
- [x] Login limit 300 per 5 min per IP and per identifier
- [x] 1 year sessions, silent renewal, rotation grace
- [x] Cross-tab sync (BroadcastChannel)
- [x] Reset by email (30 min), recovery email prompt and snooze, `mustChangePassword`
- [x] Trusted-proxy client IP, staff reset link
- [~] Login limiter is in memory only (resets on restart)
- [~] Cookie flags, hashed reset tokens, session revoke on reset (unverified)

### 3. Roster
- [x] `rosterLogic.ts`, batches of 200, retry subset, tests

### 4. Guest support chat
- [x] Token based start (`ref` + hashed `token`), NIM never accepted after start
- [x] `SUPPORT_HASH_KEY`, fail closed
- [x] Unknown NIM: phantom token, hashed counter event only
- [x] Guest poll returns staff replies only, held maps to open
- [x] Adaptive latency padding on start, poll, message
- [x] Limits: 60 starts per IP/hour, 500 starts global/hour, three open threads per NIM, 20 open or held starts per IP/24 hours, and 60 messages or polls per IP and token/5 minutes
- [x] Secret redaction for bearer tokens, JWTs, API keys, long mixed tokens, hex tokens, passwords, and NIMs
- [x] Lecturer inbox: unread badge, read on open, reply, resolve, release, reset link after verify
- [x] Guest popup: chronological 100-message history, polling backoff and stop on resolved, cross-tab lease
- [x] Route tests use Express and PGlite for privacy, ownership, rate limits, redaction, response parity, and held threads

### 5. Live class
- [x] `joinUntil` window and closed state
- [x] Explicit `endsAt` in `LIVE_CLASS_TZ`, enforced for check-in, answer, and submit
- [x] Autosave with requestId and base revision, conflict result; submit drains pending saves first
- [x] Successful submit clears the local draft
- [x] Local draft scoped by user and session, backoff, single replay, second-tab detection
- [x] RequestId replay is scoped to actor, method, route, and body; mismatched bodies return JSON 409, concurrent duplicates replay once
- [x] Live answer and submit transactions lock attempts with `FOR UPDATE`; stale saves and concurrent submits are covered
- [x] Explainer elements do not count as required answers; structured matching and ordering use their own scoring rules
- [x] Over-length answer kept but blocked
- [x] Session expiry banner keeps draft
- [x] Same scoring function for matching on server and client
- [x] Check-in, answer, submit, grade routes validate inputs and forward async errors to Express JSON handling

### 6. Builder rules
- [x] Alt text and issue checker (shared client and server)
- [x] Server refuses publish with must-fix issues
- [x] German main text plus optional Indonesian subtitle, per element and per activity switch
- [x] Draft merge on conflict (client sends `baseRevision` and `baseElements`, deletion-aware merge, 409 resolution UI)
- [x] Version restore routes
- [x] Document import (pasted text and base64 .txt/.md; text only, .docx not supported because no docx dependency is in node_modules)

### 7. Assignments and grading
- [x] AI draft, missed-error log, release, override, annotations, feedback-read
- [x] Paper submissions (`receivedVia`)
- [x] Gradebook weights
- [x] Server blocks publishing a stale AI draft
- [x] Release history and change sets

### 8. AI layer
- [x] Providers, per-feature routing, usage endpoints
- [x] SSRF guard for IPv4 and IPv6 literals
- [x] DNS resolve with 2 s timeout, re-check, redirect validation (max 3), `AI_PROVIDER_ALLOW_HOSTS`
- [x] `/models` catalog endpoint with timeout, cache, 1 MiB cap, rate limit
- [x] Keys encrypted at rest, masked hint only
- [x] Retry twice with backoff, abort, output cap
- [~] Optional Codex sign-in skipped

### 9. Files and RPS
- [~] Files repo, extraction fields, versions in UI, `rps` route
- [x] Soft delete, restore, and audited permanent delete (trashed files stay visible only to owning lecturer Trash, hidden from students and AI)
- [x] AI retrieval limited to course context files, with included-only sources and untrusted-data prompt delimiters
- [x] RPS diff accept or reject, CPL/CPMK coverage view

### 10. Analytics, export, QA
- [x] Server analytics with 5 min cache
- [x] Research CSV export (UI downloads via `/api/courses/:courseId/research-export.csv`, HMAC-pseudonymous with dedicated `RESEARCH_EXPORT_KEY`, formula-safe, audited)
- [x] Required secrets refuse start in production (including `RESEARCH_EXPORT_KEY`)
- [x] Integration suite on a fresh database
- [x] Repo-wide check: role and ownership on every endpoint, no secrets in logs (see docs/security-audit.md)

## UI-first prompts

- [x] A. Grouped sidebar navigation (lecturer: Beranda, Mengajar [Kelas, Jadwal, Tugas; grading queue is the "Perlu dinilai" tab on Tugas], Sumber [Berkas, Asisten panel], Komunikasi [Inbox], Wawasan [Analitik, Research]; student: Beranda, Belajar [Kelas, Tugas, Latihan, Berkas], Asisten panel when enabled; collapsible groups with localStorage persistence; icon rail with top-slot hover/focus expand swap; bottom user block opening upward menu), minimal header (desktop: search + theme toggle; mobile: drawer, search, theme, avatar + bottom tab bar), greeting and clock/date on Beranda, old routes redirect (`docs/screenshots/nav2-*.png`)
- [x] B. Typed data layer `src/data/api/` with mock and DEV-only `?mock=` switches, shared `rawTextRequest`/`rawApiRequest` transport, background SWR 401/403 surfacing, no direct `seedData` imports or raw `fetch(` outside `src/data/api/`
- [x] C. Shared state components and the unhappy states for six flows

## Theme prompt

- [x] D. Token layer exists, `ThemeContext` (system, light, dark), `ThemeToggle`, `LarasLogo`
- [x] No raw gray, slate, red, emerald, amber, rose utilities left (0 remaining)
- [x] `/dev/theme` page
- [x] AA contrast list and automated contrast test (`server/__tests__/themeContrast.test.ts`)

## Later UI work (done)

- [x] Official brand files in `public/brand/` (mark, white leaf mark, lockup, favicons); `LarasLogo` renders them (lockup on light, mark + white lettering on dark)
- [x] Tugas card grid replaced by a grouped list (needs attention, within 7 days, later, done collapsed) with search, class/category/status filters, sort, per-group pagination (`src/shared/tugasList.ts`, `server/__tests__/tugasList.test.ts`)
- [x] Icon-only mobile bottom navigation; sidebar Tugas always opens the list
- [x] Renamed Alder to Larasv2 everywhere (cookie, storage keys, service, seed emails `@larasv2.test`, init migration filename)

## Grading parity with original Laras (functions only, no UI)

Source: read-through of /home/t3/laras (grading, gradebook, evaluation, scheduled classes) compared with this repo, 2026-11-26. P0 = trust or correctness rule missing, P1 = visible capability missing, P2 = later or optional. Larasv2 scores rubric points per criterion; Laras uses 0-100 weighted criteria, so port the rules, not the scale.

### G1. Score and publish rules (P0)
- [x] Server rejects a score outside 0..max points (grade, override, live grade)
- [x] Server checks each rubric criterion is within its max and that criteria sum to the total
- [x] Publish refused unless score set, every criterion scored, no AI finding still pending; batch release applies the same checks
- [x] Resubmission clears or flags the previous score and feedback
- [x] `isLate` computed from the deadline; `allowedAttempts` enforced server-side (also for lecturer on-behalf submit)
- [x] A flagged AI miss is written to the assignment insights (`commonErrors`)

### G2. AI draft evaluation
- [x] (P0) Draft evaluation takes a submission id and checks course ownership
- [x] (P0) Stale check by hash of the submitted text; client warning matches server rules (including rubric change warning)
- [x] (P0) Regenerating a draft never overwrites decisions the lecturer already saved
- [x] (P1) AI reads attachment text, not only the file name
- [x] (P1) Per-finding review: approve, edit, reject, bulk approve; only approved findings count toward student feedback
- [x] (P1) Lecturer inline marks (quote + note + severity) with edit and delete
- [x] (P1) Saving a draft review does not change grade or submission status
- [ ] (P2) Warn when AI score and computed score diverge by a wide margin

### G3. Queue and grading workspace (P1)
- [x] Participant list per assignment including students who have not submitted
- [x] Filters (all, pending AI, ready to approve, graded, late), search by name or NIM, sort by name, grade, newest
- [x] Previous/next and keyboard shortcuts; auto-advance after save or publish
- [x] Unsaved-changes guard when switching submission
- [x] Summary counts (graded, pending, late, ready)
- [x] Download submission files, show link submissions
- [x] Grade history screen (wired to `GET /api/submissions/:id/grade-history`)
- [ ] (P2) Preview the assignment as the student sees it

### G4. Bulk actions (P1)
- [x] Run AI draft for all: waves of 3, progress, stop, failure count
- [x] Regenerate all stale drafts
- [x] Publish all ready: cap 300, server recomputes readiness, per-item results, one failure does not stop the rest, warns that pending findings get approved
- [x] Paper input: real extraction, server-side match to enrolled students, skip ambiguous, verify enrolment
- [ ] (P2) Bulk re-extract text for stale submissions

### G5. Release (P1)
- [x] Publish confirmation with final score, finding counts, feedback preview
- [x] Republish an edited grade and unrelease; record edits to released grades in release history
- [x] Release history stores a real timestamp (not a locale string)

### G6. Gradebook (P1, mostly new)
- [ ] Weighted components (attendance, tasks, midterm, final, participation, bonus); weights actually applied to the average
- [ ] Final grade = weighted average + capped bonus; null (never 0) until every counted component is graded
- [ ] Letter scale A..E; warn when weights do not total 100
- [ ] Inline cell edit with validation (blank = not graded, 0 = real zero)
- [ ] Offline task tracking per chapter (done, partial, missing) with bulk set-all
- [ ] Bonus above zero requires a written reason
- [ ] Component management: create, edit, archive, delete, "standard components" preset
- [ ] Course-level publish and unpublish, blocked unless weights total 100 and everyone has every component graded
- [ ] Student drawer with per-component breakdown and a final-grade override that requires a reason
- [ ] Grade export and CSV/XLSX import (formulas rejected, ambiguous decimals flagged, duplicate NIMs blocked)
- [ ] (P2) Grade-change review: prepare, approve, apply with hash, 24 h expiry, revert, append-only change log

### G7. Regrade and revision
- [ ] (P1) Create a linked revision task from a published one, excluded from the gradebook
- [ ] (P1) Show original text, feedback and grade when grading a revision
- [ ] (P2) Student regrade request (absent in both apps)

### G8. Live and scheduled class grading (P1)
- [ ] Grading settings per activity (ungraded, points, rubric), locked after the first grade
- [ ] Release gate for live scores (today visible to the student immediately)
- [ ] Auto-score approval, single or bulk, and flip one item to correct or wrong
- [ ] Save and next ungraded attempt
- [ ] Finalize checklist: approve, publish, release, mark class reviewed
- [ ] A changed answer invalidates the draft and the reviewed state
- [ ] AI draft for written answers after the class ends, with per-finding review

### G9. Authorization gaps (P0)
- [x] `GET /api/audit` scoped to the lecturer's own courses
- [x] Restrict agent-task and recommendation status transitions
- [ ] (P2) Research rater access needs an explicit assignment

### G10. Rubric helpers (P2)
- [ ] AI rubric suggestions that stay inert until accepted
- [ ] Setup check that blocks the AI score when there is no rubric or no source text

### Not porting from Laras
- Language-specific logic (CEFR, orthography/OCR guards, speaking transcripts, error taxonomy)
- Dormant Laras code: scoring-evidence library (no caller), immutable course release (no UI)
- Laras has no notifications on grade release and no late penalty, so both would be new here

## Grading review fixes (2026-11-26)

### Batch 1: security
- [x] C1 `POST /api/submissions/:id/feedback-read` rejects student calls on unreleased grades with 409 and returns the student-masked submission view (lecturer owners keep working; cross-student/other-lecturer calls stay 403)
- [x] H1 `POST /api/grades/release-batch` restricts to `submissionIds` even when empty (returning count 0), requires a scope (400 when omitted), and rejects non-array or non-string-array `submissionIds` with 400
- [x] H2 `POST /api/assignments/:id/submit` masks student responses, clears draft annotations and old `aiDraft` on resubmit, and records `previousGradeSnapshot.wasReleased` so unreleased snapshots never appear to students
- [x] M1 Student `/api/workspace` and public `/api/public/assignments/:token` payloads omit `assignments.commonErrors` while lecturer workspace keeps them
- [x] M3 Student-facing submission mapping (`mapSubmissionRow(..., true)`) whitelists post-release fields (effective `score`, `feedback`, `rubricScores`, `released`, `status`, `revisions`, feedback-read fields, lecturer-authored/approved `annotations`) and strips `aiDraft`, `overrideScore`, `overrideReason`, and hashes across workspace, submit, and feedback-read

### Batch 2: integrity
- [x] H3 `POST /api/submissions/:id/grade` runs full publish readiness checks (all criteria scored, sum match, non-stale AI draft, zero pending findings) before editing an already-released grade and audits before/after
- [x] H4 `POST /api/submissions/:id/override` requires `graded` status (409 otherwise); release, republish, and batch release require `graded` status and still enforce all base rubric criteria even with an override
- [x] H5 `POST /api/ai/draft-evaluation` and `setAiDraftOnSubmission` capture submission revision and content/rubric hashes before calling the model, stamp with captured metadata, and return `stale: true` if the row changed in flight
- [x] M2 `validateNumericScore` and rubric criterion validation reject non-integers with 400 ("must be a whole number") across `/grade`, `/override`, and live-class `/grade`
- [x] M4 `evaluateAiDraftStaleness` uses the assignment `updatedAt` fallback only when the AI draft lacks `rubricHash`, avoiding false staleness on title/meta edits
- [x] M5 `mergeDraftPreservingLecturerDecisions` carries forward lecturer decisions and manual findings only when their quote still appears in the current submission text (including attachment text)
- [x] M9 `upsertStudentSubmission` enforces `attemptsUsed >= allowedAttempts` consistently for first submit, resubmit, and lecturer on-behalf submit so `allowedAttempts: 0` blocks all attempts
- [x] M10 `parseAssignmentDeadline` computes deadlines in the fixed course timezone (`Asia/Jakarta` / `LIVE_CLASS_TZ`) independent of `process.env.TZ` and parses `dueTime` strictly with 23:59 fallback

### Batch 3: validation, history, client, migration
- [x] M6 Annotation create (`POST /api/submissions/:id/annotations`) and edit (`PATCH /api/submissions/:id/annotations/:annotationId`) require `quote` to be an exact substring of submission text or attachment text, validate string types, cap `quote` (500) and `comment` (2000), and reject invalid `severity` values with 400
- [x] M7 `POST /api/ai/draft-evaluation` returns 422 ("no readable text to evaluate") without calling the model when `textResponse` and `attachmentText` are both empty, neutralizes untrusted prompt delimiters via `sanitizeDelimiterText`, returns 502 on unparseable JSON instead of fabricating scores, and both AI generation and `/ai-draft` persist route sanitize payloads via `validateAndSanitizeAiDraft` (clamping/rounding `suggestedScore` or omitting non-numbers, capping at 40 findings, keeping only exact-substring quotes <= 300 chars, notes <= 600 chars, summary <= 5000 chars, valid `criterionId` or `null`, dropping malformed items)
- [x] M8 Batch release writes one per-submission `'Released Submission Grade'` audit entry (`targetId` = submission id, `courseId` = that submission's course) plus one `'Released Grade Batch'` summary per course; student resubmit wiping a released grade records `'unrelease'` in `grade_releases` and audit inside the transaction; grade-save audit details note `feedbackChanged` and `rubricChanged`
- [x] M11 `GradingQueueView` initializes ungraded submissions with `{}` (`placeholder="—"`) via `buildInitialRubricScores`, allows draft saving with partial rubric criteria, disables Publish/Republish until every criterion is scored, and shows the Bahasa Indonesia reason next to the disabled Publish button
- [x] M12 `GradingQueueView` resets editor state via `decideGradingEditorReset` when `revisions.length` or `submittedAt` changes on resubmission, displaying an inline notice and toast while preserving edits on non-resubmission updates
- [x] Input validation (400s): reject wrong-typed or oversized payloads across `/override`, `/unrelease`, `/annotations/:id`, `/paper-extract`, `/submit` (`mode` enum, finite non-negative rounded `audioDurationSec`, `textResponse` cap), `/grade` (`feedback` string/cap), and `/live-sessions/:sessionId/grade`
- [x] Audit atomicity: `auditRepo.appendAudit` accepts optional transaction executor `tx`; grade, release, republish, unrelease, batch release, override, and resubmit-unrelease audit inserts run inside the database transaction so audit failures roll back mutations
- [x] Client rollback & UI guard: removed stale snapshot rollbacks on failed mutations in `LMSContext.tsx` (refreshing workspace on grading/release/override failures), and guarded `draft.suggestedScore !== undefined` in `AiDraftReviewPanel.tsx`
- [x] Drizzle migration 0008: generated idempotent `drizzle/0008_lean_tiger_shark.sql` reconciling commit `43291e1`'s 8 columns and `audit_logs_course_id_idx`, removed redundant raw `ALTER TABLE` / `CREATE INDEX` statements from `server/db/client.ts`, verified clean `npm run db:generate` and idempotency test

### Batch 4: review follow-ups
- [x] 1 Feedback-only edits on already-released grades compute `effectiveRubricScores` from params or existing row before validation and readiness checks, avoiding false 400s when omitting `rubricScores`
- [x] 2 Feedback-only/annotation-only edits on released grades skip stale-AI-draft and pending-findings checks (keeping checks on score/rubric changes), log truncated before/after feedback and score/rubric in `'Edited Released Grade'` audits, and disable/warn `Simpan Draf` in `GradingQueueView` via `selectedReadiness`
- [x] 3 Input validation on `POST /api/courses/:courseId/assignments`, `PATCH /api/submissions/:id/ai-draft/review`, `POST /api/submissions/:id/ai-missed-error`, and swept assignment/submission/live-session routes (`isPlainObject` + type/length checks returning 400 instead of 500)
- [x] 4 `releaseBatchGradesAtomic` inserts one `grade_releases` record per course inside the transaction with each course's released count
- [x] 5 `gradeLiveAttemptRecord` and `flagAiMissedErrorOnSubmission` write audit rows inside the database transaction so audit failures roll back mutations
- [x] 6 `sanitizeDelimiterText` normalizes lookalike angle brackets, performs multi-pass nested/whitespace/attribute/case tag neutralization, and strips unclosed `untrusted_*` prefix tags
- [x] 7 `mergeDraftPreservingLecturerDecisions` shares single-field exact-substring quote matching (`isAnnotationQuoteInSubmission`) and derives `approved` strictly from merged findings when present
- [x] 8 Resubmitting in another mode clears omitted content fields (`textResponse`, `attachmentName`, `attachmentStoragePath`, `attachmentText`, `linkUrl`, `audioDurationSec`) to `null` and resets `feedbackReadAt` and `feedbackActedOn`
- [x] 9 Client mock grading/assignment API (`src/data/api/mock/grading.ts`, `assignments.ts`) mirrors server rubric/score/readiness, override, annotation, and resubmit-clearing rules
- [x] 11 `getCourseTimeZone()` validates `LIVE_CLASS_TZ` via `Intl.DateTimeFormat`, falling back to `Asia/Jakarta` with a one-time warning per invalid timezone, and `server/liveClassTime.ts` shares `zonedDateTimeToUtc`

## Admin role, CRM dashboard, impersonation

Spec: [ADMIN-ROLE-PLAN.md](ADMIN-ROLE-PLAN.md)

### P1: Admin role, route re-scoping, and binary-role cleanup
- [x] Add `admin` role, user status (`active` / `deactivated`), `last_login_at`, and `acted_by_admin_*` columns via Drizzle migration `0009` + first-admin bootstrap (`ADMIN_BOOTSTRAP_*` / `scripts/create-admin.ts`)
- [x] Move `/api/roster/*`, `/api/chat/threads/:id/reset-link`, `/api/support/inbox*`, `/api/ai/settings`, `/api/ai/providers*`, `/api/ai/routing`, `GET /api/audit`, and `POST /api/audit` to `requireAdmin` (plus `GET /api/ai/status`, `GET /api/courses/:courseId/audit`, `GET /api/courses/:courseId/students`) and refactor `aiSettingsRepo` / `aiService` to global platform config
- [x] Eliminate binary `!== 'dosen'` fallbacks on server and client (35 files), isolate un-impersonated `admin` from grades/submissions (403), and wire Admin sidebar (`Beranda`, `Dukungan`, `Pengguna`, `AI & Penyedia`, `Audit`, `Galat`, `Pengaturan`)

### P2: Two-mode impersonation, step-up auth, and credential revert
- [x] Migration `0010` (`sessions` impersonation + `step_up_verified_at` columns, `credential_change_notices` 24h revert table, `acted_by_admin` stamps on `submissions`/`chat_messages`/`guest_support_messages`) and `req.authActor` vs `req.authUser` split
- [x] Server impersonation engine & P2.3 HTTP endpoints (`Lihat` read-only guard blocking mutations with `403 IMPERSONATION_READ_ONLY`, `/api/admin/step-up` with 5m TTL & 10/15m rate limit, `/api/admin/impersonation/{start,upgrade,stop}`, `/api/admin/users/:userId/{email,password,deactivate,reactivate,recovery-reset}`, Bahasa Indonesia credential notices with `<APP_BASE_URL>/?revertCredential=<token>`, public 24h single-use `/api/auth/revert-credential-change` + `/preview`, `GET /api/auth/admin-access`, `AsyncLocalStorage` `acted_by_admin` stamping, and `IMPERSONATION_ENABLED` kill switch)
- [x] Client fixed `ImpersonationBar` (`z-[80]`, `--impersonation-bar-h`, countdown, upgrade/exit) above all modals/drawers + `BroadcastChannel` sync + `swrCache` reset

### P3: CRM dashboard, User 360, and ticket pipeline
- [x] Migration `0011` and backend for `GET /api/admin/overview`, `GET /api/admin/users`, `GET /api/admin/users/:userId` (User 360 without grades), `POST /api/support/report`, and Kanban ticket pipeline (`Baru`, `Ditangani`, `Menunggu pengguna`, `Selesai`) with admin-only internal notes and NIM/email linking
- [x] Admin CRM UI views (`Beranda`, `Pengguna` + User 360, `Dukungan` Kanban, `AI & Penyedia`, `Audit`, `Pengaturan`) plus mock API parity

### P4: Error and health log + client telemetry
- [x] Migration `0012` (`error_events`), central Express error capture with `X-Request-Id` and PII/secret scrubbing, AI failure capture, and rate-limited `POST /api/telemetry/client-error`
- [x] `Galat` CRM view, error-to-ticket/user linking, client error reporter + React ErrorBoundary, and dashboard 24h error / AI failure KPIs (`AdminErrorsView`, `errorReporter`, `AdminOverviewView`, User 360 `recentErrors`, and ticket `linkedErrors`)

## Demo content

- [x] Demo/seed data is German language learning (DaF) content like original Laras

## Internationalisation (i18n)

Guide: [I18N-GUIDE.md](I18N-GUIDE.md)

- [x] Dependency-free, type-safe i18n engine under `src/i18n/` (`en` master/fallback catalog, `id` default catalog, lazy-loadable `LOCALES` registry, pure `core.ts` + `Intl.*` formatters, `I18nProvider` / `useI18n` / `useT` + non-hook `t`, `localStorage` persistence + cross-tab sync)
- [x] Accessible `LanguageSwitcher` (`compact` on LoginPage header next to `ThemeToggle`; `full` in `UserSettingsView`, kept separate from `users.language` instruction language)
- [x] Tooling & tests (`npm run i18n:check`, `npm run i18n:scan` with `--json`, `server/__tests__/i18nEngine.test.ts`, `server/__tests__/i18nCatalogs.test.ts`)
- [x] Conventions & migration guide (`docs/I18N-GUIDE.md`)
- [x] Pilot migration (`LoginPage`, `ThemeToggle`, `Toast`, `src/components/states/*`, `LanguageSwitcher` — 0 scanner findings)
- [x] Navigation labels (`src/shared/navigation.ts` + `navigation.test.ts`), sidebar/header user menu, command palette
- [x] Batch 2: settings, help and audit screens (`SettingsHelpAuditViews` settings/help/audit views, `CourseAuditTab`, `SupportInboxView`), with `ErrorBoundary`, `LarasLogo` alt/aria and `utils/saveError.ts`
- [x] Batch 2: chat (`FloatingChatWidget`, `MessagingDock`, `chat/ChatConversationBody`, `chat/LinkedInChatWindow`, `chat/chatShared`) and `AssistantDrawer`
- [x] Batch 2: account guards (`AccountGuards` forced password change and recovery email prompt, `RevertCredentialPage`)
- [x] Shared dialogs, forms, and `FloatingChatWidget`
- [x] Batch 3: lecturer Beranda (`HomeDashboard`), Kelas and course pages (`CoursesDirectoryView`, `CourseWorkspace`, `CourseOverviewTab`, `CourseAssignmentsTab`, `CourseRosterTab`, `CourseLiveTab`, `CourseGradesTab`, `CourseQATab`), Jadwal (`CalendarView`), AI Studio (`AIStudioView`) and Analitik and Research (`AnalyticsResearchView`), with weekday and month labels from `Intl` helpers
- [x] Batch 4: Tugas list and views (`TugasView`, `TugasList`, `GlobalGradesView`, `AssignmentDetailView`) and the grading studio (`GradingQueueView`, `grading/*`: modals, marked answer script, inspector, AI draft review, grade history), with grading status, severity, and filter labels translated through keys and shared grading validation messages translated by code (`describeGradingMessage`) while the English server text stays unchanged
- [x] Batch 5a: file manager, desktop and mobile (`CourseFilesView`, `CourseFilesMobile`, `FinderIcons`), with sidebar groups, view modes, sort keys, tag names, file kinds, context menu, sheets, version history, AI-context toggles, trash and upload dialogs translated through keys; file names, extracted text, and stored version and upload fallback labels stay as data
- [x] Batch 5b: activity builder, live class, and student practice (`ActivityBuilderView`, `ActivityElementRenderer`, `LiveClassView`, `StudentPracticeView`, `utils/liveDraft.ts`), with element types, inspector controls, pre-publish checklist codes (`publishIssues.ts`), conflict dialogs, live class tabs/statuses/read-only mirror, and student practice modes translated through keys; authored activity content, student answers, and stored version/block defaults stay as data
- [x] Batch 6a: admin dialogs, error log (`Galat`), and roster panel (`admin/ImpersonationDialogs`, `admin/AdminErrorsView`, `admin/RosterManagerPanel`, `shared/errorScrubbing`), with step-up/impersonation/account-action dialogs, Galat KPIs/filters/table/drawer, bulk NIM activation/OTP/reset-link flows, and 5xx toast reference helper routed through `t`/`Intl`; stored scrub placeholders (`[dihapus]`), language endonyms, error summaries, routes, request IDs, and error codes stay as data
- [x] Batch 6b: admin support board, User 360, AI settings, users directory, overview, placeholder, and CRM helpers (`admin/AdminSupportBoardView`, `admin/AdminUser360View`, `admin/AISettingsPanel`, `admin/AdminUsersView`, `admin/AdminOverviewView`, `admin/AdminAiProvidersView`, `admin/AdminPlaceholderView`, `admin/AdminSupportView`, `admin/AdminAuditView`, `shared/adminCrm.ts`), with pipeline/priority/source/role/account/enrolment/SLA/audit enums and relative age/SLA formatters routed through `t`/`Intl`; user data, ticket bodies/notes, DB audit text, provider names/model IDs/base URLs, routes, and HTTP codes stay as data
- [x] Student screens remaining (Beranda, Kelas, Tugas, Berkas — completed across Batches 3–5)
- [x] Admin console remaining (all admin console views migrated in Batches 6a–6b; `DevThemePage` and `utils/contrast.ts` intentionally left untranslated as developer-only tools)
- [x] Date and number formatting migration in `src/utils/formatters.ts` (delegate to `src/i18n` `Intl` helpers and `t`)
- [x] Batch 7: context action toasts & error fallbacks (`LMSContext`), date/time/greeting/status formatters (`utils/formatters.ts`), academic term explanation keys (`TERM_EXPLANATION_KEYS` in `shared/navigation.ts` and `CourseOverviewTab`), override-score `describeGradingMessage` codes (`shared/gradingRules.ts`, `GradingQueueView`, `GradingModals`), remaining straggler placeholders (`CourseAssignmentsTab`, `CourseFilesMobile`), locale-switching test (`server/__tests__/i18nLocaleSwitch.test.ts`), and finalized `docs/I18N-GUIDE.md`
- [ ] Server-originated messages (stable error codes mapped to client i18n keys, including annotation/field validation and paper-extract reasons)
- [ ] Server-side `users.ui_locale` preference column & sync (separate from `users.language` instruction language) + `Accept-Language` negotiation
- [ ] Translated email templates in `server/mailer.ts` (and localized document `<title>` / meta tags)
- [ ] Additional UI languages (`de`, others) via one catalog file + one `LOCALES` entry

