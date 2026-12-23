import type {
  AcademicCalendarEvent,
  AcademicTerm,
  Announcement,
  Assignment,
  AttendanceSession,
  Course,
  CourseExam,
  CourseFile,
  CourseFolder,
  GradebookColumn,
  GradebookEntry,
  ClassGradebook,
  Lesson,
  LiveClassSession,
  PersonalCalendarEvent,
  StudentProfile,
  StudentSectionAssignment,
  Submission,
  WorkspaceCourseSection,
} from '../types/lms';

const CACHE_PREFIX = 'laras_offline_workspace_v1:';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface OfflineWorkspaceSnapshotPayload {
  courses: Course[];
  lessons: Lesson[];
  assignments: Assignment[];
  submissions: Submission[];
  liveSessions: LiveClassSession[];
  attendance: AttendanceSession[];
  files: CourseFile[];
  folders: CourseFolder[];
  announcements: Announcement[];
  exams: CourseExam[];
  personalEvents?: PersonalCalendarEvent[];
  academicTerms?: AcademicTerm[];
  academicCalendarEvents?: AcademicCalendarEvent[];
  gradebookColumns?: GradebookColumn[];
  gradebookEntries?: GradebookEntry[];
  classGradebooks?: ClassGradebook[];
  students: StudentProfile[];
  courseSections?: Record<string, WorkspaceCourseSection[]>;
  studentSections?: Record<string, Record<string, StudentSectionAssignment>>;
}

interface StoredWorkspaceSnapshot {
  version: 1;
  userId: string;
  savedAt: string;
  data: OfflineWorkspaceSnapshotPayload;
}

/**
 * Persists a trimmed read-only workspace snapshot for the signed-in user so the
 * installed PWA can still display Home, Courses, Tasks, Schedule, and Grades
 * when opened without an internet connection.
 */
export function saveOfflineWorkspaceSnapshot(
  userId: string,
  payload: OfflineWorkspaceSnapshotPayload
): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    // Strip heavy extractedText from file metadata so the snapshot stays compact.
    const compactFiles = (payload.files ?? []).map((f) => ({
      ...f,
      extractedText: '',
      aiSuggestions: undefined,
    }));
    const record: StoredWorkspaceSnapshot = {
      version: 1,
      userId,
      savedAt: new Date().toISOString(),
      data: {
        ...payload,
        files: compactFiles,
      },
    };
    const serialized = JSON.stringify(record);
    // Guard against exceeding localStorage quota (~2.5 MB soft cap)
    if (serialized.length > 2_500_000) return;
    localStorage.setItem(`${CACHE_PREFIX}${userId}`, serialized);
  } catch {
    // QuotaExceededError or private browsing — safely ignore
  }
}

export function loadOfflineWorkspaceSnapshot(
  userId: string
): { savedAt: string; data: OfflineWorkspaceSnapshotPayload } | null {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredWorkspaceSnapshot;
    if (!parsed || parsed.version !== 1 || parsed.userId !== userId || !parsed.data) {
      return null;
    }
    const ageMs = Date.now() - Date.parse(parsed.savedAt);
    if (!Number.isFinite(ageMs) || ageMs < 0 || ageMs > CACHE_TTL_MS) {
      localStorage.removeItem(`${CACHE_PREFIX}${userId}`);
      return null;
    }
    return { savedAt: parsed.savedAt, data: parsed.data };
  } catch {
    return null;
  }
}

/** Clears all cached offline workspace snapshots (called on logout, user switch, or impersonation). */
export function clearOfflineWorkspaceCache(): void {
  if (typeof window === 'undefined') return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(CACHE_PREFIX)) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // ignore storage errors
  }
}
