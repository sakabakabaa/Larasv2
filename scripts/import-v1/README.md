# LARAS v1 -> Larasv2 importer (stages 1 to 4)

One-way import from a PocketBase/SQLite snapshot into the Larasv2 Postgres database.
Stage 1 covers users, courses (with CPL/CPMK/Sub-CPMK/assessments), class sections and enrollments.
Stage 2 covers the weekly plan, assignments, submissions and attendance (stage names `weeklyplan`, `assignments`, `submissions`, `attendance`).
Stage 3 (opt-in) maps class sections onto the stage 2 data (`sectionmap`), and imports the gradebook (`gradebook`) and live classes (`live`).
Stage 4 (opt-in) copies files and attachments with their blobs: the file library (`libraryfiles`) and submission attachments (`submissionfiles`). It needs the v1 file storage directory (`--v1-files`).
Everything else (builder documents, support, AI data, ...) is reported as "not imported".

| Stage | `--stages` | Names | Needs |
|---|---|---|---|
| 1 | `1` | `users, courses, sections, enrollments` | snapshot |
| 2 | `2` | `weeklyplan, assignments, submissions, attendance` | stage 1 data |
| 3 (opt-in) | `3` | `sectionmap, gradebook, live` | stages 1 and 2 data |
| 4 (opt-in) | `4` | `libraryfiles, submissionfiles` | stages 1 and 2 data, `--v1-files`, Supabase Storage env with `--commit` |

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
| `--stages 1,2,3,4` or names (`users,courses,sections,enrollments,weeklyplan,assignments,submissions,attendance,sectionmap,gradebook,live,libraryfiles,submissionfiles`) | Subset of stages. `1` = users..enrollments, `2` = weeklyplan..attendance, `3` = sectionmap, gradebook, live, `4` = libraryfiles, submissionfiles. **Default: stages 1 and 2.** Stage 3 is opt-in because it changes stage 2 data (`--stages 3`, or `--stages 1,2,3` for everything). Stage 4 is opt-in too (`--stages 4`, or `--stages 1,2,3,4`). Stages always run in dependency order and look up earlier results in the target database, so `--stages submissions` and `--stages 3` work after a previous run. |
| `--v1-files <dir>` | Stage 4, required for it: the PocketBase `storage` directory (`<collectionId>/<recordId>/<file name>`). Read only. |
| `--v1-collections file_library=<id>,assignment_submissions=<id>` | Stage 4, optional: the PocketBase collection ids, if the snapshot has no `_collections` table. Normally not needed: the ids come from `_collections`, and if a record directory is not under the known id the importer scans `<dir>/*/<recordId>`. |
| `--upload-concurrency <n>` | Stage 4 with `--commit`: parallel uploads (default 4, 1 to 16). |
| `--commit` | Write for real. Without it nothing is kept. |
| `--allow-partial` | With `--commit`, keep the good rows even if some rows failed. Default: any failed row rolls the whole run back. |
| `--no-migrate` | Do not run pending database migrations first. |

Target: `DATABASE_URL`, or `PGLITE_DATA_DIR` (use `memory://` for a throwaway run). If neither is set the CLI refuses to run rather than fall back to the default local PGlite directory.
Run it with `NODE_ENV` unset or `development` so the server's production env checks (Supabase keys etc.) do not apply to a one-off script.

Stage 4 with `--commit` uploads to the same private Supabase Storage bucket the app uses: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_STORAGE_BUCKET` (default `larasv2-files`) must be set, and the bucket must exist. Without them the commit refuses to run (it never falls back to a local disk folder). A dry run needs none of that.

Exit codes: `0` ok, `1` at least one row failed or the source-vs-target comparison does not match, `2` bad arguments, snapshot missing or target unreachable.

Note: the importer runs pending migrations first (like the server at startup). That happens outside the import transaction, so even a dry run applies migrations if the target is behind.

## 3. Read the report

Per stage and table: `read`, `inserted`, `updated`, `unchanged`, `skipped` (reason counts, with v1 ids for collisions and invalid rows), `failed` (v1 id and a short code like `db_error_23514`), notes (counts of non-blocking adjustments). It also lists v1 data not imported (row counts only) and a source-vs-target comparison.
The report only contains v1 record ids, counts and reason codes: never emails, NIMs, names, password hashes or database error text.

## 4. Idempotency and safety

- Target ids are deterministic: `v1-<v1 id>` for users, courses, sections, enrollments, weekly plan entries, assignments, gradebook columns and entries, live sessions and live attempts; `v1-<id of the first row of the chain>` for submissions; `v1-att-<v1 course id>-<date>` for attendance sessions and `<session id>-<student id>` for attendance records. Running twice does not duplicate anything.
- After the first import the importer only **fills empty fields**. Stage 2 is stricter: an existing weekly plan, submission or attendance row is never touched, and an existing assignment only gets empty brief/due date/instructions/rubric/attachments filled. It never overwrites a v2 password, email, role, title, status, class assignment or anything a person edited in v2. To pick up a changed v1 value, clear the v2 field first (or delete the imported row).
- Email and NIM are unique case-insensitively in v2. A v1 user that collides with an existing v2 user, or with an earlier user in the snapshot, is skipped and reported by v1 id.
- Rows are written inside savepoints so one bad row is recorded as `failed` without aborting the rest. A failed row makes the exit code non-zero and rolls everything back unless `--allow-partial` is set.
- Stage 4: rows are written in the transaction, blobs are uploaded before it. If the transaction rolls back, no row is left, but blobs that were already uploaded stay in the bucket: they are counted as `orphan blobs` in the report. They are harmless (the next run finds them by key and size and reuses them); delete `courses/v1-*/` objects only if you abandon the import.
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

**Not imported** (counts printed in the report): admin users, `course_roster`, `roster_audit`, PocketBase internals and tokens, everything with no v2 table (AI evaluations, chats, practice, research, ...), later-stage tables (files, builder, support, AI providers) and the stage 3 leftovers listed below. The report also lists, per stage 2 table, the columns that have a value but no v2 field, with row counts (for example `assignments columns with no v2 field: aiPolicy=3, ...`).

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
- `attachments`: metadata only (name from `file_library`/`course_resources`, size, type from the extension); `content` is empty and no blob is copied (`attachment_metadata_only_blob_not_copied`); assignment attachments stay metadata only in stage 4 too (v2 stores them inline, `content` is empty).
- `allowedAttempts`: 2 if v1 `allowRevision` else 1, raised to the longest imported revision chain.
- Not imported, counted by column: session, subCpmk, groupInfo, stages, mode, shape, taskConfig, publicEnabled, publicMax, checkEnabled, checkMax, activityType, parentAssignment, aiAssistEnabled, feedbackMode, personalizationThreshold, aiPolicy, assessmentGroup, assessmentWeight, revisionOf, revisionWorkflow.

**submissions** (`assignment_submissions` -> `submissions`)
- One row per student per assignment. The chain is every row of that student for that assignment, ordered by `revisionNumber`, `created`, `id` (the `originalSubmission`/`parentSubmission` links are not needed for grouping). The latest handed-in row is the v2 row; all handed-in rows (including the latest) become `revisions` entries `{version, submittedAt, mode, textResponse, attachmentName, elementAnswers}`, like v2's own resubmission. Id = `v1-<id of the first row of the chain>`, stable when later revisions appear.
- A graded earlier revision whose grade the latest no longer has is stored as v2's `previousGradeSnapshot`, never as the current grade. Drafts after a handed-in row are ignored; a chain with only drafts becomes `not_started` with `draftAnswers`.
- `status`: `graded` -> graded (`score` = rounded `grade`, `gradedAt`); `submitted` -> submitted; `late` -> submitted with `isLate`; `revision` ("needs revision") -> submitted; `draft`, empty or unknown -> `not_started`. A grade is only used when the status is `graded`. `released` is always false: a lecturer releases grades in v2 (`graded_awaiting_release` counts them).
- `content` -> `textResponse`, `link` -> `linkUrl`, `taskAnswers` -> `elementAnswers` (kept in the v1 shape, so the v2 renderer may not show it per element), `feedback`, `submittedAt` = v1 `created` of the latest row (v1 has no submitted-at column). `isLate` comes from the v1 `late` status only; it is not recomputed.
- `files` -> `attachmentName` (first file name only); the blob copy is stage 4 (`submissionfiles`) and `attachment_awaiting_blob_copy` counts how many submissions wait for it. The name stays the v1 stored file name (with PocketBase's random suffix). Group submissions only exist for the student who owns the v1 row (`group_submission_kept_for_owner_only`).
- Not imported, counted by column: gradedBy, group, autoScore, taskReview, transcript*, linkedFromPublic, revisionProvenance, revisionReflection.
- Insert-only: an existing v2 submission is left untouched.

**attendance** (`attendance` -> `attendance_sessions` + `attendance_records`)
- v1 attendance rows point to `class_sessions` (a meeting with a date). One v2 session per course and date: id `v1-att-<v1 course id>-<date>`, title = the first non-empty v1 session topic (else title) of that date, otherwise `Pertemuan <date>`; `section_id` is null (stage 3 `sectionmap` maps it). A session is only created when at least one record is imported. Two meetings on one date merge; the same student twice on one date keeps the most recently updated mark.
- Student: the v1 `student` account if imported, else the `course_roster` entry's NIM matched to an imported student. The student must be enrolled in the course.
- Status: `present`, `late`, `absent`, `excused` map directly; `sick`, `permission`, `izin`, `sakit` -> `excused` (counted); an empty or unknown status is skipped (`status_empty`, `status_unknown`), never guessed.

### Stage 3

Opt-in: `--stages 3` after stages 1 and 2 are in the target (or `--stages 1,2,3` on an empty one). Each part is idempotent and fill-only like the earlier stages.

**sectionmap** (section mapping for stage 2 data; re-runs the weekly plan and attendance steps in section aware mode, reported under `stage: sectionmap`)
- Section value: the v1 `section` of an attendance row (else of its class session). It is a v1 section record id or a plain name; either is matched, case-insensitively, to the v2 `course_sections` row of the same course (stage 1 created them; a leading `Kelas `/`Class ` is ignored when the match is unambiguous). Empty or unknown means the whole course (`section_id` null; unknown values are counted as `section_unmatched_left_whole_course`).
- **attendance**: a date whose rows belong to one class becomes that class's session (`attendance_sessions.section_id`). A date with several classes becomes one session per class, `v1-att-<v1 course id>-<date>-<v2 section id>`; rows without a known class stay in the whole-course session `v1-att-<v1 course id>-<date>`. Sessions imported earlier get their empty `section_id` filled (a class somebody set in v2 is never changed). Records that an earlier run put into a merged session move to the class session (same status); the emptied merged session is removed, or kept (and counted) if v2 added its own records to it. The same student on one date still keeps one mark (the most recently updated).
- Running plain stage 2 (`--stages attendance`) after the mapping does not recreate merged sessions: such a day is reported as `day_already_split_by_class_mapping` and rows that are not there yet are skipped (`day_split_by_class_mapping_rerun_stage_3`); run `--stages 3` to add them.
- **weekly plan**: v1 keeps one `class_sessions` row per class for the same week; v2 has one plan entry per week and no class field on it. The first row (by week, created, id) stays; a same-week row of another class is merged away and counted (`section_row_merged_into_week`, and `section_row_date_differs_kept_first` when its date differs). Dropped: the other class's topic, date and activity text. A same-week row of the same class (or with no class) is still a skipped duplicate (`duplicate_week_in_course`).

**gradebook** (`grade_components` -> `gradebook_columns`, `grade_entries` -> `gradebook_entries`)
- Every imported column is `published = false` and unlocked: students see nothing until a lecturer publishes it in v2 (v1 `status`, even `published`, is only counted: `component_published_in_v1_left_unpublished`). No `grade_releases` log rows are written and submissions stay unreleased.
- Column source: an attendance component (v1 `sourceType` attendance) becomes the persisted attendance column (`source_type = attendance`, source id `__attendance__`); a component whose `assignment` is an imported assignment of the same course becomes that assignment's persisted column (v2 derives one column per assignment itself, so a separate manual copy would count twice); everything else is `manual`. A second v1 component for the same assignment or attendance is kept as a manual column (`second_component_for_same_source_kept_manual`). If v2 already has its own persisted column for that source the v1 component and its entries are skipped (`column_exists_for_source_in_v2`). An unresolvable assignment link is dropped (`assignment_link_unresolved_kept_manual`).
- `title` = `name` (else `description`), `kind` = v1 `kind` (`assignment`, `quiz`, `exam`, `participation`, `attendance`, `bonus`, `manual`, plus a few Indonesian/English synonyms; unknown becomes `manual` and is counted), `maxPoints` = `maxScore` (0 becomes 100, counted), `bonusMax`, `weight` (0 becomes null), `sortOrder` = v1 order x 10. `componentCode`: a name or title that equals an RPS component code or title, else the inference v2 itself uses for its columns (`component_code_inferred`, or `component_code_none`).
- Entries: one per (column, student), id `v1-<entry id>`. `value` is a number, a numeric string, or a small JSON object (`score`/`value`/`points`/`grade`, `status` missing or excused); empty and unparsable values are skipped and counted. Students must be imported and enrolled. A score above the column maximum is imported as is (`score_above_column_max`). `note` is kept; `updated_by_name` is `v1 import`. An existing v2 entry for the same cell is never replaced.
- Not imported: `grade_components` description, chapters, revision, `attendanceLateCredit`/`attendanceExcusedCredit` (v2's single `attendance_credit` has a different meaning, so it stays 0), status; `grade_entries` chapters, revision, source; and the tables `grade_overrides` (final-grade overrides), `grade_publications`, `grade_releases`, `grade_release_items`, `grade_change_*` (counts only).

**live** (`scheduled_classes` -> `live_sessions`, `scheduled_class_participants` -> `live_attempts`, `scheduled_class_activities` -> `live_sessions.activities`)
- Class: `startsAt` (UTC) -> `scheduled_date` and 24 hour `start_time` in Asia/Jakarta; `duration_minutes` = `endsAt - startsAt` (clamped to v2's 15-240, defaulted to 60 when `endsAt` is missing or not after `startsAt`; counted); `ends_at` = start + duration; `join_until` = v1 `joinUntil` (else start + 15 min); `join_window_label` as v2 writes it; `rps_week` from the class session the v1 class points to; `section_id` from `section` (same matching as above); title (else `Live class <date>`).
- Status: **nothing is imported as `live`** and check-in is never left open. `cancelled` and `draft` stay; v1 completed values and every class whose end is in the past become `completed`; a future class (also a v1 `live`/`active` one, counted as `live_status_imported_as_scheduled`) becomes `scheduled`. Unknown v1 values are mapped by time and counted.
- Results: `releaseResults = true` on a completed class sets `results_released_at` (v1 clearly says released and v2 has the same flag); on a class that is not completed the flag is ignored (counted).
- Activities: only title and planned minutes. Each becomes an `activities` entry plus one empty `text` element carrying the title, so the structure is visible in the v2 builder. The real content (`snapshot`, `materials`, `cpmks`, `subCpmks`, `kind`, `required`) is not imported (counted).
- Participants: a v1 participant with a `checkedInAt` becomes a `live_attempts` row (check-in time, last seen as last saved) with no answers, no submission and no score. The student is the v1 `student` account, else the roster NIM; they must be imported and enrolled. Earliest check-in wins for a student seen twice.
- Not imported: `scheduled_activity_attempts` (answers and per-activity scores: v2 has one score per live attempt and per-element answers, and the v1 shapes and scales are not comparable), `scheduled_assessments`, `scheduled_grading_settings`, `scheduled_class_events`, `scheduled_ai_drafts`; class `instructions`, `lateAfterMin`, `revision`, `academicSnapshot`. Like every live class, an imported one gets its own derived column in the v2 gradebook; it holds no scores because none are imported.

### Stage 4

Opt-in: `--stages 4 --v1-files <storage dir>` after stages 1 and 2 are in the target, or `--stages 1,2,3,4` on an empty one. Fill-only and idempotent like the earlier stages.

**Where the files are.** PocketBase keeps each file at `<storage>/<collectionId>/<recordId>/<file name>`; the v1 column holds the stored file name. The collection id comes from the snapshot's `_collections` (by table name), else `--v1-collections`, else the importer scans the two directory levels for `<recordId>`. A v1 record id, collection id or file name that is empty or contains `/`, `\`, `..` or a NUL byte is rejected (`path_unsafe`). A symlink (the file, or any directory on the way) is never followed (`symlink_rejected`); the file is opened with `O_NOFOLLOW`. Nothing outside the directory is read.

**libraryfiles** (`file_library` -> `course_files` + objects in the private bucket)
- One v2 row per linked v1 course (`course` is a list): the first course gets id `v1-<record id>`, further ones `v1-<record id>-<v1 course id>`. Each row has its own object. A record with no course (`no_course_linked`) or only courses that were not imported (`course_not_imported`) is skipped: v2 files always belong to a course.
- Row and object look like a normal v2 library upload (`POST /api/courses/:id/files`): storage key `courses/<course id>/<file id>/<sanitized name>` (the v2 scheme, from `server/storageService.ts`), `mime_type` from the extension, `size_bytes` and `checksum_sha256` of the real file, `size_label`, `kind` by extension (same rule as the upload dialog), one version entry, no folder, `uploaded_at_label` like `Nov 22, 2026`, v1 `created`/`updated` as `created_at`/`updated_at`. Name: v1 `title` (the file's extension is appended when the title has none), else the file name without PocketBase's random suffix.
- Differences from a v2 upload: `attached_to_ai` is false (no extracted text exists yet, so the file would be an empty AI source; the lecturer switches it on). A v1 `status` of `archived`, `deleted`, `trashed` or `removed` imports the file into the v2 trash (restorable).
- Not imported: v1 `owner`, `access`, `description`, `version`, `restoredFrom`, `cpmk`, `subCpmk`, `session`, parse status and hash columns, `kind`, `restrictDownload` (counted per column), a second file in one record (`extra_file_not_imported`), the tables `file_versions`, `file_extractions`, `file_contexts` and `course_resources` blobs (counted as not imported). An existing v2 row is never touched.

**submissionfiles** (`assignment_submissions.files` -> `submissions.attachment_storage_path`)
- v2 keeps one attachment per submission, so only the **first file of the latest handed-in row** of each chain is copied (the row stage 2 already created). Key `courses/<course id>/sub-<submission id>/<sanitized name>`. The row gets `attachment_storage_path`, and `attachment_name` if empty. Text files (`text/*`, `.txt .md .csv .json`) also fill an empty `attachment_text` (first 20 000 characters), like the v2 submission route. A submission that already has a stored file is left alone. `updated_at` is not changed.
- Dropped, counted: the other files of the latest row (`extra_attachment_not_imported`), files of earlier revisions (`earlier_revision_attachment_not_imported`; v2 revisions only carry a name) and of drafts (`draft_attachment_not_imported`). A chain whose submission is not in the target is skipped (`submission_not_in_target`): run stage 2 first.

**Skip reasons** (counts, with v1 ids, never names or paths): `file_name_missing`, `file_missing`, `path_unsafe`, `symlink_rejected`, `not_a_regular_file`, `collection_unresolved`, `empty_file`, `oversize` (limit 10 MiB, the same ceiling v2 enforces on library uploads and submission attachments), `unsupported_type` (scripts, executables and active web content: `exe dll bat cmd com scr msi sh ps1 vbs jar apk php js mjs html htm svg`; every other extension is accepted, as in v2).

**Dry run** verifies each source file (exists, safe path, no symlink, type, size) and reports counts and total bytes. It does not read file contents and does not call storage at all.
**Commit**: each blob is uploaded once through the v2 storage service (`uploadPrivateFileObject`, Supabase client, private bucket) with at most `--upload-concurrency` in flight. Keys are deterministic, so a re-run first asks the bucket for the object and skips the upload when it exists with the same size (the checksum is still computed, streamed). Memory: at most one file per worker is in memory (10 MiB ceiling), never the whole set. A failed upload makes that row `failed` (reason `upload_failed`), which rolls the run back unless `--allow-partial`.
**Transaction**: run alone (`--stages 4`) the importer plans and uploads before opening the database transaction, so the transaction is short; combined with stages 1 to 3 it all runs in one transaction (the rows it needs only exist there), which stays open during the uploads: on a very large set run stages 1 to 3 first, then `--stages 4`.

**Running it on the VPS** (v1 files copied to e.g. `/srv/laras-v1/storage`, snapshot at `/srv/laras-v1/snapshot.db`):

```sh
export DATABASE_URL=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... SUPABASE_STORAGE_BUCKET=larasv2-files
npx tsx scripts/import-v1/run.ts --snapshot /srv/laras-v1/snapshot.db --stages 4 --v1-files /srv/laras-v1/storage            # dry run
npx tsx scripts/import-v1/run.ts --snapshot /srv/laras-v1/snapshot.db --stages 4 --v1-files /srv/laras-v1/storage --commit
```

Read the dry-run report first: file counts, total bytes and the skip reasons. Copy the v1 `storage` directory as a snapshot too (e.g. `rsync -a`), not from the live PocketBase folder.

## 6. Tests

`PGLITE_DATA_DIR=memory:// npx tsx --test server/__tests__/importV1.test.ts server/__tests__/importV1Files.test.ts`. Stage 4 tests (`importV1Files.test.ts`) build a temp storage tree with tiny fake files (`addSyntheticFiles` in the fixture helper) and inject an in-memory storage client: no network, no real Supabase. The test builds a synthetic v1 SQLite file from `v1-schema.sql` (schema only, 102 tables, helper `server/__tests__/helpers/v1Fixture.ts`; one variant adds other-class rows for the same weeks); no real data is in the repo.
