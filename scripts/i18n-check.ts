import { FALLBACK_LOCALE, LOCALES } from '../src/i18n/registry';
import {
  formatValidationReport,
  validateCatalogs,
} from '../src/i18n/validation';

async function main(): Promise<void> {
  const loaded: Record<string, Readonly<Record<string, string>>> = {};

  for (const entry of LOCALES) {
    const mod = await entry.load();
    loaded[entry.code] = mod.default;
  }

  const master = loaded[FALLBACK_LOCALE];
  if (!master) {
    console.error(`[i18n:check] Master catalog "${FALLBACK_LOCALE}" is not registered.`);
    process.exit(1);
  }

  const targets: Record<string, Readonly<Record<string, string>>> = {};
  for (const [code, catalog] of Object.entries(loaded)) {
    if (code === FALLBACK_LOCALE) continue;
    targets[code] = catalog;
  }

  const result = validateCatalogs(FALLBACK_LOCALE, master, targets);
  console.log(formatValidationReport(result));

  if (!result.ok) {
    process.exit(1);
  }
}

void main();
