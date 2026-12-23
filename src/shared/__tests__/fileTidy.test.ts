import test from 'node:test';
import assert from 'node:assert/strict';
import { chapterInName, headingInText, placeFile, planTidy, type TidyFileInput } from '../fileTidy';

const where = (name: string, extra = {}) => placeFile({ name, ...extra }, true)?.path.join('/') ?? null;

test('files go to the chapter their name states', () => {
  assert.equal(where('07_Schreiben_K2_S18-20_Rundown.docx'), 'Kapitel 2 · Freunde, Kollegen und ich/Rundown');
  assert.equal(where('NW_N_UB_A1_09.pdf'), 'Kapitel 9 · Meine Wohnung/Buku');
  assert.equal(where('NWneu_A1_KV_K1_A5a-b_Rollenkarte12.jpg'), 'Kapitel 1 · Guten Tag!/Buku');
  assert.equal(where('hero_k10.png'), 'Kapitel 10 · Studium und Beruf/Gambar');
  assert.equal(where('nwn-a1-kapiteltest-k3.pdf'), 'Kunci & transkrip');
  assert.equal(where('nwn_a1_kapiteltests_lo\u0308sungen.pdf'), 'Kunci & transkrip');
  assert.equal(where('Kapitelwortschatz_K1-12.pdf'), 'Buku umum');
  assert.equal(where('game_tabu_v2.png'), 'Gambar umum');
});

test('audio follows the track ranges of the book, and an unknown track is not guessed', () => {
  assert.equal(where('NWn_A1_KB_Audio_1-013.mp3'), 'Kapitel 1 · Guten Tag!/Audio');
  assert.equal(where('NWn_A1_KB_Audio_1-014.mp3'), 'Kapitel 2 · Freunde, Kollegen und ich/Audio');
  assert.equal(where('NWn_A1_UeB_Audio_2-057.mp3'), 'Kapitel 12 · Ab in den Urlaub!/Audio');
  assert.equal(where('NWn_A1_KB_Audio_2-038.mp3'), null);
});

test('unclear files are left for the lecturer', () => {
  for (const name of ['RPS Schreiben A1 JR242.pdf', 'Flow Test Modul A1.pdf', 'in-der-stadt.wav', 'tabu_tabu.docx', 'Kelas 3.pdf']) {
    assert.equal(where(name), null, name);
  }
  assert.equal(chapterInName('Transkript_K1-6.pdf'), null);
  assert.equal(chapterInName('Kapitel 4 Notizen.pdf'), 4);
});

test('a live class places its pictures only when all classes agree on the chapter', () => {
  const jacke = 'Die Jacke gefällt mir! — Im Kaufhaus';
  assert.equal(where('10a · der Tee.jpg', { liveTitles: [jacke] }), 'Kapitel 11 · Die Jacke gefällt mir!/Gambar');
  assert.equal(where('10a · der Tee.jpg', { liveTitles: [jacke, 'Fit und gesund — Beim Arzt'] }), null);
  assert.equal(where('10a · der Tee.jpg', { liveTitles: [jacke, 'Review'] }), null);
});

test('game sheets get a name from their own heading', () => {
  assert.deepEqual(headingInText('Tabu-Karten — Kapitel 2, Seite 18–20 Netzwerk neu A1'), { chapter: 2, pages: '18-20' });
  assert.equal(headingInText('Kapitel 1–6 Lösungen'), null);
  assert.equal(placeFile({ name: 'tabu_tabu.docx', heading: { chapter: 2, pages: '18-20' } }, true)?.name, 'Tabu K2 S18-20.docx');
});

test('the plan leaves sorted files alone, separates equal names, and removes only copies nobody uses', () => {
  const file = (id: string, name: string, extra: Partial<TidyFileInput> = {}): TidyFileInput => ({ id, name, folderId: null, visibility: 'lecturer_only', ...extra });
  const plan = planTidy({
    files: [
      file('t1', 'tabu_tabu.docx'), file('t2', 'tabu_tabu.docx'),
      file('mine', 'hero_k01.png', { folderId: 'my-folder' }),
      file('c1', 'game_a.png', { checksum: 'x' }), file('c2', 'game_a (1).png', { checksum: 'x' }),
      file('u1', 'game_b.png', { checksum: 'y' }), file('u2', 'game_b2.png', { checksum: 'y' }),
      file('s1', 'game_c.png', { checksum: 'z', visibility: 'activities_only' }), file('s2', 'game_c2.png', { checksum: 'z', starred: true }),
    ],
    headings: new Map(['t1', 't2'].map((id) => [id, { chapter: 1, pages: '8-9' }])),
    liveTitles: new Map(),
    usedIds: new Set(['u2']),
  });
  assert.deepEqual(plan.duplicates.map((d) => d.fileId).sort(), ['c2', 'u1']);
  assert.ok(!plan.moves.some((m) => m.fileId === 'mine'));
  assert.deepEqual(plan.moves.filter((m) => m.from === 'tabu_tabu.docx').map((m) => m.name).sort(), ['Tabu K1 S8-9 (2).docx', 'Tabu K1 S8-9.docx']);
});
