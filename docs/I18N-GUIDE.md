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

## 5. What Must NOT Be Translated

Do **not** wrap the following in `t()`:
- **Brand & domain names:** `LARAS`, `laraslernen.com`, `Larasv2`.
- **Database / curriculum content:** course titles, module titles, assignment prompts, rubric criterion names stored in the DB.
- **German DaF learning content:** German lesson texts, reading passages, vocabulary, grammar examples, exercise prompts, and demo seed data (`src/data/*`, `*seed*`).
- **User-generated content:** student submissions, lecturer grading comments, annotations, support/chat message bodies, uploaded filenames.
- **Technical identifiers & formats:** NIMs, emails, ISO timestamps, URLs, API paths, HTTP verbs, CSS classes, `data-testid` attributes, storage keys, `console.*` logs, and standard acronyms (`NIM`, `RPS`, `CPL`, `CPMK`, `CSV`, `PDF`, `AI`).
- **Navigation labels use a `labelKey` pattern.** Items in `src/shared/navigation.ts` carry a catalog `labelKey` (a `TranslationKey`) that is translated at render time. The Indonesian `label` stays next to it only for tests and must equal the `id` catalog value. `server/__tests__/i18nNavigation.test.ts` enforces that.
  - When you add a navigation item: add its `labelKey` to both `en.ts` and `id.ts`, and keep `label` identical to the `id` catalog value.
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
import { t as defaultT, type TranslateFn } from '../i18n';

// Pure helper that works both in Node tests (defaultT) and reactively in React (pass useT()):
export function getBannerText(tFn: TranslateFn = defaultT): string {
  return tFn('states.offline.banner');
}
```

---

## 7. Adding a New Language (e.g. German `de`)

Adding a locale requires **one catalog file + one registry entry**:

1. **Create the catalog** `src/i18n/locales/de.ts` by copying `src/i18n/locales/en.ts` and typing it against `TranslationKey`:
   ```ts
   import type { TranslationKey } from './en';

   export const de: Record<TranslationKey, string> = {
     'common.save': 'Speichern',
     // ... all keys from en.ts
   };

   export default de;
   ```
2. **Register it lazily** in `src/i18n/registry.ts` inside `LOCALES`:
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
   Using `load: () => import('./locales/de')` (without an eager `catalog`) ensures Vite code-splits the new catalog into its own async chunk so the main bundle does not grow.
3. **Verify parity & tests:**
   ```bash
   npm run i18n:check
   npm run lint
   npm run build
   PGLITE_DATA_DIR=memory:// npx tsx --test server/__tests__/i18nCatalogs.test.ts server/__tests__/i18nEngine.test.ts
   ```
   `LanguageSwitcher` reads `supportedLocales` from the registry automatically, so the new language appears immediately with zero component changes.

---

## 8. Step-by-Step: Migrating a File

1. **Scan the target file(s):**
   ```bash
   npm run i18n:scan -- src/components/SomeView.tsx
   # or machine-readable JSON:
   npm run i18n:scan -- src/components/SomeView.tsx --json
   ```
2. **Review each finding:** Separate genuine UI copy from brand names, DaF learning content, or technical literals.
3. **Add keys to BOTH catalogs** (`src/i18n/locales/en.ts` and `src/i18n/locales/id.ts`), grouped cleanly under the screen's area prefix (e.g. `files.*`, `grading.*`, `admin.errors.*`).
4. **Replace literals in the component:**
   - Import `useT` or `useI18n` from `../i18n` (or `../../i18n` inside subdirectories).
   - Replace visible JSX text, `aria-label`, `title`, `placeholder`, `alt`, toast strings, and inline copy objects with `t(...)`.
   - Replace hardcoded `toLocaleDateString('en-US', ...)` / `toLocaleTimeString(...)` calls with `formatDate` / `formatTime` / `formatDateTime` from `useI18n()`.
5. **Verify:**
   ```bash
   npm run i18n:check
   npm run i18n:scan -- src/components/SomeView.tsx   # confirm 0 findings
   npm run lint
   npm test
   ```

### Batch Workflow for Future Migration Agents
- Keep each batch to **10–15 related files** (or 1–2 very large views) and **one commit per batch** (`feat(i18n): migrate <area> strings (ID/EN)`).
- Never mix unrelated application logic, schema, or styling refactors into a translation batch.
- **Recommended migration order:**
  1. **Shell & shared components:** navigation labels (updating `src/shared/navigation.ts` + `server/__tests__/navigation.test.ts` together), user menu, command palette, `FloatingChatWidget`, shared modals/forms.
  2. **Date/number formatters:** migrate hardcoded English strings in `src/utils/formatters.ts` to delegate to `src/i18n/core.ts` `Intl` helpers.
  3. **Lecturer screens:** `HomeDashboard`, `CoursesDirectoryView`, `CourseOverviewTab`, `CourseAssignmentsTab`, `GradingQueueView` + `src/components/grading/*`, `CourseFilesView` / `CourseFilesMobile`, `ActivityBuilderView`, `LiveClassView`, schedule, analytics, research, assistant panel.
  4. **Student screens:** student dashboard, class/assignment views, practice, live class participant view, files.
  5. **Admin console & settings:** `SettingsHelpAuditViews.tsx`, `src/components/admin/*`, `DevThemePage.tsx`.

---

## 9. Deferred / Future Work Notes

### Server-Originated Error & Status Messages
Today some API responses return raw English or Indonesian `message` strings (e.g. login errors, validation errors, impersonation notices). Future backend i18n work should:
- Standardize on stable machine-readable error `code` values in API error responses (e.g. `INVALID_CREDENTIALS`, `ACCOUNT_DEACTIVATED`, `RATE_LIMITED`, `IMPERSONATION_READ_ONLY`) alongside structured parameters (e.g. `retryAfterSec`).
- Map error codes on the client via `t('errors.<code>', params)` with a safe fallback to `states.error.*`.
- Keep server-generated emails/notices localized based on the recipient's saved UI locale once `users.ui_locale` exists.

### Future Server-Side `users.ui_locale` Column
> **TODO (future schema migration — not implemented yet):**
> Add a nullable `ui_locale` column (`text('ui_locale')`, constrained to supported locale codes or validated in app code) on the `users` table, completely separate from `users.language` (instruction language).
> - On `/api/auth/me` and login responses, return `user.uiLocale`.
> - When an authenticated user changes the UI language in `LanguageSwitcher`, update `localStorage['larasv2_locale']` immediately for instant feedback and persist via `PATCH /api/auth/me` (or user settings endpoint).
> - Resolution order once synced: `user.uiLocale` (when signed in and set) > `localStorage['larasv2_locale']` > `navigator.languages` / `Accept-Language` > `DEFAULT_LOCALE` (`'id'`).
> - Keep `localStorage['larasv2_locale']` as the synchronous bootstrap cache so initial render before `/api/auth/me` resolves never flashes the wrong language.
