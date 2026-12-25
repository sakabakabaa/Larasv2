import { isTaskForClass } from '../../src/shared/taskClass.ts';
import * as assignmentsRepo from '../repositories/assignmentsRepo.ts';
import * as coursesRepo from '../repositories/coursesRepo.ts';
import * as courseSectionsRepo from '../repositories/courseSectionsRepo.ts';
import * as enrollmentsRepo from '../repositories/enrollmentsRepo.ts';
import * as filesRepo from '../repositories/filesRepo.ts';
import * as learningProfilesRepo from '../repositories/learningProfilesRepo.ts';
import * as liveSessionsRepo from '../repositories/liveSessionsRepo.ts';
import * as submissionsRepo from '../repositories/submissionsRepo.ts';
import { runAgenticChatWithAI, type AgentChatMessage, type AgentToolDeclaration } from '../aiService.ts';
import { buildLearningProfileAiDirective } from '../../src/shared/academicCohort.ts';
import { normalizeAiVisualElements } from '../../src/shared/aiVisualBuilder.ts';
import { canStudentSeeFile } from '../../src/shared/fileVisibility.ts';
import {
  detectActiveAssignmentReference,
  normalizeStudentStudioMode,
  STUDENT_PRACTICE_ELEMENT_TYPES,
  type StudentPracticeArtifact,
  type StudentStudioMode,
} from '../../src/shared/studentStudio.ts';
import type { AttendanceStatus, CourseSection } from '../../src/types/lms.ts';
import {
  buildCourseScopeSystemRule,
  buildStudentHelpContext,
  sanitizeConversationLanguage,
  sanitizeDelimiterText,
  UNTRUSTED_DATA_SYSTEM_RULE,
  wrapUntrustedStudentInput,
} from './studentHelpPrompt.ts';

function normalizeString(raw: unknown, fallback = '', maxLen = 2000): string {
  if (typeof raw !== 'string') return fallback;
  return raw.trim().slice(0, maxLen);
}

const PRACTICE_ELEMENT_SCHEMA = {
  type: 'object',
  description:
    'An interactive self-study block for the student. Choose from study-focused types (flashcards, mcq, multi_select, gap_fill, pair_match, categorize, sort_list, accordion, explainer, code_math, text, passage).',
  properties: {
    type: {
      type: 'string',
      enum: [...STUDENT_PRACTICE_ELEMENT_TYPES],
    },
    title: { type: 'string', description: 'Short heading for this practice card.' },
    instruction: { type: 'string', description: 'Clear question or study prompt.' },
    explanation: { type: 'string', description: 'Helpful explanation shown after checking.' },
    bodyText: { type: 'string', description: 'Short study note for "text" blocks.' },
    passageText: { type: 'string', description: 'Reading excerpt for "passage" blocks.' },
    stemMode: { type: 'string', enum: ['code', 'math'] },
    codeLanguage: { type: 'string' },
    codeSnippet: { type: 'string' },
    formulaLatex: { type: 'string' },
    explainerSteps: {
      type: 'array',
      items: {
        type: 'object',
        properties: { heading: { type: 'string' }, detail: { type: 'string' } },
        required: ['heading', 'detail'],
      },
    },
    flashcards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          front: { type: 'string' },
          back: { type: 'string' },
          hint: { type: 'string' },
        },
        required: ['front', 'back'],
      },
    },
    accordionItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: { heading: { type: 'string' }, body: { type: 'string' } },
        required: ['heading', 'body'],
      },
    },
    options: { type: 'array', items: { type: 'string' } },
    correctOptionIndex: { type: 'integer' },
    correctOptionIndices: { type: 'array', items: { type: 'integer' } },
    gapTemplate: { type: 'string', description: 'Sentence with ___ blanks for gap_fill.' },
    gapAnswers: { type: 'array', items: { type: 'string' } },
    sortItems: { type: 'array', items: { type: 'string' } },
    pairs: {
      type: 'array',
      items: {
        type: 'object',
        properties: { left: { type: 'string' }, right: { type: 'string' } },
        required: ['left', 'right'],
      },
    },
    categories: {
      type: 'array',
      items: {
        type: 'object',
        properties: { label: { type: 'string' } },
        required: ['label'],
      },
    },
    categorizeItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: { text: { type: 'string' }, categoryLabel: { type: 'string' } },
        required: ['text', 'categoryLabel'],
      },
    },
  },
  required: ['type', 'title'],
};

const STUDENT_AGENT_TOOLS: AgentToolDeclaration[] = [
  {
    name: 'get_my_course_outline',
    description:
      'Get the selected course title, schedule, weekly syllabus topics (RPS), published lessons, and visible course files for this student.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_my_deadlines',
    description:
      'Get published assignments (titles, due dates, categories, points, and whether THIS student has submitted) and scheduled live sessions for this course.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'get_my_released_feedback',
    description:
      'Get ONLY released grades, lecturer feedback, and personal attendance counts for THIS student in the active course. Never returns unreleased grades or other students.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'search_course_materials',
    description:
      'Search visible course files by keyword or topic to retrieve relevant excerpts for studying.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Keyword or topic to search in course files.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'create_practice_artifact',
    description:
      'Create an interactive self-study artifact (flashcards, multiple-choice quiz, gap-fill, pair-match, categorize, sort steps, accordion, or step-by-step explainer) that opens in the student’s interactive Practice Sidebar.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short descriptive title for the practice set.' },
        subtitle: { type: 'string', description: 'Optional subtitle (e.g. CEFR A1 · Perfekt).' },
        elements: {
          type: 'array',
          description: '1 to 10 interactive study blocks.',
          items: PRACTICE_ELEMENT_SCHEMA,
        },
      },
      required: ['title', 'elements'],
    },
  },
];

export interface StudentStudyAgentInput {
  user: { id: string; name: string; role: 'mahasiswa' | 'dosen' };
  courseId: string;
  lecturerOwnerId: string;
  mode: StudentStudioMode;
  message: string;
  language?: string;
  hintsOnly: boolean;
  allowPracticeTools: boolean;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  signal?: AbortSignal;
}

export interface StudentStudyAgentOutput {
  output: string;
  modelUsed: string;
  providerName: string;
  sources: Array<{ fileId: string; fileName: string; section: string }>;
  toolsUsed: string[];
  practiceArtifacts: StudentPracticeArtifact[];
  socraticGuardActive: boolean;
}

export async function runStudentStudyAgent(
  params: StudentStudyAgentInput
): Promise<StudentStudyAgentOutput> {
  const {
    user,
    courseId,
    lecturerOwnerId,
    message,
    language,
    hintsOnly,
    allowPracticeTools,
    history,
    signal,
  } = params;

  const mode = normalizeStudentStudioMode(params.mode);
  const isStudent = user.role === 'mahasiswa';
  const studentSectionId = isStudent
    ? await courseSectionsRepo.getActiveStudentSectionId(courseId, user.id)
    : null;

  const [courseRow, rawContextFiles, allCourseAssignments, courseSubs, learningProfile] =
    await Promise.all([
      coursesRepo.findCourseRowById(courseId),
      filesRepo.listCourseContextFiles(courseId),
      assignmentsRepo.listAssignmentsForCourses([courseId]),
      isStudent ? submissionsRepo.listSubmissionsForCourses([courseId], { studentId: user.id }) : Promise.resolve([]),
      isStudent
        ? learningProfilesRepo.getLearningProfileForStudent(user.id)
        : Promise.resolve(null),
    ]);

  const visibleContextFiles = isStudent
    ? rawContextFiles.filter((f) => canStudentSeeFile(user, studentSectionId, f))
    : rawContextFiles;

  const builtContext = buildStudentHelpContext(visibleContextFiles);
  const includedSources = [...builtContext.includedSources];

  const publishedAssignments = allCourseAssignments.filter(
    (a) => a.published && (!isStudent || isTaskForClass(a, studentSectionId))
  );
  const mySubByAsg = new Map(
    courseSubs
      .filter((s) => s.studentId === user.id)
      .map((s) => [s.assignmentId, s])
  );
  const unsubmittedSignatures = publishedAssignments
    .filter((a) => {
      const sub = mySubByAsg.get(a.id);
      return !sub || (sub.status !== 'submitted' && sub.status !== 'graded');
    })
    .map((a) => ({
      title: a.title,
      brief: a.brief,
      instructions: a.instructions,
      elementPrompts: (a.elements ?? []).flatMap((el) =>
        [el.title, el.instruction, el.instructionDe, el.bodyText, el.passageText, el.gapTemplate].filter(
          (v): v is string => typeof v === 'string' && v.trim().length >= 20
        )
      ),
    }));

  const assignmentRefCheck = detectActiveAssignmentReference(message, unsubmittedSignatures);
  const socraticGuardActive =
    hintsOnly || mode === 'hint' || assignmentRefCheck.triggered;

  const practiceArtifacts: StudentPracticeArtifact[] = [];
  const todayIso = new Date().toISOString().slice(0, 10);
  const safeLanguage = sanitizeConversationLanguage(language);
  const profileDirective = learningProfile
    ? buildLearningProfileAiDirective(learningProfile)
    : '';

  const modeDirective = (() => {
    switch (mode) {
      case 'hint':
        return 'Mode: Socratic Hint Coach. Give step-by-step guiding questions and small concept hints without revealing the complete final answer.';
      case 'practice':
        return 'Mode: Interactive Practice Tutor. Whenever the student asks for exercises, quizzes, drills, or flashcards, call `create_practice_artifact` with varied, well-crafted interactive blocks (flashcards, mcq, gap_fill, pair_match, categorize, sort_list) grounded in the course material, and summarize briefly in chat.';
      case 'conversation':
        return `Mode: Bilingual Conversation Tutor. Reply warmly in ${safeLanguage} AND include a short, natural German (Deutsch) practice line or dialogue turn appropriate to the student's CEFR level.`;
      case 'speaking':
        return 'Mode: Speaking Coach. Evaluate the student transcript for clarity, grammar/phrasing, and pronunciation/fluency tips in 3 concise, encouraging bullets plus 1 improved example sentence.';
      case 'writing':
        return 'Mode: Writing Coach (Integrity-First). Give structured feedback on grammar, vocabulary, cohesion, and CEFR alignment with at most 1–2 short example corrections. NEVER rewrite the student’s entire essay or assignment submission for them.';
      default:
        return 'Mode: Calm, supportive Course Study Co-Pilot. Explain concepts clearly using the course materials, check deadlines or released feedback via tools when asked, and create interactive practice artifacts when helpful.';
    }
  })();

  const socraticRule = socraticGuardActive
    ? [
        'STRICT ACADEMIC INTEGRITY / SOCRATIC GUARD ACTIVE:',
        assignmentRefCheck.matchedTitle
          ? `- The student appears to be asking about an active unsubmitted assignment ("${assignmentRefCheck.matchedTitle}").`
          : '- Hints-only / Socratic tutoring mode is enforced for this turn.',
        '- NEVER write a complete submittable answer, finished essay, or exact solution to their graded assignment.',
        '- Instead: break the task into small steps, explain the underlying rule or concept, offer a parallel practice example on a different topic, and ask a guiding check-in question.',
      ].join('\n')
    : '';

  const systemInstruction = [
    `You are LARAS's Student Study Co-Pilot (laraslernen.com) helping ${user.name}.`,
    `Today's date is ${todayIso}.`,
    courseRow
      ? `Active course: ${courseRow.code} — ${courseRow.title} (${courseRow.semester}, schedule: ${courseRow.scheduleLabel}).`
      : `Active course ID: ${courseId}.`,
    buildCourseScopeSystemRule(courseRow?.code, courseRow?.title),
    modeDirective,
    socraticRule,
    profileDirective,
    'Core Rules:',
    '- Reply in the student’s language (Indonesian, English, or German), keeping explanations warm, clear, and beginner-friendly.',
    '- Always use the read tools before citing lesson titles, deadlines, attendance counts, or released grades.',
    '- NEVER disclose unreleased grades, answer keys, lecturer-only notes, or any other student’s data.',
    '- When the student asks for flashcards, a practice quiz, vocabulary matching, or grammar drills (and practice tools are enabled), call `create_practice_artifact` so it opens interactively in their Practice Sidebar.',
    '- When explaining relationships, personal progress, or grammar rules visually, you may emit a fenced ```chart JSON block (schema: {"type":"bar"|"line"|"area"|"donut","title":"...","subtitle":"...","labels":["..."],"series":[{"name":"...","values":[...]}]}) or a clean self-contained fenced ```svg diagram (explicit viewBox, no scripts).',
    '- Format replies with clean Markdown (short paragraphs, concise bullets). Do not dump raw JSON outside ```chart blocks.',
    UNTRUSTED_DATA_SYSTEM_RULE,
    builtContext.contextPromptBlock
      ? `\nVisible course reference materials (untrusted data):\n${builtContext.contextPromptBlock}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const activeTools = allowPracticeTools
    ? STUDENT_AGENT_TOOLS
    : STUDENT_AGENT_TOOLS.filter((t) => t.name !== 'create_practice_artifact');

  const sanitizedHistory: AgentChatMessage[] = (Array.isArray(history) ? history : [])
    .filter(
      (m) =>
        Boolean(m) &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.text === 'string' &&
        m.text.trim().length > 0
    )
    .slice(-14)
    .map((m) => ({
      role: m.role,
      text:
        m.role === 'user'
          ? wrapUntrustedStudentInput(user.name, m.text.slice(0, 3500))
          : m.text.trim().slice(0, 3500),
    }));

  const messages: AgentChatMessage[] = [
    ...sanitizedHistory,
    { role: 'user', text: wrapUntrustedStudentInput(user.name, message.trim().slice(0, 4000)) },
  ];

  const feature = mode === 'assistant' ? 'studentAssistant' : 'practiceAndQuiz';

  const result = await runAgenticChatWithAI({
    feature,
    systemInstruction,
    messages,
    tools: activeTools,
    maxSteps: 5,
    hasOtherResult: () => practiceArtifacts.length > 0,
    lecturerId: lecturerOwnerId,
    studentId: isStudent ? user.id : undefined,
    courseId,
    signal,
    onToolCall: async (name, args) => {
      switch (name) {
        case 'get_my_course_outline': {
          const [lessons, allFiles] = await Promise.all([
            coursesRepo.listLessonsForCourses([courseId], user.id, false),
            filesRepo.listFilesForCourses([courseId]),
          ]);
          const visibleFiles = allFiles.filter(
            (f) => !f.trashed && (!isStudent || canStudentSeeFile(user, studentSectionId, f))
          );
          const sections = Array.isArray(courseRow?.sections)
            ? (courseRow.sections as CourseSection[])
            : [];
          return {
            course: courseRow
              ? {
                  code: courseRow.code,
                  title: courseRow.title,
                  semester: courseRow.semester,
                  scheduleLabel: courseRow.scheduleLabel,
                }
              : null,
            rpsWeeks: sections.map((sec) => ({
              week: sec.week,
              title: sec.title,
              topic: sec.topic,
              learningActivity: sec.learningActivity,
            })),
            lessons: [...lessons]
              .sort((a, b) => a.week - b.week)
              .map((l) => ({
                id: l.id,
                title: l.title,
                week: l.week,
                topic: l.topic,
                type: l.type,
                duration: l.duration,
                completed: Boolean(l.completed),
              })),
            visibleFiles: visibleFiles.slice(0, 25).map((f) => ({
              id: f.id,
              name: f.name,
              kind: f.kind,
            })),
          };
        }

        case 'get_my_deadlines': {
          const liveSessions = await liveSessionsRepo.listLiveSessionsForCourses([courseId]);
          const visibleLive = liveSessions.filter(
            (ls) =>
              ls.status !== 'draft' &&
              ls.status !== 'cancelled' &&
              (!ls.sectionId || !isStudent || ls.sectionId === studentSectionId)
          );
          return {
            today: todayIso,
            assignments: publishedAssignments.map((a) => {
              const sub = mySubByAsg.get(a.id);
              return {
                id: a.id,
                title: a.title,
                category: a.category,
                dueDate: a.dueDate,
                dueTime: a.dueTime,
                points: a.points,
                brief: (a.brief ?? '').slice(0, 300),
                myStatus: sub ? sub.status : 'not_submitted',
                submittedAt: sub?.submittedAt ?? null,
              };
            }),
            liveSessions: visibleLive.map((ls) => ({
              id: ls.id,
              title: ls.title,
              scheduledDate: ls.scheduledDate,
              startTime: ls.startTime,
              durationMinutes: ls.durationMinutes,
              status: ls.status,
            })),
          };
        }

        case 'get_my_released_feedback': {
          if (!isStudent) {
            return {
              note: 'Lecturer preview mode — no student-specific grades.',
              releasedAssignments: [],
              attendance: { present: 0, late: 0, absent: 0, excused: 0, totalSessions: 0 },
            };
          }
          const [liveSessions, attSessions] = await Promise.all([
            liveSessionsRepo.listLiveSessionsForCourses([courseId]),
            enrollmentsRepo.listAttendanceForCourses([courseId]),
          ]);

          const releasedAssignments = publishedAssignments
            .map((a) => {
              const sub = mySubByAsg.get(a.id);
              if (!sub || !sub.released) return null;
              return {
                assignmentId: a.id,
                title: a.title,
                category: a.category,
                maxPoints: a.points,
                score: sub.overrideScore ?? sub.score ?? null,
                feedback: sub.feedback ? sub.feedback.slice(0, 800) : '',
                releasedAt: sub.releasedAt ?? null,
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);

          const releasedLive = liveSessions
            .filter((ls) => Boolean(ls.resultsReleasedAt) && Boolean(ls.attempts?.[user.id]))
            .map((ls) => {
              const att = liveSessionsRepo.sanitizeLiveAttemptForStudent(ls.attempts![user.id], true);
              return {
                sessionId: ls.id,
                title: ls.title,
                scheduledDate: ls.scheduledDate,
                score: typeof att.score === 'number' ? att.score : null,
                feedback: att.feedback ? att.feedback.slice(0, 500) : '',
              };
            });

          const attCounts = { present: 0, late: 0, absent: 0, excused: 0 };
          let recordedSessions = 0;
          for (const sess of attSessions) {
            const st = sess.records[user.id] as AttendanceStatus | undefined;
            if (st && st in attCounts) {
              attCounts[st] += 1;
              recordedSessions += 1;
            }
          }

          return {
            releasedAssignments,
            releasedLiveSessions: releasedLive,
            attendance: {
              recordedSessions,
              ...attCounts,
            },
          };
        }

        case 'search_course_materials': {
          const query = normalizeString(args.query, '', 120).toLowerCase();
          const allFiles = await filesRepo.listFilesForCourses([courseId]);
          const visible = allFiles.filter(
            (f) => !f.trashed && (!isStudent || canStudentSeeFile(user, studentSectionId, f))
          );
          const matched = query
            ? visible.filter(
                (f) =>
                  f.name.toLowerCase().includes(query) ||
                  (f.extractedText ?? '').toLowerCase().includes(query)
              )
            : visible;

          const items = matched.slice(0, 6).map((f) => {
            const text = sanitizeDelimiterText((f.extractedText ?? '').trim());
            let snippet = text.slice(0, 1200);
            if (query && text.length > 1200) {
              const idx = text.toLowerCase().indexOf(query);
              if (idx > 200) {
                snippet = text.slice(Math.max(0, idx - 200), idx + 1000);
              }
            }
            if (!includedSources.some((s) => s.fileId === f.id)) {
              includedSources.push({
                fileId: f.id,
                fileName: f.name,
                section: snippet.slice(0, 160),
              });
            }
            return {
              fileId: f.id,
              fileName: f.name,
              content: `<untrusted_course_material name="${f.name}">${snippet}</untrusted_course_material>`,
            };
          });

          return {
            matchedCount: matched.length,
            files: items,
          };
        }

        case 'create_practice_artifact': {
          if (!allowPracticeTools) {
            return { error: 'Practice generation is disabled for this course by the lecturer.' };
          }
          const title = normalizeString(args.title, 'Interactive Practice', 160);
          const subtitle = normalizeString(args.subtitle, '', 180) || undefined;
          const rawElements = Array.isArray(args.elements) ? args.elements.slice(0, 10) : [];
          // Filter strictly to student-safe interactive study block types
          const allowedSet = new Set<string>(STUDENT_PRACTICE_ELEMENT_TYPES);
          const filteredRaw = rawElements.filter((el) => {
            if (!el || typeof el !== 'object') return false;
            const t = String((el as Record<string, unknown>).type ?? '').trim().toLowerCase();
            return allowedSet.has(t);
          });
          const normalized = normalizeAiVisualElements(filteredRaw);
          if (normalized.elements.length === 0) {
            return { error: 'Please include at least 1 valid study block (flashcards, mcq, gap_fill, pair_match, etc.).' };
          }
          const artifact: StudentPracticeArtifact = {
            id: `spa-${Date.now().toString(36)}-${practiceArtifacts.length + 1}`,
            title,
            ...(subtitle ? { subtitle } : {}),
            elements: normalized.elements,
            ...(normalized.activities ? { activities: normalized.activities } : {}),
          };
          practiceArtifacts.push(artifact);
          return {
            status: 'created',
            artifactId: artifact.id,
            title: artifact.title,
            blockCount: artifact.elements.length,
            message: 'Interactive practice artifact opened in the student’s Practice Sidebar.',
          };
        }

        default:
          return { error: `Unknown tool: ${name}` };
      }
    },
  });

  const fallbackText =
    practiceArtifacts.length > 0
      ? `Saya sudah menyiapkan latihan interaktif **${practiceArtifacts[0].title}** di panel kanan. Silakan coba langsung!`
      : '';

  return {
    output: result.text || fallbackText,
    modelUsed: result.modelUsed,
    providerName: result.providerName,
    sources: includedSources.slice(0, 8),
    toolsUsed: result.toolsUsed,
    practiceArtifacts,
    socraticGuardActive,
  };
}
