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
  initials: string;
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
}

export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused';

export interface AttendanceSession {
  id: string;
  courseId: string;
  title: string;
  date: string;
  records: Record<string, AttendanceStatus>; // studentId -> status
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
  | 'short_answer'
  | 'sort_list'
  | 'pair_match'
  | 'gap_fill'
  | 'passage'
  | 'writing'
  | 'reflection'
  | 'read_confirm'
  | 'explainer';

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
  answerKeyText?: string;
  sortItems?: string[]; // Correct order
  pairs?: { left: string; right: string }[];
  gapTemplate?: string; // Use ___ for blanks
  gapAnswers?: string[];
  passageText?: string;
  minWords?: number;
  explainerSteps?: { heading: string; detail: string }[];
}

export interface ActivityVersion {
  id: string;
  savedAt: string;
  label: string;
  elements: ActivityElement[];
  activities?: ActivityMeta[];
}

export interface LiveStudentAttempt {
  studentId: string;
  checkedInAt: string;
  submittedAt?: string;
  lastSavedAt: string;
  answers: Record<string, unknown>; // elementId -> answer value
  feedback?: string;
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
  versions?: ActivityVersion[];
  updatedAt?: string;
  rubricHash?: string;
}

export type SubmissionStatus = 'not_started' | 'missing' | 'submitted' | 'graded';

export interface SubmissionRevision {
  version: number;
  submittedAt: string;
  mode: 'typed' | 'file' | 'audio' | 'paper_scan';
  textResponse?: string;
  attachmentName?: string;
  audioDurationSec?: number;
  elementAnswers?: Record<string, unknown>;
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
}

export interface PreviousGradeSnapshot {
  score?: number;
  overrideScore?: number;
  overrideReason?: string;
  rubricScores?: Record<string, number>;
  feedback?: string;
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
  gradedAt?: string;
  released: boolean; // Students ONLY see grade & feedback when released === true
  releasedAt?: string;
  isLate?: boolean;
  aiDraft?: AIDraftEvaluation;
  previousGradeSnapshot?: PreviousGradeSnapshot;
  feedbackReadAt?: string;
  feedbackActedOn?: boolean;
  lastActedByAdminId?: string | null;
  lastActedByAdminName?: string | null;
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
  uploadedAt: string;
  extractedText: string;
  attachedToAI: boolean;
  aiSuggestions?: string;
  starred?: boolean;
  tags?: FileTagColor[];
  trashed?: boolean;
  deletedAt?: string | null;
  versions: FileVersion[];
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
  language: LanguageCode;
  mustChangePassword?: boolean;
  activatedBy?: string;
  activatedAt?: string;
  practiceSessionsCount: number;
  feedbackUptakeRate: number;
}

export interface ClassMeeting {
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  room: string;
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
}

export type GradebookColumnSourceType =
  | 'assignment'
  | 'live_session'
  | 'attendance'
  | 'manual';

export interface GradebookColumn {
  id: string;
  courseId: string;
  sourceType: GradebookColumnSourceType;
  sourceId: string | null;
  title: string;
  componentCode: string | null;
  maxPoints: number;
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

export type GradebookBulkAction =
  | 'set_missing_zero'
  | 'clear_zeros'
  | 'excuse_missing';

export type GradebookCsvScope = 'summary' | 'detailed';

export type ToastTone = 'success' | 'info' | 'error' | 'milestone';

export interface ToastMessage {
  id: string;
  message: string;
  tone?: ToastTone;
  durationMs?: number;
}
