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
  // stage 2
  'class_sessions',
  'assignments',
  'assignment_submissions',
  'attendance',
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
    label: 'RPS topics (no v2 table; only used as a fallback week label when a class session has no topic text)',
    match: (t) => t === 'topics',
  },
  {
    label: 'later stages (not part of stages 1-2)',
    match: (t) =>
      [
        'class_sessions',
        'assignments',
        'assignment_submissions',
        'attendance',
        'collaborative_tasks',
        'course_resources',
        'file_library',
        'file_versions',
        'file_extractions',
        'file_contexts',
        'context_sections',
        'context_retrievals',
        'context_suggestions',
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

const STAGE2_TABLES: Record<string, string> = {
  weeklyplan: 'class_sessions',
  assignments: 'assignments',
  submissions: 'assignment_submissions',
  attendance: 'attendance',
};

export function classifyNotImported(tableCounts: Array<{ table: string; rows: number }>, stages: readonly string[] = []): NotImportedGroup[] {
  // Stage 2 tables only count as handled when their stage runs; otherwise they are reported as not imported.
  const handled = new Set(HANDLED_TABLES);
  for (const [stage, table] of Object.entries(STAGE2_TABLES)) if (!stages.includes(stage)) handled.delete(table);
  const groups: NotImportedGroup[] = GROUPS.map((g) => ({ label: g.label, tables: [] }));
  const unclassified: NotImportedGroup = { label: 'UNCLASSIFIED tables (review the map)', tables: [] };
  for (const t of tableCounts) {
    if (handled.has(t.table) || t.table.startsWith('sqlite_') || t.rows === 0) continue;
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

/** Columns of the stage 2 tables that are not copied (no v2 field). Counted per column in the report. */
export const UNMAPPED_STAGE2: Record<string, readonly string[]> = {
  class_sessions: ['cpls', 'topics', 'notes', 'completed', 'section', 'accessDateTime', 'attendanceClosed'],
  assignments: [
    'session', 'subCpmk', 'groupInfo', 'stages', 'mode', 'shape', 'taskConfig', 'publicEnabled', 'publicMax',
    'checkEnabled', 'checkMax', 'activityType', 'parentAssignment', 'aiAssistEnabled', 'feedbackMode',
    'personalizationThreshold', 'aiPolicy', 'assessmentGroup', 'assessmentWeight', 'revisionOf', 'revisionWorkflow',
  ],
  assignment_submissions: [
    'gradedBy', 'group', 'autoScore', 'taskReview', 'transcript', 'transcriptStatus', 'transcriptError', 'transcriptFile',
    'linkedFromPublic', 'transcriptConfidence', 'revisionProvenance', 'revisionReflection',
  ],
  attendance: ['note', 'section', 'owner'],
};
