import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// Shared timestamp columns (timestamptz) present on every table
const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

// ==========================================
// 0. APP METADATA & IDEMPOTENCY
// ==========================================
export const appMeta = pgTable('app_meta', {
  id: text('id').primaryKey(),
  value: text('value').notNull(),
  ...timestamps,
});

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: text('id').primaryKey(),
    actorScope: text('actor_scope').notNull(),
    requestId: text('request_id').notNull(),
    method: text('method').notNull(),
    path: text('path').notNull(),
    requestHash: text('request_hash').notNull().default(''),
    statusCode: integer('status_code').notNull(),
    responseBody: jsonb('response_body').notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('idempotency_actor_request_method_path_uq').on(table.actorScope, table.requestId, table.method, table.path),
  ]
);

// ==========================================
// 1. USERS, SESSIONS & RESET TOKENS
// ==========================================
export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    role: text('role').notNull(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    nim: text('nim'),
    major: text('major'),
    year: text('year'),
    preferredName: text('preferred_name'),
    cohortYear: integer('cohort_year'),
    avatarTint: text('avatar_tint'),
    privacyNoticeVersion: text('privacy_notice_version'),
    privacyNoticeAcceptedAt: timestamp('privacy_notice_accepted_at', { withTimezone: true }),
    initials: text('initials').notNull(),
    avatarUrl: text('avatar_url'),
    avatarStoragePath: text('avatar_storage_path'),
    language: text('language').notNull().default('id'),
    passwordHash: text('password_hash'),
    passwordHashAlgo: text('password_hash_algo').notNull().default('scrypt'),
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    emailVerified: boolean('email_verified').notNull().default(false),
    recoveryEmail: text('recovery_email'),
    recoveryEmailVerified: boolean('recovery_email_verified').notNull().default(false),
    recoveryPromptDismissed: boolean('recovery_prompt_dismissed').notNull().default(false),
    welcomeTourSeen: boolean('welcome_tour_seen').notNull().default(false),
    activatedBy: text('activated_by'),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    status: text('status').notNull().default('active'),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    deactivatedBy: text('deactivated_by'),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    practiceSessionsCount: integer('practice_sessions_count').notNull().default(0),
    feedbackUptakeRate: integer('feedback_uptake_rate').notNull().default(100),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('users_email_lower_uq').on(sql`lower(${table.email})`),
    uniqueIndex('users_nim_lower_uq')
      .on(sql`lower(${table.nim})`)
      .where(sql`${table.nim} IS NOT NULL`),
    check('users_role_check', sql`${table.role} IN ('admin', 'dosen', 'mahasiswa')`),
    check('users_status_check', sql`${table.status} IN ('active', 'deactivated')`),
    check('users_language_check', sql`${table.language} IN ('id', 'en', 'de')`),
    check(
      'users_password_hash_algo_check',
      sql`${table.passwordHashAlgo} IN ('scrypt', 'bcrypt')`
    ),
  ]
);

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(), // stable session record ID
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash'), // SHA-256 hex of active session token
    previousTokenHash: text('previous_token_hash'), // SHA-256 hex during brief rotation grace
    previousTokenGraceUntil: timestamp('previous_token_grace_until', { withTimezone: true }),
    lastRenewedAt: timestamp('last_renewed_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    impersonatingUserId: text('impersonating_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    impersonationMode: text('impersonation_mode'),
    impersonationReason: text('impersonation_reason'),
    impersonationTicketRef: text('impersonation_ticket_ref'),
    impersonationStartedAt: timestamp('impersonation_started_at', { withTimezone: true }),
    impersonationExpiresAt: timestamp('impersonation_expires_at', { withTimezone: true }),
    stepUpVerifiedAt: timestamp('step_up_verified_at', { withTimezone: true }),
    // Legacy `persistent` column (migration 0036) defaults to true in DB and is no longer written or read.
    ...timestamps,
  },
  (table) => [
    index('sessions_user_id_idx').on(table.userId),
    index('sessions_impersonating_user_id_idx').on(table.impersonatingUserId),
    uniqueIndex('sessions_token_hash_uq')
      .on(table.tokenHash)
      .where(sql`${table.tokenHash} IS NOT NULL`),
    index('sessions_prev_token_hash_idx').on(table.previousTokenHash),
    check(
      'sessions_impersonation_mode_check',
      sql`${table.impersonationMode} IS NULL OR ${table.impersonationMode} IN ('view', 'full')`
    ),
  ]
);

export const credentialChangeNotices = pgTable(
  'credential_change_notices',
  {
    id: text('id').primaryKey(),
    targetUserId: text('target_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    actedByAdminId: text('acted_by_admin_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    actedByAdminName: text('acted_by_admin_name'),
    changeKind: text('change_kind').notNull(),
    revertTokenHash: text('revert_token_hash').notNull(),
    previousEmail: text('previous_email'),
    previousEmailVerified: boolean('previous_email_verified'),
    previousRecoveryEmail: text('previous_recovery_email'),
    previousRecoveryEmailVerified: boolean('previous_recovery_email_verified'),
    previousPasswordHash: text('previous_password_hash'),
    previousPasswordHashAlgo: text('previous_password_hash_algo'),
    previousStatus: text('previous_status'),
    reason: text('reason'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index('credential_change_notices_target_user_idx').on(table.targetUserId),
    uniqueIndex('credential_change_notices_token_hash_uq').on(table.revertTokenHash),
    check(
      'credential_change_notices_kind_check',
      sql`${table.changeKind} IN ('email', 'password', 'recovery_email', 'recovery_reset', 'deactivate')`
    ),
  ]
);

export const resetTokens = pgTable(
  'reset_tokens',
  {
    id: text('id').primaryKey(), // internal record id (never the raw token)
    tokenHash: text('token_hash'), // SHA-256 hex of single-use reset token
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    oneTimeByLecturer: boolean('one_time_by_lecturer').notNull().default(false),
    issuedBy: text('issued_by'),
    used: boolean('used').notNull().default(false),
    usedAt: timestamp('used_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index('reset_tokens_user_id_idx').on(table.userId),
    uniqueIndex('reset_tokens_token_hash_uq')
      .on(table.tokenHash)
      .where(sql`${table.tokenHash} IS NOT NULL`),
  ]
);

export const emailVerificationTokens = pgTable(
  'email_verification_tokens',
  {
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    purpose: text('purpose').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    used: boolean('used').notNull().default(false),
    usedAt: timestamp('used_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index('email_verification_user_idx').on(table.userId),
    uniqueIndex('email_verification_token_hash_uq').on(table.tokenHash),
    check(
      'email_verification_purpose_check',
      sql`${table.purpose} IN ('recovery_email', 'primary_email')`
    ),
  ]
);

// ==========================================
// 1b. ACADEMIC CALENDAR (TERMS & EVENTS)
// ==========================================
export const academicTerms = pgTable(
  'academic_terms',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    academicYear: text('academic_year').notNull(),
    semester: text('semester').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    teachingWeeks: integer('teaching_weeks').notNull().default(16),
    isCurrent: boolean('is_current').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('academic_terms_year_semester_uq').on(table.academicYear, table.semester),
    uniqueIndex('academic_terms_single_current_uq')
      .on(table.isCurrent)
      .where(sql`${table.isCurrent} = true`),
    check('academic_terms_semester_check', sql`${table.semester} IN ('ganjil', 'genap')`),
    check(
      'academic_terms_weeks_check',
      sql`${table.teachingWeeks} >= 1 AND ${table.teachingWeeks} <= 24`
    ),
  ]
);

export const academicCalendarEvents = pgTable(
  'academic_calendar_events',
  {
    id: text('id').primaryKey(),
    termId: text('term_id').references(() => academicTerms.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date'),
    category: text('category').notNull(),
    examKind: text('exam_kind'),
    blocksTeaching: boolean('blocks_teaching').notNull().default(false),
    sourceLabel: text('source_label'),
    sourceUrl: text('source_url'),
    note: text('note'),
    ...timestamps,
  },
  (table) => [
    index('academic_calendar_events_term_id_idx').on(table.termId),
    index('academic_calendar_events_start_date_idx').on(table.startDate),
    check(
      'academic_calendar_events_category_check',
      sql`${table.category} IN ('national_holiday', 'collective_leave', 'term_marker', 'exam_period', 'registration', 'graduation', 'other')`
    ),
    check(
      'academic_calendar_events_exam_kind_check',
      sql`${table.examKind} IS NULL OR ${table.examKind} IN ('uts', 'uas')`
    ),
  ]
);

// ==========================================
// 2. COURSES, ENROLLMENTS, LESSONS & EXAMS
// ==========================================
export const courses = pgTable(
  'courses',
  {
    id: text('id').primaryKey(),
    lecturerId: text('lecturer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    termId: text('term_id').references(() => academicTerms.id, { onDelete: 'set null' }),
    code: text('code').notNull(),
    title: text('title').notNull(),
    instructor: text('instructor').notNull(),
    semester: text('semester').notNull(),
    curriculumSemester: integer('curriculum_semester'),
    accentColor: text('accent_color').notNull().default('#3730A3'),
    coverImage: text('cover_image').notNull(),
    coverImageStoragePath: text('cover_image_storage_path'),
    scheduleLabel: text('schedule_label').notNull(),
    nextClassLabel: text('next_class_label').notNull(),
    meeting: jsonb('meeting').notNull(),
    weights: jsonb('weights').notNull(),
    cplOutcomes: jsonb('cpl_outcomes').notNull(),
    cpmkOutcomes: jsonb('cpmk_outcomes').notNull(),
    subCpmkOutcomes: jsonb('sub_cpmk_outcomes').notNull().default([]),
    sections: jsonb('sections').notNull(),
    assessmentComponents: jsonb('assessment_components').notNull().default([]),
    /** No longer read: a missing score always counts as 0. Kept so an older version still runs on this database. */
    emptyCellMode: text('empty_cell_mode', { enum: ['skip', 'zero'] }).notNull().default('skip'),
    courseDetails: jsonb('course_details').notNull().default({}),
    studentAILimits: jsonb('student_ai_limits').notNull(),
    selfEnrollMode: text('self_enroll_mode').notNull().default('closed'),
    enrollCode: text('enroll_code'),
    enrollClosesAt: timestamp('enroll_closes_at', { withTimezone: true }),
    studentsChooseClass: boolean('students_choose_class').notNull().default(false),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index('courses_lecturer_id_idx').on(table.lecturerId),
    index('courses_term_id_idx').on(table.termId),
    check('courses_empty_cell_mode_check', sql`${table.emptyCellMode} IN ('skip', 'zero')`),
    check(
      'courses_curriculum_semester_check',
      sql`${table.curriculumSemester} IS NULL OR (${table.curriculumSemester} >= 1 AND ${table.curriculumSemester} <= 8)`
    ),
  ]
);

// Class sections (A/B) of one course. Distinct from courses.sections (RPS weeks, jsonb).
export const courseSections = pgTable(
  'course_sections',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    capacity: integer('capacity'),
    scheduleNote: text('schedule_note'),
    meeting: jsonb('meeting'),
    /** True once the class has its own grade book columns. */
    gradebookReady: boolean('gradebook_ready').notNull().default(false),
    /** Grade weights of this class; null = same as the course (RPS). */
    assessmentComponents: jsonb('assessment_components'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('course_sections_course_name_uq').on(table.courseId, sql`lower(${table.name})`),
    index('course_sections_course_id_idx').on(table.courseId),
  ]
);

export const enrollments = pgTable(
  'enrollments',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('active'),
    sectionId: text('section_id').references(() => courseSections.id, { onDelete: 'set null' }),
    enrolledAt: timestamp('enrolled_at', { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('enrollments_course_student_uq').on(table.courseId, table.studentId),
    index('enrollments_student_id_idx').on(table.studentId),
    index('enrollments_section_id_idx').on(table.sectionId),
    check('enrollments_status_check', sql`${table.status} IN ('active', 'dropped')`),
  ]
);

export const courseExams = pgTable(
  'course_exams',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    date: text('exam_date').notNull(),
    time: text('exam_time').notNull(),
    room: text('room').notNull(),
    ...timestamps,
  },
  (table) => [index('course_exams_course_id_idx').on(table.courseId)]
);

export const personalCalendarEvents = pgTable(
  'personal_calendar_events',
  {
    id: text('id').primaryKey(),
    ownerUserId: text('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    courseId: text('course_id').references(() => courses.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    category: text('category').notNull().default('study'),
    eventDate: text('event_date').notNull(),
    startTime: text('start_time').notNull(),
    endTime: text('end_time').notNull(),
    allDay: boolean('all_day').notNull().default(false),
    location: text('location').notNull().default(''),
    notes: text('notes').notNull().default(''),
    completed: boolean('completed').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index('personal_calendar_events_owner_idx').on(table.ownerUserId),
    index('personal_calendar_events_owner_date_idx').on(table.ownerUserId, table.eventDate),
    check(
      'personal_calendar_events_category_check',
      sql`${table.category} IN ('study', 'reminder', 'meeting')`
    ),
  ]
);

export const lessons = pgTable(
  'lessons',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    week: integer('week').notNull().default(1),
    topic: text('topic').notNull(),
    title: text('title').notNull(),
    type: text('type').notNull().default('reading'),
    duration: text('duration').notNull(),
    summary: text('summary').notNull(),
    contentBlocks: jsonb('content_blocks').notNull(),
    slides: jsonb('slides'),
    videoDuration: text('video_duration'),
    videoTranscript: text('video_transcript'),
    attachments: jsonb('attachments').notNull(),
    baseCompletedCount: integer('base_completed_count').notNull().default(0),
    elements: jsonb('elements'),
    activities: jsonb('activities'),
    versions: jsonb('versions'),
    objectives: jsonb('objectives').notNull().default(sql`'[]'::jsonb`),
    lecturerNotes: text('lecturer_notes').notNull().default(''),
    outcomeCodes: jsonb('outcome_codes').notNull().default(sql`'[]'::jsonb`),
    ...timestamps,
  },
  (table) => [
    index('lessons_course_id_idx').on(table.courseId),
    check('lessons_type_check', sql`${table.type} IN ('reading', 'slides', 'video', 'lab')`),
  ]
);

export const lessonCompletions = pgTable(
  'lesson_completions',
  {
    id: text('id').primaryKey(),
    lessonId: text('lesson_id')
      .notNull()
      .references(() => lessons.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (table) => [uniqueIndex('lesson_completions_lesson_student_uq').on(table.lessonId, table.studentId)]
);

// ==========================================
// 3. ATTENDANCE & LIVE CLASS SESSIONS
// ==========================================
export const attendanceSessions = pgTable(
  'attendance_sessions',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    date: text('session_date').notNull(),
    sectionId: text('section_id').references(() => courseSections.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('attendance_sessions_course_id_idx').on(table.courseId),
    index('attendance_sessions_section_id_idx').on(table.sectionId),
  ]
);

export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => attendanceSessions.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('present'),
    note: text('note'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('attendance_records_session_student_uq').on(table.sessionId, table.studentId),
    check(
      'attendance_records_status_check',
      sql`${table.status} IN ('present', 'late', 'absent', 'excused')`
    ),
  ]
);

export const liveSessions = pgTable(
  'live_sessions',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    scheduledDate: text('scheduled_date').notNull(),
    startTime: text('start_time').notNull(),
    rpsWeek: integer('rps_week'),
    durationMinutes: integer('duration_minutes').notNull().default(60),
    joinWindowLabel: text('join_window_label').notNull(),
    joinWindowOpen: boolean('join_window_open').notNull().default(false),
    joinUntil: timestamp('join_until', { withTimezone: true }).notNull().defaultNow(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull().defaultNow(),
    status: text('status').notNull().default('draft'),
    sectionId: text('section_id').references(() => courseSections.id, { onDelete: 'set null' }),
    resultsReleasedAt: timestamp('results_released_at', { withTimezone: true }),
    elements: jsonb('elements').notNull(),
    activities: jsonb('activities'),
    versions: jsonb('versions').notNull(),
    ...timestamps,
  },
  (table) => [
    index('live_sessions_course_id_idx').on(table.courseId),
    index('live_sessions_section_id_idx').on(table.sectionId),
    check(
      'live_sessions_status_check',
      sql`${table.status} IN ('draft', 'scheduled', 'live', 'completed', 'cancelled')`
    ),
    check(
      'live_sessions_duration_check',
      sql`${table.durationMinutes} >= 15 AND ${table.durationMinutes} <= 240`
    ),
  ]
);

export const liveAttempts = pgTable(
  'live_attempts',
  {
    id: text('id').primaryKey(),
    sessionId: text('session_id')
      .notNull()
      .references(() => liveSessions.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    checkedInAt: text('checked_in_at').notNull(),
    submittedAt: text('submitted_at'),
    lastSavedAt: text('last_saved_at').notNull(),
    answers: jsonb('answers').notNull(),
    revision: integer('revision').notNull().default(0),
    feedback: text('feedback'),
    // The part of `feedback` that AI wrote (lecturer-only).
    aiFeedback: text('ai_feedback'),
    score: integer('score'),
    answerOverrides: jsonb('answer_overrides').$type<Record<string, 'correct' | 'wrong'> | null>(),
    annotations: jsonb('annotations'),
    aiDraft: jsonb('ai_draft'),
    gradedAt: timestamp('graded_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [uniqueIndex('live_attempts_session_student_uq').on(table.sessionId, table.studentId)]
);

// ==========================================
// 4. ASSIGNMENTS, SUBMISSIONS & GRADES
// ==========================================
export const assignments = pgTable(
  'assignments',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    category: text('category').notNull(),
    dueDate: text('due_date').notNull(),
    dueTime: text('due_time').notNull(),
    points: integer('points').notNull(),
    allowedAttempts: integer('allowed_attempts').notNull().default(2),
    publicToken: text('public_token').notNull(),
    published: boolean('published').notNull().default(true),
    brief: text('brief').notNull(),
    instructions: jsonb('instructions').notNull(),
    rubric: jsonb('rubric').notNull(),
    attachments: jsonb('attachments').notNull(),
    commonErrors: jsonb('common_errors').notNull(),
    elements: jsonb('elements'),
    activities: jsonb('activities'),
    versions: jsonb('versions'),
    // Set when an assignment was folded into another (for example a Textkorrektur merged into its Textproduktion as a revision). Archived assignments and their submissions are hidden everywhere.
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    // The one class this task is for; NULL = every class. No cascade or set null: see migration 0049.
    sectionId: text('section_id').references(() => courseSections.id),
    ...timestamps,
  },
  (table) => [
    index('assignments_course_id_idx').on(table.courseId),
    index('assignments_section_id_idx').on(table.sectionId),
    uniqueIndex('assignments_public_token_uq').on(table.publicToken),
    check(
      'assignments_category_check',
      sql`${table.category} IN ('Assignments', 'Quizzes', 'Midterm', 'Final', 'Labs', 'Essays')`
    ),
  ]
);

export const assignmentReminders = pgTable(
  'assignment_reminders',
  {
    id: text('id').primaryKey(),
    assignmentId: text('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sentById: text('sent_by_id').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('assignment_reminders_asg_student_uq').on(table.assignmentId, table.studentId),
  ]
);

export const submissions = pgTable(
  'submissions',
  {
    id: text('id').primaryKey(),
    assignmentId: text('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('not_started'),
    submittedAt: text('submitted_at'),
    submissionMode: text('submission_mode'),
    textResponse: text('text_response'),
    attachmentName: text('attachment_name'),
    attachmentStoragePath: text('attachment_storage_path'),
    attachmentText: text('attachment_text'),
    linkUrl: text('link_url'),
    audioDurationSec: integer('audio_duration_sec'),
    elementAnswers: jsonb('element_answers'),
    draftAnswers: jsonb('draft_answers'),
    draftSavedAt: timestamp('draft_saved_at', { withTimezone: true }),
    revisions: jsonb('revisions').notNull(),
    score: integer('score'),
    overrideScore: integer('override_score'),
    overrideReason: text('override_reason'),
    rubricScores: jsonb('rubric_scores'),
    annotations: jsonb('annotations').notNull(),
    feedback: text('feedback'),
    gradedAt: text('graded_at'),
    released: boolean('released').notNull().default(false),
    releasedAt: timestamp('released_at', { withTimezone: true }),
    releasedAtLabel: text('released_at_label'),
    isLate: boolean('is_late').notNull().default(false),
    aiDraft: jsonb('ai_draft'),
    previousGradeSnapshot: jsonb('previous_grade_snapshot'),
    // Revision rounds: lecturer requests (one extra attempt each) and the extra attempts granted.
    revisionRequests: jsonb('revision_requests').notNull().default(sql`'[]'::jsonb`),
    extraAttempts: integer('extra_attempts').notNull().default(0),
    feedbackReadAt: text('feedback_read_at'),
    feedbackActedOn: boolean('feedback_acted_on').notNull().default(false),
    // True when the grade and feedback came from AI (for example imported Gemini grading) and the
    // lecturer has not edited them since.
    gradedByAi: boolean('graded_by_ai').notNull().default(false),
    // The part of `feedback` that AI wrote. Students get the feedback without it,
    // unless the lecturer explicitly shows it to them.
    aiFeedback: text('ai_feedback'),
    aiFeedbackShown: boolean('ai_feedback_shown').notNull().default(false),
    lastActedByAdminId: text('last_acted_by_admin_id'),
    lastActedByAdminName: text('last_acted_by_admin_name'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('submissions_assignment_student_uq').on(table.assignmentId, table.studentId),
    index('submissions_course_id_idx').on(table.courseId),
    index('submissions_student_id_idx').on(table.studentId),
    check(
      'submissions_status_check',
      sql`${table.status} IN ('not_started', 'missing', 'submitted', 'graded')`
    ),
    check(
      'submissions_mode_check',
      sql`${table.submissionMode} IS NULL OR ${table.submissionMode} IN ('typed', 'file', 'audio', 'paper_scan')`
    ),
  ]
);

export const gradeReleases = pgTable(
  'grade_releases',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    assignmentId: text('assignment_id').references(() => assignments.id, { onDelete: 'set null' }),
    assignmentTitle: text('assignment_title').notNull(),
    count: integer('released_count').notNull(),
    releasedById: text('released_by_id').references(() => users.id, { onDelete: 'set null' }),
    releasedBy: text('released_by_name').notNull(),
    releasedAtLabel: text('released_at_label').notNull(),
    releasedAt: timestamp('released_at', { withTimezone: true }).notNull().defaultNow(),
    action: text('action').notNull().default('publish'),
    details: text('details'),
    actedByAdminId: text('acted_by_admin_id'),
    actedByAdminName: text('acted_by_admin_name'),
    ...timestamps,
  },
  (table) => [index('grade_releases_course_id_idx').on(table.courseId)]
);

export const gradebookColumns = pgTable(
  'gradebook_columns',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    /** Class this column belongs to; null = the book of students without a class. FK is deferrable (see 0048). */
    sectionId: text('section_id').references(() => courseSections.id),
    /** Column this one was copied from, so the same exam can be matched between classes. */
    originId: text('origin_id'),
    sourceType: text('source_type').notNull(),
    sourceId: text('source_id'),
    title: text('title').notNull(),
    componentCode: text('component_code'),
    kind: text('kind').notNull().default('manual'),
    weight: real('weight'),
    maxPoints: real('max_points').notNull().default(100),
    bonusMax: real('bonus_max').notNull().default(0),
    attendanceCredit: real('attendance_credit').notNull().default(0),
    sortOrder: integer('sort_order').notNull().default(0),
    published: boolean('published').notNull().default(false),
    locked: boolean('locked').notNull().default(false),
    includeInTotal: boolean('include_in_total').notNull().default(true),
    dueDate: text('due_date'),
    ...timestamps,
  },
  (table) => [
    index('gradebook_columns_course_id_idx').on(table.courseId),
    uniqueIndex('gradebook_columns_course_source_uq')
      .on(table.courseId, table.sourceType, table.sourceId)
      .where(sql`${table.sectionId} IS NULL`),
    uniqueIndex('gradebook_columns_section_source_uq')
      .on(table.sectionId, table.sourceType, table.sourceId)
      .where(sql`${table.sectionId} IS NOT NULL`),
    check(
      'gradebook_columns_source_type_check',
      sql`${table.sourceType} IN ('assignment', 'live_session', 'attendance', 'manual')`
    ),
    check(
      'gradebook_columns_kind_check',
      sql`${table.kind} IN ('assignment', 'quiz', 'exam', 'participation', 'attendance', 'bonus', 'manual')`
    ),
    check('gradebook_columns_max_points_check', sql`${table.maxPoints} > 0`),
    check('gradebook_columns_bonus_max_check', sql`${table.bonusMax} >= 0`),
    check('gradebook_columns_attendance_credit_check', sql`${table.attendanceCredit} >= 0`),
  ]
);

export const gradebookEntries = pgTable(
  'gradebook_entries',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    columnId: text('column_id')
      .notNull()
      .references(() => gradebookColumns.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    score: real('score'),
    status: text('status').notNull().default('normal'),
    note: text('note'),
    updatedById: text('updated_by_id').references(() => users.id, { onDelete: 'set null' }),
    updatedByName: text('updated_by_name'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('gradebook_entries_column_student_uq').on(table.columnId, table.studentId),
    index('gradebook_entries_course_id_idx').on(table.courseId),
    index('gradebook_entries_student_id_idx').on(table.studentId),
    check(
      'gradebook_entries_status_check',
      sql`${table.status} IN ('normal', 'missing', 'excused')`
    ),
  ]
);

export const gradebookChangeSets = pgTable(
  'gradebook_change_sets',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    reason: text('reason').notNull().default(''),
    status: text('status').notNull().default('pending_approval'),
    items: jsonb('items').notNull().default(sql`'[]'::jsonb`),
    createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdByName: text('created_by_name').notNull().default(''),
    reviewedById: text('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
    reviewedByName: text('reviewed_by_name'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    appliedAt: timestamp('applied_at', { withTimezone: true }),
    revertedAt: timestamp('reverted_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index('gradebook_change_sets_course_id_idx').on(table.courseId),
    index('gradebook_change_sets_status_idx').on(table.status),
    check(
      'gradebook_change_sets_status_check',
      sql`${table.status} IN ('draft', 'pending_approval', 'applied', 'reverted', 'rejected')`
    ),
  ]
);

/** What an AI helper action changed, kept for one hour so the lecturer can take it back. */
export const aiUndos = pgTable(
  'ai_undos',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    actorId: text('actor_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    data: jsonb('data').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ai_undos_course_id_idx').on(table.courseId),
    index('ai_undos_actor_id_idx').on(table.actorId),
    index('ai_undos_expires_at_idx').on(table.expiresAt),
  ]
);

export const gradebookEvents = pgTable(
  'gradebook_events',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    changeSetId: text('change_set_id').references(() => gradebookChangeSets.id, {
      onDelete: 'set null',
    }),
    eventType: text('event_type').notNull(),
    actorId: text('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorName: text('actor_name').notNull().default(''),
    actorRole: text('actor_role').notNull().default('dosen'),
    summary: text('summary').notNull(),
    metadata: jsonb('metadata').notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('gradebook_events_course_id_idx').on(table.courseId),
    index('gradebook_events_created_at_idx').on(table.createdAt),
  ]
);

// ==========================================
// 5. FILES & FOLDERS (SUPABASE STORAGE METADATA)
// ==========================================
export const courseFolders = pgTable(
  'course_folders',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    parentId: text('parent_id'),
    name: text('name').notNull(),
    createdAtLabel: text('created_at_label').notNull(),
    starred: boolean('starred').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index('course_folders_course_id_idx').on(table.courseId),
    index('course_folders_parent_id_idx').on(table.parentId),
  ]
);

export const courseFiles = pgTable(
  'course_files',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    folderId: text('folder_id').references(() => courseFolders.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    kind: text('kind').notNull().default('doc'),
    size: text('size_label').notNull(),
    sizeBytes: integer('size_bytes').notNull().default(0),
    mimeType: text('mime_type').notNull().default('application/octet-stream'),
    storagePath: text('storage_path'),
    checksumSha256: text('checksum_sha256'),
    uploadedAt: text('uploaded_at_label').notNull(),
    uploadedById: text('uploaded_by_id').references(() => users.id, { onDelete: 'set null' }),
    uploadedByName: text('uploaded_by_name'),
    visibility: text('visibility').notNull().default('all'),
    visibleSectionIds: jsonb('visible_section_ids').notNull().default(sql`'[]'::jsonb`),
    extractedText: text('extracted_text').notNull().default(''),
    attachedToAI: boolean('attached_to_ai').notNull().default(false),
    aiSuggestions: text('ai_suggestions'),
    starred: boolean('starred').notNull().default(false),
    tags: jsonb('tags').notNull(),
    trashed: boolean('trashed').notNull().default(false),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    versions: jsonb('versions').notNull(),
    ...timestamps,
  },
  (table) => [
    index('course_files_course_id_idx').on(table.courseId),
    index('course_files_folder_id_idx').on(table.folderId),
    check(
      'course_files_kind_check',
      sql`${table.kind} IN ('pdf', 'doc', 'slides', 'dataset', 'image', 'audio')`
    ),
    check(
      'course_files_visibility_check',
      sql`${table.visibility} IN ('all', 'sections', 'activities_only', 'lecturer_only')`
    ),
  ]
);

export const courseFolderSnapshots = pgTable(
  'course_folder_snapshots',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    folderId: text('folder_id').references(() => courseFolders.id, { onDelete: 'set null' }),
    label: text('label').notNull(),
    fileCount: integer('file_count').notNull().default(0),
    manifest: jsonb('manifest').notNull(),
    createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdByName: text('created_by_name').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('course_folder_snapshots_course_folder_idx').on(table.courseId, table.folderId),
  ]
);

// ==========================================
// 6. ANNOUNCEMENTS, Q&A, RECOMMENDATIONS & AGENT TASKS
// ==========================================
export const announcements = pgTable(
  'announcements',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    author: text('author_name').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    postedAt: text('posted_at_label').notNull(),
    ...timestamps,
  },
  (table) => [index('announcements_course_id_idx').on(table.courseId)]
);

export const announcementReads = pgTable(
  'announcement_reads',
  {
    id: text('id').primaryKey(),
    announcementId: text('announcement_id')
      .notNull()
      .references(() => announcements.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (table) => [uniqueIndex('announcement_reads_ann_user_uq').on(table.announcementId, table.userId)]
);

export const qaPosts = pgTable(
  'qa_posts',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    lessonId: text('lesson_id').references(() => lessons.id, { onDelete: 'set null' }),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    authorName: text('author_name').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    postedAt: text('posted_at_label').notNull(),
    ...timestamps,
  },
  (table) => [index('qa_posts_course_id_idx').on(table.courseId)]
);

export const qaReplies = pgTable(
  'qa_replies',
  {
    id: text('id').primaryKey(),
    postId: text('post_id')
      .notNull()
      .references(() => qaPosts.id, { onDelete: 'cascade' }),
    authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
    authorName: text('author_name').notNull(),
    authorRole: text('author_role').notNull(),
    body: text('body').notNull(),
    postedAt: text('posted_at_label').notNull(),
    verifiedByInstructor: boolean('verified_by_instructor').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index('qa_replies_post_id_idx').on(table.postId),
    check('qa_replies_role_check', sql`${table.authorRole} IN ('dosen', 'mahasiswa')`),
  ]
);

export const aiRecommendations = pgTable(
  'ai_recommendations',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    detail: text('detail').notNull(),
    status: text('status').notNull().default('pending'),
    ...timestamps,
  },
  (table) => [
    index('ai_recommendations_course_id_idx').on(table.courseId),
    check(
      'ai_recommendations_kind_check',
      sql`${table.kind} IN ('student_support', 'topic_revision', 'grading_alert')`
    ),
    check(
      'ai_recommendations_status_check',
      sql`${table.status} IN ('pending', 'approved', 'dismissed')`
    ),
  ]
);

export const agentTasks = pgTable(
  'agent_tasks',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    status: text('status').notNull().default('running'),
    progressPct: integer('progress_pct').notNull().default(0),
    summary: text('summary').notNull(),
    createdAtLabel: text('created_at_label').notNull(),
    ...timestamps,
  },
  (table) => [
    index('agent_tasks_course_id_idx').on(table.courseId),
    check(
      'agent_tasks_status_check',
      sql`${table.status} IN ('running', 'awaiting_approval', 'approved', 'discarded')`
    ),
  ]
);

// ==========================================
// 7. LIVE CHAT & GUEST SUPPORT
// ==========================================
export const chatThreads = pgTable(
  'chat_threads',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    title: text('title').notNull(),
    subtitle: text('subtitle'),
    courseId: text('course_id').references(() => courses.id, { onDelete: 'set null' }),
    courseCode: text('course_code'),
    studentId: text('student_id').references(() => users.id, { onDelete: 'set null' }),
    studentNim: text('student_nim'),
    participantIds: jsonb('participant_ids').notNull(),
    updatedAtLabel: text('updated_at_label').notNull(),
    updatedAtMs: bigint('updated_at_ms', { mode: 'number' }).notNull(),
    unreadByGuest: integer('unread_by_guest').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    index('chat_threads_updated_ms_idx').on(table.updatedAtMs),
    index('chat_threads_student_id_idx').on(table.studentId),
    check('chat_threads_kind_check', sql`${table.kind} IN ('course', 'dm', 'guest')`),
  ]
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: text('id').primaryKey(),
    threadId: text('thread_id')
      .notNull()
      .references(() => chatThreads.id, { onDelete: 'cascade' }),
    senderId: text('sender_id').notNull(),
    senderName: text('sender_name').notNull(),
    senderRole: text('sender_role').notNull(),
    body: text('body').notNull(),
    attachment: jsonb('attachment'),
    reactions: jsonb('reactions').$type<Record<string, string[]>>().notNull().default({}),
    createdAtLabel: text('created_at_label').notNull(),
    actedByAdminId: text('acted_by_admin_id'),
    actedByAdminName: text('acted_by_admin_name'),
    ...timestamps,
  },
  (table) => [
    index('chat_messages_thread_id_idx').on(table.threadId),
    check(
      'chat_messages_sender_role_check',
      sql`${table.senderRole} IN ('dosen', 'mahasiswa', 'guest')`
    ),
  ]
);

export const chatThreadReads = pgTable(
  'chat_thread_reads',
  {
    id: text('id').primaryKey(),
    threadId: text('thread_id')
      .notNull()
      .references(() => chatThreads.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    unreadCount: integer('unread_count').notNull().default(0),
    lastReadAtMs: bigint('last_read_at_ms', { mode: 'number' }).notNull().default(0),
    ...timestamps,
  },
  (table) => [uniqueIndex('chat_thread_reads_thread_user_uq').on(table.threadId, table.userId)]
);

export const guestSupportThreads = pgTable('guest_support_threads', {
  id: text('id').primaryKey(),
  ref: text('ref').notNull().unique(),
  tokenHash: text('token_hash'),
  nimHash: text('nim_hash'),
  ipHash: text('ip_hash'),
  studentId: text('student_id').references(() => users.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('open'),
  verifiedBy: text('verified_by'),
  source: text('source').notNull().default('guest'),
  pipelineStatus: text('pipeline_status').notNull().default('baru'),
  assigneeId: text('assignee_id').references(() => users.id, { onDelete: 'set null' }),
  category: text('category'),
  subject: text('subject'),
  priority: text('priority').notNull().default('normal'),
  slaDueAt: timestamp('sla_due_at', { withTimezone: true }),
  firstResponseAt: timestamp('first_response_at', { withTimezone: true }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  linkedUserId: text('linked_user_id').references(() => users.id, { onDelete: 'set null' }),
  linkedByAdminId: text('linked_by_admin_id').references(() => users.id, { onDelete: 'set null' }),
  ...timestamps,
}, (table) => [
  index('guest_support_threads_student_id_idx').on(table.studentId),
  index('guest_support_threads_nim_hash_idx').on(table.nimHash),
  index('guest_support_threads_pipeline_status_idx').on(table.pipelineStatus),
  index('guest_support_threads_assignee_id_idx').on(table.assigneeId),
  index('guest_support_threads_linked_user_id_idx').on(table.linkedUserId),
  index('guest_support_threads_source_idx').on(table.source),
  index('guest_support_threads_sla_due_at_idx').on(table.slaDueAt),
  check('guest_support_threads_status_check', sql`${table.status} IN ('open', 'held', 'resolved')`),
  check('guest_support_threads_source_check', sql`${table.source} IN ('guest', 'in_app')`),
  check('guest_support_threads_pipeline_status_check', sql`${table.pipelineStatus} IN ('baru', 'ditangani', 'menunggu_pengguna', 'selesai')`),
  check('guest_support_threads_priority_check', sql`${table.priority} IN ('low', 'normal', 'high', 'urgent')`),
]);

export const guestSupportMessages = pgTable('guest_support_messages', {
  id: text('id').primaryKey(),
  threadId: text('thread_id').notNull().references(() => guestSupportThreads.id, { onDelete: 'cascade' }),
  senderId: text('sender_id'),
  senderName: text('sender_name').notNull(),
  senderRole: text('sender_role').notNull(),
  body: text('body').notNull(),
  createdAtLabel: text('created_at_label').notNull(),
  actedByAdminId: text('acted_by_admin_id'),
  actedByAdminName: text('acted_by_admin_name'),
  ...timestamps,
}, (table) => [index('guest_support_messages_thread_id_idx').on(table.threadId), check('guest_support_messages_sender_role_check', sql`${table.senderRole} IN ('guest', 'lecturer', 'dosen', 'mahasiswa', 'admin')`)]);

export const guestSupportReads = pgTable('guest_support_reads', {
  id: text('id').primaryKey(),
  threadId: text('thread_id').notNull().references(() => guestSupportThreads.id, { onDelete: 'cascade' }),
  lecturerId: text('lecturer_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  lastReadAt: timestamp('last_read_at', { withTimezone: true }).notNull().defaultNow(),
  ...timestamps,
}, (table) => [uniqueIndex('guest_support_reads_thread_lecturer_uq').on(table.threadId, table.lecturerId)]);

export const supportInternalNotes = pgTable('support_internal_notes', {
  id: text('id').primaryKey(),
  ticketId: text('ticket_id').notNull().references(() => guestSupportThreads.id, { onDelete: 'cascade' }),
  authorId: text('author_id').references(() => users.id, { onDelete: 'set null' }),
  authorName: text('author_name').notNull(),
  body: text('body').notNull(),
  ...timestamps,
}, (table) => [
  index('support_internal_notes_ticket_id_idx').on(table.ticketId),
  index('support_internal_notes_created_at_idx').on(table.createdAt),
]);

export const supportEvents = pgTable('support_events', {
  id: text('id').primaryKey(),
  kind: text('kind').notNull(),
  nimHash: text('nim_hash'),
  ...timestamps,
}, (table) => [check('support_events_kind_check', sql`${table.kind} IN ('chat_unknown_nim')`)]);

// ==========================================
// 8. AUDIT LOGS & AI SETTINGS
// ==========================================
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    category: text('category').notNull(),
    actorId: text('actor_id'),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    target: text('target').notNull(),
    targetId: text('target_id'),
    courseId: text('course_id'),
    details: text('details').notNull(),
    actedByAdminId: text('acted_by_admin_id'),
    actedByAdminName: text('acted_by_admin_name'),
    ...timestamps,
  },
  (table) => [
    index('audit_logs_created_at_idx').on(table.createdAt),
    index('audit_logs_course_id_idx').on(table.courseId),
    check(
      'audit_logs_category_check',
      sql`${table.category} IN ('auth', 'roster', 'grades', 'ai', 'support', 'live_class', 'admin', 'impersonation')`
    ),
  ]
);

export const aiProviders = pgTable(
  'ai_providers',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id'),
    name: text('name').notNull(),
    kind: text('kind').notNull(),
    baseUrl: text('base_url'),
    model: text('model').notNull(),
    encryptedApiKey: text('encrypted_api_key'),
    apiKeyHint: text('api_key_hint'),
    scope: text('scope').notNull().default('global'),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (table) => [
    check(
      'ai_providers_kind_check',
      sql`${table.kind} IN ('gemini-builtin', 'openai-compatible', 'codex')`
    ),
  ]
);

export const aiSettings = pgTable('ai_settings', {
  id: text('id').primaryKey(),
  defaultProviderId: text('default_provider_id'),
  routing: jsonb('routing').notNull(),
  usage: jsonb('usage').notNull(),
  quotaDefaults: jsonb('quota_defaults'),
  ...timestamps,
});

export const aiUsageDaily = pgTable('ai_usage_daily', {
  id: text('id').primaryKey(),
  lecturerId: text('lecturer_id').notNull(),
  feature: text('feature').notNull(),
  day: text('day').notNull(),
  requests: integer('requests').notNull().default(0),
  estimatedTokens: integer('estimated_tokens').notNull().default(0),
  ...timestamps,
}, (table) => [uniqueIndex('ai_usage_daily_lecturer_feature_day_uq').on(table.lecturerId, table.feature, table.day)]);

export const aiLecturerQuotas = pgTable('ai_lecturer_quotas', {
  lecturerId: text('lecturer_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  monthlyTokenLimit: integer('monthly_token_limit'),
  monthlyGenerationLimit: integer('monthly_generation_limit'),
  note: text('note'),
  updatedBy: text('updated_by'),
  ...timestamps,
});

// ==========================================
// 9. ERROR & HEALTH LOG (P4.1)
// ==========================================
export const errorEvents = pgTable(
  'error_events',
  {
    id: text('id').primaryKey(),
    source: text('source').notNull(),
    route: text('route').notNull(),
    method: text('method').notNull(),
    status: integer('status').notNull(),
    requestId: text('request_id'),
    errorCode: text('error_code'),
    summary: text('summary').notNull(),
    occurrences: integer('occurrences').notNull().default(1),
    redactedUserId: text('redacted_user_id'),
    userRole: text('user_role'),
    linkedUserId: text('linked_user_id').references(() => users.id, { onDelete: 'set null' }),
    linkedTicketId: text('linked_ticket_id').references(() => guestSupportThreads.id, { onDelete: 'set null' }),
    aiProviderId: text('ai_provider_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('error_events_created_at_idx').on(table.createdAt),
    index('error_events_status_idx').on(table.status),
    index('error_events_linked_user_id_idx').on(table.linkedUserId),
    index('error_events_linked_ticket_id_idx').on(table.linkedTicketId),
    check('error_events_source_check', sql`${table.source} IN ('server', 'client')`),
  ]
);

// ==========================================
// 10. LESSON PLANS & REVISIONS PER MEETING
// ==========================================
export const lessonPlans = pgTable(
  'lesson_plans',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    sectionId: text('section_id').notNull(),
    week: integer('week').notNull().default(1),
    title: text('title').notNull().default(''),
    objectives: jsonb('objectives').notNull().default(sql`'[]'::jsonb`),
    activities: jsonb('activities').notNull().default(sql`'[]'::jsonb`),
    materials: jsonb('materials').notNull().default(sql`'[]'::jsonb`),
    durationMinutes: integer('duration_minutes').notNull().default(90),
    outcomeCodes: jsonb('outcome_codes').notNull().default(sql`'[]'::jsonb`),
    currentRevision: integer('current_revision').notNull().default(1),
    updatedById: text('updated_by_id').references(() => users.id, { onDelete: 'set null' }),
    updatedByName: text('updated_by_name'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('lesson_plans_course_section_uq').on(table.courseId, table.sectionId),
    index('lesson_plans_course_id_idx').on(table.courseId),
    check('lesson_plans_duration_check', sql`${table.durationMinutes} >= 0 AND ${table.durationMinutes} <= 1440`),
  ]
);

export const lessonPlanRevisions = pgTable(
  'lesson_plan_revisions',
  {
    id: text('id').primaryKey(),
    lessonPlanId: text('lesson_plan_id')
      .notNull()
      .references(() => lessonPlans.id, { onDelete: 'cascade' }),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    sectionId: text('section_id').notNull(),
    revisionNumber: integer('revision_number').notNull(),
    snapshot: jsonb('snapshot').notNull(),
    changeNote: text('change_note').notNull().default(''),
    restoredFromRevision: integer('restored_from_revision'),
    createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdByName: text('created_by_name').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('lesson_plan_revisions_plan_rev_uq').on(table.lessonPlanId, table.revisionNumber),
    index('lesson_plan_revisions_plan_id_idx').on(table.lessonPlanId),
  ]
);

// ==========================================
// 11. STUDENT LEARNING PROFILES
// ==========================================
export const studentLearningProfiles = pgTable(
  'student_learning_profiles',
  {
    id: text('id').primaryKey(),
    studentId: text('student_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    goals: text('goals').notNull().default(''),
    priorExperience: text('prior_experience').notNull().default(''),
    confidence: integer('confidence').notNull().default(3),
    preferredExplanationLanguage: text('preferred_explanation_language').notNull().default('id'),
    supportStyle: text('support_style').notNull().default('step_by_step'),
    entryCefrLevel: text('entry_cefr_level').notNull().default('none'),
    onboardingPromptedAt: timestamp('onboarding_prompted_at', { withTimezone: true }),
    sharedWithLecturer: boolean('shared_with_lecturer').notNull().default(false),
    sharedUpdatedAt: timestamp('shared_updated_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    check('student_learning_profiles_confidence_check', sql`${table.confidence} >= 1 AND ${table.confidence} <= 5`),
    check(
      'student_learning_profiles_lang_check',
      sql`${table.preferredExplanationLanguage} IN ('id', 'en', 'bilingual')`
    ),
    check(
      'student_learning_profiles_style_check',
      sql`${table.supportStyle} IN ('step_by_step', 'examples_first', 'practice_heavy', 'concise_summary')`
    ),
  ]
);

// ==========================================
// 12. BATCH AI PRE-GRADING (GEMINI BATCH API)
// ==========================================
export const aiGradingBatches = pgTable(
  'ai_grading_batches',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    assignmentId: text('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    initiatedById: text('initiated_by_id').references(() => users.id, { onDelete: 'set null' }),
    initiatedByName: text('initiated_by_name').notNull(),
    initiatorRole: text('initiator_role').notNull().default('dosen'),
    model: text('model').notNull().default('gemini-4-hydrogen'),
    providerBatchName: text('provider_batch_name'),
    status: text('status').notNull().default('queued'),
    courseLanguage: text('course_language').notNull().default('id'),
    totalItems: integer('total_items').notNull().default(0),
    eligibleCount: integer('eligible_count').notNull().default(0),
    skippedCount: integer('skipped_count').notNull().default(0),
    succeededCount: integer('succeeded_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    flaggedCount: integer('flagged_count').notNull().default(0),
    skipBreakdown: jsonb('skip_breakdown').notNull().default(sql`'{}'::jsonb`),
    estimatedInputTokens: integer('estimated_input_tokens').notNull().default(0),
    estimatedOutputTokens: integer('estimated_output_tokens').notNull().default(0),
    actualInputTokens: integer('actual_input_tokens').notNull().default(0),
    actualOutputTokens: integer('actual_output_tokens').notNull().default(0),
    estimatedCostUsd: doublePrecision('estimated_cost_usd').notNull().default(0),
    actualCostUsd: doublePrecision('actual_cost_usd').notNull().default(0),
    errorMessage: text('error_message'),
    parentBatchId: text('parent_batch_id'),
    idempotencyKey: text('idempotency_key'),
    usageDay: text('usage_day').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index('ai_grading_batches_course_id_idx').on(table.courseId),
    index('ai_grading_batches_assignment_id_idx').on(table.assignmentId),
    index('ai_grading_batches_status_idx').on(table.status),
    index('ai_grading_batches_usage_day_idx').on(table.usageDay),
    index('ai_grading_batches_initiated_by_idx').on(table.initiatedById),
    check(
      'ai_grading_batches_status_check',
      sql`${table.status} IN ('queued', 'running', 'completed', 'partly_failed', 'failed', 'cancelled')`
    ),
    check(
      'ai_grading_batches_lang_check',
      sql`${table.courseLanguage} IN ('en', 'id')`
    ),
  ]
);

export const aiGradingBatchItems = pgTable(
  'ai_grading_batch_items',
  {
    id: text('id').primaryKey(),
    batchId: text('batch_id')
      .notNull()
      .references(() => aiGradingBatches.id, { onDelete: 'cascade' }),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    assignmentId: text('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    submissionId: text('submission_id')
      .notNull()
      .references(() => submissions.id, { onDelete: 'cascade' }),
    anonymousRef: text('anonymous_ref').notNull(),
    requestIndex: integer('request_index').notNull().default(0),
    submissionRevision: integer('submission_revision').notNull().default(1),
    contentHash: text('content_hash').notNull().default(''),
    status: text('status').notNull().default('queued'),
    confidenceScore: doublePrecision('confidence_score'),
    confidenceLevel: text('confidence_level'),
    flags: jsonb('flags').notNull().default(sql`'[]'::jsonb`),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    errorMessage: text('error_message'),
    retryCount: integer('retry_count').notNull().default(0),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('ai_grading_batch_items_batch_ref_uq').on(table.batchId, table.anonymousRef),
    uniqueIndex('ai_grading_batch_items_batch_sub_uq').on(table.batchId, table.submissionId),
    index('ai_grading_batch_items_batch_id_idx').on(table.batchId),
    index('ai_grading_batch_items_submission_id_idx').on(table.submissionId),
    check(
      'ai_grading_batch_items_status_check',
      sql`${table.status} IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')`
    ),
  ]
);

export const aiBatchLimits = pgTable(
  'ai_batch_limits',
  {
    id: text('id').primaryKey(),
    scope: text('scope').notNull(),
    targetId: text('target_id'),
    courseDailyLimit: integer('course_daily_limit').notNull().default(200),
    lecturerDailyLimit: integer('lecturer_daily_limit').notNull().default(500),
    dailyItemLimit: integer('daily_item_limit').notNull().default(200),
    updatedById: text('updated_by_id').references(() => users.id, { onDelete: 'set null' }),
    updatedByName: text('updated_by_name'),
    ...timestamps,
  },
  (table) => [
    index('ai_batch_limits_scope_target_idx').on(table.scope, table.targetId),
    check('ai_batch_limits_scope_check', sql`${table.scope} IN ('global', 'course', 'lecturer')`),
  ]
);

export const liveAiGradingBatches = pgTable(
  'live_ai_grading_batches',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    sessionId: text('session_id')
      .notNull()
      .references(() => liveSessions.id, { onDelete: 'cascade' }),
    sectionId: text('section_id'),
    initiatedById: text('initiated_by_id').references(() => users.id, { onDelete: 'set null' }),
    initiatedByName: text('initiated_by_name').notNull(),
    initiatorRole: text('initiator_role').notNull().default('dosen'),
    model: text('model').notNull().default('gemini-4-hydrogen'),
    providerName: text('provider_name'),
    status: text('status').notNull().default('queued'),
    courseLanguage: text('course_language').notNull().default('id'),
    totalItems: integer('total_items').notNull().default(0),
    eligibleCount: integer('eligible_count').notNull().default(0),
    skippedCount: integer('skipped_count').notNull().default(0),
    succeededCount: integer('succeeded_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    flaggedCount: integer('flagged_count').notNull().default(0),
    skipBreakdown: jsonb('skip_breakdown').notNull().default(sql`'{}'::jsonb`),
    estimatedInputTokens: integer('estimated_input_tokens').notNull().default(0),
    estimatedOutputTokens: integer('estimated_output_tokens').notNull().default(0),
    actualInputTokens: integer('actual_input_tokens').notNull().default(0),
    actualOutputTokens: integer('actual_output_tokens').notNull().default(0),
    estimatedCostUsd: doublePrecision('estimated_cost_usd').notNull().default(0),
    actualCostUsd: doublePrecision('actual_cost_usd').notNull().default(0),
    errorMessage: text('error_message'),
    parentBatchId: text('parent_batch_id'),
    idempotencyKey: text('idempotency_key'),
    usageDay: text('usage_day').notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    index('live_ai_batches_course_id_idx').on(table.courseId),
    index('live_ai_batches_session_id_idx').on(table.sessionId),
    index('live_ai_batches_status_idx').on(table.status),
    index('live_ai_batches_usage_day_idx').on(table.usageDay),
    index('live_ai_batches_initiated_by_idx').on(table.initiatedById),
    check(
      'live_ai_grading_batches_status_check',
      sql`${table.status} IN ('queued', 'running', 'completed', 'partly_failed', 'failed', 'cancelled')`
    ),
    check(
      'live_ai_grading_batches_lang_check',
      sql`${table.courseLanguage} IN ('en', 'id')`
    ),
  ]
);

export const liveAiGradingBatchItems = pgTable(
  'live_ai_grading_batch_items',
  {
    id: text('id').primaryKey(),
    batchId: text('batch_id')
      .notNull()
      .references(() => liveAiGradingBatches.id, { onDelete: 'cascade' }),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    sessionId: text('session_id')
      .notNull()
      .references(() => liveSessions.id, { onDelete: 'cascade' }),
    studentId: text('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    elementId: text('element_id').notNull(),
    anonymousRef: text('anonymous_ref').notNull(),
    requestIndex: integer('request_index').notNull().default(0),
    attemptRevision: integer('attempt_revision').notNull().default(0),
    contentHash: text('content_hash').notNull().default(''),
    status: text('status').notNull().default('queued'),
    confidenceScore: doublePrecision('confidence_score'),
    confidenceLevel: text('confidence_level'),
    flags: jsonb('flags').notNull().default(sql`'[]'::jsonb`),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    errorMessage: text('error_message'),
    retryCount: integer('retry_count').notNull().default(0),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('live_ai_batch_items_batch_ref_uq').on(table.batchId, table.anonymousRef),
    uniqueIndex('live_ai_batch_items_batch_target_uq').on(
      table.batchId,
      table.studentId,
      table.elementId
    ),
    index('live_ai_batch_items_batch_id_idx').on(table.batchId),
    index('live_ai_batch_items_session_student_idx').on(table.sessionId, table.studentId),
    check(
      'live_ai_grading_batch_items_status_check',
      sql`${table.status} IN ('queued', 'running', 'succeeded', 'failed', 'cancelled')`
    ),
  ]
);

// ==========================================
// 13. GRADING CONTEXT MATRIX & EXPLAINABLE TRACES
// ==========================================
export const courseGradingSettings = pgTable(
  'course_grading_settings',
  {
    courseId: text('course_id')
      .primaryKey()
      .references(() => courses.id, { onDelete: 'cascade' }),
    defaultConfidenceThreshold: integer('default_confidence_threshold').notNull().default(70),
    updatedById: text('updated_by_id').references(() => users.id, { onDelete: 'set null' }),
    updatedByName: text('updated_by_name'),
    ...timestamps,
  },
  (table) => [
    check(
      'course_grading_settings_threshold_check',
      sql`${table.defaultConfidenceThreshold} >= 0 AND ${table.defaultConfidenceThreshold} <= 100`
    ),
  ]
);

export const gradingContextMatrices = pgTable(
  'grading_context_matrices',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    assignmentId: text('assignment_id')
      .notNull()
      .unique()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('draft'),
    confidenceThresholdOverride: integer('confidence_threshold_override'),
    lecturerNotes: jsonb('lecturer_notes')
      .notNull()
      .default(sql`'{"modelAnswer":"","sampleResponses":[],"includeCommonErrors":true}'::jsonb`),
    configHash: text('config_hash').notNull().default(''),
    approvedById: text('approved_by_id').references(() => users.id, { onDelete: 'set null' }),
    approvedByName: text('approved_by_name'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    proposedAt: timestamp('proposed_at', { withTimezone: true }),
    proposedByModel: text('proposed_by_model'),
    ...timestamps,
  },
  (table) => [
    index('grading_context_matrices_course_id_idx').on(table.courseId),
    check(
      'grading_context_matrices_status_check',
      sql`${table.status} IN ('draft', 'proposed', 'approved', 'approved_rubric_only')`
    ),
    check(
      'grading_context_matrices_threshold_check',
      sql`${table.confidenceThresholdOverride} IS NULL OR (${table.confidenceThresholdOverride} >= 0 AND ${table.confidenceThresholdOverride} <= 100)`
    ),
  ]
);

export const gradingContextLinks = pgTable(
  'grading_context_links',
  {
    id: text('id').primaryKey(),
    matrixId: text('matrix_id')
      .notNull()
      .references(() => gradingContextMatrices.id, { onDelete: 'cascade' }),
    assignmentId: text('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    criterionId: text('criterion_id').notNull(),
    sourceType: text('source_type').notNull(),
    sourceId: text('source_id').notNull(),
    role: text('role').notNull(),
    scope: jsonb('scope'),
    estimatedTokens: integer('estimated_tokens').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    index('grading_context_links_matrix_id_idx').on(table.matrixId),
    index('grading_context_links_assignment_id_idx').on(table.assignmentId),
    uniqueIndex('grading_context_links_matrix_crit_src_uq').on(
      table.matrixId,
      table.criterionId,
      table.sourceId
    ),
    check(
      'grading_context_links_source_type_check',
      sql`${table.sourceType} IN ('rps_outcome', 'course_material', 'standard', 'lecturer_note')`
    ),
    check(
      'grading_context_links_role_check',
      sql`${table.role} IN ('judge_against', 'check_content', 'align_to')`
    ),
  ]
);

export const gradingStandards = pgTable(
  'grading_standards',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id').references(() => courses.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    title: text('title').notNull(),
    titleId: text('title_id'),
    category: text('category').notNull().default('custom'),
    level: text('level'),
    skill: text('skill'),
    descriptionEn: text('description_en').notNull().default(''),
    descriptionId: text('description_id').notNull().default(''),
    descriptors: jsonb('descriptors').notNull().default(sql`'[]'::jsonb`),
    descriptorsId: jsonb('descriptors_id').notNull().default(sql`'[]'::jsonb`),
    createdById: text('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdByName: text('created_by_name'),
    ...timestamps,
  },
  (table) => [
    index('grading_standards_course_id_idx').on(table.courseId),
    check('grading_standards_category_check', sql`${table.category} IN ('cefr', 'custom')`),
  ]
);

export const assignmentGradingRules = pgTable(
  'assignment_grading_rules',
  {
    id: text('id').primaryKey(),
    assignmentId: text('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    ruleType: text('rule_type').notNull(),
    criterionId: text('criterion_id'),
    enabled: boolean('enabled').notNull().default(true),
    label: text('label').notNull(),
    params: jsonb('params').notNull().default(sql`'{}'::jsonb`),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    index('assignment_grading_rules_assignment_id_idx').on(table.assignmentId),
    check(
      'assignment_grading_rules_type_check',
      sql`${table.ruleType} IN ('late_penalty_per_day', 'cap_level_on_condition', 'require_elements', 'force_review_on_condition', 'block_on_condition')`
    ),
  ]
);

export const criterionAiTraces = pgTable(
  'criterion_ai_traces',
  {
    id: text('id').primaryKey(),
    submissionId: text('submission_id')
      .notNull()
      .references(() => submissions.id, { onDelete: 'cascade' }),
    assignmentId: text('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    criterionId: text('criterion_id').notNull(),
    criterionTitle: text('criterion_title').notNull(),
    chosenLevel: text('chosen_level').notNull(),
    originalChosenLevel: text('original_chosen_level'),
    derivedPoints: integer('derived_points').notNull().default(0),
    finalPoints: integer('final_points').notNull().default(0),
    maxPoints: integer('max_points').notNull().default(0),
    confidence: integer('confidence').notNull().default(0),
    oneLineReason: text('one_line_reason').notNull().default(''),
    evidence: jsonb('evidence').notNull().default(sql`'[]'::jsonb`),
    linkedSourceLabels: jsonb('linked_source_labels').notNull().default(sql`'[]'::jsonb`),
    appliedRules: jsonb('applied_rules').notNull().default(sql`'[]'::jsonb`),
    hardFlags: jsonb('hard_flags').notNull().default(sql`'[]'::jsonb`),
    routingStatus: text('routing_status').notNull().default('ai_suggested'),
    routingReasons: jsonb('routing_reasons').notNull().default(sql`'[]'::jsonb`),
    secondPassRun: boolean('second_pass_run').notNull().default(false),
    secondPassChosenLevel: text('second_pass_chosen_level'),
    secondPassAgreed: boolean('second_pass_agreed'),
    matrixConfigHash: text('matrix_config_hash').notNull().default(''),
    rubricHash: text('rubric_hash').notNull().default(''),
    modelUsed: text('model_used'),
    providerName: text('provider_name'),
    reviewStatus: text('review_status').notNull().default('pending'),
    lecturerFinalLevel: text('lecturer_final_level'),
    lecturerFinalPoints: integer('lecturer_final_points'),
    reviewedById: text('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
    reviewedByName: text('reviewed_by_name'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('criterion_ai_traces_sub_crit_uq').on(table.submissionId, table.criterionId),
    index('criterion_ai_traces_assignment_id_idx').on(table.assignmentId),
    index('criterion_ai_traces_course_id_idx').on(table.courseId),
    check(
      'criterion_ai_traces_route_check',
      sql`${table.routingStatus} IN ('ai_suggested', 'needs_review', 'blocked')`
    ),
    check(
      'criterion_ai_traces_review_status_check',
      sql`${table.reviewStatus} IN ('pending', 'accepted', 'edited', 'discarded')`
    ),
    check(
      'criterion_ai_traces_confidence_check',
      sql`${table.confidence} >= 0 AND ${table.confidence} <= 100`
    ),
  ]
);

export const aiAgreementEvents = pgTable(
  'ai_agreement_events',
  {
    id: text('id').primaryKey(),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    assignmentId: text('assignment_id')
      .notNull()
      .references(() => assignments.id, { onDelete: 'cascade' }),
    submissionId: text('submission_id')
      .notNull()
      .references(() => submissions.id, { onDelete: 'cascade' }),
    criterionId: text('criterion_id').notNull(),
    criterionTitle: text('criterion_title').notNull(),
    aiChosenLevel: text('ai_chosen_level').notNull(),
    lecturerFinalLevel: text('lecturer_final_level'),
    aiPoints: integer('ai_points').notNull().default(0),
    lecturerPoints: integer('lecturer_points'),
    action: text('action').notNull(),
    aiConfidence: integer('ai_confidence').notNull().default(0),
    matrixConfigHash: text('matrix_config_hash').notNull().default(''),
    actorId: text('actor_id').references(() => users.id, { onDelete: 'set null' }),
    actorName: text('actor_name').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ai_agreement_events_course_id_idx').on(table.courseId),
    index('ai_agreement_events_assignment_id_idx').on(table.assignmentId),
    index('ai_agreement_events_created_at_idx').on(table.createdAt),
    check(
      'ai_agreement_events_action_check',
      sql`${table.action} IN ('accepted', 'edited', 'discarded')`
    ),
  ]
);

export const studentAiThreads = pgTable(
  'student_ai_threads',
  {
    id: text('id').primaryKey(),
    studentId: text('student_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    courseId: text('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default('New study session'),
    mode: text('mode').notNull().default('assistant'),
    ...timestamps,
  },
  (table) => [
    index('student_ai_threads_student_course_idx').on(
      table.studentId,
      table.courseId,
      table.updatedAt
    ),
    index('student_ai_threads_student_updated_idx').on(table.studentId, table.updatedAt),
  ]
);

export const studentAiMessages = pgTable(
  'student_ai_messages',
  {
    id: text('id').primaryKey(),
    threadId: text('thread_id')
      .notNull()
      .references(() => studentAiThreads.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    mode: text('mode').notNull().default('assistant'),
    text: text('text').notNull(),
    modelUsed: text('model_used'),
    sources: jsonb('sources').notNull().default(sql`'[]'::jsonb`),
    toolsUsed: jsonb('tools_used').notNull().default(sql`'[]'::jsonb`),
    practiceArtifacts: jsonb('practice_artifacts').notNull().default(sql`'[]'::jsonb`),
    socraticGuardActive: boolean('socratic_guard_active').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('student_ai_messages_thread_created_idx').on(table.threadId, table.createdAt),
    check('student_ai_messages_role_check', sql`${table.role} IN ('student', 'ai')`),
  ]
);




