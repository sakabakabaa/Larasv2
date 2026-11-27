import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_LOCALE,
  FALLBACK_LOCALE,
  LOCALE_STORAGE_KEY,
  LOCALES,
  applyLocaleToDocument,
  formatDate,
  formatDateTime,
  formatList,
  formatNumber,
  formatPercent,
  formatRelativeTime,
  formatTime,
  getSupportedLocaleCodes,
  loadLocaleCatalog,
  parseStorageLocaleEvent,
  persistLocale,
  readStoredLocale,
  resetI18nStore,
  resetMissingKeyWarnings,
  resolveLocale,
  setCurrentLocale,
  t,
  translate,
  type Catalog,
  type DocumentLike,
  type LocaleDefinition,
  type PluralCategory,
  type StorageLike,
} from '../../src/i18n';
import { en } from '../../src/i18n/locales/en';

test('resolveLocale honors precedence: stored > navigator.languages > DEFAULT_LOCALE', () => {
  const supported = ['id', 'en'];

  // Explicit stored choice beats navigatorLanguages
  assert.equal(
    resolveLocale({ stored: 'en', navigatorLanguages: ['id-ID', 'id'], supported }),
    'en'
  );
  assert.equal(
    resolveLocale({ stored: 'id', navigatorLanguages: ['en-US', 'en'], supported }),
    'id'
  );

  // Base-language matching on stored and navigatorLanguages
  assert.equal(
    resolveLocale({ stored: 'en-GB', navigatorLanguages: ['id-ID'], supported }),
    'en'
  );
  assert.equal(
    resolveLocale({ stored: null, navigatorLanguages: ['fr-FR', 'en-AU', 'id-ID'], supported }),
    'en'
  );
  assert.equal(
    resolveLocale({ stored: undefined, navigatorLanguages: ['de-DE', 'id_ID'], supported }),
    'id'
  );

  // Unknown / garbage / blank stored values fall through to navigator then default
  for (const garbage of ['', '   ', 'zz', 'not-a-locale!!!', '12345', 'fr-FR']) {
    assert.equal(
      resolveLocale({ stored: garbage, navigatorLanguages: ['en-US'], supported }),
      'en',
      `garbage stored value "${garbage}" should fall through to navigator`
    );
    assert.equal(
      resolveLocale({ stored: garbage, navigatorLanguages: ['ja-JP', 'ko-KR'], supported }),
      DEFAULT_LOCALE,
      `garbage stored value "${garbage}" with unsupported navigator should fall back to default`
    );
  }

  // Empty inputs fall back to DEFAULT_LOCALE ('id')
  assert.equal(resolveLocale({ supported }), 'id');
});

test('translate handles interpolation safely (missing var, braces in values, no HTML/eval)', () => {
  const catalogs = {
    en: {
      greeting: 'Hello, {name}! You have {count} items.',
      twoVars: '{first} and {second}',
    },
  };

  assert.equal(
    translate(catalogs, 'en', 'greeting', { name: 'Elena', count: 3 }),
    'Hello, Elena! You have 3 items.'
  );

  // Missing variable stays as literal placeholder, never throws or prints "undefined"
  assert.equal(
    translate(catalogs, 'en', 'greeting', { name: 'Maya' }),
    'Hello, Maya! You have {count} items.'
  );
  assert.equal(
    translate(catalogs, 'en', 'greeting', { name: undefined, count: null }),
    'Hello, {name}! You have {count} items.'
  );

  // Braces inside variable values are NOT re-interpolated
  assert.equal(
    translate(catalogs, 'en', 'twoVars', { first: '{second}', second: 'INJECTED' }),
    '{second} and INJECTED'
  );

  // HTML tags and template expressions remain plain inert text (no eval, no HTML parsing)
  const dangerous = '<img src=x onerror=alert(1)> ${1+1}';
  assert.equal(
    translate(catalogs, 'en', 'greeting', { name: dangerous, count: 1 }),
    `Hello, ${dangerous}! You have 1 items.`
  );
});

test('translate follows fallback chain: active locale -> FALLBACK_LOCALE -> key', () => {
  resetMissingKeyWarnings();
  const catalogs = {
    en: {
      onlyEn: 'English fallback value',
      both: 'English both',
    },
    id: {
      both: 'Nilai Indonesia',
    },
  };

  assert.equal(translate(catalogs, 'id', 'both', undefined, { isDev: false }), 'Nilai Indonesia');
  assert.equal(
    translate(catalogs, 'id', 'onlyEn', undefined, { isDev: false }),
    'English fallback value'
  );
  assert.equal(
    translate(catalogs, 'id', 'completely.missing.key', undefined, { isDev: false }),
    'completely.missing.key'
  );
});

test('translate selects plural categories for en (one/other), id (other only), and a 6-category locale', () => {
  const catalogs = {
    en: {
      'files.count_one': '{count} file',
      'files.count_other': '{count} files',
      'bare.only': 'Bare count: {count}',
      'other.only_other': 'Fallback other: {count}',
    },
    id: {
      'files.count_one': 'SHOULD_NOT_PICK_ONE_IN_ID {count}',
      'files.count_other': '{count} berkas',
    },
    ar: {
      'days.left_zero': 'zero:{count}',
      'days.left_one': 'one:{count}',
      'days.left_two': 'two:{count}',
      'days.left_few': 'few:{count}',
      'days.left_many': 'many:{count}',
      'days.left_other': 'other:{count}',
    },
    sixcat: {
      'items_zero': 'z:{count}',
      'items_one': 'o:{count}',
      'items_two': 't:{count}',
      'items_few': 'f:{count}',
      'items_many': 'm:{count}',
      'items_other': 'x:{count}',
    },
  };

  // English: 1 -> _one, 0 & 2 -> _other
  assert.equal(translate(catalogs, 'en', 'files.count', { count: 1 }), '1 file');
  assert.equal(translate(catalogs, 'en', 'files.count', { count: 0 }), '0 files');
  assert.equal(translate(catalogs, 'en', 'files.count', { count: 5 }), '5 files');

  // Fallback to _other when _one is missing, then to bare key when _other is missing
  assert.equal(translate(catalogs, 'en', 'other.only', { count: 1 }), 'Fallback other: 1');
  assert.equal(translate(catalogs, 'en', 'bare.only', { count: 1 }), 'Bare count: 1');

  // Indonesian: CLDR Intl.PluralRules('id-ID') only ever returns 'other'
  assert.equal(translate(catalogs, 'id', 'files.count', { count: 0 }), '0 berkas');
  assert.equal(translate(catalogs, 'id', 'files.count', { count: 1 }), '1 berkas');
  assert.equal(translate(catalogs, 'id', 'files.count', { count: 4 }), '4 berkas');

  // Arabic via real Intl.PluralRules('ar') exercises all 6 CLDR categories
  assert.equal(translate(catalogs, 'ar', 'days.left', { count: 0 }), 'zero:0');
  assert.equal(translate(catalogs, 'ar', 'days.left', { count: 1 }), 'one:1');
  assert.equal(translate(catalogs, 'ar', 'days.left', { count: 2 }), 'two:2');
  assert.equal(translate(catalogs, 'ar', 'days.left', { count: 3 }), 'few:3');
  assert.equal(translate(catalogs, 'ar', 'days.left', { count: 11 }), 'many:11');
  assert.equal(translate(catalogs, 'ar', 'days.left', { count: 100 }), 'other:100');

  // Fake locale exercising all 6 categories via custom pluralRuleResolver
  const fakeResolver = (_loc: string, n: number): PluralCategory => {
    if (n === 0) return 'zero';
    if (n === 1) return 'one';
    if (n === 2) return 'two';
    if (n === 3) return 'few';
    if (n === 11) return 'many';
    return 'other';
  };
  assert.equal(
    translate(catalogs, 'sixcat', 'items', { count: 0 }, { pluralRuleResolver: fakeResolver }),
    'z:0'
  );
  assert.equal(
    translate(catalogs, 'sixcat', 'items', { count: 1 }, { pluralRuleResolver: fakeResolver }),
    'o:1'
  );
  assert.equal(
    translate(catalogs, 'sixcat', 'items', { count: 2 }, { pluralRuleResolver: fakeResolver }),
    't:2'
  );
  assert.equal(
    translate(catalogs, 'sixcat', 'items', { count: 3 }, { pluralRuleResolver: fakeResolver }),
    'f:3'
  );
  assert.equal(
    translate(catalogs, 'sixcat', 'items', { count: 11 }, { pluralRuleResolver: fakeResolver }),
    'm:11'
  );
  assert.equal(
    translate(catalogs, 'sixcat', 'items', { count: 42 }, { pluralRuleResolver: fakeResolver }),
    'x:42'
  );
});

test('missing key never throws, warns once in dev, and is silent in production', () => {
  resetMissingKeyWarnings();
  const catalogs = {
    en: { present: 'OK' },
    id: {},
  };

  const originalWarn = console.warn;
  const warnings: string[] = [];
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(' '));
  };

  try {
    // Dev mode warns once per (locale, key)
    assert.equal(translate(catalogs, 'id', 'missing.dev.key', undefined, { isDev: true }), 'missing.dev.key');
    assert.equal(translate(catalogs, 'id', 'missing.dev.key', undefined, { isDev: true }), 'missing.dev.key');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /missing\.dev\.key/);

    // Production mode does not warn
    resetMissingKeyWarnings();
    warnings.length = 0;
    assert.equal(translate(catalogs, 'id', 'missing.prod.key', undefined, { isDev: false }), 'missing.prod.key');
    assert.equal(translate(catalogs, 'id', 'present', undefined, { isDev: false }), 'OK');
    assert.equal(warnings.length, 0);
  } finally {
    console.warn = originalWarn;
    resetMissingKeyWarnings();
  }
});

test('Intl format helpers produce locale-appropriate output for id and en', () => {
  const sampleDate = new Date('2026-05-15T14:30:00Z');
  const tzOpts: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  };

  const enDate = formatDate(sampleDate, 'en', tzOpts);
  const idDate = formatDate(sampleDate, 'id', tzOpts);
  assert.match(enDate, /May/);
  assert.match(idDate, /Mei/);

  const enTime = formatTime(sampleDate, 'en', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  });
  const idTime = formatTime(sampleDate, 'id', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'UTC',
  });
  assert.match(enTime, /14.*30/);
  assert.match(idTime, /14.*30/);

  const enDateTime = formatDateTime(sampleDate, 'en', {
    ...tzOpts,
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  assert.match(enDateTime, /2026/);

  // Numbers: English uses comma thousands / dot decimal; Indonesian uses dot thousands / comma decimal
  assert.equal(formatNumber(12345.6, 'en'), '12,345.6');
  assert.equal(formatNumber(12345.6, 'id'), '12.345,6');

  // Percent
  assert.match(formatPercent(0.85, 'en'), /85\s*%/);
  assert.match(formatPercent(0.85, 'id'), /85\s*%/);

  // Relative time
  assert.equal(formatRelativeTime(-1, 'day', 'en'), 'yesterday');
  assert.equal(formatRelativeTime(-1, 'day', 'id'), 'kemarin');

  // List format
  assert.equal(formatList(['A1', 'A2', 'B1'], 'en'), 'A1, A2, and B1');
  assert.equal(formatList(['A1', 'A2', 'B1'], 'id'), 'A1, A2, dan B1');

  // Invalid inputs degrade gracefully without throwing
  assert.equal(formatDate('not-a-date', 'en'), 'not-a-date');
  assert.equal(formatNumber(Number.NaN, 'en'), '');
  assert.equal(formatList([], 'en'), '');
});

test('registry supports adding a fake lazy locale entry that is resolvable and lazily loadable', async () => {
  let loadCalls = 0;
  const fakeCatalog: Catalog = {
    ...en,
    'common.save': 'Speichern',
  };

  const fakeLocale: LocaleDefinition = {
    code: 'de',
    englishName: 'German',
    nativeName: 'Deutsch',
    dir: 'ltr',
    intlTag: 'de-DE',
    load: async () => {
      loadCalls += 1;
      return { default: fakeCatalog };
    },
  };

  const extendedRegistry: readonly LocaleDefinition[] = [...LOCALES, fakeLocale];
  const supported = getSupportedLocaleCodes(extendedRegistry);

  assert.equal(supported.includes('de'), true);
  assert.equal(
    resolveLocale({ stored: null, navigatorLanguages: ['de-AT', 'en-US'], supported }),
    'de'
  );

  // Lazy load populates cache once
  const localCache: Record<string, Catalog> = {};
  const loadedFirst = await loadLocaleCatalog('de', extendedRegistry, localCache);
  const loadedSecond = await loadLocaleCatalog('de', extendedRegistry, localCache);
  assert.equal(loadCalls, 1);
  assert.equal(loadedFirst?.['common.save'], 'Speichern');
  assert.equal(loadedSecond?.['common.save'], 'Speichern');

  assert.equal(
    translate({ en, de: loadedFirst! }, 'de', 'common.save'),
    'Speichern'
  );
});

test('storage persistence, document lang/dir updates, and cross-tab storage events work with injected fakes', () => {
  const backing = new Map<string, string>();
  const fakeStorage: StorageLike = {
    getItem: (k) => backing.get(k) ?? null,
    setItem: (k, v) => {
      backing.set(k, v);
    },
  };

  assert.equal(readStoredLocale(fakeStorage), null);
  assert.equal(persistLocale('en', fakeStorage), true);
  assert.equal(backing.get(LOCALE_STORAGE_KEY), 'en');
  assert.equal(readStoredLocale(fakeStorage), 'en');

  // Blocked storage never throws
  const blockedStorage: StorageLike = {
    getItem: () => {
      throw new Error('SecurityError');
    },
    setItem: () => {
      throw new Error('QuotaExceededError');
    },
  };
  assert.equal(readStoredLocale(blockedStorage), null);
  assert.equal(persistLocale('en', blockedStorage), false);

  // Document lang & dir updates (including RTL locale support)
  const fakeDoc: DocumentLike = {
    documentElement: { lang: 'en', dir: 'ltr' },
  };
  applyLocaleToDocument('id', fakeDoc, LOCALES);
  assert.equal(fakeDoc.documentElement?.lang, 'id');
  assert.equal(fakeDoc.documentElement?.dir, 'ltr');

  const rtlLocales: readonly LocaleDefinition[] = [
    ...LOCALES,
    {
      code: 'ar',
      englishName: 'Arabic',
      nativeName: 'العربية',
      dir: 'rtl',
      intlTag: 'ar-SA',
      load: async () => ({ default: en }),
    },
  ];
  applyLocaleToDocument('ar', fakeDoc, rtlLocales);
  assert.equal(fakeDoc.documentElement?.lang, 'ar');
  assert.equal(fakeDoc.documentElement?.dir, 'rtl');

  // Cross-tab storage event handling
  const supported = getSupportedLocaleCodes(LOCALES);
  assert.equal(
    parseStorageLocaleEvent({ key: LOCALE_STORAGE_KEY, newValue: 'en' }, supported),
    'en'
  );
  assert.equal(
    parseStorageLocaleEvent({ key: LOCALE_STORAGE_KEY, newValue: 'id-ID' }, supported),
    'id'
  );
  assert.equal(
    parseStorageLocaleEvent({ key: 'unrelated_key', newValue: 'en' }, supported),
    null
  );
  assert.equal(
    parseStorageLocaleEvent({ key: LOCALE_STORAGE_KEY, newValue: 'garbage' }, supported),
    null
  );
  assert.equal(
    parseStorageLocaleEvent({ key: LOCALE_STORAGE_KEY, newValue: null }, supported),
    null
  );
});

test('non-hook module store t() tracks active locale and resets cleanly', () => {
  try {
    resetI18nStore();
    assert.equal(DEFAULT_LOCALE, 'id');
    assert.equal(FALLBACK_LOCALE, 'en');
    assert.equal(t('common.save'), 'Simpan');

    setCurrentLocale('en');
    assert.equal(t('common.save'), 'Save');
    assert.equal(t('states.retryAfter.seconds', { count: 1 }), '1 second');
    assert.equal(t('states.retryAfter.seconds', { count: 4 }), '4 seconds');

    setCurrentLocale('id');
    assert.equal(t('states.retryAfter.seconds', { count: 1 }), '1 detik');
  } finally {
    resetI18nStore();
  }
});
