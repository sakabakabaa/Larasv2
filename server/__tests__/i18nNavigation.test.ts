import test from 'node:test';
import assert from 'node:assert/strict';
import { en } from '../../src/i18n/locales/en.ts';
import { id } from '../../src/i18n/locales/id.ts';
import {
  TERM_EXPLANATIONS,
  TERM_EXPLANATION_KEYS,
  getCourseTabs,
  getMobileNavItems,
  getPrimaryNavItems,
  getSidebarSections,
  getUserMenuItems,
  type AcademicTermCode,
  type NavUserRole,
} from '../../src/shared/navigation.ts';

const ROLES: { role: NavUserRole; studentAssistantEnabled?: boolean }[] = [
  { role: 'admin' },
  { role: 'dosen' },
  { role: 'mahasiswa', studentAssistantEnabled: false },
  { role: 'mahasiswa', studentAssistantEnabled: true },
];

type LabelledSpec = {
  where: string;
  label?: string;
  labelKey?: keyof typeof en;
  description?: string;
  descriptionKey?: keyof typeof en;
};

function collectSpecs(): LabelledSpec[] {
  const out: LabelledSpec[] = [];
  for (const { role, studentAssistantEnabled } of ROLES) {
    const ctx = `${role}${studentAssistantEnabled === undefined ? '' : `/assistant=${studentAssistantEnabled}`}`;

    for (const section of getSidebarSections(role, { studentAssistantEnabled })) {
      out.push({
        where: `${ctx} sidebar section ${section.id}`,
        label: section.label,
        labelKey: section.labelKey,
      });
      for (const item of section.items) {
        out.push({ where: `${ctx} sidebar item ${item.id}`, label: item.label, labelKey: item.labelKey });
      }
    }

    for (const item of getMobileNavItems(role)) {
      out.push({ where: `${ctx} mobile tab ${item.id}`, label: item.label, labelKey: item.labelKey });
    }
    for (const item of getPrimaryNavItems(role)) {
      out.push({ where: `${ctx} primary nav ${item.id}`, label: item.label, labelKey: item.labelKey });
    }

    for (const item of getUserMenuItems(role)) {
      out.push({
        where: `${ctx} user menu ${item.id}`,
        label: item.label,
        labelKey: item.labelKey,
        description: item.description,
        descriptionKey: item.descriptionKey,
      });
    }

    for (const tab of getCourseTabs(role)) {
      out.push({ where: `${ctx} course tab ${tab.id}`, label: tab.label, labelKey: tab.labelKey });
    }
  }
  return out;
}

test('every navigation spec label equals the Indonesian catalog text for its labelKey', () => {
  const specs = collectSpecs();
  assert.ok(specs.length > 30, 'expected to walk the full navigation spec set');

  for (const spec of specs) {
    if (spec.labelKey === undefined) {
      // Only sidebar sections may omit a label entirely (the top section has none).
      assert.equal(spec.label, undefined, `${spec.where} has a label but no labelKey`);
      continue;
    }
    assert.equal(
      spec.label,
      id[spec.labelKey],
      `${spec.where}: label ${JSON.stringify(spec.label)} drifted from id catalog ${spec.labelKey}`
    );
  }
});

test('every navigation spec description equals the Indonesian catalog text for its descriptionKey', () => {
  const described = collectSpecs().filter((spec) => spec.descriptionKey !== undefined);
  assert.ok(described.length > 0, 'expected user menu descriptions to be walked');

  for (const spec of described) {
    assert.equal(
      spec.description,
      id[spec.descriptionKey as keyof typeof id],
      `${spec.where}: description drifted from id catalog ${spec.descriptionKey}`
    );
  }
});

test('every navigation labelKey and descriptionKey exists in the English master catalog', () => {
  const englishKeys = new Set(Object.keys(en));
  for (const spec of collectSpecs()) {
    for (const key of [spec.labelKey, spec.descriptionKey]) {
      if (key === undefined) continue;
      assert.ok(englishKeys.has(key), `${spec.where}: ${key} is missing from en.ts`);
    }
  }
});

test('TERM_EXPLANATION_KEYS matches TERM_EXPLANATIONS in id and exists in en', () => {
  const terms: AcademicTermCode[] = ['RPS', 'CPL', 'CPMK'];
  for (const term of terms) {
    const key = TERM_EXPLANATION_KEYS[term];
    assert.equal(TERM_EXPLANATIONS[term], id[key], `TERM_EXPLANATIONS.${term} drifted from id.${key}`);
    assert.ok(en[key].length > 10, `en.${key} must be non-empty`);
    assert.equal(en[key].includes('—'), false, `en.${key} must not use em dashes`);
  }
});
