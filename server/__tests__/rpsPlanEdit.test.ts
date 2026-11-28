import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { RpsPlan } from '../../src/types/lms.ts';
import {
  addAssessment,
  addCpmk,
  addSection,
  addSubCpmk,
  applyOutlineRows,
  parseOutline,
  nextCode,
  nextSubCode,
  patchSection,
  removeOutcome,
  removeSection,
  renameCode,
} from '../../src/shared/rpsPlanEdit.ts';

const plan = (): RpsPlan => ({
  cplOutcomes: [{ code: 'CPL-1', description: 'a' }],
  cpmkOutcomes: [
    { code: 'CPMK-1', cplCode: 'CPL-1', description: 'b', linkedSectionIds: ['s1'] },
    { code: 'CPMK-2', cplCode: 'CPL-1', description: 'c', linkedSectionIds: ['s2'] },
  ],
  subCpmkOutcomes: [
    { code: 'SUB-1.1', cpmkCode: 'CPMK-1', description: 'd' },
    { code: 'SUB-2.1', cpmkCode: 'CPMK-2', description: 'e' },
  ],
  sections: [
    { id: 's1', week: 1, title: 'W1', topic: '', cpmkCodes: ['CPMK-1'], subCpmkCodes: ['SUB-1.1'], assessmentCodes: ['ASM-1'], learningActivity: '', assessmentNote: '' },
    { id: 's2', week: 2, title: 'W2', topic: '', cpmkCodes: ['CPMK-2'], subCpmkCodes: ['SUB-2.1'], learningActivity: '', assessmentNote: '' },
  ],
  assessmentComponents: [
    { code: 'ASM-1', title: 'Quiz', weight: 50, kind: 'component', subCpmkCodes: ['SUB-1.1', 'SUB-2.1'] },
  ],
  courseDetails: {},
});

describe('rpsPlanEdit', () => {
  it('generates unused codes', () => {
    assert.equal(nextCode('CPMK', ['CPMK-1', 'CPMK-3']), 'CPMK-2');
    assert.equal(nextSubCode('CPMK-2', ['SUB-2.1']), 'SUB-2.2');
    assert.equal(nextSubCode('Goal', []), 'SUB.1');
  });

  it('adds outcomes without mutating the input', () => {
    const before = plan();
    const snapshot = JSON.stringify(before);
    const withCpmk = addCpmk(before, 'CPL-1');
    assert.equal(withCpmk.cpmkOutcomes.at(-1)?.code, 'CPMK-3');
    assert.equal(addSubCpmk(before, 'CPMK-1').subCpmkOutcomes.at(-1)?.code, 'SUB-1.2');
    assert.equal(addAssessment(before, 'task').assessmentComponents.at(-1)?.kind, 'task');
    assert.equal(JSON.stringify(before), snapshot);
  });

  it('adds a week after the highest week number', () => {
    const next = addSection(plan(), { title: 'x' });
    assert.equal(next.sections.at(-1)?.week, 3);
    assert.equal(next.sections.at(-1)?.title, 'x');
  });

  it('removing a CPMK drops its sub-CPMK and every reference to them', () => {
    const next = removeOutcome(plan(), 'cpmk', 'CPMK-1');
    assert.deepEqual(next.cpmkOutcomes.map((c) => c.code), ['CPMK-2']);
    assert.deepEqual(next.subCpmkOutcomes.map((c) => c.code), ['SUB-2.1']);
    const week1 = next.sections.find((s) => s.id === 's1');
    assert.deepEqual(week1?.cpmkCodes, []);
    assert.equal(week1?.subCpmkCodes, undefined);
    assert.deepEqual(next.assessmentComponents[0].subCpmkCodes, ['SUB-2.1']);
  });

  it('removing a CPL cascades through CPMK and sub-CPMK', () => {
    const next = removeOutcome(plan(), 'cpl', 'CPL-1');
    assert.equal(next.cpmkOutcomes.length, 0);
    assert.equal(next.subCpmkOutcomes.length, 0);
    assert.equal(next.assessmentComponents[0].subCpmkCodes, undefined);
  });

  it('removing an assessment clears week links', () => {
    const next = removeOutcome(plan(), 'assessment', 'ASM-1');
    assert.equal(next.assessmentComponents.length, 0);
    assert.equal(next.sections[0].assessmentCodes, undefined);
  });

  it('removing a week also clears it from CPMK links', () => {
    const next = removeSection(plan(), 's1');
    assert.deepEqual(next.sections.map((s) => s.id), ['s2']);
    assert.deepEqual(next.cpmkOutcomes[0].linkedSectionIds, []);
  });

  it('renames a code everywhere it is used', () => {
    const cpmk = renameCode(plan(), 'cpmk', 'CPMK-1', 'CPMK-A');
    assert.equal(cpmk.subCpmkOutcomes[0].cpmkCode, 'CPMK-A');
    assert.deepEqual(cpmk.sections[0].cpmkCodes, ['CPMK-A']);
    const sub = renameCode(plan(), 'subCpmk', 'SUB-1.1', 'SUB-X');
    assert.deepEqual(sub.sections[0].subCpmkCodes, ['SUB-X']);
    assert.deepEqual(sub.assessmentComponents[0].subCpmkCodes, ['SUB-X', 'SUB-2.1']);
    const asm = renameCode(plan(), 'assessment', 'ASM-1', 'QUIZ');
    assert.deepEqual(asm.sections[0].assessmentCodes, ['QUIZ']);
    const cpl = renameCode(plan(), 'cpl', 'CPL-1', 'PLO-1');
    assert.equal(cpl.cpmkOutcomes[0].cplCode, 'PLO-1');
  });

  it('refuses a rename to a taken or empty code', () => {
    const base = plan();
    assert.equal(renameCode(base, 'cpmk', 'CPMK-1', 'CPMK-2'), base);
    assert.equal(renameCode(base, 'cpmk', 'CPMK-1', '  '), base);
  });

  it('patches one section only', () => {
    const next = patchSection(plan(), 's2', { title: 'Changed' });
    assert.equal(next.sections[0].title, 'W1');
    assert.equal(next.sections[1].title, 'Changed');
  });

  it('parses outline lines into new and updated weeks', () => {
    const rows = parseOutline('Intro | Basics | Quiz\n2 | Renamed week\nNo pipes here\n\n 9 | Late | x ', plan().sections);
    assert.equal(rows.length, 4);
    assert.deepEqual(
      rows.map((r) => [r.week, r.title, r.existingId]),
      [
        [3, 'Intro', undefined],
        [2, 'Renamed week', 's2'],
        [4, 'No pipes here', undefined],
        [9, 'Late', undefined],
      ]
    );
    assert.equal(rows[0].assessmentNote, 'Quiz');
  });

  it('applies outline rows: updates keep untouched fields, new rows are appended', () => {
    const base = plan();
    const rows = parseOutline('2 | Renamed\nFresh | Topic', base.sections);
    const next = applyOutlineRows(base, rows);
    assert.equal(next.sections.length, 3);
    assert.equal(next.sections[1].title, 'Renamed');
    assert.deepEqual(next.sections[1].cpmkCodes, ['CPMK-2']);
    assert.equal(next.sections[2].title, 'Fresh');
    assert.equal(next.sections[2].week, 3);
  });
});
