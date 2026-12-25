import test from 'node:test';
import assert from 'node:assert/strict';
import type { AIDraftEvaluation, TextAnnotation } from '../../types/lms';
import { aiOriginOf, aiPartOfFeedback, feedbackForStudent, noteForStudent } from '../aiComments';

const AI = 'Teksmu sangat runtut dengan enam kalimat Perfekt. Perbaiki penggunaan Am Nacht menjadi In der Nacht.';
const draft = {
  summaryFeedback: AI,
  findings: [{ id: 'f1', quote: 'Am Nacht', comment: 'Gunakan In der Nacht untuk waktu malam.', severity: 'minor', status: 'approved' }],
} as unknown as AIDraftEvaluation;
/** Saves a feedback and returns what the student then reads. */
const seen = (text: string, before = {}) =>
  feedbackForStudent({ feedback: text, aiFeedback: aiPartOfFeedback(text, before, [draft]) });

test('students never read AI feedback, only what the lecturer wrote', () => {
  assert.equal(seen(AI), undefined);
  assert.equal(seen('Bagus, Citra! Temui saya hari Senin ya.'), 'Bagus, Citra! Temui saya hari Senin ya.');
  assert.equal(seen(`Bagus, Citra! Temui saya hari Senin ya.\n\n${AI}`), 'Bagus, Citra! Temui saya hari Senin ya.');
  // The "insert AI" button adds a heading and a list.
  assert.equal(seen(`Semangat terus!\n\n${AI}\n\nCatatan terverifikasi:\n• "Am Nacht" — Gunakan In der Nacht untuk waktu malam.`), 'Semangat terus!');
  // One sentence of it, or one word changed, is still AI.
  assert.equal(seen('Perbaiki penggunaan Am Nacht menjadi In der Nacht.'), undefined);
  assert.equal(seen('Teksmu cukup runtut dengan enam kalimat Perfekt.'), undefined);
  // Rewritten is the lecturer's.
  assert.equal(seen('Ceritamu enak dibaca, tapi cek lagi preposisi waktunya.'), 'Ceritamu enak dibaca, tapi cek lagi preposisi waktunya.');
});

test('a later save keeps knowing what AI wrote, also without the draft', () => {
  const old = { feedback: AI, gradedByAi: true };
  assert.equal(feedbackForStudent(old), undefined);
  const next = `${AI} Kerja bagus dari saya pribadi, Budi.`;
  const aiFeedback = aiPartOfFeedback(next, old, []);
  assert.equal(feedbackForStudent({ feedback: next, aiFeedback, gradedByAi: false }), 'Kerja bagus dari saya pribadi, Budi.');
  assert.equal(aiPartOfFeedback(next, { feedback: next, aiFeedback }, []), aiFeedback);
});

test('AI notes stay with the lecturer until rewritten', () => {
  const note = (over: Partial<TextAnnotation>): TextAnnotation => ({
    id: 'n', quote: 'Am Nacht', comment: 'Gunakan In der Nacht untuk waktu malam.', author: 'Frau Novia', createdAt: '2026-12-25', ...over,
  });
  assert.equal(noteForStudent(note({}))?.comment, 'Gunakan In der Nacht untuk waktu malam.');
  assert.equal(noteForStudent(note({ author: 'LARAS AI' })), null);
  assert.equal(noteForStudent(note({ sourceFindingId: 'f1' })), null);
  // Editing puts the lecturer's name on it; only a rewritten comment becomes theirs.
  const origin = aiOriginOf(note({ author: 'LARAS AI' }));
  assert.equal(noteForStudent(note({ ...origin, severity: 'major' })), null);
  const mine = noteForStudent(note({ ...origin, comment: 'Ingat rumus yang kita bahas minggu lalu.' }));
  assert.equal(mine?.comment, 'Ingat rumus yang kita bahas minggu lalu.');
  assert.equal(mine && 'aiComment' in mine, false);
});

test('a note the lecturer shows gives a hint, never the correction', () => {
  const read = (comment: string, over: Partial<TextAnnotation> = {}) =>
    noteForStudent({ id: 'n', quote: 'ein Tisch', comment, aiComment: comment, showToStudent: true, author: 'Frau Novia', createdAt: '', ...over })?.comment;
  assert.equal(read('Koreksi: einen Tisch — Akkusativ nach „es gibt“'), 'Akkusativ nach „es gibt“');
  // Unedited template text or long AI prose: the coloured mark alone.
  assert.equal(read('Koreksi: einen Tisch'), '');
  assert.equal(read('Perbaiki menjadi einen Tisch'), '');
  assert.equal(read('ein → einen'), '');
  assert.equal(read('Kalimat ini sudah cukup baik namun masih memerlukan perhatian khusus pada akhiran artikelnya.'), '');
  // Shortened by the lecturer: their words.
  assert.equal(read('Akkusativ!', { aiComment: 'Perbaiki menjadi einen Tisch' }), 'Akkusativ!');
  // Hiding wins, also over a rewritten note; a lecturer's own note needs no approval.
  assert.equal(read('Akkusativ!', { aiComment: 'x y z', showToStudent: false }), undefined);
  assert.equal(noteForStudent({ id: 'n', quote: 'q', comment: 'Koreksi: einen — Akkusativ', author: 'Frau Novia', createdAt: '' })?.comment, 'Akkusativ');
  assert.equal(feedbackForStudent({ feedback: AI, aiFeedback: AI, aiFeedbackShown: true }), AI);
});
