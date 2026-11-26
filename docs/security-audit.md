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
| `PATCH /api/auth/settings` | Required | Handler checks role | Session / participant scope | Pass |
| `GET /api/workspace` | Required | Handler checks role | Session / participant scope | Pass |
| `GET /api/public/assignments/:token` | Capability token | N/A | Unforgeable token scope | Pass |
| `POST /api/courses` | Required | Lecturer | Caller / role scope in handler | Pass |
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
| `GET /api/roster/users` | Required | Lecturer | Caller / role scope in handler | Pass |
| `GET /api/roster/status` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/roster/bulk-activate` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/roster/verify-status` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/roster/student/:studentId/reissue-password` | Required | Lecturer | Lecturer roster scope in handler | Pass |
| `POST /api/roster/reissue-passwords` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/roster/student/:studentId/reset-link` | Required | Lecturer | Lecturer roster scope in handler | Pass |
| `PATCH /api/roster/student/:studentId/language` | Required | Lecturer | Lecturer roster scope in handler | Pass |
| `GET /api/chat/threads` | Required | Handler checks role | Session / participant scope | Pass |
| `POST /api/chat/dm` | Required | Handler checks role | Caller / role scope in handler | Pass |
| `POST /api/chat/threads/:id/messages` | Required | Handler checks role | Resource ownership or membership in handler | Pass |
| `POST /api/chat/threads/:id/read` | Required | Handler checks role | Resource ownership or membership in handler | Pass |
| `POST /api/chat/threads/:id/reset-link` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/support/guest/start` | Capability token | N/A | Unforgeable token scope | Pass |
| `GET /api/support/guest/poll` | Capability token | N/A | Unforgeable token scope | Pass |
| `POST /api/support/guest/message` | Capability token | N/A | Unforgeable token scope | Pass |
| `GET /api/support/inbox` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/support/inbox/:ref/action` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/support/inbox/:ref/reply` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/support/inbox/:ref/reset-link` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `GET /api/ai/settings` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/ai/providers` | Required | Lecturer | Caller / role scope in handler | Pass |
| `GET /api/ai/providers/:id/models` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `POST /api/ai/providers/:id/test` | Required | Lecturer | Resource ownership or membership in handler | Pass |
| `PATCH /api/ai/routing` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/ai/lecturer-assistant` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/ai/draft-evaluation` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/ai/file-suggestions` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/ai/student-help` | Required | Handler checks role | Caller / role scope in handler | Pass |
| `GET /api/audit` | Required | Lecturer | Caller / role scope in handler | Pass |
| `POST /api/audit` | Required | Lecturer | Caller / role scope in handler | Pass |
| `GET /{*path}` | Public | N/A | N/A | Pass |

## Non-trivial scope notes

- `/api/health`, static discovery routes, password bootstrap/login/recovery/verification, public assignment links, signed download links, and guest support routes are intentionally unauthenticated. They use public health data, one-time/capability tokens, or guest-specific validation and rate controls where applicable.
- `/api/roster/users` and `/api/roster/status` scope returned users to students enrolled in and lecturers of the caller's courses; remaining `/api/roster/*` endpoints require lecturer role and check `courseId` ownership when supplied.
- Analytics and research export are limited to the owning lecturer's course, and the UI downloads research CSV/JSON exports through `/api/courses/:courseId/research-export.csv`. Each export creates a `grades` audit row before the response is sent. CSV student IDs use HMAC-SHA-256 pseudonyms keyed strictly with `RESEARCH_EXPORT_KEY` (required in production), exclude names/emails/NIMs, and neutralize formula-injection cells (including leading tabs, carriage returns, or spaces before `= + - @`).
- Soft-deleted course files remain visible (with `trashed: true`) only to the owning lecturer in `/api/workspace` and `/api/courses/:courseId/files`, while remaining hidden from students, download URLs, and AI retrieval; `DELETE /api/files/:fileId/permanent` hard-deletes only already-trashed files owned by the caller, removes the storage object, and writes a `support` audit row.
- `POST /api/ai/student-help` wraps course material and student input inside untrusted-data delimiters with an explicit instruction not to override system rules, and returns in `sources` only the files actually included in the prompt context.
- Analytics are cached in process for five minutes by course and role. Data can remain stale for up to five minutes after writes; TTL expiry is the invalidation mechanism.
