import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('Builder preview renders the same student components as the real student screens', () => {
  const builder = read('src/components/ActivityBuilderView.tsx');
  assert.match(builder, /<LiveStudentPreview\b/, 'live preview must use LiveStudentPreview');
  assert.match(builder, /<LessonReader\b/, 'lesson preview must use LessonReader');

  // live class: preview and student view share the header, stepper and activity card
  const preview = read('src/components/live/LiveStudentPreview.tsx');
  const student = read('src/components/LiveClassView.tsx');
  for (const name of ['LiveActivityCard', 'LiveFocusHeader', 'ActivityStepper', 'StudentKegiatanDrawer']) {
    assert.match(preview, new RegExp(`\\b${name}\\b`), `preview must use ${name}`);
    assert.match(student, new RegExp(`\\b${name}\\b`), `student view must use ${name}`);
  }

  // lesson: the dedicated page is a thin wrapper around the same reader
  assert.match(read('src/components/LessonView.tsx'), /<LessonReader\b/);
});

test('student step markup lives only in the shared components (no lookalike copies)', () => {
  const student = read('src/components/LiveClassView.tsx');
  const builder = read('src/components/ActivityBuilderView.tsx');
  assert.doesNotMatch(student, /data-activity-element/, 'element stacking belongs to LiveActivityCard');
  assert.doesNotMatch(builder, /liveClass\.focus\.activityCounter/, 'builder must not re-implement the step counter');
});
