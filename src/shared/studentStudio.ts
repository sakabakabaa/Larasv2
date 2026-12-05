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

/**
 * Checks whether a student prompt likely references an active (unsubmitted) published assignment
 * so the server can automatically enforce Socratic coaching instead of giving direct answers.
 */
export function detectActiveAssignmentReference(
  prompt: string,
  unsubmittedAssignmentTitles: string[]
): { triggered: boolean; matchedTitle?: string } {
  const cleanPrompt = prompt.trim().toLowerCase();
  if (!cleanPrompt || unsubmittedAssignmentTitles.length === 0) {
    return { triggered: false };
  }

  for (const title of unsubmittedAssignmentTitles) {
    const cleanTitle = title.trim().toLowerCase();
    if (cleanTitle.length >= 4 && cleanPrompt.includes(cleanTitle)) {
      return { triggered: true, matchedTitle: title };
    }
  }

  // Also trigger Socratic mode if the student explicitly asks to solve/do their homework/tugas
  const solveIntentRe =
    /\b(kerjakan|buatkan jawaban|jawabkan|kasih jawaban|do my assignment|solve this assignment|write my essay|complete my tugas|jawaban tugas|kunci jawaban)\b/i;
  if (solveIntentRe.test(cleanPrompt)) {
    return { triggered: true };
  }

  return { triggered: false };
}
