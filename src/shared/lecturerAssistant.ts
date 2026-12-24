import type {
  ActivityElement,
  ActivityMeta,
  AssignmentCategory,
  AttendanceStatus,
  LessonType,
  RpsPlan,
} from '../types/lms';
import type { GradeSetupPayload } from './gradeSetup';
import type { CourseItemChangePayload } from './courseItemChange';
import type { PeopleStepPayload } from './peopleStep';
import type { GradingActionPayload } from './gradingAction';
import type { ScoreBatchPayload } from './scoreBatch';

export type LecturerAssistantToolAction =
  | 'chat'
  | 'build_visual'
  | 'draft_rps'
  | 'draft_assignment'
  | 'summarize_results';

export interface LecturerAssistantAttachmentInput {
  fileName: string;
  mimeType: string;
  contentBase64: string;
}

/** A table read from an attached Excel, CSV, PDF or photo. */
export interface AttachedScoreTable {
  fileName: string;
  headers: string[];
  rows: string[][];
}

export const MAX_ATTACHED_TABLE_ROWS = 300;
export const MAX_ATTACHED_TABLE_COLUMNS = 30;

export interface LecturerChatHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

export interface LecturerActivePageContext {
  view?: string;
  courseId?: string;
  assignmentId?: string;
  sessionId?: string;
  lessonId?: string;
}

export type VisualBuilderTargetType = 'lesson' | 'assignment' | 'live_class';

export type VisualBlocksEditMode = 'append' | 'replace';

export type LecturerActionType =
  | 'create_course_with_rps'
  | 'create_lesson'
  | 'create_assignment'
  | 'create_live_session'
  | 'update_visual_blocks'
  | 'create_announcement'
  | 'create_exam'
  | 'create_attendance_session'
  | 'update_attendance_cells'
  | 'update_rps_week'
  | 'update_scores'
  | 'update_grade_setup'
  | 'grading_step'
  | 'change_course_item'
  | 'people_step'
  | 'tidy_files';

export interface CreateCourseWithRpsActionPayload {
  code: string;
  title: string;
  semester?: string;
  termId?: string | null;
  termLabel?: string;
  curriculumSemester?: number | null;
  credits?: number | null;
  scheduleLabel?: string;
  room?: string;
  sourceFileName?: string;
  warnings?: string[];
  plan: RpsPlan;
}

export interface CreateLessonActionPayload {
  title: string;
  topic: string;
  week: number;
  type: LessonType;
  duration: string;
  summary: string;
  elements: ActivityElement[];
  activities?: ActivityMeta[];
}

/** The one class something new is for; no class = every class. */
export interface ForClass {
  sectionId?: string | null;
  className?: string | null;
}

export interface CreateAssignmentActionPayload extends ForClass {
  title: string;
  category: AssignmentCategory;
  dueDate: string;
  dueTime: string;
  points: number;
  brief: string;
  instructions: string[];
  criteria: Array<{
    title: string;
    maxPoints: number;
    exemplary?: string;
    proficient?: string;
    developing?: string;
  }>;
  published?: boolean;
  elements?: ActivityElement[];
  activities?: ActivityMeta[];
}

export interface LiveStarterElementInput {
  type: 'text' | 'mcq' | 'short_answer' | 'writing';
  title: string;
  instruction?: string;
  bodyText?: string;
  options?: string[];
  correctIndex?: number;
  points?: number;
  minWords?: number;
}

export interface CreateLiveSessionActionPayload extends ForClass {
  title: string;
  scheduledDate: string;
  startTime: string;
  durationMinutes: number;
  rpsWeek?: number | null;
  starterElements?: LiveStarterElementInput[];
  elements?: ActivityElement[];
  activities?: ActivityMeta[];
}

export interface UpdateVisualBlocksActionPayload {
  targetType: VisualBuilderTargetType;
  targetId: string;
  targetTitle: string;
  mode: VisualBlocksEditMode;
  existingElementCount: number;
  elements: ActivityElement[];
  activities?: ActivityMeta[];
  changeSummary?: string;
}

export interface CreateAnnouncementActionPayload {
  title: string;
  body: string;
}

export interface CreateExamActionPayload {
  title: string;
  date: string;
  time: string;
  room: string;
}

export interface CreateAttendanceSessionActionPayload extends ForClass {
  title: string;
  date: string;
  prefill: 'present' | 'none';
}

export interface AttendanceChangePreviewRow {
  studentId: string;
  studentName: string;
  studentNim?: string;
  previousStatus?: AttendanceStatus | null;
  status: AttendanceStatus;
  note?: string;
}

export interface UpdateAttendanceCellsActionPayload {
  sessionId: string;
  sessionTitle: string;
  sessionDate: string;
  changes: AttendanceChangePreviewRow[];
}

export interface UpdateRpsWeekActionPayload {
  week: number;
  sectionId?: string;
  isNew?: boolean;
  before?: {
    title?: string;
    topic?: string;
    learningActivity?: string;
    assessmentNote?: string;
    cpmkCodes?: string[];
  };
  title: string;
  topic: string;
  learningActivity: string;
  assessmentNote: string;
  cpmkCodes: string[];
}

/** What tidying the files would do. The full list is read again through the token. */
export interface TidyFilesActionPayload {
  token: string;
  files: number;
  renamed: number;
  /** Exact copies that go to the trash. */
  copies: number;
  folders: Array<{ name: string; count: number }>;
}

export type LecturerActionPayload =
  | CreateCourseWithRpsActionPayload
  | CreateLessonActionPayload
  | CreateAssignmentActionPayload
  | CreateLiveSessionActionPayload
  | UpdateVisualBlocksActionPayload
  | CreateAnnouncementActionPayload
  | CreateExamActionPayload
  | CreateAttendanceSessionActionPayload
  | UpdateAttendanceCellsActionPayload
  | UpdateRpsWeekActionPayload
  | ScoreBatchPayload
  | GradeSetupPayload
  | GradingActionPayload
  | CourseItemChangePayload
  | PeopleStepPayload
  | TidyFilesActionPayload;

export interface LecturerActionProposal {
  id: string;
  actionType: LecturerActionType;
  courseId: string;
  summary: string;
  payload: LecturerActionPayload;
}

export interface ExecutedLecturerActionResult {
  ok: true;
  actionType: LecturerActionType;
  courseId: string;
  createdId: string;
  title: string;
  entityKind:
    | 'course'
    | 'lesson'
    | 'assignment'
    | 'live_session'
    | 'announcement'
    | 'exam'
    | 'attendance'
    | 'rps'
    | 'gradebook'
    | 'file'
    | 'roster'
    | 'question';
  draft?: boolean;
  /** Number of scores saved or students reached. */
  count?: number;
  /** Students for whom it was not possible. */
  failed?: string[];
  /** Set when the action can be taken back, until this moment. */
  undo?: { id: string; expiresAt: string };
  elementCount?: number;
  builderTarget?: {
    targetType: VisualBuilderTargetType;
    targetId: string;
  };
}
