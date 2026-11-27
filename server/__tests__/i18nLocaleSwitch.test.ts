import assert from 'node:assert/strict';
import test from 'node:test';
import { api } from '../../src/data/api/index.ts';
import { resetMissingKeyWarnings } from '../../src/i18n/core.ts';
import type { TKey } from '../../src/i18n/locales/en.ts';
import { resetI18nStore, setCurrentLocale, t } from '../../src/i18n/store.ts';
import { describeGradingMessage, validateNumericScore } from '../../src/shared/gradingRules.ts';
import { TERM_EXPLANATION_KEYS } from '../../src/shared/navigation.ts';
import {
  formatDueLabel,
  formatFullDate,
  getGreeting,
  greetingName,
} from '../../src/utils/formatters.ts';

test('switching store locale between en and id updates nav, toast, term, grading, and formatter outputs', () => {
  const today = api.schedule.getTodayIso();
  const morning = new Date(2026, 7, 17, 9, 0, 0);
  const overrideErr = validateNumericScore(120, 100, 'Override score').error!;
  const overrideMatch = describeGradingMessage(overrideErr);
  assert.ok(overrideMatch, 'expected describeGradingMessage to recognize override score out of range');

  try {
    setCurrentLocale('en');
    const enNav = t('nav.item.beranda');
    const enToast = t('lms.toast.gradePublished');
    const enTerm = t(TERM_EXPLANATION_KEYS.RPS);
    const enDue = formatDueLabel(today);
    const enGreeting = getGreeting(morning);
    const enDate = formatFullDate(morning);
    const enOverride = t(`grading.issue.${overrideMatch.code}` as TKey, overrideMatch.params);

    assert.equal(enNav, 'Home');
    assert.equal(enToast, 'Grade published to student');
    assert.ok(enTerm.startsWith('Semester Learning Plan (RPS):'));
    assert.equal(enDue, 'Due Today');
    assert.equal(enGreeting, 'Good morning');
    assert.ok(/Monday/i.test(enDate), `expected English weekday in "${enDate}"`);
    assert.equal(enOverride, 'Override score must be between 0 and 100.');

    setCurrentLocale('id');
    const idNav = t('nav.item.beranda');
    const idToast = t('lms.toast.gradePublished');
    const idTerm = t(TERM_EXPLANATION_KEYS.RPS);
    const idDue = formatDueLabel(today);
    const idGreeting = getGreeting(morning);
    const idDate = formatFullDate(morning);
    const idOverride = t(`grading.issue.${overrideMatch.code}` as TKey, overrideMatch.params);

    assert.equal(idNav, 'Beranda');
    assert.equal(idToast, 'Nilai berhasil diterbitkan ke mahasiswa');
    assert.ok(idTerm.startsWith('Rencana Pembelajaran Semester:'));
    assert.equal(idDue, 'Tenggat hari ini');
    assert.equal(idGreeting, 'Selamat pagi');
    assert.equal(`${idGreeting}, ${greetingName('Dr. Elena Rostova')}`, 'Selamat pagi, Dr. Elena');
    assert.ok(/Senin/i.test(idDate), `expected Indonesian weekday in "${idDate}"`);
    assert.equal(idOverride, 'Skor override harus antara 0 dan 100.');

    assert.notEqual(enNav, idNav);
    assert.notEqual(enToast, idToast);
    assert.notEqual(enTerm, idTerm);
    assert.notEqual(enDue, idDue);
    assert.notEqual(enGreeting, idGreeting);
    assert.notEqual(enDate, idDate);
    assert.notEqual(enOverride, idOverride);
  } finally {
    resetI18nStore();
  }
});

test('unknown translation keys never throw and fall back to the key string', () => {
  const originalWarn = console.warn;
  const warnings: string[] = [];
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(' '));
  };

  try {
    resetMissingKeyWarnings();
    setCurrentLocale('en');
    const unknownKey = 'nonexistent.batch7.probeKey' as unknown as TKey;
    assert.doesNotThrow(() => {
      const value = t(unknownKey, { count: 2 });
      assert.equal(value, 'nonexistent.batch7.probeKey');
    });

    setCurrentLocale('id');
    assert.doesNotThrow(() => {
      const value = t(unknownKey);
      assert.equal(value, 'nonexistent.batch7.probeKey');
    });
    assert.ok(warnings.length >= 1, 'expected missing-key warning in non-production');
  } finally {
    console.warn = originalWarn;
    resetMissingKeyWarnings();
    resetI18nStore();
  }
});
