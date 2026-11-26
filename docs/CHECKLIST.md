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
- [ ] Server rejects a score outside 0..max points (grade, override, live grade)
- [ ] Server checks each rubric criterion is within its max and that criteria sum to the total
- [ ] Publish refused unless score set, every criterion scored, no AI finding still pending; batch release applies the same checks (today it only checks `status='graded'`)
- [ ] Resubmission clears or flags the previous score and feedback
- [ ] `isLate` computed from the deadline; `allowedAttempts` enforced server-side (also for lecturer on-behalf submit)
- [ ] A flagged AI miss is written to the assignment insights (`commonErrors`)

### G2. AI draft evaluation
- [ ] (P0) Draft evaluation takes a submission id and checks course ownership (today free text, no binding)
- [ ] (P0) Stale check by hash of the submitted text; client warning matches server rules (rubric change currently blocks release with no visible warning)
- [ ] (P0) Regenerating a draft never overwrites decisions the lecturer already saved
- [ ] (P1) AI reads attachment text, not only the file name
- [ ] (P1) Per-finding review: approve, edit, reject, bulk approve; only approved findings count toward student feedback
- [ ] (P1) Lecturer inline marks (quote + note + severity) with edit and delete
- [ ] (P1) Saving a draft review does not change grade or submission status (today any save marks the AI draft approved)
- [ ] (P2) Warn when AI score and computed score diverge by a wide margin

### G3. Queue and grading workspace (P1)
- [ ] Participant list per assignment including students who have not submitted
- [ ] Filters (all, pending AI, ready to approve, graded, late), search by name or NIM, sort by name, grade, newest
- [ ] Previous/next and keyboard shortcuts; auto-advance after save or publish
- [ ] Unsaved-changes guard when switching submission
- [ ] Summary counts (graded, pending, late, ready)
- [ ] Download submission files, show link submissions
- [ ] Grade history screen (endpoint `GET /api/submissions/:id/grade-history` exists, no UI)
- [ ] (P2) Preview the assignment as the student sees it

### G4. Bulk actions (P1)
- [ ] Run AI draft for all: waves of 3, progress, stop, failure count
- [ ] Regenerate all stale drafts
- [ ] Publish all ready: cap 300, server recomputes readiness, per-item results, one failure does not stop the rest, warns that pending findings get approved
- [ ] Paper input: real extraction, server-side match to enrolled students, skip ambiguous, verify enrolment (today faked OCR, no enrolment check)
- [ ] (P2) Bulk re-extract text for stale submissions

### G5. Release (P1)
- [ ] Publish confirmation with final score, finding counts, feedback preview
- [ ] Republish an edited grade and unrelease; record edits to released grades in release history
- [ ] Release history stores a real timestamp (not a locale string)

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
- [ ] `GET /api/audit` scoped to the lecturer's own courses (today latest 250 across all)
- [ ] Restrict agent-task and recommendation status transitions
- [ ] (P2) Research rater access needs an explicit assignment

### G10. Rubric helpers (P2)
- [ ] AI rubric suggestions that stay inert until accepted
- [ ] Setup check that blocks the AI score when there is no rubric or no source text

### Not porting from Laras
- Language-specific logic (CEFR, orthography/OCR guards, speaking transcripts, error taxonomy)
- Dormant Laras code: scoring-evidence library (no caller), immutable course release (no UI)
- Laras has no notifications on grade release and no late penalty, so both would be new here
