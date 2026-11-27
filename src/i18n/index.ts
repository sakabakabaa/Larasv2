export {
  LOCALE_STORAGE_KEY,
  applyLocaleToDocument,
  formatDate,
  formatDateTime,
  formatList,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  formatTime,
  interpolate,
  parseStorageLocaleEvent,
  persistLocale,
  readStoredLocale,
  resetMissingKeyWarnings,
  resolveLocale,
  translate,
  type CatalogMap,
  type DocumentElementLike,
  type DocumentLike,
  type ResolveLocaleParams,
  type StorageEventLike,
  type StorageLike,
  type TranslateOptions,
  type TranslationVarValue,
  type TranslationVars,
} from './core';

export {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  LOCALES,
  getEagerCatalogs,
  getIntlTag,
  getLocaleDefinition,
  getSupportedLocaleCodes,
  type LocaleCode,
  type LocaleDefinition,
  type TextDirection,
} from './registry';

export {
  getCatalogStore,
  getCurrentLocale,
  loadLocaleCatalog,
  resetI18nStore,
  setCatalogInStore,
  setCurrentLocale,
  t,
} from './store';

export {
  I18nProvider,
  useI18n,
  useT,
  type I18nContextValue,
  type TranslateFn,
} from './I18nContext';

export type {
  Catalog,
  PluralBaseKey,
  PluralCategory,
  TKey,
  TranslationKey,
} from './locales/en';
