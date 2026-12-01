export interface AcademicTermRef {
  academicYear: string; // e.g. '2026/2027'
  semester: 'ganjil' | 'genap' | string;
}

export type EntryCefrLevel = 'none' | 'A1' | 'A2' | 'B1' | 'B2';

export interface LearningProfileForAi {
  goals: string;
  priorExperience: string;
  confidence: number;
  preferredExplanationLanguage: 'id' | 'en' | 'bilingual';
  supportStyle: 'step_by_step' | 'examples_first' | 'practice_heavy' | 'concise_summary';
  entryCefrLevel?: EntryCefrLevel;
}

/**
 * Derives a student's current semester number from their immutable cohort year (Angkatan)
 * and an academic term (e.g. '2026/2027' + 'ganjil').
 * Returns null if inputs are invalid.
 */
export function deriveStudentSemester(
  cohortYear: number | null | undefined,
  term: AcademicTermRef | null | undefined
): number | null {
  if (!cohortYear || !Number.isInteger(cohortYear) || cohortYear < 1990 || cohortYear > 2100) {
    return null;
  }
  if (!term || !term.academicYear) return null;
  const match = /^(\d{4})/.exec(term.academicYear.trim());
  if (!match) return null;
  const termStartYear = Number(match[1]);
  const semOffset = term.semester.toLowerCase() === 'genap' ? 2 : 1;
  return Math.max(1, (termStartYear - cohortYear) * 2 + semOffset);
}

/**
 * Infers a default 4-digit cohort year from a standard 7-digit Indonesian university NIM
 * whose first two digits encode the entry year (e.g. '2600097' -> 2026).
 * Returns null if the NIM does not match or falls outside plausible bounds.
 */
export function inferCohortYearFromNim(nim: string | null | undefined): number | null {
  if (!nim) return null;
  const clean = nim.trim();
  const match = /^(\d{2})\d{5,8}$/.exec(clean);
  if (!match) return null;
  const yy = Number(match[1]);
  const year = 2000 + yy;
  if (year < 2015 || year > 2045) return null;
  return year;
}

export function formatCohortBadge(
  cohortYear: number | null | undefined,
  term: AcademicTermRef | null | undefined,
  locale: string
): string {
  if (!cohortYear) return '';
  const sem = deriveStudentSemester(cohortYear, term);
  const isId = locale.toLowerCase().startsWith('id');
  if (sem === null) {
    return isId ? `Angkatan ${cohortYear}` : `Cohort ${cohortYear}`;
  }
  return isId
    ? `Angkatan ${cohortYear} · Semester ${sem}`
    : `Cohort ${cohortYear} · Semester ${sem}`;
}

/**
 * Builds a concise, prompt-injection-safe learner-profile directive for /api/ai/student-help.
 * Only uses structured enums and clamped numbers (free-text goals are omitted from system role
 * and kept strictly bounded).
 */
export function buildLearningProfileAiDirective(
  profile: LearningProfileForAi | null | undefined
): string {
  if (!profile) return '';
  const langMap: Record<LearningProfileForAi['preferredExplanationLanguage'], string> = {
    id: 'Explain primarily in Indonesian with German examples.',
    en: 'Explain primarily in English with German examples.',
    bilingual: 'Explain in German first with concise Indonesian/English support underneath.',
  };
  const styleMap: Record<LearningProfileForAi['supportStyle'], string> = {
    step_by_step: 'Break explanations into short numbered steps.',
    examples_first: 'Lead with 1-2 clear German examples before explaining the rule.',
    practice_heavy: 'Keep explanations brief and follow with a quick practice prompt.',
    concise_summary: 'Keep answers tight and concise (3-4 sentences max).',
  };
  const cefr = profile.entryCefrLevel && profile.entryCefrLevel !== 'none'
    ? `Self-reported German level: ${profile.entryCefrLevel}.`
    : 'Self-reported German level: beginner (A1 foundation).';
  const conf = Math.max(1, Math.min(5, Math.round(profile.confidence || 3)));
  return [
    'Student learning preferences (adapt tone and scaffolding accordingly):',
    cefr,
    `Confidence: ${conf}/5.`,
    langMap[profile.preferredExplanationLanguage] ?? langMap.id,
    styleMap[profile.supportStyle] ?? styleMap.step_by_step,
  ].join(' ');
}
