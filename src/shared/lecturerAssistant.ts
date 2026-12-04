import type { AssignmentCategory, AttendanceStatus } from '../types/lms';

export type LecturerAssistantToolAction =
  | 'chat'
  | 'draft_rps'
  | 'draft_assignment'
  | 'summarize_results';

export interface LecturerChatHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

export interface LecturerActivePageContext {
  view?: string;
  courseId?: string;
  assignmentId?: string;
  sessionId?: string;
}

export type LecturerActionType =
  | 'create_assignment'
  | 'create_live_session'
  | 'create_announcement'
  | 'create_exam'
  | 'create_attendance_session'
  | 'update_attendance_cells'
  | 'update_rps_week';

export interface CreateAssignmentActionPayload {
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

export interface CreateLiveSessionActionPayload {
  title: string;
  scheduledDate: string;
  startTime: string;
  durationMinutes: number;
  rpsWeek?: number | null;
  starterElements?: LiveStarterElementInput[];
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

export interface CreateAttendanceSessionActionPayload {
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

export type LecturerActionPayload =
  | CreateAssignmentActionPayload
  | CreateLiveSessionActionPayload
  | CreateAnnouncementActionPayload
  | CreateExamActionPayload
  | CreateAttendanceSessionActionPayload
  | UpdateAttendanceCellsActionPayload
  | UpdateRpsWeekActionPayload;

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
  entityKind: 'assignment' | 'live_session' | 'announcement' | 'exam' | 'attendance' | 'rps';
  draft?: boolean;
}
