import { LOCALE_STORAGE_KEY, readStoredLocale, resolveLocale } from './core';
import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  LOCALES,
  getSupportedLocaleCodes,
  type LocaleCode,
} from './registry';
import { loadLocaleCatalog, setCurrentLocale } from './store';

export function getSafeStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function getSafeNavigatorLanguages(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  if (Array.isArray(navigator.languages) && navigator.languages.length > 0) {
    return navigator.languages;
  }
  return navigator.language ? [navigator.language] : [];
}

export function readInitialLocale(): LocaleCode {
  const resolved = resolveLocale({
    stored: readStoredLocale(getSafeStorage(), LOCALE_STORAGE_KEY),
    navigatorLanguages: getSafeNavigatorLanguages(),
    supported: getSupportedLocaleCodes(LOCALES),
    defaultLocale: DEFAULT_LOCALE,
  }) as LocaleCode;
  setCurrentLocale(resolved);
  return resolved;
}

/** Loads the visitor's language before the first render, so no text key is ever shown. */
export async function preloadInitialLocale(): Promise<void> {
  if (await loadLocaleCatalog(readInitialLocale())) return;
  // The language file is missing: any other language beats a page of raw keys.
  for (const code of [FALLBACK_LOCALE, DEFAULT_LOCALE]) {
    if (await loadLocaleCatalog(code)) return;
  }
  throw new Error('No language file could be loaded.');
}
