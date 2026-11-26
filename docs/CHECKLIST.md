# Larasv2 (Alder) checklist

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

- [x] A. Grouped sidebar navigation (lecturer: Beranda, Mengajar [Kelas, Jadwal, Tugas, Penilaian], Sumber [Berkas, Asisten panel], Komunikasi [Inbox], Wawasan [Analitik, Research]; student: Beranda, Belajar [Kelas, Tugas, Latihan, Berkas], Asisten panel when enabled; collapsible groups with localStorage persistence; icon rail with top-slot hover/focus expand swap; bottom user block opening upward menu), minimal header (desktop: search + theme toggle; mobile: drawer, search, theme, avatar + bottom tab bar), greeting and clock/date on Beranda, old routes redirect (`docs/screenshots/nav2-*.png`)
- [x] B. Typed data layer `src/data/api/` with mock and DEV-only `?mock=` switches, shared `rawTextRequest`/`rawApiRequest` transport, background SWR 401/403 surfacing, no direct `seedData` imports or raw `fetch(` outside `src/data/api/`
- [x] C. Shared state components and the unhappy states for six flows

## Theme prompt

- [x] D. Token layer exists, `ThemeContext` (system, light, dark), `ThemeToggle`, `LarasLogo`
- [x] No raw gray, slate, red, emerald, amber, rose utilities left (0 remaining)
- [x] `/dev/theme` page
- [x] AA contrast list and automated contrast test (`server/__tests__/themeContrast.test.ts`)
