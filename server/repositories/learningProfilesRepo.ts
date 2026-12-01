import crypto from 'crypto';
import { eq, inArray } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import { studentLearningProfiles } from '../db/schema.ts';
import type {
  EntryCefrLevel,
  LearningExplanationLanguage,
  LearningSupportStyle,
  StudentLearningProfile,
} from '../../src/types/lms';

const VALID_EXPLANATION_LANGS = new Set<LearningExplanationLanguage>(['id', 'en', 'bilingual']);
const VALID_CEFR_LEVELS = new Set<EntryCefrLevel>(['none', 'A1', 'A2', 'B1', 'B2']);
const VALID_SUPPORT_STYLES = new Set<LearningSupportStyle>([
  'step_by_step',
  'examples_first',
  'practice_heavy',
  'concise_summary',
]);

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
}

export function defaultLearningProfile(studentId: string): StudentLearningProfile {
  return {
    id: `slp-${studentId}`,
    studentId,
    goals: '',
    priorExperience: '',
    confidence: 3,
    preferredExplanationLanguage: 'id',
    supportStyle: 'step_by_step',
    entryCefrLevel: 'none',
    onboardingPromptedAt: null,
    sharedWithLecturer: false,
    sharedUpdatedAt: null,
  };
}

function toDto(row: typeof studentLearningProfiles.$inferSelect): StudentLearningProfile {
  return {
    id: row.id,
    studentId: row.studentId,
    goals: row.goals,
    priorExperience: row.priorExperience,
    confidence: row.confidence,
    preferredExplanationLanguage: VALID_EXPLANATION_LANGS.has(
      row.preferredExplanationLanguage as LearningExplanationLanguage
    )
      ? (row.preferredExplanationLanguage as LearningExplanationLanguage)
      : 'id',
    supportStyle: VALID_SUPPORT_STYLES.has(row.supportStyle as LearningSupportStyle)
      ? (row.supportStyle as LearningSupportStyle)
      : 'step_by_step',
    entryCefrLevel: VALID_CEFR_LEVELS.has(row.entryCefrLevel as EntryCefrLevel)
      ? (row.entryCefrLevel as EntryCefrLevel)
      : 'none',
    onboardingPromptedAt: row.onboardingPromptedAt ? row.onboardingPromptedAt.toISOString() : null,
    sharedWithLecturer: row.sharedWithLecturer,
    sharedUpdatedAt: row.sharedUpdatedAt ? row.sharedUpdatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getLearningProfileForStudent(
  studentId: string
): Promise<StudentLearningProfile> {
  const db = getDb();
  const rows = await db
    .select()
    .from(studentLearningProfiles)
    .where(eq(studentLearningProfiles.studentId, studentId))
    .limit(1);
  return rows[0] ? toDto(rows[0]) : defaultLearningProfile(studentId);
}

export async function getSharedLearningProfileForLecturer(
  studentId: string
): Promise<{ shared: boolean; profile: StudentLearningProfile | null }> {
  const db = getDb();
  const rows = await db
    .select()
    .from(studentLearningProfiles)
    .where(eq(studentLearningProfiles.studentId, studentId))
    .limit(1);
  if (!rows[0] || !rows[0].sharedWithLecturer) {
    return { shared: false, profile: null };
  }
  return { shared: true, profile: toDto(rows[0]) };
}

export async function listSharedLearningProfileStatuses(
  studentIds: string[]
): Promise<Record<string, boolean>> {
  if (studentIds.length === 0) return {};
  const db = getDb();
  const rows = await db
    .select({
      studentId: studentLearningProfiles.studentId,
      sharedWithLecturer: studentLearningProfiles.sharedWithLecturer,
    })
    .from(studentLearningProfiles)
    .where(inArray(studentLearningProfiles.studentId, studentIds));
  const map: Record<string, boolean> = {};
  for (const row of rows) {
    map[row.studentId] = Boolean(row.sharedWithLecturer);
  }
  return map;
}

export async function upsertLearningProfileForStudent(
  studentId: string,
  input: {
    id?: string;
    goals?: string;
    priorExperience?: string;
    confidence?: number;
    preferredExplanationLanguage?: LearningExplanationLanguage;
    supportStyle?: LearningSupportStyle;
    entryCefrLevel?: EntryCefrLevel;
    markOnboardingPrompted?: boolean;
    sharedWithLecturer?: boolean;
  }
): Promise<StudentLearningProfile> {
  const db = getDb();
  const existingRows = await db
    .select()
    .from(studentLearningProfiles)
    .where(eq(studentLearningProfiles.studentId, studentId))
    .limit(1);
  const existing = existingRows[0];

  const goals =
    typeof input.goals === 'string'
      ? input.goals.trim().slice(0, 1500)
      : existing?.goals ?? '';
  const priorExperience =
    typeof input.priorExperience === 'string'
      ? input.priorExperience.trim().slice(0, 1500)
      : existing?.priorExperience ?? '';
  const rawConf =
    typeof input.confidence === 'number'
      ? input.confidence
      : existing?.confidence ?? 3;
  const confidence = Math.max(1, Math.min(5, Math.round(Number.isFinite(rawConf) ? rawConf : 3)));
  const preferredExplanationLanguage: LearningExplanationLanguage =
    input.preferredExplanationLanguage &&
    VALID_EXPLANATION_LANGS.has(input.preferredExplanationLanguage)
      ? input.preferredExplanationLanguage
      : (existing?.preferredExplanationLanguage as LearningExplanationLanguage) ?? 'id';
  const supportStyle: LearningSupportStyle =
    input.supportStyle && VALID_SUPPORT_STYLES.has(input.supportStyle)
      ? input.supportStyle
      : (existing?.supportStyle as LearningSupportStyle) ?? 'step_by_step';
  const sharedWithLecturer =
    typeof input.sharedWithLecturer === 'boolean'
      ? input.sharedWithLecturer
      : existing?.sharedWithLecturer ?? false;

  const entryCefrLevel: EntryCefrLevel =
    input.entryCefrLevel && VALID_CEFR_LEVELS.has(input.entryCefrLevel)
      ? input.entryCefrLevel
      : (existing?.entryCefrLevel as EntryCefrLevel) ?? 'none';
  const now = new Date();
  const onboardingPromptedAt = input.markOnboardingPrompted
    ? now
    : existing?.onboardingPromptedAt ?? null;
  const sharingChanged = existing ? existing.sharedWithLecturer !== sharedWithLecturer : sharedWithLecturer;
  const sharedUpdatedAt = sharingChanged ? now : existing?.sharedUpdatedAt ?? null;

  if (existing) {
    const [updated] = await db
      .update(studentLearningProfiles)
      .set({
        goals,
        priorExperience,
        confidence,
        preferredExplanationLanguage,
        supportStyle,
        entryCefrLevel,
        onboardingPromptedAt,
        sharedWithLecturer,
        sharedUpdatedAt,
        updatedAt: now,
      })
      .where(eq(studentLearningProfiles.id, existing.id))
      .returning();
    return toDto(updated);
  }

  const profileId =
    input.id && input.id.trim() ? input.id.trim().slice(0, 100) : newId('slp');
  const [inserted] = await db
    .insert(studentLearningProfiles)
    .values({
      id: profileId,
      studentId,
      goals,
      priorExperience,
      confidence,
      preferredExplanationLanguage,
      supportStyle,
      entryCefrLevel,
      onboardingPromptedAt,
      sharedWithLecturer,
      sharedUpdatedAt,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return toDto(inserted);
}
