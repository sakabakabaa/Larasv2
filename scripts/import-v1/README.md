# LARAS v1 -> Larasv2 importer (stages 1 to 5)

One-way import from a PocketBase/SQLite snapshot into the Larasv2 Postgres database.
Stage 1 covers users, courses (with CPL/CPMK/Sub-CPMK/assessments), class sections and enrollments.
Stage 2 covers the weekly plan, assignments, submissions and attendance (stage names `weeklyplan`, `assignments`, `submissions`, `attendance`).
Stage 3 (opt-in) maps class sections onto the stage 2 data (`sectionmap`), and imports the gradebook (`gradebook`) and live classes (`live`).
Stage 4 (opt-in) copies files and attachments with their blobs: the file library (`libraryfiles`) and submission attachments (`submissionfiles`). It needs the v1 file storage directory (`--v1-files`).
Stage 5 (opt-in) turns the live class activities into real builder content and brings the student answers and scores over (`livecontent`, `liveresults`).
Everything else (builder documents, support, AI data, ...) is reported as "not imported".

| Stage | `--stages` | Names | Needs |
|---|---|---|---|
| 1 | `1` | `users, courses, sections, enrollments` | snapshot |
| 2 | `2` | `weeklyplan, assignments, submissions, attendance` | stage 1 data |
| 3 (opt-in) | `3` | `sectionmap, gradebook, live` | stages 1 and 2 data |
| 4 (opt-in) | `4` | `libraryfiles, submissionfiles` | stages 1 and 2 data, `--v1-files`, Supabase Storage env with `--commit` |
| 5 (opt-in) | `5` | `livecontent, liveresults` | stage 3 `live` data; stage 4 `libraryfiles` for the file elements |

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
| `--stages 1,2,3,4,5` or names (`users,courses,sections,enrollments,weeklyplan,assignments,submissions,attendance,sectionmap,gradebook,live,libraryfiles,submissionfiles,livecontent,liveresults`) | Subset of stages. `1` = users..enrollments, `2` = weeklyplan..attendance, `3` = sectionmap, gradebook, live, `4` = libraryfiles, submissionfiles, `5` = livecontent, liveresults. **Default: stages 1 and 2.** Stage 3 is opt-in because it changes stage 2 data (`--stages 3`, or `--stages 1,2,3` for everything). Stage 4 is opt-in too (`--stages 4`, or `--stages 1,2,3,4`), and so is stage 5 (`--stages 5`, or `--stages 1,2,3,4,5`). Stages always run in dependency order and look up earlier results in the target database, so `--stages submissions` and `--stages 3` work after a previous run. |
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
- Stage 5 writes into live sessions and check-in rows that stage 3 created; it never overwrites what was edited in v2 (see Stage 5 below). A dry run rolls back all of it.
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
- Activities: stage 3 only brings title and planned minutes. Each becomes an `activities` entry plus one empty `text` element carrying the title, so the structure is visible in the v2 builder. The real content (`snapshot`, `materials`, `kind`) comes with stage 5; `required`, `cpmks` and `subCpmks` are never imported (counted).
- Participants: a v1 participant with a `checkedInAt` becomes a `live_attempts` row (check-in time, last seen as last saved) with no answers, no submission and no score. The student is the v1 `student` account, else the roster NIM; they must be imported and enrolled. Earliest check-in wins for a student seen twice.
- Not imported by stage 3: `scheduled_activity_attempts` (answers and scores come with stage 5 `liveresults`), `scheduled_assessments`, `scheduled_grading_settings`, `scheduled_class_events`, `scheduled_ai_drafts`; class `instructions`, `lateAfterMin`, `revision`, `academicSnapshot`. Like every live class, an imported one gets its own derived column in the v2 gradebook; it only holds scores after stage 5 `liveresults` ran.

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

### Stage 5

Opt-in: `--stages 5` after stages 1 to 3 (and 4, for the file elements) are in the target, or `--stages 1,2,3,4,5` on an empty one. `livecontent` writes the builder content, `liveresults` the student answers and scores; `--stages livecontent` alone is fine, `liveresults` needs the content (else every attempt is skipped as `session_content_not_imported`). Stages 1 to 4 are untouched by it.

**livecontent** (`scheduled_class_activities` -> `live_sessions.activities` / `elements` / `versions`)
- Every v1 activity (ordered by `position`) becomes a group: an `activities` entry `{id: v1-<activity id>, title, plannedMinutes}` (the same ids stage 3 used) and its elements, all with `activityId` set. Element ids are `v1-<activity id>-<slot>`; the slot is a fixed number per kind of element, not a running counter, so an id stays the same when a file is imported later or a v1 item is dropped. Slots: `1` lecturer text, `2` lesson, `4` link, `10+n` lesson video n, `20+n` file n (position in materials, then `snapshot.sources`), `100+n` worksheet item or quiz question n, `200+n` worksheet text block n, `900` the kind element (`901` the material note).

| v1 | v2 element |
|---|---|
| `snapshot.content` | `text` (`bodyText`) |
| `snapshot.lesson` | `explainer`: goal = instruction (German in `instructionDe`, Indonesian in `instructionId`, `showGerman` when both exist); steps, scenes (title, intro and card lines in the detail) and the note become `explainerSteps` (heading = German, detail = Indonesian; at most 50) |
| `lesson.videos[]` with an absolute http(s) `src`, or a v1 path `/media/lessons/...` (no `..`) | `video` (`mediaUrl` = that exact path; the poster has no v2 field and is dropped) |
| `snapshot.url` (absolute http(s)) | `link_file` (`linkUrl`) |
| `materials[]`, `snapshot.sources[]` | `link_file` for a file stage 4 imported into the session's course (`v1-<file id>` or `v1-<file id>-<v1 course id>`), once per file; `linkUrl` = `/api/files/<v2 file id>/download`, `mediaName`/`mediaSizeKb` = the file's name and size |
| worksheet item `image` (a v1 file_library id) | `image` element (slot 300+n) just before the question: `mediaUrl` = `/api/files/<v2 file id>/download`, `altText` = the prompt |
| `worksheet.items`, `select` with options | `mcq` with the options; `correctOptionIndex` from the answer key when there is one |
| `worksheet.items`, `text` (and `select` without options) | `short_answer`; `answerKeyText` from the answer key when there is one |
| `worksheet.answerKey.items[<id>]` `{mode:'exact', accepted, points}` | select: `correctOptionIndex` = first accepted value that matches an option (exact text, then v1's normalisation: trim, collapse spaces, drop trailing `. ! ?`, case-insensitive); text: `answerKeyText` = `accepted[0]` (v2 compares one string). More accepted values go into `explanation` as "Also accepted: ..." (`key_multiple_accepted`). `points` become the weight for the v2 points |
| `answerKey` `{mode:'reference', modelAnswer, rubric}` | `answerKeyText` = model answer, `explanation` = rubric, 0 points, never auto-scored (a reference on a select item is ignored) |
| `worksheet.blocks` | honoured only when every block is plain: `instructions` (becomes a `text` element, slot 200+n) and `writing`/`reflection` (item references, in block order; `lesson` and `acknowledgement` blocks are ignored because lesson and ack elements exist anyway). Any other block type (`match`, `gap`, `passage`, `image`, `audio`), a missing or repeated item reference: all blocks are dropped and the items keep their v1 order (`worksheet_blocks_dropped`). Block prompts, response length and rows are dropped (`worksheet_block_prompt_dropped`) |
| `snapshot.questions[]` (quiz) | `mcq` with `correctOptionIndex`, `explanation` and points |
| kind `material` | plus a `read_confirm`, and a `writing` (slot 901) when at least one v1 attempt has a free `text` |
| kind `exit_ticket` | plus a `reflection` |
| kind `assignment` without worksheet items | plus a `writing` (holds the v1 free text) |
| kind `assignment` with worksheet items | plus a `writing` (slot 900) only when at least one v1 attempt of the activity has a free `text`; it is scored like any writing element |

- **Files**: v2's `link_file` has no file id field, so the imported file is reached through `GET /api/files/:id/download` (`server.ts`): it answers 302 to the short-lived signed URL (`Cache-Control: private, no-store`) after exactly the same access checks as `GET /api/files/:id/download-url` (same functions: signed-in, course access, trashed files are a 404). Students only get files of their own courses. A file that stage 4 did not import (`file_not_imported`) or that is in the v2 trash (`file_in_trash`; for images `worksheet_image_file_not_imported` / `worksheet_image_file_in_trash`) is dropped and counted, never linked. `mediaName` is kept next to the working link; v2 still draws its own placeholder download button for `mediaName` (it saves a stub text file), so students see the real link plus that button until a lecturer removes the file name.
- **Points**: the session total is exactly 100. v1 only auto-scores a quiz and a worksheet that has an exact answer key (a plain assignment, an unkeyed worksheet, a material and an exit ticket always have v1 score 0 = not scored), so a **scored activity** is a `quiz`, or an activity with at least one exact-keyed worksheet item, whose grading mode is not `ungraded` (`scheduled_grading_settings`, per activity, else per class). Each scored activity that has keyed elements shares the 100 equally (largest remainder); inside it the points go to the keyed elements in proportion to the v1 points (quiz question points, answer key points), so the activity keeps its share. Unkeyed items, reference items, free-text writing elements and every element of an unscored activity get 0. If nothing is keyed no points are set and no score is imported. v1 percent scores are kept, never recomputed.
- **Edit-safe and idempotent**: the elements are written when the session still holds only the stage 3 placeholders, or when every element id starts with `v1-` and the elements and activities still equal the one version entry the import saves (`id v1-import`, label "Imported from LARAS v1", so the lecturer can also restore it). That second case lets a later run add a file that was imported afterwards. Anything else (a non-`v1-` element, a changed imported element, an emptied session) was edited in v2: it is skipped (`session_edited_in_v2`) and its attempts are not touched. A session equal to the plan is `unchanged`; a second `--commit` changes nothing.
- Dropped and counted (`content not carried over` in the report): lesson scene detail beyond title, intro and cards (`sentence`, card tone), `videoNote`, `source`, `_beforeLessonVideos`, video poster and duration, videos whose `src` is not an absolute URL (`video_src_not_absolute_url`), links that are not absolute (`url_not_absolute`), files that were not imported (`file_not_imported`) or are in the v2 trash (`file_in_trash`), worksheet images whose file was not imported or is in the trash, quiz `sourceId`/`sourceQuote`, quiz questions without options, `required`/`cpmks`/`subCpmks`, content over v2's limits (500 elements, 100 activities, 50 steps, 50 000 characters).
- **Media**: the lesson videos keep their v1 path `/media/lessons/<id>/<id>.mp4`. v2 serves that path to signed-in users from the directory in `LESSON_MEDIA_DIR` (`server/lessonMedia.ts`: media file types only, Range support, private cache headers, no listing, no dotfiles, no traversal; 404 when the variable is unset). The builder accepts the prefix as a safe media URL (`isSafeBuilderUrl`), and a `video` element with a media URL now renders a real `<video controls>` (the CSP already allows same-origin `media-src`). The importer never checks the media directory: a path is kept whether or not the file exists yet. How to copy the files: `docs/DEPLOY-VPS.md`.
- A class whose activities produce no element at all keeps its stage 3 placeholders (`no_content_to_import`). After the import a lecturer who publishes such a session sees v2's own checks: worksheet `mcq` items that have no usable answer key in v1 are flagged "needs a correct answer" until the lecturer picks one; keyed items pass.

**liveresults** (`scheduled_activity_attempts` -> `live_attempts.answers`, `score`, `submitted_at`, `graded_at`)
- One v2 attempt per student and class, filled from all of that student's activity attempts. Only the check-in rows stage 3 created are filled (v2 has no check-in time to invent): a v1 attempt of a student who did not check in is skipped (`student_not_checked_in`).
- Answers are keyed by the element ids above: a worksheet `select` answer is v1's chosen option text, matched exactly against the item's options first, then trimmed and case-insensitively; only when no option text matches is a single letter `a`, `b`, `c` read as the option position (a letter beyond the options: `select_letter_out_of_range`; anything else, e.g. an "other" value: `select_value_invalid`), worksheet text stays text, quiz `q<i>` is the option index of question `i` (out of range or for a dropped question: dropped), `acknowledged: true` becomes `true` on the `read_confirm`, `text` goes to the `writing`/`reflection` element (worksheet assignments and materials get a writing element for it when students wrote any). A `text` or `acknowledged` without such an element (unknown kinds, quiz) is dropped and counted (`text_no_target_element`, `acknowledged_no_element`). Answers that cannot be read at all are `answers_unparsable`.
- `submitted_at` = `finalizedAt` of the latest complete (and not expired) attempt, else null: expired and incomplete attempts keep their answers but stay unsubmitted. `revision` = the highest v1 revision. `last_saved_at` moves forward to the latest v1 save.
- **Score**: v1 has no manual grades that matter (`scheduled_assessments` is empty in practice), so v1's own auto-scored percent `score` (0 to 100) is the signal. v2 keeps one integer per student and class: `score` = rounded mean of the student's v1 percent scores over the session's scored activities (see Points) that the student has an attempt for (expired attempts count with their v1 score), clamped to 0..100 (so never above the session maximum of 100); null when the student has no attempt on a scored activity or when nothing in the session is scorable. `graded_at` = the latest finalization of those attempts, `feedback` stays null (v1 has none). Worksheet answers are not re-scored. The report counts attempts with a score and how many activity scores were averaged.
- **v2 wins**: an attempt is filled only while it is still the untouched stage 3 check-in (id `v1-...`, no answers, revision 0, no score, not submitted), or still what an earlier run of this stage wrote: id `v1-...`, no feedback and `updated_at`/`graded_at` not later than the v1 timestamps the importer used (every v2 save, grade or submit stamps the current time). So a re-run after a change in this stage refreshes untouched attempts and leaves graded or edited ones alone. An attempt that already equals the import is `unchanged`; one that changed in v2 (`attempt_changed_in_v2`) or was created in v2 (`attempt_created_in_v2`) is left alone. Results are only written when the session's elements still equal the imported ones.
- Skip reasons (counts, never names): `class_not_imported`, `class_missing_in_v1`, `activity_missing_in_v1`, `class_has_no_content`, `student_unresolved`, `student_not_imported`, `student_not_checked_in`, `session_edited_in_v2`, `session_content_not_imported`, `attempt_changed_in_v2`, `attempt_created_in_v2`.
- Not imported: `scheduled_assessments`, `scheduled_grading_settings` (only read to leave `ungraded` activities out of the score), `scheduled_class_events`, per-activity scores (averaged into the single session score), activity events.

The report has a "live class content and results (stage 5)" section: sessions written, elements created by type, content not carried over by reason, worksheet answer keys (items keyed by type, reference answers, items without a key, several accepted values), attempts filled/unchanged/skipped, answers mapped and dropped by reason, scores set and how many v1 activity scores they come from. Ids, counts and reason codes only: no prompts, answers, titles or names.

## 6. Tests

`PGLITE_DATA_DIR=memory:// npx tsx --test server/__tests__/importV1.test.ts server/__tests__/importV1Files.test.ts server/__tests__/importV1Live.test.ts`. Stage 5 tests (`importV1Live.test.ts`, fixture option `liveContent`) cover every activity kind and answer shape, the 100-point split and score math, idempotency, v2-edit protection, dry-run rollback, the v2 builder save validation and the report text. Stage 4 tests (`importV1Files.test.ts`) build a temp storage tree with tiny fake files (`addSyntheticFiles` in the fixture helper) and inject an in-memory storage client: no network, no real Supabase. The test builds a synthetic v1 SQLite file from `v1-schema.sql` (schema only, 102 tables, helper `server/__tests__/helpers/v1Fixture.ts`; one variant adds other-class rows for the same weeks); no real data is in the repo.
