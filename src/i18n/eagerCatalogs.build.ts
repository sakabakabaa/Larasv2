import type { Catalog } from './locales/en';

/** Production replacement for `eagerCatalogs.ts`: languages load on demand. */
export const EAGER_CATALOGS: Readonly<Partial<Record<string, Catalog>>> = {};
