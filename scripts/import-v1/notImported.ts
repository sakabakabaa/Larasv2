// Classification of v1 tables that this importer (stage 1) does not copy. Counts only.
import type { NotImportedGroup } from './report.ts';

export const HANDLED_TABLES = new Set([
  'users',
  'courses',
  'cpl',
  'cpmk',
  'sub_cpmk',
  'assessments',
  'course_sections',
  'enrollments',
]);

const GROUPS: Array<{ label: string; match: (t: string) => boolean }> = [
  {
    label: 'PocketBase internals, auth tokens and one-time tokens (skipped by design)',
    match: (t) =>
      t.startsWith('_') ||
      ['email_verifications', 'password_resets', 'builder_import_jobs', 'builder_private_keys', 'builder_version_keys'].includes(t),
  },
  { label: 'roster (decision: used only to create accounts, not kept)', match: (t) => t === 'course_roster' || t === 'roster_audit' },
  {
    label: 'no v2 target (documented loss)',
    match: (t) =>
      [
        'ai_evaluations',
        'ai_feedback',
        'ai_feedback_items',
        'formative_reviews',
        'feedback_revisions',
        'feedback_uptake',
        'personalization_logs',
        'participation_awards',
        'student_learning_profiles',
        'student_conversation_reflections',
        'student_assistant_chats',
        'student_assistant_tool_audits',
        'assistant_conversations',
        'assistant_sessions',
        'assistant_messages',
        'assistant_tool_audits',
        'lesson_plan_revisions',
        'scheduled_ai_drafts',
        'ai_provider_codex_auth',
        'ai_codex_logins',
        'ai_provider_secrets',
        'task_answer_keys',
        'check_attempts',
      ].includes(t) ||
      t.startsWith('research_') ||
      t.startsWith('personal_practice_'),
  },
  {
    label: 'later stages (not part of stage 1)',
    match: (t) =>
      [
        'class_sessions',
        'topics',
        'collaborative_tasks',
        'course_resources',
        'file_library',
        'file_versions',
        'file_extractions',
        'file_contexts',
        'context_sections',
        'context_retrievals',
        'context_suggestions',
        'assignments',
        'assignment_submissions',
        'attendance',
        'lecturer_recommendations',
        'agent_tasks',
        'agent_task_events',
        'assistant_lesson_plans',
        'ai_providers',
        'ai_model_prefs',
        'ai_usage_events',
        'grade_releases',
        'support_threads',
        'support_messages',
        'support_events',
      ].includes(t) ||
      t.startsWith('scheduled_') ||
      t.startsWith('builder_') ||
      t.startsWith('grade_'),
  },
];

export function classifyNotImported(tableCounts: Array<{ table: string; rows: number }>): NotImportedGroup[] {
  const groups: NotImportedGroup[] = GROUPS.map((g) => ({ label: g.label, tables: [] }));
  const unclassified: NotImportedGroup = { label: 'UNCLASSIFIED tables (review the map)', tables: [] };
  for (const t of tableCounts) {
    if (HANDLED_TABLES.has(t.table) || t.table.startsWith('sqlite_') || t.rows === 0) continue;
    const idx = GROUPS.findIndex((g) => g.match(t.table));
    (idx >= 0 ? groups[idx] : unclassified).tables.push(t);
  }
  const all = [...groups, unclassified].filter((g) => g.tables.length > 0);
  return all;
}

/** Columns of handled tables that are deliberately dropped or have no v2 field. */
export const DROPPED_COLUMNS: Record<string, string[]> = {
  users: ['tokenKey', 'avatar', 'emailVisibility'],
  courses: ['rps', 'rpsFile', 'thumbnail', 'workloadNotes', 'workloadSksMatch'],
  course_sections: ['academicYear', 'semester'],
};
