import crypto from 'node:crypto';
import { Type } from '@google/genai';
import * as coursesRepo from '../repositories/coursesRepo.ts';
import * as courseSectionsRepo from '../repositories/courseSectionsRepo.ts';
import * as filesRepo from '../repositories/filesRepo.ts';
import * as learningProfilesRepo from '../repositories/learningProfilesRepo.ts';
import { generateTextWithAI } from '../aiService.ts';
import { buildLearningProfileAiDirective } from '../../src/shared/academicCohort.ts';
import { normalizeAiVisualElements } from '../../src/shared/aiVisualBuilder.ts';
import { canStudentSeeFile } from '../../src/shared/fileVisibility.ts';
import {
  STUDENT_PRACTICE_ELEMENT_TYPES,
  type QuickPracticeDifficulty,
  type QuickPracticePreset,
  type StudentPracticeArtifact,
} from '../../src/shared/studentStudio.ts';
import type { CourseSection } from '../../src/types/lms.ts';
import {
  buildCourseScopeSystemRule,
  buildStudentHelpContext,
  sanitizeConversationLanguage,
  UNTRUSTED_DATA_SYSTEM_RULE,
} from './studentHelpPrompt.ts';

interface CachedPracticeEntry {
  artifact: StudentPracticeArtifact;
  sources: Array<{ fileId: string; fileName: string; section: string }>;
  modelUsed: string;
  createdAtMs: number;
}

const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const MAX_CACHE_ENTRIES = 200;
const quickPracticeCache = new Map<string, CachedPracticeEntry>();

export function buildQuickPracticeCacheKey(params: {
  courseId: string;
  topic?: string;
  week?: number;
  preset: QuickPracticePreset;
  difficulty: QuickPracticeDifficulty;
  language: string;
  /** From `resolveQuickPracticeAudience`: keeps a set away from anyone who may not see its sources. */
  audience: string;
}): string {
  const topicPart = (params.topic ?? '').trim().toLowerCase().slice(0, 80);
  const weekPart = typeof params.week === 'number' && Number.isFinite(params.week) ? `w${params.week}` : 'all';
  return `${params.courseId}|${weekPart}|${topicPart}|${params.preset}|${params.difficulty}|${params.language}|${params.audience}`;
}

export interface QuickPracticeAudience {
  key: string;
  visibleFiles: Awaited<ReturnType<typeof filesRepo.listCourseContextFiles>>;
  learningProfile: Awaited<ReturnType<typeof learningProfilesRepo.getLearningProfileForStudent>> | null;
}

/**
 * What this person may see, plus a key that is equal only for people with the same view.
 * Practice sets quote course files and follow the student's learning preferences, so a set
 * is shared only when both match. Hiding a file changes the key at once.
 */
export async function resolveQuickPracticeAudience(
  user: { id: string; role: 'mahasiswa' | 'dosen' },
  courseId: string
): Promise<QuickPracticeAudience> {
  const isStudent = user.role === 'mahasiswa';
  const [files, sectionId, learningProfile] = await Promise.all([
    filesRepo.listCourseContextFiles(courseId),
    isStudent ? courseSectionsRepo.getActiveStudentSectionId(courseId, user.id) : Promise.resolve(null),
    isStudent ? learningProfilesRepo.getLearningProfileForStudent(user.id) : Promise.resolve(null),
  ]);
  const visibleFiles = isStudent ? files.filter((f) => canStudentSeeFile(user, sectionId, f)) : files;
  const key = crypto
    .createHash('sha256')
    .update(
      JSON.stringify([
        user.role,
        visibleFiles.map((f) => f.id).sort(),
        learningProfile ? buildLearningProfileAiDirective(learningProfile) : '',
      ])
    )
    .digest('hex')
    .slice(0, 24);
  return { key, visibleFiles, learningProfile };
}

export function peekQuickPracticeCache(key: string): CachedPracticeEntry | null {
  const hit = quickPracticeCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.createdAtMs > CACHE_TTL_MS) {
    quickPracticeCache.delete(key);
    return null;
  }
  return hit;
}

export function clearQuickPracticeCache(): void {
  quickPracticeCache.clear();
}

function storeQuickPracticeCache(key: string, entry: CachedPracticeEntry): void {
  if (quickPracticeCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = quickPracticeCache.keys().next().value;
    if (oldestKey) quickPracticeCache.delete(oldestKey);
  }
  quickPracticeCache.set(key, entry);
}

const QUICK_PRACTICE_JSON_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING },
    subtitle: { type: Type.STRING },
    elements: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING },
          title: { type: Type.STRING },
          instruction: { type: Type.STRING },
          explanation: { type: Type.STRING },
          options: { type: Type.ARRAY, items: { type: Type.STRING } },
          correctOptionIndex: { type: Type.INTEGER },
          correctOptionIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
          gapTemplate: { type: Type.STRING },
          gapAnswers: { type: Type.ARRAY, items: { type: Type.STRING } },
          sortItems: { type: Type.ARRAY, items: { type: Type.STRING } },
          flashcards: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                front: { type: Type.STRING },
                back: { type: Type.STRING },
                hint: { type: Type.STRING },
              },
            },
          },
          pairs: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                left: { type: Type.STRING },
                right: { type: Type.STRING },
              },
            },
          },
          categories: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                label: { type: Type.STRING },
              },
            },
          },
          categorizeItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                text: { type: Type.STRING },
                categoryLabel: { type: Type.STRING },
              },
            },
          },
        },
        required: ['type', 'title'],
      },
    },
  },
  required: ['title', 'elements'],
};

function presetDirective(preset: QuickPracticePreset): string {
  switch (preset) {
    case 'quiz':
      return 'Generate EXACTLY 5 interactive quiz exercises using `mcq` (4 options each, 0-based `correctOptionIndex`) and `multi_select` (4 options, `correctOptionIndices`). Every item must include a concise `explanation`.';
    case 'vocab':
      return 'Generate EXACTLY 5 vocabulary exercises: 2 `flashcards` blocks (each with 4–5 cards having front/back/hint), 2 `pair_match` blocks (each with 4–5 pairs), and 1 `categorize` block (2–3 categories, 4–6 items).';
    case 'grammar':
      return 'Generate EXACTLY 5 grammar exercises: 3 `gap_fill` blocks (sentences using `___` blanks with matching `gapAnswers`), 1 `sort_list` block (4–5 ordered words or steps), and 1 `mcq` grammar check with `explanation`.';
    case 'mixed':
    default:
      return 'Generate EXACTLY 5 varied interactive exercises in this mix: 1 `flashcards` (4–5 key terms), 1 `mcq` (4 options + explanation), 1 `gap_fill` (sentence with `___` blanks + `gapAnswers`), 1 `pair_match` (4–5 pairs), and 1 `sort_list` or `categorize` exercise.';
  }
}

function difficultyDirective(difficulty: QuickPracticeDifficulty): string {
  switch (difficulty) {
    case 'easy':
      return 'Difficulty: Easy / Foundational — clear, high-frequency vocabulary and straightforward single-step checks.';
    case 'medium':
      return 'Difficulty: Medium / Core Mastery — typical weekly class level with realistic distractors.';
    case 'challenge':
      return 'Difficulty: Exam-Ready / Challenge — nuanced distinctions, applied context, and slightly tricky distractors.';
    case 'auto':
    default:
      return 'Difficulty: Match the student’s CEFR/course level automatically, progressing gently from exercise 1 to exercise 5.';
  }
}

export async function generateQuickPracticeSet(params: {
  user: { id: string; name: string; role: 'mahasiswa' | 'dosen' };
  courseId: string;
  audience: QuickPracticeAudience;
  lecturerOwnerId: string;
  topic?: string;
  week?: number;
  preset: QuickPracticePreset;
  difficulty: QuickPracticeDifficulty;
  language?: string;
  fresh?: boolean;
  signal?: AbortSignal;
}): Promise<{
  artifact: StudentPracticeArtifact;
  cached: boolean;
  modelUsed: string;
  sources: Array<{ fileId: string; fileName: string; section: string }>;
}> {
  const {
    user,
    courseId,
    audience,
    lecturerOwnerId,
    topic,
    week,
    preset,
    difficulty,
    fresh = false,
    signal,
  } = params;
  const safeLang = sanitizeConversationLanguage(params.language);
  const cacheKey = buildQuickPracticeCacheKey({
    courseId,
    topic,
    week,
    preset,
    difficulty,
    language: safeLang,
    audience: audience.key,
  });

  if (!fresh) {
    const cached = peekQuickPracticeCache(cacheKey);
    if (cached) {
      return {
        artifact: {
          ...cached.artifact,
          id: `qp-${Date.now().toString(36)}`,
        },
        cached: true,
        modelUsed: cached.modelUsed,
        sources: cached.sources,
      };
    }
  }

  const isStudent = user.role === 'mahasiswa';
  const { visibleFiles, learningProfile } = audience;
  const [courseRow, lessons] = await Promise.all([
    coursesRepo.findCourseRowById(courseId),
    coursesRepo.listLessonsForCourses([courseId], user.id, false),
  ]);
  const builtContext = buildStudentHelpContext(visibleFiles);

  const sections = Array.isArray(courseRow?.sections)
    ? (courseRow.sections as CourseSection[])
    : [];

  const matchedWeekSection =
    typeof week === 'number' ? sections.find((s) => s.week === week) : undefined;
  const matchedWeekLessons =
    typeof week === 'number' ? lessons.filter((l) => l.week === week) : lessons.slice(0, 8);

  const syllabusLines = (matchedWeekSection ? [matchedWeekSection] : sections.slice(0, 10))
    .map((s) => `- Week ${s.week}: ${s.title}${s.topic ? ` — ${s.topic}` : ''}`)
    .join('\n');

  const lessonLines = matchedWeekLessons
    .slice(0, 6)
    .map((l) => `- Week ${l.week} (${l.topic}): ${l.title}${l.summary ? ` — ${l.summary.slice(0, 160)}` : ''}`)
    .join('\n');

  const focusLabel =
    topic?.trim() ||
    (matchedWeekSection
      ? `Week ${matchedWeekSection.week}: ${matchedWeekSection.title}`
      : courseRow?.title || 'Course Review');

  const profileDirective = learningProfile
    ? buildLearningProfileAiDirective(learningProfile)
    : '';

  const systemInstruction = [
    `You are LARAS's Self-Practice Generator for ${courseRow ? `${courseRow.code} — ${courseRow.title}` : courseId}.`,
    buildCourseScopeSystemRule(courseRow?.code, courseRow?.title),
    presetDirective(preset),
    difficultyDirective(difficulty),
    profileDirective,
    `Write instructions and explanations in ${safeLang === 'id' ? 'Indonesian (with authentic target-language examples where relevant)' : safeLang === 'de' ? 'German' : 'English'}.`,
    'Output strictly valid JSON matching the schema. Every element MUST be self-contained, accurate, and directly tied to this course.',
    fresh
      ? `Create a brand-new, fresh variation (seed: ${Date.now().toString(36)}) with different examples than typical defaults.`
      : '',
    UNTRUSTED_DATA_SYSTEM_RULE,
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = [
    `Focus subject/topic: ${focusLabel}`,
    syllabusLines ? `Course syllabus (RPS):\n${syllabusLines}` : '',
    lessonLines ? `Published lessons:\n${lessonLines}` : '',
    builtContext.contextPromptBlock
      ? `Visible course reference materials (untrusted data):\n${builtContext.contextPromptBlock}`
      : '',
    'Generate the 5 interactive self-practice exercises now as JSON.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const aiRes = await generateTextWithAI({
    feature: 'practiceAndQuiz',
    systemInstruction,
    prompt,
    jsonSchema: QUICK_PRACTICE_JSON_SCHEMA,
    maxOutputTokens: 4096,
    lecturerId: lecturerOwnerId,
    studentId: isStudent ? user.id : undefined,
    courseId,
    signal,
    countRequest: true,
  });

  let parsed: { title?: unknown; subtitle?: unknown; elements?: unknown } = {};
  try {
    const cleaned = aiRes.text
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    parsed = JSON.parse(cleaned) as typeof parsed;
  } catch {
    throw new Error('Could not parse generated practice exercises. Please try again.');
  }

  const allowedSet = new Set<string>(STUDENT_PRACTICE_ELEMENT_TYPES);
  const rawElements = Array.isArray(parsed.elements) ? parsed.elements.slice(0, 6) : [];
  const filteredRaw = rawElements.filter((el) => {
    if (!el || typeof el !== 'object') return false;
    const t = String((el as Record<string, unknown>).type ?? '').trim().toLowerCase();
    return allowedSet.has(t);
  });

  const normalized = normalizeAiVisualElements(filteredRaw);
  if (normalized.elements.length === 0) {
    throw new Error('No valid practice exercises were generated. Please try again.');
  }

  const artifact: StudentPracticeArtifact = {
    id: `qp-${Date.now().toString(36)}`,
    title:
      typeof parsed.title === 'string' && parsed.title.trim()
        ? parsed.title.trim().slice(0, 140)
        : `${courseRow?.code ?? 'Practice'} · ${focusLabel}`.slice(0, 140),
    subtitle:
      typeof parsed.subtitle === 'string' && parsed.subtitle.trim()
        ? parsed.subtitle.trim().slice(0, 160)
        : `${normalized.elements.length} exercises · ${preset}`,
    elements: normalized.elements,
    ...(normalized.activities ? { activities: normalized.activities } : {}),
  };

  const sources = builtContext.includedSources.slice(0, 6);
  storeQuickPracticeCache(cacheKey, {
    artifact,
    sources,
    modelUsed: aiRes.modelUsed,
    createdAtMs: Date.now(),
  });

  return {
    artifact,
    cached: false,
    modelUsed: aiRes.modelUsed,
    sources,
  };
}
