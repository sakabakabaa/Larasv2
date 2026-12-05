import type { ActivityElement, ActivityElementType, ActivityMeta } from '../types/lms';
import type { AISourceRef } from '../data/api/types';

export type StudentStudioMode =
  | 'assistant'
  | 'hint'
  | 'practice'
  | 'conversation'
  | 'speaking'
  | 'writing';

export const STUDENT_STUDIO_MODES: readonly StudentStudioMode[] = [
  'assistant',
  'hint',
  'practice',
  'conversation',
  'speaking',
  'writing',
] as const;

export const STUDENT_PRACTICE_ELEMENT_TYPES: readonly ActivityElementType[] = [
  'flashcards',
  'mcq',
  'multi_select',
  'gap_fill',
  'pair_match',
  'categorize',
  'sort_list',
  'accordion',
  'explainer',
  'code_math',
  'text',
  'passage',
] as const;

export type QuickPracticePreset = 'mixed' | 'quiz' | 'vocab' | 'grammar';
export type QuickPracticeDifficulty = 'auto' | 'easy' | 'medium' | 'challenge';

export interface QuickPracticeRequest {
  courseId: string;
  topic?: string;
  week?: number;
  preset: QuickPracticePreset;
  difficulty?: QuickPracticeDifficulty;
  language?: string;
  fresh?: boolean;
}

export interface QuickPracticeResponse {
  artifact: StudentPracticeArtifact;
  cached: boolean;
  modelUsed?: string;
  usedToday?: number;
  sources: AISourceRef[];
}

export interface StudentPracticeArtifact {
  id: string;
  title: string;
  subtitle?: string;
  elements: ActivityElement[];
  activities?: ActivityMeta[];
}

export interface StudentStudioTurn {
  id: string;
  threadId: string;
  role: 'student' | 'ai';
  mode: StudentStudioMode;
  text: string;
  createdAt: string;
  modelUsed?: string;
  sources?: AISourceRef[];
  toolsUsed?: string[];
  practiceArtifacts?: StudentPracticeArtifact[];
  socraticGuardActive?: boolean;
  isError?: boolean;
}

export interface StudentStudioThreadSummary {
  id: string;
  courseId: string;
  title: string;
  mode: StudentStudioMode;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface StudentStudioThreadDetail extends StudentStudioThreadSummary {
  messages: StudentStudioTurn[];
}

export const STUDENT_TOOL_LABEL_MAP: Record<string, { id: string; en: string }> = {
  get_my_course_outline: { id: 'Ringkasan materi kelas', en: 'Course outline' },
  get_my_deadlines: { id: 'Tenggat & jadwal saya', en: 'My deadlines' },
  get_my_released_feedback: { id: 'Nilai & umpan balik', en: 'Released feedback' },
  search_course_materials: { id: 'Cari materi kelas', en: 'Course materials' },
  create_practice_artifact: { id: 'Latihan interaktif', en: 'Interactive practice' },
};

export function normalizeStudentStudioMode(raw: unknown): StudentStudioMode {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if ((STUDENT_STUDIO_MODES as readonly string[]).includes(clean)) {
      return clean as StudentStudioMode;
    }
    if (clean === 'practice_hint') return 'hint';
    if (clean === 'answer_check' || clean === 'generate_quiz' || clean === 'quiz') return 'practice';
  }
  return 'assistant';
}

export function deriveStudentThreadTitle(message: string, fallback = 'Sesi Belajar Baru'): string {
  const cleaned = message
    .replace(/^\/[a-z]+\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  return cleaned.length > 56 ? `${cleaned.slice(0, 56).trim()}…` : cleaned;
}

export interface ActiveAssignmentSignature {
  title: string;
  brief?: string;
  instructions?: string[];
  elementPrompts?: string[];
}

function normalizeForMatch(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9äöüß\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractWordShingles(normalized: string, size = 5): Set<string> {
  const words = normalized.split(' ').filter((w) => w.length >= 2);
  const shingles = new Set<string>();
  if (words.length < size) return shingles;
  for (let i = 0; i <= words.length - size; i += 1) {
    shingles.add(words.slice(i, i + size).join(' '));
  }
  return shingles;
}

/**
 * Checks whether a student prompt likely references an active (unsubmitted) published assignment
 * by title, explicit solve-intent phrasing, or pasted question/brief overlap so the server can
 * automatically enforce Socratic coaching instead of giving direct answers.
 */
export function detectActiveAssignmentReference(
  prompt: string,
  unsubmittedAssignments: Array<string | ActiveAssignmentSignature>
): { triggered: boolean; matchedTitle?: string; reason?: 'title' | 'solve_intent' | 'content_overlap' } {
  const cleanPrompt = prompt.trim().toLowerCase();
  if (!cleanPrompt || unsubmittedAssignments.length === 0) {
    return { triggered: false };
  }

  const normalizedAssignments: ActiveAssignmentSignature[] = unsubmittedAssignments.map((item) =>
    typeof item === 'string' ? { title: item } : item
  );

  // 1. Direct assignment title mention
  for (const asg of normalizedAssignments) {
    const cleanTitle = asg.title.trim().toLowerCase();
    if (cleanTitle.length >= 4 && cleanPrompt.includes(cleanTitle)) {
      return { triggered: true, matchedTitle: asg.title, reason: 'title' };
    }
  }

  // 2. Explicit solve / do-my-homework intent
  const solveIntentRe =
    /\b(kerjakan|buatkan jawaban|jawabkan|kasih jawaban|do my assignment|solve this assignment|write my essay|complete my tugas|jawaban tugas|kunci jawaban|mach meine hausaufgabe|schreib meinen aufsatz)\b/i;
  if (solveIntentRe.test(cleanPrompt)) {
    return { triggered: true, reason: 'solve_intent' };
  }

  // 3. Pasted assignment brief / instruction / Visual Builder question overlap (5-word shingles)
  const normPrompt = normalizeForMatch(prompt);
  const promptShingles = extractWordShingles(normPrompt, 5);
  if (promptShingles.size > 0) {
    for (const asg of normalizedAssignments) {
      const corpusParts = [
        asg.brief ?? '',
        ...(asg.instructions ?? []),
        ...(asg.elementPrompts ?? []),
      ].filter((p) => p && p.trim().length >= 20);

      for (const part of corpusParts) {
        const normPart = normalizeForMatch(part);
        const partShingles = extractWordShingles(normPart, 5);
        for (const shingle of partShingles) {
          if (promptShingles.has(shingle)) {
            return { triggered: true, matchedTitle: asg.title, reason: 'content_overlap' };
          }
        }
      }
    }
  }

  return { triggered: false };
}
