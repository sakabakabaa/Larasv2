# macOS-Style Controls Migration Guide

This guide covers running the automated codemod (`scripts/codemod-controls.mjs`), handling any manual follow-ups, and visually checking Larasv2's densest screens.

## 1. Run the codemod

Always preview changes first with `--dry-run`:

```bash
node scripts/codemod-controls.mjs --dry-run
```

Review the per-file counts and the `Skipped ... location(s) for manual review` list. When ready, run the migration and verify idempotency (the second run must report `0 replacement(s)`):

```bash
node scripts/codemod-controls.mjs
node scripts/codemod-controls.mjs --dry-run
```

Then run type-checking, i18n parity, and unit tests:

```bash
npx tsc --noEmit
npm run i18n:check
node --import tsx --test src/shared/__tests__/selectItems.test.ts src/shared/__tests__/calendarMath.test.ts src/shared/__tests__/dateFormat.test.ts
```

## 2. Manual follow-ups

The codemod intentionally skips any element it cannot convert safely:

1. **Dynamic `<input type={...}>` expressions:** If an input switches between `text`, `date`, or `time` dynamically, branch explicitly to `<DateField />` or `<TimeField />` for date/time cases.
2. **`<select>` with `multiple`, `ref`, `size`, `selectedOptions`, or inline `currentTarget`:**
   - If the handler only reads `e.currentTarget.value`, `Select` already supplies `{ target: { value }, currentTarget: { value } }`, so you can convert it manually after confirming it does not read other `HTMLSelectElement` properties.
   - Multi-select or `ref`-driven selects should stay native or be refactored to explicit controlled state.
3. **`<datalist>` inputs (2 in the repo):** Native `<input list="...">` elements are skipped by the codemod; keep them native or replace with a searchable combobox if needed later.
4. **Custom checkboxes/radios (`data-native`):** Visually hidden `sr-only` checkboxes are excluded automatically, and Part C lives in `@layer base` so Tailwind utility classes still win. Add `data-native` to any checkbox or radio that should retain browser-native styling.
5. **Remove `/ui-lab` when finished:** `/ui-lab` is gated by `import.meta.env.DEV`, so it never ships in production, but you can remove `ControlsLab.tsx` and its route in `src/App.tsx` once visual QA is signed off.

## 3. Dense screens visual QA checklist

Verify each screen in **light and dark**, **English and Indonesian**, **desktop (Windows Chrome/Edge + macOS)**, and **touch emulation**:

- [ ] **Penilaian toolbar and header menus:** `src/components/penilaian/PenilaianWorkspace.tsx`, `HeaderSortMenu.tsx`, `PenilaianSpreadsheet.tsx` (course/section selects stay above sticky headers and expanded fixed view; no clipping).
- [ ] **Attendance matrix dialogs:** `src/components/attendance/AttendanceDialogs.tsx` (date/time fields, status selects, checkboxes).
- [ ] **Gradebook modals:** `src/components/gradebook/GradebookModals.tsx` and `src/components/penilaian/GradebookImportModal.tsx` (selects inside modals open above the modal backdrop).
- [ ] **Grading toolbar and modals:** `src/components/grading/GradingModals.tsx`, `GradingContextMatrixEditor.tsx`, `ImportGradedJsonModal.tsx` (compact selects, checkboxes, number inputs without spinners).
- [ ] **Admin views:** `src/components/admin/AdminAcademicCalendarView.tsx` (term date pickers), `AdminUser360View.tsx`, `ImpersonationDialogs.tsx`.
- [ ] **Course roster:** `src/components/CourseRosterTab.tsx` (multiple filter/action selects, bulk checkboxes, narrow triggers).
- [ ] **Calendar event modal:** `src/components/calendar/CalendarEventModal.tsx` (date, time, and datetime-local fields emit ISO `YYYY-MM-DD`, 24 h `HH:mm`, and `YYYY-MM-DDTHH:mm`).
- [ ] **Revision dialog:** `src/components/revision/RequestRevisionDialog.tsx` (deadline date/time picker with `min` constraint).
- [ ] **Touch fallback:** Emulate a phone viewport with coarse pointer in DevTools and confirm native `<select>` and `<input type="date|time|datetime-local">` render.
