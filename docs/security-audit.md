# Security audit: Express routes

Audited `server.ts` route registrations on 2026-11-26. Route-level auth and role middleware were checked alongside handler-level course, resource, session, and capability-token checks. Error and mail logging were changed to omit error payloads and message contents, which may contain secrets. No raw API keys, passwords, reset tokens, or support tokens are intentionally logged.

| Route | Auth | Role | Ownership | Verdict |
|---|---|---|---|---|
| `GET /api/health` | Public | N/A | None required | Pass |
| `GET /api/courses/:courseId/analytics` | Required | Lecturer | Course owner or enrolled member in handler | Pass |
| `GET /api/courses/:courseId/research-export.csv` | Required | Lecturer | Course owner or enrolled member in handler | Pass |
| `GET /robots.txt` | Public | N/A | None required | Pass |
| `GET /sitemap.xml` | Public | N/A | None required | Pass |
| `GET /api/auth/session` | Public | N/A | Session / participant scope | Pass |
| `POST /api/auth/bootstrap` | Public | N/A | Session / participant scope | Pass |
| `POST /api/auth/login` | Public | N/A | Session / participant scope | Pass |
| `POST /api/auth/logout` | Public | N/A | Session / participant scope | Pass |
| `POST /api/auth/forgot-password` | Public | N/A | Session / participant scope | Pass |
| `POST /api/auth/reset-password` | Public | N/A | Session / participant scope | Pass |
| `POST /api/auth/recovery-email` | Required | Handler checks role | Session / participant scope | Pass |
| `POST /api/auth/send-email-verification` | Required | Handler checks role | Session / participant scope | Pass |
| `POST /api/auth/verify-email` | Public | N/A | Session / participant scope | Pass |
| `POST /api/auth/change-password` | Required | Handler checks role | Session / participant scope | Pass |
| `PATCH /api/auth/settings` | Required | Handler checks role | Session / participant scope (step-up + revert notice on impersonated recovery change) | Pass |
| `GET /api/auth/admin-access` | Required | Any signed-in user | Caller's own redacted admin-access & credential-notice history | Pass |
| `POST /api/auth/revert-credential-change/preview` | Public | N/A | Token-gated (256-bit SHA-256 hash, masked email only, IP rate limit 30/15m) | Pass |
| `POST /api/auth/revert-credential-change` | Public | N/A | Token-gated (24h single-use SHA-256 hash, revokes sessions & impersonations, IP 20/15m + token 10/15m) | Pass |
| `GET /api/workspace` | Required | Handler checks role | Session / participant scope | Pass |
| `GET /api/public/assignments/:token` | Capability token | N/A | Unforgeable token scope | Pass |
| `POST /api/courses` | Required | Lecturer | Caller / role scope in handler | Pass |
| `GET /api/courses/:courseId/students` | Required | Lecturer | Course owner in handler | Pass |
| `GET /api/courses/:courseId/audit` | Required | Lecturer | Course owner in handler | Pass |
| `PATCH /api/courses/:courseId/rps` | Required | Lecturer | Course owner or enrolled member in handler | Pass |
| `PATCH /api/courses/:courseId/ai-limits` | Required | Lecturer | Course owner or enrolled member in handler | Pass |
| `POST /api/courses/:courseId/announcements` | Required | Lecturer | Course owner or enrolled member in handler | Pass |
| `POST /api/courses/:courseId/announcements/read` | Required | Handler checks role | Course owner or enrolled member in handler | Pass |
| `POST /api/courses/:courseId/qa` | Required | Handler checks role | Course owner or enrolled member in handler | Pass |
| `POST /api/qa/:postId/replies` | Required | Handler checks role | Resource ownership or membership in handler | Pass |
| `POST /api/qa/:postId/replies/:replyId/verify` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `PATCH /api/recommendations/:recId` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/courses/:courseId/agent-tasks` | Required | Lecturer | Course owner or enrolled member in handler | Pass |
| `PATCH /api/agent-tasks/:taskId` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/courses/:courseId/lessons` | Required | Lecturer | Course owner or enrolled member in handler | Pass |
| `POST /api/lessons/:lessonId/toggle-complete` | Required | Handler checks role | Resource ownership or membership in handler | Pass |
| `PATCH /api/lessons/:lessonId/elements` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/lessons/:lessonId/restore-version` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/courses/:courseId/attendance` | Required | Lecturer | Course owner or enrolled member in handler | Pass |
| `PATCH /api/attendance/:sessionId/status` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/courses/:courseId/live-sessions` | Required | Lecturer | Course owner or enrolled member in handler | Pass |
| `PATCH /api/live-sessions/:sessionId/meta` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `PATCH /api/live-sessions/:sessionId/elements` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/live-sessions/:sessionId/restore-version` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/live-sessions/:sessionId/publish` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/live-sessions/:sessionId/check-in` | Required | Handler checks role | Resource ownership or membership in handler | Pass |
| `POST /api/live-sessions/:sessionId/answer` | Required | Handler checks role | Resource ownership or membership in handler | Pass |
| `POST /api/live-sessions/:sessionId/submit` | Required | Handler checks role | Resource ownership or membership in handler | Pass |
| `POST /api/live-sessions/:sessionId/view-as/:studentId` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/live-sessions/:sessionId/grade` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/courses/:courseId/assignments` | Required | Lecturer | Course owner or enrolled member in handler | Pass |
| `PATCH /api/assignments/:assignmentId/elements` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/assignments/:assignmentId/restore-version` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/assignments/:assignmentId/remind` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/assignments/:assignmentId/submit` | Required | Handler checks role | Resource ownership or membership in handler | Pass |
| `POST /api/submissions/:submissionId/grade` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/submissions/:submissionId/release` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/grades/release-batch` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/submissions/:submissionId/override` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/submissions/:submissionId/annotations` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/submissions/:submissionId/ai-draft` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/submissions/:submissionId/ai-missed-error` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/submissions/:submissionId/feedback-read` | Required | Handler checks role | Resource ownership or membership in handler | Pass |
| `POST /api/courses/:courseId/folders` | Required | Lecturer | Course owner or enrolled member in handler | Pass |
| `PATCH /api/folders/:folderId` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `DELETE /api/folders/:folderId` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/courses/:courseId/files` | Required | Lecturer | Course owner or enrolled member in handler | Pass |
| `PATCH /api/files/:fileId` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `DELETE /api/files/:fileId` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `DELETE /api/files/:fileId/permanent` | Required | Lecturer | Resource ownership and trashed-only guard in handler | Pass |
| `POST /api/files/:fileId/restore` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/files/empty-trash` | Required | Lecturer | Caller / role scope in handler | Pass |
| `GET /api/files/:fileId/download-url` | Required | Handler checks role | Resource ownership or membership in handler | Pass |
| `GET /api/files/signed/:token` | Capability token | N/A | Unforgeable token scope | Pass |
| `GET /api/roster/users` | Required | Admin | Global admin scope in handler | Pass |
| `GET /api/roster/status` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/roster/bulk-activate` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/roster/verify-status` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/roster/student/:studentId/reissue-password` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/roster/reissue-passwords` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/roster/student/:studentId/reset-link` | Required | Admin | Global admin scope in handler | Pass |
| `PATCH /api/roster/student/:studentId/language` | Required | Admin | Global admin scope in handler | Pass |
| `GET /api/chat/threads` | Required | Handler checks role | Session / participant scope | Pass |
| `POST /api/chat/dm` | Required | Handler checks role | Caller / role scope in handler | Pass |
| `POST /api/chat/threads/:id/messages` | Required | Handler checks role | Resource ownership or membership in handler | Pass |
| `POST /api/chat/threads/:id/read` | Required | Handler checks role | Resource ownership or membership in handler | Pass |
| `POST /api/chat/threads/:id/reset-link` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/support/guest/start` | Capability token | N/A | Unforgeable token scope | Pass |
| `GET /api/support/guest/poll` | Capability token | N/A | Unforgeable token scope | Pass |
| `POST /api/support/guest/message` | Capability token | N/A | Unforgeable token scope | Pass |
| `GET /api/support/inbox` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/support/inbox/:ref/action` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/support/inbox/:ref/reply` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/support/inbox/:ref/reset-link` | Required | Admin | Global admin scope in handler | Pass |
| `GET /api/ai/status` | Required | Lecturer or Admin | Redacted global AI status | Pass |
| `GET /api/ai/settings` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/ai/providers` | Required | Admin | Global admin scope in handler | Pass |
| `PATCH /api/ai/providers/:id` | Required | Admin | Global admin scope in handler | Pass |
| `DELETE /api/ai/providers/:id` | Required | Admin | Global admin scope in handler | Pass |
| `GET /api/ai/providers/:id/models` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/ai/providers/:id/test` | Required | Admin | Global admin scope in handler | Pass |
| `PATCH /api/ai/routing` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/ai/lecturer-assistant` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/ai/draft-evaluation` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/ai/file-suggestions` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/ai/student-help` | Required | Handler checks role | Caller / role scope in handler | Pass |
| `GET /api/audit` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/audit` | Required | Admin | Global admin scope in handler | Pass |
| `POST /api/admin/step-up` | Required | Real actor (`requireActorAdmin`) | Verifies real admin password; 10 failed/15m per actor+IP; sets `stepUpVerifiedAt` | Pass |
| `POST /api/admin/impersonation/start` | Required | Admin + real actor (not impersonating) | Cannot target self/admin; `'full'` requires step-up; deactivated requires confirm; 30/15m | Pass |
| `POST /api/admin/impersonation/upgrade` | Required | Real actor (`requireActorAdmin`) | Upgrades active `'view'` session to `'full'`; requires step-up; allowed on read-only allowlist | Pass |
| `POST /api/admin/impersonation/stop` | Required | Real actor (`requireActorAdmin`) | Exits impersonation even in read-only or expired state | Pass |
| `PATCH /api/admin/users/:userId/email` | Required | Admin + real actor + <=5m step-up | Cannot target self/admin; 409 conflict; revokes sessions; 24h revert notice to old email | Pass |
| `POST /api/admin/users/:userId/password` | Required | Admin + real actor + <=5m step-up | Cannot target self/admin; temporary/set (>=12); `Cache-Control: private, no-store`; revert notice | Pass |
| `POST /api/admin/users/:userId/deactivate` | Required | Admin + real actor + <=5m step-up | Cannot target self/admin; revokes sessions & clears impersonations; revert notice | Pass |
| `POST /api/admin/users/:userId/reactivate` | Required | Admin + real actor + <=5m step-up | Cannot target self/admin; sends confirmation email; audited | Pass |
| `POST /api/admin/users/:userId/recovery-reset` | Required | Admin + real actor + <=5m step-up | Cannot target self/admin; clears recovery fields; 24h revert notice | Pass |
| `POST /api/support/report` | Required | `dosen` or `mahasiswa` (admin 403) | Caller creates own `in_app` ticket; secret-redacted (max 4000); 5/15m per user; audited | Pass |
| `GET /api/support/my-tickets` | Required | `dosen` or `mahasiswa` (admin 403) | Caller's own `in_app` tickets only (internal notes/assignee/SLA omitted) | Pass |
| `GET /api/support/my-tickets/:ref` | Required | `dosen` or `mahasiswa` (admin 403) | Ownership check (`source='in_app'` & `linkedUserId === caller`, 403 otherwise); redacted | Pass |
| `POST /api/support/my-tickets/:ref/messages` | Required | `dosen` or `mahasiswa` (admin 403) | Ownership check; 409 when resolved; secret-redacted; 30/15m per user | Pass |
| `GET /api/admin/overview` | Required | Admin (`requireAdmin`) | Global CRM KPIs & non-content audit summary; `private, no-store` | Pass |
| `GET /api/admin/support/summary` | Required | Admin (`requireAdmin`) | Open ticket, SLA, and unread message counts; `private, no-store` | Pass |
| `GET /api/admin/users` | Required | Admin (`requireAdmin`) | Validated filters + paginated (`pageSize` capped 100); no password/recovery email | Pass |
| `GET /api/admin/users/:userId` | Required | Admin (`requireAdmin`) | User 360 without grades/submissions/feedback/answers/raw recovery email; includes scrubbed `recentErrors` (max 10) | Pass |
| `GET /api/admin/tickets` | Required | Admin (`requireAdmin`) | Validated pipeline filters + paginated (`pageSize` capped 100); `private, no-store` | Pass |
| `GET /api/admin/tickets/:ref` | Required | Admin (`requireAdmin`) | Full ticket thread + admin-only `internalNotes` + SLA state + `linkedErrors`; `private, no-store` | Pass |
| `PATCH /api/admin/tickets/:ref` | Required | Admin (`requireAdmin`) | Enum & admin-assignee validation; syncs `resolvedAt`/`status`; audited | Pass |
| `POST /api/admin/tickets/:ref/reply` | Required | Admin (`requireAdmin`) | Secret-redacted admin reply; stamps `firstResponseAt` & `menunggu_pengguna`; audited | Pass |
| `POST /api/admin/tickets/:ref/notes` | Required | Admin (`requireAdmin`) | Admin-only `support_internal_notes` (max 4000, redacted); 60/5m; audited without secret body | Pass |
| `POST /api/admin/tickets/:ref/link-user` | Required | Admin (`requireAdmin`) | NIM/email/userId matching (409 ambiguous, 404 none) or `unlink`; 30/5m; audited | Pass |
| `POST /api/telemetry/client-error` | Required | Any signed-in user (allowlisted in `view` impersonation) | Effective `linkedUserId` + HMAC `redactedUserId`; 8 KiB cap (`413`); validated fields; 30/5m per user & IP (`429`); scrubbed summary & query-free route | Pass |
| `GET /api/admin/errors` | Required | Admin (`requireAdmin`) | Global scrubbed `error_events` list with validated filters, `pageSize` <= 100, and 24h summary; `private, no-store` | Pass |
| `GET /api/admin/errors/:id` | Required | Admin (`requireAdmin`) | Single scrubbed `error_events` detail with `linkedTicketRef`; `private, no-store` | Pass |
| `PATCH /api/admin/errors/:id/link` | Required | Admin (`requireAdmin`) | Links/unlinks `error_events` to validated `ticketRef` / `userId` (`404` checks); audited (`Linked Error` / `Unlinked Error`) | Pass |
| `GET /{*path}` | Public | N/A | N/A | Pass |

## Non-trivial scope notes

- `/api/health`, static discovery routes, password bootstrap/login/recovery/verification, public assignment links, signed download links, guest support routes, and `POST /api/auth/revert-credential-change(/preview)` are intentionally unauthenticated. They use public health data, one-time/capability tokens, or token-specific validation and rate controls where applicable.
- `/api/roster/*` endpoints require `admin` role and operate globally (checking target course existence when `courseId`/`courseIds` are supplied); lecturers read enrolled student rosters via course-scoped `GET /api/courses/:courseId/students` and course audit logs via `GET /api/courses/:courseId/audit` (which excludes admin-only audit entries).
- Analytics and research export are limited to the owning lecturer's course, and the UI downloads research CSV/JSON exports through `/api/courses/:courseId/research-export.csv`. Each export creates a `grades` audit row before the response is sent. CSV student IDs use HMAC-SHA-256 pseudonyms keyed strictly with `RESEARCH_EXPORT_KEY` (required in production), exclude names/emails/NIMs, and neutralize formula-injection cells (including leading tabs, carriage returns, or spaces before `= + - @`).
- Soft-deleted course files remain visible (with `trashed: true`) only to the owning lecturer in `/api/workspace` and `/api/courses/:courseId/files`, while remaining hidden from students, download URLs, and AI retrieval; `DELETE /api/files/:fileId/permanent` hard-deletes only already-trashed files owned by the caller, removes the storage object, and writes a `support` audit row.
- `POST /api/ai/student-help` wraps course material and student input inside untrusted-data delimiters with an explicit instruction not to override system rules, and returns in `sources` only the files actually included in the prompt context.
- Analytics are cached in process for five minutes by course and role. Data can remain stale for up to five minutes after writes; TTL expiry is the invalidation mechanism.
- Impersonation engine & account control (P2.1–P2.3): while an admin session has an active impersonation, `attachSessionIfPresent` splits `req.authActor` (real admin) from `req.authUser` (effective target) and binds an `AsyncLocalStorage` context so `auditRepo.appendAudit`, `gradeReleases`, `submissions`, `chatMessages`, and `guestSupportMessages` automatically stamp `acted_by_admin_*`. `impersonationGuard` enforces per-request expiry (`409 IMPERSONATION_EXPIRED`, with `GET /api/auth/session` auto-exiting and `/admin/impersonation/stop` bypassed), blocks non-allowlisted mutations in `'view'` mode (`403 IMPERSONATION_READ_ONLY`, also enforced on `/ws/chat`), keeps `requireAdmin` bound to `req.authUser` (`403` during non-admin impersonation) while using `requireActorAdmin` on step-up/impersonation control endpoints, scopes idempotency keys by `${actorId}:${effectiveId}:${mode}` (and skips caching on `/api/admin/users/:userId/password`), enforces a <=5-minute `stepUpVerifiedAt` window on all credential/account mutations (admin routes and impersonated `/api/auth/change-password`, `/api/auth/recovery-email`, `PATCH /api/auth/settings`), dispatches Bahasa Indonesia revert notices (`/?revertCredential=<token>`, 256-bit random token stored as SHA-256 hash, 24h single-use), and exposes redacted user-facing history at `GET /api/auth/admin-access`.
- Admin CRM, User 360 & ticket pipeline (P3.1–P3.2): all `/api/admin/{overview,users*,tickets*,support/summary}` routes use `requireAuth, requireAdmin` so impersonated sessions cannot reach them (`403`). `GET /api/admin/users/:userId` assembles profile, course enrolments (`courseId`, `code`, `name`, `status` only), account health, open tickets, non-content security/audit timeline, and up to 10 scrubbed `recentErrors` while strictly omitting grades, submissions, feedback, AI drafts, answers, course content, and raw recovery email addresses. Support internal notes (`support_internal_notes`) are secret-redacted via `redactSecrets(..., 4000)` and queried exclusively by admin ticket endpoints; guest polling (`/api/support/guest/poll`) and in-app reporter views (`/api/support/my-tickets*`) never expose internal notes, assignees, or SLA metadata.
- Error log, request correlation & client telemetry (P4.1–P4.2): `requestIdMiddleware` validates incoming `X-Request-Id` (`^[A-Za-z0-9_-]{1,64}$`) or generates a UUID, sets the `X-Request-Id` response header on all `/api` responses, and attaches `requestId` to generic 500 JSON responses without leaking internal messages or stacks. Central `/api` 5xx capture, AI provider failures (`AI_TIMEOUT`, `AI_PROVIDER_FAILURE`, `AI_INVALID_OUTPUT` logged with `ai:<feature>` and `ai_provider_id` only), and `POST /api/telemetry/client-error` scrub URLs/credentials/queries, emails, 8+ digit NIMs, headers, hex/base64 tokens, and secrets via `scrubErrorMessage` (max 300 chars), normalize routes without query strings, derive `redacted_user_id` via HMAC-SHA-256, never record admin impersonator identity, enforce a 200/min in-memory storm cap + 10s dedup (`occurrences`), and retain rows for 30 days via opportunistic startup/hourly cleanup.


