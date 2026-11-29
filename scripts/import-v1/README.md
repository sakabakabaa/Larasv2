# LARAS v1 -> Larasv2 importer (stage 1)

One-way import from a PocketBase/SQLite snapshot into the Larasv2 Postgres database.
Stage 1 covers users, courses (with CPL/CPMK/Sub-CPMK/assessments), class sections and enrollments.
Everything else (weekly plan, files, assignments, grades, ...) is reported as "not imported" and is left for later stages.

## 1. Take a consistent snapshot (on the v1 server)

Never copy a live `data.db` with `cp`: the WAL may be half written. Use SQLite's online backup:

```sh
sqlite3 /path/to/pb_data/data.db ".backup /tmp/laras-v1-snapshot.db"
```

Copy that single file to the machine that runs the import. Do not commit it or put it in the repo: it holds real student data.
The importer opens it read-only and only reads the columns it needs. `tokenKey` and `avatar` are never selected.

## 2. Run

```sh
# dry run (default): does all the work in one transaction, prints the report, rolls back
DATABASE_URL=postgres://... npx tsx scripts/import-v1/run.ts --snapshot /tmp/laras-v1-snapshot.db

# real run
DATABASE_URL=postgres://... npx tsx scripts/import-v1/run.ts --snapshot /tmp/laras-v1-snapshot.db --commit
```

`npm run import:v1 -- --snapshot ...` works too.

| Flag | Meaning |
|---|---|
| `--snapshot <file>` | Required. The v1 SQLite copy. |
| `--stages users,courses,sections,enrollments` | Subset of stages. Default: all. They always run in dependency order and look up earlier results in the target database, so `--stages enrollments` works after a previous run. |
| `--commit` | Write for real. Without it nothing is kept. |
| `--allow-partial` | With `--commit`, keep the good rows even if some rows failed. Default: any failed row rolls the whole run back. |
| `--no-migrate` | Do not run pending database migrations first. |

Target: `DATABASE_URL`, or `PGLITE_DATA_DIR` (use `memory://` for a throwaway run). If neither is set the CLI refuses to run rather than fall back to the default local PGlite directory.
Run it with `NODE_ENV` unset or `development` so the server's production env checks (Supabase keys etc.) do not apply to a one-off script.

Exit codes: `0` ok, `1` at least one row failed or the source-vs-target comparison does not match, `2` bad arguments, snapshot missing or target unreachable.

Note: the importer runs pending migrations first (like the server at startup). That happens outside the import transaction, so even a dry run applies migrations if the target is behind.

## 3. Read the report

Per stage and table: `read`, `inserted`, `updated`, `unchanged`, `skipped` (reason counts, with v1 ids for collisions and invalid rows), `failed` (v1 id and a short code like `db_error_23514`), notes (counts of non-blocking adjustments). It also lists v1 data not imported (row counts only) and a source-vs-target comparison.
The report only contains v1 record ids, counts and reason codes: never emails, NIMs, names, password hashes or database error text.

## 4. Idempotency and safety

- Target ids are deterministic: `v1-<v1 id>` for users, courses, sections and enrollments. Running twice does not duplicate anything.
- After the first import the importer only **fills empty fields**. It never overwrites a v2 password, email, role, title, status, class assignment or anything a person edited in v2. To pick up a changed v1 value, clear the v2 field first (or delete the imported row).
- Email and NIM are unique case-insensitively in v2. A v1 user that collides with an existing v2 user, or with an earlier user in the snapshot, is skipped and reported by v1 id.
- Rows are written inside savepoints so one bad row is recorded as `failed` without aborting the rest. A failed row makes the exit code non-zero and rolls everything back unless `--allow-partial` is set.
- Always dry-run against a copy of the production snapshot and a staging database first, review the report, then run with `--commit`.

## 5. What is imported and how

**users** (`users` -> `users`)
- `faculty` -> `dosen`, `student` -> `mahasiswa`. `admin` accounts are not imported (counted in the report). Unknown roles are skipped.
- Email lowercased. If a student has no valid email, `<nim>@laraslernen.com` is used (same fallback as roster activation) and `emailVerified` is false. A lecturer without a valid email is skipped.
- `password`: a bcrypt hash is kept as is with `password_hash_algo = 'bcrypt'`; v2 verifies it and re-hashes to scrypt at the first login. An empty password becomes no hash (pending activation, the user must use password reset). A non-bcrypt value is dropped and counted.
- `nim`, `name`, `verified` -> `emailVerified`, `mustChangePassword`, `recoveryEmail` (lowercased) and `recoveryEmailVerified`, `language` (`id`/`en`/`de`, default `id`), `initials` (same formula as roster activation), `status = active`. `created`/`updated` become `created_at`/`updated_at`.
- Never imported: `tokenKey`, `avatar`, sessions, reset and verification tokens, `emailVisibility`.

**courses** (`courses`, `cpl`, `cpmk`, `sub_cpmk`, `assessments` -> `courses`)
- `owner` must be an imported `dosen`, else the course is skipped. `code`, `title`, `instructor` (v1 `lecturerName`, else the lecturer's name), `semester` (v1 semester plus academic year, e.g. `Ganjil 2026/2027`).
- `cpl`, `cpmk` (with `taxonomy`, `weight`, `criteria`; 0 becomes null), `sub_cpmk` and `assessments` (`code`, title from `description`, `weight`, `componentType`, `bonusMax`) go into `cpl_outcomes`, `cpmk_outcomes`, `sub_cpmk_outcomes`, `assessment_components`. v1 parent relations are turned into codes (`cplCode`, `cpmkCode`).
- `weights` is derived from the weighted, non-bonus assessments (v1 has no separate weights).
- `course_details`: credits, prerequisites, courseGroup, academicYear, publishedAt, description, syllabus, strategies, demonstrableOutcomes, learningSteps, assessmentNotes, reviewerName, approverName and `workload` (lecture, tutorial, practice, independent, total, ideal hours, breakdown).
- Defaults for columns v1 has no data for: `schedule_label`/`next_class_label` empty, `meeting` empty, `sections` (weekly plan) `[]`, default accent colour and cover image, default student AI limits, `term_id` null.
- Not imported (counted as notes): `rps` text, `rpsFile`, `thumbnail`, `workloadNotes`, `workloadSksMatch` (no v2 field).

**sections** (`course_sections` -> `course_sections`): name and sort order (v1 creation order). Names go through `normalizeSectionName`; an invalid name is cleaned (bad characters become `-`, cut to 24 chars) and reported as `name_normalized`. Duplicate names inside a course (case-insensitive) are skipped, and their enrollments map onto the surviving section. v1 `academicYear` and `semester` of a section are dropped.

**enrollments** (`enrollments` -> `enrollments`): `owner` is the student. Status `active`, `enrolled_at` from v1 `created`, `section_id` mapped by (course, normalized section name). Rows whose course or student was not imported are skipped. A section that cannot be mapped leaves the student unassigned (note `section_unmapped_left_unassigned`).

**Not imported** (counts printed in the report): admin users, `course_roster`, `roster_audit`, PocketBase internals and tokens, everything with no v2 table (AI evaluations, chats, practice, research, ...), and all later-stage tables (class sessions, files, assignments, submissions, attendance, live classes, builder, grades, support, AI providers).

## 6. Tests

`PGLITE_DATA_DIR=memory:// npx tsx --test server/__tests__/importV1.test.ts`. The test builds a synthetic v1 SQLite file from `v1-schema.sql` (schema only, 102 tables); no real data is in the repo.
