# Prompts: port Laras behaviour into Alder (Larasv2)

How to use: paste PREAMBLE first, then one prompt per turn, in order. Check each one works before the next. Each prompt keeps the current UI and changes behaviour only.

## PREAMBLE (paste once at the start of the session)

```
You are working on the existing Alder app (React + Vite + Express, files: server.ts, server/authStore.ts, server/security.ts, server/aiService.ts, src/context/LMSContext.tsx, src/data/seedData.ts, src/types/lms.ts). I will give you a series of tasks that port proven behaviour from an older production app called Laras. Rules for every task:
- Keep the current UI, layout, components and visual style. Change behaviour, data flow and server code only; touch UI only where a task says so.
- Every change must work end to end (UI -> API -> storage) and survive a server restart and a page reload.
- Server code is the source of truth: validate every input on the server, check the caller's role and ownership of the record, return plain JSON errors, never trust ids sent by the client.
- Add tests for the logic you write (pure functions first). Keep functions small and typed. No secrets in the repo or in logs.
- After each task, list what you changed, what you did not do, and how I can verify it in the preview.
Acknowledge and wait for task 1.
```

## 1. Real persistence (do this first, everything else depends on it)

```
Task 1: replace in-memory state with persistent storage.
Today users, sessions, reset tokens and support chats are Maps in server/authStore.ts, and courses, assignments, grades, files and live-class data are loaded from src/data/seedData.ts into the browser state in src/context/LMSContext.tsx. Nothing survives a restart or is shared between users.
Do this:
1. Use PostgreSQL hosted on Supabase, reached ONLY through a standard connection string in DATABASE_URL (server side, never exposed to the browser). Use Drizzle ORM with the postgres driver; define the schema and migrations in code (drizzle-kit, migrations committed). Do NOT use Supabase Auth, Supabase client-side queries or row level security: all access goes through our Express API, which owns login (existing scrypt scheme), sessions and role checks. Keep one repository module per area (users, sessions, courses, enrollments, assignments, submissions, grades, files, live sessions, support, audit, ai settings) so nothing outside it touches SQL.
   Schema rules: text primary keys (so records imported from the old app keep their 15-character ids); created_at/updated_at on every table; foreign keys with sensible ON DELETE; a unique index on users.nim and on users.email (case-insensitive); CHECK constraints for status/role enums; use transactions and SELECT ... FOR UPDATE where two requests could race (roster activation per NIM, single-use reset tokens, grade release); store timestamps as timestamptz; JSONB only for genuinely free-form payloads (activity element content, rubric levels).
   Password hashes: users.password_hash must accept either scrypt (current) or bcrypt (imported later); on a successful bcrypt login, re-hash with scrypt and save. Store a password_hash_algo column.
   File uploads: store files in Supabase Storage (private bucket) through the server using the service key; the database keeps the object path, size, type and checksum; downloads go through an authorized API route that returns a short-lived signed URL.
   Add a startup check that fails fast if DATABASE_URL or the storage settings are missing in production, and a /api/health check that runs SELECT 1.
2. Move every record type in src/types/lms.ts that users create or change to the server: REST endpoints under /api with role and ownership checks (a lecturer only touches their own courses; a student only their own submissions and only courses they are enrolled in).
3. Make seedData.ts a one-time seed that only runs on an empty database, behind an explicit flag. Never reseed on restart.
4. In LMSContext, load data from the API, and make every mutation call the API first, then update local state from the response. Show the existing toast on failure and roll back.
5. Every mutation accepts a client-generated requestId; replaying the same requestId returns the first result and does not create a duplicate.
6. Write an audit row (who, what, when, target id) for roster changes, grade changes, grade release, AI actions and password resets.
Acceptance: create a course and an assignment as a lecturer, restart the server, reload the page, and they are still there; a second browser sees them. Two simultaneous requests that create the same NIM produce exactly one row. The app never queries Supabase from the browser.
```

## 2. Accounts, sessions and password recovery

```
Task 2: harden accounts to match the Laras rules.
- Sign-in rate limit: 300 attempts per 5 minutes per key (IP, and separately per identifier), with a generic error for wrong user or wrong password.
- Sessions last 1 year and renew silently while the user is active (sliding expiry, rotate the token on renewal). Store sessions in the database. Logout revokes server side. Use SameSite=Lax; HttpOnly; Secure on our own domain (no Partitioned, no SameSite=None).
- Cross-tab sync: when a user logs in, logs out or switches account in one tab, other open tabs follow within a second (BroadcastChannel with a localStorage-event fallback) and never show the previous user's data.
- Forgot-password by email: single-use link valid 30 minutes, token stored hashed, generic response whether or not the email exists, resets revoke all sessions. Provide a pluggable mailer (log the link in dev).
- Recovery email for students: after first login show a skippable prompt to add a recovery email; if skipped, snooze 3 days (per user, stored locally). The email must be verified by a link before it can be used for resets.
- mustChangePassword flag: students activated by the roster must change their password on first login and cannot reach any other route until they do.
- Faculty-issued reset link for an enrolled student only: single-use, 30 minutes, claimed atomically (two simultaneous uses: one succeeds, the other gets 410), released again if the password update fails, audit row written WITHOUT the token or the note text.
- Trusted client IP: take the client IP from the X-Forwarded-For hop added by our own proxy (configurable number of trusted proxies), never the leftmost client-supplied value.
Acceptance: unit tests for token claim races, expiry and the rate limiter; manual check of two tabs.
```

## 3. Roster and bulk student activation

```
Task 3: port the roster activation flow.
- A student account is identified by a unique NIM. Enforce a unique index on NIM.
- Lecturer pastes or uploads a list (NIM, name, optional email, language). Process in batches of at most 200 rows; the server returns per-row results (created, already active, invalid, failed) plus a continuation cursor.
- Each created student gets a random one-time password shown ONCE to the lecturer (downloadable as CSV); it is never stored in plain text or logged. Re-running the same list must not change an existing student's password (preserve the one-time password only until the student changes it).
- Serialize work per NIM so two lecturers activating the same NIM at once cannot create duplicates.
- Retry: after a partial failure the lecturer can retry only the failed subset. A row whose outcome is uncertain (timeout) is verified against the database before being reissued, and a stranded password (account created, response lost) must be recoverable by reissue.
- Status list for the whole roster is paginated; the UI shows activation state per student and a reset-link button (task 2) and a language setting per student.
- Audit every activation and reset with actor, student and time.
Acceptance: 450 rows submitted in three batches with a simulated failure in batch two still ends with exactly 450 unique accounts.
```

## 4. Guest support chat (token based, silent fail for unknown NIM)

```
Task 4: replace the NIM-keyed guest support endpoints (they currently let anyone who knows a NIM read and post to that student's thread) with the Laras design.
Start: POST /api/support/guest/start with NIM and first message. Normalize the NIM, hash it with an HMAC key from SUPPORT_HASH_KEY (required; fail closed without it).
- Known NIM: create or reuse the student's open thread and return { ref, token } where token is a random secret stored only as a hash. The guest uses ref + token for every later call; the NIM is never accepted again.
- Unknown NIM: store NOTHING except a hashed counter event (kind chat_unknown_nim, no NIM, no text). Return a normal-looking { ref, token } where token is 16 random bytes + a 16-byte HMAC-SHA256 tag over 'phantom-v2'||nonce, 64 lowercase hex, no expiry, verified with timingSafeEqual. The guest popup must look identical.
- Guest poll returns only staff replies (never the guest's own messages; the browser keeps its own messages in sessionStorage keyed by ref, cap 100). A phantom ref always returns an empty open thread. Status mapping for guests: held -> open, resolved stays resolved.
- Pad response time with an adaptive per-route moving average (start, poll, message) so known and unknown cannot be told apart by timing. Include the roster lookup inside the timed section.
- Limits: 60 starts per hour per IP, 500 per hour global, 3 open threads per NIM, 20 per IP; poll 60 per 5 min per IP and per token; message 60 per 5 min per IP and 20 per hour per token. Beyond the open-thread cap put the thread in a held queue the lecturer can resolve.
- Redact obvious secrets (passwords, tokens) from messages before storing.
- Lecturer side: inbox list with unread badge, thread view (opening a thread marks it read), reply, resolve, release, and issue a reset link only after the lecturer verifies the guest. Phantom refs return 404 on lecturer routes.
- Guest UI: a pop-up dialog from the login page with an unread dot on its trigger, polling every 10 s while open and 60 s while closed, backing off to 5 minutes on 429 or errors, stopping after 30 minutes closed, with a cross-tab lease so only one tab polls.
Acceptance: tests proving known and unknown start/poll/message responses have identical shape and size, and that a guessed NIM returns nothing.
```

## 5. Live class engine

```
Task 5: port the live class behaviour.
- A scheduled class has start, end and a join window; students may check in only inside the window (joinUntil) and see a clear closed state afterwards. A checked-in student keeps access until the class ends.
- Activities are free navigation: no activity locks another; planned time per activity is optional, informational and never blocks.
- Answers autosave to the server with a requestId and a base revision. Rules: partial answers are accepted by autosave; a final submit rejects incomplete required answers with a specific message; a stale revision returns a conflict the client resolves by showing both versions; replaying a requestId is a no-op.
- Network failures: keep the draft locally (key scoped by user id and session id), retry with exponential backoff, show a quiet "not saved yet" banner, never lose typed text, replay the pending request exactly once after reconnect, and detect a second tab editing the same session.
- Over-length answers are kept in the editor but blocked from sending with a visible message.
- Session expiry during a class shows a banner and keeps the draft; after sign-in the draft is restored.
- Lecturer view: live answers per student, and a read-only "see what this student sees" view.
- Matching items: server and client use the same scoring function (floors for partial credit are identical).
Acceptance: unit tests for the scoring parity, the autosave state machine and the retry logic; manual test with the network switched off mid-class.
```

## 6. Activity builder rules

```
Task 6: port the builder's data rules.
- Every text element has a German main text and an optional Indonesian subtitle field beside it. Per element and per activity the lecturer can switch the subtitle off. No tap-to-reveal and no student setting; students always see German first with the Indonesian line smaller below it when present.
- Element types: text, links and files, image, audio, video, multiple choice, short answer, matching (two layouts: sorting list and pairing with lines), gap-fill, passages with word box, short and long writing, reflection, read-confirmation, interactive explainer.
- Media: image, audio and video upload with size limits (audio 25 MB), required alt text for images, captions for video, and clear upload progress and failure states.
- Drafts: autosave with revision numbers; version history list with restore; conflict handling when the same draft was changed elsewhere (list the differing changes, let the lecturer pick per change, auto-merge the rest).
- Publish check: server and client run the same issue checker; must-fix issues (missing file, missing alt text, no correct answer, empty required text) block publish and each links to the element; suggestions do not block.
- Import: accept a pasted or uploaded document and convert it to elements, then run the issue checker.
Acceptance: tests for the issue checker and the draft merge; publishing a draft with a missing alt text is refused by the server, not just the UI.
```

## 7. Assignments, grading and gradebook

```
Task 7: port the assignment and grading rules.
- Assignment: instructions, deadline, attempts, rubric (criteria with levels), files, optional token link for a single assignment.
- Submissions keep revisions; late flag from the server clock; students see only their own work.
- AI evaluation is always a DRAFT: the lecturer reviews and edits it before it affects any grade. If the submission changes after the draft was made, mark the draft stale and block publishing it until regenerated. Record errors the AI missed when the lecturer adds them (missed-error log).
- Annotations on text ranges with comments.
- Release control: grades and feedback are invisible to students until released. Support publish one, publish a batch, and unpublish, each with an audit row.
- Gradebook: components with weights that must total 100, manual overrides that require a reason, release history, change sets that list every changed grade (old, new, who, why) and can be reviewed, and a course grade summary.
- Feedback uptake: record whether the student opened the feedback and whether the next submission changed.
- Bulk paper submission: lecturer uploads scanned pages, text is extracted by AI, the system proposes a student match and the lecturer confirms every match before submissions are created on the students' behalf (receivedVia: paper, audit row).
Acceptance: a student cannot read a grade through any API before release; a stale AI draft cannot be published.
```

## 8. AI providers, routing and safety

```
Task 8: port the AI settings layer in server/aiService.ts.
- Providers: built-in Gemini (server key), OpenAI-compatible (base URL + key), optional Codex sign-in. Keys are stored encrypted at rest with a server secret and are never returned to the browser (return only a masked hint).
- Per-feature model routing: lecturer assistant, student assistant, grading draft, practice and quiz, RPS and activity drafts. Resolution order: the feature's saved choice, then the lecturer's default provider, then the deployment default. An explicit choice that is incompatible returns a clear error; a stale choice falls through.
- Model catalog: an authenticated endpoint that fetches /models from a provider with a 10 s timeout, caches 5 minutes (max 100 entries), reads at most 1 MiB, rate limits to 20 requests per 5 minutes per lecturer, and falls back to manual entry. The picker is a searchable combobox that also accepts a custom id.
- SSRF guard on every provider URL (create, test, catalog and runtime): reject localhost, private, loopback and link-local ranges including IPv6 forms (parse bytes, do not use string prefixes), reject IP literals, resolve DNS with a 2 s timeout and re-check the resolved address, do not follow redirects blindly (re-validate each hop, max 3), and allow extra bare hostnames only through an AI_PROVIDER_ALLOW_HOSTS list.
- Usage: count requests and tokens per lecturer, per feature, per day in the database (replace the hard-coded aiUsage numbers) and show them in settings.
- Calls: retry transient errors twice with backoff, support abort when the user leaves, and cap output size.
- Student AI limits set by the lecturer (messages per day, allowed features) are enforced on the server.
Acceptance: tests for host validation (IPv4, IPv6, mapped addresses, redirects) and the routing resolver.
```

## 9. Files, lesson plan (RPS) and context for AI

```
Task 9: port the file and lesson-plan logic.
- File library per lecturer with upload (size and type limits), text extraction with a status (queued, done, failed with reason), versions with snapshot and restore, and soft delete with restore.
- A file can be marked as course context; the AI assistant and drafting features may only retrieve from files the lecturer attached to that course, and each AI answer shows which file sections it used.
- RPS: import an existing plan (pasted or uploaded), AI-assisted editing that returns a diff the lecturer accepts or rejects, learning outcomes CPL and CPMK linked to course sections and to assignments, and a coverage view that shows outcomes with no assessment.
- Per-student course profile and course grade summary read from the persisted data (task 1).
Acceptance: restoring an older file version and rejecting an AI diff both work after a reload.
```

## 10. Analytics, research export and QA pass

```
Task 10: finish with analytics and a quality pass.
- Compute course analytics on the server from real data: participation by class, score distribution, late submission rate, topics students miss, feedback uptake. Cache per course for 5 minutes.
- Research export: lecturer-only CSV of anonymised data (stable pseudonymous student ids, no names, NIMs or emails), with an audit row for every export.
- Add a health endpoint that also checks the database, and refuse to start without required secrets (SUPPORT_HASH_KEY, session secret, encryption secret) in production.
- Write an integration test suite that runs against a fresh database: login, roster activation, guest chat start/poll, live class autosave, grade release visibility, reset-link single use.
- Review the whole repo against these checks and fix what fails: no endpoint without a role check, no endpoint that reads by an id the caller does not own, no secret in logs, no in-memory state left that must survive a restart.
Report anything you could not fix.
```

## Notes

- Prompt order matters: 1 before everything, 2 and 3 before 4, 5 and 6 can run in either order.
- Before task 1: create a Supabase project, copy the pooled Postgres connection string, and put it in AI Studio's secrets as DATABASE_URL (plus the Supabase URL and service key for Storage). Never paste these in the chat or commit them.
- Later, importing real Laras data (PocketBase) into this schema is a separate one-off script: keep ids as text, copy bcrypt hashes as they are, copy uploaded files to Storage, dry-run on a copy first.
- The Laras source is on the VPS repo (/home/t3/laras); ask Claude Code to copy any function (rate limiter, SSRF guard, adaptive latency, phantom token, autosave controller) verbatim into v2 if you prefer porting code over describing it.
