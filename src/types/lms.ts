export type UserRole = 'admin' | 'dosen' | 'mahasiswa';
export type LanguageCode = 'id' | 'en' | 'de';

export interface AuthUser {
  id: string;
  role: UserRole;
  name: string;
  email: string;
  nim?: string;
  major?: string;
  year?: string;
  preferredName?: string | null;
  cohortYear?: number | null;
  avatarTint?: string | null;
  privacyNoticeVersion?: string | null;
  privacyNoticeAcceptedAt?: string | null;
  initials: string;
  avatarUrl?: string | null;
  language: LanguageCode;
  mustChangePassword: boolean;
  emailVerified: boolean;
  recoveryEmail?: string;
  recoveryEmailVerified?: boolean;
  recoveryPromptDismissed: boolean;
  welcomeTourSeen: boolean;
  activatedBy?: string;
  activatedAt?: string;
  status?: 'active' | 'deactivated';
  lastLoginAt?: string | null;
  /** Lecturer/admin course-student payloads only: class in that course. null = Unassigned. */
  sectionId?: string | null;
  sectionName?: string | null;
}

import type {
  ActiveRoute,
  BuilderTargetType,
  CourseTab,
  LegacyCourseTab,
  LegacyRoute,
  SettingsSection,
} from '../shared/navigation';

export type {
  ActiveRoute,
  BuilderTargetType,
  CourseTab,
  LegacyCourseTab,
  LegacyRoute,
  SettingsSection,
};

export type LessonType = 'reading' | 'slides' | 'video' | 'lab';

export interface Attachment {
  id: string;
  name: string;
  size: string;
  type: 'pdf' | 'slides' | 'dataset' | 'notes';
  content: string;
}

export interface CPLOutcome {
  code: string;
  description: string;
}

export interface CPMKOutcome {
  code: string;
  cplCode: string;
  description: string;
  linkedSectionIds: string[];
  /** Bloom taxonomy level 1-6 (detail). */
  taxonomy?: number | null;
  /** Share of the final grade this outcome carries, in percent (detail). */
  weight?: number | null;
  /** "Kriteria pencapaian" text (detail). */
  criteria?: string;
}

export interface SubCPMKOutcome {
  code: string;
  cpmkCode: string;
  description: string;
}

/** normal = a teaching week; uts/uas = exam weeks; khusus = any other special week. */
export type SpecialWeek = 'normal' | 'uts' | 'uas' | 'khusus';

/** Rarely edited per-week fields, shown under "More details" in the RPS editor. */
export interface SectionDetails {
  objectives?: string;
  learningIndicator?: string;
  learningMaterial?: string;
  duration?: string;
  synchronousMethod?: string;
  asynchronousMethod?: string;
  assessmentMethod?: string;
  assessmentWeight?: number | null;
  references?: string;
}

export interface CourseSection {
  id: string;
  week: number;
  title: string;
  topic: string;
  cpmkCodes: string[];
  learningActivity: string;
  assessmentNote: string;
  subCpmkCodes?: string[];
  assessmentCodes?: string[];
  specialWeek?: SpecialWeek;
  date?: string; // YYYY-MM-DD
  dateManual?: boolean;
  details?: SectionDetails;
}

/** Extra fields for collaborative tasks and detailed assessment components. */
export interface AssessmentDetails {
  description?: string;
  objectives?: string;
  schedule?: string;
  groupInfo?: string;
  method?: string;
  subCpmkNote?: string;
  steps?: string;
  outputs?: string;
  indicators?: string;
  notes?: string;
}

/** One graded part of the course: a plain component (UTS, UAS, ...) or a collaborative task. */
export interface AssessmentComponent {
  code: string;
  title: string;
  weight: number | null;
  kind: 'component' | 'task';
  componentType?: string;
  bonusMax?: number | null;
  subCpmkCodes?: string[];
  details?: AssessmentDetails;
}

export interface WorkloadDetails {
  lecture?: number | null;
  tutorial?: number | null;
  practice?: number | null;
  independent?: number | null;
  total?: number | null;
  ideal?: number | null;
  breakdown?: string;
}

/** Course-level RPS fields that rarely change (identity extras, workload, approvals). */
export interface CourseDetails {
  credits?: number | null;
  prerequisites?: string;
  courseGroup?: string;
  academicYear?: string;
  publishedAt?: string;
  description?: string;
  syllabus?: string;
  strategies?: string;
  references?: string;
  demonstrableOutcomes?: string;
  learningSteps?: string;
  assessmentNotes?: string;
  reviewerName?: string;
  approverName?: string;
  workload?: WorkloadDetails;
}

/** The editable RPS of a course, saved as one unit. */
export interface RpsPlan {
  cplOutcomes: CPLOutcome[];
  cpmkOutcomes: CPMKOutcome[];
  subCpmkOutcomes: SubCPMKOutcome[];
  sections: CourseSection[];
  assessmentComponents: AssessmentComponent[];
  courseDetails: CourseDetails;
}

export interface Lesson {
  id: string;
  courseId: string;
  week: number;
  topic: string;
  title: string;
  type: LessonType;
  duration: string;
  completed: boolean;
  summary: string;
  contentBlocks: string[];
  slides?: { title: string; points: string[] }[];
  videoDuration?: string;
  videoTranscript?: string;
  attachments: Attachment[];
  studentsCompletedCount: number;
  elements?: ActivityElement[];
  activities?: ActivityMeta[];
  versions?: ActivityVersion[];
  objectives?: string[];
  /** Lecturer-only private teaching notes; stripped server-side for students. */
  lecturerNotes?: string;
  outcomeCodes?: string[];
}

export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused';

export interface AttendanceSession {
  id: string;
  courseId: string;
  title: string;
  date: string;
  /** Lecturer/admin payloads only. null/absent = whole course. */
  sectionId?: string | null;
  records: Record<string, AttendanceStatus>; // studentId -> status
  /** studentId -> short note. Present only when at least one record has a note. */
  notes?: Record<string, string>;
}

/** One cell edit in the attendance matrix. status null clears the cell. */
export interface AttendanceCellChange {
  sessionId: string;
  studentId: string;
  status: AttendanceStatus | null;
  /** undefined or null keeps the stored note; an empty string clears it. */
  note?: string | null;
}

// ==========================================
// 3 & 4. LIVE CLASS & ACTIVITY BUILDER
// ==========================================
export type ActivityElementType =
  | 'text'
  | 'link_file'
  | 'image'
  | 'audio'
  | 'video'
  | 'mcq'
  | 'multi_select'
  | 'short_answer'
  | 'sort_list'
  | 'pair_match'
  | 'categorize'
  | 'gap_fill'
  | 'passage'
  | 'writing'
  | 'reflection'
  | 'read_confirm'
  | 'explainer'
  | 'flashcards'
  | 'accordion'
  | 'hotspot'
  | 'likert_poll'
  | 'code_math'
  | 'file_upload';

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  hint?: string;
}

export interface AccordionItem {
  id: string;
  heading: string;
  body: string;
}

export interface CategorizeBucket {
  id: string;
  label: string;
}

export interface CategorizeItem {
  id: string;
  text: string;
  /** Stripped from unpublished student payloads. */
  categoryId?: string;
}

export interface ImageHotspotZone {
  id: string;
  xPct: number; // 0..100
  yPct: number; // 0..100
  radiusPct?: number; // Default 8 (% of image box)
  label: string;
  detail?: string;
  /** Quiz mode target marker (stripped from unpublished student payloads). */
  isTarget?: boolean;
}

export type ElementMediaKind = 'document' | 'image' | 'audio';

export interface StudentElementMediaRef {
  mediaId: string;
  courseId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: ElementMediaKind;
  durationSec?: number;
}

export interface ActivityMeta {
  id: string;
  title: string;
  titleDe?: string;
  plannedMinutes?: number;
}

export interface ActivityElement {
  id: string;
  activityId?: string;
  type: ActivityElementType;
  title: string;
  instruction: string;
  instructionDe: string;
  instructionId?: string;
  showGerman: boolean;
  showIndonesianSubtitle?: boolean;
  plannedMinutes?: number; // Informational only — never locks
  points: number;
  explanation?: string;
  layoutWidth?: 'full' | 'half';

  // Type-specific fields
  bodyText?: string;
  linkUrl?: string;
  linkLabel?: string;
  mediaUrl?: string;
  mediaName?: string;
  mediaSizeKb?: number;
  altText?: string;
  options?: string[];
  correctOptionIndex?: number;
  correctOptionIndices?: number[];
  partialCredit?: boolean;
  answerKeyText?: string;
  sortItems?: string[]; // Correct order
  pairs?: { left: string; right: string }[];
  categories?: CategorizeBucket[];
  categorizeItems?: CategorizeItem[];
  gapTemplate?: string; // Use ___ for blanks
  gapAnswers?: string[];
  passageText?: string;
  minWords?: number;
  explainerSteps?: { heading: string; detail: string }[];
  flashcards?: FlashcardItem[];
  accordionItems?: AccordionItem[];
  accordionAllowMultiple?: boolean;
  hotspotMode?: 'explore' | 'quiz';
  hotspots?: ImageHotspotZone[];
  scaleMin?: number;
  scaleMax?: number;
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
  scaleStatements?: string[];
  stemMode?: 'code' | 'math';
  codeLanguage?: string;
  codeSnippet?: string;
  formulaLatex?: string;
  allowStudentResponse?: boolean;
  acceptedMediaKinds?: ElementMediaKind[];
  maxUploadMb?: number;
}

export interface ActivityVersion {
  id: string;
  savedAt: string;
  label: string;
  elements: ActivityElement[];
  activities?: ActivityMeta[];
}

export type LiveAnswerOverride = 'correct' | 'wrong';
export type LiveAnswerOverrides = Record<string, LiveAnswerOverride>;
export type LiveAttemptAnnotations = Record<string, TextAnnotation[]>;
export type LiveAttemptAiDraftMap = Record<string, AIDraftEvaluation>;

export interface LiveStudentAttempt {
  studentId: string;
  checkedInAt: string;
  submittedAt?: string;
  lastSavedAt: string;
  answers: Record<string, unknown>; // elementId -> answer value
  answerOverrides?: LiveAnswerOverrides; // elementId -> lecturer override
  /** Lecturer inline annotations per written elementId. Revealed to students only after results release. */
  annotations?: LiveAttemptAnnotations;
  /** Lecturer-only AI draft evaluations per written elementId. NEVER returned in student payloads. */
  aiDraft?: LiveAttemptAiDraftMap;
  feedback?: string;
  /** The part of `feedback` that AI wrote. Never returned to students. */
  aiFeedback?: string;
  score?: number;
  gradedAt?: string;
  revision?: number;
}

export interface LiveClassSession {
  id: string;
  courseId: string;
  title: string;
  scheduledDate: string; // YYYY-MM-DD
  startTime: string;
  rpsWeek?: number | null;
  durationMinutes?: number;
  joinWindowLabel: string;
  joinWindowOpen: boolean;
  joinUntil?: string;
  endsAt?: string;
  serverNow?: string;
  classWindowOpen?: boolean;
  status: 'draft' | 'scheduled' | 'live' | 'completed' | 'cancelled';
  resultsReleasedAt?: string | null;
  /** Lecturer/admin payloads only. null/absent = whole course. */
  sectionId?: string | null;
  /** Distinct non-null class sectionIds that participated in this session (attempt, score, or present/late attendance). */
  activeSectionIds?: string[];
  elements: ActivityElement[];
  activities?: ActivityMeta[];
  versions: ActivityVersion[];
  revision?: number;
  attempts: Record<string, LiveStudentAttempt>; // studentId -> attempt
}

// ==========================================
// 5 & 6. ASSIGNMENTS, SUBMISSIONS & GRADING
// ==========================================
export interface RubricLevel {
  label: string;
  points: number;
  description: string;
}

export interface RubricCriterion {
  id: string;
  title: string;
  maxPoints: number;
  levels: RubricLevel[];
}

export type AssignmentCategory = 'Assignments' | 'Quizzes' | 'Midterm' | 'Final' | 'Labs' | 'Essays';

export interface Assignment {
  id: string;
  courseId: string;
  title: string;
  category: AssignmentCategory;
  dueDate: string;
  dueTime: string;
  points: number;
  allowedAttempts: number;
  publicToken: string;
  published: boolean;
  brief: string;
  instructions: string[];
  rubric: RubricCriterion[];
  attachments: Attachment[];
  commonErrors?: string[];
  elements?: ActivityElement[];
  activities?: ActivityMeta[];
  versions?: ActivityVersion[];
  updatedAt?: string;
  rubricHash?: string;
  /** Optional class scope. null/absent = whole course. */
  sectionId?: string | null;
}

export type SubmissionStatus = 'not_started' | 'missing' | 'submitted' | 'graded';

/** Full grade of one revision round, archived when the next revision replaces it. */
export interface RevisionGrade {
  score?: number;
  overrideScore?: number;
  overrideReason?: string;
  rubricScores?: Record<string, number>;
  feedback?: string;
  /** The part of `feedback` that AI wrote. Never returned to students. */
  aiFeedback?: string;
  aiFeedbackShown?: boolean;
  annotations: TextAnnotation[];
  gradedAt?: string;
  gradedByAi?: boolean;
  released: boolean;
  releasedAt?: string;
}

export interface SubmissionRevision {
  version: number;
  submittedAt: string;
  mode: 'typed' | 'file' | 'audio' | 'paper_scan';
  textResponse?: string;
  attachmentName?: string;
  /** Kept per round so an earlier file stays reachable after a revision replaces it (lecturer only). */
  attachmentStoragePath?: string;
  attachmentText?: string;
  linkUrl?: string;
  audioDurationSec?: number;
  elementAnswers?: Record<string, unknown>;
  /** Where this round came from; absent for a normal student submission. */
  source?: 'student' | 'migrated_tk' | 'migrated_tk_only';
  /** The grade of this round. The latest round keeps its live grade on the submission itself. */
  grade?: RevisionGrade;
}

export interface RevisionRequest {
  id: string;
  requestedAt: string;
  requestedById?: string;
  requestedByName?: string;
  note: string;
  dueAt?: string;
  /** Revision whose grade and comments the student is asked to improve on. */
  basedOnRevision: number;
  status: 'open' | 'fulfilled' | 'cancelled';
  fulfilledByRevision?: number;
  source?: 'lecturer' | 'migrated';
}

export type AnnotationSeverity = 'minor' | 'major' | 'positive';

export interface TextAnnotation {
  id: string;
  quote: string;
  comment: string;
  severity?: AnnotationSeverity;
  author: string;
  createdAt: string;
  updatedAt?: string;
  /** What AI wrote before the lecturer edited this note (stripped for students). */
  aiComment?: string;
  /** The lecturer's explicit choice to show an AI note to the student (stripped for students). */
  showToStudent?: boolean;
  /** Optional internal link to the AI finding that was promoted into this lecturer annotation (stripped for students). */
  sourceFindingId?: string;
}

export type AIFindingReviewStatus = 'pending' | 'approved' | 'edited' | 'rejected';

export interface AIDraftFinding {
  id: string;
  criterionId?: string | null;
  quote: string;
  comment: string;
  severity: AnnotationSeverity;
  status: AIFindingReviewStatus;
  editedComment?: string;
}

export type BatchAiReviewFlag =
  | 'short_answer'
  | 'off_topic'
  | 'prompt_injection'
  | 'low_confidence';

export type BatchAiConfidenceLevel = 'high' | 'medium' | 'low';

export type BatchAiSuggestionReviewStatus = 'pending' | 'accepted' | 'edited' | 'discarded';

export interface AIDraftRubricSuggestion {
  criterionId: string;
  title: string;
  maxPoints: number;
  suggestedPoints: number;
  rationale: string;
}

export interface AIDraftEvaluation {
  generatedAt: string;
  generatedForRevision: number;
  contentHash?: string;
  rubricHash?: string;
  suggestedScore?: number;
  summaryFeedback: string;
  strengths: string[];
  improvements: string[];
  annotations: { quote: string; comment: string }[];
  findings?: AIDraftFinding[];
  approved: boolean;
  missedErrors: string[];
  // Batch AI pre-grading fields (additive, lecturer/admin only — never exposed to students)
  source?: 'single_ai' | 'batch_ai';
  batchId?: string;
  modelUsed?: string;
  rubricSuggestions?: AIDraftRubricSuggestion[];
  confidenceScore?: number;
  confidenceLevel?: BatchAiConfidenceLevel;
  lecturerNote?: string;
  flags?: BatchAiReviewFlag[];
  courseLanguage?: 'en' | 'id';
  reviewStatus?: BatchAiSuggestionReviewStatus;
  reviewedById?: string;
  reviewedAt?: string;
  // Grading Context Matrix fields (lecturer/admin only — never exposed to students)
  matrixConfigHash?: string;
  routingStatus?: GradingRouteBucket;
  providerName?: string;
  criterionTraces?: CriterionAiTrace[];
}

export interface PreviousGradeSnapshot {
  score?: number;
  overrideScore?: number;
  overrideReason?: string;
  rubricScores?: Record<string, number>;
  feedback?: string;
  aiFeedback?: string;
  aiFeedbackShown?: boolean;
  gradedByAi?: boolean;
  gradedAt?: string;
  clearedAt: string;
  wasReleased?: boolean;
}

export interface Submission {
  id: string;
  assignmentId: string;
  courseId: string;
  studentId: string;
  status: SubmissionStatus;
  submittedAt?: string;
  submissionMode?: 'typed' | 'file' | 'audio' | 'paper_scan';
  textResponse?: string;
  attachmentName?: string;
  attachmentText?: string;
  linkUrl?: string;
  audioDurationSec?: number;
  elementAnswers?: Record<string, unknown>;
  draftAnswers?: Record<string, unknown>;
  draftSavedAt?: string;
  revisions: SubmissionRevision[];
  score?: number;
  overrideScore?: number;
  overrideReason?: string;
  rubricScores?: Record<string, number>;
  annotations: TextAnnotation[];
  feedback?: string;
  /** The part of `feedback` that AI wrote. Never returned to students. */
  aiFeedback?: string;
  /** The lecturer explicitly shows the AI part to the student. */
  aiFeedbackShown?: boolean;
  gradedAt?: string;
  released: boolean; // Students ONLY see grade & feedback when released === true
  releasedAt?: string;
  isLate?: boolean;
  aiDraft?: AIDraftEvaluation;
  previousGradeSnapshot?: PreviousGradeSnapshot;
  /** Lecturer revision requests; each one grants one extra attempt. */
  revisionRequests?: RevisionRequest[];
  extraAttempts?: number;
  feedbackReadAt?: string;
  feedbackActedOn?: boolean;
  /** Grade and feedback came from AI and have not been edited by the lecturer. */
  gradedByAi?: boolean;
  lastActedByAdminId?: string | null;
  lastActedByAdminName?: string | null;
  /** Sanitized per-criterion "Judged against" source labels shown to students ONLY after grade release. */
  studentJudgedAgainst?: Record<string, string[]>;
  /** Lecturer/admin-only per-criterion explainable AI grading traces (stripped for students). */
  criterionTraces?: CriterionAiTrace[];
}

export type GradeReleaseAction = 'publish' | 'republish' | 'unrelease' | 'post_release_edit';

export interface GradeReleaseRecord {
  id: string;
  courseId: string;
  assignmentTitle: string;
  count: number;
  releasedBy: string;
  releasedAt: string;
  action?: GradeReleaseAction;
  details?: string;
  actedByAdminId?: string | null;
  actedByAdminName?: string | null;
}

export interface GradeWeight {
  category: string;
  weight: number;
  color: string;
}

// ==========================================
// 7. FILES (BERKAS) — FINDER MODEL
// ==========================================
export type FileTagColor = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple';

export type CourseFileKind = 'pdf' | 'doc' | 'slides' | 'dataset' | 'image' | 'audio';

export type CourseFileVisibility = 'all' | 'sections' | 'activities_only' | 'lecturer_only';

export interface CourseFolder {
  id: string;
  courseId: string;
  parentId: string | null;
  name: string;
  createdAt: string;
  starred?: boolean;
}

export interface FileVersion {
  id: string;
  label: string;
  savedAt: string;
  size: string;
  extractedText: string;
}

export interface CourseFile {
  id: string;
  courseId: string;
  folderId: string | null;
  name: string;
  kind: CourseFileKind;
  size: string;
  sizeBytes?: number;
  mimeType?: string;
  uploadedAt: string;
  /** Lecturer-only fields (omitted from student responses). */
  uploadedById?: string | null;
  uploadedByName?: string | null;
  visibility?: CourseFileVisibility;
  visibleSectionIds?: string[];
  extractedText?: string;
  attachedToAI?: boolean;
  aiSuggestions?: string;
  starred?: boolean;
  tags?: FileTagColor[];
  trashed?: boolean;
  deletedAt?: string | null;
  versions?: FileVersion[];
  /** Student-safe version summary fields. */
  versionCount?: number;
  latestVersionLabel?: string | null;
}

export interface StudentCourseFile {
  id: string;
  courseId: string;
  folderId: string | null;
  name: string;
  kind: CourseFileKind;
  size: string;
  sizeBytes: number;
  mimeType: string;
  uploadedAt: string;
  starred: boolean;
  versionCount: number;
  latestVersionLabel: string | null;
}

export interface CourseFolderSnapshotEntry {
  fileId: string;
  name: string;
  kind: CourseFileKind;
  size: string;
  sizeBytes?: number;
  mimeType?: string;
  storagePath?: string | null;
  checksumSha256?: string | null;
  uploadedById?: string | null;
  uploadedByName?: string | null;
  visibility?: CourseFileVisibility;
  visibleSectionIds?: string[];
  extractedText: string;
  versions: FileVersion[];
  tags: FileTagColor[];
  starred: boolean;
  attachedToAI: boolean;
}

export interface CourseFolderSnapshot {
  id: string;
  courseId: string;
  folderId: string | null;
  label: string;
  fileCount: number;
  manifest: CourseFolderSnapshotEntry[];
  createdById: string | null;
  createdByName: string;
  createdAt: string;
}

// ==========================================
// 8. AI, ANNOUNCEMENTS, Q&A, COURSES
// ==========================================
export interface StudentAILimits {
  enabled: boolean;
  dailyMessageLimit: number;
  usedToday: number;
  hintsOnly: boolean;
  allowedFeatures?: Array<'assistant' | 'practice'>;
  usageDate?: string;
}

export interface AIRecommendation {
  id: string;
  courseId: string;
  kind: 'student_support' | 'topic_revision' | 'grading_alert';
  title: string;
  detail: string;
  status: 'pending' | 'approved' | 'dismissed';
}

export interface AgentTask {
  id: string;
  title: string;
  courseId: string;
  status: 'running' | 'awaiting_approval' | 'approved' | 'discarded';
  progressPct: number;
  summary: string;
  createdAt: string;
}

export interface Announcement {
  id: string;
  courseId: string;
  author: string;
  title: string;
  body: string;
  postedAt: string;
  unread: boolean;
}

export interface QAReply {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: UserRole;
  body: string;
  postedAt: string;
  verifiedByInstructor: boolean;
}

export interface QAPost {
  id: string;
  courseId: string;
  lessonId?: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string;
  postedAt: string;
  replies: QAReply[];
}

export interface StudentProfile {
  id: string;
  name: string;
  nim: string;
  email: string;
  major: string;
  year: string;
  initials: string;
  avatarUrl?: string | null;
  language: LanguageCode;
  mustChangePassword?: boolean;
  activatedBy?: string;
  activatedAt?: string;
  practiceSessionsCount: number;
  feedbackUptakeRate: number;
  /** Lecturer/admin payloads only: the student's class in this course. Never sent to students. */
  sectionId?: string | null;
  sectionName?: string | null;
}

export interface ClassMeeting {
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  room: string;
}

export interface WorkspaceCourseSection {
  id: string;
  name: string;
  sortOrder: number;
  scheduleNote?: string | null;
  meeting?: ClassMeeting | null;
}

export interface StudentSectionAssignment {
  sectionId: string;
  sectionName: string;
  meeting?: ClassMeeting | null;
}

export interface CourseExam {
  id: string;
  courseId: string;
  title: string;
  date: string;
  time: string;
  room: string;
}

export type PersonalEventCategory = 'study' | 'reminder' | 'meeting';

export interface PersonalCalendarEvent {
  id: string;
  ownerUserId: string;
  courseId: string | null;
  title: string;
  category: PersonalEventCategory;
  eventDate: string; // YYYY-MM-DD
  startTime: string; // HH:MM (24h)
  endTime: string; // HH:MM (24h)
  allDay: boolean;
  location: string;
  notes: string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AcademicSemester = 'ganjil' | 'genap';

export interface AcademicTerm {
  id: string;
  name: string;
  academicYear: string;
  semester: AcademicSemester;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  teachingWeeks: number; // 1..24
  isCurrent?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type AcademicCalendarEventCategory =
  | 'national_holiday'
  | 'collective_leave'
  | 'term_marker'
  | 'exam_period'
  | 'registration'
  | 'graduation'
  | 'other';

export type AcademicExamKind = 'uts' | 'uas';

export interface AcademicCalendarEvent {
  id: string;
  termId: string | null;
  title: string;
  startDate: string; // YYYY-MM-DD
  endDate: string | null; // YYYY-MM-DD inclusive
  category: AcademicCalendarEventCategory;
  examKind: AcademicExamKind | null;
  blocksTeaching: boolean;
  sourceLabel?: string | null;
  sourceUrl?: string | null;
  note?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface Course {
  id: string;
  code: string;
  title: string;
  instructor: string;
  semester: string;
  termId?: string | null;
  curriculumSemester?: number | null;
  accentColor: string;
  coverImage: string;
  scheduleLabel: string;
  nextClassLabel: string;
  meeting: ClassMeeting;
  enrolledCount: number;
  weights: GradeWeight[];
  cplOutcomes: CPLOutcome[];
  cpmkOutcomes: CPMKOutcome[];
  subCpmkOutcomes: SubCPMKOutcome[];
  sections: CourseSection[];
  assessmentComponents: AssessmentComponent[];
  courseDetails: CourseDetails;
  studentAILimits: StudentAILimits;
  /** ISO timestamp when the lecturer archived the course, or null when not archived. */
  archivedAt?: string | null;
  /** Whether self-enrolling students may pick their own class section. Defaults to false. */
  studentsChooseClass?: boolean;
}

export type GradebookColumnSourceType =
  | 'assignment'
  | 'live_session'
  | 'attendance'
  | 'manual';

export type GradebookColumnKind =
  | 'assignment'
  | 'quiz'
  | 'exam'
  | 'participation'
  | 'attendance'
  | 'bonus'
  | 'manual';

/** Settings of one class's grade book. Present once the class has its own columns. */
export interface ClassGradebook {
  courseId: string;
  sectionId: string;
  /** Weights of this class; null = same as the RPS. */
  assessmentComponents: AssessmentComponent[] | null;
}

/** A manual score that stayed in the previous class's book when a student changed class. */
export interface HeldClassScore {
  studentId: string;
  studentName: string;
  title: string;
  score: number | null;
  status: GradebookEntryStatus;
  /** True when the new class has the same column, so the score can be moved. */
  canMove: boolean;
}

export interface GradebookColumn {
  id: string;
  courseId: string;
  /** Class this column belongs to; null or absent = students without a class. */
  sectionId?: string | null;
  sourceType: GradebookColumnSourceType;
  sourceId: string | null;
  title: string;
  componentCode: string | null;
  kind?: GradebookColumnKind;
  weight?: number | null;
  maxPoints: number;
  bonusMax?: number | null;
  attendanceCredit?: number | null;
  sortOrder: number;
  published: boolean;
  locked: boolean;
  includeInTotal: boolean;
  dueDate?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type GradebookEntryStatus = 'normal' | 'missing' | 'excused';

export interface GradebookEntry {
  id: string;
  courseId: string;
  columnId: string;
  studentId: string;
  score: number | null;
  status: GradebookEntryStatus;
  note?: string | null;
  updatedById?: string | null;
  updatedByName?: string | null;
  updatedAt?: string;
}

export type GradebookChangeSetStatus =
  | 'draft'
  | 'pending_approval'
  | 'applied'
  | 'reverted'
  | 'rejected';

export interface GradebookChangeSetEntrySnapshot {
  existed: boolean;
  score: number | null;
  status: GradebookEntryStatus;
  note: string | null;
}

export interface GradebookChangeSetItem {
  columnId: string;
  columnTitle?: string;
  studentId: string;
  studentName?: string;
  before: GradebookChangeSetEntrySnapshot;
  after: {
    score: number | null;
    status: GradebookEntryStatus;
    note?: string | null;
  };
}

export interface GradebookChangeSet {
  id: string;
  courseId: string;
  title: string;
  reason: string;
  status: GradebookChangeSetStatus;
  items: GradebookChangeSetItem[];
  createdById?: string | null;
  createdByName: string;
  reviewedById?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  appliedAt?: string | null;
  revertedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GradebookEvent {
  id: string;
  courseId: string;
  changeSetId?: string | null;
  eventType: string;
  actorId?: string | null;
  actorName: string;
  actorRole: string;
  summary: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export type GradebookBulkAction =
  | 'set_missing_zero'
  | 'clear_zeros'
  | 'excuse_missing';

export type GradebookCsvScope = 'summary' | 'detailed';

export interface LessonPlanActivity {
  id: string;
  title: string;
  minutes: number;
  notes?: string;
}

export interface LessonPlanSnapshot {
  title: string;
  week: number;
  objectives: string[];
  activities: LessonPlanActivity[];
  materials: string[];
  durationMinutes: number;
  outcomeCodes: string[];
}

export interface LessonPlan extends LessonPlanSnapshot {
  id: string;
  courseId: string;
  sectionId: string;
  currentRevision: number;
  updatedById?: string | null;
  updatedByName?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface LessonPlanRevision {
  id: string;
  lessonPlanId: string;
  courseId: string;
  sectionId: string;
  revisionNumber: number;
  snapshot: LessonPlanSnapshot;
  changeNote: string;
  restoredFromRevision?: number | null;
  createdById?: string | null;
  createdByName: string;
  createdAt: string;
}

export type LearningExplanationLanguage = 'id' | 'en' | 'bilingual';
export type LearningSupportStyle =
  | 'step_by_step'
  | 'examples_first'
  | 'practice_heavy'
  | 'concise_summary';

export type EntryCefrLevel = 'none' | 'A1' | 'A2' | 'B1' | 'B2';
export type SelfEnrollMode = 'closed' | 'open' | 'code_required';

export interface CourseCatalogSection {
  id: string;
  name: string;
  enrolledCount: number;
  capacity: number | null;
  scheduleNote: string | null;
  meeting?: ClassMeeting | null;
  isFull: boolean;
}

export interface CourseCatalogItem {
  id: string;
  code: string;
  title: string;
  instructor: string;
  semester: string;
  termId: string | null;
  curriculumSemester?: number | null;
  scheduleLabel: string;
  selfEnrollMode: SelfEnrollMode;
  enrollClosesAt: string | null;
  studentsChooseClass: boolean;
  alreadyEnrolled: boolean;
  enrolledSectionId: string | null;
  sections: CourseCatalogSection[];
}

export interface CourseEnrollmentSettingsSection {
  id: string;
  name: string;
  capacity: number | null;
  scheduleNote: string | null;
  meeting?: ClassMeeting | null;
}

export interface CourseEnrollmentSettings {
  selfEnrollMode: SelfEnrollMode;
  enrollCode: string | null;
  enrollClosesAt: string | null;
  studentsChooseClass: boolean;
  sections: CourseEnrollmentSettingsSection[];
}

export interface StudentLearningProfile {
  id: string;
  studentId: string;
  goals: string;
  priorExperience: string;
  confidence: number; // 1..5
  preferredExplanationLanguage: LearningExplanationLanguage;
  supportStyle: LearningSupportStyle;
  entryCefrLevel?: EntryCefrLevel;
  onboardingPromptedAt?: string | null;
  sharedWithLecturer: boolean;
  sharedUpdatedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type ToastTone = 'success' | 'info' | 'error' | 'milestone';

export interface ToastMessage {
  id: string;
  message: string;
  tone?: ToastTone;
  durationMs?: number;
}

// ==========================================
// BATCH AI PRE-GRADING
// ==========================================
export type BatchAiSkipReason =
  | 'interactive_assignment'
  | 'not_submitted'
  | 'already_graded'
  | 'already_has_ai_suggestion'
  | 'already_annotated'
  | 'closed_list'
  | 'closed_list_no_key'
  | 'too_short'
  | 'no_key'
  | 'audio_submission'
  | 'paper_scan'
  | 'no_text_content';

export type BatchAiJobStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'partly_failed'
  | 'failed'
  | 'cancelled';

export type BatchAiItemStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'cancelled';

export interface BatchAiQuotaStatus {
  courseDailyLimit: number;
  courseUsedToday: number;
  courseRemaining: number;
  lecturerDailyLimit: number;
  lecturerUsedToday: number;
  lecturerRemaining: number;
  wouldExceedCourseLimit: boolean;
  wouldExceedLecturerLimit: boolean;
  blocked: boolean;
}

export interface BatchAiPreview {
  courseId: string;
  assignmentId: string;
  assignmentTitle: string;
  courseCode: string;
  courseLanguage: 'en' | 'id';
  model: string;
  eligibleCount: number;
  skippedCount: number;
  skipBreakdown: Partial<Record<BatchAiSkipReason, number>>;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostUsd: number;
  quota: BatchAiQuotaStatus;
  activeBatch: BatchAiJob | null;
  geminiConfigured: boolean;
  /** Active provider route info for gradingDraft */
  providerName?: string;
  providerKind?: 'gemini-builtin' | 'openai-compatible' | 'codex';
  supportsBatchApi?: boolean;
  matrixStatus?: MatrixApprovalStatus;
  matrixApproved?: boolean;
  /** Set when the preview covers one class only: 'unassigned' or a section id. */
  sectionId?: string;
  /** Class name for the scoped preview (null for 'unassigned'). */
  sectionName?: string | null;
  /** Set when the preview targets a live class session instead of an assignment. */
  liveSessionId?: string;
  /** Hard cap on items allowed per single batch run (e.g. 50 written answers for live sessions). */
  maxItemsPerRun?: number;
  /** True when eligibleCount exceeds maxItemsPerRun and the run must be narrowed before starting. */
  capExceeded?: boolean;
}

export interface BatchAiJobItem {
  id: string;
  batchId: string;
  submissionId: string;
  studentName?: string;
  anonymousRef: string;
  requestIndex: number;
  status: BatchAiItemStatus;
  confidenceScore?: number | null;
  confidenceLevel?: BatchAiConfidenceLevel | null;
  flags: BatchAiReviewFlag[];
  inputTokens: number;
  outputTokens: number;
  errorMessage?: string | null;
  retryCount: number;
  processedAt?: string | null;
}

export interface BatchAiJob {
  id: string;
  courseId: string;
  courseCode?: string;
  courseTitle?: string;
  assignmentId: string;
  assignmentTitle?: string;
  initiatedById?: string | null;
  initiatedByName: string;
  initiatorRole: string;
  model: string;
  providerBatchName?: string | null;
  status: BatchAiJobStatus;
  courseLanguage: 'en' | 'id';
  totalItems: number;
  eligibleCount: number;
  skippedCount: number;
  succeededCount: number;
  failedCount: number;
  flaggedCount: number;
  skipBreakdown: Partial<Record<BatchAiSkipReason, number>>;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  actualInputTokens: number;
  actualOutputTokens: number;
  estimatedCostUsd: number;
  actualCostUsd: number;
  errorMessage?: string | null;
  parentBatchId?: string | null;
  startedAt: string;
  completedAt?: string | null;
  cancelledAt?: string | null;
  liveSessionId?: string;
  items?: BatchAiJobItem[];
}

export interface BatchAiLimitOverride {
  id: string;
  scope: 'course' | 'lecturer';
  targetId: string;
  targetLabel?: string;
  dailyItemLimit: number;
  updatedAt: string;
}

export interface BatchAiLimitsConfig {
  defaultCourseDailyLimit: number;
  defaultLecturerDailyLimit: number;
  overrides: BatchAiLimitOverride[];
}

export interface BatchAiAdminOverview {
  limits: BatchAiLimitsConfig;
  totals: {
    batchCount: number;
    totalItemsProcessed: number;
    totalInputTokens: number;
    totalOutputTokens: number;
    totalEstimatedCostUsd: number;
    totalActualCostUsd: number;
  };
  recentBatches: BatchAiJob[];
  courses: Array<{ id: string; code: string; title: string }>;
  lecturers: Array<{ id: string; name: string }>;
}

// ==========================================
// GRADING CONTEXT MATRIX
// ==========================================
export type ContextSourceType =
  | 'rps_outcome'
  | 'course_material'
  | 'standard'
  | 'lecturer_note';

export type ContextLinkRole = 'judge_against' | 'check_content' | 'align_to';

export type MatrixApprovalStatus =
  | 'draft'
  | 'proposed'
  | 'approved'
  | 'approved_rubric_only';

export type GradingRouteBucket = 'ai_suggested' | 'needs_review' | 'blocked';

export type GradingHardFlag =
  | 'too_short'
  | 'off_topic'
  | 'prompt_injection'
  | 'wrong_language'
  | 'unverified_quote'
  | 'borderline_disagreement'
  | 'missing_required_element'
  | 'below_confidence_threshold'
  | 'forced_review_rule';

export type CefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type CefrSkill = 'reading' | 'writing' | 'listening' | 'speaking';

export interface ContextMaterialScope {
  chapter?: string;
  pageRange?: string;
  tag?: string;
}

export interface GradingContextLink {
  id: string;
  matrixId?: string;
  criterionId: string;
  sourceType: ContextSourceType;
  sourceId: string;
  role: ContextLinkRole;
  scope?: ContextMaterialScope | null;
  estimatedTokens?: number;
}

export interface GradingSampleResponse {
  id: string;
  label: string;
  levelLabel?: string;
  text: string;
}

export interface GradingLecturerNotes {
  modelAnswer: string;
  sampleResponses: GradingSampleResponse[];
  includeCommonErrors: boolean;
}

export interface GradingStandard {
  id: string;
  courseId?: string | null;
  isBuiltin: boolean;
  code: string;
  title: string;
  titleId?: string;
  category: 'cefr' | 'custom';
  level?: CefrLevel | string;
  skill?: CefrSkill | string;
  descriptionEn: string;
  descriptionId: string;
  descriptors: string[];
  descriptorsId?: string[];
  createdByName?: string | null;
  createdAt?: string;
}

export type GradingRuleType =
  | 'late_penalty_per_day'
  | 'cap_level_on_condition'
  | 'require_elements'
  | 'force_review_on_condition'
  | 'block_on_condition';

export type RuleConditionKind =
  | 'word_count_lt'
  | 'missing_element'
  | 'late_submission'
  | 'off_topic'
  | 'wrong_language'
  | 'prompt_injection'
  | 'confidence_lt';

export interface AssignmentGradingRule {
  id: string;
  assignmentId?: string;
  ruleType: GradingRuleType;
  criterionId?: string | null;
  enabled: boolean;
  label: string;
  params: {
    /** late_penalty_per_day: points deducted per late day (or percentage if unit='percent') */
    penaltyPointsPerDay?: number;
    maxPenaltyPoints?: number;
    /** cap_level_on_condition & force_review_on_condition & block_on_condition */
    condition?: RuleConditionKind;
    minWords?: number;
    maxLevelLabel?: string;
    confidenceThreshold?: number;
    /** require_elements: comma/array of required keywords or structural cues */
    requiredElements?: string[];
    missingAction?: 'lower_level' | 'flag_review';
    /** block_on_condition triggers */
    blockConditions?: Array<'off_topic' | 'wrong_language' | 'prompt_injection'>;
  };
}

export interface GradingContextMatrix {
  id: string;
  courseId: string;
  assignmentId: string;
  status: MatrixApprovalStatus;
  confidenceThresholdOverride: number | null;
  effectiveConfidenceThreshold: number;
  courseDefaultConfidenceThreshold: number;
  lecturerNotes: GradingLecturerNotes;
  configHash: string;
  approvedById?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  proposedAt?: string | null;
  proposedByModel?: string | null;
  updatedAt?: string;
}

export interface ContextSourceItem {
  id: string;
  sourceType: ContextSourceType;
  code: string;
  title: string;
  subtitle?: string;
  categoryGroup: 'outcomes' | 'materials' | 'standards' | 'notes';
  contentPreview: string;
  fullTextLength: number;
  estimatedTokens: number;
  tags?: string[];
  metadata?: Record<string, unknown>;
}

export interface CriterionBudgetSummary {
  criterionId: string;
  estimatedTokens: number;
  estimatedChars: number;
  tokenLimit: number;
  utilizationPct: number;
  status: 'ok' | 'warning' | 'over_limit';
  linkCount: number;
  longestSourceId?: string | null;
  longestSourceTitle?: string | null;
}

export interface ContextMatrixPayload {
  matrix: GradingContextMatrix;
  links: GradingContextLink[];
  rules: AssignmentGradingRule[];
  sources: ContextSourceItem[];
  standards: GradingStandard[];
  unassessedOutcomes: Array<{ code: string; description: string; kind: 'cpmk' | 'sub_cpmk' }>;
  criterionBudgets: Record<string, CriterionBudgetSummary>;
  rubricHash: string;
  activeProvider: {
    providerId: string;
    providerName: string;
    providerKind: 'gemini-builtin' | 'openai-compatible' | 'codex';
    model: string;
    supportsBatchApi: boolean;
    supportsCaching: boolean;
  };
}

export interface CriterionEvidenceQuote {
  quote: string;
  referenceLabel: string;
  referenceType: 'rubric_level' | 'source';
  sourceId?: string | null;
  verifiedVerbatim: boolean;
  startIndex?: number;
  endIndex?: number;
}

export interface CriterionAppliedRule {
  ruleId: string;
  ruleType: GradingRuleType;
  label: string;
  effect: string;
  pointsDelta?: number;
  cappedToLevel?: string;
  forcedRoute?: GradingRouteBucket;
}

export type CriterionTraceReviewStatus = 'pending' | 'accepted' | 'edited' | 'discarded';

export interface CriterionAiTrace {
  id: string;
  submissionId: string;
  assignmentId: string;
  courseId: string;
  criterionId: string;
  criterionTitle: string;
  chosenLevel: string;
  originalChosenLevel?: string;
  derivedPoints: number;
  finalPoints: number;
  maxPoints: number;
  confidence: number; // 0..100
  oneLineReason: string;
  evidence: CriterionEvidenceQuote[];
  linkedSourceLabels: string[];
  appliedRules: CriterionAppliedRule[];
  hardFlags: GradingHardFlag[];
  routingStatus: GradingRouteBucket;
  routingReasons: string[];
  secondPassRun: boolean;
  secondPassChosenLevel?: string | null;
  secondPassAgreed?: boolean | null;
  matrixConfigHash: string;
  rubricHash: string;
  isStale?: boolean;
  modelUsed?: string | null;
  providerName?: string | null;
  reviewStatus: CriterionTraceReviewStatus;
  lecturerFinalLevel?: string | null;
  lecturerFinalPoints?: number | null;
  reviewedByName?: string | null;
  reviewedAt?: string | null;
  createdAt?: string;
}

export interface AdminCourseAgreementRow {
  courseId: string;
  courseCode: string;
  courseTitle: string;
  defaultConfidenceThreshold: number;
  totalReviews: number;
  acceptedCount: number;
  editedCount: number;
  discardedCount: number;
  exactAgreementRate: number; // 0..100
  avgConfidenceMatched: number | null;
  avgConfidenceEdited: number | null;
  recommendedThreshold: number;
}

export interface AdminAgreementReport {
  totals: {
    totalReviews: number;
    acceptedCount: number;
    editedCount: number;
    discardedCount: number;
    exactAgreementRate: number;
  };
  courses: AdminCourseAgreementRow[];
  recentEvents: Array<{
    id: string;
    courseId: string;
    courseCode?: string;
    assignmentId: string;
    assignmentTitle?: string;
    criterionTitle: string;
    aiChosenLevel: string;
    lecturerFinalLevel: string | null;
    action: CriterionTraceReviewStatus;
    aiConfidence: number;
    actorName: string;
    createdAt: string;
  }>;
}


