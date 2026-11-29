# LARAS v1 -> Larasv2 importer (stages 1 and 2)

One-way import from a PocketBase/SQLite snapshot into the Larasv2 Postgres database.
Stage 1 covers users, courses (with CPL/CPMK/Sub-CPMK/assessments), class sections and enrollments.
Stage 2 covers the weekly plan, assignments, submissions and attendance (stage names `weeklyplan`, `assignments`, `submissions`, `attendance`).
Everything else (files and blobs, live classes, builder documents, gradebook, support, AI data, ...) is reported as "not imported" and is left for later stages.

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
| `--stages users,courses,sections,enrollments,weeklyplan,assignments,submissions,attendance` | Subset of stages. Default: all. They always run in dependency order and look up earlier results in the target database, so `--stages submissions` works after a previous run. |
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

- Target ids are deterministic: `v1-<v1 id>` for users, courses, sections, enrollments, weekly plan entries and assignments; `v1-<id of the first row of the chain>` for submissions; `v1-att-<v1 course id>-<date>` for attendance sessions and `<session id>-<student id>` for attendance records. Running twice does not duplicate anything.
- After the first import the importer only **fills empty fields**. Stage 2 is stricter: an existing weekly plan, submission or attendance row is never touched, and an existing assignment only gets empty brief/due date/instructions/rubric/attachments filled. It never overwrites a v2 password, email, role, title, status, class assignment or anything a person edited in v2. To pick up a changed v1 value, clear the v2 field first (or delete the imported row).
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

**Not imported** (counts printed in the report): admin users, `course_roster`, `roster_audit`, PocketBase internals and tokens, everything with no v2 table (AI evaluations, chats, practice, research, ...), and all later-stage tables (files, live classes, builder, grades, support, AI providers). The report also lists, per stage 2 table, the columns that have a value but no v2 field, with row counts (for example `assignments columns with no v2 field: aiPolicy=3, ...`).

### Stage 2

Requires the stage 1 data (courses, students, enrollments) in the target. Rows whose course, assignment or student was not imported are skipped and counted.

**weeklyplan** (`class_sessions` -> `courses.sections` jsonb, as `CourseSection`)
- One entry per v1 session with an integer `week >= 1`, ordered by week. id `v1-<session id>`. `title` (else topic), `topic` (if empty, the descriptions of the v1 `topics` records the session links to are joined; `topics` is otherwise not imported), `learningActivity` = `synchronousMethod` (else `asynchronousMethod`), `assessmentNote` = `assessmentMethod`, `date` (the v1 date is date-only `YYYY-MM-DD 00:00:00Z`, used as is without any timezone shift; an invalid date is dropped).
- `cpmks`, `subCpmks`, `assessments` (id lists) become `cpmkCodes`, `subCpmkCodes`, `assessmentCodes`, using the codes already in the course. An id that belongs to another course or has no matching code in the course is dropped and counted (`relation_code_unresolved_dropped`). `cpls` has no field on a v2 section (CPL is derived from CPMK) and is only counted.
- `specialWeekType`: `normal`/`uts`/`uas`/`khusus` (any case) map directly and `normal` is not stored; any other non-empty value becomes `khusus` and is listed (`special_week_value_guessed`).
- `details`: learningIndicator, learningMaterial, duration, synchronousMethod, asynchronousMethod, assessmentMethod, assessmentWeight (only 1-100), references.
- Skipped: week missing or invalid, second session with the same week (the first by date/created wins), course not imported. A course that already has a plan is left alone (`course_plan_not_empty`). No lessons are created.

**assignments** (`assignments` -> `assignments`)
- `deadline` is a UTC instant; it is converted to Asia/Jakarta (UTC+7, no daylight saving): `dueDate` `YYYY-MM-DD`, `dueTime` like `11:59 PM` (the format the v2 UI writes). No deadline leaves both empty (`no_deadline_empty_due_date`); nothing is invented.
- `status`: `published` and `closed` -> `published = true`; `draft`, `archived` and any other or empty value -> `false` (unknown values are listed). Nothing becomes visible to students by accident.
- `instructions` (split into lines) plus `requirements` lines -> `instructions` jsonb; `brief` = first line (else the title). `publicToken` is kept when unique, otherwise (or when empty) `tk-v1-<id>`.
- `category`: v1 has none. `assessmentGroup` uts -> Midterm, uas -> Final; else `shape` quiz -> Quizzes, writing -> Essays; else Assignments.
- `rubric`: v1 keeps the real criteria in `taskConfig.criteria` (`label`, `weight`); `suggestedCriteria.pending` is only provisional. The importer uses taskConfig criteria, falls back to the suggestions, and otherwise one "Overall Quality & Accuracy" criterion (what v2's own create flow does); the source is counted (`rubric_from_suggestions`, `rubric_from_default`). Weights are turned into points that sum to 100 (`points` = 100). Levels are derived like v2 does: Exemplary = max, Proficient = 80%, Developing = 55%.
- `attachments`: metadata only (name from `file_library`/`course_resources`, size, type from the extension); `content` is empty and no blob is copied (`attachment_metadata_only_blob_not_copied`).
- `allowedAttempts`: 2 if v1 `allowRevision` else 1, raised to the longest imported revision chain.
- Not imported, counted by column: session, subCpmk, groupInfo, stages, mode, shape, taskConfig, publicEnabled, publicMax, checkEnabled, checkMax, activityType, parentAssignment, aiAssistEnabled, feedbackMode, personalizationThreshold, aiPolicy, assessmentGroup, assessmentWeight, revisionOf, revisionWorkflow.

**submissions** (`assignment_submissions` -> `submissions`)
- One row per student per assignment. The chain is every row of that student for that assignment, ordered by `revisionNumber`, `created`, `id` (the `originalSubmission`/`parentSubmission` links are not needed for grouping). The latest handed-in row is the v2 row; all handed-in rows (including the latest) become `revisions` entries `{version, submittedAt, mode, textResponse, attachmentName, elementAnswers}`, like v2's own resubmission. Id = `v1-<id of the first row of the chain>`, stable when later revisions appear.
- A graded earlier revision whose grade the latest no longer has is stored as v2's `previousGradeSnapshot`, never as the current grade. Drafts after a handed-in row are ignored; a chain with only drafts becomes `not_started` with `draftAnswers`.
- `status`: `graded` -> graded (`score` = rounded `grade`, `gradedAt`); `submitted` -> submitted; `late` -> submitted with `isLate`; `revision` ("needs revision") -> submitted; `draft`, empty or unknown -> `not_started`. A grade is only used when the status is `graded`. `released` is always false: a lecturer releases grades in v2 (`graded_awaiting_release` counts them).
- `content` -> `textResponse`, `link` -> `linkUrl`, `taskAnswers` -> `elementAnswers` (kept in the v1 shape, so the v2 renderer may not show it per element), `feedback`, `submittedAt` = v1 `created` of the latest row (v1 has no submitted-at column). `isLate` comes from the v1 `late` status only; it is not recomputed.
- `files` -> `attachmentName` (first file name only); the blob copy is a later stage and `attachment_awaiting_blob_copy` counts how many submissions wait for it. Group submissions only exist for the student who owns the v1 row (`group_submission_kept_for_owner_only`).
- Not imported, counted by column: gradedBy, group, autoScore, taskReview, transcript*, linkedFromPublic, revisionProvenance, revisionReflection.
- Insert-only: an existing v2 submission is left untouched.

**attendance** (`attendance` -> `attendance_sessions` + `attendance_records`)
- v1 attendance rows point to `class_sessions` (a meeting with a date). One v2 session per course and date: id `v1-att-<v1 course id>-<date>`, title = the first non-empty v1 session topic (else title) of that date, otherwise `Pertemuan <date>`; `section_id` is null. A session is only created when at least one record is imported. Two meetings on one date merge; the same student twice on one date keeps the most recently updated mark.
- Student: the v1 `student` account if imported, else the `course_roster` entry's NIM matched to an imported student. The student must be enrolled in the course.
- Status: `present`, `late`, `absent`, `excused` map directly; `sick`, `permission`, `izin`, `sakit` -> `excused` (counted); an empty or unknown status is skipped (`status_empty`, `status_unknown`), never guessed.

## 6. Tests

`PGLITE_DATA_DIR=memory:// npx tsx --test server/__tests__/importV1.test.ts`. The test builds a synthetic v1 SQLite file from `v1-schema.sql` (schema only, 102 tables, helper `server/__tests__/helpers/v1Fixture.ts`); no real data is in the repo.
