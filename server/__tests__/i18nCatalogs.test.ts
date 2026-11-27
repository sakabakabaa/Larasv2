import assert from 'node:assert/strict';
import test from 'node:test';
import { FALLBACK_LOCALE, LOCALES } from '../../src/i18n/registry';
import {
  formatValidationReport,
  validateCatalogs,
} from '../../src/i18n/validation';

test('all registered locale catalogs have parity with master en catalog', async () => {
  const loaded: Record<string, Readonly<Record<string, string>>> = {};
  for (const entry of LOCALES) {
    const mod = await entry.load();
    loaded[entry.code] = mod.default;
  }

  const master = loaded[FALLBACK_LOCALE];
  assert.ok(master, `Master catalog "${FALLBACK_LOCALE}" must be registered`);

  const targets: Record<string, Readonly<Record<string, string>>> = {};
  for (const [code, catalog] of Object.entries(loaded)) {
    if (code === FALLBACK_LOCALE) continue;
    targets[code] = catalog;
  }

  const result = validateCatalogs(FALLBACK_LOCALE, master, targets);
  assert.equal(result.ok, true, formatValidationReport(result));
  assert.ok(result.masterKeyCount >= 80, 'expected pilot catalog to have populated keys');
});

test('validateCatalogs detects missing, extra, empty, placeholder mismatch, and plural issues', () => {
  const master = {
    'common.save': 'Save',
    'greeting.user': 'Hello {name}, {count} updates',
    'items.count_one': '{count} item',
    'items.count_other': '{count} items',
  };

  const broken = {
    'common.save': '   ', // empty
    'greeting.user': 'Halo {user}', // placeholder mismatch
    'items.count_one': '{count} barang', // missing _other plural suffix
    'unexpected.extra': 'Extra key',
  };

  const result = validateCatalogs('en', master, { xx: broken });
  assert.equal(result.ok, false);
  assert.equal(result.locales.length, 1);

  const report = result.locales[0];
  assert.deepEqual(report.missingKeys, ['items.count_other']);
  assert.deepEqual(report.extraKeys, ['unexpected.extra']);
  assert.deepEqual(report.emptyKeys, ['common.save']);
  assert.equal(report.placeholderMismatches.length, 1);
  assert.equal(report.placeholderMismatches[0].key, 'greeting.user');
  assert.deepEqual(report.placeholderMismatches[0].expected, ['count', 'name']);
  assert.deepEqual(report.placeholderMismatches[0].actual, ['user']);
  assert.ok(
    report.pluralIssues.some((issue) => issue.baseKey === 'items.count'),
    'expected plural suffix mismatch / missing _other to be reported'
  );
});
