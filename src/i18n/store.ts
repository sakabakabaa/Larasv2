import { translate, type TranslationVars } from './core';
import type { Catalog, TKey } from './locales/en';
import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  LOCALES,
  getEagerCatalogs,
  getLocaleDefinition,
  type LocaleCode,
  type LocaleDefinition,
} from './registry';

let currentLocale: string = DEFAULT_LOCALE;
let catalogStore: Record<string, Catalog> = getEagerCatalogs(LOCALES);
const inFlightLoads = new Map<string, Promise<Catalog | null>>();

export function getCurrentLocale(): LocaleCode {
  return currentLocale as LocaleCode;
}

export function setCurrentLocale(locale: string): void {
  currentLocale = locale;
}

export function getCatalogStore(): Readonly<Record<string, Catalog>> {
  return catalogStore;
}

export function setCatalogInStore(locale: string, catalog: Catalog): void {
  catalogStore = { ...catalogStore, [locale]: catalog };
}

/**
 * Loads a locale catalog (returns synchronously-cached or eager catalog if
 * already available, otherwise calls the locale entry's dynamic `load()`).
 */
export async function loadLocaleCatalog(
  code: string,
  locales: readonly LocaleDefinition[] = LOCALES,
  cache: Record<string, Catalog> = catalogStore
): Promise<Catalog | null> {
  const entry = getLocaleDefinition(code, locales);
  if (!entry) return null;

  if (cache[entry.code]) {
    return cache[entry.code];
  }
  if (entry.catalog) {
    cache[entry.code] = entry.catalog;
    if (cache === catalogStore) {
      catalogStore = { ...catalogStore, [entry.code]: entry.catalog };
    }
    return entry.catalog;
  }

  const useSharedInFlight = cache === catalogStore;
  if (useSharedInFlight) {
    const existing = inFlightLoads.get(entry.code);
    if (existing) return existing;
  }

  const promise = entry
    .load()
    .then((mod) => {
      const loaded = mod.default;
      cache[entry.code] = loaded;
      if (cache === catalogStore) {
        catalogStore = { ...catalogStore, [entry.code]: loaded };
      }
      return loaded;
    })
    .catch((err) => {
      console.warn(`[i18n] Failed to load locale "${entry.code}":`, err);
      return null;
    })
    .finally(() => {
      if (useSharedInFlight) {
        inFlightLoads.delete(entry.code);
      }
    });

  if (useSharedInFlight) {
    inFlightLoads.set(entry.code, promise);
  }
  return promise;
}

/**
 * Non-hook `t()` for use outside React components (e.g. non-component toast
 * helpers, pure copy builders). Reads the current locale and loaded catalogs
 * from the module-level store kept in sync by `I18nProvider`.
 */
export function t(key: TKey, vars?: TranslationVars): string {
  return translate(catalogStore, currentLocale, key, vars, {
    fallbackLocale: FALLBACK_LOCALE,
  });
}

export function resetI18nStore(): void {
  currentLocale = DEFAULT_LOCALE;
  catalogStore = getEagerCatalogs(LOCALES);
  inFlightLoads.clear();
}
