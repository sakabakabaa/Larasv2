import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import {
  LOCALE_STORAGE_KEY,
  applyLocaleToDocument,
  formatDate as coreFormatDate,
  formatDateTime as coreFormatDateTime,
  formatList as coreFormatList,
  formatNumber as coreFormatNumber,
  formatPercent as coreFormatPercent,
  formatRelativeTime as coreFormatRelativeTime,
  formatTime as coreFormatTime,
  parseStorageLocaleEvent,
  persistLocale,
  resolveLocale,
  translate,
  type TranslationVars,
} from './core';
import type { Catalog, TKey } from './locales/en';
import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  LOCALES,
  getLocaleDefinition,
  getSupportedLocaleCodes,
  type LocaleCode,
  type LocaleDefinition,
  type TextDirection,
} from './registry';
import { useMotionPreference } from '../context/MotionContext';
import { runWithViewTransition } from '../shared/viewTransition';
import { getSafeStorage, readInitialLocale } from './initialLocale';
import {
  getCatalogStore,
  loadLocaleCatalog,
  setCatalogInStore,
  setCurrentLocale,
} from './store';

export type TranslateFn = (key: TKey, vars?: TranslationVars) => string;

export interface I18nContextValue {
  locale: LocaleCode;
  dir: TextDirection;
  setLocale: (next: LocaleCode) => void;
  t: TranslateFn;
  formatDate: (value: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  formatTime: (value: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  formatDateTime: (value: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatPercent: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatRelativeTime: (
    value: number,
    unit: Intl.RelativeTimeFormatUnit,
    options?: Intl.RelativeTimeFormatOptions
  ) => string;
  formatList: (items: readonly string[], options?: Intl.ListFormatOptions) => string;
  supportedLocales: readonly LocaleDefinition[];
  isLoading: boolean;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const LANGUAGE_FADE_DURATION_MS = 200;

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { reducedMotion } = useMotionPreference();
  const [locale, setLocaleState] = useState<LocaleCode>(readInitialLocale);
  const [catalogs, setCatalogs] = useState<Record<string, Catalog>>(() => ({
    ...getCatalogStore(),
  }));
  const [isLoading, setIsLoading] = useState<boolean>(
    () => !getCatalogStore()[locale]
  );

  const localeRef = useRef<LocaleCode>(locale);
  const reducedMotionRef = useRef<boolean>(reducedMotion);
  const catalogsRef = useRef<Record<string, Catalog>>(catalogs);
  const requestedLocaleRef = useRef<LocaleCode>(locale);

  localeRef.current = locale;
  reducedMotionRef.current = reducedMotion;
  catalogsRef.current = catalogs;

  // Sync module store + document lang/dir whenever locale changes
  useEffect(() => {
    setCurrentLocale(locale);
    if (typeof document !== 'undefined') {
      applyLocaleToDocument(locale, document, LOCALES);
    }
  }, [locale]);

  // Lazy-load any non-eager locale catalog, falling back safely while loading
  useEffect(() => {
    if (catalogs[locale]) {
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setIsLoading(true);
    void loadLocaleCatalog(locale, LOCALES).then((loaded) => {
      if (cancelled) return;
      if (loaded) {
        setCatalogInStore(locale, loaded);
        setCatalogs((prev) => ({ ...prev, [locale]: loaded }));
      }
      setIsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [locale, catalogs]);

  // Switch only once the language file is here, so the page never shows raw text keys
  const switchWhenLoaded = useCallback((next: LocaleCode, apply: () => void) => {
    requestedLocaleRef.current = next;
    if (catalogsRef.current[next]) {
      apply();
      return;
    }
    void loadLocaleCatalog(next, LOCALES).then((loaded) => {
      if (!loaded || requestedLocaleRef.current !== next) return;
      setCatalogs((prev) => ({ ...prev, [next]: loaded }));
      apply();
    });
  }, []);

  // Cross-tab sync via localStorage 'storage' event
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const supported = getSupportedLocaleCodes(LOCALES);
    const onStorage = (event: StorageEvent) => {
      const next = parseStorageLocaleEvent(event, supported, LOCALE_STORAGE_KEY);
      if (next) {
        switchWhenLoaded(next as LocaleCode, () => {
          setCurrentLocale(next);
          setLocaleState(next as LocaleCode);
        });
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [switchWhenLoaded]);

  const setLocale = useCallback((next: LocaleCode) => {
    const supported = getSupportedLocaleCodes(LOCALES);
    const resolved = resolveLocale({
      stored: next,
      supported,
      defaultLocale: DEFAULT_LOCALE,
    }) as LocaleCode;

    if (resolved === localeRef.current) {
      requestedLocaleRef.current = resolved;
      persistLocale(resolved, getSafeStorage(), LOCALE_STORAGE_KEY);
      setCurrentLocale(resolved);
      if (typeof document !== 'undefined') {
        applyLocaleToDocument(resolved, document, LOCALES);
      }
      return;
    }

    switchWhenLoaded(resolved, () => {
      persistLocale(resolved, getSafeStorage(), LOCALE_STORAGE_KEY);
      void runWithViewTransition(
        () => {
          setCurrentLocale(resolved);
          flushSync(() => setLocaleState(resolved));
          if (typeof document !== 'undefined') {
            applyLocaleToDocument(resolved, document, LOCALES);
          }
        },
        {
          kind: 'fade',
          durationMs: LANGUAGE_FADE_DURATION_MS,
          reducedMotion: reducedMotionRef.current,
        }
      );
    });
  }, [switchWhenLoaded]);

  const t = useCallback<TranslateFn>(
    (key, vars) =>
      translate(catalogs, locale, key, vars, {
        fallbackLocale: FALLBACK_LOCALE,
      }),
    [catalogs, locale]
  );

  const dir: TextDirection = getLocaleDefinition(locale, LOCALES)?.dir ?? 'ltr';

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      dir,
      setLocale,
      t,
      formatDate: (v, opts) => coreFormatDate(v, locale, opts),
      formatTime: (v, opts) => coreFormatTime(v, locale, opts),
      formatDateTime: (v, opts) => coreFormatDateTime(v, locale, opts),
      formatNumber: (v, opts) => coreFormatNumber(v, locale, opts),
      formatPercent: (v, opts) => coreFormatPercent(v, locale, opts),
      formatRelativeTime: (v, unit, opts) => coreFormatRelativeTime(v, unit, locale, opts),
      formatList: (items, opts) => coreFormatList(items, locale, opts),
      supportedLocales: LOCALES,
      isLoading,
    }),
    [locale, dir, setLocale, t, isLoading]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used inside I18nProvider');
  }
  return ctx;
}

export function useT(): TranslateFn {
  return useI18n().t;
}
