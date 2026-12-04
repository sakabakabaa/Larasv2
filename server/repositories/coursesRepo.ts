import { and, desc, eq, inArray } from 'drizzle-orm';
import { getDb } from '../db/client.ts';
import {
  agentTasks,
  aiRecommendations,
  announcementReads,
  announcements,
  courseExams,
  courses,
  lessonCompletions,
  lessons,
  qaPosts,
  qaReplies,
} from '../db/schema.ts';
import type {
  ActivityElement,
  ActivityMeta,
  ActivityVersion,
  AgentTask,
  AIRecommendation,
  Announcement,
  AssessmentComponent,
  ClassMeeting,
  Course,
  CourseExam,
  CourseSection,
  Lesson,
  LessonType,
  QAPost,
  StudentAILimits,
} from '../../src/types/lms.ts';
import {
  formatCourseNextClassLabel,
  formatCourseScheduleLabel,
  normalizeMeetingDaysOfWeek,
} from '../../src/shared/calendarLayout.ts';
import { countActiveEnrollmentsByCourse } from './enrollmentsRepo.ts';
import { appendAudit } from './auditRepo.ts';
import { applyRpsDecisions, type RpsChange } from '../rpsDiff.ts';
import type { RpsPlanPayload } from '../rpsPlanPayload.ts';
import type { ServerUserRole } from './usersRepo.ts';

export function normalizeMeetingRow(raw: unknown): ClassMeeting {
  if (!raw || typeof raw !== 'object') {
    return { daysOfWeek: [], startTime: '', endTime: '', room: '' };
  }
  const rec = raw as Record<string, unknown>;
  return {
    daysOfWeek: normalizeMeetingDaysOfWeek(rec.daysOfWeek),
    startTime: typeof rec.startTime === 'string' ? rec.startTime : '',
    endTime: typeof rec.endTime === 'string' ? rec.endTime : '',
    room: typeof rec.room === 'string' ? rec.room : '',
  };
}

export function normalizeOptionalMeetingRow(raw: unknown): ClassMeeting | null {
  if (raw === null || raw === undefined) return null;
  const normalized = normalizeMeetingRow(raw);
  if (normalized.daysOfWeek.length === 0) return null;
  return normalized;
}

function mergeCourseDetails(
  existing: unknown,
  patch: { academicYear?: string; credits?: number | null }
): Course['courseDetails'] {
  const current: Course['courseDetails'] =
    existing && typeof existing === 'object'
      ? { ...(existing as Course['courseDetails']) }
      : {};
  if (patch.academicYear !== undefined) {
    current.academicYear = patch.academicYear;
  }
  if (patch.credits !== undefined) {
    if (patch.credits === null) {
      delete current.credits;
    } else {
      current.credits = patch.credits;
    }
  }
  return current;
}

export async function findCourseRowById(courseId: string) {
  const db = getDb();
  const [row] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
  return row ?? null;
}

export async function listCoursesForLecturer(lecturerId: string): Promise<Course[]> {
  const db = getDb();
  const rows = await db
    .select()
    .from(courses)
    .where(eq(courses.lecturerId, lecturerId))
    .orderBy(desc(courses.createdAt));

  const counts = await countActiveEnrollmentsByCourse(rows.map((r) => r.id));
  return rows.map((r) => mapCourseRow(r, counts[r.id] ?? 0));
}

export async function listCoursesByIds(courseIds: string[]): Promise<Course[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const rows = await db
    .select()
    .from(courses)
    .where(inArray(courses.id, courseIds))
    .orderBy(desc(courses.createdAt));
  const counts = await countActiveEnrollmentsByCourse(rows.map((r) => r.id));
  return rows.map((r) => mapCourseRow(r, counts[r.id] ?? 0));
}

export function mapCourseRow(row: typeof courses.$inferSelect, enrolledCount: number): Course {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    instructor: row.instructor,
    semester: row.semester,
    termId: row.termId ?? null,
    curriculumSemester: row.curriculumSemester ?? null,
    accentColor: row.accentColor,
    coverImage: row.coverImage,
    scheduleLabel: row.scheduleLabel,
    nextClassLabel: row.nextClassLabel,
    meeting: normalizeMeetingRow(row.meeting),
    enrolledCount,
    weights: row.weights as Course['weights'],
    cplOutcomes: row.cplOutcomes as Course['cplOutcomes'],
    cpmkOutcomes: row.cpmkOutcomes as Course['cpmkOutcomes'],
    subCpmkOutcomes: (row.subCpmkOutcomes ?? []) as Course['subCpmkOutcomes'],
    sections: row.sections as Course['sections'],
    assessmentComponents: (row.assessmentComponents ?? []) as Course['assessmentComponents'],
    courseDetails: (row.courseDetails ?? {}) as Course['courseDetails'],
    studentAILimits: row.studentAILimits as Course['studentAILimits'],
    emptyCellMode: row.emptyCellMode === 'zero' ? 'zero' : 'skip',
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    studentsChooseClass: Boolean(row.studentsChooseClass),
  };
}

export async function createCourseRecord(params: {
  lecturerId: string;
  instructorName: string;
  code: string;
  title: string;
  semester: string;
  termId?: string | null;
  academicYear?: string;
  curriculumSemester?: number | null;
  scheduleLabel?: string;
  room?: string;
  accentColor?: string;
  coverImage?: string;
}): Promise<Course> {
  const db = getDb();
  const now = new Date();
  const id = `crs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  const accent = params.accentColor || '#3730A3';
  const room = params.room || 'Hall 101';

  const [row] = await db
    .insert(courses)
    .values({
      id,
      lecturerId: params.lecturerId,
      termId: params.termId ?? null,
      code: params.code.trim().toUpperCase(),
      title: params.title.trim(),
      instructor: params.instructorName,
      semester: params.semester.trim(),
      curriculumSemester: params.curriculumSemester ?? null,
      ...(params.academicYear ? { courseDetails: { academicYear: params.academicYear } } : {}),
      accentColor: accent,
      coverImage:
        params.coverImage || '/src/assets/images/course_data_science_1795599364191.jpg',
      scheduleLabel: params.scheduleLabel || 'Mon, Wed · 09:00 AM',
      nextClassLabel: `Next class · ${room}`,
      meeting: { daysOfWeek: [1, 3], startTime: '09:00 AM', endTime: '10:20 AM', room },
      weights: [
        { category: 'Assignments', weight: 40, color: accent },
        { category: 'Midterm', weight: 30, color: '#6366F1' },
        { category: 'Final', weight: 30, color: '#C7D2FE' },
      ],
      cplOutcomes: [
        { code: 'CPL-1', description: 'Master core foundations and apply them to authentic cases.' },
      ],
      cpmkOutcomes: [
        {
          code: 'CPMK-1',
          cplCode: 'CPL-1',
          description: 'Analyze weekly problems using structured academic methods.',
          linkedSectionIds: ['sec-new-1'],
        },
      ],
      sections: [
        {
          id: 'sec-new-1',
          week: 1,
          title: 'Course Kickoff & Core Concepts',
          topic: 'Orientation & diagnostic baseline',
          cpmkCodes: ['CPMK-1'],
          learningActivity: 'Live class discussion',
          assessmentNote: 'Formative check',
        },
      ],
      studentAILimits: { enabled: true, dailyMessageLimit: 12, usedToday: 0, hintsOnly: true },
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  // New courses start with an empty roster; students are enrolled explicitly (roster activation or add by NIM).
  return mapCourseRow(row, 0);
}

export async function updateCourseCoverImage(
  courseId: string,
  coverImage: string,
  coverImageStoragePath: string | null
): Promise<Course | null> {
  const db = getDb();
  const [updated] = await db
    .update(courses)
    .set({
      coverImage,
      coverImageStoragePath,
      updatedAt: new Date(),
    })
    .where(eq(courses.id, courseId))
    .returning();
  if (!updated) return null;
  const counts = await countActiveEnrollmentsByCourse([courseId]);
  return mapCourseRow(updated, counts[courseId] ?? 0);
}

export async function updateCourseRpsSections(courseId: string, sections: CourseSection[]) {
  const db = getDb();
  const [row] = await db
    .update(courses)
    .set({ sections, updatedAt: new Date() })
    .where(eq(courses.id, courseId))
    .returning();
  return row ?? null;
}

export async function updateCoursePlan(courseId: string, plan: RpsPlanPayload) {
  const db = getDb();
  const [row] = await db
    .update(courses)
    .set({
      cplOutcomes: plan.cplOutcomes,
      cpmkOutcomes: plan.cpmkOutcomes,
      subCpmkOutcomes: plan.subCpmkOutcomes,
      sections: plan.sections,
      assessmentComponents: plan.assessmentComponents,
      courseDetails: plan.courseDetails,
      updatedAt: new Date(),
    })
    .where(eq(courses.id, courseId))
    .returning();
  return row ?? null;
}

export async function updateCourseAssessmentComponents(
  courseId: string,
  assessmentComponents: AssessmentComponent[],
  executor: Pick<ReturnType<typeof getDb>, 'update'> = getDb()
) {
  const [row] = await executor
    .update(courses)
    .set({
      assessmentComponents,
      updatedAt: new Date(),
    })
    .where(eq(courses.id, courseId))
    .returning();
  return row ?? null;
}

export async function updateCourseTerm(
  courseId: string,
  termId: string | null,
  options?: {
    academicYear?: string;
    semesterLabel?: string;
    curriculumSemester?: number | null;
  }
): Promise<Course | null> {
  const db = getDb();
  const existing = await findCourseRowById(courseId);
  if (!existing) return null;
  const nextDetails =
    options?.academicYear !== undefined
      ? mergeCourseDetails(existing.courseDetails, { academicYear: options.academicYear })
      : existing.courseDetails;
  const [row] = await db
    .update(courses)
    .set({
      termId,
      ...(options?.semesterLabel !== undefined ? { semester: options.semesterLabel } : {}),
      ...(options?.academicYear !== undefined ? { courseDetails: nextDetails } : {}),
      ...(options?.curriculumSemester !== undefined
        ? { curriculumSemester: options.curriculumSemester }
        : {}),
      updatedAt: new Date(),
    })
    .where(eq(courses.id, courseId))
    .returning();
  if (!row) return null;
  const counts = await countActiveEnrollmentsByCourse([row.id]);
  return mapCourseRow(row, counts[row.id] ?? 0);
}

export async function resolveCourseRpsSectionsAtomic(params: {
  courseId: string;
  proposed: CourseSection[];
  decisions: Record<string, 'accept' | 'reject' | string>;
}): Promise<
  | { status: 404; error: string }
  | { status: 400; error: string }
  | { status: 200; sections: CourseSection[]; changes: RpsChange[] }
> {
  const db = getDb();
  return await db.transaction(async (tx) => {
    const [course] = await tx
      .select()
      .from(courses)
      .where(eq(courses.id, params.courseId))
      .for('update');
    if (!course) {
      return { status: 404, error: 'Course not found.' };
    }
    const outcome = applyRpsDecisions(
      course.sections as CourseSection[],
      params.proposed,
      params.decisions
    );
    if (!outcome.ok) {
      return { status: 400, error: outcome.error };
    }
    await tx
      .update(courses)
      .set({ sections: outcome.sections, updatedAt: new Date() })
      .where(eq(courses.id, params.courseId));
    return { status: 200, sections: outcome.sections, changes: outcome.changes };
  });
}

export async function updateCourseAiLimits(courseId: string, limits: StudentAILimits) {
  const db = getDb();
  const [row] = await db
    .update(courses)
    .set({ studentAILimits: limits, updatedAt: new Date() })
    .where(eq(courses.id, courseId))
    .returning();
  return row ?? null;
}

export async function setCourseEmptyCellMode(
  courseId: string,
  mode: 'skip' | 'zero',
  actor: { id: string; name: string; role: string }
): Promise<Course | null> {
  const db = getDb();
  // Enrollment count is read after the transaction: queries on the global db inside a
  // transaction would wait on that same transaction (PGlite runs a single connection).
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(courses)
      .set({ emptyCellMode: mode, updatedAt: new Date() })
      .where(eq(courses.id, courseId))
      .returning();
    if (!updated) return null;
    await appendAudit(
      {
        category: 'grades',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'Updated Empty Cell Mode',
        target: courseId,
        targetId: courseId,
        courseId,
        details: `Empty score cells now count as ${mode === 'zero' ? '0' : 'nothing (skipped)'} in the final grade.`,
      },
      tx
    );
    return updated;
  });
  if (!row) return null;
  const counts = await countActiveEnrollmentsByCourse([row.id]);
  return mapCourseRow(row, counts[row.id] ?? 0);
}

export async function setCourseArchived(
  courseId: string,
  archived: boolean,
  actor: { id: string; name: string; role: string }
): Promise<Course | null> {
  const db = getDb();
  const now = new Date();
  // Read active enrollment counts after the transaction commits so PGlite's single connection never deadlocks.
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(courses)
      .set({
        archivedAt: archived ? now : null,
        updatedAt: now,
      })
      .where(eq(courses.id, courseId))
      .returning();
    if (!updated) return null;
    await appendAudit(
      {
        category: 'roster',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: archived ? 'Archived Course' : 'Restored Course',
        target: updated.code || courseId,
        targetId: courseId,
        courseId,
        details: archived
          ? `Archived course ${updated.code} (${updated.title}).`
          : `Restored course ${updated.code} (${updated.title}) from archive.`,
      },
      tx
    );
    return updated;
  });
  if (!row) return null;
  const counts = await countActiveEnrollmentsByCourse([row.id]);
  return mapCourseRow(row, counts[row.id] ?? 0);
}

export async function setCourseMeeting(
  courseId: string,
  input: {
    meeting: ClassMeeting;
    credits?: number | null;
  },
  actor: { id: string; name: string; role: string }
): Promise<Course | null> {
  const db = getDb();
  const scheduleLabel = formatCourseScheduleLabel(input.meeting);
  const nextClassLabel = formatCourseNextClassLabel(input.meeting.room);
  const now = new Date();
  // Read active enrollment counts after the transaction commits so PGlite's single connection never deadlocks.
  const row = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(courses)
      .where(eq(courses.id, courseId))
      .limit(1);
    if (!existing) return null;

    const nextDetails =
      input.credits !== undefined
        ? mergeCourseDetails(existing.courseDetails, { credits: input.credits })
        : undefined;

    const [updated] = await tx
      .update(courses)
      .set({
        meeting: input.meeting,
        scheduleLabel,
        nextClassLabel,
        ...(nextDetails !== undefined ? { courseDetails: nextDetails } : {}),
        updatedAt: now,
      })
      .where(eq(courses.id, courseId))
      .returning();
    if (!updated) return null;

    const roomPart = input.meeting.room ? ` (${input.meeting.room})` : '';
    const creditsPart =
      input.credits !== undefined
        ? input.credits === null
          ? ', SKS cleared'
          : `, ${input.credits} SKS`
        : '';
    await appendAudit(
      {
        category: 'roster',
        actorId: actor.id,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'Updated Course Weekly Schedule',
        target: updated.code || courseId,
        targetId: courseId,
        courseId,
        details: `Weekly schedule set to ${scheduleLabel}${roomPart}${creditsPart}.`,
      },
      tx
    );
    return updated;
  });
  if (!row) return null;
  const counts = await countActiveEnrollmentsByCourse([row.id]);
  return mapCourseRow(row, counts[row.id] ?? 0);
}

export async function incrementCourseStudentAiUsage(courseId: string) {
  const db = getDb();
  const [row] = await db.select().from(courses).where(eq(courses.id, courseId)).limit(1);
  if (!row) return null;
  const current = row.studentAILimits as StudentAILimits;
  const next: StudentAILimits = { ...current, usedToday: (current.usedToday ?? 0) + 1 };
  const [updated] = await db
    .update(courses)
    .set({ studentAILimits: next, updatedAt: new Date() })
    .where(eq(courses.id, courseId))
    .returning();
  return updated ? (updated.studentAILimits as StudentAILimits) : null;
}

// ==========================================
// Exams & Lessons
// ==========================================
export async function listExamsForCourses(courseIds: string[]): Promise<CourseExam[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const rows = await db
    .select()
    .from(courseExams)
    .where(inArray(courseExams.courseId, courseIds));
  return rows.map((r) => ({
    id: r.id,
    courseId: r.courseId,
    title: r.title,
    date: r.date,
    time: r.time,
    room: r.room,
  }));
}

export async function findExamById(examId: string): Promise<CourseExam | null> {
  const db = getDb();
  const [row] = await db.select().from(courseExams).where(eq(courseExams.id, examId)).limit(1);
  if (!row) return null;
  return {
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    date: row.date,
    time: row.time,
    room: row.room,
  };
}

export async function createExamRecord(params: {
  courseId: string;
  title: string;
  date: string;
  time: string;
  room: string;
}): Promise<CourseExam> {
  const db = getDb();
  const now = new Date();
  const id = `exam-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const [row] = await db
    .insert(courseExams)
    .values({
      id,
      courseId: params.courseId,
      title: params.title,
      date: params.date,
      time: params.time,
      room: params.room,
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  return {
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    date: row.date,
    time: row.time,
    room: row.room,
  };
}

export async function updateExamRecord(
  examId: string,
  patch: { title?: string; date?: string; time?: string; room?: string }
): Promise<CourseExam | null> {
  const db = getDb();
  const [row] = await db
    .update(courseExams)
    .set({
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.date !== undefined ? { date: patch.date } : {}),
      ...(patch.time !== undefined ? { time: patch.time } : {}),
      ...(patch.room !== undefined ? { room: patch.room } : {}),
      updatedAt: new Date(),
    })
    .where(eq(courseExams.id, examId))
    .returning();
  if (!row) return null;
  return {
    id: row.id,
    courseId: row.courseId,
    title: row.title,
    date: row.date,
    time: row.time,
    room: row.room,
  };
}

export async function deleteExamRecord(examId: string): Promise<boolean> {
  const db = getDb();
  const rows = await db
    .delete(courseExams)
    .where(eq(courseExams.id, examId))
    .returning({ id: courseExams.id });
  return rows.length > 0;
}

export async function listLessonsForCourses(
  courseIds: string[],
  viewerUserId: string,
  includeLecturerNotes = false
): Promise<Lesson[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const rows = await db
    .select()
    .from(lessons)
    .where(inArray(lessons.courseId, courseIds));
  if (rows.length === 0) return [];

  const completions = await db
    .select()
    .from(lessonCompletions)
    .where(inArray(lessonCompletions.lessonId, rows.map((r) => r.id)));

  const countByLesson: Record<string, number> = {};
  const completedByViewer = new Set<string>();
  for (const c of completions) {
    countByLesson[c.lessonId] = (countByLesson[c.lessonId] ?? 0) + 1;
    if (c.studentId === viewerUserId) completedByViewer.add(c.lessonId);
  }

  return rows.map((l) => ({
    id: l.id,
    courseId: l.courseId,
    week: l.week,
    topic: l.topic,
    title: l.title,
    type: l.type as LessonType,
    duration: l.duration,
    completed: completedByViewer.has(l.id),
    summary: l.summary,
    contentBlocks: l.contentBlocks as string[],
    slides: (l.slides as Lesson['slides']) ?? undefined,
    videoDuration: l.videoDuration ?? undefined,
    videoTranscript: l.videoTranscript ?? undefined,
    attachments: l.attachments as Lesson['attachments'],
    studentsCompletedCount: l.baseCompletedCount + (countByLesson[l.id] ?? 0),
    elements: (l.elements as ActivityElement[] | null) ?? undefined,
    activities: (l.activities as ActivityMeta[] | null) ?? undefined,
    versions: (l.versions as ActivityVersion[] | null) ?? undefined,
    objectives: Array.isArray(l.objectives) ? (l.objectives as string[]) : [],
    lecturerNotes: includeLecturerNotes ? (l.lecturerNotes ?? '') : undefined,
    outcomeCodes: Array.isArray(l.outcomeCodes) ? (l.outcomeCodes as string[]) : [],
  }));
}

export async function updateLessonPlanMetaRecord(
  lessonId: string,
  patch: {
    objectives?: string[];
    lecturerNotes?: string;
    outcomeCodes?: string[];
  }
): Promise<{ id: string; objectives: string[]; lecturerNotes: string; outcomeCodes: string[] } | null> {
  const db = getDb();
  const [updated] = await db
    .update(lessons)
    .set({
      ...(patch.objectives !== undefined ? { objectives: patch.objectives } : {}),
      ...(patch.lecturerNotes !== undefined ? { lecturerNotes: patch.lecturerNotes } : {}),
      ...(patch.outcomeCodes !== undefined ? { outcomeCodes: patch.outcomeCodes } : {}),
      updatedAt: new Date(),
    })
    .where(eq(lessons.id, lessonId))
    .returning();
  if (!updated) return null;
  return {
    id: updated.id,
    objectives: Array.isArray(updated.objectives) ? (updated.objectives as string[]) : [],
    lecturerNotes: updated.lecturerNotes ?? '',
    outcomeCodes: Array.isArray(updated.outcomeCodes) ? (updated.outcomeCodes as string[]) : [],
  };
}

export async function findLessonById(lessonId: string) {
  const db = getDb();
  const [row] = await db.select().from(lessons).where(eq(lessons.id, lessonId)).limit(1);
  return row ?? null;
}

export async function createLessonRecord(params: {
  courseId: string;
  title: string;
  topic: string;
  week: number;
  type: LessonType;
  duration: string;
  summary: string;
  content: string;
  attachmentName?: string;
}): Promise<Lesson> {
  const db = getDb();
  const now = new Date();
  const id = `les-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const contentBlocks = params.content
    .split('\n')
    .map((p) => p.trim())
    .filter(Boolean);
  const attachments = params.attachmentName
    ? [
        {
          id: `att-${Date.now()}`,
          name: params.attachmentName,
          size: '24 KB',
          type: 'notes' as const,
          content: `# ${params.title}\n\n${params.content}`,
        },
      ]
    : [];

  const [row] = await db
    .insert(lessons)
    .values({
      id,
      courseId: params.courseId,
      week: params.week,
      topic: params.topic.trim() || 'New Topic',
      title: params.title.trim(),
      type: params.type,
      duration: params.duration.trim() || '15 min read',
      summary: params.summary.trim() || params.content.slice(0, 140),
      contentBlocks,
      attachments,
      baseCompletedCount: 0,
      createdAt: now,
      updatedAt: now,
    })
    .returning();

  return {
    id: row.id,
    courseId: row.courseId,
    week: row.week,
    topic: row.topic,
    title: row.title,
    type: row.type as LessonType,
    duration: row.duration,
    completed: false,
    summary: row.summary,
    contentBlocks,
    attachments,
    studentsCompletedCount: 0,
  };
}

export async function toggleLessonCompletionForStudent(lessonId: string, studentId: string) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(lessonCompletions)
    .where(
      and(eq(lessonCompletions.lessonId, lessonId), eq(lessonCompletions.studentId, studentId))
    )
    .limit(1);

  if (existing) {
    await db.delete(lessonCompletions).where(eq(lessonCompletions.id, existing.id));
    return { completed: false };
  }
  const now = new Date();
  await db
    .insert(lessonCompletions)
    .values({
      id: `lc-${lessonId}-${studentId}`,
      lessonId,
      studentId,
      completedAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
  return { completed: true };
}

export async function updateLessonBuilderElements(
  lessonId: string,
  elements: ActivityElement[],
  meta?: {
    title?: string;
    topic?: string;
    duration?: string;
    week?: number;
    saveVersionLabel?: string;
    activities?: ActivityMeta[] | null;
  }
) {
  const db = getDb();
  const [existing] = await db.select().from(lessons).where(eq(lessons.id, lessonId)).limit(1);
  if (!existing) return null;

  const existingActivities = (existing.activities as ActivityMeta[] | null | undefined) ?? undefined;
  const nextActivities: ActivityMeta[] | null =
    meta?.activities === undefined ? (existingActivities ?? null) : meta.activities;

  const prevVersions = (existing.versions as ActivityVersion[] | null) ?? [];
  const nowLabel = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  const nextVersions = meta?.saveVersionLabel
    ? [
        {
          id: `lver-${Date.now()}`,
          savedAt: `Today, ${nowLabel}`,
          label: meta.saveVersionLabel,
          elements: JSON.parse(JSON.stringify(elements)),
          ...(nextActivities ? { activities: JSON.parse(JSON.stringify(nextActivities)) } : {}),
        },
        ...prevVersions,
      ]
    : prevVersions;

  const firstText = elements.find((e) => e.bodyText || e.instruction);
  const [row] = await db
    .update(lessons)
    .set({
      title: meta?.title !== undefined ? meta.title : existing.title,
      topic: meta?.topic !== undefined ? meta.topic : existing.topic,
      duration: meta?.duration !== undefined ? meta.duration : existing.duration,
      week: meta?.week !== undefined ? meta.week : existing.week,
      summary: firstText?.instruction || firstText?.bodyText?.slice(0, 140) || existing.summary,
      elements,
      activities: nextActivities,
      versions: nextVersions,
      updatedAt: new Date(),
    })
    .where(eq(lessons.id, lessonId))
    .returning();
  return row;
}

export async function restoreLessonBuilderVersion(lessonId: string, versionId: string) {
  const db = getDb();
  const [existing] = await db.select().from(lessons).where(eq(lessons.id, lessonId)).limit(1);
  if (!existing) return null;
  const versions = (existing.versions as ActivityVersion[] | null) ?? [];
  const ver = versions.find((v) => v.id === versionId);
  if (!ver) return null;

  const restoredActivities: ActivityMeta[] | null = Array.isArray(ver.activities)
    ? JSON.parse(JSON.stringify(ver.activities))
    : null;

  const [row] = await db
    .update(lessons)
    .set({
      elements: JSON.parse(JSON.stringify(ver.elements)),
      activities: restoredActivities,
      updatedAt: new Date(),
    })
    .where(eq(lessons.id, lessonId))
    .returning();
  return row;
}

// ==========================================
// Announcements, Q&A, Recommendations & Agent Tasks
// ==========================================
export async function listAnnouncementsForCourses(
  courseIds: string[],
  viewerUserId: string
): Promise<Announcement[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const rows = await db
    .select()
    .from(announcements)
    .where(inArray(announcements.courseId, courseIds))
    .orderBy(desc(announcements.createdAt));

  if (rows.length === 0) return [];
  const readRows = await db
    .select()
    .from(announcementReads)
    .where(
      and(
        eq(announcementReads.userId, viewerUserId),
        inArray(announcementReads.announcementId, rows.map((r) => r.id))
      )
    );
  const readSet = new Set(readRows.map((r) => r.announcementId));

  return rows.map((r) => ({
    id: r.id,
    courseId: r.courseId,
    author: r.author,
    title: r.title,
    body: r.body,
    postedAt: r.postedAt,
    unread: !readSet.has(r.id),
  }));
}

export async function createAnnouncementRecord(params: {
  courseId: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string;
}): Promise<Announcement> {
  const db = getDb();
  const now = new Date();
  const id = `ann-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  await db.insert(announcements).values({
    id,
    courseId: params.courseId,
    authorId: params.authorId,
    author: params.authorName,
    title: params.title.trim(),
    body: params.body.trim(),
    postedAt: 'Just now',
    createdAt: now,
    updatedAt: now,
  });
  return {
    id,
    courseId: params.courseId,
    author: params.authorName,
    title: params.title.trim(),
    body: params.body.trim(),
    postedAt: 'Just now',
    unread: true,
  };
}

export async function markCourseAnnouncementsReadForUser(courseId: string, userId: string) {
  const db = getDb();
  const anns = await db
    .select({ id: announcements.id })
    .from(announcements)
    .where(eq(announcements.courseId, courseId));
  if (anns.length === 0) return;
  const now = new Date();
  await db
    .insert(announcementReads)
    .values(
      anns.map((a) => ({
        id: `annr-${a.id}-${userId}`,
        announcementId: a.id,
        userId,
        createdAt: now,
        updatedAt: now,
      }))
    )
    .onConflictDoNothing();
}

export async function listQaPostsForCourses(courseIds: string[]): Promise<QAPost[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const posts = await db
    .select()
    .from(qaPosts)
    .where(inArray(qaPosts.courseId, courseIds))
    .orderBy(desc(qaPosts.createdAt));

  if (posts.length === 0) return [];
  const replies = await db
    .select()
    .from(qaReplies)
    .where(inArray(qaReplies.postId, posts.map((p) => p.id)));

  const repliesByPost: Record<string, QAPost['replies']> = {};
  for (const r of replies) {
    if (!repliesByPost[r.postId]) repliesByPost[r.postId] = [];
    repliesByPost[r.postId].push({
      id: r.id,
      authorId: r.authorId ?? '',
      authorName: r.authorName,
      authorRole: r.authorRole as 'dosen' | 'mahasiswa',
      body: r.body,
      postedAt: r.postedAt,
      verifiedByInstructor: r.verifiedByInstructor,
    });
  }

  return posts.map((p) => ({
    id: p.id,
    courseId: p.courseId,
    lessonId: p.lessonId ?? undefined,
    authorId: p.authorId ?? '',
    authorName: p.authorName,
    title: p.title,
    body: p.body,
    postedAt: p.postedAt,
    replies: repliesByPost[p.id] ?? [],
  }));
}

export async function findQaPostById(postId: string) {
  const db = getDb();
  const [row] = await db.select().from(qaPosts).where(eq(qaPosts.id, postId)).limit(1);
  return row ?? null;
}

export async function createQaPostRecord(params: {
  courseId: string;
  lessonId?: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string;
}): Promise<QAPost> {
  const db = getDb();
  const now = new Date();
  const id = `qa-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  await db.insert(qaPosts).values({
    id,
    courseId: params.courseId,
    lessonId: params.lessonId ?? null,
    authorId: params.authorId,
    authorName: params.authorName,
    title: params.title.trim(),
    body: params.body.trim(),
    postedAt: 'Just now',
    createdAt: now,
    updatedAt: now,
  });
  return {
    id,
    courseId: params.courseId,
    lessonId: params.lessonId,
    authorId: params.authorId,
    authorName: params.authorName,
    title: params.title.trim(),
    body: params.body.trim(),
    postedAt: 'Just now',
    replies: [],
  };
}

export async function createQaReplyRecord(params: {
  postId: string;
  authorId: string;
  authorName: string;
  authorRole: ServerUserRole;
  body: string;
}) {
  const db = getDb();
  const now = new Date();
  const id = `qar-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  await db.insert(qaReplies).values({
    id,
    postId: params.postId,
    authorId: params.authorId,
    authorName: params.authorName,
    authorRole: params.authorRole,
    body: params.body.trim(),
    postedAt: 'Just now',
    verifiedByInstructor: params.authorRole === 'dosen',
    createdAt: now,
    updatedAt: now,
  });
  return {
    id,
    authorId: params.authorId,
    authorName: params.authorName,
    authorRole: params.authorRole,
    body: params.body.trim(),
    postedAt: 'Just now',
    verifiedByInstructor: params.authorRole === 'dosen',
  };
}

export async function toggleQaReplyVerified(replyId: string, postId: string) {
  const db = getDb();
  const [existing] = await db
    .select()
    .from(qaReplies)
    .where(and(eq(qaReplies.id, replyId), eq(qaReplies.postId, postId)))
    .limit(1);
  if (!existing) return null;
  const [updated] = await db
    .update(qaReplies)
    .set({ verifiedByInstructor: !existing.verifiedByInstructor, updatedAt: new Date() })
    .where(and(eq(qaReplies.id, replyId), eq(qaReplies.postId, postId)))
    .returning();
  return updated ?? null;
}

export async function listRecommendationsForCourses(courseIds: string[]): Promise<AIRecommendation[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const rows = await db
    .select()
    .from(aiRecommendations)
    .where(inArray(aiRecommendations.courseId, courseIds));
  return rows.map((r) => ({
    id: r.id,
    courseId: r.courseId,
    kind: r.kind as AIRecommendation['kind'],
    title: r.title,
    detail: r.detail,
    status: r.status as AIRecommendation['status'],
  }));
}

export async function findRecommendationById(recId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(aiRecommendations)
    .where(eq(aiRecommendations.id, recId))
    .limit(1);
  return row ?? null;
}

export async function updateRecommendationStatusRecord(
  recId: string,
  status: AIRecommendation['status']
) {
  const db = getDb();
  const [row] = await db
    .update(aiRecommendations)
    .set({ status, updatedAt: new Date() })
    .where(eq(aiRecommendations.id, recId))
    .returning();
  return row ?? null;
}

export async function listAgentTasksForCourses(courseIds: string[]): Promise<AgentTask[]> {
  if (courseIds.length === 0) return [];
  const db = getDb();
  const rows = await db
    .select()
    .from(agentTasks)
    .where(inArray(agentTasks.courseId, courseIds))
    .orderBy(desc(agentTasks.createdAt));
  return rows.map((r) => ({
    id: r.id,
    courseId: r.courseId,
    title: r.title,
    status: r.status as AgentTask['status'],
    progressPct: r.progressPct,
    summary: r.summary,
    createdAt: r.createdAtLabel,
  }));
}

export async function createAgentTaskRecord(params: {
  courseId: string;
  title: string;
  summary: string;
}): Promise<AgentTask> {
  const db = getDb();
  const now = new Date();
  const id = `agt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  await db.insert(agentTasks).values({
    id,
    courseId: params.courseId,
    title: params.title,
    status: 'awaiting_approval',
    progressPct: 100,
    summary: params.summary,
    createdAtLabel: 'Just now',
    createdAt: now,
    updatedAt: now,
  });
  return {
    id,
    courseId: params.courseId,
    title: params.title,
    status: 'awaiting_approval',
    progressPct: 100,
    summary: params.summary,
    createdAt: 'Just now',
  };
}

export async function findAgentTaskById(taskId: string) {
  const db = getDb();
  const [row] = await db
    .select()
    .from(agentTasks)
    .where(eq(agentTasks.id, taskId))
    .limit(1);
  return row ?? null;
}

export async function updateAgentTaskStatusRecord(taskId: string, status: AgentTask['status']) {
  const db = getDb();
  const [row] = await db
    .update(agentTasks)
    .set({ status, updatedAt: new Date() })
    .where(eq(agentTasks.id, taskId))
    .returning();
  return row ?? null;
}
