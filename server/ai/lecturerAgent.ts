import * as assignmentsRepo from '../repositories/assignmentsRepo.ts';
import * as auditRepo from '../repositories/auditRepo.ts';
import * as coursesRepo from '../repositories/coursesRepo.ts';
import * as courseSectionsRepo from '../repositories/courseSectionsRepo.ts';
import * as enrollmentsRepo from '../repositories/enrollmentsRepo.ts';
import * as filesRepo from '../repositories/filesRepo.ts';
import * as liveSessionsRepo from '../repositories/liveSessionsRepo.ts';
import * as submissionsRepo from '../repositories/submissionsRepo.ts';
import { runAgenticChatWithAI, type AgentChatMessage, type AgentToolDeclaration } from '../aiService.ts';
import { createDefaultElement } from '../../src/data/builderCatalog.ts';
import { buildDocFromGroups } from '../../src/shared/activityBuilder.ts';
import type {
  ActivityElement,
  AssignmentCategory,
  AttendanceCellChange,
  AttendanceStatus,
  CourseSection,
} from '../../src/types/lms.ts';
import type {
  AttendanceChangePreviewRow,
  CreateAnnouncementActionPayload,
  CreateAssignmentActionPayload,
  CreateAttendanceSessionActionPayload,
  CreateExamActionPayload,
  CreateLiveSessionActionPayload,
  ExecutedLecturerActionResult,
  LecturerActionPayload,
  LecturerActionProposal,
  LecturerActionType,
  LecturerActivePageContext,
  LecturerAssistantToolAction,
  LecturerChatHistoryItem,
  LiveStarterElementInput,
  UpdateAttendanceCellsActionPayload,
  UpdateRpsWeekActionPayload,
} from '../../src/shared/lecturerAssistant.ts';

const VALID_ASSIGNMENT_CATEGORIES = new Set<AssignmentCategory>([
  'Assignments',
  'Quizzes',
  'Midterm',
  'Final',
  'Labs',
  'Essays',
]);

function defaultDatePlusDays(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function normalizeIsoDate(raw: unknown, fallbackDays: number): string {
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  return defaultDatePlusDays(fallbackDays);
}

function normalizeString(raw: unknown, fallback = '', maxLen = 4000): string {
  if (typeof raw !== 'string') return fallback;
  return raw.trim().slice(0, maxLen);
}

function normalizeAssignmentPayload(raw: Record<string, unknown>): CreateAssignmentActionPayload {
  const title = normalizeString(raw.title, 'Tugas Baru', 200);
  const rawCat = normalizeString(raw.category, 'Assignments', 40) as AssignmentCategory;
  const category: AssignmentCategory = VALID_ASSIGNMENT_CATEGORIES.has(rawCat)
    ? rawCat
    : 'Assignments';
  const dueDate = normalizeIsoDate(raw.dueDate, 7);
  const dueTime = normalizeString(raw.dueTime, '23:59', 20) || '23:59';
  const rawPoints = Number(raw.points);
  const points = Number.isFinite(rawPoints) ? Math.max(1, Math.min(1000, Math.round(rawPoints))) : 100;
  const brief = normalizeString(raw.brief, '', 3000);
  const instructions = Array.isArray(raw.instructions)
    ? raw.instructions
        .map((item) => normalizeString(item, '', 600))
        .filter(Boolean)
        .slice(0, 12)
    : [];
  const criteria = Array.isArray(raw.criteria)
    ? raw.criteria
        .map((item) => {
          if (!item || typeof item !== 'object') return null;
          const rec = item as Record<string, unknown>;
          const cTitle = normalizeString(rec.title, '', 160);
          if (!cTitle) return null;
          const maxPts = Number(rec.maxPoints);
          return {
            title: cTitle,
            maxPoints: Number.isFinite(maxPts) ? Math.max(1, Math.min(1000, Math.round(maxPts))) : 25,
            exemplary: normalizeString(rec.exemplary, '', 400) || undefined,
            proficient: normalizeString(rec.proficient, '', 400) || undefined,
            developing: normalizeString(rec.developing, '', 400) || undefined,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .slice(0, 10)
    : [];

  return {
    title,
    category,
    dueDate,
    dueTime,
    points: criteria.length > 0 ? criteria.reduce((sum, c) => sum + c.maxPoints, 0) : points,
    brief,
    instructions,
    criteria,
    published: false,
  };
}

function normalizeStarterElements(raw: unknown): LiveStarterElementInput[] {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set(['text', 'mcq', 'short_answer', 'writing']);
  return raw
    .map((item): LiveStarterElementInput | null => {
      if (!item || typeof item !== 'object') return null;
      const rec = item as Record<string, unknown>;
      const type = normalizeString(rec.type, '', 30);
      if (!allowed.has(type)) return null;
      const title = normalizeString(rec.title, 'Aktivitas', 200);
      const instruction = normalizeString(rec.instruction, '', 600) || undefined;
      const bodyText = normalizeString(rec.bodyText, '', 2000) || undefined;
      const options = Array.isArray(rec.options)
        ? rec.options.map((o) => normalizeString(o, '', 300)).filter(Boolean).slice(0, 6)
        : undefined;
      const correctIndex =
        typeof rec.correctIndex === 'number' && Number.isInteger(rec.correctIndex)
          ? Math.max(0, Math.min((options?.length ?? 1) - 1, rec.correctIndex))
          : undefined;
      const points =
        typeof rec.points === 'number' && Number.isFinite(rec.points)
          ? Math.max(0, Math.min(100, Math.round(rec.points)))
          : undefined;
      const minWords =
        typeof rec.minWords === 'number' && Number.isFinite(rec.minWords)
          ? Math.max(10, Math.min(2000, Math.round(rec.minWords)))
          : undefined;
      return {
        type: type as LiveStarterElementInput['type'],
        title,
        instruction,
        bodyText,
        options,
        correctIndex,
        points,
        minWords,
      };
    })
    .filter((x): x is LiveStarterElementInput => x !== null)
    .slice(0, 8);
}

function normalizeLiveSessionPayload(raw: Record<string, unknown>): CreateLiveSessionActionPayload {
  const title = normalizeString(raw.title, 'Sesi Kelas Live Baru', 200);
  const scheduledDate = normalizeIsoDate(raw.scheduledDate, 1);
  const startTime = normalizeString(raw.startTime, '09:00', 20) || '09:00';
  const rawDur = Number(raw.durationMinutes);
  const durationMinutes = Number.isFinite(rawDur)
    ? Math.max(15, Math.min(240, Math.round(rawDur)))
    : 60;
  const rawWeek = raw.rpsWeek === null || raw.rpsWeek === undefined ? null : Number(raw.rpsWeek);
  const rpsWeek =
    rawWeek !== null && Number.isInteger(rawWeek) && rawWeek >= 1 && rawWeek <= 24 ? rawWeek : null;
  const starterElements = normalizeStarterElements(raw.starterElements);

  return {
    title,
    scheduledDate,
    startTime,
    durationMinutes,
    rpsWeek,
    ...(starterElements.length > 0 ? { starterElements } : {}),
  };
}

function normalizeAnnouncementPayload(raw: Record<string, unknown>): CreateAnnouncementActionPayload {
  return {
    title: normalizeString(raw.title, 'Pengumuman Kelas', 200),
    body: normalizeString(raw.body, '', 4000),
  };
}

function normalizeExamPayload(raw: Record<string, unknown>): CreateExamActionPayload {
  return {
    title: normalizeString(raw.title, 'Ujian', 200),
    date: normalizeIsoDate(raw.date, 14),
    time: normalizeString(raw.time, '09:00', 30) || '09:00',
    room: normalizeString(raw.room, 'TBA', 120) || 'TBA',
  };
}

function normalizeAttendancePayload(raw: Record<string, unknown>): CreateAttendanceSessionActionPayload {
  const prefill = raw.prefill === 'none' ? 'none' : 'present';
  return {
    title: normalizeString(raw.title, 'Pertemuan Kelas', 200),
    date: normalizeIsoDate(raw.date, 0),
    prefill,
  };
}

const LECTURER_AGENT_TOOLS: AgentToolDeclaration[] = [
  {
    name: 'get_course_overview',
    description:
      'Get the selected course details, schedule, enrolled student count, class sections, CPL/CPMK outcomes, and weekly RPS plan.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'list_assignments',
    description:
      'List all assignments (tugas) in the selected course with due dates, points, published status, and submission/grading statistics.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'list_live_sessions',
    description:
      'List all live class sessions in the selected course with scheduled dates, times, status, RPS week, and student check-in/submission counts.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_attendance_summary',
    description:
      'Get recent attendance sessions and present/late/absent/excused counts for the selected course.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'get_course_students',
    description:
      'Get the enrolled student roster (name, NIM, major, year) for the selected course. Optionally filter by a search query.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Optional substring to filter student name or NIM.',
        },
      },
    },
  },
  {
    name: 'search_course_files',
    description:
      'Search or list uploaded files in the selected course, returning file names, visibility, and extracted text snippets.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Optional keyword to search in file names or extracted text.',
        },
      },
    },
  },
  {
    name: 'propose_create_assignment',
    description:
      'Propose creating a new DRAFT assignment (tugas) for the lecturer to review and confirm. Never publishes immediately. Use this whenever the lecturer asks to create or draft a tugas/assignment.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Clear assignment title.' },
        category: {
          type: 'string',
          enum: ['Assignments', 'Quizzes', 'Midterm', 'Final', 'Labs', 'Essays'],
          description: 'Assignment category.',
        },
        dueDate: { type: 'string', description: 'Due date in YYYY-MM-DD format.' },
        dueTime: { type: 'string', description: 'Due time such as 23:59 or 11:59 PM.' },
        points: { type: 'integer', description: 'Total points (e.g. 100).' },
        brief: { type: 'string', description: 'Short assignment overview/brief.' },
        instructions: {
          type: 'array',
          items: { type: 'string' },
          description: 'Step-by-step instructions for students.',
        },
        criteria: {
          type: 'array',
          description: 'Rubric criteria.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              maxPoints: { type: 'integer' },
              exemplary: { type: 'string' },
              proficient: { type: 'string' },
              developing: { type: 'string' },
            },
            required: ['title', 'maxPoints'],
          },
        },
      },
      required: ['title', 'brief'],
    },
  },
  {
    name: 'propose_create_live_session',
    description:
      'Propose creating a new DRAFT live class session for the lecturer to review and confirm. Use this whenever the lecturer asks to create, schedule, or set up a live class session.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Live session title.' },
        scheduledDate: { type: 'string', description: 'Session date in YYYY-MM-DD format.' },
        startTime: { type: 'string', description: 'Start time in HH:MM 24h format (e.g. 09:00).' },
        durationMinutes: { type: 'integer', description: 'Duration in minutes (15-240, default 60).' },
        rpsWeek: { type: 'integer', description: 'Optional RPS week number (1-16).' },
        starterElements: {
          type: 'array',
          description: 'Optional starter activity blocks to include inside the live session.',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['text', 'mcq', 'short_answer', 'writing'] },
              title: { type: 'string' },
              instruction: { type: 'string' },
              bodyText: { type: 'string' },
              options: { type: 'array', items: { type: 'string' } },
              correctIndex: { type: 'integer' },
              points: { type: 'integer' },
              minWords: { type: 'integer' },
            },
            required: ['type', 'title'],
          },
        },
      },
      required: ['title', 'scheduledDate', 'startTime'],
    },
  },
  {
    name: 'propose_create_announcement',
    description:
      'Propose posting a course announcement for the lecturer to review and confirm.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Announcement headline.' },
        body: { type: 'string', description: 'Full announcement body text.' },
      },
      required: ['title', 'body'],
    },
  },
  {
    name: 'propose_create_exam',
    description:
      'Propose scheduling a course exam (UTS/UAS/quiz exam) on the course calendar for lecturer confirmation.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Exam title (e.g. UTS Schreiben A1).' },
        date: { type: 'string', description: 'Exam date in YYYY-MM-DD format.' },
        time: { type: 'string', description: 'Exam time (e.g. 09:00 - 10:30).' },
        room: { type: 'string', description: 'Room or location.' },
      },
      required: ['title', 'date', 'time'],
    },
  },
  {
    name: 'propose_create_attendance_session',
    description:
      'Propose creating a new attendance session for a class date (optionally prefilled with all students present) for lecturer confirmation.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Attendance session title (e.g. Pertemuan 8).' },
        date: { type: 'string', description: 'Session date in YYYY-MM-DD format.' },
        prefill: {
          type: 'string',
          enum: ['present', 'none'],
          description: 'Whether to prefill all enrolled students as present or leave blank.',
        },
      },
      required: ['title', 'date'],
    },
  },
  {
    name: 'propose_update_attendance_cells',
    description:
      'Propose bulk or targeted attendance updates on an existing attendance session (with diff preview) for lecturer confirmation. Call get_attendance_summary and get_course_students first to get sessionId and studentIds. Supports setting defaultStatus for everyone plus specific student overrides.',
    parameters: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Existing attendance session ID from get_attendance_summary.',
        },
        defaultStatus: {
          type: 'string',
          enum: ['present', 'late', 'absent', 'excused'],
          description: 'Optional status applied to all enrolled students unless overridden in changes.',
        },
        changes: {
          type: 'array',
          description: 'Specific student attendance status updates.',
          items: {
            type: 'object',
            properties: {
              studentId: { type: 'string' },
              status: { type: 'string', enum: ['present', 'late', 'absent', 'excused'] },
              note: { type: 'string', description: 'Optional short note (max 200 chars).' },
            },
            required: ['studentId', 'status'],
          },
        },
      },
      required: ['sessionId'],
    },
  },
  {
    name: 'propose_update_rps_week',
    description:
      'Propose updating an existing RPS week or adding a new RPS week (with before/after diff preview) for lecturer confirmation. Call get_course_overview first to inspect existing RPS weeks and CPMK codes.',
    parameters: {
      type: 'object',
      properties: {
        week: { type: 'integer', description: 'RPS week number (1-24).' },
        title: { type: 'string', description: 'Week title.' },
        topic: { type: 'string', description: 'Main topic covered in this week.' },
        learningActivity: { type: 'string', description: 'Planned learning activity.' },
        assessmentNote: { type: 'string', description: 'Formative or summative assessment note.' },
        cpmkCodes: {
          type: 'array',
          items: { type: 'string' },
          description: 'Aligned CPMK codes (e.g. ["CPMK-1"]).',
        },
      },
      required: ['week', 'title', 'topic'],
    },
  },
];

export async function runLecturerAssistantAgent(params: {
  lecturer: { id: string; name: string };
  courseId: string;
  message: string;
  toolAction: LecturerAssistantToolAction;
  history?: LecturerChatHistoryItem[];
  activeContext?: LecturerActivePageContext;
  pinnedFileIds?: string[];
  pinnedRpsWeeks?: number[];
  signal?: AbortSignal;
}): Promise<{
  output: string;
  modelUsed: string;
  providerName: string;
  sources: Array<{ fileId: string; fileName: string; section: string }>;
  toolsUsed: string[];
  proposedActions: LecturerActionProposal[];
}> {
  const {
    lecturer,
    courseId,
    message,
    toolAction,
    history,
    activeContext,
    pinnedFileIds,
    pinnedRpsWeeks,
    signal,
  } = params;

  const cleanPinnedFileIds = Array.isArray(pinnedFileIds)
    ? Array.from(new Set(pinnedFileIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))).slice(0, 8)
    : [];
  const cleanPinnedWeeks = Array.isArray(pinnedRpsWeeks)
    ? Array.from(new Set(pinnedRpsWeeks.filter((w): w is number => typeof w === 'number' && Number.isInteger(w) && w >= 1 && w <= 32))).slice(0, 8)
    : [];

  const [courseRow, contextFiles, allCourseFiles] = await Promise.all([
    coursesRepo.findCourseRowById(courseId),
    filesRepo.listCourseContextFiles(courseId),
    cleanPinnedFileIds.length > 0 ? filesRepo.listFilesForCourses([courseId]) : Promise.resolve([]),
  ]);

  const pinnedFileSet = new Set(cleanPinnedFileIds);
  const pinnedFiles = allCourseFiles.filter((f) => pinnedFileSet.has(f.id) && !f.trashed);

  const sourceMap = new Map<string, { fileId: string; fileName: string; section: string }>();
  for (const file of [...pinnedFiles, ...contextFiles]) {
    if (sourceMap.has(file.id)) continue;
    const text = (file.extractedText ?? '').trim();
    if (text) {
      sourceMap.set(file.id, {
        fileId: file.id,
        fileName: file.name,
        section: text.slice(0, 3500),
      });
    } else if (pinnedFileSet.has(file.id)) {
      sourceMap.set(file.id, {
        fileId: file.id,
        fileName: file.name,
        section: `(Pinned file: ${file.name}, kind: ${file.kind}, size: ${file.size} — no extracted text available)`,
      });
    }
  }
  const sources = Array.from(sourceMap.values());

  const proposedActions: LecturerActionProposal[] = [];

  const todayIso = new Date().toISOString().slice(0, 10);
  const modeGuidance =
    toolAction === 'draft_rps'
      ? 'Mode focus: Draft or refine a structured weekly RPS aligned to CPL and CPMK outcomes.'
      : toolAction === 'draft_assignment'
      ? 'Mode focus: Help design an assignment (tugas) with clear brief, instructions, and rubric. Call `propose_create_assignment` so the lecturer can create it as a draft in one click.'
      : toolAction === 'summarize_results'
      ? 'Mode focus: Call `list_assignments`, `list_live_sessions`, and `get_attendance_summary` first to inspect real class performance, then summarize key findings and 2 concrete next steps.'
      : 'Mode focus: General teaching co-pilot. Use read tools whenever answering questions about assignments, live sessions, students, attendance, RPS, or files. Use `propose_*` tools whenever the lecturer asks to create a tugas, live session, announcement, exam, or attendance session.';

  const pinnedWeekText =
    cleanPinnedWeeks.length > 0 && courseRow
      ? (() => {
          const sections = Array.isArray(courseRow.sections)
            ? (courseRow.sections as CourseSection[])
            : [];
          const matched = sections.filter((s) => cleanPinnedWeeks.includes(s.week));
          if (matched.length === 0) return '';
          return `\nPinned RPS weeks focused by lecturer:\n${matched
            .map(
              (s) =>
                `- Week ${s.week}${s.date ? ` (${s.date})` : ''}: ${s.title} | Topic: ${s.topic} | Activity: ${s.learningActivity || '-'} | Assessment: ${s.assessmentNote || '-'} | CPMK: ${(s.cpmkCodes ?? []).join(', ') || '-'}`
            )
            .join('\n')}`;
        })()
      : '';

  const fileContextText =
    sources.length > 0
      ? `\nAttached AI-context & pinned course files:\n${sources
          .map((s) => `--- ${s.fileName} ---\n${s.section}`)
          .join('\n\n')}`
      : '';

  const pageContextNote = activeContext?.view
    ? `\nLecturer is currently viewing: ${activeContext.view}${
        activeContext.assignmentId ? ` (assignmentId: ${activeContext.assignmentId})` : ''
      }${activeContext.sessionId ? ` (sessionId: ${activeContext.sessionId})` : ''}.`
    : '';

  const systemInstruction = [
    `You are LARAS's Lecturer AI Co-Pilot (laraslernen.com) assisting ${lecturer.name}.`,
    `Today's date is ${todayIso}.`,
    courseRow
      ? `Active course: ${courseRow.code} — ${courseRow.title} (${courseRow.semester}, schedule: ${courseRow.scheduleLabel}).`
      : `Active course ID: ${courseId}.`,
    pageContextNote,
    modeGuidance,
    'Rules:',
    '- Reply in the same language the lecturer uses (Indonesian, English, or German).',
    '- Always use the read tools to check real course data before citing counts, scores, dates, or student names.',
    '- When asked to create a tugas (assignment), live session, announcement, exam, or attendance session, ALWAYS call the corresponding `propose_*` tool so the lecturer gets an interactive confirmation card. Never pretend an item was already saved before the lecturer confirms the card.',
    '- Format replies cleanly with concise Markdown (short paragraphs, bullet lists, tables when comparing items, bold labels). Do not dump raw JSON.',
    pinnedWeekText,
    fileContextText,
  ]
    .filter(Boolean)
    .join('\n');

  const sanitizedHistory: AgentChatMessage[] = (Array.isArray(history) ? history : [])
    .filter(
      (item): item is LecturerChatHistoryItem =>
        Boolean(item) &&
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.text === 'string' &&
        item.text.trim().length > 0
    )
    .slice(-14)
    .map((item) => ({
      role: item.role,
      text: item.text.trim().slice(0, 4000),
    }));

  const messages: AgentChatMessage[] = [...sanitizedHistory, { role: 'user', text: message.trim() }];

  const result = await runAgenticChatWithAI({
    feature: 'lecturerAssistant',
    systemInstruction,
    messages,
    tools: LECTURER_AGENT_TOOLS,
    maxSteps: 5,
    lecturerId: lecturer.id,
    signal,
    onToolCall: async (name, args) => {
      switch (name) {
        case 'get_course_overview': {
          const [course, sectionsListing, enrolledCounts] = await Promise.all([
            coursesRepo.findCourseRowById(courseId),
            courseSectionsRepo.listSectionsWithCounts(courseId),
            enrollmentsRepo.countActiveEnrollmentsByCourse([courseId]),
          ]);
          if (!course) return { error: 'Course not found.' };
          const mapped = coursesRepo.mapCourseRow(course, enrolledCounts[courseId] ?? 0);
          return {
            code: mapped.code,
            title: mapped.title,
            semester: mapped.semester,
            scheduleLabel: mapped.scheduleLabel,
            room: mapped.meeting?.room ?? '',
            enrolledCount: mapped.enrolledCount,
            classSections: sectionsListing.sections.map((s) => ({
              id: s.id,
              name: s.name,
              studentCount: s.studentCount,
            })),
            cplOutcomes: mapped.cplOutcomes,
            cpmkOutcomes: mapped.cpmkOutcomes,
            rpsWeeks: mapped.sections.map((sec) => ({
              week: sec.week,
              title: sec.title,
              topic: sec.topic,
              cpmkCodes: sec.cpmkCodes,
              assessmentNote: sec.assessmentNote,
            })),
          };
        }

        case 'list_assignments': {
          const [asgs, subs] = await Promise.all([
            assignmentsRepo.listAssignmentsForCourses([courseId]),
            submissionsRepo.listSubmissionsForCourses([courseId]),
          ]);
          return {
            count: asgs.length,
            assignments: asgs.map((a) => {
              const aSubs = subs.filter((s) => s.assignmentId === a.id);
              const submitted = aSubs.filter((s) => s.status === 'submitted' || s.status === 'graded');
              const graded = aSubs.filter((s) => s.status === 'graded' && typeof s.score === 'number');
              const released = aSubs.filter((s) => s.released);
              const avgScore =
                graded.length > 0
                  ? Math.round(
                      (graded.reduce((sum, s) => sum + (s.overrideScore ?? s.score ?? 0), 0) /
                        graded.length) *
                        10
                    ) / 10
                  : null;
              return {
                id: a.id,
                title: a.title,
                category: a.category,
                dueDate: a.dueDate,
                dueTime: a.dueTime,
                points: a.points,
                published: a.published,
                submittedCount: submitted.length,
                gradedCount: graded.length,
                releasedCount: released.length,
                averageScore: avgScore,
              };
            }),
          };
        }

        case 'list_live_sessions': {
          const sessions = await liveSessionsRepo.listLiveSessionsForCourses([courseId]);
          return {
            count: sessions.length,
            liveSessions: sessions.map((s) => {
              const attempts = Object.values(s.attempts ?? {});
              const submitted = attempts.filter((a) => Boolean(a.submittedAt));
              const graded = attempts.filter((a) => typeof a.score === 'number');
              return {
                id: s.id,
                title: s.title,
                scheduledDate: s.scheduledDate,
                startTime: s.startTime,
                durationMinutes: s.durationMinutes,
                rpsWeek: s.rpsWeek ?? null,
                status: s.status,
                elementCount: s.elements.length,
                checkedInCount: attempts.length,
                submittedCount: submitted.length,
                gradedCount: graded.length,
                resultsReleased: Boolean(s.resultsReleasedAt),
              };
            }),
          };
        }

        case 'get_attendance_summary': {
          const [sessions, enrolledCounts] = await Promise.all([
            enrollmentsRepo.listAttendanceForCourses([courseId]),
            enrollmentsRepo.countActiveEnrollmentsByCourse([courseId]),
          ]);
          const sorted = [...sessions].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 15);
          return {
            enrolledCount: enrolledCounts[courseId] ?? 0,
            totalSessions: sessions.length,
            recentSessions: sorted.map((s) => {
              const vals = Object.values(s.records);
              return {
                id: s.id,
                title: s.title,
                date: s.date,
                present: vals.filter((v) => v === 'present').length,
                late: vals.filter((v) => v === 'late').length,
                absent: vals.filter((v) => v === 'absent').length,
                excused: vals.filter((v) => v === 'excused').length,
              };
            }),
          };
        }

        case 'get_course_students': {
          const q = normalizeString(args.query, '', 100).toLowerCase();
          const allStudents = await enrollmentsRepo.listStudentsForCourses([courseId]);
          const filtered = q
            ? allStudents.filter(
                (s) =>
                  s.name.toLowerCase().includes(q) ||
                  (s.nim ?? '').toLowerCase().includes(q)
              )
            : allStudents;
          return {
            totalEnrolled: allStudents.length,
            returned: Math.min(filtered.length, 60),
            students: filtered.slice(0, 60).map((s) => ({
              id: s.id,
              name: s.name,
              nim: s.nim ?? '',
              major: s.major ?? '',
              year: s.year ?? '',
            })),
          };
        }

        case 'search_course_files': {
          const q = normalizeString(args.query, '', 120).toLowerCase();
          const allFiles = await filesRepo.listFilesForCourses([courseId]);
          const activeFiles = allFiles.filter((f) => !f.trashed);
          const matched = q
            ? activeFiles.filter(
                (f) =>
                  f.name.toLowerCase().includes(q) ||
                  (f.extractedText ?? '').toLowerCase().includes(q)
              )
            : activeFiles;
          return {
            totalFiles: activeFiles.length,
            files: matched.slice(0, 15).map((f) => ({
              id: f.id,
              name: f.name,
              kind: f.kind,
              visibility: f.visibility,
              attachedToAI: f.attachedToAI,
              snippet: (f.extractedText ?? '').trim().slice(0, 400),
            })),
          };
        }

        case 'propose_create_assignment': {
          const payload = normalizeAssignmentPayload(args);
          const proposal: LecturerActionProposal = {
            id: `prop-${Date.now().toString(36)}-${proposedActions.length + 1}`,
            actionType: 'create_assignment',
            courseId,
            summary: `Create draft tugas "${payload.title}" (${payload.points} pts, due ${payload.dueDate})`,
            payload,
          };
          proposedActions.push(proposal);
          return {
            status: 'proposed',
            proposalId: proposal.id,
            actionType: proposal.actionType,
            message: 'Draft assignment proposal card queued for lecturer confirmation.',
          };
        }

        case 'propose_create_live_session': {
          const payload = normalizeLiveSessionPayload(args);
          const proposal: LecturerActionProposal = {
            id: `prop-${Date.now().toString(36)}-${proposedActions.length + 1}`,
            actionType: 'create_live_session',
            courseId,
            summary: `Create draft live session "${payload.title}" on ${payload.scheduledDate} at ${payload.startTime}`,
            payload,
          };
          proposedActions.push(proposal);
          return {
            status: 'proposed',
            proposalId: proposal.id,
            actionType: proposal.actionType,
            message: 'Draft live session proposal card queued for lecturer confirmation.',
          };
        }

        case 'propose_create_announcement': {
          const payload = normalizeAnnouncementPayload(args);
          const proposal: LecturerActionProposal = {
            id: `prop-${Date.now().toString(36)}-${proposedActions.length + 1}`,
            actionType: 'create_announcement',
            courseId,
            summary: `Post announcement "${payload.title}"`,
            payload,
          };
          proposedActions.push(proposal);
          return {
            status: 'proposed',
            proposalId: proposal.id,
            actionType: proposal.actionType,
            message: 'Announcement proposal card queued for lecturer confirmation.',
          };
        }

        case 'propose_create_exam': {
          const payload = normalizeExamPayload(args);
          const proposal: LecturerActionProposal = {
            id: `prop-${Date.now().toString(36)}-${proposedActions.length + 1}`,
            actionType: 'create_exam',
            courseId,
            summary: `Schedule exam "${payload.title}" on ${payload.date} (${payload.time})`,
            payload,
          };
          proposedActions.push(proposal);
          return {
            status: 'proposed',
            proposalId: proposal.id,
            actionType: proposal.actionType,
            message: 'Exam schedule proposal card queued for lecturer confirmation.',
          };
        }

        case 'propose_create_attendance_session': {
          const payload = normalizeAttendancePayload(args);
          const proposal: LecturerActionProposal = {
            id: `prop-${Date.now().toString(36)}-${proposedActions.length + 1}`,
            actionType: 'create_attendance_session',
            courseId,
            summary: `Create attendance session "${payload.title}" on ${payload.date}`,
            payload,
          };
          proposedActions.push(proposal);
          return {
            status: 'proposed',
            proposalId: proposal.id,
            actionType: proposal.actionType,
            message: 'Attendance session proposal card queued for lecturer confirmation.',
          };
        }

        case 'propose_update_attendance_cells': {
          const VALID_STATUSES = new Set<AttendanceStatus>(['present', 'late', 'absent', 'excused']);
          const requestedSessionId = normalizeString(args.sessionId, '', 120);
          const [attSessions, enrolledStudents] = await Promise.all([
            enrollmentsRepo.listAttendanceForCourses([courseId]),
            enrollmentsRepo.listStudentsForCourses([courseId]),
          ]);
          const targetSession =
            attSessions.find((s) => s.id === requestedSessionId) ??
            [...attSessions].sort((a, b) => b.date.localeCompare(a.date))[0];
          if (!targetSession) {
            return {
              error: 'No attendance session exists yet for this course. Use propose_create_attendance_session first.',
            };
          }

          const studentById = new Map(enrolledStudents.map((s) => [s.id, s]));
          const defaultStatusRaw = normalizeString(args.defaultStatus, '', 20) as AttendanceStatus;
          const defaultStatus = VALID_STATUSES.has(defaultStatusRaw) ? defaultStatusRaw : null;

          const overrideMap = new Map<string, { status: AttendanceStatus; note?: string }>();
          if (Array.isArray(args.changes)) {
            for (const item of args.changes) {
              if (!item || typeof item !== 'object') continue;
              const rec = item as Record<string, unknown>;
              const sid = normalizeString(rec.studentId, '', 120);
              const st = normalizeString(rec.status, '', 20) as AttendanceStatus;
              if (!sid || !studentById.has(sid) || !VALID_STATUSES.has(st)) continue;
              const note = normalizeString(rec.note, '', 200) || undefined;
              overrideMap.set(sid, { status: st, note });
            }
          }

          const previewRows: AttendanceChangePreviewRow[] = [];
          if (defaultStatus) {
            for (const stu of enrolledStudents) {
              const prev = (targetSession.records[stu.id] as AttendanceStatus | undefined) ?? null;
              const ov = overrideMap.get(stu.id);
              const nextStatus = ov ? ov.status : defaultStatus;
              const nextNote = ov?.note;
              if (prev !== nextStatus || nextNote !== undefined) {
                previewRows.push({
                  studentId: stu.id,
                  studentName: stu.name,
                  studentNim: stu.nim ?? undefined,
                  previousStatus: prev,
                  status: nextStatus,
                  ...(nextNote ? { note: nextNote } : {}),
                });
              }
            }
          } else {
            for (const [sid, ov] of overrideMap.entries()) {
              const stu = studentById.get(sid)!;
              const prev = (targetSession.records[sid] as AttendanceStatus | undefined) ?? null;
              previewRows.push({
                studentId: sid,
                studentName: stu.name,
                studentNim: stu.nim ?? undefined,
                previousStatus: prev,
                status: ov.status,
                ...(ov.note ? { note: ov.note } : {}),
              });
            }
          }

          if (previewRows.length === 0) {
            return {
              error: 'No valid student attendance changes were resolved. Verify student IDs via get_course_students.',
            };
          }

          const payload: UpdateAttendanceCellsActionPayload = {
            sessionId: targetSession.id,
            sessionTitle: targetSession.title,
            sessionDate: targetSession.date,
            changes: previewRows,
          };
          const proposal: LecturerActionProposal = {
            id: `prop-${Date.now().toString(36)}-${proposedActions.length + 1}`,
            actionType: 'update_attendance_cells',
            courseId,
            summary: `Update attendance for ${previewRows.length} student(s) in "${targetSession.title}" (${targetSession.date})`,
            payload,
          };
          proposedActions.push(proposal);
          return {
            status: 'proposed',
            proposalId: proposal.id,
            actionType: proposal.actionType,
            changedCount: previewRows.length,
            message: 'Bulk attendance diff card queued for lecturer confirmation.',
          };
        }

        case 'propose_update_rps_week': {
          const rawWeek = Number(args.week);
          const week = Number.isInteger(rawWeek) ? Math.max(1, Math.min(24, rawWeek)) : 1;
          const courseRow = await coursesRepo.findCourseRowById(courseId);
          const existingSections = (courseRow?.sections as CourseSection[] | undefined) ?? [];
          const existing = existingSections.find((s) => s.week === week);

          const cpmkCodes = Array.isArray(args.cpmkCodes)
            ? args.cpmkCodes.map((c) => normalizeString(c, '', 40)).filter(Boolean).slice(0, 8)
            : existing?.cpmkCodes ?? [];

          const payload: UpdateRpsWeekActionPayload = {
            week,
            ...(existing ? { sectionId: existing.id, isNew: false } : { isNew: true }),
            ...(existing
              ? {
                  before: {
                    title: existing.title,
                    topic: existing.topic,
                    learningActivity: existing.learningActivity,
                    assessmentNote: existing.assessmentNote,
                    cpmkCodes: existing.cpmkCodes,
                  },
                }
              : {}),
            title: normalizeString(args.title, existing?.title ?? `Minggu ${week}`, 200),
            topic: normalizeString(args.topic, existing?.topic ?? '', 400),
            learningActivity: normalizeString(args.learningActivity, existing?.learningActivity ?? '', 400),
            assessmentNote: normalizeString(args.assessmentNote, existing?.assessmentNote ?? '', 400),
            cpmkCodes,
          };

          const proposal: LecturerActionProposal = {
            id: `prop-${Date.now().toString(36)}-${proposedActions.length + 1}`,
            actionType: 'update_rps_week',
            courseId,
            summary: existing
              ? `Update RPS Week ${week}: "${payload.title}"`
              : `Add RPS Week ${week}: "${payload.title}"`,
            payload,
          };
          proposedActions.push(proposal);
          return {
            status: 'proposed',
            proposalId: proposal.id,
            actionType: proposal.actionType,
            message: 'RPS week diff card queued for lecturer confirmation.',
          };
        }

        default:
          return { error: `Unknown tool: ${name}` };
      }
    },
  });

  const fallbackText =
    proposedActions.length > 0
      ? 'Saya sudah menyiapkan draf tindakan di bawah ini. Silakan tinjau lalu klik konfirmasi untuk menyimpannya.'
      : '';

  return {
    output: result.text || fallbackText,
    modelUsed: result.modelUsed,
    providerName: result.providerName,
    sources: sources.map(({ fileId, fileName, section }) => ({
      fileId,
      fileName,
      section: section.trim().slice(0, 160),
    })),
    toolsUsed: result.toolsUsed,
    proposedActions,
  };
}

function buildStarterLiveElements(inputs: LiveStarterElementInput[]): ActivityElement[] {
  return inputs.map((item) => {
    const base = createDefaultElement(item.type, 'full');
    return {
      ...base,
      title: item.title || base.title,
      ...(item.instruction ? { instruction: item.instruction } : {}),
      ...(item.bodyText ? { bodyText: item.bodyText } : {}),
      ...(item.type === 'mcq' && item.options && item.options.length >= 2
        ? {
            options: item.options,
            correctIndex: item.correctIndex ?? 0,
          }
        : {}),
      ...(typeof item.points === 'number' ? { points: item.points } : {}),
      ...(item.type === 'writing' && typeof item.minWords === 'number'
        ? { minWords: item.minWords }
        : {}),
    };
  });
}

export async function executeLecturerAction(params: {
  lecturer: { id: string; name: string };
  courseId: string;
  actionType: LecturerActionType;
  payload: LecturerActionPayload | Record<string, unknown>;
}): Promise<ExecutedLecturerActionResult> {
  const { lecturer, courseId, actionType } = params;
  const raw = (params.payload ?? {}) as Record<string, unknown>;

  switch (actionType) {
    case 'create_assignment': {
      const data = normalizeAssignmentPayload(raw);
      if (!data.title.trim()) throw new Error('Assignment title is required.');

      const elements: ActivityElement[] = [
        {
          ...createDefaultElement('text', 'full'),
          title: data.title,
          instruction: data.instructions[0] || 'Read the assignment brief carefully.',
          bodyText: [
            data.brief,
            data.instructions.length > 0
              ? data.instructions.map((s, idx) => `${idx + 1}. ${s}`).join('\n')
              : '',
          ]
            .filter(Boolean)
            .join('\n\n'),
          points: 0,
        },
        {
          ...createDefaultElement('writing', 'full'),
          title: 'Student Response',
          instruction:
            data.instructions[data.instructions.length - 1] ||
            'Write your response following the rubric.',
          minWords: 80,
          points: data.points,
        },
      ];
      const doc = buildDocFromGroups(elements, [
        { title: 'Brief & Instructions', count: 1 },
        { title: 'Response', count: 1 },
      ]);

      const created = await assignmentsRepo.createAssignmentRecord({
        courseId,
        title: data.title,
        category: data.category,
        dueDate: data.dueDate,
        dueTime: data.dueTime,
        points: data.points,
        published: false,
        brief: data.brief || data.title,
        instructions: data.instructions,
        criteria: data.criteria,
        elements: doc.elements,
        activities: doc.activities,
      });

      await auditRepo.appendAudit({
        category: 'ai',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        action: 'AI Action: Created Draft Assignment',
        target: created.title,
        targetId: created.id,
        courseId,
        details: `Confirmed AI proposal to create draft assignment (${created.points} pts, due ${created.dueDate}).`,
      });
      await recordExecutedAgentTask(
        courseId,
        `Draf Tugas: ${created.title}`,
        `Dibuat oleh AI atas konfirmasi ${lecturer.name} (${created.points} poin, tenggat ${created.dueDate}).`
      );

      return {
        ok: true,
        actionType,
        courseId,
        createdId: created.id,
        title: created.title,
        entityKind: 'assignment',
        draft: true,
      };
    }

    case 'create_live_session': {
      const data = normalizeLiveSessionPayload(raw);
      if (!data.title.trim()) throw new Error('Live session title is required.');

      const created = await liveSessionsRepo.createLiveSessionRecord({
        courseId,
        title: data.title,
        scheduledDate: data.scheduledDate,
        startTime: data.startTime,
        durationMinutes: data.durationMinutes,
        rpsWeek: data.rpsWeek ?? null,
      });

      if (data.starterElements && data.starterElements.length > 0) {
        const built = buildStarterLiveElements(data.starterElements);
        await liveSessionsRepo.updateLiveSessionElementsRecord(
          created.id,
          built,
          'AI Starter Elements'
        );
      }

      await auditRepo.appendAudit({
        category: 'ai',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        action: 'AI Action: Created Draft Live Session',
        target: created.title,
        targetId: created.id,
        courseId,
        details: `Confirmed AI proposal to create draft live session (${created.scheduledDate} ${created.startTime}).`,
      });
      await recordExecutedAgentTask(
        courseId,
        `Draf Live: ${created.title}`,
        `Dijadwalkan oleh AI untuk ${created.scheduledDate} ${created.startTime} (${created.durationMinutes} menit).`
      );

      return {
        ok: true,
        actionType,
        courseId,
        createdId: created.id,
        title: created.title,
        entityKind: 'live_session',
        draft: true,
      };
    }

    case 'create_announcement': {
      const data = normalizeAnnouncementPayload(raw);
      if (!data.title.trim() || !data.body.trim()) {
        throw new Error('Announcement title and body are required.');
      }
      const created = await coursesRepo.createAnnouncementRecord({
        courseId,
        authorId: lecturer.id,
        authorName: lecturer.name,
        title: data.title,
        body: data.body,
      });

      await auditRepo.appendAudit({
        category: 'ai',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        action: 'AI Action: Posted Announcement',
        target: created.title,
        targetId: created.id,
        courseId,
        details: 'Confirmed AI proposal to post course announcement.',
      });
      await recordExecutedAgentTask(
        courseId,
        `Pengumuman: ${created.title}`,
        `Dipublikasikan ke kelas oleh AI atas konfirmasi ${lecturer.name}.`
      );

      return {
        ok: true,
        actionType,
        courseId,
        createdId: created.id,
        title: created.title,
        entityKind: 'announcement',
      };
    }

    case 'create_exam': {
      const data = normalizeExamPayload(raw);
      if (!data.title.trim()) throw new Error('Exam title is required.');
      const created = await coursesRepo.createExamRecord({
        courseId,
        title: data.title,
        date: data.date,
        time: data.time,
        room: data.room,
      });

      await auditRepo.appendAudit({
        category: 'ai',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        action: 'AI Action: Created Exam Schedule',
        target: created.title,
        targetId: created.id,
        courseId,
        details: `Confirmed AI proposal to schedule exam on ${created.date} (${created.time}).`,
      });
      await recordExecutedAgentTask(
        courseId,
        `Jadwal Ujian: ${created.title}`,
        `Dijadwalkan pada ${created.date} (${created.time}, ruang ${created.room}).`
      );

      return {
        ok: true,
        actionType,
        courseId,
        createdId: created.id,
        title: created.title,
        entityKind: 'exam',
      };
    }

    case 'create_attendance_session': {
      const data = normalizeAttendancePayload(raw);
      if (!data.title.trim()) throw new Error('Attendance session title is required.');
      const created = await enrollmentsRepo.createAttendanceSessionRecord({
        courseId,
        title: data.title,
        date: data.date,
        prefill: data.prefill,
      });

      await auditRepo.appendAudit({
        category: 'ai',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        action: 'AI Action: Created Attendance Session',
        target: created.title,
        targetId: created.id,
        courseId,
        details: `Confirmed AI proposal to create attendance session on ${created.date} (prefill: ${data.prefill}).`,
      });
      await recordExecutedAgentTask(
        courseId,
        `Presensi: ${created.title}`,
        `Sesi presensi ${created.date} dibuat (isi awal: ${data.prefill}).`
      );

      return {
        ok: true,
        actionType,
        courseId,
        createdId: created.id,
        title: created.title,
        entityKind: 'attendance',
      };
    }

    case 'update_attendance_cells': {
      const sessionId = normalizeString(raw.sessionId, '', 120);
      if (!sessionId) throw new Error('Attendance sessionId is required.');
      const VALID_STATUSES = new Set<AttendanceStatus>(['present', 'late', 'absent', 'excused']);
      const rawChanges = Array.isArray(raw.changes) ? raw.changes : [];
      const changes: AttendanceCellChange[] = rawChanges
        .map((item): AttendanceCellChange | null => {
          if (!item || typeof item !== 'object') return null;
          const rec = item as Record<string, unknown>;
          const studentId = normalizeString(rec.studentId, '', 120);
          const status = normalizeString(rec.status, '', 20) as AttendanceStatus;
          if (!studentId || !VALID_STATUSES.has(status)) return null;
          const note = typeof rec.note === 'string' ? rec.note.trim().slice(0, 200) : undefined;
          return {
            sessionId,
            studentId,
            status,
            ...(note !== undefined ? { note } : {}),
          };
        })
        .filter((x): x is AttendanceCellChange => x !== null);

      if (changes.length === 0) {
        throw new Error('At least one valid attendance change is required.');
      }

      const updatedSessions = await enrollmentsRepo.applyAttendanceChanges(
        courseId,
        changes,
        { id: lecturer.id, name: lecturer.name, role: 'dosen' }
      );
      const sessionTitle =
        updatedSessions[0]?.title || normalizeString(raw.sessionTitle, 'Presensi', 200);

      await auditRepo.appendAudit({
        category: 'ai',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        action: 'AI Action: Updated Attendance Cells',
        target: sessionTitle,
        targetId: sessionId,
        courseId,
        details: `Confirmed AI proposal to update ${changes.length} attendance record(s) in "${sessionTitle}".`,
      });
      await recordExecutedAgentTask(
        courseId,
        `Update Presensi: ${sessionTitle}`,
        `${changes.length} catatan kehadiran diperbarui oleh AI atas konfirmasi ${lecturer.name}.`
      );

      return {
        ok: true,
        actionType,
        courseId,
        createdId: sessionId,
        title: sessionTitle,
        entityKind: 'attendance',
      };
    }

    case 'update_rps_week': {
      const rawWeek = Number(raw.week);
      const week = Number.isInteger(rawWeek) ? Math.max(1, Math.min(24, rawWeek)) : 1;
      const title = normalizeString(raw.title, '', 200);
      const topic = normalizeString(raw.topic, '', 400);
      if (!title) throw new Error('RPS week title is required.');

      const courseRow = await coursesRepo.findCourseRowById(courseId);
      if (!courseRow) throw new Error('Course not found.');
      const currentSections = ((courseRow.sections as CourseSection[] | undefined) ?? []).map((s) => ({
        ...s,
      }));
      const idx = currentSections.findIndex((s) => s.week === week);
      const cpmkCodes = Array.isArray(raw.cpmkCodes)
        ? raw.cpmkCodes.map((c) => normalizeString(c, '', 40)).filter(Boolean).slice(0, 8)
        : idx >= 0
        ? currentSections[idx].cpmkCodes
        : [];
      const learningActivity = normalizeString(
        raw.learningActivity,
        idx >= 0 ? currentSections[idx].learningActivity : '',
        400
      );
      const assessmentNote = normalizeString(
        raw.assessmentNote,
        idx >= 0 ? currentSections[idx].assessmentNote : '',
        400
      );

      let sectionId: string;
      if (idx >= 0) {
        sectionId = currentSections[idx].id;
        currentSections[idx] = {
          ...currentSections[idx],
          title,
          topic,
          learningActivity,
          assessmentNote,
          cpmkCodes,
        };
      } else {
        sectionId = `sec-ai-${Date.now().toString(36)}-${week}`;
        currentSections.push({
          id: sectionId,
          week,
          title,
          topic,
          learningActivity,
          assessmentNote,
          cpmkCodes,
        });
        currentSections.sort((a, b) => a.week - b.week);
      }

      await coursesRepo.updateCourseRpsSections(courseId, currentSections);
      await auditRepo.appendAudit({
        category: 'ai',
        actorId: lecturer.id,
        actorName: lecturer.name,
        actorRole: 'dosen',
        action: idx >= 0 ? 'AI Action: Updated RPS Week' : 'AI Action: Added RPS Week',
        target: `Minggu ${week}: ${title}`,
        targetId: sectionId,
        courseId,
        details: `Confirmed AI proposal to ${idx >= 0 ? 'update' : 'add'} RPS Week ${week}.`,
      });
      await recordExecutedAgentTask(
        courseId,
        `RPS Minggu ${week}: ${title}`,
        `${idx >= 0 ? 'Diperbarui' : 'Ditambahkan'} oleh AI atas konfirmasi ${lecturer.name}.`
      );

      return {
        ok: true,
        actionType,
        courseId,
        createdId: sectionId,
        title: `Minggu ${week}: ${title}`,
        entityKind: 'rps',
      };
    }

    default:
      throw new Error(`Unsupported action type: ${String(actionType)}`);
  }
}

async function recordExecutedAgentTask(courseId: string, title: string, summary: string) {
  try {
    const task = await coursesRepo.createAgentTaskRecord({ courseId, title, summary });
    await coursesRepo.updateAgentTaskStatusRecord(task.id, 'approved');
  } catch {
    // Non-fatal: audit log already recorded the action
  }
}
