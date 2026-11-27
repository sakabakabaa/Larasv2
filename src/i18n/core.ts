import type { PluralCategory } from './locales/en';
import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  LOCALES,
  getIntlTag,
  getLocaleDefinition,
  type LocaleDefinition,
} from './registry';

export const LOCALE_STORAGE_KEY = 'larasv2_locale';

export type TranslationVarValue = string | number | boolean | null | undefined;
export type TranslationVars = Readonly<Record<string, TranslationVarValue>>;
export type CatalogMap = Readonly<Record<string, Readonly<Record<string, string>>>>;

export interface ResolveLocaleParams {
  stored?: string | null;
  navigatorLanguages?: readonly (string | null | undefined)[] | null;
  supported: readonly string[];
  defaultLocale?: string;
}

export interface TranslateOptions {
  fallbackLocale?: string;
  intlTags?: Readonly<Record<string, string>>;
  isDev?: boolean;
  onMissingKey?: (info: { locale: string; key: string }) => void;
  pluralRuleResolver?: (locale: string, count: number) => PluralCategory;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface DocumentElementLike {
  lang: string;
  dir: string;
}

export interface DocumentLike {
  documentElement?: DocumentElementLike | null;
}

export interface StorageEventLike {
  key: string | null;
  newValue: string | null;
}

const warnedMissingKeys = new Set<string>();

export function resetMissingKeyWarnings(): void {
  warnedMissingKeys.clear();
}

function isDevEnvironment(): boolean {
  try {
    const metaEnv = (import.meta as { env?: { DEV?: boolean } }).env;
    if (metaEnv && typeof metaEnv.DEV === 'boolean') {
      return metaEnv.DEV;
    }
  } catch {
    // ignore outside Vite
  }
  return typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
}

function matchSupportedLocale(
  candidate: string | null | undefined,
  supported: readonly string[]
): string | null {
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  const exact = supported.find((code) => code.toLowerCase() === lower);
  if (exact) return exact;

  // Match on base language subtag (e.g. 'id-ID' -> 'id', 'en_GB' -> 'en')
  const base = lower.split(/[-_]/)[0];
  if (!base || !/^[a-z]{2,8}$/.test(base)) return null;
  const baseMatch = supported.find((code) => code.toLowerCase() === base);
  return baseMatch ?? null;
}

/**
 * Resolves the active locale using strict precedence:
 * 1. Explicit stored choice (exact or base-language match)
 * 2. Best match from `navigatorLanguages` (in preference order, exact or base-language)
 * 3. `defaultLocale` (defaults to `DEFAULT_LOCALE`, `'id'`)
 */
export function resolveLocale({
  stored,
  navigatorLanguages,
  supported,
  defaultLocale = DEFAULT_LOCALE,
}: ResolveLocaleParams): string {
  const fromStored = matchSupportedLocale(stored, supported);
  if (fromStored) return fromStored;

  if (Array.isArray(navigatorLanguages)) {
    for (const tag of navigatorLanguages) {
      const matched = matchSupportedLocale(tag, supported);
      if (matched) return matched;
    }
  }

  const fromDefault = matchSupportedLocale(defaultLocale, supported);
  if (fromDefault) return fromDefault;

  return supported[0] ?? defaultLocale;
}

/**
 * Escape-safe single-pass `{name}` placeholder interpolation.
 * Never evaluates expressions, never interprets HTML, and never re-interpolates
 * braces inside substituted values. Missing variables leave `{name}` intact.
 */
export function interpolate(template: string, vars?: TranslationVars): string {
  if (!vars) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(vars, name)) {
      return match;
    }
    const value = vars[name];
    if (value === undefined || value === null) {
      return match;
    }
    return String(value);
  });
}

const pluralRulesCache = new Map<string, Intl.PluralRules>();

function selectPluralCategory(
  locale: string,
  count: number,
  intlTags?: Readonly<Record<string, string>>,
  customResolver?: (locale: string, count: number) => PluralCategory
): PluralCategory {
  if (customResolver) {
    return customResolver(locale, count);
  }
  const tag = intlTags?.[locale] ?? getIntlTag(locale);
  try {
    let rules = pluralRulesCache.get(tag);
    if (!rules) {
      rules = new Intl.PluralRules(tag);
      pluralRulesCache.set(tag, rules);
    }
    return rules.select(count) as PluralCategory;
  } catch {
    return count === 1 ? 'one' : 'other';
  }
}

function lookupInCatalog(
  catalog: Readonly<Record<string, string>> | undefined,
  locale: string,
  key: string,
  vars?: TranslationVars,
  options?: TranslateOptions
): string | undefined {
  if (!catalog) return undefined;

  if (vars && typeof vars.count === 'number' && Number.isFinite(vars.count)) {
    const category = selectPluralCategory(
      locale,
      vars.count,
      options?.intlTags,
      options?.pluralRuleResolver
    );
    const pluralKey = `${key}_${category}`;
    if (Object.prototype.hasOwnProperty.call(catalog, pluralKey)) {
      return catalog[pluralKey];
    }
    const otherKey = `${key}_other`;
    if (Object.prototype.hasOwnProperty.call(catalog, otherKey)) {
      return catalog[otherKey];
    }
  }

  if (Object.prototype.hasOwnProperty.call(catalog, key)) {
    return catalog[key];
  }
  return undefined;
}

/**
 * Pure translation lookup with fallback chain:
 * `locale` -> `FALLBACK_LOCALE` (`'en'`) -> bare `key`.
 *
 * Supports `{name}` interpolation and CLDR plural suffixes
 * `_zero | _one | _two | _few | _many | _other` when `vars.count` is a finite number.
 * Never throws; in dev, logs a one-time `console.warn` per missing `(locale, key)`.
 */
export function translate(
  catalogs: CatalogMap,
  locale: string,
  key: string,
  vars?: TranslationVars,
  options?: TranslateOptions
): string {
  const fallbackLocale = options?.fallbackLocale ?? FALLBACK_LOCALE;
  const activeCatalog = catalogs[locale];
  const fromActive = lookupInCatalog(activeCatalog, locale, key, vars, options);

  if (fromActive !== undefined) {
    return interpolate(fromActive, vars);
  }

  const isDev = options?.isDev ?? isDevEnvironment();
  const warnId = `${locale}:${key}`;
  // Only warn when the active catalog is actually loaded (not while lazily loading)
  // or when the key is missing from fallback as well.
  const fallbackCatalog = locale !== fallbackLocale ? catalogs[fallbackLocale] : undefined;
  const fromFallback = lookupInCatalog(
    fallbackCatalog,
    fallbackLocale,
    key,
    vars,
    options
  );

  const shouldWarn = Boolean(activeCatalog) || fromFallback === undefined;
  if (shouldWarn && !warnedMissingKeys.has(warnId)) {
    warnedMissingKeys.add(warnId);
    if (options?.onMissingKey) {
      options.onMissingKey({ locale, key });
    } else if (isDev) {
      console.warn(`[i18n] Missing translation key "${key}" for locale "${locale}".`);
    }
  }

  if (fromFallback !== undefined) {
    return interpolate(fromFallback, vars);
  }

  return interpolate(key, vars);
}

// ============================================================
// Intl Formatting Helpers (dependency-free, browser/Node Intl)
// ============================================================

function toDateObject(value: Date | number | string): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function resolveIntlLocale(
  locale: string,
  locales: readonly LocaleDefinition[] = LOCALES
): string {
  return getIntlTag(locale, locales);
}

export function formatDate(
  value: Date | number | string,
  locale: string,
  options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }
): string {
  const date = toDateObject(value);
  if (!date) return typeof value === 'string' ? value : '';
  return new Intl.DateTimeFormat(resolveIntlLocale(locale), options).format(date);
}

export function formatTime(
  value: Date | number | string,
  locale: string,
  options: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
  }
): string {
  const date = toDateObject(value);
  if (!date) return typeof value === 'string' ? value : '';
  return new Intl.DateTimeFormat(resolveIntlLocale(locale), options).format(date);
}

export function formatDateTime(
  value: Date | number | string,
  locale: string,
  options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }
): string {
  const date = toDateObject(value);
  if (!date) return typeof value === 'string' ? value : '';
  return new Intl.DateTimeFormat(resolveIntlLocale(locale), options).format(date);
}

export function formatNumber(
  value: number,
  locale: string,
  options?: Intl.NumberFormatOptions
): string {
  if (!Number.isFinite(value)) return '';
  return new Intl.NumberFormat(resolveIntlLocale(locale), options).format(value);
}

export function formatPercent(
  value: number,
  locale: string,
  options?: Intl.NumberFormatOptions
): string {
  if (!Number.isFinite(value)) return '';
  return new Intl.NumberFormat(resolveIntlLocale(locale), {
    style: 'percent',
    ...options,
  }).format(value);
}

export function formatRelativeTime(
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  locale: string,
  options: Intl.RelativeTimeFormatOptions = { numeric: 'auto' }
): string {
  if (!Number.isFinite(value)) return '';
  return new Intl.RelativeTimeFormat(resolveIntlLocale(locale), options).format(
    value,
    unit
  );
}

export function formatList(
  items: readonly string[],
  locale: string,
  options: Intl.ListFormatOptions = { style: 'long', type: 'conjunction' }
): string {
  if (items.length === 0) return '';
  if (typeof Intl.ListFormat === 'function') {
    return new Intl.ListFormat(resolveIntlLocale(locale), options).format(items);
  }
  return items.join(', ');
}

// ============================================================
// Storage, Document & Cross-Tab Helpers (injectable for tests)
// ============================================================

export function readStoredLocale(
  storage?: StorageLike | null,
  storageKey: string = LOCALE_STORAGE_KEY
): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(storageKey);
  } catch {
    return null;
  }
}

export function persistLocale(
  locale: string,
  storage?: StorageLike | null,
  storageKey: string = LOCALE_STORAGE_KEY
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(storageKey, locale);
    return true;
  } catch {
    return false;
  }
}

export function applyLocaleToDocument(
  locale: string,
  doc?: DocumentLike | null,
  locales: readonly LocaleDefinition[] = LOCALES
): void {
  const el = doc?.documentElement;
  if (!el) return;
  const def = getLocaleDefinition(locale, locales);
  el.lang = def?.code ?? locale;
  el.dir = def?.dir ?? 'ltr';
}

export function parseStorageLocaleEvent(
  event: StorageEventLike,
  supported: readonly string[],
  storageKey: string = LOCALE_STORAGE_KEY
): string | null {
  if (event.key !== storageKey) return null;
  return matchSupportedLocale(event.newValue, supported);
}
