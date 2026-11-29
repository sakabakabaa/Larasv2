# Class sections (A/B), sorting and Penilaian declutter

Revised from `implementation_plan.md` after review. One shared course (one RPS, materials, assignments, rubrics) with parallel class sections that slice roster, attendance, live classes, grading and gradebook.

## Decisions (my calls, change if wrong)

- A section is a real record with a stable id (`course_sections`), not a free-text label. Rename updates one row.
- `enrollments.section_id` is nullable. `null` = "Unassigned". Nothing is hidden when a student has no class.
- Attendance sessions and live classes get an optional `section_id`. `null` = whole course (today's behavior, so existing data keeps working). With a section, only that section's students get records and may check in.
- A course with zero sections shows no class controls at all.
- One lecturer owns the course (`courses.lecturerId`). Different lecturers per section is a non-goal.
- Non-goals now: per-class assignment deadlines, per-class announcements, per-class dashboard counts.
- Display label: EN `Class {name}`, ID `Kelas {name}`. Default names for demo seed data only: `A`, `B`.
- Class names are never returned by any student-facing API (a student never sees another student's class). Lecturer/admin payloads include `sectionId` and `sectionName`.

## Data (one additive migration, next drizzle number)

- `course_sections`: `id` text pk, `course_id` fk cascade, `name` text, `sort_order` int, timestamps. Unique on `(course_id, lower(name))`.
- `enrollments.section_id` text null, fk `course_sections(id)` ON DELETE SET NULL.
- `attendance_sessions.section_id` and `live_sessions.section_id`, same shape.
- Name rules (server side): trim, 1 to 24 chars, letters, digits, space, dash, underscore. Max 12 sections per course. Remove allowed only when the section has no students.

## API (all require auth; allowed for admin or the lecturer who owns the course; JSON errors; audited, no credentials in logs)

- `GET /api/courses/:courseId/sections` -> `{ sections: [{id, name, sortOrder, studentCount}], unassignedCount }`
- `POST /api/courses/:courseId/sections` `{name}`; `PATCH .../sections/:sectionId` `{name}`; `DELETE .../sections/:sectionId` (409 if not empty)
- `PUT /api/courses/:courseId/students/section` `{studentIds: string[<=200], sectionId: string|null}`; every student must be actively enrolled in that course
- `POST /api/courses/:courseId/students` `{nim, sectionId?}` enrolls an existing student account by NIM (404 with a clear message if the NIM has no account: an admin activates it). `DELETE /api/courses/:courseId/students/:studentId` sets status `dropped`; adding again sets `active`
- Attendance session create and live session create accept optional `sectionId`
- Bulk roster activation rows accept an optional `section` name; with a `courseId`, it matches an existing section by name (case-insensitive) or creates it within the cap
- Existing lecturer payloads (course students, gradebook rows, grading participants) include `sectionId` and `sectionName`
- Creating a course no longer enrolls every student in the system

## Sorting (pure, shared: `src/shared/penilaianSort.ts`)

- Name A-Z / Z-A: locale-aware, case-insensitive (`id` locale), NIM tie-break
- NIM asc/desc: natural numeric-aware
- Final score high-low / low-high: ungraded (`null`) always last, name A-Z tie-break
- Newest submission (Grading Studio only)
- Works together with search, status filter and class filter, and with Prev/Next and J/K stepping

## Delivery order

1. **Data and server** (Sonnet): schema, migration, sections repo and routes, enrollment fixes, section-scoped attendance and live classes, payload fields, tests.
2. **Sorting module** (Haiku, parallel with 1): pure functions and unit tests.
3. **Roster UI** (Sonnet): API layer (real and mock), Manage Classes popover, per-student dropdown, bulk reassign, add and drop student, roster and attendance filters.
4. **Gradebook and Grading Studio** (Sonnet): class filter, sort dropdown, clickable headers, scoped KPIs, CSV with a Class column, scoped Prev/Next, class-aware Batch AI pre-grade and Accept High-Confidence.
5. **Visual declutter** (later, separate): single primary action plus `More` menu, calmer rows, 44px grid.

## Acceptance

- Migration applies on a populated database with no data loss; existing sessions behave as before.
- A student or another course's lecturer cannot read or change sections (rejected with JSON errors; tests cover it).
- Section-scoped attendance and live check-in exclude other sections.
- Gradebook and Grading Studio KPIs, progress and CSV follow the selected class.
- EN/ID keys in parity, lint 0 errors, full test suite green.
