import { en, type Catalog } from './locales/en';
import { id } from './locales/id';

/**
 * Catalogs available straight away in dev, tests and scripts. Production builds
 * swap this file for `eagerCatalogs.build.ts` (see vite.config.ts) so a visitor
 * only downloads the language they use.
 */
export const EAGER_CATALOGS: Readonly<Partial<Record<string, Catalog>>> = { en, id };
