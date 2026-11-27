import type { PluralCategory } from './locales/en';

export const PLURAL_SUFFIXES: readonly PluralCategory[] = [
  'zero',
  'one',
  'two',
  'few',
  'many',
  'other',
];

const PLURAL_SUFFIX_RE = /^(.+)_(zero|one|two|few|many|other)$/;
const PLACEHOLDER_RE = /\{([a-zA-Z0-9_]+)\}/g;

export interface PlaceholderMismatch {
  key: string;
  expected: string[];
  actual: string[];
}

export interface PluralGroupIssue {
  baseKey: string;
  reason: string;
}

export interface LocaleValidationReport {
  locale: string;
  totalKeys: number;
  missingKeys: string[];
  extraKeys: string[];
  emptyKeys: string[];
  placeholderMismatches: PlaceholderMismatch[];
  pluralIssues: PluralGroupIssue[];
  ok: boolean;
}

export interface CatalogValidationResult {
  masterLocale: string;
  masterKeyCount: number;
  masterEmptyKeys: string[];
  masterPluralIssues: PluralGroupIssue[];
  locales: LocaleValidationReport[];
  ok: boolean;
}

export function extractPlaceholders(value: string): string[] {
  const found = new Set<string>();
  let match: RegExpExecArray | null;
  const re = new RegExp(PLACEHOLDER_RE.source, 'g');
  while ((match = re.exec(value)) !== null) {
    found.add(match[1]);
  }
  return [...found].sort();
}

function collectPluralGroups(keys: readonly string[]): Map<string, Set<PluralCategory>> {
  const groups = new Map<string, Set<PluralCategory>>();
  for (const key of keys) {
    const match = key.match(PLURAL_SUFFIX_RE);
    if (!match) continue;
    const base = match[1];
    const category = match[2] as PluralCategory;
    let set = groups.get(base);
    if (!set) {
      set = new Set<PluralCategory>();
      groups.set(base, set);
    }
    set.add(category);
  }
  return groups;
}

function validatePluralGroupsForCatalog(
  keys: readonly string[],
  masterGroups?: Map<string, Set<PluralCategory>>
): PluralGroupIssue[] {
  const issues: PluralGroupIssue[] = [];
  const groups = collectPluralGroups(keys);

  for (const [baseKey, categories] of groups.entries()) {
    if (!categories.has('other')) {
      issues.push({
        baseKey,
        reason: `Missing required "_other" plural fallback (found: ${[...categories].sort().join(', ')})`,
      });
    }
    if (masterGroups) {
      const expected = masterGroups.get(baseKey);
      if (expected) {
        const expSorted = [...expected].sort().join(',');
        const actSorted = [...categories].sort().join(',');
        if (expSorted !== actSorted) {
          issues.push({
            baseKey,
            reason: `Plural suffix set mismatch (expected: ${expSorted}; actual: ${actSorted})`,
          });
        }
      }
    }
  }

  if (masterGroups) {
    for (const [baseKey, expected] of masterGroups.entries()) {
      if (!groups.has(baseKey)) {
        issues.push({
          baseKey,
          reason: `Missing plural group (expected suffixes: ${[...expected].sort().join(', ')})`,
        });
      }
    }
  }

  return issues;
}

export function validateCatalogs(
  masterLocale: string,
  masterCatalog: Readonly<Record<string, string>>,
  targetCatalogs: Readonly<Record<string, Readonly<Record<string, string>>>>
): CatalogValidationResult {
  const masterKeys = Object.keys(masterCatalog).sort();
  const masterKeySet = new Set(masterKeys);
  const masterEmptyKeys = masterKeys.filter(
    (key) => typeof masterCatalog[key] !== 'string' || masterCatalog[key].trim() === ''
  );
  const masterGroups = collectPluralGroups(masterKeys);
  const masterPluralIssues = validatePluralGroupsForCatalog(masterKeys);

  const localeReports: LocaleValidationReport[] = [];

  for (const [locale, catalog] of Object.entries(targetCatalogs)) {
    const localeKeys = Object.keys(catalog).sort();
    const localeKeySet = new Set(localeKeys);

    const missingKeys = masterKeys.filter((k) => !localeKeySet.has(k));
    const extraKeys = localeKeys.filter((k) => !masterKeySet.has(k));
    const emptyKeys = localeKeys.filter(
      (k) => typeof catalog[k] !== 'string' || catalog[k].trim() === ''
    );

    const placeholderMismatches: PlaceholderMismatch[] = [];
    for (const key of masterKeys) {
      if (!localeKeySet.has(key)) continue;
      const expected = extractPlaceholders(masterCatalog[key] ?? '');
      const actual = extractPlaceholders(catalog[key] ?? '');
      if (expected.join(',') !== actual.join(',')) {
        placeholderMismatches.push({ key, expected, actual });
      }
    }

    const pluralIssues = validatePluralGroupsForCatalog(localeKeys, masterGroups);

    const ok =
      missingKeys.length === 0 &&
      extraKeys.length === 0 &&
      emptyKeys.length === 0 &&
      placeholderMismatches.length === 0 &&
      pluralIssues.length === 0;

    localeReports.push({
      locale,
      totalKeys: localeKeys.length,
      missingKeys,
      extraKeys,
      emptyKeys,
      placeholderMismatches,
      pluralIssues,
      ok,
    });
  }

  const ok =
    masterEmptyKeys.length === 0 &&
    masterPluralIssues.length === 0 &&
    localeReports.every((r) => r.ok);

  return {
    masterLocale,
    masterKeyCount: masterKeys.length,
    masterEmptyKeys,
    masterPluralIssues,
    locales: localeReports,
    ok,
  };
}

export function formatValidationReport(result: CatalogValidationResult): string {
  const lines: string[] = [];
  lines.push(
    `i18n catalog check (master: ${result.masterLocale}, ${result.masterKeyCount} keys)`
  );

  if (result.masterEmptyKeys.length > 0) {
    lines.push(
      `  [FAIL] ${result.masterLocale}: ${result.masterEmptyKeys.length} empty value(s): ${result.masterEmptyKeys.join(', ')}`
    );
  }
  for (const issue of result.masterPluralIssues) {
    lines.push(
      `  [FAIL] ${result.masterLocale} plural "${issue.baseKey}": ${issue.reason}`
    );
  }

  for (const report of result.locales) {
    const status = report.ok ? 'OK' : 'FAIL';
    lines.push(`  [${status}] ${report.locale}: ${report.totalKeys} keys`);
    if (report.missingKeys.length > 0) {
      lines.push(
        `    - Missing (${report.missingKeys.length}): ${report.missingKeys.join(', ')}`
      );
    }
    if (report.extraKeys.length > 0) {
      lines.push(
        `    - Extra (${report.extraKeys.length}): ${report.extraKeys.join(', ')}`
      );
    }
    if (report.emptyKeys.length > 0) {
      lines.push(
        `    - Empty (${report.emptyKeys.length}): ${report.emptyKeys.join(', ')}`
      );
    }
    for (const m of report.placeholderMismatches) {
      lines.push(
        `    - Placeholder mismatch on "${m.key}": expected {${m.expected.join(', ')}} got {${m.actual.join(', ')}}`
      );
    }
    for (const issue of report.pluralIssues) {
      lines.push(`    - Plural "${issue.baseKey}": ${issue.reason}`);
    }
  }

  return lines.join('\n');
}
