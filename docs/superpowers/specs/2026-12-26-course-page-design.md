# Course page (Materi) redesign

Approved by Annas on 2026-12-26 from a working mockup (option A, calendar tiles).

**Why:** every week had the same weight and repeated the same class times, so this week got lost. Date and time should stand out.

**What it does**
- Header: name, code, semester or class. Lecturer gets one `Tambah` menu (lesson, live class, announcement) and a `...` menu (RPS, AI, class schedule). Announcements are an icon with an unread count.
- Lecturer to-do line: waiting to be graded and not shared yet are counted separately.
- Student: overdue or next task with a date tile, then one "continue" card.
- Weeks: past weeks fold into one row, this week is open, other weeks are one line with their dates.
- Class meetings of an open week are calendar tiles with the time as the largest text. Only the next class and late tasks are red.
- No sticky toolbar, no filter button, one typeface.

**Rules**
- Dates are never invented: tiles need a real session or a week date range. Without them the old text label is shown.
- Exam weeks do not assume the usual class time.

**Approaches considered:** A calendar tiles (picked), B dates in place of week numbers (hides "minggu 4"), C next-class banner (adds a box above the weeks).

**Not included:** other tabs, calendar page, database changes.
