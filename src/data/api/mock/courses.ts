import { Course, CourseSection, Lesson, QAPost, QAReply, SelfEnrollMode } from '../../../types/lms';
import {
  formatCourseNextClassLabel,
  formatCourseScheduleLabel,
  validateCourseMeetingInput,
} from '../../../shared/calendarLayout';
import { canStudentSeeFile } from '../../../shared/fileVisibility';
import { ApiError, CoursesApi, RpsCoverageRow, paginateArray } from '../types';
import { getMockStudentSectionId, stripMockFileForStudent } from './files';
import { MockStore } from './state';

export function createMockCoursesApi(store: MockStore): CoursesApi {
  const enrollmentSettings = new Map<
    string,
    {
      selfEnrollMode: SelfEnrollMode;
      enrollCode: string | null;
      enrollClosesAt: string | null;
      studentsChooseClass: boolean;
      sectionMeta: Record<string, { capacity: number | null; scheduleNote: string | null }>;
    }
  >();
  return {
    getWorkspace() {
      return store.runQuery(() => {
        if (store.isEmptyMode() || store.currentUser?.role === 'admin') {
          return {
            courses: [],
            lessons: [],
            assignments: [],
            submissions: [],
            releaseHistory: [],
            liveSessions: [],
            attendance: [],
            files: [],
            folders: [],
            recommendations: [],
            agentTasks: [],
            announcements: [],
            qaPosts: [],
            exams: [],
            personalEvents: [],
            academicTerms: store.workspace.academicTerms ?? [],
            academicCalendarEvents: store.workspace.academicCalendarEvents ?? [],
            students: [],
            remindedKeys: {},
          };
        }
        const clone = JSON.parse(JSON.stringify(store.workspace));
        if (store.currentUser?.role === 'mahasiswa') {
          clone.files = (store.workspace.files ?? [])
            .filter((f) => !f.trashed && canStudentSeeFile(store.currentUser!, getMockStudentSectionId(store, f.courseId), f))
            .map(stripMockFileForStudent);
        }
        return clone;
      });
    },
    list(params) {
      return store.runQuery(() =>
        paginateArray(
          store.isEmptyMode() || store.currentUser?.role === 'admin'
            ? []
            : store.workspace.courses,
          params
        )
      );
    },
    create(input, requestId) {
      return store.runMutation('courses.create', requestId, () => {
        store.assertDosen();
        const term = (store.workspace.academicTerms ?? []).find((t) => t.id === input.termId);
        if (!term) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Selected academic term was not found.' });
        }
        const course: Course = {
          id: `crs-${Date.now().toString(36)}`,
          code: input.code,
          title: input.title,
          instructor: store.currentUser?.name ?? 'Dr. Elena Rostova',
          semester: term.name,
          termId: term.id,
          curriculumSemester: input.curriculumSemester ?? null,
          accentColor: input.accentColor || '#1e40af',
          coverImage: input.coverImage ?? '',
          scheduleLabel: input.scheduleLabel,
          nextClassLabel: input.scheduleLabel,
          meeting: { daysOfWeek: [1, 3], startTime: '09:00', endTime: '10:30', room: input.room },
          enrolledCount: store.workspace.students.length,
          weights: [
            { category: 'Assignments', weight: 40, color: '#2563eb' },
            { category: 'Quizzes', weight: 20, color: '#0ea5e9' },
            { category: 'Midterm', weight: 20, color: '#8b5cf6' },
            { category: 'Final', weight: 20, color: '#10b981' },
          ],
          cplOutcomes: [{ code: 'CPL-1', description: 'Core domain mastery' }],
          cpmkOutcomes: [
            { code: 'CPMK-1', cplCode: 'CPL-1', description: 'Foundational analysis', linkedSectionIds: [] },
          ],
          subCpmkOutcomes: [],
          sections: [],
          assessmentComponents: [],
          courseDetails: {},
          studentAILimits: {
            enabled: true,
            dailyMessageLimit: 20,
            usedToday: 0,
            hintsOnly: true,
          },
        };
        store.workspace.courses = [course, ...store.workspace.courses];
        return { course };
      });
    },
    updateRps(courseId, sections, requestId) {
      return store.runMutation('courses.updateRps', requestId, () => {
        const idx = store.workspace.courses.findIndex((c) => c.id === courseId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        store.workspace.courses[idx] = { ...store.workspace.courses[idx], sections };
        return { courseId, sections };
      });
    },
    diffRps(courseId, sections, requestId) {
      return store.runMutation('courses.diffRps', requestId, () => {
        const course = store.workspace.courses.find((c) => c.id === courseId);
        if (!course) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        const changes: { id: string; before?: CourseSection; after?: CourseSection }[] = [];
        const maxLen = Math.max(course.sections.length, sections.length);
        for (let i = 0; i < maxLen; i += 1) {
          const before = course.sections[i];
          const after = sections[i];
          if (JSON.stringify(before) !== JSON.stringify(after)) {
            changes.push({ id: after?.id ?? before?.id ?? `diff-${i}`, before, after });
          }
        }
        return { changes };
      });
    },
    resolveRpsDiff(courseId, proposed, decisions, requestId) {
      return store.runMutation('courses.resolveRpsDiff', requestId, () => {
        const idx = store.workspace.courses.findIndex((c) => c.id === courseId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        const existing = store.workspace.courses[idx].sections;
        const resolved = proposed.map((sec, i) =>
          decisions[sec.id] === 'reject' && existing[i] ? existing[i] : sec
        );
        store.workspace.courses[idx] = { ...store.workspace.courses[idx], sections: resolved };
        return { courseId, sections: resolved };
      });
    },
    saveRpsPlan(courseId, plan, requestId) {
      return store.runMutation('courses.saveRpsPlan', requestId, () => {
        const idx = store.workspace.courses.findIndex((c) => c.id === courseId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        store.workspace.courses[idx] = { ...store.workspace.courses[idx], ...plan };
        return { courseId, plan };
      });
    },
    setCourseTerm(courseId, termId, requestId) {
      return store.runMutation('courses.setCourseTerm', requestId, () => {
        const idx = store.workspace.courses.findIndex((c) => c.id === courseId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        const term = termId
          ? (store.workspace.academicTerms ?? []).find((t) => t.id === termId)
          : null;
        if (termId && !term) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Academic term not found.' });
        }
        const current = store.workspace.courses[idx];
        const nextCourse: Course = {
          ...current,
          termId: termId ?? null,
          ...(term ? { semester: term.name } : {}),
          courseDetails: term
            ? { ...(current.courseDetails ?? {}), academicYear: term.academicYear }
            : current.courseDetails,
        };
        store.workspace.courses[idx] = nextCourse;
        return { course: nextCourse };
      });
    },
    setCourseCurriculumSemester(courseId, curriculumSemester, requestId) {
      return store.runMutation('courses.setCourseCurriculumSemester', requestId, () => {
        const idx = store.workspace.courses.findIndex((c) => c.id === courseId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        const nextCourse: Course = {
          ...store.workspace.courses[idx],
          curriculumSemester: curriculumSemester ?? null,
        };
        store.workspace.courses[idx] = nextCourse;
        return { course: nextCourse };
      });
    },
    uploadThumbnail(courseId, payload, requestId) {
      return store.runMutation('courses.uploadThumbnail', requestId ?? 'req', () => {
        const idx = store.workspace.courses.findIndex((c) => c.id === courseId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        const allowed = ['image/png', 'image/jpeg', 'image/webp'];
        if (!allowed.includes(payload.mimeType)) {
          throw new ApiError({
            code: 'VALIDATION_ERROR',
            status: 400,
            message: 'Only PNG, JPEG, and WebP images are supported.',
          });
        }
        const raw = payload.contentBase64.includes(',')
          ? payload.contentBase64.split(',').pop() || ''
          : payload.contentBase64;
        const dataUrl = `data:${payload.mimeType};base64,${raw}`;
        const nextCourse: Course = {
          ...store.workspace.courses[idx],
          coverImage: dataUrl,
        };
        store.workspace.courses[idx] = nextCourse;
        return { course: nextCourse };
      });
    },
    removeThumbnail(courseId, requestId) {
      return store.runMutation('courses.removeThumbnail', requestId ?? 'req', () => {
        const idx = store.workspace.courses.findIndex((c) => c.id === courseId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        const nextCourse: Course = {
          ...store.workspace.courses[idx],
          coverImage: '',
        };
        store.workspace.courses[idx] = nextCourse;
        return { course: nextCourse };
      });
    },
    getRpsCoverage(courseId) {
      return store.runQuery(() => {
        const course = store.workspace.courses.find((c) => c.id === courseId);
        if (!course) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        const coverage: RpsCoverageRow[] = course.cpmkOutcomes.map((cpmk) => {
          const matching = course.sections.filter((s) => s.cpmkCodes.includes(cpmk.code));
          return {
            code: cpmk.code,
            cplCode: cpmk.cplCode,
            description: cpmk.description,
            assessed: matching.some((s) => Boolean(s.assessmentNote.trim())),
            sections: matching.map((s) => ({
              id: s.id,
              week: s.week,
              assessmentNote: s.assessmentNote,
            })),
          };
        });
        return { coverage };
      });
    },
    setEmptyCellMode(courseId, mode, requestId) {
      return store.runMutation('courses.setEmptyCellMode', requestId, () => {
        const idx = store.workspace.courses.findIndex((c) => c.id === courseId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        const course: Course = { ...store.workspace.courses[idx], emptyCellMode: mode };
        store.workspace.courses[idx] = course;
        return { course };
      });
    },
    setCourseArchived(courseId, archived, requestId) {
      return store.runMutation('courses.setCourseArchived', requestId, () => {
        store.assertDosen();
        const idx = store.workspace.courses.findIndex((c) => c.id === courseId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        const course: Course = {
          ...store.workspace.courses[idx],
          archivedAt: archived ? new Date().toISOString() : null,
        };
        store.workspace.courses[idx] = course;
        return { course };
      });
    },
    setCourseMeeting(courseId, input, requestId) {
      return store.runMutation('courses.setCourseMeeting', requestId, () => {
        store.assertDosen();
        const idx = store.workspace.courses.findIndex((c) => c.id === courseId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        const validated = validateCourseMeetingInput(input);
        if (!validated.ok) {
          throw new ApiError({ code: 'VALIDATION_ERROR', status: 400, message: validated.error });
        }
        const current = store.workspace.courses[idx];
        const nextDetails = { ...(current.courseDetails ?? {}) };
        if (validated.data.creditsProvided) {
          if (validated.data.credits === null) {
            delete nextDetails.credits;
          } else {
            nextDetails.credits = validated.data.credits;
          }
        }
        const course: Course = {
          ...current,
          meeting: validated.data.meeting,
          scheduleLabel: formatCourseScheduleLabel(validated.data.meeting),
          nextClassLabel: formatCourseNextClassLabel(validated.data.meeting.room),
          courseDetails: nextDetails,
        };
        store.workspace.courses[idx] = course;
        return { course };
      });
    },
    updateAiLimits(courseId, limits, requestId) {
      return store.runMutation('courses.updateAiLimits', requestId, () => {
        const idx = store.workspace.courses.findIndex((c) => c.id === courseId);
        if (idx < 0) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        store.workspace.courses[idx] = { ...store.workspace.courses[idx], studentAILimits: limits };
        return { courseId, limits };
      });
    },
    postAnnouncement(courseId, input, requestId) {
      return store.runMutation('courses.postAnnouncement', requestId, () => {
        const announcement = {
          id: `ann-${Date.now().toString(36)}`,
          courseId,
          author: store.currentUser?.name ?? 'Lecturer',
          title: input.title,
          body: input.body,
          postedAt: 'Just now',
          unread: true,
        };
        store.workspace.announcements = [announcement, ...store.workspace.announcements];
        return { announcement };
      });
    },
    markAnnouncementsRead(courseId, requestId) {
      return store.runMutation('courses.markAnnouncementsRead', requestId, () => {
        store.workspace.announcements = store.workspace.announcements.map((a) =>
          a.courseId === courseId ? { ...a, unread: false } : a
        );
        return { ok: true };
      });
    },
    addQuestion(courseId, input, requestId) {
      return store.runMutation('courses.addQuestion', requestId, () => {
        const post: QAPost = {
          id: `qa-${Date.now().toString(36)}`,
          courseId,
          lessonId: input.lessonId,
          authorId: store.currentUser?.id ?? 'lec-elena',
          authorName: store.currentUser?.name ?? 'User',
          title: input.title,
          body: input.body,
          postedAt: 'Just now',
          replies: [],
        };
        store.workspace.qaPosts = [post, ...store.workspace.qaPosts];
        return { post };
      });
    },
    addReply(questionId, body, requestId) {
      return store.runMutation('courses.addReply', requestId, () => {
        const post = store.workspace.qaPosts.find((q) => q.id === questionId);
        if (!post) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Question not found.' });
        const reply: QAReply = {
          id: `rep-${Date.now().toString(36)}`,
          authorId: store.currentUser?.id ?? 'lec-elena',
          authorName: store.currentUser?.name ?? 'User',
          authorRole: store.currentUser?.role ?? 'dosen',
          body,
          postedAt: 'Just now',
          verifiedByInstructor: store.currentUser?.role === 'dosen',
        };
        post.replies = [...post.replies, reply];
        return { postId: questionId, reply };
      });
    },
    toggleVerifyReply(questionId, replyId, requestId) {
      return store.runMutation('courses.toggleVerifyReply', requestId, () => {
        const post = store.workspace.qaPosts.find((q) => q.id === questionId);
        const reply = post?.replies.find((r) => r.id === replyId);
        if (!reply) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Reply not found.' });
        reply.verifiedByInstructor = !reply.verifiedByInstructor;
        return { postId: questionId, replyId, verifiedByInstructor: reply.verifiedByInstructor };
      });
    },
    addLesson(courseId, input, requestId) {
      return store.runMutation('courses.addLesson', requestId, () => {
        const lesson: Lesson = {
          id: `les-${Date.now().toString(36)}`,
          courseId,
          week: input.week,
          topic: input.topic,
          title: input.title,
          type: input.type,
          duration: input.duration,
          completed: false,
          summary: input.summary,
          contentBlocks: [input.content],
          attachments: input.attachmentName
            ? [
                {
                  id: `att-${Date.now().toString(36)}`,
                  name: input.attachmentName,
                  size: '120 KB',
                  type: 'notes',
                  content: input.content,
                },
              ]
            : [],
          studentsCompletedCount: 0,
        };
        store.workspace.lessons = [...store.workspace.lessons, lesson];
        return { lesson };
      });
    },
    toggleLessonComplete(lessonId, requestId) {
      return store.runMutation('courses.toggleLessonComplete', requestId, () => {
        store.assertAcademic();
        const lesson = store.workspace.lessons.find((l) => l.id === lessonId);
        if (!lesson) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Lesson not found.' });
        lesson.completed = !lesson.completed;
        lesson.studentsCompletedCount = lesson.completed
          ? lesson.studentsCompletedCount + 1
          : Math.max(0, lesson.studentsCompletedCount - 1);
        return { lessonId, completed: lesson.completed };
      });
    },
    updateLessonPlanMeta(lessonId, input, requestId) {
      return store.runMutation('courses.updateLessonPlanMeta', requestId, () => {
        store.assertDosen();
        const lesson = store.workspace.lessons.find((l) => l.id === lessonId);
        if (!lesson) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Lesson not found.' });
        }
        lesson.objectives = [...input.objectives];
        lesson.lecturerNotes = input.lecturerNotes;
        lesson.outcomeCodes = [...input.outcomeCodes];
        return {
          lesson: {
            id: lesson.id,
            objectives: lesson.objectives,
            lecturerNotes: lesson.lecturerNotes,
            outcomeCodes: lesson.outcomeCodes,
          },
        };
      });
    },
    listStudents(courseId) {
      return store.runQuery(() => {
        store.assertDosen();
        const course = store.workspace.courses.find((c) => c.id === courseId);
        if (!course) throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        if (store.isEmptyMode()) return { students: [] };
        const sectionNameById = new Map(
          (store.courseSections.get(courseId) ?? []).map((sec) => [sec.id, sec.name] as const)
        );
        return {
          students: store.workspace.students
            .filter((s) => !store.droppedFromCourse.has(`${courseId}:${s.id}`))
            .map((s) => {
              const sectionId = store.studentSectionByCourse.get(`${courseId}:${s.id}`) ?? null;
              return {
                sectionId,
                sectionName: sectionId ? sectionNameById.get(sectionId) ?? null : null,
                id: s.id,
                role: 'mahasiswa' as const,
                name: s.name,
                email: s.email,
                nim: s.nim,
                major: s.major,
                year: s.year,
                initials: s.initials,
                language: s.language,
                mustChangePassword: Boolean(s.mustChangePassword),
                emailVerified: true,
                recoveryPromptDismissed: true,
                welcomeTourSeen: true,
                status: 'active' as const,
                lastLoginAt: null,
              };
            }),
        };
      });
    },
    listCatalog() {
      return store.runQuery(() => ({
        courses: store.workspace.courses
          .filter((c) => !c.archivedAt)
          .map((c) => {
            const saved = enrollmentSettings.get(c.id);
            return {
              id: c.id,
              code: c.code,
              title: c.title,
              instructor: c.instructor,
              semester: c.semester,
              termId: c.termId ?? null,
              scheduleLabel: c.scheduleLabel ?? '',
              selfEnrollMode: saved?.selfEnrollMode ?? ('open' as const),
              enrollClosesAt: saved?.enrollClosesAt ?? null,
              studentsChooseClass: saved?.studentsChooseClass ?? Boolean(c.studentsChooseClass),
              alreadyEnrolled: true,
              enrolledSectionId: null,
              sections: [],
            };
          }),
      }));
    },
    selfEnroll(courseId, input, requestId) {
      return store.runMutation('courses.selfEnroll', requestId, () => {
        store.assertAcademic();
        const saved = enrollmentSettings.get(courseId);
        const allowChoice = saved?.studentsChooseClass ?? false;
        return {
          ok: true as const,
          status: 'enrolled' as const,
          sectionId: allowChoice ? input.sectionId ?? null : null,
          sectionName: null,
        };
      });
    },
    getEnrollmentSettings(courseId) {
      return store.runQuery(() => {
        store.assertDosen();
        const course = store.workspace.courses.find((c) => c.id === courseId);
        if (!course) {
          throw new ApiError({ code: 'NOT_FOUND', status: 404, message: 'Course not found.' });
        }
        const saved = enrollmentSettings.get(courseId);
        const sections = (store.courseSections.get(courseId) ?? [])
          .slice()
          .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
          .map((sec) => {
            const meta = saved?.sectionMeta[sec.id];
            return {
              id: sec.id,
              name: sec.name,
              capacity: meta?.capacity ?? null,
              scheduleNote: meta?.scheduleNote ?? null,
            };
          });
        return {
          selfEnrollMode: saved?.selfEnrollMode ?? 'closed',
          enrollCode: saved?.enrollCode ?? null,
          enrollClosesAt: saved?.enrollClosesAt ?? null,
          studentsChooseClass: saved?.studentsChooseClass ?? Boolean(course.studentsChooseClass),
          sections,
        };
      });
    },
    updateEnrollmentSettings(courseId, input, requestId) {
      return store.runMutation('courses.updateEnrollmentSettings', requestId, () => {
        store.assertDosen();
        const prev = enrollmentSettings.get(courseId) ?? {
          selfEnrollMode: 'closed' as SelfEnrollMode,
          enrollCode: null,
          enrollClosesAt: null,
          studentsChooseClass: false,
          sectionMeta: {},
        };
        const nextSectionMeta = { ...prev.sectionMeta };
        if (Array.isArray(input.sectionCapacities)) {
          for (const item of input.sectionCapacities) {
            nextSectionMeta[item.sectionId] = {
              capacity: item.capacity ?? null,
              scheduleNote:
                item.scheduleNote !== undefined
                  ? item.scheduleNote
                  : nextSectionMeta[item.sectionId]?.scheduleNote ?? null,
            };
          }
        }
        const nextStudentsChooseClass =
          typeof input.studentsChooseClass === 'boolean'
            ? input.studentsChooseClass
            : prev.studentsChooseClass;
        enrollmentSettings.set(courseId, {
          selfEnrollMode: input.selfEnrollMode ?? prev.selfEnrollMode,
          enrollCode:
            input.enrollCode !== undefined
              ? input.enrollCode
                ? input.enrollCode.trim().toUpperCase().slice(0, 24)
                : null
              : prev.enrollCode,
          enrollClosesAt:
            input.enrollClosesAt !== undefined ? input.enrollClosesAt : prev.enrollClosesAt,
          studentsChooseClass: nextStudentsChooseClass,
          sectionMeta: nextSectionMeta,
        });
        const idx = store.workspace.courses.findIndex((c) => c.id === courseId);
        if (idx >= 0) {
          store.workspace.courses[idx] = {
            ...store.workspace.courses[idx],
            studentsChooseClass: nextStudentsChooseClass,
          };
        }
        return { ok: true as const };
      });
    },
  };
}
