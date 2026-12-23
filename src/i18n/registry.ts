import { EAGER_CATALOGS } from './eagerCatalogs';
import type { Catalog } from './locales/en';

export type TextDirection = 'ltr' | 'rtl';

export interface LocaleDefinition<Code extends string = string> {
  readonly code: Code;
  readonly englishName: string;
  readonly nativeName: string;
  readonly dir: TextDirection;
  readonly intlTag: string;
  /**
   * Optional synchronous catalog, only present in dev, tests and scripts.
   * Production builds load every language through `load` before first use.
   */
  readonly catalog?: Catalog;
  readonly load: () => Promise<{ default: Catalog }>;
}

export const DEFAULT_LOCALE = 'id' as const;
export const FALLBACK_LOCALE = 'en' as const;

/**
 * Supported UI locales.
 *
 * To add a new language later:
 * 1. Create `src/i18n/locales/<code>.ts` exporting a `Record<TranslationKey, string>` as default.
 * 2. Add one entry below with `load: () => import('./locales/<code>')`.
 */
export const LOCALES = [
  {
    code: 'id',
    englishName: 'Indonesian',
    nativeName: 'Bahasa Indonesia',
    dir: 'ltr',
    intlTag: 'id-ID',
    catalog: EAGER_CATALOGS.id,
    load: () => import('./locales/id'),
  },
  {
    code: 'en',
    englishName: 'English',
    nativeName: 'English',
    dir: 'ltr',
    intlTag: 'en-US',
    catalog: EAGER_CATALOGS.en,
    load: () => import('./locales/en'),
  },
  {
    code: 'de',
    englishName: 'German',
    nativeName: 'Deutsch',
    dir: 'ltr',
    intlTag: 'de-DE',
    load: () => import('./locales/de'),
  },
] as const satisfies readonly LocaleDefinition[];

export type LocaleCode = (typeof LOCALES)[number]['code'];

export function getSupportedLocaleCodes(
  locales: readonly LocaleDefinition[] = LOCALES
): string[] {
  return locales.map((entry) => entry.code);
}

export function getLocaleDefinition(
  code: string,
  locales: readonly LocaleDefinition[] = LOCALES
): LocaleDefinition | undefined {
  const normalized = code.trim().toLowerCase();
  return locales.find((entry) => entry.code.toLowerCase() === normalized);
}

export function getIntlTag(
  locale: string,
  locales: readonly LocaleDefinition[] = LOCALES
): string {
  return getLocaleDefinition(locale, locales)?.intlTag ?? locale;
}

export function getEagerCatalogs(
  locales: readonly LocaleDefinition[] = LOCALES
): Record<string, Catalog> {
  const result: Record<string, Catalog> = {};
  for (const entry of locales) {
    if (entry.catalog) {
      result[entry.code] = entry.catalog;
    }
  }
  return result;
}
