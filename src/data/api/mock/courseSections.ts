import { SECTIONS_PER_COURSE_MAX, normalizeSectionName } from '../../../shared/courseSections';
import { formatCourseScheduleLabel, validateCourseMeetingInput } from '../../../shared/calendarLayout';
import { ApiError, ClassSection, CourseSectionsApi, CourseSectionsListing } from '../types';
import { MockStore } from './state';

const fail = (status: number, code: string, message: string, payload?: unknown): never => {
  throw new ApiError({ code, status, message, payload: { code, error: message, ...(payload as object) } });
};

export function createMockCourseSectionsApi(store: MockStore): CourseSectionsApi {
  const sectionsOf = (courseId: string) => {
    if (!store.courseSections.has(courseId)) store.courseSections.set(courseId, []);
    return store.courseSections.get(courseId)!;
  };

  const assertCourse = (courseId: string) => {
    store.assertDosen();
    if (!store.workspace.courses.some((c) => c.id === courseId)) {
      fail(404, 'NOT_FOUND', 'Course not found.');
    }
  };

  const isEnrolled = (courseId: string, studentId: string) =>
    store.workspace.students.some((s) => s.id === studentId) &&
    !store.droppedFromCourse.has(`${courseId}:${studentId}`);

  const listing = (courseId: string): CourseSectionsListing => {
    const list = [...sectionsOf(courseId)].sort((a, b) => a.sortOrder - b.sortOrder);
    const counts = new Map<string, number>();
    let unassigned = 0;
    for (const stu of store.workspace.students) {
      if (!isEnrolled(courseId, stu.id)) continue;
      const sid = store.studentSectionByCourse.get(`${courseId}:${stu.id}`);
      if (sid && list.some((x) => x.id === sid)) counts.set(sid, (counts.get(sid) ?? 0) + 1);
      else unassigned += 1;
    }
    const sections: ClassSection[] = list.map((x) => ({
      id: x.id,
      name: x.name,
      sortOrder: x.sortOrder,
      scheduleNote: x.scheduleNote ?? null,
      meeting: x.meeting ?? null,
      studentCount: counts.get(x.id) ?? 0,
    }));
    return { sections, unassignedCount: unassigned };
  };

  const invalidNameMessage = 'Class name must be 1-24 characters: letters, digits, spaces, dashes or underscores.';

  const validName = (courseId: string, raw: string, exceptId?: string): string => {
    const name = normalizeSectionName(raw);
    if (!name) return fail(400, 'invalid_name', invalidNameMessage);
    const dup = sectionsOf(courseId).some(
      (x) => x.id !== exceptId && x.name.toLowerCase() === name.toLowerCase()
    );
    if (dup) fail(409, 'duplicate_name', 'A class with this name already exists.');
    return name;
  };

  const withSection = (courseId: string, id: string) => {
    const l = listing(courseId);
    return { ...l, section: l.sections.find((x) => x.id === id)! };
  };

  return {
    list(courseId) {
      return store.runQuery(() => {
        assertCourse(courseId);
        return listing(courseId);
      });
    },
    create(courseId, name, requestId) {
      return store.runMutation('courseSections.create', requestId, () => {
        assertCourse(courseId);
        const clean = validName(courseId, name);
        const list = sectionsOf(courseId);
        if (list.length >= SECTIONS_PER_COURSE_MAX) {
          fail(409, 'section_limit', `A course can have at most ${SECTIONS_PER_COURSE_MAX} classes.`);
        }
        const sec = {
          id: `sec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          name: clean,
          sortOrder: list.reduce((m, x) => Math.max(m, x.sortOrder), 0) + 1,
          meeting: null,
          scheduleNote: null,
        };
        list.push(sec);
        return withSection(courseId, sec.id);
      });
    },
    rename(courseId, sectionId, name, requestId) {
      return store.runMutation('courseSections.rename', requestId, () => {
        assertCourse(courseId);
        const sec = sectionsOf(courseId).find((x) => x.id === sectionId);
        if (!sec) return fail(404, 'NOT_FOUND', 'Class not found.');
        sec.name = validName(courseId, name, sectionId);
        return withSection(courseId, sectionId);
      });
    },
    setMeeting(courseId, sectionId, input, requestId) {
      return store.runMutation('courseSections.setMeeting', requestId, () => {
        assertCourse(courseId);
        const sec = sectionsOf(courseId).find((x) => x.id === sectionId);
        if (!sec) return fail(404, 'NOT_FOUND', 'Class not found.');
        if ('meeting' in input) {
          sec.meeting = null;
          sec.scheduleNote = null;
        } else {
          const validated = validateCourseMeetingInput(input);
          if (!validated.ok) return fail(400, 'VALIDATION_ERROR', validated.error);
          sec.meeting = validated.data.meeting;
          sec.scheduleNote = formatCourseScheduleLabel(validated.data.meeting) || null;
        }
        return withSection(courseId, sectionId);
      });
    },
    remove(courseId, sectionId, requestId) {
      return store.runMutation('courseSections.remove', requestId, () => {
        assertCourse(courseId);
        const list = sectionsOf(courseId);
        const idx = list.findIndex((x) => x.id === sectionId);
        if (idx < 0) return fail(404, 'NOT_FOUND', 'Class not found.');
        const count = listing(courseId).sections.find((x) => x.id === sectionId)?.studentCount ?? 0;
        if (count > 0) {
          return fail(409, 'section_not_empty', 'Move the students out of this class before removing it.', {
            studentCount: count,
          });
        }
        const tied =
          store.workspace.attendance.some((a) => a.sectionId === sectionId) ||
          store.workspace.liveSessions.some((s) => s.sectionId === sectionId) ||
          store.workspace.assignments.some((a) => a.sectionId === sectionId);
        if (tied) {
          return fail(
            409,
            'section_in_use',
            'Attendance, live sessions or tasks are tied to this class, so it cannot be removed.'
          );
        }
        list.splice(idx, 1);
        return { ok: true, ...listing(courseId) };
      });
    },
    assignStudents(courseId, input, requestId) {
      return store.runMutation('courseSections.assignStudents', requestId, () => {
        assertCourse(courseId);
        const ids = input.studentIds;
        if (ids.length === 0 || ids.length > 200) {
          return fail(400, 'VALIDATION_ERROR', 'studentIds must be an array of 1 to 200 student ids.');
        }
        if (input.sectionId !== null && !sectionsOf(courseId).some((x) => x.id === input.sectionId)) {
          return fail(404, 'NOT_FOUND', 'Class not found in this course.');
        }
        const invalid = ids.filter((id) => !isEnrolled(courseId, id));
        if (invalid.length > 0) {
          return fail(400, 'not_enrolled', 'Only students actively enrolled in this course can be moved.', {
            invalidStudentIds: invalid,
          });
        }
        for (const id of ids) {
          const key = `${courseId}:${id}`;
          if (input.sectionId === null) store.studentSectionByCourse.delete(key);
          else store.studentSectionByCourse.set(key, input.sectionId);
        }
        return { updated: ids.length, sectionId: input.sectionId, ...listing(courseId) };
      });
    },
    // The demo data keeps one shared grade book, so no score ever stays behind.
    moveClassScores(_courseId, _studentIds, requestId) {
      return store.runMutation('courseSections.moveClassScores', requestId, () => ({ moved: 0, heldScores: [] }));
    },
    addStudent(courseId, input, requestId) {
      return store.runMutation('courseSections.addStudent', requestId, () => {
        assertCourse(courseId);
        const nim = input.nim.trim();
        if (!/^[0-9A-Za-z.-]{3,32}$/.test(nim)) return fail(400, 'invalid_nim', 'A valid NIM is required.');
        const sectionId = input.sectionId ?? null;
        if (sectionId && !sectionsOf(courseId).some((x) => x.id === sectionId)) {
          return fail(400, 'wrong_section', 'sectionId does not belong to this course.');
        }
        const stu = store.workspace.students.find((s) => s.nim === nim);
        if (!stu) {
          return fail(
            404,
            'no_account',
            'No student account exists for this NIM. Ask an administrator to activate it first.'
          );
        }
        const key = `${courseId}:${stu.id}`;
        const status = store.droppedFromCourse.has(key) ? 'reactivated' : 'already_enrolled';
        store.droppedFromCourse.delete(key);
        if (sectionId) store.studentSectionByCourse.set(key, sectionId);
        const sectionName = sectionId
          ? sectionsOf(courseId).find((x) => x.id === sectionId)?.name ?? null
          : null;
        const currentId = store.studentSectionByCourse.get(key) ?? null;
        return {
          status: status as 'reactivated' | 'already_enrolled',
          student: {
            id: stu.id,
            role: 'mahasiswa' as const,
            name: stu.name,
            email: stu.email,
            nim: stu.nim,
            major: stu.major,
            year: stu.year,
            initials: stu.initials,
            language: stu.language,
            mustChangePassword: Boolean(stu.mustChangePassword),
            emailVerified: true,
            recoveryPromptDismissed: true,
            welcomeTourSeen: true,
            status: 'active' as const,
            lastLoginAt: null,
            sectionId: currentId,
            sectionName:
              currentId === sectionId
                ? sectionName
                : sectionsOf(courseId).find((x) => x.id === currentId)?.name ?? null,
          },
        };
      });
    },
    removeStudent(courseId, studentId, requestId) {
      return store.runMutation('courseSections.removeStudent', requestId, () => {
        assertCourse(courseId);
        if (!isEnrolled(courseId, studentId)) {
          return fail(404, 'NOT_FOUND', 'Student is not actively enrolled in this course.');
        }
        store.droppedFromCourse.add(`${courseId}:${studentId}`);
        store.studentSectionByCourse.delete(`${courseId}:${studentId}`);
        return { ok: true, studentId, status: 'dropped' as const };
      });
    },
  };
}
