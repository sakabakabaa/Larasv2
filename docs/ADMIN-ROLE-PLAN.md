# Admin Role, CRM Dashboard, and Full-Control Impersonation Plan

## Executive Summary (10 Lines)

1. Introduce a third platform role `admin` alongside `dosen` and `mahasiswa` so platform operations move off lecturers without letting admins read grades or submissions by default.
2. Move support inbox, user/roster provisioning, AI provider/routing configuration, and the global audit log to `admin`, while lecturers keep course-scoped teaching, grading, files, analytics, and research export.
3. Add a CRM-style Admin workspace (`Beranda`, `Dukungan`, `Pengguna`, `AI & Penyedia`, `Audit`, `Galat`, `Pengaturan`) with User 360 profiles, SLA ticket pipeline, internal notes, and guest-ticket account linking.
4. Add a redacted `error_events` table, central Express 5xx/error capture with `X-Request-Id`, and a rate-limited client error endpoint feeding the `Galat` view and dashboard health KPIs.
5. Build two-mode audited impersonation ("Lihat" read-only default and "Kendali penuh" full control) launched from User 360 with step-up password verification, mandatory reason, and a 15-minute default timer.
6. Enforce impersonation server-side via `req.authActor` (admin) vs `req.authUser` (effective target) on `sessions`, blocking writes in "Lihat" mode, rejecting admin-to-admin impersonation, and expiring strictly per request.
7. Stamp `acted_by_admin` on mutations during impersonation and send mandatory email notifications plus single-use 24-hour revert links whenever an admin changes a user's email, password, or status.
8. Render a fixed top `ImpersonationBar` (`z-[80]`, `--impersonation-bar-h`) above header, sidebar, drawers, and modal backdrops with live countdown and cross-tab sync.
9. Grounded repo audit surfaced 6 critical realities: no `server/authStore.ts`, `GET /api/audit` is already lecturer-scoped (G9), `aiSettingsRepo` is lecturer-scoped today, `POST /api/support/report` is missing on the server, `POST /api/chat/threads/:id/reset-link` also issues reset links, and 158 client checks + binary server `!== 'dosen'` branches assume only two roles.
10. Deliver in 4 sequential phases (P1 Role/Routes/Schema -> P2 Impersonation/Step-Up/Revert -> P3 CRM/User 360/Tickets -> P4 Error Log/Telemetry), adding ~25 new/expanded `node:test` integration suites.

---

## 1. Verified Codebase Findings, Discrepancies, and Files Read

### 1.1 Files Read and Verified
- Server core & config: `server.ts` (4,978 lines), `server/config.ts`, `server/security.ts`, `server/mailer.ts`, `server/aiService.ts`, `package.json`.
- Database & migrations: `server/db/schema.ts`, `server/db/client.ts`, `server/db/seed.ts`, `drizzle/meta/_journal.json`, `drizzle/0008_lean_tiger_shark.sql`, `drizzle/meta/0008_snapshot.json`.
- Repositories: `server/repositories/usersRepo.ts`, `server/repositories/sessionsRepo.ts`, `server/repositories/auditRepo.ts`, `server/repositories/supportRepo.ts`, `server/repositories/guestSupportRepo.ts`, `server/repositories/enrollmentsRepo.ts`, `server/repositories/aiSettingsRepo.ts`, `server/repositories/gradesRepo.ts`, `server/repositories/submissionsRepo.ts`.
- Client shell, state, navigation & styles: `src/types/lms.ts`, `src/shared/navigation.ts`, `src/index.css`, `src/App.tsx`, `src/context/LMSContext.tsx`, `src/components/Sidebar.tsx`, `src/components/UserMenu.tsx`, `src/components/Toast.tsx`, `src/components/AssistantDrawer.tsx`, `src/components/CommandPalette.tsx`, `src/components/FloatingChatWidget.tsx`, `src/components/AccountGuards.tsx`, `src/components/SettingsHelpAuditViews.tsx`, `src/components/SupportInboxView.tsx`, `src/components/CourseRosterTab.tsx`, `src/components/AIStudioView.tsx`, `src/components/LiveClassView.tsx`.
- Data layer & tests: `src/data/api/http.ts`, `src/data/api/index.ts`, `src/data/api/types.ts`, `src/data/api/real/{index,auth,support,audit,ai,roster}.ts`, `src/data/api/mock/index.ts`, `server/__tests__/dataLayerBoundary.test.ts`.
- Documentation: `docs/security-audit.md`, `docs/IMPLEMENTATION-PLAN.md`, `docs/CHECKLIST.md`.

### 1.2 Verified Discrepancies vs. Initial Assumptions (and Smallest Adjustments)

1. **`server/authStore.ts` does not exist.**
   - *Fact:* Session management, 1-year sliding cookies (`larasv2_session`), SHA-256 token hashing, 30s rotation grace, reset tokens, email verification tokens, and idempotency keys live in `server/repositories/sessionsRepo.ts`, `server/repositories/usersRepo.ts`, `server/security.ts`, and `server.ts:118-242`.
   - *Adjustment:* Place impersonation/step-up token helpers in `server/repositories/sessionsRepo.ts` and `server/security.ts`, and middleware in `server.ts` (or a new `server/middleware/auth.ts`).

2. **`GET /api/audit` is already lecturer-scoped (G9), not global.**
   - *Fact:* `server.ts:4779-4789` already calls `auditRepo.listAuditLogsForLecturer(lecturer.id, ownedCourseIds, 250)` (`server/repositories/auditRepo.ts:102-122`). The unscoped `auditRepo.listAuditLogs(250)` (`auditRepo.ts:86`) is currently unused.
   - *Adjustment:* Move `GET /api/audit` to `requireAdmin` using `listAuditLogs` with server-side filters (category, actor, target user, impersonated-only, date range, pagination). Remove `Log Aktivitas` from the `dosen` `UserMenu` (`src/shared/navigation.ts:293-297`) per Decision A, or optionally retain a read-only `GET /api/courses/:courseId/audit` if lecturers still need per-course audit visibility. For `POST /api/audit` (`server.ts:4791`), `LMSContext.logServerAudit` (`src/context/LMSContext.tsx:629`) currently has zero external callers in `src/components/`; move `POST /api/audit` to `requireAdmin` (or restrict to `admin` + `support` client telemetry) so lecturers cannot forge platform audit logs.

3. **`aiSettingsRepo.ts` and `aiService.ts` scope AI providers and routing per lecturer.**
   - *Fact:* `aiSettingsRepo.getAiSettingsState(lecturerId)` (`server/repositories/aiSettingsRepo.ts:50-90`) filters `aiProviders` by `ownerId = lecturerId` and looks up `aiSettings.id = lecturerId ?? 'default'`. `server/aiService.ts:77-96` resolves providers and secrets using `options.lecturerId`.
   - *Conflict:* Moving `/api/ai/settings`, `/api/ai/providers*`, and `/api/ai/routing` to `admin` means lecturers can no longer create providers, yet `generateTextWithAI` for `lecturerAssistant`, `gradingDraft`, `fileSuggestions`, and `studentHelp` (`server.ts:4421, 4549, 4643, 4732, 4760`) still passes `lecturerId`.
   - *Smallest clean fix:* Make provider config and routing platform-global (`aiSettings.id = 'default'`; `aiProviders` listed globally regardless of creating admin `ownerId`), add an optional `scope`/`active` flag on `ai_providers`, keep `aiUsageDaily` recording per `lecturerId`/`studentId` + `feature` + `day`, and expose both daily totals and failed-call counts in admin `GET /api/ai/settings` and `Beranda`. In `AIStudioView.tsx`, remove or admin-gate the `AI Settings` tab for `dosen` (keeping `Lecturer Assistant` and `Agents & Recommendations` for `dosen`).

4. **Roster and Reset-Link UX currently live inside lecturer views and chat.**
   - *Fact:* `CourseRosterTab.tsx` uses `/api/roster/status`, `/api/roster/bulk-activate`, `/api/roster/verify-status`, `/api/roster/student/:id/reissue-password`, `/api/roster/reissue-passwords`, `/api/roster/student/:id/reset-link`, and `/api/roster/student/:id/language`. Additionally, `POST /api/chat/threads/:id/reset-link` (`server.ts:4021`) lets a lecturer issue a reset token inside a DM thread (`FloatingChatWidget.tsx`). Also `enrollmentsRepo.activateStudentByNimAtomic` (`server/repositories/enrollmentsRepo.ts:261-269`) falls back to enrolling in all courses owned by `params.lecturer.id` if `courseId` is omitted.
   - *Adjustment:* Move all `/api/roster/*` routes AND `POST /api/chat/threads/:id/reset-link` to `requireAdmin` (or retire the chat reset-link endpoint so reset links only issue from Admin User 360 / Ticket Pipeline). For `dosen`, `CourseRosterTab` keeps enrolled student read-only list (`GET /api/courses/:courseId/students` or workspace `students`) and full Attendance management (`/api/courses/:courseId/attendance`, `/api/attendance/:sessionId/status`). Update `activateStudentByNimAtomic` to accept an optional `courseIds?: string[]` and `actor: ServerUser` instead of assuming `lecturer.id` owns courses.

5. **`POST /api/support/report` is called by the client but missing in `server.ts`.**
   - *Fact:* `HelpReportView` (`src/components/SettingsHelpAuditViews.tsx:371`) calls `api.support.reportProblem`, which sends `POST /api/support/report` (`src/data/api/real/support.ts:78`), but no matching route exists in `server.ts`.
   - *Adjustment:* Implement `POST /api/support/report` (`requireAuth`, rate-limited, secret-redacted) to create an authenticated support ticket directly in the unified Admin ticket pipeline (`Baru` column, linked to `req.authUser!.id`).

6. **Binary `role !== 'dosen'` and `role === 'dosen' ? ... : ...` checks across server and client.**
   - *Fact:* `server.ts` falls through to student logic whenever `user.role !== 'dosen'` in `/api/workspace` (`L781`), `assertUserCanAccessCourse` (`L269`), `/api/assignments/:assignmentId/submit` (`L2404`, `L2448`), `/api/submissions/:submissionId/attachment-download` (`L2468`), `/api/submissions/:submissionId/feedback-read` (`L3038`), `/api/chat/threads` (`L3870`), `/api/chat/dm` (`L3903`), and `/api/ai/student-help` (`L4720`). On the client, `src/` has **158** binary role comparisons (`132` `'dosen'` + `26` `'mahasiswa'`) across 35 files.
   - *Adjustment:* Replace every fallback `!== 'dosen'` with explicit `=== 'mahasiswa'` vs `=== 'dosen'` vs `=== 'admin'`. When `admin` is NOT impersonating, all course/submission/grading/student endpoints return `403`. When `admin` IS impersonating, `req.authUser` is the target `dosen` or `mahasiswa`, so existing course-ownership and student-enrollment guards enforce exact target permissions automatically.

---

## 2. Phased Implementation Plan (P1 to P4)

| Phase | Size | Scope Summary | Dependencies | Rollback Note |
|---|---|---|---|---|
| **P1** | M | `admin` role, migration `0009`, first-admin bootstrap, route re-scoping (`roster`, `ai` config, `support/inbox`, `audit`), elimination of binary `!== 'dosen'` traps, admin nav skeleton | None | Revert commit; down-migrate or leave nullable columns; `users_role_check` keeps `dosen`/`mahasiswa` intact if no `admin` rows created |
| **P2** | L | Two-mode impersonation (`Lihat` & `Kendali penuh`), step-up auth (`step_up_until`), `acted_by_admin` stamping, email notices + 24h single-use revert tokens, fixed `ImpersonationBar` (`z-[80]`), cross-tab sync | P1 | Feature-flag `IMPERSONATION_ENABLED=false` disables `/api/admin/impersonation/*`; clear active impersonation columns on `sessions` |
| **P3** | L | Admin CRM dashboard (`Beranda`), `Pengguna` directory + User 360 page, `Dukungan` Kanban pipeline + internal notes + SLA + NIM/email ticket linking, `POST /api/support/report`, full `AI & Penyedia` + `Audit` admin views | P1 (P2 for "Masuk sebagai pengguna" trigger on User 360) | Route `/api/admin/*` stays behind `requireAdmin`; legacy lecturer fallback not needed once P1 shifts ownership |
| **P4** | M | `error_events` table, central Express error logger with `X-Request-Id` & PII redaction, `POST /api/telemetry/client-error`, `Galat` CRM page, ticket-to-error linking, dashboard 24h error & AI failure KPIs | P1, P3 | Disable error DB insert via `ERROR_LOG_ENABLED=false` while keeping `X-Request-Id` logging |

### Phase P1: Admin Role Foundation, Route Re-Scoping, and Binary-Role Cleanup (Size: M)
- **What ships:** `admin` role support in DB/auth/client, `ADMIN_BOOTSTRAP_*` provisioning, global AI config refactor, moved admin endpoints, explicit 3-role guards on server & client, minimal admin shell in `App.tsx` + `navigation.ts`.
- **Sequential tasks:**
  - **P1.1 Schema & Migration `0009`:** Update `server/db/schema.ts` (`users_role_check` includes `'admin'`, add `users.status` `'active'|'deactivated'`, `deactivated_at`, `deactivated_by`, `last_login_at`; add `acted_by_admin_id`, `acted_by_admin_name` to `audit_logs`, `grade_releases`). Generate idempotent `drizzle/0009_*.sql` preserving `prevId: "8da1fab3-6d97-4222-8b7b-66931437f528"` from `drizzle/meta/0008_snapshot.json`.
    - *Files:* `server/db/schema.ts`, `drizzle/0009_*.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0009_snapshot.json`.
  - **P1.2 First-Admin Seed, Bootstrap & Status Checks:** Update `server/db/seed.ts`, `server/config.ts`, `server/repositories/usersRepo.ts`, `server/repositories/sessionsRepo.ts` (`getAndRenewSession` rejects `deactivated` users and records `lastLoginAt` on login). Add `ADMIN_BOOTSTRAP_EMAIL` / `ADMIN_BOOTSTRAP_PASSWORD` handling plus break-glass CLI script `scripts/create-admin.ts`.
    - *Files:* `server/db/seed.ts`, `server/config.ts`, `server/repositories/usersRepo.ts`, `server/repositories/sessionsRepo.ts`, `package.json`.
  - **P1.3 Server Route Guards & Global AI Config Refactor:** Add `requireAdmin`, fix `assertUserCanAccessCourse`, `/api/workspace` (admin gets minimal metadata without grades/submissions), `/submit`, `/attachment-download`, `/feedback-read`, `/ws/chat`, `/api/chat/*`, `/api/ai/student-help`. Move `/api/roster/*`, `/api/chat/threads/:id/reset-link`, `/api/support/inbox*`, `/api/ai/settings`, `/api/ai/providers*`, `/api/ai/routing`, `GET /api/audit`, `POST /api/audit` to `requireAdmin`. Refactor `server/repositories/aiSettingsRepo.ts`, `server/aiService.ts`, `server/repositories/enrollmentsRepo.ts`, `server/repositories/guestSupportRepo.ts` (global admin inbox).
    - *Files:* `server.ts`, `server/repositories/aiSettingsRepo.ts`, `server/aiService.ts`, `server/repositories/enrollmentsRepo.ts`, `server/repositories/guestSupportRepo.ts`, `server/repositories/auditRepo.ts`.
  - **P1.4 Client Role & Navigation Alignment:** Update `UserRole`, `NavUserRole`, `AuthUser` in `src/types/lms.ts` & `src/shared/navigation.ts`; update `Sidebar.tsx`, `UserMenu.tsx`, `App.tsx`, `CourseRosterTab.tsx` (remove admin-only roster actions for `dosen`, keep attendance & read-only student roster), `AIStudioView.tsx` (hide Settings tab for `dosen`), `CommandPalette.tsx`, `FloatingChatWidget.tsx`, `AccountGuards.tsx`, and eliminate all unsafe `role !== 'dosen'` fallbacks across the 35 client files. Update `src/data/api/mock/` + `MockStore`.
    - *Files:* `src/types/lms.ts`, `src/shared/navigation.ts`, `src/context/LMSContext.tsx`, `src/App.tsx`, `src/components/{Sidebar,UserMenu,CourseRosterTab,AIStudioView,CommandPalette,FloatingChatWidget,AccountGuards,SettingsHelpAuditViews,HomeDashboard}.tsx`, `src/data/api/**`.
- **Acceptance criteria:** Admin signs in, sees admin sidebar (`Beranda, Dukungan, Pengguna, AI & Penyedia, Audit, Galat, Pengaturan`), cannot access `/api/courses`, `/api/submissions/*`, or `/api/grades/*` (403); lecturers get 403 on `/api/roster/*`, `/api/support/inbox*`, `/api/ai/providers*`, `/api/ai/settings`, `/api/ai/routing`, `/api/audit`; `npm run lint` and `npm test` pass including `dataLayerBoundary.test.ts`.
- **Tests to add:** `server/__tests__/adminAuthAndScoping.test.ts`, `server/__tests__/adminAiGlobalConfig.test.ts`, updates to `navigation.test.ts` and `auditSecurity.test.ts`.

### Phase P2: Two-Mode Impersonation, Step-Up Auth, `acted_by_admin`, and Credential Revert (Size: L)
- **What ships:** Read-only ("Lihat") and full-control ("Kendali penuh") impersonation from backend to top bar, step-up re-authentication, admin credential/account change endpoints with email notification & 24h revert links, and audit stamping.
- **Sequential tasks:**
  - **P2.1 Schema & Migration `0010`:** Add impersonation & step-up columns on `sessions` (`impersonating_user_id`, `impersonation_mode`, `impersonation_reason`, `impersonation_ticket_ref`, `impersonation_started_at`, `impersonation_expires_at`, `step_up_verified_at`), add `credential_change_notices` / `revert_tokens` table (hashed token, 24h expiry, old email/password hash backup, `used_at`), and add `acted_by_admin_id` / `acted_by_admin_name` to `submissions` (or `grade_releases` / `chat_messages`).
    - *Files:* `server/db/schema.ts`, `drizzle/0010_*.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0010_snapshot.json`.
  - **P2.2 Server Impersonation Engine & Step-Up Middleware:** Implement `req.authActor` (real admin) vs `req.authUser` (effective target) in `sessionsRepo.ts` + `server.ts`, per-request expiry enforcement (`409 IMPERSONATION_EXPIRED` or auto-exit on `/api/auth/session` + reject stale writes), strict read-only guard rejecting all non-GET mutations in `'view'` mode except `/api/admin/impersonation/stop|upgrade` and `/api/auth/logout`, idempotency actor-scoping (`adminId:effectiveId:mode`), `getAuditActor()` helper updating `auditRepo.appendAudit` and `gradesRepo` / `submissionsRepo` / `enrollmentsRepo` / `supportRepo` to stamp `acted_by_admin`.
    - *Files:* `server.ts`, `server/middleware/idempotency.ts`, `server/repositories/{sessionsRepo,auditRepo,gradesRepo,submissionsRepo,supportRepo}.ts`.
  - **P2.3 Impersonation, Step-Up, Account Mutation & Revert Endpoints:** Add `POST /api/admin/step-up`, `POST /api/admin/impersonation/start`, `POST /api/admin/impersonation/upgrade`, `POST /api/admin/impersonation/stop`, `PATCH /api/admin/users/:userId/email`, `POST /api/admin/users/:userId/password`, `POST /api/admin/users/:userId/deactivate`, `POST /api/admin/users/:userId/reactivate`, `POST /api/admin/users/:userId/recovery-reset`, `POST /api/auth/revert-credential-change` (public, token-gated, 24h single-use, restores previous email/password hash, revokes sessions, logs audit). Add email templates in `server/mailer.ts`.
    - *Files:* `server.ts`, `server/mailer.ts`, `server/repositories/usersRepo.ts`, `server/repositories/sessionsRepo.ts`.
  - **P2.4 Client `ImpersonationBar`, Layout Offsets, API & Sync:** Add `ImpersonationInfo` to `/api/auth/session` and `AuthApi`; add `AdminApi` impersonation/account methods (`real` + `mock`); build `ImpersonationBar.tsx` (`z-[80]`, `--impersonation-bar-h`, countdown `Sisa MM:SS`, upgrade modal, exit button), wire `--impersonation-bar-h` offsets into `src/index.css`, `App.tsx`, `Sidebar.tsx`, `AccountGuards.tsx`, `AssistantDrawer.tsx`, `CommandPalette.tsx`, `FloatingChatWidget.tsx`, `Toast.tsx`; clear `swrCache` and refresh workspace on impersonation start/upgrade/stop and cross-tab `BroadcastChannel` sync.
    - *Files:* `src/types/lms.ts`, `src/data/api/{types,index}.ts`, `src/data/api/real/admin.ts`, `src/data/api/mock/admin.ts`, `src/context/LMSContext.tsx`, `src/components/ImpersonationBar.tsx`, `src/index.css`, `src/App.tsx`, `src/components/{Sidebar,AccountGuards,AssistantDrawer,CommandPalette,FloatingChatWidget,Toast}.tsx`.
- **Acceptance criteria:** Admin in `Lihat` mode sees target's workspace, cannot submit/grade/mutate (403); upgrading or starting `Kendali penuh` requires valid admin password + reason; email/password change requires step-up <= 5 min old, fires notification + 24h revert link, and stamps `acted_by_admin` in audit/grade history; fixed bar never gets covered by modals/drawers at 390px and 1280px.
- **Tests to add:** `server/__tests__/impersonationSecurity.test.ts`, `server/__tests__/stepUpAndRevert.test.ts`, `server/__tests__/impersonationAuditStamping.test.ts`.

### Phase P3: CRM Dashboard, User 360, and Ticket Pipeline (Size: L)
- **What ships:** Unified support ticket pipeline (Kanban `Baru`, `Ditangani`, `Menunggu pengguna`, `Selesai`), internal notes, SLA timers, guest-to-account linking, `POST /api/support/report` integration, Users directory, User 360 profile + impersonation launcher, Admin `Beranda`, `AI & Penyedia`, `Audit`, `Pengaturan`.
- **Sequential tasks:**
  - **P3.1 Schema & Migration `0011`:** Extend `guest_support_threads` (or add `support_tickets` + `support_internal_notes` linked to `guest_support_threads` and authenticated user reports): `pipeline_status` (`'baru' | 'ditangani' | 'menunggu_pengguna' | 'selesai'`), `assignee_id`, `source` (`'guest' | 'in_app'`), `category`, `subject`, `sla_due_at`, `first_response_at`, `linked_user_id`; `support_internal_notes` table (`id`, `ticket_id`, `author_id`, `author_name`, `body`, `created_at`). Ensure `guestPoll` strictly filters out `support_internal_notes` and maps `pipeline_status` cleanly to `guestVisibleStatus`.
    - *Files:* `server/db/schema.ts`, `drizzle/0011_*.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0011_snapshot.json`.
  - **P3.2 CRM & Ticket Pipeline Backend:** Build `server/repositories/adminCrmRepo.ts` and extend `guestSupportRepo.ts`. Implement routes: `GET /api/admin/overview`, `GET /api/admin/users`, `GET /api/admin/users/:userId` (User 360 without grades/submissions!), `GET /api/admin/tickets`, `PATCH /api/admin/tickets/:ref`, `POST /api/admin/tickets/:ref/notes`, `POST /api/admin/tickets/:ref/link-user` (link by NIM or email), and `POST /api/support/report` (user problem report -> ticket).
    - *Files:* `server.ts`, `server/repositories/adminCrmRepo.ts`, `server/repositories/guestSupportRepo.ts`, `server/support/contracts.ts`.
  - **P3.3 Client Admin CRM Views & User 360:** Build `AdminOverviewView.tsx`, `AdminUsersView.tsx` (directory + User 360 detail + impersonation launch modal + credential/reset controls), `AdminSupportBoardView.tsx` (Kanban pipeline + thread drawer + internal notes + SLA badge + NIM/email linker), `AdminAiProvidersView.tsx` (reusing AI Settings/Model catalog + failed-call summary), `AdminAuditView.tsx` (global filterable log showing `actedByAdmin`). Wire `src/data/api/{real,mock}/admin.ts` + `App.tsx` + `CommandPalette.tsx` admin shortcuts.
    - *Files:* `src/components/admin/{AdminOverviewView,AdminUsersView,AdminUser360View,AdminSupportBoardView,AdminAiProvidersView,AdminAuditView}.tsx`, `src/data/api/**`, `src/App.tsx`, `src/components/CommandPalette.tsx`.
- **Acceptance criteria:** Admin sees real KPIs on `Beranda`, filters contacts by role/course/status/last login, opens User 360 (profile, enrollments, account health, open tickets, recent errors, timeline, zero grades/submissions), moves tickets across the 4 pipeline stages, adds internal notes invisible to guests/students, links a guest ticket by NIM/email, and launches impersonation directly from User 360.
- **Tests to add:** `server/__tests__/adminCrmAndUser360.test.ts`, `server/__tests__/ticketPipelineAndInternalNotes.test.ts`.

### Phase P4: Error & Health Log + Client Error Telemetry (Size: M)
- **What ships:** Persistent `error_events` table, upgraded central Express error handler with `X-Request-Id` and secret/PII scrubbing, rate-limited `POST /api/telemetry/client-error`, `Galat` admin page, and error-to-ticket linking.
- **Sequential tasks:**
  - **P4.1 Schema & Migration `0012`:** Create `error_events` table (`id`, `source` `'server'|'client'`, `route`, `method`, `status`, `request_id`, `error_code`, `summary`, `redacted_user_id`, `user_role`, `linked_user_id`, `linked_ticket_id`, `ai_provider_id`, `created_at`) with indexes on `(created_at)`, `(status)`, `(linked_user_id)`, `(linked_ticket_id)`.
    - *Files:* `server/db/schema.ts`, `drizzle/0012_*.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0012_snapshot.json`.
  - **P4.2 Central Server Error Logger & Client Telemetry Endpoint:** Create `server/repositories/errorEventsRepo.ts` and `server/errorLogger.ts` (uses `redactSecrets`, HMAC-hashes user IDs with dedicated salt or stores redacted display ID + optional `linked_user_id` reference without raw email/NIM/body/headers/tokens). Update `server.ts` request ID middleware (`X-Request-Id`) and central `/api` error handler (`server.ts:4825`), log failed AI calls with `ai_provider_id`, and add `POST /api/telemetry/client-error` (`requireAuth`, 30 req/5 min per user + IP, 8 KiB JSON limit). Add `GET /api/admin/errors` and `PATCH /api/admin/errors/:id/link`.
    - *Files:* `server.ts`, `server/errorLogger.ts`, `server/repositories/errorEventsRepo.ts`.
  - **P4.3 Client Error Reporter & `Galat` View:** Hook `http.ts` 5xx/network/unexpected failures + `window.onerror`/`unhandledrejection` (throttled, stripped of query tokens/passwords) into `api.telemetry.reportError`, build `AdminErrorsView.tsx` (`Galat`), wire `errors in 24h` and `failed AI calls` into `AdminOverviewView` and User 360 recent errors.
    - *Files:* `src/data/api/{http,types}.ts`, `src/data/api/{real,mock}/admin.ts`, `src/components/admin/AdminErrorsView.tsx`, `src/components/admin/{AdminOverviewView,AdminUser360View}.tsx`, `src/App.tsx`.
- **Acceptance criteria:** Triggering an unhandled server 500 or AI provider failure inserts a scrubbed `error_events` row with `request_id` while returning the generic 500 JSON; client error reports beyond rate limit return 429; zero secrets/tokens/bodies appear in stored `error_events`; Admin `Galat` filters and links errors to tickets/users.
- **Tests to add:** `server/__tests__/errorLogAndTelemetry.test.ts`.

---

## 3. Complete Route Audit and Client Role-Check Inventory

### 3.1 Complete Table of Every `requireDosen` Route in `server.ts` (79 Routes)

| # | Method | Path (`server.ts` line) | Current Guard | Proposed Guard | 1-Line Reason |
|---|---|---|---|---|---|
| 1 | `GET` | `/api/courses/:courseId/analytics` (L312) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Teaching analytics scoped to owning lecturer's course. |
| 2 | `GET` | `/api/courses/:courseId/research-export.csv` (L320) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Pseudonymous research CSV belongs to owning lecturer. |
| 3 | `POST` | `/api/courses` (L911) | `requireAuth, requireDosen` | Stays Lecturer | Lecturers create courses they own. |
| 4 | `PATCH` | `/api/courses/:courseId/rps` (L965) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Curriculum/RPS editing is course teaching work. |
| 5 | `POST` | `/api/courses/:courseId/rps/diff` (L982) | `requireAuth, requireDosen` | Stays Lecturer (own course) | RPS diff preview is course teaching work. |
| 6 | `POST` | `/api/courses/:courseId/rps/diff/resolve` (L994) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Resolving RPS diff belongs to owning lecturer. |
| 7 | `GET` | `/api/courses/:courseId/rps/coverage` (L1018) | `requireAuth, requireDosen` | Stays Lecturer (own course) | CPL/CPMK coverage belongs to owning lecturer. |
| 8 | `PATCH` | `/api/courses/:courseId/ai-limits` (L1034) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Per-course student AI hints/daily limits are pedagogical policy. |
| 9 | `POST` | `/api/courses/:courseId/announcements` (L1068) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Course announcements belong to owning lecturer. |
| 10 | `POST` | `/api/qa/:postId/replies/:replyId/verify` (L1157) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Verifying student Q&A replies is instructional. |
| 11 | `PATCH` | `/api/recommendations/:recId` (L1173) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Approving/dismissing teaching recommendations is course-scoped. |
| 12 | `POST` | `/api/courses/:courseId/agent-tasks` (L1213) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Course drafting agent tasks belong to owning lecturer. |
| 13 | `PATCH` | `/api/agent-tasks/:taskId` (L1243) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Approving/discarding course agent drafts stays with lecturer. |
| 14 | `POST` | `/api/courses/:courseId/lessons` (L1291) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Creating course lessons belongs to owning lecturer. |
| 15 | `PATCH` | `/api/lessons/:lessonId/elements` (L1342) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Editing lesson activity elements stays with lecturer. |
| 16 | `POST` | `/api/lessons/:lessonId/restore-version` (L1376) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Lesson version rollback stays with owning lecturer. |
| 17 | `POST` | `/api/courses/:courseId/attendance` (L1396) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Creating class attendance sessions is instructional. |
| 18 | `PATCH` | `/api/attendance/:sessionId/status` (L1417) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Marking student attendance stays with owning lecturer. |
| 19 | `POST` | `/api/courses/:courseId/live-sessions` (L1440) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Creating live class sessions belongs to owning lecturer. |
| 20 | `PATCH` | `/api/live-sessions/:sessionId/meta` (L1474) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Editing live session metadata stays with owning lecturer. |
| 21 | `PATCH` | `/api/live-sessions/:sessionId/elements` (L1496) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Editing live class elements stays with owning lecturer. |
| 22 | `GET` | `/api/live-sessions/:sessionId/versions` (L1538) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Reading live session version history stays with lecturer. |
| 23 | `POST` | `/api/live-sessions/:sessionId/restore-version` (L1553) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Restoring live session versions stays with lecturer. |
| 24 | `POST` | `/api/live-sessions/:sessionId/versions/:versionId/restore` (L1581) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Restoring specific live session snapshot stays with lecturer. |
| 25 | `POST` | `/api/live-sessions/:sessionId/publish` (L1604) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Publishing live class status stays with owning lecturer. |
| 26 | `POST` | `/api/builder/import-document` (L1634) | `requireAuth, requireDosen` | Stays Lecturer | Stateless document import for activity builder stays lecturer-only. |
| 27 | `POST` | `/api/live-sessions/:sessionId/view-as/:studentId` (L1785) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Audited live-class read-only student mirror stays lecturer-only. |
| 28 | `POST` | `/api/live-sessions/:sessionId/grade` (L1800) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Live class grading belongs strictly to owning lecturer. |
| 29 | `POST` | `/api/courses/:courseId/assignments` (L1874) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Creating course assignments stays with owning lecturer. |
| 30 | `PATCH` | `/api/assignments/:assignmentId/elements` (L2048) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Editing assignment elements/rubrics stays with lecturer. |
| 31 | `POST` | `/api/assignments/:assignmentId/restore-version` (L2111) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Restoring assignment versions stays with owning lecturer. |
| 32 | `POST` | `/api/assignments/:assignmentId/remind` (L2141) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Assignment submission reminders stay with owning lecturer. |
| 33 | `GET` | `/api/assignments/:assignmentId/participants` (L2168) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Viewing assignment participant matrix stays with lecturer. |
| 34 | `POST` | `/api/assignments/:assignmentId/paper-extract` (L2206) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Paper scan extraction for grading stays with owning lecturer. |
| 35 | `POST` | `/api/submissions/:submissionId/grade` (L2493) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Grading submissions stays lecturer-only (admin blocked unless impersonating). |
| 36 | `POST` | `/api/submissions/:submissionId/release` (L2548) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Releasing grades stays with owning lecturer. |
| 37 | `POST` | `/api/submissions/:submissionId/republish` (L2572) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Republishing edited grades stays with owning lecturer. |
| 38 | `POST` | `/api/submissions/:submissionId/unrelease` (L2597) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Retracting released grades stays with owning lecturer. |
| 39 | `POST` | `/api/grades/release-batch` (L2635) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Batch grade release stays scoped to lecturer's owned courses. |
| 40 | `POST` | `/api/submissions/:submissionId/override` (L2708) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Grade overrides belong to owning lecturer. |
| 41 | `GET` | `/api/submissions/:submissionId/grade-history` (L2748) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Submission grade history is hidden from admin by default. |
| 42 | `POST` | `/api/submissions/:submissionId/annotations` (L2759) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Adding grading annotations stays with owning lecturer. |
| 43 | `PATCH` | `/api/submissions/:submissionId/annotations/:annotationId` (L2802) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Editing grading annotations stays with owning lecturer. |
| 44 | `DELETE` | `/api/submissions/:submissionId/annotations/:annotationId` (L2847) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Deleting grading annotations stays with owning lecturer. |
| 45 | `POST` | `/api/submissions/:submissionId/ai-draft` (L2867) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Persisting AI grading drafts stays with owning lecturer. |
| 46 | `PATCH` | `/api/submissions/:submissionId/ai-draft/review` (L2925) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Reviewing AI draft findings stays with owning lecturer. |
| 47 | `POST` | `/api/submissions/:submissionId/ai-missed-error` (L2988) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Flagging missed grading errors stays with owning lecturer. |
| 48 | `POST` | `/api/courses/:courseId/folders` (L3064) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Course file folder creation stays with owning lecturer. |
| 49 | `PATCH` | `/api/folders/:folderId` (L3082) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Renaming course folders stays with owning lecturer. |
| 50 | `DELETE` | `/api/folders/:folderId` (L3100) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Deleting course folders stays with owning lecturer. |
| 51 | `POST` | `/api/courses/:courseId/files` (L3116) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Uploading course materials stays with owning lecturer. |
| 52 | `PATCH` | `/api/files/:fileId` (L3179) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Updating course file metadata/versions stays with lecturer. |
| 53 | `DELETE` | `/api/files/:fileId` (L3299) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Soft-deleting course files stays with owning lecturer. |
| 54 | `DELETE` | `/api/files/:fileId/permanent` (L3315) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Purging trashed course files stays with owning lecturer. |
| 55 | `POST` | `/api/files/:fileId/restore` (L3351) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Restoring trashed course files stays with owning lecturer. |
| 56 | `POST` | `/api/files/empty-trash` (L3367) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Emptying course trash stays scoped to lecturer's courses. |
| 57 | `GET` | `/api/roster/users` (L3448) | `requireAuth, requireDosen` | **Moves to Admin** | Platform user directory moves to Admin `Pengguna` (lecturers read course roster via `/api/workspace`). |
| 58 | `GET` | `/api/roster/status` (L3465) | `requireAuth, requireDosen` | **Moves to Admin** | Global/course activation status moves to Admin account ops (read-only list stays in `/api/workspace`). |
| 59 | `POST` | `/api/roster/bulk-activate` (L3493) | `requireAuth, requireDosen` | **Moves to Admin** | Bulk user/NIM provisioning and OTP generation moves to Admin. |
| 60 | `POST` | `/api/roster/verify-status` (L3548) | `requireAuth, requireDosen` | **Moves to Admin** | Uncertain batch recovery verification moves with bulk-activate to Admin. |
| 61 | `POST` | `/api/roster/student/:studentId/reissue-password` (L3575) | `requireAuth, requireDosen` | **Moves to Admin** | Reissuing one-time passwords is account management, owned by Admin. |
| 62 | `POST` | `/api/roster/reissue-passwords` (L3604) | `requireAuth, requireDosen` | **Moves to Admin** | Batch OTP reissue is account management, owned by Admin. |
| 63 | `POST` | `/api/roster/student/:studentId/reset-link` (L3656) | `requireAuth, requireDosen` | **Moves to Admin** | Password reset link issuance moves strictly to Admin. |
| 64 | `PATCH` | `/api/roster/student/:studentId/language` (L3702) | `requireAuth, requireDosen` | **Moves to Admin** | Mutating another user's account settings moves to Admin. |
| 65 | `POST` | `/api/chat/threads/:id/reset-link` (L4021) | `requireAuth, requireDosen` | **Moves to Admin** (or Retire) | Must move to Admin so lecturers cannot bypass reset-link move via DM chat. |
| 66 | `GET` | `/api/support/inbox` (L4193) | `requireAuth, requireDosen` | **Moves to Admin** | Support queue ownership moves globally from lecturers to Admin. |
| 67 | `POST` | `/api/support/inbox/:ref/action` (L4210) | `requireAuth, requireDosen` | **Moves to Admin** | Claim, release, verify, resolve, mark_read belong to Admin ticket ops. |
| 68 | `POST` | `/api/support/inbox/:ref/reply` (L4225) | `requireAuth, requireDosen` | **Moves to Admin** | Replying to guest/support tickets moves to Admin. |
| 69 | `POST` | `/api/support/inbox/:ref/reset-link` (L4236) | `requireAuth, requireDosen` | **Moves to Admin** | Support-verified password reset link issuance moves to Admin. |
| 70 | `GET` | `/api/ai/settings` (L4253) | `requireAuth, requireDosen` | **Moves to Admin** | Platform AI provider list, routing, and usage belong to Admin. |
| 71 | `POST` | `/api/ai/providers` (L4265) | `requireAuth, requireDosen` | **Moves to Admin** | Adding custom OpenAI-compatible providers & API keys moves to Admin. |
| 72 | `GET` | `/api/ai/providers/:id/models` (L4327) | `requireAuth, requireDosen` | **Moves to Admin** | Inspecting provider model catalogs moves to Admin. |
| 73 | `POST` | `/api/ai/providers/:id/test` (L4345) | `requireAuth, requireDosen` | **Moves to Admin** | Testing provider connectivity/secrets moves to Admin. |
| 74 | `PATCH` | `/api/ai/routing` (L4360) | `requireAuth, requireDosen` | **Moves to Admin** | Per-feature model routing and default provider selection move to Admin. |
| 75 | `POST` | `/api/ai/lecturer-assistant` (L4401) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Teaching co-pilot (draft RPS/assignment/summary) stays lecturer-only. |
| 76 | `POST` | `/api/ai/draft-evaluation` (L4477) | `requireAuth, requireDosen` | Stays Lecturer (own course) | AI grading draft accesses submissions, so stays lecturer-only. |
| 77 | `POST` | `/api/ai/file-suggestions` (L4624) | `requireAuth, requireDosen` | Stays Lecturer (own course) | Course file teaching suggestions stay lecturer-only. |
| 78 | `GET` | `/api/audit` (L4779) | `requireAuth, requireDosen` | **Moves to Admin** | Global audit log (via `listAuditLogs`) moves to Admin; lecturers no longer see global audit. |
| 79 | `POST` | `/api/audit` (L4791) | `requireAuth, requireDosen` | **Moves to Admin** | Prevent non-admins from injecting arbitrary platform audit rows; server writes all academic audits internally. |

### 3.2 Existing `requireAuth` & Upgrade Routes Requiring Explicit 3-Role Branching

| Method | Path (`server.ts` line) | Current Role Logic | Required Change for `admin` (Non-Impersonating vs. Impersonating) |
|---|---|---|---|
| `GET` | `/api/auth/session` (L351) | Returns `sanitizeUser(req.authUser)` | Return `user` (effective), `actor` (real admin if impersonating or null), and `impersonation` (`mode`, `expiresAt`, `reason`, `stepUpActiveUntil`). |
| `POST` | `/api/auth/bootstrap` (L373) | Accepts `role?: 'dosen'\|'mahasiswa'` | Keep `dosen`\|`mahasiswa` for demo workspace claim; handle `admin` separately via `ADMIN_BOOTSTRAP_*` / `scripts/create-admin.ts` so public bootstrap cannot mint admins. |
| `POST` | `/api/auth/login` (L413) | Verifies credentials for any role | Reject `status === 'deactivated'` (generic 401 or 403 disabled message), stamp `lastLoginAt = now`. |
| `POST` | `/api/auth/change-password` (L680), `PATCH /api/auth/settings` (L720), `POST /api/auth/recovery-email` (L569), `POST /api/auth/send-email-verification` (L612) | Uses `req.authUser!` | While in `'view'` impersonation: blocked by read-only middleware. While in `'full'` impersonation: allowed for target user, **requires step-up <= 5 min** for password/email/recovery changes, logs `acted_by_admin`, triggers email notice + 24h revert token. |
| `GET` | `/api/workspace` (L776) | `role === 'dosen' ? ... : enrollments` | Add explicit `if (user.role === 'admin')`: return empty course/submission/grade/assignment/student arrays (`courses: [], submissions: [], ...`) so admin NEVER receives grades or submissions unless impersonating! |
| `POST` | `/api/courses/:courseId/announcements/read` (L1091), `POST /api/courses/:courseId/qa` (L1104), `POST /api/qa/:postId/replies` (L1132), `POST /api/lessons/:lessonId/toggle-complete` (L1326), `GET /api/courses/:courseId/files` (L3282), `GET /api/files/:fileId/download-url` (L3389) | Calls `assertUserCanAccessCourse` (L261) which checks `role === 'dosen'` else enrollment | Update `assertUserCanAccessCourse` (L261): if `user.role === 'admin'`, return `{ ok: false, status: 403, error: 'Admin access requires user impersonation.' }`; only `dosen` (owner) or `mahasiswa` (enrolled) allowed. |
| `POST` | `/api/live-sessions/:sessionId/check-in` (L1707), `answer` (L1728), `submit` (L1761) | Enrollment / student checks | Explicitly require `user.role === 'mahasiswa'` (enrolled). Reject `admin` with 403. |
| `POST` | `/api/assignments/:assignmentId/submit` (L2268) | `if (user.role === 'dosen') ... else` + `maskForStudent: user.role !== 'dosen'` | Explicitly branch `dosen` vs `mahasiswa`; return 403 for `admin` (un-impersonated). |
| `GET` | `/api/submissions/:submissionId/attachment-download` (L2458) | `if (user.role === 'dosen') ... else if (existing.studentId !== user.id)` | Reject `user.role === 'admin'` with 403 (even though `existing.studentId !== user.id` would fail, fail explicitly before DB assumptions). |
| `POST` | `/api/submissions/:submissionId/feedback-read` (L3023) | `isStudent = user.role !== 'dosen'` | Explicitly require `user.role === 'dosen' || user.role === 'mahasiswa'`; `isStudent = user.role === 'mahasiswa'`. Reject `admin` with 403. |
| `GET` | `/api/chat/threads` (L3860), `POST /api/chat/dm` (L3891), `POST .../messages` (L3923), `read` (L3971), `reactions` (L3987), `/ws/chat` (L4883) | `user.role === 'dosen' ? mahasiswa : dosen` | When `user.role === 'admin'` (not impersonating), return empty threads/contacts (`[]`) and reject `/api/chat/dm` with 403 (admins communicate via Support Tickets, not course/student DM unless impersonating; and `/ws/chat` skips impersonated mutations in `'view'` mode). |
| `POST` | `/api/ai/student-help` (L4678) | `if (user.role === 'mahasiswa') ... else if (requestedCourseId)` | Reject `user.role === 'admin'` with 403 (`student-help` is for enrolled students or course-owning lecturers). |

### 3.3 Complete Client Role-Check Inventory (158 Occurrences Across 35 Files)

Verified via AST/regex scan across `src/`: **132** `role ===/!== 'dosen'` checks and **26** `role ===/!== 'mahasiswa'` checks.

| File (`src/...`) | `dosen` checks | `mahasiswa` checks | Migration Action |
|---|---|---|---|
| `shared/navigation.ts` | 12 | 0 | Extend `NavUserRole` to `'admin' \| 'dosen' \| 'mahasiswa'`; add Admin sidebar/mobile/header/UserMenu specs + role-aware redirects (`wawasan`/`builder`/`inbox` behavior). |
| `components/HomeDashboard.tsx` | 24 | 0 | Render only for `dosen`/`mahasiswa` (or delegate `role === 'admin'` to `AdminOverviewView` in `App.tsx`); guard any remaining `!== 'dosen'` with `=== 'mahasiswa'`. |
| `components/CourseFilesView.tsx` | 21 | 0 | Stays lecturer/student course view (reachable by admin only during impersonation); change `!== 'dosen'` to `=== 'mahasiswa'`. |
| `components/TugasView.tsx` | 10 | 3 | Lecturer/student view; replace `!== 'dosen'` with `=== 'mahasiswa'` and guard `perlu_dinilai` for `dosen`. |
| `components/CourseOverviewTab.tsx` | 8 | 2 | Lecturer/student view; replace any `!=='dosen'` fallback with `=== 'mahasiswa'`. |
| `components/CourseLiveTab.tsx` | 6 | 1 | Lecturer/student view; explicit `dosen` vs `mahasiswa`. |
| `components/CourseWorkspace.tsx` | 6 | 0 | Explicit `dosen` vs `mahasiswa` tab gating (`mahasiswa` tab stays lecturer-only; roster editing removed for `dosen`). |
| `components/CoursesDirectoryView.tsx` | 6 | 2 | Admin not shown courses directory unless impersonating; explicit `dosen` vs `mahasiswa`. |
| `components/CourseAssignmentsTab.tsx` | 5 | 1 | Explicit `dosen` vs `mahasiswa`. |
| `components/App.tsx` | 4 | 0 | Add Admin view routing (`beranda` -> `AdminOverviewView`, `dukungan`, `pengguna`, `user_360`, `ai_providers`, `audit`, `galat`, `settings`) + render `ImpersonationBar` above everything. |
| `components/AssistantDrawer.tsx` | 4 | 0 | Hide assistant trigger/drawer for un-impersonated `admin`; add `--impersonation-bar-h` top offset. |
| `components/FloatingChatWidget.tsx` | 4 | 0 | Hide/disable chat dock for un-impersonated `admin`; remove lecturer `sendChatResetLink` action (moved to admin). |
| `components/TugasList.tsx` | 4 | 1 | Explicit `dosen` vs `mahasiswa`. |
| `components/AssignmentDetailView.tsx` | 1 | 3 | Explicit `dosen` vs `mahasiswa`. |
| `components/LiveClassView.tsx` | 2 | 2 | Keep `dosen` `view-as` mirror and `mahasiswa` autosave; guard `admin` out unless impersonating. |
| `components/CommandPalette.tsx` | 2 | 0 | Add explicit `role === 'admin'` branch indexing Admin views + quick user search (never submissions/grades). |
| `components/AIStudioView.tsx` | 2 | 0 | Hide/remove `AI Settings` tab for `dosen` (now in Admin `AI & Penyedia`), keep Assistant + Agents. |
| `components/Sidebar.tsx` | 2 | 1 | Render Admin nav sections, support/error badges for `admin`, admin avatar fallback, and `--impersonation-bar-h` top offset. |
| `components/UserMenu.tsx` | 2 | 0 | Display `'Administrator'` label + avatar badge for `admin`; during impersonation clarify menu shows effective vs actor context. |
| `components/SettingsHelpAuditViews.tsx` | 1 | 0 | Show `'Administrator'` role subtitle in `UserSettingsView`; route `AuditLogsView` only for `admin`. |
| `context/LMSContext.tsx` | 1 | 3 | Track `authActor`, `impersonation`, `effectiveRole`, skip workspace course loading when `admin` not impersonating, poll admin unread counts for `admin` instead of `dosen`, subscribe to impersonation changes via `BroadcastChannel`. |
| `components/AccountGuards.tsx` | 0 | 1 | Keep recovery email prompt strictly for `mahasiswa`; offset `fixed inset-0` below `ImpersonationBar` if active. |
| `components/CourseFilesMobile.tsx` | 1 | 0 | Explicit `dosen` vs `mahasiswa`. |
| `components/CourseGradesTab.tsx` | 0 | 1 | Explicit `mahasiswa` check. |
| `components/CourseQATab.tsx` | 1 | 0 | Explicit `dosen` check. |
| `components/GlobalGradesView.tsx` | 1 | 4 | Explicit `dosen` vs `mahasiswa`. |
| `components/chat/ChatConversationBody.tsx` | 1 | 0 | Remove lecturer reset-link button or restrict to admin; explicit role label. |
| `data/api/mock/courses.ts` & `support.ts` | 1 | 1 | Mirror admin workspace/support behavior in `MockStore`. |
| *Note: `CourseRosterTab.tsx`* | 0 | 0 | Must also be refactored: remove bulk-activate, reset-link, reissue-password, language mutation controls (moved to Admin `Pengguna`) and keep read-only roster + attendance. |

---

## 4. Data Model, Drizzle Migrations, and First-Admin Bootstrap

### 4.1 Schema Additions (`server/db/schema.ts`)

1. **`users` table (`server/db/schema.ts:51`):**
   - Update CHECK `users_role_check`: `role IN ('admin', 'dosen', 'mahasiswa')`.
   - Add columns:
     - `status: text('status').notNull().default('active')` with CHECK `users_status_check` (`status IN ('active', 'deactivated')`).
     - `deactivatedAt: timestamp('deactivated_at', { withTimezone: true })`
     - `deactivatedBy: text('deactivated_by')`
     - `lastLoginAt: timestamp('last_login_at', { withTimezone: true })`
   - Update `qa_replies` (`qa_replies_role_check` can remain `'dosen'|'mahasiswa'` since admins don't post Q&A unless impersonating a lecturer/student), `chat_messages` (`chat_messages_sender_role_check` stays `'dosen'|'mahasiswa'|'guest'`), `guest_support_messages` (`sender_role IN ('guest', 'lecturer', 'admin')` so admin replies are distinct while `guestPoll` serializes both `'lecturer'` and `'admin'` cleanly to guest UI).

2. **`sessions` table (`server/db/schema.ts:91`):**
   - Keep `userId` as the **real authenticated account** (so an admin's session row always belongs to the admin).
   - Add impersonation & step-up columns (nullable):
     - `impersonatingUserId: text('impersonating_user_id').references(() => users.id, { onDelete: 'set null' })`
     - `impersonationMode: text('impersonation_mode')` (`CHECK (impersonation_mode IS NULL OR impersonation_mode IN ('view', 'full'))`)
     - `impersonationReason: text('impersonation_reason')`
     - `impersonationTicketRef: text('impersonation_ticket_ref')`
     - `impersonationStartedAt: timestamp('impersonation_started_at', { withTimezone: true })`
     - `impersonationExpiresAt: timestamp('impersonation_expires_at', { withTimezone: true })`
     - `stepUpVerifiedAt: timestamp('step_up_verified_at', { withTimezone: true })`
   - *Why on `sessions` instead of a second cookie:* Single-cookie simplicity (`larasv2_session`), atomic session rotation preserves impersonation state, `revokeAllSessionsForUser(adminId)` kills impersonation immediately, and `revokeAllSessionsForUser(targetId)` or deactivating target user immediately invalidates impersonation when middleware checks target status.

3. **`acted_by_admin` stamping (without rewriting every query):**
   - Add `actedByAdminId: text('acted_by_admin_id')` and `actedByAdminName: text('acted_by_admin_name')` to:
     - `audit_logs` (`server/db/schema.ts:779`)
     - `grade_releases` (`server/db/schema.ts`)
     - `submissions` (`last_acted_by_admin_id`, `last_acted_by_admin_name` for quick inspection without breaking existing `Submission` rows)
     - `guest_support_messages` / `chat_messages` (optional attribution)
   - *Clean injection mechanism:* Use Node's `AsyncLocalStorage<RequestActorContext>` in `server/requestContext.ts` bound once per HTTP request inside `attachSessionIfPresent` (holding `{ actorUser, effectiveUser, impersonationMode }`). `auditRepo.appendAudit()` and `gradesRepo.insertGradeReleaseRecord()` automatically read `getAuditActor()` when `actedByAdminId` is not explicitly passed, guaranteeing zero missed call sites across 40+ repo functions while keeping explicit overrides testable in unit tests.

4. **Support Ticket Pipeline (`guest_support_threads` extension + `support_internal_notes`):**
   - Extend `guest_support_threads` (or add columns directly so existing guest token/phantom crypto & limits keep working identically):
     - `source: text('source').notNull().default('guest')` (`CHECK IN ('guest', 'in_app')`)
     - `pipelineStatus: text('pipeline_status').notNull().default('baru')` (`CHECK IN ('baru', 'ditangani', 'menunggu_pengguna', 'selesai')`)
     - `assigneeId: text('assignee_id').references(() => users.id, { onDelete: 'set null' })`
     - `category: text('category')` (populated for `POST /api/support/report`)
     - `subject: text('subject')`
     - `firstResponseAt: timestamp('first_response_at', { withTimezone: true })`
     - `slaDueAt: timestamp('sla_due_at', { withTimezone: true })`
     - `linkedByAdminId: text('linked_by_admin_id')`
   - Note: `guest_support_threads.nimHash` and `ipHash` become nullable (`DROP NOT NULL`) for `source = 'in_app'` authenticated tickets!
   - New table `support_internal_notes`:
     - `id` (PK), `ticketId` (FK -> `guest_support_threads.id` cascade), `authorId` (FK -> `users.id` set null), `authorName`, `body` (max 4,000 chars, secret-redacted), `createdAt`, `updatedAt`. Strictly admin-only.

5. **Credential Change Notices & 24-Hour Revert Tokens (`credential_change_notices`):**
   - `id` (PK), `targetUserId` (FK -> `users.id` cascade), `actedByAdminId` (FK -> `users.id` set null), `changeKind` (`'email' | 'password' | 'recovery_reset' | 'deactivate'`), `revertTokenHash` (unique SHA-256 hex, raw token sent only in email link `/?revertCredential=<token>`), `previousEmail`, `previousEmailVerified`, `previousPasswordHash`, `previousPasswordHashAlgo`, `previousStatus`, `expiresAt` (created + 24h), `revertedAt`, `createdAt`.
   - Also extend `audit_logs_category_check` to include `'admin'` and `'impersonation'` (`('auth', 'roster', 'grades', 'ai', 'support', 'live_class', 'admin', 'impersonation')`).

6. **Error & Health Log (`error_events`):**
   - `id` (PK), `source` (`'server' | 'client'`), `route` (path pattern, max 240 chars, query strings stripped), `method` (max 12 chars), `status` (integer), `requestId` (max 100 chars), `errorCode` (max 80 chars), `summary` (redacted message, max 500 chars), `redactedUserId` (HMAC-SHA-256 prefix e.g. `usr_a1b2c3d4`, never raw email/NIM), `userRole`, `linkedUserId` (nullable FK -> `users.id` set null, populated on authenticated failures or admin link for User 360 correlation without storing PII in payload), `linkedTicketId` (nullable FK -> `guest_support_threads.id` set null), `aiProviderId` (nullable), `createdAt`.

### 4.2 Drizzle Migration Rules (`0009`..`0012`)
- Baseline `drizzle/meta/_journal.json` ends at `idx: 8`, `tag: "0008_lean_tiger_shark"`; `drizzle/meta/0008_snapshot.json` has `"id": "8da1fab3-6d97-4222-8b7b-66931437f528"`.
- Every new migration (`0009`..`0012`) MUST:
  - Chain `prevId` to the preceding snapshot's `id`.
  - Use `ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`.
  - Safely update CHECK constraints on live DBs via `ALTER TABLE ... DROP CONSTRAINT IF EXISTS ...; ALTER TABLE ... ADD CONSTRAINT ... CHECK (...);` (idempotent on re-run and safe against existing rows).
  - Never alter `0000` through `0008`.

### 4.3 First-Admin Bootstrap & Break-Glass Story
- **Dev / `SEED_DB=true`:** `server/db/seed.ts` seeds `adm-platform` (`email: admin@larasv2.test`, `role: 'admin'`) when `SEED_DB=true` and `DEMO_ADMIN_PASSWORD` (or fallback `DEMO_LECTURER_PASSWORD` ONLY in non-production `SEED_DB=true`). Note: `claimInitialWorkspacePassword` (`usersRepo.ts:99`) ONLY initializes null `passwordHash` rows for `dosen`/`mahasiswa` when no admin password exists, or if `ADMIN_BOOTSTRAP_PASSWORD` is provided, sets `adm-platform` cleanly without exposing a public "create admin" button on the login page.
- **Production:** Never accept `role: 'admin'` from `/api/auth/bootstrap`. On startup (or via explicit `npm run admin:create`), if `ADMIN_BOOTSTRAP_EMAIL` + `ADMIN_BOOTSTRAP_PASSWORD` (>= 12 chars) are set and zero active `admin` accounts exist, insert the initial admin once with `mustChangePassword: true` (or scrypt-hashed password), log `'Admin Bootstrapped'` to `audit_logs`, and ignore env vars once any admin exists.
- **Break-glass recovery:** Document an operator CLI command (`tsx scripts/create-admin.ts --email ... --reset-mfa-or-pw`) requiring direct shell/DB access (`DATABASE_URL` + `SESSION_SECRET`), which either reactivates a locked-out admin, issues a 15-min password reset token to stderr (never HTTP logs), or promotes/creates a break-glass admin while revoking all existing sessions for that account.

---

## 5. Server Design

### 5.1 Auth, Effective User, Impersonation State, and Step-Up Flow

```
Request -> verifyCsrfIfCookieAuth -> attachSessionIfPresent -> impersonationGuard -> blockIfMustChangePassword -> idempotencyMiddleware -> Route
```

- **`AuthedRequest` shape (`server.ts:121`):**
  ```ts
  interface ImpersonationContext {
    active: boolean;
    mode: 'view' | 'full';
    reason: string;
    ticketRef?: string | null;
    startedAt: Date;
    expiresAt: Date;
  }
  interface AuthedRequest extends Request {
    authActor?: usersRepo.ServerUser; // Always the real signed-in user (admin when impersonating)
    authUser?: usersRepo.ServerUser;  // Effective user (target user during active impersonation, else authActor)
    authToken?: string;
    authSession?: sessionsRepo.ServerSession;
    impersonation?: ImpersonationContext;
    stepUpVerifiedAt?: Date | null;
  }
  ```
- **Per-request resolution in `attachSessionIfPresent`:**
  1. Look up `sessions` joined to `users` (the `actor`). Reject if `actor.status === 'deactivated'` (delete session, 401).
  2. If `session.impersonatingUserId` is set:
     - Check `session.impersonationExpiresAt > now`. If expired: clear impersonation columns atomically on `sessions`. For `GET /api/auth/session`, return `{ authenticated: true, user: actor, impersonationExpired: true }`. For any other API request sent with `X-Impersonating: 1` (client header indicating UI thought it was impersonating), return **`409 { error: 'Sesi penyamaran telah berakhir.', code: 'IMPERSONATION_EXPIRED' }`** so a stale tab cannot silently execute a target-intended mutation as the admin!
     - Load target user. If missing, `status === 'deactivated'`, or `target.role === 'admin'`, clear impersonation and return `409 IMPERSONATION_ENDED`.
     - Set `req.authActor = actor`, `req.authUser = target`, `req.impersonation = { ... }`.
  3. Bind `RequestActorContext` via `AsyncLocalStorage` (`actorId: actor.id`, `effectiveUserId: req.authUser.id`, `impersonationMode`).
- **Read-only (`'view'`) enforcement middleware (`impersonationGuard`):**
  - Runs BEFORE `idempotencyMiddleware` and all route handlers.
  - If `req.impersonation?.active && req.impersonation.mode === 'view'`:
    - Reject every `POST`, `PUT`, `PATCH`, `DELETE` request with **`403 { error: 'Mode Lihat hanya-baca. Tingkatkan ke Kendali Penuh untuk mengubah data.', code: 'IMPERSONATION_READ_ONLY' }`**, EXCEPT an explicit allowlist:
      - `POST /api/admin/impersonation/stop`
      - `POST /api/admin/impersonation/upgrade`
      - `POST /api/auth/logout`
      - `POST /api/telemetry/client-error`
    - Note: Also reject WebSocket `typing` / mutating frames on `/ws/chat` if `mode === 'view'` (allow read-only presence/listening or disable WS connect in `'view'` mode).
- **Idempotency key scoping (`server/middleware/idempotency.ts`):**
  - Change `actorScope` from `userId` to `${authActor.id}:${authUser.id}:${impersonation?.mode ?? 'self'}` so an idempotency key from a normal session or `'view'` mode can never replay across impersonation contexts.
- **Step-up enforcement (`requireRecentStepUp`):**
  - Entering `'full'` mode (`start` with `mode: 'full'` or `upgrade`) requires `{ adminPassword, reason, ticketRef?, durationMinutes? }` (`durationMinutes` default `15`, min `5`, max `60`; `reason` required, min `5` chars, max `500`). Verifies `adminPassword` against `authActor.passwordHash` (rate-limited via `checkLoginRateLimit` / step-up limiter: 10 failures / 15 min per admin + IP), updates `sessions.stepUpVerifiedAt = now`.
  - Sensitive credential/account routes (`PATCH /api/auth/settings` changing email/recovery while impersonating, `POST /api/auth/change-password` while impersonating, `PATCH /api/admin/users/:userId/email`, `POST /api/admin/users/:userId/password`, `POST /api/admin/users/:userId/deactivate`, `POST /api/admin/users/:userId/role`) check `authSession.stepUpVerifiedAt` is within **5 minutes** (`now - stepUpVerifiedAt <= 5 * 60 * 1000`). If stale, return **`403 { error: 'Verifikasi ulang kata sandi diperlukan.', code: 'STEP_UP_REQUIRED' }`**.
  - On `POST /api/admin/step-up` (`{ password }`), verify against `req.authActor` and refresh `stepUpVerifiedAt = now`.
- **Mandatory email notice + 24h revert link:**
  - Whenever an admin changes a target user's email, password, recovery email, or deactivates the account (either via `/api/admin/users/:userId/*` or via `/api/auth/change-password` / `/api/auth/settings` while impersonating in `'full'` mode):
    1. Inside a transaction, record previous credentials (`previousEmail`, `previousPasswordHash`, `previousPasswordHashAlgo`, `previousStatus`) + `sha256Hex(rawRevertToken)` + `expiresAt = now + 24h` in `credential_change_notices`.
    2. Revoke all active sessions of the target user (for password/email/deactivate); note that the admin's own session row has `userId = admin.id`, so revoking `sessions.userId = target.id` logs out the target user's own devices without prematurely killing the admin's active impersonation session unless the admin deactivated the target!
    3. Send email via `server/mailer.ts` to the **previous email** (and new email if email changed) explaining which admin action occurred, timestamp, reason, and the single-use `/?revertCredential=<rawRevertToken>` link valid for 24 hours.

### 5.2 Complete Table of New Server Routes

| Method | Path | Guard & Auth | Rate Limit & Idempotency | Purpose |
|---|---|---|---|---|
| `GET` | `/api/admin/overview` | `requireAuth, requireAdmin` | Standard; GET | CRM KPIs (open tickets, oldest waiting age, 24h errors, failed AI calls, unactivated accounts). |
| `GET` | `/api/admin/users` | `requireAuth, requireAdmin` | Standard; GET | Search & filter users (`role`, `courseId`, `status`, `lastLoginWindow`, `q`, `page`, `pageSize`). |
| `GET` | `/api/admin/users/:userId` | `requireAuth, requireAdmin` | Standard; GET | User 360 profile, enrollments, account health, open tickets, recent errors, activity timeline (NO grades/submissions). |
| `PATCH` | `/api/admin/users/:userId/email` | `requireAuth, requireAdmin, requireRecentStepUp` | 20/15m per admin; Idempotent | Change user primary email, issue 24h revert notice to old & new email, audit `acted_by_admin`. |
| `POST` | `/api/admin/users/:userId/password` | `requireAuth, requireAdmin, requireRecentStepUp` | 20/15m per admin; Idempotent | Set/reset user password, revoke target sessions, issue 24h revert notice, audit. |
| `POST` | `/api/admin/users/:userId/deactivate` | `requireAuth, requireAdmin, requireRecentStepUp` | 20/15m per admin; Idempotent | Deactivate user (cannot target self or last admin), revoke target sessions + impersonations, send revert notice. |
| `POST` | `/api/admin/users/:userId/reactivate` | `requireAuth, requireAdmin, requireRecentStepUp` | 20/15m per admin; Idempotent | Reactivate deactivated user, audit. |
| `POST` | `/api/admin/users/:userId/recovery-reset` | `requireAuth, requireAdmin, requireRecentStepUp` | 20/15m per admin; Idempotent | Clear/reset recovery email state + trigger notice, audit. |
| `POST` | `/api/admin/step-up` | `requireAuth, requireActorAdmin` | 10 failed/15m per actor+IP; Idempotent | Re-verify admin's own password; refreshes 5-min `stepUpVerifiedAt` even while impersonating. |
| `POST` | `/api/admin/impersonation/start` | `requireAuth, requireAdmin` (not already impersonating) | 30/15m; Idempotent | Start `'view'` (default) or `'full'` (requires password + reason + duration <= 60m) for `dosen`/`mahasiswa`. |
| `POST` | `/api/admin/impersonation/upgrade` | `requireAuth, requireActorAdmin` (while `'view'`) | 10 failed/15m; Idempotent | Upgrade active `'view'` session to `'full'` with step-up password + reason. |
| `POST` | `/api/admin/impersonation/stop` | `requireAuth, requireActorAdmin` | Standard; Idempotent | Exit impersonation immediately, clear session columns, write `impersonation` audit row with duration. |
| `GET` | `/api/admin/tickets` | `requireAuth, requireAdmin` | Standard; GET | Ticket pipeline board data (`baru`, `ditangani`, `menunggu_pengguna`, `selesai`), SLA timers, assignee, notes. |
| `PATCH` | `/api/admin/tickets/:ref` | `requireAuth, requireAdmin` | Standard; Idempotent | Update pipeline stage, assignee, priority; records `firstResponseAt` & `audit_logs`. |
| `POST` | `/api/admin/tickets/:ref/notes` | `requireAuth, requireAdmin` | 60/5m; Idempotent | Append admin-only internal note (secret-redacted, never exposed to guests/students). |
| `POST` | `/api/admin/tickets/:ref/link-user` | `requireAuth, requireAdmin` | 30/5m; Idempotent | Link guest/anonymous ticket to user account by NIM or email; audit. |
| `POST` | `/api/support/report` | `requireAuth` | 15/15m per user; Idempotent | Existing client `reportProblem` target; creates `'in_app'` ticket in `'baru'` pipeline column. |
| `POST` | `/api/auth/revert-credential-change` | Public (unauthenticated token) | 20/15m per IP; Idempotent | Consumes single-use 24h revert token, restores previous email/password/status, revokes sessions, logs audit. |
| `POST` | `/api/telemetry/client-error` | `requireAuth` | 30/5m per user+IP; 8 KiB body cap | Stores scrubbed client error event in `error_events` (zero secrets/PII). |
| `GET` | `/api/admin/errors` | `requireAuth, requireAdmin` | Standard; GET | Paginated/filtered `error_events` list for `Galat` view. |
| `PATCH` | `/api/admin/errors/:id/link` | `requireAuth, requireAdmin` | Standard; Idempotent | Link error event to a user or support ticket for CRM correlation. |

---

## 6. Client Design

### 6.1 Navigation & Role Architecture (`src/shared/navigation.ts` & `src/components/Sidebar.tsx`)
- Extend `NavUserRole = 'admin' | 'dosen' | 'mahasiswa'` and `ActiveRoute` with admin views:
  - `beranda` (`AdminOverviewView` when `role === 'admin'`)
  - `dukungan` (`AdminSupportBoardView`)
  - `pengguna` (`AdminUsersView`, optional `userId?: string` -> `AdminUser360View`)
  - `ai_providers` (`AdminAiProvidersView`)
  - `audit` (`AdminAuditView`, now `role === 'admin'` only)
  - `galat` (`AdminErrorsView`)
  - `settings` (`UserSettingsView`, shared)
  - `revert` (`CredentialRevertBanner` via `/?revertCredential=...` on login/landing screen)
- **Admin Sidebar Sections (`getSidebarSections('admin')`):**
  1. Top: `Beranda`
  2. `Operasional`: `Dukungan` (badge: open + held tickets), `Pengguna`
  3. `Platform & Sistem`: `AI & Penyedia`, `Audit`, `Galat` (badge: 24h error count > 0)
  - Note: Include `Pengaturan` either in `Sistem` sidebar group AND in `UserMenu` (matching owner spec "Admin sidebar: Beranda, Dukungan, Pengguna, AI & Penyedia, Audit, Galat, Pengaturan"). Mobile bottom nav (`getMobileNavItems('admin')`): `Beranda`, `Dukungan`, `Pengguna`, `Galat`.
- **Redirects (`resolveRouteRedirect`):**
  - Any `admin` (not impersonating) visiting `kelas`, `course`, `tugas`, `assignment`, `berkas`, `latihan`, `live_class`, `builder`, `wawasan` redirects to `{ view: 'beranda' }` with `redirectedFrom` notice.
  - Legacy `support`/`inbox` -> `dukungan` for `admin` (or `beranda` for `dosen`/`mahasiswa`).
  - `dosen` visiting `audit`, `dukungan`, `pengguna`, `ai_providers`, `galat` redirects to `{ view: 'beranda' }`.

### 6.2 `ImpersonationBar`, Z-Index Hierarchy, and Responsive Layout Offsets
- **CSS Variables (`src/index.css`):**
  - Define `--impersonation-bar-h: 0px;` on `:root`; set `document.documentElement.style.setProperty('--impersonation-bar-h', active ? 'calc(44px + env(safe-area-inset-top, 0px))' : '0px')` while impersonating (use `52px` on `<640px` if wrapping to two compact rows, tracked cleanly via CSS media query or `ResizeObserver` on the bar!).
- **Visual Spec & Stacking (`src/components/ImpersonationBar.tsx`):**
  - `fixed top-0 inset-x-0 z-[80]` with `pt-[env(safe-area-inset-top)]`, semantic warning/danger solid contrast styling (`--semantic-warning-solid` for `Lihat` read-only, `--semantic-danger-solid` for `Kendali penuh`, using `--on-warning-solid` / `--on-danger-solid` white text for WCAG AA contrast in both light and dark modes).
  - Copy: `"Anda sedang menyamar sebagai <Nama> (<peran>)"` + pill `"Mode Lihat"` or `"Kendali penuh"` + live timer `"Sisa MM:SS"` + `"Tingkatkan"` (when in `'view'`) + `"Keluar penyamaran"`.
  - When timer hits `< 120s`, pulse subtle warning; on expiry, clear local impersonation state immediately, call `refreshSession()`, invalidate `swrCache`, and return admin to User 360.
- **Exact Layout & Fixed-Overlay Adjustments (verified against `src/App.tsx`, `src/components/Sidebar.tsx`, etc.):**
  - Main shell (`App.tsx:182`): add `pt-[var(--impersonation-bar-h)]`.
  - Sticky `<header>` (`App.tsx:192`): change `sticky top-0` -> `sticky top-[var(--impersonation-bar-h)] z-30`.
  - Desktop `Sidebar` (`Sidebar.tsx`): change `lg:sticky lg:top-0 lg:h-screen` -> `lg:sticky lg:top-[var(--impersonation-bar-h)] lg:h-[calc(100vh-var(--impersonation-bar-h))]`.
  - Full-screen overlays (`fixed inset-0`) must sit **below** `ImpersonationBar` (`z-[80]`) and offset `top-[var(--impersonation-bar-h)]` so the banner ALWAYS remains visible and clickable above modal backdrops:
    - Mobile Sidebar drawer (`Sidebar.tsx:355`, currently `z-50`): `top-[var(--impersonation-bar-h)] z-50`.
    - `AccountGuards` (`AccountGuards.tsx:50, 147`, currently `z-50`): `top-[var(--impersonation-bar-h)] z-50` (note: also if admin is impersonating a `mustChangePassword` user in `Lihat` mode, `ImpersonationBar` stays on top so admin can click "Keluar penyamaran" instead of being trapped!).
    - `AssistantDrawer` (`AssistantDrawer.tsx:35`, `z-50`): `top-[var(--impersonation-bar-h)] z-50`.
    - `CommandPalette` (`CommandPalette.tsx:165`, `z-50`): `top-[var(--impersonation-bar-h)] z-50`.
    - Mobile full-screen `FloatingChatWidget` (`FloatingChatWidget.tsx:1129`, `z-50`) and its image lightbox (`FloatingChatWidget.tsx:1272`, currently `z-[70]` -> raise `ImpersonationBar` to `z-[80]` or lower lightbox to `z-[60]`!). Raising `ImpersonationBar` to **`z-[80]`** guarantees it beats `z-50` modals, `ConfirmDialog`/`ConflictDialog`, `GradingModals`, `CourseFilesMobile` (`z-50`), and `FloatingChatWidget` (`z-[70]`)!
    - `ToastContainer` (`Toast.tsx:10`, `z-50`): remains `z-50` at bottom-right.

### 6.3 Data Layer (`src/data/api/`) & `LMSContext` Compliance
- Add `AdminApi` and `TelemetryApi` interfaces to `src/data/api/types.ts`, implemented in `src/data/api/real/admin.ts` + `src/data/api/mock/admin.ts`, registered in `src/data/api/real/index.ts` and `src/data/api/mock/index.ts`.
- All requests continue using `rawApiRequest` (which auto-sends `X-Requested-With: LarasApp`, `Bearer` token, and `X-Request-Id`), keeping `server/__tests__/dataLayerBoundary.test.ts` (zero raw `fetch(` or `seedData` outside `src/data/api/`) 100% green.
- Add `X-Impersonating: 1` header in `src/data/api/http.ts` when client state believes impersonation is active so the server can reject stale-tab writes with `409 IMPERSONATION_EXPIRED`.
- Extend `broadcastAuthChange` (`LMSContext.tsx:764`) with `{ type: 'impersonation_change', actorId, targetId, mode }` so opening/closing impersonation in one tab updates all tabs cleanly and clears `swrCache` + `clearDomainState()`.

---

## 7. Security Analysis (8 Threat Models & Mitigations)

1. **Admin reading student grades or submissions without impersonation:**
   - *Control:* `GET /api/workspace` checks `user.role === 'admin'` explicitly and returns empty academic arrays; all `/api/courses/*`, `/api/submissions/*`, `/api/assignments/*`, `/api/grades/*`, `/api/live-sessions/*`, `/api/files/*`, `/api/analytics/*` routes either require `dosen`/`mahasiswa` explicitly or `assertUserCanAccessCourse` (which denies un-impersonated `admin` with 403); `GET /api/admin/users/:userId` (User 360) queries only `users`, `enrollments` (course code/title/status), `guest_support_threads`, `error_events`, and `audit_logs`, never `submissions` or `grade_releases`.
2. **Read-only (`Lihat`) impersonation mutation bypass:**
   - *Control:* `impersonationGuard` middleware runs before `idempotencyMiddleware` and every route handler, returning 403 `IMPERSONATION_READ_ONLY` on all `POST`/`PUT`/`PATCH`/`DELETE` requests except `/stop`, `/upgrade`, `/logout`, `/telemetry/client-error`. WebSocket `/ws/chat` drops mutating frames during `'view'` mode. Client disabling of buttons is purely UX convenience.
3. **Admin-to-admin impersonation, chaining, or privilege escalation:**
   - *Control:* `/api/admin/impersonation/start` rejects targets where `target.role === 'admin'` or `target.status !== 'active'`, and rejects if `req.impersonation?.active` is already true (must stop first, preventing nested impersonation). While impersonating, `requireAdmin` checks `req.authUser!.role === 'admin'` (NOT `req.authActor`), so an impersonating admin CANNOT call `/api/admin/*` routes (except `/stop`, `/upgrade`, `/step-up`) or promote the target user to `admin`.
4. **Impersonation expiry race & multi-tab stale state:**
   - *Control:* `impersonationExpiresAt` is enforced on every request inside `attachSessionIfPresent`. If expired and client sends `X-Impersonating: 1`, server returns `409 IMPERSONATION_EXPIRED` after clearing session columns, preventing a stale tab from executing a mutation as the admin account. `BroadcastChannel` propagates `stop`/`start` across tabs immediately and wipes `swrCache`.
5. **Step-up brute force or replay:**
   - *Control:* Step-up verification (`start` with `'full'`, `upgrade`, `POST /api/admin/step-up`) shares strict rate-limiting (10 failed attempts per 15 min per actorId + client IP with `Retry-After`), never caches passwords, stores only `stepUpVerifiedAt` timestamp in server-side PostgreSQL `sessions` row, and enforces a 5-minute TTL on credential/status mutations (`STEP_UP_REQUIRED`).
6. **Secret/PII leakage in `error_events` or `audit_logs`:**
   - *Control:* `POST /api/telemetry/client-error` caps payload at 8 KiB, strips query strings from URLs, rejects unknown fields, scrubs text with `redactSecrets()` (Bearer tokens, JWTs, API keys, passwords, NIMs), and hashes `redactedUserId` via HMAC rather than storing emails/NIMs/request bodies/cookies/headers. Server error handler keeps generic 500 JSON externally and scrubs stack/message internally.
7. **Account takeover abuse by rogue or compromised admin:**
   - *Control:* Changing email, password, recovery, or deactivating a user requires step-up auth (<= 5 min), mandatory `acted_by_admin` audit log, immediate session revocation on target user, mandatory email notice to the user's **previous** email (and new email), and a single-use SHA-256-hashed 24-hour revert link (`/?revertCredential=...`) that restores prior credentials/email and revokes sessions.
8. **Idempotency replay & client cache poisoning across impersonation switches:**
   - *Control:* `idempotencyMiddleware` keys on `${authActor.id}:${authUser.id}:${mode}` so replaying `requestId` across admin/target boundaries never hits another user's cached response. Client clears `swrCache` and `clearDomainState()` on every impersonation start, mode upgrade, and stop.

---

## 8. Concrete Ordered Test Plan (13+ Scenarios)

All tests use `node:test` + Express + in-memory PGlite (`npm test`). Ordered to match P1 -> P4:

1. **Admin bootstrap & break-glass (`adminAuthAndScoping.test.ts`):** First-admin env bootstrap creates initial admin once; public `/api/auth/bootstrap` rejects `role: 'admin'`; deactivated users receive 401/403 on login and existing sessions terminate immediately.
2. **Route re-scoping & zero-grade isolation (`adminAuthAndScoping.test.ts`):** Un-impersonated admin gets 403 on `/api/courses`, `/api/submissions/*`, `/api/grades/*`, `/api/live-sessions/*`, `/api/assignments/*/submit`, `/api/ai/lecturer-assistant`, `/api/ai/draft-evaluation`; `/api/workspace` returns empty academic arrays for admin; lecturer gets 403 on `/api/roster/*`, `/api/chat/threads/:id/reset-link`, `/api/support/inbox*`, `/api/ai/settings`, `/api/ai/providers*`, `/api/ai/routing`, `GET /api/audit`.
3. **Global AI config compatibility (`adminAiGlobalConfig.test.ts`):** Admin adds OpenAI-compatible provider & updates routing; lecturer's `lecturerAssistant` / `draftEvaluation` and student's `studentHelp` resolve the global admin-configured routing without needing lecturer-owned provider rows.
4. **Impersonation start rules & anti-escalation (`impersonationSecurity.test.ts`):** Starting `'view'` works without password; starting `'full'` without password or reason fails (400/403); impersonating another `'admin'` fails (403); nested impersonation fails (409); while impersonating `dosen`/`mahasiswa`, `/api/admin/*` (except `/stop`, `/upgrade`, `/step-up`) returns 403.
5. **Read-only (`Lihat`) enforcement (`impersonationSecurity.test.ts`):** Every mutating HTTP method (`POST`, `PATCH`, `DELETE`) in `'view'` mode returns 403 `IMPERSONATION_READ_ONLY` except `/stop`, `/upgrade`, `/logout`, `/telemetry/client-error`, while `GET` endpoints return target's exact scoped data.
6. **Impersonation expiry & stale-tab protection (`impersonationSecurity.test.ts`):** Fast-forwarding past `impersonationExpiresAt` causes subsequent requests with `X-Impersonating: 1` to fail with `409 IMPERSONATION_EXPIRED`, clears impersonation columns on session, and prevents executing target-intended writes as admin.
7. **Step-up 5-minute window & brute-force limit (`stepUpAndRevert.test.ts`):** Credential changes fail with `403 STEP_UP_REQUIRED` when `stepUpVerifiedAt` is > 5 minutes old; `POST /api/admin/step-up` with wrong password triggers rate limit after 10 failures; valid password unlocks credential mutations.
8. **Full-control email/password change, notices & 24h revert (`stepUpAndRevert.test.ts`):** Admin changes target user email and password -> target's active sessions revoke -> email notices dispatch -> consuming revert token once restores original email + password hash + revokes sessions; re-using revert token returns 410; expired (>24h) revert token returns 410.
9. **`acted_by_admin` audit & grade-release stamping (`impersonationAuditStamping.test.ts`):** Impersonated lecturer grading/releasing a submission stamps `acted_by_admin_id` & `acted_by_admin_name` on both `audit_logs` and `grade_releases`; exiting impersonation stops stamping `acted_by_admin`.
10. **Idempotency isolation across impersonation (`impersonationSecurity.test.ts`):** Reusing the same `X-Request-Id` between admin self-session and impersonated target session does not replay across actors.
11. **User 360 privacy & CRM directory filtering (`adminCrmAndUser360.test.ts`):** `GET /api/admin/users` filters by role/course/status/lastLoginAt; `GET /api/admin/users/:id` returns enrollments, account health, open tickets, recent errors, and audit timeline with zero grade scores or submission payloads.
12. **Ticket pipeline, internal notes & NIM/email linking (`ticketPipelineAndInternalNotes.test.ts`):** `POST /api/support/report` creates an `'in_app'` ticket in `baru`; guest ticket moves through `baru -> ditangani -> menunggu_pengguna -> selesai`; internal notes save & redact secrets and NEVER appear in `GET /api/support/guest/poll`; linking guest ticket by NIM or email updates `studentId` and User 360 open tickets.
13. **Error log scrubbing, `X-Request-Id` & client telemetry rate limit (`errorLogAndTelemetry.test.ts`):** Server 500 writes scrubbed `error_events` row with `request_id` while returning generic 500 JSON; client telemetry strips secrets/tokens/NIMs, rejects >8 KiB, enforces rate limit (429), and links errors to tickets.
14. **Boundary & navigation parity (`dataLayerBoundary.test.ts`, `navigation.test.ts`):** Verify zero raw `fetch(`/`seedData` leaks outside `src/data/api/` and full `'admin'` navigation/redirect coverage.

---

## 9. Risks, Deployed DB Migration Notes, and Open Questions

### 9.1 Top Risks
1. **Binary role checks regressing un-impersonated `admin`:** Missing even one of the 158 client or 10 server `!== 'dosen'` checks could render student UI or fall into student enrollment branches. *Mitigation:* grep check in CI/test asserting zero `!== 'dosen'` branches remain without explicit `=== 'mahasiswa'` handling.
2. **Global AI config transition breaking in-flight lecturer setups:** Existing DBs have `aiProviders.ownerId = lecturerId` and `aiSettings.id = lecturerId`. *Mitigation:* Migration `0009` (or startup backfill) promotes the first lecturer's active `ai_settings` row to `'default'` if `'default'` does not yet exist, preserving existing keys and routing seamlessly.
3. **Z-index / viewport collisions with `ImpersonationBar`:** Fixed overlays (`AccountGuards`, `CommandPalette`, `AssistantDrawer`, mobile `FloatingChatWidget` lightbox at `z-[70]`) could cover the bar on 390px viewports. *Mitigation:* `ImpersonationBar` at `z-[80]` + `--impersonation-bar-h` CSS variable tested visually at 390px and 1280px.
4. **Long-running impersonation tabs going stale:** Admin leaves tab open past 15m and clicks a button expecting it to run as target. *Mitigation:* `X-Impersonating: 1` header triggers `409 IMPERSONATION_EXPIRED`, forcing UI refresh back to admin context.
5. **Dual migration engine / existing live Postgres:** Deployed Postgres may already have rows matching `users` and `guest_support_threads`. *Mitigation:* All `ALTER TABLE` / `DROP CONSTRAINT` / `ADD CONSTRAINT` statements must be idempotent (`IF NOT EXISTS`), and `guest_support_threads.nim_hash` / `ip_hash` `DROP NOT NULL` must be safe on existing rows.

### 9.2 Deployed DB Migration Notes
- Run `npm run db:generate` to keep `drizzle/meta/_journal.json` and snapshot `prevId` chain valid (`0008` id `8da1fab3-6d97-4222-8b7b-66931437f528` -> `0009` -> `0010` -> `0011` -> `0012`).
- Backfill step in `0009`: if `ai_settings` has no `'default'` row but has a lecturer row, copy routing/defaultProviderId to `'default'` (`ON CONFLICT DO NOTHING`) so deployed AI features keep working immediately after deploy.
- Always configure `ADMIN_BOOTSTRAP_EMAIL` and `ADMIN_BOOTSTRAP_PASSWORD` (or run `scripts/create-admin.ts`) on first deploy so an active admin exists before lecturers lose `/api/roster/*` and `/api/ai/settings` access.

### 9.3 Ordered Open Questions (Owner Decisions Needed Before Coding)
1. **Lecturer `Log Aktivitas` (`UserMenu` -> `audit`):** When `GET /api/audit` moves to `admin`, should `Log Aktivitas` be removed entirely from the lecturer `UserMenu`, or should lecturers retain a course-scoped read-only `GET /api/courses/:courseId/audit` tab inside each course?
2. **Existing lecturer-created `CourseRosterTab` workflows:** Once `/api/roster/*` moves to `admin`, if a lecturer needs a new student added mid-semester, is submitting an in-app Admin ticket (`Dukungan`) the intended workflow, or should lecturers keep a read-only enrollment request button?
3. **DM Chat vs. Admin User 360:** In `FloatingChatWidget`, lecturers currently have `sendChatResetLink` (`POST /api/chat/threads/:id/reset-link`). Confirm retiring that button in chat completely so all reset links come strictly from Admin User 360 / Ticket Pipeline.
4. **AI Settings migration on existing production data:** Should existing lecturer-added `ai_providers` rows become visible to Admin as global providers immediately upon `0009` deployment?
5. **Reverting an impersonated credential change by email link:** Confirm that clicking `/?revertCredential=<token>` should work **without** requiring the victim to sign in (since their password/email may have been changed), protected by the single-use 256-bit token + 24h TTL + full session revocation.

---

## 10. Effort Estimate per Phase (Agent-Tasks)

Using the repo's execution convention (`1 agent-task` = 1 focused Hydrogen or Luna branch + tests + 1 review round):

| Phase | Agent-Tasks | Breakdown |
|---|---|---|
| **P1 (Role, Schema, Routes, Binary-Role Cleanup)** | **4 tasks** | T1: Schema + `0009` + first-admin bootstrap (Luna); T2: `server.ts` route moves + binary-role fixes + global AI repo refactor (Luna); T3: Client `navigation.ts`, `LMSContext`, `CourseRosterTab`, `AIStudioView`, 3-role sweep + mock parity (Hydrogen/Luna); T4: P1 test suite + `npm run lint` verification (Hydrogen). |
| **P2 (Two-Mode Impersonation, Step-Up, Revert)** | **4 tasks** | T5: Schema + `0010` + `sessionsRepo` impersonation/step-up + `RequestActorContext` (Luna); T6: `impersonationGuard`, idempotency scoping, admin impersonation/account routes + 24h revert + mailer (Luna); T7: `ImpersonationBar` (`z-[80]`), `--impersonation-bar-h` offsets, `LMSContext` cross-tab sync, `AdminApi` real+mock (Hydrogen); T8: Impersonation/step-up/revert/audit-stamping tests + 390px/1280px UI check (Luna/Hydrogen). |
| **P3 (CRM Dashboard, User 360, Ticket Pipeline)** | **4 tasks** | T9: Schema + `0011` + `adminCrmRepo` + `guestSupportRepo` pipeline/notes/linking + `POST /api/support/report` (Luna); T10: `AdminOverviewView`, `AdminUsersView`, `AdminUser360View` + impersonation launch modal (Hydrogen); T11: `AdminSupportBoardView` Kanban, `AdminAiProvidersView`, `AdminAuditView` + `AdminApi` real+mock (Hydrogen); T12: CRM/User 360/ticket pipeline/internal notes tests (Luna). |
| **P4 (Error & Health Log + Client Telemetry)** | **2 tasks** | T13: Schema + `0012` + `errorEventsRepo` + `server.ts` error handler & `POST /api/telemetry/client-error` + `http.ts` client hook (Luna); T14: `AdminErrorsView` (`Galat`), `Beranda`/User 360 KPI wiring, error-log & telemetry tests (Hydrogen). |
| **Total** | **14 agent-tasks** | Recommended sequential wave order: P1 -> P2 -> P3 -> P4 (P3 UI shells may start after P1 merges, wiring impersonation launcher after P2). |
