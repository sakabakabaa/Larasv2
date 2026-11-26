# Larasv2 implementation plan

Goal: close every open item in [CHECKLIST.md](CHECKLIST.md). The behaviour spec for each task is the matching section in `~/laras-demo/larasv2-port-prompts.md` (backend), `larasv2-ui-first-prompts.md` (A, B, C) and `larasv2-theme-prompt.md` (D). The Laras production app in `/home/t3/laras` is the reference for proven code (rate limiter, SSRF guard, adaptive latency, phantom token, autosave controller); read it, do not edit it.

## Rules for every task

- Keep the current look. Change behaviour and server code unless the task says UI.
- Server is the source of truth: validate input, check role and ownership, plain JSON errors.
- Tests first for pure logic. Test command: `npm test` (tsx + node:test + in-memory PGlite). Also run `npm run lint` (tsc). Both must pass before a commit.
- New schema changes go in a new drizzle migration (`npm run db:generate`), never edit applied ones.
- No secrets in code, logs or commits. No em dashes in copy or docs.
- One branch per task (`t3/<task>`), small commits, update the matching boxes in CHECKLIST.md.
- Machine is 2 CPUs and 7 GB: at most 3 agents at once, never run two full builds together.

## Complexity and agent assignment

| Id | Task | Complexity | Builder | Reviewer |
|---|---|---|---|---|
| W1-A | Guest support chat (task 4) | High, security | Codex gpt-6-luna, effort high | Antigravity gemini-4-hydrogen, 1 round |
| W1-B | AI layer remainder (task 8) | High, security | Codex gpt-6-luna, effort high | Hydrogen |
| W1-C | Live class engine (task 5) | High, data loss risk | Codex gpt-6-luna, effort high | Hydrogen |
| W2-A | Analytics, export, boot checks, integration suite (task 10) | Medium | Luna medium | Hydrogen |
| W2-B | Builder server rules (task 6) | Medium | Luna medium | Hydrogen |
| W2-C | Grading gaps (task 7) and files/RPS (task 9) | Medium | Luna medium | Hydrogen |
| W3-A | Theme D: token mapping, `/dev/theme` | Low, mechanical | Hydrogen | Luna spot check |
| W3-B | Data layer B | High refactor | Luna high | Hydrogen |
| W3-C | Navigation A | Medium, UI judgement | Luna medium | Hydrogen, then user review |
| W3-D | Unhappy states C | Medium, many screens | Hydrogen builds components, Luna wires flows | Hydrogen |

Claude does only: planning, merging branches into `main`, conflict fixes, final verification and this checklist.

Waves run in order. Inside a wave, tasks run in parallel in separate worktrees; they all touch `server.ts`, so merge one at a time and rerun tests after each merge. Wave 3 B must merge before A and C start, because both build on the data layer.

## Wave 1: security and data loss

### W1-A Guest support chat
Spec: port prompts, task 4. Files: `server/repositories/supportRepo.ts`, new `server/support/*` (token, phantom, latency, redaction, limits), `server.ts` routes `/api/support/guest*` and lecturer inbox routes, `src/components/LoginPage.tsx`, `FloatingChatWidget.tsx`, `SupportInboxView.tsx`, new drizzle migration.
Done when: tests prove known and unknown NIM start, poll and message have the same response shape and size; a guessed NIM returns nothing; redaction, limits and held queue are tested; the old NIM-keyed GET/POST routes are removed.

### W1-B AI layer
Spec: task 8. Files: `server/aiService.ts`, `server/security.ts`, `server/repositories/aiSettingsRepo.ts`, new `server/ai/*` (catalog, host guard, crypto), `server.ts` AI routes, the model picker in `src/components/SettingsHelpAuditViews.tsx`.
Done when: host validation tests cover IPv4, IPv6, mapped addresses, DNS results and redirects; keys are encrypted at rest and never returned; `/models` catalog has timeout, cache, size cap and rate limit; retry and abort are tested; routing resolver tests cover explicit, stale and default choices.

### W1-C Live class engine
Spec: task 5. Files: `server/repositories/liveSessionsRepo.ts`, `server.ts` live routes, `src/components/LiveClassView.tsx`, new `src/utils/autosave.ts`, `src/utils/scoring.ts`, new drizzle migration (`joinUntil`, revisions).
Done when: unit tests cover scoring parity, the autosave state machine and retry; the server rejects a stale revision with a conflict and treats a repeated requestId as a no-op; a closed join window is enforced server side.

## Wave 2: rules and quality

- W2-A: task 10 (server analytics with cache, research export with audit, required-secret check, integration suite on a fresh PGlite, repo-wide role and ownership audit with a written report).
- W2-B: task 6 server side (publish issue checker shared by client and server, German plus Indonesian subtitle fields and switches, draft merge, document import).
- W2-C: task 7 gaps (stale AI draft block on the server, release history and change sets) and task 9 gaps (soft delete and restore, AI retrieval limited to course files with sources, RPS diff, coverage view).

## Wave 3: UI

- W3-A Theme D, W3-B data layer, W3-C navigation, W3-D states. Specs: the three UI prompt files. Acceptance includes screenshots at 390 and 1280 px, shown in the report.

## Merge and verify

1. Reviewer runs on the branch; fix serious findings only, one extra round at most.
2. Merge to `main` with `--no-ff`, run `npm test` and `npm run lint` on `main`.
3. Tick the boxes in CHECKLIST.md, push, deploy only when the user asks.

## Wave 4: grading parity (from original Laras)

Spec: the "Grading parity with original Laras" section in CHECKLIST.md (G1 to G10). Suggested order:

1. **W4-A trust rules (G1, G9, G2 P0 items).** Server validation, publish blockers, resubmission reset, `isLate`, audit scoping, status transitions, draft bound to a submission, text-hash staleness, regenerate keeps saved decisions. Complexity: medium, one agent, tests for each rule (cross-course denial, range, masking, resubmission).
2. **W4-B grading workspace (G3, G5).** Queue filters and navigation, history screen, release confirmation, retract, real timestamps.
3. **W4-C AI review (G2 P1, G4).** Per-finding review, lecturer marks, bulk AI and bulk publish with per-item results.
4. **W4-D gradebook (G6).** Weighted components, final-grade rules, inline edit, course publish, overrides with reason, export/import. New tables and migration (take main's journal first).
5. **W4-E revision and live grading (G7, G8).** After W4-A, since both reuse the same validation.
6. **Later:** G6 grade-change review, G10, research rater access.

Each item: failing test first, screenshots at 390 and 1280 px for any UI, tick the box in CHECKLIST.md.

## Wave 5: admin role, CRM dashboard and impersonation

Spec: [ADMIN-ROLE-PLAN.md](ADMIN-ROLE-PLAN.md) (4 sequential phases: P1 role/routes/schema/binary-role cleanup, P2 two-mode impersonation + step-up + 24h revert, P3 CRM dashboard + User 360 + ticket pipeline, P4 error/health log + client telemetry; 14 agent-tasks total).

