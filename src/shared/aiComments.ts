import type { AIDraftEvaluation, TextAnnotation } from '../types/lms';
import { buildFeedbackFromApprovedFindings } from './gradingRules';
import { isAiAnnotationAuthor, parseCorrectionComment } from './markedScript';

/**
 * Comments written by AI are context for the lecturer. They reach a student only when the lecturer
 * explicitly shows them. The grade keeps which part of its feedback came from AI (`aiFeedback`);
 * students get what is left. A sentence the lecturer only touched up still counts as AI, one they
 * rewrote is theirs.
 */

const SENTENCE_END = /(?<=[.!?…])\s+/;
/** Shorter phrases ("Gut gemacht!") are too common to call AI on their own. */
const TELLING_WORDS = 4;
const SAME_SENTENCE = 0.75;

const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const sentencesOf = (line: string) => line.trim().split(SENTENCE_END).filter(Boolean);

function similarity(a: string[], b: string[]): number {
  const left = [...b];
  let shared = 0;
  for (const word of a) {
    const at = left.indexOf(word);
    if (at < 0) continue;
    left.splice(at, 1);
    shared += 1;
  }
  return (2 * shared) / (a.length + b.length);
}

/** Splits a text in what came from AI and what the lecturer added. */
export function splitAiText(
  text: string | null | undefined,
  sources: Array<string | null | undefined>
): { ai: string; own: string } {
  const full = (text ?? '').trim();
  const known = sources.filter((s): s is string => Boolean(s?.trim()));
  if (!full || known.length === 0) return { ai: '', own: full };
  if (known.some((s) => wordsOf(s).join(' ') === wordsOf(full).join(' '))) return { ai: full, own: '' };

  const aiSentences = known.flatMap((s) => s.split('\n').flatMap(sentencesOf)).map(wordsOf).filter((w) => w.length > 0);
  const fromAi = (sentence: string): boolean => {
    const words = wordsOf(sentence);
    const joined = ` ${words.join(' ')} `;
    if (words.length < TELLING_WORDS) return aiSentences.some((s) => ` ${s.join(' ')} ` === joined);
    return aiSentences.some((s) => ` ${s.join(' ')} `.includes(joined) || similarity(words, s) >= SAME_SENTENCE);
  };

  const lines = full.split('\n').map((line) =>
    sentencesOf(line).map((sentence) => ({ sentence, ai: fromAi(sentence), telling: wordsOf(sentence).length >= TELLING_WORDS }))
  );
  if (!lines.flat().some((s) => s.ai && s.telling)) return { ai: '', own: full };

  const ai: string[] = [];
  const own: string[] = [];
  lines.forEach((line, i) => {
    const mine = line.filter((s) => !s.ai).map((s) => s.sentence).join(' ');
    // A heading whose whole content came from AI goes with it.
    const next = lines.slice(i + 1).find((l) => l.length > 0);
    const emptied = mine.endsWith(':') && next?.every((s) => s.ai);
    const theirs = emptied ? line : line.filter((s) => s.ai);
    if (theirs.length > 0) ai.push(theirs.map((s) => s.sentence).join(' '));
    if (line.length === 0 || (mine && !emptied)) own.push(mine);
  });
  return { ai: ai.join('\n'), own: own.join('\n').replace(/\n{3,}/g, '\n\n').trim() };
}

/** Everything an AI draft wrote, including suggestions the lecturer has not accepted. */
export function aiDraftTexts(draft: AIDraftEvaluation | null | undefined): string[] {
  if (!draft) return [];
  const findings = (draft.findings ?? []).map((f) => ({ ...f, status: 'approved' as const }));
  return [buildFeedbackFromApprovedFindings({ ...draft, findings }), ...findings.map((f) => f.comment ?? '')];
}

interface GradeFeedback {
  feedback?: string | null;
  aiFeedback?: string | null;
  gradedByAi?: boolean | null;
  aiFeedbackShown?: boolean | null;
}

/** Grades marked as AI before `aiFeedback` existed: all of their feedback is AI. */
const knownAiText = (g: GradeFeedback) => g.aiFeedback ?? (g.gradedByAi ? g.feedback : null);

/** The AI part of a feedback that is about to be saved, or null when all of it is the lecturer's. */
export function aiPartOfFeedback(
  next: string | null | undefined,
  before: GradeFeedback,
  drafts: Array<AIDraftEvaluation | null | undefined>
): string | null {
  return splitAiText(next, [knownAiText(before), ...drafts.flatMap(aiDraftTexts)]).ai || null;
}

export function feedbackForStudent(grade: GradeFeedback): string | undefined {
  if (grade.aiFeedbackShown) return grade.feedback?.trim() || undefined;
  return splitAiText(grade.feedback, [knownAiText(grade)]).own || undefined;
}

/** An AI note nobody rewrote is only quoted to the student when it is a short hint. */
const SHORT_NOTE = 80;
const GIVES_ANSWER = /→|->|perbaiki menjadi|ditandai oleh dosen|^koreksi\b/i;

export const isAiNote = (note: TextAnnotation) =>
  Boolean(note.aiComment || note.sourceFindingId) || isAiAnnotationAuthor(note.author);

/**
 * The note as its student may read it, or null when it stays with the lecturer. An empty comment
 * means the student sees only the coloured mark; the exact correction is never given away.
 */
export function noteForStudent(note: TextAnnotation): TextAnnotation | null {
  const { aiComment, sourceFindingId: _link, showToStudent, ...visible } = note;
  const hint = (text: string) => parseCorrectionComment(text).explanation;
  if (!isAiNote(note)) return { ...visible, comment: hint(note.comment) };
  if (showToStudent === false) return null;

  if (!showToStudent) {
    const own = aiComment ? splitAiText(note.comment, [aiComment]).own : '';
    return own ? { ...visible, comment: hint(own) } : null;
  }
  const rewritten = Boolean(aiComment) && note.comment.trim() !== aiComment!.trim();
  const text = hint(note.comment);
  const quotable = rewritten || (text.length <= SHORT_NOTE && !GIVES_ANSWER.test(text));
  return { ...visible, comment: quotable ? text : '' };
}

export function notesForStudent(notes: TextAnnotation[] | null | undefined): TextAnnotation[] {
  return (Array.isArray(notes) ? notes : []).flatMap((note) => noteForStudent(note) ?? []);
}

/** What to remember when a lecturer edits a note that AI wrote. */
export function aiOriginOf(note: TextAnnotation): Pick<TextAnnotation, 'aiComment'> {
  const aiComment = note.aiComment ?? (isAiNote(note) ? note.comment : undefined);
  return aiComment ? { aiComment } : {};
}
