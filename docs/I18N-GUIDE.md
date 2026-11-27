# Larasv2 Internationalisation (i18n) Guide

This guide documents the dependency-free, type-safe i18n engine in `src/i18n/` and the conventions all future migration batches must follow.

---

## 1. Architecture Overview

| File | Responsibility |
| --- | --- |
| `src/i18n/locales/en.ts` | **Master catalog** (`as const`). Source of truth for `TranslationKey`, `PluralBaseKey`, and `TKey`. Also acts as the synchronous `FALLBACK_LOCALE`. |
| `src/i18n/locales/id.ts` | Indonesian catalog typed as `Record<TranslationKey, string>`. Missing or extra keys are compile-time errors. Default locale (`DEFAULT_LOCALE = 'id'`). |
| `src/i18n/registry.ts` | `LOCALES` registry (`code`, `englishName`, `nativeName`, `dir`, `intlTag`, optional eager `catalog`, and `load: () => Promise<{ default: Catalog }>`). |
| `src/i18n/core.ts` | Pure, React-free engine: `resolveLocale`, `interpolate`, `translate`, `Intl.*` formatters, and DOM/storage/cross-tab helpers. |
| `src/i18n/store.ts` | Module-level active locale store, lazy catalog loader with in-flight deduplication, and non-hook `t()` for non-React utilities/toasts. |
| `src/i18n/I18nContext.tsx` | React `<I18nProvider>`, `useI18n()`, and `useT()`. Reads initial locale synchronously (no flash), loads lazy catalogs, updates `<html lang dir>`, persists to `localStorage`, and syncs across tabs via `storage` events. |
| `src/i18n/validation.ts` | Shared parity validator used by both `scripts/i18n-check.ts` and `server/__tests__/i18nCatalogs.test.ts`. |
| `src/components/LanguageSwitcher.tsx` | Accessible UI language picker (`variant="compact"` for auth/header, `variant="full"` for Settings). |

### Key Defaults & Runtime Guarantees
- **Default locale:** `id` (Bahasa Indonesia).
- **Fallback locale:** `en` (English), always available synchronously so fallback never fails while a lazy locale loads.
- **Resolution precedence:** explicit stored choice (`localStorage['larasv2_locale']`) > best base-language match from `navigator.languages` (e.g. `'id-ID'` -> `'id'`, `'en-GB'` -> `'en'`) > `DEFAULT_LOCALE` (`'id'`).
- **Zero runtime dependencies:** Uses native browser `Intl.PluralRules`, `Intl.DateTimeFormat`, `Intl.NumberFormat`, `Intl.RelativeTimeFormat`, and `Intl.ListFormat`.
- **Fallback chain:** active locale -> `FALLBACK_LOCALE` (`en`) -> the key itself. Missing keys never throw; in dev they `console.warn` once per `(locale, key)` pair, and in production they stay silent.

### Important Domain Distinction: Instruction Language vs. UI Language
- `users.language` (`'id' | 'en' | 'de'`) is the **learner's instruction language** (what language lessons/explanations are presented in). **Do NOT reuse, rename, or couple it to the UI locale.**
- UI locale is a separate preference stored client-side in `localStorage` under `larasv2_locale`. See Section 9 for the planned future `users.ui_locale` DB column.

---

## 2. Key Naming Conventions

Use flat, lowercase, dot-separated paths grouped by area: `area.subarea.name`.

- **Good:** `auth.login.submit`, `states.error.retry`, `toast.saved`, `grading.queue.filterLate`, `files.trash.confirmDelete`
- **Bad:** `"Sign in to LARAS"` (never use prose sentences as keys), `AuthLoginTitle` (no PascalCase top-level segments), `btn1` (too vague)

### When to reuse `common.*` vs. feature keys
- **Reuse `common.*`** for generic, context-free actions and labels that always translate identically across screens (`common.save`, `common.cancel`, `common.close`, `common.retry`, `common.loading`, `common.back`, `common.delete`, `common.confirm`).
- **Create a feature key** (`<area>.<subarea>.<name>`) whenever wording depends on context, grammar, or tone (e.g. `auth.login.submit` = `"Masuk"` / `"Sign in"`, `states.conflict.reload` = `"Muat ulang"`, `states.confirm.defaultCancel` = `"Batal"`).

---

## 3. Placeholders, Plurals, and Rich Text

### Placeholders (`{name}`)
Use single-brace `{name}` placeholders:
```ts
// en.ts
'states.save.offlineQueued': 'Waiting for connection ({count})',
// id.ts
'states.save.offlineQueued': 'Menunggu koneksi ({count})',
```
```tsx
const t = useT();
<span>{t('states.save.offlineQueued', { count: pendingCount })}</span>
```
- Interpolation is pure single-pass replacement: no HTML parsing, no `eval`, and `{braces}` inside substituted variable values are never re-interpolated.
- Every placeholder present in `en.ts` **must** appear with the exact same name in every other locale catalog (`npm run i18n:check` enforces placeholder parity).

### Plurals (`_zero`, `_one`, `_two`, `_few`, `_many`, `_other`)
Pass a numeric `count` variable and define suffixed keys in the catalogs. The engine selects the category with `new Intl.PluralRules(intlTag).select(count)`, falling back to `<base>_other` and then `<base>`.
```ts
// en.ts
'states.retry.seconds_one': '{count} second',
'states.retry.seconds_other': '{count} seconds',

// id.ts (Indonesian only uses 'other', but include all keys declared in en.ts to satisfy strict parity)
'states.retry.seconds_one': '{count} detik',
'states.retry.seconds_other': '{count} detik',
```
```tsx
// Call using the base key (typed via PluralBaseKey):
t('states.retry.seconds', { count: secs });
```
- Every plural family in `en.ts` **must** define `_other`.
- Every locale catalog must define the same plural keys as `en.ts` (if a future language such as Arabic or Polish needs `_few`/`_many` beyond `en.ts`, keep `_other` present and follow `validation.ts` rules).

### Formatting Dates, Numbers, Relative Times, and Lists
Prefer the locale-aware helpers from `useI18n()` (or pure helpers from `src/i18n/core.ts`):
- `formatDate(value, options?)`
- `formatTime(value, options?)`
- `formatDateTime(value, options?)`
- `formatNumber(value, options?)`
- `formatPercent(value, options?)` (takes a ratio, e.g. `0.85` -> `85%`)
- `formatRelativeTime(value, unit, options?)` (e.g. `(-5, 'minute')`)
- `formatList(items, options?)`

```tsx
const { formatTime } = useI18n();
<span>{formatTime(message.createdAt)}</span>
```

### Rich Text / Inline Links or Bold Markup
The pilot did not need a `<Trans>` component. Follow this rule:
1. **Default pattern — split around the inline element** into separate keys or keep the element's label as its own key:
   ```tsx
   <p>
     {t('auth.terms.prefix')}{' '}
     <a href="/terms">{t('auth.terms.link')}</a>
     {t('auth.terms.suffix')}
   </p>
   ```
2. **Inline code/data values** (emails, NIMs, counts) should use standard `{email}` / `{nim}` interpolation rather than HTML markup inside strings.
3. **If a future screen genuinely requires reordering inline markup across languages**, add a small `<Trans>` helper in `src/i18n/Trans.tsx` that parses simple `<tag>...</tag>` tokens into React elements without `dangerouslySetInnerHTML`. Never use `dangerouslySetInnerHTML` for translated strings.

---

## 4. Authoring Faithful ID & EN Copy

- **Keep existing good wording** in whichever language the screen was originally written in, and write a natural, idiomatic translation for the other language.
- **Avoid raw error codes and em dashes (`—`)** in user-facing error/state copy (matching the existing `stateHelpers.test.ts` UX standard).
- **Consistent Indonesian register:** Polite, clear academic Bahasa Indonesia (`Masuk`, `Keluar`, `Simpan`, `Batal`, `Muat ulang`, `Coba lagi`, `Tersimpan`, `Menyimpan...`).
- **Consistent English register:** Concise sentence case (`Sign in`, `Sign out`, `Save`, `Cancel`, `Reload`, `Try again`, `Saved`, `Saving...`).
- **Keep both catalogs synchronized in the same edit:** TypeScript (`Record<TranslationKey, string>`) and `npm run i18n:check` will fail if a key is missing, extra, empty, or has mismatched placeholders.

---

## 5. What Must NOT Be Translated (Intentionally Untranslated)

Do **not** wrap the following in `t()`:
- **Developer-only tools:** `src/components/DevThemePage.tsx` (internal token/theme matrix) and `src/utils/contrast.ts` (WCAG contrast verification pairs).
- **Brand & domain names:** `LARAS`, `laraslernen.com`, `Larasv2`.
- **Stored default values written to the database:** e.g. default rubric criterion names (`Conceptual Rigor`, `Analysis & Clarity`, `Ketepatan Konsep`, `Analisis & Kejelasan`, `New Criterion`), auto-generated DB titles (`Interactive Assignment N`, `Week N Interactive Lesson`, `Imported paragraph N`, `... (Copy)`), and default semester values.
- **Database / curriculum content:** course titles, module titles, assignment prompts, rubric criterion names stored in the DB.
- **German DaF learning content & demo/seed data:** German lesson texts, reading passages, vocabulary, grammar examples, DaF course cover labels/placeholders (`Deutsch A1 (Grundstufe)`, `Übung 3: Nebensätze mit weil & dass`, etc.), and seed/demo fixtures (`src/data/*`, `*seed*`).
- **User-generated content:** student submissions, lecturer grading comments, annotations, support/chat message bodies, uploaded filenames.
- **Language endonyms:** `Bahasa Indonesia (ID)`, `English (EN)`, `Deutsch (DE)` in instruction-language selectors and `nativeName` in `LOCALES`.
- **Technical identifiers, markup tokens & formats:** enum/route/tab IDs (`semua`, `nilai`, `analitik`, `ringkasan`, `profile`, `active`, `deactivated`, etc.), `aria-current="page"`, CSS classes/transforms, `data-testid` attributes, storage keys, `console.*` logs, NIMs, emails, ISO timestamps, URLs, API paths, HTTP verbs, file-size units (`KB`/`MB`), standard acronyms (`NIM`, `RPS`, `CPL`, `CPMK`, `CSV`, `PDF`, `AI`), and the `[dihapus]` secret/PII scrub placeholder in `src/shared/errorScrubbing.ts`.
- **Navigation and academic term fallback literals:** Items in `src/shared/navigation.ts` carry a catalog `labelKey` (and `descriptionKey` where applicable), and `TERM_EXPLANATION_KEYS` maps `RPS`/`CPL`/`CPMK` to `nav.term.*`. UI components translate these keys at render time, while the Indonesian `label`, `description`, and `TERM_EXPLANATIONS` string literals stay next to them for backward compatibility and test parity (`server/__tests__/i18nNavigation.test.ts` enforces exact parity with `id.ts`).
  - When you add a navigation item or academic term: add its key to both `en.ts` and `id.ts`, and keep the Indonesian literal identical to the `id` catalog value.
  - Never translate the `id`, `route`, or `badgeKey` fields.

---

## 6. Usage Patterns

### Inside React Components
```tsx
import { useI18n, useT } from '../i18n';

// Shorthand when you only need t():
export const SaveButton: React.FC = () => {
  const t = useT();
  return <button type="submit">{t('common.save')}</button>;
};

// Full context when you need locale, setLocale, or formatters:
export const TimestampBadge: React.FC<{ iso: string }> = ({ iso }) => {
  const { t, formatDateTime } = useI18n();
  return <span title={t('common.updatedAt')}>{formatDateTime(iso)}</span>;
};
```

### Outside React Components (helpers, toasts, error mappers)
```ts
import { t, getCurrentLocale } from '../i18n/store';
import { formatDate } from '../i18n/core';

// Non-hook t() reads the active locale at action time (used in LMSContext toasts,
// formatters.ts, errorScrubbing.ts, and grading/admin helpers):
export function formatShortDue(date: Date): string {
  return formatDate(date, getCurrentLocale(), { month: 'short', day: 'numeric' });
}
```

---

## 7. Adding a New Language (e.g. German `de`)

Adding a locale requires **one catalog file + one registry entry** (verified against `src/i18n/registry.ts` and `src/i18n/locales/en.ts`):

1. **Create the catalog** `src/i18n/locales/de.ts` by copying `src/i18n/locales/en.ts` (key map only, omitting the type exports at the bottom) and typing it against `Catalog` / `TranslationKey`:
   ```ts
   import type { Catalog } from './en';

   export const de: Catalog = {
     'common.save': 'Speichern',
     // ... every TranslationKey declared in en.ts
   };

   export default de;
   ```
   TypeScript (`Catalog = Readonly<Record<TranslationKey, string>>`) immediately flags any missing or extra keys at compile time.
2. **Register it lazily** in `src/i18n/registry.ts` inside `LOCALES` (`as const satisfies readonly LocaleDefinition[]`):
   ```ts
   {
     code: 'de',
     englishName: 'German',
     nativeName: 'Deutsch',
     dir: 'ltr',
     intlTag: 'de-DE',
     load: () => import('./locales/de'),
   },
   ```
   Omit the eager `catalog` property and rely on `load: () => import('./locales/de')` so Vite code-splits the new catalog into its own async chunk without growing the initial bundle. `LocaleCode` in `src/i18n/registry.ts` updates automatically from `LOCALES`.
3. **Verify parity, build, and tests:**
   ```bash
   npm run i18n:check   # validates key parity, non-empty values, placeholder names, and plural families
   npm run lint
   npm run build
   npx tsx --test server/__tests__/i18nCatalogs.test.ts server/__tests__/i18nEngine.test.ts server/__tests__/i18nLocaleSwitch.test.ts
   ```
   `LanguageSwitcher` reads `supportedLocales` from `I18nProvider` / `LOCALES` automatically, so the new language appears in both the Login header and Settings with zero component changes.

---

## 8. Migration Status & Maintenance Workflow

### Final Migration Status (UI Complete: Batches 1–7)
All user-facing UI areas are now migrated for `id` (default) and `en` (master/fallback):
- **Core engine & pilot:** `src/i18n/*`, `LanguageSwitcher`, `LoginPage`, `ThemeToggle`, `Toast`, `src/components/states/*`.
- **Batch 1 (Navigation & Shell):** `src/shared/navigation.ts` (`labelKey`/`descriptionKey` + `TERM_EXPLANATION_KEYS`), `App`, `Sidebar`, `BreadcrumbBar`, `UserMenu`, `CommandPalette`, `ImpersonationBar`.
- **Batch 2 (Settings, Help, Audit, Chat & Account Guards):** `SettingsHelpAuditViews`, `CourseAuditTab`, `SupportInboxView`, `FloatingChatWidget`, `MessagingDock`, `src/components/chat/*`, `AssistantDrawer`, `AccountGuards`, `RevertCredentialPage`, `ErrorBoundary`, `LarasLogo`, `src/utils/saveError.ts`.
- **Batch 3 (Lecturer & Student Core Views):** `HomeDashboard`, `CoursesDirectoryView`, `CourseWorkspace`, `CourseOverviewTab`, `CourseAssignmentsTab`, `CourseRosterTab`, `CourseLiveTab`, `CourseGradesTab`, `CourseQATab`, `CalendarView`, `AIStudioView`, `AnalyticsResearchView`.
- **Batch 4 (Assignments & Grading Studio):** `TugasView`, `TugasList`, `GlobalGradesView`, `AssignmentDetailView`, `GradingQueueView`, `src/components/grading/*`, `src/shared/gradingRules.ts` (`describeGradingMessage`).
- **Batch 5a & 5b (Files, Activity Builder, Live Class & Practice):** `CourseFilesView`, `CourseFilesMobile`, `FinderIcons`, `ActivityBuilderView`, `ActivityElementRenderer`, `LiveClassView`, `StudentPracticeView`, `src/shared/publishIssues.ts`, `src/utils/liveDraft.ts`.
- **Batch 6a & 6b (Admin Console & CRM):** `src/components/admin/*`, `src/shared/adminCrm.ts`, `src/shared/errorScrubbing.ts`.
- **Batch 7 (Toasts, Formatters & Final Sweep):** `src/context/LMSContext.tsx` (action toasts and error fallbacks via non-hook `t`), `src/utils/formatters.ts` (greetings, due labels, student status labels, date/time/number formatting via `t` + `Intl` helpers), `TERM_EXPLANATION_KEYS` (`RPS`/`CPL`/`CPMK`), override-score `describeGradingMessage` codes (`overrideScoreInvalid`, `overrideScoreNotWhole`, `overrideScoreOutOfRange`), bulk-publish reason localization in `GradingModals`, remaining straggler placeholders, and `server/__tests__/i18nLocaleSwitch.test.ts`.

### Adding Strings in New Features
1. Add the key to **both** `src/i18n/locales/en.ts` and `src/i18n/locales/id.ts` under the relevant area prefix.
2. Use `useT()` / `useI18n()` inside React components or `t()` from `src/i18n/store` outside React.
3. Run the scanner and parity check before committing:
   ```bash
   npm run i18n:scan -- src/components/NewView.tsx
   npm run i18n:check
   npm run lint
   ```
   A missing-key, extra-key, empty-value, placeholder-parity, and plural-family check is already wired into `npm run i18n:check` (and covered by `server/__tests__/i18nCatalogs.test.ts`), ready to run in CI.

---

## 9. Deferred / Future Work Notes

### 1. Server-Originated Error & Validation Messages
Some API responses still return raw English or Indonesian `message` strings without a stable machine-readable error code:
- Auth/session errors, generic HTTP 400 validation errors, `validateAnnotationInput` and `validateStringField` in `src/shared/gradingRules.ts`, and `extractResult.skippedReason` from the paper-extract endpoint (`GradingModals.tsx`).
- Future backend work should return stable machine-readable `code` values (e.g. `INVALID_CREDENTIALS`, `ACCOUNT_DEACTIVATED`, `RATE_LIMITED`, `ANNOTATION_QUOTE_NOT_FOUND`, `PAPER_EXTRACT_NO_NIM`) plus structured parameters so the client can map them via `t('errors.<code>', params)` with a safe fallback to the server text.

### 2. Server-Side `users.ui_locale` Column & `Accept-Language` Negotiation
> **TODO (future schema migration — not implemented yet):**
> Add a nullable `ui_locale` column (`text('ui_locale')`, validated against supported locale codes) on the `users` table, completely separate from `users.language` (instruction language).
> - Return `user.uiLocale` on `/api/auth/me` and login responses.
> - When an authenticated user changes the UI language in `LanguageSwitcher`, update `localStorage['larasv2_locale']` immediately and persist via `PATCH /api/auth/me`.
> - Resolution order once synced: `user.uiLocale` (when signed in and set) > `localStorage['larasv2_locale']` > `navigator.languages` / `Accept-Language` > `DEFAULT_LOCALE` (`'id'`).
> - Keep `localStorage['larasv2_locale']` as the synchronous bootstrap cache so initial render before `/api/auth/me` resolves never flashes the wrong language.

### 3. Server Email Templates (`server/mailer.ts`)
Transactional emails in `server/mailer.ts` are not yet locale-driven:
- Credential-change, email-changed, and account-reactivated notices (`sendCredentialChangeNoticeEmail`, `sendEmailChangedInfoToNewAddress`, `sendAccountReactivatedEmail`) are currently Indonesian-only.
- Password-reset and email-verification emails (`sendPasswordResetEmail`, `sendEmailVerificationEmail`) are currently English-only.
- Once `users.ui_locale` exists, render email subjects and bodies using the recipient's saved UI locale (defaulting to `'id'`).

### 4. Document `<title>` & Meta Tags
`index.html` currently uses a static `<title>` and meta description. Once route-level page titles are standardized, update `document.title` (and any dynamic meta descriptions) reactively from `I18nProvider` / route state.

### 5. Missing-Key CI Gate (Already Available)
`npm run i18n:check` (implemented in `scripts/i18n-check.ts` via `src/i18n/validation.ts`) and `server/__tests__/i18nCatalogs.test.ts` already enforce full key parity, non-empty values, placeholder matching, and plural-family validity across every registered locale. Wire `npm run i18n:check` into any future CI workflow alongside `npm run lint` and `npm test`.
