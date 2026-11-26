# UI-first prompts for Alder (Larasv2)

Paste PREAMBLE from larasv2-port-prompts.md first (but ignore its line "every change must survive a restart"; for these three tasks data stays mock). Run A, then B, then C. Check each before the next.

## A. Simplify the navigation and screens (scope first)

```
Task A: simplify the lecturer navigation and remove duplicate entry points. Keep the visual style.
Today the sidebar has many entries that overlap (courses, schedule, calendar, assignments, grading, files, assistant, support inbox, analytics, research). New structure for lecturers, in this order:
1. Beranda: today's classes (next class highlighted), quick actions (Mulai kelas, Buat tugas, Nilai jawaban, Unggah materi, Tinjau draf), work waiting to be graded, AI drafts waiting for approval, a short health line per course.
2. Kelas: the course list. Inside a course, tabs: Ringkasan, Jadwal (the schedule and calendar views live here, plus a global calendar toggle on the course list), Mahasiswa (roster), Berkas, Nilai. Remove the separate Calendar and scheduled-classes entries from the sidebar.
3. Tugas: assignments across all courses. A "Perlu dinilai" tab opens the grading queue; the separate Grading entry is removed from the sidebar (keep the screens, just reachable from here and from Beranda).
4. Berkas: the file library.
5. Inbox: support conversations, shown as an icon in the header with an unread badge and a page behind it, not a sidebar text entry.
Move the AI assistant out of the sidebar into a slide-over panel opened by an "Asisten" button in the header on every page. Put Analitik and Research behind one "Wawasan" entry inside the user menu (not in the main sidebar). Settings, help and audit stay in the user menu.
Students: Beranda, Kelas, Tugas, Latihan, plus the header Asisten panel and Inbox hidden for them.
Rules: no screen may be reachable only from a removed sidebar entry; update the command palette, breadcrumbs, deep links and the ActiveRoute type to match; old routes redirect to the new place. Remove words that do not change what the user does next, and give any unavoidable term (CPMK, CPL, RPS) a one-line plain-Indonesian explanation in a tooltip or help text. Nothing is sticky or pinned to the viewport except the header.
Acceptance: list the old routes and where each one went; every previous feature is still reachable in at most two clicks from Beranda.
```

## B. Data layer between screens and data

```
Task B: put a typed data layer between the screens and the data, still backed by mock data.
Today screens read seed data directly through src/context/LMSContext.tsx. Create src/data/api/ with:
1. One interface per area: AuthApi, CoursesApi, RosterApi, ScheduleApi, LiveClassApi, BuilderApi, AssignmentsApi, GradingApi, GradebookApi, FilesApi, SupportApi, AiApi, AnalyticsApi, AuditApi. Every method is async, takes plain typed arguments, and returns typed results or throws a typed ApiError { code, message, status, retryAfterMs?, fieldErrors? }. List methods take { cursor, limit } and return { items, nextCursor }. Every method that changes data takes a requestId (uuid) as its last argument and must be idempotent.
2. A mock implementation of each interface that wraps the current seed data, keeps its own state in memory, adds realistic latency (200 to 900 ms random), and can simulate failures: a developer switch (query string ?mock=slow|offline|error|conflict|expired) that makes calls fail with the matching ApiError so every screen can be tested in those conditions.
3. A single place (src/data/api/index.ts) that exports the active implementation, chosen by one config value, so a real HTTP implementation can replace the mock later without touching screens.
4. Change LMSContext and all components to use only these interfaces. No component imports seedData or fetches directly. Mutations go through the API first, then update the cache from the response; on failure roll back and show the existing toast.
5. Add a small cache with stale-while-revalidate for lists and a way to invalidate by key, so screens do not refetch needlessly.
6. Write pure unit tests for the mock layer's idempotency (same requestId twice returns the first result) and the failure switches.
Do not change the look of any screen. Acceptance: grep shows no direct seedData import outside src/data; each ?mock= mode produces a visible, sensible result on the dashboard and one detail screen.
```

## C. The states that matter (loading, empty, error, offline, saving, conflict, expired)

```
Task C: make every screen handle the unhappy states using the ?mock= switches from task B. Keep the visual style and reuse existing components (Toast, cards).
Create small shared components first: LoadingSkeleton (shaped like the content, not a spinner), EmptyState (one sentence about the situation, one primary action), ErrorState (what failed in plain Indonesian, a Coba lagi button, retry with exponential backoff, show retryAfter if the server gives it), OfflineBanner (appears when the browser is offline or calls fail with network errors; lists how many changes are waiting), SaveStatus (Tersimpan, Menyimpan..., Belum tersimpan with Coba lagi), ConflictDialog (two versions side by side, per-change choice, auto-merge the rest, button Gabungkan dan simpan), SessionExpiredBanner (keeps typed work, offers to sign in again and restores the draft).
Apply to these flows, in this order:
1. Beranda and course list: loading, empty (no courses yet, no classes today), error.
2. Live class (student): offline mid-class keeps answers locally and shows OfflineBanner; reconnect replays once; expired session keeps the draft; closed join window shows a clear closed state; over-length answer is kept but blocked with a message.
3. Activity builder (lecturer): SaveStatus in the top bar, autosave failure banner with Unduh salinan and Coba lagi, offline editing with queued changes, conflict when edited elsewhere, upload progress, upload failure with a specific reason (too large, wrong type), and a pre-publish check drawer listing must-fix items (missing alt text, missing file, no correct answer) with a button that jumps to each one and a disabled Terbitkan that says why.
4. Assignments and grading: empty queue, stale AI draft badge that blocks publishing, publish failure with retry that does not duplicate, grades hidden from students until released.
5. Roster activation: partial failure list with retry of only the failed rows, and a one-time password step that cannot be closed without a download or copy confirmation.
6. Support inbox and guest chat: empty inbox, polling backoff state, rate limited message.
Rules: never lose what the user typed; never show a raw error code; every error says what the user can do next; every destructive action has a confirmation that names the thing; no state relies on colour alone.
Acceptance: for each flow above, list the ?mock= mode that shows each state and attach a screenshot of each state at 390 px and 1280 px widths.
```

## After A, B and C

Review with two or three lecturers and a few students, fix what slows them down, then continue with the backend prompts in larasv2-port-prompts.md (task 1 onwards). Task B's interfaces become the contract for the real API.
