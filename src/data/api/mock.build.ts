import type { LarasApi } from './types';

/** Production replacement for the demo data layer in `./mock` (see vite.config.ts). */
export function createMockApi(): LarasApi {
  throw new Error('The demo data layer is not part of this build.');
}
