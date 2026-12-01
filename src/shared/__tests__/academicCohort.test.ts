import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLearningProfileAiDirective,
  deriveStudentSemester,
  formatCohortBadge,
  inferCohortYearFromNim,
} from '../academicCohort.ts';

test('deriveStudentSemester computes Ganjil/Genap progression accurately', () => {
  assert.equal(deriveStudentSemester(2026, { academicYear: '2026/2027', semester: 'ganjil' }), 1);
  assert.equal(deriveStudentSemester(2026, { academicYear: '2026/2027', semester: 'genap' }), 2);
  assert.equal(deriveStudentSemester(2025, { academicYear: '2026/2027', semester: 'ganjil' }), 3);
  assert.equal(deriveStudentSemester(2025, { academicYear: '2026/2027', semester: 'genap' }), 4);
  assert.equal(deriveStudentSemester(null, { academicYear: '2026/2027', semester: 'ganjil' }), null);
});

test('inferCohortYearFromNim extracts entry year from 7-digit NIM safely', () => {
  assert.equal(inferCohortYearFromNim('2600097'), 2026);
  assert.equal(inferCohortYearFromNim('2504908'), 2025);
  assert.equal(inferCohortYearFromNim('abc'), null);
  assert.equal(inferCohortYearFromNim('9900001'), null);
});

test('formatCohortBadge formats localized cohort and semester strings', () => {
  assert.equal(
    formatCohortBadge(2026, { academicYear: '2026/2027', semester: 'ganjil' }, 'id'),
    'Angkatan 2026 · Semester 1'
  );
  assert.equal(
    formatCohortBadge(2026, { academicYear: '2026/2027', semester: 'ganjil' }, 'en'),
    'Cohort 2026 · Semester 1'
  );
});

test('buildLearningProfileAiDirective produces safe structured instruction', () => {
  const dir = buildLearningProfileAiDirective({
    goals: 'Study in Germany',
    priorExperience: 'A1 at school',
    confidence: 2,
    preferredExplanationLanguage: 'bilingual',
    supportStyle: 'examples_first',
    entryCefrLevel: 'A1',
  });
  assert.match(dir, /Self-reported German level: A1/);
  assert.match(dir, /Confidence: 2\/5/);
  assert.match(dir, /examples/i);
});
