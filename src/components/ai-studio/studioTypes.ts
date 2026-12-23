import type { AISourceRef } from '../../data/api';
import type { ProposalUiStatus } from '../ai/LecturerActionCard';
import type {
  AttachedScoreTable,
  ExecutedLecturerActionResult,
  LecturerActionProposal,
  LecturerAssistantToolAction,
} from '../../shared/lecturerAssistant';

export interface ProposalTurnItem {
  proposal: LecturerActionProposal;
  status: ProposalUiStatus;
  executedResult?: ExecutedLecturerActionResult;
  errorMessage?: string;
  undoing?: boolean;
  undone?: { skipped: string[] };
}

export interface StudioChatTurn {
  id: string;
  role: 'dosen' | 'ai';
  toolAction?: LecturerAssistantToolAction | string;
  text: string;
  attachmentName?: string;
  /** Table from an attached file, so later messages in this chat can still use it. */
  attachedTable?: AttachedScoreTable;
  createdAt?: string;
  modelUsed?: string;
  sources?: AISourceRef[];
  toolsUsed?: string[];
  proposals?: ProposalTurnItem[];
  isError?: boolean;
}

export interface StudioThread {
  id: string;
  courseId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinnedFileIds: string[];
  pinnedRpsWeeks: number[];
  turns: StudioChatTurn[];
}

export const TOOL_LABEL_MAP: Record<string, string> = {
  extract_course_and_rps_from_pdf: 'Ekstrak PDF RPS',
  get_course_overview: 'Ringkasan kelas & RPS',
  list_lessons: 'Daftar materi',
  list_assignments: 'Daftar tugas',
  list_live_sessions: 'Sesi live',
  get_activity_elements: 'Blok Visual Builder',
  get_attendance_summary: 'Presensi',
  get_course_students: 'Daftar mahasiswa',
  get_student_progress: 'Progres mahasiswa',
  get_assignment_submissions: 'Pengumpulan tugas',
  search_course_files: 'Berkas kelas',
  propose_create_lesson: 'Usulan materi visual',
  propose_create_assignment: 'Usulan draf tugas',
  propose_create_live_session: 'Usulan draf live',
  propose_update_visual_blocks: 'Usulan edit blok visual',
  propose_create_announcement: 'Usulan pengumuman',
  propose_create_exam: 'Usulan jadwal ujian',
  propose_create_attendance_session: 'Usulan sesi presensi',
  propose_update_attendance_cells: 'Usulan update presensi',
  propose_update_rps_week: 'Usulan perubahan RPS',
  get_gradebook: 'Tabel nilai',
  propose_scores: 'Usulan nilai',
  propose_grade_table_changes: 'Usulan tabel nilai',
  propose_change_task: 'Usulan ubah tugas',
  propose_change_live_class: 'Usulan ubah kelas live',
  propose_change_file: 'Usulan ubah berkas',
  list_calendar: 'Kalender',
  propose_change_calendar_item: 'Usulan ubah kalender',
  propose_move_students: 'Usulan pindah kelas',
  propose_add_students: 'Usulan tambah mahasiswa',
  propose_remove_students: 'Usulan keluarkan mahasiswa',
  list_questions: 'Pertanyaan mahasiswa',
  propose_answer_question: 'Usulan jawaban',
  propose_ai_grading: 'Penilaian AI',
  propose_accept_suggestions: 'Saran nilai AI',
  propose_save_grades: 'Usulan nilai dan umpan balik',
  propose_share_scores: 'Usulan bagikan nilai',
  propose_revision_request: 'Usulan revisi',
};
