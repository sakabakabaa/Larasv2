/** Decides which folder a course file belongs in. Only clear signs count; anything else is left for the lecturer. */

export interface SheetHeading {
  chapter: number;
  pages?: string;
}

export interface TidyFileInput {
  id: string;
  name: string;
  folderId: string | null;
  checksum?: string | null;
  visibility?: string | null;
  starred?: boolean;
  trashed?: boolean;
}

export interface TidyMove {
  fileId: string;
  from: string;
  name: string;
  path: string[];
}

export interface TidyPlan {
  moves: TidyMove[];
  duplicates: { fileId: string; name: string }[];
}

export const TIDY_REVIEW_FOLDER = 'Perlu dicek';
const KEYS = 'Kunci & transkrip';
const BOOK = 'Buku umum';
const PICTURES = 'Gambar umum';

/** Chapter titles of the textbook Netzwerk neu A1. */
const NETZWERK_TITLES = [
  'Guten Tag!', 'Freunde, Kollegen und ich', 'In Hamburg', 'Guten Appetit!', 'Alltag und Familie', 'Zeit mit Freunden',
  'Arbeitsalltag', 'Fit und gesund', 'Meine Wohnung', 'Studium und Beruf', 'Die Jacke gefällt mir!', 'Ab in den Urlaub!',
];

/** Netzwerk neu A1 audio: first and last track of each chapter, per CD. */
const NETZWERK_TRACKS: Record<string, [chapter: number, first: number, last: number][]> = {
  'kb-1': [[1, 1, 13], [2, 14, 20], [3, 21, 40], [4, 41, 59], [5, 60, 85], [6, 86, 98]],
  'kb-2': [[7, 1, 11], [8, 12, 22], [9, 23, 37], [10, 39, 45], [11, 46, 56], [12, 57, 62]],
  'ueb-1': [[1, 1, 14], [2, 15, 27], [3, 28, 43], [4, 44, 47], [5, 48, 53], [6, 54, 63]],
  'ueb-2': [[7, 1, 11], [8, 12, 18], [9, 19, 28], [10, 29, 36], [11, 37, 43], [12, 44, 57]],
};

/** Pictures named after a chapter topic. */
const TOPIC_PICTURES: Record<string, number> = {
  zahlen: 1, ort: 3, essen: 4, familie: 5, zeit: 5, arbeit: 7, gesundheit: 8, wohnen: 9, kleidung: 11, reise: 12,
};

/** Game sheets that were all saved under one name. */
const SHEETS: Record<string, string> = {
  tabu_tabu: 'Tabu',
  bingo_bingo: 'Bingo',
  laufdiktat_laufdiktat: 'Laufdiktat',
  schreibblock_schreibblatt: 'Schreibblatt',
  hoerbingo_hoerliste: 'Hörliste',
};

export const isNetzwerkFile = (name: string): boolean => /^(nw|netzwerk)/i.test(name);

const splitName = (name: string): [base: string, ext: string] => {
  const m = name.match(/^(.*?)(\.[a-z0-9]{1,5})?$/i);
  return [m?.[1] ?? name, (m?.[2] ?? '').toLowerCase()];
};
const validChapter = (value: string | undefined): number | null => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 40 ? n : null;
};

/** "K4", "k04" or "Kapitel 4" in a file name. A range such as K1-12 is not one chapter. */
export function chapterInName(name: string): number | null {
  const m = splitName(name)[0].match(/(?:^|[\s_.-])k(?:ap(?:itel)?)?[\s_.]?(\d{1,2})(?!\d|\s?[-–]\s?k?\d)/i);
  return validChapter(m?.[1]);
}

/** Reads "Kapitel 2, Seite 18–20" from the start of a Word sheet. */
export function headingInText(text: string): SheetHeading | null {
  const m = text.slice(0, 400).match(/Kapitel\s+(\d{1,2})(?!\s?[-–]\s?\d)(?:\s*[,—–-]\s*Seite\s+(\d{1,3}(?:\s?[-–]\s?\d{1,3})?))?/);
  const chapter = validChapter(m?.[1]);
  if (!chapter) return null;
  return { chapter, ...(m?.[2] ? { pages: m[2].replace(/\s?[-–]\s?/, '-') } : {}) };
}

/** Word files whose name says nothing about the chapter: their text has to be read. */
export const needsHeading = (name: string): boolean => /\.docx$/i.test(name) && chapterInName(name) === null;

export function chapterFolder(chapter: number, netzwerk: boolean): string {
  const title = netzwerk ? NETZWERK_TITLES[chapter - 1] : undefined;
  return title ? `Kapitel ${chapter} · ${title}` : `Kapitel ${chapter}`;
}

function chapterOfLiveClasses(titles: readonly string[], netzwerk: boolean): number | null {
  const found = new Set(
    titles.map((title) => {
      const i = netzwerk ? NETZWERK_TITLES.findIndex((t) => title.toLowerCase().includes(t.toLowerCase())) : -1;
      return i >= 0 ? i + 1 : chapterInName(title);
    })
  );
  const [only] = found;
  return found.size === 1 ? only : null;
}

/** Null when no rule is sure. */
export function placeFile(
  file: { name: string; heading?: SheetHeading | null; liveTitles?: readonly string[] },
  netzwerk: boolean
): { path: string[]; name: string } | null {
  const [base, ext] = splitName(file.name);
  const lower = base.toLowerCase();
  const picture = /^\.(png|jpe?g|gif|webp|svg)$/.test(ext);
  const audio = /^\.(mp3|wav|m4a|ogg|aac)$/.test(ext);
  const inChapter = (chapter: number, sub: string, name = file.name) => ({ path: [chapterFolder(chapter, netzwerk), sub], name });
  const at = (folder: string) => ({ path: [folder], name: file.name });

  const track = lower.match(/^nwn_a1_(kb|ueb)_audio_(\d)-(\d{3})$/);
  if (track) {
    const n = Number(track[3]);
    const range = NETZWERK_TRACKS[`${track[1]}-${track[2]}`]?.find(([, first, last]) => n >= first && n <= last);
    return range ? inChapter(range[0], 'Audio') : null;
  }
  if (/l(ö|oe)sung|transkript|kapiteltest/.test(lower.normalize('NFC'))) return at(KEYS);

  const sheet = SHEETS[lower];
  if (sheet) {
    if (!file.heading) return null;
    const { chapter, pages } = file.heading;
    return inChapter(chapter, 'Permainan', `${sheet} K${chapter}${pages ? ` S${pages}` : ''}${ext}`);
  }

  const book = lower.match(/^nw_n_(?:kb|ub)_a1_(\d{2})$/);
  if (book) {
    const chapter = validChapter(book[1]);
    return chapter ? inChapter(chapter, 'Buku') : null;
  }
  if (
    /^nw_n_(kb|ub)_a1_(p\d|a)$/.test(lower) || /^nwneu_a1_kv_p\d_/.test(lower) ||
    /^(inhalt|kapitelwortschatz_k1-12|uebersicht_clips_k1-12|nwneu_a1_kopiervorlagen_onlineunterricht)$/.test(lower)
  ) return at(BOOK);

  const chapter = chapterInName(file.name) ?? file.heading?.chapter ?? null;
  if (chapter) {
    if (/rundown/.test(lower)) return inChapter(chapter, 'Rundown');
    if (audio) return inChapter(chapter, 'Audio');
    if (picture && !/rollenkart|mieter/.test(lower)) return inChapter(chapter, 'Gambar');
    return inChapter(chapter, 'Buku');
  }
  if (/^netzwerk_neu_a1_redemittel_clip_003(_|$)/.test(lower)) return inChapter(5, 'Buku');
  if (picture) {
    if (/^(game|util)_/.test(lower) || /^(hoeren|lesen|schreiben|sprechen)$/.test(lower)) return at(PICTURES);
    if (netzwerk && TOPIC_PICTURES[lower]) return inChapter(TOPIC_PICTURES[lower], 'Gambar');
  }
  const live = file.liveTitles?.length ? chapterOfLiveClasses(file.liveTitles, netzwerk) : null;
  return live ? inChapter(live, audio ? 'Audio' : picture ? 'Gambar' : 'Buku') : null;
}

const naturally = (a: string, b: string) => a.localeCompare(b, 'de', { numeric: true, sensitivity: 'base' });

/** Plans the files in the course root. Files that already sit in a folder are never moved. */
export function planTidy(params: {
  files: readonly TidyFileInput[];
  headings: ReadonlyMap<string, SheetHeading | null>;
  liveTitles: ReadonlyMap<string, readonly string[]>;
  usedIds: ReadonlySet<string>;
}): TidyPlan {
  const active = params.files.filter((f) => !f.trashed);
  const netzwerk = active.some((f) => isNetzwerkFile(f.name));

  const copies = new Map<string, TidyFileInput[]>();
  for (const f of active) if (f.checksum) copies.set(f.checksum, [...(copies.get(f.checksum) ?? []), f]);
  const extra = new Set<string>();
  for (const group of copies.values()) {
    const removable = group.filter(
      (f) => f.folderId === null && f.visibility === 'lecturer_only' && !f.starred && !params.usedIds.has(f.id)
    );
    // One copy always stays; the shortest, first name is the one worth keeping.
    removable.sort((a, b) => a.name.length - b.name.length || naturally(a.name, b.name) || (a.id < b.id ? -1 : 1));
    for (const f of removable.length === group.length ? removable.slice(1) : removable) extra.add(f.id);
  }

  const taken = new Set<string>();
  const moves = active
    .filter((f) => f.folderId === null && !extra.has(f.id))
    .sort((a, b) => naturally(a.name, b.name) || (a.id < b.id ? -1 : 1))
    .map((f): TidyMove => {
      const place = placeFile({ name: f.name, heading: params.headings.get(f.id), liveTitles: params.liveTitles.get(f.id) }, netzwerk);
      const path = place?.path ?? [TIDY_REVIEW_FOLDER];
      let name = place?.name ?? f.name;
      if (name !== f.name) {
        const [base, ext] = splitName(name);
        for (let i = 2; taken.has([...path, name].join('/')); i++) name = `${base} (${i})${ext}`;
      }
      taken.add([...path, name].join('/'));
      return { fileId: f.id, from: f.name, name, path };
    })
    .sort((a, b) => naturally(a.path.join('/'), b.path.join('/')) || naturally(a.name, b.name));

  return {
    moves,
    duplicates: active.filter((f) => extra.has(f.id)).map((f) => ({ fileId: f.id, name: f.name })),
  };
}
