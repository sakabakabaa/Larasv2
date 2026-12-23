/**
 * A list of scores typed, pasted or read from a file, matched to the students of one class.
 * The AI only hands over the list as written; who gets which score is decided here, and the
 * preview card and the server use the same rules, so what is shown is what is saved.
 */
import type { GradebookColumnSourceType, GradebookEntryStatus } from '../types/lms';
import { parseImportedScoreCell } from './gradebookSpreadsheet';

export const MAX_SCORE_BATCH_ROWS = 300;
export const MAX_SCORE_BATCH_COLUMNS = 8;

export interface ScoreBatchColumn {
  /** Grade column id, or the temporary id of a column that has no settings saved yet. */
  id: string;
  sourceType: GradebookColumnSourceType;
  sourceId: string | null;
  title: string;
  maxPoints: number;
}

export interface ScoreValue {
  score: number | null;
  status: GradebookEntryStatus;
}

export interface ScoreBatchStudent {
  id: string;
  name: string;
  nim: string;
  /** Score per column when the list was made. A column without a score is left out. */
  current: Record<string, ScoreValue>;
}

export type ScoreRowProblem = 'not_found' | 'ambiguous' | 'name_differs';

export interface ScoreBatchRow {
  key: string;
  /** The student as written in the list. */
  source: string;
  studentId: string | null;
  problem?: ScoreRowProblem;
  /** Students this row could mean, best guesses only. */
  candidates?: string[];
  /** Score as written, per column. */
  values: Record<string, string>;
}

export interface ScoreBatchPayload {
  sectionId: string | null;
  className: string | null;
  columns: ScoreBatchColumn[];
  students: ScoreBatchStudent[];
  rows: ScoreBatchRow[];
  /** false: only empty scores are filled. */
  replaceExisting: boolean;
}

export type ScoreCellState =
  | 'save'
  | 'same'
  | 'kept'
  | 'blank'
  | 'over_max'
  | 'invalid'
  | 'duplicate'
  | 'no_student';

export interface PlannedScoreCell {
  columnId: string;
  state: ScoreCellState;
  before: ScoreValue | null;
  after: ScoreValue | null;
}

export interface PlannedScoreRow {
  row: ScoreBatchRow;
  student: ScoreBatchStudent | null;
  cells: PlannedScoreCell[];
}

export interface ScoreBatchPlan {
  rows: PlannedScoreRow[];
  saveCount: number;
  keptCount: number;
  sameCount: number;
  /** Rows without a clear student, and scores that cannot be saved as written. */
  problemCount: number;
}

const CLEAR_WORDS = new Set(['hapus', 'kosongkan', 'clear', 'delete', 'löschen']);

const normalizeNim = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9]/g, '');

function nameWords(raw: string): string[] {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`]/g, '')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Every written word is a word of the full name; a single letter may stand for a name part. */
function nameFits(written: string[], full: string[]): boolean {
  const left = [...full];
  for (const word of written) {
    let at = left.indexOf(word);
    if (at < 0 && word.length === 1) at = left.findIndex((w) => w.startsWith(word));
    if (at < 0) return false;
    left.splice(at, 1);
  }
  return written.some((w) => w.length > 1);
}

type Person = Pick<ScoreBatchStudent, 'id' | 'name' | 'nim'>;

/** Finds the one student a written NIM and/or name means. Anything unclear is returned as a problem. */
export function matchStudent(
  written: { nim?: string; name?: string },
  students: readonly Person[]
): { studentId: string | null; problem?: ScoreRowProblem; candidates?: string[] } {
  const nim = normalizeNim(written.nim ?? '');
  const words = nameWords(written.name ?? '');
  const byWords = students.map((s) => ({ id: s.id, words: nameWords(s.name) }));

  const similar = () =>
    byWords
      .filter((s) => words.some((w) => w.length > 2 && s.words.some((x) => x === w || x.startsWith(w) || w.startsWith(x))))
      .map((s) => s.id)
      .slice(0, 8);

  if (nim) {
    const hits = students.filter((s) => s.nim && normalizeNim(s.nim) === nim);
    if (hits.length === 1) {
      const full = nameWords(hits[0].name);
      const shares = words.length === 0 || words.some((w) => full.some((x) => x === w || (w.length === 1 && x.startsWith(w))));
      return shares
        ? { studentId: hits[0].id }
        : { studentId: null, problem: 'name_differs', candidates: [...new Set([hits[0].id, ...similar()])] };
    }
    // A NIM that is not in this class is never replaced by a guess on the name.
    return { studentId: null, problem: 'not_found', candidates: similar() };
  }
  if (words.length === 0) return { studentId: null, problem: 'not_found' };

  const sameName = byWords.filter((s) => s.words.join(' ') === words.join(' '));
  const hits = sameName.length > 0 ? sameName : byWords.filter((s) => nameFits(words, s.words));
  if (hits.length === 1) return { studentId: hits[0].id };
  if (hits.length > 1) return { studentId: null, problem: 'ambiguous', candidates: hits.map((s) => s.id) };
  return { studentId: null, problem: 'not_found', candidates: similar() };
}

const sameValue = (a: ScoreValue, b: ScoreValue) => a.score === b.score && a.status === b.status;

/** Works out what saving this list would do. Nothing marked as a problem is ever saved. */
export function planScoreBatch(payload: ScoreBatchPayload): ScoreBatchPlan {
  const students = new Map(payload.students.map((s) => [s.id, s]));
  const timesListed = new Map<string, number>();
  for (const row of payload.rows) {
    if (row.studentId) timesListed.set(row.studentId, (timesListed.get(row.studentId) ?? 0) + 1);
  }
  const plan: ScoreBatchPlan = { rows: [], saveCount: 0, keptCount: 0, sameCount: 0, problemCount: 0 };

  for (const row of payload.rows) {
    const student = (row.studentId && students.get(row.studentId)) || null;
    const cells = payload.columns.map((col): PlannedScoreCell => {
      const before = student?.current[col.id] ?? null;
      const cell = (state: ScoreCellState, after: ScoreValue | null = null) => ({ columnId: col.id, state, before, after });
      const text = (row.values[col.id] ?? '').trim();

      let after: ScoreValue;
      if (CLEAR_WORDS.has(text.toLowerCase())) {
        after = { score: null, status: 'normal' };
      } else {
        const parsed = parseImportedScoreCell(text, col.maxPoints);
        if (parsed.kind === 'blank') return cell('blank');
        if (parsed.kind === 'invalid') return cell(parsed.reason === 'out_of_range' ? 'over_max' : 'invalid');
        after =
          parsed.kind === 'excused'
            ? { score: null, status: 'excused' }
            : { score: parsed.value, status: 'normal' };
      }
      if (!student) return cell('no_student', after);
      if ((timesListed.get(student.id) ?? 0) > 1) return cell('duplicate', after);
      if (sameValue(before ?? { score: null, status: 'normal' }, after)) return cell('same', after);
      const hasScore = before !== null && (before.score !== null || before.status === 'excused');
      if (hasScore && !payload.replaceExisting) return cell('kept', after);
      return cell('save', after);
    });

    for (const c of cells) {
      if (c.state === 'save') plan.saveCount += 1;
      else if (c.state === 'kept') plan.keptCount += 1;
      else if (c.state === 'same') plan.sameCount += 1;
      else if (c.state !== 'blank') plan.problemCount += 1;
    }
    plan.rows.push({ row, student, cells });
  }
  return plan;
}
